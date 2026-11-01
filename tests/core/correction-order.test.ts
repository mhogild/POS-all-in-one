/**
 * **U-4d · the frozen order, through the refactored path, for a CORRECTION.**
 *
 * ===========================================================================
 *  WHY THIS FILE EXISTS
 * ===========================================================================
 *
 * `tests/core/finalise-order.test.ts` (U-4b, extended by U-4c) asserts the full order for a SALE and
 * is **unchanged by U-4d's refactor** — `finaliseSale` now runs the shared body (`recordOn`, which a
 * correction reaches through `recordTransaction`), and that test proves the order still holds through
 * it, including `project` in the right position.
 *
 * What it cannot cover is the **new step the refactor introduces**: `resolveBody`, which for a
 * correction issues the policy SELECTs. Those land between `allocate` (step 1) and `canonicalMessage`
 * (step 2), and the placement is load-bearing:
 *
 *  * **AFTER `allocate`** — the per-CVR counter row lock is the only thing serialising two
 *    finalisations under one CVR (§7.6, D-98 #2). A cumulative refund cap read before it lets two
 *    concurrent refunds both observe an empty history. Measured in
 *    `tests/core/correction-concurrency.test.ts`; asserted here as a position.
 *  * **BEFORE any INSERT** — a refused correction must write nothing at all.
 *
 * Asserted over the SQL a recording `Db` sees, so no module mocking is needed and the claim is about
 * the statements that actually reached the driver.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { Db, DbDriver } from '../../src/db/port';

import {
  aFullCancellation,
  aPartialRefund,
  aTwoLineSale,
  closeAll,
  correct,
  eventId,
  migratedDb,
  sell,
} from './correction-fixture';

let db: DbDriver;

beforeEach(async () => {
  db = await migratedDb();
});

afterAll(async () => {
  await closeAll();
});

/** A `Db` that records every statement it is asked to run, including inside a transaction. */
function recording(inner: Db, log: string[]): Db {
  return {
    query: async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
      log.push(sql.replace(/\s+/g, ' ').trim());
      return inner.query<T>(sql, params);
    },
    transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> =>
      inner.transaction<T>((tx) => fn(recording(tx, log))),
  };
}

/**
 * The same recorder, on a ROOT driver: `recordCorrection` takes a `DbDriver` (U-4d round-2 F-6), so
 * the wrapper passes `close` through. Its `transaction()` still opens a real transaction on `inner`.
 */
function recordingDriver(inner: DbDriver, log: string[]): DbDriver {
  return { ...recording(inner, log), close: () => inner.close() };
}

const indexOfMatch = (log: readonly string[], pattern: RegExp): number =>
  log.findIndex((sql) => pattern.test(sql));

/** `SELECT … FOR UPDATE` on the counter row — step 1, and the serialisation point (§7.6). */
const ALLOCATE = /FOR UPDATE/i;
/** The correction-history read that computes the cap. */
const PRIOR_CORRECTIONS = /FROM journal_transaction c\s+JOIN transaction_line l/i;
/** The original's own row and lines. */
const ORIGINAL_ROW = /FROM journal_transaction WHERE id = /i;
const ORIGINAL_LINES = /FROM transaction_line WHERE transaction_id = /i;
/** The first write of any kind. */
const ANY_INSERT = /^INSERT INTO /i;

describe('U-4d · the correction path keeps the frozen order', () => {
  it('correction-policy-is-read-after-allocate-and-before-any-insert', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a1') }));

    const log: string[] = [];
    await correct(
      recordingDriver(db, log),
      aPartialRefund(sale, eventId('b1'), [
        { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
      ]),
      db, // the grant is minted outside the recorder (U-A4a); only the write is logged
    );

    const allocate = indexOfMatch(log, ALLOCATE);
    const originalRow = indexOfMatch(log, ORIGINAL_ROW);
    const originalLines = indexOfMatch(log, ORIGINAL_LINES);
    const priors = indexOfMatch(log, PRIOR_CORRECTIONS);
    const firstInsert = indexOfMatch(log, ANY_INSERT);

    // Every one of them actually ran — a `-1` slipping through a `<` comparison is how an ordering
    // assertion passes while asserting nothing (D-105's F-3 shape).
    for (const [name, index] of Object.entries({
      allocate,
      originalRow,
      originalLines,
      priors,
      firstInsert,
    })) {
      expect(index, `${name} did not appear in the statement log`).toBeGreaterThanOrEqual(0);
    }

    // *** THE WHOLE POINT: the policy reads sit AFTER the counter lock. ***
    expect(allocate).toBeLessThan(originalRow);
    expect(allocate).toBeLessThan(priors);
    expect(allocate).toBeLessThan(originalLines);
    // *** AND BEFORE ANY WRITE, so a refused correction writes nothing. ***
    expect(priors).toBeLessThan(firstInsert);
    expect(originalLines).toBeLessThan(firstInsert);

    // The idempotency pre-check is still first of all, so a retry draws no number (O-27).
    const precheck = indexOfMatch(log, /FROM journal_transaction WHERE event_id = /i);
    expect(precheck).toBeGreaterThanOrEqual(0);
    expect(precheck).toBeLessThan(allocate);

    // S-U2 (AC-11): a correction runs the same I-5 attribution read — after I-4, before the lock.
    const employee = indexOfMatch(log, /FROM employee WHERE id = \$1 AND company_id = \$2/i);
    expect(employee).toBeGreaterThanOrEqual(0);
    expect(precheck).toBeLessThan(employee);
    expect(employee).toBeLessThan(allocate);

    // U-A4a step A-1: the approver re-read and the approval append come after the policy reads and
    // are the FIRST write — before the correction's own event (5a).
    const approverRead = indexOfMatch(log, /FROM employee WHERE id = \$1 AND company_id = \$2 FOR SHARE/i);
    const inserts = log.filter((sql) => ANY_INSERT.test(sql));
    expect(approverRead).toBeGreaterThan(priors);
    expect(approverRead).toBeLessThan(firstInsert);
    expect(inserts.slice(0, 2).every((sql) => /^INSERT INTO journal_event /i.test(sql))).toBe(true);
    expect(log.filter((sql) => /FOR SHARE/i.test(sql))).toHaveLength(1);
  });

  it('a-refused-correction-issues-no-insert-at-all', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a2') }));
    await correct(
      db,
      aPartialRefund(sale, eventId('b2'), [
        { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
      ]),
    );

    // A full cancellation after a prior correction — refused inside the transaction, after allocate.
    const log: string[] = [];
    await expect(correct(recordingDriver(db, log), aFullCancellation(sale, eventId('b3')), db)).rejects.toThrow(
      /full-cancellation-after-prior-correction/,
    );

    // It reached the lock (so the refusal is genuinely the in-transaction one) and wrote nothing.
    expect(indexOfMatch(log, ALLOCATE)).toBeGreaterThanOrEqual(0);
    expect(log.filter((sql) => ANY_INSERT.test(sql))).toEqual([]);
    expect(log.filter((sql) => /^UPDATE proj_/i.test(sql))).toEqual([]);
  });

  it('a-correction-projects-last-after-every-append', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a3') }));

    const log: string[] = [];
    await correct(recordingDriver(db, log), aFullCancellation(sale, eventId('b4')), db);

    const last = (pattern: RegExp): number =>
      log.reduce((found, sql, index) => (pattern.test(sql) ? index : found), -1);

    const lastAppend = Math.max(
      last(/^INSERT INTO journal_event /i),
      last(/^INSERT INTO journal_transaction /i),
      last(/^INSERT INTO transaction_line /i),
      last(/^INSERT INTO transaction_payment /i),
      last(/^INSERT INTO rendered_receipt /i),
    );
    const firstProjection = indexOfMatch(log, /^INSERT INTO proj_/i);
    expect(lastAppend).toBeGreaterThanOrEqual(0);
    expect(firstProjection).toBeGreaterThanOrEqual(0);
    // Step 7 recomputes from the journal rows (§7 R-7), so it must follow all of them — a projection
    // that ran earlier would write a total missing this very correction, silently and permanently.
    expect(lastAppend).toBeLessThan(firstProjection);
    // All three projections run for a correction, exactly as for a sale.
    expect(log.filter((sql) => /^INSERT INTO proj_register_day_totals/i.test(sql))).toHaveLength(1);
    expect(log.filter((sql) => /^INSERT INTO proj_seller_totals/i.test(sql))).toHaveLength(1);
    expect(log.filter((sql) => /^INSERT INTO proj_tender_totals/i.test(sql))).toHaveLength(1);
  });

  it('a-sale-issues-no-correction-policy-read', async () => {
    // The other half of the seam: a `SALE` kind has no `resolveBody`, so the refactor adds NO
    // statement to the sale path. That is what makes `finalise-order-is-fixed`'s unchanged
    // expectations a valid re-confirmation of U-4b's order rather than a coincidence.
    const log: string[] = [];
    await sell(recording(db, log), aTwoLineSale({ eventId: eventId('a4') }));
    expect(log.filter((sql) => PRIOR_CORRECTIONS.test(sql))).toEqual([]);
    expect(log.filter((sql) => ORIGINAL_ROW.test(sql))).toEqual([]);
  });
});
