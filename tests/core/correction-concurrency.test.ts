/**
 * **U-4d · the cumulative cap under real concurrency.**
 *
 * ===========================================================================
 *  WHY THIS FILE EXISTS: THE CAP'S RACE-SAFETY WAS AN ARGUMENT, NOT A FACT
 * ===========================================================================
 *
 * `src/core/correction.ts` reads the correction history **after `allocate`**, and the reason given is
 * that `allocate` takes the per-CVR counter row lock, which under READ COMMITTED (§7.6) is the only
 * thing serialising two finalisations under one CVR. That is the same argument D-98 #2 made for the
 * chain segment's placement, and it is a good argument — but an argument is not a measurement, and the
 * thing it protects is **over-refunding a sale permanently, on append-only rows**.
 *
 * So it is measured. Two partial refunds of the SAME line of the SAME sale, launched before either can
 * finish, where each alone is lawful and the two together exceed the line:
 *
 *  * if the history is read under the lock — **exactly one commits**, the other is refused
 *    `cumulative-refund-exceeds-original`, and the series is gap-free;
 *  * if it were read before the lock, both would observe an empty history, both would pass, and the
 *    line would be refunded 150 % of itself with nothing failing.
 *
 * ⚠️ *** POSTGRES LEG ONLY, AND THAT IS NOT A CONVENIENCE. *** PGlite is single-connection (and is
 * PostgreSQL 18.3, not 17 — D-91), so "concurrent" there is a queue and the test would pass without
 * proving anything about a race. `it.runIf` **skips rather than pretends**, so a local green run does
 * not claim a result it did not produce. **CI's Postgres 17.11 leg is the only real proof.**
 *
 * D-10: the measured overlap is PRINTED, so a run where nothing actually overlapped is reported as
 * such rather than passing quietly as evidence of concurrency — and it is also ASSERTED, so it cannot
 * pass quietly at all.
 */
import { afterAll, describe, expect, it } from 'vitest';

import type { Db, DbDriver } from '../../src/db/port';
import { readTransactionsByNr } from '../../src/journal/repository';
import { walkChain } from '../../src/signing/chain';

import {
  aFullCancellation,
  aPartialRefund,
  aTwoLineSale,
  closeAll,
  correct,
  eventId,
  ID,
  LEG,
  migratedDb,
  sell,
} from './correction-fixture';

afterAll(closeAll);

const isPostgres = process.env['DATABASE_URL'] !== undefined;

/** The largest number of corrections genuinely in flight at the same moment. */
function peakOverlap(spans: ReadonlyArray<{ start: number; end: number }>): number {
  const events = spans
    .flatMap((span) => [
      { at: span.start, delta: 1 },
      { at: span.end, delta: -1 },
    ])
    // A close before an open at the same millisecond, so two spans that merely touched do not
    // inflate the figure.
    .sort((a, b) => a.at - b.at || a.delta - b.delta);
  let live = 0;
  let peak = 0;
  for (const event of events) {
    live += event.delta;
    peak = Math.max(peak, live);
  }
  return peak;
}

describe(`U-4d · the cap under concurrency (${LEG})`, () => {
  it.runIf(isPostgres)('concurrent-refunds-cannot-over-refund-one-line', async () => {
    const db = await migratedDb();
    // Line `L-COFFEE` is 125,00 incl / 100,00 ex.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a1') }));

    // Two refunds of 75,00 / 60,00 each. Either ALONE is lawful (75,00 ≤ 125,00). TOGETHER they are
    // 150,00 against a line of 125,00, so exactly one of them must be refused.
    const spans: Array<{ start: number; end: number }> = [];
    const launched = ['b1', 'b2'].map((suffix) => {
      const start = performance.now();
      return correct(
        db,
        aPartialRefund(sale, eventId(suffix), [
          { lineId: 'L-COFFEE', inMinor: 7_500n, exMinor: 6_000n },
        ]),
      )
        .then((result) => ({ ok: true as const, result }))
        .catch((error: unknown) => ({ ok: false as const, error }))
        .then((outcome) => {
          spans.push({ start, end: performance.now() });
          return outcome;
        });
    });
    const outcomes = await Promise.all(launched);

    // *** EXACTLY ONE COMMITTED. *** Not "at most one" and not "at least one": both would be an
    // over-refund, and neither would be a lost sale.
    const committed = outcomes.filter((outcome) => outcome.ok);
    const refused = outcomes.filter((outcome) => !outcome.ok);
    expect(committed).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(String((refused[0] as { error: unknown }).error)).toMatch(
      /cumulative-refund-exceeds-original/,
    );

    // The journal holds the sale and exactly one correction, numbered 1 and 2 with no gap: the
    // refused one rolled back WITH the counter row, so it burnt nothing (P-D6).
    const stored = await readTransactionsByNr(db, ID.company);
    expect(stored.map((row) => row.nr)).toEqual(['1', '2']);
    expect(stored.map((row) => row.amnt_tp)).toEqual(['C', 'D']);

    // The line was refunded 75,00 of 125,00 — not 150,00.
    // `::bigint` because SUM(bigint) is NUMERIC in Postgres, which both drivers return as a string
    // (PG_TYPE, `src/db/port.ts`). Caught by CI run 36462881304 on the Postgres leg.
    const refunded = await db.query<{ total: bigint | null }>(
      `SELECT SUM(l.line_amnt_in_minor)::bigint AS total
         FROM journal_transaction c
         JOIN transaction_line l ON l.transaction_id = c.id
        WHERE c.corrects_transaction_id = $1`,
      [sale.transactionId],
    );
    expect(refunded[0]?.total).toBe(7_500n);

    // And the chain took the concurrency without forking.
    const walk = await walkChain(db, ID.company, ID.register);
    expect(walk.intact).toBe(true);
    expect(walk.transactionCount).toBe(2);

    // The remaining 50,00 is still refundable, which is what makes the refusal a cap and not a lock.
    const remainder = await correct(
      db,
      aPartialRefund(sale, eventId('b3'), [
        { lineId: 'L-COFFEE', inMinor: 5_000n, exMinor: 4_000n },
      ]),
    );
    expect(remainder.nr).toBe('3');

    // D-10: the measured figure, in the CI log — and asserted, so an accidentally serial run cannot
    // pass as evidence of a race.
    const durations = spans.map((span) => span.end - span.start).sort((a, b) => a - b);
    console.log(
      `[U-4d cap ${LEG}] 2 concurrent refunds of one line: 1 committed, 1 refused ` +
        `cumulative-refund-exceeds-original, series 1..2 gap-free, chain intact. Measured peak ` +
        `concurrency ${String(peakOverlap(spans))} of 2 launched. Correction latency: ` +
        `${durations.map((d) => d.toFixed(0)).join(' / ')} ms.`,
    );
    expect(peakOverlap(spans)).toBeGreaterThan(1);
  });

  it.runIf(isPostgres)('concurrent-full-cancellations-record-exactly-one', async () => {
    // The same hazard on the other kind: `full-cancellation-after-prior-correction` is read under the
    // same lock, so two simultaneous "cancel this sale" presses must not both record.
    const db = await migratedDb();
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('c1') }));

    const spans: Array<{ start: number; end: number }> = [];
    const outcomes = await Promise.all(
      ['c2', 'c3'].map((suffix) => {
        const start = performance.now();
        // DIFFERENT event ids, so this is not the idempotency path (O-27) — it is two genuinely
        // distinct corrections of one sale.
        return correct(db, aFullCancellation(sale, eventId(suffix)))
          .then(() => ({ ok: true as const }))
          .catch((error: unknown) => ({ ok: false as const, error }))
          .then((outcome) => {
            spans.push({ start, end: performance.now() });
            return outcome;
          });
      }),
    );

    expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1);
    const refused = outcomes.find((outcome) => !outcome.ok);
    // Either guard is a correct refusal here — which one fires depends on whether the loser read the
    // winner's row as a prior correction or as a completed full cancellation. Both are the rule.
    expect(String((refused as { error: unknown }).error)).toMatch(
      /full-cancellation-after-prior-correction|original-already-fully-cancelled/,
    );

    const stored = await readTransactionsByNr(db, ID.company);
    expect(stored.map((row) => row.nr)).toEqual(['1', '2']);
    console.log(
      `[U-4d cap ${LEG}] 2 concurrent full cancellations of one sale: 1 recorded, 1 refused. ` +
        `Measured peak concurrency ${String(peakOverlap(spans))} of 2 launched.`,
    );
    expect(peakOverlap(spans)).toBeGreaterThan(1);
  });

  it.runIf(isPostgres)('concurrent-double-submit-of-one-correction-replays-not-refuses', async () => {
    // U-4d review F-4, for real. The SAME correction (same event id) pressed twice at once. Both pass
    // I-4 before the lock; the loser must re-read under the lock, find the winner, and be answered
    // `replayed: true` — not refused as though the winner were somebody else's prior correction.
    const db = await migratedDb();
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('d1') }));
    const input = aFullCancellation(sale, eventId('d2'));

    const spans: Array<{ start: number; end: number }> = [];
    const outcomes = await Promise.all(
      [0, 1].map(() => {
        const start = performance.now();
        return correct(db, input)
          .then((result) => ({ ok: true as const, result }))
          .catch((error: unknown) => ({ ok: false as const, error }))
          .then((outcome) => {
            spans.push({ start, end: performance.now() });
            return outcome;
          });
      }),
    );

    const errors = outcomes.flatMap((outcome) => (outcome.ok ? [] : [String(outcome.error)]));
    expect(errors).toEqual([]);
    const results = outcomes.flatMap((outcome) => (outcome.ok ? [outcome.result] : []));
    expect(results.map((result) => result.nr)).toEqual(['2', '2']);
    expect(results.map((result) => result.replayed).sort()).toEqual([false, true]);
    // The loser's counter bump rolled back: no gap, and the next sale takes '3'.
    const stored = await readTransactionsByNr(db, ID.company);
    expect(stored.map((row) => row.nr)).toEqual(['1', '2']);
    expect((await sell(db, aTwoLineSale({ eventId: eventId('d3') }))).nr).toBe('3');
    console.log(
      `[U-4d cap ${LEG}] 2 concurrent submissions of ONE correction event: 1 recorded, 1 replayed, ` +
        `0 refused, series 1..2 gap-free. Measured peak concurrency ${String(peakOverlap(spans))} of 2.`,
    );
    expect(peakOverlap(spans)).toBeGreaterThan(1);
  });

  it('a-same-event-correction-that-lost-the-lock-replays-deterministic-both-legs', async () => {
    // F-4's under-the-lock re-read, made DETERMINISTIC so it runs on PGlite too: the pre-check before
    // `allocate` is made to miss (as it does for the loser of a real race, which reads before the
    // winner commits), so only the re-read under the lock can find the recorded correction.
    const db = await migratedDb();
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('e1') }));
    const input = aFullCancellation(sale, eventId('e2'));
    const first = await correct(db, input);

    let hidden = 0;
    const PRECHECK = /FROM journal_transaction WHERE event_id = /i;
    const missFirstPrecheck = (inner: Db): Db => ({
      query: async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
        if (hidden === 0 && PRECHECK.test(sql.replace(/\s+/g, ' '))) {
          hidden += 1;
          return [];
        }
        return inner.query<T>(sql, params);
      },
      transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> =>
        inner.transaction<T>((tx) => fn(missFirstPrecheck(tx))),
    });

    // `recordCorrection` takes a ROOT driver (F-6); `close` passes through, and the wrapper's
    // `transaction()` opens a real transaction on `db`, so the rollback being tested is real.
    const root: DbDriver = { ...missFirstPrecheck(db), close: () => db.close() };
    const retry = await correct(root, input);
    expect(hidden).toBe(1);
    expect(retry.replayed).toBe(true);
    expect(retry.nr).toBe(first.nr);
    expect(retry.signature).toBe(first.signature);
    const stored = await readTransactionsByNr(db, ID.company);
    expect(stored.map((row) => row.nr)).toEqual(['1', '2']);
    // The bump taken under the lock was rolled back with the transaction.
    expect((await sell(db, aTwoLineSale({ eventId: eventId('e3') }))).nr).toBe('3');
  });

  it('the-postgres-only-assertions-are-skipped-not-faked-on-pglite', () => {
    // The claim this file makes is about a RACE, and PGlite cannot host one (single connection,
    // D-91/D-95). Rather than leave a reader to infer why two tests vanished from a local run, the
    // skip is stated as a fact about the leg.
    expect(isPostgres || LEG === 'PGlite').toBe(true);
  });
});
