/**
 * Item 4's interim open-orders read (U-D6; D-652, D-723). Read-only: one or two SELECTs, nothing written, no
 * startup sweep, no `system` employee. Usable on a `Db` or inside a transaction handle (it only calls `query`).
 * U-T2 (item 6): the body below is now the REAL projection — `src/checkout/open-orders.ts`'s
 * `listOpenOrders` (promoted from S-T1's prototype), which this function delegates to. The interim's
 * single-order SQL semantics are replaced by the full open-orders read; `OpenOrdersRead` is a superset
 * of `OpenOrdersView`, so item 7's readers are untouched (D-652 shape kept).
 *
 * Rule (D-652): the register's most recent `sale.started` is open iff it has at least one `sale.line_added`, no
 * `sale.discontinued` for its `orderId` and no `journal_transaction.id = saleEventId`. At most one order is ever
 * reported (`active: true`, `legs: []`, `takenLegsMinor` 0n: item 4 has no part-payments).
 *
 * ORDERING KEY: the `sale.started` row's own `event_id` (UUID v7), NOT the payload's `saleEventId` (minted at order
 * creation, so it can predate the started row) and never `occurred_at` (D-788). CAVEAT: `event_id` is time order only
 * within one process. Across processes a clock step-back could mis-order the "latest" `sale.started`; that matters
 * only once a stored till DB exists (a new S-1, D-640) — revisit then.
 *
 * TWO RESIDUALS, asserted in tests, not hidden (D-652):
 *  (i)  After a service restart over the same DB an orphan order (started, with lines, never cleared) is still
 *       reported until the next order's first line writes a newer `sale.started`. No sweep exists, by decision.
 *  (ii) `openValueMinor` is the sum of line amounts AS ADDED (incl. option lines). D-406 journals neither
 *       `removeLine` nor `updateLine`, so after any edit it can drift either way (a removal over-states it; a
 *       quantity 1->3 still reports one unit). An order whose lines were all removed stays reported until cleared.
 *       Nothing shows the figure under V1: `err.openOrder` carries no amount and the V1 payload is zero.
 *
 * ATOMICITY: on a plain `Db` the two queries are not one snapshot. Intended callers read inside U-D7b's locked
 * transaction / the serial runner (a `Db` transaction handle works).
 */
import { listOpenOrders as realListOpenOrders, OpenOrdersRebuildError } from '../checkout/open-orders';
import type { Db } from '../db/port';
import type { OpenOrdersView, RegisterQuery } from './types';

/** From the S-R4 spike (`tests/reports/spike-r4-open-orders.test.ts` @ 4501b5e), verbatim. */
/** Only run when no order is open: the register's latest started order id, open or not. */
const LATEST_STARTED_SQL = `
SELECT payload->>'orderId' AS order_id FROM journal_event
 WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'sale.started'
 ORDER BY event_id DESC LIMIT 1`;

interface OpenRow { order_id: string; sale_event_id: string; line_count: bigint | number; open_value: bigint | number | string }

export const OPEN_ORDER_SQL = `
WITH latest AS (
  SELECT payload->>'orderId' AS order_id, payload->>'saleEventId' AS sale_event_id
    FROM journal_event
   WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'sale.started'
   ORDER BY event_id DESC LIMIT 1)
SELECT l.order_id, l.sale_event_id,
       (SELECT count(*) FROM journal_event a WHERE a.company_id = $1 AND a.event_type = 'sale.line_added'
           AND a.payload->>'orderId' = l.order_id) AS line_count,
       (SELECT COALESCE(SUM((a.payload->>'lineAmntInMinor')::bigint
                          + (SELECT COALESCE(SUM((o->>'lineAmntInMinor')::bigint), 0)
                               FROM jsonb_array_elements(a.payload->'options') o)), 0)
          FROM journal_event a WHERE a.company_id = $1 AND a.event_type = 'sale.line_added'
           AND a.payload->>'orderId' = l.order_id) AS open_value
  FROM latest l
 WHERE EXISTS (SELECT 1 FROM journal_event a WHERE a.company_id = $1 AND a.event_type = 'sale.line_added'
                  AND a.payload->>'orderId' = l.order_id)
   AND NOT EXISTS (SELECT 1 FROM journal_event d WHERE d.company_id = $1 AND d.event_type = 'sale.discontinued'
                  AND d.payload->>'orderId' = l.order_id)
   AND NOT EXISTS (SELECT 1 FROM journal_transaction t WHERE t.id = l.sale_event_id::uuid)`;

export async function listOpenOrders(db: Db, q: RegisterQuery): Promise<OpenOrdersView> {
  // U-T2: delegate to the real projection (src/checkout/open-orders.ts). OpenOrdersRead ⊇ OpenOrdersView.
  try {
    return await realListOpenOrders(db, { companyId: q.companyId, cashRegisterId: q.cashRegisterId });
  } catch (e) {
    // Until U-T3a flips the checkout writer to v2, the till still journals v1 `sale.line_added` rows and
    // the strict projection refuses them (V1_LINE_ON_OPEN_ORDER, D-641). In that v1 world at most one order
    // is ever open (item 4's single-order service), so the legacy single-order SQL below is exact. From U-T3a
    // on this fallback is dead code and is removed with it (note for the integrator).
    if (e instanceof OpenOrdersRebuildError && e.code === 'V1_LINE_ON_OPEN_ORDER') return legacyV1(db, q);
    throw e;
  }
}

/** The pre-U-T2 body, kept ONLY for the v1-writer fallback above (removed with U-T3a). */
async function legacyV1(db: Db, q: RegisterQuery): Promise<OpenOrdersView> {
  const params = [q.companyId, q.cashRegisterId];
  const rows = await db.query<OpenRow>(OPEN_ORDER_SQL, params);
  const open = rows[0];
  if (open) {
    return {
      count: 1,
      openValueMinor: BigInt(open.open_value),
      takenLegsMinor: 0n,
      latestStartedOrderId: open.order_id,
      orders: [{ orderId: open.order_id, active: true, legs: [] }],
    };
  }
  const latest = await db.query<{ order_id: string }>(LATEST_STARTED_SQL, params);
  return { count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: latest[0]?.order_id ?? null, orders: [] };
}
