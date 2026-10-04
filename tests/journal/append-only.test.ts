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
  blankSqlNonCode,
  findJournalMutations,
  JournalMutationError,
  JOURNAL_TABLES,
  KNOWN_LIMITS,
} from '../../src/journal/append-only';
import * as repository from '../../src/journal/repository';
import { aTransaction, anEvent, closeAll, ID, migratedDb } from './helpers';
import { ATTEMPTS } from './mutation-spellings';
import type { Db } from '../../src/db/port';
import { IS_POSTGRES_LEG, ownerFor } from '../support/db-handles';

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

// The spelling matrix (`ATTEMPTS`) lives in `./mutation-spellings.ts` so that
// `db-immutability.test.ts` can run the same spellings against the database's triggers.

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
      // --- the four the SECOND review executed ---
      // N-1: a `;` inside a quoted identifier split the statement.
      `INSERT INTO journal_event AS "a;b" (event_id, company_id, event_type, occurred_at, payload, schema_version)
       VALUES ('x', 'y', 'sale.finalised', now(), '{}'::jsonb, 1)
       ON CONFLICT (event_id) DO UPDATE SET schema_version = 42, payload = '{"tampered":true}'::jsonb`,
      // N-3: `$q1$` — a dollar tag with a digit — went unrecognised, so its `;` survived.
      `INSERT INTO journal_event (event_id, company_id, event_type, occurred_at, payload, schema_version)
       VALUES ('x', 'y', 'sale.finalised', now(), $q1$ {"note":"a;b"} $q1$::jsonb, 1)
       ON CONFLICT (event_id) DO UPDATE SET schema_version = 99`,
      // N-2: `ESCAPE'\'` and `LIKE'\'` are not E-strings. The blanker ran past the literal's end
      // and hid every statement after it.
      `SELECT 1 FROM journal_event WHERE event_id::text LIKE 'a\\_b' ESCAPE'\\'; DELETE FROM journal_event`,
      `SELECT 1 WHERE 'p' LIKE'a\\'; UPDATE journal_event SET schema_version = 55`,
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
   * own reasons — a missing table, a permissions error, a typo. So the ERROR TYPE is asserted, not
   * just the rejection: since O-4 unit 1 (migration `0003`), the identical statement run through
   * an UNGUARDED handle is refused by the database's triggers with SQLSTATE `P0001` — which is not
   * a `JournalMutationError` — and through the guarded handle it is refused by the guard, before a
   * driver is reached, with a `JournalMutationError`. The two layers are told apart by what they
   * throw.
   *
   * Two database layers, told apart by SQLSTATE (O-4 unit 2, migration `0004`): on Postgres the app
   * role `pos_app` holds only SELECT, INSERT on the journal, so the raw app handle is refused by
   * PRIVILEGE (`42501`) before the triggers are reached; the owner `pos_owner` holds the privilege
   * and is refused by the `ENABLE ALWAYS` TRIGGERS (`P0001`, migration `0003`). On PGlite the single
   * connection is a superuser (D-186), so both handles are refused by the triggers. The owner and
   * any superuser can still disable the triggers — pinned as an executed fact in
   * `db-immutability.test.ts`.
   */
  it('…and the database refuses it too — privilege (42501) for the app role, trigger (P0001) for the owner', async () => {
    const raw = await withARecordedTransaction();

    const before = await raw.query<{ n: bigint; nr: string }>(
      'SELECT count(*) AS n, max(nr) AS nr FROM journal_transaction',
    );
    expect(before[0]?.n).toBe(1n);

    for (const sql of ["UPDATE journal_transaction SET nr = '999'", 'DELETE FROM journal_transaction']) {
      const error: unknown = await raw.query(sql).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(error, sql).toBeDefined();
      expect(error, sql).not.toBeInstanceOf(JournalMutationError);
      expect((error as { code?: unknown }).code, sql).toBe(IS_POSTGRES_LEG ? '42501' : 'P0001');

      // The same statement as the OWNER, who holds the privilege: the triggers answer, on both legs.
      const ownerError: unknown = await ownerFor(raw).query(sql).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(ownerError, `owner: ${sql}`).toBeDefined();
      expect(ownerError, `owner: ${sql}`).not.toBeInstanceOf(JournalMutationError);
      expect((ownerError as { code?: unknown }).code, `owner: ${sql}`).toBe('P0001');
    }

    const after = await raw.query<{ n: bigint; nr: string }>(
      'SELECT count(*) AS n, max(nr) AS nr FROM journal_transaction',
    );
    expect(after[0]?.n).toBe(1n);
    expect(after[0]?.nr).toBe(before[0]?.nr);

    // The guard runs before the driver, so on a guarded handle it is the guard that answers.
    const guarded = appendOnly(raw);
    await expect(guarded.query("UPDATE journal_transaction SET nr = '999'")).rejects.toThrow(
      JournalMutationError,
    );
  });
});

describe('the guard does not refuse what the contract requires to be writable', () => {
  it('allows appends, reads, and a SELECT … FOR UPDATE row lock on a journal table', async () => {
    const raw = await migratedDb();
    const db = appendOnly(raw);

    await expect(repository.append(db, anEvent())).resolves.toEqual({ inserted: true });
    // The subject is the GUARD, which must let a row lock through. The row lock itself needs the
    // UPDATE privilege, which the app role `pos_app` does not hold on a journal table on Postgres
    // (O-4 unit 2, D-188; its 42501 is pinned in AC-O4-7b), so the lock runs through the guard
    // wrapped around the OWNER handle. On PGlite that is the same single handle.
    const locker = appendOnly(ownerFor(raw));
    await expect(
      locker.query('SELECT event_id FROM journal_event FOR UPDATE'),
    ).resolves.toHaveLength(1);
    await expect(
      locker.query('SELECT * FROM journal_event JOIN company ON true FOR UPDATE OF journal_event'),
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
    // The `--` is inside a literal, so it starts no comment and the DELETE after it stays visible.
    expect(() =>
      assertNoJournalMutation(
        "INSERT INTO company (name) VALUES ('a -- b'); DELETE FROM journal_event",
      ),
    ).toThrow(JournalMutationError);
  });

  it('preserves offsets when it blanks a comment, so a finding points at the right place', () => {
    const sql = '/* pad */ DELETE FROM journal_event';
    expect(blankSqlNonCode(sql)).toHaveLength(sql.length);
    const [finding] = findJournalMutations(sql);
    expect(sql.slice(finding?.offset ?? 0)).toBe('DELETE FROM journal_event');
  });
});

/**
 * *** ONE TEST PER LEXICAL CONSTRUCT THAT CAN CARRY A SEMICOLON. ***
 *
 * Enumerated from PostgreSQL 17 §4.1 "Lexical Structure" rather than from what seemed plausible —
 * which is how four bypasses reached a real database, two of them inside the blanker that was
 * itself written to fix the first three.
 *
 * The shape of most cases is the same: hide a `;` inside the construct, put `ON CONFLICT … DO
 * UPDATE` after it, and require the guard to still see both halves as one statement.
 */
describe('the lexical pass, construct by construct (PostgreSQL 17 §4.1)', () => {
  const upsert = (payload: string): string =>
    `INSERT INTO journal_event (event_id, payload) VALUES ('e', ${payload}) ` +
    `ON CONFLICT (event_id) DO UPDATE SET schema_version = 42`;

  it("§4.1.2.1 string constant — a ';' inside '…' does not split the statement", () => {
    expect(() => assertNoJournalMutation(upsert(`'{"note":"a;b"}'::jsonb`))).toThrow(
      JournalMutationError,
    );
  });

  it("§4.1.2.1 the '' quote escape does not end the literal early", () => {
    expect(() => assertNoJournalMutation(upsert(`'it''s; fine'::text`))).toThrow(
      JournalMutationError,
    );
  });

  it("§4.1.2.2 escape string constant — E'…' backslash escapes are honoured", () => {
    expect(() => assertNoJournalMutation(upsert(`E'a\\'; b'::text`))).toThrow(JournalMutationError);
  });

  /**
   * *** N-2, THE MOST DANGEROUS OF THE FOUR. ***
   *
   * The E-string test used to ask only whether the previous character was `E` or `e` — a test for
   * the letter, not the construct. `ESCAPE'\'` satisfied it, the blanker ran past the literal's
   * real end, and every statement downstream was hidden. The control the review supplied is the
   * same statement with one added space, which was correctly refused; all three forms are pinned.
   */
  it('§4.1.2.2 a token merely ENDING in "e" is not an E-string', () => {
    const viaEscapeKeyword =
      `SELECT 1 FROM journal_event WHERE event_id::text LIKE 'a\\_b' ESCAPE'\\'; ` +
      `DELETE FROM journal_event`;
    const viaLikeKeyword = `SELECT 1 WHERE 'p' LIKE'a\\'; UPDATE journal_event SET schema_version = 55`;
    const control = `SELECT 1 WHERE 'p' LIKE 'a\\'; DELETE FROM journal_event`;

    for (const sql of [viaEscapeKeyword, viaLikeKeyword, control]) {
      expect(() => assertNoJournalMutation(sql), sql.slice(0, 70)).toThrow(JournalMutationError);
    }

    // ...and a real E-string still gets backslash handling, so the fix did not simply disable it.
    // `a\'b` is four characters of content: the `\'` is an escaped quote, not the terminator.
    expect(blankSqlNonCode(`E'a\\'b'`)).toBe(`E'    '`);
    expect(blankSqlNonCode(`ESCAPE'\\'`)).toBe(`ESCAPE' '`);
  });

  it("§4.1.2.3 Unicode string U&'…' ends at the first unescaped quote, so a ';' inside is blanked", () => {
    // `\` introduces a UNICODE escape here, NOT a quote escape, so U&'…' terminates like '…'.
    expect(() => assertNoJournalMutation(upsert(`U&'a;b'::text`))).toThrow(JournalMutationError);
    // UESCAPE's own argument is an ordinary string constant, and `;` is a legal escape character.
    expect(() => assertNoJournalMutation(upsert(`U&'a!0062' UESCAPE ';'`))).toThrow(
      JournalMutationError,
    );
  });

  /**
   * N-3 — the tag grammar follows an unquoted identifier, so it may contain DIGITS.
   *
   * ⚠️ THE PAYLOAD HERE IS A BARE `a;b`, NOT the review's `{"note":"a;b"}`, AND THAT MATTERS.
   * The mutation check caught it: in the JSON spelling the semicolon sits inside `"…"`, so the
   * quoted-identifier branch blanks it even when dollar quoting is not recognised at all. Reverting
   * the tag pattern to `[a-z_]*` left the JSON version GREEN — a test that could not fail for the
   * reason it exists. A bare `a;b` isolates the construct. The review's own JSON spelling is kept
   * too, in the probe test below, because that is what was executed against the database.
   */
  it('§4.1.2.4 dollar quoting — a tag with a digit is recognised', () => {
    for (const tag of ['$$', '$q$', '$q1$', '$body2$', '$tag_1$']) {
      expect(() => assertNoJournalMutation(upsert(`${tag}a;b${tag}::text`)), tag).toThrow(
        JournalMutationError,
      );
      // The contents must actually be emptied, not merely survive the statement split.
      expect(blankSqlNonCode(`SELECT ${tag}a;b${tag}`), tag).toBe(`SELECT ${tag}   ${tag}`);
    }
  });

  it('§4.1.2.4 a $1 placeholder is NOT a dollar quote — every statement here depends on it', () => {
    // If `$1` opened a dollar quote, the rest of every parameterised statement would be blanked.
    expect(() =>
      assertNoJournalMutation('DELETE FROM journal_event WHERE event_id = $1 AND company_id = $2'),
    ).toThrow(JournalMutationError);
    expect(blankSqlNonCode('VALUES ($1, $2, $3)')).toBe('VALUES ($1, $2, $3)');
  });

  /**
   * R3-1 — a `$` INSIDE an unquoted identifier (PG §4.1.1) opens nothing, because a dollar tag
   * "follows the same rules as an unquoted identifier". Verified against a real server before being
   * fixed here: Postgres accepts `SELECT 1 AS a$b$c` and `CREATE TABLE t$x$y (a$b$c integer)`.
   *
   * Without `isTokenStart` the scanner opened a quote at `$b$`, found no closing tag, blanked to
   * end of input, and the `DELETE` after the terminator vanished. The predicate already existed in
   * this file for `E'…'`; the dollar branch was the one that did not use it.
   */
  it('§4.1.1 a $ continuing an identifier opens nothing (a$b$c is one identifier)', () => {
    expect(() =>
      assertNoJournalMutation('SELECT a$b$c FROM t$x$y; DELETE FROM journal_event'),
    ).toThrow(JournalMutationError);
    // Nothing after the identifier may be blanked away.
    expect(blankSqlNonCode('SELECT a$b$c FROM t$x$y; DELETE FROM x')).toBe(
      'SELECT a$b$c FROM t$x$y; DELETE FROM x',
    );
    // ...while a genuine dollar quote, which does start a token, still blanks its contents.
    expect(blankSqlNonCode('SELECT $b$a;b$b$')).toBe('SELECT $b$   $b$');
  });

  it('§4.1.1 the plausible trailing-$ shape was never affected, and is pinned rather than assumed', () => {
    // `journal_event$old` has no second `$` to close on, so it never opened a quote. It is the
    // realistic spelling, so it gets a test instead of a claim.
    expect(() => assertNoJournalMutation('DELETE FROM journal_event$old')).not.toThrow();
    expect(blankSqlNonCode('DELETE FROM journal_event$old')).toBe('DELETE FROM journal_event$old');
  });

  /**
   * R3-2 — the COST of semicolon-only identifier blanking, pinned so it stays a known trade rather
   * than becoming someone's surprise. Both statements below are valid SQL that Postgres accepts,
   * and both are refused. The alternative — blanking identifier contents entirely — would erase the
   * table name out of `UPDATE "public"."journal_event"` and re-open F-1, which is strictly worse.
   */
  it('OVER-matches a quoted identifier that reads like a mutation — a stated, accepted cost', () => {
    for (const sql of [
      'SELECT 1 AS "delete from journal_event"',
      'SELECT 1 AS "Update journal_event count"',
    ]) {
      expect(() => assertNoJournalMutation(sql), sql).toThrow(JournalMutationError);
    }
    // Advertised, not merely tolerated: the lint prints this list on every clean run.
    expect(KNOWN_LIMITS.some((limit) => limit.startsWith('OVER-matches'))).toBe(true);
  });

  /** N-1 — Postgres permits a semicolon inside a quoted identifier. */
  it('§4.1.1 quoted identifier — a ";" inside "…" does not split the statement', () => {
    expect(() =>
      assertNoJournalMutation(
        `INSERT INTO journal_event AS "a;b" (event_id) VALUES ('e') ` +
          `ON CONFLICT (event_id) DO UPDATE SET schema_version = 42`,
      ),
    ).toThrow(JournalMutationError);
  });

  it('§4.1.1 a quoted identifier keeps its LETTERS — blanking them would undo the F-1 fix', () => {
    // This is why identifiers get semicolon-only blanking and string constants get full blanking.
    expect(blankSqlNonCode('UPDATE "public"."journal_event" SET x = 1')).toBe(
      'UPDATE "public"."journal_event" SET x = 1',
    );
    expect(blankSqlNonCode('SELECT 1 AS "a;b"')).toBe('SELECT 1 AS "a b"');
    // ...including the "" escape.
    expect(blankSqlNonCode('SELECT 1 AS "a""b;c"')).toBe('SELECT 1 AS "a""b c"');
  });

  it('§4.1.1 U&"…" is a quoted identifier and is handled by the same branch', () => {
    expect(() =>
      assertNoJournalMutation(
        `INSERT INTO journal_event AS U&"d\\0061;t" (event_id) VALUES ('e') ` +
          `ON CONFLICT (event_id) DO UPDATE SET schema_version = 42`,
      ),
    ).toThrow(JournalMutationError);
  });

  it('§4.1.2.5 bit-string and hex constants terminate like string constants', () => {
    expect(() => assertNoJournalMutation(upsert(`B'1010'::bit(4)`))).toThrow(JournalMutationError);
    expect(() => assertNoJournalMutation(upsert(`X'3B'::bit(8)`))).toThrow(JournalMutationError);
  });

  /**
   * §4.1.5: "These block comments nest, as specified in the SQL standard but unlike C." The
   * previous scanner stopped at the FIRST close, so it read the tail of a nested comment as live
   * SQL. That direction only produces false positives, but it is still wrong, and a false positive
   * in CI is how a lint gets deleted by the first person it annoys.
   */
  it('§4.1.5 block comments nest', () => {
    expect(blankSqlNonCode('/* a /* b */ c */ SELECT 1')).toBe('                  SELECT 1');
    expect(() =>
      assertNoJournalMutation('/* outer /* inner */ DELETE FROM journal_event */ SELECT 1'),
    ).not.toThrow();
  });

  /**
   * ⚠️ WIDENED BY U-S1, because the mutant that removes the nesting — `depth` handling deleted, so
   * the scanner stops at the FIRST close marker — killed only the ONE test above.
   *
   * A single spelling is not a matrix, and this file's own standing rule is: **add the spelling
   * before tightening anything.** Each row below is a shape a real SQL comment can take, and each
   * one goes red under that mutant while the case above alone would have let four of the five
   * through.
   *
   * The failure direction is false POSITIVES — the scanner reads the tail of a nested comment as
   * live SQL and reports a mutation in a comment. That is the safe direction, and it is still
   * wrong: **a false positive in CI is how a lint gets deleted by the first person it annoys.**
   *
   * Every expectation here was measured against the current implementation before it was written
   * down, not predicted.
   */
  it('§4.1.5 nesting holds for depth, siblings and a comment that opens with a nested one', () => {
    // Each of these puts a MUTATION in the tail of an outer comment, after a nested comment has
    // closed. A scanner without nesting ends the comment early and throws on a comment.
    for (const sql of [
      // depth 3: the mutation sits after the innermost close, still inside two open comments.
      '/* a /* b /* c */ DELETE FROM journal_event */ d */ SELECT 1',
      // two sibling nested comments, mutation between them.
      '/* a /* b */ DELETE FROM journal_event /* c */ d */ SELECT 1',
      // the outer comment opens with a nested one immediately, no space.
      "/*/* x */ UPDATE journal_transaction SET nr = '1' */ SELECT 1",
      // a different verb, in the tail of the outer comment.
      '/* a /* b */ c TRUNCATE journal_event */ SELECT 1',
    ]) {
      expect(() => assertNoJournalMutation(sql), sql).not.toThrow();
      // …and the whole comment is blanked, so nothing inside it can reach any later scan either.
      expect(blankSqlNonCode(sql).trim(), sql).toBe('SELECT 1');
    }
  });

  it('§4.1.5 a mutation AFTER a nested comment closes is still caught', () => {
    // The negative control for the four above. Without it they would all pass against a scanner
    // that blanked everything from the first open marker to end of input — which would silently disable
    // the guard for any statement containing a comment.
    expect(() =>
      assertNoJournalMutation('/* a /* b */ c */ DELETE FROM transaction_payment'),
    ).toThrow(JournalMutationError);
    expect(blankSqlNonCode('/* a /* b */ c */ DELETE FROM transaction_payment')).toBe(
      '                  DELETE FROM transaction_payment',
    );
  });

  it('§4.1.5 nesting survives an unterminated inner comment and a comment ending at EOF', () => {
    // Both were measured: an unterminated comment blanks to end of input, and a comment that ends
    // exactly at EOF blanks to exactly its own length.
    expect(blankSqlNonCode('SELECT 1 /* a /* b */')).toBe('SELECT 1             ');
    expect(blankSqlNonCode('SELECT 1 /* a /* b */ c */')).toBe('SELECT 1                  ');
    // The length invariant the whole blanker rests on — offsets must never drift.
    for (const sql of ['SELECT 1 /* a /* b */', 'SELECT 1 /* a /* b */ c */', '/*/* x */*/ SELECT 1']) {
      expect(blankSqlNonCode(sql).length, sql).toBe(sql.length);
    }
  });

  it('§4.1.2.1 a string constant continued across a newline needs no special handling', () => {
    expect(() => assertNoJournalMutation(upsert(`'a;b'\n'c;d'::text`))).toThrow(
      JournalMutationError,
    );
  });

  it('leaves the text length untouched for every construct, so offsets never drift', () => {
    for (const sql of [
      `SELECT 'a;b'`,
      `SELECT E'a\\'b'`,
      `SELECT U&'a;b'`,
      `SELECT $q1$a;b$q1$`,
      `SELECT "a;b"`,
      `-- c\nSELECT 1`,
      `/* a /* b */ c */ SELECT 1`,
      `SELECT 'unterminated`,
      `SELECT $q1$unterminated`,
      `SELECT "unterminated`,
      `/* unterminated`,
    ]) {
      expect(blankSqlNonCode(sql), JSON.stringify(sql)).toHaveLength(sql.length);
      // Newlines survive, so a reported line number stays correct.
      expect([...blankSqlNonCode(sql)].filter((ch) => ch === '\n')).toEqual(
        [...sql].filter((ch) => ch === '\n'),
      );
    }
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
