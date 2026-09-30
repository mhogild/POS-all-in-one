/**
 * **U-4d · D-106, THE NAMED MERGE GATE ON THIS UNIT.**
 *
 * ===========================================================================
 *  WHY THIS FILE EXISTS, IN D-106's OWN TERMS
 * ===========================================================================
 *
 * U-4c's V-1 verification established AC-2 independently and thoroughly — and found one genuine gap:
 * **`amntTp = 'D'` was UNREACHABLE from the public API at U-4c**, because correction lines belong to
 * U-4d. The verifier's mutant **M3 — make the projections' `signed()` always ADD — left all twelve of
 * its checks green.** So "`D` subtracts" in CONTRACT §7.12, and pass 2's guarantee that an original
 * precedes its correction, rested entirely on a coder's own hand-built fixtures.
 *
 * D-106 made closing that a merge gate on U-4d. The four things it names:
 *
 *  1. **`D` subtracts in all three projections** — `proj_register_day_totals`, `proj_seller_totals`
 *     and `proj_tender_totals`.
 *  2. **A training sale that is later corrected stays excluded.**
 *  3. **A correction of an already-projected sale nets correctly.**
 *  4. **Replay orders an original before its correction** — in
 *     `tests/core/correction-replay.test.ts`, the fourth of the four.
 *
 * ⚠️ **Every transaction here is written through `finaliseSale` / `recordCorrection`.** Nothing in
 * this file, or in `correction-fixture.ts`, inserts a row, mints an `nr`, signs a message or writes a
 * `'D'` line by hand. That is the entire point: a fixture that can produce a `'D'` row proves nothing
 * about whether a caller can.
 *
 * ⚠️ **The expected numbers below are ARITHMETIC ON THE FIXTURE'S OWN STATED AMOUNTS, written out in
 * the test.** Not a dump captured from a previous run — a golden captured from the code under test
 * cannot fail when the code is wrong, which is the whole M3 lesson.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { asPaymentType, type MinorUnits } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';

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

let db: DbDriver;

beforeEach(async () => {
  db = await migratedDb();
});

afterAll(async () => {
  await closeAll();
});

interface RegisterDayRow {
  readonly total_in_minor: bigint;
  readonly total_ex_minor: bigint;
  readonly transaction_count: number | bigint;
}

async function registerDay(): Promise<RegisterDayRow[]> {
  return db.query<RegisterDayRow>(
    `SELECT total_in_minor, total_ex_minor, transaction_count
       FROM proj_register_day_totals
      WHERE company_id = $1 AND cash_register_id = $2
      ORDER BY business_date, currency`,
    [ID.company, ID.register],
  );
}

async function seller(): Promise<{ emp_id: string; total_in_minor: bigint; transaction_count: number | bigint }[]> {
  return db.query(
    `SELECT emp_id, total_in_minor, transaction_count
       FROM proj_seller_totals
      WHERE company_id = $1
      ORDER BY emp_id`,
    [ID.company],
  );
}

async function tenders(): Promise<{ payment_type: string; total_minor: bigint; payment_count: number | bigint }[]> {
  return db.query(
    `SELECT payment_type, total_minor, payment_count
       FROM proj_tender_totals
      WHERE company_id = $1
      ORDER BY payment_type`,
    [ID.company],
  );
}

/** `transaction_count` comes back as `bigint` on one driver and `number` on the other. */
const count = (value: number | bigint): number => Number(value);

describe('D-106 (1) — `D` subtracts in all three projections', () => {
  it('correction-subtracts-in-all-three-projections', async () => {
    // One sale of 200,00 incl / 160,00 ex, tendered 200,00 on card `201`.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a1') }));

    expect(await registerDay()).toEqual([
      { total_in_minor: 20_000n, total_ex_minor: 16_000n, transaction_count: expect.anything() },
    ]);
    expect(count((await registerDay())[0]!.transaction_count)).toBe(1);

    // Now a FULL CANCELLATION, refunded 200,00 in cash `101`. Reached through `recordCorrection`.
    await correct(db, aFullCancellation(sale, eventId('b1')));

    // -- (a) `proj_register_day_totals`: 20 000 − 20 000 = 0, over TWO transactions. -----------
    //
    // *** This is the assertion U-4c's mutant M3 could not fail. *** With `signed()` always adding,
    // the totals here would be 40 000 / 32 000 instead of 0 / 0.
    const day = await registerDay();
    expect(day).toHaveLength(1);
    expect(day[0]!.total_in_minor).toBe(0n);
    expect(day[0]!.total_ex_minor).toBe(0n);
    // Both rows are COUNTED — the correction is a transaction, not the absence of one (§7.12).
    expect(count(day[0]!.transaction_count)).toBe(2);

    // -- (b) `proj_seller_totals`: the same net, keyed on the transaction's `emp_id`. ----------
    const sellers = await seller();
    expect(sellers).toHaveLength(1);
    expect(sellers[0]!.emp_id).toBe('1002');
    expect(sellers[0]!.total_in_minor).toBe(0n);
    expect(count(sellers[0]!.transaction_count)).toBe(2);

    // -- (c) `proj_tender_totals`: TWO keys, one per tender type, and the refund one is NEGATIVE.
    //
    // The card tender took 200,00 in; the cash tender gave 200,00 out. They are different
    // `payment_type` keys, so the two do not cancel inside one row — and the refund row being
    // negative is `D` subtracting a magnitude that has no direction of its own (§7.12).
    const tender = await tenders();
    expect(tender.map((row) => row.payment_type)).toEqual(['101', '201']);
    expect(tender[0]!.total_minor).toBe(-20_000n); // cash refund, paid OUT
    expect(tender[1]!.total_minor).toBe(20_000n); // card sale, taken IN
    expect(count(tender[0]!.payment_count)).toBe(1);
    expect(count(tender[1]!.payment_count)).toBe(1);
    // And the two together net to zero, which is the day's real cash position on this sale.
    expect(tender[0]!.total_minor + tender[1]!.total_minor).toBe(0n);
  });

  it('refund-to-the-same-tender-nets-within-one-projection-row', async () => {
    // The sharper shape: the refund uses the SAME `payment_type` as the sale, so the netting has to
    // happen inside ONE `proj_tender_totals` row. A projection that added would show 40 000 here and
    // 0 in the test above, so the pair discriminates in both directions.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a2') }));
    await correct(
      db,
      aFullCancellation(sale, eventId('b2'), {
        payments: [
          {
            nr: '1',
            paymentType: asPaymentType('201'),
            amountMinor: 20_000n as MinorUnits,
            empId: '1002',
            label: 'Dankort retur',
          },
        ],
      }),
    );

    const tender = await tenders();
    expect(tender).toHaveLength(1);
    expect(tender[0]!.payment_type).toBe('201');
    expect(tender[0]!.total_minor).toBe(0n);
    // TWO tender ROWS, not one, and `payment_count` counts rows (§7.12, D-21).
    expect(count(tender[0]!.payment_count)).toBe(2);
  });
});

describe('D-106 (2) — a training sale that is later corrected stays excluded', () => {
  it('training-sale-and-its-correction-are-both-excluded', async () => {
    // A training ring, and a training correction of it. `correction-training-flag-differs` refuses a
    // real refund of a training sale, so the pair is the only lawful shape — and that is the point:
    // J-17 says a training registration is not a sale, so neither is its reversal.
    const training = await sell(db, aTwoLineSale({ eventId: eventId('a3'), trainingId: true }));
    const correction = await correct(
      db,
      aFullCancellation(training, eventId('b3'), { trainingId: true }),
    );

    // Both are in the journal — signed, chained, numbered. Nothing is hidden.
    expect(training.nr).toBe('1');
    expect(correction.nr).toBe('2');
    const rows = await db.query<{ nr: string; training_id: boolean; amnt_tp: string }>(
      'SELECT nr, training_id, amnt_tp FROM journal_transaction WHERE company_id = $1 ORDER BY char_length(nr), nr',
      [ID.company],
    );
    expect(rows).toEqual([
      { nr: '1', training_id: true, amnt_tp: 'C' },
      { nr: '2', training_id: true, amnt_tp: 'D' },
    ]);

    // *** AND NO PROJECTION ROW EXISTS AT ALL. *** Not a row of zeros — a day of nothing but
    // training rings has no takings, and saying so is the honest answer (§7.12).
    expect(await registerDay()).toEqual([]);
    expect(await seller()).toEqual([]);
    expect(await tenders()).toEqual([]);

    // A real sale on the same register-day then produces a row carrying ONLY its own amounts, which
    // is what proves the exclusion is the filter and not the absence of the call.
    const real = await sell(db, aTwoLineSale({ eventId: eventId('a4') }));
    expect(real.nr).toBe('3');
    const day = await registerDay();
    expect(day).toHaveLength(1);
    expect(day[0]!.total_in_minor).toBe(20_000n);
    expect(count(day[0]!.transaction_count)).toBe(1);
  });

  it('a-voided-correction-is-excluded-while-the-original-stays-counted', async () => {
    // The mirror of D-106's product fact about voids, from the correction side. §7 R-11 has U-4
    // CARRY `voidTransaction` on a correction; §7.12 excludes flagged rows. So a correction marked
    // void does not reverse anything in the totals, and the sale it names is NOT reduced.
    //
    // Recorded rather than rounded up: whether that is the right operational meaning of a void is
    // ITEM 7's question, not 2b's.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a5') }));
    const voided = await correct(
      db,
      aFullCancellation(sale, eventId('b5'), { voidTransaction: true }),
    );

    const row = await db.query<{ void_transaction: boolean; amnt_tp: string }>(
      'SELECT void_transaction, amnt_tp FROM journal_transaction WHERE id = $1',
      [voided.transactionId],
    );
    expect(row[0]).toEqual({ void_transaction: true, amnt_tp: 'D' });

    const day = await registerDay();
    expect(day).toHaveLength(1);
    expect(day[0]!.total_in_minor).toBe(20_000n);
    expect(count(day[0]!.transaction_count)).toBe(1);
  });
});

describe('D-106 (3) — a correction of an already-projected sale nets correctly', () => {
  it('partial-refund-of-an-already-projected-sale-nets-in-place', async () => {
    // Three sales first, so the register-day key is already materialised and carries real numbers
    // BEFORE any correction exists. §7.12 recomputes each affected key from the journal rows rather
    // than accumulating, so the correction has to land on the existing row.
    await sell(db, aTwoLineSale({ eventId: eventId('a6') }));
    const target = await sell(db, aTwoLineSale({ eventId: eventId('a7') }));
    await sell(db, aTwoLineSale({ eventId: eventId('a8') }));

    const before = await registerDay();
    expect(before[0]!.total_in_minor).toBe(60_000n); // 3 × 200,00
    expect(before[0]!.total_ex_minor).toBe(48_000n); // 3 × 160,00
    expect(count(before[0]!.transaction_count)).toBe(3);

    // Refund ONE line of the MIDDLE sale: the bun, 75,00 incl / 60,00 ex.
    await correct(
      db,
      aPartialRefund(target, eventId('b6'), [
        { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n, qnt: '1.000000' },
      ]),
    );

    // 60 000 − 7 500 = 52 500, and 48 000 − 6 000 = 42 000. Arithmetic on the stated amounts.
    const after = await registerDay();
    expect(after).toHaveLength(1);
    expect(after[0]!.total_in_minor).toBe(52_500n);
    expect(after[0]!.total_ex_minor).toBe(42_000n);
    expect(count(after[0]!.transaction_count)).toBe(4);

    // Seller totals move with it, on the same key.
    const sellers = await seller();
    expect(sellers).toHaveLength(1);
    expect(sellers[0]!.total_in_minor).toBe(52_500n);

    // Tenders: 3 × 200,00 card in, 75,00 cash out.
    const tender = await tenders();
    expect(tender.map((row) => [row.payment_type, row.total_minor])).toEqual([
      ['101', -7_500n],
      ['201', 60_000n],
    ]);

    // A second, independent partial refund of the SAME line, cumulative and still under the cap
    // (7 500 of 7 500 is already gone on L-BUN, so this one takes the coffee).
    await correct(
      db,
      aPartialRefund(target, eventId('b7'), [
        { lineId: 'L-COFFEE', inMinor: 5_000n, exMinor: 4_000n },
      ]),
    );
    const third = await registerDay();
    expect(third[0]!.total_in_minor).toBe(47_500n);
    expect(third[0]!.total_ex_minor).toBe(38_000n);
    expect(count(third[0]!.transaction_count)).toBe(5);
  });

  it('a-correction-on-a-second-register-does-not-move-the-first-registers-day', async () => {
    // The projections key on `cash_register_id`, and a correction may be recorded on a DIFFERENT
    // register of the same company (§7.14). So the refund lands on register B's key while the sale
    // stays on register A's — which is correct, and is worth having on the record because a Z report
    // per register will see a negative day on B and an unreduced day on A.
    await closeAll();
    db = await migratedDb({ withSecondRegister: true });

    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a9') }));
    await correct(
      db,
      aFullCancellation(sale, eventId('b9'), { cashRegisterId: ID.registerB }),
    );

    const rows = await db.query<{ cash_register_id: string; total_in_minor: bigint }>(
      `SELECT cash_register_id, total_in_minor FROM proj_register_day_totals
        WHERE company_id = $1 ORDER BY cash_register_id`,
      [ID.company],
    );
    expect(rows).toHaveLength(2);
    const a = rows.find((row) => row.cash_register_id === ID.register);
    const b = rows.find((row) => row.cash_register_id === ID.registerB);
    expect(a?.total_in_minor).toBe(20_000n);
    expect(b?.total_in_minor).toBe(-20_000n);
    // The COMPANY's net across both registers is zero, which is the number that is true.
    expect((a?.total_in_minor ?? 0n) + (b?.total_in_minor ?? 0n)).toBe(0n);
  });
});
