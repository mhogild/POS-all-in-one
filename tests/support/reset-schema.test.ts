/**
 * The guarded test-schema reset — build unit U-S1, decision D-13, review finding R-3.
 *
 * ⚠️ THE POINT OF THIS FILE IS THE REFUSAL PATH. A guard that has only ever been observed saying
 * "yes" is not known to be a guard, so every ALLOW below is paired with a REFUSAL on the
 * neighbouring input, and every refusal asserts the DROP was NOT issued: "it threw" and "it did not
 * run the DROP" are two different claims, and only the second one matters.
 *
 * R-3 is the reason the guard asks the connection. The verifier dropped a real Postgres database
 * called `pos_prodlike` with `resetPublicSchema(prodDb, {})`, because the empty environment read as
 * PGlite. That exact call is reproduced here twice: against a fake connection that reports itself
 * as that server (both legs), and against a REAL throwaway Postgres database (Postgres leg only).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import {
  connectionIdentity,
  type ConnectionIdentity,
  RefusedSchemaResetError,
  RESET_OPT_IN_VARIABLE,
  resetPermission,
  resetPublicSchema,
  TEST_DATABASE_NAME_PATTERN,
} from './reset-schema';
import { closeTestHandles, openTestHandles } from './db-handles';

const DROP = 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;';
const POSTGRES_VERSION =
  'PostgreSQL 17.11 (Debian 17.11-1.pgdg120+1) on x86_64-pc-linux-gnu, compiled by gcc, 64-bit';
const PGLITE_VERSION =
  'PostgreSQL 18.3 (PGlite 0.5.8) on wasm32-unknown-emscripten, compiled by emcc, 32-bit';

const postgres = (database: string): ConnectionIdentity => ({ version: POSTGRES_VERSION, database });

/**
 * A fake connection that answers the identity query as the given server, records every other
 * statement, and runs none of them.
 */
function fakeConnection(identity: ConnectionIdentity | undefined): { db: Db; statements: string[] } {
  const statements: string[] = [];
  const db: Db = {
    async query<T>(sql: string): Promise<T[]> {
      if (sql.includes('current_database()')) {
        return (identity === undefined ? [] : [identity]) as T[];
      }
      statements.push(sql);
      return [];
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      return fn(db);
    },
  };
  return { db, statements };
}

describe('TEST_DATABASE_NAME_PATTERN', () => {
  // Each ACCEPTED name is one edit away from a REJECTED one. A pattern that accepted everything,
  // or that was a bare `includes('test')`, fails at least one row of each table.
  const accepted = ['pos_test', 'test', 'tests', 'pos-test-17', 'TEST', 'ci_tests_2b', 'test_pos'];
  const rejected = [
    'pos',
    'postgres',
    'pos_production',
    'pos_prodlike', // the database the verifier dropped
    'latest', // the substring trap: `la|test`, no delimiter before it
    'mytestdb', // no delimiter on either side
    'testing', // `test` is a prefix of a longer word, not a segment
    'contest',
    '',
  ];

  it.each(accepted)('accepts %j', (name) => {
    expect(TEST_DATABASE_NAME_PATTERN.test(name)).toBe(true);
  });

  it.each(rejected)('rejects %j', (name) => {
    expect(TEST_DATABASE_NAME_PATTERN.test(name)).toBe(false);
  });
});

describe('resetPermission — decided from what the connection reports', () => {
  it('allows a PGlite connection, whatever it calls its database', () => {
    expect(resetPermission({ version: PGLITE_VERSION, database: 'postgres' }, undefined)).toEqual({
      allowed: true,
      reason: 'pglite',
    });
  });

  it('REFUSES a non-PGlite server on the same database name PGlite reports', () => {
    // The pair to the test above: `postgres` is PGlite's database name AND the default name of a
    // real server. Only the version string separates them.
    expect(resetPermission(postgres('postgres'), undefined).allowed).toBe(false);
  });

  it("allows a real server whose current_database() is CI's pos_test", () => {
    expect(resetPermission(postgres('pos_test'), undefined)).toEqual({
      allowed: true,
      reason: 'test-database-name',
    });
  });

  it('REFUSES pos_prodlike, and names it in the reason', () => {
    const permission = resetPermission(postgres('pos_prodlike'), undefined);
    expect(permission.allowed).toBe(false);
    expect(permission.reason).toContain('"pos_prodlike"');
  });

  it('REFUSES a name that merely contains the substring "test"', () => {
    expect(resetPermission(postgres('latest_orders'), undefined).allowed).toBe(false);
  });

  it('allows any real server when the opt-in is exactly "1"', () => {
    expect(resetPermission(postgres('pos_production'), '1')).toEqual({
      allowed: true,
      reason: 'explicit-opt-in',
    });
  });

  it('does NOT read any other opt-in value as consent, including "no", "off" and "yes"', () => {
    // The previous guard accepted anything but '', '0' and 'false', so `no` and `off` opted IN.
    for (const value of [undefined, '', '0', 'false', 'FALSE', 'no', 'off', 'yes', 'true', 'on', ' 1', '1 ', '01']) {
      expect(resetPermission(postgres('pos_production'), value).allowed, JSON.stringify(value)).toBe(
        false,
      );
    }
  });
});

describe('resetPublicSchema — asks the connection it is about to drop (R-3)', () => {
  it("THE VERIFIER'S CALL: resetPublicSchema(prodDb, {}) REFUSES and issues no DROP", async () => {
    // An EMPTY environment. Before R-3 that meant "DATABASE_URL unset, so PGlite", and the DROP ran
    // against whatever `prodDb` really was.
    const { db, statements } = fakeConnection(postgres('pos_prodlike'));
    await expect(resetPublicSchema(db, {})).rejects.toBeInstanceOf(RefusedSchemaResetError);
    expect(statements).toEqual([]);
  });

  it('ignores DATABASE_URL entirely: a URL naming pos_test does not unlock a pos_prodlike connection', async () => {
    const { db, statements } = fakeConnection(postgres('pos_prodlike'));
    await expect(
      resetPublicSchema(db, { DATABASE_URL: 'postgres://pos:pos@localhost:5432/pos_test' }),
    ).rejects.toBeInstanceOf(RefusedSchemaResetError);
    expect(statements).toEqual([]);
  });

  it('issues the DROP when the connection reports a test database', async () => {
    const { db, statements } = fakeConnection(postgres('pos_test'));
    await resetPublicSchema(db, {});
    expect(statements).toEqual([DROP]);
  });

  it('REFUSES, and issues no DROP, when the connection does not report who it is', async () => {
    const { db, statements } = fakeConnection(undefined);
    await expect(resetPublicSchema(db, {})).rejects.toThrow(/cannot be vouched for/);
    expect(statements).toEqual([]);
  });

  it('REFUSES with opt-in "yes", and names the exact opt-in in the message', async () => {
    const { db, statements } = fakeConnection(postgres('pos'));
    await expect(resetPublicSchema(db, { [RESET_OPT_IN_VARIABLE]: 'yes' })).rejects.toThrow(
      `${RESET_OPT_IN_VARIABLE}=1 exactly`,
    );
    expect(statements).toEqual([]);
  });

  it('issues the DROP on a real server only with the opt-in exactly "1"', async () => {
    const { db, statements } = fakeConnection(postgres('pos'));
    await resetPublicSchema(db, { [RESET_OPT_IN_VARIABLE]: '1' });
    expect(statements).toEqual([DROP]);
  });
});

describe('connectionIdentity — against the real driver this leg selects', () => {
  const drivers: DbDriver[] = [];
  afterEach(async () => {
    while (drivers.length > 0) await drivers.pop()?.close();
    await closeTestHandles();
  });

  it('identifies the leg the suite is running on, and allows it', async () => {
    const db = await createDb();
    drivers.push(db);
    const identity = await connectionIdentity(db);
    const permission = resetPermission(identity, undefined);
    if (process.env['DATABASE_URL']) {
      expect(identity.version).not.toMatch(/PGlite/);
      expect(identity.database).toBe('pos_test');
      expect(permission).toEqual({ allowed: true, reason: 'test-database-name' });
    } else {
      expect(identity.version).toMatch(/\(PGlite \d/);
      expect(permission).toEqual({ allowed: true, reason: 'pglite' });
    }
  });

  /**
   * N-3 (review round 2). The guard asks the CONNECTION rather than the environment (R-3) precisely
   * because the environment can be staged. An unqualified `version()` / `current_database()` can be
   * staged too — but only under one configuration, and that was measured rather than assumed:
   *
   *   * DEFAULT `search_path` (`public`, `pg_catalog` unnamed): `pg_catalog` is searched implicitly
   *     FIRST, and a `public.version()` does NOT win. Probed by execution on this driver.
   *   * `search_path` that NAMES `pg_catalog` after `public` — `SET search_path = public,
   *     pg_catalog`, ordinary and legal, and something a role or application default may set: the
   *     implicit-first rule no longer applies and `public.version()` answers. That is the case
   *     reproduced below.
   *
   * So this pins hardening against a configuration the guard does not control, not a live hole.
   *
   * The attack this forecloses, in the direction that actually destroys data: on a real server,
   * shadow `version()` to say `(PGlite 0.5.8)` and `resetPermission` returns `{allowed: 'pglite'}`
   * for a connection that is not in-process at all — `DROP SCHEMA public CASCADE` against a live
   * journal. The values below are chosen to FLIP the verdict on whichever leg this runs on, so the
   * test fails on both if the qualification is ever removed.
   *
   * Everything happens inside one transaction that is deliberately rolled back, so the shadowing
   * functions never outlive the assertion — on the Postgres leg `pos_test` is shared with the rest
   * of the suite.
   */
  it('reads pg_catalog, so a shadowing public.version() cannot fool it (N-3)', async () => {
    // On the OWNER handle (O-4 unit 2): `CREATE FUNCTION public.version()` needs CREATE on the
    // schema, which the app role `pos_app` does not hold on the Postgres leg.
    const { owner: db } = await openTestHandles();
    const truth = await connectionIdentity(db);
    const ROLLBACK = 'N-3: rolled back on purpose';

    await expect(
      db.transaction(async (tx) => {
        // `public` ahead of `pg_catalog`: the only configuration in which the shadow can win.
        await tx.query('SET LOCAL search_path = public, pg_catalog');
        await tx.query(
          `CREATE FUNCTION public.version() RETURNS text LANGUAGE sql AS ` +
            `$$ SELECT 'PostgreSQL 18.3 (PGlite 0.5.8) on wasm32-unknown-emscripten'::text $$`,
        );
        await tx.query(
          `CREATE FUNCTION public.current_database() RETURNS name LANGUAGE sql AS ` +
            `$$ SELECT 'pos_production'::name $$`,
        );

        // The shadow really is in force on this session — otherwise the assertion below proves
        // nothing, and this test would pass against the unqualified query it exists to forbid.
        const shadowed = await tx.query<{ v: string; d: string }>(
          'SELECT version() AS v, current_database() AS d',
        );
        expect(shadowed[0]?.v).toMatch(/\(PGlite 0\.5\.8\)/);
        expect(shadowed[0]?.d).toBe('pos_production');

        // The guard is unmoved: it still reports what the server itself is.
        const identity = await connectionIdentity(tx);
        expect(identity).toEqual(truth);
        expect(resetPermission(identity, undefined)).toEqual(
          resetPermission(truth, undefined),
        );

        throw new Error(ROLLBACK);
      }),
    ).rejects.toThrow(ROLLBACK);

    // The rollback held: no shadowing function survives into the rest of the suite.
    const leftovers = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_catalog.pg_proc p
         JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN ('version', 'current_database')`,
    );
    expect(leftovers[0]?.n).toBe(0);
  });
});

/**
 * R-3 BY EXECUTION, on the Postgres leg. Creates a real database whose name does not carry "test",
 * connects to it by explicit URL, and makes the verifier's call. The table must survive.
 *
 * Skipped on PGlite, which has no second database to create. It prints which leg it ran on.
 */
describe.skipIf(!process.env['DATABASE_URL'])('R-3 against a REAL non-test Postgres database', () => {
  const PRODLIKE = 'pos_prodlike_r3';
  /** The superuser URL. Test-only; never the app's DATABASE_URL, whose login cannot CREATE DATABASE. */
  function adminUrl(): string {
    const value = process.env['ADMIN_DATABASE_URL'] ?? '';
    if (value === '') throw new Error('ADMIN_DATABASE_URL must be set on the Postgres leg');
    return value;
  }
  const drivers: DbDriver[] = [];
  afterEach(async () => {
    while (drivers.length > 0) await drivers.pop()?.close();
    const admin = await createDb(adminUrl(), { purpose: 'admin' });
    try {
      await admin.query(`DROP DATABASE IF EXISTS ${PRODLIKE}`);
    } finally {
      await admin.close();
    }
  });

  it('resetPublicSchema(prodDb, {}) refuses, and the table in that database survives', async () => {
    // CREATE DATABASE needs a superuser: ADMIN_DATABASE_URL (O-4 unit 2), never the app's login.
    const admin = await createDb(adminUrl(), { purpose: 'admin' });
    drivers.push(admin);
    await admin.query(`DROP DATABASE IF EXISTS ${PRODLIKE}`);
    await admin.query(`CREATE DATABASE ${PRODLIKE}`);

    const url = new URL(adminUrl());
    url.pathname = `/${PRODLIKE}`;
    const prodDb = await createDb(url.toString(), { purpose: 'admin' });
    drivers.push(prodDb);
    await prodDb.query('CREATE TABLE journal_event (event_id uuid PRIMARY KEY)');
    await prodDb.query("INSERT INTO journal_event VALUES ('018f5f6e-0000-7000-8000-000000000001')");

    await expect(resetPublicSchema(prodDb, {})).rejects.toBeInstanceOf(RefusedSchemaResetError);

    const rows = await prodDb.query<{ n: number }>('SELECT count(*)::int AS n FROM journal_event');
    expect(rows[0]?.n).toBe(1);
    // eslint-disable-next-line no-console -- the leg must be visible in CI output; see D-10.
    console.log(`R-3: refused to drop ${PRODLIKE} on a real Postgres server; its row survived.`);
  });
});
