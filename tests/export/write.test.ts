/**
 * U-2d — `exportSaft`'s composition rules (PLAN §U-2d "Carried from U-2b" (a), (b); J-1, J-2).
 *
 *   (a) the snapshot is read inside ONE `REPEATABLE READ`, `READ ONLY` transaction, so a sale
 *       committed mid-export is invisible to every read of that export;
 *   (b) a reader throw (here: a chain that no longer walks intact) rejects the export — no result,
 *       so no XML for a caller to write, partial or otherwise.
 *
 * The concurrent-append test needs a second connection, so it runs on the **Postgres leg only**
 * (D-91: PGlite is single-connection — an outer query issued from inside `pg.transaction` waits on
 * the transaction it is inside). The isolation-mode test runs on both legs: it asks the database,
 * from inside the export's own transaction, what mode it is in.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asPaymentType, type MinorUnits } from '../../src/contract/types';
import type { Db } from '../../src/db/port';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { exportSaft, SNAPSHOT_TRANSACTION_MODE } from '../../src/export/write';
import { asOwnerWithJournalTriggersDisabled } from '../support/journal-tamper';
import { sell } from '../core/correction-fixture';
import { aSale, closeAll, eventId, ID, LEG } from '../core/finalise-fixture';
import { buildSignedJournal, MASTER_KEYS, REQUEST, type SignedJournal } from './fixtures/TEST-ONLY-signed-journal';
import { buildTestOnlyMasterData } from './fixtures/TEST-ONLY-master-data';

const MASTER = buildTestOnlyMasterData(MASTER_KEYS);

/** Wraps a Db so a hook runs before each statement issued INSIDE a transaction. */
function hooked(db: Db, before: (sql: string, tx: Db) => Promise<void>): Db {
  return {
    query: <T>(sql: string, params?: unknown[]) => db.query<T>(sql, params),
    transaction: <T>(fn: (tx: Db) => Promise<T>) =>
      db.transaction((tx) =>
        fn({
          query: async <U>(sql: string, params?: unknown[]) => {
            await before(sql, tx);
            return tx.query<U>(sql, params);
          },
          transaction: tx.transaction.bind(tx),
        }),
      ),
  };
}

let journal: SignedJournal;

beforeAll(async () => {
  journal = await buildSignedJournal({ paymentPredefined: true });
}, 120_000);

afterAll(async () => {
  await closeAll();
});

describe(`exportSaft — one REPEATABLE READ, READ ONLY snapshot [${LEG}]`, () => {
  it('issues the mode first, and the database confirms it from inside the export transaction', async () => {
    const seen: string[] = [];
    let mode: { isolation?: string; readOnly?: string } | undefined;
    const db = hooked(journal.db, async (sql, tx) => {
      seen.push(sql);
      if (seen.length === 2) {
        // The first statement after SET TRANSACTION: ask the transaction what it is.
        const [iso] = await tx.query<{ transaction_isolation: string }>('SHOW transaction_isolation');
        const [ro] = await tx.query<{ transaction_read_only: string }>('SHOW transaction_read_only');
        mode = { isolation: iso?.transaction_isolation, readOnly: ro?.transaction_read_only };
      }
    });
    const result = await exportSaft(db, REQUEST, MASTER, PENDING_ADVISOR_MAPPING);
    expect(result.kind).toBe('xml');
    expect(seen[0]).toBe(SNAPSHOT_TRANSACTION_MODE);
    expect(mode).toEqual({ isolation: 'repeatable read', readOnly: 'on' });
    console.log(`[U-2d ${LEG}] export transaction: ${JSON.stringify(mode)} across ${String(seen.length)} statements`);
  });

  it.runIf(LEG === 'Postgres')(
    'a sale committed between the reader\'s transaction and event reads is invisible to the whole export',
    async () => {
      const before = await exportSaft(journal.db, REQUEST, MASTER, PENDING_ADVISOR_MAPPING);
      if (before.kind !== 'xml') throw new Error('expected xml');

      // Commits a new sale on register A through a SECOND pool connection, right before the reader
      // reads journal_event — after every journal_transaction read. Under READ COMMITTED the export
      // would see the sale's event (with its transID) but not its transaction, and refuse with
      // DANGLING_POINTER; under the export's snapshot it sees neither.
      let appended = false;
      const db = hooked(journal.db, async (sql) => {
        if (!appended && /FROM journal_event\b/.test(sql)) {
          appended = true;
          await sell(
            journal.db as Parameters<typeof sell>[0],
            aSale({
              eventId: eventId('d1'),
              occurredAt: new Date('2026-06-01T11:45:00.000Z'),
              payments: [
                {
                  nr: '1',
                  paymentType: asPaymentType('101'),
                  saftPredefinedBasicId: '12001',
                  amountMinor: 12_500n as MinorUnits,
                  empId: '1002',
                  label: 'Kontant',
                },
              ],
            }),
          );
        }
      });
      const during = await exportSaft(db, REQUEST, MASTER, PENDING_ADVISOR_MAPPING);
      expect(appended).toBe(true);
      if (during.kind !== 'xml') throw new Error(`expected xml, got ${JSON.stringify(during)}`);
      expect(during.counts).toEqual(before.counts);
      expect(during.xml).toBe(before.xml);
      expect(during.xml).not.toContain(String(eventId('d1')));

      // The sale did commit: the next export sees both its transaction and its event.
      const after = await exportSaft(journal.db, REQUEST, MASTER, PENDING_ADVISOR_MAPPING);
      if (after.kind !== 'xml') throw new Error('expected xml');
      expect(after.counts).toEqual({
        transactions: before.counts.transactions + 1,
        events: before.counts.events + 1,
        registers: before.counts.registers,
      });
      expect(after.xml).toContain(String(eventId('d1')));
    },
  );

  it.runIf(LEG === 'PGlite')('concurrent append: Postgres-leg only (PGlite is single-connection, D-91)', () => {
    console.log(`[U-2d ${LEG}] concurrent-append visibility is proven on the Postgres leg only`);
  });
});

describe(`exportSaft — pass a top-level handle, not a transaction [${LEG}]`, () => {
  it('refuses a tx handle, and leaves the caller\'s transaction usable and NOT read-only', async () => {
    const after = await journal.db.transaction(async (tx) => {
      // Before any statement (the case where SET TRANSACTION would silently succeed) …
      await expect(exportSaft(tx, REQUEST, MASTER, PENDING_ADVISOR_MAPPING)).rejects.toThrow(
        /pass a top-level Db handle, not a transaction handle/,
      );
      // … and after one (the case where it would fail with a confusing driver error).
      await tx.query('SELECT 1');
      await expect(exportSaft(tx, REQUEST, MASTER, PENDING_ADVISOR_MAPPING)).rejects.toThrow(
        /pass a top-level Db handle, not a transaction handle/,
      );
      const [ro] = await tx.query<{ transaction_read_only: string }>('SHOW transaction_read_only');
      const [iso] = await tx.query<{ transaction_isolation: string }>('SHOW transaction_isolation');
      return { readOnly: ro?.transaction_read_only, isolation: iso?.transaction_isolation };
    });
    expect(after).toEqual({ readOnly: 'off', isolation: 'read committed' });
    // The top-level handle still exports.
    expect((await exportSaft(journal.db, REQUEST, MASTER, PENDING_ADVISOR_MAPPING)).kind).toBe('xml');
  });
});

// LAST in this file: it tampers with the journal.
describe(`exportSaft — a reader failure is an export failure, never a partial file [${LEG}]`, () => {
  it('rejects, naming the company and window, with the reader\'s error as the cause', async () => {
    const [, b1] = journal.sales;
    await asOwnerWithJournalTriggersDisabled(journal.db, 'journal_transaction', (owner) =>
      owner.query(`UPDATE journal_transaction SET trans_amnt_in_minor = 999900 WHERE id = $1`, [b1!.transactionId]),
    );
    let returned: unknown = 'nothing returned';
    const error = await exportSaft(journal.db, REQUEST, MASTER, PENDING_ADVISOR_MAPPING).then(
      (r) => {
        returned = r;
        return undefined;
      },
      (e: unknown) => e as Error,
    );
    expect(returned).toBe('nothing returned');
    expect(error).toBeInstanceOf(Error);
    expect(error!.message).toMatch(new RegExp(`^exportSaft: no file produced for company ${ID.company}, 2026-06-01\\.\\.2026-06-30: `));
    expect(error!.message).toMatch(/does not walk intact/);
    expect((error!.cause as Error).message).toMatch(/^readSaftSnapshot: the chain of cash_register/);
  });
});
