/**
 * U-4b — the `sale.finalised` payload **v1** validator (`src/core/events.ts`), §7 **R-3**.
 *
 * D-44 refused to pin a `jsonb` shape in prose, and this is what pins it instead: a type, a runtime
 * validator, and `docs/CONTRACT.md` §7.7. The validator runs **on write and on read-back** — writing
 * it and never reading it back would leave the shape pinned only by the writer, which is exactly the
 * situation D-44 refused.
 *
 * ⚠️ The round-trip test below goes through a **real `jsonb` column**, on both legs. That is the only
 * way to catch the F-A class: a value that is present in memory and gone (or changed) after the
 * column, so the same payload renders one way as issued and another way re-derived.
 */
import { afterAll, describe, expect, it } from 'vitest';

import {
  assertTransactionPayload,
  assertTransactionPayloadCoreV1,
  assertTransactionPayloadV1,
  PayloadError,
  TRANSACTION_PAYLOAD_SCHEMA_VERSION,
  type TransactionPayloadV1,
} from '../../src/core/events';
import { finaliseSale } from '../../src/core/finalise';
import { receiptSourceFromPayload } from '../../src/core/receipt-source';
import { render } from '../../src/receipt/render';
import { aSale, closeAll, deps, LEG, migratedDb } from './finalise-fixture';

afterAll(closeAll);

/**
 * A real payload, straight out of the real finalisation path. Never hand-assembled.
 *
 * Finalisation writes version 2 since U-K6. `aSale()`'s line states neither of v2's two new keys, so
 * the v1 payload is the same object at `schemaVersion: 1` — and `assertTransactionPayloadV1` accepting
 * it is the check that it is (v2's own tests live in `payload-v2.test.ts`).
 */
async function aPayload(): Promise<TransactionPayloadV1> {
  const db = await migratedDb();
  const result = await finaliseSale(db, deps(), aSale());
  return assertTransactionPayloadV1({ ...result.payload, schemaVersion: 1 });
}

describe(`U-4b · payload v1 (${LEG})`, () => {
  it('refuses-a-key-version-1-does-not-know', async () => {
    // Version 1 is CLOSED. A richer payload is version 2, never an edit: the events carrying
    // version 1 are append-only and must keep meaning what they meant in year five.
    const payload = await aPayload();

    expect(() => assertTransactionPayloadV1({ ...payload, tipAmountMinor: '500' })).toThrow(
      /tipAmountMinor.*not part of transaction payload version 1/s,
    );
    expect(() =>
      assertTransactionPayloadV1({
        ...payload,
        lines: [{ ...payload.lines[0]!, discountReason: 'happy hour' }],
      }),
    ).toThrow(/discountReason/);
    expect(() =>
      assertTransactionPayloadV1({
        ...payload,
        receiptContext: { ...payload.receiptContext, address: 'Nørrebrogade 1' },
      }),
    ).toThrow(/address/);
    // And the schema version itself is the gate, not a label.
    expect(() => assertTransactionPayloadV1({ ...payload, schemaVersion: 2 })).toThrow(
      /schemaVersion.*version 1 only/s,
    );
    // …and version 1 is no longer what is WRITTEN (U-K6): it is read, and closed.
    expect(TRANSACTION_PAYLOAD_SCHEMA_VERSION).toBe(2);
  });

  it('refuses-null-and-empty-string-as-an-absent-optional', async () => {
    // V-7 finding F-3's shape. A `null` read back out of `jsonb` is indistinguishable from a value,
    // and treating it as "present" printed "TRÆNING — IKKE GYLDIG KVITTERING" on a valid sale.
    // Payload v1 admits exactly ONE spelling of absence: the key is not there.
    const payload = await aPayload();
    const line = payload.lines[0]!;

    expect(() =>
      assertTransactionPayloadV1({ ...payload, lines: [{ ...line, description: null }] }),
    ).toThrow(/description is null/);
    expect(() =>
      assertTransactionPayloadV1({ ...payload, lines: [{ ...line, description: '' }] }),
    ).toThrow(/description is empty/);
    expect(() =>
      assertTransactionPayloadV1({ ...payload, correctsTransactionNr: null }),
    ).toThrow(/correctsTransactionNr is null/);

    // Absent is fine, and it stays absent rather than becoming `undefined`.
    const { description: _dropped, ...withoutDescription } = line;
    const validated = assertTransactionPayloadV1({
      ...payload,
      lines: [withoutDescription],
    });
    expect('description' in validated.lines[0]!).toBe(false);
  });

  it('refuses-an-amount-that-is-not-base-10-integer-text', async () => {
    // O-19's payload half. `JSON.stringify` THROWS on a bigint and a JSON number is an IEEE-754
    // double, so the wire form is text — and the text is canonical, so a malformed amount cannot
    // become a plausible-looking number.
    const payload = await aPayload();
    for (const bad of [12_500, 12_500.5, '12500.00', '-12500', '1.25e4', '012500', '', ' 12500']) {
      expect(
        () => assertTransactionPayloadV1({ ...payload, transAmntInMinor: bad as unknown as string }),
        JSON.stringify(bad),
      ).toThrow(PayloadError);
    }
    // And a flag is a flag: `'false'` and `0` are not booleans (N-1).
    for (const bad of ['false', 0, 1, null]) {
      expect(
        () => assertTransactionPayloadV1({ ...payload, trainingId: bad as unknown as boolean }),
        JSON.stringify(bad),
      ).toThrow(/trainingId/);
    }
  });

  it('refuses-a-correction-reference-without-its-kind-and-the-reverse', async () => {
    // `0001`'s `CHECK ((corrects_transaction_id IS NULL) = (correction_kind IS NULL))`, one layer
    // up: C-04 needs both to tell a full cancellation from a partial refund, so one without the
    // other is not a state this payload can describe.
    const payload = await aPayload();
    expect(() =>
      assertTransactionPayloadV1({ ...payload, correctionKind: 'partial_refund' }),
    ).toThrow(/present or absent together/);
    expect(() =>
      assertTransactionPayloadV1({
        ...payload,
        correctsTransactionId: '018f7b00-0004-7000-8000-000000000099',
      }),
    ).toThrow(/present or absent together/);
  });

  it('validates-on-read-back-through-a-real-jsonb-column', async () => {
    // §7 R-3, and the F-A class. The payload is written, read back out of `journal_event.payload`,
    // re-validated and re-rendered — and the bytes and the digest must be the ones that were issued.
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());

    const rows = await db.query<{ payload: unknown }>(
      'SELECT payload FROM journal_event WHERE event_id = $1',
      [result.eventId],
    );
    const readBack = assertTransactionPayload(rows[0]?.payload);

    expect(readBack).toEqual(result.payload);
    const rerendered = render(receiptSourceFromPayload(readBack));
    expect(rerendered.digest).toBe(result.receipt!.digest);
    expect(rerendered.digest).toBe(readBack.receiptDigest);
    expect(Buffer.from(rerendered.bytes)).toEqual(Buffer.from(result.receipt!.bytes));
  });

  it('the-core-validator-is-the-same-pass-minus-two-keys', async () => {
    // The core shape is what `render` is handed at step 4, before the digest exists. It is not a
    // WEAKER check — it is the identical field-by-field pass minus two keys that cannot yet have
    // values — so a full payload must fail it for carrying them.
    const payload = await aPayload();
    const { receiptDigest, receiptRendererVersion, ...core } = payload;
    expect(receiptDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(receiptRendererVersion.length).toBeGreaterThan(0);

    const validatedCore = assertTransactionPayloadCoreV1(core);
    expect(validatedCore).toEqual(core);
    expect(() => assertTransactionPayloadCoreV1(payload)).toThrow(/receiptDigest/);
    expect(() => assertTransactionPayloadV1(core)).toThrow(/receiptDigest/);

    // …and the digest really is the shape `journal_transaction.receipt_digest`'s CHECK accepts.
    expect(() =>
      assertTransactionPayloadV1({ ...payload, receiptDigest: receiptDigest.toUpperCase() }),
    ).toThrow(/64 lowercase hex/);
  });

  it('refuses-a-line-or-tender-sequence-that-is-not-1-to-n', async () => {
    // O-12 again, on the READ side: a payload arriving from replay or from the wire is held to the
    // same rule as one arriving from a till.
    const payload = await aPayload();
    const line = payload.lines[0]!;
    expect(() =>
      assertTransactionPayloadV1({ ...payload, lines: [{ ...line, nr: '2' }] }),
    ).toThrow(/missing nr '1'/);
    expect(() =>
      assertTransactionPayloadV1({
        ...payload,
        lines: [line, { ...line, lineId: 'L1b' }],
      }),
    ).toThrow(/already used/);
  });

  it('delegates-the-tax-rule-to-the-one-validator-that-owns-it', async () => {
    // `src/core/tax.ts` is the ONE validator for a tax rule. A second opinion here would be a
    // second place to drift, so the payload calls it rather than re-parsing.
    const payload = await aPayload();
    const line = payload.lines[0]!;
    expect(() =>
      assertTransactionPayloadV1({
        ...payload,
        lines: [{ ...line, taxRule: { ...line.taxRule, label: undefined } }],
      }),
    ).toThrow(/taxRule/);
    expect(() =>
      assertTransactionPayloadV1({
        ...payload,
        lines: [{ ...line, taxRule: { ...line.taxRule, surcharge: 'x' } }],
      }),
    ).toThrow(/taxRule\.surcharge/);
  });
});
