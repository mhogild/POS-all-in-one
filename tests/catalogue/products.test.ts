/**
 * U-C2 — products (AC-2, AC-1's product half, AC-7 price 0, AC-9 service, AC-10 service).
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { archiveCategory, createCategory, restoreCategory } from '../../src/catalogue/categories';
import { CatalogueError, type CatalogueErrorCode } from '../../src/catalogue/errors';
import {
  archiveProduct,
  createProduct,
  getProduct,
  getVariantPriceHistory,
  listProducts,
  reorderProducts,
  restoreProduct,
  updateProduct,
} from '../../src/catalogue/products';
import type { VatClassCode } from '../../src/catalogue/types';
import type { Db } from '../../src/db/port';
import { catalogueDb, closeAll, COMPANY_A, COMPANY_B } from './support/db';

afterEach(closeAll);

let db: Db;
beforeEach(async () => {
  db = await catalogueDb();
});

const A = COMPANY_A.id;
const B = COMPANY_B.id;

async function expectCode(code: CatalogueErrorCode, fn: () => Promise<unknown>): Promise<CatalogueError> {
  let thrown: unknown;
  try {
    await fn();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(CatalogueError);
  const error = thrown as CatalogueError;
  expect(error.code).toBe(code);
  expect(error.messageDa.length).toBeGreaterThan(0);
  return error;
}

async function category(name = 'Varme drikke', companyId = A): Promise<string> {
  return (await createCategory(db, companyId, { name })).id;
}

describe('createProduct', () => {
  it('creates one active product with exactly one variant, a V-artID, class 1 by default, and price row 1', async () => {
    const categoryId = await category();
    const created = await createProduct(db, A, { categoryId, name: ' Chai latte ', priceInclMinor: 4200n });
    expect(created.artId).toMatch(/^V[0-9a-f]{32}$/);

    const p = await getProduct(db, A, created.productId);
    expect(p).toMatchObject({ id: created.productId, categoryId, name: 'Chai latte', vatCode: '1', archivedAt: null, axes: [] });
    expect(p.variants).toEqual([
      { id: created.variantId, artId: created.artId, sku: null, axisValueIds: [], vatCodeOverride: null, priceInclMinor: 4200n, archivedAt: null },
    ]);
    expect(typeof p.variants[0]?.priceInclMinor).toBe('bigint');

    const history = await getVariantPriceHistory(db, A, created.variantId);
    expect(history.map((h) => h.amountInclMinor)).toEqual([4200n]);
  });

  it('accepts price 0 and VAT class 0', async () => {
    const categoryId = await category();
    const { productId } = await createProduct(db, A, { categoryId, name: 'Vand', priceInclMinor: 0n, vatCode: '0' });
    const p = await getProduct(db, A, productId);
    expect(p.vatCode).toBe('0');
    expect(p.variants[0]?.priceInclMinor).toBe(0n);
  });

  it('refuses a bad name, price or VAT class, and writes nothing', async () => {
    const categoryId = await category();
    await expectCode('INVALID_NAME', () => createProduct(db, A, { categoryId, name: '', priceInclMinor: 100n }));
    await expectCode('INVALID_PRICE', () => createProduct(db, A, { categoryId, name: 'X', priceInclMinor: -1n }));
    await expectCode('INVALID_PRICE', () =>
      createProduct(db, A, { categoryId, name: 'X', priceInclMinor: 42 as unknown as bigint }),
    );
    await expectCode('INVALID_VAT_CLASS', () =>
      createProduct(db, A, { categoryId, name: 'X', priceInclMinor: 100n, vatCode: '2' as VatClassCode }),
    );
    expect(await listProducts(db, A, { includeArchived: true })).toEqual([]);
  });

  it('refuses an archived category with PARENT_ARCHIVED and a missing one with NOT_FOUND', async () => {
    const categoryId = await category();
    await archiveCategory(db, A, categoryId);
    await expectCode('PARENT_ARCHIVED', () => createProduct(db, A, { categoryId, name: 'Latte', priceInclMinor: 100n }));
    await expectCode('NOT_FOUND', () => createProduct(db, A, { categoryId: randomUUID(), name: 'Latte', priceInclMinor: 100n }));
    expect(await listProducts(db, A, { includeArchived: true })).toEqual([]);
  });

  it('archive-then-recreate with the same name yields a NEW artID', async () => {
    const categoryId = await category();
    const first = await createProduct(db, A, { categoryId, name: 'Latte', priceInclMinor: 100n });
    await archiveProduct(db, A, first.productId);
    const second = await createProduct(db, A, { categoryId, name: 'Latte', priceInclMinor: 100n });
    expect(second.artId).not.toBe(first.artId);
    expect(second.productId).not.toBe(first.productId);
  });
});

describe('updateProduct', () => {
  it('edits name and class in place (no history) and moves between active categories', async () => {
    const hot = await category('Varme drikke');
    const cold = await category('Kolde drikke');
    const { productId, artId } = await createProduct(db, A, { categoryId: hot, name: 'Latte', priceInclMinor: 100n });
    await updateProduct(db, A, productId, { name: 'Café latte', vatCode: '0', categoryId: cold });
    const p = await getProduct(db, A, productId);
    expect(p).toMatchObject({ name: 'Café latte', vatCode: '0', categoryId: cold });
    expect(p.variants[0]?.artId).toBe(artId);
    expect((await listProducts(db, A, { categoryId: hot })).length).toBe(0);
  });

  it('refuses a move into an archived category with PARENT_ARCHIVED and changes nothing', async () => {
    const hot = await category('Varme drikke');
    const old = await category('Gammel');
    await archiveCategory(db, A, old);
    const { productId } = await createProduct(db, A, { categoryId: hot, name: 'Latte', priceInclMinor: 100n });
    await expectCode('PARENT_ARCHIVED', () => updateProduct(db, A, productId, { categoryId: old, name: 'Ny' }));
    expect(await getProduct(db, A, productId)).toMatchObject({ categoryId: hot, name: 'Latte' });
  });

  it('refuses bad patches and unknown ids', async () => {
    const hot = await category();
    const { productId } = await createProduct(db, A, { categoryId: hot, name: 'Latte', priceInclMinor: 100n });
    await expectCode('INVALID_NAME', () => updateProduct(db, A, productId, { name: ' ' }));
    await expectCode('INVALID_VAT_CLASS', () => updateProduct(db, A, productId, { vatCode: 'x' as VatClassCode }));
    await expectCode('NOT_FOUND', () => updateProduct(db, A, productId, { categoryId: randomUUID() }));
    await expectCode('NOT_FOUND', () => updateProduct(db, A, randomUUID(), { name: 'X' }));
  });
});

describe('reorderProducts', () => {
  it('writes the order within a category; mismatches are REORDER_MISMATCH with one message', async () => {
    const hot = await category();
    const other = await category('Kage');
    const p1 = (await createProduct(db, A, { categoryId: hot, name: 'P1', priceInclMinor: 1n })).productId;
    const p2 = (await createProduct(db, A, { categoryId: hot, name: 'P2', priceInclMinor: 1n })).productId;
    const p3 = (await createProduct(db, A, { categoryId: hot, name: 'P3', priceInclMinor: 1n })).productId;
    const elsewhere = (await createProduct(db, A, { categoryId: other, name: 'K', priceInclMinor: 1n })).productId;
    const archived = (await createProduct(db, A, { categoryId: hot, name: 'Z', priceInclMinor: 1n })).productId;
    await archiveProduct(db, A, archived);
    const bCat = (await createCategory(db, B, { name: 'B' })).id;
    const foreign = (await createProduct(db, B, { categoryId: bCat, name: 'B', priceInclMinor: 1n })).productId;

    await reorderProducts(db, A, hot, [p3, p1, p2]);
    expect((await listProducts(db, A, { categoryId: hot })).map((p) => p.name)).toEqual(['P3', 'P1', 'P2']);

    const messages = new Set<string>();
    for (const list of [
      [p3, p1],
      [p3, p1, p2, p2],
      [p3, p1, p2, randomUUID()],
      [p3, p1, p2, archived],
      [p3, p1, p2, elsewhere],
      [p3, p1, p2, foreign],
      [p3, p1, 'x'],
    ]) {
      messages.add((await expectCode('REORDER_MISMATCH', () => reorderProducts(db, A, hot, list))).messageDa);
    }
    expect(messages.size).toBe(1);
    expect((await listProducts(db, A, { categoryId: hot })).map((p) => p.name)).toEqual(['P3', 'P1', 'P2']);
    await expectCode('NOT_FOUND', () => reorderProducts(db, A, randomUUID(), []));
  });
});

describe('archiveProduct / restoreProduct', () => {
  it('archives the product and its variants; restore brings both back at the end of the category', async () => {
    const hot = await category();
    const a = await createProduct(db, A, { categoryId: hot, name: 'A', priceInclMinor: 1n });
    await createProduct(db, A, { categoryId: hot, name: 'B', priceInclMinor: 1n });
    await archiveProduct(db, A, a.productId);
    expect((await listProducts(db, A)).map((p) => p.name)).toEqual(['B']);
    const archived = await getProduct(db, A, a.productId);
    expect(archived.archivedAt).toBeInstanceOf(Date);
    expect(archived.variants[0]?.archivedAt).toBeInstanceOf(Date);

    await restoreProduct(db, A, a.productId);
    expect((await listProducts(db, A)).map((p) => p.name)).toEqual(['B', 'A']);
    const restored = await getProduct(db, A, a.productId);
    expect(restored.archivedAt).toBeNull();
    expect(restored.variants[0]?.archivedAt).toBeNull();
    // Price history survives the archive.
    expect((await getVariantPriceHistory(db, A, a.variantId)).length).toBe(1);
  });

  it('AC-1: archiving a category leaves its products\' own state unchanged; restoring brings them back', async () => {
    const hot = await category();
    const { productId } = await createProduct(db, A, { categoryId: hot, name: 'Latte', priceInclMinor: 1n });
    await archiveCategory(db, A, hot);
    const p = await getProduct(db, A, productId);
    expect(p.archivedAt).toBeNull();
    expect(p.variants[0]?.archivedAt).toBeNull();
    await restoreCategory(db, A, hot);
    expect((await listProducts(db, A)).map((x) => x.id)).toEqual([productId]);
  });

  it('refuses unknown ids with NOT_FOUND', async () => {
    await expectCode('NOT_FOUND', () => archiveProduct(db, A, randomUUID()));
    await expectCode('NOT_FOUND', () => restoreProduct(db, A, randomUUID()));
    await expectCode('NOT_FOUND', () => getProduct(db, A, 'nope'));
    await expectCode('NOT_FOUND', () => listProducts(db, A, { categoryId: randomUUID() }));
  });
});
