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
  const latestTwo = await db.query<OpenedRow>(
    `SELECT event_id, employee_id, payload FROM journal_event
      WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'drawer.opened'
      ORDER BY (payload->>'sessionSeq')::bigint DESC, event_id DESC LIMIT 2`,
    [q.companyId, q.cashRegisterId],
  );
  const top = latestTwo[0];
  if (top === undefined) return { latest: null, open: false };
  if (!isDrawerOpenedV1(top.payload)) throw new DrawerError('drawer-state-inconsistent', `drawer.opened ${top.event_id} fails the v1 check`);
  const second = latestTwo[1];
  if (second !== undefined && (second.payload as { sessionSeq?: unknown }).sessionSeq === top.payload.sessionSeq) {
    throw new DrawerError('drawer-state-inconsistent', `two drawer.opened events share sessionSeq ${top.payload.sessionSeq}`);
  }
  const unpaired = await db.query<{ session_id: string }>(
    `SELECT o.payload->>'sessionId' AS session_id FROM journal_event o
      WHERE o.company_id = $1 AND o.cash_register_id = $2 AND o.event_type = 'drawer.opened'
        AND NOT EXISTS (SELECT 1 FROM journal_event c
                         WHERE c.company_id = o.company_id AND c.cash_register_id = o.cash_register_id
                           AND c.event_type = 'drawer.closed' AND c.payload->>'sessionId' = o.payload->>'sessionId')`,
    [q.companyId, q.cashRegisterId],
  );
  const latest: DrawerSessionRow = { openEventId: top.event_id, openedBy: top.employee_id, opened: top.payload };
  if (unpaired.length === 0) return { latest, open: false };
  if (unpaired.length === 1 && unpaired[0]?.session_id === top.payload.sessionId) return { latest, open: true };
  throw new DrawerError('drawer-state-inconsistent', `${unpaired.length} unpaired drawer.opened event(s), the latest session is ${top.payload.sessionId}`);
}
