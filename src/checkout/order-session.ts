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
 *
 * U-T3b adds the order book: every open order of one register, in memory, with its labels, its cap and
 * its own-line watermarks. The book holds no DB handle; the service journals first and then updates it.
 */
import { asEventId, asTransId, type EventId, type EventType, type MinorUnits, type TransId } from '../contract/types';
import {
  assertSaleLineAddedV2,
  assertSaleLineChangedV1,
  assertSaleLineRemovedV1,
  assertSaleParkedV1,
  assertSaleResumedV1,
  type SaleLineAddedV2,
  type SaleLineChangedV1,
  type SaleLineRemovedV1,
  type SaleParkedV1,
  type SaleResumedV1,
} from './events';
import { CheckoutError } from './errors';
import { openOrdersReadOf, summariseOpenOrder } from './open-orders';
import { isOwnLine, type DeclaredPart, type OpenLine, type OpenOrder, type OpenOrdersRead, type PaidPart, type TakenLeg } from './orders';
import { orderTotals, toFinaliseLines } from './pricing';
import type { OrderLine, OrderTotals, SaleResult } from './types';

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

export const saleParkedPayload = (orderId: string, orderSeq: number, label: string): SaleParkedV1 =>
  assertSaleParkedV1({ orderId, orderSeq, label });
export const saleResumedPayload = (orderId: string, orderSeq: number): SaleResumedV1 =>
  assertSaleResumedV1({ orderId, orderSeq });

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

// ── the order book (U-T3b) ────────────────────────────────────────────────────────────────────────

/** One order as the service holds it: the order, the sale ids minted with it (D-412) and its session state. */
export interface HeldOrder {
  readonly orderId: string;
  readonly saleEventId: EventId;
  readonly saleTransId: TransId;
  lines: readonly OrderLine[];
  totals: OrderTotals;
  startedAt: Date | null;            // set once sale.started is in the journal
  sale: SaleResult | null;
  /**
   * The journal holds this order's sale, but the service could not report it (D-431 (4)): the issued
   * receipt is missing, or a replay's stored payload disagrees with the order. The order is locked
   * (`ORDER_LOCKED` on every mutator, `clear` and `finalise`) so it can never be discontinued or tendered
   * again; `next`, `newOrder` and `resume` leave it.
   */
  recorded: boolean;
  seq: number;                       // the highest orderSeq journalled (sale.started is 0)
  /** D-745: lines with addedSeq above it were added in the current operator session; null = none were. */
  watermark: number | null;
  readonly tracked: Map<string, TrackedLine>;   // orderLineId -> line + its sale.line_added attribution
  label: string | null;              // taken at the first park, kept until the order closes (D-675)
  parked: boolean;
  lastParkedSeq: number | null;
  parkedBy: string | null;           // employee_id of the latest sale.parked
  legs: readonly TakenLeg[];         // order-level payments that did not close the order (U-T4a)
  // Rebuilt from the journal only: nothing writes parts before U-T5.
  readonly parts: readonly DeclaredPart[];
  readonly paidParts: readonly PaidPart[];
}

export const hasTender = (o: HeldOrder): boolean => o.legs.length > 0 || o.parts.length > 0 || o.paidParts.length > 0;
const isClosed = (o: HeldOrder): boolean => o.sale !== null || o.recorded;

const toOrderLine = (l: OpenLine): OrderLine => {
  const { addedBy: _by, addedSeq: _seq, declaredQuantity: _declared, ...line } = l;
  void _by; void _seq; void _declared;
  return line;
};

function toOpenOrder(o: HeldOrder, startedAt: Date): OpenOrder {
  return {
    orderId: o.orderId, saleEventId: o.saleEventId, startedAt, label: o.label, parked: o.parked,
    lastParkedSeq: o.lastParkedSeq, seq: o.seq,
    lines: o.lines.map((line) => {
      const t = o.tracked.get(line.orderLineId)!;
      return { ...line, addedBy: t.addedBy, addedSeq: t.addedSeq, declaredQuantity: 0 };
    }),
    legs: o.legs, parts: o.parts, paidParts: o.paidParts,
  };
}

export interface OrderBook {
  /** The register's active order: the one item 4's methods act on. Never parked; may be empty and unstarted. */
  active(): HeldOrder;
  activate(order: HeldOrder): void;
  /** Leaves the active order for a fresh, empty one. */
  activateEmpty(): void;
  find(orderId: string): HeldOrder | undefined;
  /** `sale.started` is in the journal: the order is open from now on. */
  started(order: HeldOrder): void;
  /** The order is sold or discontinued: it is no longer open. */
  close(order: HeldOrder): void;
  /** AC-1 / D-675: throws `OPEN_ORDERS_FULL` if `order`, which has no line yet, may not take its first one. */
  assertRoom(order: HeldOrder): void;
  /** The label `order` parks under: its own, the requested one, or the lowest free one. */
  labelFor(order: HeldOrder, requested?: string): string;
  /** D-745: a different operator than the last one re-stamps every held order's watermark. */
  operator(employeeId: string): void;
  /** Is the order started and unfinished? False for one not started, sold or discontinued. */
  isOpen(order: HeldOrder): boolean;
  /**
   * Takes the journal's orders in place of the ones in memory. An order that was already held keeps its own-line
   * watermark; one that was not gets none (D-745). `isSold` answers for the active order when the journal no longer
   * holds it open: a sale that was committed but reported as failed stays active, so a retry can report it.
   */
  load(orders: readonly OpenOrder[], read: OpenOrdersRead, isSold: (order: HeldOrder) => boolean): void;
  read(): OpenOrdersRead;
}

const DA_BOOK = {
  full: 'Alle ordrenumre er i brug',                        // SPEC §4.7
  labelInUse: 'Nummeret er i brug. Vælg et andet.',
  unknownLabel: 'Nummeret findes ikke. Vælg et andet.',
} as const;

export function createOrderBook(labels: readonly string[], newId: () => string): OrderBook {
  if (labels.length === 0 || new Set(labels).size !== labels.length || labels.some((l) => typeof l !== 'string' || l.trim() === '')) {
    throw new TypeError('open-order labels must be a non-empty set of distinct, non-blank strings');
  }
  const fresh = (): HeldOrder => {
    const saleId = newId();
    return {
      orderId: newId(), saleEventId: asEventId(saleId), saleTransId: asTransId(saleId),
      lines: [], totals: { inclMinor: 0n, exMinor: 0n }, startedAt: null, sale: null, recorded: false,
      seq: 0, watermark: 0, tracked: new Map(), label: null, parked: false, lastParkedSeq: null, parkedBy: null,
      legs: [], parts: [], paidParts: [],
    };
  };
  let open: HeldOrder[] = [];                 // started and unfinished, oldest started first
  let latestStartedOrderId: string | null = null;
  let lastEmployeeId: string | null = null;
  let active = fresh();

  return {
    active: () => active,
    activate: (order) => { active = order; },
    activateEmpty: () => { active = fresh(); },
    find: (orderId) => open.find((o) => o.orderId === orderId),
    started: (order) => { open.push(order); latestStartedOrderId = order.orderId; },
    close: (order) => { open = open.filter((o) => o !== order); },
    assertRoom: (order) => {
      const others = open.filter((o) => o !== order && o.lines.length > 0).length;
      if (others >= labels.length) {
        throw new CheckoutError('OPEN_ORDERS_FULL', DA_BOOK.full, `${others} open orders, ${labels.length} labels`);
      }
    },
    labelFor: (order, requested) => {
      if (requested !== undefined && !labels.includes(requested)) {
        throw new CheckoutError('UNKNOWN_LABEL', DA_BOOK.unknownLabel, 'the label is not in the preset set');
      }
      if (order.label !== null) {
        // An order keeps its label until it closes (A-6), so it cannot be parked under another one.
        if (requested === undefined || requested === order.label) return order.label;
        throw new CheckoutError('LABEL_IN_USE', `Ordren har allerede nummer ${order.label}.`, `order ${order.orderId} keeps label ${order.label}`);
      }
      const used = new Set(open.map((o) => o.label));
      if (requested !== undefined) {
        if (used.has(requested)) throw new CheckoutError('LABEL_IN_USE', DA_BOOK.labelInUse, `label ${requested} is taken`);
        return requested;
      }
      const free = labels.find((l) => !used.has(l));
      if (free === undefined) throw new CheckoutError('OPEN_ORDERS_FULL', DA_BOOK.full, 'no free label');
      return free;
    },
    operator: (employeeId) => {
      if (employeeId === lastEmployeeId) return;
      for (const o of open) o.watermark = o.seq;
      lastEmployeeId = employeeId;
    },
    isOpen: (order) => open.includes(order),
    load: (orders, read, isSold) => {
      // The active order too: after a lost commit its sale.started may be in the journal only.
      const watermarks = new Map([active, ...open].map((o) => [o.orderId, o.watermark]));
      const parkedBy = new Map(read.orders.map((o) => [o.orderId, o.parkedBy]));
      open = orders.map((o): HeldOrder => {
        const lines = o.lines.map(toOrderLine);
        return {
          orderId: o.orderId, saleEventId: o.saleEventId, saleTransId: asTransId(String(o.saleEventId)),
          lines, totals: orderTotals(lines), startedAt: o.startedAt, sale: null, recorded: false,
          seq: o.seq, watermark: watermarks.get(o.orderId) ?? null,
          tracked: new Map(o.lines.map((l, i) => [l.orderLineId, { line: lines[i]!, addedBy: l.addedBy, addedSeq: l.addedSeq }])),
          label: o.label, parked: o.parked, lastParkedSeq: o.lastParkedSeq, parkedBy: parkedBy.get(o.orderId) ?? null,
          legs: o.legs, parts: o.parts, paidParts: o.paidParts,
        };
      }).reverse();                           // the journal read is newest first
      latestStartedOrderId = read.latestStartedOrderId;
      if (isClosed(active) || (active.startedAt !== null && isSold(active))) return;   // finished: `next` leaves it
      // The order on the counter: the one that was active, else the newest un-parked one (with lines first). An
      // active order that was never started keeps its ids, which `current()` may have shown.
      const unparked = open.filter((o) => !o.parked);
      const same = unparked.find((o) => o.orderId === active.orderId);
      if (same !== undefined) active = same;
      else active = unparked.filter((o) => o.lines.length > 0).at(-1) ?? unparked.at(-1) ?? (active.startedAt === null ? active : fresh());
    },
    read: () => openOrdersReadOf(
      open.map((o) => summariseOpenOrder(toOpenOrder(o, o.startedAt!), o.parkedBy)).reverse(),
      latestStartedOrderId,
    ),
  };
}
