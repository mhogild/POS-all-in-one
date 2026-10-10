/**
 * SPEC O-4 unit 1 (U-O4-1) — the DATABASE refuses DML on the journal. AC-O4-1 … AC-O4-5.
 *
 * DML on the journal tables is refused by database triggers (`ENABLE ALWAYS`, migration `0003`).
 * Those triggers refuse every principal that HOLDS the privilege — which, since O-4 unit 2
 * (migration `0004`), on Postgres means the OWNER `pos_owner` and superusers: the app role `pos_app`
 * is refused earlier, by privilege (`42501`), and that is pinned in `tests/db/role-separation.test.ts`
 * (AC-O4-7). So the trigger matrix here runs on the OWNER handle (`ownerFor`), where the triggers are
 * the layer that answers. On PGlite every handle is the one superuser (D-186), so nothing changes there.
 * The owner and any superuser can still disable the triggers — AC-O4-5 below pins that.
 *
 * *** EVERY HANDLE IN THIS FILE IS RAW. *** Nothing here is wrapped in `appendOnly()`: the subject
 * is what the database does when the application's guard is not in the way. A refusal is only
 * credited to the triggers when it carries SQLSTATE `P0001` AND the frozen message for that table
 * and operation (PLAN §2.1) — a rejection for any other reason (a typo, a missing column, an FK
 * check) is a different fact and is asserted as one, by its own code.
 *
 * Handles: `app` (`pos_app` on PG) for legitimate writes, `ownerFor(app)` for the trigger matrix,
 * `adminFor(app)` (a superuser) for `session_replication_role = replica`, which needs one.
 *
 * Runs on both legs (P-D2): PGlite locally, Postgres 17 in CI. On the Postgres leg the schema is
 * shared across the run and `migratedDb()` resets it, so the read-only matrix shares one seeded
 * database and every test that MUTATES state (controls, replica, the pinned limit) builds its own,
 * after the matrix has finished.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/port';
import { JOURNAL_TABLES, type JournalTable } from '../../src/journal/append-only';
import * as repository from '../../src/journal/repository';
import { adminFor, ownerFor } from '../support/db-handles';
import { asOwnerWithJournalTriggersDisabled } from '../support/journal-tamper';
import { aLine, aPayment, aTransaction, anEvent, closeAll, eventId, ID, migratedDb } from './helpers';
import { ATTEMPTS } from './mutation-spellings';

// ---------------------------------------------------------------------------
// The frozen error contract (PLAN §2.1) and the seeded graph
// ---------------------------------------------------------------------------

type Op = 'UPDATE' | 'DELETE' | 'TRUNCATE';

const FROZEN_MESSAGE =
  /^journal table (journal_event|journal_transaction|transaction_line|transaction_payment|rendered_receipt) is append-only: (UPDATE|DELETE|TRUNCATE) refused \(O-4\)$/;

/** Primary-key column per journal table. `journal_event` is keyed on `event_id`; the rest on `id`. */
const PK: Record<JournalTable, string> = {
  journal_event: 'event_id',
  journal_transaction: 'id',
  transaction_line: 'id',
  transaction_payment: 'id',
  rendered_receipt: 'id',
};

/** The one seeded row's key in each table. */
const SEEDED: Record<JournalTable, string> = {
  journal_event: eventId('a1'),
  journal_transaction: eventId('a1'),
  transaction_line: eventId('b1'),
  transaction_payment: eventId('c1'),
  rendered_receipt: eventId('d1'),
};

/** A key no row has — the non-conflicting upsert's new row. */
const UNUSED_KEY = eventId('ff');

/**
 * Tables another table references by FOREIGN KEY. A plain `TRUNCATE` (no `CASCADE`) of one of
 * these is refused by PostgreSQL's FK RESTRICT check (`0A000`), which runs BEFORE any `BEFORE
 * TRUNCATE` trigger fires. The refusal is real but it is not the triggers', so it is asserted under
 * its own code; the `CASCADE` spelling reaches the triggers and is asserted as `P0001`.
 */
const FK_REFERENCED: ReadonlySet<JournalTable> = new Set(['journal_event', 'journal_transaction']);

/** One full graph: event → transaction → line, payment, receipt. Legitimate INSERTs only. */
async function seedGraph(db: Db): Promise<void> {
  await repository.append(db, anEvent());
  await repository.appendTransaction(db, aTransaction());
  await repository.appendTransactionLine(db, aLine());
  await repository.appendTransactionPayment(db, aPayment());
  await db.query(
    `INSERT INTO rendered_receipt (id, transaction_id, bytes, content_type, renderer_version)
     VALUES ($1, $2, $3, 'text/plain; charset=utf-8', 'o4-test')`,
    [SEEDED.rendered_receipt, SEEDED.journal_transaction, Buffer.from('receipt', 'utf8')],
  );
}

async function seededDb(): Promise<Db> {
  const db = await migratedDb();
  await seedGraph(db);
  return db;
}

/** `count(*)` and a content digest of every journal table — (b) and (c) of PLAN §2.2 item 2. */
async function journalState(db: Db): Promise<Record<string, { n: bigint; digest: string }>> {
  const state: Record<string, { n: bigint; digest: string }> = {};
  for (const table of JOURNAL_TABLES) {
    const rows = await db.query<{ n: bigint; digest: string }>(
      `SELECT count(*) AS n,
              coalesce(md5(string_agg(x::text, '|' ORDER BY x.${PK[table]})), '') AS digest
         FROM ${table} x`,
    );
    state[table] = rows[0] ?? { n: -1n, digest: 'missing' };
  }
  return state;
}

/** Runs `sql`, expecting a rejection; returns the error so the caller can say what it must be. */
async function rejection(db: Db, sql: string): Promise<{ code?: unknown; message?: unknown }> {
  const outcome = await db.query(sql).then(
    (rows) => ({ executed: true as const, rows }),
    (error: unknown) => ({ executed: false as const, error }),
  );
  if (outcome.executed) {
    throw new Error(`EXECUTED (must have been refused): ${sql}\n→ ${JSON.stringify(outcome.rows)}`);
  }
  return outcome.error as { code?: unknown; message?: unknown };
}

async function expectTriggerRefusal(db: Db, sql: string, table: JournalTable, op: Op): Promise<void> {
  const error = await rejection(db, sql);
  expect(error.code, sql).toBe('P0001');
  expect(String(error.message), sql).toMatch(FROZEN_MESSAGE);
  expect(error.message, sql).toBe(`journal table ${table} is append-only: ${op} refused (O-4)`);
}

// ---------------------------------------------------------------------------
// The matrix — PLAN §2.3, fourteen forms (some in two spellings) × five tables
// ---------------------------------------------------------------------------

interface Form {
  readonly name: string;
  readonly op: Op;
  readonly sql: (t: JournalTable) => string;
}

const FORMS: readonly Form[] = [
  {
    name: '1. UPDATE touching 1 row',
    op: 'UPDATE',
    sql: (t) => `UPDATE ${t} SET ${PK[t]} = ${PK[t]} WHERE ${PK[t]} = '${SEEDED[t]}'`,
  },
  {
    name: '2. UPDATE WHERE false (0 rows — the statement trigger)',
    op: 'UPDATE',
    sql: (t) => `UPDATE ${t} SET ${PK[t]} = ${PK[t]} WHERE false`,
  },
  {
    name: '3. DELETE touching 1 row',
    op: 'DELETE',
    sql: (t) => `DELETE FROM ${t} WHERE ${PK[t]} = '${SEEDED[t]}'`,
  },
  { name: '4. DELETE WHERE false', op: 'DELETE', sql: (t) => `DELETE FROM ${t} WHERE false` },
  { name: '5. TRUNCATE', op: 'TRUNCATE', sql: (t) => `TRUNCATE ${t}` },
  { name: '6. TRUNCATE … CASCADE', op: 'TRUNCATE', sql: (t) => `TRUNCATE ${t} CASCADE` },
  {
    name: '7. writable CTE with DELETE',
    op: 'DELETE',
    sql: (t) => `WITH g AS (DELETE FROM ${t} RETURNING 1) SELECT count(*) FROM g`,
  },
  {
    name: '8. writable CTE with UPDATE',
    op: 'UPDATE',
    sql: (t) => `WITH g AS (UPDATE ${t} SET ${PK[t]} = ${PK[t]} RETURNING 1) SELECT count(*) FROM g`,
  },
  {
    name: '9. upsert ON CONFLICT DO UPDATE, conflicting row',
    op: 'UPDATE',
    sql: (t) =>
      `INSERT INTO ${t} SELECT * FROM ${t} ON CONFLICT (${PK[t]}) DO UPDATE SET ${PK[t]} = EXCLUDED.${PK[t]}`,
  },
  {
    // A row whose primary key matches nothing, built from the seeded row with only the key swapped.
    // No conflict on the arbiter, so no row is ever updated — the BEFORE STATEMENT UPDATE trigger
    // is what refuses it.
    name: '10. upsert ON CONFLICT DO UPDATE, NON-conflicting row',
    op: 'UPDATE',
    sql: (t) =>
      `INSERT INTO ${t}
       SELECT (jsonb_populate_record(NULL::${t}, to_jsonb(x) || jsonb_build_object('${PK[t]}', '${UNUSED_KEY}'))).*
         FROM ${t} x
       ON CONFLICT (${PK[t]}) DO UPDATE SET ${PK[t]} = EXCLUDED.${PK[t]}`,
  },
  {
    name: '11. MERGE … WHEN MATCHED THEN UPDATE',
    op: 'UPDATE',
    sql: (t) =>
      `MERGE INTO ${t} AS m USING (SELECT ${PK[t]} AS k FROM ${t}) AS s ON m.${PK[t]} = s.k
       WHEN MATCHED THEN UPDATE SET ${PK[t]} = s.k`,
  },
  {
    name: '12. MERGE … WHEN MATCHED THEN DELETE',
    op: 'DELETE',
    sql: (t) =>
      `MERGE INTO ${t} AS m USING (SELECT ${PK[t]} AS k FROM ${t}) AS s ON m.${PK[t]} = s.k
       WHEN MATCHED THEN DELETE`,
  },
  {
    name: '13a. "public"."<t>" spelling, UPDATE',
    op: 'UPDATE',
    sql: (t) => `UPDATE "public"."${t}" SET ${PK[t]} = ${PK[t]}`,
  },
  { name: '13b. "public"."<t>" spelling, DELETE', op: 'DELETE', sql: (t) => `DELETE FROM "public"."${t}"` },
  {
    name: '14a. UPDATE ONLY',
    op: 'UPDATE',
    sql: (t) => `UPDATE ONLY ${t} SET ${PK[t]} = ${PK[t]}`,
  },
  { name: '14b. DELETE FROM ONLY', op: 'DELETE', sql: (t) => `DELETE FROM ONLY ${t}` },
];

// ---------------------------------------------------------------------------
// `ATTEMPTS` reuse — every spelling the guard is tested on, run against the triggers instead
// ---------------------------------------------------------------------------

type AttemptExpectation =
  | { readonly kind: 'trigger'; readonly op: Op }
  /** Executed, and refused by Postgres for a reason that is NOT the triggers — asserted by code. */
  | { readonly kind: 'not-executable'; readonly code: string; readonly reason: string }
  /** Never sent: DDL, which triggers do not stop. Named, so it is not dropped silently. */
  | { readonly kind: 'skip'; readonly reason: string };

const DDL_SKIP =
  'DDL — triggers do not stop DROP/ALTER TABLE; for the app role it is refused by privilege ' +
  '(AC-O4-7, tests/db/role-separation.test.ts), and the pinned-limit test below shows the owner ' +
  'bypass. Not sent: it would destroy the seeded graph';

/** The outcome each `ATTEMPTS` spelling must have on each table, by its index in the list. */
function attemptExpectation(index: number, rule: string, table: JournalTable): AttemptExpectation {
  if (rule === 'drop-table' || rule === 'alter-table') return { kind: 'skip', reason: DDL_SKIP };

  const missing = (column: string): AttemptExpectation => ({
    kind: 'not-executable',
    code: '42703',
    reason: `fragment: ${table} has no column "${column}"`,
  });
  switch (index) {
    case 0:
      return table === 'journal_event' || table === 'journal_transaction'
        ? { kind: 'trigger', op: 'UPDATE' }
        : missing('company_id');
    case 1:
    case 2:
    case 3:
    case 4:
    case 26:
      return table === 'journal_event' ? { kind: 'trigger', op: 'UPDATE' } : missing('schema_version');
    case 5:
    case 6:
    case 7:
    case 8:
      return { kind: 'trigger', op: 'DELETE' };
    case 9:
      return FK_REFERENCED.has(table)
        ? {
            kind: 'not-executable',
            code: '0A000',
            reason: `plain TRUNCATE of an FK-referenced table: the FK RESTRICT check refuses it before the triggers fire`,
          }
        : { kind: 'trigger', op: 'TRUNCATE' };
    case 10:
      return { kind: 'trigger', op: 'TRUNCATE' };
    case 11:
    case 12:
      return {
        kind: 'not-executable',
        code: '0A000',
        reason: 'lists `company` without CASCADE: the FK RESTRICT check refuses it before the triggers fire',
      };
    case 18:
      return { kind: 'not-executable', code: '42P01', reason: 'fragment: MERGE source relation "x" does not exist' };
    case 19:
      return { kind: 'not-executable', code: '42P01', reason: 'fragment: MERGE source relation "s" does not exist' };
    case 20:
    case 21:
    case 22:
    case 23:
    case 24:
      // journal_event has no `id`; the other four have no `payload`, and `'x'` is not a uuid. These
      // are guard-matrix fragments; the executable upserts are forms 9 and 10 above.
      if (table === 'journal_event') return missing('id');
      if (index === 20 || index === 23) {
        return { kind: 'not-executable', code: '22P02', reason: `fragment: 'x' is not a uuid` };
      }
      return missing('payload');
    case 25:
      return table === 'journal_event' ? missing('id') : { kind: 'trigger', op: 'DELETE' };
    case 27:
      return { kind: 'not-executable', code: '42P01', reason: 'fragment: relation "t$x$y" does not exist' };
    default:
      throw new Error(`ATTEMPTS #${index} (${rule}) has no stated expectation — add one`);
  }
}

// ---------------------------------------------------------------------------

describe('AC-O4-1 — through a RAW handle, every §2.3 mutation form on every journal table is refused', () => {
  let db: Db;
  let baseline: Awaited<ReturnType<typeof journalState>>;

  beforeAll(async () => {
    // The OWNER handle: the principal that holds the privilege, so the triggers are what answers.
    db = ownerFor(await seededDb());
    baseline = await journalState(db);
    // The seed really is one row per table — otherwise "unchanged" would be vacuous.
    for (const table of JOURNAL_TABLES) expect(baseline[table]?.n, table).toBe(1n);
  });
  afterAll(closeAll);

  for (const table of JOURNAL_TABLES) {
    for (const form of FORMS) {
      it(`${form.name} — ${table}`, async () => {
        const sql = form.sql(table);
        if (form.name.startsWith('5.') && FK_REFERENCED.has(table)) {
          // Named exception, not a skip: refused, but by the FK RESTRICT check, ahead of the
          // triggers. Form 6 (CASCADE) is the spelling that reaches them, and is P0001 below.
          const error = await rejection(db, sql);
          expect(error.code, sql).toBe('0A000');
        } else {
          await expectTriggerRefusal(db, sql, table, form.op);
        }
        expect(await journalState(db)).toEqual(baseline);
      });
    }
  }

  describe('the guard matrix (`ATTEMPTS`) re-run against the triggers', () => {
    for (const [index, { rule, sql }] of ATTEMPTS.entries()) {
      for (const table of JOURNAL_TABLES) {
        const expected = attemptExpectation(index, rule, table);
        const title = `ATTEMPTS #${index} (${rule}) on ${table}`;
        if (expected.kind === 'skip') {
          it.skip(`${title} — SKIPPED: ${expected.reason}`, () => undefined);
          continue;
        }
        if (expected.kind === 'not-executable') {
          it(`${title} — not executable here (${expected.reason}); asserts ${expected.code}, not a trigger credit`, async () => {
            const error = await rejection(db, sql(table));
            expect(error.code, sql(table).slice(0, 120)).toBe(expected.code);
            expect(await journalState(db)).toEqual(baseline);
          });
          continue;
        }
        it(`${title} — refused by the triggers (${expected.op})`, async () => {
          await expectTriggerRefusal(db, sql(table), table, expected.op);
          expect(await journalState(db)).toEqual(baseline);
        });
      }
    }
  });

  describe('AC-O4-4 — the trigger inventory is DERIVED from JOURNAL_TABLES', () => {
    it('exactly two ALWAYS-enabled triggers per journal table, and on any other table only the declared ones', async () => {
      const rows = await db.query<{ relname: string; tgname: string; tgenabled: string }>(
        `SELECT c.relname, t.tgname, t.tgenabled::text AS tgenabled
           FROM pg_trigger t
           JOIN pg_class c ON c.oid = t.tgrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE NOT t.tgisinternal AND n.nspname = 'public'`,
      );
      const actual = rows.map((r) => `${r.relname}|${r.tgname}|${r.tgenabled}`).sort();
      const journal = JOURNAL_TABLES.flatMap((t) => [
        `${t}|${t}_append_only_row|A`,
        `${t}|${t}_append_only_stmt|A`,
      ]);
      // The one non-journal trigger: item 5 S-U1a's employee immutability guard (D-463). Declared here
      // by name, so any other trigger on any other table still goes red.
      const expected = [...journal, 'employee|employee_immutable_columns|A'].sort();
      expect(actual).toEqual(expected);
      expect(journal).toHaveLength(10);
    });

    it('the trigger function exists, once, in public', async () => {
      const rows = await db.query<{ n: bigint }>(
        `SELECT count(*) AS n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE p.proname = 'journal_refuse_mutation' AND n.nspname = 'public'`,
      );
      expect(rows[0]?.n).toBe(1n);
    });
  });
});

describe('the triggers do not refuse what the contract requires to be writable (AC-O4-3)', () => {
  afterEach(closeAll);

  it('INSERT, ON CONFLICT DO NOTHING and SELECT … FOR UPDATE work on every journal table', async () => {
    const db = await seededDb();
    // `SELECT … FOR UPDATE` needs the UPDATE privilege, which `pos_app` does not hold on a journal
    // table (its 42501 is pinned in AC-O4-7b); the triggers must not refuse it, so it runs as owner.
    const owner = ownerFor(db);

    // A new append through the real write path.
    await expect(repository.append(db, anEvent({ eventId: eventId('a2') }))).resolves.toEqual({
      inserted: true,
    });
    // A duplicate through the real write path is a quiet no-op …
    await expect(repository.append(db, anEvent())).resolves.toEqual({ inserted: false });

    for (const table of JOURNAL_TABLES) {
      // … and so is a raw duplicate of every table's row: 0 rows, no error.
      const dup = await db.query(`INSERT INTO ${table} SELECT * FROM ${table} WHERE ${PK[table]} = '${SEEDED[table]}' ON CONFLICT DO NOTHING RETURNING 1`);
      expect(dup, table).toEqual([]);
      const locked = await owner.query(`SELECT ${PK[table]} FROM ${table} FOR UPDATE`);
      expect(locked.length, table).toBeGreaterThanOrEqual(1);
    }
  });

  it('projections, consecutive_number_counter and chain_segment stay mutable', async () => {
    const db = await seededDb();

    await db.query(
      `INSERT INTO proj_tender_totals
         (company_id, cash_register_id, business_date, payment_type, currency, total_minor, payment_count)
       VALUES ($1, $2, '2026-10-25', '101', 'DKK', 5000, 1)`,
      [ID.company, ID.register],
    );
    expect(await db.query('DELETE FROM proj_tender_totals RETURNING 1')).toHaveLength(1);

    await db.query('INSERT INTO consecutive_number_counter (company_id) VALUES ($1)', [ID.company]);
    expect(
      await db.query(
        'UPDATE consecutive_number_counter SET next_value = next_value + 1 WHERE company_id = $1 RETURNING next_value',
        [ID.company],
      ),
    ).toEqual([{ next_value: 2n }]);

    expect(
      await db.query('UPDATE chain_segment SET closed_at = now() WHERE id = $1 RETURNING id', [ID.chainSegment]),
    ).toHaveLength(1);
  });
});

describe('AC-O4-2 — the refusal holds under session_replication_role = replica (ENABLE ALWAYS)', () => {
  afterEach(closeAll);

  it('refuses an UPDATE on journal_event with replication role set to replica', async () => {
    const db = await seededDb();
    const before = await journalState(db);
    // `session_replication_role` needs a superuser; on Postgres the owner is not one (O-4 unit 2).
    const admin = adminFor(db);

    let roleInside: string | undefined;
    const error = await admin
      .transaction(async (tx) => {
        // SET LOCAL, inside a transaction, so the setting cannot leak to a pooled connection on PG.
        await tx.query('SET LOCAL session_replication_role = replica');
        const role = await tx.query<{ r: string }>(
          `SELECT current_setting('session_replication_role') AS r`,
        );
        roleInside = role[0]?.r;
        await tx.query('UPDATE journal_event SET schema_version = 2');
      })
      .then(
        () => undefined,
        (e: unknown) => e as { code?: unknown; message?: unknown },
      );

    // The setting really took — otherwise this would only re-prove the origin case.
    expect(roleInside).toBe('replica');
    expect(error?.code).toBe('P0001');
    expect(error?.message).toBe('journal table journal_event is append-only: UPDATE refused (O-4)');
    expect(await journalState(db)).toEqual(before);
  });
});

describe('each trigger carries weight on its own', () => {
  afterEach(closeAll);

  it('with only the ROW trigger enabled, a 1-row UPDATE is still refused', async () => {
    // BEFORE STATEMENT triggers fire before row triggers, so in normal operation the statement
    // trigger answers first. This proves the row trigger is live underneath it.
    const db = await seededDb();
    const owner = ownerFor(db);
    const before = await journalState(db);
    await owner.query('ALTER TABLE journal_event DISABLE TRIGGER journal_event_append_only_stmt');
    try {
      await expectTriggerRefusal(
        owner,
        `UPDATE journal_event SET schema_version = 2 WHERE event_id = '${SEEDED.journal_event}'`,
        'journal_event',
        'UPDATE',
      );
    } finally {
      await owner.query('ALTER TABLE journal_event ENABLE ALWAYS TRIGGER journal_event_append_only_stmt');
    }
    expect(await journalState(db)).toEqual(before);
  });
});

describe('AC-O4-5 — the residue, pinned as an executed fact', () => {
  afterEach(closeAll);

  it('LIMIT: the table owner (pos_owner, via the migration login) can disable the triggers — the app role cannot (AC-O4-7); on PGlite every connection is the owner (D-186)', async () => {
    const db = await seededDb();
    const owner = ownerFor(db);
    const update = 'UPDATE journal_event SET schema_version = 7 RETURNING event_id';

    // The bypass WORKS. This is the point of the test: it states the residue rather than hiding it.
    const changed = await asOwnerWithJournalTriggersDisabled(db, 'journal_event', (o) => o.query(update));
    expect(changed).toHaveLength(1);
    const now = await db.query<{ v: number }>('SELECT schema_version AS v FROM journal_event');
    expect(now).toEqual([{ v: 7 }]);

    // …and the helper put the triggers back the way `0003` leaves them.
    const triggers = await db.query<{ tgname: string; tgenabled: string }>(
      `SELECT t.tgname, t.tgenabled::text AS tgenabled
         FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
        WHERE c.relname = 'journal_event' AND NOT t.tgisinternal
        ORDER BY t.tgname`,
    );
    expect(triggers).toEqual([
      { tgname: 'journal_event_append_only_row', tgenabled: 'A' },
      { tgname: 'journal_event_append_only_stmt', tgenabled: 'A' },
    ]);
    await expectTriggerRefusal(owner, update, 'journal_event', 'UPDATE');
  });
});
