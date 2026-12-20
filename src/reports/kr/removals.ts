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
 * `foreign` is the approved 6-A rule, compared by `orderSeq` and never by time (D-641; SECURITY-REVIEW-U-T8A
 * conditions 15-18): the line was added by a different employee, or its `sale.line_added` has an `orderSeq` below
 * the order's latest `sale.parked` that precedes the removal. A `sale.line_added` v1 row has no `orderSeq`
 * (only v2 does): such a line cannot be placed against a park, so it counts as foreign when ANY park on its
 * order precedes the removal (the conservative reading; the adder rule applies as for v2).
 *
 * Amounts include the line's option amounts on both sides. A removed line's amount comes from its last
 * journalled snapshot (its `sale.line_added`, or the latest `sale.line_changed` before the removal), since the
 * removal payload carries the main line only. An approval is linked only when its action is `order.line_void`,
 * its bind is exactly this order and line, and `forEventId` is the removal's event id. Cleared orders
 * (`sale.discontinued`) are NOT listed here: logged follow-up. Read-only; nothing sends this anywhere (D-608).
 */
import type { Db } from '../../db/port';

export const QUERY_VERSION = '2';

export interface RemovalRow {
  readonly employeeId: string;
  readonly day: string;
  readonly occurredAt: Date;
  readonly registerId: string | null;
  readonly orderId: string;
  readonly orderLabel: string | null;
  readonly eventId: string;
  readonly lineDescription: string;
  readonly quantityRemoved: number;         // the actual drop; 0 for a pure value-lowering swap
  readonly amountBeforeMinor: string;       // incl. option amounts; canonical base-10 text
  readonly amountAfterMinor: string | null;  // incl. option amounts; null = the line was removed
  readonly addedBy: string;
  readonly foreign: boolean;                // added by another employee or before the order's latest park (D-734)
  readonly approvingManager: string | null; // employee_id of the linked authority.approved, if any
}

export interface RemovalsQuery { readonly companyId: string; readonly fromDay: string; readonly toDay: string }

const DAY_SQL = `(occurred_at AT TIME ZONE 'Europe/Copenhagen')::date`;

type Json = Record<string, unknown>;

interface EvRow {
  readonly event_id: string;
  readonly employee_id: string | null;
  readonly cash_register_id: string | null;
  readonly occurred_at: Date;
  readonly event_type: string;
  readonly payload: Json;
  readonly day: string;
}

interface Snapshot { readonly seq: number; readonly amountIn: bigint }

/** Main line plus every option line: the same total `lineAmntInMinorOf` journals as "before" (service.ts). */
function snapshotTotal(line: Json): bigint {
  const options = Array.isArray(line['options']) ? (line['options'] as Json[]) : [];
  return options.reduce((sum, o) => sum + BigInt(String(o['lineAmntInMinor'])), BigInt(String(line['lineAmntInMinor'])));
}

const seqOf = (p: Json): number | null => (typeof p['orderSeq'] === 'number' ? p['orderSeq'] : null);

export async function removals(db: Db, q: RemovalsQuery): Promise<readonly RemovalRow[]> {
  // every removal, and every line_changed (filtered below on the totals INCLUDING options, D-716)
  const candidates = await db.query<EvRow>(
    `SELECT event_id::text AS event_id, employee_id, cash_register_id, occurred_at, event_type, payload::jsonb AS payload,
            ${DAY_SQL}::text AS day
       FROM journal_event
      WHERE company_id = $1
        AND ${DAY_SQL} BETWEEN $2::date AND $3::date
        AND event_type IN ('sale.line_removed', 'sale.line_changed')
      ORDER BY occurred_at, event_id`,
    [q.companyId, q.fromDay, q.toDay],
  );

  const labels = new Map<string, string>();        // orderId -> latest parked label
  const parkSeqs = new Map<string, number[]>();    // orderId -> every sale.parked orderSeq
  const parked = await db.query<{ payload: Json }>(
    `SELECT payload::jsonb AS payload FROM journal_event
      WHERE company_id = $1 AND event_type = 'sale.parked' ORDER BY event_id`,
    [q.companyId],
  );
  for (const { payload: p } of parked) {
    const orderId = String(p['orderId']);
    labels.set(orderId, String(p['label']));
    const seq = seqOf(p);
    if (seq !== null) parkSeqs.set(orderId, [...(parkSeqs.get(orderId) ?? []), seq]);
  }

  // adds and later snapshots, per (orderId, orderLineId); a v1 add has no orderSeq (null)
  const adds = new Map<string, { employeeId: string; seq: number | null }>();
  const snapshots = new Map<string, Snapshot[]>();
  const lineEvents = await db.query<{ event_type: string; employee_id: string | null; payload: Json }>(
    `SELECT event_type, employee_id, payload::jsonb AS payload FROM journal_event
      WHERE company_id = $1 AND event_type IN ('sale.line_added', 'sale.line_changed') ORDER BY event_id`,
    [q.companyId],
  );
  for (const e of lineEvents) {
    const p = e.payload;
    const orderId = String(p['orderId']);
    if (e.event_type === 'sale.line_added') {
      const key = `${orderId}:${String(p['orderLineId'])}`;
      adds.set(key, { employeeId: e.employee_id ?? '', seq: seqOf(p) });
      snapshots.set(key, [...(snapshots.get(key) ?? []), { seq: seqOf(p) ?? 0, amountIn: snapshotTotal(p) }]);
    } else {
      const line = p['line'] as Json;
      const key = `${orderId}:${String(line['orderLineId'])}`;
      snapshots.set(key, [...(snapshots.get(key) ?? []), { seq: seqOf(p) ?? 0, amountIn: snapshotTotal(line) }]);
    }
  }

  // approvals by the removal's event id; only an order.line_void bound to this order and line counts
  const approvals = new Map<string, { employeeId: string; bind: Json }[]>();
  const approved = await db.query<{ employee_id: string | null; payload: Json }>(
    `SELECT employee_id, payload::jsonb AS payload FROM journal_event
      WHERE company_id = $1 AND event_type = 'authority.approved' ORDER BY event_id`,
    [q.companyId],
  );
  for (const a of approved) {
    if (a.payload['action'] !== 'order.line_void') continue;
    const forId = String(a.payload['forEventId']).toLowerCase();
    const bind = (a.payload['bind'] ?? {}) as Json;
    approvals.set(forId, [...(approvals.get(forId) ?? []), { employeeId: a.employee_id ?? '', bind }]);
  }

  const out: RemovalRow[] = [];
  for (const r of candidates) {
    const p = r.payload;
    const orderId = String(p['orderId']);
    const isRemoved = r.event_type === 'sale.line_removed';
    const line = isRemoved ? undefined : (p['line'] as Json);
    const lineId = String(isRemoved ? p['orderLineId'] : line!['orderLineId']);
    const key = `${orderId}:${lineId}`;
    const removalSeq = seqOf(p);

    let before: bigint;
    let after: bigint | null;
    let description: string;
    let quantityRemoved: number;
    if (isRemoved) {
      // the removal payload holds the main line only: take the last snapshot before it (option amounts included)
      const prior = (snapshots.get(key) ?? []).filter((s) => removalSeq === null || s.seq < removalSeq);
      const last = prior.length === 0 ? undefined : prior.reduce((a, b) => (b.seq >= a.seq ? b : a));
      before = last?.amountIn ?? BigInt(String(p['lineAmntInMinor']));
      after = null;
      description = String(p['description']);
      quantityRemoved = Number.parseFloat(String(p['qnt']));
    } else {
      before = BigInt(String(p['lineAmntInBeforeMinor']));   // includes options (service.ts)
      after = snapshotTotal(line!);
      if (!(after < before)) continue;                       // a raise or an equal swap is never listed (AC-25)
      description = String(line!['description']);
      quantityRemoved = Math.max(0, Number.parseFloat(String(p['qntBefore'])) - Number.parseFloat(String(line!['qnt'])));
    }

    const add = adds.get(key);
    const employeeId = r.employee_id ?? '';
    // foreign (approved 6-A rule): another adder, or added before the latest park that precedes this removal
    const parksBefore = (parkSeqs.get(orderId) ?? []).filter((s) => removalSeq !== null && s < removalSeq);
    const lastPark = parksBefore.length === 0 ? null : Math.max(...parksBefore);
    let foreign: boolean;
    if (add === undefined) foreign = true;
    else if (add.employeeId !== employeeId) foreign = true;
    else if (lastPark === null) foreign = false;
    else foreign = add.seq === null ? true : add.seq < lastPark;   // v1 add: no orderSeq, a park exists -> foreign

    const link = (approvals.get(r.event_id.toLowerCase()) ?? []).find(
      (a) => a.bind['orderId'] === orderId && a.bind['orderLineId'] === lineId,
    );
    out.push({
      employeeId,
      day: r.day,
      occurredAt: r.occurred_at,
      registerId: r.cash_register_id,
      orderId,
      orderLabel: labels.get(orderId) ?? null,
      eventId: r.event_id,
      lineDescription: description,
      quantityRemoved,
      amountBeforeMinor: before.toString(10),
      amountAfterMinor: after === null ? null : after.toString(10),
      addedBy: add?.employeeId ?? '',
      foreign,
      approvingManager: link?.employeeId ?? null,
    });
  }
  return out;
}
