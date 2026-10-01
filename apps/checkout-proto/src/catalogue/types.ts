// DISCOVERY.md §2.2 — the catalogue shape, verbatim. Money is integer øre, never floats.
export type Ore = number;
export type TenderId = 'card' | 'mobilepay' | 'cash';

export interface Category {
  id: string;
  label: string;
  sort: number;
}

export interface Option {
  id: string; // unique WITHIN its group
  label: string;
  priceDeltaOre: Ore;
}

export interface OptionGroup {
  id: string;
  label: string; // Danish, shown as the group header
  kind: 'variant' | 'modifier'; // variant = which product (size, filling); modifier = how it's made
  select: 'single' | 'multi';
  required: boolean; // required ⇒ single ⇒ exactly one default
  defaultOptionIds: string[]; // [] for optional groups
  maxSelect?: number; // multi only
  options: Option[];
}

export interface Item {
  id: string; // ASCII, stable
  label: string; // Danish tile/line label
  /** Display-only shorter tile text when `label` cannot fit a tile in 2 lines at 1024 × 768. Never scored. */
  tileLabel?: string;
  categoryId: string;
  basePriceOre: Ore; // price with all defaults selected, incl. 25 % moms
  vatRatePct: 25; // I5: data, not configuration
  groupIds: string[]; // in display order
}

export interface LineChoice {
  [groupId: string]: string[];
}

export interface Line {
  lineId: string;
  itemId: string;
  qty: number;
  choices: LineChoice;
}

export interface Catalogue {
  version: 'menu/v1';
  categories: Category[];
  groups: OptionGroup[];
  items: Item[];
}
