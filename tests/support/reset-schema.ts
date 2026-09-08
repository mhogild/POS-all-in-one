/**
 * The guarded test-schema reset — build unit U-S1, decision D-13.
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
 * firing against whatever `DATABASE_URL` happened to name. `DATABASE_URL=<a real database> npm test`
 * therefore destroyed `journal_event` and `journal_transaction` — a record bogføringsloven requires
 * be retained for **five years** — with no confirmation, no environment check and no warning. The
 * copies were spreading: U-0 wrote one, and wave B and C inherited six more.
 *
 * D-13 ruled this a defect rather than an `ESCALATION.md` §1 stop (no production database for this
 * product exists; the destructive act needs an operator to aim `DATABASE_URL` at a real database and
 * run a test suite) and scheduled the single guarded helper here.
 *
 * ===========================================================================
 * THE RULE
 * ===========================================================================
 *
 * `resetPublicSchema` refuses to run unless one of these holds:
 *
 *   1. `DATABASE_URL` is unset or empty. That selects PGlite (`src/db/port.ts`), which is a
 *      brand-new in-process database per `createDb()` call — there is nothing to destroy, and the
 *      `DROP SCHEMA` is a no-op that keeps the two legs running literally the same code.
 *   2. `DATABASE_URL` names a database whose name matches `TEST_DATABASE_NAME_PATTERN` below. CI's
 *      is `pos_test`.
 *   3. `ALLOW_DESTRUCTIVE_SCHEMA_RESET=1` is set — the explicit, typed-out opt-in for the operator
 *      who genuinely means it (a scratch database with an unhelpful name, say).
 *
 * Otherwise it **throws**. It never silently skips: a reset that quietly did not happen leaves the
 * next test running against another test's rows, which is a different bug that looks like flake.
 * Loud is the whole point.
 *
 * WHAT THIS DOES NOT CLAIM. It is a name check, not an authorisation check. A production database
 * called `pos_test`, or an operator who sets the opt-in variable, gets through — by design; the
 * guard is a guard rail against an accident, not a permission system. Database-level GRANTs and
 * backup posture are SPEC O-4's named residue and are not this file's.
 */
import type { Db } from '../../src/db/port';

/**
 * The environment variable that waives the name check. Spelled out rather than something short,
 * because it should be uncomfortable to type.
 */
export const RESET_OPT_IN_VARIABLE = 'ALLOW_DESTRUCTIVE_SCHEMA_RESET';

/**
 * A database name is a test database when it carries `test` or `tests` as a whole segment —
 * delimited by the start or end of the name, or by any character that is not a letter or a digit.
 *
 * Deliberately NOT a bare `includes('test')`. That would accept `latest_orders`, and a substring
 * match is exactly the kind of near-miss that makes a guard feel safe without being safe.
 *
 *   pos_test      ✓ (this is CI's)      pos            ✗
 *   test          ✓                     pos_production ✗
 *   pos-test-17   ✓                     latest         ✗  ("test" is not a segment)
 *   tests         ✓                     mytestdb       ✗  (no delimiter on either side)
 */
export const TEST_DATABASE_NAME_PATTERN = /(?:^|[^a-z0-9])tests?(?:[^a-z0-9]|$)/i;

/** Why a reset was allowed, or the fact that it was not. Returned so tests can assert on it. */
export type ResetPermission =
  | { readonly allowed: true; readonly reason: 'pglite' | 'test-database-name' | 'explicit-opt-in' }
  | { readonly allowed: false; readonly reason: string };

/**
 * The database name a `postgres://` URL points at, or `undefined` if it cannot be determined.
 *
 * `undefined` is a refusal, not a default: a URL this cannot read is a URL whose target this cannot
 * vouch for.
 */
export function databaseNameFromUrl(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  // `new URL('postgres://h/pos_test').pathname` is '/pos_test'. Strip the single leading slash and
  // nothing else — a name containing a slash is not a name we can vouch for.
  const path = parsed.pathname.replace(/^\//, '');
  if (path.length === 0 || path.includes('/')) return undefined;
  return decodeURIComponent(path);
}

/**
 * Decides whether `DROP SCHEMA public CASCADE` may run against this environment.
 *
 * Pure, and takes its inputs as arguments rather than reading `process.env` itself, so the refusal
 * path is testable without mutating the environment of a running suite.
 */
export function resetPermission(
  databaseUrl: string | undefined,
  optIn: string | undefined,
): ResetPermission {
  if (optIn !== undefined && optIn !== '' && optIn !== '0' && optIn.toLowerCase() !== 'false') {
    return { allowed: true, reason: 'explicit-opt-in' };
  }
  if (databaseUrl === undefined || databaseUrl === '') {
    return { allowed: true, reason: 'pglite' };
  }
  const name = databaseNameFromUrl(databaseUrl);
  if (name === undefined) {
    return {
      allowed: false,
      reason:
        'DATABASE_URL is set but no database name could be read from it, so the target cannot be ' +
        'vouched for',
    };
  }
  if (!TEST_DATABASE_NAME_PATTERN.test(name)) {
    return {
      allowed: false,
      reason: `DATABASE_URL names the database ${JSON.stringify(name)}, which does not carry "test" as a whole segment`,
    };
  }
  return { allowed: true, reason: 'test-database-name' };
}

/** Thrown instead of dropping a schema this helper cannot vouch for. */
export class RefusedSchemaResetError extends Error {
  constructor(readonly detail: string) {
    super(
      `Refusing to run DROP SCHEMA public CASCADE: ${detail}.\n` +
        `\n` +
        `This would destroy journal_event and journal_transaction, which bogføringsloven requires ` +
        `be retained for five years.\n` +
        `\n` +
        `If you genuinely mean it, name a database whose name carries "test" as a whole segment, or ` +
        `set ${RESET_OPT_IN_VARIABLE}=1.`,
    );
    this.name = 'RefusedSchemaResetError';
  }
}

/**
 * Drops and recreates the `public` schema, after checking it is allowed to.
 *
 * Every test file that needs a known-empty database calls this and nothing else. On the Postgres
 * leg the database is shared across the whole run, so each suite starts from an empty schema; on
 * PGlite it is a no-op against a brand-new in-process database, which is why the same call is made
 * on both legs rather than branching on the driver.
 */
export async function resetPublicSchema(
  db: Db,
  env: { DATABASE_URL?: string | undefined; [key: string]: string | undefined } = process.env,
): Promise<void> {
  const permission = resetPermission(env['DATABASE_URL'], env[RESET_OPT_IN_VARIABLE]);
  if (!permission.allowed) {
    throw new RefusedSchemaResetError(permission.reason);
  }
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
}
