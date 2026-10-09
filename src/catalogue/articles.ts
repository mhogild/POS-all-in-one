/**
 * The articles source — item 3, build unit U-C4. Signature FROZEN (PLAN §2.4); AC-16, F-4.
 *
 * `listArticles(db, companyId)` returns EVERY article id the company was ever assigned, archived ones
 * included: one row per variant (`'V'…`, superseded variants too) and one per modifier option
 * (`'M'…`). Item 16 emits SAF-T `articles` from it; a sold line's `artID` must always resolve here,
 * however long ago it was archived (AC-6: nothing is ever deleted).
 *
 *  * `description` is CURRENT, not historical: the product name and the variant's axis values joined
 *    by `", "` (archived values included, so an archived variant still reads as what it was), or the
 *    option's `receiptName` (`receiptNameFor`: "Uden " + name in a removal group, else the name), the
 *    same text the till view hands item 4 (D-379). A short label never appears here (D-378). Names
 *    have no history (D-162, D-167); each sold line keeps its own snapshot.
 *  * `categoryId` / `artGroupId` are the product's CURRENT category (a moved product reports its new
 *    one); both are `null` for an option, which belongs to no category.
 *  * `createdAt` is the row's own `created_at` (item 16 renders `dateOfEntry` from it).
 *  * `archived` is the article row's OWN `archived_at` — a variant or option the owner (or a cascade)
 *    archived. An active variant under an archived CATEGORY is not archived itself (D-165), and an
 *    active option in an archived GROUP is not either; neither is sellable from the till view.
 *
 * Order: variants first, then options; each by `created_at`, then `art_id`. Read-only. A company id
 * that is not uuid-shaped gets `[]`, as `listCategories` does.
 */
import type { Db } from '../db/port';
import { isUuid } from './categories';
import { receiptNameFor } from './presentation';
import type { ArticleRow, GroupPresentation } from './types';

interface VariantArticleDbRow {
  art_id: string;
  product_name: string;
  value_1: string | null;
  value_2: string | null;
  value_3: string | null;
  category_id: string;
  art_group_id: string;
  created_at: Date;
  archived: boolean;
}
interface OptionArticleDbRow {
  art_id: string;
  name: string;
  presentation: GroupPresentation;
  created_at: Date;
  archived: boolean;
}

export async function listArticles(db: Db, companyId: string): Promise<ArticleRow[]> {
  if (!isUuid(companyId)) return [];

  const variants = await db.query<VariantArticleDbRow>(
    `SELECT v.art_id, p.name AS product_name,
            a1.name AS value_1, a2.name AS value_2, a3.name AS value_3,
            c.id AS category_id, c.art_group_id,
            v.created_at, (v.archived_at IS NOT NULL) AS archived
       FROM catalogue_variant v
       JOIN catalogue_product p ON p.company_id = v.company_id AND p.id = v.product_id
       JOIN catalogue_category c ON c.company_id = p.company_id AND c.id = p.category_id
       LEFT JOIN catalogue_axis_value a1 ON a1.company_id = v.company_id AND a1.id = v.axis_value_1_id
       LEFT JOIN catalogue_axis_value a2 ON a2.company_id = v.company_id AND a2.id = v.axis_value_2_id
       LEFT JOIN catalogue_axis_value a3 ON a3.company_id = v.company_id AND a3.id = v.axis_value_3_id
      WHERE v.company_id = $1
      ORDER BY v.created_at, v.art_id`,
    [companyId],
  );
  const options = await db.query<OptionArticleDbRow>(
    `SELECT o.art_id, o.name, g.presentation, o.created_at, (o.archived_at IS NOT NULL) AS archived
       FROM catalogue_modifier_option o
       JOIN catalogue_modifier_group g ON g.company_id = o.company_id AND g.id = o.group_id
      WHERE o.company_id = $1
      ORDER BY o.created_at, o.art_id`,
    [companyId],
  );

  return [
    ...variants.map((v): ArticleRow => ({
      artId: v.art_id,
      kind: 'variant',
      description: [v.product_name, v.value_1, v.value_2, v.value_3].filter((n): n is string => n !== null).join(', '),
      categoryId: v.category_id,
      artGroupId: v.art_group_id,
      createdAt: v.created_at,
      archived: v.archived,
    })),
    ...options.map((o): ArticleRow => ({
      artId: o.art_id,
      kind: 'option',
      description: receiptNameFor(o.presentation, o.name),
      categoryId: null,
      artGroupId: null,
      createdAt: o.created_at,
      archived: o.archived,
    })),
  ];
}
