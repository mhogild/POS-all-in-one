/**
 * U-C2 — variant price history (AC-8 variants half, AC-7 price 0).
 *
 * History is append-only AT THE APPLICATION LAYER ONLY: these tests prove the service never rewrites
 * it, and `no-delete.test.ts` proves no source path can. Nothing in the database stops a raw UPDATE.
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCategory } from '../../src/catalogue/categories';
import { CatalogueError } from '../../src/catalogue/errors';
import {
  addAxis,
  addAxisValue,
  archiveProduct,
  archiveVariant,
  createProduct,
  getProduct,
  getVariantPriceHistory,
  setVariantPrice,
} from '../../src/catalogue/products';
import type { Db } from '../../src/db/port';
import { catalogueDb, closeAll, COMPANY_A } from './support/db';

afterEach(closeAll);

let db: Db;
beforeEach(async () => {
  db = await catalogueDb();
});

const A = COMPANY_A.id;

async function latte(price = 4200n): Promise<{ productId: string; variantId: string }> {
  const categoryId = (await createCategory(db, A, { name: 'Varme drikke' })).id;
  return createProduct(db, A, { categoryId, name: 'Latte', priceInclMinor: price });
}

async function rowCount(variantId: string): Promise<bigint> {
  const [row] = await db.query<{ n: bigint }>(
    'SELECT count(*) AS n FROM catalogue_variant_price WHERE variant_id = $1',
    [variantId],
  );
  return row?.n ?? -1n;
}

describe('setVariantPrice / getVariantPriceHistory', () => {
  it('row 1 is the creation price; each change appends ONE row holding the new amount, ordered by seq', async () => {
    const { productId, variantId } = await latte(4200n);
    expect(await setVariantPrice(db, A, variantId, 4500n)).toEqual({ changed: true });
    expect(await setVariantPrice(db, A, variantId, 3900n)).toEqual({ changed: true });

    const history = await getVariantPriceHistory(db, A, variantId);
    expect(history.map((h) => h.amountInclMinor)).toEqual([4200n, 4500n, 3900n]);
    for (const h of history) {
      expect(typeof h.seq).toBe('bigint');
      expect(typeof h.amountInclMinor).toBe('bigint');
      expect(h.recordedAt).toBeInstanceOf(Date);
    }
    const seqs = history.map((h) => h.seq);
    expect([...seqs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(seqs);
    expect(new Set(seqs).size).toBe(3);

    // The current price is the highest-seq row.
    expect((await getProduct(db, A, productId)).variants[0]?.priceInclMinor).toBe(3900n);
  });

  it('setting an unchanged price appends nothing', async () => {
    const { variantId } = await latte(4200n);
    expect(await setVariantPrice(db, A, variantId, 4200n)).toEqual({ changed: false });
    expect(await rowCount(variantId)).toBe(1n);
    await setVariantPrice(db, A, variantId, 0n);
    expect(await setVariantPrice(db, A, variantId, 0n)).toEqual({ changed: false });
    expect(await rowCount(variantId)).toBe(2n);
  });

  it('price 0 is accepted; a negative or non-bigint price is INVALID_PRICE and appends nothing', async () => {
    const { variantId } = await latte();
    await expect(setVariantPrice(db, A, variantId, 0n)).resolves.toEqual({ changed: true });
    for (const bad of [-1n, 4200, '4200', null, 2n ** 63n]) {
      const error = await setVariantPrice(db, A, variantId, bad as bigint).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CatalogueError);
      expect((error as CatalogueError).code).toBe('INVALID_PRICE');
    }
    expect(await rowCount(variantId)).toBe(2n);
  });

  it('the ceiling matches parseDanishPrice: 999 999 999 øre is accepted, one øre more is INVALID_PRICE', async () => {
    const { variantId } = await latte();
    await expect(setVariantPrice(db, A, variantId, 999_999_999n)).resolves.toEqual({ changed: true });
    await expect(setVariantPrice(db, A, variantId, 1_000_000_000n)).rejects.toMatchObject({ code: 'INVALID_PRICE' });
    const categoryId = (await createCategory(db, A, { name: 'Dyrt' })).id;
    await expect(
      createProduct(db, A, { categoryId, name: 'Guld', priceInclMinor: 1_000_000_000n }),
    ).rejects.toMatchObject({ code: 'INVALID_PRICE' });
    const { productId } = await createProduct(db, A, { categoryId, name: 'Sølv', priceInclMinor: 999_999_999n });
    const axis = await addAxis(db, A, productId, { name: 'Størrelse', values: ['S'] });
    await expect(
      addAxisValue(db, A, axis.id, { name: 'M', priceInclMinor: 1_000_000_000n }),
    ).rejects.toMatchObject({ code: 'INVALID_PRICE' });
    expect((await getVariantPriceHistory(db, A, variantId)).map((h) => h.amountInclMinor)).toEqual([4200n, 999_999_999n]);
  });

  it('history survives archiving the variant and the product, and an archived variant can still be repriced', async () => {
    const { productId, variantId } = await latte(4200n);
    await setVariantPrice(db, A, variantId, 4400n);
    await archiveVariant(db, A, variantId);
    await archiveProduct(db, A, productId);
    expect((await getVariantPriceHistory(db, A, variantId)).map((h) => h.amountInclMinor)).toEqual([4200n, 4400n]);
    await setVariantPrice(db, A, variantId, 4600n);
    expect((await getVariantPriceHistory(db, A, variantId)).map((h) => h.amountInclMinor)).toEqual([4200n, 4400n, 4600n]);
  });

  it('history survives the variant being superseded by an axis', async () => {
    const { productId, variantId } = await latte(4200n);
    await setVariantPrice(db, A, variantId, 4300n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille'] });
    expect((await getVariantPriceHistory(db, A, variantId)).map((h) => h.amountInclMinor)).toEqual([4200n, 4300n]);
    const lille = (await getProduct(db, A, productId)).variants.find((v) => v.archivedAt === null);
    // The new variant's own history starts at the extended variant's latest price.
    expect((await getVariantPriceHistory(db, A, lille?.id ?? '')).map((h) => h.amountInclMinor)).toEqual([4300n]);
  });

  it('concurrent different edits each append exactly one row; the current price is the last committed', async () => {
    const { productId, variantId } = await latte(4200n);
    const results = await Promise.all([setVariantPrice(db, A, variantId, 4500n), setVariantPrice(db, A, variantId, 4600n)]);
    expect(results).toEqual([{ changed: true }, { changed: true }]);
    const history = await getVariantPriceHistory(db, A, variantId);
    const amounts = history.map((h) => h.amountInclMinor);
    expect(amounts[0]).toBe(4200n);
    expect(amounts.slice(1).sort()).toEqual([4500n, 4600n]);
    expect((await getProduct(db, A, productId)).variants[0]?.priceInclMinor).toBe(history.at(-1)?.amountInclMinor);
  });

  it('concurrent IDENTICAL edits append ONE row: the second sees the first under the variant lock', async () => {
    // Without FOR UPDATE before the read, both transactions read 4200 and both append 4500 (3 rows):
    // observable on the Postgres leg, where the two transactions really overlap.
    const { variantId } = await latte(4200n);
    const results = await Promise.all([setVariantPrice(db, A, variantId, 4500n), setVariantPrice(db, A, variantId, 4500n)]);
    expect(results.map((r) => r.changed).sort()).toEqual([false, true]);
    expect((await getVariantPriceHistory(db, A, variantId)).map((h) => h.amountInclMinor)).toEqual([4200n, 4500n]);
  });

  it('unknown variant ids are NOT_FOUND', async () => {
    for (const id of [randomUUID(), 'nope']) {
      await expect(getVariantPriceHistory(db, A, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(setVariantPrice(db, A, id, 1n)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
  });
});
