/**
 * U-5's test fixture.
 *
 * *** THIS IS A FIXTURE. IT IS NOT U-4'S FINALISATION ORDERING. ***
 *
 * `render` must be callable on a transaction that has been SIGNED but NOT YET INSERTED (D-14,
 * CONTRACT §7.4: allocate `nr` -> format -> sign -> render -> append -> project). U-4 owns that
 * path and does not exist yet, so this file hand-builds the value object the renderer will be
 * handed, and hand-writes the rows the store tests need. It allocates no number, signs nothing,
 * and chains nothing — the signatures below are literal strings, not products of `src/format` or
 * of U-2's signer.
 *
 * When U-4 lands, this fixture should NOT become the finalisation path. It should stay a fixture,
 * so that a U-5 regression is still a U-5 test failure and not a U-4 one.
 */
import { migrate } from '../../db/migrate';
import {
  asConsecutiveNumber,
  asTransId,
  type CurrencyCode,
} from '../../src/contract/types';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import { resetPublicSchema } from '../support/reset-schema';
import {
  RENDERER_VERSION,
  type ReceiptLine,
  type ReceiptPayment,
  type ReceiptSource,
} from '../../src/receipt/render';

export const DKK = 'DKK' as CurrencyCode;

/** A stable row graph. Fixed uuids so a golden file stays golden. */
export const ID = {
  company: '018f5f6e-0005-7000-8000-000000000001',
  location: '018f5f6e-0005-7000-8000-000000000002',
  register: '018f5f6e-0005-7000-8000-000000000003',
  employee: '018f5f6e-0005-7000-8000-000000000004',
  signingKey: '018f5f6e-0005-7000-8000-000000000005',
  chainSegment: '018f5f6e-0005-7000-8000-000000000006',
} as const;

/** A signature-shaped constant. Not produced by U-2's signer — this unit does not sign. */
export const FIXTURE_SIGNATURE =
  'S0lHTkFUVVJFLUZJWFRVUkUtVEhJUy1JUy1OT1QtQS1SRUFMLU9DRVMzLVNJR05BVFVSRQ==';

export const VAT_25 = { label: 'Moms 25%', rate: '25%', code: 'DK-STD' } as const;
export const VAT_20 = { label: 'Moms 20%', rate: '20%', code: 'DK-STD' } as const;

export function line(overrides: Partial<ReceiptLine> = {}): ReceiptLine {
  return {
    nr: '1',
    lineId: 'L1',
    lineType: 'sale',
    description: 'Kaffe, stor',
    amntTp: 'C',
    lineAmntInMinor: 5000n,
    lineAmntExMinor: 4000n,
    qnt: '2.000000',
    artId: 'ART-100',
    taxRule: VAT_25,
    ...overrides,
  };
}

export function payment(overrides: Partial<ReceiptPayment> = {}): ReceiptPayment {
  return {
    // The tender's ordinal in the SAF-T `payment` sequence, and the renderer's ordering key (D-92).
    // A test with more than one tender must give each its own, exactly as the schema's
    // `UNIQUE (transaction_id, nr)` would demand.
    nr: '1',
    paymentType: '101',
    label: 'Kontant',
    amountMinor: 5000n,
    empId: '1002',
    ...overrides,
  };
}

/** The canonical signed-but-unpersisted transaction the golden file is rendered from. */
export function source(overrides: Partial<ReceiptSource> = {}): ReceiptSource {
  return {
    seller: { cvr: '12345678', name: 'Café Nordstjernen', locationName: 'Nørrebro' },
    register: { registerId: '123.45678-A' },
    nr: asConsecutiveNumber('1'),
    transId: asTransId('018f5f6e-0005-7000-8000-0000000000aa'),
    transType: 'sale',
    transDate: '2026-10-25',
    transTime: '12:34:56',
    empId: '1002',
    currency: DKK,
    amntTp: 'C',
    transAmntInMinor: 5000n,
    transAmntExMinor: 4000n,
    voidTransaction: false,
    trainingId: false,
    signature: FIXTURE_SIGNATURE,
    previousSignature: '0',
    lines: [line()],
    payments: [payment()],
    ...overrides,
  };
}

/**
 * The two sources the committed golden files are rendered from.
 *
 * They live here rather than inside the test so that the golden regenerator and the assertion read
 * the SAME definition. A golden file whose input drifts proves nothing.
 */
export const GOLDEN: ReadonlyArray<{ readonly name: string; readonly source: ReceiptSource }> = [
  { name: 'sale', source: source() },
  {
    name: 'return-mixed',
    source: source({
      amntTp: 'D',
      transType: 'return',
      nr: asConsecutiveNumber('4711'),
      voidTransaction: true,
      trainingId: true,
      correctionKind: 'partial_refund',
      correctsTransactionNr: '17',
      transAmntInMinor: 2500n,
      transAmntExMinor: 2000n,
      lines: [
        line({ amntTp: 'D' }),
        line({
          nr: '10',
          lineId: 'L10',
          description: 'Kanelsnegl med en usædvanligt lang varebeskrivelse',
          amntTp: 'C',
          lineAmntInMinor: 2500n,
          lineAmntExMinor: 2000n,
          qnt: '1.500000',
          artId: 'ART-200',
          taxRule: VAT_25,
        }),
        line({
          nr: '2',
          lineId: 'L2',
          description: undefined,
          amntTp: 'C',
          lineAmntInMinor: 1200n,
          lineAmntExMinor: 1000n,
          qnt: undefined,
          artId: 'ART-300',
          taxRule: { label: 'Moms 20%', rate: '20%', code: 'DK-RED' },
        }),
      ],
      payments: [
        payment({
          nr: '1',
          amountMinor: 2500n,
          curCode: 'EUR',
          exchRt: '7.460000',
          digitalPaymentRef: 'MP-9988',
        }),
        payment({ nr: '2', paymentType: '102', label: 'Dankort', amountMinor: 2500n }),
      ],
    }),
  },
];

// ---------------------------------------------------------------------------
// Database fixtures. `rendered_receipt.transaction_id` is a foreign key to
// `journal_transaction (id)`, so the store tests need a real row graph.
// ---------------------------------------------------------------------------

const drivers: DbDriver[] = [];

/**
 * ✅ D-13 CLOSED by U-S1: the reset now goes through `tests/support/reset-schema.ts`, which refuses
 * to drop a schema in a database it cannot vouch for. This comment used to warn that the unguarded
 * `DROP SCHEMA public CASCADE` here was a known, logged defect.
 */
export async function migratedDb(): Promise<DbDriver> {
  const db = await createDb();
  drivers.push(db);
  // GUARDED (D-13, R-3): asks this connection what it is, and refuses unless it is PGlite,
  // its current_database() is a test database, or the opt-in is exactly 1. See
  // `tests/support/reset-schema.ts`.
  await resetPublicSchema(db);
  await migrate(db);
  return db;
}

export async function closeDbs(): Promise<void> {
  while (drivers.length > 0) {
    await drivers.pop()?.close();
  }
}

export async function seed(db: Db): Promise<void> {
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
    ID.company,
    '12345678',
    'Café Nordstjernen',
  ]);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [
    ID.location,
    ID.company,
    'Nørrebro',
  ]);
  await db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, $4, $5)`,
    [ID.register, ID.company, ID.location, '123.45678-A', 'SN-0001'],
  );
  await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1, $2, $3)', [
    ID.employee,
    ID.company,
    '1002',
  ]);
  await db.query(
    `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from)
     VALUES ($1, $2, $3, 'v1', '-----BEGIN CERTIFICATE-----fixture-----END CERTIFICATE-----', now())`,
    [ID.signingKey, ID.company, ID.register],
  );
  await db.query(
    `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
     VALUES ($1, $2, $3, $4, '0', now())`,
    [ID.chainSegment, ID.company, ID.register, ID.signingKey],
  );
}

/**
 * Row ids for lines and payments. A monotonic counter, not a hash of the transaction id: two
 * transactions whose ids differ only in their last characters would otherwise collide.
 *
 * These ids never reach the rendered bytes — a line is displayed by its `nr`, `line_id` and
 * `art_id` — so the counter's non-determinism across runs cannot affect a golden file.
 */
let rowCounter = 0;
function nextRowId(): string {
  rowCounter += 1;
  return `018f5f6e-0005-7000-8000-9${rowCounter.toString(16).padStart(11, '0')}`;
}

export interface AppendedTransaction {
  readonly transactionId: string;
  readonly source: ReceiptSource;
}

/**
 * Writes one journal event + transaction, with `receipt_digest` supplied AT INSERT TIME.
 *
 * That last part is the whole of D-14 in one statement: the digest is an APPEND-TIME INPUT. There
 * is no `UPDATE journal_transaction SET receipt_digest = ...` anywhere in this repository, and
 * there must never be one — AC-1 forbids it and U-1's guard refuses it at runtime.
 */
export async function appendTransaction(
  db: Db,
  options: {
    readonly suffix: string;
    /** Defaults to the value object's own `nr`, so a round trip cannot disagree with itself. */
    readonly nr?: string;
    /**
     * `null` writes a transaction with NO digest and no version: the pre-U-5 shape, and the only
     * state in which `verifyStoredReceipt` answers `'nothing-to-compare'` (D-86).
     */
    readonly digest: string | null;
    /**
     * The `RENDERER_VERSION` the digest belongs to (D-76, migration `0002` §8). Defaults to the
     * current one. The schema requires it and the digest to be null together, so a fixture cannot
     * write a digest with no version attached — which is the state that made `verifyStoredReceipt`
     * report genuine documents as tampered.
     */
    readonly rendererVersion?: string;
    readonly source: ReceiptSource;
    readonly previousSignature?: string;
    readonly signature?: string;
  },
): Promise<AppendedTransaction> {
  const id = `018f5f6e-0005-7000-8000-0000000${options.suffix.padStart(5, '0')}`;
  await db.query(
    `INSERT INTO journal_event (event_id, company_id, cash_register_id, event_type, occurred_at, payload, schema_version)
     VALUES ($1, $2, $3, 'sale.finalised', now(), '{}'::jsonb, 1)`,
    [id, ID.company, ID.register],
  );
  await db.query(
    // `training_id` is supplied explicitly because migration `0002` §6 makes it `boolean NOT NULL`
    // with NO `DEFAULT` — deliberately, so that "this was not a training transaction" is a claim a
    // writer makes rather than one the schema makes on its behalf.
    `INSERT INTO journal_transaction (
        id, event_id, company_id, cash_register_id, nr, trans_id, trans_type,
        trans_date, trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor,
        currency, amnt_tp, training_id, signature, previous_signature, signed_message,
        signing_key_id, chain_segment_id, receipt_digest, receipt_renderer_version, finalised_at)
     VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, false, $14, $15,
             'fixture-signed-message', $16, $17, $18, $19, now())`,
    [
      id,
      ID.company,
      ID.register,
      options.nr ?? options.source.nr,
      // `trans_id` is CLIENT-minted and lives on the value object (CONTRACT §2). Taking it from
      // the source rather than reusing the row id is what lets a rebuild-and-re-render round trip
      // reproduce the original bytes.
      options.source.transId,
      options.source.transType,
      options.source.transDate,
      options.source.transTime,
      options.source.empId,
      options.source.transAmntInMinor,
      options.source.transAmntExMinor,
      options.source.currency,
      options.source.amntTp,
      // Default to the value object's OWN signature trail. A fixture whose stored signature
      // differs from the one the receipt was rendered with would make every round-trip
      // comparison fail for a reason that has nothing to do with the renderer.
      options.signature ?? options.source.signature,
      options.previousSignature ?? options.source.previousSignature,
      ID.signingKey,
      ID.chainSegment,
      options.digest,
      options.digest === null ? null : (options.rendererVersion ?? RENDERER_VERSION),
    ],
  );
  return { transactionId: id, source: options.source };
}

/**
 * Writes the transaction's payments.
 *
 * ✅ `transaction_payment` now HAS a business key — `(transaction_id, nr)`, added by migration
 * `0002` §2 (D-21) — so the row id no longer has to be deterministic. `nr` is the value object's
 * own `payment.nr` (D-92). It used to be the array position, which only coincided with the tender's
 * identity for as long as the renderer ignored `nr`.
 */
export async function appendPayments(
  db: Db,
  transactionId: string,
  payments: readonly ReceiptPayment[],
): Promise<void> {
  for (const p of payments) {
    await db.query(
      `INSERT INTO transaction_payment (
          id, transaction_id, nr, payment_type, amount_minor, emp_id, cur_code, exch_rt, digital_payment_ref)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        nextRowId(),
        transactionId,
        p.nr,
        p.paymentType,
        p.amountMinor,
        p.empId,
        p.curCode ?? null,
        p.exchRt ?? null,
        p.digitalPaymentRef ?? null,
      ],
    );
  }
}

/** Writes the transaction's lines. Kept separate so a test can vary them independently. */
export async function appendLines(
  db: Db,
  transactionId: string,
  lines: readonly ReceiptLine[],
): Promise<void> {
  for (const l of lines) {
    await db.query(
      `INSERT INTO transaction_line (
          id, transaction_id, nr, line_id, line_type, line_amnt_in_minor, line_amnt_ex_minor,
          amnt_tp, art_id, description, qnt, tax_rule)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)`,
      [
        nextRowId(),
        transactionId,
        l.nr,
        l.lineId,
        l.lineType,
        l.lineAmntInMinor,
        l.lineAmntExMinor,
        l.amntTp,
        l.artId ?? null,
        // The nature of the goods, in words (D-44/D-53, migration `0002` §3). Before that column
        // existed this value was dropped on the floor here, which is why the AC-3 round trip could
        // only close for a receipt carrying no item names at all.
        l.description ?? null,
        l.qnt ?? null,
        JSON.stringify(l.taxRule),
      ],
    );
  }
}
