import { describe, expect, it } from 'vitest';
import { CATEGORIES, GROUPS, ITEMS, MENU } from '../src/catalogue/menu';
import {
  basketTotalOre,
  canonicalChoices,
  defaultChoices,
  formatKr,
  indexCatalogue,
  lineDetail,
  lineTotalOre,
  toggleOption,
  unitPriceOre,
} from '../src/catalogue/pricing';
import type { Line, LineChoice } from '../src/catalogue/types';

const idx = indexCatalogue(MENU);

describe('AC-P4 menu = DISCOVERY.md §2', () => {
  it('has 46 items, 20 groups, 6 categories in tab order', () => {
    expect(ITEMS).toHaveLength(46);
    expect(GROUPS).toHaveLength(20);
    expect(CATEGORIES.map((c) => c.label)).toEqual(['Kaffe', 'Te & varmt', 'Kolde drikke', 'Bagværk', 'Kage & snacks', 'Frokost']);
  });

  it('no category exceeds 12 items (the 3 x 4 grid never scrolls); largest is 10', () => {
    const counts = CATEGORIES.map((c) => ITEMS.filter((i) => i.categoryId === c.id).length);
    expect(counts).toEqual([9, 7, 10, 7, 6, 7]);
    for (const n of counts) expect(n).toBeLessThanOrEqual(12);
  });

  it('ids are unique; every item group exists; vat is 25; prices are integer øre', () => {
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(46);
    expect(new Set(GROUPS.map((g) => g.id)).size).toBe(20);
    for (const i of ITEMS) {
      expect(i.vatRatePct).toBe(25);
      expect(Number.isInteger(i.basePriceOre)).toBe(true);
      expect(i.id).toMatch(/^[a-z_]+$/);
      for (const g of i.groupIds) expect(() => idx.group(g)).not.toThrow();
    }
    for (const g of GROUPS) {
      expect(new Set(g.options.map((o) => o.id)).size).toBe(g.options.length);
      for (const o of g.options) expect(Number.isInteger(o.priceDeltaOre)).toBe(true);
    }
  });

  it('§2.2 rules: variant => required single with one default; multi has maxSelect', () => {
    for (const g of GROUPS) {
      if (g.kind === 'variant') expect(g.required).toBe(true);
      if (g.required) {
        expect(g.select).toBe('single');
        expect(g.defaultOptionIds).toHaveLength(1);
      } else {
        expect(g.defaultOptionIds).toEqual([]);
      }
      if (g.select === 'multi') expect(g.maxSelect).toBeGreaterThan(0);
    }
  });

  it('spot-checks verbatim rows of §2.3 and §2.4', () => {
    expect(idx.item('latte')).toMatchObject({
      label: 'Caffe latte',
      categoryId: 'kaffe',
      basePriceOre: 4700,
      groupIds: ['size_milk', 'milk', 'extra', 'syrup', 'temp'],
    });
    expect(idx.item('rugbrod_avo')).toMatchObject({ label: 'Avocado på rugbrød', basePriceOre: 6500, groupIds: ['no_rugbrod', 'egg_add'] });
    expect(idx.item('smoothie')).toMatchObject({ label: 'Smoothie jordbær & banan', basePriceOre: 5500, groupIds: [] });
    expect(idx.group('milk').options.map((o) => [o.id, o.label, o.priceDeltaOre])).toEqual([
      ['sodmaelk', 'Sødmælk', 0],
      ['letmaelk', 'Letmælk', 0],
      ['laktosefri', 'Laktosefri', 0],
      ['havre', 'Havre', 500],
      ['soja', 'Soja', 500],
    ]);
    expect(idx.group('size_black').options[1]).toEqual({ id: 'stor', label: 'Stor', priceDeltaOre: 500 });
    expect(idx.group('no_kylling').maxSelect).toBe(4);
    expect(idx.group('sw_add').options.map((o) => o.priceDeltaOre)).toEqual([1200, 1200]);
  });
});

describe('display-only tile labels (heuristic pass r1)', () => {
  it('exactly four items carry a tileLabel; their ids, canonical labels and prices are unchanged', () => {
    const withTile = ITEMS.filter((i) => i.tileLabel !== undefined).map((i) => [i.id, i.label, i.tileLabel, i.basePriceOre]);
    expect(withTile).toEqual([
      ['smoothie', 'Smoothie jordbær & banan', 'Smoothie jordbær-banan', 5500],
      ['sw_kylling', 'Sandwich kylling & pesto', 'Kyllingesandwich', 7500],
      ['sw_serrano', 'Sandwich serrano & mozzarella', 'Serranosandwich', 7900],
      ['sw_avocado', 'Sandwich avocado & hummus', 'Avocadosandwich', 7200],
    ]);
  });
});

describe('§2.2 selection rules', () => {
  it('required single: tapping the selected option does nothing', () => {
    const c = defaultChoices(idx, 'latte');
    expect(c).toEqual({ size_milk: ['lille'], milk: ['sodmaelk'] });
    expect(toggleOption(idx, c, 'milk', 'sodmaelk')).toEqual({ kind: 'noop' });
    expect(toggleOption(idx, c, 'size_milk', 'lille')).toEqual({ kind: 'noop' });
  });
  it('optional single: tapping the selected option clears it', () => {
    const on = toggleOption(idx, {}, 'temp', 'lun');
    expect(on).toMatchObject({ kind: 'changed', selected: true, choices: { temp: ['lun'] } });
    if (on.kind !== 'changed') throw new Error('expected change');
    expect(toggleOption(idx, on.choices, 'temp', 'lun')).toMatchObject({ kind: 'changed', selected: false, choices: {} });
  });
  it('multi refuses a tap at maxSelect', () => {
    let c: LineChoice = {};
    for (const o of ['vanilje', 'karamel']) {
      const r = toggleOption(idx, c, 'syrup', o);
      if (r.kind !== 'changed') throw new Error('expected change');
      c = r.choices;
    }
    expect(toggleOption(idx, c, 'syrup', 'hasselnod')).toEqual({ kind: 'rejected-max' });
  });
});

describe('AC-P21 prices are base + sum of deltas, times qty, in integer øre', () => {
  // Deterministic pseudo-random walk over every item and many option combinations.
  let seed = 42;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
  it('holds for 5 000 random lines and baskets', () => {
    for (let n = 0; n < 5000; n++) {
      const item = ITEMS[Math.floor(rnd() * ITEMS.length)]!;
      let choices = defaultChoices(idx, item.id);
      const taps = Math.floor(rnd() * 6);
      for (let k = 0; k < taps && item.groupIds.length > 0; k++) {
        const g = idx.group(item.groupIds[Math.floor(rnd() * item.groupIds.length)]!);
        const o = g.options[Math.floor(rnd() * g.options.length)]!;
        const r = toggleOption(idx, choices, g.id, o.id);
        if (r.kind === 'changed') choices = r.choices;
      }
      const qty = 1 + Math.floor(rnd() * 20);
      let expected = item.basePriceOre;
      for (const [gid, oids] of Object.entries(choices)) for (const oid of oids) expected += idx.option(gid, oid).priceDeltaOre;
      expect(unitPriceOre(idx, item.id, choices)).toBe(expected);
      const line: Line = { lineId: 'x', itemId: item.id, qty, choices };
      expect(lineTotalOre(idx, line)).toBe(expected * qty);
      expect(Number.isInteger(lineTotalOre(idx, line))).toBe(true);
      expect(basketTotalOre(idx, [line, { ...line, lineId: 'y' }])).toBe(2 * expected * qty);
    }
  });
});

describe('formatting (AC-P3) and canonical form (§6.4)', () => {
  it('formats øre as Danish kroner', () => {
    expect(formatKr(6200)).toBe('62,00 kr');
    expect(formatKr(4500)).toBe('45,00 kr');
    expect(formatKr(123456)).toBe('1.234,56 kr');
    expect(formatKr(5)).toBe('0,05 kr');
    expect(() => formatKr(1.5)).toThrow();
  });
  it('fills required defaults, drops empty optional groups, sorts', () => {
    expect(canonicalChoices(idx, 'latte', { syrup: ['vanilje', 'karamel'], temp: [] })).toEqual({
      milk: ['sodmaelk'],
      size_milk: ['lille'],
      syrup: ['karamel', 'vanilje'],
    });
  });
  it('basket detail line: size always, other non-defaults, removals read "Uden ..."', () => {
    expect(lineDetail(idx, 'latte', { size_milk: ['stor'], milk: ['havre'], extra: ['shot'] })).toBe('Stor · Havre · Ekstra shot');
    expect(lineDetail(idx, 'cappuccino', defaultChoices(idx, 'cappuccino'))).toBe('Lille');
    expect(lineDetail(idx, 'sw_kylling', { no_kylling: ['tomat'] })).toBe('Uden tomat');
    expect(lineDetail(idx, 'toast', { toast_fill: ['skinke_ost'] })).toBe('');
    expect(lineDetail(idx, 'toast', { toast_fill: ['ost_tomat'] })).toBe('Ost & tomat');
  });
});
