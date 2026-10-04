/**
 * U-C4 — the articles source (AC-16, F-4): every artID ever assigned, archived ones included.
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI (as `pos_app`).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { listArticles } from '../../src/catalogue/articles';
import { archiveCategory, createCategory, listCategories } from '../../src/catalogue/categories';
import { archiveModifierOption, createModifierGroup, renameModifierOption } from '../../src/catalogue/modifiers';
import { addAxis, archiveProduct, createProduct, getProduct, updateProduct } from '../../src/catalogue/products';
import type { ArticleRow } from '../../src/catalogue/types';
import type { Db } from '../../src/db/port';
import { catalogueDb, closeAll, COMPANY_A, COMPANY_B } from './support/db';

afterEach(closeAll);

let db: Db;
beforeEach(async () => {
  db = await catalogueDb();
});

const A = COMPANY_A.id;
const B = COMPANY_B.id;

function byArtId(rows: readonly ArticleRow[], artId: string): ArticleRow {
  const row = rows.find((r) => r.artId === artId);
  if (row === undefined) throw new Error(`artId ${artId} not listed`);
  return row;
}

describe('listArticles', () => {
  it('an empty company, an unknown company and a non-uuid id list nothing', async () => {
    expect(await listArticles(db, A)).toEqual([]);
    expect(await listArticles(db, '018f7b00-00c1-7000-8000-0000000000ff')).toEqual([]);
    expect(await listArticles(db, 'nope')).toEqual([]);
  });

  it('lists every variant and option artID, archived and superseded included, with current description and category', async () => {
    const hot = await createCategory(db, A, { name: 'Varme drikke' });
    const latte = await createProduct(db, A, { categoryId: hot.id, name: 'Latte', priceInclMinor: 4000n });
    const chai = await createProduct(db, A, { categoryId: hot.id, name: 'Chai latte', priceInclMinor: 4200n });
    await addAxis(db, A, latte.productId, { name: 'Størrelse', values: ['Lille', 'Stor'] });
    const maelk = await createModifierGroup(db, A, {
      name: 'Mælk',
      rule: { min: 0, max: 1 },
      options: [{ name: 'Sødmælk', deltaInclMinor: 0n }, { name: 'Havre', deltaInclMinor: 500n }],
    });
    await archiveProduct(db, A, chai.productId);
    await archiveModifierOption(db, A, maelk.options[1]!.id);

    const rows = await listArticles(db, A);
    const latteDetail = await getProduct(db, A, latte.productId);
    expect(rows.map((r) => r.kind)).toEqual(['variant', 'variant', 'variant', 'variant', 'option', 'option']);
    expect(rows).toHaveLength(latteDetail.variants.length + 1 + 2);

    // The superseded base variant of Latte: still listed, archived, current product name.
    expect(byArtId(rows, latte.artId)).toMatchObject({ kind: 'variant', description: 'Latte', archived: true, categoryId: hot.id, artGroupId: hot.artGroupId });
    // The archived product's variant.
    expect(byArtId(rows, chai.artId)).toMatchObject({ description: 'Chai latte', archived: true });
    // The sized variants, active, described with their value.
    const sized = latteDetail.variants.filter((v) => v.archivedAt === null);
    expect(sized.map((v) => byArtId(rows, v.artId).description).sort()).toEqual(['Latte, Lille', 'Latte, Stor']);
    expect(sized.every((v) => !byArtId(rows, v.artId).archived)).toBe(true);
    // Options: no category, own archived state.
    expect(byArtId(rows, maelk.options[0]!.artId)).toMatchObject({ kind: 'option', description: 'Sødmælk', categoryId: null, artGroupId: null, archived: false });
    expect(byArtId(rows, maelk.options[1]!.artId)).toMatchObject({ kind: 'option', description: 'Havre', archived: true });
    for (const r of rows) {
      expect(r.createdAt).toBeInstanceOf(Date);
      expect(r.artId).toMatch(r.kind === 'variant' ? /^V[0-9a-f]{32}$/ : /^M[0-9a-f]{32}$/);
    }
    expect(new Set(rows.map((r) => r.artId)).size).toBe(rows.length);
  });

  it('descriptions and categories are CURRENT: a rename and a move show up; an archived category does not archive its articles', async () => {
    const hot = await createCategory(db, A, { name: 'Varme drikke' });
    const cold = await createCategory(db, A, { name: 'Kolde drikke' });
    const p = await createProduct(db, A, { categoryId: hot.id, name: 'Iskaffe', priceInclMinor: 4200n });
    const g = await createModifierGroup(db, A, { name: 'Is', rule: { min: 0, max: null }, options: [{ name: 'Ekstra is', deltaInclMinor: 0n }] });
    await updateProduct(db, A, p.productId, { name: 'Iced latte', categoryId: cold.id });
    await renameModifierOption(db, A, g.options[0]!.id, 'Masser af is');
    await archiveCategory(db, A, cold.id);

    const rows = await listArticles(db, A);
    const [coldRow] = (await listCategories(db, A, { includeArchived: true })).filter((c) => c.id === cold.id);
    expect(byArtId(rows, p.artId)).toMatchObject({ description: 'Iced latte', categoryId: cold.id, artGroupId: coldRow?.artGroupId, archived: false });
    expect(byArtId(rows, g.options[0]!.artId).description).toBe('Masser af is');
  });

  it("is scoped by company: B's articles never appear for A", async () => {
    const a = await createProduct(db, A, { categoryId: (await createCategory(db, A, { name: 'K' })).id, name: 'A-vare', priceInclMinor: 100n });
    const b = await createProduct(db, B, { categoryId: (await createCategory(db, B, { name: 'K' })).id, name: 'B-vare', priceInclMinor: 100n });
    expect((await listArticles(db, A)).map((r) => r.artId)).toEqual([a.artId]);
    expect((await listArticles(db, B)).map((r) => r.artId)).toEqual([b.artId]);
  });
});
