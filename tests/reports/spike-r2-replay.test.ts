/**
 * **S-R2 · replay of the four day-end event types** (item 7; PLAN §4 as re-scoped by PLAN-fix-3 / D-911, RESEARCH R-2).
 * Test-only spike: the replay helper below lives in this file and nothing is exported. U-D9 promotes it (`replay-day-end.test.ts`).
 *
 *  Core R-2 criteria (PLAN-fix-3):
 *    C1 the four types are appended in the stream pass and materialise nothing (`TRANSACTION_BEARING_EVENT_TYPES` untouched);
 *    C2 `deriveDrawerState` is identical before and after a `replayCompany` into a fresh store;
 *    C3 Z numbers and every stored payload are byte-identical after replay;
 *    C4 a planted clock regression changes nothing.
 *  "Recomputed Z figures deep-equal the frozen payload" is U-D9's (needs U-D7a1/U-D7a2): NOT tested here.
 *  Everything under "beyond R-2" is extra detection for the helper (missing Z, duplicate `sessionSeq`, orphan close, other register,
 *  idempotence, negative `expectedMinor`).
 *
 *  Honest limits: no sale is in the fixture day (synthetic `throughNr` values) - a sale would materialise, which is not the claim.
 *  Drawer events are unsigned (D-818): nothing here assumes a signature. PGlite only has run; `[PG, never run]` tests are PG17-unproven (D-224).
 *  No trigger is disabled anywhere: every "corrupt" journal below is reachable through the appenders or `append`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { asEventId, type EventId } from '../../src/contract/types';
import { readReplayStream, replayCompany, replayEvents, TRANSACTION_BEARING_EVENT_TYPES } from '../../src/core/replay';
import type { Db } from '../../src/db/port';
import { DrawerError } from '../../src/drawer/errors';
import { drawerClosedV1Problem, drawerOpenedV1Problem } from '../../src/drawer/payload-checks';
import { deriveDrawerState } from '../../src/drawer/state';
import { isDrawerSessionOpen } from '../../src/drawer/service';
import type { DrawerClosedV1, DrawerOpenedV1 } from '../../src/drawer/types';
import {
  appendDrawerClosed, appendDrawerOpened, appendXReport, appendZReport, DayEndEventError, type DayEndEventContext,
} from '../../src/journal/day-end-events';
import { append } from '../../src/journal/repository';
import { xReportV1Problem, zReportV1Problem } from '../../src/reports/period-payload-checks';
import type { XReportV1, ZReportV1 } from '../../src/reports/period-types';
import { storeLike } from '../sync/verify-batch-fixtures';
import { closeTestHandles, freshTestDb, IS_POSTGRES_LEG, type TestHandles } from '../support/db-handles';

const ON_PG = IS_POSTGRES_LEG;
const ID = {
  company: '018f7c00-00d6-7000-8000-000000000001',
  location: '018f7c00-00d6-7000-8000-000000000003',
  regA: '018f7c00-00d6-7000-8000-000000000005',
  regB: '018f7c00-00d6-7000-8000-000000000006',
  emp: '018f7c00-00d6-7000-8000-000000000011',
} as const;
const sid = (n: number): string => `018f7c00-00d6-7000-8000-${String(0x900 + n).padStart(12, '0')}`;
const BASE = Date.parse('2026-11-01T08:00:00.000Z');

let h: TestHandles;
let db: Db;
let evSeq = 0x100;
const nextId = (): string => `018f7c00-00d6-7000-8000-${String(evSeq++).padStart(12, '0')}`;

/** A fresh, seeded database (closes any previous one). */
async function reset(): Promise<void> {
  await closeTestHandles();
  evSeq = 0x100;
  h = await freshTestDb();
  db = h.app;
  const o = h.owner;
  await o.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [ID.company, '15150046', 'TEST-ONLY S-R2 ApS']);
  await o.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [ID.location, ID.company, 'Test']);
  await o.query(`INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
                 VALUES ($1, $3, $4, 'R-1', 'SN-R2-1'), ($2, $3, $4, 'R-2', 'SN-R2-2')`, [ID.regA, ID.regB, ID.company, ID.location]);
  await o.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, '4601', 'Test', 'Anna')`, [ID.emp, ID.company]);
}
beforeEach(reset);
afterEach(async () => { await closeTestHandles(); });

// ---- fixture builders (payloads pass main's strict checks, contract 1.28.0; U-D3b adds artGroups quantity/saleCount in 1.29.0) --------
const opened = (o: { session: number; seq: number; pz: number; reg?: string; afterNr: string | null; float?: string }): DrawerOpenedV1 => ({
  schemaVersion: 1, sessionId: sid(o.session), sessionSeq: o.seq, periodZNumber: o.pz, cashRegisterId: o.reg ?? ID.regA, floatMinor: o.float ?? '80000',
  denominations: null, openedAfterNr: o.afterNr, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null,
});
const closed = (o: { session: number; reg?: string; float?: string; counted: string; expected: string; xs?: readonly string[] }): DrawerClosedV1 => {
  const variance = (BigInt(o.counted) - BigInt(o.expected)).toString();
  return {
    schemaVersion: 1, sessionId: sid(o.session), cashRegisterId: o.reg ?? ID.regA, floatMinor: o.float ?? '80000', countedMinor: o.counted, denominations: null,
    expectedMinor: o.expected, varianceMinor: variance, reasonCode: variance === '0' ? null : 'COUNT_ERROR', closedThroughNr: null,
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
  sellers: [], empPayments: [], artGroups: [{ artGroupId: null, currency: 'DKK', lineCount: 4, netInclMinor: '106500' }],
  openingFloatMinor: '80000', drawerSessions: o.sessions, openCashBoxCount: 0,
  grandTotals: [{ currency: 'DKK', ...fig }], grandTotalCheck: [{ currency: 'DKK', ok: true, journal: fig, carried: fig }],
  zeroByAbsence: { receiptProformaCount: 0 as const, receiptProformaAmountMinor: '0' as const, discountCount: 0 as const, discountAmountMinor: '0' as const,
    receiptDeliveryCount: 0 as const, receiptDeliveryAmountMinor: '0' as const },
  openOrders: { count: 0, openValueMinor: '0', takenLegsMinor: '0' }, cashOutsideSessionsMinor: '0',
});

interface Ids { open: string; xs: string[]; close: string; z: string | null }
interface DayOpts {
  reg?: string; zNumber?: number | null; xNumbers?: number[]; openAt?: Date; closeAt?: Date; session?: number; seq?: number; pz?: number;
  counted?: string; expected?: string; rawClose?: boolean;
}
const at = (day: number, minute: number): Date => new Date(BASE + day * 86_400_000 + minute * 60_000);
const ctx = (reg: string, eventId: string, occurredAt: Date): DayEndEventContext => ({
  eventId: asEventId(eventId), companyId: ID.company, locationId: ID.location, cashRegisterId: reg, employeeId: ID.emp, occurredAt,
});
const through = (d: number): string => String(d * 10);
const from = (d: number): string | null => (d === 1 ? null : through(d - 1));

/** One fixture day (d = 1, 2, ...): open, X(s), close, Z - appended in this order through the real appenders. */
async function day(d: number, o: DayOpts = {}): Promise<Ids> {
  const reg = o.reg ?? ID.regA;
  const session = o.session ?? d;
  const seq = o.seq ?? d;
  const pz = o.pz ?? d;
  const counted = o.counted ?? '106500';
  const expected = o.expected ?? '106500';
  const ids: Ids = { open: nextId(), xs: [], close: '', z: null };
  await db.transaction((tx) => appendDrawerOpened(tx, ctx(reg, ids.open, o.openAt ?? at(d, 0)), opened({ session, seq, pz, reg, afterNr: from(d) })));
  for (const n of o.xNumbers ?? [1, 2]) {
    const id = nextId();
    ids.xs.push(id);
    const x: XReportV1 = { ...common({ reg, pz, from: from(d), through: through(d), sessions: [] }), xNumber: n, drawerSessionId: sid(session) };
    await db.transaction((tx) => appendXReport(tx, ctx(reg, id, at(d, 10 + n)), x));
  }
  ids.close = nextId();
  const closePayload = closed({ session, reg, counted, expected, xs: ids.xs });
  if (o.rawClose === true) { // forward-compat rows main's strict check refuses (D-879 lands with U-D5b): straight to `append`, no trigger touched
    await db.transaction(async (tx) => { await append(tx, { eventId: ids.close as EventId, companyId: ID.company, locationId: ID.location, cashRegisterId: reg,
      employeeId: ID.emp, eventType: 'drawer.closed', occurredAt: o.closeAt ?? at(d, 30), payload: closePayload, schemaVersion: 1,
      saftEventType: 'drawer.closed', saftPredefinedBasicId: null }); });
  } else {
    await db.transaction((tx) => appendDrawerClosed(tx, ctx(reg, ids.close, o.closeAt ?? at(d, 30)), closePayload));
  }
  if (o.zNumber !== null) {
    const zn = o.zNumber ?? d;
    ids.z = nextId();
    const summary = { sessionId: sid(session), sessionSeq: seq, openEventId: ids.open, closeEventId: ids.close, openedBy: ID.emp, closedBy: ID.emp, floatMinor: '80000',
      standardFloatMinor: null, floatDeviationMinor: null, countedMinor: counted, expectedMinor: expected, varianceMinor: closePayload.varianceMinor,
      reasonCode: closePayload.reasonCode, countAttemptCount: 1, firstCountVarianceMinor: closePayload.varianceMinor, xReportsInSession: ids.xs };
    const z: ZReportV1 = { ...common({ reg, pz: zn, from: from(d), through: through(d), sessions: [summary] }), zNumber: zn };
    await db.transaction((tx) => appendZReport(tx, ctx(reg, ids.z as string, at(d, 40)), z));
  }
  return ids;
}

// ---- the replay helper (U-D9's `verifyZSequence` prototype) -----------------------------------------------------------------------
type Kind = 'drawer.opened' | 'drawer.closed' | 'report.x_generated' | 'report.z_generated';
interface DayRow { eventId: string; type: Kind; occurredAt: Date; payload: unknown }
interface Finding { code: string; detail: string }
interface Session { sessionId: string; sessionSeq: number; openEventId: string; closeEventId: string | null; periodZNumber: number;
  floatMinor: bigint; countedMinor: bigint | null; expectedMinor: bigint | null; varianceMinor: bigint | null; closingZNumber: number | null }
interface Derived {
  state: { open: boolean; latestSessionId: string | null; latestSeq: number | null };
  sessions: Session[]; z: { zNumber: number; fromNr: string | null; throughNr: string | null; eventId: string }[];
  xByPeriod: Record<number, number[]>; findings: Finding[];
}
const KINDS = ['drawer.opened', 'drawer.closed', 'report.x_generated', 'report.z_generated'];

/** Pure. Output order depends on NO input order and NO clock: it sorts by payload numbers (`sessionSeq`, `zNumber`, `xNumber`), event_id only as tie-break. */
function derive(rows: readonly DayRow[]): Derived {
  const findings: Finding[] = [];
  const bad = (code: string, detail: string): void => { findings.push({ code, detail }); };
  const byId = (a: { eventId: string }, b: { eventId: string }): number => (a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0);
  const opens: { r: DayRow; p: DrawerOpenedV1 }[] = [];
  const closes: { r: DayRow; p: DrawerClosedV1 }[] = [];
  const xs: { r: DayRow; p: XReportV1 }[] = [];
  const zs: { r: DayRow; p: ZReportV1 }[] = [];
  for (const r of [...rows].sort(byId)) {
    const problem = r.type === 'drawer.opened' ? drawerOpenedV1Problem(r.payload) : r.type === 'drawer.closed' ? drawerClosedV1Problem(r.payload)
      : r.type === 'report.x_generated' ? xReportV1Problem(r.payload) : zReportV1Problem(r.payload);
    if (problem !== null) { bad('payload-invalid', `${r.eventId}: ${problem}`); continue; }
    if (r.type === 'drawer.opened') opens.push({ r, p: r.payload as DrawerOpenedV1 });
    else if (r.type === 'drawer.closed') closes.push({ r, p: r.payload as DrawerClosedV1 });
    else if (r.type === 'report.x_generated') xs.push({ r, p: r.payload as XReportV1 });
    else zs.push({ r, p: r.payload as ZReportV1 });
  }
  // sessions, by sessionSeq (D-659/D-827)
  opens.sort((a, b) => a.p.sessionSeq - b.p.sessionSeq || byId(a.r, b.r));
  const seen = new Set<number>();
  opens.forEach(({ p }, i) => {
    if (seen.has(p.sessionSeq)) bad('duplicate-session-seq', `sessionSeq ${p.sessionSeq}`);
    else if (p.sessionSeq !== seen.size + 1) bad('session-seq-gap', `expected ${seen.size + 1}, found ${p.sessionSeq}`);
    seen.add(p.sessionSeq);
    if (opens.findIndex((o) => o.p.sessionId === p.sessionId) !== i) bad('duplicate-session-id', p.sessionId);
  });
  const closeBy = new Map<string, { r: DayRow; p: DrawerClosedV1 }[]>();
  for (const c of closes) closeBy.set(c.p.sessionId, [...(closeBy.get(c.p.sessionId) ?? []), c]);
  for (const [sessionId, cs] of closeBy) {
    if (!opens.some((o) => o.p.sessionId === sessionId)) bad('close-without-open', sessionId);
    if (cs.length > 1) bad('duplicate-close', sessionId);
  }
  const zNumbers = new Set(zs.map(({ p }) => p.zNumber));
  const sessions: Session[] = opens.map(({ r, p }) => {
    const c = closeBy.get(p.sessionId)?.[0];
    return {
      sessionId: p.sessionId, sessionSeq: p.sessionSeq, openEventId: r.eventId, closeEventId: c?.r.eventId ?? null, periodZNumber: p.periodZNumber,
      floatMinor: BigInt(p.floatMinor), countedMinor: c ? BigInt(c.p.countedMinor) : null, expectedMinor: c ? BigInt(c.p.expectedMinor) : null,
      varianceMinor: c ? BigInt(c.p.varianceMinor) : null, closingZNumber: zNumbers.has(p.periodZNumber) ? p.periodZNumber : null,
    };
  });
  for (const s of sessions) {
    if (s.countedMinor !== null && s.expectedMinor !== null && s.countedMinor - s.expectedMinor !== s.varianceMinor) bad('variance-arithmetic', s.sessionId);
  }
  const unpaired = sessions.filter((s) => s.closeEventId === null);
  const latest = sessions[sessions.length - 1] ?? null;
  if (unpaired.length > 1 || (unpaired.length === 1 && unpaired[0] !== latest)) bad('unpaired-open-not-latest', `${unpaired.length} unpaired`);
  // periodZNumber (P-1): non-decreasing by sessionSeq; the Z before it exists; a Z may not close a period with an open session in it
  sessions.forEach((s, i) => {
    const prev = sessions[i - 1];
    if (prev !== undefined && s.periodZNumber < prev.periodZNumber) bad('period-z-regression', s.sessionId);
    if (s.periodZNumber > 1 && !zNumbers.has(s.periodZNumber - 1)) bad('period-z-missing', `session ${s.sessionId} opened in period ${s.periodZNumber}`);
    if (s.closingZNumber !== null && s.closeEventId === null) bad('z-over-open-session', s.sessionId);
  });
  // Z sequence
  const zSorted = zs.map(({ r, p }) => ({ zNumber: p.zNumber, fromNr: p.fromNrExclusive, throughNr: p.throughNr, eventId: r.eventId, sessions: p.drawerSessions.map((s) => s.sessionId) }))
    .sort((a, b) => a.zNumber - b.zNumber || byId(a, b));
  let expectN = 1;
  let prevZ: (typeof zSorted)[number] | undefined;
  for (const z of zSorted) {
    if (prevZ !== undefined && z.zNumber === prevZ.zNumber) { bad('duplicate-z-number', String(z.zNumber)); continue; }
    if (z.zNumber !== expectN) bad('z-number-gap', `expected ${expectN}, found ${z.zNumber}`);
    else if (z.fromNr !== (prevZ?.throughNr ?? null)) bad('z-chain-break', `Z${z.zNumber} fromNrExclusive ${String(z.fromNr)} != Z${z.zNumber - 1} throughNr ${String(prevZ?.throughNr ?? null)}`);
    expectN = z.zNumber + 1;
    prevZ = z;
    const own = sessions.filter((s) => s.periodZNumber === z.zNumber).map((s) => s.sessionId).sort();
    if (JSON.stringify(own) !== JSON.stringify([...z.sessions].sort())) bad('z-sessions-mismatch', `Z${z.zNumber}`);
  }
  // X numbering: 1-based within a period (P-2)
  const xByPeriod: Record<number, number[]> = {};
  for (const { p } of xs) xByPeriod[p.periodZNumber] = [...(xByPeriod[p.periodZNumber] ?? []), p.xNumber];
  for (const [period, ns] of Object.entries(xByPeriod)) {
    ns.sort((a, b) => a - b);
    ns.forEach((n, i) => { if (n !== i + 1) bad(ns.indexOf(n) !== i ? 'duplicate-x-number' : 'x-number-gap', `period ${period}: ${ns.join(',')}`); });
  }
  for (const { r, p } of xs) {
    const s = sessions.find((q) => q.sessionId === p.drawerSessionId);
    if (p.drawerSessionId !== null && (s === undefined || s.periodZNumber !== p.periodZNumber)) bad('x-session-mismatch', r.eventId);
  }
  for (const { p } of closes) {
    const want = xs.filter((x) => x.p.drawerSessionId === p.sessionId).sort((a, b) => a.p.xNumber - b.p.xNumber).map((x) => x.r.eventId);
    if (JSON.stringify(want) !== JSON.stringify(p.xReportsInSession)) bad('x-in-session-mismatch', p.sessionId);
  }
  findings.sort((a, b) => (a.code + a.detail < b.code + b.detail ? -1 : 1));
  return {
    state: { open: latest !== null && latest.closeEventId === null && unpaired.length === 1, latestSessionId: latest?.sessionId ?? null, latestSeq: latest?.sessionSeq ?? null },
    sessions, z: zSorted.map(({ sessions: _s, ...z }) => z), xByPeriod, findings,
  };
}

/** Rows of the four types for one register, by event_id. Other registers are excluded in SQL. */
async function load(from: Db, reg: string = ID.regA): Promise<DayRow[]> {
  const rows = await from.query<{ event_id: string; event_type: Kind; occurred_at: Date; payload: unknown }>(
    `SELECT event_id, event_type, occurred_at, payload FROM journal_event
      WHERE company_id = $1 AND cash_register_id = $2 AND event_type = ANY($3::text[]) ORDER BY event_id`, [ID.company, reg, KINDS]);
  return rows.map((r) => ({ eventId: r.event_id, type: r.event_type, occurredAt: r.occurred_at, payload: r.payload }));
}
const dump = (from: Db): Promise<unknown[]> => from.query(
  `SELECT event_id, event_type, cash_register_id, employee_id, occurred_at, schema_version, saft_event_type, payload::text AS payload_text
     FROM journal_event ORDER BY event_id`);
const tableCount = async (from: Db, table: string): Promise<number> => Number((await from.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${table}`))[0]?.n);
/** Row count of EVERY base table in `public` (from information_schema, so a table added later is counted too). */
async function allCounts(from: Db): Promise<Record<string, number>> {
  const tables = await from.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`);
  const out: Record<string, number> = {};
  for (const t of tables) out[t.table_name] = await tableCount(from, `"${t.table_name}"`);
  return out;
}
const registerQ = { companyId: ID.company, cashRegisterId: ID.regA };
const codes = (d: Derived): string[] => d.findings.map((f) => f.code);

// ===========================================================================================================================
describe('S-R2 core R-2 criteria (PLAN-fix-3 / D-911)', () => {
  it('C1 [PGlite] the four types are appended in the stream pass and materialise nothing; TRANSACTION_BEARING_EVENT_TYPES is untouched', async () => {
    await day(1); await day(2);
    const source = await readReplayStream(db, ID.company);
    expect(source.map((e) => e.event_type).sort()).toEqual(
      Array(2).fill(['drawer.closed', 'drawer.opened', 'report.x_generated', 'report.x_generated', 'report.z_generated']).flat().sort());
    const target = await storeLike(db);
    const countsBefore = await allCounts(target);
    const res = await replayCompany(db, target, ID.company);
    expect(res).toMatchObject({ eventsRead: 10, eventsAppended: 10, eventsAlreadyPresent: 0, transactions: [], projectionStatements: 0 });
    // every table (journal_transaction, lines, payments, rendered_receipt, proj_*, consecutive_number_counter, ...): only journal_event grew
    const countsAfter = await allCounts(target);
    expect(Object.keys(countsAfter).length).toBeGreaterThan(20);
    expect(countsAfter).toEqual({ ...countsBefore, journal_event: 10 });
    expect(countsBefore['journal_event']).toBe(0);
    expect(TRANSACTION_BEARING_EVENT_TYPES).toEqual(['sale.finalised', 'correction.recorded']);
  });

  it('C2 [PGlite] deriveDrawerState and isDrawerSessionOpen are identical before and after replay into a fresh store (open and closed)', async () => {
    await day(1);
    const ids2 = await day(2);
    // a third session left open
    await db.transaction((tx) => appendDrawerOpened(tx, ctx(ID.regA, nextId(), at(3, 0)), opened({ session: 3, seq: 3, pz: 3, afterNr: '20' })));
    const before = await deriveDrawerState(db, registerQ);
    expect(before).toMatchObject({ open: true, latest: { opened: { sessionSeq: 3 } } });
    const target = await storeLike(db);
    await replayCompany(db, target, ID.company);
    expect(await deriveDrawerState(target, registerQ)).toEqual(before);
    expect(await isDrawerSessionOpen(target, registerQ)).toBe(true);
    expect(derive(await load(target))).toEqual(derive(await load(db)));
    expect(derive(await load(db)).state).toEqual({ open: true, latestSessionId: sid(3), latestSeq: 3 });
    expect(ids2.z).not.toBeNull();
    // and the closed case
    await db.transaction((tx) => appendDrawerClosed(tx, ctx(ID.regA, nextId(), at(3, 30)), closed({ session: 3, counted: '80000', expected: '80000' })));
    const t2 = await storeLike(db);
    await replayCompany(db, t2, ID.company);
    expect(await isDrawerSessionOpen(db, registerQ)).toBe(false);
    expect(await deriveDrawerState(t2, registerQ)).toEqual(await deriveDrawerState(db, registerQ));
  });

  it('C3 [PGlite] Z numbers and every stored row are byte-identical after replay (payload jsonb text, event_id, occurred_at, employee, saft_event_type; saft_predefined_basic_id is NULL here)', async () => {
    await day(1); await day(2);
    const target = await storeLike(db);
    await replayCompany(db, target, ID.company);
    const a = await dump(db);
    expect(a).toHaveLength(10);
    expect(await dump(target)).toEqual(a);
    const zNumbers = (d: Derived): number[] => d.z.map((z) => z.zNumber);
    expect(zNumbers(derive(await load(target)))).toEqual([1, 2]);
    expect(derive(await load(db)).findings).toEqual([]);
  });

  it('C4 [PGlite] a planted clock regression (a close before its open; a day-2 open stamped a week early) changes nothing - replay order differs, the derived model does not', async () => {
    // twin A: sane clock, captured first. twin B (after reset(): a separate database): identical content, clock planted backwards.
    await day(1); await day(2);
    const sane = derive(await load(db));
    const saneState = await deriveDrawerState(db, registerQ);
    const saneOpen = await isDrawerSessionOpen(db, registerQ);
    await reset();
    await day(1, { closeAt: new Date(BASE - 3_600_000) });                       // drawer.closed 9 h before its open
    await day(2, { openAt: new Date(BASE - 7 * 86_400_000), closeAt: at(2, -90) }); // day-2 open stamped a week before day-1's
    const stream = await readReplayStream(db, ID.company);
    const byClock = stream.map((e) => e.event_id);
    expect(byClock).not.toEqual([...byClock].sort());                              // the plant bites: replay order is not event_id order
    const before = derive(await load(db));
    expect(before).toEqual(sane);
    expect(before.state).toEqual({ open: false, latestSessionId: sid(2), latestSeq: 2 });
    // the regressed journal against the sane-clock twin: ids and payloads are the same, only occurred_at differs, so state must be equal
    // (NB `derive` is order-blind by construction - it sorts by payload numbers - so this alone cannot show the clock is ignored;
    //  the U-D4 state queries below are the independent witnesses)
    expect(await deriveDrawerState(db, registerQ)).toEqual(saneState);
    expect(await isDrawerSessionOpen(db, registerQ)).toBe(saneOpen);
    expect(saneOpen).toBe(false);
    const target = await storeLike(db);
    await replayCompany(db, target, ID.company);
    expect(await deriveDrawerState(target, registerQ)).toEqual(saneState);
    expect(derive(await load(target))).toEqual(sane);
    expect(await dump(target)).toEqual(await dump(db));
  });
});

describe('S-R2 beyond R-2: helper detection and arithmetic', () => {
  it('replaying the same stream into the same store appends nothing (O-31) and changes no derived answer; derivation is read-only and idempotent', async () => {
    await day(1); await day(2);
    const d1 = derive(await load(db));
    const n = await tableCount(db, 'journal_event');
    expect(derive(await load(db))).toEqual(d1);
    expect(await tableCount(db, 'journal_event')).toBe(n);
    const res = await replayEvents(db, ID.company, await readReplayStream(db, ID.company));
    expect(res).toMatchObject({ eventsAppended: 0, eventsAlreadyPresent: 10, transactions: [] });
    expect(derive(await load(db))).toEqual(d1);
  });

  it('input order is irrelevant: reversed and rotated rows derive the same model', async () => {
    await day(1); await day(2);
    const rows = await load(db);
    const d = derive(rows);
    expect(derive([...rows].reverse())).toEqual(d);
    expect(derive([...rows.slice(3), ...rows.slice(0, 3)])).toEqual(d);
  });

  it('sessions: periodZNumber of each session is the Z that closed its period; X numbering restarts per period', async () => {
    await day(1); await day(2);
    const d = derive(await load(db));
    expect(d.sessions.map((s) => [s.sessionSeq, s.periodZNumber, s.closingZNumber])).toEqual([[1, 1, 1], [2, 2, 2]]);
    expect(d.xByPeriod).toEqual({ 1: [1, 2], 2: [1, 2] });
    expect(d.z.map((z) => [z.zNumber, z.fromNr, z.throughNr])).toEqual([[1, null, '10'], [2, '10', '20']]);
  });

  it('a still-open period has no closing Z yet', async () => {
    await day(1);
    await db.transaction((tx) => appendDrawerOpened(tx, ctx(ID.regA, nextId(), at(2, 0)), opened({ session: 2, seq: 2, pz: 2, afterNr: '10' })));
    const d = derive(await load(db));
    expect(d.findings).toEqual([]);
    expect(d.sessions[1]).toMatchObject({ periodZNumber: 2, closingZNumber: null, closeEventId: null });
    expect(d.state.open).toBe(true);
  });

  it('a missing Z (zNumber 1, 3) is detected, and the session that opened in period 3 has no Z 2 before it', async () => {
    await day(1); await day(2, { zNumber: null }); await day(3);
    const d = derive(await load(db));
    expect(codes(d)).toContain('z-number-gap');
    expect(d.findings.find((f) => f.code === 'z-number-gap')?.detail).toBe('expected 2, found 3');
    expect(codes(d)).toContain('period-z-missing');
  });

  it('a duplicated Z number and a broken afterNr/throughNr chain are detected', async () => {
    await day(1); await day(2, { zNumber: 1 });
    expect(codes(derive(await load(db)))).toEqual(expect.arrayContaining(['duplicate-z-number']));
    await reset();
    await day(1);
    // Z2 whose fromNrExclusive skips ahead of Z1's throughNr: day 3's numbers on day 2's Z
    const z2 = nextId();
    const z: ZReportV1 = { ...common({ pz: 2, from: '15', through: '20', sessions: [] }), zNumber: 2 };
    await db.transaction((tx) => appendZReport(tx, ctx(ID.regA, z2, at(2, 40)), z));
    expect(derive(await load(db)).findings.find((f) => f.code === 'z-chain-break')?.detail).toBe('Z2 fromNrExclusive 15 != Z1 throughNr 10');
  });

  it('a duplicated sessionSeq is detected, and U-D4 state refuses it too (D-827)', async () => {
    await day(1);
    await db.transaction((tx) => appendDrawerOpened(tx, ctx(ID.regA, nextId(), at(2, 0)), opened({ session: 2, seq: 1, pz: 2, afterNr: '10' })));
    expect(codes(derive(await load(db)))).toContain('duplicate-session-seq');
    await expect(deriveDrawerState(db, registerQ)).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
    await expect(deriveDrawerState(db, registerQ)).rejects.toBeInstanceOf(DrawerError);
  });

  it('a sessionSeq gap and two unpaired opens are detected (the latter also refused by U-D4 state)', async () => {
    await day(1, { zNumber: null });
    await db.transaction((tx) => appendDrawerOpened(tx, ctx(ID.regA, nextId(), at(2, 0)), opened({ session: 2, seq: 3, pz: 1, afterNr: null })));
    await db.transaction((tx) => appendDrawerOpened(tx, ctx(ID.regA, nextId(), at(2, 5)), opened({ session: 3, seq: 4, pz: 1, afterNr: null })));
    const d = derive(await load(db));
    expect(codes(d)).toEqual(expect.arrayContaining(['session-seq-gap', 'unpaired-open-not-latest']));
    await expect(deriveDrawerState(db, registerQ)).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
  });

  it('a drawer.closed without its open is detected - U-D4 state (which reads opens only) does NOT see it', async () => {
    await day(1);
    await db.transaction((tx) => appendDrawerClosed(tx, ctx(ID.regA, nextId(), at(2, 30)), closed({ session: 77, counted: '1', expected: '1' })));
    const d = derive(await load(db));
    expect(d.findings).toEqual([expect.objectContaining({ code: 'close-without-open', detail: sid(77) })]);
    expect(await isDrawerSessionOpen(db, registerQ)).toBe(false);   // state is blind to an orphan close: a replay-level check only
    expect(d.state.open).toBe(false);
  });

  it('a second close of one session, a wrong xReportsInSession, an X numbering gap and a malformed payload are detected', async () => {
    const a = await day(1, { xNumbers: [1, 3] });
    await db.transaction((tx) => appendDrawerClosed(tx, ctx(ID.regA, nextId(), at(1, 50)), closed({ session: 1, counted: '106500', expected: '106500', xs: [a.xs[0] as string] })));
    await db.transaction((tx) => append(tx, { eventId: nextId() as EventId, companyId: ID.company, locationId: ID.location, cashRegisterId: ID.regA, employeeId: ID.emp,
      eventType: 'drawer.opened', occurredAt: at(1, 55), payload: { schemaVersion: 1 }, schemaVersion: 1, saftEventType: 'drawer.opened', saftPredefinedBasicId: null }));
    expect(codes(derive(await load(db)))).toEqual(expect.arrayContaining(['duplicate-close', 'x-in-session-mismatch', 'x-number-gap', 'payload-invalid']));
  });

  it("another register's rows are excluded (same sessionSeq / zNumber on register B is neither a duplicate nor a gap on A)", async () => {
    await day(1); await day(2);
    await day(1, { reg: ID.regB, session: 11 });
    const a = derive(await load(db));
    expect(a.findings).toEqual([]);
    expect(a.sessions.map((s) => s.sessionId)).toEqual([sid(1), sid(2)]);
    const b = derive(await load(db, ID.regB));
    expect(b.findings).toEqual([]);
    expect(b.sessions.map((s) => s.sessionId)).toEqual([sid(11)]);
    expect(await isDrawerSessionOpen(db, { companyId: ID.company, cashRegisterId: ID.regB })).toBe(false);
    // a payload naming register B under a register-A row is refused by the appender before any write
    const before = await tableCount(db, 'journal_event');
    await expect(db.transaction((tx) => appendDrawerOpened(tx, ctx(ID.regA, nextId(), at(3, 0)), opened({ session: 5, seq: 3, pz: 3, reg: ID.regB, afterNr: '20' }))))
      .rejects.toBeInstanceOf(DayEndEventError);
    expect(await tableCount(db, 'journal_event')).toBe(before);
  });

  it('a drawer.closed row carrying a negative expectedMinor (legal under D-879) replays byte-identical', async () => {
    // Written through `append` (no strict check, no trigger touched): valid or not on main today, replay carries payloads verbatim.
    await day(1, { counted: '0', expected: '-2500', rawClose: true, zNumber: null });
    const closeRow = (await load(db)).find((r) => r.type === 'drawer.closed') as DayRow;
    expect((closeRow.payload as DrawerClosedV1).varianceMinor).toBe('2500');
    const target = await storeLike(db);
    await replayCompany(db, target, ID.company);
    expect(await dump(target)).toEqual(await dump(db));
    expect(BigInt('0') - BigInt('-2500')).toBe(2500n);   // the signed arithmetic the row encodes
  });

  it.runIf(ON_PG)('[PG, PG17-UNPROVEN, never run] replay app->app under pos_app appends nothing and keeps uuid event_id ordering = text ordering of the fixtures', async () => {
    await day(1); await day(2);
    const ids = (await db.query<{ event_id: string }>('SELECT event_id FROM journal_event ORDER BY event_id')).map((r) => r.event_id);
    expect(ids).toEqual([...ids].sort());
    const res = await replayEvents(db, ID.company, await readReplayStream(db, ID.company));
    expect(res).toMatchObject({ eventsAppended: 0, transactions: [] });
  });
});
