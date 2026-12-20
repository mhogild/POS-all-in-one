/**
 * U-T9 (item 6) — the open-order routes over real HTTP: list, new, park, resume and a payment leg (6-A = A, D-1128;
 * docs/security/ROUTE-CONFIRMATIONS.md rows 1–5), and the order id on `finalise` and `clear` (D-1420).
 * Guard, bearer-before-body and the route table are in `server.test.ts` and `tests/till/server/session-routes.test.ts`.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LegOutcomeDto, OpenOrderDto, OpenOrdersDto, TakeLegDto } from '../../../apps/till/shared/open-orders-api';
import type { OrderDto } from '../../../apps/till/shared/api';
import { uuidv7 } from '../../../src/checkout/ids';
import { CheckoutError } from '../../../src/checkout/errors';
import { clearOrder, events, finalise, get, journalRows, post, shownOrderId, signInAs, simpleLine, staffId, startTestTill, useToken, type Res, type TestTill } from './helpers';

const CARD = { method: 'card-manual', confirmation: 'approved' } as const;

let t: TestTill;
beforeEach(async () => { t = await startTestTill(); }, 120_000);
afterEach(async () => { vi.restoreAllMocks(); await t.close(); });

const add = async (): Promise<OrderDto> => {
  const r = await post(t.port, '/api/order/lines', await simpleLine(t.port));
  expect(r.status).toBe(200);
  return r.json as OrderDto;
};
const list = async (): Promise<OpenOrdersDto> => (await get(t.port, '/api/orders')).json as OpenOrdersDto;
const legBody = (orderId: string, over: Partial<TakeLegDto> = {}): TakeLegDto =>
  ({ orderId, legId: uuidv7(), target: { kind: 'order' }, amount: { kind: 'remaining' }, tender: CARD, ...over });
const takeLeg = (body: unknown): Promise<Res> => post(t.port, '/api/order/legs', body);
const code = (r: Res): string => (r.json as { code: string }).code;
const sales = async (): Promise<number> => Number((await t.till.db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction'))[0]!.n);

describe('park, list, resume, new', () => {
  it('a parked order is listed with the name on the tile and no employee id, and resumes with its lines for another operator', async () => {
    const first = await add();
    const parked = await post(t.port, '/api/orders/park', { label: '7' });
    expect(parked.status).toBe(200);
    expect(parked.json).toMatchObject({ lines: [], label: null, parked: false, legs: [], parts: [], paid: [], remainingIncl: '0' });
    expect((parked.json as OpenOrderDto).orderId).not.toBe(first.orderId);

    const r = await get(t.port, '/api/orders');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    const read = r.json as OpenOrdersDto;
    expect(read).toEqual({
      count: 1, openTotalIncl: first.totalIncl, takenIncl: '0', latestStartedOrderId: first.orderId,
      orders: [{
        orderId: first.orderId, label: '7', parked: true, active: false, lineCount: 1, openTotalIncl: first.totalIncl, takenIncl: '0',
        startedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/) as string, parkedByName: 'Anna D.',
      }],
    });
    for (const s of t.till.staff) expect(r.text).not.toContain(s.employeeId);

    useToken(t.port, (await signInAs(t.port, t.till, 'staff-2')).token);
    const resumed = await post(t.port, `/api/orders/${first.orderId.toUpperCase()}/resume`);
    expect(resumed.status).toBe(200);
    expect(resumed.json).toMatchObject({ orderId: first.orderId, label: '7', parked: false, lines: first.lines, remainingIncl: first.totalIncl });
    expect(await shownOrderId(t.port)).toBe(first.orderId);
    const by = await t.till.db.query<{ event_type: string; employee_id: string }>(
      "SELECT event_type, employee_id FROM journal_event WHERE event_type IN ('sale.parked', 'sale.resumed') ORDER BY event_type");
    expect(by).toEqual([
      { event_type: 'sale.parked', employee_id: staffId(t.till, 'staff-1') }, { event_type: 'sale.resumed', employee_id: staffId(t.till, 'staff-2') },
    ]);
  });

  it('a parker who has since been deactivated is still named', async () => {
    await add();
    await post(t.port, '/api/orders/park');
    useToken(t.port, (await signInAs(t.port, t.till, 'manager')).token);
    await t.till.db.query('UPDATE employee SET deactivated_at = now() WHERE id = $1', [staffId(t.till, 'staff-1')]);
    expect((await list()).orders[0]).toMatchObject({ label: '1', parkedByName: 'Anna D.' });
  });

  it('"Ny ordre" writes one sale.parked and nothing else, and never discontinues an order with a line; an empty till writes nothing', async () => {
    const before = await journalRows(t.till);
    expect((await post(t.port, '/api/orders/new')).status).toBe(200);
    expect(await journalRows(t.till)).toBe(before);
    const first = await add();
    const rows = await journalRows(t.till);
    const fresh = await post(t.port, '/api/orders/new');
    expect(fresh.json).toMatchObject({ lines: [], parked: false });
    expect(await journalRows(t.till)).toBe(rows + 1);
    expect(await events(t.till, 'sale.parked')).toBe(1);
    expect(await events(t.till, 'sale.discontinued')).toBe(0);
    expect((await list()).orders.map((o) => o.orderId)).toEqual([first.orderId]);
  });

  it('leaving an order whose lines were all removed discontinues it with 0 lines (D-1420)', async () => {
    const o = await add();
    await post(t.port, `/api/order/lines/${o.lines[0]!.orderLineId}/remove`);
    expect((await post(t.port, '/api/orders/new')).status).toBe(200);
    expect([await events(t.till, 'sale.discontinued'), await events(t.till, 'sale.parked')]).toEqual([1, 0]);
    expect((await list()).count).toBe(0);
  });

  it('refusals: their statuses and codes, and nothing written', async () => {
    const a = await add();
    await post(t.port, '/api/orders/park', { label: '3' });
    const b = await add();
    const before = await journalRows(t.till);
    const refused = async (path: string, body: unknown, status: number, want: string): Promise<void> => {
      const r = await post(t.port, path, body);
      expect([r.status, code(r)], `${path} ${JSON.stringify(body)}`).toEqual([status, want]);
    };
    await refused('/api/orders/park', { label: '3' }, 409, 'LABEL_IN_USE');
    await refused('/api/orders/park', { label: 'Bord ved vinduet' }, 400, 'UNKNOWN_LABEL');
    await refused(`/api/orders/${b.orderId}/resume`, {}, 409, 'ORDER_NOT_PARKED');
    await refused('/api/orders/not-an-id/resume', {}, 404, 'NOT_FOUND');
    for (const [path, body] of [
      ['/api/orders/park', { label: 3 }], ['/api/orders/park', { label: '' }], ['/api/orders/park', { label: '4', employeeId: randomUUID() }],
      ['/api/orders/new', { label: '4' }], [`/api/orders/${a.orderId}/resume`, { cashRegisterId: randomUUID() }], ['/api/orders/park', []],
    ] as const) await refused(path, body, 400, 'BAD_REQUEST');
    expect(await journalRows(t.till)).toBe(before);
    expect(await shownOrderId(t.port)).toBe(b.orderId);
  });

  it('an order on another register and an id that never existed are the same bytes (ROUTE-CONFIRMATIONS row 4)', async () => {
    const mine = await add();
    await post(t.port, '/api/orders/park');
    const other = randomUUID();
    const { companyId, locationId } = t.till.ctx;
    await t.till.db.query('INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, $4, $5)',
      [other, companyId, locationId, 'DEV-TILL-2', 'DEV-SN-2']);
    // the same order, as if it had been started on the second register
    const foreign = uuidv7();
    await t.till.db.query(
      `INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
       SELECT $1, company_id, location_id, $2, employee_id, event_type, occurred_at, jsonb_set(payload::jsonb, '{orderId}', to_jsonb($3::text)), schema_version, saft_event_type
         FROM journal_event WHERE event_type = 'sale.started' AND payload->>'orderId' = $4`, [uuidv7(), other, foreign, mine.orderId]);
    const spy = vi.spyOn(t.till.checkout, 'resume');
    const a = await post(t.port, `/api/orders/${foreign}/resume`);
    const b = await post(t.port, `/api/orders/${uuidv7()}/resume`);
    await expect(spy.mock.results[0]!.value as Promise<unknown>).rejects.toMatchObject({ code: 'ORDER_NOT_ON_REGISTER' });
    await expect(spy.mock.results[1]!.value as Promise<unknown>).rejects.toMatchObject({ code: 'UNKNOWN_ORDER' });
    expect(a.status).toBe(404);
    expect(a.json).toEqual({ code: 'ORDER_NOT_ON_REGISTER', messageDa: 'Ordren er ikke åben på denne kasse.' });
    expect([b.status, b.text]).toEqual([a.status, a.text]);
    expect((await list()).orders.map((o) => o.orderId)).toEqual([mine.orderId]);
  });
});

describe('POST /api/order/legs', () => {
  it('a part payment is taken, its retry takes nothing more, and the rest closes the order as one sale', async () => {
    const o = await add();
    const half = legBody(o.orderId, { amount: { kind: 'amount', minor: '1000' } });
    const first = await takeLeg(half);
    expect(first.status).toBe(200);
    const rest = (BigInt(o.totalIncl) - 1000n).toString();
    expect(first.json).toMatchObject({ status: 'taken', order: { remainingIncl: rest, legs: [{ legId: half.legId, paymentType: 'CARD_MANUAL', amountIncl: '1000' }] } });
    expect((await takeLeg(half)).json).toEqual(first.json);   // a new Idempotency-Key, the same leg id
    expect(await events(t.till, 'sale.tender_taken')).toBe(1);
    expect((await list()).takenIncl).toBe('1000');

    const closing = legBody(o.orderId);
    const done = (await takeLeg(closing)).json as Extract<LegOutcomeDto, { status: 'finalised' }>;
    expect(done).toMatchObject({ status: 'finalised', sale: { totalIncl: o.totalIncl, replayed: false }, order: { status: 'finalised', remainingIncl: '0' } });
    expect((await takeLeg(closing)).json).toMatchObject({ status: 'finalised', sale: { nr: done.sale.nr, replayed: true } });
    expect(await sales()).toBe(1);
    expect((await list()).count).toBe(0);
  });

  it('refusals by state: 409 above the rest, after part payment 409 for lines and clear; 400 for cash not in coins and for a part', async () => {
    await post(t.port, '/api/drawer/open', { floatMinor: '100000' });
    const o = await add();
    const over = await takeLeg(legBody(o.orderId, { amount: { kind: 'amount', minor: '99999900' } }));
    expect([over.status, code(over)]).toEqual([409, 'LEG_EXCEEDS_DUE']);
    const coin = await takeLeg(legBody(o.orderId, { amount: { kind: 'amount', minor: '1010' }, tender: { method: 'cash' } }));
    expect([coin.status, code(coin)]).toEqual([400, 'CASH_LEG_NOT_50']);
    const part = await takeLeg(legBody(o.orderId, { target: { kind: 'part', partKey: uuidv7(), lines: [{ orderLineId: o.lines[0]!.orderLineId, qnt: '1.000000' }] } }));
    expect([part.status, code(part)]).toEqual([400, 'INVALID_PARTITION']);   // U-T5 is not built
    const declined = await takeLeg(legBody(o.orderId, { tender: { method: 'card-manual', confirmation: 'declined' } }));
    expect([declined.status, (declined.json as LegOutcomeDto).status]).toEqual([200, 'declined']);
    const legId = uuidv7();
    await takeLeg(legBody(o.orderId, { legId, amount: { kind: 'amount', minor: '1000' } }));
    const reused = await takeLeg(legBody(o.orderId, { legId, amount: { kind: 'amount', minor: '900' } }));
    expect([reused.status, code(reused)]).toEqual([409, 'LEG_ID_REUSED']);
    const line = await post(t.port, '/api/order/lines', await simpleLine(t.port));
    expect([line.status, code(line)]).toEqual([409, 'ORDER_TENDERING']);
    const clear = await clearOrder(t.port);
    expect([clear.status, code(clear)]).toEqual([409, 'TENDER_TAKEN']);
    expect(await events(t.till, 'sale.tender_taken')).toBe(1);
    expect(await sales()).toBe(0);
  });

  it('a strict body: a `pan` anywhere, or any unknown, missing or malformed key, is INVALID_TENDER, is not echoed or logged, and reaches no service call', async () => {
    const logs: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
    const PAN = '4111111111111111';
    const o = await add();
    const spies = [vi.spyOn(t.till.checkout, 'takeLeg'), vi.spyOn(t.till.checkout, 'finalise')];
    const good = legBody(o.orderId);
    const { orderId: _o, ...noOrder } = good;
    void _o;
    const bad: unknown[] = [
      { ...good, pan: PAN }, { ...good, tender: { ...CARD, pan: PAN } }, { ...good, target: { kind: 'order', pan: PAN } }, { ...good, amount: { kind: 'remaining', pan: PAN } },
      { ...good, employeeId: randomUUID() }, { ...good, saleEventId: uuidv7() }, noOrder, { ...good, orderId: PAN }, { ...good, legId: PAN }, { ...good, legId: 7 },
      { ...good, amount: { kind: 'amount', minor: 1000 } }, { ...good, amount: { kind: 'amount', minor: '-5' } }, { ...good, amount: { kind: 'amount', minor: '10.00' } }, { ...good, amount: null },
      { ...good, target: { kind: 'part', partKey: uuidv7(), lines: [] } }, { ...good, target: { kind: 'part', partKey: uuidv7(), lines: [{ orderLineId: uuidv7(), qnt: '0.500000' }] } },
      { ...good, target: null }, { ...good, tender: null }, [], null,
    ];
    for (const body of bad) {
      const r = await takeLeg(body);
      expect([r.status, r.json], JSON.stringify(body)).toEqual([400, { code: 'INVALID_TENDER', messageDa: 'Betalingen kunne ikke gennemføres.' }]);
    }
    for (const body of [{ method: 'cash' }, { orderId: o.orderId, tender: CARD, pan: PAN }, { orderId: o.orderId, tender: { ...CARD, pan: PAN } }, { orderId: o.orderId }, { tender: CARD }]) {
      const r = await post(t.port, '/api/order/finalise', body);
      expect([r.status, code(r)], JSON.stringify(body)).toEqual([400, 'INVALID_TENDER']);
    }
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    const v4 = await takeLeg({ ...good, legId: randomUUID() });   // the version is the service's check
    expect([v4.status, code(v4)]).toEqual([400, 'INVALID_TENDER']);
    expect(logs.join('\n')).not.toContain(PAN);
    expect(await events(t.till, 'sale.tender_taken')).toBe(0);
    expect(await sales()).toBe(0);
  });

  it('money approved and on no record is 202 with what staff must do: not taken (200), and not a refusal (4xx) (D-744)', async () => {
    const o = await add();
    const order = t.till.checkout.current();
    vi.spyOn(t.till.checkout, 'takeLeg').mockResolvedValue({
      status: 'approved-not-recorded', reason: 'ORDER_CHANGED', paymentType: 'CARD_MANUAL', amountMinor: 1000n, reasonDa: 'Annullér betalingen.',
      order: { ...order, label: null, parked: false, legs: [], parts: [], paidParts: [], remainingMinor: order.totals.inclMinor },
    });
    const r = await takeLeg(legBody(o.orderId));
    expect(r.status).toBe(202);
    expect(r.json).toEqual({
      status: 'approved-not-recorded', reason: 'ORDER_CHANGED', paymentType: 'CARD_MANUAL', amountIncl: '1000', reasonDa: 'Annullér betalingen.',
      order: { ...o, label: null, parked: false, legs: [], parts: [], paid: [], remainingIncl: o.totalIncl },
    });
  });
});

describe('the order on screen (D-1420): a late request never reaches another order', () => {
  it('finalise, clear and a leg that name order A are refused 409 ORDER_CHANGED while B is on the counter; nothing is written', async () => {
    const a = await add();
    await post(t.port, '/api/orders/new');
    const b = await add();
    const before = await journalRows(t.till);
    for (const r of [
      await post(t.port, '/api/order/finalise', { orderId: a.orderId, tender: CARD }),
      await takeLeg(legBody(a.orderId)),
      await post(t.port, '/api/order/clear', { orderId: a.orderId }),
    ]) expect([r.status, code(r)]).toEqual([409, 'ORDER_CHANGED']);
    expect(await journalRows(t.till)).toBe(before);
    expect((await get(t.port, '/api/order')).json).toMatchObject({ orderId: b.orderId, status: 'open', lines: b.lines });
    for (const body of [{}, { orderId: 'x' }, { orderId: b.orderId, force: true }]) {
      expect((await post(t.port, '/api/order/clear', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await finalise(t.port, CARD)).json).toMatchObject({ status: 'finalised', order: { orderId: b.orderId } });
  });

  it('GET /api/order waits for the orders to be read from the journal', async () => {
    const seen: string[] = [];
    const { ready, current } = t.till.checkout;
    vi.spyOn(t.till.checkout, 'ready').mockImplementation(async () => { await ready(); seen.push('ready'); });
    vi.spyOn(t.till.checkout, 'current').mockImplementation(() => { seen.push('current'); return current(); });
    expect((await get(t.port, '/api/order')).status).toBe(200);
    expect(seen).toEqual(['ready', 'current']);
  });

  it('a full set of open orders is 409, and the code for a manager’s approval is the SPEC’s', async () => {
    vi.spyOn(t.till.checkout, 'park').mockRejectedValueOnce(new CheckoutError('OPEN_ORDERS_FULL', 'Alle ordrenumre er i brug', 'detail'));
    const full = await post(t.port, '/api/orders/park');
    expect([full.status, full.json]).toEqual([409, { code: 'OPEN_ORDERS_FULL', messageDa: 'Alle ordrenumre er i brug' }]);
    const a = await add();
    await post(t.port, '/api/orders/park');
    await post(t.port, `/api/orders/${a.orderId}/resume`);
    const gated = await clearOrder(t.port);   // rung before the latest park: foreign (6-A = A)
    expect([gated.status, gated.json]).toEqual([403, { code: 'authority-required', messageDa: 'Leder skal godkende: indtast leder-PIN' }]);
  });
});
