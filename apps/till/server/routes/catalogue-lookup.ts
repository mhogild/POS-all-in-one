/**
 * U-H1 — read-only catalogue lookup route (PLAN .planning/desktop-shell/PLAN.md; SPEC AC-D.1, AC-D.2):
 *
 *   GET /api/catalogue/lookup?code=<code> → lookup result or 404
 *
 * The route is `auth: 'bearer'`, register-scoped via the live OperatorContext (company/tenant from
 * the session, never from the query). The code is normalised with `normaliseSku` from
 * `src/catalogue/sku.ts`. Read-only: zero journal writes, zero writes to any table.
 */
import type { DbDriver } from '../../../../src/db/port';
import { CatalogueError } from '../../../../src/catalogue/errors';
import { normaliseSku } from '../../../../src/catalogue/sku';
import type { Route } from '../routes';
import { bad, RequestError } from '../routes';

interface LookupRow {
  variant_id: string;
  product_id: string;
  name: string;
  price_incl_minor: string;
  vat_code: string;
  product_available: boolean;
  product_archived_at: Date | null;
  variant_archived_at: Date | null;
}

interface OptionGroupRow {
  group_id: string;
  group_name: string;
  min_select: number;
  max_select: number | null;
  presentation: 'standard' | 'removal';
  group_archived_at: Date | null;
  option_id: string;
  option_name: string;
  option_art_id: string;
  delta_incl_minor: string;
  option_archived_at: Date | null;
  option_available: boolean;
  option_short_label: string | null;
  option_is_default: boolean;
}

/**
 * Performs the catalogue lookup: returns the variant/product data plus the product's open modifier
 * groups, or throws RequestError(404) for unknown/archived, or RequestError(400) for empty/invalid SKU.
 */
async function doLookup(
  db: DbDriver,
  companyId: string,
  code: string,
): Promise<{
  variantId: string;
  productId: string;
  description: string;
  priceMinor: string;
  vatCode: string;
  available: boolean;
  optionGroups: Array<{
    groupId: string;
    name: string;
    min: number;
    max: number | null;
    presentation: 'standard' | 'removal';
    options: Array<{
      optionId: string;
      name: string;
      artId: string;
      deltaInclMinor: string;
      shortLabel: string | null;
      available: boolean;
      isDefault: boolean;
    }>;
  }>;
}> {
  // Normalise the code using the same function as the catalogue
  // normaliseSku returns null for empty string, throws CatalogueError for invalid
  const normalised = normaliseSku(code);

  // Empty string -> null from normaliseSku
  if (normalised === null) {
    throw bad();
  }

  // Look up the active variant by SKU: find variants where sku matches the normalised code,
  // joined to their product, where both are NOT archived and belong to the given company.
  const rows = await db.query<LookupRow>(
    `SELECT v.id AS variant_id, v.product_id, p.name,
            COALESCE(vp.amount_incl_minor, '0') AS price_incl_minor,
            COALESCE(v.vat_code, p.vat_code) AS vat_code,
            p.available AS product_available,
            p.archived_at AS product_archived_at,
            v.archived_at AS variant_archived_at
       FROM catalogue_variant v
       JOIN catalogue_product p ON p.company_id = v.company_id AND p.id = v.product_id
       LEFT JOIN LATERAL (
         SELECT amount_incl_minor
           FROM catalogue_variant_price
          WHERE company_id = v.company_id AND variant_id = v.id
          ORDER BY seq DESC
          LIMIT 1
       ) vp ON true
      WHERE v.company_id = $1 AND v.sku = $2
      ORDER BY v.id
      LIMIT 20`,
    [companyId, normalised],
  );

  // Filter to active (non-archived) variants whose product is also active (not archived)
  const active = rows.filter(
    (r) => r.product_archived_at === null && r.variant_archived_at === null,
  );

  if (active.length === 0) {
    // No active match -> 404
    throw new RequestError(404, 'NOT_FOUND');
  }

  const hit = active[0]!;

  // Load the product's attached modifier groups (active only: group not archived, link not archived)
  const groupRows = await db.query<OptionGroupRow>(
    `SELECT 
        g.id AS group_id, g.name AS group_name, g.min_select, g.max_select, g.presentation,
        g.archived_at AS group_archived_at,
        o.id AS option_id, o.name AS option_name, o.art_id AS option_art_id,
        COALESCE(op.amount_incl_minor, '0') AS delta_incl_minor,
        o.archived_at AS option_archived_at, o.available AS option_available,
        o.short_label AS option_short_label, o.is_default AS option_is_default
       FROM catalogue_product_modifier_group l
       JOIN catalogue_modifier_group g ON g.company_id = l.company_id AND g.id = l.group_id
       LEFT JOIN catalogue_modifier_option o ON o.company_id = g.company_id AND o.group_id = g.id
       LEFT JOIN LATERAL (
         SELECT amount_incl_minor
           FROM catalogue_option_price
          WHERE company_id = o.company_id AND option_id = o.id
          ORDER BY seq DESC
          LIMIT 1
       ) op ON true
      WHERE l.company_id = $1 AND l.product_id = $2
        AND l.archived_at IS NULL
        AND g.archived_at IS NULL
      ORDER BY l.sort_order, g.id, o.sort_order, o.id`,
    [companyId, hit.product_id],
  );

  // Build the option groups structure: only groups with at least one active option are included
  const groupsById = new Map<string, {
    groupId: string;
    name: string;
    min: number;
    max: number | null;
    presentation: 'standard' | 'removal';
    options: Array<{
      optionId: string;
      name: string;
      artId: string;
      deltaInclMinor: string;
      shortLabel: string | null;
      available: boolean;
      isDefault: boolean;
    }>;
  }>();

  for (const row of groupRows) {
    // Skip archived options
    if (row.option_archived_at !== null) continue;

    const groupKey = row.group_id;
    if (!groupsById.has(groupKey)) {
      groupsById.set(groupKey, {
        groupId: row.group_id,
        name: row.group_name,
        min: row.min_select,
        max: row.max_select,
        presentation: row.presentation,
        options: [],
      });
    }
    const group = groupsById.get(groupKey)!;
    group.options.push({
      optionId: row.option_id,
      name: row.option_name,
      artId: row.option_art_id,
      deltaInclMinor: String(row.delta_incl_minor),
      shortLabel: row.option_short_label,
      available: row.option_available,
      isDefault: row.option_is_default,
    });
  }

  // Only include groups that have options
  const optionGroups = Array.from(groupsById.values()).filter((g) => g.options.length > 0);

  return {
    variantId: hit.variant_id,
    productId: hit.product_id,
    description: hit.name,
    // int8 comes back as BigInt from the driver — the wire DTO is a string (Ore), and JSON.stringify throws on BigInt
    priceMinor: String(hit.price_incl_minor),
    vatCode: hit.vat_code,
    available: hit.product_available,
    optionGroups,
  };
}

/**
 * Handler for GET /api/catalogue/lookup?code=<code>
 */
async function lookupHandler(input: {
  catalogue: { db: DbDriver; companyId: string };
  operator: unknown;
  query: URLSearchParams;
}): Promise<{
  variantId: string;
  productId: string;
  description: string;
  priceMinor: string;
  vatCode: string;
  available: boolean;
  optionGroups: Array<{
    groupId: string;
    name: string;
    min: number;
    max: number | null;
    presentation: 'standard' | 'removal';
    options: Array<{
      optionId: string;
      name: string;
      artId: string;
      deltaInclMinor: string;
      shortLabel: string | null;
      available: boolean;
      isDefault: boolean;
    }>;
  }>;
}> {
  const code = input.query.get('code');

  // Empty code -> 400
  if (code === null || code === '') {
    throw bad();
  }

  // Use the operator's companyId from the session (tenancy from auth, never from query)
  const companyId = input.catalogue.companyId;

  try {
    const result = await doLookup(input.catalogue.db, companyId, code);
    return {
      variantId: result.variantId,
      productId: result.productId,
      description: result.description,
      priceMinor: result.priceMinor,
      vatCode: result.vatCode,
      available: result.available,
      optionGroups: result.optionGroups.map((g) => ({
        groupId: g.groupId,
        name: g.name,
        min: g.min,
        max: g.max,
        presentation: g.presentation,
        options: g.options.map((o) => ({
          optionId: o.optionId,
          name: o.name,
          artId: o.artId,
          deltaInclMinor: o.deltaInclMinor,
          shortLabel: o.shortLabel,
          available: o.available,
          isDefault: o.isDefault,
        })),
      })),
    };
  } catch (e) {
    // normaliseSku throws CatalogueError('INVALID_SKU') for bad charset/length -> 400
    if (e instanceof CatalogueError && e.code === 'INVALID_SKU') {
      throw bad();
    }
    // RequestError(404) from doLookup means not found -> rethrow
    if (e instanceof RequestError) {
      throw e;
    }
    // Unexpected error - let it propagate (will become 500)
    throw e;
  }
}

/** Spread into `ROUTES` by `routes.ts`. */
export function catalogueLookupRoutes(): Route[] {
  return [
    {
      method: 'GET',
      path: '/api/catalogue/lookup',
      auth: 'bearer',
      handler: lookupHandler as (input: unknown) => Promise<unknown>,
    },
  ];
}
