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
import { catalogueDb, closeAll, COMPANY_A, LEG } from './support/db';

/**
 * Postgres leg only: waits (up to 5 s) until some backend is blocked on a row lock, so a competing
 * call started without `await` is provably waiting before the lock holder commits. If it never
 * blocks (the lock under test is missing), the wait just times out and the assertion catches it.
 */
async function waitForLockWaiter(db: Db): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    const [row] = await db.query<{ n: number }>('SELECT count(*)::integer AS n FROM pg_locks WHERE NOT granted');
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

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

  // R2: deterministic. A transaction holds the variant's row lock and appends 4500 WITHOUT committing;
  // setVariantPrice(4500) is started and left blocked; then the holder commits. With the FOR UPDATE
  // before the read, the competitor sees 4500 and appends nothing. Without it, it reads the committed
  // 4200 while the holder is still open and appends a second 4500 (3 rows).
  // PGlite is single-connection, so this can only be shown on the Postgres leg.
  it.runIf(LEG === 'Postgres')('identical edit behind a held lock appends nothing (Postgres leg only)', async () => {
    const { variantId } = await latte(4200n);
    let competitor: Promise<{ changed: boolean }> | undefined;
    await db.transaction(async (tx) => {
      await tx.query('SELECT id FROM catalogue_variant WHERE company_id = $1 AND id = $2 FOR UPDATE', [A, variantId]);
      await tx.query('INSERT INTO catalogue_variant_price (company_id, variant_id, amount_incl_minor) VALUES ($1, $2, $3)', [A, variantId, 4500n]);
      competitor = setVariantPrice(db, A, variantId, 4500n);
      await waitForLockWaiter(db);
    });
    expect(await competitor).toEqual({ changed: false });
    expect((await getVariantPriceHistory(db, A, variantId)).map((h) => h.amountInclMinor)).toEqual([4200n, 4500n]);
  });

  it('reports when the lock-holding assertions did not run', () => {
    if (LEG !== 'Postgres') {
      console.log(`[U-C2 F3(c) ${LEG}] lock-holding test SKIPPED: PGlite is single-connection; the Postgres leg in CI is the proof.`);
    }
    expect(LEG === 'Postgres' || LEG === 'PGlite').toBe(true);
  });

  it('sequential identical edit appends nothing (both legs)', async () => {
    const { variantId } = await latte(4200n);
    expect(await setVariantPrice(db, A, variantId, 4500n)).toEqual({ changed: true });
    expect(await setVariantPrice(db, A, variantId, 4500n)).toEqual({ changed: false });
    expect((await getVariantPriceHistory(db, A, variantId)).map((h) => h.amountInclMinor)).toEqual([4200n, 4500n]);
  });

  it('unknown variant ids are NOT_FOUND', async () => {
    for (const id of [randomUUID(), 'nope']) {
      await expect(getVariantPriceHistory(db, A, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(setVariantPrice(db, A, id, 1n)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
  });
});
