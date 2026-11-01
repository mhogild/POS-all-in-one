/**
 * Item 7, U-D0: the day-end contract stub. Constants, the strict v1 checks (AC-Z.43), the refusal strings and the
 * unimplemented bodies. No DB, so no PGlite. Behaviour is U-D1…U-D13's.
 */
import { describe, expect, it } from 'vitest';
import { DRAWER_ERROR_DA } from '../../src/drawer/messages';
import {
  assertDrawerClosedV1, assertDrawerOpenedV1, drawerClosedV1Problem, drawerOpenedV1Problem, isDrawerClosedV1, isDrawerOpenedV1,
} from '../../src/drawer/payload-checks';
import { listOpenOrders } from '../../src/drawer/open-orders-interim';
import { DrawerError } from '../../src/drawer/service';
import {
  CASH_UNIT_MINOR, DAY_END_PAYLOAD_SCHEMA_VERSION, DKK_DENOMINATIONS_MINOR, DRAWER_EVENT_TYPES, MAX_COUNT_ATTEMPTS, VARIANCE_REASON_CODES,
  type DrawerClosedV1, type DrawerErrorCode, type DrawerOpenedV1,
} from '../../src/drawer/types';
import { computePeriodReport, createReportService, DAY_END_REPORT_ERROR_DA, DayEndReportError } from '../../src/reports/day-end';
import { assertXReportV1, assertZReportV1, isXReportV1, isZReportV1 } from '../../src/reports/period-payload-checks';
import type { XReportV1, ZReportV1 } from '../../src/reports/period-types';

const U = (n: number): string => `01930000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const opened = (): DrawerOpenedV1 => ({
  schemaVersion: 1, sessionId: U(1), sessionSeq: 1, periodZNumber: 1, cashRegisterId: 'reg-1', floatMinor: '80000',
  denominations: [{ denominationMinor: 10000, count: 8 }], openedAfterNr: null, carriedInCashLegs: [],
  standardFloatMinor: '100000', floatDeviationMinor: '-20000',
});
const attempt = (counted: string, expected: string, variance: string, through: string | null = '12') =>
  ({ countedMinor: counted, denominations: null, expectedMinor: expected, varianceMinor: variance, throughNr: through, submittedBy: 'emp-1' });
const closed = (): DrawerClosedV1 => ({
  schemaVersion: 1, sessionId: U(1), cashRegisterId: 'reg-1', floatMinor: '80000', countedMinor: '104500', denominations: null,
  expectedMinor: '106500', varianceMinor: '-2000', reasonCode: 'COUNT_ERROR', closedThroughNr: '12',
  countAttempts: [attempt('104500', '106500', '-2000')], heldCashLegs: [], xReportsInSession: [U(9)],
});
const fig = { salesInclMinor: '106500', returnsInclMinor: '0', netInclMinor: '106500' };
const common = () => ({
  schemaVersion: 1 as const, contentVersion: 1 as const, provisional: true as const, cashRegisterId: 'reg-1', periodZNumber: 1,
  fromNrExclusive: null, throughNr: '12', firstNr: '1', lastNr: '12', transDates: ['2026-10-31'],
  totals: [{ currency: 'DKK', sales: { inclMinor: '106500', exclMinor: '85200', count: 3 },
    returns: { inclMinor: '0', exclMinor: '0', count: 0, byKind: [] }, net: { inclMinor: '106500', exclMinor: '85200' }, journalTransactionCount: 3 }], tenders: [], vatRates: [], training: [], voided: [],
  vatReconciliation: [{ currency: 'DKK', diffExclMinor: '0', diffInclMinor: '0' }],
  sellers: [{ empId: 'e1', currency: 'DKK', count: 3, netInclMinor: '106500' }],
  empPayments: [{ empId: 'e1', paymentType: 'CASH', currency: 'DKK', count: 3, netAmountMinor: '106500' }],
  artGroups: [{ artGroupId: null, currency: 'DKK', lineCount: 4, netInclMinor: '106500', quantity: '4.35', saleCount: 2 }],
  openingFloatMinor: '80000',
  drawerSessions: [{ sessionId: U(1), sessionSeq: 1, openEventId: U(2), closeEventId: null, openedBy: 'e1', closedBy: null, floatMinor: '80000',
    standardFloatMinor: null, floatDeviationMinor: null, countedMinor: null, expectedMinor: null, varianceMinor: null, reasonCode: null,
    countAttemptCount: 0, firstCountVarianceMinor: null, xReportsInSession: [] }],
  openCashBoxCount: 1, grandTotals: [{ currency: 'DKK', ...fig }], grandTotalCheck: [{ currency: 'DKK', ok: true, journal: fig, carried: fig }],
  zeroByAbsence: { receiptProformaCount: 0 as const, receiptProformaAmountMinor: '0' as const, discountCount: 0 as const, discountAmountMinor: '0' as const,
    receiptDeliveryCount: 0 as const, receiptDeliveryAmountMinor: '0' as const },
  openOrders: { count: 0, openValueMinor: '0', takenLegsMinor: '0' }, cashOutsideSessionsMinor: '0',
});
const zReport = (): ZReportV1 => ({ ...common(), zNumber: 1 });
const xReport = (): XReportV1 => ({ ...common(), xNumber: 1, drawerSessionId: U(1) });

const mut = <T extends object>(base: T, patch: Record<string, unknown>): unknown => ({ ...base, ...patch });
const without = (base: object, key: string): unknown => { const c = { ...base } as Record<string, unknown>; delete c[key]; return c; };

describe('constants (AC-Z.20…28, P-10)', () => {
  it('are the frozen sets', () => {
    expect(DRAWER_EVENT_TYPES).toEqual(['drawer.opened', 'drawer.closed']);
    expect(DAY_END_PAYLOAD_SCHEMA_VERSION).toBe(1);
    expect(VARIANCE_REASON_CODES).toEqual(['COUNT_ERROR', 'CHANGE_GIVEN', 'TENDER_MISKEYED', 'PETTY_CASH', 'OTHER', 'UNKNOWN']);
    expect(DKK_DENOMINATIONS_MINOR).toHaveLength(11);
    expect(DKK_DENOMINATIONS_MINOR.every((d) => BigInt(d) % CASH_UNIT_MINOR === 0n)).toBe(true);
    expect(CASH_UNIT_MINOR).toBe(50n);
    expect(MAX_COUNT_ATTEMPTS).toBe(20);
  });
});

describe('drawer.opened v1 strict check', () => {
  it('accepts a full payload, with and without a standard float', () => {
    expect(isDrawerOpenedV1(opened())).toBe(true);
    expect(isDrawerOpenedV1({ ...opened(), standardFloatMinor: null, floatDeviationMinor: null })).toBe(true);
    expect(assertDrawerOpenedV1(opened()).sessionSeq).toBe(1);
  });
  it('refuses an unknown key, a missing key, a number for text and a wrong schemaVersion', () => {
    expect(drawerOpenedV1Problem(mut(opened(), { extra: 1 }))).toMatch(/extra is an unknown key/);
    for (const k of Object.keys(opened())) expect(isDrawerOpenedV1(without(opened(), k)), k).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { floatMinor: 80000 }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { schemaVersion: 2 }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { sessionSeq: 0 }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { periodZNumber: '1' }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { openedAfterNr: '007' }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { floatMinor: '-0' }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { floatDeviationMinor: '-0', standardFloatMinor: '80000' }))).toBe(false);
    expect(isDrawerOpenedV1(null)).toBe(false);
    expect(isDrawerOpenedV1([])).toBe(false);
    expect(() => assertDrawerOpenedV1(mut(opened(), { floatMinor: 1 }))).toThrow(TypeError);
  });
  it('refuses a broken float deviation and a half-configured standard float (D-720)', () => {
    expect(isDrawerOpenedV1(mut(opened(), { floatDeviationMinor: '-10000' }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { floatDeviationMinor: null }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { standardFloatMinor: null }))).toBe(false);
  });
  it('refuses bad denominations and a repeated carried-in leg', () => {
    expect(isDrawerOpenedV1(mut(opened(), { denominations: [{ denominationMinor: 75, count: 1 }] }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { denominations: [{ denominationMinor: 50, count: 1.5 }] }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { denominations: [{ denominationMinor: 50, count: 1 }, { denominationMinor: 50, count: 2 }] }))).toBe(false);
    const leg = { legEventId: U(5), saleEventId: U(6), amountMinor: '5000' };
    expect(isDrawerOpenedV1(mut(opened(), { carriedInCashLegs: [leg] }))).toBe(true);
    expect(isDrawerOpenedV1(mut(opened(), { carriedInCashLegs: [leg, leg] }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { carriedInCashLegs: [{ ...leg, saleEventId: undefined }] }))).toBe(false);
    expect(isDrawerOpenedV1(mut(opened(), { carriedInCashLegs: [{ ...leg, amountMinor: 5000n }] }))).toBe(false);
  });
});

describe('drawer.closed v1 strict check', () => {
  it('accepts one attempt, exactly 20 and MORE than 20 (D-748: no upper bound)', () => {
    expect(isDrawerClosedV1(closed())).toBe(true);
    const many = (n: number): DrawerClosedV1 => ({ ...closed(), countAttempts: Array.from({ length: n }, (_, i) =>
      i === n - 1 ? attempt('104500', '106500', '-2000') : attempt('100000', String(100000 + i * 50), String(-i * 50))) });
    expect(isDrawerClosedV1(many(MAX_COUNT_ATTEMPTS))).toBe(true);
    expect(isDrawerClosedV1(many(MAX_COUNT_ATTEMPTS + 1))).toBe(true);
    expect(isDrawerClosedV1(many(37))).toBe(true);
    expect(assertDrawerClosedV1(closed()).countAttempts).toHaveLength(1);
  });
  it('refuses zero attempts', () => {
    expect(drawerClosedV1Problem(mut(closed(), { countAttempts: [] }))).toMatch(/at least 1/);
  });
  it('refuses unknown, missing and number-for-text', () => {
    expect(isDrawerClosedV1(mut(closed(), { extra: 'x' }))).toBe(false);
    for (const k of Object.keys(closed())) expect(isDrawerClosedV1(without(closed(), k)), k).toBe(false);
    expect(isDrawerClosedV1(mut(closed(), { countedMinor: 104500 }))).toBe(false);
    expect(isDrawerClosedV1(mut(closed(), { varianceMinor: -2000 }))).toBe(false);
    expect(isDrawerClosedV1(mut(closed(), { countAttempts: [{ ...attempt('104500', '106500', '-2000'), extra: 1 }] }))).toBe(false);
    expect(isDrawerClosedV1(mut(closed(), { countAttempts: [{ ...attempt('104500', '106500', '-2000'), submittedBy: undefined }] }))).toBe(false);
    expect(isDrawerClosedV1(mut(closed(), { countAttempts: [attempt('104500', '106500', '-2000', '0')] }))).toBe(false);
    expect(() => assertDrawerClosedV1(mut(closed(), { countedMinor: 1 }))).toThrow(TypeError);
  });
  it('refuses broken arithmetic, a last attempt that is not the confirmed one, and a reason rule breach', () => {
    expect(isDrawerClosedV1(mut(closed(), { varianceMinor: '-2050' }))).toBe(false);
    expect(isDrawerClosedV1(mut(closed(), { countAttempts: [attempt('104500', '106500', '-2050')] }))).toBe(false);
    expect(isDrawerClosedV1(mut(closed(), { countAttempts: [attempt('106500', '106500', '0')] }))).toBe(false);
    expect(isDrawerClosedV1(mut(closed(), { reasonCode: null }))).toBe(false);                       // variance != 0 needs a reason
    expect(isDrawerClosedV1(mut(closed(), { reasonCode: 'NO_SUCH' }))).toBe(false);
    const zero = { ...closed(), countedMinor: '106500', varianceMinor: '0', reasonCode: null, countAttempts: [attempt('106500', '106500', '0')] };
    expect(isDrawerClosedV1(zero)).toBe(true);
    expect(isDrawerClosedV1({ ...zero, reasonCode: 'OTHER' })).toBe(false);                          // reason-not-applicable
  });
  it('expectedMinor is SIGNED (D-879, F-2): a journal-derived negative figure is a true statement and is carried, never clamped', () => {
    const neg = mut(closed(), { countedMinor: '0', expectedMinor: '-500', varianceMinor: '500', reasonCode: 'UNKNOWN',
      countAttempts: [attempt('0', '-500', '500')] }) as DrawerClosedV1;
    expect(drawerClosedV1Problem(neg)).toBeNull();
    // the arithmetic still binds: variance = counted - expected, also when expected < 0
    expect(isDrawerClosedV1(mut(neg, { varianceMinor: '-500' }))).toBe(false);
    expect(isDrawerClosedV1(mut(neg, { expectedMinor: '-0' }))).toBe(false);          // never '-0'
    expect(isDrawerClosedV1(mut(neg, { expectedMinor: -500 }))).toBe(false);          // text, not a number
    expect(isDrawerClosedV1(mut(neg, { countAttempts: [attempt('0', '-500', '500'), attempt('0', '-500', '500')] }))).toBe(true);
  });
  it('refuses a repeated or non-UUID xReportsInSession id and a repeated held leg', () => {
    expect(isDrawerClosedV1(mut(closed(), { xReportsInSession: [U(9), U(9)] }))).toBe(false);
    expect(isDrawerClosedV1(mut(closed(), { xReportsInSession: ['x1'] }))).toBe(false);
    expect(isDrawerClosedV1(mut(closed(), { xReportsInSession: [] }))).toBe(true);
    const leg = { legEventId: U(5), saleEventId: U(6), amountMinor: '5000' };
    expect(isDrawerClosedV1(mut(closed(), { heldCashLegs: [leg] }))).toBe(true);
    expect(isDrawerClosedV1(mut(closed(), { heldCashLegs: [leg, { ...leg, amountMinor: '1' }] }))).toBe(false);
  });
});

describe('X/Z period payload v1 strict check', () => {
  it('accepts a full Z and a full X', () => {
    expect(isZReportV1(zReport())).toBe(true);
    expect(isXReportV1(xReport())).toBe(true);
    expect(isXReportV1({ ...xReport(), drawerSessionId: null })).toBe(true);
    expect(assertZReportV1(zReport()).zNumber).toBe(1);
    expect(assertXReportV1(xReport()).xNumber).toBe(1);
  });
  it('refuses unknown, missing, bigint-in-figures and number-for-text', () => {
    expect(isZReportV1(mut(zReport(), { extra: 1 }))).toBe(false);
    for (const k of Object.keys(zReport())) expect(isZReportV1(without(zReport(), k)), k).toBe(false);
    for (const k of Object.keys(xReport())) expect(isXReportV1(without(xReport(), k)), k).toBe(false);
    expect(isZReportV1(mut(zReport(), { cashOutsideSessionsMinor: 0 }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { totals: [{ currency: 'DKK', n: 1n }] }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { provisional: false }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { zNumber: 2 }))).toBe(false);                      // zNumber === periodZNumber
    expect(isZReportV1(mut(zReport(), { transDates: ['31-10-2026'] }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { transDates: ['2026-99-99'] }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { transDates: ['2026-02-30'] }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { transDates: ['2028-02-29'] }))).toBe(true);
    expect(isDrawerOpenedV1(mut(opened(), { sessionId: U(1).toUpperCase() }))).toBe(true);        // ids are case-insensitive
    expect(isZReportV1(mut(zReport(), { zeroByAbsence: { ...zReport().zeroByAbsence, discountCount: 1 } }))).toBe(false);
    expect(isXReportV1(mut(xReport(), { drawerSessionId: 'nope' }))).toBe(false);
    expect(isXReportV1(zReport())).toBe(false);
    expect(isZReportV1(xReport())).toBe(false);
    expect(() => assertZReportV1(mut(zReport(), { cashOutsideSessionsMinor: 0 }))).toThrow(TypeError);
  });
  it('D-873: artGroups carry quantity (canonical signed decimal, <= 6 fraction digits) and saleCount', () => {
    const g = (o: object) => mut(zReport(), { artGroups: [{ ...zReport().artGroups[0]!, ...o }] });
    for (const q of ['0', '1', '-1', '0.35', '-0.000001', '12.5', '1234567.123456']) expect(isZReportV1(g({ quantity: q })), q).toBe(true);
    for (const q of ['-0', '1.0', '1.50', '0.1234567', '01', '.5', '1.', '', '1e3', 3, 1n]) expect(isZReportV1(g({ quantity: q })), String(q)).toBe(false);
    expect(isZReportV1(g({ saleCount: -1 }))).toBe(false);
    expect(isZReportV1(g({ saleCount: '2' }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { artGroups: [{ artGroupId: null, currency: 'DKK', lineCount: 1, netInclMinor: '0' }] }))).toBe(false); // old shape
    expect(isXReportV1(mut(xReport(), { artGroups: [{ ...xReport().artGroups[0]!, quantity: '1.0' }] }))).toBe(false);
  });
  it('TM-F8: an open session carries no count figure and no xReportsInSession', () => {
    const s = common().drawerSessions[0]!;
    expect(isXReportV1(mut(xReport(), { drawerSessions: [{ ...s, expectedMinor: '106500' }] }))).toBe(false);
    expect(isXReportV1(mut(xReport(), { drawerSessions: [{ ...s, varianceMinor: '0' }] }))).toBe(false);
    expect(isXReportV1(mut(xReport(), { drawerSessions: [{ ...s, xReportsInSession: [U(9)] }] }))).toBe(false);
    for (const patch of [{ firstCountVarianceMinor: '-2000' }, { reasonCode: 'OTHER' }, { closedBy: 'e2' }, { countAttemptCount: 3 }, { countedMinor: '1' }]) {
      expect(isXReportV1(mut(xReport(), { drawerSessions: [{ ...s, ...patch }] })), JSON.stringify(patch)).toBe(false);
    }
    const done = { ...s, closeEventId: U(3), closedBy: 'e1', countedMinor: '104500', expectedMinor: '106500', varianceMinor: '-2000',
      reasonCode: 'COUNT_ERROR', countAttemptCount: 1, firstCountVarianceMinor: '-2000', xReportsInSession: [U(9)] };
    expect(isZReportV1(mut(zReport(), { drawerSessions: [done] }))).toBe(true);
    // a closed session is as consistent as drawer.closed (D-793)
    expect(isZReportV1(mut(zReport(), { drawerSessions: [{ ...done, varianceMinor: '-999' }] }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { drawerSessions: [{ ...done, reasonCode: null }] }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { drawerSessions: [{ ...done, countAttemptCount: 0 }] }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { drawerSessions: [{ ...done, expectedMinor: null }] }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { drawerSessions: [{ ...done, closedBy: null }] }))).toBe(false);
    expect(isZReportV1(mut(zReport(), { drawerSessions: [{ ...done, countedMinor: '106500', expectedMinor: '106500', varianceMinor: '0', reasonCode: null }] }))).toBe(true);
    // a negative expected figure (F-2) appears in a closed session summary as well
    expect(isZReportV1(mut(zReport(), { drawerSessions: [{ ...done, countedMinor: '0', expectedMinor: '-500', varianceMinor: '500', firstCountVarianceMinor: '500' }] }))).toBe(true);
  });
});

describe('refusal codes and Danish strings (P-10; proposed, the product manager owns the wording)', () => {
  const CODES: readonly DrawerErrorCode[] = ['invalid-input', 'drawer-already-open', 'drawer-not-open', 'not-a-cash-amount', 'invalid-denomination',
    'denomination-sum-mismatch', 'count-required', 'count-attempts-exhausted', 'count-stale', 'reason-required', 'reason-not-applicable',
    'drawer-state-inconsistent'];
  it('every drawer code has a Danish string and DrawerError carries it', () => {
    expect(Object.keys(DRAWER_ERROR_DA).sort()).toEqual([...CODES].sort());
    for (const c of CODES) { const e = new DrawerError(c, 'detail'); expect(e.messageDa).toBe(DRAWER_ERROR_DA[c]); expect(e.code).toBe(c); expect(e.messageDa.length).toBeGreaterThan(0); }
    expect(DRAWER_ERROR_DA['count-stale']).toBe('Kassebeholdningen har ændret sig siden optællingen. Tæl igen.');
    expect(DRAWER_ERROR_DA['count-attempts-exhausted']).toBe('Der er talt 20 gange. Bekræft den seneste optælling.');
  });
  it('the report service codes carry Danish strings', () => {
    expect(Object.keys(DAY_END_REPORT_ERROR_DA).sort()).toEqual(['active-order', 'drawer-open', 'invalid-input', 'open-order']);
    expect(new DayEndReportError('drawer-open', 'x').messageDa).toBe('Tæl kassen før Z-rapporten.');
  });
});

describe('bodies are not implemented in U-D0', () => {
  it('every body throws or rejects "not implemented"', async () => {
    expect(() => createReportService({} as never)).toThrow(/not implemented/);
    // listOpenOrders has a body since U-D6 (merged into this branch): its own tests live in open-orders-interim.test.ts
    await expect(computePeriodReport({} as never, { companyId: 'c', cashRegisterId: 'r', openOrders: {} as never, openSessionId: null })).rejects.toThrow(/not implemented/);
  });
});
