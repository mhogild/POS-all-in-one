/**
 * Pre-finalisation event payloads v1 — item 4, build unit U-K3a. FROZEN (PLAN §3, D-415, SPEC D-406).
 *
 * `journal_event.payload` for the three event types the till writes before a sale is finalised:
 * `sale.started` (the first line of an order), `sale.line_added` (every add) and `sale.discontinued`
 * ("Ryd ordre" on an order that was started). Line updates and removals are NOT journalled (D-406,
 * until SPEC Q4 is answered). `schemaVersion` 1; `saftEventType` = the event type verbatim;
 * `saftPredefinedBasicId` null (item 16 maps the pointer to 13999). Contract doc: CONTRACT §7.15
 * "Pre-finalisation event payloads v1" (number assigned at merge, R-2).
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
