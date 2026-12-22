/**
 * Item 8 U-K2 — the kitchen ticket feed's types (PLAN `.planning/kitchen-cut-line/PLAN.md` U-K2;
 * SPEC AC-K.1…K.4, AC-K.8). The feed is a pure read: tickets = `rebuildOpenOrders(ctx)` minus the
 * done set (RESEARCH §1, D-1332). No new stateful model.
 */
import type { EventId } from '../contract/types';
import type { Db } from '../db/port';
import type { TillContext } from '../checkout/service';
import type { SerialRunner } from '../drawer/types';
import type { OperatorContext, OperatorSessionRegistry } from '../staff';

/**
 * One unsettled open-order line as the KDS card sees it. `options` are the modifier DESCRIPTIONS
 * (display strings), never ids or amounts — a kitchen card shows "Havre", not a price.
 */
export interface KitchenTicket {
  readonly orderId: string;
  readonly orderLineId: string;
  readonly label: string | null;          // the order's park label (null until the first park, D-675)
  readonly artId: string;
  readonly description: string;
  readonly quantity: number;
  readonly options: readonly string[];    // option descriptions
  readonly addedBy: string;               // journal_event.employee_id of the line's sale.line_added
  readonly addedSeq: number;              // orderSeq of the line's sale.line_added
  readonly addedAt: Date;                 // occurred_at of the line's sale.line_added; for display, never for ordering (D-641)
  readonly registerId: string;            // always the service's own register (the read is register-scoped)
}

export type KitchenErrorCode =
  | 'UNKNOWN_ORDER'   // no open order with this id on this register (a foreign register's id lands here too, RESEARCH §1)
  | 'LINE_SETTLED'    // the line is not in the open set: settled (F16, incl. a finalised order or a paid part), removed, or never existed
  | 'NOT_SIGNED_IN'   // the operator context is ended, idle, foreign (company/register) or a look-alike (U-A7a pattern)
  | 'ALREADY_DONE';   // a kitchen.ticket_done for this line is already journalled

/** A refusal of the CALL. Messages name codes and ids only (AC-K.8). */
export class KitchenError extends Error {
  constructor(readonly code: KitchenErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'KitchenError';
  }
}

export interface KitchenDeps {
  readonly db: Db;
  readonly clock: () => Date;             // occurredAt of the kitchen.ticket_done event
  readonly ctx: TillContext;              // the till this service reads and writes for
  readonly sessions: OperatorSessionRegistry; // the registry operators sign in on; attribution comes from it only
  readonly newId?: () => string;          // default uuidv7
  /** The register's shared runner (D-699), as the checkout and drawer services take it. Absent: a chain of its own. */
  readonly serial?: SerialRunner;
}

export interface KitchenService {
  /** Boot-loads the done set from journal_event; call it before the first `tickets()`. Rebuild-identical by construction (RESEARCH §1 (4)). */
  ready(): Promise<void>;
  /**
   * The feed: open orders (newest-started first, the rebuild's order) whose unsettled lines are not
   * done, lines within an order newest-added first (RESEARCH §1 (2) — addedSeq is per-order).
   */
  tickets(): Promise<readonly KitchenTicket[]>;
  /**
   * Appends one `kitchen.ticket_done` v1 event in its own transaction and updates the in-memory done
   * set after commit. Every refusal throws BEFORE any append — zero journal rows (AC-K.8).
   */
  markDone(orderId: string, orderLineId: string, operator: OperatorContext): Promise<{ readonly eventId: EventId }>;
}
