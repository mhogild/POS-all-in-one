/**
 * The open-orders projection — item 6, U-T2 (PLAN §6). Promoted from S-T1's prototype
 * (`tests/checkout/spike-support/rebuild-prototype.ts`, kept as a regression spike). Rules: apply per
 * order by `orderSeq`, never by `occurred_at` (D-641); a gap or duplicate `orderSeq` raises
 * `OpenOrdersRebuildError`; a v1 `sale.line_added` on an open order raises `V1_LINE_ON_OPEN_ORDER`;
 * settled iff `journal_transaction.id = saleEventId` (F16); reads `journal_event`,
 * `journal_transaction`, `transaction_payment` and `employee` only, never the catalogue; read-only.
 *
 * Item 7 consumes `listOpenOrders` through the `src/drawer/open-orders-interim.ts` re-export (D-652).
 */
import type { EventId } from '../contract/types';
import type { Db } from '../db/port';
import {
  assertSaleLineAddedV2,
  assertSaleLineChangedV1,
  assertSaleLineRemovedV1,
  assertSaleParkedV1,
  assertSalePartDeclaredV1,
  assertSaleResumedV1,
  assertSaleStartedV1,
  assertSaleTenderTakenV1,
  OPEN_ORDER_EVENT_TYPE,
  PREFINAL_EVENT_TYPE,
} from './events';
import type {
  DeclaredPart,
  LegPaymentLink,
  OpenLine,
  OpenOrder,
  OpenOrdersRead,
  OpenOrderSummary,
  PaidPart,
  RegisterQuery,
  TakenLeg,
} from './orders';
import type { OrderLine, SnapshotOption } from './types';

const PREFINAL_TYPES = [
  PREFINAL_EVENT_TYPE.started,
  PREFINAL_EVENT_TYPE.lineAdded,
  PREFINAL_EVENT_TYPE.discontinued,
  ...Object.values(OPEN_ORDER_EVENT_TYPE),
] as const;

/**
 * The events of the register's unfinished orders only (U-T7b): a till has a handful of open orders among a
 * year's hundred thousand, so the database picks them before any row is read into memory. One statement, so
 * the picked orders and their events come from one snapshot.
 *
 * It must stay fast with no table statistics: PGlite, the till's database, never collects them, so the planner
 * expects one row everywhere. `EXCEPT` compares the started and the discontinued orders in one pass whatever
 * the planner expects; as `NOT EXISTS` it read every discontinued order again for each started one.
 *
 * A `sale.started` with no order id matches nothing, so it is read as well: the payload check below then stops
 * the read, instead of a Z silently missing an order.
 */
const OPEN_ORDER_EVENTS_SQL = `
  WITH unfinished AS MATERIALIZED (
    SELECT s.payload->>'orderId' AS order_id
      FROM journal_event s
     WHERE s.company_id = $1 AND s.cash_register_id = $2 AND s.event_type = '${PREFINAL_EVENT_TYPE.started}'
       AND NOT EXISTS (SELECT 1 FROM journal_transaction t
                        WHERE t.company_id = $1 AND t.id = (s.payload->>'saleEventId')::uuid)
    EXCEPT
    SELECT d.payload->>'orderId'
      FROM journal_event d
     WHERE d.company_id = $1 AND d.cash_register_id = $2 AND d.event_type = '${PREFINAL_EVENT_TYPE.discontinued}'
  )
  SELECT e.event_id::text AS event_id, e.employee_id, e.event_type, e.occurred_at, e.payload::jsonb AS payload
    FROM journal_event e
   WHERE e.company_id = $1 AND e.cash_register_id = $2
     AND e.event_type IN (${PREFINAL_TYPES.map((t) => `'${t}'`).join(', ')})
     AND (e.payload->>'orderId' = ANY(ARRAY(SELECT order_id FROM unfinished))
          OR (e.event_type = '${PREFINAL_EVENT_TYPE.started}' AND e.payload->>'orderId' IS NULL))
   ORDER BY e.event_id`;

interface EventRow {
  readonly event_id: string;
  readonly employee_id: string | null;
  readonly event_type: string;
  readonly occurred_at: Date;
  readonly payload: Record<string, unknown>;
}

const qntToNumber = (qnt: string): number => Number.parseFloat(qnt);

function toOpenLine(payload: ReturnType<typeof assertSaleLineAddedV2>, employeeId: string, orderSeq: number): OpenLine {
  return {
    orderLineId: payload.orderLineId,
    productId: payload.productId,
    variantId: payload.variantId,
    artId: payload.artId,
    artGroupId: payload.artGroupId,
    description: payload.description,
    unitPriceInclMinor: BigInt(payload.unitPriceInclMinor),
    taxRule: payload.taxRule,
    options: payload.options.map((o): SnapshotOption => ({
      optionId: o.optionId,
      groupId: o.groupId,
      artId: o.artId,
      description: o.description,
      deltaInclMinor: BigInt(o.deltaInclMinor),
    })),
    quantity: qntToNumber(payload.qnt),
    addedBy: employeeId,
    addedSeq: orderSeq,
    declaredQuantity: 0,
  };
}

/** The line's inclusive amount as journalled: main line + option lines (the interim SQL's sum). */
const lineAmntInOf = (line: OpenLine, payloads: ReadonlyMap<string, Record<string, unknown>>): bigint => {
  const p = payloads.get(line.orderLineId);
  const main = BigInt(String(p?.['lineAmntInMinor'] ?? '0'));
  const options = (p?.['options'] as { lineAmntInMinor: string }[] | undefined) ?? [];
  return main + options.reduce((s, o) => s + BigInt(o.lineAmntInMinor), 0n);
};

export async function rebuildOpenOrders(db: Db, q: RegisterQuery): Promise<readonly OpenOrder[]> {
  const rows = await db.query<EventRow>(OPEN_ORDER_EVENTS_SQL, [q.companyId, q.cashRegisterId]);
  // Read after the events, so a sale that settled in between counts as settled. Only the sales these orders
  // name: the order's own (`sale.started`) and its parts' (`sale.part_declared`).
  const saleIds = [...new Set(rows
    .filter((r) => r.event_type === PREFINAL_EVENT_TYPE.started || r.event_type === OPEN_ORDER_EVENT_TYPE.partDeclared)
    .map((r) => String(r.payload['saleEventId'])))];
  const transactions = saleIds.length === 0 ? [] : await db.query<{ id: string; nr: string }>(
    'SELECT id::text AS id, nr FROM journal_transaction WHERE company_id = $1 AND id = ANY($2::uuid[])',
    [q.companyId, saleIds],
  );
  const settled = new Map(transactions.map((t) => [t.id.toLowerCase(), t]));

  // group by orderId; the sale.started row defines the order's saleEventId
  const byOrder = new Map<string, EventRow[]>();
  const startedOf = new Map<string, EventRow>();
  for (const row of rows) {
    const orderId = String(row.payload['orderId'] ?? '');
    if (row.event_type === PREFINAL_EVENT_TYPE.started) {
      startedOf.set(orderId, row);
    }
    const list = byOrder.get(orderId) ?? [];
    list.push(row);
    byOrder.set(orderId, list);
  }

  const orders: OpenOrder[] = [];
  // orders ordered by the sale.started row's own event_id (UUID v7), like the interim (D-788)
  const startedRows = [...startedOf.entries()].sort((a, b) => (a[1].event_id < b[1].event_id ? 1 : -1));
  for (const [orderId, startedRow] of startedRows) {
    const saleEventId = assertSaleStartedV1(startedRow.payload).saleEventId.toLowerCase();
    if (settled.has(saleEventId)) continue;                       // finalised whole: absent (F16)
    const events = byOrder.get(orderId) ?? [];
    if (events.some((e) => e.event_type === PREFINAL_EVENT_TYPE.discontinued)) continue; // discontinued: absent

    // D-641: apply by orderSeq, never by occurred_at. seq 0 = sale.started. A row without orderSeq is
    // not seq-validated here — the lineAdded case raises V1_LINE_ON_OPEN_ORDER for it below.
    const ops = events
      .filter((e) => e.event_type !== PREFINAL_EVENT_TYPE.started)
      .map((e) => ({ row: e, seq: 'orderSeq' in e.payload ? Number(e.payload['orderSeq']) : Number.NaN }));
    const seqs = ops.map((o) => o.seq).filter((s) => Number.isInteger(s)).sort((a, b) => a - b);
    for (let i = 0; i < seqs.length; i++) {
      if (seqs[i]! < 1) throw new OpenOrdersRebuildError('SEQ_GAP', `order ${orderId}: orderSeq ${String(seqs[i])} is not a positive integer`);
      if (i > 0 && seqs[i] === seqs[i - 1]) throw new OpenOrdersRebuildError('SEQ_DUPLICATE', `order ${orderId}: orderSeq ${String(seqs[i])} twice`);
      if (seqs[i] !== i + 1) throw new OpenOrdersRebuildError('SEQ_GAP', `order ${orderId}: orderSeq gap at ${String(seqs[i])}`);
    }
    ops.sort((a, b) => (Number.isInteger(a.seq) ? a.seq : Number.POSITIVE_INFINITY) - (Number.isInteger(b.seq) ? b.seq : Number.POSITIVE_INFINITY));

    let label: string | null = null;
    let parked = false;
    let lastParkedSeq: number | null = null;
    const lines = new Map<string, OpenLine>();
    const payloads = new Map<string, Record<string, unknown>>();   // lineId -> latest v2 payload (for amounts)
    const parts = new Map<string, DeclaredPart>();
    const legs: TakenLeg[] = [];

    for (const { row, seq } of ops) {
      const employeeId = row.employee_id ?? '';
      switch (row.event_type) {
        case PREFINAL_EVENT_TYPE.lineAdded: {
          if (!('orderSeq' in row.payload)) {
            throw new OpenOrdersRebuildError('V1_LINE_ON_OPEN_ORDER', `order ${orderId}: a v1 sale.line_added on an open order (seq would be unknown)`);
          }
          const p = assertSaleLineAddedV2(row.payload);
          const line = toOpenLine(p, employeeId, seq);
          lines.set(p.orderLineId, line);
          payloads.set(p.orderLineId, row.payload);
          break;
        }
        case OPEN_ORDER_EVENT_TYPE.lineChanged: {
          const p = assertSaleLineChangedV1(row.payload);
          const prev = lines.get(p.line.orderLineId);
          if (prev === undefined) throw new OpenOrdersRebuildError('ORPHAN_EVENT', `order ${orderId}: line_changed for unknown line ${p.line.orderLineId}`);
          // the v2 snapshot replaces the line's fields; addedBy/addedSeq stay the ORIGINAL add's (D-742)
          lines.set(p.line.orderLineId, {
            ...prev,
            productId: p.line.productId,
            variantId: p.line.variantId,
            artId: p.line.artId,
            artGroupId: p.line.artGroupId,
            description: p.line.description,
            unitPriceInclMinor: BigInt(p.line.unitPriceInclMinor),
            taxRule: p.line.taxRule,
            options: p.line.options.map((o): SnapshotOption => ({
              optionId: o.optionId, groupId: o.groupId, artId: o.artId, description: o.description, deltaInclMinor: BigInt(o.deltaInclMinor),
            })),
            quantity: qntToNumber(p.line.qnt),
          });
          payloads.set(p.line.orderLineId, { lineAmntInMinor: p.line.lineAmntInMinor, lineAmntExMinor: p.line.lineAmntExMinor, options: p.line.options });
          break;
        }
        case OPEN_ORDER_EVENT_TYPE.lineRemoved: {
          const p = assertSaleLineRemovedV1(row.payload);
          if (!lines.delete(p.orderLineId)) throw new OpenOrdersRebuildError('ORPHAN_EVENT', `order ${orderId}: line_removed for unknown line ${p.orderLineId}`);
          payloads.delete(p.orderLineId);
          break;
        }
        case OPEN_ORDER_EVENT_TYPE.parked: {
          const p = assertSaleParkedV1(row.payload);
          label = p.label; parked = true; lastParkedSeq = seq;
          break;
        }
        case OPEN_ORDER_EVENT_TYPE.resumed: {
          assertSaleResumedV1(row.payload);
          parked = false;
          break;
        }
        case OPEN_ORDER_EVENT_TYPE.partDeclared: {
          const p = assertSalePartDeclaredV1(row.payload);
          const partLines = p.lines.map((l) => ({ orderLineId: l.orderLineId, quantity: qntToNumber(l.qnt) }));
          const dueInclMinor = partLines.reduce((s, l) => {
            const line = lines.get(l.orderLineId);
            if (line === undefined) throw new OpenOrdersRebuildError('ORPHAN_EVENT', `order ${orderId}: part ${p.partKey} declares unknown line ${l.orderLineId}`);
            return s + lineAmntInOf(line, payloads) / BigInt(line.quantity || 1) * BigInt(l.quantity);
          }, 0n);
          for (const l of partLines) {
            const line = lines.get(l.orderLineId)!;
            lines.set(l.orderLineId, { ...line, declaredQuantity: line.declaredQuantity + l.quantity });
          }
          parts.set(p.partKey, { partKey: p.partKey, saleEventId: p.saleEventId as EventId, lines: partLines, legs: [], dueInclMinor });
          break;
        }
        case OPEN_ORDER_EVENT_TYPE.tenderTaken: {
          const p = assertSaleTenderTakenV1(row.payload);
          const leg: TakenLeg = {
            legEventId: row.event_id as EventId,
            legId: p.legId,
            saleEventId: p.saleEventId as EventId,
            paymentType: p.paymentType,
            amountMinor: BigInt(p.amountMinor),
            takenBy: employeeId,
            orderSeq: seq,
          };
          if (p.saleEventId.toLowerCase() === saleEventId) {
            legs.push(leg);
          } else {
            const part = [...parts.values()].find((pt) => String(pt.saleEventId).toLowerCase() === p.saleEventId.toLowerCase());
            if (part === undefined) throw new OpenOrdersRebuildError('ORPHAN_EVENT', `order ${orderId}: tender_taken for unknown sale ${p.saleEventId}`);
            parts.set(part.partKey, { ...part, legs: [...part.legs, leg] });
          }
          break;
        }
        default:
          throw new OpenOrdersRebuildError('ORPHAN_EVENT', `order ${orderId}: unexpected event ${row.event_type}`);
      }
    }

    // paid parts: settled iff journal_transaction.id = part saleEventId (F16); their lines leave the open set
    const paidParts: PaidPart[] = [];
    const openParts: DeclaredPart[] = [];
    for (const part of parts.values()) {
      const tx = settled.get(String(part.saleEventId).toLowerCase());
      if (tx !== undefined) {
        paidParts.push({
          saleEventId: part.saleEventId,
          transactionId: tx.id,
          nr: tx.nr as never,
          lines: part.lines,
          totalInclMinor: part.dueInclMinor,
        });
        for (const l of part.lines) lines.delete(l.orderLineId);
      } else {
        openParts.push(part);
      }
    }

    orders.push({
      orderId,
      saleEventId: saleEventId as EventId,
      startedAt: startedRow.occurred_at,
      label,
      parked,
      lastParkedSeq,
      seq: seqs.length > 0 ? seqs[seqs.length - 1]! : 0,
      lines: [...lines.values()],
      legs,
      parts: openParts,
      paidParts,
    });
  }
  return orders;
}

/** The open value of a set of lines: unit × qty + Σ option deltas × qty. */
const openValueOf = (lines: readonly OrderLine[]): bigint => lines.reduce(
  (s, l) => s + l.unitPriceInclMinor * BigInt(l.quantity) + l.options.reduce((x, op) => x + op.deltaInclMinor * BigInt(l.quantity), 0n),
  0n,
);

/** One order's summary. Shared by the journal read below and the checkout service's in-memory read (U-T3b), so they cannot drift. */
export function summariseOpenOrder(o: OpenOrder, parkedBy: string | null): OpenOrderSummary {
  const legs = [...o.legs, ...o.parts.flatMap((p) => p.legs)];   // settled orders and paid parts are already out (F16)
  return {
    orderId: o.orderId,
    label: o.label,
    parked: o.parked,
    active: !o.parked && o.lines.length > 0,
    lineCount: o.lines.length,
    startedAt: o.startedAt,
    parkedBy,
    openValueMinor: openValueOf(o.lines),
    takenLegsMinor: legs.reduce((s, l) => s + l.amountMinor, 0n),
    legs,
  };
}

/** The register's read from its summaries, newest started first. */
export function openOrdersReadOf(orders: readonly OpenOrderSummary[], latestStartedOrderId: string | null): OpenOrdersRead {
  return {
    count: orders.length,
    openValueMinor: orders.reduce((s, o) => s + o.openValueMinor, 0n),
    takenLegsMinor: orders.reduce((s, o) => s + o.takenLegsMinor, 0n),
    latestStartedOrderId,
    orders,
  };
}

/** The rebuild and its read in one pass: what the checkout service loads at start (U-T3b, A-1). */
export async function loadOpenOrders(
  db: Db, q: RegisterQuery,
): Promise<{ readonly orders: readonly OpenOrder[]; readonly read: OpenOrdersRead }> {
  const orders = await rebuildOpenOrders(db, q);   // newest started first, by the sale.started event_id (D-788)
  const parkedRows = orders.length === 0 ? [] : await db.query<{ order_id: string; employee_id: string | null }>(
    `SELECT payload->>'orderId' AS order_id, employee_id FROM journal_event
      WHERE company_id = $1 AND cash_register_id = $2 AND event_type = '${OPEN_ORDER_EVENT_TYPE.parked}'
        AND payload->>'orderId' = ANY($3::text[])
      ORDER BY event_id DESC`,
    [q.companyId, q.cashRegisterId, orders.map((o) => o.orderId)],
  );
  const lastParkedBy = new Map<string, string | null>();
  for (const r of parkedRows) if (!lastParkedBy.has(r.order_id)) lastParkedBy.set(r.order_id, r.employee_id);
  // item 7 D-652's semantics (pinned by its tests): latest STARTED order id, open or not — not just unfinished
  const latest = await db.query<{ order_id: string }>(
    `SELECT payload->>'orderId' AS order_id FROM journal_event
      WHERE company_id = $1 AND cash_register_id = $2 AND event_type = $3
      ORDER BY event_id DESC LIMIT 1`,
    [q.companyId, q.cashRegisterId, PREFINAL_EVENT_TYPE.started],
  );
  const summaries = orders.map((o) => summariseOpenOrder(o, lastParkedBy.get(o.orderId) ?? null));
  return { orders, read: openOrdersReadOf(summaries, latest[0]?.order_id ?? null) };
}

export async function listOpenOrders(db: Db, q: RegisterQuery): Promise<OpenOrdersRead> {
  return (await loadOpenOrders(db, q)).read;
}

/** D-643 (4): taken legs ordered by orderSeq take nr '1'…'k' of the settled transaction's payments. */
export async function legPaymentLinks(
  db: Db,
  q: { companyId: string; saleEventId: EventId },
): Promise<readonly LegPaymentLink[]> {
  const legs = await db.query<{ event_id: string; order_seq: number; leg_id: string }>(
    `SELECT event_id::text AS event_id, (payload->>'orderSeq')::int AS order_seq, payload->>'legId' AS leg_id
       FROM journal_event
      WHERE company_id = $1 AND event_type = $2 AND payload->>'saleEventId' = $3
      ORDER BY (payload->>'orderSeq')::int`,
    [q.companyId, OPEN_ORDER_EVENT_TYPE.tenderTaken, String(q.saleEventId)],
  );
  const tx = await db.query<{ id: string }>('SELECT id::text AS id FROM journal_transaction WHERE id = $1', [String(q.saleEventId)]);
  if (tx.length === 0) return [];   // not settled: no links (F16)
  const payments = await db.query<{ nr: string }>(
    'SELECT nr FROM transaction_payment WHERE transaction_id = $1 ORDER BY nr::int',
    [String(q.saleEventId)],
  );
  return legs.map((leg, i) => ({
    legEventId: leg.event_id as EventId,
    legId: leg.leg_id,
    transactionId: String(q.saleEventId),
    paymentNr: payments[i]?.nr ?? '',
  }));
}

export class OpenOrdersRebuildError extends Error {
  constructor(
    readonly code: 'V1_LINE_ON_OPEN_ORDER' | 'SEQ_GAP' | 'SEQ_DUPLICATE' | 'ORPHAN_EVENT',
    detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'OpenOrdersRebuildError';
  }
}
