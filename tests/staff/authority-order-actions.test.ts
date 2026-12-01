/**
 * U-T8a (grant-table slice) — 6-A = A and 6-B = A (D-1128): the two open-order actions enter the CLOSED
 * `AUTHORITY_ACTIONS` set with their frozen bind shapes, and `authoriseAction` mints genuine grants for them
 * through the real PIN path. Both stay RESERVED — no write consumes them until item 6's foundation
 * (U-T0…U-T3b) and the U-T8a order-session policy / U-T8b exit land (D-591 sequencing, D-1183); this file
 * pins the enum, the binds, and that a bad shape is refused BEFORE any PIN attempt.
 *
 * The service-side consumers (order-session.ts policy seam, U-T8c's route+dialog, U-T8b's exit) are NOT
 * built here: they wait on the item-6 foundation units, which wait on item 7 (D-591) — see STATUS.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { AUTHORITY_ACTIONS, isAuthorityAction } from '../../src/core/authority';
import type { DbDriver } from '../../src/db/port';
import { authoriseActionAt } from '../../src/staff/authority';
import { AUTHORITY_PIN, ensureManager, FIXTURE_MANAGER, fixturePepper, grantFor, operatorFor } from '../support/authority';
import { closeAll, eventId, ID, migratedDb } from '../core/correction-fixture';

let db: DbDriver;
beforeEach(async () => { db = await migratedDb(); });
afterAll(closeAll);

const FIXED_NOW = new Date('2026-06-01T12:00:00.000Z');
const ORDER_ID = '018f7b00-0004-7000-8000-0000000000d1';
const LINE_ID = '018f7b00-0004-7000-8000-0000000000d2';

describe('U-T8a · the closed action set (6-A/6-B = A, D-1128)', () => {
  it('is exactly the seven members, the two new ones reserved for item 6', () => {
    expect([...AUTHORITY_ACTIONS].sort()).toEqual([
      'correction.full_cancellation',
      'correction.partial_refund',
      'order.close_unpaid',
      'order.line_void',
      'sale.discount',
      'sale.void',
      'staff.manage',
    ]);
    expect(isAuthorityAction('order.line_void')).toBe(true);
    expect(isAuthorityAction('order.close_unpaid')).toBe(true);
    expect(isAuthorityAction('refund.anything')).toBe(false);
    expect(isAuthorityAction('order.line_voidx')).toBe(false);
  });

  it('mints a genuine grant for order.line_void with bind { orderId, orderLineId } or { orderId } (a clear)', async () => {
    const g1 = await grantFor(db, {
      companyId: ID.company, cashRegisterId: ID.register, requesterEmployeeId: ID.employee,
      action: 'order.line_void', forEventId: eventId('e1').toString(), bind: { orderId: ORDER_ID, orderLineId: LINE_ID }, now: FIXED_NOW,
    });
    expect(g1.action).toBe('order.line_void');
    expect(g1.bind).toEqual({ orderId: ORDER_ID, orderLineId: LINE_ID });
    expect(g1.selfApproved).toBe(false);
    expect(g1.approverEmployeeId).toBe(FIXTURE_MANAGER.id);
    expect(g1.expiresAt.getTime() - g1.issuedAt.getTime()).toBe(60_000);

    const g2 = await grantFor(db, {
      companyId: ID.company, cashRegisterId: ID.register, requesterEmployeeId: ID.employee,
      action: 'order.line_void', forEventId: eventId('e2').toString(), bind: { orderId: ORDER_ID }, now: FIXED_NOW,
    });
    expect(g2.bind).toEqual({ orderId: ORDER_ID });
  });

  it('mints a genuine grant for order.close_unpaid with bind { orderId }', async () => {
    const g = await grantFor(db, {
      companyId: ID.company, cashRegisterId: ID.register, requesterEmployeeId: ID.employee,
      action: 'order.close_unpaid', forEventId: eventId('e3').toString(), bind: { orderId: ORDER_ID }, now: FIXED_NOW,
    });
    expect(g.action).toBe('order.close_unpaid');
    expect(g.bind).toEqual({ orderId: ORDER_ID });
  });

  it.each([
    ['empty bind for line_void', 'order.line_void', {}],
    ['orderLineId alone', 'order.line_void', { orderLineId: LINE_ID }],
    ['an extra key', 'order.line_void', { orderId: ORDER_ID, orderLineId: LINE_ID, x: ORDER_ID }],
    ['a non-uuid orderId', 'order.line_void', { orderId: 'nope', orderLineId: LINE_ID }],
    ['a non-uuid orderLineId', 'order.line_void', { orderId: ORDER_ID, orderLineId: 'L1' }],
    ['empty bind for close_unpaid', 'order.close_unpaid', {}],
    ['a line key on close_unpaid', 'order.close_unpaid', { orderId: ORDER_ID, orderLineId: LINE_ID }],
    ['a non-uuid orderId on close_unpaid', 'order.close_unpaid', { orderId: 'x' }],
    ['a non-string bind value', 'order.line_void', { orderId: ORDER_ID, orderLineId: 42 }],
  ])('refuses %s before any PIN attempt (invalid-input, failed_count stays 0)', async (_label, action, bind) => {
    await ensureManager(db, ID.company);   // the approver's credential row, so failed_count is readable
    const { context, sessions } = await operatorFor(db, ID.company, ID.register, ID.employee);
    await expect(authoriseActionAt(db, { pepper: fixturePepper, sessions }, {
      companyId: ID.company, cashRegisterId: ID.register,
      approverEmployeeId: FIXTURE_MANAGER.id, pin: AUTHORITY_PIN,
      action: action as never, forEventId: eventId('e4').toString(), requestedBy: context,
      bind: bind as never, now: FIXED_NOW,
    })).rejects.toThrow(/invalid-input/);
    const [row] = await db.query<{ failed_count: number }>(
      'SELECT failed_count FROM employee_credential WHERE employee_id = $1', [FIXTURE_MANAGER.id]);
    expect(row?.failed_count).toBe(0);
  });
});
