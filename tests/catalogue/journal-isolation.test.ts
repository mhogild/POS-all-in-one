/**
 * U-C4 — AC-18: the catalogue never writes the journal.
 *
 * A database with a real finalised sale in it (so every journal count is non-zero and a stray write
 * would show), then T1–T4 from DISCOVERY §8 scripted through the catalogue SERVICE, then every
 * `JOURNAL_TABLES` count is unchanged. Also pins that no catalogue table joined the journal's
 * protected set or the append-only lint (`tools/lint/**`): catalogue history is append-only at the
 * application layer only, and the journal's guard is not where that is enforced.
 *
 * Runs on whichever driver `DATABASE_URL` selects (as `pos_app` on the Postgres leg).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import { createCategory, listCategories } from '../../src/catalogue/categories';
import { attachModifierGroup, listModifierGroups } from '../../src/catalogue/modifiers';
import { addAxis, createProduct, getProduct, setVariantPrice } from '../../src/catalogue/products';
import { seedCafeProve } from '../../src/catalogue/seed';
import { getTillView } from '../../src/catalogue/till-view';
import { finaliseSale } from '../../src/core/finalise';
import type { Db } from '../../src/db/port';
import { JOURNAL_TABLES } from '../../src/journal/append-only';
import { aSale, closeAll, deps, ID, LEG, migratedDb } from '../core/finalise-fixture';

afterAll(closeAll);

async function journalCounts(db: Db): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of JOURNAL_TABLES) {
    const [row] = await db.query<{ n: number }>(`SELECT count(*)::integer AS n FROM ${table}`);
    out[table] = row?.n ?? -1;
  }
  return out;
}

/**
 * F-5: numbering and chain state, row by row. Neither table is in JOURNAL_TABLES (both are mutable by
 * design, see append-only.ts), so the counts above would not see a burnt number or a moved segment.
 */
async function numberingAndChain(db: Db): Promise<string> {
  const counter = await db.query('SELECT * FROM consecutive_number_counter ORDER BY company_id');
  const segments = await db.query('SELECT * FROM chain_segment ORDER BY id');
  expect(counter.length).toBeGreaterThan(0);
  expect(segments.length).toBeGreaterThan(0);
  return JSON.stringify({ counter, segments }, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v));
}

describe(`AC-18 · journal isolation (${LEG})`, () => {
  it('scripting T1–T4 through the catalogue service leaves every journal table count unchanged', async () => {
    const db = await migratedDb();
    await finaliseSale(db, deps(), aSale());
    const before = await journalCounts(db);
    for (const table of JOURNAL_TABLES) expect(before[table], table).toBeGreaterThan(0);
    const stateBefore = await numberingAndChain(db);

    const company = ID.company;
    await seedCafeProve(db, company);

    // T1 — Chai latte 42,00 in Varme drikke, Mælk (Sødmælk 0 / Havre 5 / Soja 5, 1/1) attached.
    const hot = (await listCategories(db, company)).find((c) => c.name === 'Varme drikke')!;
    const maelk = (await listModifierGroups(db, company)).find((g) => g.name === 'Mælk')!;
    const chai = await createProduct(db, company, { categoryId: hot.id, name: 'Chai latte', priceInclMinor: 4200n });
    await attachModifierGroup(db, company, chai.productId, maelk.id);

    // T2 — Cappuccino 38,00 → 40,00.
    let view = await getTillView(db, company);
    const cappuccino = view.categories.flatMap((c) => c.products).find((p) => p.name === 'Cappuccino')!;
    await setVariantPrice(db, company, cappuccino.variants[0]!.variantId, 4000n);

    // T3 — both are visible in the till view (what the preview renders).
    view = await getTillView(db, company);
    const products = view.categories.flatMap((c) => c.products);
    expect(products.find((p) => p.name === 'Chai latte')?.modifierGroups.map((g) => g.name)).toEqual(['Mælk']);
    expect(products.find((p) => p.name === 'Cappuccino')?.variants[0]?.unitPriceInclMinor).toBe(4000n);

    // T4 — T-shirt in S, M, L × sort, hvid at 199,00: 6 variants, 6 distinct artIDs.
    const shop = await createCategory(db, company, { name: 'Merchandise' });
    const tee = await createProduct(db, company, { categoryId: shop.id, name: 'T-shirt', priceInclMinor: 19900n });
    await addAxis(db, company, tee.productId, { name: 'Størrelse', values: ['S', 'M', 'L'] });
    await addAxis(db, company, tee.productId, { name: 'Farve', values: ['sort', 'hvid'] });
    const active = (await getProduct(db, company, tee.productId)).variants.filter((v) => v.archivedAt === null);
    expect(active).toHaveLength(6);
    expect(new Set(active.map((v) => v.artId)).size).toBe(6);

    expect(await journalCounts(db)).toEqual(before);
    expect(await numberingAndChain(db)).toBe(stateBefore);
  });

  it('no catalogue table is in the journal protected set or in tools/lint/**', () => {
    expect(JOURNAL_TABLES.filter((t) => t.startsWith('catalogue'))).toEqual([]);
    const lintDir = fileURLToPath(new URL('../../tools/lint/', import.meta.url));
    const files = readdirSync(lintDir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(`${file.parentPath}/${file.name}`, 'utf8');
      expect(text, file.name).not.toMatch(/catalogue/i);
    }
  });
});
