/**
 * U-C2 — axes and variants (AC-3, D-167's restore-hole scenarios, AC-9 distinct artIDs, AC-10 override).
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCategory } from '../../src/catalogue/categories';
import { CatalogueError, type CatalogueErrorCode } from '../../src/catalogue/errors';
import {
  addAxis,
  addAxisValue,
  archiveAxisValue,
  archiveProduct,
  archiveVariant,
  createProduct,
  getProduct,
  getVariantPriceHistory,
  renameAxis,
  renameAxisValue,
  reorderAxisValues,
  restoreAxisValue,
  restoreProduct,
  restoreVariant,
  setVariantPrice,
  setVariantVatOverride,
  type AxisRow,
  type ProductDetail,
} from '../../src/catalogue/products';
import type { VatClassCode } from '../../src/catalogue/types';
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

async function newProduct(name: string, price: bigint): Promise<{ productId: string; variantId: string }> {
  const categoryId = (await createCategory(db, A, { name: 'Diverse' })).id;
  return createProduct(db, A, { categoryId, name, priceInclMinor: price });
}

interface V {
  label: string; // axis value names joined by "×", "" for the base variant
  id: string;
  artId: string;
  price: bigint;
  active: boolean;
  vat: VatClassCode | null;
}

function view(p: ProductDetail): V[] {
  const names = new Map(p.axes.flatMap((a) => a.values.map((v) => [v.id, v.name] as const)));
  return p.variants.map((v) => ({
    label: v.axisValueIds.map((id) => names.get(id)).join('×'),
    id: v.id,
    artId: v.artId,
    price: v.priceInclMinor,
    active: v.archivedAt === null,
    vat: v.vatCodeOverride,
  }));
}

async function variants(productId: string): Promise<V[]> {
  return view(await getProduct(db, A, productId));
}

const labels = (vs: readonly V[], active: boolean): string[] => vs.filter((v) => v.active === active).map((v) => v.label);
const byLabel = (vs: readonly V[], label: string): V => {
  const found = vs.filter((v) => v.label === label);
  if (found.length !== 1) throw new Error(`expected one variant ${label}, found ${found.length}`);
  return found[0] as V;
};
const valueId = (p: ProductDetail, name: string): string => {
  const v = p.axes.flatMap((a) => a.values).find((x) => x.name === name);
  if (v === undefined) throw new Error(`no value ${name}`);
  return v.id;
};

describe('addAxis', () => {
  it('T4: S/M/L × sort/hvid yields 6 active variants with 6 distinct artIDs; superseded ones are archived', async () => {
    const { productId } = await newProduct('T-shirt', 15000n);
    const size = await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M', 'L'] });
    expect(size).toMatchObject({ name: 'Størrelse', position: 1 });
    expect(size.values.map((v) => v.name)).toEqual(['S', 'M', 'L']);
    const colour = await addAxis(db, A, productId, { name: 'Farve', values: ['sort', 'hvid'] });
    expect(colour.position).toBe(2);

    const vs = await variants(productId);
    expect(labels(vs, true)).toEqual(['S×sort', 'S×hvid', 'M×sort', 'M×hvid', 'L×sort', 'L×hvid']);
    expect(labels(vs, false).sort()).toEqual(['', 'L', 'M', 'S']);
    const active = vs.filter((v) => v.active);
    expect(new Set(active.map((v) => v.artId)).size).toBe(6);
    expect(new Set(vs.map((v) => v.artId)).size).toBe(vs.length);
    for (const v of active) {
      expect(v.artId).toMatch(/^V[0-9a-f]{32}$/);
      expect(v.price).toBe(15000n);
    }
  });

  it('adding the first axis archives the base variant and prices the new ones at its LATEST price', async () => {
    const { productId, variantId } = await newProduct('Latte', 4000n);
    await setVariantPrice(db, A, variantId, 4500n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille', 'Stor'] });
    const vs = await variants(productId);
    expect(vs.find((v) => v.id === variantId)?.active).toBe(false);
    expect(byLabel(vs, 'Lille').price).toBe(4500n);
    expect(byLabel(vs, 'Stor').price).toBe(4500n);
  });

  it('carries each extended variant\'s own price and VAT override', async () => {
    const { productId } = await newProduct('Latte', 4000n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille', 'Stor'] });
    let vs = await variants(productId);
    await setVariantPrice(db, A, byLabel(vs, 'Stor').id, 5000n);
    await setVariantVatOverride(db, A, byLabel(vs, 'Stor').id, '0');
    await addAxis(db, A, productId, { name: 'Mælk', values: ['Sød', 'Havre'] });
    vs = await variants(productId);
    expect(byLabel(vs, 'Stor×Havre')).toMatchObject({ price: 5000n, vat: '0', active: true });
    expect(byLabel(vs, 'Lille×Havre')).toMatchObject({ price: 4000n, vat: null, active: true });
  });

  it('refuses a 4th axis with AXIS_LIMIT and an empty value list with AXIS_VALUES_REQUIRED, writing nothing', async () => {
    const { productId } = await newProduct('X', 100n);
    await expectCode('AXIS_VALUES_REQUIRED', () => addAxis(db, A, productId, { name: 'Størrelse', values: [] }));
    await addAxis(db, A, productId, { name: 'A1', values: ['a'] });
    await addAxis(db, A, productId, { name: 'A2', values: ['b'] });
    await addAxis(db, A, productId, { name: 'A3', values: ['c'] });
    const before = await getProduct(db, A, productId);
    await expectCode('AXIS_LIMIT', () => addAxis(db, A, productId, { name: 'A4', values: ['d'] }));
    await expectCode('INVALID_NAME', () => addAxis(db, A, productId, { name: 'A4', values: [''] }));
    expect(await getProduct(db, A, productId)).toEqual(before);
    await expectCode('NOT_FOUND', () => addAxis(db, A, randomUUID(), { name: 'A', values: ['a'] }));
  });
});

describe('addAxisValue', () => {
  it('creates the new variants at the given price, crossed with every value of the other axes', async () => {
    const { productId } = await newProduct('T-shirt', 15000n);
    const size = await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M'] });
    await addAxis(db, A, productId, { name: 'Farve', values: ['sort', 'hvid'] });
    const result = await addAxisValue(db, A, size.id, { name: 'XL', priceInclMinor: 17500n });
    expect(result.variantIds.length).toBe(2);
    const vs = await variants(productId);
    expect(labels(vs, true)).toEqual(['S×sort', 'S×hvid', 'M×sort', 'M×hvid', 'XL×sort', 'XL×hvid']);
    expect(byLabel(vs, 'XL×sort').price).toBe(17500n);
    expect(byLabel(vs, 'XL×hvid').price).toBe(17500n);
    expect(result.variantIds.sort()).toEqual([byLabel(vs, 'XL×sort').id, byLabel(vs, 'XL×hvid').id].sort());
  });

  it('(c) crosses ARCHIVED values of the other axis and creates those combinations archived (D-167)', async () => {
    const { productId } = await newProduct('T-shirt', 15000n);
    const size = await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M'] });
    await addAxis(db, A, productId, { name: 'Farve', values: ['sort', 'hvid'] });
    const hvid = valueId(await getProduct(db, A, productId), 'hvid');
    await archiveAxisValue(db, A, hvid);

    await addAxisValue(db, A, size.id, { name: 'L', priceInclMinor: 16000n });
    let vs = await variants(productId);
    expect(byLabel(vs, 'L×sort').active).toBe(true);
    expect(byLabel(vs, 'L×hvid')).toMatchObject({ active: false, price: 16000n });

    await restoreAxisValue(db, A, hvid);
    vs = await variants(productId);
    expect(labels(vs, true)).toEqual(['S×sort', 'S×hvid', 'M×sort', 'M×hvid', 'L×sort', 'L×hvid']);
  });

  it('on a single-axis product creates one variant', async () => {
    const { productId } = await newProduct('Latte', 4000n);
    const size = await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille'] });
    const result = await addAxisValue(db, A, size.id, { name: 'Stor', priceInclMinor: 0n });
    expect(result.variantIds.length).toBe(1);
    expect(byLabel(await variants(productId), 'Stor')).toMatchObject({ price: 0n, active: true });
  });

  it('refuses an unknown axis, a bad name and a bad price', async () => {
    const { productId } = await newProduct('Latte', 4000n);
    const size = await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille'] });
    await expectCode('NOT_FOUND', () => addAxisValue(db, A, randomUUID(), { name: 'X', priceInclMinor: 1n }));
    await expectCode('INVALID_NAME', () => addAxisValue(db, A, size.id, { name: 'x'.repeat(41), priceInclMinor: 1n }));
    await expectCode('INVALID_PRICE', () => addAxisValue(db, A, size.id, { name: 'X', priceInclMinor: -5n }));
  });
});

describe('archiving and restoring values and variants', () => {
  it('archiving a value archives its variants; restoring brings them back', async () => {
    const { productId } = await newProduct('Latte', 4000n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille', 'Stor'] });
    const stor = valueId(await getProduct(db, A, productId), 'Stor');
    await archiveAxisValue(db, A, stor);
    expect(labels(await variants(productId), true)).toEqual(['Lille']);
    await restoreAxisValue(db, A, stor);
    expect(labels(await variants(productId), true)).toEqual(['Lille', 'Stor']);
  });

  it('(a) archive M → addAxis → M×sort and M×hvid exist ARCHIVED at M\'s latest price → restoreAxisValue(M) brings only them back', async () => {
    const { productId } = await newProduct('T-shirt', 15000n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M', 'L'] });
    let p = await getProduct(db, A, productId);
    const m = valueId(p, 'M');
    await setVariantPrice(db, A, byLabel(view(p), 'M').id, 15500n);
    await archiveAxisValue(db, A, m);
    await addAxis(db, A, productId, { name: 'Farve', values: ['sort', 'hvid'] });

    p = await getProduct(db, A, productId);
    let vs = view(p);
    expect(byLabel(vs, 'M×sort')).toMatchObject({ active: false, price: 15500n });
    expect(byLabel(vs, 'M×hvid')).toMatchObject({ active: false, price: 15500n });
    const before = vs.filter((v) => !v.label.startsWith('M'));

    await restoreAxisValue(db, A, m);
    vs = await variants(productId);
    expect(byLabel(vs, 'M×sort').active).toBe(true);
    expect(byLabel(vs, 'M×hvid').active).toBe(true);
    expect(byLabel(vs, 'M').active).toBe(false); // superseded, never restored
    const after = vs.filter((v) => !v.label.startsWith('M'));
    expect(new Map(after.map((v) => [v.id, v]))).toEqual(new Map(before.map((v) => [v.id, v])));
  });

  it('(b) a variant archived before an axis was added cannot be restored (VARIANT_SUPERSEDED); restoreProduct leaves superseded variants archived', async () => {
    const { productId, variantId: base } = await newProduct('T-shirt', 15000n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'L'] });
    const l = byLabel(await variants(productId), 'L').id;
    await archiveVariant(db, A, l);
    await addAxis(db, A, productId, { name: 'Farve', values: ['sort'] });
    let vs = await variants(productId);
    expect(byLabel(vs, 'L×sort').active).toBe(false); // extends an archived variant
    expect(byLabel(vs, 'S×sort').active).toBe(true);

    await expectCode('VARIANT_SUPERSEDED', () => restoreVariant(db, A, l));
    await expectCode('VARIANT_SUPERSEDED', () => restoreVariant(db, A, base));

    await archiveProduct(db, A, productId);
    expect(labels(await variants(productId), true)).toEqual([]);
    await restoreProduct(db, A, productId);
    vs = await variants(productId);
    for (const superseded of ['', 'S', 'L']) expect(byLabel(vs, superseded).active).toBe(false);
    expect(byLabel(vs, 'S×sort').active).toBe(true);
    // DC-4: L×sort inherited L's own (earlier) archive, so the product restore leaves it archived.
    expect(byLabel(vs, 'L×sort').active).toBe(false);

    await restoreVariant(db, A, byLabel(vs, 'L×sort').id);
    expect(byLabel(await variants(productId), 'L×sort').active).toBe(true);
  });

  it('restoring a variant whose value is archived is PARENT_ARCHIVED; under an archived product too', async () => {
    const { productId } = await newProduct('Latte', 4000n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille', 'Stor'] });
    const p = await getProduct(db, A, productId);
    const stor = valueId(p, 'Stor');
    const storVariant = byLabel(view(p), 'Stor').id;
    const lilleVariant = byLabel(view(p), 'Lille').id;
    await archiveAxisValue(db, A, stor);
    await expectCode('PARENT_ARCHIVED', () => restoreVariant(db, A, storVariant));

    await archiveProduct(db, A, productId);
    await expectCode('PARENT_ARCHIVED', () => restoreVariant(db, A, lilleVariant));
    await expectCode('PARENT_ARCHIVED', () => restoreAxisValue(db, A, stor));
  });

  it('archiveVariant / restoreVariant round-trip on a current variant', async () => {
    const { productId, variantId } = await newProduct('Latte', 4000n);
    await archiveVariant(db, A, variantId);
    expect(labels(await variants(productId), true)).toEqual([]);
    await restoreVariant(db, A, variantId);
    expect(labels(await variants(productId), true)).toEqual(['']);
    await expectCode('NOT_FOUND', () => archiveVariant(db, A, randomUUID()));
    await expectCode('NOT_FOUND', () => restoreVariant(db, A, randomUUID()));
  });
});

describe('duplicate value names within one axis (INVALID_NAME)', () => {
  it('are refused case-insensitively after normalisation, against active AND archived values, writing nothing', async () => {
    const { productId } = await newProduct('T-shirt', 1n);
    await expectCode('INVALID_NAME', () => addAxis(db, A, productId, { name: 'Størrelse', values: ['S', ' s '] }));
    // NFD "Små" vs NFC "små": equal after normaliseName + case fold.
    await expectCode('INVALID_NAME', () => addAxis(db, A, productId, { name: 'Størrelse', values: ['Små', 'SMÅ'] }));
    expect((await getProduct(db, A, productId)).axes).toEqual([]);

    const size = await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M', 'L'] });
    const [s, m, l] = size.values.map((v) => v.id) as [string, string, string];
    const before = await getProduct(db, A, productId);
    await expectCode('INVALID_NAME', () => addAxisValue(db, A, size.id, { name: ' m ', priceInclMinor: 1n }));
    await archiveAxisValue(db, A, l);
    await expectCode('INVALID_NAME', () => addAxisValue(db, A, size.id, { name: 'l', priceInclMinor: 1n })); // archived L
    await expectCode('INVALID_NAME', () => renameAxisValue(db, A, s, 'M'));
    await expectCode('INVALID_NAME', () => renameAxisValue(db, A, s, 'l'));
    const after = await getProduct(db, A, productId);
    expect(after.axes[0]?.values.map((v) => v.name)).toEqual(['S', 'M', 'L']);
    expect(after.variants.length).toBe(before.variants.length);

    // Renaming a value to a different case of its own name is allowed.
    await renameAxisValue(db, A, m, 'm');
    // The same name on ANOTHER axis, or another product, is fine.
    const colour = await addAxis(db, A, productId, { name: 'Farve', values: ['S'] });
    expect(colour.values.map((v) => v.name)).toEqual(['S']);
  });
});

describe('concurrency and archived parents (review F1, F3, DC-4)', () => {
  // R2: deterministic. A transaction holds V's row lock and appends 4500 WITHOUT committing; addAxis is
  // started and left blocked; then the holder commits. With F1's variant lock, addAxis must wait and
  // copy 4500. Without it, addAxis reads the committed 4200 while the holder is still open.
  // PGlite is single-connection (a second call cannot run while a transaction is open), so this can
  // only be shown on the Postgres leg; PGlite reports the skip below.
  it.runIf(LEG === 'Postgres')('F1 (Postgres leg only): addAxis waits for a held price edit and copies its price', async () => {
    const { productId, variantId: v } = await newProduct('Latte', 4200n);
    let competitor: Promise<AxisRow> | undefined;
    await db.transaction(async (tx) => {
      await tx.query('SELECT id FROM catalogue_variant WHERE company_id = $1 AND id = $2 FOR UPDATE', [A, v]);
      await tx.query('INSERT INTO catalogue_variant_price (company_id, variant_id, amount_incl_minor) VALUES ($1, $2, $3)', [A, v, 4500n]);
      competitor = addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille', 'Stor'] });
      await waitForLockWaiter(db);
    });
    await competitor;
    const children = (await variants(productId)).filter((x) => x.label !== '');
    expect(children.map((c) => c.price)).toEqual([4500n, 4500n]);
    expect((await getVariantPriceHistory(db, A, v)).at(-1)?.amountInclMinor).toBe(4500n);
  });

  it('F1: reports when the lock-holding race assertions did not run', () => {
    if (LEG !== 'Postgres') {
      console.log(`[U-C2 F1 ${LEG}] lock-holding race SKIPPED: PGlite is single-connection; the Postgres leg in CI is the proof.`);
    }
    expect(LEG === 'Postgres' || LEG === 'PGlite').toBe(true);
  });

  it('R1: archiveVariant then archiveProduct in ONE transaction; restoreProduct leaves the owner-archived variant archived', async () => {
    const { productId } = await newProduct('T-shirt', 1n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M'] });
    const m = byLabel(await variants(productId), 'M').id;
    await db.transaction(async (tx) => {
      await archiveVariant(tx, A, m);
      await archiveProduct(tx, A, productId);
    });
    await restoreProduct(db, A, productId);
    const vs = await variants(productId);
    expect(byLabel(vs, 'S').active).toBe(true);
    expect(byLabel(vs, 'M').active).toBe(false);
  });

  it('R1: archiveVariant then archiveAxisValue in ONE transaction; restoreAxisValue leaves the owner-archived variant archived', async () => {
    const { productId } = await newProduct('T-shirt', 1n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M'] });
    await addAxis(db, A, productId, { name: 'Farve', values: ['sort', 'hvid'] });
    const p = await getProduct(db, A, productId);
    const s = valueId(p, 'S');
    await db.transaction(async (tx) => {
      await archiveVariant(tx, A, byLabel(view(p), 'S×sort').id);
      await archiveAxisValue(tx, A, s);
    });
    await restoreAxisValue(db, A, s);
    const vs = await variants(productId);
    expect(byLabel(vs, 'S×hvid').active).toBe(true);
    expect(byLabel(vs, 'S×sort').active).toBe(false);
  });

  it('R1: a cascade gives parent and children the SAME stamp, strictly above an owner archive', async () => {
    const { productId } = await newProduct('T-shirt', 1n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M'] });
    const m = byLabel(await variants(productId), 'M').id;
    await db.transaction(async (tx) => {
      await archiveVariant(tx, A, m);
      await archiveProduct(tx, A, productId);
    });
    const [row] = await db.query<{ same: boolean; above: boolean }>(
      `SELECT bool_and(v.archived_at = p.archived_at) FILTER (WHERE v.id <> $3 AND v.axis_value_1_id IS NOT NULL) AS same,
              bool_and(v.archived_at < p.archived_at) FILTER (WHERE v.id = $3) AS above
         FROM catalogue_variant v JOIN catalogue_product p ON p.id = v.product_id
        WHERE v.company_id = $1 AND v.product_id = $2`,
      [A, productId, m],
    );
    expect(row).toEqual({ same: true, above: true });
  });

  it('F3(a): addAxis on an archived product creates its variants archived; restoreProduct brings them back', async () => {
    const { productId } = await newProduct('Latte', 4200n);
    await archiveProduct(db, A, productId);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille', 'Stor'] });
    let vs = await variants(productId);
    expect(labels(vs, true)).toEqual([]);
    expect(byLabel(vs, 'Stor')).toMatchObject({ active: false, price: 4200n });
    await restoreProduct(db, A, productId);
    vs = await variants(productId);
    expect(labels(vs, true)).toEqual(['Lille', 'Stor']);
    expect(byLabel(vs, '').active).toBe(false); // superseded base
  });

  it('F3(a): addAxisValue on an archived product creates its variants archived; restoreProduct brings them back', async () => {
    const { productId } = await newProduct('Latte', 4200n);
    const size = await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille'] });
    await archiveProduct(db, A, productId);
    const { variantIds } = await addAxisValue(db, A, size.id, { name: 'Stor', priceInclMinor: 5000n });
    expect(variantIds.length).toBe(1);
    expect(byLabel(await variants(productId), 'Stor')).toMatchObject({ active: false, price: 5000n });
    await restoreProduct(db, A, productId);
    expect(labels(await variants(productId), true)).toEqual(['Lille', 'Stor']);
  });

  it('F3(b): a 3-axis addAxisValue where two other axes each have an archived value', async () => {
    const { productId } = await newProduct('Te', 3000n);
    const a1 = await addAxis(db, A, productId, { name: 'A1', values: ['a'] });
    await addAxis(db, A, productId, { name: 'A2', values: ['c', 'd'] });
    await addAxis(db, A, productId, { name: 'A3', values: ['e', 'f'] });
    const p = await getProduct(db, A, productId);
    const d = valueId(p, 'd');
    const f = valueId(p, 'f');
    await archiveAxisValue(db, A, d);
    await archiveAxisValue(db, A, f);

    const { variantIds } = await addAxisValue(db, A, a1.id, { name: 'g', priceInclMinor: 3300n });
    expect(variantIds.length).toBe(4);
    let vs = await variants(productId);
    expect(byLabel(vs, 'g×c×e')).toMatchObject({ active: true, price: 3300n });
    for (const label of ['g×d×e', 'g×c×f', 'g×d×f']) expect(byLabel(vs, label)).toMatchObject({ active: false, price: 3300n });

    await restoreAxisValue(db, A, d);
    vs = await variants(productId);
    expect(byLabel(vs, 'g×d×e').active).toBe(true);
    expect(byLabel(vs, 'g×d×f').active).toBe(false); // f is still archived
    await restoreAxisValue(db, A, f);
    vs = await variants(productId);
    expect(labels(vs, true).sort()).toEqual(['a×c×e', 'a×c×f', 'a×d×e', 'a×d×f', 'g×c×e', 'g×c×f', 'g×d×e', 'g×d×f']);
  });

  it('DC-4 re-stamp: archive product, then a value; restore product, then the value → the variant comes back', async () => {
    const { productId } = await newProduct('T-shirt', 1n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M'] });
    const m = valueId(await getProduct(db, A, productId), 'M');
    await archiveProduct(db, A, productId);
    await archiveAxisValue(db, A, m); // M's variant was already archived by the product, with the earlier stamp
    await restoreProduct(db, A, productId);
    expect(labels(await variants(productId), true)).toEqual(['S']);
    await restoreAxisValue(db, A, m);
    expect(labels(await variants(productId), true)).toEqual(['S', 'M']);
  });

  it('DC-4: a variant archived on its own BEFORE its product stays archived after restoreProduct', async () => {
    const { productId } = await newProduct('T-shirt', 1n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M'] });
    await archiveVariant(db, A, byLabel(await variants(productId), 'M').id);
    await archiveProduct(db, A, productId);
    await restoreProduct(db, A, productId);
    const vs = await variants(productId);
    expect(byLabel(vs, 'S').active).toBe(true);
    expect(byLabel(vs, 'M').active).toBe(false);
  });

  it('DC-4: a variant archived on its own BEFORE its value stays archived after restoreAxisValue', async () => {
    const { productId } = await newProduct('T-shirt', 1n);
    await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M'] });
    await addAxis(db, A, productId, { name: 'Farve', values: ['sort', 'hvid'] });
    const p = await getProduct(db, A, productId);
    await archiveVariant(db, A, byLabel(view(p), 'S×sort').id);
    const s = valueId(p, 'S');
    await archiveAxisValue(db, A, s);
    await restoreAxisValue(db, A, s);
    const vs = await variants(productId);
    expect(byLabel(vs, 'S×hvid').active).toBe(true);
    expect(byLabel(vs, 'S×sort').active).toBe(false);
  });
});

describe('renames, reorder, VAT override', () => {
  it('renames axes and values in place', async () => {
    const { productId } = await newProduct('Latte', 4000n);
    const size = await addAxis(db, A, productId, { name: 'Str', values: ['L'] });
    await renameAxis(db, A, size.id, ' Størrelse ');
    await renameAxisValue(db, A, size.values[0]?.id ?? '', 'Lille');
    const p = await getProduct(db, A, productId);
    expect(p.axes[0]?.name).toBe('Størrelse');
    expect(p.axes[0]?.values[0]?.name).toBe('Lille');
    await expectCode('INVALID_NAME', () => renameAxis(db, A, size.id, ''));
    await expectCode('NOT_FOUND', () => renameAxis(db, A, randomUUID(), 'X'));
    await expectCode('NOT_FOUND', () => renameAxisValue(db, A, randomUUID(), 'X'));
  });

  it('reordering values reorders the variants; a mismatched list is REORDER_MISMATCH', async () => {
    const { productId } = await newProduct('T-shirt', 1n);
    const size = await addAxis(db, A, productId, { name: 'Størrelse', values: ['S', 'M', 'L'] });
    await addAxis(db, A, productId, { name: 'Farve', values: ['sort', 'hvid'] });
    const [s, m, l] = size.values.map((v) => v.id) as [string, string, string];
    await reorderAxisValues(db, A, size.id, [l, m, s]);
    const p = await getProduct(db, A, productId);
    expect(p.axes[0]?.values.map((v) => v.name)).toEqual(['L', 'M', 'S']);
    expect(labels(view(p), true)).toEqual(['L×sort', 'L×hvid', 'M×sort', 'M×hvid', 'S×sort', 'S×hvid']);

    await archiveAxisValue(db, A, m);
    const messages = new Set<string>();
    for (const list of [[l, m, s], [l], [l, s, s], [l, s, randomUUID()], [l, 'x']]) {
      messages.add((await expectCode('REORDER_MISMATCH', () => reorderAxisValues(db, A, size.id, list))).messageDa);
    }
    expect(messages.size).toBe(1);
    await reorderAxisValues(db, A, size.id, [s, l]);
    expect(labels(await variants(productId), true)).toEqual(['S×sort', 'S×hvid', 'L×sort', 'L×hvid']);
  });

  it('a variant VAT override defaults to null (product class) and can be set and cleared', async () => {
    const { productId, variantId } = await newProduct('Latte', 4000n);
    await setVariantVatOverride(db, A, variantId, '0');
    let p = await getProduct(db, A, productId);
    expect(p.vatCode).toBe('1');
    expect(p.variants[0]?.vatCodeOverride).toBe('0');
    await setVariantVatOverride(db, A, variantId, null);
    p = await getProduct(db, A, productId);
    expect(p.variants[0]?.vatCodeOverride).toBeNull();
    await expectCode('INVALID_VAT_CLASS', () => setVariantVatOverride(db, A, variantId, '25' as VatClassCode));
    await expectCode('NOT_FOUND', () => setVariantVatOverride(db, A, randomUUID(), '1'));
  });
});
