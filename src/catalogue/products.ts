/**
 * Products, axes, variants and variant prices — item 3, build unit U-C2.
 * Signatures FROZEN (PLAN §2.4). ACs 2, 3, 6, 7, 8 (variants), 9, 10, 11.
 *
 *  * TENANCY (AC-11). Every query is scoped by `companyId`. A missing, foreign or malformed target id
 *    is `NOT_FOUND`; any bad id in a reorder list is `REORDER_MISMATCH` (one code, one message).
 *  * ARCHIVE, NEVER DELETE (AC-6). Nothing here deletes a row; `tests/catalogue/no-delete.test.ts`
 *    scans this tree for it.
 *  * ARTICLE IDS (AC-9). `art_id` is minted once by `newArtId('V')` at INSERT and no statement here
 *    sets it again; the same scan proves it.
 *  * PRICE HISTORY (AC-8) is APPEND-ONLY AT THE APPLICATION LAYER ONLY. Every change INSERTs one
 *    `catalogue_variant_price` row with the NEW amount; the current price is the highest-`seq` row.
 *    Nothing in the database stops an UPDATE or DELETE on that table — never call it DB-protected.
 *    The append takes `FOR UPDATE` on the owning variant row first, so `seq` order is commit order.
 *  * THE SELLABLE UNIT IS THE VARIANT. A product with no axes has exactly one variant, all three axis
 *    columns NULL. With `n` axes the CURRENT variants are those with exactly `n` filled axis columns;
 *    a variant with fewer is SUPERSEDED (it was current before a later axis was added). Superseded
 *    variants are always archived and can never be restored (`VARIANT_SUPERSEDED`).
 *  * ADDING AN AXIS archives the current active variants and creates, for every current variant
 *    (active AND archived) × every new value, a variant priced at the extended variant's latest price,
 *    carrying its VAT override. ADDING A VALUE creates one variant for every combination of the other
 *    axes' values (active AND archived) at the given price. A new variant is created ARCHIVED when it
 *    extends an archived variant, involves an archived value, or belongs to an archived product (D-167).
 *  * ARCHIVING cascades downwards: an axis value archives its variants (AC-3), a product archives its
 *    variants. EVERY RESTORE (variant, axis value, product) brings back only variants that are
 *    current and whose axis values are all active (D-167). A PARENT restore (product, axis value)
 *    additionally brings back only variants with `archived_at >= parent.archived_at` (DC-4): a cascade
 *    archive shares the transaction's `now()`, and a variant created archived later is later still,
 *    so a variant the owner archived ON ITS OWN before the parent stays archived. To keep that true
 *    across `addAxis`, a new variant that extends an archived variant INHERITS its `archived_at`.
 *    A variant that passes that check but is still blocked by ANOTHER archived parent is re-stamped
 *    `archived_at = now()`, so that parent's later restore brings it back (see restoreVariantsSince*).
 *    Timestamps are compared in SQL, never through a JS `Date` (which drops the microseconds).
 *    Parent stamps come from `clock_timestamp()` and sit strictly above every child's own stamp
 *    (+1 ms), and children are cascaded with the parent's exact value (R1, `stampParent`).
 *  * Axes are permanent in M1 (D-165): there is no archive or delete for an axis.
 *  * Names are edited in place with no history (D-167); only prices have history.
 *
 * LOCK ORDER - parent before child, siblings by id. Every function takes a prefix of this list:
 *
 *    1. the company's active category set  `catalogue_category ... ORDER BY id FOR UPDATE`, with an
 *       archived target in the same statement (categories.ts: create, reorder, archive, restore)
 *    2. individual categories, by id        (createProduct, reorderProducts, updateProduct's move,
 *                                            archiveProduct, restoreProduct)
 *    3. the product row                     (every structural change to a product, its axes, values
 *                                            and its variants' archived state; reorderProducts locks
 *                                            the category's active products here, by id)
 *    4. the product's children, by id       (addAxis locks all its variants before it reads prices
 *                                            or VAT; reorderAxisValues locks the axis's values)
 *    5. one variant row alone               (setVariantPrice, setVariantVatOverride: no other lock)
 *
 * `lockProductForSave` takes 1 to 4 in one go (every category, the product, all its variants); the price
 * form calls it before its per-variant writes, and `setVariantSku` calls it itself. Taking a code over
 * then locks the archived holder's product and that product's variants too. Step 1 covers every
 * category, so two such takeovers never overlap.
 *
 * The company row is never locked. A function that only knows a child id reads the parent id
 * unlocked, locks parent then child, and re-checks the parent: on a mismatch (a concurrent move) the
 * whole transaction is retried ONCE, and a second mismatch is refused as a developer error.
 * Price-history rows are only ever INSERTed: under the owning variant's lock (4 or 5), or for a
 * variant created in the same transaction.
 */
import { randomUUID } from 'node:crypto';

import type { MinorUnits } from '../contract/types';
import type { Db } from '../db/port';
import { newArtId } from './artid';
import {
  assertSameSet,
  isUuid,
  lockCategory,
  notFound,
  single,
} from './categories';
import { CatalogueError } from './errors';
import { normaliseName } from './names';
import { SHORT_LABEL_MAX } from './presentation';
import { normaliseSku } from './sku';
import type { PriceHistoryRow, VatClassCode } from './types';
import { DEFAULT_VAT_CODE, isVatClassCode } from './vat';

export interface VariantRow {
  id: string;
  artId: string;
  /** The shop's own code, upper case; `null` when none was given. Not the SAF-T artID. */
  sku: string | null;
  axisValueIds: string[];
  vatCodeOverride: VatClassCode | null;
  priceInclMinor: MinorUnits;
  archivedAt: Date | null;
}
export interface AxisRow {
  id: string;
  name: string;
  position: 1 | 2 | 3;
  values: { id: string; name: string; archivedAt: Date | null; shortLabel: string | null; isDefault: boolean }[];
}
export interface ProductDetail {
  id: string;
  categoryId: string;
  name: string;
  vatCode: VatClassCode;
  archivedAt: Date | null;
  shortLabel: string | null;
  available: boolean;
  axes: AxisRow[];
  variants: VariantRow[];
}

const PRODUCT_NAME_MAX = 80;
const AXIS_NAME_MAX = 40;
const MAX_AXES = 3;
/** The same ceiling as `parseDanishPrice` (9.999.999,99 kr) and U-C3's option deltas. */
const MAX_PRICE = 999_999_999n;

// ── Validation ───────────────────────────────────────────────────────────────────────────────────────

function assertPrice(value: unknown): MinorUnits {
  if (typeof value !== 'bigint' || value < 0n || value > MAX_PRICE) {
    throw new CatalogueError(
      'INVALID_PRICE',
      'Prisen skal være et beløb mellem 0 kr og 9.999.999,99 kr.',
      `price must be a non-negative bigint of øre, got ${typeof value === 'bigint' ? String(value) : typeof value}`,
    );
  }
  return value;
}

function assertVatCode(value: unknown): VatClassCode {
  if (!isVatClassCode(value)) {
    throw new CatalogueError(
      'INVALID_VAT_CLASS',
      'Ukendt momsklasse. Vælg Moms 25% eller Moms 0%.',
      `${JSON.stringify(value)} is not a VAT class code ('1' | '0')`,
    );
  }
  return value;
}

/** Case-insensitive key for comparing already-normalised value names within one axis. */
function nameKey(name: string): string {
  return name.toLocaleLowerCase('da');
}

function duplicateValueName(name: string): CatalogueError {
  return new CatalogueError(
    'INVALID_NAME',
    `Værdien "${name}" findes allerede på denne egenskab (også hvis den er arkiveret).`,
    `duplicate axis value name ${JSON.stringify(name)}`,
  );
}

/** Refuses `name` if another value of the axis (active or archived) has the same name, ignoring case. */
async function assertUniqueValueName(tx: Db, companyId: string, axisId: string, name: string, exceptId?: string): Promise<void> {
  const rows = await tx.query<{ id: string; name: string }>(
    'SELECT id, name FROM catalogue_axis_value WHERE company_id = $1 AND axis_id = $2',
    [companyId, axisId],
  );
  if (rows.some((r) => r.id !== exceptId && nameKey(r.name) === nameKey(name))) throw duplicateValueName(name);
}

function parentArchived(what: 'category' | 'product' | 'value'): CatalogueError {
  const da = {
    category: 'Kategorien er arkiveret. Gendan kategorien først.',
    product: 'Varen er arkiveret. Gendan varen først.',
    value: 'Varianten bruger en arkiveret værdi. Gendan værdien først.',
  }[what];
  return new CatalogueError('PARENT_ARCHIVED', da, `${what} is archived`);
}

// ── Row shapes and locks ─────────────────────────────────────────────────────────────────────────────

interface ProductDbRow {
  id: string;
  category_id: string;
  name: string;
  vat_code: VatClassCode;
  sort_order: number;
  archived_at: Date | null;
  short_label: string | null;
  available: boolean;
}
interface AxisDbRow {
  id: string;
  product_id: string;
  name: string;
  axis_position: number;
}
interface ValueDbRow {
  id: string;
  axis_id: string;
  name: string;
  sort_order: number;
  archived_at: Date | null;
  short_label: string | null;
  is_default: boolean;
}
interface VariantDbRow {
  id: string;
  product_id: string;
  art_id: string;
  sku: string | null;
  axis_value_1_id: string | null;
  axis_value_2_id: string | null;
  axis_value_3_id: string | null;
  vat_code: VatClassCode | null;
  sort_order: number;
  archived_at: Date | null;
}

const PRODUCT_COLUMNS = 'id, category_id, name, vat_code, sort_order, archived_at, short_label, available';
const VALUE_COLUMNS = 'id, axis_id, name, sort_order, archived_at, short_label, is_default';
const VARIANT_COLUMNS =
  'id, product_id, art_id, sku, axis_value_1_id, axis_value_2_id, axis_value_3_id, vat_code, sort_order, archived_at';

async function lockProduct(tx: Db, companyId: string, productId: string): Promise<ProductDbRow> {
  if (!isUuid(companyId) || !isUuid(productId)) throw notFound('product', productId);
  const rows = await tx.query<ProductDbRow>(
    `SELECT ${PRODUCT_COLUMNS} FROM catalogue_product WHERE company_id = $1 AND id = $2 FOR UPDATE`,
    [companyId, productId],
  );
  if (rows.length !== 1) throw notFound('product', productId);
  return single(rows);
}

/** The owning product of an axis, locked; then the axis. */
async function lockAxis(tx: Db, companyId: string, axisId: string): Promise<{ product: ProductDbRow; axis: AxisDbRow }> {
  if (!isUuid(companyId) || !isUuid(axisId)) throw notFound('axis', axisId);
  const found = await tx.query<{ product_id: string }>(
    'SELECT product_id FROM catalogue_option_axis WHERE company_id = $1 AND id = $2',
    [companyId, axisId],
  );
  if (found.length !== 1) throw notFound('axis', axisId);
  const product = await lockProduct(tx, companyId, single(found).product_id);
  const axis = single(
    await tx.query<AxisDbRow>(
      'SELECT id, product_id, name, axis_position FROM catalogue_option_axis WHERE company_id = $1 AND id = $2',
      [companyId, axisId],
    ),
  );
  return { product, axis };
}

/** The owning product of an axis value, locked; then the value and its axis. */
async function lockValue(
  tx: Db,
  companyId: string,
  valueId: string,
): Promise<{ product: ProductDbRow; axis: AxisDbRow; value: ValueDbRow }> {
  if (!isUuid(companyId) || !isUuid(valueId)) throw notFound('value', valueId);
  const found = await tx.query<{ axis_id: string }>(
    'SELECT axis_id FROM catalogue_axis_value WHERE company_id = $1 AND id = $2',
    [companyId, valueId],
  );
  if (found.length !== 1) throw notFound('value', valueId);
  const { product, axis } = await lockAxis(tx, companyId, single(found).axis_id);
  const value = single(
    await tx.query<ValueDbRow>(
      `SELECT ${VALUE_COLUMNS} FROM catalogue_axis_value WHERE company_id = $1 AND id = $2`,
      [companyId, valueId],
    ),
  );
  return { product, axis, value };
}

/** The owning product of a variant, locked; then the variant. */
async function lockVariantViaProduct(
  tx: Db,
  companyId: string,
  variantId: string,
): Promise<{ product: ProductDbRow; variant: VariantDbRow }> {
  if (!isUuid(companyId) || !isUuid(variantId)) throw notFound('variant', variantId);
  const found = await tx.query<{ product_id: string }>(
    'SELECT product_id FROM catalogue_variant WHERE company_id = $1 AND id = $2',
    [companyId, variantId],
  );
  if (found.length !== 1) throw notFound('variant', variantId);
  const product = await lockProduct(tx, companyId, single(found).product_id);
  const variant = single(
    await tx.query<VariantDbRow>(
      `SELECT ${VARIANT_COLUMNS} FROM catalogue_variant WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [companyId, variantId],
    ),
  );
  return { product, variant };
}

/** Locks just the variant row `FOR UPDATE` (the owning row of its price history, PLAN §2.4). */
async function lockVariant(tx: Db, companyId: string, variantId: string): Promise<VariantDbRow> {
  if (!isUuid(companyId) || !isUuid(variantId)) throw notFound('variant', variantId);
  const rows = await tx.query<VariantDbRow>(
    `SELECT ${VARIANT_COLUMNS} FROM catalogue_variant WHERE company_id = $1 AND id = $2 FOR UPDATE`,
    [companyId, variantId],
  );
  if (rows.length !== 1) throw notFound('variant', variantId);
  return single(rows);
}

// ── Structure of one product, for the variant algebra ────────────────────────────────────────────────

interface Structure {
  axes: AxisDbRow[]; // by position
  values: Map<string, ValueDbRow>;
  valuesByAxis: Map<string, ValueDbRow[]>; // in order: active first by sort_order, then archived
  variants: VariantDbRow[];
}

async function loadStructure(tx: Db, companyId: string, productId: string): Promise<Structure> {
  const axes = await tx.query<AxisDbRow>(
    `SELECT id, product_id, name, axis_position FROM catalogue_option_axis
      WHERE company_id = $1 AND product_id = $2 ORDER BY axis_position`,
    [companyId, productId],
  );
  const valueRows = await tx.query<ValueDbRow>(
    `SELECT v.id, v.axis_id, v.name, v.sort_order, v.archived_at, v.short_label, v.is_default
       FROM catalogue_axis_value v
       JOIN catalogue_option_axis a ON a.company_id = v.company_id AND a.id = v.axis_id
      WHERE v.company_id = $1 AND a.product_id = $2
      ORDER BY (v.archived_at IS NOT NULL), v.sort_order, v.id`,
    [companyId, productId],
  );
  const variants = await tx.query<VariantDbRow>(
    `SELECT ${VARIANT_COLUMNS} FROM catalogue_variant
      WHERE company_id = $1 AND product_id = $2 ORDER BY sort_order, id`,
    [companyId, productId],
  );
  const values = new Map(valueRows.map((v) => [v.id, v]));
  const valuesByAxis = new Map<string, ValueDbRow[]>(axes.map((a) => [a.id, []]));
  for (const v of valueRows) valuesByAxis.get(v.axis_id)?.push(v);
  return { axes, values, valuesByAxis, variants };
}

function valueIdsOf(v: VariantDbRow): string[] {
  return [v.axis_value_1_id, v.axis_value_2_id, v.axis_value_3_id].filter((id): id is string => id !== null);
}

/** Current = filled-axis count equals the product's axis count; all values active (`treatActive` counts as active). */
function isRestorable(s: Structure, v: VariantDbRow, treatActive?: string): boolean {
  const ids = valueIdsOf(v);
  return ids.length === s.axes.length && ids.every((id) => id === treatActive || s.values.get(id)?.archived_at === null);
}

/**
 * DC-4, for a parent restore. `candidates` are the parent's archived CURRENT variants; `eligible` is
 * the subset whose other parents are all active. Only candidates with `archived_at >=` the parent's
 * (still set) `archived_at` are touched — i.e. those archived with or after the parent, never one the
 * owner archived on its own before it:
 *   * eligible   → un-archived;
 *   * blocked by another still-archived parent → RE-STAMPED `GREATEST(clock_timestamp(), the
 *     blocking values' latest archived_at)`. Without this, a variant archived by parent X before
 *     parent Y was archived would keep X's earlier stamp, and Y's later restore
 *     (`>= Y.archived_at`) would never bring it back.
 * Run BEFORE the parent itself is restored; compared in SQL so microseconds survive.
 */
async function restoreVariantsSinceProduct(
  tx: Db,
  companyId: string,
  productId: string,
  candidates: readonly string[],
  eligible: readonly string[],
): Promise<void> {
  if (candidates.length === 0) return;
  await tx.query(
    `UPDATE catalogue_variant AS v
        SET archived_at = CASE WHEN v.id = ANY($3::uuid[]) THEN NULL
                               ELSE GREATEST(clock_timestamp(),
                    (SELECT max(b.archived_at) FROM catalogue_axis_value b
                      WHERE b.company_id = $1 AND b.archived_at IS NOT NULL
                        AND b.id IN (v.axis_value_1_id, v.axis_value_2_id, v.axis_value_3_id))) END
      WHERE v.company_id = $1 AND v.id = ANY($2::uuid[]) AND v.archived_at IS NOT NULL
        AND v.archived_at >= (SELECT p.archived_at FROM catalogue_product p WHERE p.company_id = $1 AND p.id = $4)`,
    [companyId, [...candidates], [...eligible], productId],
  );
}

async function restoreVariantsSinceValue(
  tx: Db,
  companyId: string,
  valueId: string,
  candidates: readonly string[],
  eligible: readonly string[],
): Promise<void> {
  if (candidates.length === 0) return;
  await tx.query(
    `UPDATE catalogue_variant AS v
        SET archived_at = CASE WHEN v.id = ANY($3::uuid[]) THEN NULL
                               ELSE GREATEST(clock_timestamp(),
                    (SELECT max(b.archived_at) FROM catalogue_axis_value b
                      WHERE b.company_id = $1 AND b.archived_at IS NOT NULL AND b.id <> $4
                        AND b.id IN (v.axis_value_1_id, v.axis_value_2_id, v.axis_value_3_id))) END
      WHERE v.company_id = $1 AND v.id = ANY($2::uuid[]) AND v.archived_at IS NOT NULL
        AND v.archived_at >= (SELECT a.archived_at FROM catalogue_axis_value a WHERE a.company_id = $1 AND a.id = $4)`,
    [companyId, [...candidates], [...eligible], valueId],
  );
}

/** Locks every variant of the product `ORDER BY id FOR UPDATE` (lock order step 4). */
async function lockVariantsOf(tx: Db, companyId: string, productId: string): Promise<VariantDbRow[]> {
  return tx.query<VariantDbRow>(
    `SELECT ${VARIANT_COLUMNS} FROM catalogue_variant
      WHERE company_id = $1 AND product_id = $2 ORDER BY id FOR UPDATE`,
    [companyId, productId],
  );
}

/** Thrown inside a transaction when the product moved category between the unlocked read and the lock. */
class ProductMoved extends Error {}

/**
 * Lock order steps 2 then 3 for a product: read its category unlocked, lock that category (plus
 * `alsoCategoryId`, if given) in id order, lock the product, and re-check the category. Retried once
 * as a whole transaction on a concurrent move; a second move is a developer error.
 */
async function inCategoryThenProduct<T>(
  db: Db,
  companyId: string,
  productId: string,
  alsoCategoryId: string | undefined,
  fn: (tx: Db, product: ProductDbRow) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.transaction(async (tx) => {
        if (!isUuid(companyId) || !isUuid(productId)) throw notFound('product', productId);
        const peek = await tx.query<{ category_id: string }>(
          'SELECT category_id FROM catalogue_product WHERE company_id = $1 AND id = $2',
          [companyId, productId],
        );
        if (peek.length !== 1) throw notFound('product', productId);
        const current = single(peek).category_id;
        const toLock = new Set([current]);
        if (alsoCategoryId !== undefined) {
          if (!isUuid(alsoCategoryId)) throw notFound('category', alsoCategoryId);
          toLock.add(alsoCategoryId.toLowerCase());
        }
        for (const categoryId of [...toLock].sort()) await lockCategory(tx, companyId, categoryId);
        const product = await lockProduct(tx, companyId, productId);
        if (product.category_id !== current) throw new ProductMoved();
        return fn(tx, product);
      });
    } catch (error) {
      if (!(error instanceof ProductMoved)) throw error;
      if (attempt >= 2) throw new Error(`product ${productId} moved category concurrently twice; retry the call`);
    }
  }
}

/**
 * R1: stamps a parent's `archived_at` from the CLOCK (`clock_timestamp()`, not the transaction-start
 * `now()`) and strictly above every child's existing stamp, so an owner's own variant archive is
 * always BELOW the parent's stamp — even when both run in one transaction, when the parent's
 * transaction started before the owner's committed, or on PGlite's millisecond clock. The children
 * are then cascaded with this exact value from SQL. `RETURNING` proves the row was stamped.
 */
async function stampParent(tx: Db, sql: string, params: unknown[]): Promise<void> {
  const rows = await tx.query<{ archived_at: Date | null }>(sql, params);
  if (rows.length !== 1 || rows[0]?.archived_at === null) throw new Error('stampParent: expected one stamped row');
}

/** How a new variant starts: active, archived now, or archived with another variant's `archived_at`. */
type NewVariantState =
  | { readonly mode: 'active' }
  | { readonly mode: 'now' }
  | { readonly mode: 'inherit'; readonly from: string };

async function insertVariant(
  tx: Db,
  companyId: string,
  productId: string,
  valueIds: readonly string[],
  vatCode: VatClassCode | null,
  price: MinorUnits,
  state: NewVariantState,
): Promise<{ id: string; artId: string }> {
  const id = randomUUID();
  const artId = newArtId('V');
  await tx.query(
    `INSERT INTO catalogue_variant
       (id, company_id, product_id, art_id, axis_value_1_id, axis_value_2_id, axis_value_3_id, vat_code, sort_order, archived_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0,
             CASE $9::text
               WHEN 'now' THEN GREATEST(
                 clock_timestamp(),
                 (SELECT p.archived_at FROM catalogue_product p WHERE p.company_id = $2 AND p.id = $3),
                 (SELECT max(a.archived_at) FROM catalogue_axis_value a
                   WHERE a.company_id = $2 AND a.id IN ($5::uuid, $6::uuid, $7::uuid)))
               WHEN 'inherit' THEN (SELECT s.archived_at FROM catalogue_variant s WHERE s.company_id = $2 AND s.id = $10::uuid)
             END)`,
    [
      id, companyId, productId, artId, valueIds[0] ?? null, valueIds[1] ?? null, valueIds[2] ?? null, vatCode,
      state.mode, state.mode === 'inherit' ? state.from : null,
    ],
  );
  await appendPrice(tx, companyId, id, price);
  return { id, artId };
}

async function appendPrice(tx: Db, companyId: string, variantId: string, price: MinorUnits): Promise<void> {
  await tx.query(
    'INSERT INTO catalogue_variant_price (company_id, variant_id, amount_incl_minor) VALUES ($1, $2, $3)',
    [companyId, variantId, price],
  );
}

async function latestPrices(tx: Db, companyId: string, variantIds: readonly string[]): Promise<Map<string, MinorUnits>> {
  if (variantIds.length === 0) return new Map();
  const rows = await tx.query<{ variant_id: string; amount_incl_minor: bigint }>(
    `SELECT DISTINCT ON (variant_id) variant_id, amount_incl_minor
       FROM catalogue_variant_price
      WHERE company_id = $1 AND variant_id = ANY($2::uuid[])
      ORDER BY variant_id, seq DESC`,
    [companyId, [...variantIds]],
  );
  return new Map(rows.map((r) => [r.variant_id, r.amount_incl_minor]));
}

async function setVariantsArchived(tx: Db, companyId: string, ids: readonly string[], archived: boolean): Promise<void> {
  if (ids.length === 0) return;
  if (archived) {
    await tx.query(
      `UPDATE catalogue_variant SET archived_at = now()
        WHERE company_id = $1 AND id = ANY($2::uuid[]) AND archived_at IS NULL`,
      [companyId, [...ids]],
    );
  } else {
    await tx.query(
      `UPDATE catalogue_variant SET archived_at = NULL
        WHERE company_id = $1 AND id = ANY($2::uuid[]) AND archived_at IS NOT NULL`,
      [companyId, [...ids]],
    );
  }
}

/**
 * Rewrites the product's variant `sort_order` dense `0..n-1`: active variants first, in the order of
 * their axis values (position 1, then 2, then 3), then archived ones. Ties broken by id.
 */
async function resequenceVariants(tx: Db, companyId: string, productId: string): Promise<void> {
  await tx.query(
    `UPDATE catalogue_variant AS t SET sort_order = r.pos
       FROM (SELECT v.id,
                    (row_number() OVER (ORDER BY (v.archived_at IS NOT NULL),
                                                 a1.sort_order NULLS FIRST,
                                                 a2.sort_order NULLS FIRST,
                                                 a3.sort_order NULLS FIRST,
                                                 v.id) - 1)::integer AS pos
               FROM catalogue_variant v
               LEFT JOIN catalogue_axis_value a1 ON a1.company_id = v.company_id AND a1.id = v.axis_value_1_id
               LEFT JOIN catalogue_axis_value a2 ON a2.company_id = v.company_id AND a2.id = v.axis_value_2_id
               LEFT JOIN catalogue_axis_value a3 ON a3.company_id = v.company_id AND a3.id = v.axis_value_3_id
              WHERE v.company_id = $1 AND v.product_id = $2) AS r
      WHERE t.company_id = $1 AND t.id = r.id AND t.sort_order <> r.pos`,
    [companyId, productId],
  );
}

/** Rewrites the active products of one category dense `0..n-1`, keeping their relative order. */
async function resequenceProducts(tx: Db, companyId: string, categoryId: string): Promise<void> {
  await tx.query(
    `UPDATE catalogue_product AS t SET sort_order = r.pos
       FROM (SELECT id, (row_number() OVER (ORDER BY sort_order, id) - 1)::integer AS pos
               FROM catalogue_product
              WHERE company_id = $1 AND category_id = $2 AND archived_at IS NULL) AS r
      WHERE t.company_id = $1 AND t.id = r.id AND t.sort_order <> r.pos`,
    [companyId, categoryId],
  );
}

/** Rewrites the active values of one axis dense `0..n-1`, keeping their relative order. */
async function resequenceValues(tx: Db, companyId: string, axisId: string): Promise<void> {
  await tx.query(
    `UPDATE catalogue_axis_value AS t SET sort_order = r.pos
       FROM (SELECT id, (row_number() OVER (ORDER BY sort_order, id) - 1)::integer AS pos
               FROM catalogue_axis_value
              WHERE company_id = $1 AND axis_id = $2 AND archived_at IS NULL) AS r
      WHERE t.company_id = $1 AND t.id = r.id AND t.sort_order <> r.pos`,
    [companyId, axisId],
  );
}

async function nextProductSort(tx: Db, companyId: string, categoryId: string): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `SELECT COALESCE(MAX(sort_order) + 1, 0)::integer AS n FROM catalogue_product
      WHERE company_id = $1 AND category_id = $2 AND archived_at IS NULL`,
    [companyId, categoryId],
  );
  return row?.n ?? 0;
}

async function nextValueSort(tx: Db, companyId: string, axisId: string): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `SELECT COALESCE(MAX(sort_order) + 1, 0)::integer AS n FROM catalogue_axis_value
      WHERE company_id = $1 AND axis_id = $2 AND archived_at IS NULL`,
    [companyId, axisId],
  );
  return row?.n ?? 0;
}

// ── Products ─────────────────────────────────────────────────────────────────────────────────────────

export async function createProduct(
  db: Db,
  companyId: string,
  input: { categoryId: string; name: string; priceInclMinor: MinorUnits; vatCode?: VatClassCode },
): Promise<{ productId: string; variantId: string; artId: string }> {
  const name = normaliseName(input.name, PRODUCT_NAME_MAX);
  const price = assertPrice(input.priceInclMinor);
  const vatCode = input.vatCode === undefined ? DEFAULT_VAT_CODE : assertVatCode(input.vatCode);
  return db.transaction(async (tx) => {
    const category = await lockCategory(tx, companyId, input.categoryId);
    if (category.archived_at !== null) throw parentArchived('category');
    const productId = randomUUID();
    await tx.query(
      `INSERT INTO catalogue_product (id, company_id, category_id, name, vat_code, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [productId, companyId, category.id, name, vatCode, await nextProductSort(tx, companyId, category.id)],
    );
    const variant = await insertVariant(tx, companyId, productId, [], null, price, { mode: 'active' });
    return { productId, variantId: variant.id, artId: variant.artId };
  });
}

export async function updateProduct(
  db: Db,
  companyId: string,
  productId: string,
  patch: { name?: string; categoryId?: string; vatCode?: VatClassCode },
): Promise<void> {
  const name = patch.name === undefined ? undefined : normaliseName(patch.name, PRODUCT_NAME_MAX);
  const vatCode = patch.vatCode === undefined ? undefined : assertVatCode(patch.vatCode);
  const apply = async (tx: Db, product: ProductDbRow): Promise<void> => {
    const target = patch.categoryId?.toLowerCase();
    if (target !== undefined && target !== product.category_id) {
      // Both categories are already locked, in id order, by inCategoryThenProduct; this re-reads it.
      const row = await lockCategory(tx, companyId, target);
      if (row.archived_at !== null) throw parentArchived('category');
      await tx.query(
        `UPDATE catalogue_product SET category_id = $3, sort_order = $4 WHERE company_id = $1 AND id = $2`,
        [companyId, productId, row.id, await nextProductSort(tx, companyId, row.id)],
      );
      await resequenceProducts(tx, companyId, product.category_id);
    }
    if (name !== undefined) {
      await tx.query('UPDATE catalogue_product SET name = $3 WHERE company_id = $1 AND id = $2', [companyId, productId, name]);
    }
    if (vatCode !== undefined) {
      await tx.query('UPDATE catalogue_product SET vat_code = $3 WHERE company_id = $1 AND id = $2', [companyId, productId, vatCode]);
    }
  };
  if (patch.categoryId === undefined) {
    // No category involved: lock step 3 only.
    await db.transaction(async (tx) => apply(tx, await lockProduct(tx, companyId, productId)));
  } else {
    await inCategoryThenProduct(db, companyId, productId, patch.categoryId, apply);
  }
}

export async function reorderProducts(
  db: Db,
  companyId: string,
  categoryId: string,
  orderedIds: readonly string[],
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCategory(tx, companyId, categoryId);
    const active = await tx.query<{ id: string }>(
      `SELECT id FROM catalogue_product
        WHERE company_id = $1 AND category_id = $2 AND archived_at IS NULL
        ORDER BY id FOR UPDATE`,
      [companyId, categoryId],
    );
    assertSameSet(active.map((r) => r.id), orderedIds);
    await tx.query(
      `UPDATE catalogue_product AS p SET sort_order = (o.ord - 1)::integer
         FROM unnest($3::uuid[]) WITH ORDINALITY AS o(id, ord)
        WHERE p.company_id = $1 AND p.category_id = $2 AND p.id = o.id`,
      [companyId, categoryId, [...orderedIds]],
    );
  });
}

export async function archiveProduct(db: Db, companyId: string, productId: string): Promise<void> {
  await inCategoryThenProduct(db, companyId, productId, undefined, async (tx, product) => {
    if (product.archived_at !== null) return;
    await stampParent(
      tx,
      `UPDATE catalogue_product
          SET archived_at = GREATEST(clock_timestamp(),
                (SELECT max(v.archived_at) FROM catalogue_variant v WHERE v.company_id = $1 AND v.product_id = $2)
                  + interval '1 millisecond')
        WHERE company_id = $1 AND id = $2
        RETURNING archived_at`,
      [companyId, productId],
    );
    await resequenceProducts(tx, companyId, product.category_id);
    // Cascade the parent's exact stamp, read in SQL (never through a JS Date).
    await tx.query(
      `UPDATE catalogue_variant
          SET archived_at = (SELECT p.archived_at FROM catalogue_product p WHERE p.company_id = $1 AND p.id = $2)
        WHERE company_id = $1 AND product_id = $2 AND archived_at IS NULL`,
      [companyId, productId],
    );
  });
}

export async function restoreProduct(db: Db, companyId: string, productId: string): Promise<void> {
  await inCategoryThenProduct(db, companyId, productId, undefined, async (tx, product) => {
    if (product.archived_at === null) return;
    // Variants first, while the product's archived_at is still set (DC-4).
    const s = await loadStructure(tx, companyId, productId);
    const candidates = s.variants.filter((v) => v.archived_at !== null && valueIdsOf(v).length === s.axes.length);
    await restoreVariantsSinceProduct(
      tx, companyId, productId,
      candidates.map((v) => v.id),
      candidates.filter((v) => isRestorable(s, v)).map((v) => v.id),
    );
    await tx.query(
      'UPDATE catalogue_product SET archived_at = NULL, sort_order = $3 WHERE company_id = $1 AND id = $2',
      [companyId, productId, await nextProductSort(tx, companyId, product.category_id)],
    );
    await resequenceVariants(tx, companyId, productId);
  });
}

export async function getProduct(db: Db, companyId: string, productId: string): Promise<ProductDetail> {
  if (!isUuid(companyId) || !isUuid(productId)) throw notFound('product', productId);
  const rows = await db.query<ProductDbRow>(
    `SELECT ${PRODUCT_COLUMNS} FROM catalogue_product WHERE company_id = $1 AND id = $2`,
    [companyId, productId],
  );
  if (rows.length !== 1) throw notFound('product', productId);
  const [detail] = await loadDetails(db, companyId, rows);
  if (detail === undefined) throw notFound('product', productId);
  return detail;
}

export async function listProducts(
  db: Db,
  companyId: string,
  opts: { categoryId?: string; includeArchived?: boolean } = {},
): Promise<ProductDetail[]> {
  const includeArchived = opts.includeArchived === true;
  if (opts.categoryId !== undefined) {
    if (!isUuid(companyId) || !isUuid(opts.categoryId)) throw notFound('category', opts.categoryId);
    const found = await db.query<{ id: string }>(
      'SELECT id FROM catalogue_category WHERE company_id = $1 AND id = $2',
      [companyId, opts.categoryId],
    );
    if (found.length !== 1) throw notFound('category', opts.categoryId);
  }
  if (!isUuid(companyId)) return [];
  const rows = await db.query<ProductDbRow>(
    `SELECT p.id, p.category_id, p.name, p.vat_code, p.sort_order, p.archived_at, p.short_label, p.available
       FROM catalogue_product p
       JOIN catalogue_category c ON c.company_id = p.company_id AND c.id = p.category_id
      WHERE p.company_id = $1
        AND ($2::uuid IS NULL OR p.category_id = $2::uuid)
        AND ($3::boolean OR p.archived_at IS NULL)
      ORDER BY (c.archived_at IS NOT NULL), c.sort_order, c.id, (p.archived_at IS NOT NULL), p.sort_order, p.id`,
    [companyId, opts.categoryId ?? null, includeArchived],
  );
  return loadDetails(db, companyId, rows);
}

async function loadDetails(db: Db, companyId: string, products: readonly ProductDbRow[]): Promise<ProductDetail[]> {
  if (products.length === 0) return [];
  const ids = products.map((p) => p.id);
  const axes = await db.query<AxisDbRow>(
    `SELECT id, product_id, name, axis_position FROM catalogue_option_axis
      WHERE company_id = $1 AND product_id = ANY($2::uuid[]) ORDER BY axis_position`,
    [companyId, ids],
  );
  const values = await db.query<ValueDbRow>(
    `SELECT ${VALUE_COLUMNS} FROM catalogue_axis_value
      WHERE company_id = $1 AND axis_id = ANY($2::uuid[])
      ORDER BY (archived_at IS NOT NULL), sort_order, id`,
    [companyId, axes.map((a) => a.id)],
  );
  const variants = await db.query<VariantDbRow>(
    `SELECT ${VARIANT_COLUMNS} FROM catalogue_variant
      WHERE company_id = $1 AND product_id = ANY($2::uuid[]) ORDER BY sort_order, id`,
    [companyId, ids],
  );
  const prices = await latestPrices(db, companyId, variants.map((v) => v.id));

  return products.map((p) => ({
    id: p.id,
    categoryId: p.category_id,
    name: p.name,
    vatCode: p.vat_code,
    archivedAt: p.archived_at,
    shortLabel: p.short_label,
    available: p.available,
    axes: axes
      .filter((a) => a.product_id === p.id)
      .map((a) => toAxisRow(a, values.filter((v) => v.axis_id === a.id))),
    variants: variants
      .filter((v) => v.product_id === p.id)
      .map((v) => ({
        id: v.id,
        artId: v.art_id,
        sku: v.sku,
        axisValueIds: valueIdsOf(v),
        vatCodeOverride: v.vat_code,
        priceInclMinor: prices.get(v.id) ?? missingPrice(v.id),
        archivedAt: v.archived_at,
      })),
  }));
}

function missingPrice(variantId: string): never {
  throw new Error(`variant ${variantId} has no price row; every variant is created with one`);
}

function toAxisRow(axis: AxisDbRow, values: readonly ValueDbRow[]): AxisRow {
  return {
    id: axis.id,
    name: axis.name,
    position: axis.axis_position as 1 | 2 | 3,
    values: values.map((v) => ({
      id: v.id,
      name: v.name,
      archivedAt: v.archived_at,
      shortLabel: v.short_label,
      isDefault: v.is_default,
    })),
  };
}

// ── Axes and values ──────────────────────────────────────────────────────────────────────────────────

export async function addAxis(
  db: Db,
  companyId: string,
  productId: string,
  input: { name: string; values: readonly string[] },
): Promise<AxisRow> {
  const axisName = normaliseName(input.name, AXIS_NAME_MAX);
  if (!Array.isArray(input.values) || input.values.length === 0) {
    throw new CatalogueError('AXIS_VALUES_REQUIRED', 'Angiv mindst én værdi, fx Lille, Mellem, Stor.', 'addAxis: no values');
  }
  const valueNames = input.values.map((v) => normaliseName(v, AXIS_NAME_MAX));
  const seenNames = new Set<string>();
  for (const valueName of valueNames) {
    if (seenNames.has(nameKey(valueName))) throw duplicateValueName(valueName);
    seenNames.add(nameKey(valueName));
  }
  return db.transaction(async (tx) => {
    const product = await lockProduct(tx, companyId, productId);
    // F1: lock the variants BEFORE reading their prices and VAT, so a concurrent setVariantPrice /
    // setVariantVatOverride either commits first (and is copied) or waits and lands after the axis.
    const locked = await lockVariantsOf(tx, companyId, productId);
    const s = await loadStructure(tx, companyId, productId);
    const n = s.axes.length;
    if (n >= MAX_AXES) {
      throw new CatalogueError('AXIS_LIMIT', 'En vare kan højst have 3 egenskaber (fx størrelse, farve, type).', `product already has ${n} axes`);
    }
    const axisId = randomUUID();
    await tx.query(
      `INSERT INTO catalogue_option_axis (id, company_id, product_id, name, axis_position) VALUES ($1, $2, $3, $4, $5)`,
      [axisId, companyId, productId, axisName, n + 1],
    );
    const newValueIds: string[] = [];
    for (const [i, valueName] of valueNames.entries()) {
      const id = randomUUID();
      await tx.query(
        `INSERT INTO catalogue_axis_value (id, company_id, axis_id, name, sort_order) VALUES ($1, $2, $3, $4, $5)`,
        [id, companyId, axisId, valueName, i],
      );
      newValueIds.push(id);
    }

    // Every current combination (active AND archived) × every new value, at its latest price.
    // Source of price AND vat_code: the locked rows, with prices read after the lock.
    const extended = locked.filter((v) => valueIdsOf(v).length === n);
    const prices = await latestPrices(tx, companyId, extended.map((v) => v.id));
    for (const v of extended) {
      const base = valueIdsOf(v);
      // Extending an archived variant inherits its archived_at (keeps DC-4's provenance); otherwise an
      // archived product or value archives the new variant now.
      const state: NewVariantState =
        v.archived_at !== null
          ? { mode: 'inherit', from: v.id }
          : product.archived_at !== null || base.some((id) => s.values.get(id)?.archived_at !== null)
            ? { mode: 'now' }
            : { mode: 'active' };
      for (const valueId of newValueIds) {
        await insertVariant(tx, companyId, productId, [...base, valueId], v.vat_code, prices.get(v.id) ?? missingPrice(v.id), state);
      }
    }
    // The extended variants are now superseded.
    await setVariantsArchived(tx, companyId, extended.filter((v) => v.archived_at === null).map((v) => v.id), true);
    await resequenceVariants(tx, companyId, productId);

    const values = await tx.query<ValueDbRow>(
      `SELECT ${VALUE_COLUMNS} FROM catalogue_axis_value
        WHERE company_id = $1 AND axis_id = $2 ORDER BY sort_order, id`,
      [companyId, axisId],
    );
    return toAxisRow({ id: axisId, product_id: productId, name: axisName, axis_position: n + 1 }, values);
  });
}

export async function renameAxis(db: Db, companyId: string, axisId: string, name: string): Promise<void> {
  const clean = normaliseName(name, AXIS_NAME_MAX);
  await db.transaction(async (tx) => {
    await lockAxis(tx, companyId, axisId);
    await tx.query('UPDATE catalogue_option_axis SET name = $3 WHERE company_id = $1 AND id = $2', [companyId, axisId, clean]);
  });
}

export async function addAxisValue(
  db: Db,
  companyId: string,
  axisId: string,
  input: { name: string; priceInclMinor: MinorUnits },
): Promise<{ valueId: string; variantIds: string[] }> {
  const name = normaliseName(input.name, AXIS_NAME_MAX);
  const price = assertPrice(input.priceInclMinor);
  return db.transaction(async (tx) => {
    const { product, axis } = await lockAxis(tx, companyId, axisId);
    await assertUniqueValueName(tx, companyId, axis.id, name);
    const s = await loadStructure(tx, companyId, product.id);
    const valueId = randomUUID();
    await tx.query(
      `INSERT INTO catalogue_axis_value (id, company_id, axis_id, name, sort_order) VALUES ($1, $2, $3, $4, $5)`,
      [valueId, companyId, axisId, name, await nextValueSort(tx, companyId, axisId)],
    );

    // Cross with ALL values (active and archived) of every other axis, in position order.
    let combos: string[][] = [[]];
    for (const a of s.axes) {
      const choices = a.id === axis.id ? [valueId] : (s.valuesByAxis.get(a.id) ?? []).map((v) => v.id);
      combos = combos.flatMap((prefix) => choices.map((c) => [...prefix, c]));
    }
    const variantIds: string[] = [];
    for (const combo of combos) {
      const archived = product.archived_at !== null || combo.some((id) => id !== valueId && s.values.get(id)?.archived_at !== null);
      variantIds.push((await insertVariant(tx, companyId, product.id, combo, null, price, archived ? { mode: 'now' } : { mode: 'active' })).id);
    }
    await resequenceVariants(tx, companyId, product.id);
    return { valueId, variantIds };
  });
}

export async function renameAxisValue(db: Db, companyId: string, valueId: string, name: string): Promise<void> {
  const clean = normaliseName(name, AXIS_NAME_MAX);
  await db.transaction(async (tx) => {
    const { axis } = await lockValue(tx, companyId, valueId);
    await assertUniqueValueName(tx, companyId, axis.id, clean, valueId);
    await tx.query('UPDATE catalogue_axis_value SET name = $3 WHERE company_id = $1 AND id = $2', [companyId, valueId, clean]);
  });
}

export async function reorderAxisValues(
  db: Db,
  companyId: string,
  axisId: string,
  orderedIds: readonly string[],
): Promise<void> {
  await db.transaction(async (tx) => {
    const { product } = await lockAxis(tx, companyId, axisId);
    const active = await tx.query<{ id: string }>(
      `SELECT id FROM catalogue_axis_value
        WHERE company_id = $1 AND axis_id = $2 AND archived_at IS NULL ORDER BY id FOR UPDATE`,
      [companyId, axisId],
    );
    assertSameSet(active.map((r) => r.id), orderedIds);
    await tx.query(
      `UPDATE catalogue_axis_value AS v SET sort_order = (o.ord - 1)::integer
         FROM unnest($3::uuid[]) WITH ORDINALITY AS o(id, ord)
        WHERE v.company_id = $1 AND v.axis_id = $2 AND v.id = o.id`,
      [companyId, axisId, [...orderedIds]],
    );
    await resequenceVariants(tx, companyId, product.id);
  });
}

export async function archiveAxisValue(db: Db, companyId: string, valueId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { product, axis, value } = await lockValue(tx, companyId, valueId);
    if (value.archived_at === null) {
      await stampParent(
        tx,
        `UPDATE catalogue_axis_value
            SET is_default = false,
                archived_at = GREATEST(clock_timestamp(),
                  (SELECT max(v.archived_at) FROM catalogue_variant v
                    WHERE v.company_id = $1 AND $2 IN (v.axis_value_1_id, v.axis_value_2_id, v.axis_value_3_id))
                    + interval '1 millisecond')
          WHERE company_id = $1 AND id = $2
          RETURNING archived_at`,
        [companyId, valueId],
      );
      await resequenceValues(tx, companyId, axis.id);
    }
    // Cascade the value's exact stamp, read in SQL (never through a JS Date).
    await tx.query(
      `UPDATE catalogue_variant
          SET archived_at = (SELECT a.archived_at FROM catalogue_axis_value a WHERE a.company_id = $1 AND a.id = $2)
        WHERE company_id = $1 AND archived_at IS NULL
          AND $2 IN (axis_value_1_id, axis_value_2_id, axis_value_3_id)`,
      [companyId, valueId],
    );
    await resequenceVariants(tx, companyId, product.id);
  });
}

export async function restoreAxisValue(db: Db, companyId: string, valueId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { product, axis, value } = await lockValue(tx, companyId, valueId);
    if (value.archived_at === null) return;
    if (product.archived_at !== null) throw parentArchived('product');
    // Variants first, while the value's archived_at is still set (DC-4).
    const s = await loadStructure(tx, companyId, product.id);
    const candidates = s.variants.filter(
      (v) => v.archived_at !== null && valueIdsOf(v).includes(valueId) && valueIdsOf(v).length === s.axes.length,
    );
    await restoreVariantsSinceValue(
      tx, companyId, valueId,
      candidates.map((v) => v.id),
      candidates.filter((v) => isRestorable(s, v, valueId)).map((v) => v.id),
    );
    await tx.query(
      'UPDATE catalogue_axis_value SET archived_at = NULL, sort_order = $3 WHERE company_id = $1 AND id = $2',
      [companyId, valueId, await nextValueSort(tx, companyId, axis.id)],
    );
    await resequenceVariants(tx, companyId, product.id);
  });
}

// ── Variants ─────────────────────────────────────────────────────────────────────────────────────────

export async function archiveVariant(db: Db, companyId: string, variantId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { product, variant } = await lockVariantViaProduct(tx, companyId, variantId);
    if (variant.archived_at !== null) return;
    await setVariantsArchived(tx, companyId, [variant.id], true);
    await resequenceVariants(tx, companyId, product.id);
  });
}

export async function restoreVariant(db: Db, companyId: string, variantId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { product, variant } = await lockVariantViaProduct(tx, companyId, variantId);
    if (variant.archived_at === null) return;
    const s = await loadStructure(tx, companyId, product.id);
    if (valueIdsOf(variant).length !== s.axes.length) {
      throw new CatalogueError(
        'VARIANT_SUPERSEDED',
        'Varianten er erstattet af nyere varianter, da der blev tilføjet en egenskab, og kan ikke gendannes.',
        `variant has ${valueIdsOf(variant).length} axis values, product has ${s.axes.length} axes`,
      );
    }
    if (!isRestorable(s, variant)) throw parentArchived('value');
    if (product.archived_at !== null) throw parentArchived('product');
    await setVariantsArchived(tx, companyId, [variant.id], false);
    await resequenceVariants(tx, companyId, product.id);
  });
}

export async function setVariantPrice(
  db: Db,
  companyId: string,
  variantId: string,
  priceInclMinor: MinorUnits,
): Promise<{ changed: boolean }> {
  const price = assertPrice(priceInclMinor);
  return db.transaction(async (tx) => {
    // FOR UPDATE on the owning variant row first, so `seq` order equals commit order (PLAN §2.4).
    const variant = await lockVariant(tx, companyId, variantId);
    const current = (await latestPrices(tx, companyId, [variant.id])).get(variant.id);
    if (current === price) return { changed: false };
    await appendPrice(tx, companyId, variant.id, price);
    return { changed: true };
  });
}

export async function setVariantVatOverride(
  db: Db,
  companyId: string,
  variantId: string,
  vatCode: VatClassCode | null,
): Promise<void> {
  const code = vatCode === null ? null : assertVatCode(vatCode);
  await db.transaction(async (tx) => {
    const variant = await lockVariant(tx, companyId, variantId);
    await tx.query('UPDATE catalogue_variant SET vat_code = $3 WHERE company_id = $1 AND id = $2', [companyId, variant.id, code]);
  });
}

/**
 * Locks what a save of several variants of one product touches, in lock order: every category of the
 * company by id (archived ones too, so the set is never empty), the product, then all its variants by
 * id. A transaction that calls the per-variant setters below more than once calls this first; then
 * the order it visits the variants in cannot deadlock. It also serialises every SKU write.
 */
export async function lockProductForSave(tx: Db, companyId: string, productId: string): Promise<void> {
  if (!isUuid(companyId) || !isUuid(productId)) throw notFound('product', productId);
  await tx.query('SELECT id FROM catalogue_category WHERE company_id = $1 ORDER BY id FOR UPDATE', [companyId]);
  await lockProduct(tx, companyId, productId);
  await lockVariantsOf(tx, companyId, productId);
}

/**
 * Sets (or, with `null` or an empty text, clears) the variant's SKU. Unique in the company:
 * `SKU_TAKEN` when another ACTIVE variant has it. An ARCHIVED variant loses it to this one, because
 * the owner's page has no field for an archived variant, and adding an axis archives every variant
 * that had one. If that variant is restored later it comes back without an SKU.
 */
export async function setVariantSku(db: Db, companyId: string, variantId: string, sku: string | null): Promise<void> {
  const clean = sku === null ? null : normaliseSku(sku);
  await db.transaction(async (tx) => {
    if (!isUuid(companyId) || !isUuid(variantId)) throw notFound('variant', variantId);
    const [own] = await tx.query<{ product_id: string }>(
      'SELECT product_id FROM catalogue_variant WHERE company_id = $1 AND id = $2',
      [companyId, variantId],
    );
    if (own === undefined) throw notFound('variant', variantId);
    await lockProductForSave(tx, companyId, own.product_id);
    const variant = await lockVariant(tx, companyId, variantId);
    if (variant.sku === clean) return;
    if (clean !== null) await releaseSku(tx, companyId, clean);
    await tx.query('UPDATE catalogue_variant SET sku = $3 WHERE company_id = $1 AND id = $2', [companyId, variant.id, clean]);
  });
}

/** Takes `sku` from the archived variant that has it; refuses when an active one has it. */
async function releaseSku(tx: Db, companyId: string, sku: string): Promise<void> {
  const [found] = await tx.query<{ id: string; product_id: string }>(
    'SELECT id, product_id FROM catalogue_variant WHERE company_id = $1 AND sku = $2',
    [companyId, sku],
  );
  if (found === undefined) return;
  // Product before variants, then read again: it may have been restored since.
  const product = await lockProduct(tx, companyId, found.product_id);
  const holder = (await lockVariantsOf(tx, companyId, product.id)).find((v) => v.id === found.id);
  if (holder === undefined) throw new Error(`variant ${found.id} disappeared; variants are never deleted`);
  if (holder.archived_at === null) {
    throw new CatalogueError('SKU_TAKEN', `SKU ${sku} bruges allerede på ${product.name}.`, `sku held by variant ${holder.id}`);
  }
  await tx.query('UPDATE catalogue_variant SET sku = NULL WHERE company_id = $1 AND id = $2', [companyId, holder.id]);
}

export async function getVariantPriceHistory(db: Db, companyId: string, variantId: string): Promise<PriceHistoryRow[]> {
  if (!isUuid(companyId) || !isUuid(variantId)) throw notFound('variant', variantId);
  const found = await db.query<{ id: string }>(
    'SELECT id FROM catalogue_variant WHERE company_id = $1 AND id = $2',
    [companyId, variantId],
  );
  if (found.length !== 1) throw notFound('variant', variantId);
  const rows = await db.query<{ seq: bigint; amount_incl_minor: bigint; recorded_at: Date }>(
    `SELECT seq, amount_incl_minor, recorded_at FROM catalogue_variant_price
      WHERE company_id = $1 AND variant_id = $2 ORDER BY seq`,
    [companyId, variantId],
  );
  return rows.map((r) => ({ seq: r.seq, amountInclMinor: r.amount_incl_minor, recordedAt: r.recorded_at }));
}

// ── Presentation fields (U-C7, RECONCILE-PROTO §6.3; AC-27, AC-28, AC-31) ──────────────────────────────
//
// Application-layer rules the database does not hold: an archived value is never a default (the DB
// holds only "at most one default per axis", by a partial unique index). A short label is tile text
// only and never reaches a description (D-378). Availability writes no price history and no journal
// row (AC-31). Every setter takes the product lock first (lock order step 3), as every other
// product-structure write here does.

function assertBoolean(value: unknown, what: string): boolean {
  // Developer error, never owner-facing: the admin always sends a boolean.
  if (typeof value !== 'boolean') throw new TypeError(`${what} must be a boolean, got ${typeof value}`);
  return value;
}

function defaultNotAllowed(detail: string): CatalogueError {
  return new CatalogueError('DEFAULT_NOT_ALLOWED', 'En arkiveret værdi kan ikke være standard. Gendan den først.', detail);
}

/** Sets (or, with `null`, clears) the product's till tile label, at most 14 characters. */
export async function setProductShortLabel(
  db: Db,
  companyId: string,
  productId: string,
  shortLabel: string | null,
): Promise<void> {
  const clean = shortLabel === null ? null : normaliseName(shortLabel, SHORT_LABEL_MAX.product);
  await db.transaction(async (tx) => {
    const product = await lockProduct(tx, companyId, productId);
    if (product.short_label === clean) return;
    await tx.query('UPDATE catalogue_product SET short_label = $3 WHERE company_id = $1 AND id = $2', [companyId, product.id, clean]);
  });
}

/** Greys (false) or un-greys (true) the product on the till. It stays in the till view either way. */
export async function setProductAvailable(db: Db, companyId: string, productId: string, available: boolean): Promise<void> {
  const flag = assertBoolean(available, 'available');
  await db.transaction(async (tx) => {
    const product = await lockProduct(tx, companyId, productId);
    if (product.available === flag) return;
    await tx.query('UPDATE catalogue_product SET available = $3 WHERE company_id = $1 AND id = $2', [companyId, product.id, flag]);
  });
}

/** Sets (or, with `null`, clears) an axis value's segment label, at most 12 characters. */
export async function setAxisValueShortLabel(
  db: Db,
  companyId: string,
  valueId: string,
  shortLabel: string | null,
): Promise<void> {
  const clean = shortLabel === null ? null : normaliseName(shortLabel, SHORT_LABEL_MAX.axisValue);
  await db.transaction(async (tx) => {
    const { value } = await lockValue(tx, companyId, valueId);
    if (value.short_label === clean) return;
    await tx.query('UPDATE catalogue_axis_value SET short_label = $3 WHERE company_id = $1 AND id = $2', [companyId, value.id, clean]);
  });
}

/**
 * Flags `valueId` as its axis's default and clears any other flag on that axis, in one transaction
 * (AC-28). The default swap is FROZEN (RECONCILE-PROTO §6.3, D-381):
 *   1. lock the product (lock order step 3), then the owning AXIS row `FOR UPDATE`: that serialises
 *      concurrent swaps on the axis;
 *   2. validate: the value is active (an archived value is `DEFAULT_NOT_ALLOWED`);
 *   3. clear the old flag;
 *   4. set the new one.
 * Steps 3 and 4 are TWO statements, in that order: the partial unique index is not deferrable, so a
 * single statement could trip it mid-update on Postgres. Already the default: a no-op.
 */
export async function setDefaultAxisValue(db: Db, companyId: string, valueId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { axis, value } = await lockValue(tx, companyId, valueId);
    await tx.query('SELECT id FROM catalogue_option_axis WHERE company_id = $1 AND id = $2 FOR UPDATE', [companyId, axis.id]);
    if (value.archived_at !== null) throw defaultNotAllowed(`axis value ${value.id} is archived`);
    if (value.is_default) return;
    await tx.query(
      'UPDATE catalogue_axis_value SET is_default = false WHERE company_id = $1 AND axis_id = $2 AND is_default',
      [companyId, axis.id],
    );
    await tx.query('UPDATE catalogue_axis_value SET is_default = true WHERE company_id = $1 AND id = $2', [companyId, value.id]);
  });
}
