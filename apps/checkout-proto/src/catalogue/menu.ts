// DISCOVERY.md §2.3 (option groups) and §2.4 (46 items in 6 categories), as typed data.
// Prices are integer øre incl. 25 % moms. Change nothing here without changing DISCOVERY.md:
// `src/script/key.json` totals are recomputed from this file by a test (AC-P14).
import type { Catalogue, Category, Item, Option, OptionGroup } from './types';

const kr = (n: number): number => Math.round(n * 100);
const opt = (id: string, label: string, deltaKr = 0): Option => ({ id, label, priceDeltaOre: kr(deltaKr) });

const variant = (id: string, label: string, defaultId: string, options: Option[]): OptionGroup => ({
  id,
  label,
  kind: 'variant',
  select: 'single',
  required: true,
  defaultOptionIds: [defaultId],
  options,
});

const multi = (id: string, label: string, maxSelect: number, options: Option[]): OptionGroup => ({
  id,
  label,
  kind: 'modifier',
  select: 'multi',
  required: false,
  defaultOptionIds: [],
  maxSelect,
  options,
});

const optionalSingle = (id: string, label: string, options: Option[]): OptionGroup => ({
  id,
  label,
  kind: 'modifier',
  select: 'single',
  required: false,
  defaultOptionIds: [],
  options,
});

export const GROUPS: OptionGroup[] = [
  variant('size_milk', 'Størrelse', 'lille', [opt('lille', 'Lille'), opt('stor', 'Stor', 10)]),
  variant('size_black', 'Størrelse', 'lille', [opt('lille', 'Lille'), opt('stor', 'Stor', 5)]),
  variant('size_juice', 'Størrelse', 'lille', [opt('lille', 'Lille'), opt('stor', 'Stor', 10)]),
  variant('toast_fill', 'Fyld', 'skinke_ost', [opt('skinke_ost', 'Skinke & ost'), opt('ost_tomat', 'Ost & tomat')]),
  {
    id: 'milk',
    label: 'Mælk',
    kind: 'modifier',
    select: 'single',
    required: true,
    defaultOptionIds: ['sodmaelk'],
    options: [
      opt('sodmaelk', 'Sødmælk'),
      opt('letmaelk', 'Letmælk'),
      opt('laktosefri', 'Laktosefri'),
      opt('havre', 'Havre', 5),
      opt('soja', 'Soja', 5),
    ],
  },
  multi('extra', 'Ekstra', 2, [opt('shot', 'Ekstra shot', 10), opt('koffeinfri', 'Koffeinfri', 5)]),
  multi('shot_only', 'Ekstra', 1, [opt('shot', 'Ekstra shot', 10)]),
  multi('syrup', 'Sirup', 2, [opt('vanilje', 'Vanilje', 5), opt('karamel', 'Karamel', 5), opt('hasselnod', 'Hasselnød', 5)]),
  optionalSingle('temp', 'Temperatur', [opt('ekstra_varm', 'Ekstra varm'), opt('lun', 'Lun')]),
  optionalSingle('splash', 'Mælk i', [opt('kold', 'Kold mælk'), opt('varm', 'Varm mælk'), opt('havre', 'Havre', 5)]),
  optionalSingle('topping', 'Topping', [opt('flodeskum', 'Flødeskum', 5)]),
  multi('tea_add', 'Tilføj', 3, [opt('honning', 'Honning', 5), opt('citron', 'Citron'), opt('maelk', 'Lidt mælk')]),
  multi('bread_add', 'Tilvalg', 3, [opt('smor', 'Smør', 5), opt('ost', 'Ost', 10), opt('marmelade', 'Marmelade', 5)]),
  multi('sw_add', 'Tilvalg', 2, [opt('bacon', 'Bacon', 12), opt('avocado', 'Avocado', 12)]),
  multi('egg_add', 'Tilvalg', 1, [opt('aeg', 'Kogt æg', 12)]),
  multi('no_kylling', 'Uden', 4, [opt('tomat', 'Tomat'), opt('salat', 'Salat'), opt('pesto', 'Pesto'), opt('rodlog', 'Rødløg')]),
  multi('no_serrano', 'Uden', 3, [opt('pesto', 'Pesto'), opt('rucola', 'Rucola'), opt('tomat', 'Tomat')]),
  multi('no_avocado', 'Uden', 3, [opt('hummus', 'Hummus'), opt('rodlog', 'Rødløg'), opt('spinat', 'Spinat')]),
  multi('no_tun', 'Uden', 3, [opt('rodlog', 'Rødløg'), opt('kapers', 'Kapers'), opt('salat', 'Salat')]),
  multi('no_rugbrod', 'Uden', 2, [opt('chili', 'Chili'), opt('karse', 'Karse')]),
];

export const CATEGORIES: Category[] = [
  { id: 'kaffe', label: 'Kaffe', sort: 1 },
  { id: 'varmt', label: 'Te & varmt', sort: 2 },
  { id: 'kolde', label: 'Kolde drikke', sort: 3 },
  { id: 'bagvaerk', label: 'Bagværk', sort: 4 },
  { id: 'kage', label: 'Kage & snacks', sort: 5 },
  { id: 'frokost', label: 'Frokost', sort: 6 },
];

const item = (id: string, label: string, categoryId: string, baseKr: number, groupIds: string[] = []): Item => ({
  id,
  label,
  categoryId,
  basePriceOre: kr(baseKr),
  vatRatePct: 25,
  groupIds,
});

export const ITEMS: Item[] = [
  // 1–9 Kaffe
  item('espresso', 'Espresso', 'kaffe', 32, ['extra']),
  item('macchiato', 'Macchiato', 'kaffe', 35, ['extra']),
  item('cortado', 'Cortado', 'kaffe', 40, ['milk', 'extra', 'temp']),
  item('flatwhite', 'Flat white', 'kaffe', 45, ['milk', 'extra', 'syrup', 'temp']),
  item('cappuccino', 'Cappuccino', 'kaffe', 45, ['size_milk', 'milk', 'extra', 'syrup', 'temp']),
  item('latte', 'Caffe latte', 'kaffe', 47, ['size_milk', 'milk', 'extra', 'syrup', 'temp']),
  item('mocha', 'Mocha', 'kaffe', 52, ['size_milk', 'milk', 'extra', 'topping', 'temp']),
  item('americano', 'Americano', 'kaffe', 36, ['size_black', 'splash', 'extra']),
  item('filter', 'Filterkaffe', 'kaffe', 30, ['size_black', 'splash']),
  // 10–16 Te & varmt
  item('chai', 'Chai latte', 'varmt', 49, ['size_milk', 'milk', 'shot_only', 'syrup', 'temp']),
  item('matcha', 'Matcha latte', 'varmt', 52, ['size_milk', 'milk', 'syrup', 'temp']),
  item('kakao', 'Varm kakao', 'varmt', 45, ['size_milk', 'milk', 'topping', 'temp']),
  item('earlgrey', 'Earl Grey', 'varmt', 35, ['tea_add']),
  item('groente', 'Grøn te', 'varmt', 35, ['tea_add']),
  item('kamille', 'Kamillete', 'varmt', 35, ['tea_add']),
  item('ingefaer', 'Ingefær & citron', 'varmt', 40, ['tea_add']),
  // 17–26 Kolde drikke
  item('icedlatte', 'Iced latte', 'kolde', 50, ['size_milk', 'milk', 'extra', 'syrup']),
  item('icedchai', 'Iced chai', 'kolde', 52, ['milk', 'syrup']),
  item('lemonade', 'Hjemmelavet lemonade', 'kolde', 42),
  item('appelsin', 'Appelsinjuice', 'kolde', 35, ['size_juice']),
  { ...item('smoothie', 'Smoothie jordbær & banan', 'kolde', 55), tileLabel: 'Smoothie jordbær-banan' },
  item('kombucha', 'Kombucha', 'kolde', 42),
  item('cola', 'Coca-Cola', 'kolde', 28),
  item('colazero', 'Coca-Cola Zero', 'kolde', 28),
  item('danskvand', 'Danskvand', 'kolde', 25),
  item('vand', 'Kildevand', 'kolde', 25),
  // 27–33 Bagværk
  item('croissant', 'Croissant', 'bagvaerk', 27, ['bread_add']),
  item('painchoc', 'Pain au chocolat', 'bagvaerk', 33),
  item('kanelsnegl', 'Kanelsnegl', 'bagvaerk', 30),
  item('kardemomme', 'Kardemommesnurre', 'bagvaerk', 32),
  item('tebirkes', 'Tebirkes', 'bagvaerk', 22),
  item('bolle', 'Surdejsbolle', 'bagvaerk', 18, ['bread_add']),
  item('rugbolle', 'Rugbrødsbolle', 'bagvaerk', 20, ['bread_add']),
  // 34–39 Kage & snacks
  item('muffin', 'Blåbærmuffin', 'kage', 35),
  item('brownie', 'Brownie', 'kage', 32),
  item('cookie', 'Chokoladecookie', 'kage', 28),
  item('gulerod', 'Gulerodskage', 'kage', 45),
  item('havregryn', 'Havregrynskugle', 'kage', 15),
  item('chips', 'Chips, havsalt', 'kage', 25),
  // 40–46 Frokost
  // tileLabel: display-only, so the tile fits 2 lines at 1024 × 768 (heuristic pass r1). Basket line,
  // sheet and scoring keep the full label.
  { ...item('sw_kylling', 'Sandwich kylling & pesto', 'frokost', 75, ['no_kylling', 'sw_add']), tileLabel: 'Kyllingesandwich' },
  { ...item('sw_serrano', 'Sandwich serrano & mozzarella', 'frokost', 79, ['no_serrano']), tileLabel: 'Serranosandwich' },
  { ...item('sw_avocado', 'Sandwich avocado & hummus', 'frokost', 72, ['no_avocado']), tileLabel: 'Avocadosandwich' },
  item('sw_tun', 'Tunsandwich', 'frokost', 75, ['no_tun', 'sw_add']),
  item('toast', 'Toast', 'frokost', 55, ['toast_fill']),
  item('rugbrod_avo', 'Avocado på rugbrød', 'frokost', 65, ['no_rugbrod', 'egg_add']),
  item('yoghurt', 'Yoghurt med granola', 'frokost', 49),
];

export const MENU: Catalogue = {
  version: 'menu/v1',
  categories: CATEGORIES,
  groups: GROUPS,
  items: ITEMS,
};
