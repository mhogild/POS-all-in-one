/**
 * U-C1 — the catalogue migration's DB-level guarantees (PLAN §2.1, §3 U-C1 "Tests").
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI. Every test
 * here runs on BOTH legs; the Postgres leg is the one that retires the engine-specific constructs
 * (`UNIQUE NULLS NOT DISTINCT`, identity columns) for this phase (PLAN §0 "Spikes").
 *
 * As in `tests/db/migrate.test.ts`, every refusal is proven by a REAL INSERT that the database
 * rejects BY THE NAMED CONSTRAINT, next to a control insert that succeeds. `rejects.toThrow()` alone
 * would also pass on a typo'd column.
 *
 * The migration is located by suffix (`_catalogue.sql`), never by number (LANES R-2).
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Db } from '../../src/db/port';
import { ownerFor } from '../support/db-handles';
import {
  CATALOGUE_TABLES,
  catalogueDb,
  catalogueMigrationFile,
  catalogueMigrationSql,
  closeAll,
  COMPANY_A,
  COMPANY_B,
} from './support/db';

afterEach(closeAll);

// ── Row builders ──────────────────────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;

async function insert(db: Db, table: string, row: Row): Promise<void> {
  const columns = Object.keys(row);
  const placeholders = columns.map((_, i) => `$${i + 1}`);
  await db.query(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')})`,
    Object.values(row),
  );
}

const hex32 = (): string => randomUUID().replace(/-/g, '');

/** Builders return the new row's id. Defaults are valid; `over` replaces any column. */
async function category(db: Db, companyId: string, over: Row = {}): Promise<string> {
  const id = randomUUID();
  await insert(db, 'catalogue_category', {
    id, company_id: companyId, art_group_id: `G${hex32()}`, name: 'Varme drikke', sort_order: 0, ...over,
  });
  return id;
}

async function product(db: Db, companyId: string, categoryId: string, over: Row = {}): Promise<string> {
  const id = randomUUID();
  await insert(db, 'catalogue_product', {
    id, company_id: companyId, category_id: categoryId, name: 'Latte', sort_order: 0, ...over,
  });
  return id;
}

async function axis(db: Db, companyId: string, productId: string, position: number, over: Row = {}): Promise<string> {
  const id = randomUUID();
  await insert(db, 'catalogue_option_axis', {
    id, company_id: companyId, product_id: productId, name: 'Størrelse', axis_position: position, ...over,
  });
  return id;
}

async function axisValue(db: Db, companyId: string, axisId: string, over: Row = {}): Promise<string> {
  const id = randomUUID();
  await insert(db, 'catalogue_axis_value', {
    id, company_id: companyId, axis_id: axisId, name: 'Stor', sort_order: 0, ...over,
  });
  return id;
}

async function variant(
  db: Db,
  companyId: string,
  productId: string,
  values: readonly (string | null)[] = [],
  over: Row = {},
): Promise<string> {
  const id = randomUUID();
  await insert(db, 'catalogue_variant', {
    id,
    company_id: companyId,
    product_id: productId,
    art_id: `V${hex32()}`,
    axis_value_1_id: values[0] ?? null,
    axis_value_2_id: values[1] ?? null,
    axis_value_3_id: values[2] ?? null,
    sort_order: 0,
    ...over,
  });
  return id;
}

async function variantPrice(db: Db, companyId: string, variantId: string, over: Row = {}): Promise<void> {
  await insert(db, 'catalogue_variant_price', {
    company_id: companyId, variant_id: variantId, amount_incl_minor: 4200n, ...over,
  });
}

async function group(db: Db, companyId: string, over: Row = {}): Promise<string> {
  const id = randomUUID();
  await insert(db, 'catalogue_modifier_group', {
    id, company_id: companyId, name: 'Mælk', min_select: 1, max_select: 1, ...over,
  });
  return id;
}

async function option(db: Db, companyId: string, groupId: string, over: Row = {}): Promise<string> {
  const id = randomUUID();
  await insert(db, 'catalogue_modifier_option', {
    id, company_id: companyId, group_id: groupId, art_id: `M${hex32()}`, name: 'Havre', sort_order: 0, ...over,
  });
  return id;
}

async function optionPrice(db: Db, companyId: string, optionId: string, over: Row = {}): Promise<void> {
  await insert(db, 'catalogue_option_price', {
    company_id: companyId, option_id: optionId, amount_incl_minor: 500n, ...over,
  });
}

async function link(db: Db, companyId: string, productId: string, groupId: string, over: Row = {}): Promise<void> {
  await insert(db, 'catalogue_product_modifier_group', {
    company_id: companyId, product_id: productId, group_id: groupId, sort_order: 0, ...over,
  });
}

/** A full graph in one company: category → product → axis → value → variant, group → option. */
async function graph(db: Db, companyId: string) {
  const categoryId = await category(db, companyId);
  const productId = await product(db, companyId, categoryId);
  const axisId = await axis(db, companyId, productId, 1);
  const valueId = await axisValue(db, companyId, axisId);
  const variantId = await variant(db, companyId, productId, [valueId]);
  const groupId = await group(db, companyId);
  const optionId = await option(db, companyId, groupId);
  return { categoryId, productId, axisId, valueId, variantId, groupId, optionId };
}

/** Refused by the database, by the named constraint (a regex, so the 63-byte truncation can't bite). */
async function expectRejectedBy(constraint: RegExp, fn: () => Promise<unknown>): Promise<void> {
  await expect(fn()).rejects.toThrow(new RegExp(`constraint "${constraint.source}"`));
}

async function count(db: Db, table: string): Promise<bigint> {
  const rows = await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${table}`);
  return rows[0]?.n ?? -1n;
}

let db: Db;
beforeEach(async () => {
  db = await catalogueDb();
});

/** The migration with whole-line `--` comments removed (the header prose mentions GRANT etc.). */
function migrationCode(): string {
  return catalogueMigrationSql()
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
}

// ── Existence and idempotence ─────────────────────────────────────────────────────────────────────

describe('the catalogue migration', () => {
  it('is found by suffix and is DDL only, apart from one grants block', () => {
    expect(catalogueMigrationFile()).toMatch(/^\d{4}_catalogue\.sql$/);
    const code = catalogueMigrationSql()
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    const blocks = [...code.matchAll(/DO \$grants\$([\s\S]*?)\$grants\$;/g)];
    expect(blocks).toHaveLength(1);
    const ddl = code.replace(/DO \$grants\$[\s\S]*?\$grants\$;/, '');
    expect(ddl).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE|GRANT|REVOKE)\b/i);
    expect(ddl).not.toMatch(/\$[A-Za-z_]*\$|CREATE\s+(OR\s+REPLACE\s+)?(FUNCTION|TRIGGER|PROCEDURE)/i);
  });

  it("the grants block gives pos_app no DELETE, no UPDATE on price history, column-level UPDATE only, and repeats none of o4's schema-wide statements", () => {
    const block = /DO \$grants\$([\s\S]*?)\$grants\$;/.exec(migrationCode())?.[1] ?? '';
    expect(block).toMatch(/pos_owner/);
    expect(block).toMatch(/RAISE EXCEPTION[\s\S]*ERRCODE = 'P0001'/);
    expect(block).not.toMatch(/\bDELETE\b|\bREVOKE\b|DEFAULT\s+PRIVILEGES|\bALTER\b|ALL\s+TABLES/i);

    // Statement-level: which tables get which table-level privileges. Every GRANT statement in the
    // block must parse as either a table-level or a column-level grant, so none can slip past.
    const statements = [...block.matchAll(/\bGRANT\b[\s\S]+?;/gi)].map((m) => m[0]);
    const tableLevel = [...block.matchAll(/GRANT\s+([A-Z, ]+?)\s+ON\s+([\s\S]+?)\s+TO\s+pos_app;/gi)];
    const columnLevel = [...block.matchAll(/GRANT\s+UPDATE\s*\(([^)]*)\)\s+ON\s+(\w+)\s+TO\s+pos_app;/gi)];
    expect(tableLevel.length + columnLevel.length).toBe(statements.length);

    const byTable = new Map<string, string[]>();
    for (const m of tableLevel) {
      const privileges = (m[1] ?? '').split(',').map((p) => p.trim());
      for (const t of (m[2] ?? '').split(',').map((x) => x.trim())) {
        byTable.set(t, [...(byTable.get(t) ?? []), ...privileges].sort());
      }
    }
    expect([...byTable.keys()].sort()).toEqual([...CATALOGUE_TABLES]);
    // No table-level UPDATE anywhere (DC-16), no UPDATE at all on price history (DC-13).
    for (const table of CATALOGUE_TABLES) expect(byTable.get(table), table).toEqual(['INSERT', 'SELECT']);

    // Column-level UPDATE (DC-16): exactly these columns, and never an id, tenant key, art id,
    // created_at or parent foreign key.
    const updateColumns = new Map<string, string[]>();
    for (const m of columnLevel) {
      const table = m[2] ?? '';
      expect(updateColumns.has(table), `one column grant per table: ${table}`).toBe(false);
      updateColumns.set(table, (m[1] ?? '').split(',').map((c) => c.trim()).sort());
    }
    expect(Object.fromEntries(updateColumns)).toEqual({
      catalogue_axis_value: ['archived_at', 'name', 'sort_order'],
      catalogue_category: ['archived_at', 'name', 'sort_order'],
      catalogue_modifier_group: ['archived_at', 'max_select', 'min_select', 'name'],
      catalogue_modifier_option: ['archived_at', 'name', 'sort_order'],
      catalogue_option_axis: ['name'],
      catalogue_product: ['archived_at', 'category_id', 'name', 'sort_order', 'vat_code'],
      catalogue_product_modifier_group: ['archived_at', 'sort_order'],
      catalogue_variant: ['archived_at', 'sort_order', 'vat_code'],
    });
    const forbidden =
      /^(id|company_id|art_id|art_group_id|created_at|product_id|group_id|axis_id|axis_position|variant_id|option_id|axis_value_[123]_id)$/;
    for (const [table, columns] of updateColumns) {
      for (const column of columns) expect(column, `${table}.${column}`).not.toMatch(forbidden);
    }
  });

  it('the grants block is a NOTICE no-op without pos_owner (PGlite, D-186) and re-runs cleanly', async () => {
    const block = /DO \$grants\$[\s\S]*?\$grants\$;/.exec(migrationCode())?.[0] ?? '';
    expect(block).not.toBe('');
    // On the OWNER handle: only the table owner may GRANT (on PGlite it is the one driver).
    const owner = ownerFor(db);
    await owner.query(block);
    await owner.query(block);
    // With provisioned roles (the Postgres leg) this applies real grants twice; GRANT is idempotent.
    // Without pos_owner it is a NOTICE and RETURN, so nothing to read back.
  });

  it('creates all 10 catalogue tables', async () => {
    const rows = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name LIKE 'catalogue\\_%'
        ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([...CATALOGUE_TABLES]);
  });

  it('applies twice more as raw SQL after migrate, with no error and no change', async () => {
    const sql = catalogueMigrationSql();
    await graph(db, COMPANY_A.id);
    // DDL runs on the OWNER handle (only the owner may migrate); the rows are read back as the app.
    const owner = ownerFor(db);
    await owner.query(sql);
    await owner.query(sql);
    for (const table of CATALOGUE_TABLES) {
      const expected = ['catalogue_variant_price', 'catalogue_option_price', 'catalogue_product_modifier_group'].includes(table)
        ? 0n
        : 1n;
      expect(await count(db, table), table).toBe(expected);
    }
  });
});

// ── AC-11: tenant isolation by composite FK ───────────────────────────────────────────────────────

describe('AC-11 — a cross-tenant attach is refused by the database, for every composite FK', () => {
  it('product → category', async () => {
    const b = await graph(db, COMPANY_B.id);
    const aCategory = await category(db, COMPANY_A.id);
    await product(db, COMPANY_A.id, aCategory); // control
    await expectRejectedBy(/catalogue_product_company_id_category_id_fkey/, () =>
      product(db, COMPANY_A.id, b.categoryId),
    );
  });

  it('axis → product', async () => {
    const b = await graph(db, COMPANY_B.id);
    await expectRejectedBy(/catalogue_option_axis_company_id_product_id_fkey/, () =>
      axis(db, COMPANY_A.id, b.productId, 2),
    );
  });

  it('axis value → axis', async () => {
    const b = await graph(db, COMPANY_B.id);
    await expectRejectedBy(/catalogue_axis_value_company_id_axis_id_fkey/, () =>
      axisValue(db, COMPANY_A.id, b.axisId),
    );
  });

  it('variant → product', async () => {
    const b = await graph(db, COMPANY_B.id);
    await expectRejectedBy(/catalogue_variant_company_id_product_id_fkey/, () =>
      variant(db, COMPANY_A.id, b.productId),
    );
  });

  it('variant → axis value, at each of the three positions', async () => {
    const a = await graph(db, COMPANY_A.id);
    const b = await graph(db, COMPANY_B.id);
    const aAxis2 = await axis(db, COMPANY_A.id, a.productId, 2);
    const aValue2 = await axisValue(db, COMPANY_A.id, aAxis2);
    const bAxis2 = await axis(db, COMPANY_B.id, b.productId, 2);
    const bAxis3 = await axis(db, COMPANY_B.id, b.productId, 3);
    const bValue2 = await axisValue(db, COMPANY_B.id, bAxis2);
    const bValue3 = await axisValue(db, COMPANY_B.id, bAxis3);

    await expectRejectedBy(/catalogue_variant_company_id_axis_value_1_id_fkey/, () =>
      variant(db, COMPANY_A.id, a.productId, [b.valueId]),
    );
    await expectRejectedBy(/catalogue_variant_company_id_axis_value_2_id_fkey/, () =>
      variant(db, COMPANY_A.id, a.productId, [a.valueId, bValue2]),
    );
    await expectRejectedBy(/catalogue_variant_company_id_axis_value_3_id_fkey/, () =>
      variant(db, COMPANY_A.id, a.productId, [a.valueId, aValue2, bValue3]),
    );
  });

  it('variant price → variant', async () => {
    const a = await graph(db, COMPANY_A.id);
    const b = await graph(db, COMPANY_B.id);
    await variantPrice(db, COMPANY_A.id, a.variantId); // control
    await expectRejectedBy(/catalogue_variant_price_company_id_variant_id_fkey/, () =>
      variantPrice(db, COMPANY_A.id, b.variantId),
    );
  });

  it('option → group', async () => {
    const b = await graph(db, COMPANY_B.id);
    await expectRejectedBy(/catalogue_modifier_option_company_id_group_id_fkey/, () =>
      option(db, COMPANY_A.id, b.groupId),
    );
  });

  it('option price → option', async () => {
    const a = await graph(db, COMPANY_A.id);
    const b = await graph(db, COMPANY_B.id);
    await optionPrice(db, COMPANY_A.id, a.optionId); // control
    await expectRejectedBy(/catalogue_option_price_company_id_option_id_fkey/, () =>
      optionPrice(db, COMPANY_A.id, b.optionId),
    );
  });

  it('product–group link → product, and → group', async () => {
    const a = await graph(db, COMPANY_A.id);
    const b = await graph(db, COMPANY_B.id);
    await link(db, COMPANY_A.id, a.productId, a.groupId); // control
    await expectRejectedBy(/catalogue_product_modifier_group_company_id_product_id_fkey/, () =>
      link(db, COMPANY_A.id, b.productId, a.groupId),
    );
    await expectRejectedBy(/catalogue_product_modifier_group_company_id_group_id_fkey/, () =>
      link(db, COMPANY_A.id, a.productId, b.groupId),
    );
  });

  it('a link row cannot be inserted twice; it is archived, not deleted (AC-4, AC-6)', async () => {
    const a = await graph(db, COMPANY_A.id);
    await link(db, COMPANY_A.id, a.productId, a.groupId);
    await expectRejectedBy(/catalogue_product_modifier_group_pkey/, () =>
      link(db, COMPANY_A.id, a.productId, a.groupId, { sort_order: 1 }),
    );
    const cols = await columnsOf(db, 'catalogue_product_modifier_group');
    expect(cols.map((c) => c.column_name)).toContain('archived_at');
  });

  it('every catalogue table carries company_id NOT NULL → company', async () => {
    for (const table of CATALOGUE_TABLES) {
      const cols = await columnsOf(db, table);
      const companyId = cols.find((c) => c.column_name === 'company_id');
      expect(companyId, table).toBeDefined();
      expect(companyId?.is_nullable, table).toBe('NO');
    }
    await expectRejectedBy(/catalogue_category_company_id_fkey/, () => category(db, randomUUID()));
  });
});

// ── AC-9: article ids ─────────────────────────────────────────────────────────────────────────────

describe('AC-9 — art_id / art_group_id format, and uniqueness per company', () => {
  const badShapes = (prefix: string): string[] => [
    `X${hex32()}`, // wrong prefix
    `${prefix.toLowerCase()}${hex32()}`, // lowercase prefix
    `${prefix}${hex32().toUpperCase()}`, // uppercase hex
    `${prefix}${hex32().slice(1)}`, // 31 hex
    `${prefix}${hex32()}0`, // 33 hex
    `${prefix}${hex32().slice(1)}g`, // non-hex
    `${prefix}-${hex32().slice(1)}`,
    '',
  ];

  it("category art_group_id must be 'G' + 32 lowercase hex", async () => {
    await category(db, COMPANY_A.id); // control
    for (const bad of [...badShapes('G'), `V${hex32()}`]) {
      await expectRejectedBy(/catalogue_category_art_group_id_check/, () =>
        category(db, COMPANY_A.id, { art_group_id: bad }),
      );
    }
  });

  it("variant art_id must be 'V' + 32 lowercase hex", async () => {
    const a = await graph(db, COMPANY_A.id);
    for (const bad of [...badShapes('V'), `M${hex32()}`, `G${hex32()}`]) {
      await expectRejectedBy(/catalogue_variant_art_id_check/, () =>
        variant(db, COMPANY_A.id, a.productId, [], { art_id: bad }),
      );
    }
  });

  it("option art_id must be 'M' + 32 lowercase hex", async () => {
    const a = await graph(db, COMPANY_A.id);
    for (const bad of [...badShapes('M'), `V${hex32()}`]) {
      await expectRejectedBy(/catalogue_modifier_option_art_id_check/, () =>
        option(db, COMPANY_A.id, a.groupId, { art_id: bad }),
      );
    }
  });

  it('a duplicate id in one company is refused; the same id in two companies is accepted', async () => {
    const a = await graph(db, COMPANY_A.id);
    const b = await graph(db, COMPANY_B.id);
    const productA2 = await product(db, COMPANY_A.id, a.categoryId, { name: 'Te' });

    const groupId = `G${hex32()}`;
    await category(db, COMPANY_A.id, { art_group_id: groupId });
    await category(db, COMPANY_B.id, { art_group_id: groupId });
    await expectRejectedBy(/catalogue_category_company_id_art_group_id_key/, () =>
      category(db, COMPANY_A.id, { art_group_id: groupId }),
    );

    const variantArt = `V${hex32()}`;
    await variant(db, COMPANY_A.id, productA2, [], { art_id: variantArt });
    await variant(db, COMPANY_B.id, b.productId, [], { art_id: variantArt });
    const productA3 = await product(db, COMPANY_A.id, a.categoryId, { name: 'Kakao' });
    await expectRejectedBy(/catalogue_variant_company_id_art_id_key/, () =>
      variant(db, COMPANY_A.id, productA3, [], { art_id: variantArt }),
    );

    const optionArt = `M${hex32()}`;
    await option(db, COMPANY_A.id, a.groupId, { art_id: optionArt });
    await option(db, COMPANY_B.id, b.groupId, { art_id: optionArt });
    await expectRejectedBy(/catalogue_modifier_option_company_id_art_id_key/, () =>
      option(db, COMPANY_A.id, a.groupId, { art_id: optionArt, name: 'Soja' }),
    );
  });

  it('an archived row keeps its art_id reserved', async () => {
    const a = await graph(db, COMPANY_A.id);
    const artId = `V${hex32()}`;
    const productA2 = await product(db, COMPANY_A.id, a.categoryId, { name: 'Te' });
    await variant(db, COMPANY_A.id, productA2, [], { art_id: artId, archived_at: new Date() });
    const productA3 = await product(db, COMPANY_A.id, a.categoryId, { name: 'Te' });
    await expectRejectedBy(/catalogue_variant_company_id_art_id_key/, () =>
      variant(db, COMPANY_A.id, productA3, [], { art_id: artId }),
    );
  });
});

// ── AC-10: VAT class codes ────────────────────────────────────────────────────────────────────────

describe("AC-10 — vat_code is '1' or '0' only", () => {
  it("product: defaults to '1', accepts '0', refuses '2', '' and '25'", async () => {
    const categoryId = await category(db, COMPANY_A.id);
    const id = await product(db, COMPANY_A.id, categoryId);
    const rows = await db.query<{ vat_code: string }>('SELECT vat_code FROM catalogue_product WHERE id = $1', [id]);
    expect(rows[0]?.vat_code).toBe('1');
    await product(db, COMPANY_A.id, categoryId, { vat_code: '0' });
    for (const bad of ['2', '', '25']) {
      await expectRejectedBy(/catalogue_product_vat_code_check/, () =>
        product(db, COMPANY_A.id, categoryId, { vat_code: bad }),
      );
    }
    await expect(product(db, COMPANY_A.id, categoryId, { vat_code: null })).rejects.toThrow(/not-null|null value/);
  });

  it("variant override: NULL (inherit), '1' and '0' accepted, '2' refused", async () => {
    const a = await graph(db, COMPANY_A.id);
    const p2 = await product(db, COMPANY_A.id, a.categoryId, { name: 'P2' });
    const p3 = await product(db, COMPANY_A.id, a.categoryId, { name: 'P3' });
    const p4 = await product(db, COMPANY_A.id, a.categoryId, { name: 'P4' });
    await variant(db, COMPANY_A.id, p2, [], { vat_code: null });
    await variant(db, COMPANY_A.id, p3, [], { vat_code: '1' });
    await variant(db, COMPANY_A.id, p4, [], { vat_code: '0' });
    await expectRejectedBy(/catalogue_variant_vat_code_check/, () =>
      variant(db, COMPANY_A.id, a.productId, [], { vat_code: '2' }),
    );
  });
});

// ── AC-3: axes and variants ───────────────────────────────────────────────────────────────────────

describe('AC-3 — at most three axes; one variant per value combination', () => {
  it('axis_position 1..3 accepted; 0 and 4 refused; a duplicate position refused', async () => {
    const categoryId = await category(db, COMPANY_A.id);
    const productId = await product(db, COMPANY_A.id, categoryId);
    await axis(db, COMPANY_A.id, productId, 1);
    await axis(db, COMPANY_A.id, productId, 2);
    await axis(db, COMPANY_A.id, productId, 3);
    for (const bad of [0, 4]) {
      await expectRejectedBy(/catalogue_option_axis_axis_position_check/, () =>
        axis(db, COMPANY_A.id, productId, bad),
      );
    }
    await expectRejectedBy(/catalogue_option_axis_product_id_axis_position_key/, () =>
      axis(db, COMPANY_A.id, productId, 2, { name: 'Anden' }),
    );
  });

  it('a duplicate all-NULL base variant is refused (the NULLS NOT DISTINCT probe)', async () => {
    const categoryId = await category(db, COMPANY_A.id);
    const productId = await product(db, COMPANY_A.id, categoryId);
    await variant(db, COMPANY_A.id, productId, []);
    await expectRejectedBy(/catalogue_variant_product_id_axis_value_1_id\w*_key/, () =>
      variant(db, COMPANY_A.id, productId, []),
    );
  });

  it('a duplicate axis-value tuple is refused, including one with trailing NULLs', async () => {
    const a = await graph(db, COMPANY_A.id); // has variant [valueId]
    await expectRejectedBy(/catalogue_variant_product_id_axis_value_1_id\w*_key/, () =>
      variant(db, COMPANY_A.id, a.productId, [a.valueId]),
    );
    const axis2 = await axis(db, COMPANY_A.id, a.productId, 2);
    const v2 = await axisValue(db, COMPANY_A.id, axis2, { name: 'Hvid' });
    await variant(db, COMPANY_A.id, a.productId, [a.valueId, v2]); // distinct tuple: accepted
    await expectRejectedBy(/catalogue_variant_product_id_axis_value_1_id\w*_key/, () =>
      variant(db, COMPANY_A.id, a.productId, [a.valueId, v2]),
    );
  });

  it("T4's grid: 3 × 2 combinations make 6 variants with 6 distinct art_ids", async () => {
    const categoryId = await category(db, COMPANY_A.id);
    const productId = await product(db, COMPANY_A.id, categoryId, { name: 'T-shirt' });
    const size = await axis(db, COMPANY_A.id, productId, 1);
    const colour = await axis(db, COMPANY_A.id, productId, 2, { name: 'Farve' });
    const sizes = [await axisValue(db, COMPANY_A.id, size, { name: 'S' }), await axisValue(db, COMPANY_A.id, size, { name: 'M' }), await axisValue(db, COMPANY_A.id, size, { name: 'L' })];
    const colours = [await axisValue(db, COMPANY_A.id, colour, { name: 'sort' }), await axisValue(db, COMPANY_A.id, colour, { name: 'hvid' })];
    for (const s of sizes) for (const c of colours) await variant(db, COMPANY_A.id, productId, [s, c]);
    const rows = await db.query<{ art_id: string }>('SELECT art_id FROM catalogue_variant WHERE product_id = $1', [productId]);
    expect(rows.length).toBe(6);
    expect(new Set(rows.map((r) => r.art_id)).size).toBe(6);
  });

  it('axis_value_2 without _1, and _3 without _2, are refused', async () => {
    const a = await graph(db, COMPANY_A.id);
    const axis2 = await axis(db, COMPANY_A.id, a.productId, 2);
    const v2 = await axisValue(db, COMPANY_A.id, axis2);
    const axis3 = await axis(db, COMPANY_A.id, a.productId, 3);
    const v3 = await axisValue(db, COMPANY_A.id, axis3);
    await expectRejectedBy(/catalogue_variant_check/, () => variant(db, COMPANY_A.id, a.productId, [null, v2]));
    await expectRejectedBy(/catalogue_variant_check/, () => variant(db, COMPANY_A.id, a.productId, [a.valueId, null, v3]));
    await expectRejectedBy(/catalogue_variant_check/, () => variant(db, COMPANY_A.id, a.productId, [null, null, v3]));
    await variant(db, COMPANY_A.id, a.productId, [a.valueId, v2, v3]); // control
  });
});

// ── AC-5, AC-7, AC-8: price history ───────────────────────────────────────────────────────────────

describe('AC-7/AC-8 — price and delta history rows', () => {
  it('a negative variant price is refused; 0 is accepted (D-160)', async () => {
    const a = await graph(db, COMPANY_A.id);
    await variantPrice(db, COMPANY_A.id, a.variantId, { amount_incl_minor: 0n });
    await expectRejectedBy(/catalogue_variant_price_amount_incl_minor_check/, () =>
      variantPrice(db, COMPANY_A.id, a.variantId, { amount_incl_minor: -1n }),
    );
  });

  it('a negative option delta is refused; 0 is accepted (AC-5)', async () => {
    const a = await graph(db, COMPANY_A.id);
    await optionPrice(db, COMPANY_A.id, a.optionId, { amount_incl_minor: 0n });
    await expectRejectedBy(/catalogue_option_price_amount_incl_minor_check/, () =>
      optionPrice(db, COMPANY_A.id, a.optionId, { amount_incl_minor: -1n }),
    );
  });

  it("currency defaults to 'DKK' and 'EUR' is refused, on both price tables", async () => {
    const a = await graph(db, COMPANY_A.id);
    await variantPrice(db, COMPANY_A.id, a.variantId);
    await optionPrice(db, COMPANY_A.id, a.optionId);
    const v = await db.query<{ currency: string }>('SELECT currency FROM catalogue_variant_price');
    const o = await db.query<{ currency: string }>('SELECT currency FROM catalogue_option_price');
    expect(v[0]?.currency).toBe('DKK');
    expect(o[0]?.currency).toBe('DKK');
    await expectRejectedBy(/catalogue_variant_price_currency_check/, () =>
      variantPrice(db, COMPANY_A.id, a.variantId, { currency: 'EUR' }),
    );
    await expectRejectedBy(/catalogue_option_price_currency_check/, () =>
      optionPrice(db, COMPANY_A.id, a.optionId, { currency: 'EUR' }),
    );
  });

  it('seq is a bigint identity, increasing in insert order, and refuses an explicit value', async () => {
    const a = await graph(db, COMPANY_A.id);
    for (const amount of [4200n, 4500n, 4500n]) {
      await variantPrice(db, COMPANY_A.id, a.variantId, { amount_incl_minor: amount });
    }
    const rows = await db.query<{ seq: bigint; amount_incl_minor: bigint }>(
      'SELECT seq, amount_incl_minor FROM catalogue_variant_price WHERE variant_id = $1 ORDER BY seq',
      [a.variantId],
    );
    expect(rows.map((r) => typeof r.seq)).toEqual(['bigint', 'bigint', 'bigint']);
    expect(rows.map((r) => r.amount_incl_minor)).toEqual([4200n, 4500n, 4500n]);
    expect((rows[1]?.seq ?? 0n) > (rows[0]?.seq ?? 0n)).toBe(true);
    expect((rows[2]?.seq ?? 0n) > (rows[1]?.seq ?? 0n)).toBe(true);
    await expect(variantPrice(db, COMPANY_A.id, a.variantId, { seq: 999n })).rejects.toThrow(/GENERATED ALWAYS|cannot insert/i);
  });
});

// ── AC-4: modifier group rule ─────────────────────────────────────────────────────────────────────

describe('AC-4 — min/max rule held by the database', () => {
  it.each([
    [0, null],
    [1, 1],
    [0, 3],
    [0, 1],
    [2, 5],
    [3, null],
  ])('accepts (min %s, max %s)', async (min, max) => {
    await group(db, COMPANY_A.id, { min_select: min, max_select: max });
  });

  it.each([
    [-1, null, /catalogue_modifier_group_min_select_check/],
    [-1, 1, /catalogue_modifier_group_min_select_check/],
    [2, 1, /catalogue_modifier_group_check/],
    [0, 0, /catalogue_modifier_group_check/],
  ])('refuses (min %s, max %s)', async (min, max, constraint) => {
    await expectRejectedBy(constraint, () => group(db, COMPANY_A.id, { min_select: min, max_select: max }));
  });

  it('min defaults to 0 and max to NULL (unbounded)', async () => {
    const id = randomUUID();
    await insert(db, 'catalogue_modifier_group', { id, company_id: COMPANY_A.id, name: 'Ekstra' });
    const rows = await db.query<{ min_select: number; max_select: number | null }>(
      'SELECT min_select, max_select FROM catalogue_modifier_group WHERE id = $1',
      [id],
    );
    expect(rows[0]).toEqual({ min_select: 0, max_select: null });
  });
});

// ── Names ─────────────────────────────────────────────────────────────────────────────────────────

describe('name length bounds (D-165)', () => {
  it('80-character tables: 80 accepted, 0 and 81 refused', async () => {
    const a = await graph(db, COMPANY_A.id);
    const cases: [RegExp, (name: string) => Promise<unknown>][] = [
      [/catalogue_category_name_check/, (name) => category(db, COMPANY_A.id, { name })],
      [/catalogue_product_name_check/, (name) => product(db, COMPANY_A.id, a.categoryId, { name })],
      [/catalogue_modifier_group_name_check/, (name) => group(db, COMPANY_A.id, { name })],
      [/catalogue_modifier_option_name_check/, (name) => option(db, COMPANY_A.id, a.groupId, { name })],
    ];
    for (const [constraint, make] of cases) {
      await make('x'.repeat(80));
      await expectRejectedBy(constraint, () => make(''));
      await expectRejectedBy(constraint, () => make('x'.repeat(81)));
    }
  });

  it('40-character tables (axis, axis value): 40 accepted, 0 and 41 refused', async () => {
    const a = await graph(db, COMPANY_A.id);
    await axis(db, COMPANY_A.id, a.productId, 2, { name: 'x'.repeat(40) });
    await expectRejectedBy(/catalogue_option_axis_name_check/, () => axis(db, COMPANY_A.id, a.productId, 3, { name: '' }));
    await expectRejectedBy(/catalogue_option_axis_name_check/, () =>
      axis(db, COMPANY_A.id, a.productId, 3, { name: 'x'.repeat(41) }),
    );
    await axisValue(db, COMPANY_A.id, a.axisId, { name: 'y'.repeat(40) });
    await expectRejectedBy(/catalogue_axis_value_name_check/, () => axisValue(db, COMPANY_A.id, a.axisId, { name: '' }));
    await expectRejectedBy(/catalogue_axis_value_name_check/, () =>
      axisValue(db, COMPANY_A.id, a.axisId, { name: 'y'.repeat(41) }),
    );
  });

  it('counts characters, not bytes: 80 multi-byte characters fit', async () => {
    await category(db, COMPANY_A.id, { name: 'ø'.repeat(80) });
  });

  it('a negative sort_order is refused', async () => {
    await expectRejectedBy(/catalogue_category_sort_order_check/, () => category(db, COMPANY_A.id, { sort_order: -1 }));
  });
});

// ── Column-level scans (AC-7, AC-12) ──────────────────────────────────────────────────────────────

interface ColumnInfo {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
}

async function columnsOf(db: Db, table?: string): Promise<ColumnInfo[]> {
  return db.query<ColumnInfo>(
    `SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name LIKE 'catalogue\\_%' ${table === undefined ? '' : 'AND table_name = $1'}
      ORDER BY table_name, ordinal_position`,
    table === undefined ? [] : [table],
  );
}

describe('column scans', () => {
  it('the scan reads every catalogue table (guards against a vacuous pass)', async () => {
    const tables = new Set((await columnsOf(db)).map((c) => c.table_name));
    expect([...tables].sort()).toEqual([...CATALOGUE_TABLES]);
  });

  it('AC-12/AC-7 — no location column and no ex-VAT column in any catalogue table', async () => {
    const offending = (await columnsOf(db))
      .filter((c) => /location|_ex(_|$)|excl/.test(c.column_name))
      .map((c) => `${c.table_name}.${c.column_name}`);
    expect(offending).toEqual([]);
  });

  it('AC-7 — no real, double, float or numeric column in any catalogue table', async () => {
    const offending = (await columnsOf(db))
      .filter((c) => /real|double|float|numeric/i.test(c.data_type))
      .map((c) => `${c.table_name}.${c.column_name}: ${c.data_type}`);
    expect(offending).toEqual([]);
  });

  it('money columns are bigint', async () => {
    const money = (await columnsOf(db)).filter((c) => c.column_name === 'amount_incl_minor');
    expect(money.map((c) => `${c.table_name}:${c.data_type}`)).toEqual([
      'catalogue_option_price:bigint',
      'catalogue_variant_price:bigint',
    ]);
  });
});
