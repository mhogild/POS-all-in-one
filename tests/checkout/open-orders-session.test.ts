/**
 * U-T3b (item 6, PLAN §6) — many open orders on one register: park, resume, switch, labels, cap.
 * AC-1, AC-3, AC-4, AC-5, AC-8, AC-21 (park/resume/switch), AC-22 (no-leg clear), AC-25, and 6-A = A's own-line rule (no session watermark).
 * The restart half (AC-6) is in `open-orders-restart.test.ts`.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { OPEN_ORDER_EVENT_TYPE, PREFINAL_EVENT_TYPE } from '../../src/checkout/events';
import { listOpenOrders } from '../../src/checkout/open-orders';
import type { CheckoutService } from '../../src/checkout/service';
import type { Db, DbDriver } from '../../src/db/port';
import type { OperatorContext } from '../../src/staff';
import { closeAll, ID, LEG, uuid } from '../core/finalise-fixture';
import { count, CTX, harness, refusal, type Harness } from './checkout-fixture';

const SECOND = '018f7b00-0004-7000-8000-0000000000b1';
const CARD = { method: 'card-manual', confirmation: 'approved' } as const;
const REGISTER = { companyId: ID.company, cashRegisterId: ID.register };

let h: Harness;
beforeEach(async () => {
  h = await harness();
  await h.kit.addEmployee({ companyId: ID.company, employeeId: SECOND, empId: '1003' });
}, 120_000);
afterAll(closeAll);

const signInB = (): Promise<OperatorContext> => h.kit.signInAs({ ...REGISTER, employeeId: SECOND });
const signInA = (): Promise<OperatorContext> => h.kit.signInAs({ ...REGISTER, employeeId: ID.employee });

interface Ev { event_type: string; employee_id: string | null; payload: Record<string, unknown> }
const eventsOf = (orderId: string): Promise<Ev[]> => h.db.query<Ev>(
  `SELECT event_type, employee_id, payload::jsonb AS payload FROM journal_event WHERE payload->>'orderId' = $1 ORDER BY event_id`, [orderId]);
const discontinued = (): Promise<number> => count(h.db, `journal_event WHERE event_type = 'sale.discontinued'`);
/** The invariant of every step: the memory read is the journal read. */
const expectInStep = async (s: CheckoutService): Promise<void> => {
  expect(s.openOrders()).toEqual(await listOpenOrders(h.db, REGISTER));
};

async function secondRegister(companyId = ID.company): Promise<void> {
  await h.db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, 'R-2', 'SN-R2')`,
    [ID.registerB, companyId, ID.location]);
}

describe(`U-T3b · park and resume [${LEG}]`, () => {
  it('AC-3: park writes sale.parked with the lowest free label and the operator, and leaves an empty order', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Cappuccino', ['Havre'], 2), h.op);
    const after = await s.park(h.op);
    expect(after).toMatchObject({ status: 'open', lines: [], startedAt: null, label: null, parked: false, legs: [], remainingMinor: 0n });
    expect(after.orderId).not.toBe(a.orderId);
    expect(s.current().orderId).toBe(after.orderId);

    expect((await eventsOf(a.orderId)).at(-1)).toEqual({
      event_type: OPEN_ORDER_EVENT_TYPE.parked, employee_id: ID.employee, payload: { orderId: a.orderId, orderSeq: 2, label: '1' },
    });
    const read = s.openOrders();
    expect(read).toMatchObject({ count: 1, openValueMinor: a.totals.inclMinor, takenLegsMinor: 0n, latestStartedOrderId: a.orderId });
    expect(read.orders[0]).toEqual({
      orderId: a.orderId, label: '1', parked: true, active: false, lineCount: 1, startedAt: a.startedAt, parkedBy: ID.employee,
      openValueMinor: a.totals.inclMinor, takenLegsMinor: 0n, legs: [],
    });
    await expectInStep(s);
  });

  it('AC-3: labels — lowest free, a chosen one, one in use, one outside the preset set; an order keeps its label', async () => {
    const s = h.raw();
    await s.addLine(h.line('Te'), h.op);
    await s.park(h.op, '3');
    const two = await s.addLine(h.line('Croissant'), h.op);

    const before = await h.snapshot();
    await refusal(s.park(h.op, '3'), 'LABEL_IN_USE');
    await refusal(s.park(h.op, 'Mette'), 'UNKNOWN_LABEL');        // fixed labels only, no free text (D-588)
    expect(await h.snapshot()).toBe(before);
    expect(s.current().orderId).toBe(two.orderId);

    await s.park(h.op);
    expect(s.openOrders().orders.map((o) => o.label)).toEqual(['1', '3']);   // newest first
    expect(await s.resume(two.orderId, h.op)).toMatchObject({ orderId: two.orderId, label: '1', parked: false });
    await refusal(s.park(h.op, '2'), 'LABEL_IN_USE');              // it already has 1 (A-6)
    await s.park(h.op, '1');
    expect((await eventsOf(two.orderId)).filter((e) => e.event_type === 'sale.parked').map((e) => e.payload['label'])).toEqual(['1', '1']);
    await expectInStep(s);
  });

  it('AC-3: parking an order with no lines writes nothing', async () => {
    const s = h.raw();
    const before = await h.snapshot();
    const empty = s.current().orderId;
    expect((await s.park(h.op)).orderId).toBe(empty);
    expect((await s.newOrder(h.op)).orderId).toBe(empty);
    expect(await h.snapshot()).toBe(before);
  });

  it('AC-4/AC-25: another operator resumes with no grant; each line keeps who added it', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Cappuccino', ['Havre']), h.op);
    await s.park(h.op);
    const b = await signInB();
    const resumed = await s.resume(a.orderId, b);
    expect(resumed).toMatchObject({ orderId: a.orderId, label: '1', parked: false, lines: a.lines, totals: a.totals, startedAt: a.startedAt });
    await s.addLine(h.line('Croissant', [], 2), b);
    await s.updateLine(a.lines[0]!.orderLineId, { quantity: 2 }, b);   // raises the value: no grant

    const events = await eventsOf(a.orderId);
    expect(events.map((e) => [e.event_type, e.employee_id, e.payload['orderSeq']])).toEqual([
      [PREFINAL_EVENT_TYPE.started, ID.employee, undefined],
      [PREFINAL_EVENT_TYPE.lineAdded, ID.employee, 1],
      [OPEN_ORDER_EVENT_TYPE.parked, ID.employee, 2],
      [OPEN_ORDER_EVENT_TYPE.resumed, SECOND, 3],
      [PREFINAL_EVENT_TYPE.lineAdded, SECOND, 4],
      [OPEN_ORDER_EVENT_TYPE.lineChanged, SECOND, 5],
    ]);
    expect(events[3]!.payload).toEqual({ orderId: a.orderId, orderSeq: 3 });
    await expectInStep(s);
  });

  it('AC-4: two concurrent resumes of one order: one wins, the other is ORDER_NOT_PARKED', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    await s.park(h.op);
    const [one, two] = await Promise.allSettled([s.resume(a.orderId, h.op), s.resume(a.orderId, h.op)]);
    expect(one.status).toBe('fulfilled');
    expect(two).toMatchObject({ status: 'rejected', reason: { code: 'ORDER_NOT_PARKED' } });
    expect((await eventsOf(a.orderId)).filter((e) => e.event_type === 'sale.resumed')).toHaveLength(1);
  });

  it('a dead operator context parks, resumes and starts nothing', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    await signInB();                                               // ends A's session on this register
    const before = await h.snapshot();
    await refusal(s.park(h.op), 'NOT_SIGNED_IN');
    await refusal(s.newOrder(h.op), 'NOT_SIGNED_IN');
    await refusal(s.resume(a.orderId, h.op), 'NOT_SIGNED_IN');
    expect(await h.snapshot()).toBe(before);
  });
});

describe(`U-T3b · switching [${LEG}]`, () => {
  it('AC-5/AC-21: new order and picking another order park the active one; nothing is ever discontinued', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    const blank = await s.newOrder(h.op);
    expect(blank).toMatchObject({ lines: [], label: null });
    const b = await s.addLine(h.line('Croissant'), h.op);
    expect(b.orderId).toBe(blank.orderId);
    await s.resume(a.orderId, h.op);
    expect(s.openOrders().orders.map((o) => [o.orderId, o.label, o.parked, o.active])).toEqual([
      [b.orderId, '2', true, false], [a.orderId, '1', false, true],
    ]);
    // Adding to one order never alters another (AC-1).
    await s.addLine(h.line('Espresso'), h.op);
    expect((await s.resume(b.orderId, h.op)).lines).toEqual(b.lines);
    expect(await discontinued()).toBe(0);
    await expectInStep(s);
  });

  it('a failed sale.resumed leaves both orders parked and the till empty, as the journal says; the retry works', async () => {
    let fail = false;
    const db: DbDriver = {
      ...h.db,
      query: (sql, params) => h.db.query(sql, params),
      transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> => h.db.transaction(async (tx) => {
        const out = await fn(tx);
        if (fail && Number((await tx.query<{ n: bigint }>(`SELECT count(*) AS n FROM journal_event WHERE event_type = 'sale.resumed'`))[0]!.n) > 0) {
          throw new Error('injected');
        }
        return out;
      }),
    };
    const s = h.raw({ db });
    const a = await s.addLine(h.line('Te'), h.op);
    await s.park(h.op);
    const b = await s.addLine(h.line('Croissant'), h.op);
    fail = true;
    await expect(s.resume(a.orderId, h.op)).rejects.toThrow(/injected/);
    expect(s.current().lines).toEqual([]);
    expect(s.openOrders().orders.map((o) => [o.orderId, o.parked])).toEqual([[b.orderId, true], [a.orderId, true]]);
    await expectInStep(s);
    fail = false;
    expect((await s.resume(a.orderId, h.op)).lines).toEqual(a.lines);
    await expectInStep(s);
  });

  it.each(['resume', 'newOrder'] as const)('D-1420: an order whose lines were all removed is discontinued by %s, and the next sale keeps its own start', async (leave) => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    await s.park(h.op);
    const b = await s.addLine(h.line('Croissant'), h.op);
    await s.removeLine(b.lines[0]!.orderLineId, h.op);
    if (leave === 'resume') { await s.resume(a.orderId, h.op); await s.finalise(CARD, h.op); await s.next(h.op); }
    else await s.newOrder(h.op);
    expect((await eventsOf(b.orderId)).at(-1)).toMatchObject({
      event_type: 'sale.discontinued', employee_id: ID.employee, payload: { orderLineCount: 0, totalInclMinor: '0' },
    });
    expect(await discontinued()).toBe(1);
    const c = await s.addLine(h.line('Espresso'), h.op);
    expect(c.orderId).not.toBe(b.orderId);
    const sale = (await s.finalise(CARD, h.op)).order.sale!;
    const [row] = await h.db.query<{ started_at: Date }>('SELECT started_at FROM journal_transaction WHERE id::text = $1', [sale.transactionId]);
    const [own] = await h.db.query<{ occurred_at: Date }>(
      `SELECT occurred_at FROM journal_event WHERE event_type = 'sale.started' AND payload->>'orderId' = $1`, [c.orderId]);
    expect(row!.started_at).toEqual(own!.occurred_at);
    expect(c.startedAt!.getTime()).toBeGreaterThan(b.startedAt!.getTime());
    await expectInStep(s);
  });

  it('a finished order is left by newOrder and resume, as by next; park refuses it', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    await s.park(h.op);
    const b = await s.addLine(h.line('Croissant'), h.op);
    await s.finalise(CARD, h.op);
    await refusal(s.park(h.op), 'ORDER_LOCKED');
    expect(s.openOrders().orders.map((o) => o.orderId)).toEqual([a.orderId]);
    await refusal(s.resume(b.orderId, h.op), 'UNKNOWN_ORDER');     // sold
    expect((await s.resume(a.orderId, h.op)).orderId).toBe(a.orderId);
    expect((await eventsOf(b.orderId)).map((e) => e.event_type)).toEqual(['sale.started', 'sale.line_added']);
    await expectInStep(s);
  });
});

describe(`U-T3b · the cap and the register [${LEG}]`, () => {
  it('AC-1: one open order more than there are labels is OPEN_ORDERS_FULL, and nothing is written', async () => {
    const s = h.raw({ openOrderLabels: ['A', 'B'] });
    const a = await s.addLine(h.line('Te'), h.op);
    await s.newOrder(h.op);
    await s.addLine(h.line('Te'), h.op);
    await s.newOrder(h.op);                                        // two parked, an empty one active: still allowed
    expect(s.openOrders().orders.map((o) => o.label)).toEqual(['B', 'A']);
    const before = await h.snapshot();
    await refusal(s.addLine(h.line('Te'), h.op), 'OPEN_ORDERS_FULL');
    expect(await h.snapshot()).toBe(before);
    // Finishing one makes room, and its label is free again.
    await s.resume(a.orderId, h.op);
    await s.finalise(CARD, h.op);
    await s.next(h.op);
    await s.addLine(h.line('Croissant'), h.op);
    await s.park(h.op);
    expect(s.openOrders().orders.map((o) => o.label)).toEqual(['A', 'B']);
    await expectInStep(s);
  });

  it('the default preset set is 20 labels', async () => {
    const s = h.raw();
    for (let i = 0; i < 20; i += 1) { await s.addLine(h.line('Te'), h.op); await s.newOrder(h.op); }
    expect(s.openOrders().orders.map((o) => o.label).reverse()).toEqual(Array.from({ length: 20 }, (_, i) => String(i + 1)));
    await refusal(s.addLine(h.line('Te'), h.op), 'OPEN_ORDERS_FULL');
    await expectInStep(s);
  }, 60_000);

  it('a label set that is empty, repeated or blank is refused at construction', () => {
    for (const openOrderLabels of [[], ['1', '1'], ['1', ' ']]) expect(() => h.raw({ openOrderLabels })).toThrow(TypeError);
  });

  it('AC-1: another register cannot list or resume it (ORDER_NOT_ON_REGISTER); an unknown id is UNKNOWN_ORDER', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    await s.park(h.op);
    await secondRegister();
    const opB = await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.registerB, employeeId: ID.employee });
    const other = h.raw({}, { ...CTX, cashRegisterId: ID.registerB });
    const before = await h.snapshot();
    await other.ready();
    expect(other.openOrders()).toMatchObject({ count: 0, orders: [], latestStartedOrderId: null });
    await refusal(other.resume(a.orderId, opB), 'ORDER_NOT_ON_REGISTER');
    await refusal(other.resume(uuid(), opB), 'UNKNOWN_ORDER');
    expect(await h.snapshot()).toBe(before);
  });
});

describe(`U-T3b · own lines and the clear [${LEG}]`, () => {
  it('AC-22: a clear of own lines discontinues that order only; parked ones stay', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    await s.park(h.op);
    const b = await s.addLine(h.line('Croissant', [], 2), h.op);
    await s.clear(h.op);
    expect((await eventsOf(b.orderId)).at(-1)).toMatchObject({
      event_type: 'sale.discontinued', payload: { orderId: b.orderId, orderLineCount: 1, totalInclMinor: String(b.totals.inclMinor) },
    });
    expect(s.openOrders().orders.map((o) => o.orderId)).toEqual([a.orderId]);
    await expectInStep(s);
  });

  it('D-742: a line rung before the last park is no longer own, for its adder too; one added after it is', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    await s.park(h.op);
    await s.resume(a.orderId, h.op);
    const more = await s.addLine(h.line('Croissant'), h.op);
    const before = await h.snapshot();
    await refusal(s.removeLine(a.lines[0]!.orderLineId, h.op), 'AUTHORITY_REQUIRED');
    await refusal(s.clear(h.op), 'AUTHORITY_REQUIRED');
    expect(await h.snapshot()).toBe(before);
    await s.removeLine(more.lines[1]!.orderLineId, h.op);
    await expectInStep(s);
  });

  it('6-A = A: after a switch B can undo the line B just added, and not A\'s; when A returns A\'s own un-parked line is A\'s again', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    const b = await signInB();
    const withB = await s.addLine(h.line('Croissant'), b);
    await refusal(s.removeLine(a.lines[0]!.orderLineId, b), 'AUTHORITY_REQUIRED');
    expect((await s.removeLine(withB.lines[1]!.orderLineId, b)).lines).toEqual(a.lines);
    const a2 = await signInA();
    expect((await s.removeLine(a.lines[0]!.orderLineId, a2)).lines).toEqual([]);   // inverted from D-745: no watermark
    await expectInStep(s);
  });
});

describe(`U-T3b · finalising an order that was parked [${LEG}]`, () => {
  it('AC-8: one sale after two park and resume cycles; started_at is the first line\'s instant; the finaliser signs', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Cappuccino', ['Havre'], 2), h.op);
    await s.park(h.op);
    const b = await signInB();
    await s.resume(a.orderId, b);
    await s.addLine(h.line('Croissant'), b);
    await s.newOrder(b);
    await s.resume(a.orderId, b);
    const out = await s.finalise(CARD, b);
    expect(out.status).toBe('finalised');
    const sale = out.order.sale!;
    expect(sale.totalInclMinor).toBe(a.totals.inclMinor + 2800n);
    const rows = await h.db.query<{ id: string; started_at: Date; emp_id: string }>('SELECT id::text AS id, started_at, emp_id FROM journal_transaction');
    expect(rows).toEqual([{ id: sale.transactionId, started_at: a.startedAt, emp_id: '1003' }]);
    expect(s.openOrders().count).toBe(0);
    expect(await discontinued()).toBe(0);
    await expectInStep(s);
  });
});
