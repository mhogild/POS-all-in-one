// Pure catalogue helpers: lookup, defaults, the §2.2 selection rules, canonical form (§6.4),
// prices in integer øre (AC-P21) and Danish money formatting (AC-P3).
import type { Catalogue, Item, Line, LineChoice, Option, OptionGroup, Ore } from './types';

export interface CatalogueIndex {
  catalogue: Catalogue;
  item(id: string): Item;
  group(id: string): OptionGroup;
  option(groupId: string, optionId: string): Option;
  itemsIn(categoryId: string): Item[];
}

export function indexCatalogue(catalogue: Catalogue): CatalogueIndex {
  const items = new Map(catalogue.items.map((i) => [i.id, i]));
  const groups = new Map(catalogue.groups.map((g) => [g.id, g]));
  return {
    catalogue,
    item(id) {
      const found = items.get(id);
      if (!found) throw new Error(`Unknown itemId "${id}"`);
      return found;
    },
    group(id) {
      const found = groups.get(id);
      if (!found) throw new Error(`Unknown groupId "${id}"`);
      return found;
    },
    option(groupId, optionId) {
      const found = this.group(groupId).options.find((o) => o.id === optionId);
      if (!found) throw new Error(`Unknown option "${optionId}" in group "${groupId}"`);
      return found;
    },
    itemsIn(categoryId) {
      return catalogue.items.filter((i) => i.categoryId === categoryId);
    },
  };
}

/** Choices with every default preselected (required groups only; optional groups start empty). */
export function defaultChoices(idx: CatalogueIndex, itemId: string): LineChoice {
  const choices: LineChoice = {};
  for (const gid of idx.item(itemId).groupIds) {
    const g = idx.group(gid);
    if (g.defaultOptionIds.length > 0) choices[gid] = [...g.defaultOptionIds];
  }
  return choices;
}

export type ToggleResult =
  | { kind: 'changed'; choices: LineChoice; selected: boolean }
  | { kind: 'noop' } // tapping the selected option of a required single group
  | { kind: 'rejected-max' };

/** §2.2 selection rules, applied to one option tap. Never mutates its input. */
export function toggleOption(idx: CatalogueIndex, choices: LineChoice, groupId: string, optionId: string): ToggleResult {
  const g = idx.group(groupId);
  idx.option(groupId, optionId); // throws on an unknown option
  const current = choices[groupId] ?? [];
  const isOn = current.includes(optionId);
  const next: LineChoice = { ...choices };

  if (g.select === 'single') {
    if (isOn) {
      if (g.required) return { kind: 'noop' };
      delete next[groupId];
      return { kind: 'changed', choices: next, selected: false };
    }
    next[groupId] = [optionId];
    return { kind: 'changed', choices: next, selected: true };
  }

  if (isOn) {
    const remaining = current.filter((o) => o !== optionId);
    if (remaining.length === 0) delete next[groupId];
    else next[groupId] = remaining;
    return { kind: 'changed', choices: next, selected: false };
  }
  if (g.maxSelect !== undefined && current.length >= g.maxSelect) return { kind: 'rejected-max' };
  // Keep options in catalogue order so the display is stable regardless of tap order.
  const order = g.options.map((o) => o.id);
  next[groupId] = [...current, optionId].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return { kind: 'changed', choices: next, selected: true };
}

/**
 * §6.4 step 1: fill missing required groups with their default, drop empty optional groups,
 * sort optionId arrays, sort keys.
 */
export function canonicalChoices(idx: CatalogueIndex, itemId: string, choices: LineChoice): LineChoice {
  const item = idx.item(itemId);
  const out: Record<string, string[]> = {};
  const keys = new Set([...item.groupIds, ...Object.keys(choices)]);
  for (const gid of [...keys].sort()) {
    const picked = choices[gid] ?? [];
    let group: OptionGroup | undefined;
    try {
      group = idx.group(gid);
    } catch {
      group = undefined;
    }
    if (picked.length === 0) {
      if (group?.required && item.groupIds.includes(gid)) out[gid] = [...group.defaultOptionIds].sort();
      continue;
    }
    out[gid] = [...picked].sort();
  }
  return out;
}

export function canonicalKey(idx: CatalogueIndex, itemId: string, choices: LineChoice): string {
  return itemId + JSON.stringify(canonicalChoices(idx, itemId, choices));
}

/** Unit price = base + Σ selected deltas. Integer øre. */
export function unitPriceOre(idx: CatalogueIndex, itemId: string, choices: LineChoice): Ore {
  let total = idx.item(itemId).basePriceOre;
  for (const [gid, optionIds] of Object.entries(choices)) {
    for (const oid of optionIds) total += idx.option(gid, oid).priceDeltaOre;
  }
  return total;
}

export function lineTotalOre(idx: CatalogueIndex, line: Pick<Line, 'itemId' | 'qty' | 'choices'>): Ore {
  return unitPriceOre(idx, line.itemId, line.choices) * line.qty;
}

export function basketTotalOre(idx: CatalogueIndex, lines: Line[]): Ore {
  return lines.reduce((sum, l) => sum + lineTotalOre(idx, l), 0);
}

/** 6200 → "62,00 kr"; 123400 → "1.234,00 kr". AC-P3. */
export function formatKr(ore: Ore): string {
  return `${formatAmount(ore)} kr`;
}

export function formatAmount(ore: Ore): string {
  if (!Number.isInteger(ore)) throw new Error(`Money must be integer øre, got ${ore}`);
  const sign = ore < 0 ? '-' : '';
  const abs = Math.abs(ore);
  const kroner = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const ore2 = (abs % 100).toString().padStart(2, '0');
  return `${sign}${kroner},${ore2}`;
}

/** Whole-krone delta for chips and segments: 500 → "+5", 0 → "". */
export function formatDelta(ore: Ore): string {
  if (ore === 0) return '';
  const k = ore / 100;
  return `${ore > 0 ? '+' : '−'}${Number.isInteger(k) ? Math.abs(k) : formatAmount(Math.abs(ore))}`;
}

const isRemovalGroup = (g: OptionGroup): boolean => g.label === 'Uden';
const isSizeGroup = (g: OptionGroup): boolean => g.id.startsWith('size_');

/** Chip / line text for one option. "Uden" options read "Uden tomat" so a removal never reads as an addition. */
export function optionText(idx: CatalogueIndex, groupId: string, optionId: string): string {
  const g = idx.group(groupId);
  const o = idx.option(groupId, optionId);
  return isRemovalGroup(g) ? `Uden ${o.label.toLowerCase()}` : o.label;
}

/**
 * §4.1 basket detail line: non-default choices, plus the size whenever the item has one,
 * in groupIds order. e.g. "Stor · Havre · Ekstra shot", "Lille", "Uden tomat".
 */
export function lineDetail(idx: CatalogueIndex, itemId: string, choices: LineChoice): string {
  const item = idx.item(itemId);
  const parts: string[] = [];
  for (const gid of item.groupIds) {
    const g = idx.group(gid);
    const picked = choices[gid] ?? [];
    const isDefault =
      picked.length === g.defaultOptionIds.length && picked.every((o) => g.defaultOptionIds.includes(o));
    if (isDefault && !isSizeGroup(g)) continue;
    for (const oid of picked) parts.push(optionText(idx, gid, oid));
  }
  return parts.join(' · ');
}
