/**
 * U-T4a (item 6, PLAN §6) — a payment that does not close the order: even shares (AC-15), by amount (AC-16), the durable
 * leg (AC-18's first half), the freeze (AC-19), no card data (AC-20), a lost answer or commit (AC-12 K2), the drawer check
 * (D-718) and D-744's `approved-not-recorded`. The leg that closes an order is `tendering-close.test.ts`'s.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { createCategory } from '../../src/catalogue/categories';
import { createProduct } from '../../src/catalogue/products';
import { OPEN_ORDER_EVENT_TYPE, saleDiscontinuedV1 } from '../../src/checkout/events';
import { listOpenOrders } from '../../src/checkout/open-orders';
import type { LegOutcome, TakeLegRequest } from '../../src/checkout/orders';
import { manualCardPort, type PaymentPort, type ManualCardTender, type TenderContext, type TenderRequest } from '../../src/checkout/payment';
import type { CheckoutDeps, CheckoutService } from '../../src/checkout/service';
import { evenShares } from '../../src/checkout/tendering';
import { uuidv7, uuidv7Floor } from '../../src/checkout/ids';
import { asEventId, type EventType } from '../../src/contract/types';
import type { Db, DbDriver } from '../../src/db/port';
import { createDrawerService } from '../../src/drawer/service';
import type { DrawerClosedV1 } from '../../src/drawer/types';
import { append } from '../../src/journal/repository';
import { appendDrawerClosed } from '../../src/journal/day-end-events';
import { closeAll, ID, LEG, uuid } from '../core/finalise-fixture';
import { createOperatorKit } from '../support/operator';
import { count, countingPorts, harness, refusal, type Harness } from './checkout-fixture';

const SECOND = '018f7b00-0004-7000-8000-0000000000b1';
const CARD = { method: 'card-manual', confirmation: 'approved' } as const;
const NO_CARD = { method: 'card-manual', confirmation: 'declined' } as const;
const CASH = { method: 'cash' } as const;
const REGISTER = { companyId: ID.company, cashRegisterId: ID.register };

let h: Harness;
beforeEach(async () => {
  h = await harness();
  await h.kit.addEmployee({ companyId: ID.company, employeeId: SECOND, empId: '1003' });
  const category = await createCategory(h.db, ID.company, { name: 'Testvarer' });
  await createProduct(h.db, ID.company, { categoryId: category.id, name: 'Skæv pris', priceInclMinor: 4725n });
  h.view = await h.service().view();
}, 120_000);
afterAll(closeAll);

const leg = (minor: bigint | 'remaining', tender: TenderRequest = CARD, legId = uuidv7()): TakeLegRequest => ({
  legId, target: { kind: 'order' }, amount: minor === 'remaining' ? { kind: 'remaining' } : { kind: 'amount', minor }, tender,
});
const legRows = (): Promise<{ employee_id: string; payload: Record<string, unknown> }[]> => h.db.query(
  `SELECT employee_id, payload::jsonb AS payload FROM journal_event WHERE event_type = $1 ORDER BY event_id`, [OPEN_ORDER_EVENT_TYPE.tenderTaken]);
const expectInStep = async (s: CheckoutService): Promise<void> => {
  expect(s.openOrders()).toEqual(await listOpenOrders(h.db, REGISTER));
};
/** The service with one order of 47,25 on the counter. */
async function order4725(overrides: Partial<CheckoutDeps> = {}): Promise<{ s: CheckoutService; orderId: string; lineId: string }> {
  const s = h.raw(overrides);
  const o = await s.addLine(h.line('Skæv pris'), h.op);
  return { s, orderId: o.orderId, lineId: o.lines[0]!.orderLineId };
}

describe('U-T4a · AC-15 even shares', () => {
  it.each([
    [10000n, 3, [3350n, 3350n, 3300n]],
    [4725n, 2, [2350n, 2375n]],
    [1000n, 6, [200n, 200n, 150n, 150n, 150n, 150n]],
    [75n, 3, [50n, 0n, 25n]],
    [49n, 2, [0n, 49n]],
    [0n, 2, [0n, 0n]],
  ])('%s øre in %s', (due, ways, shares) => {
    expect(evenShares(due, ways)).toEqual(shares);
  });

  it('every due to 30,00 and every ways: exact sum, whole coins before the last share, no share over a coin apart', () => {
    for (let due = 0n; due <= 3000n; due += 1n) {
      for (let ways = 2; ways <= 6; ways += 1) {
        const shares = evenShares(due, ways);
        expect(shares.reduce((a, b) => a + b, 0n)).toBe(due);
        expect(shares.slice(0, -1).every((s) => s % 50n === 0n)).toBe(true);
        const coins = shares.map((s) => s / 50n);
        expect(coins.every((c, i) => i === 0 || c <= coins[i - 1]!) && coins[0]! - coins.at(-1)! <= 1n).toBe(true);
      }
    }
  });

  it('refuses 1, 7 and 2.5 ways, and a negative due', () => {
    for (const ways of [1, 7, 2.5]) expect(() => evenShares(1000n, ways)).toThrow(RangeError);
    expect(() => evenShares(-1n, 2)).toThrow();
  });
});

describe(`U-T4a · a leg is journalled before the next one [${LEG}]`, () => {
  it('47,25 in two: the card leg is one event with its taker; a retry takes no payment; B resumes it; a restart keeps it', async () => {
    const ports = countingPorts();
    const { s, orderId } = await order4725({ payments: ports.payments });
    const req = leg(evenShares(4725n, 2)[0]!);
    const out = await s.takeLeg(req, h.op);
    expect(out).toMatchObject({ status: 'taken', order: { orderId, remainingMinor: 2375n, legs: [{ legId: req.legId, paymentType: 'CARD_MANUAL', amountMinor: 2350n, takenBy: ID.employee, orderSeq: 2 }] } });
    const started = (await h.db.query<{ id: string }>(`SELECT payload->>'saleEventId' AS id FROM journal_event WHERE event_type = 'sale.started'`))[0]!.id;
    expect(await legRows()).toEqual([{ employee_id: ID.employee, payload: {
      orderId, orderSeq: 2, saleEventId: started, legId: req.legId, paymentType: 'CARD_MANUAL', amountMinor: '2350' } }]);
    expect(await count(h.db, 'journal_transaction')).toBe(0);
    await expectInStep(s);

    const before = await h.snapshot();
    expect(await s.takeLeg(req, h.op)).toEqual(out);
    expect(ports.calls).toEqual(['card-manual']);
    expect(await h.snapshot()).toBe(before);

    await s.park(h.op);
    const b = await h.kit.signInAs({ ...REGISTER, employeeId: SECOND });
    expect(await s.resume(orderId, b)).toMatchObject({ remainingMinor: 2375n, legs: [{ takenBy: ID.employee }] });
    const second = await s.takeLeg(leg(2350n, CASH), b);
    expect(second).toMatchObject({ status: 'taken', order: { remainingMinor: 25n, legs: [{ takenBy: ID.employee }, { takenBy: SECOND, paymentType: 'CASH' }] } });

    const kit = createOperatorKit(h.db, new Date('2026-06-01T10:00:00.000Z'));
    const again = h.raw({ sessions: kit.registry, payments: ports.payments });
    await again.ready();
    expect(again.openOrders()).toEqual(s.openOrders());
    const op = await kit.signInAs({ ...REGISTER, employeeId: ID.employee });
    expect(await again.takeLeg(req, op)).toMatchObject({ status: 'taken', order: { orderId, remainingMinor: 25n } });
    expect(ports.calls).toEqual(['card-manual', 'cash']);
    expect(await count(h.db, `journal_event WHERE event_type = 'sale.discontinued'`)).toBe(0);
  });

  it('the port is asked for the leg, not the order, with the leg id as its key', async () => {
    const seen: TenderContext[] = [];
    const card = manualCardPort();
    const spy: PaymentPort<ManualCardTender> = { method: 'card-manual', tender: (r, c) => { seen.push(c); return card.tender(r, c); } };
    const { s } = await order4725({ payments: { ...countingPorts().payments, 'card-manual': spy } });
    const req = leg(1000n);
    await s.takeLeg(req, h.op);
    expect(seen).toEqual([{ dueInclMinor: 1000n, currency: 'DKK', legId: req.legId, saleEventId: expect.any(String) as string }]);
  });

  it('a retry after a switch answers for the order that has the leg, and the order on the counter is not charged', async () => {
    const ports = countingPorts();
    const { s, orderId } = await order4725({ payments: ports.payments });
    const req = leg(2350n);
    await s.takeLeg(req, h.op);
    await s.newOrder(h.op);
    const other = await s.addLine(h.line('Skæv pris'), h.op);
    expect(await s.takeLeg(req, h.op)).toMatchObject({ status: 'taken', order: { orderId, remainingMinor: 2375n, parked: true } });
    expect(s.current().orderId).toBe(other.orderId);
    expect(ports.calls).toEqual(['card-manual']);
    expect(await legRows()).toHaveLength(1);
  });

  it.each([
    ['another amount', leg(2000n), 'Annullér denne betaling på kortterminalen.'],
    ['another payment type', leg(1000n, CASH), 'Giv kontantbeløbet tilbage.'],
    ['the rest of the order', leg('remaining'), 'Annullér denne betaling på kortterminalen.'],
  ] as const)('a leg id used again for %s is refused: it is not the payment on record, and staff are told what to undo', async (_what, other, undo) => {
    const ports = countingPorts();
    const { s, orderId } = await order4725({ payments: ports.payments });
    const req = leg(1000n);
    await s.takeLeg(req, h.op);
    const before = await h.snapshot();
    const e = await refusal(s.takeLeg({ ...other, legId: req.legId }, h.op), 'LEG_ID_REUSED');
    expect(e.messageDa).toBe(`Der er allerede registreret 10,00 kr med kort. Denne betaling er ikke registreret. Er pengene taget: ${undo}`);
    expect(ports.calls).toEqual(['card-manual']);
    expect(await h.snapshot()).toBe(before);
    expect(await s.takeLeg(req, h.op)).toMatchObject({ status: 'taken', order: { orderId, remainingMinor: 3725n } });
  });

  it('two taps at once with one leg id take one payment', async () => {
    const ports = countingPorts();
    const { s } = await order4725({ payments: ports.payments });
    const req = leg(1000n);
    const [a, b] = await Promise.all([s.takeLeg(req, h.op), s.takeLeg(req, h.op)]);
    expect(b).toEqual(a);
    expect(ports.calls).toEqual(['card-manual']);
    await expectInStep(s);
  });

  it('AC-18: a declined leg writes nothing, and the same leg can then be taken', async () => {
    const { s } = await order4725();
    const legId = uuidv7();
    const before = await h.snapshot();
    expect(await s.takeLeg(leg(2350n, NO_CARD, legId), h.op)).toMatchObject({ status: 'declined', reasonDa: 'Kortbetalingen blev afvist.', order: { remainingMinor: 4725n, legs: [] } });
    expect(await h.snapshot()).toBe(before);
    expect((await s.takeLeg(leg(2350n, CARD, legId), h.op)).status).toBe('taken');
  });

  it('AC-19: a taken leg freezes the lines and the clear; park and resume still work', async () => {
    const ports = countingPorts();
    const { s, orderId, lineId } = await order4725({ payments: ports.payments });
    await s.takeLeg(leg(1000n), h.op);
    const before = await h.snapshot();
    await refusal(s.addLine(h.line('Te'), h.op), 'ORDER_TENDERING');
    await refusal(s.updateLine(lineId, { quantity: 2 }, h.op), 'ORDER_TENDERING');
    await refusal(s.removeLine(lineId, h.op), 'ORDER_TENDERING');
    await refusal(s.clear(h.op), 'TENDER_TAKEN');
    expect(await h.snapshot()).toBe(before);
    expect(ports.calls).toHaveLength(1);
    await s.park(h.op);
    expect((await s.resume(orderId, h.op)).legs).toHaveLength(1);
    await expectInStep(s);
  });
});

describe(`U-T4a · refused before the port: nothing is written and nothing is charged [${LEG}]`, () => {
  it('AC-16: not a coin amount, and above the rest', async () => {
    const ports = countingPorts();
    const { s } = await order4725({ payments: ports.payments });
    await s.takeLeg(leg(2000n), h.op);
    ports.calls.length = 0;
    const before = await h.snapshot();
    await refusal(s.takeLeg(leg(1010n, CASH), h.op), 'CASH_LEG_NOT_50');
    // 27,25 is left, not 47,25. No "cancel it": the charge may be a part payment the journal already holds.
    expect((await refusal(s.takeLeg(leg(2726n), h.op), 'LEG_EXCEEDS_DUE')).messageDa).toBe('Beløbet er større end det, der mangler at blive betalt.');
    expect((await refusal(s.takeLeg(leg(2750n, CASH), h.op), 'LEG_EXCEEDS_DUE')).messageDa).toBe('Beløbet er større end det, der mangler at blive betalt.');
    await refusal(s.takeLeg(leg(1000n, { method: 'cash', givenMinor: 900n }), h.op), 'CASH_GIVEN_TOO_LITTLE');
    expect(ports.calls).toEqual(['cash']);                              // only the cash port judges what was handed over
    expect(await h.snapshot()).toBe(before);
    expect((await s.takeLeg(leg(1010n), h.op)).status).toBe('taken');   // a card leg may be any amount
  });

  it('a malformed request, and AC-20: a field that could hold card data is refused and not echoed', async () => {
    const ports = countingPorts();
    const { s } = await order4725({ payments: ports.payments });
    const before = await h.snapshot();
    const ok = leg(1000n);
    for (const bad of [
      null, {}, { ...ok, legId: undefined }, { ...ok, legId: ok.legId.toUpperCase() }, { ...ok, legId: uuid().replace(/^(.{14})./, '$14') },
      { ...ok, target: { kind: 'table' } }, { ...ok, amount: undefined }, { ...ok, amount: { kind: 'amount', minor: 0n } },
      { ...ok, amount: { kind: 'amount', minor: -50n } }, { ...ok, amount: { kind: 'amount', minor: 1000 } }, { ...ok, tender: { method: 'bitcoin' } },
    ]) await refusal(s.takeLeg(bad as never, h.op), 'INVALID_TENDER');
    const e = await refusal(s.takeLeg({ ...ok, tender: { ...CARD, pan: '4111111111111111' } } as never, h.op), 'INVALID_TENDER');
    expect(e.message + e.messageDa).not.toContain('4111');
    await refusal(s.takeLeg({ ...ok, target: { kind: 'part', partKey: uuidv7(), lines: [] } }, h.op), 'INVALID_PARTITION');   // U-T5
    expect(ports.calls).toEqual([]);
    expect(await h.snapshot()).toBe(before);
  });

  it('an empty order, and an operator who is signed out', async () => {
    const ports = countingPorts();
    const s = h.raw({ payments: ports.payments });
    await refusal(s.takeLeg(leg(1000n), h.op), 'EMPTY_ORDER');
    await s.addLine(h.line('Skæv pris'), h.op);
    h.kit.advance(61);   // idle past the timeout
    await refusal(s.takeLeg(leg(1000n), h.op), 'NOT_SIGNED_IN');
    expect(ports.calls).toEqual([]);
  });

  it('an order that is already sold takes no payment, and says what to check (U-T4b)', async () => {
    const ports = countingPorts();
    const { s } = await order4725({ payments: ports.payments });
    await s.finalise(CARD, h.op);
    const e = await refusal(s.takeLeg(leg(1000n), h.op), 'ORDER_LOCKED');
    expect(e.messageDa).toMatch(/\(kort 47,25.*\)\. Hvis der er trukket mere på kortterminalen end det/);
    expect(ports.calls).toHaveLength(1);
    expect(await legRows()).toEqual([]);
  });
});

const drawer = () => createDrawerService({
  ...REGISTER, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => new Date('2026-06-01T08:00:00.000Z'), standardFloatMinor: null,
});
/** Closes the open drawer session in the caller's transaction, as another process would. */
const closeDrawer = (db: Db, sessionId: string): Promise<unknown> => {
  const payload: DrawerClosedV1 = {
    schemaVersion: 1, sessionId, cashRegisterId: ID.register, floatMinor: '80000', countedMinor: '80000', denominations: null, expectedMinor: '80000',
    varianceMinor: '0', reasonCode: null, closedThroughNr: null,
    countAttempts: [{ countedMinor: '80000', denominations: null, expectedMinor: '80000', varianceMinor: '0', submittedBy: ID.employee, throughNr: null }],
    heldCashLegs: [], xReportsInSession: [],
  };
  return appendDrawerClosed(db, { eventId: asEventId(uuidv7()), ...REGISTER, locationId: ID.location, employeeId: ID.employee, occurredAt: new Date('2026-06-01T09:30:00.000Z') }, payload);
};

describe(`U-T4a · the drawer check on a cash leg (AC-18 as amended by D-718) [${LEG}]`, () => {
  it('setting on: a cash leg needs an open drawer, a card leg does not; setting off: neither', async () => {
    const ports = countingPorts();
    const { s } = await order4725({ requireDrawerSession: true, payments: ports.payments });
    const before = await h.snapshot();
    const e = await refusal(s.takeLeg(leg(1000n, CASH), h.op), 'DRAWER_NOT_OPEN');
    expect(e.messageDa).toBe('Åbn kassen før kontant betaling.');
    expect(ports.calls).toEqual([]);
    expect(await h.snapshot()).toBe(before);
    expect((await s.takeLeg(leg(1000n), h.op)).status).toBe('taken');
    await drawer().openDrawer(h.op, { floatMinor: 80000n });
    expect((await s.takeLeg(leg(1000n, CASH), h.op)).status).toBe('taken');

    const off = h.raw();
    await off.ready();
    expect((await off.takeLeg(leg(500n, CASH), h.op)).status).toBe('taken');
  });
});

/** The real driver, with `between` run in the leg's own transaction right after it takes the counter lock. */
function underTheLock(between: (tx: Db) => Promise<unknown>): DbDriver {
  let armed = true;
  return {
    ...h.db,
    query: (sql, params) => h.db.query(sql, params),
    transaction: (fn) => h.db.transaction((tx) => fn({
      transaction: (inner) => tx.transaction(inner),
      query: async (sql, params) => {
        const rows = await tx.query(sql, params);
        if (armed && sql.includes('FOR UPDATE') && sql.includes('consecutive_number_counter')) { armed = false; await between(tx); }
        return rows as never;
      },
    })),
  };
}

describe(`U-T4a · D-744: approved, but not recorded [${LEG}]`, () => {
  const put = (tx: Db, eventType: EventType, payload: unknown, eventId = uuidv7()): Promise<unknown> => append(tx, {
    eventId: asEventId(eventId), ...REGISTER, locationId: ID.location, employeeId: SECOND, eventType,
    occurredAt: new Date('2026-06-01T09:30:00.000Z'), payload, schemaVersion: 1, saftEventType: eventType, saftPredefinedBasicId: null,
  });
  const notRecorded = (out: LegOutcome): Extract<LegOutcome, { status: 'approved-not-recorded' }> => {
    expect(out.status).toBe('approved-not-recorded');
    return out as Extract<LegOutcome, { status: 'approved-not-recorded' }>;
  };

  it('LEG_ALREADY_TAKEN: another call recorded the leg first; the second charge is named, and the order shows one leg', async () => {
    const req = leg(1000n);
    const at = { orderId: '', saleEventId: '' };
    const db = underTheLock((tx) => put(tx, OPEN_ORDER_EVENT_TYPE.tenderTaken, { ...at, orderSeq: 2, legId: req.legId, paymentType: 'CARD_MANUAL', amountMinor: '1000' }));
    const ports = countingPorts();
    const { s, orderId } = await order4725({ db, payments: ports.payments });
    at.orderId = orderId;
    at.saleEventId = (await h.db.query<{ id: string }>(`SELECT payload->>'saleEventId' AS id FROM journal_event WHERE event_type = 'sale.started'`))[0]!.id;
    const out = notRecorded(await s.takeLeg(req, h.op));
    expect(out).toMatchObject({ reason: 'LEG_ALREADY_TAKEN', paymentType: 'CARD_MANUAL', amountMinor: 1000n, order: { orderId, remainingMinor: 3725n, legs: [{ takenBy: SECOND }] } });
    expect(out.reasonDa).toBe('Delbetalingen var allerede registreret, så der er betalt to gange. Annullér denne betaling på kortterminalen.');
    expect(await legRows()).toHaveLength(1);
    expect((await s.takeLeg(req, h.op)).status).toBe('taken');
    expect(ports.calls).toHaveLength(1);
    await expectInStep(s);
  });

  it('SALE_SETTLED: the order was sold by another call; a retry shows that sale and takes no payment', async () => {
    // Another instance on the same register sells the order while this one waits on its port.
    const rival = h.raw();
    const card = manualCardPort();
    let charges = 0;
    const slow: PaymentPort<ManualCardTender> = {
      method: 'card-manual',
      tender: async (r, c) => { charges += 1; const out = await card.tender(r, c); await rival.ready(); await rival.finalise(CASH, h.op); return out; },
    };
    const { s, orderId } = await order4725({ payments: { ...countingPorts().payments, 'card-manual': slow } });
    const req = leg(1000n);
    const out = notRecorded(await s.takeLeg(req, h.op));
    expect(out).toMatchObject({ reason: 'SALE_SETTLED', paymentType: 'CARD_MANUAL', amountMinor: 1000n, order: { orderId, remainingMinor: 0n } });
    expect(out.reasonDa).toBe('Ordren var allerede betalt, så beløbet hører ikke til noget salg. Annullér denne betaling på kortterminalen.');
    expect(await legRows()).toEqual([]);
    // The rival's sale holds no card payment, so this card charge is certainly on no record (U-T4b).
    expect((await refusal(s.takeLeg(req, h.op), 'ORDER_LOCKED')).messageDa).toBe('Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Annullér denne betaling på kortterminalen.');
    expect(charges).toBe(1);
    expect(await count(h.db, 'journal_transaction')).toBe(1);
  });

  it.each(['another leg', 'a clear'] as const)('ORDER_CHANGED: %s was written meanwhile; nothing is overcharged and the journal still rebuilds', async (what) => {
    const at = { orderId: '', saleEventId: '' };
    const db = underTheLock((tx) => (what === 'a clear'
      ? put(tx, 'sale.discontinued', saleDiscontinuedV1(at.orderId, 1, 4725n))
      : put(tx, OPEN_ORDER_EVENT_TYPE.tenderTaken, { ...at, orderSeq: 2, legId: uuidv7(), paymentType: 'CASH', amountMinor: '3000' })));
    const { s, orderId } = await order4725({ db });
    at.orderId = orderId;
    at.saleEventId = (await h.db.query<{ id: string }>(`SELECT payload->>'saleEventId' AS id FROM journal_event WHERE event_type = 'sale.started'`))[0]!.id;
    const out = notRecorded(await s.takeLeg(leg(3000n), h.op));
    expect(out).toMatchObject({ reason: 'ORDER_CHANGED', amountMinor: 3000n, order: { orderId, remainingMinor: what === 'a clear' ? 0n : 1725n } });
    expect(out.reasonDa).toBe('Ordren blev ændret imens, så betalingen er ikke registreret. Annullér denne betaling på kortterminalen.');
    expect(await legRows()).toHaveLength(what === 'a clear' ? 0 : 1);
    await expectInStep(s);
  });

  it('ORDER_CHANGED: also when the other writer\'s clock runs an hour behind, so its event id sorts before the sale\'s', async () => {
    const at = { orderId: '', saleEventId: '' };
    const db = underTheLock((tx) => put(tx, OPEN_ORDER_EVENT_TYPE.tenderTaken,
      { ...at, orderSeq: 2, legId: uuidv7(), paymentType: 'CASH', amountMinor: '3000' }, uuidv7Floor(at.saleEventId, 3_600_000)));
    const { s, orderId } = await order4725({ db });
    at.orderId = orderId;
    at.saleEventId = (await h.db.query<{ id: string }>(`SELECT payload->>'saleEventId' AS id FROM journal_event WHERE event_type = 'sale.started'`))[0]!.id;
    expect(notRecorded(await s.takeLeg(leg(1000n), h.op))).toMatchObject({ reason: 'ORDER_CHANGED', order: { remainingMinor: 1725n } });
    expect(await legRows()).toHaveLength(1);
    await expectInStep(s);
  });

  describe('another instance wrote before this one asked for money: nothing is charged', () => {
    async function pair(): Promise<{ s: CheckoutService; rival: CheckoutService; orderId: string; calls: unknown[] }> {
      const ports = countingPorts();
      const { s, orderId } = await order4725({ payments: ports.payments });
      const rival = h.raw();
      await rival.ready();
      return { s, rival, orderId, calls: ports.calls };
    }

    it('sold: refused, and the answer says what to check', async () => {
      const { s, rival, calls } = await pair();
      await rival.finalise(CASH, h.op);
      await refusal(s.takeLeg(leg(1000n), h.op), 'ORDER_LOCKED');
      expect(s.current()).toMatchObject({ status: 'finalised', sale: { replayed: true, totalInclMinor: 4725n } });
      expect(calls).toHaveLength(0);
      expect(await legRows()).toEqual([]);
    });

    it('part paid: refused, the order shows the other payment, and the next leg is measured against what is left', async () => {
      const { s, rival, calls } = await pair();
      await rival.takeLeg(leg(3000n), h.op);
      const e = await refusal(s.takeLeg(leg(3000n), h.op), 'ORDER_CHANGED');
      expect(e.messageDa).toBe('Ordren blev ændret imens, så betalingen er ikke registreret. Annullér denne betaling på kortterminalen. Se ordren igennem, før du tager betaling igen.');
      expect(calls).toHaveLength(0);
      await expectInStep(s);
      await refusal(s.takeLeg(leg(3000n), h.op), 'LEG_EXCEEDS_DUE');
      expect(await s.takeLeg(leg(1000n), h.op)).toMatchObject({ status: 'taken', order: { remainingMinor: 725n } });
      expect(calls).toHaveLength(1);
      await expectInStep(s);
    });

    it('cleared: refused, and no other order is charged in its place', async () => {
      const { s, orderId, calls } = await pair();
      await h.db.transaction((tx) => put(tx, 'sale.discontinued', saleDiscontinuedV1(orderId, 1, 4725n)));
      const e = await refusal(s.takeLeg(leg(1000n, NO_CARD), h.op), 'ORDER_CHANGED');
      expect(e.messageDa).toBe('Ordren blev ændret imens. Se ordren igennem, før du tager betaling igen.');
      await refusal(s.takeLeg(leg(1000n), h.op), 'EMPTY_ORDER');
      expect(calls).toHaveLength(0);
      await expectInStep(s);
    });

    it('a retry of a leg on an order this instance never loaded answers with that order', async () => {
      const ports = countingPorts();
      const s = h.raw({ payments: ports.payments });
      await s.ready();
      const { s: rival, orderId } = await order4725();
      const req = leg(1000n);
      await rival.takeLeg(req, h.op);
      expect(await s.takeLeg(req, h.op)).toMatchObject({ status: 'taken', order: { orderId, remainingMinor: 3725n } });
      expect(ports.calls).toHaveLength(0);
    });
  });

  it('a retry of a leg another instance recorded is answered from the journal, so the rest is right', async () => {
    const { s } = await order4725();
    const rival = h.raw();
    await rival.ready();
    const req = leg(3000n);
    await rival.takeLeg(req, h.op);
    expect(await s.takeLeg(req, h.op)).toMatchObject({ status: 'taken', order: { remainingMinor: 1725n, legs: [{ legId: req.legId }] } });
    await refusal(s.takeLeg(leg(3000n), h.op), 'LEG_EXCEEDS_DUE');
    await expectInStep(s);
  });

  it('DRAWER_CLOSED: the cash goes back, nothing is recorded, and the leg can be taken after an open', async () => {
    const { payload } = await drawer().openDrawer(h.op, { floatMinor: 80000n });
    const { s } = await order4725({ db: underTheLock((tx) => closeDrawer(tx, payload.sessionId)), requireDrawerSession: true });
    const req = leg(1000n, CASH);
    const out = notRecorded(await s.takeLeg(req, h.op));
    expect(out).toMatchObject({ reason: 'DRAWER_CLOSED', paymentType: 'CASH', amountMinor: 1000n, order: { legs: [], remainingMinor: 4725n } });
    expect(out.reasonDa).toBe('Kassen blev lukket imens, så betalingen er ikke registreret. Giv kontantbeløbet tilbage, åbn kassen, og tag betalingen igen.');
    expect(await legRows()).toEqual([]);
    await refusal(s.takeLeg(req, h.op), 'DRAWER_NOT_OPEN');
    await drawer().openDrawer(h.op, { floatMinor: 80000n });
    expect((await s.takeLeg(req, h.op)).status).toBe('taken');
    await expectInStep(s);
  });
});

describe(`U-T4a · AC-12 K2: a failure around the leg's commit [${LEG}]`, () => {
  /** Fails the transaction that writes the leg: after its commit (the answer is lost) or before it (nothing is kept). */
  const failing = (when: 'after' | 'before'): DbDriver => {
    let armed = true;
    return {
      ...h.db,
      query: (sql, params) => h.db.query(sql, params),
      transaction: async (fn) => {
        let wroteLeg = false;
        const out = await h.db.transaction(async (tx) => {
          const res = await fn(tx);
          wroteLeg = armed && (await tx.query(`SELECT 1 FROM journal_event WHERE event_type = 'sale.tender_taken'`)).length > 0;
          if (wroteLeg && when === 'before') { armed = false; throw new Error('injected: rolled back'); }
          return res;
        });
        if (wroteLeg) { armed = false; throw new Error('injected: commit reported as failed'); }
        return out;
      },
    };
  };

  it('committed but reported as failed: the leg is there once, and the retry takes no payment', async () => {
    const ports = countingPorts();
    const { s } = await order4725({ db: failing('after'), payments: ports.payments });
    const req = leg(1000n);
    await expect(s.takeLeg(req, h.op)).rejects.toThrow(/reported as failed/);
    await expectInStep(s);
    expect(await s.takeLeg(req, h.op)).toMatchObject({ status: 'taken', order: { remainingMinor: 3725n } });
    expect(ports.calls).toHaveLength(1);
    expect((await s.takeLeg(leg(1000n), h.op))).toMatchObject({ status: 'taken', order: { legs: [{ orderSeq: 2 }, { orderSeq: 3 }] } });
    await expectInStep(s);
  });

  it('rolled back: the leg is untaken, the counter has drawn nothing, and staff confirm it again (item 4\'s known gap)', async () => {
    const ports = countingPorts();
    const { s, lineId } = await order4725({ db: failing('before'), payments: ports.payments });
    const before = await h.snapshot();
    const req = leg(1000n);
    await expect(s.takeLeg(req, h.op)).rejects.toThrow(/rolled back/);
    expect(await h.snapshot()).toBe(before);
    expect((await s.takeLeg(req, h.op)).status).toBe('taken');
    expect(ports.calls).toHaveLength(2);
    await refusal(s.updateLine(lineId, { quantity: 2 }, h.op), 'ORDER_TENDERING');
    await expectInStep(s);
  });

  it('a port that approves another amount is a fault: nothing is journalled', async () => {
    const card = manualCardPort();
    const wrong: PaymentPort<ManualCardTender> = { method: 'card-manual', tender: (r, c) => card.tender(r, { ...c, dueInclMinor: c.dueInclMinor + 1n }) };
    const { s } = await order4725({ payments: { ...countingPorts().payments, 'card-manual': wrong } });
    await expect(s.takeLeg(leg(1000n), h.op)).rejects.toThrow(TypeError);
    expect(await legRows()).toEqual([]);
  });
});

