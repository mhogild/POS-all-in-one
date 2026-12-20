/**
 * Item 7, U-D9: `verifyZSequence` findings (AC-Z.40; PLAN-fix-4/D-933's set) and the KR2.2(a) query (AC-Z.30).
 * One PGlite per file (the S-R2 fixture style: synthetic day-end events through the REAL appenders; tampering
 * goes through the owner with the journal triggers disabled, like U-D7b's last describe). Detection only on a
 * PGlite till (unsigned events, O-4 qualifiers). PG leg never run (PG17-unproven, D-224).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { asEventId, type EventId } from '../../src/contract/types';
import type { Db } from '../../src/db/port';
import { drawerOpenedV1Problem } from '../../src/drawer/payload-checks';
import type { DrawerClosedV1, DrawerOpenedV1, VarianceReasonCode } from '../../src/drawer/types';
import {
  appendDrawerClosed, appendDrawerOpened, appendXReport, appendZReport, type DayEndEventContext,
} from '../../src/journal/day-end-events';
import { append } from '../../src/journal/repository';
import { krDayEnd } from '../../src/reports/kr-day-end';
import type { XReportV1, ZReportV1 } from '../../src/reports/period-types';
import { deriveDayEndEvents, loadDayEndEvents, verifyZSequence } from '../../src/reports/verify-z';
import { closeTestHandles, freshTestDb, type TestHandles } from '../support/db-handles';
import { asOwnerWithJournalTriggersDisabled } from '../support/journal-tamper';

const ID = {
  company: '018f7c00-00d6-7000-8000-000000000001',
  location: '018f7c00-00d6-7000-8000-000000000003',
  regA: '018f7c00-00d6-7000-8000-000000000005',
  regB: '018f7c00-00d6-7000-8000-000000000006',
  emp: '018f7c00-00d6-7000-8000-000000000011',
} as const;
const sid = (n: number): string => `018f7c00-00d6-7000-8000-${String(0x900 + n).padStart(12, '0')}`;
const BASE = Date.parse('2026-11-01T08:00:00.000Z');
const Q = { companyId: ID.company, cashRegisterId: ID.regA };

let h: TestHandles;
let db: Db;
let evSeq = 0x100;
const nextId = (): string => `018f7c00-00d6-7000-8000-${String(evSeq++).padStart(12, '0')}`;

async function reset(): Promise<void> {
  await closeTestHandles();
  evSeq = 0x100;
  h = await freshTestDb();
  db = h.app;
  const o = h.owner;
  await o.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [ID.company, '15150046', 'TEST-ONLY U-D9 ApS']);
  await o.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [ID.location, ID.company, 'Test']);
  await o.query(`INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
                 VALUES ($1, $3, $4, 'R-1', 'SN-D9-1'), ($2, $3, $4, 'R-2', 'SN-D9-2')`, [ID.regA, ID.regB, ID.company, ID.location]);
  await o.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, '4601', 'Test', 'Anna')`, [ID.emp, ID.company]);
}
beforeEach(reset);
afterEach(async () => { await closeTestHandles(); });

const opened = (o: { session: number; seq: number; pz: number; reg?: string; afterNr: string | null; float?: string; stdFloat?: string | null }): DrawerOpenedV1 => ({
  schemaVersion: 1, sessionId: sid(o.session), sessionSeq: o.seq, periodZNumber: o.pz, cashRegisterId: o.reg ?? ID.regA, floatMinor: o.float ?? '80000',
  denominations: null, openedAfterNr: o.afterNr, carriedInCashLegs: [],
  standardFloatMinor: o.stdFloat ?? null, floatDeviationMinor: o.stdFloat === undefined || o.stdFloat === null ? null : String(BigInt(o.float ?? '80000') - BigInt(o.stdFloat)),
});
const closed = (o: { session: number; reg?: string; counted: string; expected: string; reason?: VarianceReasonCode; xs?: readonly string[] }): DrawerClosedV1 => {
  const variance = (BigInt(o.counted) - BigInt(o.expected)).toString();
  return {
    schemaVersion: 1, sessionId: sid(o.session), cashRegisterId: o.reg ?? ID.regA, floatMinor: '80000', countedMinor: o.counted, denominations: null,
    expectedMinor: o.expected, varianceMinor: variance, reasonCode: o.reason ?? (variance === '0' ? null : 'COUNT_ERROR'), closedThroughNr: null,
    countAttempts: [{ countedMinor: o.counted, denominations: null, expectedMinor: o.expected, varianceMinor: variance, throughNr: null, submittedBy: ID.emp }],
    heldCashLegs: [], xReportsInSession: o.xs ?? [],
  };
};
const fig = { salesInclMinor: '106500', returnsInclMinor: '0', netInclMinor: '106500' };
const common = (o: { reg?: string; pz: number; from: string | null; through: string | null; sessions: ZReportV1['drawerSessions'] }) => ({
  schemaVersion: 1 as const, contentVersion: 1 as const, provisional: true as const, cashRegisterId: o.reg ?? ID.regA, periodZNumber: o.pz,
  fromNrExclusive: o.from, throughNr: o.through, firstNr: o.through === null ? null : '1', lastNr: o.through, transDates: ['2026-11-01'],
  totals: [], tenders: [], vatRates: [], training: [], voided: [],
  vatReconciliation: [{ currency: 'DKK', diffExclMinor: '0', diffInclMinor: '0' }],
  sellers: [], empPayments: [], artGroups: [{ artGroupId: null, currency: 'DKK', lineCount: 4, netInclMinor: '106500', quantity: '4', saleCount: 3 }],
  openingFloatMinor: '80000', drawerSessions: o.sessions, openCashBoxCount: 0,
  grandTotals: [{ currency: 'DKK', ...fig }], grandTotalCheck: [{ currency: 'DKK', ok: true, journal: fig, carried: fig }],
  zeroByAbsence: { receiptProformaCount: 0 as const, receiptProformaAmountMinor: '0' as const, discountCount: 0 as const, discountAmountMinor: '0' as const,
    receiptDeliveryCount: 0 as const, receiptDeliveryAmountMinor: '0' as const },
  openOrders: { count: 0, openValueMinor: '0', takenLegsMinor: '0' }, cashOutsideSessionsMinor: '0',
});
interface Ids { open: string; xs: string[]; close: string; z: string | null }
interface DayOpts {
  reg?: string; zNumber?: number | null; xNumbers?: number[]; session?: number; seq?: number; pz?: number;
  counted?: string; expected?: string; reason?: VarianceReasonCode; sessionsInZ?: ZReportV1['drawerSessions'] | null;
}
const at = (day: number, minute: number): Date => new Date(BASE + day * 86_400_000 + minute * 60_000);
const ctx = (reg: string, eventId: string, occurredAt: Date): DayEndEventContext => ({
  eventId: asEventId(eventId), companyId: ID.company, locationId: ID.location, cashRegisterId: reg, employeeId: ID.emp, occurredAt,
});
const through = (d: number): string => String(d * 10);
const from = (d: number): string | null => (d === 1 ? null : through(d - 1));

/** One fixture day (d = 1, 2, ...): open, X(s), close, Z — appended in this order through the real appenders. */
async function day(d: number, o: DayOpts = {}): Promise<Ids> {
  const reg = o.reg ?? ID.regA;
  const session = o.session ?? d;
  const seq = o.seq ?? d;
  const pz = o.pz ?? d;
  const counted = o.counted ?? '106500';
  const expected = o.expected ?? '106500';
  const ids: Ids = { open: nextId(), xs: [], close: '', z: null };
  await db.transaction((tx) => appendDrawerOpened(tx, ctx(reg, ids.open, at(d, 0)), opened({ session, seq, pz, reg, afterNr: from(d) })));
  for (const n of o.xNumbers ?? [1, 2]) {
    const id = nextId();
    ids.xs.push(id);
    const x: XReportV1 = { ...common({ reg, pz, from: from(d), through: through(d), sessions: [] }), xNumber: n, drawerSessionId: sid(session) };
    await db.transaction((tx) => appendXReport(tx, ctx(reg, id, at(d, 10 + n)), x));
  }
  ids.close = nextId();
  const closePayload = closed({ session, reg, counted, expected, reason: o.reason, xs: ids.xs });
  await db.transaction((tx) => appendDrawerClosed(tx, ctx(reg, ids.close, at(d, 30)), closePayload));
  if (o.zNumber !== null) {
    const zn = o.zNumber ?? d;
    ids.z = nextId();
    const summary = { sessionId: sid(session), sessionSeq: seq, openEventId: ids.open, closeEventId: ids.close, openedBy: ID.emp, closedBy: ID.emp, floatMinor: '80000',
      standardFloatMinor: null, floatDeviationMinor: null, countedMinor: counted, expectedMinor: expected, varianceMinor: closePayload.varianceMinor,
      reasonCode: closePayload.reasonCode, countAttemptCount: 1, firstCountVarianceMinor: closePayload.varianceMinor, xReportsInSession: ids.xs };
    const z: ZReportV1 = { ...common({ reg, pz: zn, from: from(d), through: through(d), sessions: o.sessionsInZ ?? [summary] }), zNumber: zn };
    await db.transaction((tx) => appendZReport(tx, ctx(reg, ids.z as string, at(d, 40)), z));
  }
  return ids;
}
const codes = async (reg: string = ID.regA): Promise<string[]> => (await verifyZSequence(db, { companyId: ID.company, cashRegisterId: reg })).map((f) => f.code);
const findings = async (reg: string = ID.regA) => verifyZSequence(db, { companyId: ID.company, cashRegisterId: reg });

describe('U-D9 verifyZSequence: clean day, detection, AC-Z.40', () => {
  it('two clean days: no findings; the model matches (sessions, Z chain, X per period)', async () => {
    await day(1); await day(2);
    expect(await findings()).toEqual([]);
    const d = deriveDayEndEvents(await loadDayEndEvents(db, Q));
    expect(d.sessions.map((s) => [s.sessionSeq, s.periodZNumber, s.closingZNumber])).toEqual([[1, 1, 1], [2, 2, 2]]);
    expect(d.z.map((z) => [z.zNumber, z.fromNr, z.throughNr])).toEqual([[1, null, '10'], [2, '10', '20']]);
    expect(d.xByPeriod).toEqual({ 1: [1, 2], 2: [1, 2] });
    expect(d.state).toEqual({ open: false, latestSessionId: sid(2), latestSeq: 2 });
  });

  it('AC-Z.40 falsifier: deleting Z #2 of three reports BOTH z-number-gap and z-period-gap, naming the Z event', async () => {
    await day(1); const two = await day(2); await day(3);
    await asOwnerWithJournalTriggersDisabled(db, 'journal_event', (o) => o.query('DELETE FROM journal_event WHERE event_id = $1', [two.z]));
    const f = await findings();
    expect(f.map((x) => x.code)).toEqual(expect.arrayContaining(['z-number-gap', 'z-period-gap']));
    expect(f.find((x) => x.code === 'z-number-gap')).toMatchObject({ eventId: (await loadDayEndEvents(db, Q)).find((r) => r.type === 'report.z_generated' && (r.payload as ZReportV1).zNumber === 3)!.eventId, detail: 'expected 2, found 3' });
    expect(f.find((x) => x.code === 'z-period-gap')!.detail).toContain('fromNrExclusive 20 != Z1 throughNr 10');
  });

  it('a planted grandTotalCheck ok=false is a grand-total-mismatch naming the Z event (AC-Z.38 shown, AC-Z.40 flags)', async () => {
    const one = await day(1);
    await asOwnerWithJournalTriggersDisabled(db, 'journal_event', (o) => o.query(
      `UPDATE journal_event SET payload = jsonb_set(payload, '{grandTotalCheck,0,ok}', 'false'::jsonb) WHERE event_id = $1`, [one.z]));
    const f = await findings();
    expect(f).toEqual([{ code: 'grand-total-mismatch', eventId: one.z, detail: 'Z1 grandTotalCheck not ok: DKK' }]);
  });

  it('an empty-period Z (fromNrExclusive = throughNr, nothing new between) is accepted, not a refusal (D-706/D-942)', async () => {
    await day(1);
    const two = await day(2, { zNumber: null });
    const z2 = nextId();
    const z: ZReportV1 = { ...common({ pz: 2, from: '10', through: '10', sessions: [{
      sessionId: sid(2), sessionSeq: 2, openEventId: two.open, closeEventId: two.close, openedBy: ID.emp, closedBy: ID.emp, floatMinor: '80000',
      standardFloatMinor: null, floatDeviationMinor: null, countedMinor: '106500', expectedMinor: '106500', varianceMinor: '0',
      reasonCode: null, countAttemptCount: 1, firstCountVarianceMinor: '0', xReportsInSession: two.xs }] }), zNumber: 2 };
    await db.transaction((tx) => appendZReport(tx, ctx(ID.regA, z2, at(2, 50)), z));
    expect(await findings()).toEqual([]);
  });

  it('duplicate zNumber, broken chain, orphan close, duplicate close, seq gap, X gap/duplicate, xReportsInSession and z-sessions mismatches, malformed payload', async () => {
    const a = await day(1, { xNumbers: [1, 3] });                       // x-number-gap in period 1
    const summary = { sessionId: sid(1), sessionSeq: 1, openEventId: a.open, closeEventId: a.close, openedBy: ID.emp, closedBy: ID.emp, floatMinor: '80000',
      standardFloatMinor: null, floatDeviationMinor: null, countedMinor: '106500', expectedMinor: '106500', varianceMinor: '0',
      reasonCode: null, countAttemptCount: 1, firstCountVarianceMinor: '0', xReportsInSession: a.xs };
    await db.transaction((tx) => appendZReport(tx, ctx(ID.regA, nextId(), at(1, 45)), { ...common({ pz: 1, from: null, through: '10', sessions: [summary] }), zNumber: 1 })); // duplicate-z-number only
    await db.transaction((tx) => appendZReport(tx, ctx(ID.regA, nextId(), at(2, 45)), { ...common({ pz: 2, from: '10', through: '20', sessions: [] }), zNumber: 2 })); // z-sessions-mismatch (session 5 has pz 2)
    await db.transaction((tx) => appendDrawerClosed(tx, ctx(ID.regA, nextId(), at(1, 50)), closed({ session: 1, counted: '106500', expected: '106500', xs: [a.xs[0]!] }))); // duplicate-close + x-reports-in-session-mismatch
    await db.transaction((tx) => appendDrawerClosed(tx, ctx(ID.regA, nextId(), at(1, 55)), closed({ session: 77, counted: '1', expected: '1' })));   // orphan-close
    await db.transaction((tx) => appendDrawerOpened(tx, ctx(ID.regA, nextId(), at(2, 0)), opened({ session: 5, seq: 3, pz: 2, afterNr: '10' })));      // session-seq-gap (expected 2, found 3) + period-z-missing
    await db.transaction((tx) => append(tx, { eventId: nextId() as EventId, companyId: ID.company, locationId: ID.location, cashRegisterId: ID.regA, employeeId: ID.emp,
      eventType: 'drawer.opened', occurredAt: at(2, 5), payload: { schemaVersion: 1 }, schemaVersion: 1, saftEventType: 'drawer.opened', saftPredefinedBasicId: null })); // payload-invalid
    expect(await codes()).toEqual(expect.arrayContaining([
      'x-number-gap', 'duplicate-z-number', 'z-sessions-mismatch', 'duplicate-close', 'x-reports-in-session-mismatch',
      'orphan-close', 'session-seq-gap', 'payload-invalid',
    ]));
    // a duplicate X number: re-append the same xNumber in period 1 through the appender
    await reset();
    await day(1, { xNumbers: [1, 1] });
    expect(await codes()).toEqual(expect.arrayContaining(['duplicate-x-number']));
  });

  it("another register's rows are excluded (same sessionSeq/zNumber on register B is neither a duplicate nor a gap on A)", async () => {
    await day(1); await day(2);
    await day(1, { reg: ID.regB, session: 11 });
    expect(await findings()).toEqual([]);
    expect(await findings(ID.regB)).toEqual([]);
  });
});

describe('U-D9 KR instrument: KR2.1 counts + contiguity, KR2.2(a) AC-Z.30', () => {
  it("AC-Z.30: closed with reasonCode CHANGE_GIVEN → unexplained 0, all-closes variance 2000", async () => {
    await day(1, { counted: '104500', expected: '106500', reason: 'CHANGE_GIVEN' });
    const kr = await krDayEnd(db, Q);
    expect(kr.kr21).toMatchObject({ xCount: 2, zCount: 1 });
    expect(kr.kr21.zFindings).toEqual([]);
    expect(kr.kr22a.unexplainedVarianceMinor).toBe(0n);
    expect(kr.kr22a.allClosesVarianceMinor).toBe(2000n);
    expect(kr.kr22a.firstCountVarianceMinor).toBe(2000n);
    expect(kr.kr22a.closesWhereConfirmedDiffersFromFirst).toBe(0);
    expect(kr.kr22a.closesWithXReports).toBe(1);
    expect(kr.kr22a.cashOutsideSessionsMinor).toBe(0n);
    expect(kr.kr22a.cashLegsTakenOutsideSessionsMinor).toBe(0n);   // this fixture's drawers carry and hold no legs
  });

  it("AC-Z.30: the same day closed with reasonCode UNKNOWN → unexplained 2000", async () => {
    await day(1, { counted: '104500', expected: '106500', reason: 'UNKNOWN' });
    const kr = await krDayEnd(db, Q);
    expect(kr.kr22a.unexplainedVarianceMinor).toBe(2000n);
    expect(kr.kr22a.allClosesVarianceMinor).toBe(2000n);
  });

  it('KR2.1 carries the AC-Z.40 findings (deleting Z #1 of two shows up in zFindings)', async () => {
    await day(1); await day(2);
    const z1 = await db.query<{ event_id: string }>(`SELECT event_id FROM journal_event WHERE event_type = 'report.z_generated' AND payload->>'zNumber' = '1'`);
    await asOwnerWithJournalTriggersDisabled(db, 'journal_event', (o) => o.query('DELETE FROM journal_event WHERE event_id = $1', [z1[0]!.event_id]));
    const kr = await krDayEnd(db, Q);
    expect(kr.kr21.zCount).toBe(1);
    expect(kr.kr21.zFindings.map((f) => f.code)).toEqual(expect.arrayContaining(['z-number-gap', 'z-period-gap']));
  });

  it('float deviation beside-figure: Σ|floatDeviationMinor| counts only sessions with a configured standard float (D-719/D-720)', async () => {
    await db.transaction((tx) => appendDrawerOpened(tx, ctx(ID.regA, nextId(), at(1, 0)), opened({ session: 1, seq: 1, pz: 1, afterNr: null, float: '90000', stdFloat: '80000' })));
    const kr = await krDayEnd(db, Q);
    expect(kr.kr22a.sumAbsFloatDeviationMinor).toBe(10000n);
    expect(drawerOpenedV1Problem((await loadDayEndEvents(db, Q))[0]!.payload)).toBeNull();
  });
});
