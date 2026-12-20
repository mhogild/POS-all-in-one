/**
 * U-T3b (item 6, PLAN §6) — AC-6 at PLAN A-1's reading: drop the service and every in-memory structure, the operator
 * registry included, build a new one over the same database, and the open orders come back from the journal alone.
 * A real till restart loses the in-memory database, and the orders with it (D-640, D-733).
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { createCategory } from '../../src/catalogue/categories';
import { createProduct, setVariantPrice } from '../../src/catalogue/products';
import { OPEN_ORDER_EVENT_TYPE, saleStartedV1 } from '../../src/checkout/events';
import { listOpenOrders } from '../../src/checkout/open-orders';
import type { CheckoutService } from '../../src/checkout/service';
import { asEventId, type EventType } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import { append } from '../../src/journal/repository';
import type { OperatorContext } from '../../src/staff';
import { closeAll, ID, LEG, uuid } from '../core/finalise-fixture';
import { createOperatorKit } from '../support/operator';
import { count, countingPorts, harness, refusal, type Harness } from './checkout-fixture';

const SECOND = '018f7b00-0004-7000-8000-0000000000b1';
const CARD = { method: 'card-manual', confirmation: 'approved' } as const;
const REGISTER = { companyId: ID.company, cashRegisterId: ID.register };

let h: Harness;
beforeEach(async () => {
  h = await harness();
  await h.kit.addEmployee({ companyId: ID.company, employeeId: SECOND, empId: '1003' });
}, 120_000);
afterAll(closeAll);

/** A new service with a new, empty operator registry: nothing but the database is carried over. */
async function restart(overrides: Parameters<Harness['raw']>[0] = {}): Promise<{ s: CheckoutService; signIn: (employeeId: string) => Promise<OperatorContext> }> {
  const kit = createOperatorKit(h.db, new Date('2026-06-01T10:00:00.000Z'));
  const s = h.raw({ sessions: kit.registry, ...overrides });
  await s.ready();
  return { s, signIn: (employeeId) => kit.signInAs({ ...REGISTER, employeeId }) };
}

const put = (eventType: EventType, payload: unknown): Promise<unknown> => h.db.transaction((tx) => append(tx, {
  eventId: asEventId(uuid()), ...REGISTER, locationId: ID.location, employeeId: ID.employee, eventType,
  occurredAt: new Date('2026-06-01T09:30:00.000Z'), payload, schemaVersion: 1, saftEventType: eventType, saftPredefinedBasicId: null,
}));

describe(`U-T3b · the open orders after a restart (AC-6, A-1) [${LEG}]`, () => {
  it('three orders (changed, removed line, parked) come back equal; the rebuild writes nothing', async () => {
    const s = h.raw();
    const one = await s.addLine(h.line('Cappuccino', ['Havre']), h.op);
    await s.updateLine(one.lines[0]!.orderLineId, { quantity: 3 }, h.op);
    const oneState = s.current();
    await s.park(h.op);
    const b = await h.kit.signInAs({ ...REGISTER, employeeId: SECOND });
    const two = await s.addLine(h.line('Te'), b);
    await s.addLine(h.line('Americano', [], 2, 1), b);
    await s.removeLine(two.lines[0]!.orderLineId, b);
    const twoState = s.current();
    await s.newOrder(b);
    await s.addLine(h.line('Croissant'), b);
    const active = s.current();
    const read = s.openOrders();
    const journal = await h.snapshot();

    const { s: again, signIn } = await restart();
    expect(again.openOrders()).toEqual(read);
    expect(again.openOrders()).toEqual(await listOpenOrders(h.db, REGISTER));
    expect(again.current()).toEqual(active);                       // the order on the counter is still there
    expect(await h.snapshot()).toBe(journal);

    const op = await signIn(ID.employee);
    expect(await again.resume(one.orderId, op)).toMatchObject({ ...oneState, label: '1', parked: false });
    expect(await again.resume(two.orderId, op)).toMatchObject({ ...twoState, label: '2', parked: false });
    expect(await count(h.db, `journal_event WHERE event_type = 'sale.discontinued'`)).toBe(0);
    expect(again.openOrders()).toEqual(await listOpenOrders(h.db, REGISTER));

    // Finalised whole from the rebuilt snapshot, keeping the original start; a price change since the add does not reach it.
    await setVariantPrice(h.db, ID.company, twoState.lines[0]!.variantId, 9900n);
    const out = await again.finalise(CARD, op);
    expect(out.order.sale!.totalInclMinor).toBe(twoState.totals.inclMinor);
    expect(out.order).toMatchObject({ status: 'finalised', lines: twoState.lines, totals: twoState.totals, startedAt: twoState.startedAt });
  });

  it('the first call rebuilds by itself; openOrders() before that throws instead of answering "none"', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    await s.park(h.op);
    const again = h.raw();
    expect(() => again.openOrders()).toThrow(/ready\(\)/);
    expect((await again.resume(a.orderId, h.op)).lines).toEqual(a.lines);
  });

  it('a failed rebuild serves nothing and is retried', async () => {
    const s = h.raw();
    await s.addLine(h.line('Te'), h.op);
    let fail = true;
    const db: DbDriver = {
      ...h.db,
      transaction: (fn) => h.db.transaction(fn),
      query: (sql, params) => (fail && sql.includes('journal_transaction') ? Promise.reject(new Error('injected')) : h.db.query(sql, params)),
    };
    const again = h.raw({ db });
    const before = await h.snapshot();
    await expect(again.addLine(h.line('Te'), h.op)).rejects.toThrow(/injected/);
    expect(await h.snapshot()).toBe(before);
    fail = false;
    expect((await again.addLine(h.line('Te'), h.op)).lines).toHaveLength(2);
  });

  it('6-A = A: after a restart the adder\'s own un-parked line is still theirs, and another employee\'s is not (was foreign under D-745)', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    const { s: again, signIn } = await restart();
    const other = await signIn(SECOND);
    await refusal(again.removeLine(a.lines[0]!.orderLineId, other), 'AUTHORITY_REQUIRED');
    await refusal(again.clear(other), 'AUTHORITY_REQUIRED');
    const op = await signIn(ID.employee);
    const more = await again.addLine(h.line('Croissant'), op);
    expect((await again.removeLine(more.lines[1]!.orderLineId, op)).lines).toEqual(a.lines);
    expect((await again.removeLine(a.lines[0]!.orderLineId, op)).lines).toEqual([]);
  });

  it('AC-5: a smaller label set with none free refuses the switch, and the active order stays active', async () => {
    const s = h.raw({ openOrderLabels: ['1', '2', '3'] });
    for (let i = 0; i < 2; i += 1) { await s.addLine(h.line('Te'), h.op); await s.newOrder(h.op); }
    const active = await s.addLine(h.line('Croissant'), h.op);
    const { s: again, signIn } = await restart({ openOrderLabels: ['1', '2'] });
    const op = await signIn(ID.employee);
    const before = await h.snapshot();
    await refusal(again.newOrder(op), 'OPEN_ORDERS_FULL');
    await refusal(again.resume(again.openOrders().orders[2]!.orderId, op), 'OPEN_ORDERS_FULL');
    expect(await h.snapshot()).toBe(before);
    expect(again.current().orderId).toBe(active.orderId);
  });

  it('an un-parked order left behind by an older start can be picked, so it cannot be stranded', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    const late = { orderId: uuid(), saleEventId: uuid() };
    const { orderId: _o, ...line } = (await h.db.query<{ payload: Record<string, unknown> }>(
      `SELECT payload::jsonb AS payload FROM journal_event WHERE event_type = 'sale.line_added'`))[0]!.payload;
    void _o;
    // event ids here are random (v4), so pin the order: `late` must sort after the v7 ids of `a`
    const at = async (eventId: string, eventType: EventType, payload: unknown): Promise<void> => {
      await h.db.transaction((tx) => append(tx, {
        eventId: asEventId(eventId), ...REGISTER, locationId: ID.location, employeeId: ID.employee, eventType,
        occurredAt: new Date('2026-06-01T09:30:00.000Z'), payload, schemaVersion: 1, saftEventType: eventType, saftPredefinedBasicId: null,
      }));
    };
    await at('ffffffff-0000-7000-8000-000000000001', 'sale.started', saleStartedV1(late.orderId, late.saleEventId));
    await at('ffffffff-0000-7000-8000-000000000002', 'sale.line_added', { ...line, orderId: late.orderId });
    const { s: again, signIn } = await restart();
    const op = await signIn(ID.employee);
    expect(again.current().orderId).toBe(late.orderId);
    expect(await again.resume(a.orderId, op)).toMatchObject({ orderId: a.orderId, parked: false, lines: a.lines });
    expect(again.openOrders()).toEqual(await listOpenOrders(h.db, REGISTER));
    expect(await count(h.db, `journal_event WHERE event_type = 'sale.resumed'`)).toBe(0);   // it was never parked
  });

  it('an order the journal holds a payment for is never edited or cleared (finalising takes only the rest: tendering-crash.test.ts); it can be parked', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Cappuccino', ['Havre']), h.op);
    const saleEventId = (await h.db.query<{ id: string }>(
      `SELECT payload->>'saleEventId' AS id FROM journal_event WHERE event_type = 'sale.started'`))[0]!.id;
    await put(OPEN_ORDER_EVENT_TYPE.tenderTaken, {
      orderId: a.orderId, orderSeq: 2, saleEventId, legId: '018f7b00-00aa-7000-8000-0000000000c1', paymentType: 'CARD_MANUAL', amountMinor: '1000',
    });
    const ports = countingPorts();
    const { s: again, signIn } = await restart({ payments: ports.payments });
    const op = await signIn(ID.employee);
    const before = await h.snapshot();
    await refusal(again.addLine(h.line('Te'), op), 'ORDER_TENDERING');
    await refusal(again.updateLine(a.lines[0]!.orderLineId, { quantity: 2 }, op), 'ORDER_TENDERING');
    await refusal(again.removeLine(a.lines[0]!.orderLineId, op), 'ORDER_TENDERING');
    await refusal(again.clear(op), 'TENDER_TAKEN');
    expect(ports.calls).toEqual([]);
    expect(await h.snapshot()).toBe(before);

    await again.park(op);
    expect(await again.resume(a.orderId, op)).toMatchObject({ remainingMinor: a.totals.inclMinor - 1000n, legs: [{ amountMinor: 1000n }] });
    expect(again.openOrders()).toEqual(await listOpenOrders(h.db, REGISTER));
  });
});

/** Commits the first transaction that writes `eventType`, then reports it as failed: a connection lost during the commit. */
function lostCommit(eventType: string): DbDriver {
  let armed = true;
  return {
    ...h.db,
    query: (sql, params) => h.db.query(sql, params),
    transaction: async (fn) => {
      const written = (): Promise<number> => count(h.db, `journal_event WHERE event_type = '${eventType}'`);
      const before = await written();
      const out = await h.db.transaction(fn);
      if (armed && (await written()) > before) { armed = false; throw new Error('injected: commit reported as failed'); }
      return out;
    },
  };
}

describe(`U-T3b · a commit that succeeded but was reported as failed [${LEG}]`, () => {
  const inStep = async (s: CheckoutService): Promise<void> => {
    expect(s.openOrders()).toEqual(await listOpenOrders(h.db, REGISTER));   // also: the rebuild accepts the journal
  };

  it('sale.line_added: the line is there once, is still own, and the next one takes the next orderSeq', async () => {
    const s = h.raw({ db: lostCommit('sale.line_added') });
    await expect(s.addLine(h.line('Te'), h.op)).rejects.toThrow(/reported as failed/);
    expect(s.current().lines).toHaveLength(1);
    const two = await s.addLine(h.line('Croissant'), h.op);
    expect(two.lines).toHaveLength(2);
    await s.removeLine(two.lines[0]!.orderLineId, h.op);
    await inStep(s);
  });

  it('sale.parked: the order is parked, the till is empty, and the order can be resumed', async () => {
    const s = h.raw({ db: lostCommit('sale.parked') });
    const a = await s.addLine(h.line('Te'), h.op);
    await expect(s.park(h.op)).rejects.toThrow(/reported as failed/);
    expect(s.current()).toMatchObject({ lines: [], startedAt: null });
    await inStep(s);
    expect(await s.resume(a.orderId, h.op)).toMatchObject({ label: '1', lines: a.lines });
    await s.park(h.op);
    await inStep(s);
  });

  it('sale.resumed: the order is the active one', async () => {
    const s = h.raw({ db: lostCommit('sale.resumed') });
    const a = await s.addLine(h.line('Te'), h.op);
    await s.park(h.op);
    await expect(s.resume(a.orderId, h.op)).rejects.toThrow(/reported as failed/);
    expect(s.current().orderId).toBe(a.orderId);
    await s.addLine(h.line('Croissant'), h.op);
    await inStep(s);
  });

  it('sale.discontinued: the order is gone and cannot be sold', async () => {
    const s = h.raw({ db: lostCommit('sale.discontinued') });
    const a = await s.addLine(h.line('Te'), h.op);
    await expect(s.clear(h.op)).rejects.toThrow(/reported as failed/);
    expect(s.current()).toMatchObject({ lines: [], startedAt: null });
    expect(s.current().orderId).not.toBe(a.orderId);
    await refusal(s.finalise(CARD, h.op), 'EMPTY_ORDER');
    await inStep(s);
  });

  it('sale.started: the order is started once, and the lines rung on it stay own', async () => {
    const s = h.raw({ db: lostCommit('sale.started') });
    await expect(s.addLine(h.line('Te'), h.op)).rejects.toThrow(/reported as failed/);
    const a = await s.addLine(h.line('Te'), h.op);
    expect(await count(h.db, `journal_event WHERE event_type = 'sale.started'`)).toBe(1);
    await s.addLine(h.line('Croissant'), h.op);
    await s.removeLine(a.lines[0]!.orderLineId, h.op);
    await s.clear(h.op);
    await inStep(s);
  });

  it.each([
    ['the same card', CARD],
    ['a declined card', { method: 'card-manual', confirmation: 'declined' }],
    ['cash, with the drawer closed', { method: 'cash', givenMinor: 100_000n }],
  ] as const)('the sale itself: not parked or edited; a retry with %s reports it and takes no payment', async (_name, tender) => {
    const ports = countingPorts();
    const s = h.raw({ db: lostCommit('sale.finalised'), payments: ports.payments, requireDrawerSession: true });
    const a = await s.addLine(h.line('Te'), h.op);
    await expect(s.finalise(CARD, h.op)).rejects.toThrow(/reported as failed/);
    expect(s.openOrders().count).toBe(0);
    await refusal(s.addLine(h.line('Te'), h.op), 'ORDER_LOCKED');
    await refusal(s.park(h.op), 'ORDER_LOCKED');
    const retry = await s.finalise(tender, h.op);
    expect(retry).toMatchObject({ status: 'finalised', order: { orderId: a.orderId, sale: { replayed: true, totalInclMinor: a.totals.inclMinor, changeMinor: null, cashRoundingMinor: null } } });
    // U-T4c: the sale holds the card only, so cash offered now is on no record; a card may be the one it holds; a declined card took nothing.
    const declined = tender.method === 'card-manual' && tender.confirmation === 'declined';
    const notice = retry.order.noticeDa;
    if (declined) expect(retry.order).not.toHaveProperty('noticeDa');
    else if (tender.method === 'cash') expect(notice).toBe('Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Giv kontantbeløbet tilbage.');
    else expect(notice).toMatch(/registreret på salget \(kort [^)]+\)\. Hvis der er trukket mere på kortterminalen end det, så annullér den ekstra betaling\.$/);
    expect(s.current().noticeDa).toBe(notice);           // it stays on the order: a new sign-in reads it again
    const sale = retry.order.sale!;
    const [row] = await h.db.query<{ nr: string }>('SELECT nr FROM journal_transaction WHERE id::text = $1', [sale.transactionId]);
    expect(sale.nr).toBe(row!.nr);
    expect(sale.receiptText).toBe(await s.receipt(sale.transactionId));
    expect((await s.finalise(tender, h.op)).order.sale).toEqual(sale);
    expect(ports.calls).toEqual(['card-manual']);
    expect(await count(h.db, 'journal_transaction')).toBe(1);
    await s.next(h.op);
    await inStep(s);
  });

  it('a cash sale that rounds: the retry shows the recorded rounding and digest, and no change', async () => {
    const category = await createCategory(h.db, ID.company, { name: 'Testvarer' });
    await createProduct(h.db, ID.company, { categoryId: category.id, name: 'Skæv pris', priceInclMinor: 4725n });
    h.view = await h.service().view();
    const s = h.raw({ db: lostCommit('sale.finalised') });
    await s.addLine(h.line('Skæv pris'), h.op);
    await expect(s.finalise({ method: 'cash', givenMinor: 5000n }, h.op)).rejects.toThrow(/reported as failed/);
    const sale = (await s.finalise({ method: 'cash', givenMinor: 5000n }, h.op)).order.sale!;
    const [row] = await h.db.query<{ digest: string; rounding: bigint }>(
      `SELECT t.receipt_digest AS digest, p.amount_minor AS rounding FROM journal_transaction t
         JOIN transaction_payment p ON p.transaction_id = t.id AND p.payment_type = 'CASH_ROUNDING' WHERE t.id::text = $1`, [sale.transactionId]);
    expect(row!.rounding).not.toBe(0n);
    expect(sale).toMatchObject({ totalInclMinor: 4725n, cashRoundingMinor: row!.rounding, receiptDigest: row!.digest, changeMinor: null, replayed: true });
  });

  const CANCEL_CARD = 'Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Annullér denne betaling på kortterminalen.';
  it('U-T4c: a cash sale reported as failed, then a card: staff are told to cancel the card, and the sale is shown', async () => {
    const ports = countingPorts();
    const s = h.raw({ db: lostCommit('sale.finalised'), payments: ports.payments });
    await s.addLine(h.line('Te'), h.op);
    await expect(s.finalise({ method: 'cash' }, h.op)).rejects.toThrow(/reported as failed/);
    for (let i = 0; i < 2; i++) {                        // read from the journal, then from memory: the same answer
      expect(await s.finalise(CARD, h.op)).toMatchObject({
        status: 'finalised', order: { sale: { replayed: true }, noticeDa: CANCEL_CARD },
      });
    }
    // A second payment adds to what staff must do, and a declined card takes nothing away.
    const both = (await s.finalise({ method: 'cash' }, h.op)).order.noticeDa!;
    expect(both.startsWith(`${CANCEL_CARD} Ordren er allerede betalt, men`)).toBe(true);
    expect((await s.finalise({ method: 'card-manual', confirmation: 'declined' }, h.op)).order.noticeDa).toBe(both);
    expect(await s.next(h.op)).not.toHaveProperty('noticeDa');
    expect(ports.calls).toEqual(['cash']);
    expect(await count(h.db, 'journal_transaction')).toBe(1);
  });

  it('U-T4c: the receipt read fails on the retry: the next retry reads again and shows the sale', async () => {
    const lost = lostCommit('sale.finalised');
    let fail = false;
    const db: DbDriver = { ...lost, query: (async (sql: string, args?: never) => {
      if (fail && /FROM\s+rendered_receipt/i.test(sql)) { fail = false; throw new Error('the receipt read failed'); }
      return lost.query(sql, args);
    }) as DbDriver['query'] };
    const ports = countingPorts();
    const s = h.raw({ db, payments: ports.payments });
    await s.addLine(h.line('Te'), h.op);
    await expect(s.finalise(CARD, h.op)).rejects.toThrow(/reported as failed/);
    fail = true;
    await expect(s.finalise(CARD, h.op)).rejects.toThrow(/receipt read failed/);
    expect(fail).toBe(false);
    expect(await s.finalise(CARD, h.op)).toMatchObject({ status: 'finalised', order: { sale: { replayed: true } } });
    expect(ports.calls).toEqual(['card-manual']);
  });

  it('the sale itself, when the operator moves on instead: newOrder writes nothing for the sold order', async () => {
    const ports = countingPorts();
    const s = h.raw({ db: lostCommit('sale.finalised'), payments: ports.payments });
    const a = await s.addLine(h.line('Te'), h.op);
    await expect(s.finalise(CARD, h.op)).rejects.toThrow(/reported as failed/);
    const before = await h.snapshot();
    expect(await s.newOrder(h.op)).toMatchObject({ lines: [], startedAt: null });
    expect(await h.snapshot()).toBe(before);
    await refusal(s.resume(a.orderId, h.op), 'UNKNOWN_ORDER');
    expect(ports.calls).toEqual(['card-manual']);
    await inStep(s);
  });
});
