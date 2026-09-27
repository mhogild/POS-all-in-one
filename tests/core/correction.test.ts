/**
 * **U-4d · AC-13 and O-30.** A correction is a further recorded transaction, and the original stays.
 *
 * `U4-BRIEF.md` §3 **O-30** (all five named tests), §4's AC-13 row, and **O-17**.
 *
 * Every transaction in this file is written through the public API — `finaliseSale` and
 * `recordCorrection`. Nothing here assembles a row or a `'D'` line by hand (**D-106**).
 */
import { readFile } from 'node:fs/promises';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { MinorUnits } from '../../src/contract/types';
import { walkChain } from '../../src/signing/chain';
import { readTransactionLines, readTransactionById } from '../../src/journal/repository';
import { verifyStoredReceipt } from '../../src/receipt/store';
import { deriveCtLineVat } from '../../src/core/tax';
import type { DbDriver } from '../../src/db/port';

import {
  aFullCancellation,
  aPartialRefund,
  aTwoLineSale,
  cashRefund,
  closeAll,
  correct,
  eventId,
  ID,
  migratedDb,
  REDUCED_RATE,
  sell,
  STANDARD_RATE,
} from './correction-fixture';

let db: DbDriver;

beforeEach(async () => {
  db = await migratedDb();
});

afterAll(async () => {
  await closeAll();
});

describe('AC-13 — a correction is a further recorded transaction', () => {
  it('correction-is-signed-chained-numbered-and-original-untouched', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a1') }));

    // The original, byte for byte, BEFORE the correction exists (C-01…C-03).
    const before = await readTransactionById(db, sale.transactionId);
    expect(before).toBeDefined();

    const correction = await correct(db, aFullCancellation(sale, eventId('b1')));

    // -- It is NUMBERED: the next number in the same per-CVR series (§7.6). -------------------
    expect(sale.nr).toBe('1');
    expect(correction.nr).toBe('2');

    // -- It is SIGNED, with a real signature verified against the key the row names (O-22). ---
    expect(correction.signature).not.toBe(sale.signature);
    expect(correction.signedMessage).toContain(';FULL_CANCELLATION;');
    expect(correction.signingKeyId).toBe(sale.signingKeyId);

    // -- It is CHAINED: its predecessor is the original's signature, in the same segment. -----
    expect(correction.previousSignature).toBe(sale.signature);
    expect(correction.chainSegmentId).toBe(sale.chainSegmentId);
    const walk = await walkChain(db, ID.company, ID.register);
    expect(walk.intact).toBe(true);
    expect(walk.transactionCount).toBe(2);

    // -- THE ORIGINAL STAYS, unchanged in every column (C-01…C-03, AC-1). --------------------
    const after = await readTransactionById(db, sale.transactionId);
    expect(after).toEqual(before);
    expect(after?.corrects_transaction_id).toBeNull();
    expect(after?.correction_kind).toBeNull();
    // Its receipt is still the document that was issued.
    expect((await verifyStoredReceipt(db, sale.transactionId)).status).toBe('intact');
    expect((await verifyStoredReceipt(db, correction.transactionId)).status).toBe('intact');

    // -- And the correction points at it (C-05, a product decision). -------------------------
    const row = await readTransactionById(db, correction.transactionId);
    expect(row?.corrects_transaction_id).toBe(sale.transactionId);
    expect(row?.correction_kind).toBe('full_cancellation');
    expect(row?.amnt_tp).toBe('D');
  });

  it('correction-carries-transType-amntTp-voidTransaction-lineType', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a2') }));
    const full = await correct(db, aFullCancellation(sale, eventId('b2')));

    const row = await readTransactionById(db, full.transactionId);
    // `transType` — field 4 of the eleven, SIGNED FOREVER (§7.9, D-98 #1).
    expect(row?.trans_type).toBe('FULL_CANCELLATION');
    // `amntTp` — `'D'`, and deliberately NOT one of the eleven (§6.3).
    expect(row?.amnt_tp).toBe('D');
    expect(full.signedMessage.split(';')).toHaveLength(11);
    expect(full.signedMessage).not.toContain(';D;');
    // `voidTransaction` — a mandatory Flag, stated by the caller and carried (§7 R-11).
    expect(row?.void_transaction).toBe(false);
    // `lineType` — inherited from the original line, never invented here.
    const lines = await readTransactionLines(db, full.transactionId);
    expect(lines.map((line) => line.line_type)).toEqual(['article', 'article']);
    expect(lines.map((line) => line.amnt_tp)).toEqual(['D', 'D']);
    // `saft_predefined_basic_id` stays NULL: `transType` POINTS at a `basics` row (O-20, D-74).
    expect(row?.saft_predefined_basic_id).toBeNull();

    // And a partial refund carries the other `transType`.
    const partial = await correct(
      db,
      aPartialRefund(sale, eventId('b3'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }], {
        correctsTransactionId: (await sell(db, aTwoLineSale({ eventId: eventId('a3') })))
          .transactionId,
      }),
    );
    const partialRow = await readTransactionById(db, partial.transactionId);
    expect(partialRow?.trans_type).toBe('PARTIAL_REFUND');
    expect(partialRow?.correction_kind).toBe('partial_refund');
  });

  it('full-cancellation-distinguishable-from-partial-refund', async () => {
    const one = await sell(db, aTwoLineSale({ eventId: eventId('a4') }));
    const two = await sell(db, aTwoLineSale({ eventId: eventId('a5') }));

    const full = await correct(db, aFullCancellation(one, eventId('b4')));
    const partial = await correct(db, aPartialRefund(two, eventId('b5'), [
      { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
    ]));

    // C-04, three ways, and every one of them is on the record rather than inferred:
    // 1. `correction_kind`
    const fullRow = await readTransactionById(db, full.transactionId);
    const partialRow = await readTransactionById(db, partial.transactionId);
    expect(fullRow?.correction_kind).toBe('full_cancellation');
    expect(partialRow?.correction_kind).toBe('partial_refund');
    // 2. `trans_type` — and this one is inside the signature.
    expect(fullRow?.trans_type).toBe('FULL_CANCELLATION');
    expect(partialRow?.trans_type).toBe('PARTIAL_REFUND');
    expect(full.signedMessage).toContain(';FULL_CANCELLATION;');
    expect(partial.signedMessage).toContain(';PARTIAL_REFUND;');
    // 3. A different rendered banner, and the reference to the original's `nr` (J-24).
    const fullText = new TextDecoder().decode(full.receipt?.bytes);
    const partialText = new TextDecoder().decode(partial.receipt?.bytes);
    expect(fullText).toContain('FULD ANNULLERING');
    expect(fullText).not.toContain('DELVIS RETURNERING');
    expect(partialText).toContain('DELVIS RETURNERING');
    expect(partialText).not.toContain('FULD ANNULLERING');

    // And the amounts differ: the whole sale versus one line of it.
    expect(fullRow?.trans_amnt_in_minor).toBe(20_000n);
    expect(partialRow?.trans_amnt_in_minor).toBe(7_500n);
  });

  it('correction-renders-retur-and-references-original-nr', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a6') }));
    const full = await correct(db, aFullCancellation(sale, eventId('b6')));

    const text = new TextDecoder().decode(full.receipt?.bytes);
    // J-24: the direction is stated in words, not only by a sign.
    expect(text).toContain('RETUR');
    // The reference to the original, by the number a human can read off the original receipt.
    expect(sale.nr).toBe('1');
    expect(text).toContain(`Retter bon-nr. ${sale.nr}`);
    expect(full.payload.correctsTransactionNr).toBe(sale.nr);
    // Each reversed line carries the leading minus and the word.
    expect(text).toMatch(/-125,00 RETUR/);
    expect(text).toMatch(/-75,00 RETUR/);
    // The digest on the row is the digest of these bytes (§7.2, D-76).
    const row = await readTransactionById(db, full.transactionId);
    expect(row?.receipt_digest).toBe(full.receipt?.digest);
    expect(row?.receipt_renderer_version).toBe(full.receipt?.rendererVersion);
  });
});

describe('O-30 — the rule as applied, and the cap', () => {
  it('refund-after-rate-change-uses-original-rule', async () => {
    // Sold at 25 %.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a7') }));
    const soldRule = (await readTransactionLines(db, sale.transactionId))[0]?.tax_rule;
    expect(soldRule).toMatchObject({ rateBasisPoints: '2500', label: 'Moms 25%' });

    // The café's configuration changes: new sales are rung at 12,5 %. Same café, same register.
    const laterSale = await sell(
      db,
      aTwoLineSale({
        eventId: eventId('a8'),
        lines: [
          {
            nr: '1',
            lineId: 'L-COFFEE',
            lineType: 'article',
            description: 'Kaffe, stor',
            lineAmntInMinor: 11_250n,
            lineAmntExMinor: 10_000n,
            qnt: '1.000000',
            artId: 'COFFEE',
            taxRule: REDUCED_RATE,
          },
        ],
        transAmntInMinor: 11_250n,
        transAmntExMinor: 10_000n,
        payments: [
          {
            nr: '1',
            paymentType: (await import('../../src/contract/types')).asPaymentType('201'),
            amountMinor: 11_250n,
            empId: '1002',
            label: 'Dankort',
          },
        ],
      }),
    );
    expect(
      (await readTransactionLines(db, laterSale.transactionId))[0]?.tax_rule,
    ).toMatchObject({ rateBasisPoints: '1250' });

    // Now refund the OLD sale's coffee. The rate that was charged is what is given back.
    const refund = await correct(
      db,
      aPartialRefund(sale, eventId('b7'), [
        { lineId: 'L-COFFEE', inMinor: 12_500n, exMinor: 10_000n, qnt: '1.000000' },
      ]),
    );

    const refundLine = (await readTransactionLines(db, refund.transactionId))[0];
    // *** THE RULE IS THE ORIGINAL'S, VERBATIM — not today's, and not a rebuilt equivalent. ***
    expect(refundLine?.tax_rule).toEqual(soldRule);
    expect(refundLine?.tax_rule).toMatchObject({ rateBasisPoints: '2500', label: 'Moms 25%' });
    // And the VAT that derives from the refund line is last month's 25 %, so a SAF-T export nets to
    // zero against the sale rather than leaving 12,50 kr of VAT unaccounted for.
    expect(
      deriveCtLineVat({
        lineAmntInMinor: refundLine!.line_amnt_in_minor as MinorUnits,
        lineAmntExMinor: refundLine!.line_amnt_ex_minor as MinorUnits,
        amntTp: 'D',
        taxRule: refundLine!.tax_rule,
      }),
    ).toMatchObject({ vatAmnt: '25.00', vatBasAmnt: '100.00', vatPerc: '25.00' });
    // The description, artId and lineType came off the original too.
    expect(refundLine?.description).toBe('Kaffe, stor');
    expect(refundLine?.art_id).toBe('COFFEE');
    expect(refundLine?.line_id).toBe('L-COFFEE');
  });

  it('cumulative-refunds-cannot-exceed-original', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a9') }));

    // 125,00 incl / 100,00 ex on line 1. Refund it in three lawful slices of 50,00 / 40,00.
    const first = await correct(
      db,
      aPartialRefund(sale, eventId('ba'), [
        { lineId: 'L-COFFEE', inMinor: 5_000n, exMinor: 4_000n },
      ]),
    );
    expect(first.nr).toBe('2');
    await correct(
      db,
      aPartialRefund(sale, eventId('bb'), [
        { lineId: 'L-COFFEE', inMinor: 5_000n, exMinor: 4_000n },
      ]),
    );
    // 100,00 of 125,00 now reversed. 25,00 remains, and exactly 25,00 is accepted.
    const third = await correct(
      db,
      aPartialRefund(sale, eventId('bc'), [
        { lineId: 'L-COFFEE', inMinor: 2_500n, exMinor: 2_000n },
      ]),
    );
    expect(third.nr).toBe('4');

    // *** THE FOURTH IS REFUSED — cumulatively, not individually: 1 øre is a lawful amount and an
    //     unlawful one, and only the running total can tell. ***
    await expect(
      correct(
        db,
        aPartialRefund(sale, eventId('bd'), [{ lineId: 'L-COFFEE', inMinor: 1n, exMinor: 1n }]),
      ),
    ).rejects.toThrow(/cumulative-refund-exceeds-original/);

    // The other line was never touched, so it is still fully refundable.
    const bun = await correct(
      db,
      aPartialRefund(sale, eventId('be'), [
        { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
      ]),
    );
    expect(bun.nr).toBe('5');

    // And the refused fourth burnt NO number: the next correction is 5, not 6 (P-D6).
    const rows = await db.query<{ nr: string }>(
      'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY char_length(nr), nr',
      [ID.company],
    );
    expect(rows.map((row) => row.nr)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('full-cancellation-after-partial-refund-refused', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('c1') }));
    await correct(
      db,
      aPartialRefund(sale, eventId('c2'), [
        { lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n },
      ]),
    );

    await expect(correct(db, aFullCancellation(sale, eventId('c3')))).rejects.toThrow(
      /full-cancellation-after-prior-correction/,
    );

    // Refunding the REMAINDER as a partial refund is the supported route, and it is accepted.
    const remainder = await correct(
      db,
      aPartialRefund(sale, eventId('c4'), [
        { lineId: 'L-COFFEE', inMinor: 12_500n, exMinor: 10_000n },
      ]),
    );
    expect(remainder.nr).toBe('3');
    // The refused full cancellation consumed no number.
    const rows = await db.query<{ nr: string }>(
      'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY char_length(nr), nr',
      [ID.company],
    );
    expect(rows.map((row) => row.nr)).toEqual(['1', '2', '3']);
  });

  it('refund-tenders-are-free-but-the-total-is-not', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('c5') }));
    // The sale was a card payment; the refund is cash, and split across two tenders (§7 R-11).
    const refund = await correct(
      db,
      aFullCancellation(sale, eventId('c6'), {
        payments: [
          { nr: '1', paymentType: cashRefund(1n)[0]!.paymentType, amountMinor: 15_000n, empId: '1002' },
          { nr: '2', paymentType: cashRefund(1n)[0]!.paymentType, amountMinor: 5_000n, empId: '1002' },
        ],
      }),
    );
    expect(refund.payload.payments).toHaveLength(2);

    // What is NOT free is the total: Σ tenders must still equal the header exactly (§7 R-8). A
    // FRESH sale, because the one above is now fully cancelled and would be refused for that first.
    const other = await sell(db, aTwoLineSale({ eventId: eventId('c8') }));
    await expect(
      correct(
        db,
        aFullCancellation(other, eventId('c9'), { payments: cashRefund(19_999n) }),
      ),
    ).rejects.toThrow(/Σ tenders must equal the header amount exactly/);
  });
});

describe('O-17 — C-05 is documented as a product decision', () => {
  /**
   * ⚠️ The forbidden patterns are written to catch an ASSERTION that the reference is required, and
   * not the PROHIBITION on making one. `docs/CONTRACT.md` §7.3's own sentence — "may never be
   * described as a compliance requirement" — must stay legal, so the patterns match "is a compliance
   * requirement" and "required by SAF-T", never the bare words.
   */
  const FORBIDDEN = [
    /\b(?:is|are|was|were)\s+a\s+compliance\s+requirement/i,
    /required\s+by\s+SAF-T/i,
    /SAF-T\s+requires\s+(?!it\s+at\s+no\b)/i,
    /(?:its\s+)?absence\s+is\s+a\s+gap/i,
    /compliance\s+requirement\s+(?:for|to)\s+(?:carry|record|reference)/i,
  ];

  it('correction-module-states-c05-as-product-decision', async () => {
    const source = await readFile(new URL('../../src/core/correction.ts', import.meta.url), 'utf8');
    expect(source).toContain('product decision');
    // In SPEC §2's words, and the module says so rather than paraphrasing.
    expect(source).toContain('In the words of SPEC §2: this is a product decision');
    for (const pattern of FORBIDDEN) {
      expect(source, `src/core/correction.ts matches ${String(pattern)}`).not.toMatch(pattern);
    }
  });

  it('contract-correction-section-states-c05-as-product-decision', async () => {
    const contract = await readFile(new URL('../../docs/CONTRACT.md', import.meta.url), 'utf8');
    const start = contract.indexOf('### 7.14');
    expect(start, 'CONTRACT.md has no §7.14 (corrections)').toBeGreaterThan(0);
    const end = contract.indexOf('\n## ', start);
    const section = contract.slice(start, end === -1 ? undefined : end);
    expect(section).toContain('product decision');
    for (const pattern of FORBIDDEN) {
      expect(section, `CONTRACT §7.14 matches ${String(pattern)}`).not.toMatch(pattern);
    }
  });
});
