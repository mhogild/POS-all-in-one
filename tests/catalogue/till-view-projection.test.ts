/**
 * U-C7 — AC-32: the variant-group projection (RECONCILE-PROTO §5 AC-32, §6.2; D-373, D-375, D-381).
 *
 * Run on the seed AND on general fixtures: a sparse 2-axis grid whose flagged default tuple is archived;
 * a 3-axis grid; an axis with no flag; an axis whose flagged value is archived. On every product:
 *   * the `isDefault` values resolve to `defaultVariantId` (the invariant);
 *   * every emitted variant is reachable by exactly one value tuple of listed values;
 *   * `basePriceInclMinor` = default variant's price + Σ the default options' deltas;
 *   * `TillAxis.kind === 'variant'`, `TillModifierGroup.kind === 'modifier'`.
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI (as `pos_app`).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCategory } from '../../src/catalogue/categories';
import { attachModifierGroup, createModifierGroup, setDefaultModifierOption } from '../../src/catalogue/modifiers';
import {
  addAxis,
  archiveAxisValue,
  archiveVariant,
  createProduct,
  getProduct,
  setDefaultAxisValue,
  setVariantPrice,
} from '../../src/catalogue/products';
import { seedCafeProve } from '../../src/catalogue/seed';
import { getTillView } from '../../src/catalogue/till-view';
import type { TillProduct, TillView } from '../../src/catalogue/types';
import type { Db } from '../../src/db/port';
import { catalogueDb, closeAll, COMPANY_A } from './support/db';

afterEach(closeAll);

const A = COMPANY_A.id;
let db: Db;
beforeEach(async () => {
  db = await catalogueDb();
});

function allProducts(view: TillView): TillProduct[] {
  return view.categories.flatMap((c) => c.products);
}

function mustFind(view: TillView, name: string): TillProduct {
  const p = allProducts(view).find((x) => x.name === name);
  if (p === undefined) throw new Error(`${name} not in till view`);
  return p;
}

/** Every AC-32 invariant, for one product. */
function assertProjection(p: TillProduct): void {
  const label = p.name;
  const byId = new Map(p.variants.map((v) => [v.variantId, v]));
  const defaultVariant = byId.get(p.defaultVariantId);
  expect(defaultVariant, `${label}: defaultVariantId is one of variants`).toBeDefined();

  // Kinds and positions.
  expect(p.axes.map((a) => a.kind), label).toEqual(p.axes.map(() => 'variant'));
  expect(p.axes.map((a) => a.position), label).toEqual(p.axes.map((_, i) => i + 1));
  for (const g of p.modifierGroups) {
    expect(g.kind, label).toBe('modifier');
    expect(g.select, label).toBe(g.max === 1 ? 'single' : 'multi');
    expect(g.required, label).toBe(g.min >= 1);
  }

  // Exactly one isDefault per axis, and together they resolve to defaultVariantId.
  for (const axis of p.axes) expect(axis.values.filter((v) => v.isDefault), `${label}/${axis.name}`).toHaveLength(1);
  const defaultTuple = p.axes.map((axis) => axis.values.find((v) => v.isDefault)!.valueId);
  expect(defaultTuple, `${label}: defaults resolve to defaultVariantId`).toEqual(defaultVariant!.axisValueIds);

  // Every variant is reachable by exactly one tuple of LISTED values; every listed value is used.
  const keys = new Set<string>();
  for (const v of p.variants) {
    expect(v.axisValueIds, label).toHaveLength(p.axes.length);
    v.axisValueIds.forEach((id, i) => {
      expect(p.axes[i]!.values.map((x) => x.valueId), `${label}: ${id} listed on axis ${i + 1}`).toContain(id);
    });
    // The names line up with the ids, so description and axisValueIds tell the same story.
    expect(v.axisValues, label).toEqual(v.axisValueIds.map((id, i) => p.axes[i]!.values.find((x) => x.valueId === id)!.name));
    keys.add(v.axisValueIds.join('|'));
  }
  expect(keys.size, `${label}: tuples are unique`).toBe(p.variants.length);
  p.axes.forEach((axis, i) => {
    for (const value of axis.values) {
      expect(p.variants.some((v) => v.axisValueIds[i] === value.valueId), `${label}: ${value.name} is used`).toBe(true);
    }
  });

  // basePriceInclMinor.
  let expected = defaultVariant!.unitPriceInclMinor;
  for (const g of p.modifierGroups) {
    for (const o of g.options) if (g.defaultOptionIds.includes(o.optionId)) expected += o.deltaInclMinor;
  }
  expect(p.basePriceInclMinor, `${label}: basePrice`).toBe(expected);
}

async function category(): Promise<string> {
  return (await createCategory(db, A, { name: 'Tøj' })).id;
}

/** The active variant of `productId` with exactly these value names, by position. */
async function variantOf(productId: string, names: readonly string[]): Promise<string> {
  const detail = await getProduct(db, A, productId);
  const nameOf = new Map(detail.axes.flatMap((a) => a.values.map((v) => [v.id, v.name] as const)));
  const found = detail.variants.find(
    (v) => v.archivedAt === null && v.axisValueIds.map((id) => nameOf.get(id)).join('|') === names.join('|'),
  );
  if (found === undefined) throw new Error(`no active variant ${names.join(', ')}`);
  return found.id;
}

function valueId(p: TillProduct, axis: number, name: string): string {
  const v = p.axes[axis]?.values.find((x) => x.name === name);
  if (v === undefined) throw new Error(`no listed value ${name} on axis ${axis + 1}`);
  return v.valueId;
}

describe('AC-32 · on the seed', () => {
  it('every product satisfies the invariants; Caffè latte defaults to Lille + Sødmælk at 40,00', async () => {
    await seedCafeProve(db, A);
    const view = await getTillView(db, A);
    for (const p of allProducts(view)) assertProjection(p);

    const latte = mustFind(view, 'Caffè latte');
    expect(latte.axes).toHaveLength(1);
    expect(latte.axes[0]).toMatchObject({ kind: 'variant', name: 'Størrelse', position: 1 });
    expect(latte.axes[0]!.values.map((v) => [v.name, v.isDefault])).toEqual([['Lille', true], ['Stor', false]]);
    const lille = latte.variants.find((v) => v.variantId === latte.defaultVariantId)!;
    expect(lille.description).toBe('Caffè latte, Lille');
    expect(latte.basePriceInclMinor).toBe(4000n);
    const maelk = latte.modifierGroups.find((g) => g.name === 'Mælk')!;
    expect(maelk.defaultOptionIds).toEqual([maelk.options.find((o) => o.name === 'Sødmælk')!.optionId]);
    expect(latte.modifierGroups.find((g) => g.name === 'Ekstra')!.defaultOptionIds).toEqual([]);

    // A product without axes: axes [], its only variant is the default, base = its price (+ defaults).
    const espresso = mustFind(view, 'Espresso');
    expect(espresso.axes).toEqual([]);
    expect(espresso.variants[0]?.axisValueIds).toEqual([]);
    expect(espresso.defaultVariantId).toBe(espresso.variants[0]?.variantId);
    expect(espresso.basePriceInclMinor).toBe(2800n);
  });
});

describe('AC-32 · general fixtures', () => {
  it('a sparse 2-axis grid whose flagged default tuple is archived: isDefault follows the first variant', async () => {
    const { productId } = await createProduct(db, A, { categoryId: await category(), name: 'T-shirt', priceInclMinor: 19900n });
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'L'] });
    await addAxis(db, A, productId, { name: 'Farve', values: ['Sort', 'Hvid'] });
    // Non-additive prices (sort/S 199, hvid/L 219).
    await setVariantPrice(db, A, await variantOf(productId, ['L', 'Hvid']), 21900n);
    let p = mustFind(await getTillView(db, A), 'T-shirt');
    await setDefaultAxisValue(db, A, valueId(p, 0, 'L'));
    await setDefaultAxisValue(db, A, valueId(p, 1, 'Hvid'));

    // Flagged tuple emitted: it is the default.
    p = mustFind(await getTillView(db, A), 'T-shirt');
    assertProjection(p);
    expect(p.variants.find((v) => v.variantId === p.defaultVariantId)?.description).toBe('T-shirt, L, Hvid');
    expect(p.basePriceInclMinor).toBe(21900n);

    // Archive that combination: sparse grid, and the flags still point at L and Hvid.
    await archiveVariant(db, A, await variantOf(productId, ['L', 'Hvid']));
    p = mustFind(await getTillView(db, A), 'T-shirt');
    assertProjection(p);
    expect(p.variants).toHaveLength(3);
    expect(p.variants.find((v) => v.variantId === p.defaultVariantId)?.description).toBe('T-shirt, S, Sort');
    expect(p.axes.map((a) => a.values.filter((v) => v.isDefault).map((v) => v.name))).toEqual([['S'], ['Sort']]);
    // Both values are still listed (each is used by some emitted variant): item 4 must disable L+Hvid.
    expect(p.axes.map((a) => a.values.map((v) => v.name))).toEqual([['S', 'L'], ['Sort', 'Hvid']]);
    expect(p.basePriceInclMinor).toBe(19900n);
  });

  it('a value used by no emitted variant is not listed', async () => {
    const { productId } = await createProduct(db, A, { categoryId: await category(), name: 'Hættetrøje', priceInclMinor: 39900n });
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'L'] });
    await addAxis(db, A, productId, { name: 'Farve', values: ['Sort', 'Hvid'] });
    await archiveVariant(db, A, await variantOf(productId, ['L', 'Sort']));
    await archiveVariant(db, A, await variantOf(productId, ['L', 'Hvid']));
    const p = mustFind(await getTillView(db, A), 'Hættetrøje');
    assertProjection(p);
    expect(p.axes.map((a) => a.values.map((v) => v.name))).toEqual([['S'], ['Sort', 'Hvid']]);
  });

  it('a 3-axis grid: every emitted variant is reachable by exactly one tuple', async () => {
    const { productId } = await createProduct(db, A, { categoryId: await category(), name: 'Sneaker', priceInclMinor: 89900n });
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['40', '41', '42'] });
    await addAxis(db, A, productId, { name: 'Farve', values: ['Sort', 'Hvid'] });
    await addAxis(db, A, productId, { name: 'Bredde', values: ['Normal', 'Bred'] });
    await archiveVariant(db, A, await variantOf(productId, ['41', 'Hvid', 'Bred']));
    let p = mustFind(await getTillView(db, A), 'Sneaker');
    assertProjection(p);
    expect(p.axes.map((a) => [a.name, a.position])).toEqual([['Størrelse', 1], ['Farve', 2], ['Bredde', 3]]);
    expect(p.variants).toHaveLength(11);
    // No flags: first listed value on each axis.
    expect(p.axes.map((a) => a.values.find((v) => v.isDefault)?.name)).toEqual(['40', 'Sort', 'Normal']);

    await setDefaultAxisValue(db, A, valueId(p, 0, '42'));
    await setDefaultAxisValue(db, A, valueId(p, 2, 'Bred'));
    p = mustFind(await getTillView(db, A), 'Sneaker');
    assertProjection(p);
    expect(p.variants.find((v) => v.variantId === p.defaultVariantId)?.description).toBe('Sneaker, 42, Sort, Bred');
  });

  it('an axis with no flag defaults to its first listed value; the other axis keeps its flag', async () => {
    const { productId } = await createProduct(db, A, { categoryId: await category(), name: 'Kjole', priceInclMinor: 49900n });
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M', 'L'] });
    await addAxis(db, A, productId, { name: 'Farve', values: ['Rød', 'Blå'] });
    let p = mustFind(await getTillView(db, A), 'Kjole');
    await setDefaultAxisValue(db, A, valueId(p, 1, 'Blå'));
    p = mustFind(await getTillView(db, A), 'Kjole');
    assertProjection(p);
    expect(p.axes.map((a) => a.values.find((v) => v.isDefault)?.name)).toEqual(['S', 'Blå']);
  });

  it('an axis whose flagged value is archived falls back (service clears the flag; a planted flag is ignored too)', async () => {
    const { productId } = await createProduct(db, A, { categoryId: await category(), name: 'Bluse', priceInclMinor: 29900n });
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M', 'L'] });
    let p = mustFind(await getTillView(db, A), 'Bluse');
    const m = valueId(p, 0, 'M');
    await setDefaultAxisValue(db, A, m);
    await archiveAxisValue(db, A, m);
    p = mustFind(await getTillView(db, A), 'Bluse');
    assertProjection(p);
    expect(p.axes[0]!.values.map((v) => [v.name, v.isDefault])).toEqual([['S', true], ['L', false]]);

    // Belt: a flag planted on the archived value by raw SQL (outside the service) is not listed, so ignored.
    await db.query('UPDATE catalogue_axis_value SET is_default = true WHERE company_id = $1 AND id = $2', [A, m]);
    p = mustFind(await getTillView(db, A), 'Bluse');
    assertProjection(p);
    expect(p.axes[0]!.values.find((v) => v.isDefault)?.name).toBe('S');
  });

  it('basePrice adds the default option deltas of every attached group', async () => {
    const { productId } = await createProduct(db, A, { categoryId: await category(), name: 'Latte', priceInclMinor: 4000n });
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille', 'Stor'] });
    await setVariantPrice(db, A, await variantOf(productId, ['Stor']), 4800n);
    const milk = await createModifierGroup(db, A, {
      name: 'Mælk',
      rule: { min: 1, max: 1 },
      options: [{ name: 'Havre', deltaInclMinor: 500n }, { name: 'Sødmælk', deltaInclMinor: 0n }],
    });
    const shot = await createModifierGroup(db, A, {
      name: 'Shot',
      rule: { min: 1, max: 1 },
      options: [{ name: 'Enkelt', deltaInclMinor: 0n }, { name: 'Dobbelt', deltaInclMinor: 600n }],
    });
    await attachModifierGroup(db, A, productId, milk.id);
    await attachModifierGroup(db, A, productId, shot.id);
    let p = mustFind(await getTillView(db, A), 'Latte');
    assertProjection(p);
    expect(p.basePriceInclMinor).toBe(4000n + 500n + 0n); // no flags: first options (Havre, Enkelt)

    await setDefaultModifierOption(db, A, milk.id, milk.options[1]!.id);
    await setDefaultModifierOption(db, A, shot.id, shot.options[1]!.id);
    await setDefaultAxisValue(db, A, valueId(p, 0, 'Stor'));
    p = mustFind(await getTillView(db, A), 'Latte');
    assertProjection(p);
    expect(p.basePriceInclMinor).toBe(4800n + 0n + 600n);
  });
});
