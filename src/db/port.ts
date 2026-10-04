/**
 * The `Db` port — PLAN.md §4.5, build unit U-0.
 *
 * FROZEN. A unit may IMPLEMENT this interface. No unit may WIDEN it without coming back to
 * `.planning/event-core-sale-contract/PLAN.md`. If you need something this port does not give
 * you, that is an escalation, not an edit.
 */

/**
 * The frozen signature, transcribed verbatim from PLAN.md §4.5.
 *
 * Two drivers implement it (PLAN.md P-D2): `src/db/pglite.ts` in local dev and test,
 * `src/db/postgres.ts` against a real Postgres 17 in CI and production. The same migrations and
 * the same test suite run against both — that is the only thing catching a PGlite/Postgres
 * divergence, so neither driver may quietly special-case itself.
 */
export interface Db {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

/**
 * A driver handle. This is NOT a widening of `Db` — `close()` is connection lifecycle, not data
 * access, and nothing in `src/` should take a `DbDriver` where a `Db` would do. Bootstrapping and
 * test setup own the handle; everything else is handed a `Db`.
 */
export interface DbDriver extends Db {
  close(): Promise<void>;
}

/**
 * Postgres type OIDs whose default JavaScript representation DIFFERS between the two drivers, or
 * is wrong in both. Every driver applies the same overrides, and this is the single place they
 * are stated. Getting this wrong is exactly the silent divergence P-D2 warns about.
 *
 *   20   int8/bigint  — pg returns a STRING, PGlite returns a BIGINT. Forced to `bigint` in both.
 *                       Money is bigint minor units; a `number` here would be a precision bug
 *                       waiting five years to appear.
 *   1082 date         — BOTH default to a JavaScript `Date`, parsed in the process's LOCAL zone.
 *                       `trans_date` is a Europe/Copenhagen *rendering* that must reproduce
 *                       byte-for-byte; turning it into a `Date` on a UTC CI runner is how it
 *                       stops doing that. Forced to the raw `YYYY-MM-DD` string in both.
 *   1700 numeric      — string in both already; pinned so an upgrade cannot change it. `qnt` is
 *                       SAF-T Amount6decimals and must never become a float.
 *
 * Deliberately NOT overridden:
 *   1184 timestamptz  — a `Date` is correct: it is a UTC instant, and it is the truth.
 *   1083 time         — a string in both, which is what the signed string needs.
 *   17   bytea        — pg gives a Buffer, PGlite a Uint8Array. Buffer IS a Uint8Array, so code
 *                       that types the column as `Uint8Array` is correct against both.
 */
export const PG_TYPE = {
  INT8: 20,
  DATE: 1082,
  NUMERIC: 1700,
} as const;

/**
 * What a `createDb()` handle is for (O-4 unit 2, PLAN-U2 §4.2). Additive; `Db`/`DbDriver` are not
 * widened.
 *
 *   'app'   (the default) the application. On the Postgres driver, the connection is checked by
 *           `assertAppConnection` (`./role-check`) and REFUSED if it is a superuser, (a member of)
 *           the schema owner, or can write a journal table; the pool is closed and the
 *           `AppConnectionRefusedError` rethrown.
 *   'admin' tooling that must connect as the owner or a superuser: `db/migrate.ts` and the test
 *           harness's owner/admin handles. Nothing in `src/` passes it.
 */
export interface CreateDbOptions {
  readonly purpose?: 'app' | 'admin';
}

/**
 * Open a database using whichever driver the environment selects (PLAN.md P-D2).
 *
 *   DATABASE_URL unset -> PGlite, in-process, a brand-new empty database per call. This is what
 *                         gives AC-2 a genuinely disposable empty store per test run with no
 *                         Docker and no `psql` on the machine.
 *   DATABASE_URL set   -> real Postgres 17. DATABASE_URL is the APPLICATION's login (`pos_app`);
 *                         migrations read MIGRATION_DATABASE_URL instead (`db/migrate.ts`).
 *
 * The role check runs on the POSTGRES branch only. The PGlite branch has no check BY CONSTRUCTION:
 * it is in-process and single-user, and that user is a superuser, so the check could only ever
 * refuse. That is the stated temporary control of D-186, not an oversight, and it is decided by
 * which driver is built, not by an environment read or by `version()`.
 *
 * The imports are dynamic so that this module stays dependency-free and the PGlite WASM bundle is
 * never loaded on the Postgres leg (and vice versa).
 */
export async function createDb(
  url: string | undefined = process.env['DATABASE_URL'],
  options: CreateDbOptions = {},
): Promise<DbDriver> {
  if (url && url.length > 0) {
    const { createPostgresDriver } = await import('./postgres');
    const driver = createPostgresDriver(url);
    if (options.purpose !== 'admin') {
      const { assertAppConnection } = await import('./role-check');
      try {
        await assertAppConnection(driver);
      } catch (error) {
        await driver.close();
        throw error;
      }
    }
    return driver;
  }
  const { createPGliteDriver } = await import('./pglite');
  return createPGliteDriver();
}
