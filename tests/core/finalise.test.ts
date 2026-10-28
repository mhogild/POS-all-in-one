/**
 * U-4b — finalisation, the happy path and the record it leaves.
 *
 * Obligations proved here: **O-1** (literal-`0` chain head, enforced by the writer) · **O-2**
 * (AC-10: `companyIdent` is `company.cvr`, never the certificate) · **O-6** (the receipt prints the
 * label, not JSON) · **O-12** (canonical `nr`, numeric order) · **O-13** (the training Flag is
 * explicit) · **O-20** (`saft_event_type` populated, no unratified `predefinedBasicID`) · **O-22**
 * (the recorded key is the key that signed) · **O-24** (the stored receipt verifies `'intact'`) ·
 * **O-25** (the open-segment rule) · **O-32** (a rename does not move a re-derived receipt).
 */
import { afterAll, describe, expect, it } from 'vitest';

import { asTransId, CHAIN_HEAD_SEED, SAFT_PREDEFINED_BASIC_ID } from '../../src/contract/types';
import { assertTransactionPayload } from '../../src/core/events';
import { finaliseSale, TRANS_TYPE } from '../../src/core/finalise';
import { receiptSourceFromPayload } from '../../src/core/receipt-source';
import { buildTaxRule } from '../../src/core/tax';
import type { Db } from '../../src/db/port';
import {
  readTransactionByEventId,
  readTransactionLines,
  readTransactionPayments,
} from '../../src/journal/repository';
import { receiptText, render, RENDERER_VERSION } from '../../src/receipt/render';
import { verifyStoredReceipt } from '../../src/receipt/store';
import { walkChain } from '../../src/signing/chain';
import { verifyAgainstCertificate } from '../../src/signing/dev-key-driver';
import { DbSigningKeyStore } from '../../src/signing/key-store';
import {
  aSale,
  CERTIFICATE_CVR,
  closeAll,
  CVR,
  deps,
  devKey,
  eventId,
  ID,
  LEG,
  LOCATION_NAME,
  migratedDb,
  REGISTER_ID,
  SELLER_NAME,
  STANDARD_RATE,
  uuid,
} from './finalise-fixture';

afterAll(closeAll);

async function countAll(db: Db, table: string): Promise<number> {
  const rows = await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${table}`);
  return Number(rows[0]?.n ?? 0n);
}

describe(`U-4b · finaliseSale (${LEG})`, () => {
  it('first-finalisation-on-a-register-seeds-with-literal-0', async () => {
    // O-1. The register has NO chain segment at all — the fixture deliberately seeds none — so this
    // exercises the cold start the whole of AC-6 rests on.
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());

    expect(result.previousSignature).toBe(CHAIN_HEAD_SEED);
    expect(result.previousSignature).toBe('0');

    const row = await readTransactionByEventId(db, result.eventId);
    expect(row?.previous_signature).toBe('0');

    const segments = await db.query<{ seed_signature: string; closed_at: Date | null }>(
      'SELECT seed_signature, closed_at FROM chain_segment WHERE cash_register_id = $1',
      [ID.register],
    );
    expect(segments).toHaveLength(1);
    expect(segments[0]?.seed_signature).toBe('0');
    expect(segments[0]?.closed_at).toBeNull();

    // And the chain walks. `walkChain` is U-2's independent reader, not this unit's arithmetic.
    const walk = await walkChain(db, ID.company, ID.register);
    expect(walk.intact).toBe(true);
    expect(walk.transactionCount).toBe(1);
  });

  it('companyIdent-is-company-cvr-not-certificate-identity', async () => {
    // O-2 / AC-10. The certificate's organizationIdentifier is a DIFFERENT bare 8-digit CVR, so
    // `COMPANY_IDENT_PATTERN` (^\d{8}$) could not tell a collapsed value from a correct one.
    expect(devKey().subject).toContain(CERTIFICATE_CVR);
    expect(CERTIFICATE_CVR).not.toBe(CVR);

    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());

    const fields = result.signedMessage.split(';');
    expect(fields).toHaveLength(11);
    // Field 11 of the eleven — `companyIdent`.
    expect(fields[10]).toBe(CVR);
    expect(fields[10]).not.toBe(CERTIFICATE_CVR);
    expect(result.signedMessage).not.toContain(CERTIFICATE_CVR);
    // …and the certificate that verifies it really is the one carrying the other identity.
    expect(
      verifyAgainstCertificate(result.signedMessage, result.signature, devKey().certificatePem),
    ).toBe(true);
  });

  it('recorded-signing-key-is-the-key-that-signed', async () => {
    // O-22. Re-verify the stored signature against the certificate of the key the ROW names —
    // `byId`, not `resolveCurrent`, which is the year-four re-verification path (AC-11).
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());

    const record = await new DbSigningKeyStore(db).byId(result.signingKeyId);
    expect(
      verifyAgainstCertificate(result.signedMessage, result.signature, record.certificatePem),
    ).toBe(true);

    // And the segment names the same key (AC-11).
    const segment = await db.query<{ signing_key_id: string }>(
      'SELECT signing_key_id FROM chain_segment WHERE id = $1',
      [result.chainSegmentId],
    );
    expect(segment[0]?.signing_key_id).toBe(result.signingKeyId);
  });

  it('journal-row-carries-digest-and-renderer-version', async () => {
    // O-8. The digest is an APPEND-TIME INPUT (D-14): writing it afterwards would be an UPDATE of a
    // journal row, which AC-1 forbids and U-1's guard refuses at runtime.
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());
    const row = await readTransactionByEventId(db, result.eventId);

    expect(row?.receipt_digest).toBe(result.receipt?.digest);
    expect(row?.receipt_renderer_version).toBe(RENDERER_VERSION);
    expect(row?.receipt_digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('finalised-receipt-verifies-intact', async () => {
    // O-24, §2.1 step 8. Strict by default (D-86): no version is passed, so the check runs against
    // the journal's ISSUED version.
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());

    const integrity = await verifyStoredReceipt(db, result.transactionId);
    expect(integrity.status).toBe('intact');
    expect(integrity.intact).toBe(true);
    expect(integrity.issuedRendererVersion).toBe(RENDERER_VERSION);
  });

  it('finalised-receipt-shows-label-not-json', async () => {
    // O-6, the receipt half. Without a `label` the renderer falls back to the canonical JSON of the
    // rule, and a customer's kassebon shows `{"rateBasisPoints":…}`.
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());
    const text = receiptText(result.receipt!.bytes);

    expect(text).toContain('Moms 25%');
    expect(text).not.toContain('rateBasisPoints');
    expect(text).not.toContain('{');
    // The seller block comes from the payload snapshot, so it is on the document.
    expect(text).toContain(SELLER_NAME);
    expect(text).toContain(LOCATION_NAME);
    expect(text).toContain(REGISTER_ID);
  });

  it('every-event-u4-writes-carries-saft-event-type', async () => {
    // O-20, F-9. `saft_event_type` is mandatory in SAF-T and was unpopulated; U-4 writes events, so
    // U-4 populates it — with the event type verbatim, which is what a free
    // IdentificationString36 holds.
    const db = await migratedDb();
    await finaliseSale(db, deps(), aSale());

    const events = await db.query<{ event_type: string; saft_event_type: string | null }>(
      'SELECT event_type, saft_event_type FROM journal_event',
    );
    expect(events).toHaveLength(1);
    for (const event of events) {
      expect(event.saft_event_type).toBe(event.event_type);
      expect(event.saft_event_type).not.toBeNull();
    }
  });

  it('u4-lands-no-unratified-predefined-basic-id', async () => {
    // O-20. D-74's 13xxx proposal is NOT landed, and no code may be inferred (§4.1). Both columns
    // U-4b could populate stay NULL, and the ratified table is unchanged.
    const db = await migratedDb();
    await finaliseSale(db, deps(), aSale());

    const events = await db.query<{ saft_predefined_basic_id: string | null }>(
      'SELECT saft_predefined_basic_id FROM journal_event',
    );
    const transactions = await db.query<{ saft_predefined_basic_id: string | null }>(
      'SELECT saft_predefined_basic_id FROM journal_transaction',
    );
    expect(events.map((e) => e.saft_predefined_basic_id)).toEqual([null]);
    expect(transactions.map((t) => t.saft_predefined_basic_id)).toEqual([null]);

    // The one table that IS ratified stays exactly what U10 closed it at (code list v1.3.0 §2.5).
    expect(SAFT_PREDEFINED_BASIC_ID).toEqual({
      'report.x_generated': ['13008'],
      'report.z_generated': ['13009'],
      'training.registration': ['13017', '13023', '13024'],
    });
    // And `sale.finalised` — the only event type U-4b writes — is not in it at all.
    expect(Object.keys(SAFT_PREDEFINED_BASIC_ID)).not.toContain('sale.finalised');
  });

  it('training-flag-is-explicit-and-boolean', async () => {
    // O-13, N-1, D-91 #12. The column is `boolean NOT NULL` with no DEFAULT since `0002` §6: the
    // claim "this was not a training transaction" is the caller's to make.
    const db = await migratedDb();
    const trained = await finaliseSale(
      db,
      deps(),
      aSale({ eventId: eventId('b1'), trainingId: true }),
    );
    const row = await readTransactionByEventId(db, trained.eventId);
    expect(row?.training_id).toBe(true);
    expect(typeof row?.training_id).toBe('boolean');
    // R-09: a training receipt must never be mistakable for a real one.
    expect(receiptText(trained.receipt!.bytes)).toContain('TRÆNING');

    const real = await finaliseSale(db, deps(), aSale({ eventId: eventId('b2') }));
    expect((await readTransactionByEventId(db, real.eventId))?.training_id).toBe(false);
    expect(receiptText(real.receipt!.bytes)).not.toContain('TRÆNING');

    // A non-boolean is refused at I-2, before anything is written.
    await expect(
      finaliseSale(db, deps(), aSale({
        eventId: eventId('b3'),
        trainingId: 'false' as unknown as boolean,
      })),
    ).rejects.toThrow(/trainingId.*not a boolean/s);
  });

  it('twelve-line-sale-reads-and-renders-in-numeric-order', async () => {
    // O-12, D-91/D-92. Line 10 after line 9, both from the DB and on the receipt. Before D-92 the
    // read was a text sort and '10' came back before '2'.
    const db = await migratedDb();
    const lines = Array.from({ length: 12 }, (_, index) => ({
      nr: String(index + 1),
      lineId: `L${String(index + 1)}`,
      lineType: 'article',
      description: `Vare nummer ${String(index + 1)}`,
      lineAmntInMinor: 1_250n,
      lineAmntExMinor: 1_000n,
      taxRule: STANDARD_RATE,
    }));
    // Shuffled on the way in, so the order can only come from the data.
    const shuffled = [...lines].reverse();
    const result = await finaliseSale(
      db,
      deps(),
      aSale({
        lines: shuffled,
        transAmntInMinor: 15_000n,
        transAmntExMinor: 12_000n,
        payments: [
          { nr: '1', paymentType: aSale().payments[0]!.paymentType, amountMinor: 15_000n, empId: '1002' },
        ],
      }),
    );

    const stored = await readTransactionLines(db, result.transactionId);
    expect(stored.map((line) => line.nr)).toEqual(lines.map((line) => line.nr));

    const text = receiptText(result.receipt!.bytes);
    expect(text.indexOf('9. Vare nummer 9')).toBeLessThan(text.indexOf('10. Vare nummer 10'));
    expect(text.indexOf('1. Vare nummer 1')).toBeLessThan(text.indexOf('2. Vare nummer 2'));
  });

  it('records-tenders-with-their-nr-and-reads-them-back-in-order', async () => {
    // O-12's tender half (D-21, `0002` §2). Two identical split tenders must stay two rows.
    const db = await migratedDb();
    const paymentType = aSale().payments[0]!.paymentType;
    const result = await finaliseSale(
      db,
      deps(),
      aSale({
        payments: [
          { nr: '2', paymentType, amountMinor: 6_250n, empId: '1002' },
          { nr: '1', paymentType, amountMinor: 6_250n, empId: '1002' },
        ],
      }),
    );
    const tenders = await readTransactionPayments(db, result.transactionId);
    expect(tenders.map((tender) => tender.nr)).toEqual(['1', '2']);
    expect(tenders.map((tender) => tender.amount_minor)).toEqual([6_250n, 6_250n]);
  });

  it('company-rename-does-not-change-rederived-receipt', async () => {
    // O-32, §7 R-3. The seller and location names live on MUTABLE dimension rows. Re-deriving from
    // a join would move the bytes and the digest of a receipt issued years earlier.
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());

    await db.query('UPDATE company SET name = $1 WHERE id = $2', ['Helt Andet Navn ApS', ID.company]);
    await db.query('UPDATE location SET name = $1 WHERE id = $2', ['Amager', ID.location]);
    // …and the register's own identifier, which is also mutable and also on the receipt.
    await db.query('UPDATE cash_register SET register_id = $1 WHERE id = $2', ['999.00000-Z', ID.register]);

    const events = await db.query<{ payload: unknown }>(
      'SELECT payload FROM journal_event WHERE event_id = $1',
      [result.eventId],
    );
    const payload = assertTransactionPayload(events[0]?.payload);
    const rederived = render(receiptSourceFromPayload(payload));

    expect(rederived.digest).toBe(result.receipt!.digest);
    expect(Buffer.from(rederived.bytes)).toEqual(Buffer.from(result.receipt!.bytes));
    expect(rederived.digest).toBe(payload.receiptDigest);
    // The re-derived document still shows what was true at the sale, not what is true today.
    expect(receiptText(rederived.bytes)).toContain(SELLER_NAME);
    expect(receiptText(rederived.bytes)).not.toContain('Helt Andet Navn');
    // And the stored document is still intact against the journal.
    expect((await verifyStoredReceipt(db, result.transactionId)).status).toBe('intact');
  });

  it('second-open-segment-on-register-aborts', async () => {
    // O-25. Which of two open segments is the real chain is not a question finalisation may answer.
    const db = await migratedDb();
    for (const seed of [CHAIN_HEAD_SEED, CHAIN_HEAD_SEED]) {
      await db.query(
        `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
         VALUES ($1, $2, $3, $4, $5, now())`,
        [uuid(), ID.company, ID.register, ID.signingKey, seed],
      );
    }
    await expect(finaliseSale(db, deps(), aSale())).rejects.toThrow(/many-open-chain-segments/);
    expect(await countAll(db, 'journal_transaction')).toBe(0);
    expect(await countAll(db, 'consecutive_number_counter')).toBe(0);
  });

  it('closed-only-segments-abort-rather-than-reseed', async () => {
    // O-25. Re-seeding a register that has already chained is U16, which 2b does not resolve.
    const db = await migratedDb();
    await db.query(
      `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at, closed_at)
       VALUES ($1, $2, $3, $4, $5, now(), now())`,
      [uuid(), ID.company, ID.register, ID.signingKey, CHAIN_HEAD_SEED],
    );
    await expect(finaliseSale(db, deps(), aSale())).rejects.toThrow(/no-open-chain-segment/);
    expect(await countAll(db, 'chain_segment')).toBe(1);
    expect(await countAll(db, 'journal_transaction')).toBe(0);
  });

  it('refuses-to-finalise-into-a-first-segment-seeded-non-zero', async () => {
    // O-1, D-55 (1). `walkChain` ACCEPTS a non-'0' seed — a continuation segment legitimately seeds
    // with its predecessor's last signature — so U-2 cannot enforce AC-6 and the writer must.
    const db = await migratedDb();
    await db.query(
      `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [uuid(), ID.company, ID.register, ID.signingKey, 'not-zero'],
    );
    await expect(finaliseSale(db, deps(), aSale())).rejects.toThrow(
      /first-segment-not-seeded-zero/,
    );
    // No number consumed: the counter row does not even exist yet.
    expect(await countAll(db, 'consecutive_number_counter')).toBe(0);
    expect(await countAll(db, 'journal_transaction')).toBe(0);
  });

  it('chains-consecutive-sales-and-numbers-them-per-cvr', async () => {
    // AC-5 + AC-6 through the real path: each sale's `previous_signature` is its predecessor's
    // signature, and `nr` is gap-free across the company.
    const db = await migratedDb();
    const first = await finaliseSale(db, deps(), aSale({ eventId: eventId('c1') }));
    const second = await finaliseSale(db, deps(), aSale({ eventId: eventId('c2') }));
    const third = await finaliseSale(db, deps(), aSale({ eventId: eventId('c3') }));

    expect([first.nr, second.nr, third.nr]).toEqual(['1', '2', '3']);
    expect(first.previousSignature).toBe(CHAIN_HEAD_SEED);
    expect(second.previousSignature).toBe(first.signature);
    expect(third.previousSignature).toBe(second.signature);
    expect(first.transType).toBe(TRANS_TYPE.sale);

    const walk = await walkChain(db, ID.company, ID.register);
    expect(walk.intact).toBe(true);
    expect(walk.transactionCount).toBe(3);
  });

  it('payload-and-journal-columns-agree', async () => {
    // §7 R-3: the payload is the replay source and the COLUMNS stay the SAF-T source, so the two
    // are asserted to agree rather than assumed to.
    const db = await migratedDb();
    const result = await finaliseSale(
      db,
      deps(),
      aSale({
        lines: [
          {
            nr: '1',
            lineId: 'L1',
            lineType: 'article',
            description: 'Kaffe, stor',
            lineAmntInMinor: 12_500n,
            lineAmntExMinor: 10_000n,
            artId: 'COFFEE',
            qnt: '2.500000',
            taxRule: buildTaxRule({ label: 'Moms 25%', rateBasisPoints: 2500n, vatCode: 'S' }),
          },
        ],
      }),
    );

    const row = (await readTransactionByEventId(db, result.eventId))!;
    const payload = result.payload;
    // ⚠️ THE TWO IDS THIS TEST USED TO OMIT. Without them a payload carrying an uppercase
    // `transactionId`/`eventId` beside lowercase `uuid` columns passed unnoticed, and U-4c's replay
    // would have met the disagreement first (delta-review Carry A).
    expect(payload.transactionId).toBe(row.id);
    expect(payload.eventId).toBe(row.event_id);
    expect(payload.nr).toBe(row.nr);
    expect(payload.transId).toBe(row.trans_id);
    expect(payload.transType).toBe(row.trans_type);
    expect(payload.transDate).toBe(row.trans_date);
    expect(payload.transTime).toBe(row.trans_time);
    expect(payload.empId).toBe(row.emp_id);
    expect(payload.currency).toBe(row.currency);
    expect(payload.amntTp).toBe(row.amnt_tp);
    expect(BigInt(payload.transAmntInMinor)).toBe(row.trans_amnt_in_minor);
    expect(BigInt(payload.transAmntExMinor)).toBe(row.trans_amnt_ex_minor);
    expect(payload.signature).toBe(row.signature);
    expect(payload.previousSignature).toBe(row.previous_signature);
    expect(payload.signedMessage).toBe(row.signed_message);
    expect(payload.signingKeyId).toBe(row.signing_key_id);
    expect(payload.chainSegmentId).toBe(row.chain_segment_id);
    expect(payload.receiptDigest).toBe(row.receipt_digest);
    expect(payload.receiptRendererVersion).toBe(row.receipt_renderer_version);
    expect(payload.voidTransaction).toBe(row.void_transaction);
    expect(payload.trainingId).toBe(row.training_id);

    const [line] = await readTransactionLines(db, result.transactionId);
    const [payloadLine] = payload.lines;
    expect(payloadLine?.nr).toBe(line?.nr);
    expect(payloadLine?.lineId).toBe(line?.line_id);
    expect(payloadLine?.description).toBe(line?.description);
    expect(payloadLine?.artId).toBe(line?.art_id);
    expect(payloadLine?.qnt).toBe(line?.qnt);
    expect(BigInt(payloadLine!.lineAmntInMinor)).toBe(line?.line_amnt_in_minor);
    expect(BigInt(payloadLine!.lineAmntExMinor)).toBe(line?.line_amnt_ex_minor);
    expect(payloadLine?.taxRule).toEqual(line?.tax_rule);

    const [tender] = await readTransactionPayments(db, result.transactionId);
    const [payloadTender] = payload.payments;
    expect(payloadTender?.nr).toBe(tender?.nr);
    expect(payloadTender?.paymentType).toBe(tender?.payment_type);
    expect(BigInt(payloadTender!.amountMinor)).toBe(tender?.amount_minor);
    expect(payloadTender?.saftPredefinedBasicId).toBe(tender?.saft_predefined_basic_id);

    // The event carries the payload verbatim, and it validates on the way back out (§7 R-3).
    const stored = await db.query<{ payload: unknown; schema_version: number }>(
      'SELECT payload, schema_version FROM journal_event WHERE event_id = $1',
      [result.eventId],
    );
    expect(assertTransactionPayload(stored[0]?.payload)).toEqual(payload);
    // Payload version 2 since U-K6 (contract 1.19.0, migration 0011); the column and the payload agree.
    expect(stored[0]?.schema_version).toBe(2);

    // ⚠️ AND AGAIN WITH UPPERCASE IDS, which is what makes the two id assertions above
    // DISCRIMINATING rather than decorative. The fixture's ids are already lowercase, so on that
    // input the payload and the columns agree whether or not ingress normalises — mutant M34
    // survived exactly that way. A uuid is case-insensitive and both drivers cast either spelling,
    // but Postgres stores the canonical lowercase form, so an un-normalised payload would carry an
    // uppercase `transactionId` beside a lowercase `id` column and U-4c's replay would meet the
    // disagreement first.
    const upper = await finaliseSale(
      db,
      deps(),
      aSale({
        eventId: String(eventId('a9')).toUpperCase() as unknown as ReturnType<typeof eventId>,
        companyId: ID.company.toUpperCase(),
        cashRegisterId: ID.register.toUpperCase(),
      }),
    );
    const upperRow = (await readTransactionByEventId(db, eventId('a9')))!;
    expect(upper.payload.transactionId).toBe(upperRow.id);
    expect(upper.payload.eventId).toBe(upperRow.event_id);
    expect(upper.payload.transactionId).toBe(String(eventId('a9')));
  });

  it('a-null-description-leaves-art_id-as-the-statement-of-the-goods', async () => {
    // §3.6 — a documented compliance position, not a silent default. The renderer falls back to
    // `artId`, and it never invents a description.
    const db = await migratedDb();
    const result = await finaliseSale(
      db,
      deps(),
      aSale({
        lines: [
          {
            nr: '1',
            lineId: 'L1',
            lineType: 'article',
            description: null,
            artId: 'COFFEE',
            lineAmntInMinor: 12_500n,
            lineAmntExMinor: 10_000n,
            taxRule: STANDARD_RATE,
          },
        ],
      }),
    );
    const [line] = await readTransactionLines(db, result.transactionId);
    expect(line?.description).toBeNull();
    // An absent optional is an ABSENT KEY in payload v1 — never null, never ''.
    expect('description' in result.payload.lines[0]!).toBe(false);
    expect(receiptText(result.receipt!.bytes)).toContain('COFFEE');
  });

  it('an-uppercase-uuid-finalises-and-its-retry-still-replays', async () => {
    // *** DELTA-REVIEW CARRY A. *** A uuid is case-insensitive and both drivers cast either spelling,
    // but Postgres stores the canonical LOWERCASE form while every comparison in `finalise.ts` is a
    // case-sensitive JS `!==`. So an uppercase-minting till finalised fine and then its RETRY hit the
    // new ownership check and got `event-id-belongs-to-another-transaction` — **a hard failure on the
    // one path that must never fail** (C3, O-27), wearing the costume of a security refusal.
    const db = await migratedDb();
    const lower = eventId('a1');
    const upper = String(lower).toUpperCase();
    // The control: the two spellings really are different strings, or this test proves nothing.
    expect(upper).not.toBe(String(lower));
    expect(upper.toLowerCase()).toBe(String(lower));

    const first = await finaliseSale(
      db,
      deps(),
      aSale({
        eventId: upper as unknown as typeof lower,
        companyId: ID.company.toUpperCase(),
        cashRegisterId: ID.register.toUpperCase(),
        employeeId: ID.employee.toUpperCase(),
      }),
    );
    expect(first.replayed).toBe(false);
    expect(first.nr).toBe('1');

    // Canonical everywhere the value is compared or replayed from.
    expect(first.transactionId).toBe(String(lower));
    expect(first.payload.transactionId).toBe(String(lower));
    expect(first.payload.eventId).toBe(String(lower));
    const row = (await readTransactionByEventId(db, lower))!;
    expect(row.id).toBe(String(lower));
    expect(row.company_id).toBe(ID.company);

    // *** THE RETRY. *** Same uppercase input, as the same till would resend it.
    const retry = await finaliseSale(
      db,
      deps(),
      aSale({
        eventId: upper as unknown as typeof lower,
        companyId: ID.company.toUpperCase(),
        cashRegisterId: ID.register.toUpperCase(),
        employeeId: ID.employee.toUpperCase(),
      }),
    );
    expect(retry.replayed).toBe(true);
    expect(retry.nr).toBe(first.nr);
    expect(retry.signature).toBe(first.signature);

    // No number burnt, nothing duplicated — and a mixed-case retry replays too, since the
    // normalisation is on the value rather than on the spelling the caller happened to use.
    const mixed = await finaliseSale(
      db,
      deps(),
      aSale({
        eventId: (String(lower).slice(0, 20) + String(lower).slice(20).toUpperCase()) as unknown as typeof lower,
      }),
    );
    expect(mixed.replayed).toBe(true);
    expect(await countAll(db, 'journal_transaction')).toBe(1);
    const next = await finaliseSale(db, deps(), aSale({ eventId: eventId('a2') }));
    expect(next.nr).toBe('2');
  });

  it('refuses-a-transId-that-would-corrupt-the-signed-message', async () => {
    // O-26, D-24. `;` re-partitions the message and there is no published escape; the authority's
    // parser gates on the separator count before it will look at the message at all.
    const db = await migratedDb();
    for (const [transId, code] of [
      ['1;2', 'signed-field-separator'],
      ['1\n2', 'signed-field-line-break'],
      [' 12', 'signed-field-whitespace'],
    ] as const) {
      await expect(
        finaliseSale(db, deps(), aSale({ eventId: eventId('f1'), transId: asTransId(transId) })),
      ).rejects.toThrow(new RegExp(code));
    }
    expect(await countAll(db, 'consecutive_number_counter')).toBe(0);
    expect(await countAll(db, 'journal_transaction')).toBe(0);
  });
});
