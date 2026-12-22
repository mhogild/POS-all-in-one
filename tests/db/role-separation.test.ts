/**
 * AC-O4-7 — role separation. O-4 unit 2 (U-O4-2), `.planning/journal-immutability/PLAN-U2.md` §6.2.
 *
 * The application role `pos_app` holds EXACTLY the privilege matrix of migration
 * `0004_role_grants.sql` (PLAN-U2 §2.2) and nothing more; it is refused every journal mutation and
 * every DDL tamper by PRIVILEGE (`42501`), and every legitimate application write still succeeds.
 *
 * Two legs, honestly different:
 *   * Postgres 17 (CI): a REAL `pos_app` login. The whole suite runs as it; this file adds the
 *     login-only checks (7e, 7f).
 *   * PGlite: a `SET ROLE` SIMULATION. `PROVISION_ROLES_SQL` runs (twice: idempotence), then
 *     `SET ROLE pos_owner`, migrate (0004's block runs), `SET ROLE pos_app`. `session_user` stays the
 *     single superuser, so anything that depends on the LOGIN (7e, 7f) is a named skip there, and
 *     the real till runs with no role separation at all (D-186) — stated by its own test below.
 *
 * Every refusal asserts SQLSTATE `42501` and that the journal is unchanged afterwards. A rejection
 * for any other reason is not credited.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import { PROVISION_ROLES_SQL } from '../../db/provision';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import {
  AppConnectionRefusedError,
  appConnectionVerdict,
  MigrationConnectionRefusedError,
  type AppConnectionFacts,
} from '../../src/db/role-check';
import { JOURNAL_TABLES, type JournalTable } from '../../src/journal/append-only';
import * as repository from '../../src/journal/repository';
import { adminFor, closeTestHandles, IS_POSTGRES_LEG, ownerFor } from '../support/db-handles';
import { aLine, aPayment, aTransaction, anEvent, eventId, ID, migratedDb, seed } from '../journal/helpers';

// ---------------------------------------------------------------------------
// The matrix — a transcription of PLAN-U2 §2.2. A new table without an entry here goes red.
// ---------------------------------------------------------------------------

const PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] as const;

interface MatrixEntry {
  readonly table: readonly (typeof PRIVILEGES)[number][];
  /** Column-level UPDATE only. Absent: no column UPDATE beyond what table-level UPDATE gives. */
  readonly updateColumns?: readonly string[];
}

const JOURNAL: MatrixEntry = { table: ['SELECT', 'INSERT'] };
const MASTER: MatrixEntry = { table: ['SELECT', 'INSERT', 'UPDATE'] };
const PROJECTION: MatrixEntry = { table: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] };

const PRIVILEGE_MATRIX: Readonly<Record<string, MatrixEntry>> = {
  journal_event: JOURNAL,
  journal_transaction: JOURNAL,
  transaction_line: JOURNAL,
  transaction_payment: JOURNAL,
  rendered_receipt: JOURNAL,
  company: MASTER,
  location: MASTER,
  cash_register: MASTER,
  // Item 5 S-U1a, `0009_employee_master_data.sql`'s grants block (D-455/AC-3): 0004's table-level UPDATE
  // is narrowed to the four mutable master-data columns. Never id, company_id, emp_id (signed; projections
  // key on it), created_at (the SAF-T entry instant) or the deprecated name. 7c (employee) proves it.
  employee: { table: ['SELECT', 'INSERT'], updateColumns: ['first_name', 'sur_name', 'role', 'deactivated_at'] },
  signing_key: { table: ['SELECT', 'INSERT'], updateColumns: ['valid_to'] },
  chain_segment: { table: ['SELECT', 'INSERT'], updateColumns: ['closed_at'] },
  consecutive_number_counter: { table: ['SELECT', 'INSERT'], updateColumns: ['next_value'] },
  proj_register_day_totals: PROJECTION,
  proj_tender_totals: PROJECTION,
  proj_seller_totals: PROJECTION,
  schema_migrations: { table: ['SELECT'] },
  // Item 3, `0005_catalogue.sql`'s grants block (U-C1). No DELETE anywhere (archive, never delete);
  // price history is insert-only (DC-13); UPDATE is column-level, never an id, tenant key, art id,
  // created_at or parent foreign key (DC-16).
  // `0007_catalogue_presentation.sql` (U-C7, RECONCILE-PROTO §6.1) adds column-level UPDATE on exactly
  // its new mutable columns: short_label, available, is_default. NOT `presentation` on
  // catalogue_modifier_group, which is set at create only (D-381); 7c proves that refusal.
  catalogue_category: { table: ['SELECT', 'INSERT'], updateColumns: ['name', 'sort_order', 'archived_at', 'short_label'] },
  catalogue_product: {
    table: ['SELECT', 'INSERT'],
    updateColumns: ['category_id', 'name', 'vat_code', 'sort_order', 'archived_at', 'short_label', 'available'],
  },
  catalogue_option_axis: { table: ['SELECT', 'INSERT'], updateColumns: ['name'] },
  catalogue_axis_value: {
    table: ['SELECT', 'INSERT'],
    updateColumns: ['name', 'sort_order', 'archived_at', 'short_label', 'is_default'],
  },
  catalogue_variant: { table: ['SELECT', 'INSERT'], updateColumns: ['vat_code', 'sort_order', 'archived_at', 'sku'] },
  catalogue_modifier_group: {
    table: ['SELECT', 'INSERT'],
    updateColumns: ['name', 'min_select', 'max_select', 'archived_at'],
  },
  catalogue_modifier_option: {
    table: ['SELECT', 'INSERT'],
    updateColumns: ['name', 'sort_order', 'archived_at', 'short_label', 'available', 'is_default'],
  },
  catalogue_product_modifier_group: { table: ['SELECT', 'INSERT'], updateColumns: ['sort_order', 'archived_at'] },
  catalogue_variant_price: { table: ['SELECT', 'INSERT'] },
  catalogue_option_price: { table: ['SELECT', 'INSERT'] },
  // The two price tables' identity `seq` sequences. pos_app holds nothing on them: an identity
  // default does not check sequence privileges, so INSERT on the table suffices.
  catalogue_variant_price_seq_seq: { table: [] },
  catalogue_option_price_seq_seq: { table: [] },
  // Item 16 (S-U-A), `0006_saft_master_data.sql`'s grants block: SAF-T master data is SELECT-only for
  // pos_app (J-25 / D-305). Nothing in the app writes it yet; the export only reads it. A later admin
  // unit widens this in its own migration (INSERT + column-level UPDATE, never DELETE).
  // `company.tax_registration_country` rides on company's table-level UPDATE (0004), covered above.
  accounting_period: { table: ['SELECT'] },
  company_address: { table: ['SELECT'] },
  fiscal_year: { table: ['SELECT'] },
  location_address: { table: ['SELECT'] },
  saft_basic: { table: ['SELECT'] },
  // Item 5 U-A2a, `0010_employee_credential_and_auth_events.sql`'s grants block (AUTH-DESIGN §1.3): the PIN
  // credential and lock counters are MUTABLE STATE, not a journal table — pos_app holds SELECT, INSERT,
  // DELETE (a deactivation deletes the row, §6.1) and column-level UPDATE of everything but the key
  // employee_id and the tenant key company_id (review fix). Never TRUNCATE, REFERENCES or TRIGGER.
  // 7c and 7d (employee_credential) prove both halves.
  employee_credential: {
    table: ['SELECT', 'INSERT', 'DELETE'],
    updateColumns: ['pin_credential', 'failed_count', 'locked_until', 'set_at', 'must_set', 'setup_expires_at'],
  },
};

/** S-U-A's SELECT-only master-data tables (AC-16.10). */
const SAFT_MASTER_TABLES = ['company_address', 'location_address', 'fiscal_year', 'accounting_period', 'saft_basic'] as const;

const PK: Record<JournalTable, string> = {
  journal_event: 'event_id',
  journal_transaction: 'id',
  transaction_line: 'id',
  transaction_payment: 'id',
  rendered_receipt: 'id',
};

const SEEDED: Record<JournalTable, string> = {
  journal_event: eventId('a1'),
  journal_transaction: eventId('a1'),
  transaction_line: eventId('b1'),
  transaction_payment: eventId('c1'),
  rendered_receipt: eventId('d1'),
};

/** One full graph: event → transaction → line, payment, receipt. Legitimate INSERTs only. */
async function seedGraph(db: Db): Promise<void> {
  await repository.append(db, anEvent());
  await repository.appendTransaction(db, aTransaction());
  await repository.appendTransactionLine(db, aLine());
  await repository.appendTransactionPayment(db, aPayment());
  await db.query(
    `INSERT INTO rendered_receipt (id, transaction_id, bytes, content_type, renderer_version)
     VALUES ($1, $2, $3, 'text/plain; charset=utf-8', 'o4-u2-test')`,
    [SEEDED.rendered_receipt, SEEDED.journal_transaction, Buffer.from('receipt', 'utf8')],
  );
}

async function journalState(db: Db): Promise<Record<string, { n: bigint; digest: string }>> {
  const state: Record<string, { n: bigint; digest: string }> = {};
  for (const table of JOURNAL_TABLES) {
    const rows = await db.query<{ n: bigint; digest: string }>(
      `SELECT count(*) AS n,
              coalesce(md5(string_agg(x::text, '|' ORDER BY x.${PK[table]})), '') AS digest
         FROM ${table} x`,
    );
    state[table] = rows[0] ?? { n: -1n, digest: 'missing' };
  }
  return state;
}

/** Tallies for the one summary line the PG leg prints. */
const tally = { refused: 0, refusedTotal: 0, legitimate: 0, legitimateTotal: 0 };

/** Runs `attempt`, which must be refused with `42501`; returns nothing, asserts everything. */
async function expectPrivilegeRefusal(label: string, attempt: () => Promise<unknown>): Promise<void> {
  tally.refusedTotal += 1;
  const outcome = await attempt().then(
    (rows) => ({ executed: true as const, rows }),
    (error: unknown) => ({ executed: false as const, error: error as { code?: unknown; message?: unknown } }),
  );
  if (outcome.executed) {
    throw new Error(`EXECUTED as pos_app (must have been refused): ${label}\n→ ${JSON.stringify(outcome.rows)}`);
  }
  expect(outcome.error.code, `${label}: ${String(outcome.error.message)}`).toBe('42501');
  tally.refused += 1;
}

async function expectLegitimate<T>(label: string, attempt: () => Promise<T>): Promise<T> {
  tally.legitimateTotal += 1;
  const result = await attempt().catch((error: unknown) => {
    const e = error as { code?: unknown; message?: unknown };
    throw new Error(`REFUSED as pos_app (must have executed): ${label} — ${String(e.code)} ${String(e.message)}`);
  });
  tally.legitimate += 1;
  return result;
}

// ---------------------------------------------------------------------------
// Setup per leg
// ---------------------------------------------------------------------------

interface Leg {
  readonly app: Db;
  readonly owner: Db;
  readonly admin: Db;
}

let simulation: DbDriver | undefined;

async function openLeg(): Promise<Leg> {
  if (IS_POSTGRES_LEG) {
    const app = await migratedDb(); // reset + migrate on the owner, seed as pos_app
    await seedGraph(app);
    return { app, owner: ownerFor(app), admin: adminFor(app) };
  }
  // PGlite: the SET ROLE simulation (PLAN-U2 §1.2, §6.2).
  const db = await createDb();
  simulation = db;
  await db.query(PROVISION_ROLES_SQL);
  await db.query(PROVISION_ROLES_SQL); // idempotent: the second run is green
  await db.query('SET ROLE pos_owner');
  await migrate(db);
  await db.query('SET ROLE pos_app');
  await seed(db);
  await seedGraph(db);
  // One session: "owner" and "admin" reads go through the same handle, as pos_app. Every read this
  // file makes as owner is of the catalog or of tables pos_app may SELECT.
  return { app: db, owner: db, admin: db };
}

const LEG_TITLE = IS_POSTGRES_LEG
  ? 'Postgres 17 — a real pos_app login'
  : 'PGlite — SET ROLE simulation; session_user stays the superuser, so login-only checks are skipped (D-186)';

describe(`AC-O4-7 — role separation (${LEG_TITLE})`, () => {
  let leg: Leg;
  let baseline: Awaited<ReturnType<typeof journalState>>;

  beforeAll(async () => {
    leg = await openLeg();
    baseline = await journalState(leg.app);
    for (const table of JOURNAL_TABLES) expect(baseline[table]?.n, table).toBe(1n);
  });
  afterAll(async () => {
    await simulation?.close();
    simulation = undefined;
    await closeTestHandles();
  });

  // -------------------------------------------------------------------------
  describe('7a — the exact privilege matrix', () => {
    it('the app is pos_app', async () => {
      const [row] = await leg.app.query<{ cu: string }>('SELECT current_user::text AS cu');
      expect(row?.cu).toBe('pos_app');
    });

    it('every relation in public has exactly its matrix privileges, and the relation set is the matrix', async () => {
      const relations = await leg.app.query<{ relname: string; relkind: string }>(
        `SELECT c.relname::text AS relname, c.relkind::text AS relkind
           FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S','f')
          ORDER BY c.relname`,
      );
      expect(relations.map((r) => r.relname).sort()).toEqual(Object.keys(PRIVILEGE_MATRIX).sort());

      for (const { relname } of relations) {
        const entry = PRIVILEGE_MATRIX[relname];
        expect(entry, relname).toBeDefined();
        const held: string[] = [];
        for (const privilege of PRIVILEGES) {
          const [row] = await leg.app.query<{ has: boolean }>(
            `SELECT pg_catalog.has_table_privilege('pos_app', pg_catalog.format('public.%I', $1::text), $2) AS has`,
            [relname, privilege],
          );
          if (row?.has === true) held.push(privilege);
        }
        expect(held.sort(), relname).toEqual([...(entry?.table ?? [])].sort());

        const columns = await leg.app.query<{ attname: string; upd: boolean }>(
          `SELECT a.attname::text AS attname,
                  pg_catalog.has_column_privilege('pos_app', a.attrelid, a.attnum, 'UPDATE') AS upd
             FROM pg_catalog.pg_attribute a
            WHERE a.attrelid = pg_catalog.format('public.%I', $1::text)::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
          [relname],
        );
        const updatable = columns.filter((c) => c.upd).map((c) => c.attname).sort();
        const expected = entry?.table.includes('UPDATE')
          ? columns.map((c) => c.attname).sort()
          : [...(entry?.updateColumns ?? [])].sort();
        expect(updatable, `${relname} UPDATE columns`).toEqual(expected);
      }
    });

    it('no EXECUTE on any function in public, USAGE but no CREATE on the schema', async () => {
      const functions = await leg.app.query<{ proname: string; exec: boolean }>(
        `SELECT p.proname::text AS proname, pg_catalog.has_function_privilege('pos_app', p.oid, 'EXECUTE') AS exec
           FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'`,
      );
      expect(functions.map((f) => f.proname)).toContain('journal_refuse_mutation');
      for (const f of functions) expect(f.exec, f.proname).toBe(false);

      const [schema] = await leg.app.query<{ usage: boolean; create: boolean }>(
        `SELECT pg_catalog.has_schema_privilege('pos_app', 'public', 'USAGE') AS usage,
                pg_catalog.has_schema_privilege('pos_app', 'public', 'CREATE') AS create`,
      );
      expect(schema).toEqual({ usage: true, create: false });
    });

    it('role attributes are as PLAN-U2 §3.1, and pos_app is not a member of pos_owner', async () => {
      const roles = await leg.app.query<Record<string, unknown>>(
        `SELECT rolname::text AS rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
                rolreplication, rolbypassrls, rolinherit
           FROM pg_catalog.pg_roles WHERE rolname IN ('pos_owner', 'pos_migrator', 'pos_app')
          ORDER BY rolname`,
      );
      const none = { rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false };
      expect(roles).toEqual([
        { rolname: 'pos_app', rolcanlogin: true, rolinherit: false, ...none },
        { rolname: 'pos_migrator', rolcanlogin: true, rolinherit: true, ...none },
        { rolname: 'pos_owner', rolcanlogin: false, rolinherit: false, ...none },
      ]);
      const [membership] = await leg.app.query<{ app_owner: boolean; migrator_owner: boolean }>(
        `SELECT pg_catalog.pg_has_role('pos_app', 'pos_owner', 'MEMBER') AS app_owner,
                pg_catalog.pg_has_role('pos_migrator', 'pos_owner', 'MEMBER') AS migrator_owner`,
      );
      expect(membership).toEqual({ app_owner: false, migrator_owner: true });
    });

    it('pos_app has zero role memberships (a stray grant would be hidden by NOINHERIT)', async () => {
      // NOINHERIT means a granted role's privileges do not show in has_table_privilege('pos_app', …)
      // or in the startup check — yet pos_app could still SET ROLE to it. So: no membership at all.
      const [row] = await leg.app.query<{ n: bigint }>(
        `SELECT count(*) AS n FROM pg_catalog.pg_auth_members WHERE member = 'pos_app'::regrole`,
      );
      expect(row?.n).toBe(0n);
    });

    it('pos_app has no CREATE on the database (no schema shadowing) and none on schema public', async () => {
      const [row] = await leg.app.query<{ db_create: boolean; schema_create: boolean }>(
        `SELECT pg_catalog.has_database_privilege('pos_app', pg_catalog.current_database(), 'CREATE') AS db_create,
                pg_catalog.has_schema_privilege('pos_app', 'public', 'CREATE') AS schema_create`,
      );
      expect(row).toEqual({ db_create: false, schema_create: false });
    });
  });

  // -------------------------------------------------------------------------
  describe('7b — every journal mutation is refused by privilege, and the journal is unchanged', () => {
    const forms: readonly { name: string; sql: (t: JournalTable) => string; inTransaction?: boolean }[] = [
      { name: 'UPDATE 1 row', sql: (t) => `UPDATE ${t} SET ${PK[t]} = ${PK[t]} WHERE ${PK[t]} = '${SEEDED[t]}'` },
      { name: 'DELETE 1 row', sql: (t) => `DELETE FROM ${t} WHERE ${PK[t]} = '${SEEDED[t]}'` },
      { name: 'TRUNCATE', sql: (t) => `TRUNCATE ${t}` },
      { name: 'TRUNCATE … CASCADE', sql: (t) => `TRUNCATE ${t} CASCADE` },
      {
        name: 'upsert ON CONFLICT DO UPDATE',
        sql: (t) => `INSERT INTO ${t} SELECT * FROM ${t} ON CONFLICT (${PK[t]}) DO UPDATE SET ${PK[t]} = EXCLUDED.${PK[t]}`,
      },
      { name: 'SELECT … FOR UPDATE', sql: (t) => `SELECT ${PK[t]} FROM ${t} FOR UPDATE`, inTransaction: true },
      { name: 'LOCK TABLE … ACCESS EXCLUSIVE', sql: (t) => `LOCK TABLE ${t} IN ACCESS EXCLUSIVE MODE`, inTransaction: true },
    ];
    for (const table of JOURNAL_TABLES) {
      for (const form of forms) {
        it(`${form.name} — ${table}`, async () => {
          const sql = form.sql(table);
          await expectPrivilegeRefusal(sql, () =>
            form.inTransaction === true ? leg.app.transaction((tx) => tx.query(sql)) : leg.app.query(sql),
          );
          expect(await journalState(leg.app)).toEqual(baseline);
        });
      }
    }
  });

  // -------------------------------------------------------------------------
  describe('7c — DDL and out-of-matrix tampering is refused by privilege', () => {
    const attempts = [
      'ALTER TABLE journal_event DISABLE TRIGGER journal_event_append_only_row',
      'DROP TRIGGER journal_event_append_only_stmt ON journal_event',
      'DROP TABLE rendered_receipt',
      'CREATE RULE r AS ON DELETE TO journal_event DO INSTEAD NOTHING',
      'CREATE OR REPLACE FUNCTION journal_refuse_mutation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NULL; END$$',
      'CREATE TABLE x (i int)',
      'SET session_replication_role = replica',
      'SET event_triggers = off',
      'DELETE FROM company',
      "UPDATE chain_segment SET seed_signature = 'x'",
      "UPDATE signing_key SET certificate_pem = 'x'",
      "UPDATE schema_migrations SET checksum = 'x'",
      'TRUNCATE proj_tender_totals',
      'DELETE FROM consecutive_number_counter',
      // Item 5 U-A2a: DELETE is granted on employee_credential, TRUNCATE is not; neither key is UPDATE-able.
      'TRUNCATE employee_credential',
      "UPDATE employee_credential SET employee_id = '018f6a00-0000-7000-8000-0000000000ee'",
      "UPDATE employee_credential SET company_id = '018f6a00-0000-7000-8000-0000000000ef'",
    ];
    for (const sql of attempts) {
      it(sql, async () => {
        await expectPrivilegeRefusal(sql, () => leg.app.query(sql));
        expect(await journalState(leg.app)).toEqual(baseline);
      });
    }

    it('GRANT UPDATE ON journal_event TO pos_app does not throw — but grants nothing (a WARNING, not an error)', async () => {
      await leg.app.query('GRANT UPDATE ON journal_event TO pos_app');
      const [row] = await leg.app.query<{ has: boolean }>(
        `SELECT pg_catalog.has_table_privilege('pos_app', 'journal_event', 'UPDATE') AS has`,
      );
      expect(row?.has).toBe(false);
      await expectPrivilegeRefusal('UPDATE journal_event after the self-GRANT', () =>
        leg.app.query('UPDATE journal_event SET schema_version = 2'),
      );
      expect(await journalState(leg.app)).toEqual(baseline);
    });

    it('afterwards the trigger inventory still matches AC-O4-4', async () => {
      const rows = await leg.owner.query<{ relname: string; tgname: string; tgenabled: string }>(
        `SELECT c.relname, t.tgname, t.tgenabled::text AS tgenabled
           FROM pg_trigger t
           JOIN pg_class c ON c.oid = t.tgrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE NOT t.tgisinternal AND n.nspname = 'public'`,
      );
      const actual = rows.map((r) => `${r.relname}|${r.tgname}|${r.tgenabled}`).sort();
      const expected = [
        ...JOURNAL_TABLES.flatMap((t) => [`${t}|${t}_append_only_row|A`, `${t}|${t}_append_only_stmt|A`]),
        // Item 5 S-U1a (D-463): employee identity columns immutable, deactivated_at one-way.
        'employee|employee_immutable_columns|A',
      ].sort();
      expect(actual).toEqual(expected);
    });
  });

  // -------------------------------------------------------------------------
  // Item 5 S-U1a (AC-3, D-455/D-463): pos_app's UPDATE on `employee` is column-level. An UPDATE of
  // an identity column, of created_at or of the deprecated name is refused by PRIVILEGE (42501) at
  // the permission check, before the immutability trigger is reached.
  describe('7c (employee) — identity, created_at and name UPDATEs are refused by privilege', () => {
    const attempts = [
      "UPDATE employee SET emp_id = 'X-1'",
      "UPDATE employee SET company_id = '018f7b00-00c1-7000-8000-00000000000b'",
      'UPDATE employee SET created_at = now()',
      "UPDATE employee SET name = 'Test Navn'",
      "UPDATE employee SET id = '018f7b00-00c1-7000-8000-00000000000c'",
      'DELETE FROM employee',
    ];
    for (const sql of attempts) {
      it(sql, async () => {
        await expectPrivilegeRefusal(sql, () => leg.app.query(sql));
        expect(await journalState(leg.app)).toEqual(baseline);
      });
    }
  });

  // -------------------------------------------------------------------------
  // Item 3 (U-C1, DC-13, DC-16): the catalogue's price history is insert-only for pos_app, and its
  // identity columns are outside the column-level UPDATE grant. Refused by PRIVILEGE (42501) at the
  // permission check, before any row is read, so the statements need no seeded catalogue rows.
  describe('7c (catalogue) — price-history edits and identity-column UPDATEs are refused by privilege', () => {
    const attempts = [
      "UPDATE catalogue_variant_price SET amount_incl_minor = 0",
      'DELETE FROM catalogue_variant_price',
      "UPDATE catalogue_option_price SET amount_incl_minor = 0",
      'DELETE FROM catalogue_option_price',
      "UPDATE catalogue_variant SET art_id = 'V00000000000000000000000000000000'",
      "UPDATE catalogue_variant SET company_id = '018f7b00-00c1-7000-8000-00000000000b'",
      "UPDATE catalogue_category SET art_group_id = 'G00000000000000000000000000000000'",
      "UPDATE catalogue_category SET company_id = '018f7b00-00c1-7000-8000-00000000000b'",
      // D-381: a group's presentation is set at create only; pos_app has no UPDATE on the column.
      "UPDATE catalogue_modifier_group SET presentation = 'removal'",
    ];
    for (const sql of attempts) {
      it(sql, async () => {
        await expectPrivilegeRefusal(sql, () => leg.app.query(sql));
        expect(await journalState(leg.app)).toEqual(baseline);
      });
    }
  });

  // -------------------------------------------------------------------------
  // Item 16 (S-U-A, AC-16.10, J-25): the SAF-T master-data tables are SELECT-only for pos_app.
  // INSERT, UPDATE and DELETE are refused by PRIVILEGE (42501) at the permission check, before any
  // row or constraint is looked at, so the statements need no seeded master-data rows.
  describe('7c (saft master data) — INSERT, UPDATE, DELETE refused by privilege; SELECT succeeds', () => {
    for (const table of SAFT_MASTER_TABLES) {
      for (const sql of [
        `INSERT INTO ${table} (id) VALUES ('018f7b00-00c1-7000-8000-0000000000aa')`,
        `UPDATE ${table} SET created_at = now()`,
        `DELETE FROM ${table}`,
      ]) {
        it(sql, async () => {
          await expectPrivilegeRefusal(sql, () => leg.app.query(sql));
          expect(await journalState(leg.app)).toEqual(baseline);
        });
      }
      it(`SELECT count(*) FROM ${table}`, async () => {
        const [row] = await expectLegitimate(`${table} read`, () =>
          leg.app.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${table}`),
        );
        expect(row?.n).toBe(0n);
      });
    }
  });

  // -------------------------------------------------------------------------
  describe('7d — every legitimate application write still succeeds as pos_app', () => {
    it('the full graph insert (event, transaction, line, payment, receipt) landed as pos_app', async () => {
      // Done in setup, through the real write path, on the app handle.
      await expectLegitimate('full graph insert', async () => {
        const [who] = await leg.app.query<{ cu: string }>('SELECT current_user::text AS cu');
        expect(who?.cu).toBe('pos_app');
        for (const table of JOURNAL_TABLES) expect(baseline[table]?.n, table).toBe(1n);
      });
    });

    it('a duplicate with ON CONFLICT DO NOTHING is a quiet no-op (0 rows)', async () => {
      await expectLegitimate('repository duplicate', async () => {
        await expect(repository.append(leg.app, anEvent())).resolves.toEqual({ inserted: false });
      });
      for (const table of JOURNAL_TABLES) {
        const rows = await expectLegitimate(`${table} duplicate DO NOTHING`, () =>
          leg.app.query(
            `INSERT INTO ${table} SELECT * FROM ${table} WHERE ${PK[table]} = '${SEEDED[table]}' ON CONFLICT DO NOTHING RETURNING 1`,
          ),
        );
        expect(rows, table).toEqual([]);
      }
    });

    it('counter: INSERT, SELECT … FOR UPDATE, UPDATE … RETURNING, then the replay.ts upsert', async () => {
      await expectLegitimate('counter INSERT', () =>
        leg.app.query('INSERT INTO consecutive_number_counter (company_id) VALUES ($1)', [ID.company]),
      );
      const bumped = await expectLegitimate('counter FOR UPDATE + UPDATE RETURNING', () =>
        leg.app.transaction(async (tx) => {
          await tx.query('SELECT next_value FROM consecutive_number_counter WHERE company_id = $1 FOR UPDATE', [
            ID.company,
          ]);
          return tx.query<{ next_value: bigint }>(
            'UPDATE consecutive_number_counter SET next_value = next_value + 1 WHERE company_id = $1 RETURNING next_value',
            [ID.company],
          );
        }),
      );
      expect(bumped).toEqual([{ next_value: 2n }]);
      const upserted = await expectLegitimate('replay.ts counter upsert', () =>
        leg.app.query<{ next_value: bigint }>(
          `INSERT INTO consecutive_number_counter (company_id, next_value)
                VALUES ($1, $2)
           ON CONFLICT (company_id) DO UPDATE
              SET next_value = GREATEST(consecutive_number_counter.next_value, EXCLUDED.next_value)
           RETURNING next_value`,
          [ID.company, 5n],
        ),
      );
      expect(upserted).toEqual([{ next_value: 5n }]);
    });

    it('UPDATE chain_segment SET closed_at, signing_key SET valid_to, company SET name', async () => {
      expect(
        await expectLegitimate('chain_segment closed_at', () =>
          leg.app.query('UPDATE chain_segment SET closed_at = now() WHERE id = $1 RETURNING id', [ID.chainSegment]),
        ),
      ).toHaveLength(1);
      expect(
        await expectLegitimate('signing_key valid_to', () =>
          leg.app.query('UPDATE signing_key SET valid_to = now() WHERE id = $1 RETURNING id', [ID.signingKey]),
        ),
      ).toHaveLength(1);
      expect(
        await expectLegitimate('company name', () =>
          leg.app.query("UPDATE company SET name = 'Renamed Café' WHERE id = $1 RETURNING id", [ID.company]),
        ),
      ).toHaveLength(1);
    });

    it('UPDATE employee SET first_name, sur_name, role, deactivated_at (item 5 S-U1a column grant)', async () => {
      // S-U2: a DEDICATED employee, never the shared seeded `ID.employee`. Deactivation is one-way
      // (D-463) and finalise refuses a deactivated employee (D-465), so deactivating the shared row
      // would make any later finalise in this block fail for no visible reason.
      const deactivatable = '018f7b00-0004-7000-8000-0000000007d1';
      await expectLegitimate('employee INSERT (dedicated row)', () =>
        leg.app.query(
          `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name)
           VALUES ($1, $2, 'E-7D', 'Test', 'Medarbejder-7D')`,
          [deactivatable, ID.company],
        ),
      );
      const [row] = await expectLegitimate('employee master-data columns', () =>
        leg.app.query<{ first_name: string; sur_name: string; role: string; deactivated: boolean }>(
          `UPDATE employee
              SET first_name = 'Test', sur_name = 'Medarbejder-Omdøbt', role = 'manager', deactivated_at = now()
            WHERE id = $1
        RETURNING first_name, sur_name, role, deactivated_at IS NOT NULL AS deactivated`,
          [deactivatable],
        ),
      );
      expect(row).toEqual({ first_name: 'Test', sur_name: 'Medarbejder-Omdøbt', role: 'manager', deactivated: true });
    });

    it('employee_credential: INSERT, SELECT, UPDATE of the lock counters, DELETE (item 5 U-A2a grant)', async () => {
      // A SYNTHETIC encoded credential in the U-A1 shape: zero salt, 0xAB verifier, derived from no PIN.
      const credential = `$pos-pin$v1$scrypt$ln=15,r=8,p=1,len=32$pv=1$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32, 0xab).toString('base64')}`;
      await expectLegitimate('employee_credential INSERT', () =>
        leg.app.query(
          `INSERT INTO employee_credential (employee_id, company_id, pin_credential, set_at, must_set)
           VALUES ($1, $2, $3, now(), false)`,
          [ID.employee, ID.company, credential],
        ),
      );
      const [locked] = await expectLegitimate('employee_credential UPDATE (lock)', () =>
        leg.app.query<{ failed_count: number; locked: boolean }>(
          `UPDATE employee_credential SET failed_count = 5, locked_until = now() + interval '1 minute'
            WHERE employee_id = $1 RETURNING failed_count, locked_until IS NOT NULL AS locked`,
          [ID.employee],
        ),
      );
      expect(locked).toEqual({ failed_count: 5, locked: true });
      expect(
        await expectLegitimate('employee_credential DELETE', () =>
          leg.app.query('DELETE FROM employee_credential WHERE employee_id = $1 RETURNING employee_id', [ID.employee]),
        ),
      ).toHaveLength(1);
    });

    it('a projection upsert, then DELETE FROM proj_tender_totals', async () => {
      const upsert = `INSERT INTO proj_tender_totals
             (company_id, cash_register_id, business_date, payment_type, currency, total_minor, payment_count)
           VALUES ($1, $2, '2026-10-25', '101', 'DKK', 5000, 1)
           ON CONFLICT (company_id, cash_register_id, business_date, payment_type, currency) DO UPDATE
              SET total_minor = EXCLUDED.total_minor, payment_count = EXCLUDED.payment_count`;
      await expectLegitimate('projection upsert (insert)', () => leg.app.query(upsert, [ID.company, ID.register]));
      await expectLegitimate('projection upsert (update)', () => leg.app.query(upsert, [ID.company, ID.register]));
      expect(
        await expectLegitimate('projection DELETE', () => leg.app.query('DELETE FROM proj_tender_totals RETURNING 1')),
      ).toHaveLength(1);
    });

    it('SELECT count(*) FROM schema_migrations', async () => {
      const [row] = await expectLegitimate('schema_migrations read', () =>
        leg.app.query<{ n: bigint }>('SELECT count(*) AS n FROM schema_migrations'),
      );
      expect(row?.n).toBe(17n);
    });

    it('the journal is still exactly the seeded graph', async () => {
      expect(await journalState(leg.app)).toEqual(baseline);
    });
  });
});

// ---------------------------------------------------------------------------
// Pure — appConnectionVerdict, one fixture per rule
// ---------------------------------------------------------------------------

describe('appConnectionVerdict — one fixture per rule, in order', () => {
  const app: AppConnectionFacts = {
    currentUser: 'pos_app',
    sessionUser: 'pos_app',
    currentIsSuperuser: false,
    sessionIsSuperuser: false,
    currentOwnsSchema: false,
    sessionOwnsSchema: false,
    journalWritable: false,
  };

  it('ok for the app role', () => {
    expect(appConnectionVerdict(app)).toEqual({ ok: true });
  });
  it('no-public-schema when the check returns no row', () => {
    expect(appConnectionVerdict(undefined)).toMatchObject({ ok: false, rule: 'no-public-schema' });
  });
  it('superuser — current or session', () => {
    expect(appConnectionVerdict({ ...app, currentIsSuperuser: true })).toMatchObject({ ok: false, rule: 'superuser' });
    expect(appConnectionVerdict({ ...app, sessionIsSuperuser: true })).toMatchObject({ ok: false, rule: 'superuser' });
  });
  it('schema-owner — current or session, and superuser wins when both hold', () => {
    expect(appConnectionVerdict({ ...app, currentOwnsSchema: true })).toMatchObject({ ok: false, rule: 'schema-owner' });
    expect(appConnectionVerdict({ ...app, sessionOwnsSchema: true })).toMatchObject({ ok: false, rule: 'schema-owner' });
    expect(appConnectionVerdict({ ...app, currentOwnsSchema: true, currentIsSuperuser: true })).toMatchObject({
      rule: 'superuser',
    });
  });
  it('journal-writable', () => {
    expect(appConnectionVerdict({ ...app, journalWritable: true })).toMatchObject({ ok: false, rule: 'journal-writable' });
  });
  it('the refusal error names the rule and the users, never a URL', () => {
    const verdict = appConnectionVerdict({ ...app, currentUser: 'pos_owner', currentOwnsSchema: true });
    if (verdict.ok) throw new Error('expected a refusal');
    const error = new AppConnectionRefusedError(verdict.rule, verdict.detail);
    expect(error.rule).toBe('schema-owner');
    expect(error.message).toContain('current_user=pos_owner');
    expect(error.message).not.toMatch(/postgres(ql)?:\/\//);
  });
});

// ---------------------------------------------------------------------------
// Guard — the test-only variables never reach src/ or db/
// ---------------------------------------------------------------------------

describe('the test-only connection variables never appear in src/ or db/', () => {
  it('no file under src/ or db/ mentions OWNER_DATABASE_URL or ADMIN_DATABASE_URL', () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/(OWNER|ADMIN)_DATABASE_URL/.test(readFileSync(path, 'utf8'))) offenders.push(path);
      }
    };
    walk(join(root, 'src'));
    walk(join(root, 'db'));
    expect(offenders).toEqual([]);
  });

  it("no file under src/ passes purpose: 'admin' (only db/migrate.ts and tests may skip the role check)", () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    // Call sites only: comments are stripped first, so the doc comments in src/db/port.ts and
    // src/db/postgres.ts that name the option do not count, and the type `purpose?: 'app' | 'admin'`
    // does not match the pattern.
    const stripComments = (source: string): string =>
      source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    const adminPurpose = /\bpurpose\s*:\s*(['"`])admin\1/;
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (adminPurpose.test(stripComments(readFileSync(path, 'utf8')))) offenders.push(path);
      }
    };
    walk(join(root, 'src'));
    expect(offenders).toEqual([]);
    // The pattern is live: it does find the one permitted call site.
    expect(adminPurpose.test(stripComments(readFileSync(join(root, 'db', 'migrate.ts'), 'utf8')))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Postgres only — anything that depends on the LOGIN
// ---------------------------------------------------------------------------

describe.skipIf(!IS_POSTGRES_LEG)(
  'AC-O4-7e/f (Postgres only) — needs a real login; PGlite has one superuser session (D-186)',
  () => {
    let app: DbDriver;
    let owner: Db;

    beforeAll(async () => {
      app = await migratedDb();
      owner = ownerFor(app);
    });
    afterAll(closeTestHandles);

    function env(name: 'DATABASE_URL' | 'OWNER_DATABASE_URL' | 'ADMIN_DATABASE_URL'): string {
      const value = process.env[name] ?? '';
      if (value === '') throw new Error(`${name} must be set on the Postgres leg`);
      return value;
    }

    async function refusalRule(url: string): Promise<string> {
      const outcome = await createDb(url).then(
        async (db) => {
          await db.close();
          return 'OPENED';
        },
        (error: unknown) => (error instanceof AppConnectionRefusedError ? error.rule : `other: ${String(error)}`),
      );
      return outcome;
    }

    it('7e — createDb() refuses the owner login (schema-owner) and a superuser (superuser)', async () => {
      expect(await refusalRule(env('OWNER_DATABASE_URL'))).toBe('schema-owner');
      expect(await refusalRule(env('ADMIN_DATABASE_URL'))).toBe('superuser');
    });

    it('7e — createDb() accepts the app login, and it is pos_app on both current_user and session_user', async () => {
      const db = await createDb(env('DATABASE_URL'));
      try {
        const [row] = await db.query<{ cu: string; su: string }>(
          'SELECT current_user::text AS cu, session_user::text AS su',
        );
        expect(row).toEqual({ cu: 'pos_app', su: 'pos_app' });
      } finally {
        await db.close();
      }
    });

    it('7e — migrate(app) is refused, and schema_migrations is unchanged', async () => {
      const read = (): Promise<unknown[]> => owner.query('SELECT version, checksum FROM schema_migrations ORDER BY version');
      const before = await read();
      await expect(migrate(app)).rejects.toBeInstanceOf(MigrationConnectionRefusedError);
      expect(await read()).toEqual(before);
    });

    it('7e — the owner handle is pos_owner, logged in as pos_migrator', async () => {
      const [row] = await owner.query<{ cu: string; su: string }>(
        'SELECT current_user::text AS cu, session_user::text AS su',
      );
      expect(row).toEqual({ cu: 'pos_owner', su: 'pos_migrator' });
    });

    it('7f — SET ROLE pos_owner and SET SESSION AUTHORIZATION are refused for the app login', async () => {
      await expectPrivilegeRefusal('SET ROLE pos_owner', () => app.query('SET ROLE pos_owner'));
      await expectPrivilegeRefusal('SET SESSION AUTHORIZATION pos', () => app.query('SET SESSION AUTHORIZATION pos'));
    });

    it('prints the AC-O4-7 summary line', () => {
      expect(tally.refused).toBe(tally.refusedTotal);
      expect(tally.legitimate).toBe(tally.legitimateTotal);
      expect(tally.refusedTotal).toBeGreaterThan(0);
      // eslint-disable-next-line no-console -- the leg must be visible in CI output (D-10).
      console.log(
        `AC-O4-7 (Postgres 17): pos_app refused ${tally.refused}/${tally.refusedTotal}, ` +
          `legitimate ${tally.legitimate}/${tally.legitimateTotal}, startup check refused owner+superuser`,
      );
    });
  },
);

describe.skipIf(IS_POSTGRES_LEG)('PGlite only', () => {
  it('PGlite is single-user: createDb() applies no role check and the connection is a superuser (D-186 temporary control)', async () => {
    const db = await createDb();
    try {
      const [row] = await db.query<{ rolsuper: boolean }>(
        'SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user',
      );
      expect(row?.rolsuper).toBe(true);
    } finally {
      await db.close();
    }
  });
});
