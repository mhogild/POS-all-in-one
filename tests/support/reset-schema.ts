/**
 * The guarded test-schema reset — build unit U-S1, decision D-13, review finding R-3.
 *
 * Not a test file itself; `vitest.config.ts` collects `*.test.ts` only. Its own tests live in
 * `tests/support/reset-schema.test.ts`.
 *
 * ===========================================================================
 * WHAT THIS REPLACED, AND WHY IT IS NOT A STYLE FIX
 * ===========================================================================
 *
 * Seven test files each carried their own unguarded
 *
 *     await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
 *
 * firing against whatever database they were handed. Aimed at a real database, that destroyed
 * `journal_event` and `journal_transaction` — a record bogføringsloven requires be retained for
 * **five years** — with no confirmation and no check. D-13 ruled it a defect rather than an
 * `ESCALATION.md` §1 stop and scheduled the single guarded helper here.
 *
 * ===========================================================================
 * THE GUARD ASKS THE CONNECTION, NOT THE ENVIRONMENT (R-3)
 * ===========================================================================
 *
 * The first version of this guard decided from `process.env.DATABASE_URL`. That was the wrong
 * question: `createDb` accepts an explicit URL, so the environment can say "PGlite" while the
 * handle is a real Postgres connection. The independent verifier proved it by execution:
 * `resetPublicSchema(prodDb, {})` read the empty environment as PGlite and dropped the schema of a
 * real Postgres database called `pos_prodlike`.
 *
 * So the guard now interrogates the very `Db` it is about to drop, with one read-only query:
 *
 *     SELECT pg_catalog.version() AS version, pg_catalog.current_database() AS database
 *
 * (schema-qualified since N-3, so a `public.version()` cannot answer for the server)
 *
 * and allows the DROP only when:
 *
 *   1. `version()` identifies the connection as **PGlite** (`… (PGlite 0.5.8) on wasm32 …`).
 *      `src/db/pglite.ts` creates an in-memory database per `createDb` call, so there is nothing
 *      to destroy. Or
 *   2. it is any other server and `current_database()` carries `test` or `tests` as a whole
 *      segment (`TEST_DATABASE_NAME_PATTERN`). CI's database is `pos_test`. Or
 *   3. it is any other server and `ALLOW_DESTRUCTIVE_SCHEMA_RESET` is exactly `1`. Not `yes`, not
 *      `true`, not `on`: a value such as `no` or `off` must never read as consent, and the only
 *      way to guarantee that is to accept one spelling.
 *
 * Otherwise it **throws**, before issuing any statement other than the identity query. It never
 * silently skips: a reset that quietly did not happen leaves the next test running against another
 * test's rows, which is a different bug that looks like flake. If the identity query itself fails,
 * that error propagates and nothing is dropped.
 *
 * Because the answer comes from the server, URL spellings stop mattering: a `?dbname=` parameter,
 * a Unix-socket host, or a percent-encoded name all resolve to what `current_database()` says.
 *
 * WHAT THIS DOES NOT CLAIM. It is a name check, not an authorisation check. A production database
 * called `pos_test`, or an operator who sets the opt-in to `1`, gets through, by design: the guard
 * is a rail against an accident, not a permission system. The PGlite branch trusts `version()`;
 * a PGlite opened on a persistent data directory would also be allowed, and no such driver exists
 * in this repository.
 *
 * WHICH HANDLE (O-4 unit 2). The reset runs on the OWNER handle (`tests/support/db-handles.ts`):
 * on Postgres `pos_owner` owns schema `public` and holds CREATE on the database, and the app role
 * `pos_app` cannot drop anything. Postgres (CI today; any future server deployment): the app holds
 * only SELECT, INSERT on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by privilege
 * (`42501`) before the `ENABLE ALWAYS` triggers (`0003`, `P0001`) are reached; still able to bypass:
 * the owner role `pos_owner` (through the migration login) and any superuser, which is credential
 * custody and operations (bogføringsloven § 15 nr. 1–2). PGlite offline tills: single-user
 * superuser, so role separation cannot apply; the control there is the triggers plus detection by
 * the signature chain and receipt digest, a stated temporary control (D-186). Backup posture remains
 * SPEC O-4's residue.
 */
import type { Db } from '../../src/db/port';

/**
 * The environment variable that waives the name check on a real server. Spelled out rather than
 * something short, because it should be uncomfortable to type.
 */
export const RESET_OPT_IN_VARIABLE = 'ALLOW_DESTRUCTIVE_SCHEMA_RESET';

/** The one value of `RESET_OPT_IN_VARIABLE` that opts in. Everything else, including `yes`, does not. */
export const RESET_OPT_IN_VALUE = '1';

/**
 * A database name is a test database when it carries `test` or `tests` as a whole segment —
 * delimited by the start or end of the name, or by any character that is not a letter or a digit.
 *
 * Deliberately NOT a bare `includes('test')`. That would accept `latest_orders`.
 *
 *   pos_test      ✓ (this is CI's)      pos            ✗
 *   test          ✓                     pos_production ✗
 *   pos-test-17   ✓                     latest         ✗  ("test" is not a segment)
 *   tests         ✓                     mytestdb       ✗  (no delimiter on either side)
 */
export const TEST_DATABASE_NAME_PATTERN = /(?:^|[^a-z0-9])tests?(?:[^a-z0-9]|$)/i;

/** `version()` on the in-process driver reads `PostgreSQL 18.3 (PGlite 0.5.8) on wasm32-…`. */
const PGLITE_VERSION_PATTERN = /\(PGlite \d/;

/** What the connection says about itself. */
export interface ConnectionIdentity {
  readonly version: string;
  readonly database: string;
}

/** Why a reset was allowed, or the fact that it was not. Returned so tests can assert on it. */
export type ResetPermission =
  | { readonly allowed: true; readonly reason: 'pglite' | 'test-database-name' | 'explicit-opt-in' }
  | { readonly allowed: false; readonly reason: string };

/** Thrown instead of dropping a schema this helper cannot vouch for. */
export class RefusedSchemaResetError extends Error {
  constructor(readonly detail: string) {
    super(
      `Refusing to run DROP SCHEMA public CASCADE: ${detail}.\n` +
        `\n` +
        `This would destroy journal_event and journal_transaction, which bogføringsloven requires ` +
        `be retained for five years.\n` +
        `\n` +
        `If you genuinely mean it, connect to a database whose name carries "test" as a whole ` +
        `segment, or set ${RESET_OPT_IN_VARIABLE}=${RESET_OPT_IN_VALUE} exactly.`,
    );
    this.name = 'RefusedSchemaResetError';
  }
}

/**
 * Asks the connection what it is. Read-only.
 *
 * ⚠️ SCHEMA-QUALIFIED TO `pg_catalog`, DELIBERATELY (N-3). The whole point of asking the connection
 * rather than the environment (R-3) is that the answer cannot be staged — and an answer a `public`
 * function can shadow is staged. A `public.version()` returning `'… (PGlite 0.5.8) …'` makes
 * `resetPermission` answer `pglite` for a connection that is not in-process at all, which is
 * `DROP SCHEMA public CASCADE` against a live five-year journal.
 *
 * ⚠️ MEASURED, NOT ASSUMED — and narrower than it first looks. With the DEFAULT `search_path`
 * (`public`, with `pg_catalog` unnamed) Postgres searches `pg_catalog` implicitly FIRST, and the
 * shadow does NOT win: probed by execution on this driver, an unqualified `version()` still
 * returned the real `PostgreSQL 18.3 (PGlite 0.5.8)` with a `public.version()` in place. The shadow
 * wins only when `search_path` names `public` BEFORE `pg_catalog` — ordinary, legal, and something
 * an application or a role default may well do. So this is hardening against a configuration the
 * guard does not control, not a live hole; the test pins the behaviour either way.
 */
export async function connectionIdentity(db: Db): Promise<ConnectionIdentity> {
  const rows = await db.query<{ version: unknown; database: unknown }>(
    'SELECT pg_catalog.version() AS version, pg_catalog.current_database() AS database',
  );
  const row = rows[0];
  if (row === undefined || typeof row.version !== 'string' || typeof row.database !== 'string') {
    throw new RefusedSchemaResetError(
      'the connection did not report its version and database name, so the target cannot be vouched for',
    );
  }
  return { version: row.version, database: row.database };
}

/**
 * Decides whether `DROP SCHEMA public CASCADE` may run against this connection.
 *
 * Pure, and takes the identity and the opt-in value as arguments, so the refusal path is testable
 * without a real server and without mutating the environment of a running suite.
 */
export function resetPermission(
  identity: ConnectionIdentity,
  optIn: string | undefined,
): ResetPermission {
  if (PGLITE_VERSION_PATTERN.test(identity.version)) {
    return { allowed: true, reason: 'pglite' };
  }
  if (TEST_DATABASE_NAME_PATTERN.test(identity.database)) {
    return { allowed: true, reason: 'test-database-name' };
  }
  if (optIn === RESET_OPT_IN_VALUE) {
    return { allowed: true, reason: 'explicit-opt-in' };
  }
  return {
    allowed: false,
    reason:
      `the connection is to the database ${JSON.stringify(identity.database)}, which does not ` +
      `carry "test" as a whole segment, on a server that is not PGlite`,
  };
}

/**
 * Drops and recreates the `public` schema, after asking the connection whether it may.
 *
 * `env` is read for the opt-in variable ONLY. It no longer selects anything: which database this
 * drops is decided by `db`, so `db` is what the guard asks.
 */
export async function resetPublicSchema(
  db: Db,
  env: { readonly [key: string]: string | undefined } = process.env,
): Promise<void> {
  const permission = resetPermission(await connectionIdentity(db), env[RESET_OPT_IN_VARIABLE]);
  if (!permission.allowed) {
    throw new RefusedSchemaResetError(permission.reason);
  }
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
}
