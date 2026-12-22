/**
 * Item 8 U-K2 — the kitchen service core, no routes (PLAN `.planning/kitchen-cut-line/PLAN.md` U-K2).
 * AC-K.2, AC-K.3 (feed half), AC-K.4 (service half), AC-K.8.
 *
 * The feed is a pure read: `rebuildOpenOrders` on the service's own register (register-scoped by
 * construction, so a foreign register's order id is just an unknown order → UNKNOWN_ORDER) minus the
 * per-line done set. The done set is loaded once at `ready()` and kept in memory, updated only after
 * a committed append — rebuild-identical by construction (RESEARCH §1 (4), D-1332).
 *
 * `markDone` validates against the CURRENT open set (a fresh rebuild, so a line settled or removed
 * since boot is refused), then appends in its own transaction (`journal()` pattern,
 * src/checkout/service.ts) and updates the done set after commit. Refusals throw before any append.
 */
import { asEventId } from '../contract/types';
import type { Db } from '../db/port';
import { uuidv7 } from '../checkout/ids';
import { assertKitchenTicketDoneV1, KITCHEN_EVENT_TYPE, PREFINAL_EVENT_SCHEMA_VERSION } from '../checkout/events';
import { rebuildOpenOrders } from '../checkout/open-orders';
import type { OpenOrder } from '../checkout/orders';
import { append } from '../journal/repository';
import type { KitchenDeps, KitchenService, KitchenTicket } from './types';
import { KitchenError } from './types';

export function createKitchenService(deps: KitchenDeps): KitchenService {
  const { db, clock, ctx } = deps;
  const newId = deps.newId ?? (() => uuidv7());
  const query = { companyId: ctx.companyId, cashRegisterId: ctx.cashRegisterId } as const;
  /** orderLineId (lowercased) → done. In-memory mirror of the journal's kitchen.ticket_done rows. */
  const done = new Set<string>();

  const openOrders = (): Promise<readonly OpenOrder[]> => rebuildOpenOrders(db as Db, query);

  async function ready(): Promise<void> {
    const rows = await db.query<{ line_id: string }>(
      `SELECT payload->>'orderLineId' AS line_id FROM journal_event
        WHERE company_id = $1 AND cash_register_id = $2 AND event_type = $3`,
      [ctx.companyId, ctx.cashRegisterId, KITCHEN_EVENT_TYPE.ticketDone],
    );
    done.clear();
    for (const row of rows) done.add(row.line_id.toLowerCase());
  }

  async function tickets(): Promise<readonly KitchenTicket[]> {
    const orders = await openOrders();
    const out: KitchenTicket[] = [];
    // Orders in the rebuild's order (newest-started first, UUID v7, D-788); lines within an order by
    // addedSeq DESC (addedSeq is per-order, RESEARCH §1 (2)) — never by occurred_at (D-641).
    for (const order of orders) {
      const lines = order.lines
        .filter((l) => !done.has(l.orderLineId.toLowerCase()))
        .sort((a, b) => b.addedSeq - a.addedSeq);
      for (const line of lines) {
        out.push({
          orderId: order.orderId,
          orderLineId: line.orderLineId,
          label: order.label,
          artId: line.artId,
          description: line.description,
          quantity: line.quantity,
          options: line.options.map((o) => o.description),
          addedBy: line.addedBy,
          addedSeq: line.addedSeq,
          registerId: ctx.cashRegisterId,
        });
      }
    }
    return out;
  }

  async function markDone(orderId: string, orderLineId: string, operator: { readonly employeeId: string }): Promise<{ readonly eventId: ReturnType<typeof asEventId> }> {
    const orders = await openOrders();
    const order = orders.find((o) => o.orderId.toLowerCase() === orderId.toLowerCase());
    if (order === undefined) {
      throw new KitchenError('UNKNOWN_ORDER', `no open order ${orderId} on register ${ctx.cashRegisterId}`);
    }
    const line = order.lines.find((l) => l.orderLineId.toLowerCase() === orderLineId.toLowerCase());
    if (line === undefined) {
      // Settled (F16), removed or never existed: the line is not in the open set (AC-K.3).
      throw new KitchenError('LINE_SETTLED', `order ${orderId}: line ${orderLineId} is not open`);
    }
    if (done.has(line.orderLineId.toLowerCase())) {
      throw new KitchenError('ALREADY_DONE', `order ${orderId}: line ${orderLineId} is already done`);
    }
    // The frozen v1 payload — assert before append, so a malformed one never reaches the journal.
    const payload = assertKitchenTicketDoneV1({
      orderId: order.orderId,
      orderLineId: line.orderLineId,
      orderSeq: line.addedSeq,
    });
    const eventId = asEventId(newId());
    await db.transaction((tx: Db) => append(tx, {
      eventId,
      companyId: ctx.companyId,
      locationId: ctx.locationId,
      cashRegisterId: ctx.cashRegisterId,
      employeeId: operator.employeeId,
      eventType: KITCHEN_EVENT_TYPE.ticketDone,
      occurredAt: clock(),
      payload,
      schemaVersion: PREFINAL_EVENT_SCHEMA_VERSION,
      saftEventType: KITCHEN_EVENT_TYPE.ticketDone,
      saftPredefinedBasicId: null,
    }));
    done.add(line.orderLineId.toLowerCase());   // only after the commit
    return { eventId };
  }

  return { ready, tickets, markDone };
}
