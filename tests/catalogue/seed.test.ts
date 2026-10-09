/**
 * U-C4 — the "Café Prøve" seed (AC-24).
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI (as `pos_app`,
 * so the seed is also proven to need nothing beyond the catalogue grants: SELECT/INSERT and the
 * column-level UPDATEs the services use).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCategory } from '../../src/catalogue/categories';
import { CatalogueError } from '../../src/catalogue/errors';
import { listModifierGroups } from '../../src/catalogue/modifiers';
import { listProducts } from '../../src/catalogue/products';
import { SEED_COMPANY, seedCafeProve } from '../../src/catalogue/seed';
import { getTillView } from '../../src/catalogue/till-view';
import type { Db } from '../../src/db/port';
import { catalogueDb, CATALOGUE_TABLES, closeAll, COMPANY_A, COMPANY_B } from './support/db';

afterEach(closeAll);

let db: Db;
beforeEach(async () => {
  db = await catalogueDb();
});

const A = COMPANY_A.id;

async function rowCounts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of CATALOGUE_TABLES) {
    const [row] = await db.query<{ n: number }>(`SELECT count(*)::integer AS n FROM ${table}`);
    out[table] = row?.n ?? -1;
  }
  return out;
}

describe('seedCafeProve', () => {
  it('SEED_COMPANY is the sample CVR and names no real business', () => {
    expect(SEED_COMPANY).toEqual({ cvr: '12345678', name: 'Café Prøve' });
  });

  it('loads 30–60 active variants across the four categories, in that order', async () => {
    expect(await seedCafeProve(db, A)).toEqual({ loaded: true });
    const view = await getTillView(db, A);
    expect(view.categories.map((c) => c.name)).toEqual(['Varme drikke', 'Kolde drikke', 'Kage', 'Frokost']);
    const variants = view.categories.flatMap((c) => c.products.flatMap((p) => p.variants));
    expect(variants.length).toBeGreaterThanOrEqual(30);
    expect(variants.length).toBeLessThanOrEqual(60);
    for (const c of view.categories) expect(c.products.length).toBeGreaterThan(0);
    expect(new Set(variants.map((v) => v.artId)).size).toBe(variants.length);
  });

  it('has the reusable Mælk group exactly: Sødmælk 0,00 / Havre 5,00 / Soja 5,00, rule 1/1', async () => {
    await seedCafeProve(db, A);
    const maelk = (await listModifierGroups(db, A)).filter((g) => g.name === 'Mælk');
    expect(maelk).toHaveLength(1);
    expect(maelk[0]?.rule).toEqual({ min: 1, max: 1 });
    expect(maelk[0]?.archivedAt).toBeNull();
    expect(maelk[0]?.options.map((o) => [o.name, o.deltaInclMinor, o.archivedAt])).toEqual([
      ['Sødmælk', 0n, null],
      ['Havre', 500n, null],
      ['Soja', 500n, null],
    ]);
    // Reusable: attached to more than one product.
    const view = await getTillView(db, A);
    const withMaelk = view.categories.flatMap((c) => c.products).filter((p) => p.modifierGroups.some((g) => g.name === 'Mælk'));
    expect(withMaelk.length).toBeGreaterThan(1);
  });

  it('has Cappuccino at 38,00 with one size and Mælk attached (T2); no Chai latte (T1) and no T-shirt (T4); only class 1', async () => {
    await seedCafeProve(db, A);
    const view = await getTillView(db, A);
    const products = view.categories.flatMap((c) => c.products);
    const cappuccino = products.filter((p) => p.name === 'Cappuccino');
    expect(cappuccino).toHaveLength(1);
    expect(cappuccino[0]?.variants.map((v) => [v.description, v.unitPriceInclMinor])).toEqual([['Cappuccino', 3800n]]);
    expect(cappuccino[0]?.modifierGroups.map((g) => g.name)).toEqual(['Mælk']);

    const all = await listProducts(db, A, { includeArchived: true });
    expect(all.some((p) => /chai/i.test(p.name))).toBe(false);
    expect(all.some((p) => /t-?shirt/i.test(p.name))).toBe(false);
    expect(all.every((p) => p.vatCode === '1' && p.variants.every((v) => v.vatCodeOverride === null))).toBe(true);
    expect(products.flatMap((p) => p.variants).every((v) => v.vatCode === '1')).toBe(true);
  });

  describe('AC-24 amended (U-C7, RECONCILE-PROTO §5)', () => {
    it('Mælk defaults to Sødmælk, in the admin read and in the till view', async () => {
      await seedCafeProve(db, A);
      const maelk = (await listModifierGroups(db, A)).find((g) => g.name === 'Mælk')!;
      const sodmaelk = maelk.options.find((o) => o.name === 'Sødmælk')!;
      expect(maelk.defaultOptionId).toBe(sodmaelk.id);
      expect(maelk.options.filter((o) => o.isDefault).map((o) => o.name)).toEqual(['Sødmælk']);
      const view = await getTillView(db, A);
      for (const p of view.categories.flatMap((c) => c.products)) {
        for (const g of p.modifierGroups.filter((x) => x.name === 'Mælk')) expect(g.defaultOptionIds).toEqual([sodmaelk.id]);
      }
    });

    it('every product named longer than 14 code points has exactly the planned short label; the others have none', async () => {
      await seedCafeProve(db, A);
      const expected: Record<string, string> = {
        'Hjemmelavet limonade': 'Limonade',
        'Dobbelt espresso': 'Dbl. espresso',
        'Sandwich med kylling': 'Kylling',
        'Sandwich med laks': 'Laks',
        Vegetarsandwich: 'Vegetar',
        'Tærte med salat': 'Tærte',
      };
      const products = await listProducts(db, A);
      for (const p of products) {
        if ([...p.name].length > 14) expect(p.shortLabel, p.name).toBe(expected[p.name]);
        else expect(p.shortLabel, p.name).toBeNull();
      }
      expect(products.filter((p) => p.shortLabel !== null).map((p) => p.name).sort()).toEqual(Object.keys(expected).sort());
      // Tile text only: the descriptions still use the full names (D-378).
      const view = await getTillView(db, A);
      const kylling = view.categories.flatMap((c) => c.products).find((p) => p.name === 'Sandwich med kylling')!;
      expect(kylling.shortLabel).toBe('Kylling');
      expect(kylling.variants[0]?.description).toBe('Sandwich med kylling');
    });

    it("every sized product's Lille is its flagged axis default", async () => {
      await seedCafeProve(db, A);
      const sized = (await listProducts(db, A)).filter((p) => p.axes.length > 0);
      expect(sized.length).toBeGreaterThan(0);
      for (const p of sized) {
        expect(p.axes).toHaveLength(1);
        expect(p.axes[0]!.values.filter((v) => v.isDefault).map((v) => v.name), p.name).toEqual(['Lille']);
      }
    });

    it('one removal group Uden (Løg, Tomat, 0,00, rule 0/∞) is attached to Sandwich med kylling only', async () => {
      await seedCafeProve(db, A);
      const uden = (await listModifierGroups(db, A)).filter((g) => g.name === 'Uden');
      expect(uden).toHaveLength(1);
      expect(uden[0]).toMatchObject({ presentation: 'removal', rule: { min: 0, max: null }, defaultOptionId: null });
      expect(uden[0]!.options.map((o) => [o.name, o.deltaInclMinor])).toEqual([['Løg', 0n], ['Tomat', 0n]]);
      const view = await getTillView(db, A);
      const withUden = view.categories.flatMap((c) => c.products).filter((p) => p.modifierGroups.some((g) => g.name === 'Uden'));
      expect(withUden.map((p) => p.name)).toEqual(['Sandwich med kylling']);
      const group = withUden[0]!.modifierGroups.find((g) => g.name === 'Uden')!;
      expect(group.options.map((o) => o.receiptName)).toEqual(['Uden Løg', 'Uden Tomat']);
      expect(group).toMatchObject({ kind: 'modifier', presentation: 'removal', select: 'multi', required: false, defaultOptionIds: [] });
    });

    it('the variant count is unchanged (36, inside 30–60)', async () => {
      await seedCafeProve(db, A);
      const view = await getTillView(db, A);
      expect(view.categories.flatMap((c) => c.products.flatMap((p) => p.variants))).toHaveLength(36);
    });
  });

  it('a second call writes nothing and says loaded:false', async () => {
    await seedCafeProve(db, A);
    const before = await rowCounts();
    expect(await seedCafeProve(db, A)).toEqual({ loaded: false });
    expect(await rowCounts()).toEqual(before);
  });

  it('a company that already has any category is left alone', async () => {
    await createCategory(db, A, { name: 'Egen kategori' });
    const before = await rowCounts();
    expect(await seedCafeProve(db, A)).toEqual({ loaded: false });
    expect(await rowCounts()).toEqual(before);
  });

  it('seeds one company only; an unknown company is NOT_FOUND and writes nothing', async () => {
    await seedCafeProve(db, A);
    expect((await getTillView(db, COMPANY_B.id)).categories).toEqual([]);
    const before = await rowCounts();
    for (const bad of ['018f7b00-00c1-7000-8000-0000000000ff', 'nope']) {
      const error = await seedCafeProve(db, bad).then(() => undefined, (e: unknown) => e);
      expect(error).toBeInstanceOf(CatalogueError);
      expect((error as CatalogueError).code).toBe('NOT_FOUND');
    }
    expect(await rowCounts()).toEqual(before);
  });
});
