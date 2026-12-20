/**
 * Period assembly for the X and the Z — item 7, build unit U-D7a1 (AC-Z.33, 34, 35…40, 41/42, 45; D-787, D-853…D-855, D-875).
 *
 * Read-only, and it takes NO lock: the CALLER (U-D7b's writer) holds the company counter-row lock inside the transaction it passes as
 * `tx`, so `throughNr` is a stable snapshot. Returns the typed intermediate {@link PeriodAssembly}; U-D7a2 builds the grand totals and the
 * payloads from it, and U-D7b refuses a Z over an open drawer. Nothing here builds a payload, appends an event or decides to refuse for
 * an open session or an open order.
 *
 * Bounds (AC-Z.34): `afterNr` = the previous `report.z_generated`'s `throughNr` (null before the first Z); `throughNr` = the register's
 * highest `nr` (null for a register that never traded, P-9 -> empty figures WITHOUT calling `queryPeriodFigures`, which rejects a null
 * through-bound). `afterNr` above `throughNr` is `invalid-nr` (raised by the figures layer when a period exists; here directly otherwise).
 * `nr` is compared only as (length, bytes), never `<` on text or `::bigint` (S-R1).
 *
 * Sessions: the register's `drawer.opened` with `periodZNumber` = the previous Z's number + 1. A closed one must lie inside the window;
 * an unclosed one from an earlier period, or two unclosed, is `period-state-inconsistent`. Strict v1 checks run on every drawer event read:
 * the sessions of this and the previous period, any unpaired open (U-D8c) and every close with held cash (U-T12); older history is guarded by SQL key checks (orphan close,
 * duplicate session id) and verified in full by U-D9. Held legs come from EVERY close of the
 * register that has any (AC-Z.33, D-747): a parked order can roll over several Zs, also ones with no session (U-T12).
 */
import type { Db } from '../db/port';
import { cashOutsideSessionsMinor, legsFinalisedInWindow, type NrWindow } from '../drawer/leg-arithmetic';
import { isDrawerClosedV1, isDrawerOpenedV1 } from '../drawer/payload-checks';
import type { CashLegRef, DrawerClosedV1, DrawerOpenedV1, MinorText, NrText } from '../drawer/types';
import { ZReportError } from './errors';
import { nrRangePredicate, queryPeriodFigures, type PeriodFigures } from './period-query';
import { zReportV1Problem } from './period-payload-checks';
import type { DrawerSessionSummaryV1, ZReportV1 } from './period-types';

export interface PreviousZ { readonly eventId: string; readonly zNumber: number; readonly throughNr: NrText | null }

export interface PeriodAssembly {
  readonly companyId: string;
  readonly cashRegisterId: string;
  /** Previous Z's `zNumber` + 1 (1 before the first Z). The number of the Z this period would become, and of its sessions. */
  readonly periodZNumber: number;
  readonly previousZ: PreviousZ | null;
  /** `fromNrExclusive` of the payload. */
  readonly afterNr: NrText | null;
  readonly throughNr: NrText | null;
  /** First and last `nr` actually inside the period; null for an empty period. */
  readonly firstNr: NrText | null;
  readonly lastNr: NrText | null;
  /** Distinct `trans_date`s of the period, ascending. */
  readonly transDates: readonly string[];
  /** True when the register has never traded (P-9): `figures` is empty and was not queried. */
  readonly neverTraded: boolean;
  readonly figures: PeriodFigures;
  /** Sessions of this period by `sessionSeq`; the open one (if any) included, with its close-side fields null and `xReportsInSession: []`. */
  readonly drawerSessions: readonly DrawerSessionSummaryV1[];
  readonly openSessionId: string | null;
  readonly openingFloatMinor: MinorText | null;
  readonly openCashBoxCount: number;
  /** AC-Z.33, signed. */
  readonly cashOutsideSessionsMinor: bigint;
  /** The distinct (by `legEventId`) held legs subtracted to get there; evidence for the tests and the replay. */
  readonly heldLegsFinalisedOutside: readonly CashLegRef[];
}

const bad = (detail: string): ZReportError => new ZReportError('period-state-inconsistent', detail);
const SEQ_RE = '^[1-9][0-9]{0,14}$';
/** Same rule as `NR_DESC` in `src/numbering/nr-order.ts`; `src/reports` may not import it (D-776). Pinned equal by the test. */
export const NR_DESC_SQL = 'char_length(nr) DESC, nr COLLATE "C" DESC';
const T_NR_ASC = 'char_length(t.nr) ASC, t.nr COLLATE "C" ASC';
const T_NR_DESC = 'char_length(t.nr) DESC, t.nr COLLATE "C" DESC';
const cmpNr = (a: string, b: string): number => (a.length !== b.length ? a.length - b.length : a < b ? -1 : a > b ? 1 : 0);

async function previousZOf(tx: Db, companyId: string, cashRegisterId: string): Promise<PreviousZ | null> {
  const where = `company_id = $1 AND cash_register_id = $2 AND event_type = 'report.z_generated'`;
  const params = [companyId, cashRegisterId];
  const [malformed] = await tx.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM journal_event WHERE ${where} AND COALESCE(payload->>'zNumber', '') !~ '${SEQ_RE}'`, params);
  if (malformed !== undefined && malformed.n !== '0') throw bad(`${malformed.n} report.z_generated event(s) with a malformed zNumber`);
  const tops = await tx.query<{ event_id: string; z: string; payload: unknown }>(
    `SELECT event_id, payload->>'zNumber' AS z, payload FROM journal_event WHERE ${where}
      ORDER BY char_length(payload->>'zNumber') DESC, payload->>'zNumber' COLLATE "C" DESC LIMIT 2`, params);
  const top = tops[0];
  if (top === undefined) return null;
  if (tops[1] !== undefined && tops[1].z === top.z) throw bad(`two report.z_generated events share zNumber ${top.z}`);   // D-899 (N-2)
  const problem = zReportV1Problem(top.payload);
  if (problem !== null) throw bad(`report.z_generated ${top.event_id} fails the v1 check: ${problem}`);
  const z = top.payload as ZReportV1;
  if (z.cashRegisterId !== cashRegisterId) throw bad(`report.z_generated ${top.event_id} names another register`);
  return { eventId: top.event_id, zNumber: z.zNumber, throughNr: z.throughNr };
}

interface OpenRow { event_id: string; employee_id: string | null; payload: unknown }
interface SessionRec { readonly openEventId: string; readonly openedBy: string; readonly opened: DrawerOpenedV1; readonly closeEventId: string | null; readonly closedBy: string | null; readonly closed: DrawerClosedV1 | null }

async function sessionsOf(tx: Db, companyId: string, cashRegisterId: string, periodZNumber: number, win: NrWindow):
  Promise<{ inPeriod: SessionRec[]; allHeld: CashLegRef[] }> {
  const params = [companyId, cashRegisterId];
  const ow = `company_id = $1 AND cash_register_id = $2 AND event_type = 'drawer.opened'`;
  const cw = `company_id = $1 AND cash_register_id = $2 AND event_type = 'drawer.closed'`;
  // History guards, answered in SQL over text keys only (U-D8c, D-932; review N-3): nothing here parses a payload or moves a row to JS.
  // They keep the refusal families of the old whole-history read; the strict v1 check below runs on the rows READ (this period, the
  // previous one, any unpaired open, and every close with held cash), and whole-journal payload validation of older periods is U-D9's `verifyZSequence`.
  const [orphan] = await tx.query<{ event_id: string; sid: string | null }>(
    `SELECT event_id, payload->>'sessionId' AS sid FROM journal_event WHERE ${cw}
        AND (payload->>'sessionId' IS NULL OR payload->>'sessionId' NOT IN
              (SELECT payload->>'sessionId' FROM journal_event WHERE ${ow} AND payload->>'sessionId' IS NOT NULL))
      LIMIT 1`, params);
  if (orphan !== undefined) throw bad(orphan.sid === null ? `drawer.closed ${orphan.event_id} fails the v1 check` : `drawer.closed for session ${orphan.sid} has no drawer.opened`);
  for (const t of ['opened', 'closed'] as const) {
    const [dup] = await tx.query<{ sid: string }>(
      `SELECT payload->>'sessionId' AS sid FROM journal_event WHERE ${t === 'opened' ? ow : cw} AND payload->>'sessionId' IS NOT NULL
        GROUP BY 1 HAVING count(*) > 1 LIMIT 1`, params);
    if (dup !== undefined) throw bad(`session ${dup.sid} has more than one drawer.${t}`);
  }
  // Rows read: opens of the current or the previous period (text compare by length then bytes, no numeric cast: a malformed value
  // cannot raise a driver error) plus every unpaired open (a stale one must still be refused); the closes of those sessions.
  const prev = String(periodZNumber - 1);
  const opens = await tx.query<OpenRow>(
    `SELECT event_id, employee_id, payload FROM journal_event WHERE ${ow}
        AND (char_length(COALESCE(payload->>'periodZNumber', '')) > char_length($3)
             OR (char_length(COALESCE(payload->>'periodZNumber', '')) = char_length($3) AND COALESCE(payload->>'periodZNumber', '') COLLATE "C" >= $3 COLLATE "C")
             OR payload->>'sessionId' IS NULL
             OR payload->>'sessionId' NOT IN (SELECT c.payload->>'sessionId' FROM journal_event c
                                               WHERE c.company_id = $1 AND c.cash_register_id = $2 AND c.event_type = 'drawer.closed'
                                                 AND c.payload->>'sessionId' IS NOT NULL))`,
    [...params, prev]);
  const readIds = JSON.stringify(opens.map((o) => (o.payload as { sessionId?: unknown }).sessionId).filter((x): x is string => typeof x === 'string'));
  const closes = await tx.query<OpenRow>(
    `SELECT event_id, employee_id, payload FROM journal_event WHERE ${cw}
        AND payload->>'sessionId' IN (SELECT jsonb_array_elements_text($3::jsonb))`, [...params, readIds]);
  const closeBySession = new Map<string, { eventId: string; employeeId: string | null; payload: DrawerClosedV1 }>();
  const allHeld: CashLegRef[] = [];
  for (const c of closes) {
    if (!isDrawerClosedV1(c.payload)) throw bad(`drawer.closed ${c.event_id} fails the v1 check`);
    if (closeBySession.has(c.payload.sessionId)) throw bad(`session ${c.payload.sessionId} has more than one drawer.closed`);
    closeBySession.set(c.payload.sessionId, { eventId: c.event_id, employeeId: c.employee_id, payload: c.payload });
  }
  const holding = await tx.query<OpenRow>(
    `SELECT event_id, employee_id, payload FROM journal_event WHERE ${cw} AND payload->'heldCashLegs' <> '[]'::jsonb`, params);
  for (const c of holding) {
    if (!isDrawerClosedV1(c.payload)) throw bad(`drawer.closed ${c.event_id} fails the v1 check`);
    allHeld.push(...c.payload.heldCashLegs);
  }
  const seen = new Set<string>();
  const inPeriod: SessionRec[] = [];
  for (const o of opens) {
    if (!isDrawerOpenedV1(o.payload)) throw bad(`drawer.opened ${o.event_id} fails the v1 check`);
    const op = o.payload;
    if (seen.has(op.sessionId)) throw bad(`session ${op.sessionId} has more than one drawer.opened`);
    seen.add(op.sessionId);
    const close = closeBySession.get(op.sessionId) ?? null;
    if (op.periodZNumber > periodZNumber) throw bad(`session ${op.sessionId} claims period ${op.periodZNumber}, above the current ${periodZNumber}`);
    if (op.periodZNumber < periodZNumber) {
      if (close === null) throw bad(`session ${op.sessionId} of period ${op.periodZNumber} was never closed (a Z needs a closed drawer)`);
      continue;
    }
    if (op.openedAfterNr !== null && win.afterNr !== null && cmpNr(op.openedAfterNr, win.afterNr) < 0) throw bad(`session ${op.sessionId} opened below the period start`);
    if (op.openedAfterNr === null && win.afterNr !== null) throw bad(`session ${op.sessionId} has no opening bound but the period starts after ${win.afterNr}`);
    if (close !== null) {
      const through = close.payload.closedThroughNr;
      if (through !== null && (win.throughNr === null || cmpNr(through, win.throughNr) > 0)) throw bad(`session ${op.sessionId} closed above the period end`);
      if (through !== null && op.openedAfterNr !== null && cmpNr(through, op.openedAfterNr) < 0) throw bad(`session ${op.sessionId} closed below its own opening bound`);
    }
    if (o.employee_id === null) throw bad(`drawer.opened ${o.event_id} has no employee`);
    inPeriod.push({ openEventId: o.event_id, openedBy: o.employee_id, opened: op, closeEventId: close?.eventId ?? null,
      closedBy: close?.employeeId ?? null, closed: close?.payload ?? null });
  }
  for (const id of closeBySession.keys()) if (!seen.has(id)) throw bad(`drawer.closed for session ${id} has no drawer.opened`);
  inPeriod.sort((a, b) => a.opened.sessionSeq - b.opened.sessionSeq);
  if (new Set(inPeriod.map((s) => s.opened.sessionSeq)).size !== inPeriod.length) throw bad('two sessions of the period share a sessionSeq');
  if (inPeriod.filter((s) => s.closed === null).length > 1) throw bad('more than one session is open');
  const last = inPeriod[inPeriod.length - 1];
  if (inPeriod.some((s) => s.closed === null && s !== last)) throw bad('an unclosed session is not the latest one');
  return { inPeriod, allHeld };
}

function summary(s: SessionRec): DrawerSessionSummaryV1 {
  const c = s.closed;
  const first = c?.countAttempts[0];
  return {
    sessionId: s.opened.sessionId, sessionSeq: s.opened.sessionSeq, openEventId: s.openEventId, closeEventId: s.closeEventId,
    openedBy: s.openedBy, closedBy: s.closedBy,
    floatMinor: s.opened.floatMinor, standardFloatMinor: s.opened.standardFloatMinor, floatDeviationMinor: s.opened.floatDeviationMinor,
    countedMinor: c?.countedMinor ?? null, expectedMinor: c?.expectedMinor ?? null, varianceMinor: c?.varianceMinor ?? null,
    reasonCode: c?.reasonCode ?? null, countAttemptCount: c?.countAttempts.length ?? 0,
    firstCountVarianceMinor: first?.varianceMinor ?? null, xReportsInSession: c?.xReportsInSession ?? [],
  };
}

const emptyFigures = (): PeriodFigures => ({
  totals: new Map(), tenders: new Map(), vat: new Map(), training: new Map(), voided: new Map(),
  sellers: new Map(), empPayments: new Map(), artGroups: new Map(), vatReconciliation: new Map(),
});

/** Session `nr` windows as SQL over alias `t`, appended after `base` parameters; a session with no transactions has no range. */
function sessionRanges(sessions: readonly SessionRec[], throughNr: NrText | null, base: number):
  { predicate: string; params: string[] } {
  const parts: string[] = []; const params: string[] = [];
  for (const s of sessions) {
    const through = s.closed === null ? throughNr : s.closed.closedThroughNr;
    if (through === null) continue;
    let from: number | null = null;
    if (s.opened.openedAfterNr !== null) { params.push(s.opened.openedAfterNr); from = base + params.length; }
    params.push(through);
    parts.push(nrRangePredicate({ fromExclusiveParam: from, throughParam: base + params.length }));
  }
  return { predicate: parts.length === 0 ? 'TRUE' : `NOT (${parts.join(' OR ')})`, params };
}

/** Everything the X and the Z need from the journal for the register's current period. Run inside the caller's locked transaction. */
export async function assemblePeriod(tx: Db, q: { companyId: string; cashRegisterId: string }): Promise<PeriodAssembly> {
  const { companyId, cashRegisterId } = q;
  const previousZ = await previousZOf(tx, companyId, cashRegisterId);
  const periodZNumber = (previousZ?.zNumber ?? 0) + 1;
  const afterNr = previousZ?.throughNr ?? null;
  const [top] = await tx.query<{ nr: string }>(
    `SELECT nr FROM journal_transaction WHERE company_id = $1 AND cash_register_id = $2 ORDER BY ${NR_DESC_SQL} LIMIT 1`, [companyId, cashRegisterId]);
  const throughNr: NrText | null = top?.nr ?? null;
  if (throughNr === null && afterNr !== null) throw bad(`the previous Z ends at nr ${afterNr} but the register has no transactions`);
  if (throughNr !== null && afterNr !== null && cmpNr(afterNr, throughNr) > 0) {
    throw new ZReportError('invalid-nr', `the previous Z ends at nr ${afterNr}, above the register's highest nr ${throughNr}.`);
  }
  const win: NrWindow = { afterNr, throughNr };

  const neverTraded = throughNr === null;
  const figures = throughNr === null ? emptyFigures()
    : await queryPeriodFigures(tx, { kind: 'nr-range', companyId, cashRegisterId, afterNr, throughNr });

  let firstNr: NrText | null = null; let lastNr: NrText | null = null; let transDates: string[] = [];
  if (throughNr !== null) {
    const base = [companyId, cashRegisterId, ...(afterNr === null ? [throughNr] : [afterNr, throughNr])];
    const where = `t.company_id = $1 AND t.cash_register_id = $2 AND ${nrRangePredicate(afterNr === null ? { fromExclusiveParam: null, throughParam: 3 } : { fromExclusiveParam: 3, throughParam: 4 })}`;
    const [f] = await tx.query<{ nr: string }>(`SELECT t.nr FROM journal_transaction t WHERE ${where} ORDER BY ${T_NR_ASC} LIMIT 1`, base);
    const [l] = await tx.query<{ nr: string }>(`SELECT t.nr FROM journal_transaction t WHERE ${where} ORDER BY ${T_NR_DESC} LIMIT 1`, base);
    firstNr = f?.nr ?? null; lastNr = l?.nr ?? null;
    transDates = (await tx.query<{ d: string }>(`SELECT DISTINCT t.trans_date::text AS d FROM journal_transaction t WHERE ${where} ORDER BY d`, base)).map((r) => r.d);
  }

  const { inPeriod, allHeld } = await sessionsOf(tx, companyId, cashRegisterId, periodZNumber, win);
  const openSession = inPeriod.find((s) => s.closed === null) ?? null;

  // AC-Z.33: the signed AC-Z.25 cash sum (CASH only, signed by the header's amnt_tp, included rows) over the period, outside every session range.
  let rawOutside = 0n;
  let heldOutside: CashLegRef[] = [];
  if (throughNr !== null) {
    const window = afterNr === null ? [throughNr] : [afterNr, throughNr];
    const ranges = sessionRanges(inPeriod, throughNr, 2 + window.length);
    const [sum] = await tx.query<{ cash_in: string; cash_out: string; bad_sign: string }>(
      `SELECT COALESCE(SUM(CASE WHEN t.amnt_tp = 'C' THEN p.amount_minor ELSE 0 END), 0)::text AS cash_in,
              COALESCE(SUM(CASE WHEN t.amnt_tp = 'D' THEN p.amount_minor ELSE 0 END), 0)::text AS cash_out,
              COUNT(*) FILTER (WHERE t.amnt_tp NOT IN ('C', 'D'))::text AS bad_sign
         FROM transaction_payment p JOIN journal_transaction t ON t.id = p.transaction_id
        WHERE p.payment_type = 'CASH' AND t.company_id = $1 AND t.cash_register_id = $2 AND t.training_id = false AND t.void_transaction = false
          AND ${nrRangePredicate(afterNr === null ? { fromExclusiveParam: null, throughParam: 3 } : { fromExclusiveParam: 3, throughParam: 4 })}
          AND ${ranges.predicate}`,
      [companyId, cashRegisterId, ...window, ...ranges.params]);
    if (sum === undefined || sum.bad_sign !== '0') throw bad('a transaction in the period has an amnt_tp other than C or D');
    rawOutside = BigInt(sum.cash_in) - BigInt(sum.cash_out);

    // Held legs (any close of the register) whose included sale lies in the period but in no session's range (D-747, D-875).
    if (allHeld.length > 0) {
      const inPeriodIds = new Set(await legsFinalisedInWindow(tx, cashRegisterId, win, allHeld));
      for (const s of inPeriod) {
        const through = s.closed === null ? throughNr : s.closed.closedThroughNr;
        for (const id of await legsFinalisedInWindow(tx, cashRegisterId, { afterNr: s.opened.openedAfterNr, throughNr: through }, allHeld)) inPeriodIds.delete(id);
      }
      heldOutside = allHeld.filter((l) => inPeriodIds.has(l.legEventId));
    }
  }
  const outside = cashOutsideSessionsMinor(rawOutside, heldOutside);        // dedupes by legEventId, refuses two amounts for one leg
  const distinct = [...new Map(heldOutside.map((l) => [l.legEventId, l] as const)).values()];

  const drawerSessions = inPeriod.map(summary);
  const first = inPeriod[0];
  return {
    companyId, cashRegisterId, periodZNumber, previousZ, afterNr, throughNr, firstNr, lastNr, transDates, neverTraded, figures,
    drawerSessions, openSessionId: openSession?.opened.sessionId ?? null,
    openingFloatMinor: first === undefined ? null : first.opened.floatMinor, openCashBoxCount: inPeriod.length,
    cashOutsideSessionsMinor: outside, heldLegsFinalisedOutside: distinct,
  };
}
