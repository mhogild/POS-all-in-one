/**
 * Pre-finalisation event payloads v1 — item 4, build unit U-K3a. FROZEN (PLAN §3, D-415, SPEC D-406).
 *
 * `journal_event.payload` for the three event types the till writes before a sale is finalised:
 * `sale.started` (the first line of an order), `sale.line_added` (every add) and `sale.discontinued`
 * ("Ryd ordre" on an order that was started). Line updates and removals are NOT journalled (D-406,
 * until SPEC Q4 is answered). `schemaVersion` 1; `saftEventType` = the event type verbatim;
 * `saftPredefinedBasicId` null (item 16 maps the pointer to 13999). Contract doc: CONTRACT §7.15
 * "Pre-finalisation event payloads v1".
 *
 * Amounts are canonical base-10 TEXT, never JSON numbers: a `jsonb` number is a float to every reader
 * that is not Postgres. `sale.line_added` carries the FULL line snapshot (review F10): the events are
 * permanent, so the journal is a superset of what a later line edit leaves on the sale (J-02).
 *
 * Pure: no `node:`, no DB. The asserts are strict: a missing or unknown key, or a number where text is
 * required, is refused with a `TypeError` naming the field (the payload is ours; a refusal is a bug).
 */
import type { MinorUnits } from '../contract/types';
import { assertTaxRuleV1, type TaxRuleV1 } from '../core/tax';
import { toFinaliseLines } from './pricing';
import type { OrderLine } from './types';

export const PREFINAL_EVENT_SCHEMA_VERSION = 1;

export const PREFINAL_EVENT_TYPE = {
  started: 'sale.started',
  lineAdded: 'sale.line_added',
  discontinued: 'sale.discontinued',
} as const;

/** `saleEventId` is the sale's `eventId` (= its `transId`, D-412): the link from the start to the sale (D-427). */
export interface SaleStartedV1 { readonly orderId: string; readonly saleEventId: string }

export interface SaleLineAddedOptionV1 {
  readonly optionId: string; readonly artId: string; readonly description: string;
  readonly deltaInclMinor: string; readonly lineAmntInMinor: string; readonly lineAmntExMinor: string;
}

export interface SaleLineAddedV1 {
  readonly orderId: string; readonly orderLineId: string;
  readonly productId: string; readonly variantId: string;
  readonly artId: string; readonly description: string; readonly qnt: string;
  readonly unitPriceInclMinor: string; readonly lineAmntInMinor: string; readonly lineAmntExMinor: string;
  readonly taxRule: TaxRuleV1;                 // verbatim, the rule the line will be finalised with
  readonly options: readonly SaleLineAddedOptionV1[]; // option lines reuse taxRule (D-157)
}

export interface SaleDiscontinuedV1 { readonly orderId: string; readonly orderLineCount: number; readonly totalInclMinor: string }

// ── builders ──────────────────────────────────────────────────────────────────────────────────────

const text = (minor: MinorUnits): string => minor.toString(10);

export function saleStartedV1(orderId: string, saleEventId: string): SaleStartedV1 {
  return assertSaleStartedV1({ orderId, saleEventId });
}

/** The line's own amounts are the ones `toFinaliseLines` will finalise: one source, never re-derived. */
export function saleLineAddedV1(orderId: string, line: OrderLine): SaleLineAddedV1 {
  const [main, ...optionLines] = toFinaliseLines([line]);
  if (main === undefined || optionLines.length !== line.options.length) {
    throw new TypeError(`line ${line.orderLineId}: expected 1 + ${line.options.length} journal lines`);
  }
  return assertSaleLineAddedV1({
    orderId,
    orderLineId: line.orderLineId,
    productId: line.productId,
    variantId: line.variantId,
    artId: line.artId,
    description: line.description,
    qnt: main.qnt,
    unitPriceInclMinor: text(line.unitPriceInclMinor),
    lineAmntInMinor: text(main.lineAmntInMinor),
    lineAmntExMinor: text(main.lineAmntExMinor),
    taxRule: line.taxRule,
    options: line.options.map((o, i) => ({
      optionId: o.optionId,
      artId: o.artId,
      description: o.description,
      deltaInclMinor: text(o.deltaInclMinor),
      lineAmntInMinor: text(optionLines[i]!.lineAmntInMinor),
      lineAmntExMinor: text(optionLines[i]!.lineAmntExMinor),
    })),
  });
}

export function saleDiscontinuedV1(orderId: string, orderLineCount: number, totalInclMinor: MinorUnits): SaleDiscontinuedV1 {
  return assertSaleDiscontinuedV1({ orderId, orderLineCount, totalInclMinor: text(totalInclMinor) });
}

// ── strict asserts ────────────────────────────────────────────────────────────────────────────────

const MINOR_TEXT = /^(?:0|[1-9][0-9]*)$/;
const QNT_TEXT = /^[1-9][0-9]*\.000000$/;
const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function record(value: unknown, field: string, keys: readonly string[]): Record<string, unknown> {
  // Plain objects only, as U-K2's parser: no array, class instance or null-prototype object.
  if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError(`${field} must be a plain object`);
  }
  const r = value as Record<string, unknown>;
  const unknown = Object.keys(r).filter((k) => !keys.includes(k));
  if (unknown.length > 0) throw new TypeError(`${field} has unknown keys: ${unknown.join(', ')}`);
  for (const k of keys) if (!Object.hasOwn(r, k)) throw new TypeError(`${field}.${k} is missing`);
  return r;
}

function str(r: Record<string, unknown>, k: string, field: string, shape?: RegExp): string {
  const v = r[k];
  if (typeof v !== 'string' || v === '' || (shape !== undefined && !shape.test(v))) {
    throw new TypeError(`${field}.${k} must be ${shape === undefined ? 'non-empty text' : `text matching ${String(shape)}`}`);
  }
  return v;
}

const STARTED_KEYS = ['orderId', 'saleEventId'] as const;
const LINE_KEYS = [
  'orderId', 'orderLineId', 'productId', 'variantId', 'artId', 'description', 'qnt',
  'unitPriceInclMinor', 'lineAmntInMinor', 'lineAmntExMinor', 'taxRule', 'options',
] as const;
const OPTION_KEYS = ['optionId', 'artId', 'description', 'deltaInclMinor', 'lineAmntInMinor', 'lineAmntExMinor'] as const;
const DISCONTINUED_KEYS = ['orderId', 'orderLineCount', 'totalInclMinor'] as const;

export function assertSaleStartedV1(value: unknown, field = 'sale.started'): SaleStartedV1 {
  const r = record(value, field, STARTED_KEYS);
  return { orderId: str(r, 'orderId', field), saleEventId: str(r, 'saleEventId', field, UUID_TEXT) };
}

export function assertSaleLineAddedV1(value: unknown, field = 'sale.line_added'): SaleLineAddedV1 {
  const r = record(value, field, LINE_KEYS);
  const options = r['options'];
  if (!Array.isArray(options)) throw new TypeError(`${field}.options must be an array`);
  return {
    orderId: str(r, 'orderId', field),
    orderLineId: str(r, 'orderLineId', field),
    productId: str(r, 'productId', field),
    variantId: str(r, 'variantId', field),
    artId: str(r, 'artId', field),
    description: str(r, 'description', field),
    qnt: str(r, 'qnt', field, QNT_TEXT),
    unitPriceInclMinor: str(r, 'unitPriceInclMinor', field, MINOR_TEXT),
    lineAmntInMinor: str(r, 'lineAmntInMinor', field, MINOR_TEXT),
    lineAmntExMinor: str(r, 'lineAmntExMinor', field, MINOR_TEXT),
    taxRule: assertTaxRuleV1(r['taxRule'], `${field}.taxRule`),
    options: options.map((o: unknown, i) => {
      const f = `${field}.options[${i}]`;
      const or = record(o, f, OPTION_KEYS);
      return {
        optionId: str(or, 'optionId', f),
        artId: str(or, 'artId', f),
        description: str(or, 'description', f),
        deltaInclMinor: str(or, 'deltaInclMinor', f, MINOR_TEXT),
        lineAmntInMinor: str(or, 'lineAmntInMinor', f, MINOR_TEXT),
        lineAmntExMinor: str(or, 'lineAmntExMinor', f, MINOR_TEXT),
      };
    }),
  };
}

export function assertSaleDiscontinuedV1(value: unknown, field = 'sale.discontinued'): SaleDiscontinuedV1 {
  const r = record(value, field, DISCONTINUED_KEYS);
  const count = r['orderLineCount'];
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
    throw new TypeError(`${field}.orderLineCount must be a non-negative integer`);
  }
  return { orderId: str(r, 'orderId', field), orderLineCount: count, totalInclMinor: str(r, 'totalInclMinor', field, MINOR_TEXT) };
}

// ── item 6 U-T0: open-order candidate payloads (schema v1 unless named) ─────────────────────────────
// PLAN §4 U-T0. These seven shapes are NOT in `EVENT_TYPES` yet (that is U-T1's migration); the names
// below are the candidate strings the writers will use from U-T3a on. No writer change in this unit:
// the existing v1 builders and asserts are untouched. Amounts are canonical base-10 TEXT, `qnt` is
// "N.000000", `orderSeq` is an integer ≥ 1; `sale.started` is seq 0 and stays v1.

export const OPEN_ORDER_EVENT_TYPE = {
  lineChanged: 'sale.line_changed',
  lineRemoved: 'sale.line_removed',
  parked: 'sale.parked',
  resumed: 'sale.resumed',
  partDeclared: 'sale.part_declared',
  tenderTaken: 'sale.tender_taken',
} as const;

export interface SaleLineAddedOptionV2 extends SaleLineAddedOptionV1 { readonly groupId: string }

/** `sale.line_added` v2 = v1's fields + `artGroupId` + `options[].groupId` + `orderSeq` (D-641). */
export interface SaleLineAddedV2 {
  readonly orderId: string; readonly orderLineId: string;
  readonly productId: string; readonly variantId: string;
  readonly artId: string; readonly artGroupId: string; readonly description: string;
  readonly qnt: string; readonly orderSeq: number;
  readonly unitPriceInclMinor: string; readonly lineAmntInMinor: string; readonly lineAmntExMinor: string;
  readonly taxRule: TaxRuleV1;
  readonly options: readonly SaleLineAddedOptionV2[];
}

/** The v2 line snapshot without orderId/orderSeq (carried inside `sale.line_changed`). */
export interface SaleLineSnapshotV2 {
  readonly orderLineId: string;
  readonly productId: string; readonly variantId: string;
  readonly artId: string; readonly artGroupId: string; readonly description: string;
  readonly qnt: string;
  readonly unitPriceInclMinor: string; readonly lineAmntInMinor: string; readonly lineAmntExMinor: string;
  readonly taxRule: TaxRuleV1;
  readonly options: readonly SaleLineAddedOptionV2[];
}

export interface SaleLineChangedV1 {
  readonly orderId: string; readonly orderSeq: number;
  readonly qntBefore: string; readonly lineAmntInBeforeMinor: string; // AC-24 (D-716): value drop readable from one row
  readonly line: SaleLineSnapshotV2;
}

export interface SaleLineRemovedV1 {
  readonly orderId: string; readonly orderSeq: number; readonly orderLineId: string;
  readonly description: string; readonly qnt: string;
  readonly lineAmntInMinor: string; readonly lineAmntExMinor: string;
}

export interface SaleParkedV1 { readonly orderId: string; readonly orderSeq: number; readonly label: string }
export interface SaleResumedV1 { readonly orderId: string; readonly orderSeq: number }

export interface SalePartDeclaredLineV1 { readonly orderLineId: string; readonly qnt: string }
export interface SalePartDeclaredV1 {
  readonly orderId: string; readonly orderSeq: number;
  readonly partKey: string; readonly saleEventId: string;
  readonly lines: readonly SalePartDeclaredLineV1[];
}

/** AC-20: exactly these seven keys — no field can hold card data (D-404); paymentType is a closed set, never CASH_ROUNDING. */
export interface SaleTenderTakenV1 {
  readonly orderId: string; readonly orderSeq: number;
  readonly saleEventId: string; readonly legId: string;
  readonly paymentType: 'CASH' | 'CARD_MANUAL';
  readonly amountMinor: string;
}

const ORDER_SEQ = (r: Record<string, unknown>, k: string, field: string): number => {
  const v = r[k];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    throw new TypeError(`${field}.${k} must be an integer ≥ 1`);
  }
  return v;
};

const LINE_V2_KEYS = [
  'orderId', 'orderLineId', 'productId', 'variantId', 'artId', 'artGroupId', 'description', 'qnt',
  'orderSeq', 'unitPriceInclMinor', 'lineAmntInMinor', 'lineAmntExMinor', 'taxRule', 'options',
] as const;
const OPTION_V2_KEYS = ['optionId', 'groupId', 'artId', 'description', 'deltaInclMinor', 'lineAmntInMinor', 'lineAmntExMinor'] as const;
const SNAPSHOT_V2_KEYS = [
  'orderLineId', 'productId', 'variantId', 'artId', 'artGroupId', 'description', 'qnt',
  'unitPriceInclMinor', 'lineAmntInMinor', 'lineAmntExMinor', 'taxRule', 'options',
] as const;
const LINE_CHANGED_KEYS = ['orderId', 'orderSeq', 'qntBefore', 'lineAmntInBeforeMinor', 'line'] as const;
const LINE_REMOVED_KEYS = ['orderId', 'orderSeq', 'orderLineId', 'description', 'qnt', 'lineAmntInMinor', 'lineAmntExMinor'] as const;
const PARKED_KEYS = ['orderId', 'orderSeq', 'label'] as const;
const RESUMED_KEYS = ['orderId', 'orderSeq'] as const;
const PART_DECLARED_KEYS = ['orderId', 'orderSeq', 'partKey', 'saleEventId', 'lines'] as const;
const PART_LINE_KEYS = ['orderLineId', 'qnt'] as const;
const TENDER_TAKEN_KEYS = ['orderId', 'orderSeq', 'saleEventId', 'legId', 'paymentType', 'amountMinor'] as const;

function optionsV2(value: unknown, field: string): readonly SaleLineAddedOptionV2[] {
  if (!Array.isArray(value)) throw new TypeError(`${field} must be an array`);
  return value.map((o: unknown, i) => {
    const f = `${field}[${i}]`;
    const or = record(o, f, OPTION_V2_KEYS);
    return {
      optionId: str(or, 'optionId', f),
      groupId: str(or, 'groupId', f),
      artId: str(or, 'artId', f),
      description: str(or, 'description', f),
      deltaInclMinor: str(or, 'deltaInclMinor', f, MINOR_TEXT),
      lineAmntInMinor: str(or, 'lineAmntInMinor', f, MINOR_TEXT),
      lineAmntExMinor: str(or, 'lineAmntExMinor', f, MINOR_TEXT),
    };
  });
}

export function assertSaleLineAddedV2(value: unknown, field = 'sale.line_added'): SaleLineAddedV2 {
  const r = record(value, field, LINE_V2_KEYS);
  return {
    orderId: str(r, 'orderId', field),
    orderLineId: str(r, 'orderLineId', field),
    productId: str(r, 'productId', field),
    variantId: str(r, 'variantId', field),
    artId: str(r, 'artId', field),
    artGroupId: str(r, 'artGroupId', field),
    description: str(r, 'description', field),
    qnt: str(r, 'qnt', field, QNT_TEXT),
    orderSeq: ORDER_SEQ(r, 'orderSeq', field),
    unitPriceInclMinor: str(r, 'unitPriceInclMinor', field, MINOR_TEXT),
    lineAmntInMinor: str(r, 'lineAmntInMinor', field, MINOR_TEXT),
    lineAmntExMinor: str(r, 'lineAmntExMinor', field, MINOR_TEXT),
    taxRule: assertTaxRuleV1(r['taxRule'], `${field}.taxRule`),
    options: optionsV2(r['options'], `${field}.options`),
  };
}

function snapshotV2(value: unknown, field: string): SaleLineSnapshotV2 {
  const r = record(value, field, SNAPSHOT_V2_KEYS);
  return {
    orderLineId: str(r, 'orderLineId', field),
    productId: str(r, 'productId', field),
    variantId: str(r, 'variantId', field),
    artId: str(r, 'artId', field),
    artGroupId: str(r, 'artGroupId', field),
    description: str(r, 'description', field),
    qnt: str(r, 'qnt', field, QNT_TEXT),
    unitPriceInclMinor: str(r, 'unitPriceInclMinor', field, MINOR_TEXT),
    lineAmntInMinor: str(r, 'lineAmntInMinor', field, MINOR_TEXT),
    lineAmntExMinor: str(r, 'lineAmntExMinor', field, MINOR_TEXT),
    taxRule: assertTaxRuleV1(r['taxRule'], `${field}.taxRule`),
    options: optionsV2(r['options'], `${field}.options`),
  };
}

export function assertSaleLineChangedV1(value: unknown, field = 'sale.line_changed'): SaleLineChangedV1 {
  const r = record(value, field, LINE_CHANGED_KEYS);
  return {
    orderId: str(r, 'orderId', field),
    orderSeq: ORDER_SEQ(r, 'orderSeq', field),
    qntBefore: str(r, 'qntBefore', field, QNT_TEXT),
    lineAmntInBeforeMinor: str(r, 'lineAmntInBeforeMinor', field, MINOR_TEXT),
    line: snapshotV2(r['line'], `${field}.line`),
  };
}

export function assertSaleLineRemovedV1(value: unknown, field = 'sale.line_removed'): SaleLineRemovedV1 {
  const r = record(value, field, LINE_REMOVED_KEYS);
  return {
    orderId: str(r, 'orderId', field),
    orderSeq: ORDER_SEQ(r, 'orderSeq', field),
    orderLineId: str(r, 'orderLineId', field),
    description: str(r, 'description', field),
    qnt: str(r, 'qnt', field, QNT_TEXT),
    lineAmntInMinor: str(r, 'lineAmntInMinor', field, MINOR_TEXT),
    lineAmntExMinor: str(r, 'lineAmntExMinor', field, MINOR_TEXT),
  };
}

export function assertSaleParkedV1(value: unknown, field = 'sale.parked'): SaleParkedV1 {
  const r = record(value, field, PARKED_KEYS);
  return { orderId: str(r, 'orderId', field), orderSeq: ORDER_SEQ(r, 'orderSeq', field), label: str(r, 'label', field) };
}

export function assertSaleResumedV1(value: unknown, field = 'sale.resumed'): SaleResumedV1 {
  const r = record(value, field, RESUMED_KEYS);
  return { orderId: str(r, 'orderId', field), orderSeq: ORDER_SEQ(r, 'orderSeq', field) };
}

export function assertSalePartDeclaredV1(value: unknown, field = 'sale.part_declared'): SalePartDeclaredV1 {
  const r = record(value, field, PART_DECLARED_KEYS);
  const lines = r['lines'];
  if (!Array.isArray(lines)) throw new TypeError(`${field}.lines must be an array`);
  return {
    orderId: str(r, 'orderId', field),
    orderSeq: ORDER_SEQ(r, 'orderSeq', field),
    partKey: str(r, 'partKey', field, UUID_TEXT),
    saleEventId: str(r, 'saleEventId', field, UUID_TEXT),
    lines: lines.map((l: unknown, i) => {
      const f = `${field}.lines[${i}]`;
      const lr = record(l, f, PART_LINE_KEYS);
      return { orderLineId: str(lr, 'orderLineId', f), qnt: str(lr, 'qnt', f, QNT_TEXT) };
    }),
  };
}

// ── item 8 U-K1: the kitchen done-ack payload (schema v1) ─────────────────────────────────────────
// PLAN `.planning/kitchen-cut-line/PLAN.md` U-K1, SPEC AC-K.5; EVENT_TYPES' 24th entry (migration 0017,
// contract 1.36.0) must agree — tests/checkout/kitchen-event-migration.test.ts pins it. Not
// transaction-bearing, no `transId`, no amount: the done tap moves no money.

export const KITCHEN_EVENT_TYPE = {
  ticketDone: 'kitchen.ticket_done',
} as const;

/** AC-K.5: exactly these three keys plus `schemaVersion` (journal-layer) — no field can hold tender data. */
export interface KitchenTicketDoneV1 {
  readonly orderId: string; readonly orderLineId: string; readonly orderSeq: number;
}

const KITCHEN_TICKET_DONE_KEYS = ['orderId', 'orderLineId', 'orderSeq'] as const;

export function assertKitchenTicketDoneV1(value: unknown, field = 'kitchen.ticket_done'): KitchenTicketDoneV1 {
  const r = record(value, field, KITCHEN_TICKET_DONE_KEYS);
  return {
    orderId: str(r, 'orderId', field, UUID_TEXT),
    orderLineId: str(r, 'orderLineId', field, UUID_TEXT),
    orderSeq: ORDER_SEQ(r, 'orderSeq', field),
  };
}

export function assertSaleTenderTakenV1(value: unknown, field = 'sale.tender_taken'): SaleTenderTakenV1 {
  const r = record(value, field, TENDER_TAKEN_KEYS);
  const paymentType = r['paymentType'];
  if (paymentType !== 'CASH' && paymentType !== 'CARD_MANUAL') {
    throw new TypeError(`${field}.paymentType must be 'CASH' or 'CARD_MANUAL' (never CASH_ROUNDING)`);
  }
  return {
    orderId: str(r, 'orderId', field),
    orderSeq: ORDER_SEQ(r, 'orderSeq', field),
    saleEventId: str(r, 'saleEventId', field, UUID_TEXT),
    legId: str(r, 'legId', field, UUID_TEXT),
    paymentType,
    amountMinor: str(r, 'amountMinor', field, MINOR_TEXT),
  };
}
