/**
 * Real-Postgres driver — PLAN.md P-D2, build unit U-0.
 *
 * The CI and production half of the two-driver strategy. Selected by `DATABASE_URL`; CI points it
 * at a Postgres 17 service container and runs the same migrations and the same suite that ran
 * against PGlite locally. That second run is the only thing that catches a PGlite divergence, so
 * this file contains no Postgres-specific SQL of its own either.
 *
 * Which ROLE a connection is (O-4 unit 2) is not decided here: this driver cannot tell the app from
 * tooling. `createDb()` in `./port` runs `assertAppConnection` (`./role-check`) on the handle this
 * returns, unless the caller is tooling (`purpose: 'admin'`).
 */
import pg from 'pg';
import { PG_TYPE, type Db, type DbDriver } from './port';

/**
 * See `PG_TYPE` in `./port` for why each of these three is overridden and the others are not.
 * `node-postgres` type parsers are process-global, so they are applied once here; the values must
 * stay identical to the PGlite driver's or the two drivers silently disagree about what a `bigint`
 * column is.
 */
function applyTypeParsers(): void {
  pg.types.setTypeParser(PG_TYPE.INT8, (value: string) => BigInt(value));
  pg.types.setTypeParser(PG_TYPE.DATE, (value: string) => value);
  pg.types.setTypeParser(PG_TYPE.NUMERIC, (value: string) => value);
}

/**
 * Multi-statement SQL (a migration file) reaches Postgres through the simple query protocol,
 * which `node-postgres` uses whenever there are no parameters. Parameterised calls go through the
 * extended protocol and are single-statement, as they should be. This matches the PGlite driver's
 * `exec`/`query` split exactly.
 */
async function run<T>(
  handle: pg.Pool | pg.PoolClient,
  sql: string,
  params?: unknown[],
): Promise<T[]> {
  const result =
    params === undefined || params.length === 0
      ? await handle.query(sql)
      : await handle.query(sql, params as unknown[]);
  // A multi-statement simple query yields an array of results; the last one is the answer, which
  // is the same rule the PGlite driver applies.
  const rows = Array.isArray(result) ? result.at(-1)?.rows : result.rows;
  return (rows ?? []) as T[];
}

function wrapClient(client: pg.PoolClient): Db {
  return {
    query: <T>(sql: string, params?: unknown[]) => run<T>(client, sql, params),
    // Joins the enclosing transaction rather than opening a second one — identical to the PGlite
    // driver, and required by P-D6: a rolled-back finalisation must consume no consecutive number,
    // which only holds if `allocate(tx, ...)` really is inside the caller's transaction.
    transaction: <T>(fn: (inner: Db) => Promise<T>) => fn(wrapClient(client)),
  };
}

export function createPostgresDriver(connectionString: string): DbDriver {
  applyTypeParsers();
  const pool = new pg.Pool({ connectionString });
  return {
    query: <T>(sql: string, params?: unknown[]) => run<T>(pool, sql, params),
    transaction: async <T>(fn: (tx: Db) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrapClient(client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
