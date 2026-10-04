/**
 * U-C4 — the till view (AC-13 amended, D-166, DC-7; AC-1's till-order half).
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI (as `pos_app`).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  archiveCategory,
  createCategory,
  listCategories,
  reorderCategories,
  restoreCategory,
} from '../../src/catalogue/categories';
import {
  addModifierOption,
  archiveModifierGroup,
  archiveModifierOption,
  attachModifierGroup,
  createModifierGroup,
  detachModifierGroup,
  reorderModifierOptions,
  setOptionDelta,
} from '../../src/catalogue/modifiers';
import {
  addAxis,
  archiveAxisValue,
  archiveProduct,
  archiveVariant,
  createProduct,
  getProduct,
  reorderProducts,
  setVariantPrice,
  setVariantVatOverride,
  updateProduct,
} from '../../src/catalogue/products';
import { getTillView } from '../../src/catalogue/till-view';
import type { TillProduct, TillView } from '../../src/catalogue/types';
import { assertTaxRuleV1 } from '../../src/core/tax';
import type { Db } from '../../src/db/port';
import { catalogueDb, closeAll, COMPANY_A, COMPANY_B } from './support/db';

afterEach(closeAll);

let db: Db;
beforeEach(async () => {
  db = await catalogueDb();
});

const A = COMPANY_A.id;
const B = COMPANY_B.id;

async function category(name: string, companyId: string = A): Promise<string> {
  return (await createCategory(db, companyId, { name })).id;
}

async function product(categoryId: string, name: string, price = 4200n, companyId: string = A): Promise<{ productId: string; variantId: string; artId: string }> {
  return createProduct(db, companyId, { categoryId, name, priceInclMinor: price });
}

function names(view: TillView): string[][] {
  return view.categories.map((c) => [c.name, ...c.products.map((p) => p.name)]);
}

function findProduct(view: TillView, name: string): TillProduct | undefined {
  return view.categories.flatMap((c) => c.products).find((p) => p.name === name);
}

function mustFind(view: TillView, name: string): TillProduct {
  const p = findProduct(view, name);
  if (p === undefined) throw new Error(`product ${name} not in till view`);
  return p;
}

describe('shape and order', () => {
  it('an empty company, an unknown company and a non-uuid id all get an empty DKK view', async () => {
    expect(await getTillView(db, A)).toEqual({ companyId: A, currency: 'DKK', categories: [] });
    expect((await getTillView(db, '018f7b00-00c1-7000-8000-0000000000ff')).categories).toEqual([]);
    expect((await getTillView(db, 'not-a-uuid')).categories).toEqual([]);
  });

  it('categories, products and variants come in admin order, and a reorder is the till order (AC-1)', async () => {
    const hot = await category('Varme drikke');
    const cold = await category('Kolde drikke');
    const cake = await category('Kage');
    const latte = await product(hot, 'Latte');
    const espresso = await product(hot, 'Espresso', 2800n);
    await product(cold, 'Iskaffe');

    expect(names(await getTillView(db, A))).toEqual([
      ['Varme drikke', 'Latte', 'Espresso'],
      ['Kolde drikke', 'Iskaffe'],
      ['Kage'],
    ]);

    await reorderCategories(db, A, [cake, cold, hot]);
    await reorderProducts(db, A, hot, [espresso.productId, latte.productId]);
    expect(names(await getTillView(db, A))).toEqual([
      ['Kage'],
      ['Kolde drikke', 'Iskaffe'],
      ['Varme drikke', 'Espresso', 'Latte'],
    ]);
  });

  it('per variant: ids, artGroupId (not the uuid), description, price, class and a built TaxRuleV1 with vatCode', async () => {
    const hot = await category('Varme drikke');
    const created = await product(hot, 'Chai latte', 4200n);
    const view = await getTillView(db, A);
    const [cat] = view.categories;
    const [categoryRow] = await listCategories(db, A);

    expect(cat?.artGroupId).toBe(categoryRow?.artGroupId);
    expect(cat?.artGroupId).toMatch(/^G[0-9a-f]{32}$/);
    const p = mustFind(view, 'Chai latte');
    expect(p).toMatchObject({ productId: created.productId, categoryId: hot, modifierGroups: [] });
    expect(p.variants).toHaveLength(1);
    const v = p.variants[0]!;
    expect(v).toMatchObject({
      variantId: created.variantId,
      productId: created.productId,
      categoryId: hot,
      artGroupId: categoryRow?.artGroupId,
      artId: created.artId,
      description: 'Chai latte',
      axisValues: [],
      unitPriceInclMinor: 4200n,
      vatCode: '1',
    });
    expect(typeof v.unitPriceInclMinor).toBe('bigint');
    expect(assertTaxRuleV1(v.taxRule)).toEqual({ schemaVersion: 1, label: 'Moms 25%', rateBasisPoints: '2500', vatCode: '1' });
    // Not supplied (item 4's job, D-155).
    for (const key of ['nr', 'lineId', 'lineType', 'qnt', 'lineAmntExMinor']) expect(v).not.toHaveProperty(key);
  });

  it('the effective class is the variant override, else the product class; each variant has its own rule object', async () => {
    const hot = await category('Varme drikke');
    const a = await product(hot, 'Vand');
    const b = await product(hot, 'Kaffe');
    await updateProduct(db, A, a.productId, { vatCode: '0' });
    await setVariantVatOverride(db, A, b.variantId, '0');
    let view = await getTillView(db, A);
    for (const name of ['Vand', 'Kaffe']) {
      const v = mustFind(view, name).variants[0]!;
      expect(v.vatCode).toBe('0');
      expect(assertTaxRuleV1(v.taxRule)).toEqual({ schemaVersion: 1, label: 'Moms 0%', rateBasisPoints: '0', vatCode: '0' });
    }
    await setVariantVatOverride(db, A, b.variantId, null);
    view = await getTillView(db, A);
    const kaffe = mustFind(view, 'Kaffe').variants[0]!;
    expect(kaffe.vatCode).toBe('1');
    expect(kaffe.taxRule).not.toBe(mustFind(view, 'Vand').variants[0]!.taxRule);
  });

  it('a variant description is the product name and its axis values joined by ", ", in axis order', async () => {
    const shop = await category('Tøj');
    const tee = await product(shop, 'T-shirt', 19900n);
    await addAxis(db, A, tee.productId, { name: 'Størrelse', values: ['S', 'M', 'L'] });
    await addAxis(db, A, tee.productId, { name: 'Farve', values: ['sort', 'hvid'] });
    const p = mustFind(await getTillView(db, A), 'T-shirt');
    expect(p.variants.map((v) => v.description)).toEqual([
      'T-shirt, S, sort', 'T-shirt, S, hvid',
      'T-shirt, M, sort', 'T-shirt, M, hvid',
      'T-shirt, L, sort', 'T-shirt, L, hvid',
    ]);
    expect(p.variants[0]?.axisValues).toEqual(['S', 'sort']);
    expect(new Set(p.variants.map((v) => v.artId)).size).toBe(6);
    expect(p.variants.every((v) => v.unitPriceInclMinor === 19900n)).toBe(true);
  });

  it('the description stays within 255 at the maximum name bounds (80 + 3 × 40)', async () => {
    const cat = await category('K'.repeat(80));
    const long = await product(cat, 'P'.repeat(80));
    await addAxis(db, A, long.productId, { name: 'a'.repeat(40), values: ['x'.repeat(40)] });
    await addAxis(db, A, long.productId, { name: 'b'.repeat(40), values: ['y'.repeat(40)] });
    await addAxis(db, A, long.productId, { name: 'c'.repeat(40), values: ['z'.repeat(40)] });
    const [v] = mustFind(await getTillView(db, A), 'P'.repeat(80)).variants;
    expect(v?.description).toBe(['P'.repeat(80), 'x'.repeat(40), 'y'.repeat(40), 'z'.repeat(40)].join(', '));
    expect([...(v?.description ?? '')].length).toBe(206);
    expect([...(v?.description ?? '')].length).toBeLessThanOrEqual(255);
  });
});

describe('exclusions', () => {
  it('archiving a category hides it and its products without touching the products; restoring brings them back (D-165)', async () => {
    const hot = await category('Varme drikke');
    const cold = await category('Kolde drikke');
    const latte = await product(hot, 'Latte');
    await product(cold, 'Iskaffe');

    await archiveCategory(db, A, hot);
    expect(names(await getTillView(db, A))).toEqual([['Kolde drikke', 'Iskaffe']]);
    expect((await getProduct(db, A, latte.productId)).archivedAt).toBeNull();

    await restoreCategory(db, A, hot);
    expect(names(await getTillView(db, A))).toEqual([['Kolde drikke', 'Iskaffe'], ['Varme drikke', 'Latte']]);
  });

  it('an archived product, and a product with no active variant left, are omitted', async () => {
    const hot = await category('Varme drikke');
    const gone = await product(hot, 'Gammel kaffe');
    const empty = await product(hot, 'Tom vare');
    await product(hot, 'Latte');
    await archiveProduct(db, A, gone.productId);
    await archiveVariant(db, A, empty.variantId);
    expect(names(await getTillView(db, A))).toEqual([['Varme drikke', 'Latte']]);
  });

  it('archived and superseded variants and variants of an archived axis value are excluded', async () => {
    const hot = await category('Varme drikke');
    const latte = await product(hot, 'Latte', 4000n);
    const axis = await addAxis(db, A, latte.productId, { name: 'Størrelse', values: ['Lille', 'Mellem', 'Stor'] });
    const mellem = axis.values.find((v) => v.name === 'Mellem')!;
    await archiveAxisValue(db, A, mellem.id);
    const detail = await getProduct(db, A, latte.productId);
    const lille = detail.variants.find((v) => v.archivedAt === null && v.axisValueIds[0] === axis.values[0]!.id)!;
    await archiveVariant(db, A, lille.id);

    const p = mustFind(await getTillView(db, A), 'Latte');
    expect(p.variants.map((v) => v.description)).toEqual(['Latte, Stor']);
    // The superseded base variant (the original single price) is never in the view.
    expect(p.variants.map((v) => v.variantId)).not.toContain(latte.variantId);
  });

  it('groups: archived, detached and option-less groups are dropped; archived options are excluded (DC-7)', async () => {
    const hot = await category('Varme drikke');
    const latte = await product(hot, 'Latte');
    const maelk = await createModifierGroup(db, A, {
      name: 'Mælk',
      rule: { min: 1, max: 1 },
      options: [
        { name: 'Sødmælk', deltaInclMinor: 0n },
        { name: 'Havre', deltaInclMinor: 500n },
        { name: 'Soja', deltaInclMinor: 500n },
      ],
    });
    const tom = await createModifierGroup(db, A, { name: 'Tom gruppe', rule: { min: 0, max: null } });
    const sirup = await createModifierGroup(db, A, { name: 'Sirup', rule: { min: 0, max: 2 }, options: [{ name: 'Vanilje', deltaInclMinor: 500n }] });
    const gammel = await createModifierGroup(db, A, { name: 'Gammel', rule: { min: 0, max: null }, options: [{ name: 'X', deltaInclMinor: 100n }] });
    const vaek = await createModifierGroup(db, A, { name: 'Væk', rule: { min: 0, max: null }, options: [{ name: 'Y', deltaInclMinor: 100n }] });
    for (const g of [maelk, tom, sirup, gammel, vaek]) await attachModifierGroup(db, A, latte.productId, g.id);
    await archiveModifierGroup(db, A, gammel.id);
    await detachModifierGroup(db, A, latte.productId, vaek.id);
    await archiveModifierOption(db, A, sirup.options[0]!.id); // min 0: allowed, leaves Sirup option-less
    const soja = maelk.options.find((o) => o.name === 'Soja')!;
    await archiveModifierOption(db, A, soja.id);

    const p = mustFind(await getTillView(db, A), 'Latte');
    expect(p.modifierGroups.map((g) => g.name)).toEqual(['Mælk']);
    const g = p.modifierGroups[0]!;
    expect(g).toMatchObject({ groupId: maelk.id, name: 'Mælk', min: 1, max: 1 });
    expect(g.options.map((o) => [o.name, o.deltaInclMinor])).toEqual([['Sødmælk', 0n], ['Havre', 500n]]);
    expect(g.options.every((o) => o.groupId === maelk.id && /^M[0-9a-f]{32}$/.test(o.artId))).toBe(true);
    expect(g.options[0]).not.toHaveProperty('taxRule'); // the variant's rule is the option line's (D-157)
    for (const group of p.modifierGroups) expect(group.options.length).toBeGreaterThanOrEqual(1);

    // A group that regains an active option comes back.
    await addModifierOption(db, A, sirup.id, { name: 'Karamel', deltaInclMinor: 500n });
    expect(mustFind(await getTillView(db, A), 'Latte').modifierGroups.map((x) => x.name)).toEqual(['Mælk', 'Sirup']);
  });

  it('group order follows the link order, which is not dense after detach + re-attach; options follow their order', async () => {
    const hot = await category('Varme drikke');
    const latte = await product(hot, 'Latte');
    const groups = [];
    for (const name of ['G1', 'G2', 'G3']) {
      groups.push(await createModifierGroup(db, A, {
        name,
        rule: { min: 0, max: null },
        options: [{ name: `${name}-a`, deltaInclMinor: 0n }, { name: `${name}-b`, deltaInclMinor: 100n }],
      }));
    }
    for (const g of groups) await attachModifierGroup(db, A, latte.productId, g.id);
    await detachModifierGroup(db, A, latte.productId, groups[0]!.id);
    await attachModifierGroup(db, A, latte.productId, groups[0]!.id);
    await reorderModifierOptions(db, A, groups[1]!.id, [groups[1]!.options[1]!.id, groups[1]!.options[0]!.id]);

    const p = mustFind(await getTillView(db, A), 'Latte');
    expect(p.modifierGroups.map((g) => g.name)).toEqual(['G2', 'G3', 'G1']);
    expect(p.modifierGroups[0]?.options.map((o) => o.name)).toEqual(['G2-b', 'G2-a']);
  });
});

describe('freshness and tenancy', () => {
  it('a price edit and a delta edit are visible on the next call', async () => {
    const hot = await category('Varme drikke');
    const cap = await product(hot, 'Cappuccino', 3800n);
    const g = await createModifierGroup(db, A, { name: 'Mælk', rule: { min: 1, max: 1 }, options: [{ name: 'Havre', deltaInclMinor: 500n }] });
    await attachModifierGroup(db, A, cap.productId, g.id);
    const before = mustFind(await getTillView(db, A), 'Cappuccino');
    expect(before.variants[0]?.unitPriceInclMinor).toBe(3800n);

    await setVariantPrice(db, A, cap.variantId, 4000n);
    await setOptionDelta(db, A, g.options[0]!.id, 600n);
    const after = mustFind(await getTillView(db, A), 'Cappuccino');
    expect(after.variants[0]?.unitPriceInclMinor).toBe(4000n);
    expect(after.modifierGroups[0]?.options[0]?.deltaInclMinor).toBe(600n);
  });

  it("company B's view never contains company A's rows, and vice versa", async () => {
    await product(await category('A-kategori'), 'A-vare');
    await product(await category('B-kategori', B), 'B-vare', 100n, B);
    const a = await getTillView(db, A);
    const b = await getTillView(db, B);
    expect(names(a)).toEqual([['A-kategori', 'A-vare']]);
    expect(names(b)).toEqual([['B-kategori', 'B-vare']]);
    expect(b.companyId).toBe(B);
  });
});
