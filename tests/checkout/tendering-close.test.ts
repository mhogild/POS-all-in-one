/**
 * U-T4b (item 6, PLAN §6) — the payment that closes an open order: one sale with the taken legs first, each paid-by its
 * taker (AC-18, D-643), only the closing cash leg rounded (AC-17, D-612), the checks under the counter lock inside the
 * finalisation (D-744), and item 4's whole-order `finalise` as the same path. The crash cases are in `tendering-crash.test.ts`.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { createCategory } from '../../src/catalogue/categories';
import { createProduct, setVariantPrice, updateProduct } from '../../src/catalogue/products';
import { OPEN_ORDER_EVENT_TYPE } from '../../src/checkout/events';
import { legPaymentLinks } from '../../src/checkout/open-orders';
import type { LegOutcome, TakeLegRequest } from '../../src/checkout/orders';
import { cashPort, manualCardPort, type CashTender, type ManualCardTender, type PaymentPort, type TenderRequest } from '../../src/checkout/payment';
import type { CheckoutDeps, CheckoutService } from '../../src/checkout/service';
import { evenShares } from '../../src/checkout/tendering';
import { uuidv7 } from '../../src/checkout/ids';
import { asEventId, type EventId, type EventType } from '../../src/contract/types';
import type { Db, DbDriver } from '../../src/db/port';
import { createDrawerService } from '../../src/drawer/service';
import type { DrawerClosedV1 } from '../../src/drawer/types';
import { appendDrawerClosed } from '../../src/journal/day-end-events';
import { append } from '../../src/journal/repository';
import { closeAll, ID, LEG } from '../core/finalise-fixture';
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
  await createProduct(h.db, ID.company, { categoryId: category.id, name: 'Lille pris', priceInclMinor: 1025n });
  h.view = await h.service().view();
}, 120_000);
afterAll(closeAll);

const leg = (minor: bigint | 'remaining', tender: TenderRequest = CARD, legId = uuidv7()): TakeLegRequest => ({
  legId, target: { kind: 'order' }, amount: minor === 'remaining' ? { kind: 'remaining' } : { kind: 'amount', minor }, tender,
});
const asB = (): ReturnType<Harness['kit']['signInAs']> => h.kit.signInAs({ ...REGISTER, employeeId: SECOND });
async function orderOf(name: string, overrides: Partial<CheckoutDeps> = {}): Promise<{ s: CheckoutService; orderId: string; saleEventId: string }> {
  const s = h.raw(overrides);
  const o = await s.addLine(h.line(name), h.op);
  const saleEventId = (await h.db.query<{ id: string }>(`SELECT payload->>'saleEventId' AS id FROM journal_event WHERE event_type = 'sale.started'`))[0]!.id;
  return { s, orderId: o.orderId, saleEventId };
}
const finalised = (out: LegOutcome): Extract<LegOutcome, { status: 'finalised' }> => {
  expect(out.status).toBe('finalised');
  return out as Extract<LegOutcome, { status: 'finalised' }>;
};
const notRecorded = (out: LegOutcome): Extract<LegOutcome, { status: 'approved-not-recorded' }> => {
  expect(out.status).toBe('approved-not-recorded');
  return out as Extract<LegOutcome, { status: 'approved-not-recorded' }>;
};
const payments = (transactionId: string): Promise<{ nr: string; payment_type: string; amount: string; emp_id: string }[]> => h.db.query(
  'SELECT nr, payment_type, amount_minor::text AS amount, emp_id FROM transaction_payment WHERE transaction_id = $1 ORDER BY nr::int', [transactionId]);
const counter = async (): Promise<string> =>
  (await h.db.query<{ v: string }>('SELECT next_value::text AS v FROM consecutive_number_counter WHERE company_id = $1', [ID.company]))[0]?.v ?? 'none';

describe(`U-T4b · the closing leg is one sale with every payment [${LEG}]`, () => {
  it('47,25 in two, card by A then cash by B: three payments, each paid-by its taker, one receipt, the card leg linked to nr 1', async () => {
    const ports = countingPorts();
    const { s, orderId, saleEventId } = await orderOf('Skæv pris', { payments: ports.payments });
    const shares = evenShares(4725n, 2);
    const first = leg(shares[0]!);
    await s.takeLeg(first, h.op);
    const b = await asB();
    const out = finalised(await s.takeLeg(leg('remaining', { method: 'cash', givenMinor: 5000n }, uuidv7()), b));
    expect(out.sale).toMatchObject({ replayed: false, totalInclMinor: 4725n, cashRoundingMinor: 25n, changeMinor: 2650n });
    expect(out).toMatchObject({ order: { orderId, remainingMinor: 0n, status: 'finalised' } });
    expect(await payments(saleEventId)).toEqual([
      { nr: '1', payment_type: 'CARD_MANUAL', amount: '2350', emp_id: '1002' },
      { nr: '2', payment_type: 'CASH', amount: '2350', emp_id: '1003' },
      { nr: '3', payment_type: 'CASH_ROUNDING', amount: '25', emp_id: '1003' },
    ]);
    expect((await h.db.query<{ emp_id: string }>('SELECT emp_id FROM journal_transaction WHERE id::text = $1', [saleEventId]))[0]!.emp_id).toBe('1003');
    expect((await h.db.query<{ employee_id: string }>('SELECT employee_id FROM journal_event WHERE event_type = $1', ['sale.finalised']))[0]!.employee_id).toBe(SECOND);
    for (const word of ['Kort', 'Kontant', 'Afrunding']) expect(out.sale.receiptText).toContain(word);
    expect(await legPaymentLinks(h.db, { companyId: ID.company, saleEventId: saleEventId as EventId })).toEqual([
      { legEventId: expect.any(String) as string, legId: first.legId, transactionId: saleEventId, paymentNr: '1' }]);
    expect(ports.calls).toEqual(['card-manual', 'cash']);
    expect(s.openOrders().count).toBe(0);
  });

  it('the closing leg is asked for what is left, not the order, with its leg id as the key', async () => {
    const seen: { due: bigint; legId: string | null | undefined }[] = [];
    const cash = cashPort();
    const spy: PaymentPort<ManualCardTender> = { method: 'card-manual', tender: (r, c) => { seen.push({ due: c.dueInclMinor, legId: c.legId }); return manualCardPort().tender(r, c); } };
    const { s } = await orderOf('Skæv pris', { payments: { cash, 'card-manual': spy } });
    await s.takeLeg(leg(2000n, CASH), h.op);
    const closing = leg('remaining');
    finalised(await s.takeLeg(closing, h.op));
    expect(seen).toEqual([{ due: 2725n, legId: closing.legId }]);
  });

  it('cash first, then card: no rounding, and the cash leg keeps its taker', async () => {
    const { s, saleEventId } = await orderOf('Skæv pris');
    await s.takeLeg(leg(2350n, CASH), h.op);
    const b = await asB();
    const out = finalised(await s.takeLeg(leg(2375n), b));
    expect(out.sale.cashRoundingMinor).toBeNull();
    expect(await payments(saleEventId)).toEqual([
      { nr: '1', payment_type: 'CASH', amount: '2350', emp_id: '1002' },
      { nr: '2', payment_type: 'CARD_MANUAL', amount: '2375', emp_id: '1003' },
    ]);
  });

  it('a closing cash leg under 50 øre is a rounding-only close: no CASH row, the rounding closes the sale', async () => {
    const { s, saleEventId } = await orderOf('Lille pris');
    await s.takeLeg(leg(1000n), h.op);
    const out = finalised(await s.takeLeg(leg('remaining', CASH), h.op));
    expect(out.sale).toMatchObject({ totalInclMinor: 1025n, cashRoundingMinor: 25n });
    expect(await payments(saleEventId)).toEqual([
      { nr: '1', payment_type: 'CARD_MANUAL', amount: '1000', emp_id: '1002' },
      { nr: '2', payment_type: 'CASH_ROUNDING', amount: '25', emp_id: '1002' },
    ]);
  });

  it('a declined closing leg writes nothing and draws no number; the same leg id retries', async () => {
    const { s } = await orderOf('Skæv pris');
    await s.takeLeg(leg(2000n), h.op);
    const before = await h.snapshot();
    const closing = leg('remaining', NO_CARD);
    expect(await s.takeLeg(closing, h.op)).toMatchObject({ status: 'declined', order: { remainingMinor: 2725n } });
    expect(await h.snapshot()).toBe(before);
    finalised(await s.takeLeg({ ...closing, tender: CARD }, h.op));
  });

  it('the sale carries the add-time snapshot after the catalogue was edited (AC-7)', async () => {
    const { s } = await orderOf('Skæv pris');
    const view = await s.view();
    const product = view.categories.flatMap((c) => c.products).find((p) => p.name === 'Skæv pris')!;
    await s.takeLeg(leg(2000n), h.op);
    await updateProduct(h.db, ID.company, product.productId, { name: 'Omdøbt' });
    await setVariantPrice(h.db, ID.company, product.variants[0]!.variantId, 9900n);
    const out = finalised(await s.takeLeg(leg('remaining'), h.op));
    expect(out.sale.totalInclMinor).toBe(4725n);
    expect(out.sale.receiptText).toContain('Skæv pris');
    expect(out.sale.receiptText).not.toContain('Omdøbt');
    expect((await payments(out.sale.transactionId)).map((p) => p.amount)).toEqual(['2000', '2725']);
  });
});

describe(`U-T4b · item 4's finalise is the same path [${LEG}]`, () => {
  it('on an order with a taken leg it takes only what is left, and the leg keeps its taker', async () => {
    const seen: bigint[] = [];
    const spy: PaymentPort<ManualCardTender> = { method: 'card-manual', tender: (r, c) => { seen.push(c.dueInclMinor); return manualCardPort().tender(r, c); } };
    const { s, saleEventId } = await orderOf('Skæv pris', { payments: { cash: cashPort(), 'card-manual': spy } });
    await s.takeLeg(leg(3000n), h.op);
    const b = await asB();
    const out = await s.finalise(CARD, b);
    expect(out).toMatchObject({ status: 'finalised', order: { sale: { replayed: false, totalInclMinor: 4725n } } });
    expect(seen).toEqual([3000n, 1725n]);
    expect(await payments(saleEventId)).toEqual([
      { nr: '1', payment_type: 'CARD_MANUAL', amount: '3000', emp_id: '1002' },
      { nr: '2', payment_type: 'CARD_MANUAL', amount: '1725', emp_id: '1003' },
    ]);
  });

  it('a retry of the whole-order finalise is answered with the sale, no port', async () => {
    const ports = countingPorts();
    const { s } = await orderOf('Skæv pris', { payments: ports.payments });
    await s.takeLeg(leg(3000n), h.op);
    const sale = (await s.finalise(CARD, h.op)).order.sale!;
    expect((await s.finalise(CARD, h.op)).order.sale).toEqual({ ...sale, replayed: true });
    expect(ports.calls).toEqual(['card-manual', 'card-manual']);
  });

  it('against another instance\'s part payment: refused before the port, the part payment is on the sale, nothing is overcharged', async () => {
    const ports = countingPorts();
    const { s, saleEventId } = await orderOf('Skæv pris', { payments: ports.payments });
    const rival = h.raw();
    await rival.ready();
    await rival.takeLeg(leg(3000n), h.op);
    const before = await h.snapshot();
    const e = await refusal(s.finalise(CARD, h.op), 'ORDER_CHANGED');
    expect(e.messageDa).toContain('Annullér denne betaling');
    expect(ports.calls).toEqual([]);
    expect(await h.snapshot()).toBe(before);
    const out = await s.finalise(CARD, h.op);   // the order now shows the part payment
    expect(out.order.sale!.totalInclMinor).toBe(4725n);
    expect((await payments(saleEventId)).map((p) => p.amount)).toEqual(['3000', '1725']);
  });

  it('item 4 as before for an order with no leg: one tender, the whole due, replay and error codes', async () => {
    const { s, saleEventId } = await orderOf('Skæv pris');
    await refusal(s.finalise({ method: 'bitcoin' } as never, h.op), 'INVALID_TENDER');
    const out = await s.finalise({ method: 'cash', givenMinor: 5000n }, h.op);
    expect(out.order.sale).toMatchObject({ cashRoundingMinor: 25n, changeMinor: 300n, replayed: false });
    expect(await payments(saleEventId)).toEqual([
      { nr: '1', payment_type: 'CASH', amount: '4700', emp_id: '1002' },
      { nr: '2', payment_type: 'CASH_ROUNDING', amount: '25', emp_id: '1002' },
    ]);
  });
});

/** The real driver, with `between` run in the sale's own transaction right after it takes the counter lock. */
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
const put = (tx: Db, eventType: EventType, payload: unknown): Promise<unknown> => append(tx, {
  eventId: asEventId(uuidv7()), ...REGISTER, locationId: ID.location, employeeId: SECOND, eventType,
  occurredAt: new Date('2026-06-01T09:30:00.000Z'), payload, schemaVersion: 1, saftEventType: eventType, saftPredefinedBasicId: null,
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
const noSale = async (before: string): Promise<void> => {
  expect(await count(h.db, 'journal_transaction')).toBe(0);
  expect(await counter()).toBe(before);   // the number drawn inside the refused sale is rolled back
};

describe(`U-T4b · D-744: the closing payment approved, but not recorded [${LEG}]`, () => {
  it('LEG_ALREADY_TAKEN: another call recorded this leg id under the lock; the sale is rolled back whole', async () => {
    const closing = leg('remaining');
    const at = { orderId: '', saleEventId: '' };
    const ports = countingPorts();
    const { s, orderId, saleEventId } = await orderOf('Skæv pris', { payments: ports.payments, db: underTheLock((tx) => put(tx, OPEN_ORDER_EVENT_TYPE.tenderTaken,
      { ...at, orderSeq: 2, legId: closing.legId, paymentType: 'CARD_MANUAL', amountMinor: '4725' })) });
    Object.assign(at, { orderId, saleEventId });
    const nr = await counter();
    const out = notRecorded(await s.takeLeg(closing, h.op));
    expect(out).toMatchObject({ reason: 'LEG_ALREADY_TAKEN', paymentType: 'CARD_MANUAL', amountMinor: 4725n });
    expect(out.reasonDa).toBe('Delbetalingen var allerede registreret, så der er betalt to gange. Annullér denne betaling på kortterminalen.');
    await noSale(nr);
  });

  it('ORDER_CHANGED: another leg was written under the lock; nothing is recorded, the order shows it, the number is not burnt', async () => {
    const at = { orderId: '', saleEventId: '' };
    const { s, orderId, saleEventId } = await orderOf('Skæv pris', { db: underTheLock((tx) => put(tx, OPEN_ORDER_EVENT_TYPE.tenderTaken,
      { ...at, orderSeq: 2, legId: uuidv7(), paymentType: 'CASH', amountMinor: '3000' })) });
    Object.assign(at, { orderId, saleEventId });
    const nr = await counter();
    const out = notRecorded(await s.takeLeg(leg('remaining', CASH), h.op));
    expect(out).toMatchObject({ reason: 'ORDER_CHANGED', paymentType: 'CASH', amountMinor: 4725n });
    expect(out.reasonDa).toBe('Ordren blev ændret imens, så betalingen er ikke registreret. Giv kontantbeløbet tilbage.');
    await noSale(nr);
    expect(await count(h.db, `journal_event WHERE event_type = 'sale.tender_taken'`)).toBe(0);   // the rolled-back write is gone too
  });

  it('SALE_SETTLED: another instance sold the order while the port was asked; finaliseSale replayed its sale, which is not this call\'s', async () => {
    const rival = h.raw();
    const card = manualCardPort();
    let charges = 0;
    const slow: PaymentPort<ManualCardTender> = {
      method: 'card-manual',
      tender: async (r, c) => { charges += 1; const out = await card.tender(r, c); await rival.ready(); await rival.finalise(CASH, h.op); return out; },
    };
    const { s } = await orderOf('Skæv pris', { payments: { cash: cashPort(), 'card-manual': slow } });
    const closing = leg('remaining');
    const out = notRecorded(await s.takeLeg(closing, h.op));
    expect(out).toMatchObject({ reason: 'SALE_SETTLED', paymentType: 'CARD_MANUAL', amountMinor: 4725n, order: { remainingMinor: 0n } });
    expect(out.reasonDa).toBe('Ordren var allerede betalt, så beløbet hører ikke til noget salg. Annullér denne betaling på kortterminalen.');
    expect(await count(h.db, 'journal_transaction')).toBe(1);   // the rival's, once
    // A retry cannot tell its own close from the rival's: staff are told what to check, never "paid".
    const e = await refusal(s.takeLeg(closing, h.op), 'ORDER_LOCKED');
    expect(e.messageDa).toBe('Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Annullér denne betaling på kortterminalen.');
    expect(charges).toBe(1);
  });

  it('U-T4c: SALE_SETTLED for a whole-order finalise is CHECK_PAYMENT, and the order keeps what to undo', async () => {
    const rival = h.raw();
    const card = manualCardPort();
    const slow: PaymentPort<ManualCardTender> = {
      method: 'card-manual',
      tender: async (r, c) => { const out = await card.tender(r, c); await rival.ready(); await rival.finalise(CASH, h.op); return out; },
    };
    const { s } = await orderOf('Skæv pris', { payments: { cash: cashPort(), 'card-manual': slow } });
    const e = await refusal(s.finalise(CARD, h.op), 'CHECK_PAYMENT');
    expect(e.messageDa).toBe('Ordren var allerede betalt, så beløbet hører ikke til noget salg. Annullér denne betaling på kortterminalen.');
    expect(s.current().noticeDa).toBe(e.messageDa);
    expect(await count(h.db, 'journal_transaction')).toBe(1);
    expect(await s.next(h.op)).not.toHaveProperty('noticeDa');
  });

  it('DRAWER_CLOSED: the drawer closed under the lock; the cash goes back and the sale is not written', async () => {
    const drawer = createDrawerService({
      ...REGISTER, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => new Date('2026-06-01T08:00:00.000Z'), standardFloatMinor: null,
    });
    const { payload } = await drawer.openDrawer(h.op, { floatMinor: 80000n });
    const { s } = await orderOf('Skæv pris', { db: underTheLock((tx) => closeDrawer(tx, payload.sessionId)), requireDrawerSession: true });
    const nr = await counter();
    const out = notRecorded(await s.takeLeg(leg('remaining', CASH), h.op));
    expect(out).toMatchObject({ reason: 'DRAWER_CLOSED', paymentType: 'CASH', amountMinor: 4725n });
    expect(out.reasonDa).toBe('Kassen blev lukket imens, så betalingen er ikke registreret. Giv kontantbeløbet tilbage, åbn kassen, og tag betalingen igen.');
    await noSale(nr);
  });

  it('a rounding-only cash close that is refused says nothing about giving cash back: none was taken', async () => {
    const { s: first, orderId, saleEventId } = await orderOf('Lille pris');
    await first.takeLeg(leg(1000n), h.op);
    const at = { orderId, saleEventId };
    const s = h.raw({ db: underTheLock((tx) => put(tx, OPEN_ORDER_EVENT_TYPE.tenderTaken,
      { ...at, orderSeq: 3, legId: uuidv7(), paymentType: 'CASH', amountMinor: '50' })) });
    await s.ready();
    const out = notRecorded(await s.takeLeg(leg('remaining', CASH), h.op));
    expect(out).toMatchObject({ reason: 'ORDER_CHANGED', paymentType: 'CASH', amountMinor: 25n });
    expect(out.reasonDa).toBe('Ordren blev ændret imens, så betalingen er ikke registreret.');
  });

  it('a rounding-only cash close that finaliseSale refuses says the same', async () => {
    const bad: PaymentPort<CashTender> = { method: 'cash', tender: (r, c) => cashPort().tender(r, { ...c, dueInclMinor: c.dueInclMinor - 1n }) };
    const { s: t } = await orderOf('Lille pris', { payments: { cash: bad, 'card-manual': manualCardPort() } });
    await t.takeLeg(leg(1000n), h.op);
    expect((await refusal(t.takeLeg(leg('remaining', CASH), h.op), 'FINALISE_REFUSED')).messageDa)
      .toBe('Salget kunne ikke registreres, så betalingen er ikke registreret.');
  });

  it('a rounding-only cash close with money handed over (given above 0) is told to give it back', async () => {
    const bad: PaymentPort<CashTender> = { method: 'cash', tender: (r, c) => cashPort().tender(r, { ...c, dueInclMinor: c.dueInclMinor - 1n }) };
    const { s } = await orderOf('Lille pris', { payments: { cash: bad, 'card-manual': manualCardPort() } });
    await s.takeLeg(leg(1000n), h.op);
    expect((await refusal(s.takeLeg(leg('remaining', { method: 'cash', givenMinor: 100n }), h.op), 'FINALISE_REFUSED')).messageDa)
      .toBe('Salget kunne ikke registreres, så betalingen er ikke registreret. Giv kontantbeløbet tilbage.');
  });

  it('the same refusals reach item 4\'s finalise as errors with the same undo text', async () => {
    const at = { orderId: '', saleEventId: '' };
    const { s, orderId, saleEventId } = await orderOf('Skæv pris', { db: underTheLock((tx) => put(tx, OPEN_ORDER_EVENT_TYPE.tenderTaken,
      { ...at, orderSeq: 2, legId: uuidv7(), paymentType: 'CASH', amountMinor: '3000' })) });
    Object.assign(at, { orderId, saleEventId });
    const e = await refusal(s.finalise(CARD, h.op), 'ORDER_CHANGED');
    expect(e.messageDa).toBe('Ordren blev ændret imens, så betalingen er ikke registreret. Annullér denne betaling på kortterminalen.');
    expect(await count(h.db, 'journal_transaction')).toBe(0);
  });

  it('a refusal by finaliseSale after the approval says the money is on no record, and the order can be paid again', async () => {
    const card = manualCardPort();
    let wrong = true;
    const off: PaymentPort<ManualCardTender> = {   // approves more than it was asked, so the payments do not add up
      method: 'card-manual',
      tender: (r, c) => card.tender(r, wrong ? { ...c, dueInclMinor: c.dueInclMinor + 50n } : c),
    };
    const { s } = await orderOf('Skæv pris', { payments: { cash: cashPort(), 'card-manual': off } });
    const nr = await counter();
    const e = await refusal(s.finalise(CARD, h.op), 'FINALISE_REFUSED');
    expect(e.messageDa).toBe('Salget kunne ikke registreres, så betalingen er ikke registreret. Annullér denne betaling på kortterminalen.');
    await noSale(nr);
    await refusal(s.takeLeg(leg('remaining'), h.op), 'FINALISE_REFUSED');
    wrong = false;
    finalised(await s.takeLeg(leg('remaining'), h.op));
  });
});

describe(`U-T4b · a leg on an order that is already sold [${LEG}]`, () => {
  it('the retry of the closing leg is answered with the sale and takes no payment; a new leg is not "paid"', async () => {
    const ports = countingPorts();
    const { s } = await orderOf('Skæv pris', { payments: ports.payments });
    await s.takeLeg(leg(2000n), h.op);
    const closing = leg('remaining');
    const sale = finalised(await s.takeLeg(closing, h.op)).sale;
    const retry = finalised(await s.takeLeg(closing, h.op));
    expect(retry.sale).toEqual({ ...sale, replayed: true });
    expect(ports.calls).toHaveLength(2);

    // Judged by what the sale holds: two card payments are recorded, so a third card leg may be one of them. Check, with the amounts.
    const second = await refusal(s.takeLeg(leg(2725n), h.op), 'ORDER_LOCKED');
    expect(second.messageDa).toMatch(/^Ordren er allerede betalt, men det kan ikke ses, om denne betaling er en af dem, der er registreret på salget \(kort 20,00.*, kort 27,25.*\)\. Hvis der er trukket mere på kortterminalen end det, så annullér den ekstra betaling\.$/);
    // No cash is recorded, so cash offered now is certainly on no record.
    expect((await refusal(s.takeLeg(leg('remaining', CASH), h.op), 'ORDER_LOCKED')).messageDa)
      .toBe('Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Giv kontantbeløbet tilbage.');
    expect((await refusal(s.takeLeg(leg('remaining', NO_CARD), h.op), 'ORDER_LOCKED')).messageDa).toBe('Ordren er allerede betalt.');
    await refusal(s.takeLeg({ ...closing, tender: CASH }, h.op), 'LEG_ID_REUSED');   // the same id for another type
    expect(ports.calls).toHaveLength(2);
    expect(await count(h.db, 'journal_transaction')).toBe(1);
  });

  it('the retry of a leg the journal holds on the sale is answered with the sale, not as a new payment', async () => {
    const ports = countingPorts();
    const { s } = await orderOf('Skæv pris', { payments: ports.payments });
    const first = leg(2000n);
    await s.takeLeg(first, h.op);
    finalised(await s.takeLeg(leg('remaining'), h.op));
    expect(await s.takeLeg(first, h.op)).toMatchObject({ status: 'finalised', sale: { replayed: true } });
    expect(ports.calls).toHaveLength(2);
  });

  it('whole-order finalise as the closer: a leg id after it is a new payment', async () => {
    const { s } = await orderOf('Skæv pris');
    await s.finalise(CARD, h.op);
    await refusal(s.takeLeg(leg('remaining'), h.op), 'ORDER_LOCKED');
  });

  it('closed by card, then cash offered under a new id: the sale holds no cash, so it is certainly on no record', async () => {
    const { s } = await orderOf('Skæv pris');
    finalised(await s.takeLeg(leg('remaining'), h.op));
    expect((await refusal(s.takeLeg(leg('remaining', { method: 'cash', givenMinor: 5000n }), h.op), 'ORDER_LOCKED')).messageDa)
      .toBe('Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Giv kontantbeløbet tilbage.');
  });

  it('closed by cash, then a card offered under a new id: the sale holds no card, so it is certainly on no record', async () => {
    const { s } = await orderOf('Skæv pris');
    finalised(await s.takeLeg(leg('remaining', CASH), h.op));
    expect((await refusal(s.takeLeg(leg('remaining'), h.op), 'ORDER_LOCKED')).messageDa)
      .toBe('Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Annullér denne betaling på kortterminalen.');
  });

  it('a card part and a cash close, then another card: it may be the part again, so staff compare with the recorded amount', async () => {
    const { s } = await orderOf('Skæv pris');
    await s.takeLeg(leg(2350n), h.op);
    finalised(await s.takeLeg(leg('remaining', CASH), h.op));
    const e = await refusal(s.takeLeg(leg(2350n), h.op), 'ORDER_LOCKED');
    expect(e.messageDa).toMatch(/\(kort 23,50.*\)\. Hvis der er trukket mere på kortterminalen end det, så annullér den ekstra betaling\.$/);
    expect(e.messageDa).not.toContain('Annullér denne');
  });

  it('closed by another instance: the same rule, read from the sale', async () => {
    const { s } = await orderOf('Skæv pris');
    const rival = h.raw();
    await rival.ready();
    await rival.finalise(CASH, h.op);
    expect((await refusal(s.takeLeg(leg('remaining'), h.op), 'ORDER_LOCKED')).messageDa)
      .toBe('Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Annullér denne betaling på kortterminalen.');
    expect((await refusal(s.takeLeg(leg('remaining', CASH), h.op), 'ORDER_LOCKED')).messageDa)
      .toMatch(/\(kontant 47,00.*, afrunding 0,25.*\)\. Hvis der er kommet mere i kassen end det, så giv det ekstra beløb tilbage\.$/);
  });
});
