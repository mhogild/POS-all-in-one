/**
 * The till view — item 3, build unit U-C4. Signature FROZEN (PLAN §2.4); AC-13 (amended, D-166).
 *
 * `getTillView(db, companyId)` is what item 4's till reads: the ACTIVE catalogue in admin order,
 * categories → products → variants, with each product's attached modifier groups in link order.
 *
 *  * EXCLUDED: archived categories AND every product in one (the products' own state is untouched,
 *    D-165); archived products; archived variants; a variant whose axis value is archived or that a
 *    later axis superseded (the service keeps both archived anyway; this is the belt); a product with
 *    no active variant left; archived links and archived groups; archived options; and a group with
 *    no active option left (DC-7: `TillModifierGroup.options` is `>= 1`). An empty ACTIVE category is
 *    kept, with `products: []` — the contract asks `>= 1` only of variants and options.
 *  * PRICES are the highest-`seq` history row, read on every call, so a price edit is visible on the
 *    next call. Nothing here caches.
 *  * TAX. Each variant carries its own freshly built `TaxRuleV1` (`taxRuleFor`, `vatCode` set) for its
 *    EFFECTIVE class (override ?? product class). An option has no rule: its line is taxed with the
 *    variant it is sold with (D-157, D-166).
 *  * DESCRIPTION is the product name and the variant's axis values joined by `", "`, in axis-position
 *    order ("Caffè latte, Stor"). Names are bounded 80 + 3 × 40, so it is at most 206 characters,
 *    inside `transaction_line.description`'s 255. Names were NFC-normalised at the admin.
 *  * ORDER. Categories, products, axis values and options by `sort_order`, ties by id. Product→group
 *    links by `sort_order` too, which is NOT dense after a detach/re-attach: it is sorted on, never
 *    used as an index.
 *  * Not supplied (item 4, D-155): `nr`, `lineId`, `lineType`, `qnt`, `lineAmntExMinor`.
 *
 * Read-only: no statement here writes. A company id that is not uuid-shaped, or that has no rows,
 * gets an empty view, the same as `listCategories` (no existence leak, no raw DB cast error).
 * The reads are separate statements, not one snapshot; every filter tolerates a concurrent edit
 * between them (a group whose last option was archived meanwhile is dropped, not emitted empty).
 */
import type { MinorUnits } from '../contract/types';
import type { Db } from '../db/port';
import { isUuid } from './categories';
import type {
  TillCategory,
  TillModifierGroup,
  TillOption,
  TillProduct,
  TillVariant,
  TillView,
  VatClassCode,
} from './types';
import { taxRuleFor } from './vat';

interface CategoryDbRow { id: string; art_group_id: string; name: string }
interface ProductDbRow { id: string; category_id: string; name: string; vat_code: VatClassCode }
interface VariantDbRow {
  id: string;
  product_id: string;
  art_id: string;
  vat_code: VatClassCode | null;
  value_1: string | null;
  value_2: string | null;
  value_3: string | null;
  price: MinorUnits | null;
}
interface LinkDbRow { product_id: string; group_id: string; name: string; min_select: number; max_select: number | null }
interface OptionDbRow { id: string; group_id: string; art_id: string; name: string; delta: MinorUnits | null }

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

export async function getTillView(db: Db, companyId: string): Promise<TillView> {
  const empty: TillView = { companyId, currency: 'DKK', categories: [] };
  if (!isUuid(companyId)) return empty;

  const categories = await db.query<CategoryDbRow>(
    `SELECT id, art_group_id, name
       FROM catalogue_category
      WHERE company_id = $1 AND archived_at IS NULL
      ORDER BY sort_order, id`,
    [companyId],
  );
  if (categories.length === 0) return empty;

  const products = await db.query<ProductDbRow>(
    `SELECT p.id, p.category_id, p.name, p.vat_code
       FROM catalogue_product p
       JOIN catalogue_category c ON c.company_id = p.company_id AND c.id = p.category_id
      WHERE p.company_id = $1 AND p.archived_at IS NULL AND c.archived_at IS NULL
      ORDER BY p.sort_order, p.id`,
    [companyId],
  );
  const productIds = products.map((p) => p.id);

  // Active, current variants (filled axis count = the product's axis count) whose axis values are all
  // active, each with its latest price. Admin order: axis-value order, position 1 then 2 then 3.
  const variants = productIds.length === 0 ? [] : await db.query<VariantDbRow>(
    `SELECT v.id, v.product_id, v.art_id, v.vat_code,
            a1.name AS value_1, a2.name AS value_2, a3.name AS value_3,
            pr.amount_incl_minor AS price
       FROM catalogue_variant v
       LEFT JOIN catalogue_axis_value a1 ON a1.company_id = v.company_id AND a1.id = v.axis_value_1_id
       LEFT JOIN catalogue_axis_value a2 ON a2.company_id = v.company_id AND a2.id = v.axis_value_2_id
       LEFT JOIN catalogue_axis_value a3 ON a3.company_id = v.company_id AND a3.id = v.axis_value_3_id
       LEFT JOIN LATERAL (
              SELECT p.amount_incl_minor
                FROM catalogue_variant_price p
               WHERE p.company_id = v.company_id AND p.variant_id = v.id
               ORDER BY p.seq DESC
               LIMIT 1) pr ON true
      WHERE v.company_id = $1
        AND v.product_id = ANY($2::uuid[])
        AND v.archived_at IS NULL
        AND a1.archived_at IS NULL AND a2.archived_at IS NULL AND a3.archived_at IS NULL
        AND num_nonnulls(v.axis_value_1_id, v.axis_value_2_id, v.axis_value_3_id) =
            (SELECT count(*) FROM catalogue_option_axis ax
              WHERE ax.company_id = v.company_id AND ax.product_id = v.product_id)
      ORDER BY a1.sort_order NULLS FIRST, a1.id NULLS FIRST,
               a2.sort_order NULLS FIRST, a2.id NULLS FIRST,
               a3.sort_order NULLS FIRST, a3.id NULLS FIRST,
               v.sort_order, v.id`,
    [companyId, productIds],
  );

  const links = productIds.length === 0 ? [] : await db.query<LinkDbRow>(
    `SELECT l.product_id, g.id AS group_id, g.name, g.min_select, g.max_select
       FROM catalogue_product_modifier_group l
       JOIN catalogue_modifier_group g ON g.company_id = l.company_id AND g.id = l.group_id
      WHERE l.company_id = $1
        AND l.product_id = ANY($2::uuid[])
        AND l.archived_at IS NULL
        AND g.archived_at IS NULL
      ORDER BY l.sort_order, g.id`,
    [companyId, productIds],
  );

  const groupIds = [...new Set(links.map((l) => l.group_id))];
  const options = groupIds.length === 0 ? [] : await db.query<OptionDbRow>(
    `SELECT o.id, o.group_id, o.art_id, o.name, pr.amount_incl_minor AS delta
       FROM catalogue_modifier_option o
       LEFT JOIN LATERAL (
              SELECT p.amount_incl_minor
                FROM catalogue_option_price p
               WHERE p.company_id = o.company_id AND p.option_id = o.id
               ORDER BY p.seq DESC
               LIMIT 1) pr ON true
      WHERE o.company_id = $1
        AND o.group_id = ANY($2::uuid[])
        AND o.archived_at IS NULL
      ORDER BY o.sort_order, o.id`,
    [companyId, groupIds],
  );

  const optionsByGroup = new Map<string, TillOption[]>();
  for (const o of options) {
    if (o.delta === null) throw new Error(`catalogue: option ${o.id} has no price history row`);
    push(optionsByGroup, o.group_id, {
      optionId: o.id,
      groupId: o.group_id,
      artId: o.art_id,
      name: o.name,
      deltaInclMinor: o.delta,
    });
  }

  const groupsByProduct = new Map<string, TillModifierGroup[]>();
  for (const l of links) {
    const groupOptions = optionsByGroup.get(l.group_id);
    if (groupOptions === undefined || groupOptions.length === 0) continue; // DC-7
    push(groupsByProduct, l.product_id, {
      groupId: l.group_id,
      name: l.name,
      min: l.min_select,
      max: l.max_select,
      // A copy per product: a group shared by two products is two independent values here.
      options: groupOptions.map((o) => ({ ...o })),
    });
  }

  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const productById = new Map(products.map((p) => [p.id, p]));

  const variantsByProduct = new Map<string, TillVariant[]>();
  for (const v of variants) {
    const product = productById.get(v.product_id);
    const category = product === undefined ? undefined : categoryById.get(product.category_id);
    if (product === undefined || category === undefined) continue;
    if (v.price === null) throw new Error(`catalogue: variant ${v.id} has no price history row`);
    const axisValues = [v.value_1, v.value_2, v.value_3].filter((n): n is string => n !== null);
    const vatCode = v.vat_code ?? product.vat_code;
    push(variantsByProduct, v.product_id, {
      variantId: v.id,
      productId: product.id,
      categoryId: category.id,
      artGroupId: category.art_group_id,
      artId: v.art_id,
      description: [product.name, ...axisValues].join(', '),
      axisValues,
      unitPriceInclMinor: v.price,
      vatCode,
      taxRule: taxRuleFor(vatCode),
    });
  }

  const productsByCategory = new Map<string, TillProduct[]>();
  for (const p of products) {
    const productVariants = variantsByProduct.get(p.id);
    if (productVariants === undefined || productVariants.length === 0) continue;
    push(productsByCategory, p.category_id, {
      productId: p.id,
      categoryId: p.category_id,
      name: p.name,
      variants: productVariants,
      modifierGroups: groupsByProduct.get(p.id) ?? [],
    });
  }

  const tillCategories: TillCategory[] = categories.map((c) => ({
    categoryId: c.id,
    artGroupId: c.art_group_id,
    name: c.name,
    products: productsByCategory.get(c.id) ?? [],
  }));
  return { companyId, currency: 'DKK', categories: tillCategories };
}
