/**
 * Open orders (parked tabs) and payment legs — item 6, build unit U-T0 (the contract stub).
 *
 * Types and constants only, transcribed from `.planning/open-tabs-split-bills/PLAN.md` §4 U-T0's frozen
 * interface. Pure: no `node:`, no DB, so the till's in-browser fake can bundle it (R-9). The service
 * bodies (`open-orders.ts` signatures, `order-session.ts`, `tendering.ts`) land in U-T2/U-T3b/U-T4a;
 * this file is the one both sides compile against (D-712).
 *
 * SPEC §5 AC-20/AC-28/AC-29 (shapes only); RESEARCH D-641…D-643, D-649, D-675…D-678, D-742/D-745, D-716.
 */
import type { ConsecutiveNumber, EventId, MinorUnits } from '../contract/types';
import type { TenderRequest } from './payment';
import type { OrderLine, OrderState, SaleResult } from './types';

/** Default park labels '1'…'20' (D-614); the till config may pass another preset set. */
export const OPEN_ORDER_LABELS_DEFAULT: readonly string[] = Array.from({ length: 20 }, (_, i) => String(i + 1));
export const SPLIT_WAYS_MIN = 2;
export const SPLIT_WAYS_MAX = 6;

/** A leg's payment type: never CASH_ROUNDING — rounding exists only on the closing leg. */
export type LegPaymentType = 'CASH' | 'CARD_MANUAL';

export interface RegisterQuery { readonly companyId: string; readonly cashRegisterId: string }

export interface OpenLine extends OrderLine {
  readonly addedBy: string;        // journal_event.employee_id of its sale.line_added
  readonly addedSeq: number;       // orderSeq of its sale.line_added
  readonly declaredQuantity: number; // Σ over declared, unsettled parts [C]; 0 without parts
}

/**
 * "Your own line" (D-742, watermark rule completed by D-745). The service keeps, per order and in memory
 * only, `sessionSeqWatermark`:
 *   - an order STARTED in the current operator session gets watermark 0, so its lines from orderSeq 1
 *     count as in-session;
 *   - on a sign-in or a switch on this register, EVERY order held in memory sets its watermark to its
 *     current `seq`;
 *   - after an A-1 rebuild every rebuilt order has watermark null until the next sign-in/switch sets it,
 *     so pre-rebuild lines stay foreign.
 * A line is in-session iff addedBy === operator.employeeId && addedSeq > sessionSeqWatermark. It is never
 * compared by occurred_at (D-641).
 */
export function isOwnLine(
  line: OpenLine,
  order: OpenOrder,
  operatorEmployeeId: string,
  sessionSeqWatermark: number | null,
): boolean {
  return line.addedBy === operatorEmployeeId
    && sessionSeqWatermark !== null
    && line.addedSeq > sessionSeqWatermark
    && (order.lastParkedSeq === null || line.addedSeq > order.lastParkedSeq);
}

/** D-716 trigger: did the edit lower the line's value? `after === null` is a removal. */
export function lowersLineValue(before: MinorUnits, after: MinorUnits | null): boolean {
  return after === null || after < before;
}

export interface TakenLeg {
  readonly legEventId: EventId;   // the sale.tender_taken event id (item 7: carried/held legs)
  readonly legId: string;         // client-minted UUID v7, the idempotency key (D-643)
  readonly saleEventId: EventId;  // the order's or a declared part's sale id
  readonly paymentType: LegPaymentType;
  readonly amountMinor: MinorUnits;
  readonly takenBy: string;       // employee_id
  readonly orderSeq: number;
}

export interface DeclaredPart {   // [C]
  readonly partKey: string;       // client-minted UUID v7 (D-676)
  readonly saleEventId: EventId;  // server-minted UUID v7 = eventId = transId (D-412, D-642)
  readonly lines: readonly { readonly orderLineId: string; readonly quantity: number }[];
  readonly legs: readonly TakenLeg[];
  readonly dueInclMinor: MinorUnits; // Σ the part's line amounts (per-unit split, AC-10)
}

export interface PaidPart {
  readonly saleEventId: EventId;
  readonly transactionId: string;
  readonly nr: ConsecutiveNumber;
  readonly lines: readonly { readonly orderLineId: string; readonly quantity: number }[];
  readonly totalInclMinor: MinorUnits;
}

export interface OpenOrder {
  readonly orderId: string;
  readonly saleEventId: EventId;  // the order's own id, used when it is finalised whole (D-642 (1))
  readonly startedAt: Date;       // the sale.started occurred_at
  readonly label: string | null;  // null until the first park (D-675)
  readonly parked: boolean;
  readonly lastParkedSeq: number | null; // for D-615's candidate predicate
  readonly seq: number;           // the highest orderSeq applied
  readonly lines: readonly OpenLine[];    // lines not on a paid part (quantities net of paid parts)
  readonly legs: readonly TakenLeg[];     // order-level legs (even split / by amount)
  readonly parts: readonly DeclaredPart[];     // [C]
  readonly paidParts: readonly PaidPart[];     // [C]
}

export interface OpenOrderSummary {
  readonly orderId: string;
  readonly label: string | null;
  readonly parked: boolean;
  readonly active: boolean;       // un-parked AND ≥ 1 open line (item 7 D-673's "active order")
  readonly lineCount: number;
  readonly startedAt: Date;       // the sale.started occurred_at
  readonly parkedBy: string | null; // employee_id of the latest sale.parked
  readonly openValueMinor: MinorUnits;   // Σ lineAmntIn of lines not on a paid part
  readonly takenLegsMinor: MinorUnits;   // Σ legs on unsettled sale ids (order + declared parts)
  readonly legs: readonly TakenLeg[];    // every unsettled leg, order-level and part-level
}

/** ITEM 7 CONSUMES THIS SHAPE (D-649, item 7 D-652). */
export interface OpenOrdersRead {
  readonly count: number;
  readonly openValueMinor: MinorUnits;   // = item 7's Z payload openOrders.openValueMinor
  readonly takenLegsMinor: MinorUnits;   // = item 7's Z payload openOrders.takenLegsMinor
  readonly latestStartedOrderId: string | null; // the register's latest started unfinished order (item 7 D-652)
  readonly orders: readonly OpenOrderSummary[]; // ordered by sale.started saleEventId (UUID v7), newest first
}

/** Item 7 H-3: which transaction_payment row a leg became. */
export interface LegPaymentLink {
  readonly legEventId: EventId;
  readonly legId: string;
  readonly transactionId: string;
  readonly paymentNr: string;    // transaction_payment business key (transaction_id, nr)
}

export interface OpenOrderState extends OrderState {
  readonly label: string | null;
  readonly parked: boolean;
  readonly legs: readonly TakenLeg[];
  readonly parts: readonly DeclaredPart[];
  readonly paidParts: readonly PaidPart[];
  readonly remainingMinor: MinorUnits; // order due − Σ order-level legs (whole-order view)
}

export type LegTarget =
  | { readonly kind: 'order' }
  | { readonly kind: 'part'; readonly partKey: string; readonly lines: readonly { readonly orderLineId: string; readonly quantity: number }[] }; // [C]

export interface TakeLegRequest {
  readonly legId: string;         // UUID v7 from the till web; validated server-side
  readonly target: LegTarget;
  readonly amount: { readonly kind: 'remaining' } | { readonly kind: 'amount'; readonly minor: MinorUnits };
  readonly tender: TenderRequest; // item 4's frozen union; no card data (D-404)
}

export type LegOutcome =
  | { readonly status: 'taken'; readonly order: OpenOrderState }                               // non-closing, journalled
  | { readonly status: 'finalised'; readonly order: OpenOrderState; readonly sale: SaleResult } // closing leg; replayed tells a replay apart
  | { readonly status: 'declined'; readonly reasonDa: string; readonly order: OpenOrderState }   // the port declined; nothing written
  | { readonly status: 'approved-not-recorded';                                                // D-744: the port APPROVED, a re-check under the lock failed
      readonly reason: 'LEG_ALREADY_TAKEN' | 'SALE_SETTLED' | 'ORDER_CHANGED' | 'DRAWER_CLOSED';
      readonly paymentType: LegPaymentType;
      readonly amountMinor: MinorUnits;  // the money that was taken and is on no record
      readonly reasonDa: string;         // tells staff exactly what to do: hand the cash back, or cancel the charge on the terminal
      readonly order: OpenOrderState };  // nothing is journalled; no new event type
