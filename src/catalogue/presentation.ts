/**
 * Till presentation helpers — item 3, build unit U-C7. Pure. Signatures FROZEN
 * (`.planning/menu-catalogue/RECONCILE-PROTO.md` §6.3; D-374, D-378, D-379, D-381).
 *
 *  * SHORT LABELS are tile and chip text only. They go through the same `normaliseName` rule as names
 *    (so U+00AD and every other receipt-forbidden character is refused, D-378), bounded by
 *    `SHORT_LABEL_MAX`, and they NEVER feed a till description, a `receiptName` or `listArticles`.
 *  * REMOVAL TEXT is composed here, once: `receiptNameFor('removal', 'Løg')` is "Uden Løg". The till
 *    view and `listArticles` both call it, so the two cannot drift (D-379). Item 4 copies the till
 *    view's `receiptName` onto the sale line, which is what keeps a sold line's text a snapshot (C7).
 *  * TILE LIMIT is a warning only: no service ever refuses a 13th product (AC-33).
 */
import type { GroupPresentation, TillCategory } from './types';

export const SHORT_LABEL_MAX = { product: 14, category: 12, axisValue: 12, option: 12 } as const;
export const TILL_TILES_PER_CATEGORY = 12;
export const REMOVAL_PREFIX_DA = 'Uden ';

/** The text an option line carries: "Uden " + name for a removal group, else the name. */
export function receiptNameFor(presentation: GroupPresentation, optionName: string): string {
  return presentation === 'removal' ? `${REMOVAL_PREFIX_DA}${optionName}` : optionName;
}

/** True when the category holds more active products than one till page shows (warning only). */
export function isOverTileLimit(category: TillCategory): boolean {
  return category.products.length > TILL_TILES_PER_CATEGORY;
}
