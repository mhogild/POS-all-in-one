/**
 * The shop's own code per variant (SKU): market-critic P1 item 5, D-89, D-1410.
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI (as `pos_app`,
 * so the column grant is exercised too).
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { archiveCategory, createCategory, listCategories } from '../../src/catalogue/categories';
import { CatalogueError, type CatalogueErrorCode } from '../../src/catalogue/errors';
import {
  addAxis,
  archiveProduct,
  archiveVariant,
  createProduct,
  getProduct,
  lockProductForSave,
  restoreVariant,
  setVariantPrice,
  setVariantSku,
} from '../../src/catalogue/products';
import { normaliseSku } from '../../src/catalogue/sku';
import type { Db } from '../../src/db/port';
import { ownerFor } from '../support/db-handles';
import { catalogueDb, closeAll, COMPANY_A, COMPANY_B } from './support/db';

const A: string = COMPANY_A.id;
const B: string = COMPANY_B.id;

let db: Db;
beforeEach(async () => {
  db = await catalogueDb();
});
afterEach(closeAll);

async function expectCode(code: CatalogueErrorCode, fn: () => unknown): Promise<CatalogueError> {
  let thrown: unknown;
  try {
    await fn();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(CatalogueError);
  expect((thrown as CatalogueError).code).toBe(code);
  return thrown as CatalogueError;
}

async function product(name: string, company = A): Promise<{ productId: string; variantId: string }> {
  const categoryId = (await createCategory(db, company, { name: `Tøj ${name}` })).id;
  return createProduct(db, company, { categoryId, name, priceInclMinor: 19900n });
}
const skuOf = async (productId: string, variantId: string, company = A): Promise<string | null | undefined> =>
  (await getProduct(db, company, productId)).variants.find((v) => v.id === variantId)?.sku;

describe('normaliseSku', () => {
  it.each([
    [' ts-m-sort ', 'TS-M-SORT'],
    ['blå/38.5_x', 'BLÅ/38.5_X'],
    ['bla\u030a', 'BLÅ'], // decomposed å
    ['5701234567890', '5701234567890'],
    ['   ', null],
  ])('%j is stored as %j', (typed, stored) => expect(normaliseSku(typed)).toBe(stored));

  it.each(['TS M', '-TS', 'TS;1', 'ß', 'TS\n1', 'A'.repeat(41), '<b>'])('%j is refused', async (typed) => {
    await expectCode('INVALID_SKU', () => normaliseSku(typed));
  });
});

describe('setVariantSku', () => {
  it('a new variant has none; setting, changing and clearing leave the article id and the price alone', async () => {
    const tee = await product('T-shirt');
    const before = (await getProduct(db, A, tee.productId)).variants[0]!;
    expect(before.sku).toBeNull();
    await setVariantSku(db, A, tee.variantId, 'ts-1');
    await setVariantSku(db, A, tee.variantId, 'ts-2');
    expect((await getProduct(db, A, tee.productId)).variants[0]).toEqual({ ...before, sku: 'TS-2' });
    await setVariantSku(db, A, tee.variantId, '');
    expect((await getProduct(db, A, tee.productId)).variants[0]).toEqual(before);
  });

  it('a code in use on another active variant is refused, ignoring case, and names the product', async () => {
    const tee = await product('T-shirt');
    const cap = await product('Kasket');
    await setVariantSku(db, A, tee.variantId, 'X-1');
    const error = await expectCode('SKU_TAKEN', () => setVariantSku(db, A, cap.variantId, 'x-1'));
    expect(error.messageDa).toBe('SKU X-1 bruges allerede på T-shirt.');
    expect(await skuOf(cap.productId, cap.variantId)).toBeNull();
    expect(await skuOf(tee.productId, tee.variantId)).toBe('X-1');
  });

  it('size × colour: new combinations start without a code, and can take the archived base variant\'s', async () => {
    const tee = await product('T-shirt');
    await setVariantSku(db, A, tee.variantId, 'TS');
    await addAxis(db, A, tee.productId, { name: 'Størrelse', values: ['S', 'M'] });
    await addAxis(db, A, tee.productId, { name: 'Farve', values: ['sort', 'hvid'] });
    const grid = (await getProduct(db, A, tee.productId)).variants.filter((v) => v.archivedAt === null);
    expect(grid).toHaveLength(4);
    expect(grid.map((v) => v.sku)).toEqual([null, null, null, null]);
    await setVariantSku(db, A, grid[0]!.id, 'TS');
    expect(await skuOf(tee.productId, grid[0]!.id)).toBe('TS');
    expect(await skuOf(tee.productId, tee.variantId)).toBeNull();
  });

  it('a variant archived and restored keeps its code, unless another variant took it meanwhile', async () => {
    const tee = await product('T-shirt');
    const cap = await product('Kasket');
    await addAxis(db, A, tee.productId, { name: 'Størrelse', values: ['S', 'M'] });
    const [s, m] = (await getProduct(db, A, tee.productId)).variants.filter((v) => v.archivedAt === null);
    await setVariantSku(db, A, s!.id, 'S1');
    await setVariantSku(db, A, m!.id, 'M1');
    await archiveVariant(db, A, s!.id);
    await archiveVariant(db, A, m!.id);
    await setVariantSku(db, A, cap.variantId, 'M1');
    await restoreVariant(db, A, s!.id);
    await restoreVariant(db, A, m!.id);
    expect(await skuOf(tee.productId, s!.id)).toBe('S1');
    expect(await skuOf(tee.productId, m!.id)).toBeNull();
    expect(await skuOf(cap.productId, cap.variantId)).toBe('M1');
  });

  it('an archived product\'s code is free to take, and two writes for one code leave one holder', async () => {
    const old = await product('Gammel');
    const a = await product('A');
    const b = await product('B');
    await setVariantSku(db, A, old.variantId, 'K');
    await archiveProduct(db, A, old.productId);
    const results = await Promise.allSettled([setVariantSku(db, A, a.variantId, 'K'), setVariantSku(db, A, b.variantId, 'K')]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect((lost.reason as CatalogueError).code).toBe('SKU_TAKEN');
  });

  it('that holds with every category archived too (the lock must not depend on an active one)', async () => {
    const made = [await product('A'), await product('B'), await product('C')];
    for (const c of await listCategories(db, A)) await archiveCategory(db, A, c.id);
    const results = await Promise.allSettled(made.map((p) => setVariantSku(db, A, p.variantId, 'K')));
    const lost = results.filter((r) => r.status === 'rejected').map((r) => (r.reason as CatalogueError).code);
    expect(lost).toEqual(['SKU_TAKEN', 'SKU_TAKEN']);
  });

  it('saves that visit the same variants in opposite orders both finish (a deadlock on Postgres without the lock)', async () => {
    const tee = await product('T-shirt');
    await addAxis(db, A, tee.productId, { name: 'Størrelse', values: ['S', 'M', 'L'] });
    const ids = (await getProduct(db, A, tee.productId)).variants.filter((v) => v.archivedAt === null).map((v) => v.id);
    const save = (order: readonly string[], price: bigint): Promise<void> =>
      db.transaction(async (tx) => {
        await lockProductForSave(tx, A, tee.productId);
        for (const id of order) await setVariantPrice(tx, A, id, price);
      });
    for (let i = 0; i < 10; i += 1) {
      await Promise.all([save(ids, BigInt(1000 + i)), save([...ids].reverse(), BigInt(2000 + i))]);
    }
    const prices = (await getProduct(db, A, tee.productId)).variants.filter((v) => v.archivedAt === null).map((v) => v.priceInclMinor);
    expect(new Set(prices).size).toBe(1);
  });

  it('tenants: the same code is fine in two companies, and a foreign variant is NOT_FOUND', async () => {
    const mine = await product('T-shirt');
    const theirs = await product('T-shirt', B);
    await setVariantSku(db, A, mine.variantId, 'TS');
    await setVariantSku(db, B, theirs.variantId, 'TS');
    expect(await skuOf(theirs.productId, theirs.variantId, B)).toBe('TS');
    await expectCode('NOT_FOUND', () => setVariantSku(db, A, theirs.variantId, 'NY'));
    await expectCode('NOT_FOUND', () => setVariantSku(db, A, randomUUID(), 'NY'));
    expect(await skuOf(theirs.productId, theirs.variantId, B)).toBe('TS');
  });
});

describe('the variant SKU migration', () => {
  const dir = new URL('../../db/migrations/', import.meta.url);
  const files = readdirSync(dir).filter((n) => n.endsWith('_variant_sku.sql'));

  it('the database itself refuses a malformed and a duplicate code, and the file applies again unchanged', async () => {
    expect(files).toHaveLength(1);
    const tee = await product('T-shirt');
    const cap = await product('Kasket');
    const write = (id: string, sku: string): Promise<unknown> =>
      db.query('UPDATE catalogue_variant SET sku = $2 WHERE id = $1', [id, sku]);
    await write(tee.variantId, 'BLÅ-1');
    await expect(write(cap.variantId, 'BLÅ-1')).rejects.toThrow(/constraint "catalogue_variant_sku_key"/);
    for (const bad of ['blå', '', 'A B', '-A', 'A'.repeat(41)]) {
      await expect(write(cap.variantId, bad), bad).rejects.toThrow(/constraint "catalogue_variant_sku_check"/);
    }
    const sql = readFileSync(new URL(files[0]!, dir), 'utf8');
    await ownerFor(db).query(sql);
    await ownerFor(db).query(sql);
    expect(await skuOf(tee.productId, tee.variantId)).toBe('BLÅ-1');
  });
});
