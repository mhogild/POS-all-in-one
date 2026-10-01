/**
 * *** THE OWNER-TAMPER THREAT MODEL, as a test helper. *** — SPEC O-4 unit 1 (U-O4-1).
 *
 * Since migration `0003_journal_immutability.sql`, DML on the five journal tables is refused by
 * database triggers (`ENABLE ALWAYS`). The table owner or a superuser can still bypass them: disable
 * or drop the triggers, replace the function, or drop the tables. Today every connection (PGlite at
 * the till, CI's `pos` user) is both. Closing that is O-4 unit 2.
 *
 * This helper IS that bypass, written down: it does what an owner or superuser can do today —
 * disable the two named O-4 triggers on one journal table, run `fn`, and re-enable them. It exists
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
 *   * Each statement is its own autocommitted `db.query`, which is safe on the Postgres pool.
 *   * Re-enabling happens in `finally`, and as `ENABLE ALWAYS` — the same state `0003` leaves, which
 *     the inventory test in `db-immutability.test.ts` asserts.
 */
import type { Db } from '../../src/db/port';
import { JOURNAL_TABLES, type JournalTable } from '../../src/journal/append-only';

function triggerNames(table: JournalTable): readonly [string, string] {
  return [`${table}_append_only_row`, `${table}_append_only_stmt`];
}

export async function asOwnerWithJournalTriggersDisabled<T>(
  db: Db,
  table: JournalTable,
  fn: () => Promise<T>,
): Promise<T> {
  if (!(JOURNAL_TABLES as readonly string[]).includes(table)) {
    throw new Error(`asOwnerWithJournalTriggersDisabled: ${String(table)} is not a journal table`);
  }
  const [row, stmt] = triggerNames(table);
  await db.query(`ALTER TABLE ${table} DISABLE TRIGGER ${row}`);
  try {
    await db.query(`ALTER TABLE ${table} DISABLE TRIGGER ${stmt}`);
    return await fn();
  } finally {
    await db.query(`ALTER TABLE ${table} ENABLE ALWAYS TRIGGER ${row}`);
    await db.query(`ALTER TABLE ${table} ENABLE ALWAYS TRIGGER ${stmt}`);
  }
}
