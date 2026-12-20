/**
 * The KR instrument's named query — the RE-RING SIGNATURE (SPEC §2, AC-23, D-638, D-644). Item 6 U-T6.
 *
 * Per register and business day (Europe/Copenhagen): the `sale.discontinued` count E (the denominator),
 * R1 = E's followed within 120 s on the same register by a finalised sale CONTAINED in E, R2 = E's followed
 * later the same day on the same register by a finalised sale with EQUAL per-artId units, plus the ratios.
 *
 * Containment is per `artId` on summed units; option lines count by their own `artId` with the parent's
 * quantity (D-160, D-157), on both sides alike. A re-ring that changes a modifier escapes the rule — that
 * false negative is accepted (SPEC §2).
 *
 * Read-only. Nothing sends or writes this anywhere (D-608: sending is S-3). The journal is the instrument
 * (D-409); this query is the named, versioned artefact.
 */
import type { Db } from '../../db/port';

export const QUERY_VERSION = '1';

export interface ReRingSignatureRow {
  readonly cashRegisterId: string;
  readonly day: string;                  // YYYY-MM-DD, Europe/Copenhagen business day
  readonly discontinued: number;         // the denominator E
  readonly r1: number;
  readonly r2: number;
  readonly r1Ratio: number | null;       // null when the denominator is 0
  readonly r2Ratio: number | null;
}

export interface ReRingQuery { readonly companyId: string; readonly fromDay: string; readonly toDay: string }

interface EvRow {
  readonly event_id: string;
  readonly cash_register_id: string | null;
  readonly occurred_at: Date;
  readonly order_id: string;
  readonly event_type: string;
  readonly payload: Record<string, unknown>;
}

/** Summed units per artId of an order's lines as reconstructed from its line events (v1 or v2 payload). */
function unitsPerArtId(events: readonly EvRow[]): Map<string, number> {
  const ops = events
    .filter((e) => e.event_type !== 'sale.started')
    .sort((a, b) => (Number(a.payload['orderSeq'] ?? 0)) - (Number(b.payload['orderSeq'] ?? 0)));
  const lines = new Map<string, { artId: string; qnt: number; options: { artId: string }[] }>();
  for (const e of ops) {
    const p = e.payload;
    if (e.event_type === 'sale.line_added') {
      const options = (p['options'] as { artId?: string }[] | undefined) ?? [];
      lines.set(String(p['orderLineId']), { artId: String(p['artId']), qnt: Number.parseFloat(String(p['qnt'])), options: options.map((o) => ({ artId: String(o.artId) })) });
    } else if (e.event_type === 'sale.line_changed') {
      const line = p['line'] as Record<string, unknown>;
      const prev = lines.get(String(line['orderLineId']));
      if (prev !== undefined) {
        const options = (line['options'] as { artId?: string }[] | undefined) ?? [];
        lines.set(String(line['orderLineId']), { artId: String(line['artId']), qnt: Number.parseFloat(String(line['qnt'])), options: options.map((o) => ({ artId: String(o.artId) })) });
      }
    } else if (e.event_type === 'sale.line_removed') {
      lines.delete(String(p['orderLineId']));
    }
  }
  const out = new Map<string, number>();
  for (const l of lines.values()) {
    out.set(l.artId, (out.get(l.artId) ?? 0) + l.qnt);
    for (const o of l.options) out.set(o.artId, (out.get(o.artId) ?? 0) + l.qnt);   // option units ride the parent's quantity
  }
  return out;
}

const contained = (sale: Map<string, number>, e: Map<string, number>): boolean =>
  [...sale.keys()].every((artId) => (sale.get(artId) ?? 0) <= (e.get(artId) ?? 0));

const equalUnits = (sale: Map<string, number>, e: Map<string, number>): boolean => {
  const artIds = new Set([...sale.keys(), ...e.keys()]);
  return [...artIds].every((artId) => (sale.get(artId) ?? 0) === (e.get(artId) ?? 0));
};

const DAY_SQL = `(occurred_at AT TIME ZONE 'Europe/Copenhagen')::date`;

export async function reRingSignature(db: Db, q: ReRingQuery): Promise<readonly ReRingSignatureRow[]> {
  // the denominators: sale.discontinued events E in the day range
  const es = await db.query<EvRow & { day: string }>(
    `SELECT event_id::text AS event_id, cash_register_id, occurred_at, payload->>'orderId' AS order_id, payload::jsonb AS payload,
            event_type, ${DAY_SQL}::text AS day
       FROM journal_event
      WHERE company_id = $1 AND event_type = 'sale.discontinued'
        AND cash_register_id IS NOT NULL AND ${DAY_SQL} BETWEEN $2::date AND $3::date
      ORDER BY event_id`,
    [q.companyId, q.fromDay, q.toDay],
  );
  // finalised sales S in the day range, with their lines. The day's events are picked first (MATERIALIZED), so the
  // joins touch that day's sales only, also without table statistics (PGlite never collects them)
  const sales = await db.query<{ id: string; register: string; at: Date; art_id: string | null; qnt: string }>(
    `WITH day_sales AS MATERIALIZED (
       SELECT event_id, occurred_at FROM journal_event
        WHERE company_id = $1 AND event_type = 'sale.finalised' AND ${DAY_SQL} BETWEEN $2::date AND $3::date
     )
     SELECT t.id::text AS id, t.cash_register_id::text AS register, e.occurred_at AS at, l.art_id, l.qnt::text AS qnt
       FROM day_sales e
       JOIN journal_transaction t ON t.event_id = e.event_id AND t.company_id = $1
       JOIN transaction_line l ON l.transaction_id = t.id`,
    [q.companyId, q.fromDay, q.toDay],
  );
  const saleUnits = new Map<string, { register: string; at: Date; units: Map<string, number> }>();
  for (const s of sales) {
    let entry = saleUnits.get(s.id);
    if (entry === undefined) {
      entry = { register: s.register, at: s.at, units: new Map() };
      saleUnits.set(s.id, entry);
    }
    if (s.art_id !== null) entry.units.set(s.art_id, (entry.units.get(s.art_id) ?? 0) + Number.parseFloat(s.qnt));
  }

  // every E's line events in one read: no index serves a lookup by order id, so one read per E is a scan per E
  const lineEvents = es.length === 0 ? [] : await db.query<EvRow>(
    `SELECT event_id::text AS event_id, cash_register_id, occurred_at, payload->>'orderId' AS order_id, payload::jsonb AS payload,
            event_type
       FROM journal_event
      WHERE company_id = $1 AND payload->>'orderId' = ANY($2::text[])
        AND event_type IN ('sale.line_added','sale.line_changed','sale.line_removed')
      ORDER BY event_id`,
    [q.companyId, [...new Set(es.map((e) => e.order_id))]],
  );
  const linesOf = new Map<string, EvRow[]>();
  for (const row of lineEvents) linesOf.set(row.order_id, [...(linesOf.get(row.order_id) ?? []), row]);

  // per register+day buckets
  const buckets = new Map<string, { cashRegisterId: string; day: string; e: { at: Date; register: string; units: Map<string, number> }[] }>();
  for (const e of es) {
    const units = unitsPerArtId(linesOf.get(e.order_id) ?? []);
    const day = e.day;
    const key = `${e.cash_register_id}|${day}`;
    const bucket = buckets.get(key) ?? { cashRegisterId: e.cash_register_id!, day, e: [] };
    bucket.e.push({ at: e.occurred_at, register: e.cash_register_id!, units });
    buckets.set(key, bucket);
  }

  const rows: ReRingSignatureRow[] = [];
  for (const b of [...buckets.values()].sort((a, b2) => a.day.localeCompare(b2.day) || a.cashRegisterId.localeCompare(b2.cashRegisterId))) {
    let r1 = 0;
    let r2 = 0;
    for (const e of b.e) {
      const hits = [...saleUnits.values()].filter((s) => s.register === e.register && s.at >= e.at);
      if (hits.some((s) => s.at.getTime() - e.at.getTime() <= 120_000 && contained(s.units, e.units))) r1 += 1;
      if (hits.some((s) => equalUnits(s.units, e.units))) r2 += 1;
    }
    const d = b.e.length;
    rows.push({
      cashRegisterId: b.cashRegisterId,
      day: b.day,
      discontinued: d,
      r1,
      r2,
      r1Ratio: d === 0 ? null : r1 / d,
      r2Ratio: d === 0 ? null : r2 / d,
    });
  }
  return rows;
}
