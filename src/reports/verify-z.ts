/**
 * `verifyZSequence` — item 7, build unit U-D9 (AC-Z.40, AC-Z.42; D-933's finding set, PLAN-fix-4). Promotes the
 * S-R2 spike's derivation (`tests/reports/spike-r2-replay.test.ts`) into `src/reports`, with the finding names
 * aligned to PLAN-fix-4 and findings carrying the `eventId` they name.
 *
 * PURE LEAF: reads only (`SELECT` on `journal_event` for the register's four day-end event types), no writes, no
 * locks, no transaction — the S-4 boundary keeps it out of `src/journal`. Output order depends on NO input order
 * and NO clock: rows are sorted by payload numbers (`sessionSeq`, `zNumber`, `xNumber`), `event_id` only as a
 * tie-break, so the same journal replays to the same findings (AC-Z.42). Every gap or duplicate is computed
 * against its PREDECESSOR, so one fault yields one finding; findings are deduplicated by (code, eventId).
 *
 * On a PGlite till this verifier is DETECTION ONLY (journal events are unsigned; O-4's qualifiers,
 * AUTH-DESIGN §5 "Integrity, stated"). It does not see tampering the triggers already refuse; it sees what
 * `deriveDrawerState` cannot: orphan closes, seq gaps, Z chain breaks, grand-total mismatches (AC-Z.22, D-827).
 */
import type { Db } from '../db/port';
import { drawerClosedV1Problem, drawerOpenedV1Problem } from '../drawer/payload-checks';
import type { DrawerClosedV1, DrawerOpenedV1, RegisterQuery } from '../drawer/types';
import { xReportV1Problem, zReportV1Problem } from './period-payload-checks';
import type { XReportV1, ZReportV1 } from './period-types';

export type DayEndEventKind = 'drawer.opened' | 'drawer.closed' | 'report.x_generated' | 'report.z_generated';
export const DAY_END_EVENT_KINDS: readonly DayEndEventKind[] = ['drawer.opened', 'drawer.closed', 'report.x_generated', 'report.z_generated'];

export type ZSequenceFindingCode =
  | 'payload-invalid'
  | 'z-number-gap' | 'duplicate-z-number' | 'z-period-gap' | 'grand-total-mismatch'
  | 'orphan-close' | 'duplicate-close' | 'session-seq-gap' | 'duplicate-session-seq' | 'duplicate-session-id'
  | 'x-number-gap' | 'duplicate-x-number' | 'x-reports-in-session-mismatch' | 'x-session-mismatch'
  | 'z-sessions-mismatch' | 'unpaired-open-not-latest' | 'period-z-regression' | 'period-z-missing' | 'z-over-open-session'
  | 'variance-arithmetic';

export interface ZSequenceFinding { readonly code: ZSequenceFindingCode; readonly eventId: string | null; readonly detail: string }

export interface DayEndEventRow { readonly eventId: string; readonly type: DayEndEventKind; readonly payload: unknown }

export interface DayEndSession {
  readonly sessionId: string; readonly sessionSeq: number; readonly openEventId: string; readonly closeEventId: string | null;
  readonly periodZNumber: number; readonly floatMinor: bigint; readonly countedMinor: bigint | null;
  readonly expectedMinor: bigint | null; readonly varianceMinor: bigint | null; readonly closingZNumber: number | null;
}
export interface DayEndZ { readonly zNumber: number; readonly fromNr: string | null; readonly throughNr: string | null; readonly eventId: string }
export interface DayEndModel {
  readonly state: { readonly open: boolean; readonly latestSessionId: string | null; readonly latestSeq: number | null };
  readonly sessions: readonly DayEndSession[];
  readonly z: readonly DayEndZ[];
  readonly xByPeriod: Readonly<Record<number, readonly number[]>>;
  readonly findings: readonly ZSequenceFinding[];
}

const byId = (a: { eventId: string }, b: { eventId: string }): number => (a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0);

/** Pure. Input order and clock are irrelevant: rows are sorted by payload numbers, `event_id` only breaks ties. */
export function deriveDayEndEvents(rows: readonly DayEndEventRow[]): DayEndModel {
  const findings: ZSequenceFinding[] = [];
  const seen = new Set<string>();
  const bad = (code: ZSequenceFindingCode, eventId: string | null, detail: string): void => {
    const key = `${code}\0${eventId ?? ''}\0${detail}`;
    if (seen.has(key)) return;                       // dedup by (code, eventId, detail); one fault → one finding
    seen.add(key);
    findings.push({ code, eventId, detail });
  };
  const opens: { r: DayEndEventRow; p: DrawerOpenedV1 }[] = [];
  const closes: { r: DayEndEventRow; p: DrawerClosedV1 }[] = [];
  const xs: { r: DayEndEventRow; p: XReportV1 }[] = [];
  const zs: { r: DayEndEventRow; p: ZReportV1 }[] = [];
  for (const r of [...rows].sort(byId)) {
    const problem = r.type === 'drawer.opened' ? drawerOpenedV1Problem(r.payload) : r.type === 'drawer.closed' ? drawerClosedV1Problem(r.payload)
      : r.type === 'report.x_generated' ? xReportV1Problem(r.payload) : zReportV1Problem(r.payload);
    if (problem !== null) { bad('payload-invalid', r.eventId, problem); continue; }
    if (r.type === 'drawer.opened') opens.push({ r, p: r.payload as DrawerOpenedV1 });
    else if (r.type === 'drawer.closed') closes.push({ r, p: r.payload as DrawerClosedV1 });
    else if (r.type === 'report.x_generated') xs.push({ r, p: r.payload as XReportV1 });
    else zs.push({ r, p: r.payload as ZReportV1 });
  }
  // sessions, by sessionSeq (D-659/D-827); each gap/duplicate is against the predecessor
  opens.sort((a, b) => a.p.sessionSeq - b.p.sessionSeq || byId(a.r, b.r));
  const seqs = new Set<number>();
  opens.forEach(({ r, p }, i) => {
    if (seqs.has(p.sessionSeq)) bad('duplicate-session-seq', r.eventId, `sessionSeq ${p.sessionSeq}`);
    else if (p.sessionSeq !== seqs.size + 1) bad('session-seq-gap', r.eventId, `expected ${seqs.size + 1}, found ${p.sessionSeq}`);
    seqs.add(p.sessionSeq);
    if (opens.findIndex((o) => o.p.sessionId === p.sessionId) !== i) bad('duplicate-session-id', r.eventId, p.sessionId);
  });
  const closeBy = new Map<string, { r: DayEndEventRow; p: DrawerClosedV1 }[]>();
  for (const c of closes) closeBy.set(c.p.sessionId, [...(closeBy.get(c.p.sessionId) ?? []), c]);
  for (const [sessionId, cs] of closeBy) {
    if (!opens.some((o) => o.p.sessionId === sessionId)) bad('orphan-close', cs[0]!.r.eventId, sessionId);
    if (cs.length > 1) bad('duplicate-close', cs[1]!.r.eventId, sessionId);
  }
  const zNumbers = new Set(zs.map(({ p }) => p.zNumber));
  const sessions: DayEndSession[] = opens.map(({ r, p }) => {
    const c = closeBy.get(p.sessionId)?.[0];
    return {
      sessionId: p.sessionId, sessionSeq: p.sessionSeq, openEventId: r.eventId, closeEventId: c?.r.eventId ?? null, periodZNumber: p.periodZNumber,
      floatMinor: BigInt(p.floatMinor), countedMinor: c ? BigInt(c.p.countedMinor) : null, expectedMinor: c ? BigInt(c.p.expectedMinor) : null,
      varianceMinor: c ? BigInt(c.p.varianceMinor) : null, closingZNumber: zNumbers.has(p.periodZNumber) ? p.periodZNumber : null,
    };
  });
  for (const c of closes) {
    const s = sessions.find((q) => q.sessionId === c.p.sessionId);
    if (s !== undefined && s.countedMinor !== null && s.expectedMinor !== null && s.varianceMinor !== null
      && s.countedMinor - s.expectedMinor !== s.varianceMinor) bad('variance-arithmetic', c.r.eventId, c.p.sessionId);
  }
  const unpaired = sessions.filter((s) => s.closeEventId === null);
  const latest = sessions[sessions.length - 1] ?? null;
  if (unpaired.length > 1 || (unpaired.length === 1 && unpaired[0] !== latest)) {
    for (const u of unpaired) if (u !== latest) bad('unpaired-open-not-latest', u.openEventId, `${unpaired.length} unpaired`);
  }
  // periodZNumber (P-1): non-decreasing by sessionSeq; the previous Z exists; a Z may not close a period with an open session
  sessions.forEach((s, i) => {
    const prev = sessions[i - 1];
    if (prev !== undefined && s.periodZNumber < prev.periodZNumber) bad('period-z-regression', s.openEventId, s.sessionId);
    if (s.periodZNumber > 1 && !zNumbers.has(s.periodZNumber - 1)) bad('period-z-missing', s.openEventId, `session ${s.sessionId} opened in period ${s.periodZNumber}`);
    if (s.closingZNumber !== null && s.closeEventId === null) bad('z-over-open-session', s.openEventId, s.sessionId);
  });
  // Z sequence, by zNumber: predecessor-based numbering and chain (AC-Z.40)
  const zSorted = zs.map(({ r, p }) => ({
    zNumber: p.zNumber, fromNr: p.fromNrExclusive, throughNr: p.throughNr, eventId: r.eventId, payload: p,
    sessions: p.drawerSessions.map((s) => s.sessionId),
  })).sort((a, b) => a.zNumber - b.zNumber || byId(a, b));
  let expectN = 1;
  let prevZ: (typeof zSorted)[number] | undefined;
  for (const z of zSorted) {
    if (prevZ !== undefined && z.zNumber === prevZ.zNumber) { bad('duplicate-z-number', z.eventId, String(z.zNumber)); continue; }
    if (z.zNumber !== expectN) bad('z-number-gap', z.eventId, `expected ${expectN}, found ${z.zNumber}`);
    // the chain check fires independently: deleting Z #2 of three yields BOTH findings (PLAN §U-D9 test)
    if (z.fromNr !== (prevZ?.throughNr ?? null)) {
      bad('z-period-gap', z.eventId, `Z${z.zNumber} fromNrExclusive ${String(z.fromNr)} != ${prevZ === undefined ? 'null (first Z)' : `Z${prevZ.zNumber} throughNr ${String(prevZ.throughNr)}`}`);
    }
    expectN = z.zNumber + 1;
    prevZ = z;
    const failing = z.payload.grandTotalCheck.filter((g) => !g.ok).map((g) => g.currency);
    if (failing.length > 0) bad('grand-total-mismatch', z.eventId, `Z${z.zNumber} grandTotalCheck not ok: ${failing.join(',')}`);
    const own = sessions.filter((s) => s.periodZNumber === z.zNumber).map((s) => s.sessionId).sort();
    if (JSON.stringify(own) !== JSON.stringify([...z.sessions].sort())) bad('z-sessions-mismatch', z.eventId, `Z${z.zNumber}`);
  }
  // X numbering: 1-based within a period (P-2), predecessor-based
  const xByPeriod: Record<number, number[]> = {};
  const xRowsByPeriod = new Map<number, { n: number; eventId: string }[]>();
  for (const { r, p } of xs) {
    xByPeriod[p.periodZNumber] = [...(xByPeriod[p.periodZNumber] ?? []), p.xNumber];
    xRowsByPeriod.set(p.periodZNumber, [...(xRowsByPeriod.get(p.periodZNumber) ?? []), { n: p.xNumber, eventId: r.eventId }]);
  }
  for (const [period, ns] of Object.entries(xByPeriod)) {
    const seenN = new Set<number>();
    const rows = xRowsByPeriod.get(Number(period))!;
    [...ns].sort((a, b) => a - b).forEach((n, i) => {
      if (seenN.has(n)) bad('duplicate-x-number', rows.find((x) => x.n === n)!.eventId, `period ${period}: ${n}`);
      else if (n !== i + 1) bad('x-number-gap', rows.find((x) => x.n === n)!.eventId, `period ${period}: expected ${i + 1}, found ${n}`);
      seenN.add(n);
    });
  }
  for (const { r, p } of xs) {
    const s = sessions.find((q) => q.sessionId === p.drawerSessionId);
    if (p.drawerSessionId !== null && (s === undefined || s.periodZNumber !== p.periodZNumber)) bad('x-session-mismatch', r.eventId, p.drawerSessionId ?? '');
  }
  for (const { r, p } of closes) {
    const want = xs.filter((x) => x.p.drawerSessionId === p.sessionId).sort((a, b) => a.p.xNumber - b.p.xNumber).map((x) => x.r.eventId);
    if (JSON.stringify(want) !== JSON.stringify(p.xReportsInSession)) bad('x-reports-in-session-mismatch', r.eventId, p.sessionId);
  }
  findings.sort((a, b) => (a.code + (a.eventId ?? '') + a.detail < b.code + (b.eventId ?? '') + b.detail ? -1 : 1));
  return {
    state: { open: latest !== null && latest.closeEventId === null && unpaired.length === 1, latestSessionId: latest?.sessionId ?? null, latestSeq: latest?.sessionSeq ?? null },
    sessions, z: zSorted.map(({ payload: _p, sessions: _s, ...z }) => z), xByPeriod, findings,
  };
}

/** Rows of the four day-end types for one register, by event_id. Other registers are excluded in SQL. */
export async function loadDayEndEvents(db: Db, q: RegisterQuery): Promise<DayEndEventRow[]> {
  const rows = await db.query<{ event_id: string; event_type: DayEndEventKind; payload: unknown }>(
    `SELECT event_id, event_type, payload FROM journal_event
      WHERE company_id = $1 AND cash_register_id = $2 AND event_type = ANY($3::text[]) ORDER BY event_id`,
    [q.companyId, q.cashRegisterId, DAY_END_EVENT_KINDS]);
  return rows.map((r) => ({ eventId: r.event_id, type: r.event_type, payload: r.payload }));
}

/**
 * AC-Z.40: per register, `zNumber` runs 1, 2, 3… with no gap, each Z's `fromNrExclusive` equals the previous Z's
 * `throughNr`, and every Z's `grandTotalCheck.ok` is true — plus the drawer/X findings PLAN-fix-4 extends it with.
 * Detection only on a PGlite till (unsigned events, O-4 qualifiers).
 */
export async function verifyZSequence(db: Db, q: RegisterQuery): Promise<readonly ZSequenceFinding[]> {
  return deriveDayEndEvents(await loadDayEndEvents(db, q)).findings;
}
