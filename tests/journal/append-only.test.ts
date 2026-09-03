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

const ATTEMPTS = [
  { rule: 'update', sql: (t: string) => `UPDATE ${t} SET company_id = company_id` },
  { rule: 'delete', sql: (t: string) => `DELETE FROM ${t}` },
  { rule: 'truncate', sql: (t: string) => `TRUNCATE TABLE ${t}` },
  { rule: 'drop-table', sql: (t: string) => `DROP TABLE ${t}` },
  { rule: 'alter-table', sql: (t: string) => `ALTER TABLE ${t} ADD COLUMN x integer` },
  { rule: 'merge', sql: (t: string) => `MERGE INTO ${t} USING x ON true WHEN MATCHED THEN DELETE` },
] as const;

describe('AC-1 — every mutating form, on every protected table, is refused', () => {
  // No database here on purpose: the refusal happens before a driver is ever reached, and giving
  // thirty of these their own PGlite instance would buy nothing but four minutes of CI. The real
  // handle is exercised in the block below, on the two tables PLAN.md §6 U-1 names.
  for (const table of JOURNAL_TABLES) {
    for (const { rule, sql } of ATTEMPTS) {
      it(`refuses ${rule.toUpperCase()} on ${table}`, () => {
        expect(() => assertNoJournalMutation(sql(table))).toThrow(JournalMutationError);
        expect(() => assertNoJournalMutation(sql(table))).toThrow(
          new RegExp(`"${rule}" statement against the journal table "${table}"`),
        );
      });
    }
  }

  it('refuses the same statements when they are qualified, quoted, or use ONLY', () => {
    for (const sql of [
      'UPDATE public.journal_event SET schema_version = 2',
      'UPDATE "journal_transaction" SET nr = \'9\'',
      'DELETE FROM ONLY journal_event',
      'delete from public."journal_transaction"',
    ]) {
      expect(() => assertNoJournalMutation(sql), sql).toThrow(JournalMutationError);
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

  it('refuses an upsert that hides an UPDATE behind ON CONFLICT DO UPDATE', () => {
    expect(() =>
      assertNoJournalMutation(
        `INSERT INTO journal_event (event_id) VALUES ($1)
         ON CONFLICT (event_id) DO UPDATE SET schema_version = 2`,
      ),
    ).toThrow(JournalMutationError);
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
      expect(mutation.table).toBe('journal_transaction');
      expect(mutation.statement).toContain('DELETE FROM journal_transaction');
      expect(mutation.name).toBe('JournalMutationError');
    }
  });
});
