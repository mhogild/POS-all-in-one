/**
 * Modifier groups, options and product attachment — item 3, build unit U-C3.
 * Signatures FROZEN (PLAN §2.4). ACs 4, 5, 8 (options), 11.
 *
 *  * REUSABLE GROUPS (AC-4). A group (e.g. "Mælk") is owned by the company, not by a product; one group
 *    attaches to many products through `catalogue_product_modifier_group`, ordered per product.
 *  * RULE (AC-4). `0 <= min`; `max >= max(min, 1)` or `null` (unbounded); `min <=` the group's ACTIVE
 *    option count. The DB holds the first two by CHECK; the third is the service's (PLAN §2.1), and so
 *    is "archiving an option may not break `min`" (`ARCHIVE_BREAKS_MIN`).
 *  * ARCHIVE, NEVER REMOVE (AC-6). Groups, options and product links end with `archived_at`. Detaching
 *    a group archives its link row; attaching it again clears `archived_at` and puts it last (D-165).
 *  * OPTIONS (AC-5). A name, a VAT-inclusive delta in integer øre >= 0 and a system-assigned `'M'`
 *    article id. No VAT field: an option line is taxed with its variant's rule (D-157).
 *  * DELTA HISTORY (AC-8). Every change appends one `catalogue_option_price` row holding the NEW amount;
 *    the current delta is the highest-`seq` row; an unchanged delta appends nothing. The option row is
 *    locked `FOR UPDATE` first, so `seq` order equals commit order (PLAN §2.4). This is enforced by this
 *    module's code shape only — APPLICATION-LAYER ONLY. Nothing in the database stops a raw driver from
 *    rewriting history rows; never describe it as protected by the database.
 *  * TENANCY (AC-11). Every query is scoped by `company_id`. A missing or foreign TARGET id is
 *    `NOT_FOUND`; any bad id inside a reorder list is `REORDER_MISMATCH`, one code for missing,
 *    unknown, archived and foreign alike (D-167), so a foreign id cannot be told from an unknown one.
 *    An id that is not even uuid-shaped is answered the same way, before it reaches the DB (Postgres
 *    would otherwise raise a type error that a caller could tell apart).
 *  * PRESENTATION (U-C7, RECONCILE-PROTO §6.3; AC-27, AC-29, AC-30, AC-31). A group's `presentation`
 *    ('standard' | 'removal') is set AT CREATE ONLY: there is no setter and no UPDATE grant on the
 *    column (D-381), so it never changes and may be read without a lock. A REMOVAL group has min 0
 *    (`INVALID_RULE`) and every option delta 0 (`REMOVAL_PRICED`), archived options included, and never
 *    a default. A modifier DEFAULT is allowed only in an active standard 1/1 group (`DEFAULT_NOT_ALLOWED`)
 *    and is cleared by a rule change away from 1/1 and by archiving the option. All of these are
 *    APPLICATION-LAYER rules; the database holds only "at most one default per group" (a partial unique
 *    index) and the `presentation` CHECK.
 *  * Products are read by direct SQL on `catalogue_product` (existence, tenancy, archived state). This
 *    unit imports nothing from U-C2's `products.ts` (PLAN §3 U-C3).
 *
 * Imports only `src/core/money`, `src/db/port` and this directory (AC-17 allow-list).
 */
import { randomUUID } from 'node:crypto';

import type { MinorUnits } from '../core/money';
import type { Db } from '../db/port';
import { newArtId } from './artid';
import { CatalogueError } from './errors';
import { normaliseName } from './names';
import { SHORT_LABEL_MAX } from './presentation';
import type { GroupPresentation, ModifierRule, PriceHistoryRow } from './types';

// ── Contract types (PLAN §2.4; U-C7 fields from RECONCILE-PROTO §6.2) ─────────────────────────────

export interface OptionRow {
  id: string;
  artId: string;
  name: string;
  deltaInclMinor: MinorUnits;
  archivedAt: Date | null;
  shortLabel: string | null;
  available: boolean;
  isDefault: boolean;
}
export interface GroupDetail {
  id: string;
  name: string;
  rule: ModifierRule;
  archivedAt: Date | null;
  options: OptionRow[];
  presentation: GroupPresentation;
  defaultOptionId: string | null;
}

// ── Constants ─────────────────────────────────────────────────────────────────────────────────────

const GROUP_NAME_MAX = 80;
const OPTION_NAME_MAX = 80;

/** `integer` columns (`min_select`, `max_select`, `sort_order`) are int4. */
const INT4_MAX = 2_147_483_647;

/**
 * The largest delta the service stores: 9.999.999,99 kr, the same ceiling `parseDanishPrice` enforces
 * (7 integer digits), so nothing can be stored that the owner UI could not have typed.
 */
const DELTA_MAX = 999_999_999n;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DA = {
  companyNotFound: 'Firmaet findes ikke.',
  groupNotFound: 'Tilvalgsgruppen findes ikke.',
  optionNotFound: 'Tilvalget findes ikke.',
  productNotFound: 'Varen findes ikke.',
  linkNotFound: 'Tilvalgsgruppen er ikke tilknyttet varen.',
  invalidRule:
    'Reglen er ugyldig: "mindst" skal være 0 eller mere, og "højst" skal være mindst 1 og ikke mindre end "mindst" (eller ubegrænset).',
  invalidDelta: 'Tillægget skal være et beløb i kroner på 0 eller mere, fx 0,00 eller 5,00.',
  reorderMismatch: 'Rækkefølgen passer ikke til de aktive elementer. Genindlæs siden og prøv igen.',
  alreadyAttached: 'Tilvalgsgruppen er allerede tilknyttet varen.',
  groupArchived: 'Tilvalgsgruppen er arkiveret. Gendan den først.',
  productArchived: 'Varen er arkiveret. Gendan den først.',
  invalidPresentation: 'Ukendt gruppetype. Vælg en almindelig gruppe eller en fravalgsgruppe.',
  removalMin: 'En fravalgsgruppe (vises som "Uden …") kan ikke kræve et valg: "mindst" skal være 0.',
  removalPriced: 'Et fravalg (vises som "Uden …") kan ikke koste noget: tillægget skal være 0,00.',
  defaultNotAllowed: 'Standardvalg kan kun sættes i en aktiv gruppe, hvor kunden skal vælge præcis én.',
  defaultArchived: 'Et arkiveret tilvalg kan ikke være standard. Gendan det først.',
} as const;

function ruleExceedsDa(min: number, active: number): string {
  return `Gruppen kræver mindst ${min} valg, men har kun ${active} aktive tilvalg.`;
}

function archiveBreaksMinDa(min: number): string {
  return `Tilvalget kan ikke arkiveres: gruppen kræver mindst ${min} valg og ville have for få aktive tilvalg tilbage. Sænk "mindst" først.`;
}

// ── Validation helpers ────────────────────────────────────────────────────────────────────────────

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

function notFound(messageDa: string, what: string, id: unknown): CatalogueError {
  return new CatalogueError('NOT_FOUND', messageDa, `${what} ${JSON.stringify(id)} not found for this company`);
}

function reorderMismatch(detail: string): CatalogueError {
  return new CatalogueError('REORDER_MISMATCH', DA.reorderMismatch, detail);
}

function isRuleInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= INT4_MAX;
}

/** AC-4's shape rule: `0 <= min`, `max >= max(min, 1)` or `null`. The DB CHECK says the same. */
function validateRule(rule: unknown): ModifierRule {
  if (typeof rule !== 'object' || rule === null) {
    throw new CatalogueError('INVALID_RULE', DA.invalidRule, 'rule is not an object');
  }
  const { min, max } = rule as { min?: unknown; max?: unknown };
  if (!isRuleInt(min)) {
    throw new CatalogueError('INVALID_RULE', DA.invalidRule, `rule.min ${String(min)} is not an integer in 0..${INT4_MAX}`);
  }
  if (max !== null) {
    if (!isRuleInt(max) || max < Math.max(min, 1)) {
      throw new CatalogueError('INVALID_RULE', DA.invalidRule, `rule.max ${String(max)} is not null or an integer >= max(min, 1)`);
    }
  }
  return { min, max: max as number | null };
}

/** AC-4: `min <=` the group's active option count. */
function assertMinWithinOptions(min: number, activeOptions: number): void {
  if (min > activeOptions) {
    throw new CatalogueError(
      'RULE_EXCEEDS_OPTIONS',
      ruleExceedsDa(min, activeOptions),
      `rule.min ${min} exceeds ${activeOptions} active option(s)`,
    );
  }
}

/** AC-5: an integer øre delta, >= 0 (0 accepted, D-160), never a float. */
function validateDelta(delta: unknown): MinorUnits {
  if (typeof delta !== 'bigint' || delta < 0n || delta > DELTA_MAX) {
    const shown = typeof delta === 'bigint' ? `${delta}n` : `${typeof delta} ${String(delta)}`;
    throw new CatalogueError('INVALID_PRICE', DA.invalidDelta, `delta ${shown} is not a bigint in 0..${DELTA_MAX}`);
  }
  return delta;
}

function validatePresentation(value: unknown): GroupPresentation {
  if (value === undefined) return 'standard';
  if (value === 'standard' || value === 'removal') return value;
  throw new CatalogueError('INVALID_RULE', DA.invalidPresentation, `presentation ${JSON.stringify(value)} is not 'standard' | 'removal'`);
}

/** AC-30: a removal group can require nothing. */
function assertRemovalRule(min: number): void {
  if (min > 0) throw new CatalogueError('INVALID_RULE', DA.removalMin, `removal group with min ${min}`);
}

/** AC-30: every option of a removal group costs 0. */
function assertRemovalDelta(delta: bigint, where: string): void {
  if (delta > 0n) throw new CatalogueError('REMOVAL_PRICED', DA.removalPriced, `${where}: delta ${delta}n in a removal group`);
}

function isExactlyOne(rule: ModifierRule): boolean {
  return rule.min === 1 && rule.max === 1;
}

// ── Row access ────────────────────────────────────────────────────────────────────────────────────

interface GroupDbRow {
  id: string;
  name: string;
  min_select: number;
  max_select: number | null;
  archived_at: Date | null;
  presentation: GroupPresentation;
}
interface OptionDbRow {
  id: string;
  group_id: string;
  art_id: string;
  name: string;
  archived_at: Date | null;
  short_label: string | null;
  available: boolean;
  is_default: boolean;
}
interface OptionListDbRow extends OptionDbRow { delta: bigint; }
interface ProductDbRow { id: string; archived_at: Date | null; }

/**
 * Row lock taken by a loader. `share` blocks writers of the row (e.g. an archive) but not other
 * sharers; `update` is exclusive. Lock order everywhere: product → group → option.
 */
type LockMode = 'none' | 'share' | 'update';
const LOCK_SQL: Readonly<Record<LockMode, string>> = { none: '', share: '\n        FOR SHARE', update: '\n        FOR UPDATE' };

/**
 * A target id in canonical form: uuid-shaped, lowercased (the DB compares uuids case-insensitively,
 * but this module compares ids as strings, e.g. in reorder lists). Anything else is `NOT_FOUND`.
 */
function canonicalTargetId(id: unknown, messageDa: string, what: string): string {
  if (!isUuid(id)) throw notFound(messageDa, what, id);
  return id.toLowerCase();
}

/**
 * The company exists, else `NOT_FOUND` (DC-17): uuid shape first, then existence, the same order and
 * Danish message as `categories.ts`'s helper (not imported: this unit imports nothing from U-C2). Without
 * it, an unknown company reached the INSERT and surfaced a raw FK error, and a malformed one a raw uuid
 * cast error. The company row is read, never locked (DC-9).
 */
async function requireCompany(db: Db, companyId: string): Promise<void> {
  if (!isUuid(companyId)) throw notFound(DA.companyNotFound, 'company', companyId);
  const rows = await db.query<{ id: string }>('SELECT id FROM company WHERE id = $1', [companyId]);
  if (rows.length !== 1) throw notFound(DA.companyNotFound, 'company', companyId);
}

/** The group, with the requested row lock. Missing or foreign → `NOT_FOUND`. */
async function loadGroup(db: Db, companyId: string, groupId: string, lock: LockMode): Promise<GroupDbRow> {
  // F-4: a malformed company id is answered like a foreign target, before the DB (a uuid cast error
  // would be a raw DB error, and distinguishable).
  if (!isUuid(companyId)) throw notFound(DA.groupNotFound, 'group', groupId);
  const id = canonicalTargetId(groupId, DA.groupNotFound, 'group');
  const rows = await db.query<GroupDbRow>(
    `SELECT id, name, min_select, max_select, archived_at, presentation
       FROM catalogue_modifier_group
      WHERE company_id = $1 AND id = $2${LOCK_SQL[lock]}`,
    [companyId, id],
  );
  const row = rows[0];
  if (row === undefined) throw notFound(DA.groupNotFound, 'group', groupId);
  return row;
}

/** The option row (no delta), with the requested row lock. Missing or foreign → `NOT_FOUND`. */
async function loadOption(db: Db, companyId: string, optionId: string, lock: LockMode): Promise<OptionDbRow> {
  // F-4: a malformed company id is answered like a foreign target, before the DB (a uuid cast error
  // would be a raw DB error, and distinguishable).
  if (!isUuid(companyId)) throw notFound(DA.optionNotFound, 'option', optionId);
  const id = canonicalTargetId(optionId, DA.optionNotFound, 'option');
  const rows = await db.query<OptionDbRow>(
    `SELECT id, group_id, art_id, name, archived_at, short_label, available, is_default
       FROM catalogue_modifier_option
      WHERE company_id = $1 AND id = $2${LOCK_SQL[lock]}`,
    [companyId, id],
  );
  const row = rows[0];
  if (row === undefined) throw notFound(DA.optionNotFound, 'option', optionId);
  return row;
}

async function currentDelta(db: Db, companyId: string, optionId: string): Promise<bigint> {
  const rows = await db.query<{ amount_incl_minor: bigint }>(
    `SELECT amount_incl_minor
       FROM catalogue_option_price
      WHERE company_id = $1 AND option_id = $2
      ORDER BY seq DESC
      LIMIT 1`,
    [companyId, optionId],
  );
  const row = rows[0];
  if (row === undefined) {
    // Every option is created with its first history row in the same transaction.
    throw new Error(`catalogue: option ${optionId} has no price history row`);
  }
  return row.amount_incl_minor;
}

async function loadProduct(db: Db, companyId: string, productId: string, lock: LockMode): Promise<ProductDbRow> {
  // F-4: a malformed company id is answered like a foreign target, before the DB (a uuid cast error
  // would be a raw DB error, and distinguishable).
  if (!isUuid(companyId)) throw notFound(DA.productNotFound, 'product', productId);
  const id = canonicalTargetId(productId, DA.productNotFound, 'product');
  const rows = await db.query<ProductDbRow>(
    `SELECT id, archived_at
       FROM catalogue_product
      WHERE company_id = $1 AND id = $2${LOCK_SQL[lock]}`,
    [companyId, id],
  );
  const row = rows[0];
  if (row === undefined) throw notFound(DA.productNotFound, 'product', productId);
  return row;
}

/** The group's presentation, read unlocked: it is fixed at create (D-381). */
async function groupPresentation(db: Db, companyId: string, groupId: string): Promise<GroupPresentation> {
  const rows = await db.query<{ presentation: GroupPresentation }>(
    'SELECT presentation FROM catalogue_modifier_group WHERE company_id = $1 AND id = $2',
    [companyId, groupId],
  );
  const row = rows[0];
  if (row === undefined) throw new Error(`catalogue: group ${groupId} of an existing option not found`);
  return row.presentation;
}

/** Clears the group's default flag, if any. The caller holds the group lock. Step 3 of the frozen swap. */
async function clearDefault(db: Db, companyId: string, groupId: string): Promise<void> {
  await db.query(
    `UPDATE catalogue_modifier_option SET is_default = false
      WHERE company_id = $1 AND group_id = $2 AND is_default`,
    [companyId, groupId],
  );
}

async function activeOptionCount(db: Db, companyId: string, groupId: string): Promise<number> {
  const rows = await db.query<{ n: number }>(
    `SELECT count(*)::integer AS n
       FROM catalogue_modifier_option
      WHERE company_id = $1 AND group_id = $2 AND archived_at IS NULL`,
    [companyId, groupId],
  );
  return rows[0]?.n ?? 0;
}

/** One past the highest active option's `sort_order` (0 for an empty group): "append last". */
async function nextOptionSortOrder(db: Db, companyId: string, groupId: string): Promise<number> {
  const rows = await db.query<{ next: number }>(
    `SELECT COALESCE(MAX(sort_order) + 1, 0)::integer AS next
       FROM catalogue_modifier_option
      WHERE company_id = $1 AND group_id = $2 AND archived_at IS NULL`,
    [companyId, groupId],
  );
  return rows[0]?.next ?? 0;
}

async function insertOption(
  db: Db,
  companyId: string,
  groupId: string,
  name: string,
  delta: MinorUnits,
  sortOrder: number,
): Promise<OptionRow> {
  const id = randomUUID();
  const artId = newArtId('M');
  await db.query(
    `INSERT INTO catalogue_modifier_option (id, company_id, group_id, art_id, name, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, companyId, groupId, artId, name, sortOrder],
  );
  await appendDelta(db, companyId, id, delta);
  return { id, artId, name, deltaInclMinor: delta, archivedAt: null, shortLabel: null, available: true, isDefault: false };
}

/** Appends one history row. Callers either just inserted the option or hold its row lock. */
async function appendDelta(db: Db, companyId: string, optionId: string, delta: MinorUnits): Promise<void> {
  await db.query(
    `INSERT INTO catalogue_option_price (company_id, option_id, amount_incl_minor)
     VALUES ($1, $2, $3)`,
    [companyId, optionId, delta],
  );
}

async function readGroups(db: Db, companyId: string, includeArchived: boolean): Promise<GroupDetail[]> {
  if (!isUuid(companyId)) return []; // F-4: as listCategories does; never a raw uuid cast error
  const groups = await db.query<GroupDbRow>(
    `SELECT id, name, min_select, max_select, archived_at, presentation
       FROM catalogue_modifier_group
      WHERE company_id = $1
        AND ($2::boolean OR archived_at IS NULL)
      ORDER BY created_at, id`,
    [companyId, includeArchived],
  );
  if (groups.length === 0) return [];
  const options = await db.query<OptionListDbRow>(
    `SELECT o.id, o.group_id, o.art_id, o.name, o.archived_at, o.short_label, o.available, o.is_default,
            (SELECT p.amount_incl_minor
               FROM catalogue_option_price p
              WHERE p.company_id = o.company_id AND p.option_id = o.id
              ORDER BY p.seq DESC
              LIMIT 1) AS delta
       FROM catalogue_modifier_option o
      WHERE o.company_id = $1 AND o.group_id = ANY($2::uuid[])
      ORDER BY o.group_id, (o.archived_at IS NOT NULL), o.sort_order, o.id`,
    [companyId, groups.map((g) => g.id)],
  );
  const byGroup = new Map<string, OptionRow[]>();
  for (const o of options) {
    const list = byGroup.get(o.group_id) ?? [];
    list.push({
      id: o.id,
      artId: o.art_id,
      name: o.name,
      deltaInclMinor: o.delta,
      archivedAt: o.archived_at,
      shortLabel: o.short_label,
      available: o.available,
      isDefault: o.is_default,
    });
    byGroup.set(o.group_id, list);
  }
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    rule: { min: g.min_select, max: g.max_select },
    archivedAt: g.archived_at,
    options: byGroup.get(g.id) ?? [],
    presentation: g.presentation,
    defaultOptionId: (byGroup.get(g.id) ?? []).find((o) => o.isDefault)?.id ?? null,
  }));
}

/**
 * Checks a reorder list against the ACTIVE set and returns it canonicalised (lowercased). Anything
 * else — a missing id, an extra, a duplicate, an unknown, archived or foreign id, a non-uuid — is
 * `REORDER_MISMATCH`, one code and one message for all, so the caller learns nothing about ids
 * outside its own active set.
 */
function exactlyActiveSet(orderedIds: readonly string[], activeIds: readonly string[], what: string): string[] {
  if (!Array.isArray(orderedIds)) throw reorderMismatch(`${what}: orderedIds is not an array`);
  const active = new Set(activeIds.map((id) => id.toLowerCase()));
  const seen = new Set<string>();
  for (const raw of orderedIds) {
    const id = isUuid(raw) ? raw.toLowerCase() : null;
    if (id === null || !active.has(id) || seen.has(id)) {
      throw reorderMismatch(`${what}: list is not exactly the active set`);
    }
    seen.add(id);
  }
  if (seen.size !== active.size) throw reorderMismatch(`${what}: list is not exactly the active set`);
  return [...seen];
}

// ── Groups ────────────────────────────────────────────────────────────────────────────────────────

export async function createModifierGroup(
  db: Db,
  companyId: string,
  input: {
    name: string;
    rule: ModifierRule;
    options?: readonly { name: string; deltaInclMinor: MinorUnits }[];
    /** Fixed at create; there is no setter (D-381). Default 'standard'. */
    presentation?: GroupPresentation;
  },
): Promise<GroupDetail> {
  const name = normaliseName(input.name, GROUP_NAME_MAX);
  const rule = validateRule(input.rule);
  const presentation = validatePresentation(input.presentation);
  const options = (input.options ?? []).map((o) => ({
    name: normaliseName(o.name, OPTION_NAME_MAX),
    delta: validateDelta(o.deltaInclMinor),
  }));
  if (presentation === 'removal') {
    assertRemovalRule(rule.min);
    for (const option of options) assertRemovalDelta(option.delta, 'createModifierGroup');
  }
  assertMinWithinOptions(rule.min, options.length);

  return db.transaction(async (tx) => {
    await requireCompany(tx, companyId);
    const id = randomUUID();
    await tx.query(
      `INSERT INTO catalogue_modifier_group (id, company_id, name, min_select, max_select, presentation)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, companyId, name, rule.min, rule.max, presentation],
    );
    const rows: OptionRow[] = [];
    for (const [index, option] of options.entries()) {
      rows.push(await insertOption(tx, companyId, id, option.name, option.delta, index));
    }
    return { id, name, rule, archivedAt: null, options: rows, presentation, defaultOptionId: null };
  });
}

export async function updateModifierGroup(
  db: Db,
  companyId: string,
  groupId: string,
  patch: { name?: string; rule?: ModifierRule },
): Promise<void> {
  const name = patch.name === undefined ? undefined : normaliseName(patch.name, GROUP_NAME_MAX);
  const rule = patch.rule === undefined ? undefined : validateRule(patch.rule);

  await db.transaction(async (tx) => {
    const group = await loadGroup(tx, companyId, groupId, 'update');
    if (rule !== undefined) {
      if (group.presentation === 'removal') assertRemovalRule(rule.min);
      assertMinWithinOptions(rule.min, await activeOptionCount(tx, companyId, group.id));
      await tx.query(
        `UPDATE catalogue_modifier_group SET min_select = $3, max_select = $4
          WHERE company_id = $1 AND id = $2`,
        [companyId, group.id, rule.min, rule.max],
      );
      // A default exists only in a 1/1 group (AC-29): any other rule clears it, under the group lock.
      if (!isExactlyOne(rule)) await clearDefault(tx, companyId, group.id);
    }
    if (name !== undefined) {
      await tx.query(
        `UPDATE catalogue_modifier_group SET name = $3
          WHERE company_id = $1 AND id = $2`,
        [companyId, group.id, name],
      );
    }
  });
}

/** Archives the group (idempotent). Its links and options are left as they are. */
export async function archiveModifierGroup(db: Db, companyId: string, groupId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const group = await loadGroup(tx, companyId, groupId, 'update');
    await tx.query(
      `UPDATE catalogue_modifier_group SET archived_at = now()
        WHERE company_id = $1 AND id = $2 AND archived_at IS NULL`,
      [companyId, group.id],
    );
  });
}

/** Restores the group (idempotent). Its rule still holds: no option archive can have broken `min`. */
export async function restoreModifierGroup(db: Db, companyId: string, groupId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const group = await loadGroup(tx, companyId, groupId, 'update');
    await tx.query(
      `UPDATE catalogue_modifier_group SET archived_at = NULL
        WHERE company_id = $1 AND id = $2`,
      [companyId, group.id],
    );
  });
}

/**
 * The company's groups in creation order, each with ALL its options (active first in their order,
 * then archived), so the owner can restore an archived option. Archived groups only on request.
 */
export async function listModifierGroups(
  db: Db,
  companyId: string,
  opts: { includeArchived?: boolean } = {},
): Promise<GroupDetail[]> {
  return readGroups(db, companyId, opts.includeArchived === true);
}

// ── Options ───────────────────────────────────────────────────────────────────────────────────────

/** Appends an active option at the end of the group. An archived group is `PARENT_ARCHIVED`. */
export async function addModifierOption(
  db: Db,
  companyId: string,
  groupId: string,
  input: { name: string; deltaInclMinor: MinorUnits },
): Promise<OptionRow> {
  const name = normaliseName(input.name, OPTION_NAME_MAX);
  const delta = validateDelta(input.deltaInclMinor);
  return db.transaction(async (tx) => {
    const group = await loadGroup(tx, companyId, groupId, 'update');
    if (group.archived_at !== null) {
      throw new CatalogueError('PARENT_ARCHIVED', DA.groupArchived, `group ${group.id} is archived`);
    }
    if (group.presentation === 'removal') assertRemovalDelta(delta, 'addModifierOption');
    return insertOption(tx, companyId, group.id, name, delta, await nextOptionSortOrder(tx, companyId, group.id));
  });
}

export async function renameModifierOption(db: Db, companyId: string, optionId: string, name: string): Promise<void> {
  const normalised = normaliseName(name, OPTION_NAME_MAX);
  await db.transaction(async (tx) => {
    const option = await loadOption(tx, companyId, optionId, 'update');
    await tx.query(
      `UPDATE catalogue_modifier_option SET name = $3
        WHERE company_id = $1 AND id = $2`,
      [companyId, option.id, normalised],
    );
  });
}

/**
 * AC-8: appends one history row with the NEW delta, or nothing when it is unchanged. The option row is
 * locked `FOR UPDATE` before the current delta is read, so two concurrent edits serialise and `seq`
 * order equals commit order. Allowed on an archived option (history survives archiving).
 */
export async function setOptionDelta(
  db: Db,
  companyId: string,
  optionId: string,
  deltaInclMinor: MinorUnits,
): Promise<{ changed: boolean }> {
  const delta = validateDelta(deltaInclMinor);
  return db.transaction(async (tx) => {
    const option = await loadOption(tx, companyId, optionId, 'update');
    // D-381: refused on ANY option of a removal group, archived or not. `presentation` never changes
    // after create, so it is read without the group lock and this function's lock set stays the option.
    if ((await groupPresentation(tx, companyId, option.group_id)) === 'removal') {
      assertRemovalDelta(delta, 'setOptionDelta');
    }
    if ((await currentDelta(tx, companyId, option.id)) === delta) return { changed: false };
    await appendDelta(tx, companyId, option.id, delta);
    return { changed: true };
  });
}

/** Writes `sort_order` dense `0..n-1` over exactly the group's active options. */
export async function reorderModifierOptions(
  db: Db,
  companyId: string,
  groupId: string,
  orderedIds: readonly string[],
): Promise<void> {
  await db.transaction(async (tx) => {
    const group = await loadGroup(tx, companyId, groupId, 'update');
    const active = await tx.query<{ id: string }>(
      `SELECT id FROM catalogue_modifier_option
        WHERE company_id = $1 AND group_id = $2 AND archived_at IS NULL`,
      [companyId, group.id],
    );
    const ordered = exactlyActiveSet(orderedIds, active.map((r) => r.id), 'reorderModifierOptions');
    for (const [index, id] of ordered.entries()) {
      await tx.query(
        `UPDATE catalogue_modifier_option SET sort_order = $3
          WHERE company_id = $1 AND id = $2`,
        [companyId, id, index],
      );
    }
  });
}

/**
 * Archives the option (idempotent). Refused with `ARCHIVE_BREAKS_MIN` when the group would be left with
 * fewer active options than its `min`. The GROUP row is locked first, so two concurrent archives in the
 * same group serialise and cannot both pass the count.
 */
export async function archiveModifierOption(db: Db, companyId: string, optionId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const unlocked = await loadOption(tx, companyId, optionId, 'none');
    const group = await loadGroup(tx, companyId, unlocked.group_id, 'update');
    const option = await loadOption(tx, companyId, unlocked.id, 'update');
    if (option.archived_at !== null) return;
    const remaining = (await activeOptionCount(tx, companyId, group.id)) - 1;
    if (remaining < group.min_select) {
      throw new CatalogueError(
        'ARCHIVE_BREAKS_MIN',
        archiveBreaksMinDa(group.min_select),
        `archiving option ${option.id} leaves ${remaining} active option(s), group min is ${group.min_select}`,
      );
    }
    // An archived option is never a default (AC-29): its flag is cleared in the same statement.
    await tx.query(
      `UPDATE catalogue_modifier_option SET archived_at = now(), is_default = false
        WHERE company_id = $1 AND id = $2`,
      [companyId, option.id],
    );
  });
}

/**
 * Restores the option (idempotent) at the end of the group's active order. Keeps its `artID`. An
 * option in an archived group is `PARENT_ARCHIVED`, as `addModifierOption` is: restore the group first.
 */
export async function restoreModifierOption(db: Db, companyId: string, optionId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const unlocked = await loadOption(tx, companyId, optionId, 'none');
    const group = await loadGroup(tx, companyId, unlocked.group_id, 'update');
    const option = await loadOption(tx, companyId, unlocked.id, 'update');
    if (option.archived_at === null) return;
    if (group.archived_at !== null) {
      throw new CatalogueError('PARENT_ARCHIVED', DA.groupArchived, `group ${group.id} is archived`);
    }
    // Belt (D-381): the service cannot leave a priced option in a removal group, but a raw driver or
    // data from before the presentation migration could. Such an option is not brought back onto the till.
    if (group.presentation === 'removal') {
      assertRemovalDelta(await currentDelta(tx, companyId, option.id), 'restoreModifierOption');
    }
    const sortOrder = await nextOptionSortOrder(tx, companyId, group.id);
    await tx.query(
      `UPDATE catalogue_modifier_option SET archived_at = NULL, sort_order = $3
        WHERE company_id = $1 AND id = $2`,
      [companyId, option.id, sortOrder],
    );
  });
}

/** AC-8: the option's delta history, `seq` ascending; row 1 is the creation delta. */
export async function getOptionPriceHistory(db: Db, companyId: string, optionId: string): Promise<PriceHistoryRow[]> {
  const option = await loadOption(db, companyId, optionId, 'none');
  const rows = await db.query<{ seq: bigint; amount_incl_minor: bigint; recorded_at: Date }>(
    `SELECT seq, amount_incl_minor, recorded_at
       FROM catalogue_option_price
      WHERE company_id = $1 AND option_id = $2
      ORDER BY seq`,
    [companyId, option.id],
  );
  return rows.map((r) => ({ seq: r.seq, amountInclMinor: r.amount_incl_minor, recordedAt: r.recorded_at }));
}

// ── Presentation fields (U-C7, RECONCILE-PROTO §6.3; AC-27, AC-29, AC-31) ─────────────────────────

/** Sets (or, with `null`, clears) the option's chip label, at most 12 characters. Archived options too. */
export async function setOptionShortLabel(db: Db, companyId: string, optionId: string, shortLabel: string | null): Promise<void> {
  const clean = shortLabel === null ? null : normaliseName(shortLabel, SHORT_LABEL_MAX.option);
  await db.transaction(async (tx) => {
    const option = await loadOption(tx, companyId, optionId, 'update');
    if (option.short_label === clean) return;
    await tx.query(
      `UPDATE catalogue_modifier_option SET short_label = $3
        WHERE company_id = $1 AND id = $2`,
      [companyId, option.id, clean],
    );
  });
}

/**
 * Greys (false) or un-greys (true) the option on the till; it stays in the till view either way (AC-31).
 * No history row, no journal row. A flagged default may be unavailable: the till view then defaults to
 * the next available option (AC-29, D-381).
 */
export async function setOptionAvailable(db: Db, companyId: string, optionId: string, available: boolean): Promise<void> {
  // Developer error, never owner-facing: the admin always sends a boolean.
  if (typeof available !== 'boolean') throw new TypeError(`available must be a boolean, got ${typeof available}`);
  await db.transaction(async (tx) => {
    const option = await loadOption(tx, companyId, optionId, 'update');
    if (option.available === available) return;
    await tx.query(
      `UPDATE catalogue_modifier_option SET available = $3
        WHERE company_id = $1 AND id = $2`,
      [companyId, option.id, available],
    );
  });
}

/**
 * Flags `optionId` as the group's default, or with `null` clears the flag (AC-29). The default swap is
 * FROZEN (RECONCILE-PROTO §6.3, D-381):
 *   1. lock the owning GROUP `FOR UPDATE` (serialises concurrent swaps), then the option;
 *   2. validate: the option belongs to THIS group of THIS company (else `NOT_FOUND`, the same as a
 *      foreign id), is active, and the group is an active STANDARD group with rule exactly 1/1 (else
 *      `DEFAULT_NOT_ALLOWED`);
 *   3. clear the old flag;
 *   4. set the new one (skipped for `null`).
 * Steps 3 and 4 are TWO statements, in that order: the partial unique index is not deferrable.
 * Already the default: a no-op. Clearing with `null` is allowed on any group of the company (it is a
 * no-op where nothing is flagged). An UNAVAILABLE option may be flagged.
 */
export async function setDefaultModifierOption(
  db: Db,
  companyId: string,
  groupId: string,
  optionId: string | null,
): Promise<void> {
  await db.transaction(async (tx) => {
    const group = await loadGroup(tx, companyId, groupId, 'update');
    if (optionId === null) {
      await clearDefault(tx, companyId, group.id);
      return;
    }
    // Membership first, unlocked, so an option of another group is never locked under this group.
    const unlocked = await loadOption(tx, companyId, optionId, 'none');
    if (unlocked.group_id !== group.id) throw notFound(DA.optionNotFound, 'option', optionId);
    const option = await loadOption(tx, companyId, unlocked.id, 'update');
    if (option.archived_at !== null) {
      throw new CatalogueError('DEFAULT_NOT_ALLOWED', DA.defaultArchived, `option ${option.id} is archived`);
    }
    const rule = { min: group.min_select, max: group.max_select };
    if (group.archived_at !== null || group.presentation !== 'standard' || !isExactlyOne(rule)) {
      throw new CatalogueError(
        'DEFAULT_NOT_ALLOWED',
        DA.defaultNotAllowed,
        `group ${group.id}: archived=${group.archived_at !== null}, presentation=${group.presentation}, rule ${rule.min}/${String(rule.max)}`,
      );
    }
    if (option.is_default) return;
    await clearDefault(tx, companyId, group.id);
    await tx.query(
      `UPDATE catalogue_modifier_option SET is_default = true
        WHERE company_id = $1 AND id = $2`,
      [companyId, option.id],
    );
  });
}

// ── Product attachment ────────────────────────────────────────────────────────────────────────────

/** One past the highest active link's `sort_order` for the product (0 when none). */
async function nextLinkSortOrder(db: Db, companyId: string, productId: string): Promise<number> {
  const rows = await db.query<{ next: number }>(
    `SELECT COALESCE(MAX(sort_order) + 1, 0)::integer AS next
       FROM catalogue_product_modifier_group
      WHERE company_id = $1 AND product_id = $2 AND archived_at IS NULL`,
    [companyId, productId],
  );
  return rows[0]?.next ?? 0;
}

/**
 * Attaches the group to the product, last in the product's order. A previously detached link is
 * restored (its `archived_at` cleared) rather than duplicated (D-165). An active link is
 * `ALREADY_ATTACHED`; an archived product or group is `PARENT_ARCHIVED`.
 */
export async function attachModifierGroup(db: Db, companyId: string, productId: string, groupId: string): Promise<void> {
  await db.transaction(async (tx) => {
    // Lock order: PRODUCT (FOR UPDATE, serialises this product's link order), then GROUP (FOR SHARE).
    // The share lock blocks archiveModifierGroup's FOR UPDATE until this transaction ends, so the
    // group's archived state cannot change between this check and the link write; an archive that
    // committed first is seen here and refused. Parallel attaches of one group to other products
    // share the lock and do not wait on each other.
    const product = await loadProduct(tx, companyId, productId, 'update');
    const group = await loadGroup(tx, companyId, groupId, 'share');
    if (product.archived_at !== null) {
      throw new CatalogueError('PARENT_ARCHIVED', DA.productArchived, `product ${product.id} is archived`);
    }
    if (group.archived_at !== null) {
      throw new CatalogueError('PARENT_ARCHIVED', DA.groupArchived, `group ${group.id} is archived`);
    }
    const links = await tx.query<{ archived_at: Date | null }>(
      `SELECT archived_at FROM catalogue_product_modifier_group
        WHERE company_id = $1 AND product_id = $2 AND group_id = $3`,
      [companyId, product.id, group.id],
    );
    const link = links[0];
    if (link !== undefined && link.archived_at === null) {
      throw new CatalogueError('ALREADY_ATTACHED', DA.alreadyAttached, `group ${group.id} is already attached to product ${product.id}`);
    }
    const sortOrder = await nextLinkSortOrder(tx, companyId, product.id);
    if (link === undefined) {
      await tx.query(
        `INSERT INTO catalogue_product_modifier_group (company_id, product_id, group_id, sort_order)
         VALUES ($1, $2, $3, $4)`,
        [companyId, product.id, group.id, sortOrder],
      );
    } else {
      await tx.query(
        `UPDATE catalogue_product_modifier_group SET archived_at = NULL, sort_order = $4
          WHERE company_id = $1 AND product_id = $2 AND group_id = $3`,
        [companyId, product.id, group.id, sortOrder],
      );
    }
  });
}

/** Detaches by archiving the link row (D-165, AC-6). A link that is not active is `NOT_FOUND`. */
export async function detachModifierGroup(db: Db, companyId: string, productId: string, groupId: string): Promise<void> {
  await db.transaction(async (tx) => {
    // Allowed on an archived product or group: detaching is cleanup, and refusing it would trap the
    // owner. Existence/tenancy check only; no archived state is read, so no group lock.
    const product = await loadProduct(tx, companyId, productId, 'update');
    const group = await loadGroup(tx, companyId, groupId, 'none');
    const rows = await tx.query<{ group_id: string }>(
      `UPDATE catalogue_product_modifier_group SET archived_at = now()
        WHERE company_id = $1 AND product_id = $2 AND group_id = $3 AND archived_at IS NULL
        RETURNING group_id`,
      [companyId, product.id, group.id],
    );
    if (rows.length === 0) throw notFound(DA.linkNotFound, 'link to group', groupId);
  });
}

/**
 * Writes the product's group order dense `0..n-1`. The list must be exactly the product's ACTIVE
 * attachments — link not detached and group not archived (an archived group is not shown on the
 * product, so the owner cannot place it). Same lock order as attach: product, then the groups
 * (`FOR SHARE`, in id order) whose archived state decides the active set.
 */
export async function reorderProductModifierGroups(
  db: Db,
  companyId: string,
  productId: string,
  orderedGroupIds: readonly string[],
): Promise<void> {
  await db.transaction(async (tx) => {
    const product = await loadProduct(tx, companyId, productId, 'update');
    const active = await tx.query<{ group_id: string }>(
      `SELECT l.group_id
         FROM catalogue_product_modifier_group l
         JOIN catalogue_modifier_group g ON g.company_id = l.company_id AND g.id = l.group_id
        WHERE l.company_id = $1 AND l.product_id = $2
          AND l.archived_at IS NULL AND g.archived_at IS NULL
        ORDER BY g.id
        FOR SHARE OF g`,
      [companyId, product.id],
    );
    const ordered = exactlyActiveSet(orderedGroupIds, active.map((r) => r.group_id), 'reorderProductModifierGroups');
    for (const [index, groupId] of ordered.entries()) {
      await tx.query(
        `UPDATE catalogue_product_modifier_group SET sort_order = $4
          WHERE company_id = $1 AND product_id = $2 AND group_id = $3`,
        [companyId, product.id, groupId, index],
      );
    }
  });
}
