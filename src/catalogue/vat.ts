/**
 * The two VAT classes — item 3, build unit U-C1. FROZEN (PLAN §2.3, AC-10, D-162).
 *
 * A code constant, not a table: a global class table would break tenant isolation (AC-11) and a
 * per-company one would drift between tenants. No function writes a rate or a label. The DB holds
 * the same set by `CHECK (vat_code IN ('1', '0'))` on `catalogue_product` and `catalogue_variant`.
 *
 * `vatCode` is the INTERNAL code (`ctLine/vat/vatCode`, a pointer into `vatCodeDetails`);
 * `standardVatCode` is the code-list v1.3.0 §3 value that `vatCodeDetails` row will carry. Two values
 * because one is a pointer and the other is what it points at (the CLAUDE.md pointer lesson).
 *
 * `'0'` is PROVISIONAL (D-158, Q-S5-1): its label and its use are not settled with an advisor.
 */
import { buildTaxRule, type TaxRuleV1 } from '../core/tax';
import { CatalogueError } from './errors';
import type { VatClass, VatClassCode } from './types';

export const VAT_CLASSES: Readonly<Record<VatClassCode, VatClass>> = Object.freeze({
  '1': Object.freeze({
    vatCode: '1',
    standardVatCode: '1',
    rateBasisPoints: 2500n,
    label: 'Moms 25%',
    provisional: false,
  }),
  '0': Object.freeze({
    vatCode: '0',
    standardVatCode: '0',
    rateBasisPoints: 0n,
    label: 'Moms 0%',
    provisional: true,
  }),
} satisfies Record<VatClassCode, VatClass>);

export const DEFAULT_VAT_CODE: VatClassCode = '1';

export function isVatClassCode(value: unknown): value is VatClassCode {
  return value === '1' || value === '0';
}

/**
 * The `TaxRuleV1` a line of this class carries: `buildTaxRule({ label, rateBasisPoints, vatCode })`.
 * Every emitted rule sets `vatCode` (AC-10). A fresh object per call, so no caller can alter the
 * rule another caller receives.
 */
export function taxRuleFor(code: VatClassCode): TaxRuleV1 {
  if (!isVatClassCode(code)) {
    throw new CatalogueError(
      'INVALID_VAT_CLASS',
      'Ukendt momsklasse. Vælg Moms 25% eller Moms 0%.',
      `taxRuleFor: ${JSON.stringify(code)} is not a VAT class code ('1' | '0')`,
    );
  }
  const vatClass = VAT_CLASSES[code];
  return buildTaxRule({
    label: vatClass.label,
    rateBasisPoints: vatClass.rateBasisPoints,
    vatCode: vatClass.vatCode,
  });
}
