/**
 * AC-3 — a historical receipt re-derives EXACTLY after a VAT-rate change.
 *
 * This is the acceptance criterion U-5 exists to make true, and the one a unit test cannot honestly
 * discharge on its own. So this file does the whole round trip against a real database:
 *
 *   1. issue a receipt under the 25 % rule and store it, with its digest on the journal row;
 *   2. change the rate — a later sale is recorded under a 20 % rule;
 *   3. re-read the HISTORICAL transaction, its lines and its payments back out of the database,
 *      rebuild the value object from those rows alone, and render again;
 *   4. assert the bytes are identical to the ones stored, and that the digest still matches the
 *      one the append-only journal recorded at finalisation.
 *
 * The mechanism under test is `transaction_line.tax_rule` — THE RULE AS APPLIED, ON THE LINE. If
 * the renderer consulted a rate anywhere else, step 3 would produce a 20 % receipt for a sale made
 * at 25 %, and the digest comparison would catch it.
 *
 * *** The rebuild in `rebuildSource` is a TEST FIXTURE, not U-4's read path. *** U-4 owns mapping
 * journal rows back to a transaction; it does not exist yet, and when it does this should stay a
 * fixture so a U-5 regression stays a U-5 failure.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  asConsecutiveNumber,
  asTransId,
  type AmountType,
  type CurrencyCode,
} from '../../src/contract/types';
import type { Db } from '../../src/db/port';
import {
  receiptText,
  render,
  RENDERER_VERSION,
  type ReceiptLine,
  type ReceiptPayment,
  type ReceiptSource,
  type ReceiptTaxRule,
} from '../../src/receipt/render';
import {
  appendRenderedReceipt,
  readReceiptDigest,
  readRenderedReceipt,
} from '../../src/receipt/store';
import {
  VAT_20,
  VAT_25,
  appendLines,
  appendPayments,
  appendTransaction,
  closeDbs,
  line,
  migratedDb,
  payment,
  seed,
  source,
} from './fixture';

afterEach(closeDbs);

interface TransactionRow {
  nr: string;
  trans_id: string;
  trans_type: string;
  trans_date: string;
  trans_time: string;
  emp_id: string;
  trans_amnt_in_minor: bigint;
  trans_amnt_ex_minor: bigint;
  currency: string;
  amnt_tp: string;
  signature: string;
  previous_signature: string;
  void_transaction: boolean;
  /** `boolean NOT NULL` since migration `0002` §6 — SAF-T `trainingID` is a mandatory Flag. */
  training_id: boolean;
  cvr: string;
  company_name: string;
  location_name: string;
  register_id: string;
}

interface LineRow {
  nr: string;
  line_id: string;
  line_type: string;
  amnt_tp: string;
  line_amnt_in_minor: bigint;
  line_amnt_ex_minor: bigint;
  art_id: string | null;
  /** Added by migration `0002` §3 (D-44/D-53). NULL means `art_id` stands as R-03's summary. */
  description: string | null;
  qnt: string | null;
  tax_rule: ReceiptTaxRule;
}

interface PaymentRow {
  nr: string;
  payment_type: string;
  amount_minor: bigint;
  emp_id: string;
  cur_code: string | null;
  exch_rt: string | null;
  digital_payment_ref: string | null;
}

/** Rebuilds the renderer's value object from stored rows alone. A FIXTURE — see the file header. */
async function rebuildSource(db: Db, transactionId: string): Promise<ReceiptSource> {
  const [t] = await db.query<TransactionRow>(
    `SELECT jt.nr, jt.trans_id, jt.trans_type, jt.trans_date, jt.trans_time, jt.emp_id,
            jt.trans_amnt_in_minor, jt.trans_amnt_ex_minor, jt.currency, jt.amnt_tp,
            jt.signature, jt.previous_signature, jt.void_transaction, jt.training_id,
            c.cvr, c.name AS company_name, l.name AS location_name, cr.register_id
       FROM journal_transaction jt
       JOIN company c ON c.id = jt.company_id
       JOIN cash_register cr ON cr.id = jt.cash_register_id
       JOIN location l ON l.id = cr.location_id
      WHERE jt.id = $1`,
    [transactionId],
  );
  if (t === undefined) throw new Error(`no transaction ${transactionId}`);

  // ⚠️ ORDER BY nr, not by id and not by any timestamp — CONTRACT §3.3. The renderer re-sorts
  // anyway, which is exactly why the bytes survive a database that hands rows back in any order.
  const lineRows = await db.query<LineRow>(
    `SELECT nr, line_id, line_type, amnt_tp, line_amnt_in_minor, line_amnt_ex_minor,
            art_id, description, qnt, tax_rule
       FROM transaction_line WHERE transaction_id = $1 ORDER BY nr`,
    [transactionId],
  );
  // ORDER BY nr, not ORDER BY id (D-21, migration `0002` §2). `id` is a caller-minted uuid whose
  // order carries no business meaning and changes when a replay re-mints it.
  const paymentRows = await db.query<PaymentRow>(
    `SELECT nr, payment_type, amount_minor, emp_id, cur_code, exch_rt, digital_payment_ref
       FROM transaction_payment WHERE transaction_id = $1 ORDER BY nr`,
    [transactionId],
  );

  // ⚠️ *** THE `null`s FROM POSTGRES ARE PASSED STRAIGHT THROUGH, DELIBERATELY. ***
  //
  // This mapping used to launder eight nullable columns through `?? undefined`, and review finding
  // F-3 was precisely that: nothing would make U-4 write those eight. Every optional here arrives
  // as `null` from a real read, and the renderer's `!== undefined` checks then treated
  // `training_id: null` as PRESENT — printing "TRÆNING - IKKE GYLDIG KVITTERING" on a valid sale,
  // plus a fabricated correction banner and two literal `null`s.
  //
  // `render` now normalises `null` to absent at its own boundary, so this fixture hands it exactly
  // what the driver produced. That makes this a real proof of the fix on the real re-derivation
  // path, rather than a test that pre-cleans the very input it exists to exercise.
  const nullable = (value: string | null): string | undefined => value as unknown as undefined;

  const lines: ReceiptLine[] = lineRows.map((r) => ({
    nr: r.nr,
    lineId: r.line_id,
    lineType: r.line_type,
    // ✅ `transaction_line.description` EXISTS since migration `0002` §3 (D-44/D-53), so a rebuild
    // from the journal alone now carries the nature of the goods in words — which is what R-03
    // requires and what J-02's "the journal is a superset of the receipt" claims. Before it landed,
    // this rebuild could only offer `art_id`, and the whole AC-3 proof below rested on a receipt
    // deliberately built with NO item names, because that was the only shape that could round-trip.
    description: nullable(r.description),
    amntTp: r.amnt_tp as AmountType,
    lineAmntInMinor: r.line_amnt_in_minor,
    lineAmntExMinor: r.line_amnt_ex_minor,
    qnt: nullable(r.qnt),
    artId: nullable(r.art_id),
    taxRule: r.tax_rule,
  }));

  const payments: ReceiptPayment[] = paymentRows.map((r) => ({
    paymentType: r.payment_type,
    amountMinor: r.amount_minor,
    empId: r.emp_id,
    curCode: nullable(r.cur_code),
    exchRt: nullable(r.exch_rt),
    digitalPaymentRef: nullable(r.digital_payment_ref),
  }));

  return {
    seller: { cvr: t.cvr, name: t.company_name, locationName: t.location_name },
    register: { registerId: t.register_id },
    nr: asConsecutiveNumber(t.nr),
    transId: asTransId(t.trans_id),
    transType: t.trans_type,
    transDate: t.trans_date,
    transTime: t.trans_time,
    empId: t.emp_id,
    currency: t.currency as CurrencyCode,
    amntTp: t.amnt_tp as AmountType,
    transAmntInMinor: t.trans_amnt_in_minor,
    transAmntExMinor: t.trans_amnt_ex_minor,
    voidTransaction: t.void_transaction,
    // ⚠️ `journal_transaction.training_id` is a `boolean` Flag since migration `0002` §6, but the
    // renderer's value object still models this as an optional STRING whose PRESENCE is the signal
    // — `banner()` never prints the value. So the flag maps to presence, and the text used when it
    // is set is the XSD boolean's own lexical form rather than anything invented here. The type
    // mismatch is real and is reported by U-S1 as a follow-up for whoever owns `render`.
    trainingId: t.training_id ? 'true' : undefined,
    signature: t.signature,
    previousSignature: t.previous_signature,
    lines,
    payments,
  };
}

/**
 * The as-issued transaction — **and it CARRIES AN ITEM NAME** (D-53).
 *
 * ⚠️ THIS IS THE POINT OF THE D-53 CHANGE, so it is spelled out. This function used to build the
 * source with `description: undefined` *and* `label: undefined`, because neither had a column to be
 * stored in — so the rebuilt value object could only ever match the issued one if the issued one had
 * no item names. **The only proof of AC-3 in this repository was therefore a proof that a receipt
 * re-derives when it prints no item names**, which is not a receipt any customer will ever hold.
 *
 * `transaction_line.description` exists now (migration `0002` §3), so the line below carries
 * "Kaffe, stor" and the round trip has to go through the column to close.
 *
 * ⚠️ `payment({ label: undefined })` REMAINS, and that is a real residue rather than an oversight:
 * `transaction_payment` still has no label column, so a tender label genuinely cannot survive a
 * rebuild. U-S1 was not scoped to add one. Reported, not hidden — and the test below asserts the
 * *description* half specifically so this file cannot quietly go back to proving nothing.
 */
const HISTORICAL_DESCRIPTION = 'Kaffe, stor';

function historicalSource(options: {
  readonly taxRule: ReceiptTaxRule;
  readonly nr: string;
  readonly transId: string;
  readonly signature: string;
  readonly previousSignature: string;
}): ReceiptSource {
  return source({
    nr: asConsecutiveNumber(options.nr),
    transId: asTransId(options.transId),
    signature: options.signature,
    previousSignature: options.previousSignature,
    lines: [line({ description: HISTORICAL_DESCRIPTION, artId: 'ART-100', taxRule: options.taxRule })],
    payments: [payment({ label: undefined })],
  });
}

describe('AC-3 — a historical receipt re-derives exactly after a VAT-rate change', () => {
  it('re-renders the as-issued bytes from stored rows, and the journal digest still matches', async () => {
    const db = await migratedDb();
    await seed(db);

    // ---- 1. Issue and store the receipt, under the 25 % rule. -------------------------------
    const issued = historicalSource({
      taxRule: VAT_25,
      nr: '1',
      transId: '018f5f6e-0005-7000-8000-0000000000a1',
      signature: 'sig-historical',
      previousSignature: '0',
    });
    const asIssued = render(issued);
    const { transactionId } = await appendTransaction(db, {
      suffix: '11',
      digest: asIssued.digest,
      source: issued,
    });
    await appendLines(db, transactionId, issued.lines);
    await appendPayments(db, transactionId, issued.payments);
    await appendRenderedReceipt(db, {
      id: '018f5f6e-0005-7000-8000-00000000d001',
      transactionId,
      rendered: asIssued,
    });
    expect(receiptText(asIssued.bytes)).toContain('Moms 25%');
    // The document being round-tripped names the goods. Asserted at the source, so this file cannot
    // silently revert to proving AC-3 about a receipt with no item names (D-53).
    expect(receiptText(asIssued.bytes)).toContain(HISTORICAL_DESCRIPTION);
    expect(receiptText(asIssued.bytes)).not.toContain('ART-100');

    // ---- 2. The rate changes. A later sale is recorded under the 20 % rule. -----------------
    const afterChange = historicalSource({
      taxRule: VAT_20,
      nr: '2',
      transId: '018f5f6e-0005-7000-8000-0000000000a2',
      signature: 'sig-after-change',
      previousSignature: 'sig-historical',
    });
    const newRendered = render(afterChange);
    const { transactionId: newTransactionId } = await appendTransaction(db, {
      suffix: '12',
      digest: newRendered.digest,
      source: afterChange,
    });
    await appendLines(db, newTransactionId, afterChange.lines);
    await appendPayments(db, newTransactionId, afterChange.payments);
    expect(receiptText(newRendered.bytes)).toContain('Moms 20%');

    // ---- 3. Re-derive the HISTORICAL receipt from the journal, years later. -----------------
    const rebuilt = await rebuildSource(db, transactionId);
    const reDerived = render(rebuilt);

    // The rebuild carried the item name out of `transaction_line.description` — not out of the
    // renderer's `artId` fallback and not out of the unpinned `journal_event.payload` (D-44).
    expect(rebuilt.lines[0]?.description).toBe(HISTORICAL_DESCRIPTION);

    // ---- 4. It is the same document, byte for byte. ------------------------------------------
    const stored = await readRenderedReceipt(db, transactionId, RENDERER_VERSION);
    expect(reDerived.bytes).toEqual(stored?.bytes);
    expect(reDerived.bytes).toEqual(asIssued.bytes);
    const journal = await readReceiptDigest(db, transactionId);
    expect(reDerived.digest).toBe(journal?.digest);
    // The version the digest belongs to travels with it (D-76), so a later `RENDERER_VERSION` bump
    // cannot make this genuine document read as tampered.
    expect(journal?.rendererVersion).toBe(RENDERER_VERSION);

    // And it still says 25 %, because the rule it printed came off the line it was issued from.
    expect(receiptText(reDerived.bytes)).toContain('Moms 25%');
    expect(receiptText(reDerived.bytes)).not.toContain('Moms 20%');

    // The negative control: the two receipts are genuinely different documents, so the assertions
    // above are not passing because everything renders the same.
    expect(reDerived.digest).not.toBe(newRendered.digest);
    const rebuiltNew = await rebuildSource(db, newTransactionId);
    expect(receiptText(render(rebuiltNew).bytes)).toContain('Moms 20%');
  });

  it('re-derives identically when the database hands the lines back in a different order', async () => {
    // A rebuild reads rows in whatever order it asked for; a renderer that trusted that order
    // would produce a different document — and therefore a digest mismatch — on a query plan
    // change. This is the case that makes `sortLines` load-bearing rather than cosmetic.
    const db = await migratedDb();
    await seed(db);

    const issued = source({
      transAmntInMinor: 7500n,
      transAmntExMinor: 6000n,
      lines: [
        line({ nr: '1', lineId: 'L1', description: undefined, artId: 'ART-1' }),
        line({ nr: '2', lineId: 'L2', description: undefined, artId: 'ART-2' }),
        line({ nr: '10', lineId: 'L10', description: undefined, artId: 'ART-10' }),
      ],
      payments: [payment({ label: undefined, amountMinor: 7500n })],
    });
    const asIssued = render(issued);
    const { transactionId } = await appendTransaction(db, {
      suffix: '13',
      digest: asIssued.digest,
      source: issued,
    });
    await appendLines(db, transactionId, issued.lines);
    await appendPayments(db, transactionId, issued.payments);

    const forwards = await rebuildSource(db, transactionId);
    const reversed: ReceiptSource = { ...forwards, lines: [...forwards.lines].reverse() };
    expect(render(reversed).bytes).toEqual(asIssued.bytes);
    expect(render(forwards).bytes).toEqual(asIssued.bytes);
  });
});
