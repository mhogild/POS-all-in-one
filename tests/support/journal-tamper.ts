/**
 * *** THE OWNER-TAMPER THREAT MODEL, as a test helper. *** — SPEC O-4 unit 1 (U-O4-1), unit 2 (U-O4-2).
 *
 * Since migration `0003_journal_immutability.sql`, DML on the five journal tables is refused by
 * database triggers (`ENABLE ALWAYS`). Since `0004_role_grants.sql`, on Postgres the application
 * role `pos_app` cannot even reach them: it holds only SELECT, INSERT on the journal, and it cannot
 * disable or drop the triggers (AC-O4-7). Still able to bypass: the owner role `pos_owner` (through the
 * migration login) and any superuser. On PGlite the single connection is a superuser (D-186).
 *
 * This helper IS that owner bypass, written down: it resolves the OWNER handle for `db`
 * (`ownerFor`, `./db-handles`) — `pos_owner` on Postgres, the single superuser on PGlite — disables
 * the two named O-4 triggers on one journal table there, runs `fn(owner)`, and re-enables them. `fn`
 * must write through the handle it is passed: the app handle has no UPDATE on the journal. It exists
 * for the tests whose subject is DETECTION of such tampering: the signature chain
 * (`tests/signing/chain.test.ts`) and the receipt digest (`tests/receipt/store.test.ts`) exist to
 * notice an edit that the database did not stop, and they can only be shown working against an
 * edit that actually landed. It is also how `tests/journal/db-immutability.test.ts` pins the limit
 * (AC-O4-5) as an executed fact rather than a sentence.
 *
 * It is NOT a sanctioned write path, and nothing under `src/` or `db/` may import it.
 *
 * Mechanics:
 *   * `table` must be one of `JOURNAL_TABLES`, checked at runtime — the name is interpolated into
 *     DDL, so nothing else may reach it.
 *   * Triggers are disabled and re-enabled BY NAME (`<t>_append_only_row` / `<t>_append_only_stmt`),
 *     never `DISABLE TRIGGER USER`/`ALL`, so no other trigger is ever touched.
 *   * Each statement is its own autocommitted query, which is safe on the Postgres pool.
 *   * Pass the top-level handle, never a `tx` handle: only registered handles have an owner.
 *   * Re-enabling happens in `finally`, and as `ENABLE ALWAYS` — the same state `0003` leaves, which
 *     the inventory test in `db-immutability.test.ts` asserts.
 */
import type { Db } from '../../src/db/port';
import { JOURNAL_TABLES, type JournalTable } from '../../src/journal/append-only';
import { ownerFor } from './db-handles';

function triggerNames(table: JournalTable): readonly [string, string] {
  return [`${table}_append_only_row`, `${table}_append_only_stmt`];
}

export async function asOwnerWithJournalTriggersDisabled<T>(
  db: Db,
  table: JournalTable,
  fn: (owner: Db) => Promise<T>,
): Promise<T> {
  if (!(JOURNAL_TABLES as readonly string[]).includes(table)) {
    throw new Error(`asOwnerWithJournalTriggersDisabled: ${String(table)} is not a journal table`);
  }
  const owner = ownerFor(db);
  const [row, stmt] = triggerNames(table);
  await owner.query(`ALTER TABLE ${table} DISABLE TRIGGER ${row}`);
  try {
    await owner.query(`ALTER TABLE ${table} DISABLE TRIGGER ${stmt}`);
    return await fn(owner);
  } finally {
    await owner.query(`ALTER TABLE ${table} ENABLE ALWAYS TRIGGER ${row}`);
    await owner.query(`ALTER TABLE ${table} ENABLE ALWAYS TRIGGER ${stmt}`);
  }
}
