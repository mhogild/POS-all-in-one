/**
 * Item 5 build unit S-U1a — employee master data (`.planning/staff-authority/PLAN.md` §2, §2.5;
 * SPEC AC-1, AC-2, AC-3's trigger half; decisions D-450…D-455, D-463, D-464).
 *
 * The migration is found by its `_employee_master_data.sql` suffix, NEVER by number: it is numbered
 * at integration (LANES R-2) and a renumber must not touch this file.
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, Postgres 17 in CI. Privilege
 * semantics (AC-3's column grant) are proved in `role-separation.test.ts`; this file proves the
 * columns, the CHECKs, the refusal of a populated database, idempotence, and the immutability
 * trigger — which holds for the OWNER too (ENABLE ALWAYS), so it is exercised on the owner handle,
 * the one principal no column grant stops. On a PGlite till that owner is a superuser who can drop
 * the trigger (D-186): the trigger is a control there, not a guarantee.
 *
 * Every name below is synthetic (SPEC AC-14).
 */
import { copyFile, mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import { closeTestHandles, freshTestDb, IS_POSTGRES_LEG, openTestHandles } from '../support/db-handles';
import { resetPublicSchema } from '../support/reset-schema';

const LEG = IS_POSTGRES_LEG ? 'Postgres' : 'PGlite';
const SUFFIX = '_employee_master_data.sql';
const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations/', import.meta.url));

const ID = {
  company: '018f7a00-0005-7000-8000-000000000001',
  otherCompany: '018f7a00-0005-7000-8000-000000000002',
  employee: '018f7a00-0005-7000-8000-000000000011',
  employee2: '018f7a00-0005-7000-8000-000000000012',
  other: '018f7a00-0005-7000-8000-000000000013',
} as const;

const NEW_COLUMNS = ['deactivated_at', 'first_name', 'role', 'sur_name'] as const;

afterEach(async () => {
  await closeTestHandles();
});

async function migrationFile(): Promise<string> {
  const matches = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(SUFFIX));
  expect(matches, `exactly one migration ending ${SUFFIX}`).toHaveLength(1);
  return matches[0] as string;
}

async function migrationSql(): Promise<string> {
  return readFile(join(MIGRATIONS_DIR, await migrationFile()), 'utf8');
}

/** A database migrated through every migration BEFORE this unit's, and no further (byte-identical copies). */
async function dbBeforeThisMigration(): Promise<{ db: DbDriver; version: string }> {
  const file = await migrationFile();
  const earlier = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql') && f < file).sort();
  const dir = await mkdtemp(join(tmpdir(), 'pos-before-employee-master-data-'));
  for (const f of earlier) await copyFile(join(MIGRATIONS_DIR, f), join(dir, f));
  const { owner: db } = await openTestHandles();
  await resetPublicSchema(db);
  await migrate(db, dir);
  return { db, version: file.replace(/\.sql$/, '') };
}

async function seedCompanies(db: Db): Promise<void> {
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3), ($4, $5, $6)', [
    ID.company,
    '15150005',
    'TEST-ONLY S-U1a ApS',
    ID.otherCompany,
    '15150006',
    'TEST-ONLY S-U1a Anden ApS',
  ]);
}

interface EmployeeInput {
  readonly id?: string;
  readonly empId?: string;
  readonly firstName?: string | null;
  readonly surName?: string | null;
  readonly role?: string;
}

/** Inserts one employee; an omitted name/role column is left out of the column list entirely. */
async function insertEmployee(db: Db, input: EmployeeInput = {}): Promise<unknown[]> {
  const columns = ['id', 'company_id', 'emp_id'];
  const values: unknown[] = [input.id ?? ID.employee, ID.company, input.empId ?? '1002'];
  if (input.firstName !== undefined) {
    columns.push('first_name');
    values.push(input.firstName);
  }
  if (input.surName !== undefined) {
    columns.push('sur_name');
    values.push(input.surName);
  }
  if (input.role !== undefined) {
    columns.push('role');
    values.push(input.role);
  }
  const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
  return db.query(`INSERT INTO employee (${columns.join(', ')}) VALUES (${placeholders})`, values);
}

const valid = (overrides: EmployeeInput = {}): EmployeeInput => ({
  firstName: 'Test',
  surName: 'Medarbejder-1002',
  ...overrides,
});

async function errorOf(attempt: () => Promise<unknown>): Promise<{ code?: unknown; message?: unknown } | undefined> {
  return attempt().then(
    () => undefined,
    (e: unknown) => e as { code?: unknown; message?: unknown },
  );
}

async function expectCode(code: string, attempt: () => Promise<unknown>, label: string): Promise<string> {
  const error = await errorOf(attempt);
  expect(error, `${label}: must be refused`).toBeDefined();
  expect(String(error?.code), `${label}: ${String(error?.message)}`).toBe(code);
  return String(error?.message);
}

async function employeeColumns(db: Db) {
  return db.query<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
    `SELECT column_name, data_type, is_nullable, column_default
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'employee'
      ORDER BY column_name`,
  );
}

async function employeeRows(db: Db): Promise<string[]> {
  const rows = await db.query<{ r: string }>('SELECT row_to_json(e)::text AS r FROM employee e ORDER BY id');
  return rows.map((row) => row.r);
}

async function recorded(db: Db, version: string): Promise<boolean> {
  const rows = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM schema_migrations WHERE version = $1', [
    version,
  ]);
  return rows[0]?.n === 1;
}

async function employeeTrigger(db: Db): Promise<string[]> {
  const rows = await db.query<{ tgname: string; tgenabled: string }>(
    `SELECT t.tgname, t.tgenabled::text AS tgenabled
       FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE NOT t.tgisinternal AND n.nspname = 'public' AND c.relname = 'employee'
      ORDER BY t.tgname`,
  );
  return rows.map((r) => `${r.tgname}|${r.tgenabled}`);
}

// ---------------------------------------------------------------------------------------------------

describe(`AC-1 — the four employee columns [${LEG}]`, () => {
  it('first_name, sur_name, role NOT NULL; role defaults to staff; deactivated_at nullable; 0001 columns unchanged', async () => {
    const { owner } = await freshTestDb();
    const columns = await employeeColumns(owner);
    const byName = new Map(columns.map((c) => [c.column_name, c]));

    expect(columns.map((c) => c.column_name)).toEqual(
      ['company_id', 'created_at', 'deactivated_at', 'emp_id', 'first_name', 'id', 'name', 'role', 'sur_name'],
    );
    expect(byName.get('first_name')).toMatchObject({ data_type: 'text', is_nullable: 'NO', column_default: null });
    expect(byName.get('sur_name')).toMatchObject({ data_type: 'text', is_nullable: 'NO', column_default: null });
    expect(byName.get('role')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
    expect(String(byName.get('role')?.column_default)).toMatch(/^'staff'(::text)?$/);
    expect(byName.get('deactivated_at')).toMatchObject({
      data_type: 'timestamp with time zone',
      is_nullable: 'YES',
      column_default: null,
    });
    // `created_at` is the SAF-T entry instant (D-450) and is unchanged; `name` is kept, deprecated (D-454).
    expect(byName.get('created_at')).toMatchObject({ data_type: 'timestamp with time zone', is_nullable: 'NO' });
    expect(String(byName.get('created_at')?.column_default)).toMatch(/now\(\)/);
    expect(byName.get('name')).toMatchObject({ data_type: 'text', is_nullable: 'YES' });
  });

  it('a valid insert (as the app) gets role staff, deactivated_at NULL and a created_at stamp', async () => {
    const { app } = await freshTestDb();
    await seedCompanies(app);
    await insertEmployee(app, valid());
    const rows = await app.query<{ first_name: string; sur_name: string; role: string; deactivated_at: unknown; stamped: boolean }>(
      'SELECT first_name, sur_name, role, deactivated_at, created_at IS NOT NULL AS stamped FROM employee',
    );
    expect(rows).toEqual([
      { first_name: 'Test', sur_name: 'Medarbejder-1002', role: 'staff', deactivated_at: null, stamped: true },
    ]);
    await insertEmployee(app, valid({ id: ID.employee2, empId: '1003', surName: 'Medarbejder-1003', role: 'manager' }));
    const roles = await app.query<{ role: string }>('SELECT role FROM employee ORDER BY emp_id');
    expect(roles.map((r) => r.role)).toEqual(['staff', 'manager']);
  });

  it('re-executing the raw file on a migrated database is a no-op (columns, rows, trigger state)', async () => {
    const { owner } = await freshTestDb();
    await seedCompanies(owner);
    await insertEmployee(owner, valid());
    const columnsBefore = await employeeColumns(owner);
    const rowsBefore = await employeeRows(owner);
    const sql = await migrationSql();

    await owner.query(sql);
    await owner.query(sql);

    expect(await employeeColumns(owner)).toEqual(columnsBefore);
    expect(await employeeRows(owner)).toEqual(rowsBefore);
    // CREATE OR REPLACE TRIGGER resets tgenabled; the trailing ENABLE ALWAYS must put it back each time.
    expect(await employeeTrigger(owner)).toEqual(['employee_immutable_columns|A']);
    // The CHECKs were not duplicated by the re-apply: still exactly one per new column.
    const checks = await owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_constraint
        WHERE conrelid = 'public.employee'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) ~ '(first_name|sur_name|role)'`,
    );
    expect(checks[0]?.n).toBe(3);
  });

  it('the migration runner skips it on a second run, and records it once', async () => {
    const { owner } = await freshTestDb();
    const version = (await migrationFile()).replace(/\.sql$/, '');
    const second = await migrate(owner);
    expect(second.find((m) => m.version === version)).toEqual({ version, skipped: true });
    expect(await recorded(owner, version)).toBe(true);
  });
});

describe(`AC-2 — the database refuses an invalid employee [${LEG}]`, () => {
  it('refuses a missing first_name or sur_name (23502), even with everything else valid', async () => {
    const { app } = await freshTestDb();
    await seedCompanies(app);
    await expectCode('23502', () => insertEmployee(app, { surName: 'Medarbejder-1002' }), 'no first_name');
    await expectCode('23502', () => insertEmployee(app, { firstName: 'Test' }), 'no sur_name');
    await expectCode('23502', () => insertEmployee(app, valid({ firstName: null })), 'NULL first_name');
    await expectCode('23502', () => insertEmployee(app, valid({ surName: null })), 'NULL sur_name');
    expect(await employeeRows(app)).toEqual([]);
  });

  it("refuses '' names, a 51-char first_name, a 101-char sur_name and role 'owner' (23514)", async () => {
    const { app } = await freshTestDb();
    await seedCompanies(app);
    const cases: readonly [string, EmployeeInput][] = [
      ["first_name ''", valid({ firstName: '' })],
      ["sur_name ''", valid({ surName: '' })],
      ['first_name 51 chars', valid({ firstName: 'T'.repeat(51) })],
      ['sur_name 101 chars', valid({ surName: 'M'.repeat(101) })],
      ["role 'owner'", valid({ role: 'owner' })],
      ["role ''", valid({ role: '' })],
      ["role 'Staff' (case matters)", valid({ role: 'Staff' })],
    ];
    for (const [label, input] of cases) {
      await expectCode('23514', () => insertEmployee(app, input), label);
    }
    expect(await employeeRows(app)).toEqual([]);
  });

  it('accepts the boundaries: 1 and 50 chars of first_name, 1 and 100 of sur_name, counted in characters', async () => {
    const { app } = await freshTestDb();
    await seedCompanies(app);
    await insertEmployee(app, valid({ id: ID.employee, empId: '1', firstName: 'T', surName: 'M' }));
    // 'Ø' is two UTF-8 bytes: the bound is char_length, so 50 of them fit.
    await insertEmployee(app, valid({ id: ID.employee2, empId: '2', firstName: 'Ø'.repeat(50), surName: 'Å'.repeat(100) }));
    expect(await employeeRows(app)).toHaveLength(2);
  });
});

describe(`AC-1/D-451 — a database already holding an employee refuses the migration; nothing is backfilled [${LEG}]`, () => {
  it('REFUSES (23502 on first_name), rolls the whole file back, does not record the version, leaves the row as it was', async () => {
    const { db, version } = await dbBeforeThisMigration();
    await seedCompanies(db);
    await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1, $2, $3)', [ID.employee, ID.company, '1002']);
    const before = await employeeRows(db);
    const columnsBefore = await employeeColumns(db);

    const message = await expectCode('23502', () => migrate(db), 'migrate over a populated employee table');
    expect(message).toMatch(/first_name/);

    expect(await recorded(db, version)).toBe(false);
    expect(await employeeRows(db)).toEqual(before);
    expect(await employeeColumns(db)).toEqual(columnsBefore);
    expect((await employeeColumns(db)).map((c) => c.column_name)).not.toEqual(expect.arrayContaining([...NEW_COLUMNS]));
    expect(await employeeTrigger(db)).toEqual([]);
  });

  it('MIGRATES the same database when it holds no employee row', async () => {
    const { db, version } = await dbBeforeThisMigration();
    await seedCompanies(db);
    await migrate(db);
    expect(await recorded(db, version)).toBe(true);
    expect((await employeeColumns(db)).map((c) => c.column_name)).toEqual(expect.arrayContaining([...NEW_COLUMNS]));
  });
});

describe(`D-463 — the immutability trigger (exercised as the OWNER, whom no column grant stops) [${LEG}]`, () => {
  async function seeded(): Promise<Db> {
    const { owner } = await freshTestDb();
    await seedCompanies(owner);
    await insertEmployee(owner, valid());
    return owner;
  }

  it("is installed once, ALWAYS-enabled ('A')", async () => {
    const owner = await seeded();
    expect(await employeeTrigger(owner)).toEqual(['employee_immutable_columns|A']);
  });

  it('refuses a change to id, company_id, emp_id, created_at or name (P0001); the row is unchanged', async () => {
    const owner = await seeded();
    const before = await employeeRows(owner);
    const attempts: readonly [string, string, unknown[]][] = [
      ['id', 'UPDATE employee SET id = $1', [ID.other]],
      ['company_id', 'UPDATE employee SET company_id = $1', [ID.otherCompany]],
      ['emp_id', "UPDATE employee SET emp_id = '9999'", []],
      ['created_at', "UPDATE employee SET created_at = created_at - interval '1 day'", []],
      ['name (deprecated, 0001)', "UPDATE employee SET name = 'Test Navn'", []],
    ];
    for (const [label, sql, params] of attempts) {
      const message = await expectCode('P0001', () => owner.query(sql, params), label);
      expect(message).toMatch(/immutable \(D-463\)/);
    }
    expect(await employeeRows(owner)).toEqual(before);
  });

  it('accepts a change to first_name, sur_name and role, and a no-op SET of an immutable column', async () => {
    const owner = await seeded();
    await owner.query("UPDATE employee SET first_name = 'Test2', sur_name = 'Medarbejder-Ny', role = 'manager'");
    await owner.query('UPDATE employee SET emp_id = emp_id, created_at = created_at, name = name');
    const rows = await owner.query<{ first_name: string; sur_name: string; role: string; emp_id: string }>(
      'SELECT first_name, sur_name, role, emp_id FROM employee',
    );
    expect(rows).toEqual([{ first_name: 'Test2', sur_name: 'Medarbejder-Ny', role: 'manager', emp_id: '1002' }]);
  });

  it('deactivated_at is one-way: NULL → an instant once; re-stamping the same instant is a no-op; clearing or moving it is refused', async () => {
    const owner = await seeded();
    await owner.query("UPDATE employee SET deactivated_at = '2026-10-10T08:00:00Z'");
    const stamped = await employeeRows(owner);

    await owner.query("UPDATE employee SET deactivated_at = '2026-10-10T08:00:00Z'"); // same instant
    await owner.query("UPDATE employee SET deactivated_at = '2026-10-10T10:00:00+02:00'"); // same instant, other offset
    expect(await employeeRows(owner)).toEqual(stamped);

    const cleared = await expectCode('P0001', () => owner.query('UPDATE employee SET deactivated_at = NULL'), 'clear');
    expect(cleared).toMatch(/deactivated_at is set once/);
    await expectCode('P0001', () => owner.query("UPDATE employee SET deactivated_at = '2026-10-11T08:00:00Z'"), 'move later');
    await expectCode('P0001', () => owner.query("UPDATE employee SET deactivated_at = '2026-10-09T08:00:00Z'"), 'move earlier');
    expect(await employeeRows(owner)).toEqual(stamped);

    // The DB does not forbid editing a deactivated employee's names; `src/staff` does (S-U1b, AC-6).
    await owner.query("UPDATE employee SET sur_name = 'Medarbejder-Fratraadt'");
  });
});

describe('D-464 — the grants block refuses when pos_owner exists but pos_app does not', () => {
  // A dedicated in-process PGlite cluster, so creating a role touches nothing else. On the Postgres
  // leg both roles are provisioned cluster-wide and pos_app cannot be removed for one test: named skip.
  it.skipIf(IS_POSTGRES_LEG)('raises P0001 naming provision, and changes no privilege [PGlite only]', async () => {
    const db = await createDb('');
    try {
      await migrate(db); // no roles yet: every grants block NOTICEs and returns
      await db.query('CREATE ROLE pos_owner NOLOGIN');
      const sql = await migrationSql();
      const message = await expectCode('P0001', () => db.query(sql), 'grants block without pos_app');
      expect(message).toMatch(/pos_owner exists but pos_app does not/);
    } finally {
      await db.close();
    }
  });
});
