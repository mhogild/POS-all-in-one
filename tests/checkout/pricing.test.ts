/**
 * U-K1 — pricing and the line snapshot (PLAN §3; SPEC AC-3, AC-4; review F1).
 *
 * Pure: a hand-built till view, no DB. `assertVatMatchesRate` is finaliseSale's own §7.11 ingress
 * check, so a line that passes here passes the same rule at finalisation.
 */
import { describe, expect, it } from 'vitest';

import type { TillModifierGroup, TillOption, TillProduct, TillVariant, TillView } from '../../src/catalogue/types';
import { CheckoutError, type CheckoutErrorCode } from '../../src/checkout/errors';
import {
  applyChange, exclusiveAtLineLevel, JOURNAL_LINES_MAX, orderTotals, ppuText, snapshotLine, toFinaliseLines,
} from '../../src/checkout/pricing';
import { ORDER_LINES_MAX, type AddLineRequest, type OrderLine } from '../../src/checkout/types';
import { assertVatMatchesRate } from '../../src/core/finalise';
import { buildTaxRule } from '../../src/core/tax';

const MOMS25 = buildTaxRule({ label: 'Moms 25%', rateBasisPoints: 2500n, vatCode: '1' });
const MOMS0 = buildTaxRule({ label: 'Moms 0%', rateBasisPoints: 0n, vatCode: '0' });
const GROUP_ID = `G${'a'.repeat(32)}`;

function variant(productId: string, variantId: string, artId: string, description: string, price: bigint, taxRule = MOMS25): TillVariant {
  return {
    variantId, productId, categoryId: 'cat-1', artGroupId: GROUP_ID, artId, description, axisValues: [],
    unitPriceInclMinor: price, vatCode: taxRule === MOMS25 ? '1' : '0', taxRule, axisValueIds: [],
  };
}

function option(groupId: string, optionId: string, name: string, delta: bigint, extra: Partial<TillOption> = {}): TillOption {
  return { optionId, groupId, artId: `A-${optionId}`, name, deltaInclMinor: delta, shortLabel: null, available: true, receiptName: name, ...extra };
}

function group(groupId: string, name: string, min: number, max: number | null, options: TillOption[], extra: Partial<TillModifierGroup> = {}): TillModifierGroup {
  return {
    groupId, name, min, max, options, kind: 'modifier', presentation: 'standard',
    select: max === 1 ? 'single' : 'multi', required: min >= 1, defaultOptionIds: [], ...extra,
  };
}

function product(productId: string, name: string, variants: TillVariant[], modifierGroups: TillModifierGroup[] = [], available = true): TillProduct {
  return {
    productId, categoryId: 'cat-1', name, variants, modifierGroups, shortLabel: null, available, axes: [],
    defaultVariantId: variants[0]!.variantId, basePriceInclMinor: variants[0]!.unitPriceInclMinor,
  };
}

// Latte: milk is a required 1/1 group with NO default (hand-off e); extras is 0..unbounded.
const milk = group('g-milk', 'Mælk', 1, 1, [
  option('g-milk', 'o-havre', 'Havremælk', 500n),
  option('g-milk', 'o-laktosefri', 'Laktosefri', 0n),
  option('g-milk', 'o-soja', 'Sojamælk', 500n, { available: false }),
]);
const extras = group('g-extra', 'Ekstra', 0, null, [
  option('g-extra', 'o-shot', 'Ekstra shot', 600n),
  option('g-extra', 'o-sirup', 'Vaniljesirup', 400n),
]);
const latte = product('p-latte', 'Latte', [
  variant('p-latte', 'v-lille', 'A-lille', 'Latte, Lille', 3500n),
  variant('p-latte', 'v-stor', 'A-stor', 'Latte, Stor', 4500n),
], [milk, extras]);
const removal = group('g-fjern', 'Fjern', 0, null, [
  option('g-fjern', 'o-log', 'Løg', 0n, { receiptName: 'Uden Løg', shortLabel: '−løg' }),
], { presentation: 'removal' });
const sandwich = product('p-sandwich', 'Sandwich', [variant('p-sandwich', 'v-sandwich', 'A-sandwich', 'Sandwich', 6500n)], [removal]);
const vand = product('p-vand', 'Vand', [variant('p-vand', 'v-vand', 'A-vand', 'Vand', 999n)]);
const kage = product('p-kage', 'Kage', [variant('p-kage', 'v-kage', 'A-kage', 'Kage', 3000n)], [], false);
const avis = product('p-avis', 'Avis', [variant('p-avis', 'v-avis', 'A-avis', 'Avis', 4000n, MOMS0)]);

const VIEW: TillView = {
  companyId: 'company-1', currency: 'DKK',
  categories: [{ categoryId: 'cat-1', artGroupId: GROUP_ID, name: 'Menu', products: [latte, sandwich, vand, kage, avis], shortLabel: null }],
};

function req(productId: string, variantId: string, optionIds: string[] = [], quantity = 1): AddLineRequest {
  return { productId, variantId, optionIds, quantity };
}

function refusal(fn: () => unknown): CheckoutError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(CheckoutError);
    return error as CheckoutError;
  }
  throw new Error('expected a CheckoutError');
}

function expectCode(fn: () => unknown, code: CheckoutErrorCode): CheckoutError {
  const error = refusal(fn);
  expect(error.code).toBe(code);
  expect(error.messageDa.length).toBeGreaterThan(0);
  return error;
}

describe('AC-3: line amounts at line level (CONTRACT §7.11)', () => {
  it('50 × 9,99 kr at 25 % gives in 49 950 and ex 39 960, inside finaliseSale\'s VAT window', () => {
    const [line] = toFinaliseLines([snapshotLine(VIEW, req('p-vand', 'v-vand', [], 50), 'ol-1')]);
    expect(line).toMatchObject({ lineAmntInMinor: 49_950n, lineAmntExMinor: 39_960n, qnt: '50.000000' });
    expect(() => assertVatMatchesRate(line!, MOMS25.rateBasisPoints, 'line')).not.toThrow();
    // The per-unit route (799 × 50) is exactly what §7.11 refuses.
    expect(() => assertVatMatchesRate({ lineAmntInMinor: 49_950n, lineAmntExMinor: 39_950n }, '2500', 'line')).toThrow();
  });

  it('exclusiveAtLineLevel rounds half-up once, and 0 % is the identity', () => {
    expect(exclusiveAtLineLevel(999n, MOMS25)).toBe(799n);          // 799.2
    expect(exclusiveAtLineLevel(1_000_625n, MOMS25)).toBe(800_500n); // exact
    expect(exclusiveAtLineLevel(5n, MOMS25)).toBe(4n);               // 4.0
    expect(exclusiveAtLineLevel(3n, MOMS25)).toBe(2n);               // 2.4
    expect(exclusiveAtLineLevel(1_250_000_000_000_000_003n, MOMS25)).toBe(1_000_000_000_000_000_002n); // .4, no float
    expect(exclusiveAtLineLevel(4000n, MOMS0)).toBe(4000n);
    expect(exclusiveAtLineLevel(0n, MOMS25)).toBe(0n);
    const moms10 = buildTaxRule({ label: 'Moms 10%', rateBasisPoints: 1000n }); // odd-step divisor 11000
    expect(exclusiveAtLineLevel(6n, moms10)).toBe(5n);                          // 5.45
    expect(() => exclusiveAtLineLevel(-1n, MOMS25)).toThrow(TypeError);
    expect(() => exclusiveAtLineLevel(1n, { ...MOMS25, rateBasisPoints: '25.00' })).toThrow(TypeError);
  });

  it('an exact half rounds up', () => {
    // At 100 % (divisor 20000) incl 1 -> 0.5 exactly -> 1, and incl 3 -> 1.5 -> 2.
    const double = buildTaxRule({ label: 'x', rateBasisPoints: 10_000n });
    expect(exclusiveAtLineLevel(1n, double)).toBe(1n);
    expect(exclusiveAtLineLevel(3n, double)).toBe(2n);
  });

  it('an option line carries receiptName and NOTHING else (a removal option prints "Uden Løg")', () => {
    const line = snapshotLine(VIEW, req('p-sandwich', 'v-sandwich', ['o-log']), 'ol-1');
    expect(line.options).toEqual([{ optionId: 'o-log', groupId: 'g-fjern', artId: 'A-o-log', description: 'Uden Løg', deltaInclMinor: 0n }]);
    const lines = toFinaliseLines([line]);
    expect(lines.map((l) => l.description)).toEqual(['Sandwich', 'Uden Løg']);
    expect(lines[1]).toMatchObject({ lineAmntInMinor: 0n, lineAmntExMinor: 0n }); // zero delta is its own line (D-160)
  });
});

describe('D-419 line mechanics', () => {
  const lines: OrderLine[] = [
    snapshotLine(VIEW, req('p-latte', 'v-stor', ['o-shot', 'o-havre', 'o-sirup'], 2), 'ol-1'),
    snapshotLine(VIEW, req('p-avis', 'v-avis'), 'ol-2'),
  ];

  it('snapshots price, rule, artId and artGroupId; options sorted by group link order, then option order', () => {
    expect(lines[0]).toMatchObject({
      orderLineId: 'ol-1', productId: 'p-latte', variantId: 'v-stor', artId: 'A-stor', artGroupId: GROUP_ID,
      description: 'Latte, Stor', unitPriceInclMinor: 4500n, taxRule: MOMS25, quantity: 2,
    });
    expect(lines[0]!.options.map((o) => o.optionId)).toEqual(['o-havre', 'o-shot', 'o-sirup']);
  });

  it('variant line, then one per option; nr 1…n across the sale, lineId L<nr>, qnt <q>.000000, the variant\'s rule', () => {
    const out = toFinaliseLines(lines);
    expect(out.map((l) => [l.nr, l.lineId, l.lineType, l.artId, l.qnt, l.lineAmntInMinor, l.lineAmntExMinor])).toEqual([
      ['1', 'L1', 'article', 'A-stor', '2.000000', 9000n, 7200n],
      ['2', 'L2', 'article', 'A-o-havre', '2.000000', 1000n, 800n],
      ['3', 'L3', 'article', 'A-o-shot', '2.000000', 1200n, 960n],
      ['4', 'L4', 'article', 'A-o-sirup', '2.000000', 800n, 640n],
      ['5', 'L5', 'article', 'A-avis', '1.000000', 4000n, 4000n],
    ]);
    expect(out.slice(0, 4).every((l) => l.taxRule === MOMS25)).toBe(true); // D-157
    expect(out[4]!.taxRule).toBe(MOMS0);
    for (const l of out) assertVatMatchesRate(l, (l.taxRule as typeof MOMS25).rateBasisPoints, l.lineId);
  });

  it('U-K6: ppu is the VAT-inclusive unit price as sold (D-414), artGroupId on the variant line only (D-161)', () => {
    const out = toFinaliseLines(lines);
    expect(out.map((l) => [l.artId, l.artGroupId, l.ppu])).toEqual([
      ['A-stor', GROUP_ID, '45.000000'],
      ['A-o-havre', null, '5.000000'],
      ['A-o-shot', null, '6.000000'],
      ['A-o-sirup', null, '4.000000'],
      ['A-avis', GROUP_ID, '40.000000'],
    ]);
    // lineAmntIn = ppu × qnt, EXACTLY, on every journal line: micro-units × micro-units = 10^12 scale,
    // and lineAmntIn (øre) is 10^-2 of a major unit, so it scales by 10^10.
    const micro = (text: string): bigint => {
      const [whole = '', frac = ''] = text.split('.');
      return BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, '0'));
    };
    for (const l of out) expect(micro(l.ppu!) * micro(l.qnt!)).toBe(l.lineAmntInMinor * 10_000_000_000n);
  });

  it('U-K6: ppuText is exact six-decimal major-unit text, never a float', () => {
    expect(ppuText(0n)).toBe('0.000000');
    expect(ppuText(5n)).toBe('0.050000');
    expect(ppuText(4500n)).toBe('45.000000');
    expect(ppuText(12_345n)).toBe('123.450000');
    expect(ppuText(9_007_199_254_740_993n)).toBe('90071992547409.930000');
    expect(() => ppuText(-1n)).toThrow(TypeError);
    expect(() => ppuText(4500 as unknown as bigint)).toThrow(TypeError);
  });

  it('orderTotals is Σ toFinaliseLines, exactly; an empty order is zero', () => {
    const out = toFinaliseLines(lines);
    expect(orderTotals(lines)).toEqual({
      inclMinor: out.reduce((s, l) => s + l.lineAmntInMinor, 0n),
      exMinor: out.reduce((s, l) => s + l.lineAmntExMinor, 0n),
    });
    expect(orderTotals(lines)).toEqual({ inclMinor: 16_000n, exMinor: 13_600n });
    expect(orderTotals([])).toEqual({ inclMinor: 0n, exMinor: 0n });
  });

  it('the snapshot does not move when the view changes later', () => {
    const line = snapshotLine(VIEW, req('p-vand', 'v-vand'), 'ol-1');
    (vand.variants[0] as { unitPriceInclMinor: bigint }).unitPriceInclMinor = 1500n;
    try {
      expect(toFinaliseLines([line])[0]!.lineAmntInMinor).toBe(999n);
      expect(applyChange(VIEW, line, { quantity: 3 }).unitPriceInclMinor).toBe(999n); // quantity keeps the snapshot
    } finally {
      (vand.variants[0] as { unitPriceInclMinor: bigint }).unitPriceInclMinor = 999n;
    }
  });
});

describe('AC-4 and the refusals', () => {
  it('a sparse tuple (no emitted variant, so no id) is UNKNOWN_VARIANT; so is another product\'s variant', () => {
    expectCode(() => snapshotLine(VIEW, req('p-latte', 'v-mellem', ['o-havre']), 'x'), 'UNKNOWN_VARIANT');
    expectCode(() => snapshotLine(VIEW, req('p-latte', 'v-vand', ['o-havre']), 'x'), 'UNKNOWN_VARIANT');
  });

  it('a required 1/1 group with no default and nothing chosen is INVALID_SELECTION (defaults never injected)', () => {
    const error = expectCode(() => snapshotLine(VIEW, req('p-latte', 'v-lille'), 'x'), 'INVALID_SELECTION');
    expect(error.messageDa).toBe('Vælg præcis ét tilvalg.');
    const withDefault: TillView = { ...VIEW, categories: [{ ...VIEW.categories[0]!, products: [
      product('p-latte', 'Latte', latte.variants as TillVariant[], [{ ...milk, defaultOptionIds: ['o-havre'] }]),
    ] }] };
    expectCode(() => snapshotLine(withDefault, req('p-latte', 'v-lille'), 'x'), 'INVALID_SELECTION');
  });

  it('two in a 1/1 group, or one chosen twice, is INVALID_SELECTION with selection.ts\'s Danish', () => {
    expect(expectCode(() => snapshotLine(VIEW, req('p-latte', 'v-lille', ['o-havre', 'o-laktosefri']), 'x'), 'INVALID_SELECTION').messageDa)
      .toBe('Vælg præcis ét tilvalg.');
    expect(expectCode(() => snapshotLine(VIEW, req('p-latte', 'v-lille', ['o-havre', 'o-shot', 'o-shot']), 'x'), 'INVALID_SELECTION').messageDa)
      .toBe('Det samme tilvalg er valgt mere end én gang.');
  });

  it('an unknown or foreign option id is UNKNOWN_OPTION; an unavailable one is OPTION_UNAVAILABLE', () => {
    expectCode(() => snapshotLine(VIEW, req('p-latte', 'v-lille', ['o-havre', 'o-nope']), 'x'), 'UNKNOWN_OPTION');
    expectCode(() => snapshotLine(VIEW, req('p-latte', 'v-lille', ['o-havre', 'o-log']), 'x'), 'UNKNOWN_OPTION'); // Sandwich's
    expectCode(() => snapshotLine(VIEW, req('p-latte', 'v-lille', [42 as unknown as string]), 'x'), 'UNKNOWN_OPTION');
    expectCode(() => snapshotLine(VIEW, req('p-latte', 'v-lille', ['o-soja']), 'x'), 'OPTION_UNAVAILABLE');
  });

  it('precedence: a selection error in the group wins over an unavailable option in it', () => {
    expectCode(() => snapshotLine(VIEW, req('p-latte', 'v-lille', ['o-soja', 'o-havre']), 'x'), 'INVALID_SELECTION');
  });

  it('an unknown product is UNKNOWN_PRODUCT; an unavailable one is PRODUCT_UNAVAILABLE', () => {
    expectCode(() => snapshotLine(VIEW, req('p-nope', 'v-vand'), 'x'), 'UNKNOWN_PRODUCT');
    expectCode(() => snapshotLine(VIEW, req('p-kage', 'v-kage'), 'x'), 'PRODUCT_UNAVAILABLE');
  });

  it.each([0, 100, 1.5, -1, Number.NaN, '2' as unknown as number])('quantity %s is INVALID_QUANTITY', (quantity) => {
    expectCode(() => snapshotLine(VIEW, req('p-vand', 'v-vand', [], quantity), 'x'), 'INVALID_QUANTITY');
  });

  it('quantity 1 and 99 are accepted', () => {
    expect(snapshotLine(VIEW, req('p-vand', 'v-vand', [], 99), 'x').quantity).toBe(99);
    expect(snapshotLine(VIEW, req('p-vand', 'v-vand', [], 1), 'x').quantity).toBe(1);
  });

  it('a negative price or delta in the view is refused as INVALID_SELECTION (a C line is a magnitude)', () => {
    const bad: TillView = { ...VIEW, categories: [{ ...VIEW.categories[0]!, products: [
      product('p-neg', 'Neg', [variant('p-neg', 'v-neg', 'A-neg', 'Neg', -1n)]),
      product('p-negopt', 'NegOpt', [variant('p-negopt', 'v-negopt', 'A-negopt', 'NegOpt', 100n)],
        [group('g-neg', 'Neg', 0, null, [option('g-neg', 'o-neg', 'Rabat', -100n)])]),
    ] }] };
    expectCode(() => snapshotLine(bad, req('p-neg', 'v-neg'), 'x'), 'INVALID_SELECTION');
    expectCode(() => snapshotLine(bad, req('p-negopt', 'v-negopt', ['o-neg']), 'x'), 'INVALID_SELECTION');
  });
});

describe('applyChange', () => {
  const base = snapshotLine(VIEW, req('p-latte', 'v-lille', ['o-havre']), 'ol-7');

  it('a variant change re-snapshots price, rule and artId under the same orderLineId', () => {
    const changed = applyChange(VIEW, base, { variantId: 'v-stor' });
    expect(changed).toMatchObject({ orderLineId: 'ol-7', variantId: 'v-stor', artId: 'A-stor', unitPriceInclMinor: 4500n, description: 'Latte, Stor', quantity: 1 });
    expect(changed.options.map((o) => o.optionId)).toEqual(['o-havre']);
    const zeroRated = { ...base, taxRule: MOMS0 };
    expect(applyChange(VIEW, zeroRated, { variantId: 'v-lille' }).taxRule).toBe(MOMS25);
  });

  it('an option change replaces the selection exactly and is validated like an add', () => {
    expect(applyChange(VIEW, base, { optionIds: ['o-laktosefri', 'o-shot'] }).options.map((o) => o.optionId)).toEqual(['o-laktosefri', 'o-shot']);
    expectCode(() => applyChange(VIEW, base, { optionIds: [] }), 'INVALID_SELECTION');
    expectCode(() => applyChange(VIEW, base, { variantId: 'v-mellem' }), 'UNKNOWN_VARIANT');
  });

  it('a quantity change keeps the snapshot and validates the quantity', () => {
    expect(applyChange(VIEW, base, { quantity: 5 })).toEqual({ ...base, quantity: 5 });
    expectCode(() => applyChange(VIEW, base, { quantity: 0 }), 'INVALID_QUANTITY');
  });

  it('an empty change is a caller bug', () => {
    expect(() => applyChange(VIEW, base, {})).toThrow(TypeError);
  });
});

describe('TOO_MANY_LINES', () => {
  const one = snapshotLine(VIEW, req('p-vand', 'v-vand'), 'x');

  it(`more than ORDER_LINES_MAX (${ORDER_LINES_MAX}) order lines is refused`, () => {
    expect(toFinaliseLines(Array(ORDER_LINES_MAX).fill(one))).toHaveLength(ORDER_LINES_MAX);
    expectCode(() => toFinaliseLines(Array(ORDER_LINES_MAX + 1).fill(one)), 'TOO_MANY_LINES');
    expectCode(() => orderTotals(Array(ORDER_LINES_MAX + 1).fill(one)), 'TOO_MANY_LINES');
  });

  it('one line whose 1 + options exceeds JOURNAL_LINES_MAX is refused at snapshot', () => {
    const build = (n: number): TillView => {
      const opts = Array.from({ length: n }, (_, i) => option('g-huge', `o-${i}`, `Top ${i}`, 1n));
      return { ...VIEW, categories: [{ ...VIEW.categories[0]!, products: [
        product('p-huge', 'Huge', [variant('p-huge', 'v-huge', 'A-huge', 'Huge', 100n)], [group('g-huge', 'Top', 0, null, opts)]),
      ] }] };
    };
    const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `o-${i}`);
    expect(snapshotLine(build(JOURNAL_LINES_MAX - 1), req('p-huge', 'v-huge', ids(JOURNAL_LINES_MAX - 1)), 'x').options).toHaveLength(JOURNAL_LINES_MAX - 1);
    expectCode(() => snapshotLine(build(JOURNAL_LINES_MAX), req('p-huge', 'v-huge', ids(JOURNAL_LINES_MAX)), 'x'), 'TOO_MANY_LINES');
  });

  it(`more than JOURNAL_LINES_MAX (${JOURNAL_LINES_MAX}) journal lines, options included, is refused`, () => {
    const opts = Array.from({ length: 20 }, (_, i) => option('g-many', `o-${i}`, `Top ${i}`, 10n));
    const many: TillView = { ...VIEW, categories: [{ ...VIEW.categories[0]!, products: [
      product('p-many', 'Many', [variant('p-many', 'v-many', 'A-many', 'Many', 100n)], [group('g-many', 'Top', 0, null, opts)]),
    ] }] };
    const big = snapshotLine(many, req('p-many', 'v-many', opts.map((o) => o.optionId)), 'x'); // 21 journal lines
    const fits = Math.floor(JOURNAL_LINES_MAX / 21);                                           // 47 × 21 = 987
    expect(toFinaliseLines([...Array(fits).fill(big), ...Array(JOURNAL_LINES_MAX - fits * 21).fill(one)])).toHaveLength(JOURNAL_LINES_MAX);
    expectCode(() => toFinaliseLines([...Array(fits).fill(big), ...Array(JOURNAL_LINES_MAX - fits * 21 + 1).fill(one)]), 'TOO_MANY_LINES');
  });
});
