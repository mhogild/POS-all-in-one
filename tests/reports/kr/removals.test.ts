/**
 * U-T6 · AC-24 (+ U-T8a security-review conditions 15-18): the removals query lists every `sale.line_removed`
 * and every value-LOWERING `sale.line_changed` (D-716) with the named columns. Fixtures are built through the
 * real payload builders (`order-session.ts`, `events.ts`), so a changed payload shape fails here.
 *
 * - amounts include option amounts on both sides (a dearer option is a raise, never listed; a removed line is
 *   the last snapshot's total, not the main line only);
 * - `quantityRemoved` is the actual drop (3 -> 1 = 2), 0 for a pure swap;
 * - `foreign` = another adder OR added (by orderSeq) before the order's latest park preceding the removal;
 *   never by time, and a colleague's sign-in/out does not make an own line foreign;
 * - an approval links only when action is `order.line_void` and its bind is this order and line.
 * Runs on both legs.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type EventType, type MinorUnits } from '../../../src/contract/types';
import { saleLineAddedV1, PREFINAL_EVENT_TYPE } from '../../../src/checkout/events';
import { OPEN_ORDER_EVENT_TYPE } from '../../../src/checkout/events';
import {
  saleLineAddedV2Payload, saleLineChangedPayload, saleLineRemovedPayload, saleParkedPayload, lineAmntInMinorOf,
} from '../../../src/checkout/order-session';
import { toFinaliseLines } from '../../../src/checkout/pricing';
import type { OrderLine } from '../../../src/checkout/types';
import { append } from '../../../src/journal/repository';
import { QUERY_VERSION, removals } from '../../../src/reports/kr/removals';
import { closeAll, eventId, ID, LEG, migratedDb, STANDARD_RATE } from '../../core/finalise-fixture';

const E1: string = ID.employee;
const E2: string = '018f7b00-0004-7000-8000-000000000006';
const MGR: string = '018f7b00-0004-7000-8000-000000000007';
const DAY = { companyId: ID.company, fromDay: '2026-06-02', toDay: '2026-06-02' };

let db: Awaited<ReturnType<typeof migratedDb>>;
let n = 0;
let minute = 0;

/** Append one event; returns its id (a fresh hex suffix per call) and a strictly later clock unless `at` is given. */
const put = async (type: string, payload: Record<string, unknown>, emp: string | null = E1, at?: string): Promise<string> => {
  n += 1;
  const suffix = (0xa000 + n).toString(16);
  const when = at ?? `2026-06-02T10:${String(Math.floor(minute / 60) + 10).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}.000Z`;
  if (at === undefined) minute += 1;
  await db.transaction((tx) => append(tx, {
    eventId: eventId(suffix), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register,
    employeeId: emp, eventType: type as EventType, occurredAt: new Date(when),
    payload, schemaVersion: 1, saftEventType: type, saftPredefinedBasicId: null,
  }));
  return String(eventId(suffix));
};

const opt = (optionId: string, delta: bigint) => ({
  optionId, groupId: 'G1', artId: `OPT-${optionId}`, description: `Valg ${optionId}`, deltaInclMinor: delta as MinorUnits,
});
const mk = (lineId: string, unit: bigint, quantity = 1, options: ReturnType<typeof opt>[] = []): OrderLine => ({
  orderLineId: lineId, productId: 'P', variantId: 'V', artId: 'COFFEE', artGroupId: 'AG-1', description: `Vare ${lineId}`,
  unitPriceInclMinor: unit as MinorUnits, taxRule: STANDARD_RATE, options, quantity,
});
const qntOf = (l: OrderLine): string => toFinaliseLines([l])[0]!.qnt!;

const add = (orderId: string, seq: number, line: OrderLine, emp = E1, at?: string) =>
  put(PREFINAL_EVENT_TYPE.lineAdded, { ...saleLineAddedV2Payload(orderId, seq, line) }, emp, at);
const park = (orderId: string, seq: number, emp = E1, at?: string) =>
  put(OPEN_ORDER_EVENT_TYPE.parked, { ...saleParkedPayload(orderId, seq, `T-${orderId}`) }, emp, at);
const remove = (orderId: string, seq: number, line: OrderLine, emp = E1) =>
  put(OPEN_ORDER_EVENT_TYPE.lineRemoved, { ...saleLineRemovedPayload(orderId, seq, line) }, emp);
const change = (orderId: string, seq: number, before: OrderLine, after: OrderLine, emp = E1) =>
  put(OPEN_ORDER_EVENT_TYPE.lineChanged, {
    ...saleLineChangedPayload(orderId, seq, { qnt: qntOf(before), amntInMinor: lineAmntInMinorOf(before) }, after),
  }, emp);
const approve = (forEventId: string, orderId: string, lineId: string, action = 'order.line_void', bind: Record<string, string> = { orderId, orderLineId: lineId }) =>
  put('authority.approved', { action, forEventId, requestedByEmployeeId: E2, selfApproved: false, bind }, MGR);

const rowOf = async (orderId: string) => (await removals(db, DAY)).filter((r) => r.orderId === orderId);

beforeAll(async () => {
  db = await migratedDb();
  await db.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, created_at) VALUES
       ($1, $2, '1003', 'Anden', 'M-1003', '2026-05-01T08:00:00Z'),
       ($3, $2, '1004', 'Chef', 'M-1004', '2026-05-01T08:00:00Z')`,
    [E2, ID.company, MGR],
  );
}, 120_000);

afterAll(closeAll);

describe(`U-T6 · AC-24 removals query [${LEG}]`, () => {
  it('QUERY_VERSION is bumped; the query is read-only', async () => {
    expect(QUERY_VERSION).toBe('2');
    const before = await db.query('SELECT count(*)::text AS c FROM journal_event');
    await removals(db, DAY);
    expect(await db.query('SELECT count(*)::text AS c FROM journal_event')).toEqual(before);
  });

  it('a removal of a colleague\'s line WITH options: amount is the last snapshot total, every column, approval linked', async () => {
    const line = mk('A1', 3500n, 1, [opt('o1', 500n)]);                    // 4000 incl. option
    await add('OA', 1, line, E1);
    await park('OA', 2, E1);
    const removed = await remove('OA', 3, line, E2);
    await approve(removed, 'OA', 'A1');
    const [row, ...rest] = await rowOf('OA');
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({
      employeeId: E2, day: '2026-06-02', registerId: ID.register, orderId: 'OA', orderLabel: 'T-OA', eventId: removed,
      lineDescription: 'Vare A1', quantityRemoved: 1, amountBeforeMinor: '4000', amountAfterMinor: null,
      addedBy: E1, foreign: true, approvingManager: MGR,
    });
    expect(row!.amountBeforeMinor).toBe(String(lineAmntInMinorOf(line)));
  });

  it('a removed line takes its amount from the LAST snapshot (a later line_changed), not the add', async () => {
    const v1 = mk('A2', 2000n, 1, [opt('o1', 500n)]);                      // 2500
    const v2 = mk('A2', 2000n, 1, [opt('o1', 300n)]);                      // 2300 (listed too)
    await add('OA2', 1, v1, E1);
    await change('OA2', 2, v1, v2, E1);
    await remove('OA2', 3, v2, E1);
    const rows = await rowOf('OA2');
    expect(rows.map((r) => [r.amountBeforeMinor, r.amountAfterMinor])).toEqual([['2500', '2300'], ['2300', null]]);
  });

  it('a swap to a DEARER option is not listed, even when the main price drops (before and after both include options)', async () => {
    const before = mk('B1', 5000n);                                         // 5000
    const after = mk('B1', 4800n, 1, [opt('o1', 500n)]);                    // 5300: main alone (4800) would look lower
    await add('OB', 1, before, E1);
    await change('OB', 2, before, after, E1);
    expect(await rowOf('OB')).toEqual([]);
  });

  it('an equal-value swap is not listed either', async () => {
    const before = mk('B2', 5000n);
    const after = mk('B2', 4500n, 1, [opt('o1', 500n)]);
    await add('OB2', 1, before, E1);
    await change('OB2', 2, before, after, E1);
    expect(await rowOf('OB2')).toEqual([]);
  });

  it('a CHEAPER option at the same main price is listed: both amounts include options, quantityRemoved 0', async () => {
    const before = mk('C1', 5000n, 1, [opt('o1', 500n)]);                   // 5500
    const after = mk('C1', 5000n, 1, [opt('o2', 200n)]);                    // 5200
    await add('OC', 1, before, E1);
    await change('OC', 2, before, after, E2);
    const [row] = await rowOf('OC');
    expect(row).toMatchObject({
      employeeId: E2, lineDescription: 'Vare C1', quantityRemoved: 0, amountBeforeMinor: '5500', amountAfterMinor: '5200',
      addedBy: E1, foreign: true, approvingManager: null,
    });
  });

  it('quantity 3 -> 1 reports quantityRemoved 2', async () => {
    const before = mk('D1', 1000n, 3);
    const after = mk('D1', 1000n, 1);
    await add('OD', 1, before, E1);
    await change('OD', 2, before, after, E1);
    const [row] = await rowOf('OD');
    expect(row).toMatchObject({ quantityRemoved: 2, amountBeforeMinor: '3000', amountAfterMinor: '1000', foreign: false });
  });

  it('a raised quantity with a cheaper option reports 0 removed, never negative', async () => {
    const before = mk('D2', 2000n, 1, [opt('o1', 1500n)]);                  // 3500
    const after = mk('D2', 1000n, 2);                                       // 2000
    await add('OD2', 1, before, E1);
    await change('OD2', 2, before, after, E1);
    expect((await rowOf('OD2'))[0]).toMatchObject({ quantityRemoved: 0, amountBeforeMinor: '3500', amountAfterMinor: '2000' });
  });

  it('foreign by PARK on the operator\'s own line, by orderSeq and not by time (the park is stamped EARLIER than the add)', async () => {
    const line = mk('E1', 1000n);
    await add('OE', 1, line, E1, '2026-06-02T11:30:00.000Z');
    await park('OE', 2, E1, '2026-06-02T11:00:00.000Z');                    // earlier clock, later seq
    await remove('OE', 3, line, E1);
    expect((await rowOf('OE'))[0]).toMatchObject({ employeeId: E1, addedBy: E1, foreign: true });
  });

  it('an own line added AFTER the latest park is not foreign (even though an earlier park exists)', async () => {
    const line = mk('E2', 1000n);
    await park('OE2', 1, E1);
    await add('OE2', 2, line, E1);
    await remove('OE2', 3, line, E1);
    expect((await rowOf('OE2'))[0]).toMatchObject({ foreign: false });
  });

  it('a park AFTER the removal does not make it foreign', async () => {
    const line = mk('E3', 1000n);
    await add('OE3', 1, line, E1);
    await remove('OE3', 2, line, E1);
    await park('OE3', 3, E1);
    expect((await rowOf('OE3'))[0]).toMatchObject({ foreign: false });
  });

  it('an own line after a colleague signed in and out is not foreign (no sign-in watermark)', async () => {
    const line = mk('F1', 1000n);
    await add('OF', 1, line, E1);
    await put('staff.signed_in', { employeeId: E2 }, E2);
    await put('staff.signed_in', { employeeId: E1 }, E1);
    await remove('OF', 2, line, E1);
    expect((await rowOf('OF'))[0]).toMatchObject({ foreign: false, addedBy: E1, employeeId: E1 });
  });

  it('an approval with the wrong action, or the wrong bind, is not linked; the right one is', async () => {
    const wrongAction = mk('G1', 1000n);
    await add('OG', 1, wrongAction, E1);
    const r1 = await remove('OG', 2, wrongAction, E2);
    await approve(r1, 'OG', 'G1', 'sale.void');
    const wrongLine = mk('G2', 1000n);
    await add('OG', 3, wrongLine, E1);
    const r2 = await remove('OG', 4, wrongLine, E2);
    await approve(r2, 'OG', 'G2', 'order.line_void', { orderId: 'OG', orderLineId: 'OTHER' });
    const wrongOrder = mk('G3', 1000n);
    await add('OG', 5, wrongOrder, E1);
    const r3 = await remove('OG', 6, wrongOrder, E2);
    await approve(r3, 'OG', 'G3', 'order.line_void', { orderId: 'OTHER', orderLineId: 'G3' });
    const good = mk('G4', 1000n);
    await add('OG', 7, good, E1);
    const r4 = await remove('OG', 8, good, E2);
    await approve(r4, 'OG', 'G4');
    const byLine = new Map((await rowOf('OG')).map((r) => [r.lineDescription, r.approvingManager]));
    expect(byLine.get('Vare G1')).toBeNull();
    expect(byLine.get('Vare G2')).toBeNull();
    expect(byLine.get('Vare G3')).toBeNull();
    expect(byLine.get('Vare G4')).toBe(MGR);
  });

  it('a v1 sale.line_added has no orderSeq: foreign when any park precedes the removal, otherwise the adder rule alone', async () => {
    const parkedLine = mk('H1', 1000n);
    await put(PREFINAL_EVENT_TYPE.lineAdded, { ...saleLineAddedV1('OH', parkedLine) }, E1);
    await park('OH', 1, E1);
    await remove('OH', 2, parkedLine, E1);
    expect((await rowOf('OH'))[0]).toMatchObject({ addedBy: E1, foreign: true, amountBeforeMinor: '1000' });
    const plain = mk('H2', 1000n);
    await put(PREFINAL_EVENT_TYPE.lineAdded, { ...saleLineAddedV1('OH2', plain) }, E1);
    await remove('OH2', 1, plain, E1);
    expect((await rowOf('OH2'))[0]).toMatchObject({ addedBy: E1, foreign: false });
  });
});
