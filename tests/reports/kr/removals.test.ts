/**
 * U-T6 · AC-24: the removals query lists every `sale.line_removed` and every value-LOWERING
 * `sale.line_changed` (D-716), with the named columns — employee, time, register, order label, line
 * description, quantity removed (0 for a pure swap), amount before/after, added by, foreign under the
 * 6-A rule (D-734, informational), approving manager via `authority.approved.forEventId`. PGlite leg,
 * plus PG when DATABASE_URL is set (PG17-unproven, D-224).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type EventType } from '../../../src/contract/types';
import { OPEN_ORDER_EVENT_TYPE, PREFINAL_EVENT_TYPE } from '../../../src/checkout/events';
import { append } from '../../../src/journal/repository';
import { QUERY_VERSION, removals } from '../../../src/reports/kr/removals';
import { closeAll, eventId, ID, LEG, migratedDb, STANDARD_RATE } from '../../core/finalise-fixture';

const itP = LEG === 'PGlite' ? it : it.skip;
const E1 = ID.employee;
const E2 = '018f7b00-0004-7000-8000-000000000006';
const MGR = '018f7b00-0004-7000-8000-000000000007';

let db: Awaited<ReturnType<typeof migratedDb>>;

const put = async (suffix: string, type: string, payload: Record<string, unknown>, at: string, emp: string | null = E1): Promise<void> => {
  await db.transaction((tx) => append(tx, {
    eventId: eventId(suffix), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register,
    employeeId: emp, eventType: type as EventType, occurredAt: new Date(at),
    payload, schemaVersion: 1, saftEventType: type, saftPredefinedBasicId: null,
  }));
};

const lineV2 = (orderId: string, seq: number, lineId: string, amnt: string, qnt = 1) => ({
  orderId, orderLineId: lineId, productId: 'P', variantId: 'V', artId: 'COFFEE', artGroupId: 'AG-1',
  description: `Vare ${lineId}`, qnt: `${qnt}.000000`, orderSeq: seq, unitPriceInclMinor: amnt,
  lineAmntInMinor: String(BigInt(amnt) * BigInt(qnt)), lineAmntExMinor: String(BigInt(amnt) * BigInt(qnt) * 4n / 5n),
  taxRule: STANDARD_RATE, options: [],
});
const snap = (orderId: string, lineId: string, amnt: string, qnt = 1): Record<string, unknown> => {
  const { orderId: _o, orderSeq: _s, ...rest } = lineV2(orderId, 0, lineId, amnt, qnt);
  void _o; void _s;
  return rest;
};

beforeAll(async () => {
  if (LEG !== 'PGlite') return;
  db = await migratedDb();
  await db.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, created_at) VALUES
       ($1, $2, '1003', 'Anden', 'M-1003', '2026-05-01T08:00:00Z'),
       ($3, $2, '1004', 'Chef', 'M-1004', '2026-05-01T08:00:00Z')`,
    [E2, ID.company, MGR],
  );
  const T = '2026-06-02T10:00:00.000Z';
  // order O: L1 added by E1; E2 signs in; E2 removes L1 (foreign + manager-approved); L2 added by E2 in-session,
  // swapped large→small at qty 1 (value-lowering, listed, quantityRemoved 0); L3 raised (NOT listed)
  await put('e01', PREFINAL_EVENT_TYPE.started, { orderId: 'O1', saleEventId: String(eventId('ae0')) }, T);
  await put('e02', PREFINAL_EVENT_TYPE.lineAdded, lineV2('O1', 1, 'L1', '3500'), T, E1);
  await put('e03', PREFINAL_EVENT_TYPE.lineAdded, lineV2('O1', 2, 'L2', '5000'), T, E1);
  await put('e04', PREFINAL_EVENT_TYPE.lineAdded, lineV2('O1', 3, 'L3', '2500'), T, E1);
  await put('e05', OPEN_ORDER_EVENT_TYPE.parked, { orderId: 'O1', orderSeq: 4, label: '7' }, T, E1);
  await put('e06', 'staff.signed_in', { employeeId: E2 }, '2026-06-02T10:05:00.000Z', E2);
  // L1 removed by E2 at 10:10 — foreign (added by E1 AND before E2's sign-in), with a manager approval
  await put('e07', OPEN_ORDER_EVENT_TYPE.lineRemoved, {
    orderId: 'O1', orderSeq: 5, orderLineId: 'L1', description: 'Vare L1', qnt: '1.000000', lineAmntInMinor: '3500', lineAmntExMinor: '2800',
  }, '2026-06-02T10:10:00.000Z', E2);
  await put('e08', 'authority.approved', { forEventId: String(eventId('e07')), action: 'order.line_void', grantId: String(eventId('e08')) }, '2026-06-02T10:10:01.000Z', MGR);
  // L2 changed by E2 at 10:11: 5000 → 2500 at qty 1 (value-lowering swap — listed, quantityRemoved 0)
  await put('e09', OPEN_ORDER_EVENT_TYPE.lineChanged, {
    orderId: 'O1', orderSeq: 6, qntBefore: '1.000000', lineAmntInBeforeMinor: '5000', line: snap('O1', 'L2', '2500'),
  }, '2026-06-02T10:11:00.000Z', E2);
  // L3 changed by E2 at 10:12: 2500 → 5000 (a RAISE — not listed)
  await put('e10', OPEN_ORDER_EVENT_TYPE.lineChanged, {
    orderId: 'O1', orderSeq: 7, qntBefore: '1.000000', lineAmntInBeforeMinor: '2500', line: snap('O1', 'L3', '5000'),
  }, '2026-06-02T10:12:00.000Z', E2);
}, 120_000);

afterAll(closeAll);

describe(`U-T6 · AC-24 removals query [${LEG}]`, () => {
  itP('QUERY_VERSION exported; read-only', async () => {
    expect(QUERY_VERSION).toBe('1');
    const before = await db.query('SELECT count(*)::text AS c FROM journal_event');
    await removals(db, { companyId: ID.company, fromDay: '2026-06-02', toDay: '2026-06-02' });
    expect(await db.query('SELECT count(*)::text AS c FROM journal_event')).toEqual(before);
  });

  itP('lists the removal and the value-lowering change with every named column; the raise is absent', async () => {
    const rows = await removals(db, { companyId: ID.company, fromDay: '2026-06-02', toDay: '2026-06-02' });
    expect(rows).toHaveLength(2);
    const [removal, swap] = rows;
    // the removal: all nine AC-24 columns + the D-716 amount pair
    expect(removal).toMatchObject({
      employeeId: E2, day: '2026-06-02', registerId: ID.register, orderId: 'O1', orderLabel: '7',
      eventId: String(eventId('e07')), lineDescription: 'Vare L1', quantityRemoved: 1,
      amountBeforeMinor: '3500', amountAfterMinor: null, addedBy: E1, foreign: true, approvingManager: MGR,
    });
    expect(removal!.occurredAt.toISOString()).toBe('2026-06-02T10:10:00.000Z');
    // the swap: quantity removed 0, both amounts, in-session (added by E1 but AFTER... L2 was added at T by E1, before E2's sign-in → foreign)
    expect(swap).toMatchObject({
      employeeId: E2, orderId: 'O1', orderLabel: '7', lineDescription: 'Vare L2', quantityRemoved: 0,
      amountBeforeMinor: '5000', amountAfterMinor: '2500', addedBy: E1, foreign: true, approvingManager: null,
    });
    // the raise (L3 2500→5000) is NOT listed
    expect(rows.find((r) => r.lineDescription === 'Vare L3')).toBeUndefined();
  });

  itP('foreign is false for a line added by the same employee after the latest sign-in', async () => {
    // L4 added by E2 at 10:06 (after E2's sign-in at 10:05), removed by E2 at 10:15
    await put('e11', PREFINAL_EVENT_TYPE.lineAdded, lineV2('O1', 8, 'L4', '1000'), '2026-06-02T10:06:00.000Z', E2);
    await put('e12', OPEN_ORDER_EVENT_TYPE.lineRemoved, {
      orderId: 'O1', orderSeq: 9, orderLineId: 'L4', description: 'Vare L4', qnt: '1.000000', lineAmntInMinor: '1000', lineAmntExMinor: '800',
    }, '2026-06-02T10:15:00.000Z', E2);
    const rows = await removals(db, { companyId: ID.company, fromDay: '2026-06-02', toDay: '2026-06-02' });
    const own = rows.find((r) => r.lineDescription === 'Vare L4')!;
    expect(own).toMatchObject({ addedBy: E2, foreign: false, approvingManager: null, quantityRemoved: 1 });
  });
});
