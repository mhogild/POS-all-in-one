/**
 * U-T8c + U-T8b (item 6; 6-A = A and 6-B = A, D-1128, D-743/D-745) — the manager-approval routes over real HTTP:
 * `POST /api/order/lines/:id/change-with-approval`, `POST /api/order/clear-with-approval` (U-T8c, the
 * `order.line_void` grant) and `POST /api/orders/:orderId/close-unpaid` (U-T8b, the AC-19 stuck-order exit,
 * the `order.close_unpaid` grant), plus the strict DTO parsers in `apps/till/shared/open-orders-dto.ts`.
 * The route-table pins live in `server.test.ts` and `tests/till/server/session-routes.test.ts`.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseCloseUnpaid, parseLineChangeWithApproval } from '../../../apps/till/shared/open-orders-dto';
import type { OpenOrdersDto, TakeLegDto } from '../../../apps/till/shared/open-orders-api';
import type { OrderDto } from '../../../apps/till/shared/api';
import { uuidv7 } from '../../../src/checkout/ids';
import { events, get, journalRows, post, shownOrderId, signInAs, simpleLine, staffId, startTestTill, useToken, TEST_PINS, type Res, type TestTill } from './helpers';

const CARD = { method: 'card-manual', confirmation: 'approved' } as const;
const LINE_ID = '12345678-1234-4234-8234-123456789abc';
const MGR_ID = '22345678-1234-4234-8234-123456789abc';

let t: TestTill;
beforeEach(async () => { t = await startTestTill(); }, 120_000);
afterEach(async () => { vi.restoreAllMocks(); await t.close(); });

const add = async (): Promise<OrderDto> => {
  const r = await post(t.port, '/api/order/lines', await simpleLine(t.port));
  expect(r.status).toBe(200);
  return r.json as OrderDto;
};
const list = async (): Promise<OpenOrdersDto> => (await get(t.port, '/api/orders')).json as OpenOrdersDto;
type OpenOrderEntry = OpenOrdersDto['orders'][number];
const code = (r: Res): string => (r.json as { code: string }).code;
const legBody = (orderId: string, minor: string): TakeLegDto =>
  ({ orderId, legId: uuidv7(), target: { kind: 'order' }, amount: { kind: 'amount', minor }, tender: CARD });

describe('the DTO parsers (strict bodies)', () => {
  it('parseLineChangeWithApproval: exactly the documented keys, changeKind remove|update, PIN 4-6 digits', () => {
    const ok = parseLineChangeWithApproval({ orderLineId: LINE_ID, changeKind: 'remove', managerEmployeeId: MGR_ID, managerPin: '1234' });
    expect(ok).toEqual({ orderLineId: LINE_ID, quantity: undefined, priceVatId: undefined, changeKind: 'remove', managerEmployeeId: MGR_ID, managerPin: '1234' });
    expect(() => parseLineChangeWithApproval({ orderLineId: LINE_ID, changeKind: 'remove', managerEmployeeId: MGR_ID, managerPin: '1234', extra: 1 })).toThrow();
    expect(() => parseLineChangeWithApproval({ orderLineId: LINE_ID, changeKind: 'void', managerEmployeeId: MGR_ID, managerPin: '1234' })).toThrow();
    expect(() => parseLineChangeWithApproval({ orderLineId: LINE_ID, changeKind: 'remove', managerEmployeeId: MGR_ID, managerPin: '12' })).toThrow();
    expect(() => parseLineChangeWithApproval({ orderLineId: LINE_ID, changeKind: 'remove', managerEmployeeId: MGR_ID, managerPin: '1234567' })).toThrow();
    expect(() => parseLineChangeWithApproval({ orderLineId: 'nope', changeKind: 'remove', managerEmployeeId: MGR_ID, managerPin: '1234' })).toThrow();
  });

  it('parseCloseUnpaid: exactly managerEmployeeId + managerPin', () => {
    expect(parseCloseUnpaid({ managerEmployeeId: MGR_ID, managerPin: '830516' })).toEqual({ managerEmployeeId: MGR_ID, managerPin: '830516' });
    expect(() => parseCloseUnpaid({ managerEmployeeId: MGR_ID, managerPin: '830516', orderId: 'x' })).toThrow();
    expect(() => parseCloseUnpaid({ managerEmployeeId: MGR_ID, managerPin: 'abc' })).toThrow();
    expect(() => parseCloseUnpaid({ managerPin: '830516' })).toThrow();
  });
});

describe('U-T8b · POST /api/orders/:orderId/close-unpaid (the AC-19 exit, 6-B = A)', () => {
  it('a manager closes a part-paid order: 200, sale.discontinued + authority.approved journalled, the order leaves the open list, no money moves', async () => {
    const order = await add();
    const leg = await post(t.port, '/api/order/legs', legBody(order.orderId, '500'));
    expect(leg.status).toBe(200);
    expect((leg.json as { status: string }).status).toBe('taken');

    const before = await journalRows(t.till);
    const r = await post(t.port, `/api/orders/${order.orderId}/close-unpaid`, {
      managerEmployeeId: staffId(t.till, 'manager'), managerPin: TEST_PINS.manager,
    });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ status: 'closed' });
    // exactly one authority.approved + one sale.discontinued, in one transaction (two rows added)
    expect(await journalRows(t.till)).toBe(before + 2);
    expect(await events(t.till, 'authority.approved')).toBe(1);
    expect(await events(t.till, 'sale.discontinued')).toBe(1);
    const disc = await t.till.db.query<{ payload: string }>("SELECT payload::text AS payload FROM journal_event WHERE event_type = 'sale.discontinued'");
    expect(JSON.parse(disc[0]!.payload)).toMatchObject({ orderId: order.orderId, orderLineCount: 1 });
    // no sale was recorded: no money moved
    const n = await t.till.db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction');
    expect(Number(n[0]!.n)).toBe(0);
    // the order is gone from the open list
    expect((await list()).orders.map((o: OpenOrderEntry) => o.orderId)).not.toContain(order.orderId);
  });

  it('a wrong manager PIN is refused PIN_REJECTED and nothing is written; the order stays open', async () => {
    const order = await add();
    await post(t.port, '/api/order/legs', legBody(order.orderId, '500'));
    const before = await journalRows(t.till);
    const r = await post(t.port, `/api/orders/${order.orderId}/close-unpaid`, {
      managerEmployeeId: staffId(t.till, 'manager'), managerPin: '000000',
    });
    expect(r.status).toBe(401);
    expect(code(r)).toBe('PIN_REJECTED');
    expect(await journalRows(t.till)).toBe(before);
    expect((await list()).orders.map((o: OpenOrderEntry) => o.orderId)).toContain(order.orderId);
  });

  it('an order with no taken leg is ORDER_NOT_STUCK (clear is the way out); an unknown order is UNKNOWN_ORDER', async () => {
    const order = await add();
    const stuck = await post(t.port, `/api/orders/${order.orderId}/close-unpaid`, {
      managerEmployeeId: staffId(t.till, 'manager'), managerPin: TEST_PINS.manager,
    });
    expect(stuck.status).toBe(409);
    expect(code(stuck)).toBe('ORDER_NOT_STUCK');
    const unknown = await post(t.port, `/api/orders/${randomUUID()}/close-unpaid`, {
      managerEmployeeId: staffId(t.till, 'manager'), managerPin: TEST_PINS.manager,
    });
    expect(unknown.status).toBe(404);
    // ROUTE-CONFIRMATIONS row 4: an unknown order and one on another register are the same bytes on the wire
    expect(code(unknown)).toBe('ORDER_NOT_ON_REGISTER');
  });

  it('a strict body: an unknown key is a 400 before the service sees it', async () => {
    const order = await add();
    const r = await post(t.port, `/api/orders/${order.orderId}/close-unpaid`, {
      managerEmployeeId: staffId(t.till, 'manager'), managerPin: TEST_PINS.manager, extra: true,
    });
    expect(r.status).toBe(400);
  });
});

describe('U-T8c · POST /api/order/lines/:id/change-with-approval (order.line_void, 6-A = A)', () => {
  it('removing a colleague\u2019s line on a resumed order goes through with the manager tile + PIN in one request', async () => {
    const first = await add();   // added by the default operator (staff-1)
    await post(t.port, '/api/orders/park', { label: '3' });
    useToken(t.port, (await signInAs(t.port, t.till, 'staff-2')).token);   // another operator resumes it
    const resumed = await post(t.port, `/api/orders/${first.orderId}/resume`);
    expect(resumed.status).toBe(200);
    const lineId = first.lines[0]!.orderLineId;

    const r = await post(t.port, `/api/order/lines/${lineId}/change-with-approval`, {
      orderLineId: lineId, changeKind: 'remove',
      managerEmployeeId: staffId(t.till, 'manager'), managerPin: TEST_PINS.manager,
    });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ status: 'applied', orderId: first.orderId });
    expect(await events(t.till, 'authority.approved')).toBe(1);
    expect(await events(t.till, 'sale.line_removed')).toBe(1);
    expect((await get(t.port, '/api/order')).json).toMatchObject({ orderId: first.orderId, lines: [] });
    expect(await shownOrderId(t.port)).toBe(first.orderId);
  });

  it('without the manager PIN the same removal is refused AUTHORITY_REQUIRED and nothing is written', async () => {
    const first = await add();
    await post(t.port, '/api/orders/park', { label: '4' });
    useToken(t.port, (await signInAs(t.port, t.till, 'staff-2')).token);
    await post(t.port, `/api/orders/${first.orderId}/resume`);
    const lineId = first.lines[0]!.orderLineId;
    const before = await journalRows(t.till);
    const plain = await post(t.port, `/api/order/lines/${lineId}/remove`);
    expect(plain.status).toBe(403);
    expect(code(plain)).toBe('authority-required');
    expect(await journalRows(t.till)).toBe(before);
  });
});
