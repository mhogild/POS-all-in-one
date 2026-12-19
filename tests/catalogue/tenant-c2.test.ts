/**
 * U-C2 — tenant isolation for every exported C2 function (AC-11, D-167 no-leak rule).
 *
 * Company A aims every C2 mutation and read at company B's ids. A target id gets `NOT_FOUND`; a reorder
 * list containing a B id gets `REORDER_MISMATCH`; and B's rows are byte-for-byte unchanged afterwards.
 * The test enumerates the modules' exports, so a new exported C2 function without a case here fails.
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import * as categories from '../../src/catalogue/categories';
import { CatalogueError, type CatalogueErrorCode } from '../../src/catalogue/errors';
import * as products from '../../src/catalogue/products';
import type { Db } from '../../src/db/port';
import { CATALOGUE_TABLES, catalogueDb, closeAll, COMPANY_A, COMPANY_B } from './support/db';

afterEach(closeAll);

const A = COMPANY_A.id;
const B = COMPANY_B.id;

/** Internal helpers exported from categories.ts for products.ts; they take no company-scoped target. */
const INTERNAL = new Set(['isUuid', 'notFound', 'reorderMismatch', 'assertSameSet', 'single', 'requireCompany', 'lockCategory']);

interface Graph {
  categoryId: string;
  otherCategoryId: string;
  productId: string;
  axisId: string;
  valueIds: string[];
  variantId: string;
  archivedValueId: string;
  archivedProductId: string;
}

async function graph(db: Db, companyId: string): Promise<Graph> {
  const categoryId = (await categories.createCategory(db, companyId, { name: 'Varme drikke' })).id;
  const otherCategoryId = (await categories.createCategory(db, companyId, { name: 'Kage' })).id;
  const { productId } = await products.createProduct(db, companyId, { categoryId, name: 'Latte', priceInclMinor: 4200n });
  const axis = await products.addAxis(db, companyId, productId, { name: 'Størrelse', values: ['Lille', 'Mellem', 'Stor'] });
  const valueIds = axis.values.map((v) => v.id);
  const archivedValueId = valueIds[2] as string;
  await products.archiveAxisValue(db, companyId, archivedValueId);
  const variantId = (await products.getProduct(db, companyId, productId)).variants.find((v) => v.archivedAt === null)?.id as string;
  const archivedProductId = (
    await products.createProduct(db, companyId, { categoryId, name: 'Gammel', priceInclMinor: 1n })
  ).productId;
  await products.archiveProduct(db, companyId, archivedProductId);
  return { categoryId, otherCategoryId, productId, axisId: axis.id, valueIds, variantId, archivedValueId, archivedProductId };
}

async function snapshot(db: Db, companyId: string): Promise<string[]> {
  const out: string[] = [];
  for (const table of CATALOGUE_TABLES) {
    const rows = await db.query<{ r: string }>(`SELECT t::text AS r FROM ${table} t WHERE company_id = $1 ORDER BY 1`, [companyId]);
    out.push(`${table}: ${rows.map((x) => x.r).join(' | ')}`);
  }
  return out;
}

let db: Db;
let a: Graph;
let b: Graph;
beforeEach(async () => {
  db = await catalogueDb();
  a = await graph(db, A);
  b = await graph(db, B);
});

type Case = readonly [fn: string, code: CatalogueErrorCode, call: () => Promise<unknown>];

function cases(): Case[] {
  const C = categories;
  const P = products;
  return [
    ['renameCategory', 'NOT_FOUND', () => C.renameCategory(db, A, b.categoryId, 'X')],
    ['archiveCategory', 'NOT_FOUND', () => C.archiveCategory(db, A, b.categoryId)],
    ['restoreCategory', 'NOT_FOUND', () => C.restoreCategory(db, A, b.categoryId)],
    ['reorderCategories', 'REORDER_MISMATCH', () => C.reorderCategories(db, A, [a.categoryId, a.otherCategoryId, b.categoryId])],
    ['reorderCategories', 'REORDER_MISMATCH', () => C.reorderCategories(db, A, [a.categoryId, b.categoryId])],

    ['createProduct', 'NOT_FOUND', () => P.createProduct(db, A, { categoryId: b.categoryId, name: 'X', priceInclMinor: 1n })],
    ['updateProduct', 'NOT_FOUND', () => P.updateProduct(db, A, b.productId, { name: 'X' })],
    ['updateProduct', 'NOT_FOUND', () => P.updateProduct(db, A, a.productId, { categoryId: b.categoryId })],
    ['reorderProducts', 'NOT_FOUND', () => P.reorderProducts(db, A, b.categoryId, [b.productId])],
    ['reorderProducts', 'REORDER_MISMATCH', () => P.reorderProducts(db, A, a.categoryId, [a.productId, b.productId])],
    ['reorderProducts', 'REORDER_MISMATCH', () => P.reorderProducts(db, A, a.categoryId, [b.productId])],
    ['archiveProduct', 'NOT_FOUND', () => P.archiveProduct(db, A, b.productId)],
    ['restoreProduct', 'NOT_FOUND', () => P.restoreProduct(db, A, b.archivedProductId)],
    ['getProduct', 'NOT_FOUND', () => P.getProduct(db, A, b.productId)],
    ['listProducts', 'NOT_FOUND', () => P.listProducts(db, A, { categoryId: b.categoryId })],
    ['addAxis', 'NOT_FOUND', () => P.addAxis(db, A, b.productId, { name: 'Farve', values: ['sort'] })],
    ['renameAxis', 'NOT_FOUND', () => P.renameAxis(db, A, b.axisId, 'X')],
    ['addAxisValue', 'NOT_FOUND', () => P.addAxisValue(db, A, b.axisId, { name: 'XL', priceInclMinor: 1n })],
    ['renameAxisValue', 'NOT_FOUND', () => P.renameAxisValue(db, A, b.valueIds[0] as string, 'X')],
    ['reorderAxisValues', 'NOT_FOUND', () => P.reorderAxisValues(db, A, b.axisId, b.valueIds.slice(0, 2))],
    ['reorderAxisValues', 'REORDER_MISMATCH', () => P.reorderAxisValues(db, A, a.axisId, [...a.valueIds.slice(0, 1), b.valueIds[1] as string])],
    ['archiveAxisValue', 'NOT_FOUND', () => P.archiveAxisValue(db, A, b.valueIds[0] as string)],
    ['restoreAxisValue', 'NOT_FOUND', () => P.restoreAxisValue(db, A, b.archivedValueId)],
    ['archiveVariant', 'NOT_FOUND', () => P.archiveVariant(db, A, b.variantId)],
    ['restoreVariant', 'NOT_FOUND', () => P.restoreVariant(db, A, b.variantId)],
    ['setVariantPrice', 'NOT_FOUND', () => P.setVariantPrice(db, A, b.variantId, 1n)],
    ['setVariantSku', 'NOT_FOUND', () => P.setVariantSku(db, A, b.variantId, 'X')],
    ['lockProductForSave', 'NOT_FOUND', () => db.transaction((tx) => P.lockProductForSave(tx, A, b.productId))],
    ['setVariantVatOverride', 'NOT_FOUND', () => P.setVariantVatOverride(db, A, b.variantId, '0')],
    ['getVariantPriceHistory', 'NOT_FOUND', () => P.getVariantPriceHistory(db, A, b.variantId)],

    // U-C7 presentation setters (RECONCILE-PROTO §6.3).
    ['setCategoryShortLabel', 'NOT_FOUND', () => C.setCategoryShortLabel(db, A, b.categoryId, 'X')],
    ['setCategoryShortLabel', 'NOT_FOUND', () => C.setCategoryShortLabel(db, A, b.categoryId, null)],
    ['setProductShortLabel', 'NOT_FOUND', () => P.setProductShortLabel(db, A, b.productId, 'X')],
    ['setProductAvailable', 'NOT_FOUND', () => P.setProductAvailable(db, A, b.productId, false)],
    ['setAxisValueShortLabel', 'NOT_FOUND', () => P.setAxisValueShortLabel(db, A, b.valueIds[0] as string, 'X')],
    ['setDefaultAxisValue', 'NOT_FOUND', () => P.setDefaultAxisValue(db, A, b.valueIds[1] as string)],
  ];
}

describe('AC-11 — company A cannot reach company B through any C2 function', () => {
  it('every exported C2 function that takes a target or a list has a cross-tenant case here', () => {
    const covered = new Set(cases().map(([fn]) => fn));
    const exported = [...Object.entries(categories), ...Object.entries(products)]
      .filter(([name, value]) => typeof value === 'function' && !INTERNAL.has(name))
      .map(([name]) => name);
    // createCategory, listCategories take no foreign target; they are covered below.
    const uncovered = exported.filter((name) => !covered.has(name) && !['createCategory', 'listCategories'].includes(name));
    expect(uncovered).toEqual([]);
  });

  it('each one is refused with the right code and B\'s rows are unchanged', async () => {
    const before = await snapshot(db, B);
    const failures: string[] = [];
    for (const [fn, code, call] of cases()) {
      const error = await call().then(
        () => undefined,
        (e: unknown) => e,
      );
      if (!(error instanceof CatalogueError) || error.code !== code) {
        failures.push(`${fn}: expected ${code}, got ${error instanceof CatalogueError ? error.code : String(error)}`);
      }
    }
    expect(failures).toEqual([]);
    expect(await snapshot(db, B)).toEqual(before);
  });

  it('listCategories / listProducts / createCategory never show or touch B', async () => {
    const before = await snapshot(db, B);
    const cats = await categories.listCategories(db, A, { includeArchived: true });
    expect(cats.map((c) => c.id).sort()).toEqual([a.categoryId, a.otherCategoryId].sort());
    const prods = await products.listProducts(db, A, { includeArchived: true });
    expect(prods.map((p) => p.id).sort()).toEqual([a.productId, a.archivedProductId].sort());
    await categories.createCategory(db, A, { name: 'Ny' });
    expect(await snapshot(db, B)).toEqual(before);
  });

  it('the same reorder lists that fail for A succeed for B with its own ids (the refusal is tenancy, not shape)', async () => {
    await categories.reorderCategories(db, B, [b.otherCategoryId, b.categoryId]);
    expect((await categories.listCategories(db, B)).map((c) => c.id)).toEqual([b.otherCategoryId, b.categoryId]);
  });
});
