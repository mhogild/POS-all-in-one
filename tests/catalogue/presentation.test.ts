/**
 * U-C7 — the pure presentation helpers (RECONCILE-PROTO §6.3; AC-27, AC-30, AC-33).
 */
import { describe, expect, it } from 'vitest';

import * as barrel from '../../src/catalogue/index';
import {
  isOverTileLimit,
  receiptNameFor,
  REMOVAL_PREFIX_DA,
  SHORT_LABEL_MAX,
  TILL_TILES_PER_CATEGORY,
} from '../../src/catalogue/presentation';
import type { TillCategory, TillProduct } from '../../src/catalogue/types';

function categoryWith(n: number): TillCategory {
  const products = Array.from({ length: n }, (_, i) => ({ productId: `p${i}` }) as unknown as TillProduct);
  return { categoryId: 'c', artGroupId: `G${'0'.repeat(32)}`, name: 'Kage', products, shortLabel: null };
}

describe('SHORT_LABEL_MAX', () => {
  it('is product 14, category / axis value / option 12 (AC-27)', () => {
    expect(SHORT_LABEL_MAX).toEqual({ product: 14, category: 12, axisValue: 12, option: 12 });
  });
});

describe('receiptNameFor (AC-30, D-379)', () => {
  it('prefixes "Uden " for a removal group and returns the plain name otherwise', () => {
    expect(REMOVAL_PREFIX_DA).toBe('Uden ');
    expect(receiptNameFor('removal', 'Løg')).toBe('Uden Løg');
    expect(receiptNameFor('standard', 'Havre')).toBe('Havre');
  });

  it('stays inside transaction_line.description (255) for the longest option name (80)', () => {
    expect([...receiptNameFor('removal', 'x'.repeat(80))].length).toBeLessThanOrEqual(255);
  });
});

describe('isOverTileLimit (AC-33, warning only)', () => {
  it('is 12 tiles; 12 is fine, 13 is over', () => {
    expect(TILL_TILES_PER_CATEGORY).toBe(12);
    expect(isOverTileLimit(categoryWith(0))).toBe(false);
    expect(isOverTileLimit(categoryWith(12))).toBe(false);
    expect(isOverTileLimit(categoryWith(13))).toBe(true);
  });
});

describe('the barrel (D-381)', () => {
  it('exports the eight presentation setters and the helpers, and no presentation setter for groups', () => {
    for (const name of [
      'setCategoryShortLabel', 'setProductShortLabel', 'setProductAvailable', 'setAxisValueShortLabel',
      'setDefaultAxisValue', 'setOptionShortLabel', 'setOptionAvailable', 'setDefaultModifierOption',
      'SHORT_LABEL_MAX', 'TILL_TILES_PER_CATEGORY', 'REMOVAL_PREFIX_DA', 'receiptNameFor', 'isOverTileLimit',
    ]) {
      expect(Object.keys(barrel), name).toContain(name);
    }
    // No exported function changes a group's presentation: it is fixed at create.
    expect(Object.keys(barrel).filter((name) => /presentation/i.test(name))).toEqual([]);
    expect(Object.keys(barrel)).not.toContain('setModifierGroupPresentation');
  });
});
