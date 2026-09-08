/**
 * The guarded test-schema reset — build unit U-S1, decision D-13.
 *
 * ⚠️ THE POINT OF THIS FILE IS THE REFUSAL PATH. D-13 exists because seven copies of an unguarded
 * `DROP SCHEMA public CASCADE` would each have destroyed a five-year statutory record if
 * `DATABASE_URL` pointed at a real database. A guard that has only ever been observed saying "yes"
 * is not known to be a guard, so every test below that asserts an ALLOW is paired with one that
 * asserts a REFUSAL on the neighbouring input.
 *
 * The last test drives the real `resetPublicSchema` against a fake `Db` and asserts the statement
 * was NOT issued — because "it threw" and "it did not run the DROP" are two different claims, and
 * only the second one is the one that matters.
 */
import { describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/port';
import {
  databaseNameFromUrl,
  RefusedSchemaResetError,
  RESET_OPT_IN_VARIABLE,
  resetPermission,
  resetPublicSchema,
  TEST_DATABASE_NAME_PATTERN,
} from './reset-schema';

/** Records every statement it is asked to run, and runs none of them. */
function recordingDb(): { db: Db; statements: string[] } {
  const statements: string[] = [];
  const db: Db = {
    async query<T>(sql: string): Promise<T[]> {
      statements.push(sql);
      return [];
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      return fn(db);
    },
  };
  return { db, statements };
}

describe('databaseNameFromUrl', () => {
  it('reads the database name from a postgres URL', () => {
    expect(databaseNameFromUrl('postgres://pos:pos@localhost:5432/pos_test')).toBe('pos_test');
  });

  it('reads a percent-encoded name', () => {
    expect(databaseNameFromUrl('postgres://h/pos%20test')).toBe('pos test');
  });

  it('returns undefined for a URL with no database path', () => {
    expect(databaseNameFromUrl('postgres://pos:pos@localhost:5432')).toBeUndefined();
    expect(databaseNameFromUrl('postgres://pos:pos@localhost:5432/')).toBeUndefined();
  });

  it('returns undefined for something that is not a URL at all', () => {
    expect(databaseNameFromUrl('not a url')).toBeUndefined();
    expect(databaseNameFromUrl('')).toBeUndefined();
  });

  it('returns undefined rather than guessing when the path has more than one segment', () => {
    expect(databaseNameFromUrl('postgres://h/a/b')).toBeUndefined();
  });
});

describe('TEST_DATABASE_NAME_PATTERN', () => {
  // Each ACCEPTED name is one edit away from a REJECTED one. A pattern that accepted everything,
  // or that was a bare `includes('test')`, fails at least one row of each table.
  const accepted = ['pos_test', 'test', 'tests', 'pos-test-17', 'TEST', 'ci_tests_2b', 'test_pos'];
  const rejected = [
    'pos',
    'postgres',
    'pos_production',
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

describe('resetPermission', () => {
  it('allows an unset DATABASE_URL, because that selects an in-process PGlite database', () => {
    expect(resetPermission(undefined, undefined)).toEqual({ allowed: true, reason: 'pglite' });
    expect(resetPermission('', undefined)).toEqual({ allowed: true, reason: 'pglite' });
  });

  it("allows CI's own DATABASE_URL", () => {
    // Kept byte-identical to `.github/workflows/ci.yml`. If CI's database is ever renamed to
    // something without "test" in it, this test is where that is found out.
    expect(resetPermission('postgres://pos:pos@localhost:5432/pos_test', undefined)).toEqual({
      allowed: true,
      reason: 'test-database-name',
    });
  });

  it('REFUSES a database whose name does not carry "test" as a segment', () => {
    const permission = resetPermission('postgres://pos:pos@db.internal:5432/pos', undefined);
    expect(permission.allowed).toBe(false);
    expect(permission.reason).toContain('"pos"');
  });

  it('REFUSES a name that merely contains the substring "test"', () => {
    expect(resetPermission('postgres://h/latest_orders', undefined).allowed).toBe(false);
  });

  it('REFUSES a DATABASE_URL it cannot read a database name out of', () => {
    const permission = resetPermission('postgres://h', undefined);
    expect(permission.allowed).toBe(false);
    expect(permission.reason).toContain('cannot be vouched for');
  });

  it('allows any target when the explicit opt-in is set', () => {
    expect(resetPermission('postgres://h/pos_production', '1')).toEqual({
      allowed: true,
      reason: 'explicit-opt-in',
    });
  });

  it('does NOT treat an empty, "0" or "false" opt-in as opting in', () => {
    // A variable exported as empty in a shell profile must not silently disarm the guard.
    for (const value of ['', '0', 'false', 'FALSE']) {
      expect(resetPermission('postgres://h/pos_production', value).allowed).toBe(false);
    }
  });
});

describe('resetPublicSchema', () => {
  it('issues the DROP when the target is allowed', async () => {
    const { db, statements } = recordingDb();
    await resetPublicSchema(db, { DATABASE_URL: 'postgres://h/pos_test' });
    expect(statements).toEqual(['DROP SCHEMA public CASCADE; CREATE SCHEMA public;']);
  });

  it('THROWS and issues NO STATEMENT AT ALL when the target is refused', async () => {
    const { db, statements } = recordingDb();
    await expect(
      resetPublicSchema(db, { DATABASE_URL: 'postgres://pos@prod.internal:5432/pos' }),
    ).rejects.toBeInstanceOf(RefusedSchemaResetError);
    // The load-bearing half. `rejects` alone would still pass against a helper that dropped the
    // schema and then threw.
    expect(statements).toEqual([]);
  });

  it('names the opt-in variable in the refusal, so the message is actionable', async () => {
    const { db } = recordingDb();
    await expect(
      resetPublicSchema(db, { DATABASE_URL: 'postgres://h/pos' }),
    ).rejects.toThrow(RESET_OPT_IN_VARIABLE);
  });

  it('does not silently skip: a refused reset is never a resolved promise', async () => {
    const { db } = recordingDb();
    // Written as an explicit try/catch rather than `.rejects`, because "returned undefined" and
    // "threw" are the two outcomes D-13 says must not be confused, and this spells out which
    // one happened.
    let threw = false;
    try {
      await resetPublicSchema(db, { DATABASE_URL: 'postgres://h/pos' });
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
  });
});
