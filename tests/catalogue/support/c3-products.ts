/**
 * U-C3 test fixture — products by direct SQL. Not a test file.
 *
 * U-C3 is built in parallel with U-C2 and may not use U-C2's `products.ts` (PLAN §3 U-C3: "nothing
 * from C2"), so tests that attach groups to products insert the category and product rows directly.
 * Only the columns the modifier service reads (`id`, `company_id`, `archived_at`) matter here.
 */
import { randomUUID } from 'node:crypto';

import type { Db } from '../../../src/db/port';

const hex32 = (): string => randomUUID().replace(/-/g, '');

export async function insertCategory(db: Db, companyId: string, name = 'Varme drikke'): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO catalogue_category (id, company_id, art_group_id, name, sort_order) VALUES ($1, $2, $3, $4, 0)`,
    [id, companyId, `G${hex32()}`, name],
  );
  return id;
}

export async function insertProduct(db: Db, companyId: string, name: string, categoryId?: string): Promise<string> {
  const category = categoryId ?? (await insertCategory(db, companyId));
  const id = randomUUID();
  await db.query(
    `INSERT INTO catalogue_product (id, company_id, category_id, name, sort_order) VALUES ($1, $2, $3, $4, 0)`,
    [id, companyId, category, name],
  );
  return id;
}

export async function archiveProductRow(db: Db, companyId: string, productId: string): Promise<void> {
  await db.query(`UPDATE catalogue_product SET archived_at = now() WHERE company_id = $1 AND id = $2`, [companyId, productId]);
}

export interface LinkRow { group_id: string; sort_order: number; archived_at: Date | null }

/** Every link row of the product (active and archived), in `sort_order`, then group id. */
export async function linkRows(db: Db, companyId: string, productId: string): Promise<LinkRow[]> {
  return db.query<LinkRow>(
    `SELECT group_id, sort_order, archived_at FROM catalogue_product_modifier_group
      WHERE company_id = $1 AND product_id = $2 ORDER BY sort_order, group_id`,
    [companyId, productId],
  );
}

/** Active attachments in product order. */
export async function attachedGroupIds(db: Db, companyId: string, productId: string): Promise<string[]> {
  return (await linkRows(db, companyId, productId)).filter((r) => r.archived_at === null).map((r) => r.group_id);
}
