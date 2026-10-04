/**
 * The till-view contract — item 3 (menu & catalogue), build unit U-C1.
 *
 * FROZEN. Transcribed verbatim from `.planning/menu-catalogue/PLAN.md` §2.2. Item 4 consumes these
 * types; U-C2…U-C4 implement against them. A unit that needs a change here STOPS and escalates to
 * tech-lead — adding a field, renaming one or loosening a type is a contract change, not an edit.
 *
 * Money is `MinorUnits` (bigint øre, VAT-inclusive, AC-7). `taxRule` is a BUILT `TaxRuleV1` — the type
 * `finaliseSale` asserts — with `vatCode` set (D-166), and it is also the rule of every option line sold
 * with the variant (D-157). `artGroupId` is the category's system-assigned `'G'` + 32 hex, never its
 * uuid (D-161).
 *
 * ADDITIVE FIELDS (U-C7): the `shortLabel`, `available`, `axes`, `defaultVariantId`,
 * `basePriceInclMinor`, `axisValueIds`, `kind`, `presentation`, `select`, `required`,
 * `defaultOptionIds` and `receiptName` fields, and the `GroupPresentation`, `TillAxis` and
 * `TillAxisValue` types, are transcribed from `.planning/menu-catalogue/RECONCILE-PROTO.md` §6.2
 * (D-380, D-381). Same freeze rule. `shortLabel` is tile and chip text ONLY: it never reaches
 * `description`, `receiptName` or `listArticles` (D-378). `receiptName` is the ONLY source item 4 may
 * use for an option line's description (D-381).
 */
import type { MinorUnits } from '../contract/types';
import type { TaxRuleV1 } from '../core/tax';

export type VatClassCode = '1' | '0';

export type GroupPresentation = 'standard' | 'removal';

export interface VatClass {
  readonly vatCode: VatClassCode;          // internal code: ctLine/vat/vatCode -> vatCodeDetails
  readonly standardVatCode: '1' | '0';     // code list v1.3.0 §3
  readonly rateBasisPoints: bigint;        // 2500n | 0n
  readonly label: string;                  // 'Moms 25%' | 'Moms 0%'
  readonly provisional: boolean;           // true for '0' (D-158, Q-S5-1)
}

/** max === null means unbounded. */
export interface ModifierRule { readonly min: number; readonly max: number | null; }

export interface TillView {
  readonly companyId: string;
  readonly currency: 'DKK';
  readonly categories: readonly TillCategory[];
}
export interface TillCategory {
  readonly categoryId: string;
  readonly artGroupId: string;             // -> SAF-T basics type 04 (D-161); NOT the uuid
  readonly name: string;
  readonly products: readonly TillProduct[];
  readonly shortLabel: string | null;
}
export interface TillProduct {
  readonly productId: string;
  readonly categoryId: string;
  readonly name: string;
  readonly variants: readonly TillVariant[];            // >= 1
  readonly modifierGroups: readonly TillModifierGroup[];
  readonly shortLabel: string | null;
  readonly available: boolean;
  readonly axes: readonly TillAxis[];              // axis_position order; [] for a no-axis product
  readonly defaultVariantId: string;               // always one of `variants`
  readonly basePriceInclMinor: MinorUnits;         // default variant + Σ default option deltas
}
export interface TillAxis {
  readonly kind: 'variant';                        // D-381
  readonly axisId: string;
  readonly name: string;                           // "Størrelse"
  readonly position: 1 | 2 | 3;
  readonly values: readonly TillAxisValue[];       // active, used by >= 1 emitted variant, in order; exactly one isDefault
}
export interface TillAxisValue {
  readonly valueId: string;
  readonly name: string;
  readonly shortLabel: string | null;
  readonly isDefault: boolean;
}
export interface TillVariant {
  readonly variantId: string;
  readonly productId: string;
  readonly categoryId: string;
  readonly artGroupId: string;
  readonly artId: string;
  readonly description: string;            // "Latte, Stor"; <= 255
  readonly axisValues: readonly string[];  // in axis_position order; [] for a no-axis product
  readonly unitPriceInclMinor: MinorUnits;
  readonly vatCode: VatClassCode;          // effective: variant override ?? product class
  readonly taxRule: TaxRuleV1;             // built by buildTaxRule, vatCode set; ALSO the rule of every option line sold with it (D-157)
  readonly axisValueIds: readonly string[];  // aligned with TillProduct.axes
}
export interface TillModifierGroup {
  readonly groupId: string;
  readonly name: string;
  readonly min: number;
  readonly max: number | null;
  readonly options: readonly TillOption[]; // >= 1, active only, in order
  readonly kind: 'modifier';                       // D-381
  readonly presentation: GroupPresentation;        // fixed at create (D-381)
  readonly select: 'single' | 'multi';             // max === 1
  readonly required: boolean;                      // min >= 1
  readonly defaultOptionIds: readonly string[];    // 0 or 1; flagged-else-first active AND available (1/1 only); [] + required => item 4 forces a tap
}
export interface TillOption {
  readonly optionId: string;
  readonly groupId: string;
  readonly artId: string;
  readonly name: string;
  readonly deltaInclMinor: MinorUnits;
  readonly shortLabel: string | null;
  readonly available: boolean;
  readonly receiptName: string;                    // 'Uden ' + name for removal groups, else name; item 4 snapshots THIS
}

export interface ArticleRow {
  readonly artId: string;
  readonly kind: 'variant' | 'option';
  readonly description: string;            // current; product name + values, or option name
  readonly categoryId: string | null;      // null for options
  readonly artGroupId: string | null;      // null for options
  readonly createdAt: Date;                // item 16 renders dateOfEntry (Copenhagen date)
  readonly archived: boolean;
}

export interface PriceHistoryRow {
  readonly seq: bigint;
  readonly amountInclMinor: MinorUnits;
  readonly recordedAt: Date;
}

/** Shape the selection validator needs; a TillModifierGroup satisfies it. */
export interface SelectionRuleSource {
  readonly min: number;
  readonly max: number | null;
  readonly options: readonly { readonly optionId: string }[];
}
export type SelectionResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: 'BELOW_MIN' | 'ABOVE_MAX' | 'DUPLICATE_OPTION' | 'UNKNOWN_OPTION'; readonly messageDa: string };
