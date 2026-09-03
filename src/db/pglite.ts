/**
 * PGlite driver — PLAN.md P-D2, build unit U-0.
 *
 * The local/test half of the two-driver strategy. PGlite is Postgres compiled to WASM, running
 * in-process: no Docker, no `psql`, no service to start, and a genuinely empty database per
 * `createPGliteDriver()` call — which is what AC-2's "replay into an empty store" needs.
 *
 * The trade-off is named in P-D2 and is not hidden here: a behaviour that differs between PGlite
 * and real Postgres would only surface in CI. That is why the same migrations and the same suite
 * run against both, and why this file contains no PGlite-specific SQL of its own.
 */
import { PGlite } from '@electric-sql/pglite';
import type { Transaction as PGliteTransaction } from '@electric-sql/pglite';
import { PG_TYPE, type Db, type DbDriver } from './port';

/** See `PG_TYPE` in `./port` for why each of these three is overridden and the others are not. */
const parsers = {
  [PG_TYPE.INT8]: (value: string) => BigInt(value),
  [PG_TYPE.DATE]: (value: string) => value,
  [PG_TYPE.NUMERIC]: (value: string) => value,
};

const serializers = {
  [PG_TYPE.INT8]: (value: unknown) => String(value),
};

/**
 * PGlite splits single-statement (`query`, extended protocol, parameters allowed) from
 * multi-statement (`exec`, simple protocol, no parameters). `node-postgres` does not — it accepts
 * both through one call. This shim hides the difference so that a migration file, which is many
 * statements and no parameters, runs identically through `Db.query` on either driver.
 */
async function run<T>(
  handle: PGlite | PGliteTransaction,
  sql: string,
  params?: unknown[],
): Promise<T[]> {
  if (params === undefined || params.length === 0) {
    const results = await handle.exec(sql, { parsers, serializers });
    const last = results.at(-1);
    return (last?.rows ?? []) as T[];
  }
  const result = await handle.query<T>(sql, params as unknown[], { parsers, serializers });
  return result.rows;
}

function wrapTransaction(tx: PGliteTransaction): Db {
  return {
    query: <T>(sql: string, params?: unknown[]) => run<T>(tx, sql, params),
    // A `transaction()` on an object that IS already a transaction joins the enclosing one rather
    // than opening a second. P-D6 depends on this: `NumberAllocator.allocate(tx, ...)` must run
    // inside the caller's finalisation transaction so a rollback consumes no number. There are no
    // savepoints here — a nested "transaction" that could commit independently would break that.
    transaction: <T>(fn: (inner: Db) => Promise<T>) => fn(wrapTransaction(tx)),
  };
}

export async function createPGliteDriver(): Promise<DbDriver> {
  const pg = await PGlite.create({ parsers, serializers });
  return {
    query: <T>(sql: string, params?: unknown[]) => run<T>(pg, sql, params),
    transaction: <T>(fn: (tx: Db) => Promise<T>) => pg.transaction<T>((tx) => fn(wrapTransaction(tx))),
    close: () => pg.close(),
  };
}
