/**
 * The KR instrument's companion query — REMOVALS (SPEC §2, AC-24, D-716/TM-F7, D-734). Item 6 U-T6.
 *
 * Per employee and business day, every `sale.line_removed` and every `sale.line_changed` that LOWERS the
 * line's inclusive amount (after < before — fewer items, a cheaper option/variant, or both; D-716), with
 * the named columns: employee, time, register, order label, line description, quantity removed (0 for a
 * pure swap), amount before, amount after (null = removed), added by, foreign under the approved 6-A rule
 * (y/n — informational under answer D, D-734), approving manager (from `authority.approved` with
 * `forEventId` = the removal's event id; empty when none).
 *
 * "Added in this session" uses the latest `staff.signed_in` on that register before the removal: a line is
 * foreign when it was added by a different employee OR before that sign-in. Read-only; nothing sends this
 * anywhere (D-608: sending is S-3).
 */
import type { Db } from '../../db/port';

export const QUERY_VERSION = '1';

export interface RemovalRow {
  readonly employeeId: string;
  readonly day: string;
  readonly occurredAt: Date;
  readonly registerId: string | null;
  readonly orderId: string;
  readonly orderLabel: string | null;
  readonly eventId: string;
  readonly lineDescription: string;
  readonly quantityRemoved: number;         // 0 for a pure value-lowering swap
  readonly amountBeforeMinor: string;       // canonical base-10 text
  readonly amountAfterMinor: string | null;  // null = the line was removed
  readonly addedBy: string;
  readonly foreign: boolean;                // added by another employee or in an earlier session (D-734)
  readonly approvingManager: string | null; // employee_id of the linked authority.approved, if any
}

export interface RemovalsQuery { readonly companyId: string; readonly fromDay: string; readonly toDay: string }

const DAY_SQL = `(occurred_at AT TIME ZONE 'Europe/Copenhagen')::date`;

interface EvRow {
  readonly event_id: string;
  readonly employee_id: string | null;
  readonly cash_register_id: string | null;
  readonly occurred_at: Date;
  readonly event_type: string;
  readonly payload: Record<string, unknown> & { orderId: string; orderLineId?: string; line?: Record<string, unknown>; lineAmntInBeforeMinor?: string; lineAmntInMinor?: string; description?: string; qnt?: string };
  readonly day: string;
}

export async function removals(db: Db, q: RemovalsQuery): Promise<readonly RemovalRow[]> {
  // every removal, plus every line_changed whose AFTER amount is lower than BEFORE (D-716)
  const rows = await db.query<EvRow>(
    `SELECT event_id::text AS event_id, employee_id, cash_register_id, occurred_at, event_type, payload::jsonb AS payload,
            ${DAY_SQL}::text AS day
       FROM journal_event
      WHERE company_id = $1
        AND ${DAY_SQL} BETWEEN $2::date AND $3::date
        AND (
          event_type = 'sale.line_removed'
          OR (event_type = 'sale.line_changed'
              AND (payload->'line'->>'lineAmntInMinor')::bigint < (payload->>'lineAmntInBeforeMinor')::bigint)
        )
      ORDER BY occurred_at, event_id`,
    [q.companyId, q.fromDay, q.toDay],
  );

  // added-by: the line_added row's employee for each (orderId, orderLineId)
  const addedBy = new Map<string, { employeeId: string; at: Date }>();
  const labels = new Map<string, string>();   // orderId -> latest parked label
  const signIns = await db.query<{ register: string; at: Date }>(
    `SELECT cash_register_id::text AS register, occurred_at AS at FROM journal_event
      WHERE company_id = $1 AND event_type = 'staff.signed_in' ORDER BY occurred_at, event_id`,
    [q.companyId],
  );
  const approvals = new Map<string, string>();   // forEventId -> approving manager employee_id
  const approved = await db.query<{ for_event_id: string; employee_id: string | null }>(
    `SELECT payload->>'forEventId' AS for_event_id, employee_id FROM journal_event
      WHERE company_id = $1 AND event_type = 'authority.approved'`,
    [q.companyId],
  );
  for (const a of approved) approvals.set(a.for_event_id, a.employee_id ?? '');
  const parked = await db.query<{ order_id: string; label: string }>(
    `SELECT payload->>'orderId' AS order_id, payload->>'label' AS label FROM journal_event
      WHERE company_id = $1 AND event_type = 'sale.parked' ORDER BY event_id`,
    [q.companyId],
  );
  for (const p of parked) labels.set(p.order_id, p.label);
  const lineAdds = await db.query<{ order_id: string; line_id: string; employee_id: string | null; at: Date }>(
    `SELECT payload->>'orderId' AS order_id, payload->>'orderLineId' AS line_id, employee_id, occurred_at AS at
       FROM journal_event WHERE company_id = $1 AND event_type = 'sale.line_added' ORDER BY event_id`,
    [q.companyId],
  );
  for (const l of lineAdds) addedBy.set(`${l.order_id}:${l.line_id}`, { employeeId: l.employee_id ?? '', at: l.at });

  const out: RemovalRow[] = [];
  for (const r of rows) {
    const p = r.payload;
    const orderId = p['orderId'];
    const isRemoved = r.event_type === 'sale.line_removed';
    const lineId = isRemoved ? String(p['orderLineId']) : String((p['line'] as Record<string, unknown>)['orderLineId']);
    const before = isRemoved ? String(p['lineAmntInMinor']) : String(p['lineAmntInBeforeMinor']);
    const after = isRemoved ? null : String((p['line'] as Record<string, unknown>)['lineAmntInMinor']);
    const description = isRemoved ? String(p['description']) : String((p['line'] as Record<string, unknown>)['description']);
    const qntRemoved = isRemoved ? Number.parseFloat(String(p['qnt'])) : 0;
    const add = addedBy.get(`${orderId}:${lineId}`);
    const employeeId = r.employee_id ?? '';
    // foreign (6-A predicate, informational under D): different employee, or added before the latest
    // staff.signed_in on that register prior to the removal
    const lastSignIn = [...signIns].filter((s) => s.register === r.cash_register_id && s.at <= r.occurred_at).map((s) => s.at).pop();
    const foreign = add === undefined ? true : (add.employeeId !== employeeId || (lastSignIn !== undefined && add.at < lastSignIn));
    out.push({
      employeeId,
      day: r.day,
      occurredAt: r.occurred_at,
      registerId: r.cash_register_id,
      orderId,
      orderLabel: labels.get(orderId) ?? null,
      eventId: r.event_id,
      lineDescription: description,
      quantityRemoved: qntRemoved,
      amountBeforeMinor: before,
      amountAfterMinor: after,
      addedBy: add?.employeeId ?? '',
      foreign,
      approvingManager: approvals.get(r.event_id) ?? null,
    });
  }
  return out;
}
