/**
 * The checkout contract — item 4 (order entry & checkout), build unit U-K1.
 *
 * FROZEN. Transcribed verbatim from `.planning/checkout/PLAN.md` §3 (U-K1). U-K2…U-K5 build against
 * these types; a unit that needs a change here STOPS and escalates to tech-lead.
 *
 * Pure: types and constants only, so the till's in-browser fake can bundle it (no `node:` imports).
 */
import type { ConsecutiveNumber, EventId, MinorUnits, TransId } from '../contract/types';
import type { TaxRuleV1 } from '../core/tax';

export const QUANTITY_MAX = 99;          // per order line
export const ORDER_LINES_MAX = 60;       // order lines; journal lines Σ (1 + options) are capped by pricing.ts's JOURNAL_LINES_MAX (the till's cap, not a core limit)

export interface AddLineRequest {
  readonly productId: string;
  readonly variantId: string;                 // a sparse tuple has no id -> UNKNOWN_VARIANT (hand-off d)
  readonly optionIds: readonly string[];      // across ALL the product's groups; each group validated (hand-off e)
  readonly quantity: number;                  // integer 1..QUANTITY_MAX
}

export interface LineChange {                 // at least one key; a variant/option change re-snapshots the line
  readonly quantity?: number;
  readonly variantId?: string;
  readonly optionIds?: readonly string[];
}

export interface SnapshotOption {
  readonly optionId: string;
  readonly groupId: string;
  readonly artId: string;
  readonly description: string;               // TillOption.receiptName and NOTHING else (D-381)
  readonly deltaInclMinor: MinorUnits;        // per unit
}

export interface OrderLine {
  readonly orderLineId: string;               // uuid v7; stable across edits; not journalled on the line
  readonly productId: string;
  readonly variantId: string;
  readonly artId: string;
  readonly artGroupId: string;                // snapshotted now; reaches transaction_line in U-K6
  readonly description: string;               // TillVariant.description
  readonly unitPriceInclMinor: MinorUnits;
  readonly taxRule: TaxRuleV1;                // the variant's; every option line reuses it (D-157)
  readonly options: readonly SnapshotOption[];// group link order, then option order (sorted, never indexed)
  readonly quantity: number;
}

export interface OrderTotals { readonly inclMinor: MinorUnits; readonly exMinor: MinorUnits }

export interface SaleResult {
  readonly transactionId: string;
  readonly eventId: EventId;
  readonly transId: TransId;
  readonly nr: ConsecutiveNumber;
  readonly totalInclMinor: MinorUnits;
  readonly cashRoundingMinor: MinorUnits | null;   // the rounding tender, when there is one (D-402)
  readonly changeMinor: MinorUnits | null;         // cash only; display only, NEVER persisted (D-403)
  readonly receiptText: string;
  readonly receiptDigest: string;
  readonly replayed: boolean;
}

export interface OrderState {
  readonly orderId: string;
  readonly status: 'open' | 'finalised';
  readonly lines: readonly OrderLine[];
  readonly totals: OrderTotals;
  readonly startedAt: Date | null;            // the sale.started instant; null until the first line
  readonly sale: SaleResult | null;           // set when status === 'finalised'
  /**
   * U-T4c: `finalise` was offered money on this order when it was already sold, so that payment is not on the sale, or may not
   * be. Danish, for staff; it stays on the order until they leave it. With status 'open' the sale could not be shown.
   */
  readonly noticeDa?: string;
}
