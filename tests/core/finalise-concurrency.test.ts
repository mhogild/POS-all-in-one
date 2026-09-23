/**
 * U-4b — **O-23**: READ COMMITTED is not changed, and the series stays gap-free under real
 * concurrency.
 *
 * ⚠️ *** THE ASSERTIONS HERE RUN ON THE POSTGRES LEG ONLY, AND THAT IS NOT A CONVENIENCE. ***
 * PGlite is single-connection (and is PostgreSQL 18.3, not 17 — D-91), so "concurrent" there is a
 * queue: the test would pass without proving anything about a race. `it.runIf` skips rather than
 * pretends, so a local green run does not claim a result it did not produce. **CI's Postgres 17.11
 * leg is the only real proof.**
 *
 * The isolation half of O-23 — that finalisation never issues `SET TRANSACTION` / `SET SESSION` —
 * runs on both legs, in `tests/core/finalise-order.test.ts`.
 *
 * D-10: the measured figures are PRINTED, so the number is in the CI log rather than implied by a
 * green tick. §7 R-12 asks for the finalise latency by name, because the counter row lock is held
 * across sign and render.
 */
import { afterAll, describe, expect, it } from 'vitest';

import { finaliseSale } from '../../src/core/finalise';
import type { Db } from '../../src/db/port';
import { readTransactionsByNr } from '../../src/journal/repository';
import { verifyStoredReceipt } from '../../src/receipt/store';
import { walkChain } from '../../src/signing/chain';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb } from './finalise-fixture';

afterAll(closeAll);

const isPostgres = process.env['DATABASE_URL'] !== undefined;

/** The largest number of finalisations that were genuinely in flight at the same moment. */
function peakOverlap(spans: ReadonlyArray<{ start: number; end: number }>): number {
  const events = spans
    .flatMap((span) => [
      { at: span.start, delta: 1 },
      { at: span.end, delta: -1 },
    ])
    // A close is processed before an open at the same millisecond, so the figure is never inflated
    // by two spans that merely touched.
    .sort((a, b) => a.at - b.at || a.delta - b.delta);
  let live = 0;
  let peak = 0;
  for (const event of events) {
    live += event.delta;
    peak = Math.max(peak, live);
  }
  return peak;
}

describe(`U-4b · concurrency (${LEG})`, () => {
  it.runIf(isPostgres)('concurrent-finalisations-one-cvr-gap-free', async () => {
    const db = await migratedDb({ withSecondRegister: true });
    const registers = [ID.register, ID.registerB];
    const spans: Array<{ start: number; end: number }> = [];

    // 8 finalisations, 4 per register, all launched before any of them can finish. Every one of
    // them draws from the SAME counter row: AC-5's scope is per CVR, SPANNING registers, which is
    // the correction item 2a exists for.
    const launched = Array.from({ length: 8 }, (_, index) => {
      const start = performance.now();
      return finaliseSale(
        db,
        deps(),
        aSale({
          eventId: eventId((index + 1).toString(16)),
          cashRegisterId: registers[index % 2]!,
        }),
      ).then((result) => {
        spans.push({ start, end: performance.now() });
        return result;
      });
    });

    const results = await Promise.all(launched);

    // *** nr 1..8, GAP-FREE. *** Not "8 distinct numbers" — gap-free is the statutory property, and
    // a sequence that skipped 4 would still be distinct.
    expect([...results.map((r) => r.nr)].sort((a, b) => Number(a) - Number(b))).toEqual([
      '1', '2', '3', '4', '5', '6', '7', '8',
    ]);
    const stored = await readTransactionsByNr(db, ID.company);
    expect(stored.map((row) => row.nr)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);

    // *** BOTH CHAINS INTACT. *** Each register has exactly one segment, seeded with the literal
    // '0', and its links form one unbroken chain — the cold-start race the segment lookup was moved
    // under the counter lock to close.
    for (const register of registers) {
      const walk = await walkChain(db, ID.company, register);
      expect(walk.intact, register).toBe(true);
      expect(walk.transactionCount, register).toBe(4);
      expect(walk.segments, register).toHaveLength(1);
    }
    const segments = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM chain_segment');
    expect(Number(segments[0]?.n)).toBe(2);

    // Every receipt is on record and matches its journal digest.
    for (const result of results) {
      expect((await verifyStoredReceipt(db, result.transactionId)).status).toBe('intact');
    }

    // D-10 / §7 R-12: the measured figures, in the log.
    const durations = spans.map((span) => span.end - span.start).sort((a, b) => a - b);
    const median = durations[Math.floor(durations.length / 2)] ?? 0;
    console.log(
      `[O-23 ${LEG}] 8 finalisations across 2 registers under one CVR: nr 1..8 gap-free, both ` +
        `chains intact. Measured peak concurrency ${String(peakOverlap(spans))} of 8 launched. ` +
        `Finalise latency (lock held across sign + render): median ${median.toFixed(0)} ms, ` +
        `max ${(durations.at(-1) ?? 0).toFixed(0)} ms.`,
    );
    // The measurement is the point, so a run where nothing actually overlapped is reported as such
    // rather than passing quietly as evidence of concurrency.
    expect(peakOverlap(spans)).toBeGreaterThan(1);
  });

  it.runIf(isPostgres)('a-failed-finalisation-in-the-middle-leaves-no-gap', async () => {
    // The property that makes the counter a ROW and not a SEQUENCE (§7.6): a sequence rolls FORWARD
    // on rollback and leaves a hole, and § 64 nr. 2 litra b requires the series to be gap-free.
    const db = await migratedDb();
    await finaliseSale(db, deps(), aSale({ eventId: eventId('1') }));

    const breakOnReceipt = (inner: Db): Db => ({
      query: async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
        if (/^\s*INSERT INTO rendered_receipt/i.test(sql)) throw new Error('the disk is full');
        return inner.query<T>(sql, params);
      },
      transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> =>
        inner.transaction<T>((tx) => fn(breakOnReceipt(tx))),
    });

    await expect(
      finaliseSale(breakOnReceipt(db), deps(), aSale({ eventId: eventId('2') })),
    ).rejects.toThrow(/disk is full/);

    const third = await finaliseSale(db, deps(), aSale({ eventId: eventId('3') }));
    expect(third.nr).toBe('2');
    expect((await readTransactionsByNr(db, ID.company)).map((r) => r.nr)).toEqual(['1', '2']);
    expect((await walkChain(db, ID.company, ID.register)).intact).toBe(true);
  });

  it('reports-honestly-when-the-concurrency-assertions-did-not-run', () => {
    // A test that exists to keep the skip VISIBLE. `it.runIf` prints "skipped", and a reader
    // scanning a green local run should not have to infer why. D-91: PGlite is PostgreSQL 18.3 and
    // single-connection, so a concurrency claim made there would be unproven, not passed.
    if (!isPostgres) {
      console.log(
        `[O-23 ${LEG}] concurrency assertions SKIPPED: PGlite is single-connection, so this leg ` +
          'cannot produce the evidence. The Postgres leg in CI is the proof.',
      );
    }
    expect(isPostgres || LEG === 'PGlite').toBe(true);
  });
});
