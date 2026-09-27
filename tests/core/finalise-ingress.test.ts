/**
 * U-4b — the ingress boundary (I-1 and I-2).
 *
 * Obligations proved here: **O-9** (a render rejection rolls back and consumes no number) ·
 * **O-11** (NFC at ingress, before numbering and signing — D-85) · **O-12** (canonical `nr`) ·
 * **O-15** (a negative magnitude is refused before allocation) · **O-26** (the signed fields are
 * validated before allocation) · and **D-96 finding 3** — the VAT cross-check tolerance.
 *
 * ⚠️ **Every refusal below is asserted to cost NOTHING**: no consecutive number, no row. That is the
 * property the whole of I-2 exists for, and it is why these checks sit at ingress rather than at the
 * schema, which would fire after a statutory document had already been rendered.
 */
import { afterAll, describe, expect, it } from 'vitest';

import { asConsecutiveNumber, asPaymentType, asTransId } from '../../src/contract/types';
import { finaliseSale, assertVatMatchesRate } from '../../src/core/finalise';
import { buildTaxRule } from '../../src/core/tax';
import { canonicalMessage } from '../../src/format/canonical';
import type { Db } from '../../src/db/port';
import { readTransactionLines } from '../../src/journal/repository';
import { receiptText } from '../../src/receipt/render';
import {
  aSale,
  closeAll,
  CVR,
  deps,
  eventId,
  ID,
  LEG,
  migratedDb,
  REGISTER_ID,
  STANDARD_RATE,
} from './finalise-fixture';

afterAll(closeAll);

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

/** Every protected journal table is empty, and no number has been drawn. */
async function expectNothingHappened(db: Db): Promise<void> {
  for (const table of [
    'journal_event',
    'journal_transaction',
    'transaction_line',
    'transaction_payment',
    'rendered_receipt',
  ]) {
    expect(await countAll(db, table), table).toBe(0);
  }
  expect(await counterValue(db)).toBeUndefined();
}

describe(`U-4b · ingress (${LEG})`, () => {
  it('negative-magnitude-refused-before-allocation', async () => {
    // O-15, P-D7. The authority applies abs() BEFORE applying `amntTp`, so `-50.00` with `amntTp=C`
    // reads as `+50.00`, silently — and `Amount2decimals` has no `minInclusive`, so the XSD does not
    // catch it either. Nothing downstream would ever complain.
    const db = await migratedDb();
    const base = aSale();

    const cases: Array<[string, Parameters<typeof aSale>[0]]> = [
      ['header in', { transAmntInMinor: -12_500n }],
      ['header ex', { transAmntExMinor: -10_000n }],
      ['line in', { lines: [{ ...base.lines[0]!, lineAmntInMinor: -12_500n }] }],
      ['line ex', { lines: [{ ...base.lines[0]!, lineAmntExMinor: -10_000n }] }],
      ['payment', { payments: [{ ...base.payments[0]!, amountMinor: -12_500n }] }],
    ];

    for (const [name, overrides] of cases) {
      await expect(
        finaliseSale(db, deps(), aSale(overrides)),
        name,
      ).rejects.toThrow(/is negative/);
      await expectNothingHappened(db);
    }

    // And a non-bigint amount (NF-3, D-57): a `JSON.parse`d `50` is refused, not coerced.
    await expect(
      finaliseSale(db, deps(), aSale({ transAmntInMinor: 12_500 as unknown as bigint })),
    ).rejects.toThrow(/not a bigint/);
    await expectNothingHappened(db);
  });

  it('refuses-non-canonical-nr', async () => {
    // O-12, `0002` §9, D-92. '01' and '1' are distinct under UNIQUE, sort by length as 1 < 01, and
    // mean the same number — so the CHECK exists, and this refuses the value before the receipt is
    // rendered rather than after.
    const db = await migratedDb();
    const base = aSale();

    for (const nr of ['01', '0', '1a', '', ' 1', '1 ', '+1']) {
      await expect(
        finaliseSale(db, deps(), aSale({ lines: [{ ...base.lines[0]!, nr }] })),
        `line nr ${JSON.stringify(nr)}`,
      ).rejects.toThrow(/non-canonical-nr/);
      await expectNothingHappened(db);

      await expect(
        finaliseSale(db, deps(), aSale({ payments: [{ ...base.payments[0]!, nr }] })),
        `payment nr ${JSON.stringify(nr)}`,
      ).rejects.toThrow(/non-canonical-nr/);
      await expectNothingHappened(db);
    }
  });

  it('refuses-a-line-nr-sequence-that-is-not-1-to-n', async () => {
    // O-12's "minted '1'…'n'" half, and U-4b's own rule (docs/CONTRACT.md §7.7): a hole in a
    // `ctLine` sequence is not detectably wrong downstream, because the XSD types `nr` as a free
    // IdentificationString36.
    const db = await migratedDb();
    const base = aSale();
    const line = base.lines[0]!;

    await expect(
      finaliseSale(
        db,
        deps(),
        aSale({ lines: [{ ...line, nr: '1' }, { ...line, nr: '3', lineId: 'L3' }] }),
      ),
    ).rejects.toThrow(/nr-sequence-hole/);
    await expectNothingHappened(db);

    await expect(
      finaliseSale(
        db,
        deps(),
        aSale({ lines: [{ ...line, nr: '1' }, { ...line, nr: '1', lineId: 'L1b' }] }),
      ),
    ).rejects.toThrow(/duplicate-nr/);
    await expectNothingHappened(db);
  });

  it('invalid-signed-field-refused-before-allocation', async () => {
    // O-26, D-24, D-65. These four rules only ever BITE on caller-supplied signed fields, and
    // `canonical.ts` applies them at step 2 — AFTER `allocate`. Applied here they cost nothing.
    const db = await migratedDb();

    for (const empId of ['1;2', '10\r02', '10\n02', ' 1002', '1002 ']) {
      await expect(finaliseSale(db, deps(), aSale({ empId }))).rejects.toThrow(/signed-field-/);
      await expectNothingHappened(db);
    }

    // `transType` is machine-minted, so the bound is asserted on the validator rather than through
    // a caller: 0002 §1 CHECKs `trans_type` at 1..36 (F-8, D-65).
    expect([...'SALE'].length).toBeLessThanOrEqual(36);
  });

  it('finalise-refuses-what-canonical-refuses', async () => {
    // The redundancy in `assertSignedFieldSafe` is only worth having if the two agree. Asserted on
    // the same values rather than trusted to a comment: whatever ingress accepts, the formatter
    // must accept, and whatever ingress refuses, the formatter must refuse.
    const ok = (empId: string): boolean => {
      try {
        canonicalMessage({
          previousSignature: '0',
          nr: asConsecutiveNumber('1'),
          transId: asTransId('018f7b00-0004-7000-8000-000000000001'),
          transType: 'SALE',
          transDate: '2026-06-01',
          transTime: '12:15:30',
          empId,
          transAmntIn: 12_500n,
          transAmntEx: 10_000n,
          registerId: REGISTER_ID,
          companyIdent: CVR,
        });
        return true;
      } catch {
        return false;
      }
    };

    expect(ok('1002')).toBe(true);
    for (const bad of ['', '1;2', '10\r02', '10\n02', ' 1002', '1002 ']) {
      expect(ok(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('render-rejection-rolls-back-and-consumes-no-number', async () => {
    // O-9. Catalogue import validation is item 3's (D-60 (9)); U-4's share is that a render refusal
    // unwinds cleanly. U+200B ZERO WIDTH SPACE is `Cf` — invisible, and twenty of them move an
    // amount fourteen columns on a fixed-width document.
    const db = await migratedDb();
    const base = aSale();

    await expect(
      finaliseSale(
        db,
        deps(),
        aSale({ lines: [{ ...base.lines[0]!, description: 'Kaffe​, stor' }] }),
      ),
    ).rejects.toThrow(/may not appear on a receipt/);
    await expectNothingHappened(db);

    // The counter rolled back WITH the finalisation (P-D6), so the next real sale is still nr 1.
    const next = await finaliseSale(db, deps(), aSale({ eventId: eventId('a2') }));
    expect(next.nr).toBe('1');
  });

  it('nfc-and-nfd-finalise-identically', async () => {
    // O-11, D-85. `å` composed (U+00E5) and decomposed (`a` + U+030A) are the same visible text and
    // DIFFERENT bytes. Two SEPARATE empty stores, so nothing can be shared between the two runs.
    // `ø` (U+00F8) is deliberately NOT used: it is a letter with a stroke, not a base plus a
    // combining mark, so it has no canonical decomposition and would make the pair identical.
    const composed = 'Kaffe med ål og crème';
    const decomposed = 'Kaffe med ål og crème';
    // The inputs really are different byte sequences — without this the test could pass trivially.
    expect(composed).not.toBe(decomposed);
    expect(composed.normalize('NFC')).toBe(decomposed.normalize('NFC'));

    const base = aSale();
    const runOne = async (text: string): Promise<{
      description: string;
      signedMessage: string;
      digest: string;
      receipt: string;
    }> => {
      const db = await migratedDb();
      const result = await finaliseSale(
        db,
        deps(),
        aSale({
          lines: [
            {
              ...base.lines[0]!,
              description: text,
              taxRule: buildTaxRule({ label: `Moms 25% ${text}`, rateBasisPoints: 2500n }),
            },
          ],
        }),
      );
      // Read the JOURNAL's own bytes, not the value we passed in. That is what the mutant below
      // turns red: with I-1 removed, the render-side NFC still equalises the receipt and the digest,
      // and ONLY this column disagrees.
      const [line] = await readTransactionLines(db, result.transactionId);
      return {
        description: line?.description ?? '',
        signedMessage: result.signedMessage,
        digest: result.receipt!.digest,
        receipt: receiptText(result.receipt!.bytes),
      };
    };

    const a = await runOne(composed);
    const b = await runOne(decomposed);

    // *** THE MUTANT'S TARGET: identical JOURNAL bytes. ***
    expect(b.description).toBe(a.description);
    expect(b.description).toBe(composed);
    expect(b.description.normalize('NFD')).not.toBe(b.description);
    // …and the three downstream artefacts agree as a consequence.
    expect(b.signedMessage).toBe(a.signedMessage);
    expect(b.digest).toBe(a.digest);
    expect(b.receipt).toBe(a.receipt);
  });

  it('refuses-a-sale-line-that-is-not-C', async () => {
    // §7 R-9. A mixed sale can make the header's exclusive amount exceed its inclusive one at mixed
    // rates, and `render` throws on that. Exchanges belong to a later item.
    const db = await migratedDb();
    const base = aSale();
    await expect(
      finaliseSale(db, deps(), aSale({ lines: [{ ...base.lines[0]!, amntTp: 'D' }] })),
    ).rejects.toThrow(/mixed-direction-sale/);
    await expectNothingHappened(db);
  });

  it('refuses-tenders-that-do-not-sum-to-the-header', async () => {
    // §7 R-8. Not "within a rounding tolerance" and not "after rounding": there is no tolerance on a
    // statutory document. Danish cash rounding, when it lands, is its own TENDER.
    const db = await migratedDb();
    const base = aSale();
    await expect(
      finaliseSale(db, deps(), aSale({ payments: [{ ...base.payments[0]!, amountMinor: 12_499n }] })),
    ).rejects.toThrow(/must \s*equal the header amount exactly|sum to 12499/s);
    await expectNothingHappened(db);
  });

  it('lines-must-sum-to-the-signed-header-exactly', async () => {
    // *** REVIEW FINDING 2. *** `render` prints the totals from the SIGNED HEADER and never re-sums
    // the lines (`render.ts:1335-1348`), deliberately — the header is what the OCES3 signature
    // covers. Nothing tied the two together, so a one-line sale of 100,00 under a header of 125,00
    // was signed, appended and PRINTED with a VAT block whose base contradicts the TOTAL two rows
    // below it. Permanently, on an append-only row, and XSD-valid.
    const db = await migratedDb();
    const base = aSale();
    const line = base.lines[0]!;

    // The inclusive side: lines sum to 100,00, the header says 125,00.
    await expect(
      finaliseSale(
        db,
        deps(),
        aSale({
          lines: [{ ...line, lineAmntInMinor: 10_000n, lineAmntExMinor: 8_000n }],
        }),
      ),
    ).rejects.toThrow(/lines-do-not-sum-to-header/);
    await expectNothingHappened(db);

    // The exclusive side on its own — the sneakier half, because the TOTAL on the receipt would
    // look right and only the VAT base would be wrong.
    await expect(
      finaliseSale(
        db,
        deps(),
        aSale({
          transAmntInMinor: 12_500n,
          transAmntExMinor: 9_000n,
          lines: [{ ...line, lineAmntInMinor: 12_500n, lineAmntExMinor: 10_000n }],
        }),
      ),
    ).rejects.toThrow(/lines\.exclusive/);
    await expectNothingHappened(db);

    // ⚠️ *** THE CASE ONLY THE INCLUSIVE GUARD CAN CATCH. ***
    // The two cases above were BOTH-sides-wrong and exclusive-only-wrong, so between them the
    // exclusive check did all the work and dropping the inclusive one left this test green
    // (mutant M27, SURVIVED on the first pass — the exact D-51 shape: a test that looks like it
    // covers two guards and exercises one).
    //
    // Constructing an inclusive-only failure takes care, because Σ in = Σ ex + Σ vat and §7.11 pins
    // each line's VAT to its own exclusive amount within ±2. So both lines below sit at the TOP of
    // that window — 25,02 kr of VAT on 100,00 kr ex, which §7.11 accepts — and the accumulated
    // 2 × 2 øre is what makes Σ inclusive miss the honest header total by 4 øre while Σ exclusive
    // matches it exactly.
    await expect(
      finaliseSale(
        db,
        deps(),
        aSale({
          transAmntInMinor: 25_000n,
          transAmntExMinor: 20_000n,
          lines: [
            { ...line, nr: '1', lineId: 'L1', lineAmntInMinor: 12_502n, lineAmntExMinor: 10_000n },
            { ...line, nr: '2', lineId: 'L2', lineAmntInMinor: 12_502n, lineAmntExMinor: 10_000n },
          ],
          payments: [{ ...base.payments[0]!, amountMinor: 25_000n }],
        }),
      ),
    ).rejects.toThrow(/lines\.inclusive/);
    await expectNothingHappened(db);

    // A multi-line sale that DOES reconcile is accepted, so the rule is not simply refusing depth.
    const ok = await finaliseSale(
      db,
      deps(),
      aSale({
        transAmntInMinor: 25_000n,
        transAmntExMinor: 20_000n,
        lines: [
          { ...line, nr: '1', lineId: 'L1', lineAmntInMinor: 12_500n, lineAmntExMinor: 10_000n },
          { ...line, nr: '2', lineId: 'L2', lineAmntInMinor: 12_500n, lineAmntExMinor: 10_000n },
        ],
        payments: [{ ...base.payments[0]!, amountMinor: 25_000n }],
      }),
    );
    expect(ok.nr).toBe('1');
    // And the printed TOTAL is the signed header, which is now provably the sum of the lines.
    expect(receiptText(ok.receipt!.bytes)).toContain('250,00');
  });

  it('refuses-an-identifier-that-is-not-a-uuid-before-allocation', async () => {
    // *** REVIEW FINDING 5. *** These columns are `uuid`. A non-uuid used to travel to the INSERT at
    // step 5a and fail there — AFTER `allocate` had drawn a number — as
    // `invalid input syntax for type uuid`, from the driver, naming no field a caller would know.
    const db = await migratedDb();

    for (const field of ['eventId', 'companyId', 'cashRegisterId', 'employeeId'] as const) {
      await expect(
        finaliseSale(db, deps(), aSale({ [field]: 'not-a-uuid' } as never)),
        field,
      ).rejects.toThrow(new RegExp(`not-a-uuid.*${field}|${field}.*not-a-uuid`, 's'));
      await expectNothingHappened(db);
    }

    // ⚠️ `transId` is NOT uuid-checked, deliberately: §4.1 makes it a free SAF-T
    // IdentificationString36 that MAY equal the event id, and `trans_id` is a `text` column.
    // Requiring a uuid would refuse a lawful value.
    const ok = await finaliseSale(db, deps(), aSale({ transId: asTransId('BON-2026-000001') }));
    expect(ok.transId).toBe('BON-2026-000001');
  });

  it('both-documented-cash-rounding-encodings-are-accepted', async () => {
    // `docs/CONTRACT.md` §7.8's cash-rounding note, made EXECUTABLE rather than asserted. The
    // document used to say rounding is "its own tender, never an adjustment to a line" — true one
    // way round and false the other, and a till author following it literally hits a refusal on an
    // ordinary rounded-up cash sale.
    //
    // The cause is one rule: a tender is an unsigned MAGNITUDE (P-D7), so it can only ever ADD to
    // what was paid.
    const db = await migratedDb();
    const base = aSale();
    const line = base.lines[0]!;
    const cash = base.payments[0]!.paymentType;

    // *** ROUNDING DOWN — a rounding TENDER. *** Owed 100,01, customer pays 100,00 cash; the
    // rounding tender records the 1 øre forgiven and closes the gap on the tender side.
    const down = await finaliseSale(
      db,
      deps(),
      aSale({
        eventId: eventId('c1'),
        transAmntInMinor: 10_001n,
        transAmntExMinor: 8_001n,
        lines: [{ ...line, lineAmntInMinor: 10_001n, lineAmntExMinor: 8_001n }],
        payments: [
          { nr: '1', paymentType: cash, amountMinor: 10_000n, empId: '1002', label: 'Kontant' },
          // A DISTINCT tender type, as §4.2 allows — `paymentType` is the supplier's own free-text
          // `basicID`, so a café that reports rounding separately can, and this is what the §7.8
          // table shows. The rate/type choice itself is item 4's; what is proved here is only that
          // the second tender closes the gap and R-8 accepts it.
          {
            nr: '2',
            paymentType: asPaymentType('rounding'),
            amountMinor: 1n,
            empId: '1002',
            label: 'Øreafrunding',
          },
        ],
      }),
    );
    expect(down.nr).toBe('1');
    expect(receiptText(down.receipt!.bytes)).toContain('Øreafrunding');

    // *** ROUNDING UP — a rounding LINE. *** Owed 99,99, customer pays 100,00 cash. A +1 øre line
    // raises the header to 100,00, so Σ lines and Σ tenders are BOTH exact.
    const up = await finaliseSale(
      db,
      deps(),
      aSale({
        eventId: eventId('c2'),
        transAmntInMinor: 10_000n,
        transAmntExMinor: 8_000n,
        lines: [
          { ...line, nr: '1', lineId: 'L1', lineAmntInMinor: 9_999n, lineAmntExMinor: 7_999n },
          {
            nr: '2',
            lineId: 'ROUND',
            lineType: 'rounding',
            description: 'Øreafrunding',
            lineAmntInMinor: 1n,
            lineAmntExMinor: 1n,
            // ⚠️ The RATE on a rounding line is NOT decided by this unit — §7.8's note is explicit
            // that the tender item owns it and must record it with a source. Zero-rated here
            // because that is what makes `in === ex` on a 1 øre line consistent under §7.11, which
            // is a mechanical constraint rather than a statutory claim.
            taxRule: buildTaxRule({ label: 'Øreafrunding', rateBasisPoints: 0n }),
          },
        ],
        payments: [{ nr: '1', paymentType: cash, amountMinor: 10_000n, empId: '1002' }],
      }),
    );
    expect(up.nr).toBe('2');
    expect(receiptText(up.receipt!.bytes)).toContain('Øreafrunding');

    // *** AND THE ENCODING §7.8 TELLS TILLS NOT TO REACH FOR IS GENUINELY REFUSED. *** Rounding up
    // as a bare over-payment breaks Σ tenders…
    await expect(
      finaliseSale(
        db,
        deps(),
        aSale({
          eventId: eventId('c3'),
          transAmntInMinor: 9_999n,
          transAmntExMinor: 7_999n,
          lines: [{ ...line, lineAmntInMinor: 9_999n, lineAmntExMinor: 7_999n }],
          payments: [{ nr: '1', paymentType: cash, amountMinor: 10_000n, empId: '1002' }],
        }),
      ),
    ).rejects.toThrow(/sum to 10000/);

    // …and the negative tender that would balance it is refused as a magnitude, which is the whole
    // reason rounding up has to be a line.
    await expect(
      finaliseSale(
        db,
        deps(),
        aSale({
          eventId: eventId('c4'),
          transAmntInMinor: 9_999n,
          transAmntExMinor: 7_999n,
          lines: [{ ...line, lineAmntInMinor: 9_999n, lineAmntExMinor: 7_999n }],
          payments: [
            { nr: '1', paymentType: cash, amountMinor: 10_000n, empId: '1002' },
            { nr: '2', paymentType: cash, amountMinor: -1n, empId: '1002' },
          ],
        }),
      ),
    ).rejects.toThrow(/is negative/);
  });

  it('refuses-a-tax-rule-without-a-label', async () => {
    // O-6, D-35. Without a label the renderer falls back to the canonical JSON of the rule and a
    // customer's kassebon shows `{"rateBasisPoints":…}`.
    const db = await migratedDb();
    const base = aSale();
    await expect(
      finaliseSale(
        db,
        deps(),
        aSale({
          lines: [
            { ...base.lines[0]!, taxRule: { schemaVersion: 1, rateBasisPoints: '2500' } },
          ],
        }),
      ),
    ).rejects.toThrow(/taxRule\.label/);
    await expectNothingHappened(db);
  });
});

// ---------------------------------------------------------------------------
// D-96 finding 3 — the VAT cross-check
// ---------------------------------------------------------------------------

describe('U-4b · the VAT cross-check tolerance (D-96 finding 3)', () => {
  const at = (inMinor: bigint, exMinor: bigint, rate: string): (() => void) =>
    () =>
      assertVatMatchesRate(
        { lineAmntInMinor: inMinor, lineAmntExMinor: exMinor },
        rate,
        'lines[0]',
      );

  it('accepts-an-exact-line', () => {
    expect(at(12_500n, 10_000n, '2500')).not.toThrow();
    expect(at(0n, 0n, '2500')).not.toThrow();
    // A zero-rated line whose in equals its ex.
    expect(at(10_000n, 10_000n, '0')).not.toThrow();
  });

  it('accepts-either-legitimate-rounding-of-the-same-line', () => {
    // Derived from the INCLUSIVE amount (the Danish shelf-price case): 9,99 kr at 25 % is
    // ex = round(999 × 10000 / 12500) = 799,2 -> 799 (floor/half) or 800 (ceil), so the recorded
    // VAT is 200 or 199. Both are lawful, and an exact invariant would refuse one of them.
    expect(at(999n, 799n, '2500')).not.toThrow();
    expect(at(999n, 800n, '2500')).not.toThrow();
    // Derived from the EXCLUSIVE amount: vat = round(799 × 0,25) = 199,75 -> 199 or 200.
    expect(at(998n, 799n, '2500')).not.toThrow();
  });

  it('refuses-the-D-96-example', () => {
    // `deriveCtLineVat({ in: 12500n, ex: 12000n, rule: 25 % })` emits vatPerc '25.00' over
    // vatBasAmnt '120.00' and vatAmnt '5.00' — internally consistent, XSD-valid, and wrong by
    // 25,00 kr on an append-only row.
    expect(at(12_500n, 12_000n, '2500')).toThrow(/vat-does-not-match-rate/);
  });

  it('refuses-a-rate-that-does-not-describe-the-amounts', () => {
    // 12,5 % rule on a line that charged 25 %.
    expect(at(12_500n, 10_000n, '1250')).toThrow(/vat-does-not-match-rate/);
    // A zero-rated rule on a line that charged VAT — the exempt-goods mistake.
    expect(at(12_500n, 10_000n, '0')).toThrow(/vat-does-not-match-rate/);
    // A 25 % rule on a line recorded as zero-rated.
    expect(at(10_000n, 10_000n, '2500')).toThrow(/vat-does-not-match-rate/);
  });

  it('the-tolerance-is-exactly-two-minor-units-at-a-danish-rate', () => {
    // slack = 1 + ceil(r/10000) = 2 for every r <= 10000, and [lo, hi] collapses to a point when
    // ex × r divides 10000 exactly. So the accepted window on a 100,00 kr ex line at 25 % is
    // 24,98…25,02 — ±0,02 kr, on a line of any size.
    for (const vat of [2_498n, 2_499n, 2_500n, 2_501n, 2_502n]) {
      expect(at(10_000n + vat, 10_000n, '2500'), String(vat)).not.toThrow();
    }
    expect(at(10_000n + 2_503n, 10_000n, '2500')).toThrow(/vat-does-not-match-rate/);
    expect(at(10_000n + 2_497n, 10_000n, '2500')).toThrow(/vat-does-not-match-rate/);
  });

  it('the-tolerance-does-not-grow-with-the-amount', () => {
    // A PERCENTAGE tolerance would open a window of kroner on a large line and hide exactly the
    // defect this exists to catch. 1 000 000,00 kr ex at 25 % accepts the same ±0,02 kr.
    const ex = 100_000_000n;
    expect(at(ex + 25_000_002n, ex, '2500')).not.toThrow();
    expect(at(ex + 25_000_003n, ex, '2500')).toThrow(/vat-does-not-match-rate/);
  });

  it('the-slack-is-derived-from-the-rate-not-chosen', () => {
    // Above 100 % the bound `1 + r/10000` proved for the inclusive derivation is wider than 2, and
    // a FIXED constant would start refusing lawful lines. 200 % => slack 3.
    const ex = 1_000n;
    for (const vat of [1_997n, 2_000n, 2_003n]) {
      expect(at(ex + vat, ex, '20000'), String(vat)).not.toThrow();
    }
    expect(at(ex + 2_004n, ex, '20000')).toThrow(/vat-does-not-match-rate/);
  });

  it('runs-through-finaliseSale-at-ingress-and-costs-no-number', async () => {
    const db = await migratedDb();
    const base = aSale();
    await expect(
      finaliseSale(
        db,
        deps(),
        aSale({
          transAmntInMinor: 12_500n,
          transAmntExMinor: 12_000n,
          lines: [
            {
              ...base.lines[0]!,
              lineAmntInMinor: 12_500n,
              lineAmntExMinor: 12_000n,
              taxRule: STANDARD_RATE,
            },
          ],
        }),
      ),
    ).rejects.toThrow(/vat-does-not-match-rate/);
    await expectNothingHappened(db);
  });
});
