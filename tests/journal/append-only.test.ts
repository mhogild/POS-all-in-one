/**
 * AC-1, proven — PLAN.md §6 U-1's first verification step:
 *
 *   "a test attempts `UPDATE` and `DELETE` on `journal_event` and `journal_transaction` through
 *    every exported path and **fails**."
 *
 * "Every exported path" is taken literally and covered three ways, because each catches something
 * the others cannot:
 *
 *   * the repository's exported surface is enumerated by REFLECTION and asserted to contain no
 *     mutating function — a test that named the functions by hand would pass forever after
 *     someone added an eleventh;
 *   * every mutating statement form is attempted through the guarded `Db` — the arbitrary-SQL hole
 *     that `Db.query(sql)` is by design — and refused;
 *   * the SAME statement is then run through an UNGUARDED handle and SUCCEEDS, which is what
 *     proves the guard is doing the work rather than the database happening to refuse it.
 *
 * Runs on both drivers (P-D2). The mutating SQL in this file is real; it lives in `tests/`, which
 * `tools/lint/no-journal-mutation.ts` does not scan, precisely so the violating text can exist
 * somewhere it is executed against a guard rather than against production data.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  appendOnly,
  assertNoJournalMutation,
  findJournalMutations,
  JournalMutationError,
  JOURNAL_TABLES,
  stripSqlComments,
} from '../../src/journal/append-only';
import * as repository from '../../src/journal/repository';
import { aTransaction, anEvent, closeAll, ID, migratedDb } from './helpers';
import type { Db } from '../../src/db/port';

afterEach(closeAll);

/** Seeds one event and one transaction so a mutation has something real to aim at. */
async function withARecordedTransaction(): Promise<Db> {
  const db = await migratedDb();
  await repository.append(db, anEvent());
  await repository.appendTransaction(db, aTransaction());
  return db;
}

describe('the repository exposes append and read functions ONLY (PLAN §6 U-1 contract)', () => {
  const exported = Object.entries(repository as unknown as Record<string, unknown>)
    .filter(([, value]) => typeof value === 'function')
    .map(([name]) => name);

  it('exports at least one function, so the reflection below is not vacuously true', () => {
    expect(exported.length).toBeGreaterThan(0);
  });

  it('exports no name that reads as a mutation, at any visibility', () => {
    // The module has no non-exported mutating helper either — `no-journal-mutation` proves that
    // over the file's whole text, including private functions.
    const mutating = exported.filter((name) =>
      /^(update|delete|remove|destroy|drop|truncate|patch|set|upsert|merge|edit|modify|purge)/i.test(
        name,
      ),
    );
    expect(mutating).toEqual([]);
  });

  it('names every exported function `append*` or `read*`, so a new one cannot slip in unnamed', () => {
    const misnamed = exported.filter((name) => !/^(append|read)/.test(name));
    expect(misnamed).toEqual([]);
  });
});

/**
 * *** THE SPELLING MATRIX. This is the load-bearing part of the file. ***
 *
 * The first version of this unit shipped green with three executed bypasses, and the reason was
 * here rather than in the guard: the matrix ran ONE spelling per verb, so nothing in it would have
 * caught a narrowing of the table pattern. Every entry below is a spelling a real tool or a real
 * person writes — `pg_dump` quotes both halves of `"public"."journal_event"`, and a comma list is
 * the natural way to truncate several tables at once, especially since CONTRACT §7.5 advertises
 * the projections as freely mutable.
 *
 * ⚠️ If `tableReference`, `OBJECT_LIST_PREFIX` or the upsert rule is narrowed, this matrix must go
 * red. Add spellings here BEFORE touching the patterns, never after.
 */
const ATTEMPTS = [
  { rule: 'update', sql: (t: string) => `UPDATE ${t} SET company_id = company_id` },
  { rule: 'update', sql: (t: string) => `UPDATE "public"."${t}" SET schema_version = 99` },
  { rule: 'update', sql: (t: string) => `UPDATE public."${t}" SET schema_version = 99` },
  { rule: 'update', sql: (t: string) => `UPDATE "public" . ${t} SET schema_version = 99` },
  { rule: 'update', sql: (t: string) => `UPDATE ONLY "${t}" SET schema_version = 99` },
  { rule: 'delete', sql: (t: string) => `DELETE FROM ${t}` },
  { rule: 'delete', sql: (t: string) => `DELETE FROM "public"."${t}"` },
  { rule: 'delete', sql: (t: string) => `DELETE FROM "public".${t}` },
  { rule: 'delete', sql: (t: string) => `delete from ONLY public."${t}"` },
  { rule: 'truncate', sql: (t: string) => `TRUNCATE TABLE ${t}` },
  // The comma-list bypass: leading with a table the guard permits used to disarm it.
  { rule: 'truncate', sql: (t: string) => `TRUNCATE TABLE proj_tender_totals, ${t} CASCADE` },
  { rule: 'truncate', sql: (t: string) => `TRUNCATE public.company, public.${t}` },
  {
    rule: 'truncate',
    sql: (t: string) => `TRUNCATE company, location, "public"."${t}" RESTART IDENTITY`,
  },
  { rule: 'drop-table', sql: (t: string) => `DROP TABLE ${t}` },
  { rule: 'drop-table', sql: (t: string) => `DROP TABLE IF EXISTS proj_tender_totals, ${t} CASCADE` },
  { rule: 'drop-table', sql: (t: string) => `DROP TABLE IF EXISTS "public"."${t}"` },
  { rule: 'alter-table', sql: (t: string) => `ALTER TABLE ${t} ADD COLUMN x integer` },
  { rule: 'alter-table', sql: (t: string) => `ALTER TABLE "public"."${t}" DROP COLUMN x` },
  { rule: 'merge', sql: (t: string) => `MERGE INTO ${t} USING x ON true WHEN MATCHED THEN DELETE` },
  {
    rule: 'merge',
    sql: (t: string) => `MERGE INTO "public"."${t}" m USING s ON true WHEN MATCHED THEN DELETE`,
  },
  // Both escapes from the old `[^;]{0,4000}` upsert window get an entry each.
  {
    rule: 'upsert-do-update',
    sql: (t: string) =>
      `INSERT INTO ${t} (id) VALUES ('x') ON CONFLICT (id) DO UPDATE SET schema_version = 42`,
  },
  {
    rule: 'upsert-do-update',
    sql: (t: string) =>
      `INSERT INTO ${t} (id, payload) VALUES ('x', '{"note":"a;b"}'::jsonb) ` +
      `ON CONFLICT (id) DO UPDATE SET payload = '{"tampered":true}'::jsonb`,
  },
  {
    rule: 'upsert-do-update',
    sql: (t: string) =>
      `INSERT INTO ${t} (id, payload) VALUES ('x', '{"pad":"${'x'.repeat(5000)}"}'::jsonb) ` +
      `ON CONFLICT (id) DO UPDATE SET schema_version = 43`,
  },
] as const;

describe('AC-1 — every mutating form and spelling, on every protected table, is refused', () => {
  // No database here on purpose: the refusal happens before a driver is ever reached, and giving
  // each of these its own PGlite instance would buy nothing but minutes of CI. The real handle is
  // exercised in the block below, including the reviewer's probe statements verbatim.
  for (const table of JOURNAL_TABLES) {
    for (const [index, { rule, sql }] of ATTEMPTS.entries()) {
      it(`refuses ${rule} #${index} on ${table}`, () => {
        expect(() => assertNoJournalMutation(sql(table)), sql(table).slice(0, 90)).toThrow(
          JournalMutationError,
        );
        expect(() => assertNoJournalMutation(sql(table))).toThrow(
          new RegExp(`"${rule}" statement against the journal table "${table}"`),
        );
      });
    }
  }

  it('refuses DROP SCHEMA, which takes out all five protected tables in one statement', () => {
    for (const sql of [
      'DROP SCHEMA public CASCADE',
      'drop schema if exists "public" cascade',
      'DROP SCHEMA app, public CASCADE',
    ]) {
      expect(() => assertNoJournalMutation(sql), sql).toThrow(JournalMutationError);
      expect(() => assertNoJournalMutation(sql)).toThrow(
        /"drop-schema" statement against the schema holding every journal table/,
      );
    }
  });

  it('does not fire on a longer identifier that merely starts with a protected name', () => {
    for (const sql of [
      'DELETE FROM journal_events_archive',
      'UPDATE journal_transaction_backup SET x = 1',
      'TRUNCATE TABLE transaction_line_staging',
    ]) {
      expect(() => assertNoJournalMutation(sql), sql).not.toThrow();
    }
  });

  it('does not fire on a comma list that names only permitted tables', () => {
    for (const sql of [
      'TRUNCATE TABLE proj_tender_totals, proj_seller_totals CASCADE',
      'DROP TABLE IF EXISTS proj_register_day_totals, proj_tender_totals',
      'UPDATE consecutive_number_counter SET next_value = next_value + 1',
    ]) {
      expect(() => assertNoJournalMutation(sql), sql).not.toThrow();
    }
  });
});

describe('AC-1 — a real guarded Db handle refuses UPDATE and DELETE on the journal', () => {
  it('rejects — as a rejection, not a synchronous throw, since Db.query returns a Promise', async () => {
    const db = appendOnly(await migratedDb());
    for (const table of ['journal_event', 'journal_transaction']) {
      for (const { sql } of ATTEMPTS) {
        // `.rejects` is the assertion, and it is the point: a caller writing
        // `db.query(...).catch(…)` must see the refusal in its handler.
        await expect(db.query(sql(table)), sql(table)).rejects.toThrow(JournalMutationError);
      }
    }
  });

  /**
   * *** THE REGRESSION TEST FOR THE BLOCK. ***
   *
   * These are the code review's probe statements, verbatim. Every one of them EXECUTED through
   * `appendOnly(db)` against a real migrated database and mutated or destroyed real journal rows.
   * They are asserted here against a real handle, not against `assertNoJournalMutation`, because
   * that is how they were found and it is the only form that proves it.
   */
  it('refuses every statement the code review executed through the guard', async () => {
    const raw = await migratedDb();
    await repository.append(raw, anEvent());
    const db = appendOnly(raw);

    const probe = [
      'UPDATE "public"."journal_event" SET schema_version = 99',
      'DELETE FROM "public"."journal_event"',
      'DELETE FROM "public".journal_event',
      'MERGE INTO "public"."journal_event" t USING s ON true WHEN MATCHED THEN DELETE',
      'TRUNCATE TABLE proj_tender_totals, journal_event CASCADE',
      'DROP TABLE IF EXISTS proj_tender_totals, rendered_receipt CASCADE',
      'TRUNCATE public.company, public.journal_event',
      'DROP SCHEMA public CASCADE',
      `INSERT INTO journal_event (event_id, company_id, event_type, occurred_at, payload, schema_version)
       VALUES ('x', 'y', 'sale.finalised', now(), '{"note":"a;b"}'::jsonb, 1)
       ON CONFLICT (event_id) DO UPDATE SET schema_version = 42, payload = '{"tampered":true}'::jsonb`,
    ];

    for (const sql of probe) {
      await expect(db.query(sql), sql.slice(0, 80)).rejects.toThrow(JournalMutationError);
    }

    // Nothing got through: the row is still the one that was appended, untampered.
    const rows = await raw.query<{ n: bigint; v: number }>(
      'SELECT count(*) AS n, max(schema_version) AS v FROM journal_event',
    );
    expect(rows[0]?.n).toBe(1n);
    expect(rows[0]?.v).toBe(1);
  });

  it('refuses a mutation hidden inside a CTE, not just one in leading position', () => {
    expect(() =>
      assertNoJournalMutation(
        `WITH gone AS (DELETE FROM journal_transaction WHERE nr = '1' RETURNING id)
         SELECT count(*) FROM gone`,
      ),
    ).toThrow(JournalMutationError);
  });

  it('re-wraps the transaction handle, so an unguarded Db cannot leak out of a guarded one', async () => {
    const db = appendOnly(await migratedDb());
    await expect(
      db.transaction(async (tx) => {
        await tx.query('DELETE FROM journal_event');
      }),
    ).rejects.toThrow(JournalMutationError);

    // ...and a nested transaction, which P-D6 requires to JOIN the caller's, stays guarded too.
    await expect(
      db.transaction((tx) => tx.transaction((inner) => inner.query('UPDATE journal_event SET schema_version = 2'))),
    ).rejects.toThrow(JournalMutationError);
  });

  /**
   * *** THE TEST THAT MAKES THE OTHERS MEAN SOMETHING. ***
   *
   * Every rejection above would also pass against a database that refused the statement for its
   * own reasons — a missing table, a permissions error, a typo. Here the identical statement is
   * run through an UNGUARDED handle and it succeeds, deleting a real journal row. The guard, and
   * nothing else, is what stands between application code and that outcome.
   */
  it('would otherwise succeed — the database itself does not stop it (SPEC O-4 is still open)', async () => {
    const raw = await withARecordedTransaction();

    const before = await raw.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction');
    expect(before[0]?.n).toBe(1n);

    await raw.query("UPDATE journal_transaction SET nr = '999'");
    const updated = await raw.query<{ nr: string }>('SELECT nr FROM journal_transaction');
    expect(updated[0]?.nr).toBe('999');

    await raw.query('DELETE FROM journal_transaction');
    const after = await raw.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction');
    expect(after[0]?.n).toBe(0n);

    // Which is exactly why database-level GRANTs are named residue (SPEC O-4) and not "done".
    const guarded = appendOnly(raw);
    await expect(guarded.query("UPDATE journal_transaction SET nr = '999'")).rejects.toThrow(
      JournalMutationError,
    );
  });
});

describe('the guard does not refuse what the contract requires to be writable', () => {
  it('allows appends, reads, and a SELECT … FOR UPDATE row lock on a journal table', async () => {
    const db = appendOnly(await migratedDb());

    await expect(repository.append(db, anEvent())).resolves.toEqual({ inserted: true });
    await expect(
      db.query('SELECT event_id FROM journal_event FOR UPDATE'),
    ).resolves.toHaveLength(1);
    await expect(
      db.query('SELECT * FROM journal_event JOIN company ON true FOR UPDATE OF journal_event'),
    ).resolves.toHaveLength(1);
  });

  it('allows ON CONFLICT DO NOTHING, which §3.4 REQUIRES on every journal insert', async () => {
    const db = appendOnly(await migratedDb());
    await repository.append(db, anEvent());
    await expect(repository.append(db, anEvent())).resolves.toEqual({ inserted: false });
  });

  it('allows mutation of the three projections — the tables §7.5 names as legitimately mutable', async () => {
    const db = appendOnly(await migratedDb());
    for (const projection of ['proj_register_day_totals', 'proj_tender_totals', 'proj_seller_totals']) {
      await expect(db.query(`DELETE FROM ${projection}`)).resolves.toEqual([]);
    }
  });

  it('allows the counter UPDATE that AC-5 depends on, and the chain_segment close that AC-11 does', async () => {
    const db = appendOnly(await migratedDb());
    await db.query('INSERT INTO consecutive_number_counter (company_id, next_value) VALUES ($1, 1)', [
      ID.company,
    ]);
    // P-D6: `SELECT … FOR UPDATE` / `UPDATE … RETURNING`, inside the caller's transaction. If the
    // guard refused this, U-3 could not be built at all.
    await expect(
      db.query('UPDATE consecutive_number_counter SET next_value = next_value + 1 RETURNING next_value'),
    ).resolves.toHaveLength(1);
    await expect(
      db.query('UPDATE chain_segment SET closed_at = now() WHERE id = $1', [ID.chainSegment]),
    ).resolves.toEqual([]);
  });
});

describe('comments cannot trip the guard, and cannot hide from it', () => {
  it('ignores a mutation that is only mentioned in an SQL comment', () => {
    expect(() =>
      assertNoJournalMutation(
        `-- we never UPDATE journal_event here\n/* nor DELETE FROM journal_transaction */\nSELECT 1`,
      ),
    ).not.toThrow();
  });

  it('still sees a mutation on the same line as a comment', () => {
    expect(() =>
      assertNoJournalMutation("DELETE FROM journal_event; -- housekeeping, honest"),
    ).toThrow(JournalMutationError);
  });

  it('does not mistake a string literal containing "--" for a comment', () => {
    const stripped = stripSqlComments("INSERT INTO journal_event (payload) VALUES ('a -- b') ");
    expect(stripped).toContain("'a -- b'");
  });

  it('preserves offsets when it blanks a comment, so a finding points at the right place', () => {
    const sql = '/* pad */ DELETE FROM journal_event';
    const stripped = stripSqlComments(sql);
    expect(stripped).toHaveLength(sql.length);
    const [finding] = findJournalMutations(stripped);
    expect(sql.slice(finding?.offset ?? 0)).toBe('DELETE FROM journal_event');
  });
});

describe('the error names which protection fired', () => {
  it('carries the rule, the table and the statement, so a test cannot pass on a typo', () => {
    try {
      assertNoJournalMutation('DELETE FROM journal_transaction WHERE nr = $1');
      expect.unreachable('the guard should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(JournalMutationError);
      const mutation = error as JournalMutationError;
      expect(mutation.rule).toBe('delete');
      expect(mutation.target).toBe('journal_transaction');
      expect(mutation.statement).toContain('DELETE FROM journal_transaction');
      expect(mutation.name).toBe('JournalMutationError');
    }
  });
});
