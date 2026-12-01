/**
 * Drawer session state, derived from the journal (AC-Z.22; no table). Read-only.
 *
 * Open iff the register's latest `drawer.opened` BY `sessionSeq` (never by `occurred_at`) has no `drawer.closed` carrying its
 * `sessionId`. Anything the rules cannot produce is `drawer-state-inconsistent`: two events with one `sessionSeq`, an unpaired
 * open that is not the latest, a latest open whose payload fails the strict v1 check.
 *
 * U-D14 (1.34.0 at merge, D-1132): a `drawer.state_corrected` event C (manager-attributed, append-only) WAIVES every inconsistency
 * among drawer events inserted BEFORE C (`recorded_at`, `event_id` order) — the pre-C journal is evidence, not state. The existing strict rules then apply
 * to the post-C sub-journal only: post-C contradictions are still `drawer-state-inconsistent` (a bug after a recovery is
 * never waived). `maxSessionSeq` (max over ALL opens, pre- and post-C) is the baseline the next open continues above, so a
 * post-recovery open can never collide with a waived seq and re-wedge the register.
 */
import type { Db } from '../db/port';
import { DrawerError } from './errors';
import { isDrawerOpenedV1, isDrawerStateCorrectedV1 } from './payload-checks';
import type { DrawerOpenedV1, RegisterQuery } from './types';

export interface DrawerSessionRow {
  readonly openEventId: string;
  readonly openedBy: string | null;
  readonly opened: DrawerOpenedV1;
}
export interface DerivedDrawerState {
  /** The latest session, open or closed; `null` before the register's first open (and right after a recovery). */
  readonly latest: DrawerSessionRow | null;
  readonly open: boolean;
  /** U-D14: the highest `sessionSeq` over ALL `drawer.opened` events, including waived pre-correction ones; 0 when none. */
  readonly maxSessionSeq: number;
}

interface OpenedRow { event_id: string; employee_id: string | null; payload: unknown }
const SEQ_RE = '^[1-9][0-9]{0,14}$';

export async function deriveDrawerState(db: Db, q: RegisterQuery): Promise<DerivedDrawerState> {
  // U-D14: the latest corrective event, by INSERTION order (`recorded_at`, then `event_id`; `recorded_at` defaults to
  // now(), so an owner's out-of-app write lands where it was actually written, not where its id happens to sort).
  // A malformed corrective payload is itself an inconsistency — fail closed, never guess.
  const [corr] = await db.query<{ event_id: string; recorded_at: string; payload: unknown }>(
    `SELECT event_id, recorded_at, payload FROM journal_event
      WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'drawer.state_corrected'
      ORDER BY recorded_at DESC, event_id DESC LIMIT 1`,
    [q.companyId, q.cashRegisterId],
  );
  if (corr !== undefined && !isDrawerStateCorrectedV1(corr.payload)) {
    throw new DrawerError('drawer-state-inconsistent', `drawer.state_corrected ${corr.event_id} fails the v1 check`);
  }
  // Post-correction = inserted after the correction: `(recorded_at, event_id) > (C.recorded_at, C.event_id)`.
  const restrict = corr !== undefined;
  const postC = ` AND (recorded_at, event_id) > ($3, $4)`;
  const where = `company_id = $1 AND cash_register_id = $2 AND event_type = 'drawer.opened'` + (restrict ? postC : '');
  const params = restrict ? [q.companyId, q.cashRegisterId, corr.recorded_at, corr.event_id] : [q.companyId, q.cashRegisterId];
  // No numeric cast anywhere: a malformed sessionSeq must surface as drawer-state-inconsistent, not as a driver error (L-1).
  // One pass answers the malformed-seq guard and question (a): how many opens are malformed, and whether any seq repeats (compared as
  // text: equal numerals are equal seqs once the format check has passed). The repeated seq is named only on the failing path. The
  // same pass picks the latest open by numeric seq (length, then text) for question (c), so only that one is strict-checked.
  const [agg] = await db.query<{ bad: string; dups: string; top: OpenedRow | null }>(
    `SELECT count(*) FILTER (WHERE COALESCE(payload->>'sessionSeq', '') !~ '${SEQ_RE}')::text AS bad,
            (count(*) - count(DISTINCT payload->>'sessionSeq'))::text AS dups,
            (array_agg(jsonb_build_object('event_id', event_id, 'employee_id', employee_id, 'payload', payload)
                       ORDER BY char_length(payload->>'sessionSeq') DESC, payload->>'sessionSeq' COLLATE "C" DESC))[1] AS top
       FROM journal_event WHERE ${where}`, params);
  if (agg !== undefined && agg.bad !== '0') throw new DrawerError('drawer-state-inconsistent', `${agg.bad} drawer.opened event(s) with a malformed sessionSeq`);
  if (agg !== undefined && agg.dups !== '0') {
    const [dup] = await db.query<{ seq: string }>(
      `SELECT payload->>'sessionSeq' AS seq FROM journal_event WHERE ${where} GROUP BY 1 HAVING count(*) > 1 LIMIT 1`, params);
    throw new DrawerError('drawer-state-inconsistent', `more than one drawer.opened event has sessionSeq ${dup?.seq ?? '?'}`);
  }
  // U-D14: the baseline for the next open's sessionSeq is the max over ALL opens (well-formed seqs only), pre- and
  // post-correction — a waived duplicate must not be collided with again.
  const [mx] = await db.query<{ max: string | null }>(
    `SELECT (array_agg(payload->>'sessionSeq' ORDER BY char_length(payload->>'sessionSeq') DESC, payload->>'sessionSeq' COLLATE "C" DESC))[1] AS max
       FROM journal_event
      WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'drawer.opened' AND payload->>'sessionSeq' ~ '${SEQ_RE}'`,
    [q.companyId, q.cashRegisterId],
  );
  const maxSessionSeq = mx?.max === null || mx?.max === undefined ? 0 : Number(BigInt(mx.max));
  const top = agg?.top ?? undefined;
  if (top === undefined) return { latest: null, open: false, maxSessionSeq };
  if (!isDrawerOpenedV1(top.payload)) throw new DrawerError('drawer-state-inconsistent', `drawer.opened ${top.event_id} fails the v1 check`);
  // Every unpaired open, not only the latest (D-932). `NOT IN (subquery)` plans as a hashed subplan, one pass over each side; the
  // equivalent correlated `NOT EXISTS` planned as a nested loop (an unanalysed table) and cost O(n^2) jsonb extractions (86-96 ms at
  // 365 sessions, D-854). A null sessionId on the open side is unpaired, as under NOT EXISTS; the null guard on the close side keeps
  // `NOT IN` from going unknown. U-D14: with a correction, both sides are restricted to the post-correction sub-journal.
  const unpaired = await db.query<{ session_id: string }>(
    `SELECT o.payload->>'sessionId' AS session_id FROM journal_event o
      WHERE o.company_id = $1 AND o.cash_register_id = $2 AND o.event_type = 'drawer.opened'${restrict ? ' AND (o.recorded_at, o.event_id) > ($3, $4)' : ''}
        AND (o.payload->>'sessionId' IS NULL
             OR o.payload->>'sessionId' NOT IN (SELECT c.payload->>'sessionId' FROM journal_event c
                                                 WHERE c.company_id = $1 AND c.cash_register_id = $2 AND c.event_type = 'drawer.closed'${restrict ? ' AND (c.recorded_at, c.event_id) > ($3, $4)' : ''}
                                                   AND c.payload->>'sessionId' IS NOT NULL))`,
    params,
  );
  const latest: DrawerSessionRow = { openEventId: top.event_id, openedBy: top.employee_id, opened: top.payload };
  if (unpaired.length === 0) return { latest, open: false, maxSessionSeq };
  if (unpaired.length === 1 && unpaired[0]?.session_id === top.payload.sessionId) return { latest, open: true, maxSessionSeq };
  throw new DrawerError('drawer-state-inconsistent', `${unpaired.length} unpaired drawer.opened event(s), the latest session is ${top.payload.sessionId}`);
}
