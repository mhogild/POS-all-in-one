/**
 * **U-4d · D-106 (4): replay orders an original before its correction** — over a stream whose
 * corrections came from `recordCorrection`, not from a fixture.
 *
 * ===========================================================================
 *  WHAT THIS ADDS TO WHAT U-4c ALREADY PROVED
 * ===========================================================================
 *
 * `tests/acceptance/replay.test.ts` proves AC-2 thoroughly, and it does contain a correction — but by
 * its own docstring that correction comes from a **replay fixture** which enforces no policy
 * (D-104 #7), because at U-4c no public API could produce a `'D'` transaction. D-106's fourth named
 * item is therefore still open: **replay orders an original before its correction**, on a real stream.
 *
 * So this file records a stream through `finaliseSale` and `recordCorrection`, captures it, empties
 * the store, provisions the master data §7 R-6 requires, and replays:
 *
 *  * `corrections-replay-byte-identical` — AC-2's claim over a stream containing **both** correction
 *    kinds, compared as the canonical `projectionDump` **string** (§7.12);
 *  * `replay-orders-an-original-before-its-correction` — including the case §7 R-1 exists for: the
 *    correction's `occurred_at` is EARLIER than its original's, so pass 1's time order puts it first
 *    and only pass 2's numeric `nr` order saves it;
 *  * `replay-twice-changes-no-projection` (O-31) over that same stream, so the `D` rows are inside the
 *    idempotency claim rather than beside it.
 *
 * ⚠️ `replayEvents` writes `nr`, `signature` and `signed_message` VERBATIM from the payload and
 * re-allocates nothing (§7.13, O-18). Nothing here signs, and nothing here mints an `nr`.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { projectionDump } from '../../src/core/projections';
import { readReplayStream, replayEvents } from '../../src/core/replay';
import type { Db, DbDriver } from '../../src/db/port';
import { closeTestHandles, freshTestDb } from '../support/db-handles';

import {
  aFullCancellation,
  aPartialRefund,
  aTwoLineSale,
  closeAll,
  correct,
  eventId,
  ID,
  migratedDb,
  sell,
} from './correction-fixture';

const MASTER_TABLES = [
  'company',
  'location',
  'cash_register',
  'employee',
  'signing_key',
  'chain_segment',
] as const;

const PROTECTED_TABLES = [
  'journal_event',
  'journal_transaction',
  'transaction_line',
  'transaction_payment',
  'rendered_receipt',
] as const;

type Rows = readonly Record<string, unknown>[];

async function captureMaster(db: Db): Promise<Map<string, Rows>> {
  const out = new Map<string, Rows>();
  for (const table of MASTER_TABLES) {
    out.set(table, await db.query<Record<string, unknown>>(`SELECT * FROM ${table}`));
  }
  return out;
}

/** §7 R-6's *"provisioned identically"*, done literally: same rows, column for column. */
async function provisionMaster(db: Db, master: Map<string, Rows>): Promise<void> {
  for (const table of MASTER_TABLES) {
    for (const row of master.get(table) ?? []) {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys
          .map((_, index) => `$${String(index + 1)}`)
          .join(', ')})`,
        keys.map((key) => row[key]),
      );
    }
  }
}

async function countRows(db: Db): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const table of PROTECTED_TABLES) {
    const rows = await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${table}`);
    out[table] = String(rows[0]?.n ?? 0n);
  }
  return out;
}

let db: DbDriver;

beforeEach(async () => {
  db = await migratedDb();
});

afterAll(async () => {
  await closeTestHandles();
  await closeAll();
});

/** A genuinely empty store with this company's master data provisioned. Not truncated — dropped. */
async function emptyStoreWith(master: Map<string, Rows>): Promise<DbDriver> {
  // Reset + migrate on the OWNER handle; the test runs as the APP (pos_app on Postgres).
  // The reset is GUARDED (D-13, R-3). See `tests/support/db-handles.ts`.
  const { app: target } = await freshTestDb();
  await provisionMaster(target, master);
  return target;
}

/**
 * Two sales, a full cancellation of one and a partial refund of the other — every one of the four
 * through the public API.
 *
 * ⚠️ The partial refund's `occurredAt` is **earlier than its original's**, deliberately. That is the
 * D-22 / §7 R-1 shape: pass 1 appends in `occurred_at` order, so the correction's event is written
 * first, and only pass 2's numeric `nr` order puts the transaction rows in an order the foreign key
 * accepts.
 */
/**
 * U-A4a: the stream also carries the requester's `staff.signed_in` and one `authority.approved` per
 * correction. Replay appends them and materialises nothing from them.
 */
const STREAM_EVENTS = 4 + 1 + 2;
const TRANSACTION_EVENTS = new Set(['sale.finalised', 'correction.recorded']);

async function recordAStreamWithCorrections(): Promise<{
  readonly saleA: string;
  readonly saleB: string;
  readonly cancellation: string;
  readonly refund: string;
}> {
  const saleA = await sell(db, aTwoLineSale({ eventId: eventId('a1') }));
  const saleB = await sell(
    db,
    aTwoLineSale({ eventId: eventId('a2'), occurredAt: new Date('2026-06-01T10:45:00.000Z') }),
  );
  const cancellation = await correct(db, aFullCancellation(saleA, eventId('b1')));
  const refund = await correct(
    db,
    aPartialRefund(saleB, eventId('b2'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }], {
      // BEFORE saleB's own instant. A till whose clock ran backwards, which §7 R-1 exists for.
      occurredAt: new Date('2026-06-01T09:00:00.000Z'),
    }),
  );
  expect([saleA.nr, saleB.nr, cancellation.nr, refund.nr]).toEqual(['1', '2', '3', '4']);
  return {
    saleA: saleA.transactionId,
    saleB: saleB.transactionId,
    cancellation: cancellation.transactionId,
    refund: refund.transactionId,
  };
}

describe('D-106 (4) — replay over a stream whose corrections came from the public API', () => {
  it('corrections-replay-byte-identical', async () => {
    const ids = await recordAStreamWithCorrections();

    const incrementalDump = await projectionDump(db, ID.company);
    const incrementalCounts = await countRows(db);
    const master = await captureMaster(db);
    const events = await readReplayStream(db, ID.company);
    expect(events).toHaveLength(STREAM_EVENTS);
    expect(events.filter((event) => TRANSACTION_EVENTS.has(event.event_type))).toHaveLength(4);
    expect(events.filter((event) => event.event_type === 'authority.approved')).toHaveLength(2);

    // A genuinely empty store — dropped and re-migrated, not truncated.
    const target = await emptyStoreWith(master);
    expect(await projectionDump(target, ID.company)).toBe('');

    const result = await replayEvents(target, ID.company, events);
    expect(result.eventsRead).toBe(STREAM_EVENTS);
    expect(result.eventsAppended).toBe(STREAM_EVENTS);
    expect(result.transactions).toHaveLength(4);

    // *** BYTE-IDENTICAL, compared as the canonical dump STRING (§7.12, AC-2). ***
    expect(await projectionDump(target, ID.company)).toBe(incrementalDump);
    expect(await countRows(target)).toEqual(incrementalCounts);

    // And the dump is not trivially empty or all-zero: the `D` rows are in it and they are negative,
    // so "identical" is identical to something that discriminates. Arithmetic on the fixture's own
    // amounts: 200,00 + 200,00 − 200,00 (cancelled) − 75,00 (refunded line) = 125,00.
    expect(incrementalDump).toContain('proj_register_day_totals');
    const day = await target.query<{ total_in_minor: bigint; transaction_count: number | bigint }>(
      `SELECT total_in_minor, transaction_count FROM proj_register_day_totals
        WHERE company_id = $1`,
      [ID.company],
    );
    expect(day).toHaveLength(1);
    expect(day[0]!.total_in_minor).toBe(12_500n);
    expect(Number(day[0]!.transaction_count)).toBe(4);

    // `nr` was READ from the payload, never re-allocated (O-18), and the correction references
    // survived into the replayed store.
    const rows = await target.query<{
      nr: string;
      amnt_tp: string;
      trans_type: string;
      corrects_transaction_id: string | null;
    }>(
      `SELECT nr, amnt_tp, trans_type, corrects_transaction_id FROM journal_transaction
        WHERE company_id = $1 ORDER BY char_length(nr), nr`,
      [ID.company],
    );
    expect(rows).toEqual([
      { nr: '1', amnt_tp: 'C', trans_type: 'SALE', corrects_transaction_id: null },
      { nr: '2', amnt_tp: 'C', trans_type: 'SALE', corrects_transaction_id: null },
      { nr: '3', amnt_tp: 'D', trans_type: 'FULL_CANCELLATION', corrects_transaction_id: ids.saleA },
      { nr: '4', amnt_tp: 'D', trans_type: 'PARTIAL_REFUND', corrects_transaction_id: ids.saleB },
    ]);
    void ids.cancellation;
    void ids.refund;
  });

  it('every-finalised-corrected-and-replayed-event-carries-saft-event-type', async () => {
    // Item 16 S-U-6 (AC-16.22, F-9). `journal_event.saft_event_type` is NOT NULL; every writer stores
    // the event type verbatim (O-20). `finalise.test.ts` proves it for a sale; this proves it for both
    // correction kinds and for replay's output, which copies the column from the source stream.
    await recordAStreamWithCorrections();
    const read = async (from: Db) =>
      from.query<{ event_id: string; event_type: string; saft_event_type: string | null }>(
        'SELECT event_id, event_type, saft_event_type FROM journal_event WHERE company_id = $1 ORDER BY event_id',
        [ID.company],
      );

    const source = await read(db);
    expect(source).toHaveLength(STREAM_EVENTS);
    for (const event of source) {
      expect(event.saft_event_type, event.event_id).not.toBeNull();
      expect(event.saft_event_type, event.event_id).toBe(event.event_type);
    }

    const master = await captureMaster(db);
    const events = await readReplayStream(db, ID.company);
    const target = await emptyStoreWith(master);
    await replayEvents(target, ID.company, events);

    expect(await read(target)).toEqual(source);
  });

  it('replay-orders-an-original-before-its-correction', async () => {
    await recordAStreamWithCorrections();
    const master = await captureMaster(db);
    const events = await readReplayStream(db, ID.company);

    // *** PASS 1's ORDER PUTS THE CORRECTION FIRST. *** `readEventsForReplay` orders by
    // `occurred_at` then `event_id` (§7.13), and the partial refund's instant is 09:00 while its
    // original's is 10:45. So this is not a hypothetical stream — it is the one just recorded, and
    // the ordering hazard is real in it.
    const bearing = events.filter((event) => TRANSACTION_EVENTS.has(event.event_type));
    expect(bearing[0]!.event_type).toBe('correction.recorded');
    expect(bearing[0]!.occurred_at.getTime()).toBeLessThan(bearing[1]!.occurred_at.getTime());

    const target = await emptyStoreWith(master);
    // It replays anyway, because pass 2 materialises the transaction-bearing events in numeric `nr`
    // order read from the payload (§7 R-1) — and `nr` guarantees the original precedes its
    // correction, because both serialised on the per-CVR counter row lock at finalisation (§7.6).
    const result = await replayEvents(target, ID.company, events);

    // Pass 2's order, as reported: `'1','2','3','4'`, not the stream's time order.
    expect(result.transactions.map((row) => row.nr)).toEqual(['1', '2', '3', '4']);

    // And every correction's original is present in the target with a LOWER `nr`.
    const pairs = await target.query<{ nr: string; original_nr: string }>(
      `SELECT c.nr, o.nr AS original_nr
         FROM journal_transaction c
         JOIN journal_transaction o ON o.id = c.corrects_transaction_id
        WHERE c.company_id = $1 ORDER BY char_length(c.nr), c.nr`,
      [ID.company],
    );
    expect(pairs).toEqual([
      { nr: '3', original_nr: '1' },
      { nr: '4', original_nr: '2' },
    ]);
    for (const pair of pairs) {
      expect(BigInt(pair.nr) > BigInt(pair.original_nr)).toBe(true);
    }

    // §7 R-6: the counter continues the series, so the next real sale is '5' and not a collision.
    expect(result.counterNextValue).toBe('5');
    const next = await sell(target, aTwoLineSale({ eventId: eventId('c1') }));
    expect(next.nr).toBe('5');
  });

  it('replay-twice-changes-no-projection-when-the-stream-carries-corrections', async () => {
    await recordAStreamWithCorrections();
    const master = await captureMaster(db);
    const events = await readReplayStream(db, ID.company);

    const target = await emptyStoreWith(master);
    await replayEvents(target, ID.company, events);
    const onceDump = await projectionDump(target, ID.company);
    const onceCounts = await countRows(target);

    const second = await replayEvents(target, ID.company, events);
    // O-31: nothing appended, nothing changed. Structural, not guarded (§7.12).
    expect(second.eventsRead).toBe(STREAM_EVENTS);
    expect(second.eventsAppended).toBe(0);
    expect(second.eventsAlreadyPresent).toBe(STREAM_EVENTS);
    expect(await projectionDump(target, ID.company)).toBe(onceDump);
    expect(await countRows(target)).toEqual(onceCounts);
    // Including the netted `D` total: a second subtraction would show here as -87 500.
    const day = await target.query<{ total_in_minor: bigint }>(
      'SELECT total_in_minor FROM proj_register_day_totals WHERE company_id = $1',
      [ID.company],
    );
    expect(day[0]!.total_in_minor).toBe(12_500n);
  });
});
