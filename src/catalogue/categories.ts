/**
 * Categories — item 3, build unit U-C2. Signatures FROZEN (PLAN §2.4); AC-1, AC-9, AC-11.
 *
 *  * Every function takes `companyId` and every query is scoped by it (AC-11). A missing, foreign or
 *    malformed TARGET id is `NOT_FOUND`; any bad id inside a reorder list is `REORDER_MISMATCH`, one
 *    code and one message for all of them, so a foreign id cannot be told from an unknown one (D-167).
 *  * Archive, never delete (AC-6). Archiving a category hides it and its products from the till view
 *    WITHOUT changing the products' own state; restoring brings them back (D-165).
 *  * `art_group_id` is minted once at creation and no statement here ever sets it again (AC-9).
 *  * `sort_order` is written dense `0..n-1` over the ACTIVE set by every reorder; a new or restored
 *    category goes to the end. Ties are broken by `id` (PLAN §2.1).
 *
 * The small internal helpers at the bottom are shared with `products.ts` (same unit). They are not
 * part of the frozen contract.
 */
import { randomUUID } from 'node:crypto';

import type { Db } from '../db/port';
import { newArtGroupId } from './artid';
import { CatalogueError } from './errors';
import { normaliseName } from './names';
import { SHORT_LABEL_MAX } from './presentation';

export interface CategoryRow {
  id: string;
  artGroupId: string;
  name: string;
  sortOrder: number;
  archivedAt: Date | null;
  shortLabel: string | null;
}

const CATEGORY_NAME_MAX = 80;

interface CategoryDbRow {
  id: string;
  art_group_id: string;
  name: string;
  sort_order: number;
  archived_at: Date | null;
  short_label: string | null;
}

function toCategoryRow(row: CategoryDbRow): CategoryRow {
  return {
    id: row.id,
    artGroupId: row.art_group_id,
    name: row.name,
    sortOrder: row.sort_order,
    archivedAt: row.archived_at,
    shortLabel: row.short_label,
  };
}

export async function createCategory(db: Db, companyId: string, input: { name: string }): Promise<CategoryRow> {
  const name = normaliseName(input.name, CATEGORY_NAME_MAX);
  return db.transaction(async (tx) => {
    await requireCompany(tx, companyId);
    await lockCategorySet(tx, companyId);
    const [next] = await tx.query<{ n: number }>(
      `SELECT COALESCE(MAX(sort_order) + 1, 0)::integer AS n
         FROM catalogue_category WHERE company_id = $1 AND archived_at IS NULL`,
      [companyId],
    );
    const rows = await tx.query<CategoryDbRow>(
      `INSERT INTO catalogue_category (id, company_id, art_group_id, name, sort_order)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, art_group_id, name, sort_order, archived_at, short_label`,
      [randomUUID(), companyId, newArtGroupId(), name, next?.n ?? 0],
    );
    return toCategoryRow(single(rows));
  });
}

export async function renameCategory(db: Db, companyId: string, categoryId: string, name: string): Promise<void> {
  const clean = normaliseName(name, CATEGORY_NAME_MAX);
  await db.transaction(async (tx) => {
    await lockCategory(tx, companyId, categoryId);
    await tx.query('UPDATE catalogue_category SET name = $3 WHERE company_id = $1 AND id = $2', [companyId, categoryId, clean]);
  });
}

/**
 * Sets (or, with `null`, clears) the category's till tab label (AC-27, U-C7). Same character rule as
 * names, at most 12 characters. Tile text only: it never reaches a description. Unchanged is a no-op.
 */
export async function setCategoryShortLabel(
  db: Db,
  companyId: string,
  categoryId: string,
  shortLabel: string | null,
): Promise<void> {
  const clean = shortLabel === null ? null : normaliseName(shortLabel, SHORT_LABEL_MAX.category);
  await db.transaction(async (tx) => {
    const row = await lockCategory(tx, companyId, categoryId);
    if (row.short_label === clean) return;
    await tx.query('UPDATE catalogue_category SET short_label = $3 WHERE company_id = $1 AND id = $2', [companyId, row.id, clean]);
  });
}

export async function reorderCategories(db: Db, companyId: string, orderedIds: readonly string[]): Promise<void> {
  await db.transaction(async (tx) => {
    await requireCompany(tx, companyId);
    const active = await lockCategorySet(tx, companyId);
    assertSameSet(active.map((r) => r.id), orderedIds);
    await tx.query(
      `UPDATE catalogue_category AS c SET sort_order = (o.ord - 1)::integer
         FROM unnest($2::uuid[]) WITH ORDINALITY AS o(id, ord)
        WHERE c.company_id = $1 AND c.id = o.id`,
      [companyId, [...orderedIds]],
    );
  });
}

export async function archiveCategory(db: Db, companyId: string, categoryId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockCategorySetWith(tx, companyId, categoryId);
    if (row.archived_at !== null) return;
    await tx.query('UPDATE catalogue_category SET archived_at = now() WHERE company_id = $1 AND id = $2', [companyId, categoryId]);
    // Keep the active set dense 0..n-1 (archived rows keep their last position; it is never read).
    await tx.query(
      `UPDATE catalogue_category AS c SET sort_order = r.pos
         FROM (SELECT id, (row_number() OVER (ORDER BY sort_order, id) - 1)::integer AS pos
                 FROM catalogue_category WHERE company_id = $1 AND archived_at IS NULL) AS r
        WHERE c.company_id = $1 AND c.id = r.id AND c.sort_order <> r.pos`,
      [companyId],
    );
  });
}

export async function restoreCategory(db: Db, companyId: string, categoryId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockCategorySetWith(tx, companyId, categoryId);
    if (row.archived_at === null) return;
    await tx.query(
      `UPDATE catalogue_category
          SET archived_at = NULL,
              sort_order = (SELECT COALESCE(MAX(sort_order) + 1, 0)::integer
                              FROM catalogue_category
                             WHERE company_id = $1 AND archived_at IS NULL)
        WHERE company_id = $1 AND id = $2`,
      [companyId, categoryId],
    );
  });
}

export async function listCategories(
  db: Db,
  companyId: string,
  opts: { includeArchived?: boolean } = {},
): Promise<CategoryRow[]> {
  if (!isUuid(companyId)) return [];
  const rows = await db.query<CategoryDbRow>(
    `SELECT id, art_group_id, name, sort_order, archived_at, short_label
       FROM catalogue_category
      WHERE company_id = $1 AND ($2::boolean OR archived_at IS NULL)
      ORDER BY (archived_at IS NOT NULL), sort_order, id`,
    [companyId, opts.includeArchived === true],
  );
  return rows.map(toCategoryRow);
}

// ── Internal helpers, shared with products.ts (not part of the frozen contract) ──────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @internal A string the `uuid` type will accept. Anything else would be a raw DB error. */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

const NOT_FOUND_DA: Readonly<Record<string, string>> = {
  company: 'Firmaet findes ikke.',
  category: 'Kategorien findes ikke.',
  product: 'Varen findes ikke.',
  axis: 'Egenskaben findes ikke.',
  value: 'Værdien findes ikke.',
  variant: 'Varianten findes ikke.',
};

/** @internal Same code and message for missing, foreign and malformed (no existence leak). */
export function notFound(kind: keyof typeof NOT_FOUND_DA & string, id: unknown): CatalogueError {
  return new CatalogueError('NOT_FOUND', NOT_FOUND_DA[kind] ?? 'Findes ikke.', `${kind} ${JSON.stringify(id)} not found`);
}

const REORDER_MISMATCH_DA = 'Rækkefølgen passer ikke til de aktive elementer. Genindlæs siden og prøv igen.';

/** @internal One code and one message for every bad reorder list (D-167). */
export function reorderMismatch(): CatalogueError {
  return new CatalogueError('REORDER_MISMATCH', REORDER_MISMATCH_DA, 'reorder list is not exactly the active set');
}

/** @internal `orderedIds` must be exactly `activeIds`, each once, in any order. */
export function assertSameSet(activeIds: readonly string[], orderedIds: readonly unknown[]): void {
  if (!Array.isArray(orderedIds) || orderedIds.length !== activeIds.length) throw reorderMismatch();
  const active = new Set(activeIds);
  const seen = new Set<string>();
  for (const id of orderedIds) {
    if (typeof id !== 'string' || !active.has(id) || seen.has(id)) throw reorderMismatch();
    seen.add(id);
  }
}

/** @internal Exactly one row, or a developer error (never owner-facing). */
export function single<T>(rows: readonly T[]): T {
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) throw new Error(`expected exactly one row, got ${rows.length}`);
  return row;
}

/** @internal The company exists, else NOT_FOUND (an FK error would otherwise leak SQL). */
export async function requireCompany(tx: Db, companyId: string): Promise<void> {
  if (!isUuid(companyId)) throw notFound('company', companyId);
  const rows = await tx.query<{ id: string }>('SELECT id FROM company WHERE id = $1', [companyId]);
  if (rows.length !== 1) throw notFound('company', companyId);
}

/**
 * Locks the company's ACTIVE categories `ORDER BY id FOR UPDATE` — the serialisation point for every
 * change to the active set's order (create, reorder, archive, restore). The company row itself is
 * never locked. See the lock order at the top of `products.ts`.
 * @internal Also the serialisation point for SKU writes (`setVariantSku`).
 */
export async function lockCategorySet(tx: Db, companyId: string): Promise<{ id: string }[]> {
  return tx.query<{ id: string }>(
    `SELECT id FROM catalogue_category
      WHERE company_id = $1 AND archived_at IS NULL
      ORDER BY id FOR UPDATE`,
    [companyId],
  );
}

/**
 * The active set PLUS the target (which may be archived), in ONE id-ordered `FOR UPDATE`, so the
 * target is never locked out of id order. NOT_FOUND if the target is not this company's.
 */
async function lockCategorySetWith(tx: Db, companyId: string, categoryId: string): Promise<CategoryDbRow> {
  if (!isUuid(companyId) || !isUuid(categoryId)) throw notFound('category', categoryId);
  const rows = await tx.query<CategoryDbRow>(
    `SELECT id, art_group_id, name, sort_order, archived_at, short_label
       FROM catalogue_category
      WHERE company_id = $1 AND (archived_at IS NULL OR id = $2)
      ORDER BY id FOR UPDATE`,
    [companyId, categoryId],
  );
  const target = rows.find((r) => r.id === categoryId.toLowerCase());
  if (target === undefined) throw notFound('category', categoryId);
  return target;
}

/** @internal Locks this company's category row `FOR UPDATE`, else NOT_FOUND. */
export async function lockCategory(tx: Db, companyId: string, categoryId: string): Promise<CategoryDbRow> {
  if (!isUuid(companyId) || !isUuid(categoryId)) throw notFound('category', categoryId);
  const rows = await tx.query<CategoryDbRow>(
    `SELECT id, art_group_id, name, sort_order, archived_at, short_label
       FROM catalogue_category WHERE company_id = $1 AND id = $2 FOR UPDATE`,
    [companyId, categoryId],
  );
  if (rows.length !== 1) throw notFound('category', categoryId);
  return single(rows);
}
