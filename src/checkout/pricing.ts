/**
 * Pricing and the line snapshot — item 4, build unit U-K1. Pure: no DB, no clock, no `node:` imports,
 * so the till's in-browser fake bundles the same code the service runs (PLAN §3, R-9).
 *
 * Two steps:
 *   1. `snapshotLine` / `applyChange`: till view + request -> `OrderLine`. Price, tax rule, artId,
 *      artGroupId and the option texts are COPIED onto the line now (SPEC §3.2, C7). Nothing reads a
 *      catalogue row again for this line; a later price edit or archive cannot reach it.
 *   2. `toFinaliseLines` / `orderTotals`: lines -> exact `FinaliseLineInput[]` (D-419): the variant's
 *      line, then one line per chosen option (D-160, a zero delta included), each with the variant's
 *      rule (D-157). Amounts are multiplied first and rounded once, per journal line (CONTRACT §7.11).
 *      Each line also carries payload v2's `ppu` (U-K6, D-414: the VAT-inclusive unit price as sold,
 *      the option's delta on an option line) and, on the variant line only, `artGroupId` (D-161).
 *
 * Selection semantics (review F1):
 *   * `optionIds` is the EXACT selection. Defaults are never injected here; the UI pre-ticks them.
 *   * An id no group of the product offers, or selection.ts's UNKNOWN_OPTION -> `UNKNOWN_OPTION`.
 *   * DUPLICATE_OPTION, BELOW_MIN, ABOVE_MAX -> `INVALID_SELECTION`, with selection.ts's `messageDa`.
 *   * A chosen option with `available === false` -> `OPTION_UNAVAILABLE`.
 */
import { validateModifierSelection } from '../catalogue/selection';
import type { TillModifierGroup, TillOption, TillProduct, TillView } from '../catalogue/types';
import type { MinorUnits } from '../contract/types';
import type { FinaliseLineInput } from '../core/finalise';
import type { TaxRuleV1 } from '../core/tax';
import { CheckoutError } from './errors';
import { ORDER_LINES_MAX, QUANTITY_MAX } from './types';
import type { AddLineRequest, LineChange, OrderLine, OrderTotals, SnapshotOption } from './types';

/**
 * Journal lines per sale, options included. The event core sets no such limit; this is the till's
 * own cap, so one order cannot grow a statutory document without bound.
 */
export const JOURNAL_LINES_MAX = 999;

const LINE_TYPE = 'article';           // D-413: a pointer at a basics row of type 05, mapped by item 16
const RATE_TEXT = /^(?:0|[1-9][0-9]*)$/;

const DA = {
  unknownProduct: 'Varen findes ikke (længere) på menuen.',
  productUnavailable: 'Varen er ikke tilgængelig lige nu.',
  unknownVariant: 'Den valgte variant findes ikke.',
  unknownOption: 'Et valgt tilvalg findes ikke (længere) for denne vare.',
  optionUnavailable: 'Et valgt tilvalg er ikke tilgængeligt lige nu.',
  quantity: `Antal skal være et helt tal fra 1 til ${QUANTITY_MAX}.`,
  badPrice: 'Varen eller tilvalget har en ugyldig pris og kan ikke sælges.',
  tooManyLines: 'Ordren har for mange linjer. Afslut den og start en ny.',
} as const;

function findProduct(view: TillView, productId: string): TillProduct {
  for (const category of view.categories) {
    for (const product of category.products) if (product.productId === productId) return product;
  }
  throw new CheckoutError('UNKNOWN_PRODUCT', DA.unknownProduct, `product ${productId} is not in the till view`);
}

function assertQuantity(quantity: unknown): number {
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > QUANTITY_MAX) {
    throw new CheckoutError('INVALID_QUANTITY', DA.quantity, `quantity ${String(quantity)} is not an integer 1..${QUANTITY_MAX}`);
  }
  return quantity;
}

const isMagnitude = (value: unknown): value is MinorUnits => typeof value === 'bigint' && value >= 0n;

/**
 * A 'C' line is a magnitude: a negative (or non-bigint) price or delta in the till view cannot be sold,
 * so the selection is refused as INVALID_SELECTION (PLAN §3, review F1(c)).
 */
function viewMagnitude(value: unknown, field: string): MinorUnits {
  if (!isMagnitude(value)) {
    throw new CheckoutError('INVALID_SELECTION', DA.badPrice, `${field} must be a non-negative bigint (minor units), got ${String(value)}`);
  }
  return value;
}

/**
 * Validates the exact selection against EVERY group of the product (hand-off e), in group link order,
 * and returns the chosen options sorted by group link order, then option order.
 */
function selectOptions(product: TillProduct, optionIds: readonly string[]): SnapshotOption[] {
  if (!Array.isArray(optionIds)) throw new TypeError('optionIds must be an array');
  const groupOf = new Map<string, TillModifierGroup>();
  for (const group of product.modifierGroups) {
    for (const option of group.options) if (!groupOf.has(option.optionId)) groupOf.set(option.optionId, group);
  }
  for (const id of optionIds) {
    if (typeof id !== 'string' || !groupOf.has(id)) {
      throw new CheckoutError('UNKNOWN_OPTION', DA.unknownOption, `option ${String(id)} is offered by no group of product ${product.productId}`);
    }
  }

  const chosen: SnapshotOption[] = [];
  for (const group of product.modifierGroups) {
    const ids = optionIds.filter((id) => groupOf.get(id) === group);
    const result = validateModifierSelection(group, ids);
    if (!result.ok) {
      const code = result.code === 'UNKNOWN_OPTION' ? 'UNKNOWN_OPTION' : 'INVALID_SELECTION';
      throw new CheckoutError(code, result.messageDa, `group ${group.groupId}: ${result.code}`);
    }
    const picked = new Set(ids);
    for (const option of group.options) if (picked.has(option.optionId)) chosen.push(snapshotOption(option));
  }
  return chosen;
}

function snapshotOption(option: TillOption): SnapshotOption {
  if (!option.available) {
    throw new CheckoutError('OPTION_UNAVAILABLE', DA.optionUnavailable, `option ${option.optionId} is unavailable`);
  }
  return {
    optionId: option.optionId,
    groupId: option.groupId,
    artId: option.artId,
    description: option.receiptName,  // the ONLY text an option line may carry (D-381); never name/shortLabel
    deltaInclMinor: viewMagnitude(option.deltaInclMinor, `option ${option.optionId} deltaInclMinor`),
  };
}

export function snapshotLine(view: TillView, req: AddLineRequest, orderLineId: string): OrderLine {
  const product = findProduct(view, req.productId);
  if (!product.available) {
    throw new CheckoutError('PRODUCT_UNAVAILABLE', DA.productUnavailable, `product ${product.productId} is unavailable`);
  }
  const variant = product.variants.find((v) => v.variantId === req.variantId);
  if (variant === undefined) {
    throw new CheckoutError('UNKNOWN_VARIANT', DA.unknownVariant, `variant ${req.variantId} is not a variant of product ${product.productId}`);
  }
  const options = selectOptions(product, req.optionIds);
  if (1 + options.length > JOURNAL_LINES_MAX) {
    throw new CheckoutError('TOO_MANY_LINES', DA.tooManyLines, `one line with ${options.length} options exceeds ${JOURNAL_LINES_MAX} journal lines`);
  }
  const quantity = assertQuantity(req.quantity);
  return {
    orderLineId,
    productId: product.productId,
    variantId: variant.variantId,
    artId: variant.artId,
    artGroupId: variant.artGroupId,
    description: variant.description,
    unitPriceInclMinor: viewMagnitude(variant.unitPriceInclMinor, `variant ${variant.variantId} unitPriceInclMinor`),
    taxRule: variant.taxRule,
    options,
    quantity,
  };
}

/**
 * A quantity-only change keeps the snapshot as it was taken. A variant or option change re-snapshots
 * the whole line from the CURRENT view (price, rule, artId, option texts) under the same `orderLineId`.
 */
export function applyChange(view: TillView, line: OrderLine, change: LineChange): OrderLine {
  if (change.quantity === undefined && change.variantId === undefined && change.optionIds === undefined) {
    throw new TypeError('a LineChange must name at least one of quantity, variantId, optionIds');
  }
  if (change.variantId === undefined && change.optionIds === undefined) {
    return { ...line, quantity: assertQuantity(change.quantity) };
  }
  return snapshotLine(view, {
    productId: line.productId,
    variantId: change.variantId ?? line.variantId,
    optionIds: change.optionIds ?? line.options.map((o) => o.optionId),
    quantity: change.quantity ?? line.quantity,
  }, line.orderLineId);
}

/** ex = incl × 10000 / (10000 + r), rounded half-up ONCE on the line's whole inclusive amount (§7.11). */
export function exclusiveAtLineLevel(inclMinor: MinorUnits, rule: TaxRuleV1): MinorUnits {
  if (!isMagnitude(inclMinor)) throw new TypeError(`inclMinor must be a non-negative bigint (minor units), got ${String(inclMinor)}`);
  if (!RATE_TEXT.test(rule.rateBasisPoints)) {
    throw new TypeError(`taxRule.rateBasisPoints ${rule.rateBasisPoints} is not canonical base-10 text`);
  }
  const divisor = 10_000n + BigInt(rule.rateBasisPoints);
  return (2n * inclMinor * 10_000n + divisor) / (2n * divisor);
}

export function toFinaliseLines(lines: readonly OrderLine[]): FinaliseLineInput[] {
  if (lines.length > ORDER_LINES_MAX) {
    throw new CheckoutError('TOO_MANY_LINES', DA.tooManyLines, `${lines.length} order lines exceed ${ORDER_LINES_MAX}`);
  }
  const journalLines = lines.reduce((n, line) => n + 1 + line.options.length, 0);
  if (journalLines > JOURNAL_LINES_MAX) {
    throw new CheckoutError('TOO_MANY_LINES', DA.tooManyLines, `${journalLines} journal lines exceed ${JOURNAL_LINES_MAX}`);
  }

  const out: FinaliseLineInput[] = [];
  for (const line of lines) {
    const q = BigInt(assertQuantity(line.quantity));
    const qnt = `${line.quantity}.000000`;
    const push = (
      artId: string,
      description: string,
      unitInclMinor: MinorUnits,
      artGroupId: string | null,
    ): void => {
      const nr = String(out.length + 1);
      const inclMinor = unitInclMinor * q;
      out.push({
        nr,
        lineId: `L${nr}`,
        lineType: LINE_TYPE,
        description,
        lineAmntInMinor: inclMinor,
        lineAmntExMinor: exclusiveAtLineLevel(inclMinor, line.taxRule),
        qnt,
        artId,
        taxRule: line.taxRule,
        artGroupId,
        ppu: ppuText(unitInclMinor),
      });
    };
    // D-161: the category's pointer goes on the variant line. An option line gets none: an option is
    // not in a category, and the catalogue gives it no group to point at (PLAN §3 U-K6).
    push(line.artId, line.description, line.unitPriceInclMinor, line.artGroupId);
    for (const option of line.options) push(option.artId, option.description, option.deltaInclMinor, null);
  }
  return out;
}

/**
 * Minor units (øre) -> SAF-T `Amount6decimals` TEXT in major units: 4500n -> `'45.000000'` (D-414).
 *
 * Exact integer arithmetic, never a float (C7). The till sells DKK only, whose minor unit is 1/100;
 * that is the same assumption `orderTotals` and the receipt make. Six decimals always, so the text is
 * the one `numeric(24,6)` reads back and the payload and the column agree byte for byte.
 */
export function ppuText(unitInclMinor: MinorUnits): string {
  if (!isMagnitude(unitInclMinor)) {
    throw new TypeError(`unitInclMinor must be a non-negative bigint (minor units), got ${String(unitInclMinor)}`);
  }
  const major = unitInclMinor / 100n;
  const cents = (unitInclMinor % 100n).toString().padStart(2, '0');
  return `${major.toString()}.${cents}0000`;
}

export function orderTotals(lines: readonly OrderLine[]): OrderTotals {
  let inclMinor = 0n;
  let exMinor = 0n;
  for (const line of toFinaliseLines(lines)) {
    inclMinor += line.lineAmntInMinor;
    exMinor += line.lineAmntExMinor;
  }
  return { inclMinor, exMinor };
}
