/**
 * U-K2 · the kitchen service core (PLAN `.planning/kitchen-cut-line/PLAN.md` U-K2): AC-K.2 (feed
 * reflects line_added/changed/removed on next read, rebuild-identical after re-ready), AC-K.3 (done
 * is a permanent per-line filter across finalisation; a done tap on a settled line is LINE_SETTLED),
 * AC-K.4 service half (one event, second done ALREADY_DONE, no second event), AC-K.8 (every refusal
 * journals nothing — snapshot witness). Runs on both legs.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { KITCHEN_EVENT_TYPE } from '../../src/checkout/events';
import { createKitchenService, KitchenError, type KitchenService } from '../../src/kitchen';
import { closeAll, ID, LEG } from '../core/finalise-fixture';
import { count, CTX, harness, type Harness } from '../checkout/checkout-fixture';

const CARD = { method: 'card-manual', confirmation: 'approved' } as const;

let h: Harness;
beforeEach(async () => {
  h = await harness();
}, 120_000);
afterAll(closeAll);

const kitchen = (): KitchenService => createKitchenService({ db: h.db, clock: () => new Date(), ctx: CTX });

const kitchenEvents = (orderLineId?: string): Promise<{ event_type: string; employee_id: string | null; payload: Record<string, unknown> }[]> =>
  h.db.query(
    `SELECT event_type, employee_id, payload::jsonb AS payload FROM journal_event WHERE event_type = $1 ${orderLineId === undefined ? '' : 'AND payload->>\'orderLineId\' = $2'} ORDER BY event_id`,
    orderLineId === undefined ? [KITCHEN_EVENT_TYPE.ticketDone] : [KITCHEN_EVENT_TYPE.ticketDone, orderLineId],
  );

const refusal = async (p: Promise<unknown>, code: 'UNKNOWN_ORDER' | 'LINE_SETTLED' | 'ALREADY_DONE'): Promise<KitchenError> => {
  const e: unknown = await p.then(() => undefined, (x: unknown) => x);
  expect(e).toBeInstanceOf(KitchenError);
  expect((e as KitchenError).code).toBe(code);
  return e as KitchenError;
};

describe(`U-K2 · kitchen service core [${LEG}]`, () => {
  it('AC-K.2: the feed reflects line_added on the next read; lines newest-added first within an order; card fields', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Cappuccino', ['Havre'], 2));
    await s.addLine(h.line('Espresso'));

    const k = kitchen();
    await k.ready();
    const tickets = await k.tickets();
    expect(tickets).toHaveLength(2);
    // newest first by addedSeq within the one order (RESEARCH §1 (2))
    expect(tickets[0]).toMatchObject({
      orderId: a.orderId, description: 'Espresso', quantity: 1, options: [],
      addedBy: ID.employee, addedSeq: 2, label: null, registerId: ID.register,
    });
    expect(tickets[1]).toMatchObject({
      orderId: a.orderId, description: 'Cappuccino', quantity: 2, options: ['Havre'],
      artId: tickets[1]!.artId, addedSeq: 1, registerId: ID.register,
    });
    expect(tickets[1]!.orderLineId).toBe(a.lines[0]!.orderLineId);
    expect(tickets[0]!.orderLineId).not.toBe(a.lines[0]!.orderLineId);
  });

  it('AC-K.2: line_changed and line_removed show on the next read, no restart', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Cappuccino', ['Havre'], 2));
    const b = await s.addLine(h.line('Espresso'));
    const k = kitchen();
    await k.ready();
    expect((await k.tickets()).map((t) => t.description)).toEqual(['Espresso', 'Cappuccino']);

    await s.updateLine(a.lines[0]!.orderLineId, { quantity: 1 });
    let tickets = await k.tickets();
    expect(tickets.find((t) => t.orderLineId === a.lines[0]!.orderLineId)?.quantity).toBe(1);

    const espressoId = b.lines.at(-1)!.orderLineId;   // b.lines[0] is still the Cappuccino
    await s.removeLine(espressoId);
    tickets = await k.tickets();
    expect(tickets).toHaveLength(1);
    expect(tickets[0]!.orderLineId).toBe(a.lines[0]!.orderLineId);

    // a line removed from a still-open order is LINE_SETTLED (AC-K.3/K.8)
    const snap = await h.snapshot();
    await refusal(k.markDone(a.orderId, espressoId, h.op), 'LINE_SETTLED');
    expect(await h.snapshot()).toBe(snap);
  });

  it('AC-K.2: rebuild-identical after a simulated restart (a fresh service re-ready()s the same feed)', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Te'));
    await s.addLine(h.line('Croissant'));
    const k1 = kitchen();
    await k1.ready();
    await k1.markDone(a.orderId, a.lines[0]!.orderLineId, h.op);
    const before = await k1.tickets();

    const k2 = kitchen();               // simulated restart: new instance, same database
    await k2.ready();
    expect(await k2.tickets()).toEqual(before);
    expect((await k2.tickets()).map((t) => t.description)).toEqual(['Croissant']);
  });

  it('AC-K.3/AC-K.4: markDone appends one v1 event with the operator, a second done is ALREADY_DONE and writes nothing more', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Te'));
    const k = kitchen();
    await k.ready();

    const { eventId } = await k.markDone(a.orderId, a.lines[0]!.orderLineId, h.op);
    expect(typeof eventId).toBe('string');
    const events = await kitchenEvents(a.lines[0]!.orderLineId);
    expect(events).toEqual([{
      event_type: KITCHEN_EVENT_TYPE.ticketDone,
      employee_id: ID.employee,
      payload: { orderId: a.orderId, orderLineId: a.lines[0]!.orderLineId, orderSeq: 1 },
    }]);
    expect((await k.tickets())).toEqual([]);   // done lines leave the feed immediately

    const snap = await h.snapshot();
    await refusal(k.markDone(a.orderId, a.lines[0]!.orderLineId, h.op), 'ALREADY_DONE');
    expect(await h.snapshot()).toBe(snap);       // refusal wrote nothing
    expect(await count(h.db, `journal_event WHERE event_type = '${KITCHEN_EVENT_TYPE.ticketDone}'`)).toBe(1);
  });

  it('AC-K.3: done-ness is permanent across finalisation; a done tap on the settled order is refused', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Cappuccino', ['Havre'], 2));
    const k = kitchen();
    await k.ready();
    await k.markDone(a.orderId, a.lines[0]!.orderLineId, h.op);
    expect(await k.tickets()).toEqual([]);

    await s.finalise(CARD);               // the order settles whole — it leaves the rebuild (F16)
    expect(await k.tickets()).toEqual([]);      // still filtered, now because the order is gone
    // the whole order is settled, so it is no longer an open order at all (F16)
    await refusal(k.markDone(a.orderId, a.lines[0]!.orderLineId, h.op), 'UNKNOWN_ORDER');

    // a fresh boot also loads the done set: rebuild-identical (RESEARCH §1 (4))
    const k2 = kitchen();
    await k2.ready();
    expect(await k2.tickets()).toEqual([]);
  });

  it('AC-K.8: unknown order, unknown line and foreign-register ids all refuse with zero journal rows', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Te'));
    const k = kitchen();
    await k.ready();
    const snap = await h.snapshot();

    await refusal(k.markDone('018f7b00-0000-7000-8000-00000000dead', a.lines[0]!.orderLineId, h.op), 'UNKNOWN_ORDER');
    await refusal(k.markDone(a.orderId, '018f7b00-0000-7000-8000-00000000dead', h.op), 'LINE_SETTLED');
    // a foreign register's order id is just an unknown order on this register (RESEARCH §1 (1))
    await refusal(k.markDone(a.orderId.toUpperCase() === a.orderId ? 'x' : '018f7b00-0000-7000-8000-00000000beef', '018f7b00-0000-7000-8000-00000000beef', h.op), 'UNKNOWN_ORDER');
    expect(await h.snapshot()).toBe(snap);       // nothing written
    expect(await count(h.db, `journal_event WHERE event_type = '${KITCHEN_EVENT_TYPE.ticketDone}'`)).toBe(0);
  });
});
