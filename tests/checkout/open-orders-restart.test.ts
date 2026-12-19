/**
 * U-T3b (item 6, PLAN §6) — AC-6 at PLAN A-1's reading: drop the service and every in-memory structure, the operator
 * registry included, build a new one over the same database, and the open orders come back from the journal alone.
 * A real till restart loses the in-memory database, and the orders with it (D-640, D-733).
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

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

    // AC-7/AC-8: finalised whole from the rebuilt snapshot, keeping the original start.
    const out = await again.finalise(CARD, op);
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

  it('D-745: no line rung before the restart is own, not even for the one who rang it; a new one is', async () => {
    const s = h.raw();
    const a = await s.addLine(h.line('Te'), h.op);
    const { s: again, signIn } = await restart();
    const op = await signIn(ID.employee);
    await refusal(again.removeLine(a.lines[0]!.orderLineId, op), 'AUTHORITY_REQUIRED');
    await refusal(again.clear(op), 'AUTHORITY_REQUIRED');
    const more = await again.addLine(h.line('Croissant'), op);
    expect((await again.removeLine(more.lines[1]!.orderLineId, op)).lines).toEqual(a.lines);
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

  it('an order the journal holds a payment for is never charged whole, edited or cleared; it can be parked', async () => {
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
    await refusal(again.finalise(CARD, op), 'ORDER_TENDERING');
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
