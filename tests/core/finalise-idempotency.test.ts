/**
 * U-4b — **O-27**: a duplicate finalisation must not burn a consecutive number.
 *
 * This is **O-4's most likely real-world shape**. C3 guarantees retries, and a till that retries
 * after a lost response is the ordinary case, not the exotic one. § 64 nr. 2 litra b requires the
 * series to be gap-free, and **nothing catches a burnt number**: the counter cannot tell a number
 * that was consumed and used from one that was consumed and dropped, it does not roll back because
 * the transaction commits, and it stays invisible until an audit counts the series.
 *
 * Two guards, and both are tested:
 *
 *  1. **The I-4 pre-check** — `readTransactionByEventId` before `allocate`. Covers the sequential
 *     retry, on both legs.
 *  2. **`inserted: false → throw`** — covers the racing writer that had not yet committed when I-4
 *     looked. Tested deterministically on both legs by forcing exactly that interleaving, and again
 *     for real on the Postgres leg.
 */
import { afterAll, describe, expect, it } from 'vitest';

import { finaliseSale } from '../../src/core/finalise';
import type { Db } from '../../src/db/port';
import { readTransactionLines, readTransactionPayments } from '../../src/journal/repository';
import { verifyStoredReceipt } from '../../src/receipt/store';
import { walkChain } from '../../src/signing/chain';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb } from './finalise-fixture';

afterAll(closeAll);

const isPostgres = process.env['DATABASE_URL'] !== undefined;

async function counterValue(db: Db): Promise<bigint | undefined> {
  const rows = await db.query<{ next_value: bigint }>(
    'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
    [ID.company],
  );
  return rows[0]?.next_value;
}

async function countAll(db: Db, table: string): Promise<number> {
  const rows = await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${table}`);
  return Number(rows[0]?.n ?? 0n);
}

describe(`U-4b · idempotency (${LEG})`, () => {
  it('retried-finalisation-returns-existing-and-burns-no-number', async () => {
    const db = await migratedDb();
    const input = aSale();

    const first = await finaliseSale(db, deps(), input);
    expect(first.replayed).toBe(false);
    expect(first.nr).toBe('1');
    const counterAfterFirst = await counterValue(db);
    expect(counterAfterFirst).toBe(2n);

    // The retry. Byte-identical input, as a till replaying a lost response would send it.
    const retry = await finaliseSale(db, deps(), input);

    expect(retry.replayed).toBe(true);
    expect(retry.nr).toBe(first.nr);
    expect(retry.transactionId).toBe(first.transactionId);
    expect(retry.signature).toBe(first.signature);
    expect(retry.signedMessage).toBe(first.signedMessage);
    expect(retry.previousSignature).toBe(first.previousSignature);
    expect(retry.signingKeyId).toBe(first.signingKeyId);
    expect(retry.chainSegmentId).toBe(first.chainSegmentId);
    expect(retry.transDate).toBe(first.transDate);
    expect(retry.transTime).toBe(first.transTime);
    // The payload comes back off the event, validated on the way out (§7 R-3).
    expect(retry.payload).toEqual(first.payload);
    // …and so does the receipt, read from `rendered_receipt` rather than re-rendered.
    expect(retry.receipt?.digest).toBe(first.receipt?.digest);
    expect(Buffer.from(retry.receipt!.bytes)).toEqual(Buffer.from(first.receipt!.bytes));

    // *** NO NUMBER WAS BURNT, AND NOTHING WAS DUPLICATED. ***
    expect(await counterValue(db)).toBe(counterAfterFirst);
    expect(await countAll(db, 'journal_event')).toBe(1);
    expect(await countAll(db, 'journal_transaction')).toBe(1);
    expect(await countAll(db, 'rendered_receipt')).toBe(1);
    expect(await readTransactionLines(db, first.transactionId)).toHaveLength(1);
    expect(await readTransactionPayments(db, first.transactionId)).toHaveLength(1);

    // And the next real sale is nr 2 — no gap, and no reuse.
    const next = await finaliseSale(db, deps(), aSale({ eventId: eventId('a2') }));
    expect(next.nr).toBe('2');
    expect(next.previousSignature).toBe(first.signature);
    expect((await walkChain(db, ID.company, ID.register)).intact).toBe(true);
  });

  it('a-writer-that-races-past-the-pre-check-throws-and-burns-no-number', async () => {
    // *** THE MUTATION TARGET for `inserted: false → throw` (O-27). ***
    //
    // The I-4 pre-check cannot see an uncommitted concurrent insert, so the second guard is what
    // actually holds under a race. That interleaving is forced here rather than hoped for: the
    // pre-check's own SELECT is answered EMPTY while the row is already committed, which is exactly
    // what a racing writer's snapshot looks like. Deterministic, and it runs on both legs.
    const db = await migratedDb();
    const input = aSale();
    const first = await finaliseSale(db, deps(), input);
    const counterBefore = await counterValue(db);

    const blindToTheExistingRow = (inner: Db): Db => ({
      query: async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
        if (/FROM journal_transaction WHERE event_id/i.test(sql)) return [] as T[];
        return inner.query<T>(sql, params);
      },
      transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> =>
        inner.transaction<T>((tx) => fn(blindToTheExistingRow(tx))),
    });

    await expect(finaliseSale(blindToTheExistingRow(db), deps(), input)).rejects.toThrow(
      /duplicate-append/,
    );

    // Rolling back RETURNS the number (P-D6), so the loser of the race burns nothing.
    expect(await counterValue(db)).toBe(counterBefore);
    expect(await countAll(db, 'journal_transaction')).toBe(1);
    expect(await countAll(db, 'rendered_receipt')).toBe(1);
    const next = await finaliseSale(db, deps(), aSale({ eventId: eventId('a2') }));
    expect(next.nr).toBe('2');
    expect(next.previousSignature).toBe(first.signature);
  });

  it.runIf(isPostgres)('concurrent-duplicate-finalisation-burns-no-number', async () => {
    // *** POSTGRES ONLY (D-91, D-95). *** PGlite is single-connection, so "concurrent" there is a
    // queue and proves nothing about a race. This is the real thing: two genuinely simultaneous
    // submits of the SAME `event_id`, on separate pooled connections.
    const db = await migratedDb();
    const input = aSale();

    const outcomes = await Promise.allSettled([
      finaliseSale(db, deps(), input),
      finaliseSale(db, deps(), input),
    ]);

    const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
    // At least one must have succeeded; the other either lost the race at `append` (rejected) or
    // saw the committed row at I-4 and returned it (`replayed`). Both are correct outcomes, and
    // which one happens depends on the interleaving — so the assertion is over what MUST hold.
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    const wrote = fulfilled.filter((o) => o.value.replayed === false);
    expect(wrote).toHaveLength(1);

    expect(await countAll(db, 'journal_event')).toBe(1);
    expect(await countAll(db, 'journal_transaction')).toBe(1);
    expect(await countAll(db, 'transaction_line')).toBe(1);
    expect(await countAll(db, 'transaction_payment')).toBe(1);
    expect(await countAll(db, 'rendered_receipt')).toBe(1);

    // *** AND THE NEXT SALE GETS nr = 2. *** The whole obligation, in one assertion.
    const next = await finaliseSale(db, deps(), aSale({ eventId: eventId('a2') }));
    expect(next.nr).toBe('2');

    expect((await walkChain(db, ID.company, ID.register)).intact).toBe(true);
    expect((await verifyStoredReceipt(db, wrote[0]!.value.transactionId)).status).toBe('intact');

    // D-10: the measured result belongs in the CI log, not only in a green tick.
    console.log(
      `[O-27 ${LEG}] 2 simultaneous submits of one event_id -> 1 row, next nr = ${next.nr}; ` +
        `outcomes: ${outcomes.map((o) => (o.status === 'fulfilled' ? (o.value.replayed ? 'replayed' : 'wrote') : 'rejected')).join(', ')}`,
    );
  });
});
