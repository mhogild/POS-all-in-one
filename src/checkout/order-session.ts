/**
 * The order session — item 6, build unit U-T3a (PLAN §6): `orderSeq` allocation, the v2
 * `sale.line_added` writer, the `sale.line_changed` / `sale.line_removed` writers, and the
 * `OrderActionPolicy` seam (D-647 as corrected by D-742).
 *
 * Rules: one event per transaction (the caller's `journal` fn); memory changes only after the commit;
 * `employee_id` is the operator from `operatorOf`, never NULL. The policy seam fires on ANY change that
 * lowers the line's `lineAmntIn` (quantity down, a cheaper option or variant, removal — `lowersLineValue`,
 * D-716) and on a clear holding lines; its interim default FAILS CLOSED with `AUTHORITY_REQUIRED` unless
 * `isOwnLine` (U-T0) holds: added by this operator, in-session by the order-sequence watermark, and after
 * the last park. No grant path exists until U-T8a; none at the till until U-T8c.
 */
import type { EventType, MinorUnits } from '../contract/types';
import {
  assertSaleLineAddedV2,
  assertSaleLineChangedV1,
  assertSaleLineRemovedV1,
  type SaleLineAddedV2,
  type SaleLineChangedV1,
  type SaleLineRemovedV1,
} from './events';
import { CheckoutError } from './errors';
import { isOwnLine, type OpenLine, type OpenOrder } from './orders';
import { toFinaliseLines } from './pricing';
import type { OrderLine } from './types';

/** The service's per-event journal fn: one event, its own transaction. */
export type JournalFn = (eventType: EventType, payload: unknown, employeeId: string) => Promise<Date>;

/** A line held in memory with its journal attribution (addedBy/addedSeq of its sale.line_added). */
export interface TrackedLine {
  readonly line: OrderLine;
  readonly addedBy: string;
  readonly addedSeq: number;
}

const text = (minor: MinorUnits): string => minor.toString(10);

/** The line's inclusive amount (main + option lines) — the one `toFinaliseLines` computes. */
export function lineAmntInMinorOf(line: OrderLine): MinorUnits {
  const [main, ...optionLines] = toFinaliseLines([line]);
  if (main === undefined) throw new TypeError(`line ${line.orderLineId}: no journal line`);
  return main.lineAmntInMinor + optionLines.reduce((s, o) => s + o.lineAmntInMinor, 0n);
}

/** The v2 `sale.line_added` payload (built and asserted before any write). */
export function saleLineAddedV2Payload(orderId: string, orderSeq: number, line: OrderLine): SaleLineAddedV2 {
  const [main, ...optionLines] = toFinaliseLines([line]);
  if (main === undefined || optionLines.length !== line.options.length) {
    throw new TypeError(`line ${line.orderLineId}: expected 1 + ${line.options.length} journal lines`);
  }
  return assertSaleLineAddedV2({
    orderId,
    orderLineId: line.orderLineId,
    productId: line.productId,
    variantId: line.variantId,
    artId: line.artId,
    artGroupId: line.artGroupId,
    description: line.description,
    qnt: main.qnt,
    orderSeq,
    unitPriceInclMinor: text(line.unitPriceInclMinor),
    lineAmntInMinor: text(main.lineAmntInMinor),
    lineAmntExMinor: text(main.lineAmntExMinor),
    taxRule: line.taxRule,
    options: line.options.map((o, i) => ({
      optionId: o.optionId,
      groupId: o.groupId,
      artId: o.artId,
      description: o.description,
      deltaInclMinor: text(o.deltaInclMinor),
      lineAmntInMinor: text(optionLines[i]!.lineAmntInMinor),
      lineAmntExMinor: text(optionLines[i]!.lineAmntExMinor),
    })),
  });
}

/** `sale.line_changed`: the v2 snapshot of the line AFTER the change, without orderId/orderSeq. */
export function saleLineChangedPayload(
  orderId: string,
  orderSeq: number,
  before: { readonly qnt: string; readonly amntInMinor: MinorUnits },
  line: OrderLine,
): SaleLineChangedV1 {
  const p = saleLineAddedV2Payload(orderId, orderSeq, line);
  const { orderId: _o, orderSeq: _s, ...snapshot } = p;
  void _o; void _s;
  return assertSaleLineChangedV1({
    orderId,
    orderSeq,
    qntBefore: before.qnt,
    lineAmntInBeforeMinor: text(before.amntInMinor),
    line: snapshot,
  });
}

/** `sale.line_removed`: the removed line's own snapshot fields. */
export function saleLineRemovedPayload(orderId: string, orderSeq: number, line: OrderLine): SaleLineRemovedV1 {
  const p = saleLineAddedV2Payload(orderId, orderSeq, line);
  return assertSaleLineRemovedV1({
    orderId,
    orderSeq,
    orderLineId: line.orderLineId,
    description: line.description,
    qnt: p.qnt,
    lineAmntInMinor: p.lineAmntInMinor,
    lineAmntExMinor: p.lineAmntExMinor,
  });
}

export const DA_AUTHORITY_REQUIRED = 'Leder skal godkende: indtast leder-PIN';   // SPEC §4.6 'authority-required'

export type OrderActionOp = { readonly kind: 'change' | 'remove'; readonly lineId: string } | { readonly kind: 'clear' };

/**
 * The OrderActionPolicy seam's interim default (D-647/D-742): fails closed with AUTHORITY_REQUIRED unless
 * every affected line is the operator's OWN in-session line (`isOwnLine`: added by this operator, addedSeq
 * above the session watermark, after the last park). For a clear, every held line must be own.
 * No grant-accepting path exists here (that is U-T8a); the reviewer confirms it.
 */
export function defaultOrderActionPolicy(
  op: OrderActionOp,
  tracked: ReadonlyMap<string, TrackedLine>,
  lastParkedSeq: number | null,
  operatorEmployeeId: string,
  sessionSeqWatermark: number | null,
): void {
  const affected: readonly TrackedLine[] = op.kind === 'clear'
    ? [...tracked.values()]
    : [tracked.get(op.lineId)].filter((t): t is TrackedLine => t !== undefined);
  const orderStub = { lastParkedSeq } as OpenOrder;
  for (const t of affected) {
    const openLine: OpenLine = { ...t.line, addedBy: t.addedBy, addedSeq: t.addedSeq, declaredQuantity: 0 };
    if (!isOwnLine(openLine, orderStub, operatorEmployeeId, sessionSeqWatermark)) {
      throw new CheckoutError('AUTHORITY_REQUIRED', DA_AUTHORITY_REQUIRED,
        `${op.kind} of line ${t.line.orderLineId}: not the operator's own in-session line (fail-closed default, D-742)`);
    }
  }
}
