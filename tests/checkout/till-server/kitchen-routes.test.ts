/**
 * U-K3 (item 8) — the kitchen screen's two routes over real HTTP: AC-K.1 (the feed), AC-K.3 (409 on a settled line),
 * AC-K.4 (the done tap), AC-K.7 (both are bearer routes), AC-K.8 (a refusal writes nothing).
 * The exact route table is pinned in `server.test.ts` and `tests/till/server/session-routes.test.ts`, the event names in
 * `tests/checkout/kitchen-event-migration.test.ts`.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { KitchenTicketDto, KitchenTicketsDto, OrderDto, StaffTilesDto, TillViewDto } from '../../../apps/till/shared/api';
import { ROUTES } from '../../../apps/till/server/routes';
import { uuidv7 } from '../../../src/checkout/ids';
import { events, finalise, get, journalRows, post, signInAs, simpleLine, staffId, startTestTill, useToken, type Res, type TestTill } from './helpers';

const TICKETS = '/api/kitchen/tickets';
const DONE = '/api/kitchen/tickets/done';
const CARD = { method: 'card-manual', confirmation: 'approved' } as const;

let t: TestTill;
beforeEach(async () => { t = await startTestTill(); }, 120_000);
afterEach(async () => { vi.restoreAllMocks(); await t.close(); });

const add = async (quantity = 1): Promise<OrderDto> => {
  const r = await post(t.port, '/api/order/lines', { ...(await simpleLine(t.port)), quantity });
  expect(r.status).toBe(200);
  return r.json as OrderDto;
};
const feed = async (): Promise<KitchenTicketDto[]> => {
  const r = await get(t.port, TICKETS);
  expect(r.status).toBe(200);
  return (r.json as KitchenTicketsDto).tickets;
};
const bodyOf = (k: Pick<KitchenTicketDto, 'orderId' | 'orderLineId'>): { orderId: string; orderLineId: string } => ({ orderId: k.orderId, orderLineId: k.orderLineId });
const done = (body: unknown, extra: Record<string, string | undefined> = {}): Promise<Res> => post(t.port, DONE, body, extra);
const code = (r: Res): string => (r.json as { code: string }).code;
const nameOf = async (id: string): Promise<string> =>
  ((await get(t.port, '/api/staff/tiles')).json as StaffTilesDto).tiles.find((x) => x.employeeId === id)!.displayName;

/** One unsettled line on a second register of the same shop, journalled as that register would have. */
async function lineOnOtherRegister(mine: KitchenTicketDto): Promise<{ orderId: string; orderLineId: string }> {
  const other = randomUUID();
  const { companyId, locationId } = t.till.ctx;
  await t.till.db.query('INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, $4, $5)',
    [other, companyId, locationId, 'DEV-TILL-2', 'DEV-SN-2']);
  const foreign = { orderId: uuidv7(), orderLineId: uuidv7() };
  for (const type of ['sale.started', 'sale.line_added']) {
    await t.till.db.query(
      `INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
       SELECT $1, company_id, location_id, $2, employee_id, event_type, occurred_at,
              replace(replace(payload::text, $3, $4), $5, $6)::jsonb, schema_version, saft_event_type
         FROM journal_event WHERE event_type = $7 AND payload->>'orderId' = $3`,
      [uuidv7(), other, mine.orderId, foreign.orderId, mine.orderLineId, foreign.orderLineId, type]);
  }
  return foreign;
}

describe('U-K3 · the kitchen routes', () => {
  it('AC-K.7: both routes exist and both are bearer routes; only the poll is validate-only (D-1466)', () => {
    const kitchen = ROUTES.filter((r) => r.path.startsWith('/api/kitchen'));
    expect(kitchen.map((r) => [r.method, r.path, r.auth])).toEqual([['GET', TICKETS, 'bearer'], ['POST', DONE, 'bearer']]);
    expect(kitchen.map((r) => r.validateOnly === true)).toEqual([true, false]);   // the poll never refreshes the session
  });

  it('AC-K.1: one ticket per unsettled line, exactly these fields, newest first; no price, payment or employee id', async () => {
    expect(await feed()).toEqual([]);
    await add(2);
    const order = await add();
    const tickets = await feed();
    const staff1 = staffId(t.till, 'staff-1');
    expect(tickets.map((k) => k.orderLineId)).toEqual([order.lines[1]!.orderLineId, order.lines[0]!.orderLineId]);
    expect(tickets[1]).toEqual({
      orderId: order.orderId, orderLineId: order.lines[0]!.orderLineId, label: null, artId: expect.any(String),
      description: order.lines[0]!.description, quantity: 2, options: [], addedByName: await nameOf(staff1), addedSeq: 1,
      addedAt: expect.any(String), registerId: t.till.ctx.cashRegisterId,
    });
    const [row] = await t.till.db.query<{ occurred_at: Date }>(
      "SELECT occurred_at FROM journal_event WHERE event_type = 'sale.line_added' AND payload->>'orderLineId' = $1", [tickets[1]!.orderLineId]);
    expect(tickets[1]!.addedAt).toBe(row!.occurred_at.toISOString());   // the journal's time, on every read
    expect((await feed())[1]!.addedAt).toBe(tickets[1]!.addedAt);
    expect(JSON.stringify(tickets)).not.toContain(staff1);
  });

  it('AC-K.1: the card carries the order’s label and the names of the chosen options, on a parked order too', async () => {
    const view = (await get(t.port, '/api/view')).json as TillViewDto;
    const product = view.categories.flatMap((c) => c.products).find((p) => p.available && p.modifierGroups.some((g) => g.options.length > 0))!;
    // one option from every required group, plus the first of the first group
    const chosen = [...new Set([product.modifierGroups.find((g) => g.options.length > 0)!, ...product.modifierGroups.filter((g) => g.required)])].map((g) => g.options[0]!);
    const r = await post(t.port, '/api/order/lines', {
      productId: product.productId, variantId: product.defaultVariantId, optionIds: chosen.map((o) => o.optionId), quantity: 1,
    });
    expect(r.status).toBe(200);
    expect((await post(t.port, '/api/orders/park', { label: '7' })).status).toBe(200);
    const [k] = await feed();
    expect(k).toMatchObject({ label: '7', quantity: 1 });
    expect([...k!.options].sort()).toEqual(chosen.map((o) => o.name).sort());
  });

  it('AC-K.1: a line on another register is not on this feed, and a done tap on it is the bytes of an unknown order', async () => {
    await add();
    const [mine] = await feed();
    const foreign = await lineOnOtherRegister(mine!);
    expect((await feed()).map((k) => k.orderLineId)).toEqual([mine!.orderLineId]);
    const before = await journalRows(t.till);
    const onOther = await done(foreign);
    const unknown = await done({ orderId: uuidv7(), orderLineId: uuidv7() });
    expect([onOther.status, onOther.text]).toEqual([404, unknown.text]);
    expect([unknown.status, code(unknown)]).toEqual([404, 'ORDER_NOT_ON_REGISTER']);
    expect(await journalRows(t.till)).toBe(before);
  });

  it('AC-K.4: a done tap journals one event for the operator of the token, and the line leaves the feed', async () => {
    await add();
    await add();
    const [newest, oldest] = await feed();
    useToken(t.port, (await signInAs(t.port, t.till, 'staff-2')).token);   // not the one who took the order; no manager needed
    const r = await done(bodyOf(newest!));
    expect(r.status).toBe(200);
    expect(await t.till.db.query("SELECT event_id::text AS id, employee_id, cash_register_id, payload::jsonb AS payload FROM journal_event WHERE event_type = 'kitchen.ticket_done'"))
      .toEqual([{
        id: (r.json as { eventId: string }).eventId, employee_id: staffId(t.till, 'staff-2'), cash_register_id: t.till.ctx.cashRegisterId,
        payload: { orderId: newest!.orderId, orderLineId: newest!.orderLineId, orderSeq: 2 },
      }]);
    expect((await feed()).map((k) => k.orderLineId)).toEqual([oldest!.orderLineId]);
  });

  it('AC-K.4: the same request sent twice is one event and the same answer; a second tap is 409 ALREADY_DONE', async () => {
    await add();
    const [k] = await feed();
    const key = { 'idempotency-key': randomUUID() };
    const first = await done(bodyOf(k!), key);
    const again = await done(bodyOf(k!), key);
    expect([first.status, again.status, again.text]).toEqual([200, 200, first.text]);
    const before = await journalRows(t.till);
    const second = await done(bodyOf(k!));
    expect([second.status, code(second)]).toEqual([409, 'ALREADY_DONE']);
    expect((second.json as { messageDa: string }).messageDa).toMatch(/færdig/);
    expect(await journalRows(t.till)).toBe(before);
    expect(await events(t.till, 'kitchen.ticket_done')).toBe(1);
  });

  // That each call is one serial step is proven in tests/kitchen/service.test.ts; over HTTP the taps rarely overlap.
  it('AC-K.4: two done taps at the same moment give one event and one 409', async () => {
    await add();
    const [k] = await feed();
    const both = await Promise.all([done(bodyOf(k!)), done(bodyOf(k!))]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(code(both.find((r) => r.status === 409)!)).toBe('ALREADY_DONE');
    expect(await events(t.till, 'kitchen.ticket_done')).toBe(1);
  });

  it('the service waits for the till’s shared runner: a done tap started inside another step runs after it', async () => {
    await add();
    const [k] = await feed();
    let release!: () => void;
    const held = t.till.serial(() => new Promise<void>((resolve) => { release = resolve; }));
    const tap = done(bodyOf(k!));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await events(t.till, 'kitchen.ticket_done')).toBe(0);
    release();
    await held;
    expect((await tap).status).toBe(200);
  });

  it('AC-K.3: a paid order leaves the feed, and a done tap on its line is 409 LINE_SETTLED with nothing written', async () => {
    await add();
    const [k] = await feed();
    expect((await finalise(t.port, CARD)).status).toBe(200);
    expect(await feed()).toEqual([]);
    const before = await journalRows(t.till);
    const r = await done(bodyOf(k!));
    expect([r.status, code(r)]).toEqual([409, 'LINE_SETTLED']);
    expect((r.json as { messageDa: string }).messageDa).toMatch(/betalt/);
    expect(await journalRows(t.till)).toBe(before);
  });

  it('AC-K.8: anything but exactly { orderId, orderLineId } is a 400 before the service, with nothing written', async () => {
    await add();
    const [k] = await feed();
    const good = bodyOf(k!);
    const spy = vi.spyOn(t.till.kitchen, 'markDone');
    const before = await journalRows(t.till);
    for (const body of [
      {}, [], null, 'x', { orderId: good.orderId }, { orderLineId: good.orderLineId }, { ...good, orderId: 1 }, { ...good, orderLineId: 'x' },
      { ...good, orderId: good.orderId.toUpperCase() }, { ...good, employeeId: staffId(t.till, 'manager') },
      { ...good, cashRegisterId: randomUUID() }, { ...good, orderSeq: 1 },
    ]) {
      const r = await done(body);
      expect([r.status, code(r)], JSON.stringify(body)).toEqual([400, 'BAD_REQUEST']);
    }
    expect(spy).not.toHaveBeenCalled();
    expect(await journalRows(t.till)).toBe(before);
  });

  it('a signed-out operator’s token reads nothing and marks nothing', async () => {
    await add();
    const [k] = await feed();
    expect((await post(t.port, '/api/session/sign-out')).status).toBe(200);
    expect([(await get(t.port, TICKETS)).status, (await done(bodyOf(k!))).status]).toEqual([401, 401]);
    expect(await events(t.till, 'kitchen.ticket_done')).toBe(0);
  });
});
