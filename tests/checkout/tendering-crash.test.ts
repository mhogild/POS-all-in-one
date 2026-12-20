/**
 * U-T4b (item 6, PLAN §6) — S-T2's kill points K2 to K5 against the real code: a service that dies is replaced by one
 * rebuilt over the SAME database (D-640), then the closing leg is retried. Invariants: the order's lines are on one sale or
 * still open, a payment is charged once, the consecutive numbers have no gap, and every payment keeps its taker's `empId`.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { createCategory } from '../../src/catalogue/categories';
import { createProduct } from '../../src/catalogue/products';
import { listOpenOrders } from '../../src/checkout/open-orders';
import type { LegOutcome, TakeLegRequest } from '../../src/checkout/orders';
import type { TenderRequest } from '../../src/checkout/payment';
import type { CheckoutDeps, CheckoutService } from '../../src/checkout/service';
import { uuidv7 } from '../../src/checkout/ids';
import type { Db, DbDriver } from '../../src/db/port';
import { closeAll, ID, LEG } from '../core/finalise-fixture';
import { createOperatorKit } from '../support/operator';
import { count, countingPorts, harness, refusal, type Harness } from './checkout-fixture';

const SECOND = '018f7b00-0004-7000-8000-0000000000b1';
const CARD = { method: 'card-manual', confirmation: 'approved' } as const;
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
/** A new service with a new, empty operator registry: nothing but the database is carried over. */
async function restart(overrides: Partial<CheckoutDeps> = {}): Promise<{ s: CheckoutService; signIn: (employeeId: string) => ReturnType<Harness['kit']['signInAs']> }> {
  const kit = createOperatorKit(h.db, new Date('2026-06-01T10:00:00.000Z'));
  const s = h.raw({ sessions: kit.registry, ...overrides });
  await s.ready();
  return { s, signIn: (employeeId) => kit.signInAs({ ...REGISTER, employeeId }) };
}
const counter = async (): Promise<string> =>
  (await h.db.query<{ v: string }>('SELECT next_value::text AS v FROM consecutive_number_counter WHERE company_id = $1', [ID.company]))[0]?.v ?? 'none';
const payments = (): Promise<{ nr: string; payment_type: string; amount: string; emp_id: string }[]> => h.db.query(
  'SELECT nr, payment_type, amount_minor::text AS amount, emp_id FROM transaction_payment ORDER BY nr::int');
const sales = (): Promise<{ nr: string }[]> => h.db.query('SELECT nr FROM journal_transaction ORDER BY nr::int');
const finalised = (out: LegOutcome): Extract<LegOutcome, { status: 'finalised' }> => {
  expect(out.status).toBe('finalised');
  return out as Extract<LegOutcome, { status: 'finalised' }>;
};

/** Commits the first transaction that has written `table`, then reports it as failed: a connection lost during the commit. */
function lostCommit(table: string): DbDriver {
  let armed = true;
  return {
    ...h.db,
    query: (sql, params) => h.db.query(sql, params),
    transaction: async (fn) => {
      let wrote = false;
      const out = await h.db.transaction(async (tx) => {
        const res = await fn(tx);
        wrote = armed && (await tx.query(`SELECT 1 FROM ${table}`)).length > 0;
        return res;
      });
      if (wrote) { armed = false; throw new Error('injected: commit reported as failed'); }
      return out;
    },
  };
}
/** The first insert into `journal_transaction` fails, so the whole finalisation rolls back with the number it drew. */
function failingSale(): DbDriver {
  let armed = true;
  return {
    ...h.db,
    query: (sql, params) => h.db.query(sql, params),
    transaction: (fn) => h.db.transaction((tx) => {
      const fake: Db = {
        query: ((sql: string, params?: unknown[]) => {
          if (armed && /INSERT INTO journal_transaction/.test(sql)) { armed = false; throw new Error('injected: the sale fails before commit'); }
          return tx.query(sql, params);
        }) as Db['query'],
        transaction: (f) => f(fake),
      };
      return fn(fake);
    }),
  };
}

describe(`U-T4b · kill points around the payments [${LEG}]`, () => {
  it('K2: the leg commits and the answer is lost; the rebuilt service answers the retry without a payment', async () => {
    const ports = countingPorts();
    const s = h.raw({ db: lostCommit('journal_event WHERE event_type = \'sale.tender_taken\''), payments: ports.payments });
    const o = await s.addLine(h.line('Skæv pris'), h.op);
    const first = leg(2350n);
    await expect(s.takeLeg(first, h.op)).rejects.toThrow(/reported as failed/);
    const { s: again, signIn } = await restart({ payments: ports.payments });
    const a = await signIn(ID.employee);
    expect(await again.takeLeg(first, a)).toMatchObject({ status: 'taken', order: { orderId: o.orderId, remainingMinor: 2375n } });
    expect(ports.calls).toEqual(['card-manual']);
    expect(again.openOrders()).toEqual(await listOpenOrders(h.db, REGISTER));
  });

  it('K3: the closing leg is approved and the sale fails before it commits; the number is not burnt, the leg untaken, and the retry closes with the same number', async () => {
    const ports = countingPorts();
    const s = h.raw({ db: failingSale(), payments: ports.payments });
    await s.addLine(h.line('Skæv pris'), h.op);
    await s.takeLeg(leg(2350n), h.op);
    const nr = await counter();
    const closing = leg('remaining', CASH);
    await expect(s.takeLeg(closing, h.op)).rejects.toThrow(/fails before commit/);
    expect(await counter()).toBe(nr);
    expect(await sales()).toEqual([]);
    expect(s.openOrders()).toMatchObject({ count: 1, takenLegsMinor: 2350n });

    const { s: again, signIn } = await restart({ payments: ports.payments });
    const b = await signIn(SECOND);
    expect(again.openOrders()).toMatchObject({ count: 1, takenLegsMinor: 2350n });
    const out = finalised(await again.takeLeg(closing, b));
    expect(out.sale).toMatchObject({ nr, replayed: false, cashRoundingMinor: 25n });
    expect(await sales()).toEqual([{ nr }]);
    expect(await payments()).toEqual([
      { nr: '1', payment_type: 'CARD_MANUAL', amount: '2350', emp_id: '1002' },
      { nr: '2', payment_type: 'CASH', amount: '2350', emp_id: '1003' },
      { nr: '3', payment_type: 'CASH_ROUNDING', amount: '25', emp_id: '1003' },
    ]);
    expect(await count(h.db, 'transaction_line')).toBe(1);
    expect(again.openOrders().count).toBe(0);
    expect(ports.calls).toEqual(['card-manual', 'cash', 'cash']);   // nothing was journalled for the closing leg, so it is asked again (item 4's known gap)
  });

  it('K4: the sale commits and the call fails; the retry is answered as this order\'s sale, takes no payment, and a restart does not charge another order', async () => {
    const ports = countingPorts();
    const s = h.raw({ db: lostCommit('journal_transaction'), payments: ports.payments });
    const o = await s.addLine(h.line('Lille pris'), h.op);
    await s.takeLeg(leg(1000n), h.op);
    const closing = leg('remaining', CASH);
    await expect(s.takeLeg(closing, h.op)).rejects.toThrow(/reported as failed/);
    const [{ nr }] = (await sales()) as [{ nr: string }];
    expect(await counter()).toBe(String(BigInt(nr) + 1n));

    const retry = finalised(await s.takeLeg(closing, h.op));
    expect(retry).toMatchObject({ order: { orderId: o.orderId }, sale: { nr, replayed: true, totalInclMinor: 1025n, cashRoundingMinor: 25n } });
    expect(ports.calls).toEqual(['card-manual', 'cash']);
    expect(await payments()).toEqual([
      { nr: '1', payment_type: 'CARD_MANUAL', amount: '1000', emp_id: '1002' },
      { nr: '2', payment_type: 'CASH_ROUNDING', amount: '25', emp_id: '1002' },
    ]);

    const { s: again, signIn } = await restart({ payments: ports.payments });
    expect(again.openOrders().count).toBe(0);
    await refusal(again.takeLeg(closing, await signIn(ID.employee)), 'EMPTY_ORDER');   // the sold order is not there to be charged again
    expect(ports.calls).toEqual(['card-manual', 'cash']);
    expect(await sales()).toEqual([{ nr }]);
  });

  it('K5: the answer is lost after the call returned; the same leg id again is the sale, replayed, and no payment', async () => {
    const ports = countingPorts();
    const { s } = { s: h.raw({ payments: ports.payments }) };
    await s.addLine(h.line('Skæv pris'), h.op);
    await s.takeLeg(leg(2350n, CASH), h.op);
    const closing = leg('remaining');
    const sale = finalised(await s.takeLeg(closing, h.op)).sale;
    expect(finalised(await s.takeLeg(closing, h.op)).sale).toEqual({ ...sale, replayed: true });
    expect(ports.calls).toEqual(['cash', 'card-manual']);
    expect(await sales()).toEqual([{ nr: sale.nr }]);
  });

  it('item 4\'s finalise on an order rebuilt with a payment takes only the rest, by the employee who finalises', async () => {
    const ports = countingPorts();
    const s = h.raw({ payments: ports.payments });
    await s.addLine(h.line('Skæv pris'), h.op);
    await s.takeLeg(leg(3000n), h.op);
    const { s: again, signIn } = await restart({ payments: ports.payments });
    const out = await again.finalise(CARD, await signIn(SECOND));
    expect(out.order.sale).toMatchObject({ totalInclMinor: 4725n, replayed: false });
    expect(await payments()).toEqual([
      { nr: '1', payment_type: 'CARD_MANUAL', amount: '3000', emp_id: '1002' },
      { nr: '2', payment_type: 'CARD_MANUAL', amount: '1725', emp_id: '1003' },
    ]);
    expect(ports.calls).toEqual(['card-manual', 'card-manual']);
  });

  it.each(['takeLeg', 'finalise'] as const)('K4 with an option line (%s): each option is its own journal line, and the retry still shows the sale', async (how) => {
    const ports = countingPorts();
    const s = h.raw({ db: lostCommit('journal_transaction'), payments: ports.payments });
    const o = await s.addLine(h.line('Cappuccino', ['Havre']), h.op);
    const closing = leg('remaining');
    const close = (): Promise<unknown> => (how === 'takeLeg' ? s.takeLeg(closing, h.op) : s.finalise(CARD, h.op));
    await expect(close()).rejects.toThrow(/reported as failed/);
    const retry = await close();
    const sale = how === 'takeLeg' ? finalised(retry as LegOutcome).sale : (retry as { order: { sale: unknown } }).order.sale;
    expect(sale).toMatchObject({ totalInclMinor: o.totals.inclMinor, replayed: true });
    expect(ports.calls).toEqual(['card-manual']);
    expect(await sales()).toHaveLength(1);
    expect(await count(h.db, 'transaction_line')).toBeGreaterThan(o.lines.length);   // the option is a line of its own
  });

  it('K4 then the same terminal charge confirmed again under a new leg id: staff are told to check, never to cancel the payment that paid', async () => {
    const ports = countingPorts();
    const s = h.raw({ db: lostCommit('journal_transaction'), payments: ports.payments });
    await s.addLine(h.line('Skæv pris'), h.op);
    await expect(s.takeLeg(leg('remaining'), h.op)).rejects.toThrow(/reported as failed/);
    const e = await refusal(s.takeLeg(leg('remaining'), h.op), 'ORDER_LOCKED');
    expect(e.messageDa).toMatch(/\(kort 47,25.*\)\. Hvis der er trukket mere på kortterminalen end det/);   // one card payment is recorded: compare
    expect(e.messageDa).not.toContain('Annullér denne');
    expect(ports.calls).toEqual(['card-manual']);
  });

  it('a closing leg id of a sold order is not put on the next customer\'s order', async () => {
    const ports = countingPorts();
    const s = h.raw({ payments: ports.payments });
    await s.addLine(h.line('Skæv pris'), h.op);
    const x = leg('remaining');
    finalised(await s.takeLeg(x, h.op));
    await s.next(h.op);
    const next = await s.addLine(h.line('Lille pris'), h.op);
    const e = await refusal(s.takeLeg(x, h.op), 'ORDER_LOCKED');
    expect(e.messageDa).toBe('Betalingen hører til en anden ordre, som er betalt og registreret. Den er ikke lagt på denne.');
    expect(ports.calls).toEqual(['card-manual']);
    expect(s.current()).toMatchObject({ orderId: next.orderId, status: 'open' });
    expect(await sales()).toHaveLength(1);
  });

  it.each(['open', 'cleared'] as const)('a card approved for an order whose sale rolled back, offered again on another order (the first is %s)', async (state) => {
    const ports = countingPorts();
    const s = h.raw({ db: failingSale(), payments: ports.payments });
    const a = await s.addLine(h.line('Skæv pris'), h.op);
    const x = leg('remaining');
    await expect(s.takeLeg(x, h.op)).rejects.toThrow(/fails before commit/);
    expect(await sales()).toEqual([]);
    if (state === 'open') await s.park(h.op); else await s.clear(h.op);
    const b = await s.addLine(h.line('Lille pris'), h.op);
    const e = await refusal(s.takeLeg(x, h.op), 'ORDER_LOCKED');
    expect(e.messageDa).toBe(state === 'open'
      ? 'Betalingen er ikke registreret, og pengene er taget. Åbn den ordre, den hører til, og registrér betalingen dér uden at tage pengene igen.'
      : 'Betalingen er ikke registreret, og den ordre, den hørte til, er ryddet. Annullér denne betaling på kortterminalen.');
    expect(e.messageDa).not.toContain('allerede betalt');
    expect(ports.calls).toEqual(['card-manual']);
    expect(s.current()).toMatchObject({ orderId: b.orderId, status: 'open' });
    expect(a.orderId).not.toBe(b.orderId);
  });
});
