/**
 * U-C2 — categories (AC-1, AC-9 for `art_group_id`, AC-11 reorder code rule).
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  archiveCategory,
  createCategory,
  listCategories,
  renameCategory,
  reorderCategories,
  restoreCategory,
} from '../../src/catalogue/categories';
import { CatalogueError, type CatalogueErrorCode } from '../../src/catalogue/errors';
import type { Db } from '../../src/db/port';
import { catalogueDb, closeAll, COMPANY_A, COMPANY_B } from './support/db';

afterEach(closeAll);

let db: Db;
beforeEach(async () => {
  db = await catalogueDb();
});

const A = COMPANY_A.id;
const B = COMPANY_B.id;

async function caught(fn: () => Promise<unknown>): Promise<CatalogueError> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof CatalogueError) return error;
    throw error;
  }
  throw new Error('expected a CatalogueError, nothing was thrown');
}

async function expectCode(code: CatalogueErrorCode, fn: () => Promise<unknown>): Promise<CatalogueError> {
  const error = await caught(fn);
  expect(error.code).toBe(code);
  expect(error.messageDa.length).toBeGreaterThan(0);
  return error;
}

async function names(companyId: string, includeArchived = false): Promise<string[]> {
  return (await listCategories(db, companyId, { includeArchived })).map((c) => c.name);
}

describe('createCategory', () => {
  it('assigns a G-prefixed art_group_id, a dense sort order, and trims + NFC-normalises the name', async () => {
    const first = await createCategory(db, A, { name: '  Varme drikke  ' });
    const second = await createCategory(db, A, { name: 'Käge' }); // decomposed ä... "Käge" as NFD
    expect(first.artGroupId).toMatch(/^G[0-9a-f]{32}$/);
    expect(first.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.name).toBe('Varme drikke');
    expect(first.sortOrder).toBe(0);
    expect(first.archivedAt).toBeNull();
    expect(second.name).toBe('Käge');
    expect(second.sortOrder).toBe(1);
    expect(first.artGroupId).not.toBe(second.artGroupId);
  });

  it('refuses an empty or over-long name with INVALID_NAME and writes nothing', async () => {
    await expectCode('INVALID_NAME', () => createCategory(db, A, { name: '   ' }));
    await expectCode('INVALID_NAME', () => createCategory(db, A, { name: 'x'.repeat(81) }));
    expect(await names(A, true)).toEqual([]);
  });

  it('refuses an unknown company with NOT_FOUND', async () => {
    await expectCode('NOT_FOUND', () => createCategory(db, randomUUID(), { name: 'Kage' }));
    await expectCode('NOT_FOUND', () => createCategory(db, 'not-a-uuid', { name: 'Kage' }));
  });

  it('F7: reorderCategories for a valid but unknown company is NOT_FOUND, even with an empty list', async () => {
    await expectCode('NOT_FOUND', () => reorderCategories(db, randomUUID(), []));
    await expectCode('NOT_FOUND', () => reorderCategories(db, randomUUID(), [randomUUID()]));
  });

  it('archive-then-recreate with the same name yields a NEW art_group_id', async () => {
    const old = await createCategory(db, A, { name: 'Kage' });
    await archiveCategory(db, A, old.id);
    const fresh = await createCategory(db, A, { name: 'Kage' });
    expect(fresh.artGroupId).not.toBe(old.artGroupId);
    expect(fresh.id).not.toBe(old.id);
  });
});

describe('renameCategory', () => {
  it('renames in place and keeps art_group_id', async () => {
    const c = await createCategory(db, A, { name: 'Kage' });
    await renameCategory(db, A, c.id, ' Kager ');
    const [row] = await listCategories(db, A);
    expect(row?.name).toBe('Kager');
    expect(row?.artGroupId).toBe(c.artGroupId);
  });

  it('refuses a bad name and a missing or malformed id', async () => {
    const c = await createCategory(db, A, { name: 'Kage' });
    await expectCode('INVALID_NAME', () => renameCategory(db, A, c.id, ''));
    await expectCode('NOT_FOUND', () => renameCategory(db, A, randomUUID(), 'X'));
    await expectCode('NOT_FOUND', () => renameCategory(db, A, 'nope', 'X'));
  });
});

describe('reorderCategories', () => {
  it('writes the given order, which listCategories returns', async () => {
    const a = await createCategory(db, A, { name: 'A' });
    const b = await createCategory(db, A, { name: 'B' });
    const c = await createCategory(db, A, { name: 'C' });
    await reorderCategories(db, A, [c.id, a.id, b.id]);
    expect(await names(A)).toEqual(['C', 'A', 'B']);
    expect((await listCategories(db, A)).map((r) => r.sortOrder)).toEqual([0, 1, 2]);
  });

  it('refuses every mismatched list with REORDER_MISMATCH and the SAME message, leaving the order unchanged', async () => {
    const a = await createCategory(db, A, { name: 'A' });
    const b = await createCategory(db, A, { name: 'B' });
    const archived = await createCategory(db, A, { name: 'Z' });
    await archiveCategory(db, A, archived.id);
    const foreign = await createCategory(db, B, { name: 'B1' });

    const bad: readonly (readonly string[])[] = [
      [a.id], // missing one
      [a.id, b.id, a.id], // duplicate / extra
      [a.id, b.id, randomUUID()], // unknown
      [a.id, b.id, archived.id], // archived
      [a.id, b.id, foreign.id], // foreign
      [b.id, foreign.id], // foreign replacing one
      [a.id, 'not-a-uuid'], // malformed
    ];
    const messages = new Set<string>();
    for (const list of bad) {
      const error = await expectCode('REORDER_MISMATCH', () => reorderCategories(db, A, list));
      messages.add(error.messageDa);
    }
    expect(messages.size).toBe(1);
    expect(await names(A)).toEqual(['A', 'B']);
    expect(await names(B)).toEqual(['B1']);
  });
});

describe('archiveCategory / restoreCategory', () => {
  it('archives out of the default list, keeps it with includeArchived, restores it at the end', async () => {
    const a = await createCategory(db, A, { name: 'A' });
    await createCategory(db, A, { name: 'B' });
    await archiveCategory(db, A, a.id);
    expect(await names(A)).toEqual(['B']);
    const all = await listCategories(db, A, { includeArchived: true });
    expect(all.map((c) => c.name)).toEqual(['B', 'A']);
    expect(all[1]?.archivedAt).toBeInstanceOf(Date);

    await restoreCategory(db, A, a.id);
    const after = await listCategories(db, A);
    expect(after.map((c) => c.name)).toEqual(['B', 'A']);
    expect(after.map((c) => c.sortOrder)).toEqual([0, 1]);
    expect(after[1]?.archivedAt).toBeNull();
  });

  it('is idempotent on an already archived / already active category', async () => {
    const a = await createCategory(db, A, { name: 'A' });
    await archiveCategory(db, A, a.id);
    const first = (await listCategories(db, A, { includeArchived: true }))[0]?.archivedAt;
    await archiveCategory(db, A, a.id);
    expect((await listCategories(db, A, { includeArchived: true }))[0]?.archivedAt).toEqual(first);
    await restoreCategory(db, A, a.id);
    await restoreCategory(db, A, a.id);
    expect(await names(A)).toEqual(['A']);
  });

  it('refuses a missing id with NOT_FOUND', async () => {
    await expectCode('NOT_FOUND', () => archiveCategory(db, A, randomUUID()));
    await expectCode('NOT_FOUND', () => restoreCategory(db, A, randomUUID()));
  });
});
