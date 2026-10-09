/**
 * U-C7 — AC-34: the presentation migration's DB-level guarantees (RECONCILE-PROTO §6.1, D-381).
 *
 * The migration is located by its `_catalogue_presentation.sql` SUFFIX, never by number: the number is
 * provisional until merge (LANES R-2), and a renumber must not touch this test.
 *
 * Every refusal is a REAL write the database rejects BY THE NAMED CONSTRAINT or index, next to a control
 * write that succeeds, as in `schema.test.ts`. Runs on whichever driver `DATABASE_URL` selects: PGlite
 * locally, real Postgres 17 in CI (where the rows are written as `pos_app`, via table-level INSERT).
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Db } from '../../src/db/port';
import { ownerFor } from '../support/db-handles';
import { CATALOGUE_TABLES, catalogueDb, closeAll, COMPANY_A } from './support/db';

afterEach(closeAll);

const MIGRATIONS_DIR = new URL('../../db/migrations/', import.meta.url);

function presentationMigrationFile(): string {
  const matches = readdirSync(MIGRATIONS_DIR).filter((name) => /_catalogue_presentation\.sql$/.test(name));
  if (matches.length !== 1) {
    throw new Error(`expected exactly one *_catalogue_presentation.sql in db/migrations/, found ${JSON.stringify(matches)}`);
  }
  return matches[0] as string;
}

const SQL = readFileSync(new URL(presentationMigrationFile(), MIGRATIONS_DIR), 'utf8');

/** The migration with whole-line `--` comments removed. */
const CODE = SQL.split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const GRANTS = /DO \$grants\$([\s\S]*?)\$grants\$;/.exec(CODE)?.[1] ?? '';
const DDL = CODE.replace(/DO \$grants\$[\s\S]*?\$grants\$;/, '');

const hex32 = (): string => randomUUID().replace(/-/g, '');

async function expectRejectedBy(constraint: RegExp, fn: () => Promise<unknown>): Promise<void> {
  await expect(fn()).rejects.toThrow(new RegExp(`constraint "${constraint.source}"`));
}

interface Graph { categoryId: string; productId: string; axisId: string; groupId: string }

async function graph(db: Db): Promise<Graph> {
  const categoryId = randomUUID();
  const productId = randomUUID();
  const axisId = randomUUID();
  const groupId = randomUUID();
  const c = COMPANY_A.id;
  await db.query(
    'INSERT INTO catalogue_category (id, company_id, art_group_id, name, sort_order) VALUES ($1, $2, $3, $4, 0)',
    [categoryId, c, `G${hex32()}`, 'Kage'],
  );
  await db.query('INSERT INTO catalogue_product (id, company_id, category_id, name, sort_order) VALUES ($1, $2, $3, $4, 0)', [
    productId, c, categoryId, 'Latte',
  ]);
  await db.query('INSERT INTO catalogue_option_axis (id, company_id, product_id, name, axis_position) VALUES ($1, $2, $3, $4, 1)', [
    axisId, c, productId, 'Størrelse',
  ]);
  await db.query('INSERT INTO catalogue_modifier_group (id, company_id, name) VALUES ($1, $2, $3)', [groupId, c, 'Mælk']);
  return { categoryId, productId, axisId, groupId };
}

async function value(db: Db, axisId: string, over: Record<string, unknown> = {}): Promise<string> {
  const id = randomUUID();
  const row: Record<string, unknown> = { id, company_id: COMPANY_A.id, axis_id: axisId, name: `v${hex32().slice(0, 6)}`, sort_order: 0, ...over };
  const cols = Object.keys(row);
  await db.query(`INSERT INTO catalogue_axis_value (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
  return id;
}

async function option(db: Db, groupId: string, over: Record<string, unknown> = {}): Promise<string> {
  const id = randomUUID();
  const row: Record<string, unknown> = {
    id, company_id: COMPANY_A.id, group_id: groupId, art_id: `M${hex32()}`, name: 'Havre', sort_order: 0, ...over,
  };
  const cols = Object.keys(row);
  await db.query(`INSERT INTO catalogue_modifier_option (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
  return id;
}

let db: Db;
beforeEach(async () => {
  db = await catalogueDb();
});

describe('the presentation migration (static)', () => {
  it('is found by suffix', () => {
    expect(presentationMigrationFile()).toMatch(/^\d{4}_catalogue_presentation\.sql$/);
  });

  it('names only catalogue_* tables', () => {
    const named = [...CODE.matchAll(/\b(?:ALTER\s+TABLE|ON|INDEX\s+IF\s+NOT\s+EXISTS)\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]!);
    expect(named.length).toBeGreaterThan(10);
    for (const name of named) expect(name, name).toMatch(/^catalogue_/);
    // Exactly the five tables of RECONCILE-PROTO §6.1 are altered.
    const altered = [...new Set([...DDL.matchAll(/ALTER\s+TABLE\s+(\w+)/gi)].map((m) => m[1]!))].sort();
    expect(altered).toEqual([
      'catalogue_axis_value', 'catalogue_category', 'catalogue_modifier_group', 'catalogue_modifier_option', 'catalogue_product',
    ]);
  });

  it('is additive only: ADD COLUMN IF NOT EXISTS, two CREATE UNIQUE INDEX IF NOT EXISTS, one grants block', () => {
    const statements = DDL.split(';').map((s) => s.trim().replace(/\s+/g, ' ')).filter((s) => s !== '');
    for (const st of statements) {
      expect(st, st).toMatch(/^(ALTER TABLE catalogue_\w+ ADD COLUMN IF NOT EXISTS \w+ |CREATE UNIQUE INDEX IF NOT EXISTS \w+ ON catalogue_\w+ )/);
    }
    // Nine columns: short_label ×4, available ×2, is_default ×2, presentation ×1.
    expect(statements.filter((s) => s.startsWith('ALTER TABLE'))).toHaveLength(9);
    expect(statements.filter((s) => s.startsWith('CREATE UNIQUE INDEX'))).toHaveLength(2);
    expect(DDL).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|GRANT|REVOKE|RENAME|ALTER\s+COLUMN)\b/i);
    expect([...CODE.matchAll(/DO \$grants\$/g)]).toHaveLength(1);
  });

  it('grants column-level UPDATE on exactly the new mutable columns, and nothing on presentation (D-381)', () => {
    expect(GRANTS).toMatch(/pos_owner/);
    expect(GRANTS).toMatch(/RAISE EXCEPTION[\s\S]*ERRCODE = 'P0001'/);
    expect(GRANTS).not.toMatch(/\bDELETE\b|\bREVOKE\b|DEFAULT\s+PRIVILEGES|\bALTER\b|ALL\s+TABLES/i);
    const statements = [...GRANTS.matchAll(/\bGRANT\b[\s\S]+?;/gi)].map((m) => m[0]);
    // No GRANT names the presentation column (the NOTICE text says "presentation grants"; that is prose).
    for (const st of statements) expect(st, st).not.toMatch(/\bpresentation\b/i);
    const columnLevel = [...GRANTS.matchAll(/GRANT\s+UPDATE\s*\(([^)]*)\)\s+ON\s+(\w+)\s+TO\s+pos_app;/gi)];
    expect(columnLevel).toHaveLength(statements.length);
    const byTable = Object.fromEntries(columnLevel.map((m) => [m[2]!, m[1]!.split(',').map((c) => c.trim()).sort()]));
    expect(byTable).toEqual({
      catalogue_category: ['short_label'],
      catalogue_product: ['available', 'short_label'],
      catalogue_axis_value: ['is_default', 'short_label'],
      catalogue_modifier_option: ['available', 'is_default', 'short_label'],
    });
  });
});

describe('the presentation migration (DB)', () => {
  it('applies twice more as raw SQL after migrate, with no error and no row change', async () => {
    await graph(db);
    const owner = ownerFor(db);
    const counts = async (): Promise<bigint[]> => {
      const out: bigint[] = [];
      for (const t of CATALOGUE_TABLES) out.push((await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${t}`))[0]?.n ?? -1n);
      return out;
    };
    const before = await counts();
    await owner.query(SQL);
    await owner.query(SQL);
    expect(await counts()).toEqual(before);
  });

  it('adds the nine columns with their defaults, and existing rows read the defaults', async () => {
    const g = await graph(db);
    const v = await value(db, g.axisId);
    const o = await option(db, g.groupId);
    const [cat] = await db.query<{ short_label: string | null }>('SELECT short_label FROM catalogue_category WHERE id = $1', [g.categoryId]);
    const [prod] = await db.query<{ short_label: string | null; available: boolean }>(
      'SELECT short_label, available FROM catalogue_product WHERE id = $1', [g.productId],
    );
    const [val] = await db.query<{ short_label: string | null; is_default: boolean }>(
      'SELECT short_label, is_default FROM catalogue_axis_value WHERE id = $1', [v],
    );
    const [grp] = await db.query<{ presentation: string }>('SELECT presentation FROM catalogue_modifier_group WHERE id = $1', [g.groupId]);
    const [opt] = await db.query<{ short_label: string | null; available: boolean; is_default: boolean }>(
      'SELECT short_label, available, is_default FROM catalogue_modifier_option WHERE id = $1', [o],
    );
    expect([cat, prod, val, grp, opt]).toEqual([
      { short_label: null },
      { short_label: null, available: true },
      { short_label: null, is_default: false },
      { presentation: 'standard' },
      { short_label: null, available: true, is_default: false },
    ]);
  });

  it('short_label CHECKs: 12 (14 for product) accepted; empty and one over refused', async () => {
    const g = await graph(db);
    const c = COMPANY_A.id;
    // Control writes: at the bound, multi-byte characters counted as characters.
    await db.query('INSERT INTO catalogue_category (id, company_id, art_group_id, name, sort_order, short_label) VALUES ($1, $2, $3, $4, 1, $5)', [
      randomUUID(), c, `G${hex32()}`, 'X', 'ø'.repeat(12),
    ]);
    await db.query('INSERT INTO catalogue_product (id, company_id, category_id, name, sort_order, short_label) VALUES ($1, $2, $3, $4, 1, $5)', [
      randomUUID(), c, g.categoryId, 'X', 'ø'.repeat(14),
    ]);
    await value(db, g.axisId, { short_label: 'ø'.repeat(12) });
    await option(db, g.groupId, { short_label: 'ø'.repeat(12) });

    for (const bad of ['', 'x'.repeat(13)]) {
      await expectRejectedBy(/catalogue_category_short_label_check/, () =>
        db.query('INSERT INTO catalogue_category (id, company_id, art_group_id, name, sort_order, short_label) VALUES ($1, $2, $3, $4, 1, $5)', [
          randomUUID(), c, `G${hex32()}`, 'X', bad,
        ]),
      );
      await expectRejectedBy(/catalogue_axis_value_short_label_check/, () => value(db, g.axisId, { short_label: bad }));
      await expectRejectedBy(/catalogue_modifier_option_short_label_check/, () => option(db, g.groupId, { short_label: bad }));
    }
    for (const bad of ['', 'x'.repeat(15)]) {
      await expectRejectedBy(/catalogue_product_short_label_check/, () =>
        db.query('INSERT INTO catalogue_product (id, company_id, category_id, name, sort_order, short_label) VALUES ($1, $2, $3, $4, 1, $5)', [
          randomUUID(), c, g.categoryId, 'X', bad,
        ]),
      );
    }
  });

  it('presentation CHECK: standard and removal accepted, anything else refused', async () => {
    for (const ok of ['standard', 'removal']) {
      await db.query('INSERT INTO catalogue_modifier_group (id, company_id, name, presentation) VALUES ($1, $2, $3, $4)', [
        randomUUID(), COMPANY_A.id, 'G', ok,
      ]);
    }
    for (const bad of ['size', 'Removal', '']) {
      await expectRejectedBy(/catalogue_modifier_group_presentation_check/, () =>
        db.query('INSERT INTO catalogue_modifier_group (id, company_id, name, presentation) VALUES ($1, $2, $3, $4)', [
          randomUUID(), COMPANY_A.id, 'G', bad,
        ]),
      );
    }
  });

  it('a second default on one axis is refused by the partial unique index; other axes and non-defaults are not', async () => {
    const g = await graph(db);
    await value(db, g.axisId, { is_default: true });
    await value(db, g.axisId, { is_default: false });
    await value(db, g.axisId, { is_default: false });
    await expectRejectedBy(/catalogue_axis_value_one_default/, () => value(db, g.axisId, { is_default: true }));
    // Another axis of the same product has its own default.
    const otherAxis = randomUUID();
    await db.query('INSERT INTO catalogue_option_axis (id, company_id, product_id, name, axis_position) VALUES ($1, $2, $3, $4, 2)', [
      otherAxis, COMPANY_A.id, g.productId, 'Farve',
    ]);
    await value(db, otherAxis, { is_default: true });
  });

  it('a second default in one group is refused by the partial unique index', async () => {
    const g = await graph(db);
    await option(db, g.groupId, { is_default: true });
    await option(db, g.groupId, { is_default: false });
    await expectRejectedBy(/catalogue_modifier_option_one_default/, () => option(db, g.groupId, { is_default: true }));
    const other = randomUUID();
    await db.query('INSERT INTO catalogue_modifier_group (id, company_id, name) VALUES ($1, $2, $3)', [other, COMPANY_A.id, 'Ekstra']);
    await option(db, other, { is_default: true });
  });
});
