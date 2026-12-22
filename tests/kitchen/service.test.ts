/**
 * U-K2 · the kitchen service core (PLAN `.planning/kitchen-cut-line/PLAN.md` U-K2): AC-K.2 (feed
 * reflects line_added/changed/removed on next read, rebuild-identical after re-ready), AC-K.3 (done
 * is a permanent per-line filter across finalisation; a done tap on a settled line is LINE_SETTLED),
 * AC-K.4 service half (one event, second done ALREADY_DONE, no second event), AC-K.8 (every refusal
 * journals nothing — snapshot witness). Runs on both legs.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { KITCHEN_EVENT_TYPE, OPEN_ORDER_EVENT_TYPE } from '../../src/checkout/events';
import { finaliseSale } from '../../src/core/finalise';
import { asPaymentType, type EventType } from '../../src/contract/types';
import { append } from '../../src/journal/repository';
import { createKitchenService, KitchenError, type KitchenService } from '../../src/kitchen';
import { aSale, closeAll, deps, eventId, ID, LEG, STANDARD_RATE, uuid } from '../core/finalise-fixture';
import { count, CTX, harness, type Harness } from '../checkout/checkout-fixture';

const CARD = { method: 'card-manual', confirmation: 'approved' } as const;

let h: Harness;
beforeEach(async () => {
  h = await harness();
}, 120_000);
afterAll(closeAll);

const kitchen = (): KitchenService => createKitchenService({ db: h.db, clock: () => new Date(), ctx: CTX, sessions: h.kit.registry });

const kitchenEvents = (orderLineId?: string): Promise<{ event_type: string; employee_id: string | null; payload: Record<string, unknown> }[]> =>
  h.db.query(
    `SELECT event_type, employee_id, payload::jsonb AS payload FROM journal_event WHERE event_type = $1 ${orderLineId === undefined ? '' : 'AND payload->>\'orderLineId\' = $2'} ORDER BY event_id`,
    orderLineId === undefined ? [KITCHEN_EVENT_TYPE.ticketDone] : [KITCHEN_EVENT_TYPE.ticketDone, orderLineId],
  );

const refusal = async (p: Promise<unknown>, code: 'UNKNOWN_ORDER' | 'LINE_SETTLED' | 'ALREADY_DONE' | 'NOT_SIGNED_IN'): Promise<KitchenError> => {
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

  it('AC-K.4: two markDone calls started together give one event and one ALREADY_DONE (each call is one serial step)', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Te'));
    const k = kitchen();
    await k.ready();
    const line = a.lines[0]!.orderLineId;
    const both = await Promise.allSettled([k.markDone(a.orderId, line, h.op), k.markDone(a.orderId, line, h.op)]);
    expect(both.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect((both[1] as PromiseRejectedResult).reason).toMatchObject({ code: 'ALREADY_DONE' });
    expect(await kitchenEvents(line)).toHaveLength(1);
  });

  it('addedAt is the journal time of the line, also for a line added to an order the feed has already shown', async () => {
    const s = h.service();
    const k = kitchen();
    await k.ready();
    const journalled = async (): Promise<Map<string, Date>> => new Map((await h.db.query<{ id: string; at: Date }>(
      "SELECT payload->>'orderLineId' AS id, occurred_at AS at FROM journal_event WHERE event_type = 'sale.line_added'")).map((r) => [r.id, r.at]));
    for (const [name, lines] of [['Te', 1], ['Croissant', 2]] as const) {
      await s.addLine(h.line(name));
      const tickets = await k.tickets();
      expect(tickets).toHaveLength(lines);
      const at = await journalled();
      for (const t of tickets) expect(t.addedAt, t.description).toEqual(at.get(t.orderLineId));
    }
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
    // the whole order is settled (F16): a done tap on it is LINE_SETTLED, not UNKNOWN_ORDER (AC-K.3)
    const snap = await h.snapshot();
    await refusal(k.markDone(a.orderId, a.lines[0]!.orderLineId, h.op), 'LINE_SETTLED');
    expect(await h.snapshot()).toBe(snap);

    // a fresh boot also loads the done set: rebuild-identical (RESEARCH §1 (4))
    const k2 = kitchen();
    await k2.ready();
    expect(await k2.tickets()).toEqual([]);
  });

  it('AC-K.8: unknown order and unknown line refuse with zero journal rows', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Te'));
    const k = kitchen();
    await k.ready();
    const snap = await h.snapshot();

    await refusal(k.markDone('018f7b00-0000-7000-8000-00000000dead', a.lines[0]!.orderLineId, h.op), 'UNKNOWN_ORDER');
    await refusal(k.markDone(a.orderId, '018f7b00-0000-7000-8000-00000000dead', h.op), 'LINE_SETTLED');
    expect(await h.snapshot()).toBe(snap);       // nothing written
    expect(await count(h.db, `journal_event WHERE event_type = '${KITCHEN_EVENT_TYPE.ticketDone}'`)).toBe(0);
  });

  it('AC-K.8: a REAL order of another register is UNKNOWN_ORDER here — snapshot unchanged, no kitchen rows', async () => {
    await h.db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, 'R-2', 'SN-R2')`,
      [ID.registerB, ID.company, ID.location]);
    const ctxB = { ...CTX, cashRegisterId: ID.registerB };
    const opB = await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.registerB, employeeId: ID.employee });
    const b = await h.raw({}, ctxB).addLine(h.line('Te'), opB);
    const k = kitchen();                                         // register A's kitchen
    await k.ready();
    expect(await k.tickets()).toEqual([]);                       // B's order is not on A's feed
    const snap = await h.snapshot();
    await refusal(k.markDone(b.orderId, b.lines[0]!.orderLineId, h.op), 'UNKNOWN_ORDER');
    expect(await h.snapshot()).toBe(snap);
    expect(await count(h.db, `journal_event WHERE event_type = '${KITCHEN_EVENT_TYPE.ticketDone}'`)).toBe(0);
  });

  it('S-1: attribution comes from the session only — look-alike, foreign-register, idle and ended contexts are NOT_SIGNED_IN, zero rows', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Te'));
    const k = kitchen();
    await k.ready();
    // Sessions journal their own staff.* sign-in/out rows (including a queued idle sign-out), so the witness is
    // "no kitchen row and no sale.* / other row changed", i.e. everything that is not staff.*.
    const witness = (): Promise<unknown[]> => h.db.query(`SELECT * FROM journal_event WHERE event_type NOT LIKE 'staff.%' ORDER BY event_id`);

    await h.db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, 'R-2', 'SN-R2')`,
      [ID.registerB, ID.company, ID.location]);
    const opB = await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.registerB, employeeId: ID.employee });
    const ended = await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.register, employeeId: ID.employee });
    const idle = await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.register, employeeId: ID.employee });   // ends `ended` (switched)
    h.kit.advance(3600);                                                                                                  // idles `idle`
    const before = await witness();

    await refusal(k.markDone(a.orderId, a.lines[0]!.orderLineId, { employeeId: ID.employee } as never), 'NOT_SIGNED_IN');   // look-alike
    await refusal(k.markDone(a.orderId, a.lines[0]!.orderLineId, opB), 'NOT_SIGNED_IN');                                    // foreign register
    await refusal(k.markDone(a.orderId, a.lines[0]!.orderLineId, ended), 'NOT_SIGNED_IN');
    await refusal(k.markDone(a.orderId, a.lines[0]!.orderLineId, idle), 'NOT_SIGNED_IN');

    expect(await witness()).toEqual(before);
    expect(await count(h.db, `journal_event WHERE event_type = '${KITCHEN_EVENT_TYPE.ticketDone}'`)).toBe(0);
  });

  it('idempotent replay: ready() twice on one instance gives the same done set and feed', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Te'));
    await s.addLine(h.line('Croissant'));
    const k = kitchen();
    await k.ready();
    await k.markDone(a.orderId, a.lines[0]!.orderLineId, h.op);
    const first = await k.tickets();
    await k.ready();
    expect(await k.tickets()).toEqual(first);
    await k.ready();
    expect(await k.tickets()).toEqual(first);
    await refusal(k.markDone(a.orderId, a.lines[0]!.orderLineId, h.op), 'ALREADY_DONE');
  });

  it('ready() is register-scoped: a kitchen.ticket_done journalled on register B does not hide register A\'s line', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Te'));
    // a ticket_done row for the SAME line id, but on register B
    await h.db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, 'R-2', 'SN-R2')`,
      [ID.registerB, ID.company, ID.location]);
    await h.db.transaction((tx) => append(tx, {
      eventId: eventId('b77'), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.registerB, employeeId: ID.employee,
      eventType: KITCHEN_EVENT_TYPE.ticketDone, occurredAt: new Date('2026-06-01T09:30:00.000Z'),
      payload: { orderId: a.orderId, orderLineId: a.lines[0]!.orderLineId, orderSeq: 1 }, schemaVersion: 1,
      saftEventType: KITCHEN_EVENT_TYPE.ticketDone, saftPredefinedBasicId: null,
    }));
    const k = kitchen();
    await k.ready();
    expect((await k.tickets()).map((t) => t.orderLineId)).toEqual([a.lines[0]!.orderLineId]);
    await k.markDone(a.orderId, a.lines[0]!.orderLineId, h.op);   // not ALREADY_DONE
  });

  it('AC-K.3: a line already paid by a split part on a still-open order is LINE_SETTLED; its sibling stays open', async () => {
    const s = h.service();
    await s.addLine(h.line('Te'));
    const a = await s.addLine(h.line('Croissant'));
    const [l1, l2] = [a.lines[0]!, a.lines[1]!];
    const part = eventId('c01');
    // U-T5 (declaring a part through the service) is not built: journal the declaration directly, then pay it
    // with a real finaliseSale, as tests/checkout/open-orders.test.ts does.
    await h.db.transaction((tx) => append(tx, {
      eventId: eventId('c02'), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.employee,
      eventType: OPEN_ORDER_EVENT_TYPE.partDeclared as EventType, occurredAt: new Date('2026-06-01T09:40:00.000Z'),
      payload: { orderId: a.orderId, orderSeq: 3, partKey: uuid(), saleEventId: String(part), lines: [{ orderLineId: l1.orderLineId, qnt: '1.000000' }] },
      schemaVersion: 1, saftEventType: OPEN_ORDER_EVENT_TYPE.partDeclared, saftPredefinedBasicId: null,
    }));
    await finaliseSale(h.db, deps(), aSale({
      eventId: part, transAmntInMinor: 3500n, transAmntExMinor: 2800n,
      lines: [{ nr: '1', lineId: l1.orderLineId, lineType: 'article', description: 'Te', lineAmntInMinor: 3500n, lineAmntExMinor: 2800n, qnt: '1.000000', artId: 'COFFEE', taxRule: STANDARD_RATE }],
      payments: [{ nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 3500n, empId: '1002', curCode: null, exchRt: null, digitalPaymentRef: null, label: 'Kort' }],
    }));
    const k = kitchen();
    await k.ready();
    expect((await k.tickets()).map((t) => t.orderLineId)).toEqual([l2.orderLineId]);   // the paid line left the feed
    const snap = await h.snapshot();
    await refusal(k.markDone(a.orderId, l1.orderLineId, h.op), 'LINE_SETTLED');
    expect(await h.snapshot()).toBe(snap);
    await k.markDone(a.orderId, l2.orderLineId, h.op);              // the unpaid sibling is still markable
  });

  it('D-1467: the feed caches the open-orders rebuild keyed by journal count — an unchanged count is one COUNT query, growth rebuilds, markDone always rebuilds fresh', async () => {
    const s = h.service();
    const a = await s.addLine(h.line('Cappuccino', ['Havre'], 2));
    // a db wrapper that records every query, so the poll's cost is observable
    const queries: string[] = [];
    const orig = h.db.query.bind(h.db);
    const spied = { query: <T,>(sql: string, params?: unknown[]) => { queries.push(sql); return orig<T>(sql, params); }, transaction: h.db.transaction.bind(h.db) };
    const k = createKitchenService({ db: spied, clock: () => new Date(), ctx: CTX, sessions: h.kit.registry });
    await k.ready();

    queries.length = 0;
    const first = await k.tickets();                       // count + rebuild + addedAt load
    expect(first).toHaveLength(1);
    const firstCost = queries.length;
    expect(firstCost).toBeGreaterThan(1);

    queries.length = 0;
    const second = await k.tickets();                      // journal unchanged: exactly the COUNT
    expect(second.map((t) => t.orderLineId)).toEqual(first.map((t) => t.orderLineId));
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('count(*)');

    await s.addLine(h.line('Espresso'));                    // growth invalidates
    queries.length = 0;
    const third = await k.tickets();
    expect(third).toHaveLength(2);
    expect(queries.length).toBeGreaterThan(1);

    // markDone always rebuilds fresh and its own append invalidates the cache (D-1467)
    queries.length = 0;
    await k.markDone(a.orderId, first[0]!.orderLineId, h.op);
    expect(queries.length).toBeGreaterThan(1);            // the fresh rebuild ran inside markDone
    queries.length = 0;
    const after = await k.tickets();
    expect(after).toHaveLength(1);                        // the done line is gone
    expect(queries.length).toBeGreaterThan(1);           // the cache was invalidated by the append
  });
});
