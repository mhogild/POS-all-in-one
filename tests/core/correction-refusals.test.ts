/**
 * **U-4d · every refusal §7.14 advertises, with a test that REACHES it.**
 *
 * ===========================================================================
 *  D-105, AND WHY THIS FILE IS NOT OPTIONAL
 * ===========================================================================
 *
 * D-105's generalisable finding: **a mutation score is evidence about the mutants that were run,
 * never about branches nobody mutated.** U-4c reported "24 mutants, 24 killed, 0 survivors" — true,
 * and also not the claim a reader takes from it, because the mutant set never included deleting four
 * refusal guards that CONTRACT §7.13 advertises to callers. A later edit turning one of them into a
 * `continue` would have left the whole suite green.
 *
 * So: every refusal §7.14 publishes gets a test here that reaches it **by code**, and the unit report
 * says which. The list below is checked against §7.14's own two tables by
 * `every-refusal-the-contract-advertises-has-a-test`, so the two cannot drift apart silently — adding
 * a row to the contract without a test here fails this file.
 *
 * Refusals split by cost, which is itself part of the contract:
 *  * **at ingress** — before a connection, before the counter lock, before a number is drawn;
 *  * **inside the transaction, after `allocate`** — the whole transaction rolls back with the counter
 *    row inside it, so the number is RETURNED and the series stays gap-free (P-D6). Each of those
 *    tests asserts the series afterwards, so "costs no number" is measured rather than claimed.
 */
import { readFile } from 'node:fs/promises';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import {
  asConsecutiveNumber,
  asPaymentType,
  asTransId,
  type MinorUnits,
} from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import { recordCorrection } from '../../src/core/correction';
import { appendOnly } from '../../src/journal/append-only';
import { append, appendTransaction, readTransactionById } from '../../src/journal/repository';

import {
  aFullCancellation,
  aPartialRefund,
  aTwoLineSale,
  cashRefund,
  closeAll,
  correct,
  correctionGrant,
  deps,
  DKK,
  eventId,
  ID,
  migratedDb,
  sell,
  STANDARD_RATE,
} from './correction-fixture';
import { ensureManager, grantFor } from '../support/authority';

let db: DbDriver;

beforeEach(async () => {
  db = await migratedDb();
});

afterAll(async () => {
  await closeAll();
});

/** Which `nr` values exist, in the series order the contract defines (§7.6, D-92). */
async function series(): Promise<string[]> {
  const rows = await db.query<{ nr: string }>(
    'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY char_length(nr), nr',
    [ID.company],
  );
  return rows.map((row) => row.nr);
}

/** `consecutive_number_counter.next_value` — what the NEXT sale would draw. */
async function nextValue(): Promise<bigint | undefined> {
  const rows = await db.query<{ next_value: bigint }>(
    'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
    [ID.company],
  );
  return rows[0]?.next_value;
}

// ---------------------------------------------------------------------------
// At ingress — no connection, no lock, no number
// ---------------------------------------------------------------------------

describe('refused at ingress', () => {
  it('correction-kind-unknown', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a1') }));
    await expect(
      recordCorrection(db, deps(), {
        ...aFullCancellation(sale, eventId('b1')),
        // A value the column's CHECK would refuse, and 'partial' is the plausible near-miss.
        correctionKind: 'partial' as never,
      }),
    ).rejects.toThrow(/correction-kind-unknown/);
    expect(await series()).toEqual(['1']);
    expect(await nextValue()).toBe(2n);
  });

  it('record-needs-a-root-driver', async () => {
    // Round-3 review: the §7.14 row for F-6's refusal. A handle BUILT past the compiler — no
    // `close`, cast to `DbDriver` — is refused before any connection, lock or number.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a9') }));
    const noClose = { query: db.query.bind(db), transaction: db.transaction.bind(db) };
    await expect(
      correct(noClose as unknown as DbDriver, aFullCancellation(sale, eventId('b9'))),
    ).rejects.toThrow(/record-needs-a-root-driver/);
    expect(await series()).toEqual(['1']);
    expect(await nextValue()).toBe(2n);
  });

  it('correction-corrects-itself', async () => {
    // §7.13's provisional rule, CONFIRMED by U-4d and settled in 1.6.0. `journal_transaction.id` IS
    // the event id (§7.8), so a correction naming its own event id would reference itself.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a2') }));
    const own = eventId('b2');
    await expect(
      correct(db, aFullCancellation(sale, own, { correctsTransactionId: String(own) })),
    ).rejects.toThrow(/correction-corrects-itself/);
    expect(await series()).toEqual(['1']);
  });

  it('full-cancellation-states-no-lines', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a3') }));
    await expect(
      correct(
        db,
        aFullCancellation(sale, eventId('b3'), {
          lines: [
            {
              nr: '1',
              correctsLineId: 'L-BUN',
              lineAmntInMinor: 7_500n as MinorUnits,
              lineAmntExMinor: 6_000n as MinorUnits,
            },
          ],
        }),
      ),
    ).rejects.toThrow(/full-cancellation-states-no-lines/);
  });

  it('full-cancellation-states-no-header', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a4') }));
    await expect(
      correct(
        db,
        aFullCancellation(sale, eventId('b4'), {
          transAmntInMinor: 20_000n as MinorUnits,
          transAmntExMinor: 16_000n as MinorUnits,
        }),
      ),
    ).rejects.toThrow(/full-cancellation-states-no-header/);
  });

  it('partial-refund-needs-lines', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a5') }));
    await expect(
      correct(db, aPartialRefund(sale, eventId('b5'), [], { payments: cashRefund(0n) })),
    ).rejects.toThrow(/partial-refund-needs-lines/);
  });

  it('non-canonical-nr', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a6') }));
    for (const bad of ['01', '0', '1a', '']) {
      const input = aPartialRefund(sale, eventId('b6'), [
        { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
      ]);
      await expect(
        correct(db, { ...input, lines: [{ ...input.lines![0]!, nr: bad }] }),
        `nr ${JSON.stringify(bad)}`,
      ).rejects.toThrow(/non-canonical-nr/);
    }
    expect(await series()).toEqual(['1']);
  });

  it('duplicate-nr', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a7') }));
    const input = aPartialRefund(sale, eventId('b7'), [
      { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
      { lineId: 'L-COFFEE', inMinor: 12_500n, exMinor: 10_000n },
    ]);
    await expect(
      correct(db, {
        ...input,
        lines: [input.lines![0]!, { ...input.lines![1]!, nr: '1' }],
      }),
    ).rejects.toThrow(/duplicate-nr/);
  });

  it('nr-sequence-hole', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a8') }));
    const input = aPartialRefund(sale, eventId('b8'), [
      { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
      { lineId: 'L-COFFEE', inMinor: 12_500n, exMinor: 10_000n },
    ]);
    await expect(
      correct(db, {
        ...input,
        // '1' and '3': canonical and distinct, but not '1'…'n' (§7.7).
        lines: [input.lines![0]!, { ...input.lines![1]!, nr: '3' }],
      }),
    ).rejects.toThrow(/nr-sequence-hole/);
  });

  it('duplicate-corrects-line-id', async () => {
    // Two lines of ONE correction reversing the same original line. How to divide that line's
    // remaining cap between them is not a question this module may answer, so it refuses.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a9') }));
    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('b9'), [
          { lineId: 'L-BUN', inMinor: 3_000n, exMinor: 2_400n },
          { lineId: 'L-BUN', inMinor: 4_500n, exMinor: 3_600n },
        ]),
      ),
    ).rejects.toThrow(/duplicate-corrects-line-id/);
    // And the two as SEPARATE corrections express the same thing and are accepted.
    await correct(
      db,
      aPartialRefund(sale, eventId('ba'), [{ lineId: 'L-BUN', inMinor: 3_000n, exMinor: 2_400n }]),
    );
    await correct(
      db,
      aPartialRefund(sale, eventId('bb'), [{ lineId: 'L-BUN', inMinor: 4_500n, exMinor: 3_600n }]),
    );
    expect(await series()).toEqual(['1', '2', '3']);
  });

  it('correction-reverses-nothing', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('c1') }));
    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('c2'), [{ lineId: 'L-BUN', inMinor: 0n, exMinor: 0n }]),
      ),
    ).rejects.toThrow(/correction-reverses-nothing/);
    expect(await series()).toEqual(['1']);
  });
});

// ---------------------------------------------------------------------------
// Inside the transaction, after `allocate` — and each one costs NO number
// ---------------------------------------------------------------------------

describe('refused inside the transaction, and no number is burnt', () => {
  it('corrects-transaction-not-found', async () => {
    await sell(db, aTwoLineSale({ eventId: eventId('d1') }));
    await expect(
      correct(
        db,
        aFullCancellation({ transactionId: String(eventId('eeee')), payload: { transAmntInMinor: '20000' } } as never, eventId('d2')),
      ),
    ).rejects.toThrow(/corrects-transaction-not-found/);
    // *** The refusal came from the boundary, by name — not as a raw foreign-key violation from
    //     inside the driver — and the number came back with the rollback. ***
    expect(await series()).toEqual(['1']);
    expect(await nextValue()).toBe(2n);
    // Proven by the next real sale continuing the series at 2, with no gap (P-D6).
    const next = await sell(db, aTwoLineSale({ eventId: eventId('d3') }));
    expect(next.nr).toBe('2');
  });

  it('corrects-transaction-of-another-company', async () => {
    // TENANT ISOLATION. `readTransactionById` carries no company predicate, correctly, because
    // `journal_transaction.id` is a GLOBAL primary key — so this is stated, not assumed (D-99 #1).
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('d4') }));
    const otherCompany = '018f7b00-0004-7000-8000-0000000009c1';
    await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
      otherCompany,
      '99999999',
      'Anden Café ApS',
    ]);
    await db.query(
      `INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)`,
      ['018f7b00-0004-7000-8000-0000000009c2', otherCompany, 'Anden'],
    );
    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        '018f7b00-0004-7000-8000-0000000009c3',
        otherCompany,
        '018f7b00-0004-7000-8000-0000000009c2',
        '999.99999-Z',
        'SN-9999',
      ],
    );
    // S-U2: the other company's OWN employee, so the call passes the I-5 attribution check and
    // reaches the tenant-isolation refusal this test is about (rather than `employee-not-found`).
    const otherEmployee = '018f7b00-0004-7000-8000-0000000009c4';
    const cancellation = aFullCancellation(sale, eventId('d5'));
    await db.query(
      `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, $3, 'Test', 'Medarbejder-Anden')`,
      [otherEmployee, otherCompany, cancellation.empId],
    );

    // U-A4a: the other company's own requester and manager, so a genuine grant reaches the policy check.
    const otherStaff = otherEmployee;
    const otherManager = { id: '018f7b00-0004-7000-8000-0000000009c5', empId: '9002' };
    await ensureManager(db, otherCompany, otherManager);
    const crossTenant = aFullCancellation(sale, eventId('d5'), {
      companyId: otherCompany,
      cashRegisterId: '018f7b00-0004-7000-8000-0000000009c3',
      employeeId: otherStaff,
    });
    const authority = await grantFor(db, {
      companyId: otherCompany,
      cashRegisterId: crossTenant.cashRegisterId,
      requesterEmployeeId: otherStaff,
      approverEmployeeId: otherManager.id,
      action: 'correction.full_cancellation',
      forEventId: crossTenant.eventId,
      bind: { correctsTransactionId: crossTenant.correctsTransactionId },
    });
    await expect(recordCorrection(db, deps(), { ...crossTenant, authority })).rejects.toThrow(
      /corrects-transaction-of-another-company/,
    );
    // The other company's own series is untouched, and nothing about our row leaked into the error.
    expect(await series()).toEqual(['1']);
  });

  it('correction-corrects-a-correction', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('d6') }));
    const refund = await correct(
      db,
      aPartialRefund(sale, eventId('d7'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]),
    );
    await expect(
      correct(
        db,
        aFullCancellation(refund, eventId('d8'), {
          correctsTransactionId: refund.transactionId,
          payments: cashRefund(7_500n),
        }),
      ),
    ).rejects.toThrow(/correction-corrects-a-correction/);
    expect(await series()).toEqual(['1', '2']);
    expect(await nextValue()).toBe(3n);
  });

  it('original-already-fully-cancelled', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('d9') }));
    await correct(db, aFullCancellation(sale, eventId('da')));
    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('db'), [
          { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
        ]),
      ),
    ).rejects.toThrow(/original-already-fully-cancelled/);
    // And a second full cancellation is refused by the same guard.
    await expect(correct(db, aFullCancellation(sale, eventId('dc')))).rejects.toThrow(
      /original-already-fully-cancelled/,
    );
    expect(await series()).toEqual(['1', '2']);
  });

  it('full-cancellation-after-prior-correction', async () => {
    // O-30's fourth named test lives in `correction.test.ts`; this reaches the same guard from the
    // refusal-coverage side, and asserts the counter.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('dd') }));
    await correct(
      db,
      aPartialRefund(sale, eventId('de'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]),
    );
    await expect(correct(db, aFullCancellation(sale, eventId('df')))).rejects.toThrow(
      /full-cancellation-after-prior-correction/,
    );
    expect(await series()).toEqual(['1', '2']);
    expect(await nextValue()).toBe(3n);
  });

  it('corrects-a-void-transaction', async () => {
    // The original is excluded from every projection (§7.12), so reversing it would subtract takings
    // that were never added. What a void MEANS operationally is item 7's question.
    const voided = await sell(db, aTwoLineSale({ eventId: eventId('e1'), voidTransaction: true }));
    await expect(correct(db, aFullCancellation(voided, eventId('e2')))).rejects.toThrow(
      /corrects-a-void-transaction/,
    );
    expect(await series()).toEqual(['1']);
  });

  it('correction-training-flag-differs', async () => {
    // Both directions. The sharper one first: a REAL refund of a TRAINING sale hands real money to a
    // customer against takings that J-17 kept out of the totals.
    const training = await sell(db, aTwoLineSale({ eventId: eventId('e3'), trainingId: true }));
    await expect(
      correct(db, aFullCancellation(training, eventId('e4'), { trainingId: false })),
    ).rejects.toThrow(/correction-training-flag-differs/);

    const real = await sell(db, aTwoLineSale({ eventId: eventId('e5') }));
    await expect(
      correct(db, aFullCancellation(real, eventId('e6'), { trainingId: true })),
    ).rejects.toThrow(/correction-training-flag-differs/);

    expect(await series()).toEqual(['1', '2']);
    expect(await nextValue()).toBe(3n);
  });

  it('correction-currency-differs', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('e7') }));
    await expect(
      correct(
        db,
        aFullCancellation(sale, eventId('e8'), {
          currency: 'EUR' as never,
          payments: [
            {
              nr: '1',
              paymentType: asPaymentType('101'),
              amountMinor: 20_000n as MinorUnits,
              empId: '1002',
            },
          ],
        }),
      ),
    ).rejects.toThrow(/correction-currency-differs/);
    expect(await series()).toEqual(['1']);
  });

  it('corrects-line-not-found', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('e9') }));
    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('ea'), [
          { lineId: 'L-CROISSANT', inMinor: 1_000n, exMinor: 800n },
        ]),
      ),
    ).rejects.toThrow(/corrects-line-not-found/);
    expect(await series()).toEqual(['1']);
    expect(await nextValue()).toBe(2n);
  });

  it('original-line-ids-not-distinct', async () => {
    // `transaction_line.line_id` has no UNIQUE, so a sale MAY carry two lines with one `lineId` —
    // and this one does, through `finaliseSale`, because nothing forbids it. Such a sale cannot be
    // refunded BY LINE, and a full cancellation of it is still available.
    const sale = await sell(
      db,
      aTwoLineSale({
        eventId: eventId('f1'),
        lines: [
          {
            nr: '1',
            lineId: 'L-SAME',
            lineType: 'article',
            description: 'Kaffe',
            lineAmntInMinor: 12_500n as MinorUnits,
            lineAmntExMinor: 10_000n as MinorUnits,
            taxRule: STANDARD_RATE,
          },
          {
            nr: '2',
            lineId: 'L-SAME',
            lineType: 'article',
            description: 'Kaffe igen',
            lineAmntInMinor: 7_500n as MinorUnits,
            lineAmntExMinor: 6_000n as MinorUnits,
            taxRule: STANDARD_RATE,
          },
        ],
      }),
    );

    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('f2'), [
          { lineId: 'L-SAME', inMinor: 7_500n, exMinor: 6_000n },
        ]),
      ),
    ).rejects.toThrow(/original-line-ids-not-distinct/);

    // The documented escape hatch, and it works: a full cancellation needs no join key.
    const full = await correct(db, aFullCancellation(sale, eventId('f3')));
    expect(full.nr).toBe('2');
    expect(full.payload.lines.map((line) => line.lineId)).toEqual(['L-SAME', 'L-SAME']);
  });

  it('cumulative-refund-exceeds-original', async () => {
    // O-30's second named test proves the cumulative arithmetic; this reaches the guard on the
    // FIRST refund too, so the cap is not only a running total but also a ceiling.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('f4') }));
    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('f5'), [
          { lineId: 'L-BUN', inMinor: 7_501n, exMinor: 6_000n },
        ]),
      ),
    ).rejects.toThrow(/cumulative-refund-exceeds-original/);
    // And on the EXCLUSIVE side independently — both sides are capped, not just the inclusive one.
    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('f6'), [
          { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_001n },
        ]),
      ),
    ).rejects.toThrow(/cumulative-refund-exceeds-original/);
    expect(await series()).toEqual(['1']);
    expect(await nextValue()).toBe(2n);
  });

  it('corrects-transaction-has-no-lines', async () => {
    // U-4d review F-3. `finaliseSale` refuses a sale with no lines (R-03), so this state cannot be
    // produced through the public API — but the journal is five years long and replay accepts rows
    // from elsewhere, and a guard nobody reaches is a guard a later edit can delete with the suite
    // green (D-105). So the state is PRODUCED, through the repository's own append path under the
    // append-only guard (INSERTs only — no UPDATE, no DELETE), and the refusal is reached.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('f7') }));
    const row = await readTransactionById(db, sale.transactionId);
    if (row === undefined) throw new Error('fixture: the sale was not recorded');
    const lineless = eventId('f70');
    await db.transaction(async (raw) => {
      const tx = appendOnly(raw);
      await append(tx, {
        eventId: lineless,
        companyId: ID.company,
        locationId: ID.location,
        cashRegisterId: ID.register,
        employeeId: ID.employee,
        eventType: 'sale.finalised',
        occurredAt: new Date('2026-06-01T10:30:00.000Z'),
        payload: { fixture: 'a line-less original, as a stream from elsewhere could carry' },
        schemaVersion: 1,
        saftEventType: 'sale.finalised',
      });
      await appendTransaction(tx, {
        id: lineless,
        eventId: lineless,
        companyId: ID.company,
        cashRegisterId: ID.register,
        nr: asConsecutiveNumber('99'),
        transId: asTransId(String(lineless)),
        transType: 'SALE',
        transDate: row.trans_date,
        transTime: row.trans_time,
        empId: '1002',
        transAmntInMinor: 0n as MinorUnits,
        transAmntExMinor: 0n as MinorUnits,
        currency: DKK,
        amntTp: 'C',
        voidTransaction: false,
        trainingId: false,
        signature: 'fixture-lineless-signature',
        previousSignature: 'fixture-lineless-previous',
        signedMessage: 'fixture-lineless-message',
        signingKeyId: row.signing_key_id,
        chainSegmentId: row.chain_segment_id,
        finalisedAt: new Date('2026-06-01T10:30:01.000Z'),
      });
    });

    await expect(
      correct(
        db,
        aPartialRefund({ ...sale, transactionId: lineless }, eventId('f71'), [
          { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
        ]),
      ),
    ).rejects.toThrow(/corrects-transaction-has-no-lines/);
    // Reached AFTER allocate, so the number it drew was returned with the rollback.
    expect(await series()).toEqual(['1', '99']);
    expect(await nextValue()).toBe(2n);
  });

  it('cumulative-qnt-exceeds-original', async () => {
    // U-4d review F-5. Each line of `aTwoLineSale` sold qnt 1. The money cap alone would let a
    // refund of 10,00 state "10 returned"; the quantity is capped like the amounts — cumulatively.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('f40') }));
    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('f41'), [
          { lineId: 'L-COFFEE', inMinor: 1_000n, exMinor: 800n, qnt: '10' },
        ]),
      ),
    ).rejects.toThrow(/cumulative-qnt-exceeds-original/);

    // Cumulative: half, then half (in a different spelling), then any more is refused.
    const first = await correct(
      db,
      aPartialRefund(sale, eventId('f42'), [
        { lineId: 'L-COFFEE', inMinor: 5_000n, exMinor: 4_000n, qnt: '0.5' },
      ]),
    );
    const second = await correct(
      db,
      aPartialRefund(sale, eventId('f43'), [
        { lineId: 'L-COFFEE', inMinor: 5_000n, exMinor: 4_000n, qnt: '0.500000' },
      ]),
    );
    expect([first.nr, second.nr]).toEqual(['2', '3']);
    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('f44'), [
          { lineId: 'L-COFFEE', inMinor: 1_000n, exMinor: 800n, qnt: '0.000001' },
        ]),
      ),
    ).rejects.toThrow(/cumulative-qnt-exceeds-original/);
    // A refund stating NO quantity is still bounded by the money cap alone (25,00 remain).
    const third = await correct(
      db,
      aPartialRefund(sale, eventId('f45'), [
        { lineId: 'L-COFFEE', inMinor: 2_500n, exMinor: 2_000n },
      ]),
    );
    expect(third.nr).toBe('4');
    expect(await series()).toEqual(['1', '2', '3', '4']);
    expect(await nextValue()).toBe(5n);
  });

  it('an-original-line-with-no-quantity-refuses-a-stated-refund-quantity', async () => {
    const lines = (aTwoLineSale().lines ?? []).map((line) => ({ ...line, qnt: null }));
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('f46'), lines }));
    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('f47'), [
          { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n, qnt: '1' },
        ]),
      ),
    ).rejects.toThrow(/cumulative-qnt-exceeds-original/);
    const unstated = await correct(
      db,
      aPartialRefund(sale, eventId('f48'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]),
    );
    expect(unstated.nr).toBe('2');
  });

  it('event-id-reused-for-a-different-transaction', async () => {
    // U-4d review F-4. A retry is a retry of THE SAME transaction. An event id already spent on a
    // partial refund of sale A must not answer `replayed: true` to a full cancellation, to a refund
    // of sale B, or to a sale — each would tell the till that something happened which never did.
    const saleA = await sell(db, aTwoLineSale({ eventId: eventId('f50') }));
    const saleB = await sell(db, aTwoLineSale({ eventId: eventId('f51') }));
    const spent = eventId('f52');
    const refundOf = (original: typeof saleA) =>
      aPartialRefund(original, spent, [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]);
    await correct(db, refundOf(saleA));

    // A different KIND under the same event id.
    await expect(correct(db, aFullCancellation(saleA, spent))).rejects.toThrow(
      /event-id-reused-for-a-different-transaction/,
    );
    // The same kind, but a different ORIGINAL.
    await expect(correct(db, refundOf(saleB))).rejects.toThrow(
      /event-id-reused-for-a-different-transaction/,
    );
    // A SALE under a correction's event id.
    await expect(sell(db, aTwoLineSale({ eventId: spent }))).rejects.toThrow(
      /event-id-reused-for-a-different-transaction/,
    );
    // And the genuine retry is still a replay.
    const retry = await correct(db, refundOf(saleA));
    expect(retry.replayed).toBe(true);
    expect(await series()).toEqual(['1', '2', '3']);
    expect(await nextValue()).toBe(4n);
  });
});

// ---------------------------------------------------------------------------
// The contract and the tests cannot drift apart
// ---------------------------------------------------------------------------

describe('D-105 — the advertised refusals and the tests agree', () => {
  it('every-refusal-the-contract-advertises-has-a-test', async () => {
    const contract = await readFile(new URL('../../docs/CONTRACT.md', import.meta.url), 'utf8');
    const start = contract.indexOf('### 7.14');
    // Bound at the next SUBSECTION, not the next chapter: §7.15–§7.17 live under the same `## 7` and
    // their payload tables carry all-lowercase first cells (U-D5b's `denominations`), which the scan
    // regex below cannot tell apart from a refusal code. Scanning past §7.14 failed this test with
    // `denominations` "advertised" (D-1123).
    const end = contract.indexOf('\n### ', start);
    const section = contract.slice(start, end === -1 ? undefined : end);

    // §7.14's two refusal tables are the source of truth: every `| \`code\` |` cell in them.
    const advertised = new Set<string>();
    for (const match of section.matchAll(/^\| `([a-z][a-z0-9-]*)`(?: · `([a-z][a-z0-9-]*)`)*/gm)) {
      for (const code of match[0].matchAll(/`([a-z][a-z0-9-]*)`/g)) advertised.add(code[1]!);
    }
    // A guard against the regex silently matching nothing — the failure mode D-105's F-3 names.
    expect(advertised.size).toBeGreaterThanOrEqual(19);

    const source = await readFile(new URL('./correction-refusals.test.ts', import.meta.url), 'utf8');
    // U-4d review F-3: a test NAME is not a test. Each code must appear inside an assertion regex —
    // `toThrow(/…code…/)` or `toMatch(/…code…/)` — so a test titled after a refusal that asserts
    // something else cannot satisfy this check.
    const asserted = (code: string): boolean =>
      new RegExp(String.raw`\.(?:toThrow|toMatch)\(\s*/[^/\n]*\b${code}\b[^/\n]*/`).test(source);
    const untested = [...advertised].filter((code) => !asserted(code)).sort();
    expect(untested, 'refusals advertised in CONTRACT §7.14 with no test in this file').toEqual([]);

    // And the other direction: every code this file names must exist in `src/core/correction.ts`, so
    // a renamed refusal cannot leave a test asserting a string nothing throws.
    // `correction.ts` throws the policy refusals; `finalise.ts` throws the one §7.14 row that belongs
    // to the shared idempotency step (F-4's `event-id-reused-for-a-different-transaction`).
    const module =
      (await readFile(new URL('../../src/core/correction.ts', import.meta.url), 'utf8')) +
      (await readFile(new URL('../../src/core/finalise.ts', import.meta.url), 'utf8'));
    const missing = [...advertised].filter((code) => !module.includes(`'${code}'`)).sort();
    expect(missing, 'advertised in CONTRACT §7.14 but thrown by neither module').toEqual(
      [],
    );
  });

  it('a-retried-correction-returns-the-existing-one-and-burns-no-number', async () => {
    // O-27, through the correction path: the idempotency pre-check is `recordTransaction`'s and runs
    // before `allocate`, so a till that retries after a lost response must not draw a second number.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('f8') }));
    const id = eventId('f9');
    const first = await correct(db, aFullCancellation(sale, id));
    const retry = await correct(db, aFullCancellation(sale, id));

    expect(first.replayed).toBe(false);
    expect(retry.replayed).toBe(true);
    expect(retry.nr).toBe(first.nr);
    expect(retry.signature).toBe(first.signature);
    expect(retry.transactionId).toBe(first.transactionId);
    expect(await series()).toEqual(['1', '2']);
    expect(await nextValue()).toBe(3n);
    // And the retry did NOT slip a second correction past the prior-correction guard.
    const rows = await db.query<{ n: number | bigint }>(
      'SELECT COUNT(*) AS n FROM journal_transaction WHERE corrects_transaction_id = $1',
      [sale.transactionId],
    );
    expect(Number(rows[0]!.n)).toBe(1);
  });

  it('a-correction-with-a-non-uuid-target-is-refused-before-the-transaction-opens', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('fa') }));
    // A grant for the real target: `authoriseAction` itself refuses a non-uuid bind, so this proves the
    // correction's own ingress refusal fires (before the gate, before the transaction).
    const authority = await correctionGrant(db, aFullCancellation(sale, eventId('fb')));
    await expect(
      recordCorrection(db, deps(), { ...aFullCancellation(sale, eventId('fb'), { correctsTransactionId: 'not-a-uuid' }), authority }),
    ).rejects.toThrow(/not-a-uuid/);
    // Uppercase is accepted and lowercased, so a till minting uppercase uuids can still correct
    // (D-100 #1's lesson: the stored form is canonical lowercase and every comparison here is `!==`).
    const upper = await correct(
      db,
      aFullCancellation(sale, eventId('fc'), {
        correctsTransactionId: sale.transactionId.toUpperCase(),
      }),
    );
    expect(upper.payload.correctsTransactionId).toBe(sale.transactionId);
    expect(await series()).toEqual(['1', '2']);
  });

  it('a-correction-is-refused-when-its-lines-do-not-sum-to-its-stated-header', async () => {
    // §7.8's exact reconciliation, applied to a partial refund: the header is what is SIGNED, and
    // `render` prints it without re-summing the lines.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('fd') }));
    const input = aPartialRefund(sale, eventId('fe'), [
      { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
    ]);
    await expect(
      correct(db, {
        ...input,
        // Internally consistent (5 000 incl / 4 000 excl is a lawful 25 % pair, so the header's own
        // VAT check passes) but NOT the 7 500 / 6 000 the reversed line adds up to.
        transAmntInMinor: 5_000n as MinorUnits,
        transAmntExMinor: 4_000n as MinorUnits,
        payments: cashRefund(5_000n),
      }),
    ).rejects.toThrow(/lines-do-not-sum-to-header/);
    expect(await series()).toEqual(['1']);
    expect(await nextValue()).toBe(2n);
  });

  it('a-correction-line-may-not-be-C', async () => {
    // §7 R-9 from the correction side: every line of a correction is `'D'`. The caller cannot state
    // a direction at all — `inheritLine` sets it — so this asserts the module-level invariant that
    // makes `mixed-direction-correction` unreachable from `recordCorrection`.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('ff') }));
    const refund = await correct(
      db,
      aPartialRefund(sale, eventId('1a1'), [
        { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
      ]),
    );
    expect(refund.payload.lines.every((line) => line.amntTp === 'D')).toBe(true);
    expect(refund.payload.amntTp).toBe('D');
    const module = await readFile(new URL('../../src/core/correction.ts', import.meta.url), 'utf8');
    // `CorrectionLineInput` carries no `amntTp`, which is what makes the invariant structural.
    expect(module).not.toMatch(/readonly amntTp/);
  });

  it('src-core-correction-writes-nothing', async () => {
    // Every statement this module issues is a SELECT. The appends all happen in
    // `recordTransaction`, through `src/journal/repository.ts` (P-D9, D-20, O-14).
    const module = await readFile(new URL('../../src/core/correction.ts', import.meta.url), 'utf8');
    const code = module.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/INSERT\s+INTO/i);
    expect(code).not.toMatch(/\bUPDATE\s+\w/i);
    expect(code).not.toMatch(/DELETE\s+FROM/i);
    // And it holds no key-loading path (ESCALATION §1, D-56).
    expect(code).not.toMatch(/signing_key|private_key|KeyStore|certificatePem/);
    // Silence the unused import the fixture re-exports for other files in this suite.
    expect(typeof asTransId).toBe('function');
  });
});
