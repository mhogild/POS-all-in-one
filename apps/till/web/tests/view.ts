// A hand-built till view for the jsdom tests: the shapes the seed does NOT have — a sparse two-axis
// grid and a required group with no default — plus a plain product. Not a test file.
import type { TillModifierGroup, TillOption, TillProduct, TillVariant, TillView } from '../../../../src/catalogue/types';
import type { TaxRuleV1 } from '../../../../src/core/tax';

const MOMS25: TaxRuleV1 = { schemaVersion: 1, label: 'Moms 25%', rateBasisPoints: '2500', vatCode: '1' } as TaxRuleV1;
const CAT = 'cat-1';

function variant(productId: string, id: string, description: string, price: bigint, axisValueIds: string[] = []): TillVariant {
  return {
    variantId: id, productId, categoryId: CAT, artGroupId: 'G1', artId: `A-${id}`, description, axisValues: [],
    unitPriceInclMinor: price, vatCode: '1', taxRule: MOMS25, axisValueIds,
  };
}
function option(groupId: string, id: string, name: string, delta: bigint, available = true): TillOption {
  return { optionId: id, groupId, artId: `A-${id}`, name, deltaInclMinor: delta, shortLabel: null, available, receiptName: name };
}
function group(id: string, name: string, min: number, max: number | null, options: TillOption[], defaults: string[] = []): TillModifierGroup {
  return { groupId: id, name, min, max, options, kind: 'modifier', presentation: 'standard', select: max === 1 ? 'single' : 'multi', required: min >= 1, defaultOptionIds: defaults };
}
function product(id: string, name: string, variants: TillVariant[], groups: TillModifierGroup[] = [], axes: TillProduct['axes'] = []): TillProduct {
  return {
    productId: id, categoryId: CAT, name, variants, modifierGroups: groups, shortLabel: null, available: true, axes,
    defaultVariantId: variants[0]!.variantId, basePriceInclMinor: variants[0]!.unitPriceInclMinor,
  };
}
const value = (valueId: string, name: string, isDefault = false) => ({ valueId, name, shortLabel: null, isDefault });

// Iste: Størrelse × Is, where "Stor + Med is" was never made (a sparse tuple).
const iste = product('p-iste', 'Iste', [
  variant('p-iste', 'v-ll', 'Iste, Lille, Uden is', 3000n, ['s-lille', 'i-uden']),
  variant('p-iste', 'v-lm', 'Iste, Lille, Med is', 3200n, ['s-lille', 'i-med']),
  variant('p-iste', 'v-sl', 'Iste, Stor, Uden is', 4000n, ['s-stor', 'i-uden']),
], [], [
  { kind: 'variant', axisId: 'ax-s', name: 'Størrelse', position: 1, values: [value('s-lille', 'Lille', true), value('s-stor', 'Stor')] },
  { kind: 'variant', axisId: 'ax-i', name: 'Is', position: 2, values: [value('i-uden', 'Uden is', true), value('i-med', 'Med is')] },
]);

// Latte: Mælk is required 1/1 with NO default (hand-off e); Ekstra is 0..2.
const latte = product('p-latte', 'Latte', [variant('p-latte', 'v-latte', 'Latte', 4000n)], [
  group('g-milk', 'Mælk', 1, 1, [option('g-milk', 'o-havre', 'Havre', 500n), option('g-milk', 'o-soja', 'Soja', 500n, false)]),
  group('g-extra', 'Ekstra', 0, 2, [option('g-extra', 'o-shot', 'Shot', 600n), option('g-extra', 'o-van', 'Vanilje', 500n), option('g-extra', 'o-kar', 'Karamel', 500n)]),
]);

const cola = product('p-cola', 'Cola', [variant('p-cola', 'v-cola', 'Cola', 2800n)]);
// An øre price, so a cash sale has something to round (D-402).
const kage = product('p-kage', 'Kage', [variant('p-kage', 'v-kage', 'Kage', 2725n)]);

export const TEST_VIEW: TillView = {
  companyId: 'c-1',
  currency: 'DKK',
  categories: [{ categoryId: CAT, artGroupId: 'G1', name: 'Drikke', shortLabel: null, products: [iste, latte, cola, kage] }],
};
