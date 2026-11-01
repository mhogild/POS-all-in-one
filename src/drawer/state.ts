/**
 * Drawer session state, derived from the journal (AC-Z.22; no table). Read-only.
 *
 * Open iff the register's latest `drawer.opened` BY `sessionSeq` (never by `occurred_at`) has no `drawer.closed` carrying its
 * `sessionId`. Anything the rules cannot produce is `drawer-state-inconsistent`: two events with one `sessionSeq`, an unpaired
 * open that is not the latest, a latest open whose payload fails the strict v1 check.
 */
import type { Db } from '../db/port';
import { DrawerError } from './errors';
import { isDrawerOpenedV1 } from './payload-checks';
import type { DrawerOpenedV1, RegisterQuery } from './types';

export interface DrawerSessionRow {
  readonly openEventId: string;
  readonly openedBy: string | null;
  readonly opened: DrawerOpenedV1;
}
export interface DerivedDrawerState {
  /** The latest session, open or closed; `null` before the register's first open. */
  readonly latest: DrawerSessionRow | null;
  readonly open: boolean;
}

interface OpenedRow { event_id: string; employee_id: string | null; payload: unknown }

export async function deriveDrawerState(db: Db, q: RegisterQuery): Promise<DerivedDrawerState> {
  const where = `company_id = $1 AND cash_register_id = $2 AND event_type = 'drawer.opened'`;
  const params = [q.companyId, q.cashRegisterId];
  // No numeric cast anywhere: a malformed sessionSeq must surface as drawer-state-inconsistent, not as a driver error (L-1).
  // One pass answers the malformed-seq guard and question (a): how many opens are malformed, and whether any seq repeats (compared as
  // text: equal numerals are equal seqs once the format check has passed). The repeated seq is named only on the failing path. The
  // same pass picks the latest open by numeric seq (length, then text) for question (c), so only that one is strict-checked.
  const [agg] = await db.query<{ bad: string; dups: string; top: OpenedRow | null }>(
    `SELECT count(*) FILTER (WHERE COALESCE(payload->>'sessionSeq', '') !~ '^[1-9][0-9]{0,14}$')::text AS bad,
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
  const top = agg?.top ?? undefined;
  if (top === undefined) return { latest: null, open: false };
  if (!isDrawerOpenedV1(top.payload)) throw new DrawerError('drawer-state-inconsistent', `drawer.opened ${top.event_id} fails the v1 check`);
  // Every unpaired open, not only the latest (D-932). `NOT IN (subquery)` plans as a hashed subplan, one pass over each side; the
  // equivalent correlated `NOT EXISTS` planned as a nested loop (an unanalysed table) and cost O(n^2) jsonb extractions (86-96 ms at
  // 365 sessions, D-854). A null sessionId on the open side is unpaired, as under NOT EXISTS; the null guard on the close side keeps
  // `NOT IN` from going unknown.
  const unpaired = await db.query<{ session_id: string }>(
    `SELECT o.payload->>'sessionId' AS session_id FROM journal_event o
      WHERE o.company_id = $1 AND o.cash_register_id = $2 AND o.event_type = 'drawer.opened'
        AND (o.payload->>'sessionId' IS NULL
             OR o.payload->>'sessionId' NOT IN (SELECT c.payload->>'sessionId' FROM journal_event c
                                                 WHERE c.company_id = $1 AND c.cash_register_id = $2 AND c.event_type = 'drawer.closed'
                                                   AND c.payload->>'sessionId' IS NOT NULL))`,
    params,
  );
  const latest: DrawerSessionRow = { openEventId: top.event_id, openedBy: top.employee_id, opened: top.payload };
  if (unpaired.length === 0) return { latest, open: false };
  if (unpaired.length === 1 && unpaired[0]?.session_id === top.payload.sessionId) return { latest, open: true };
  throw new DrawerError('drawer-state-inconsistent', `${unpaired.length} unpaired drawer.opened event(s), the latest session is ${top.payload.sessionId}`);
}
