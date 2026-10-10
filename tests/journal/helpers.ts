/**
 * Fixtures for U-1's tests. Not a test file itself — `vitest.config.ts` collects `*.test.ts` only.
 *
 * Runs against whichever driver `DATABASE_URL` selects (P-D2): PGlite locally, real Postgres 17 in
 * CI. Same file, both legs. The dimension rows below are the minimum graph a `journal_event` and a
 * `journal_transaction` need to exist at all, so every assertion is made against real rows.
 */
import type { Db, DbDriver } from '../../src/db/port';
import { closeTestHandles, freshTestDb } from '../support/db-handles';
import {
  asConsecutiveNumber,
  asEventId,
  asPaymentType,
  asTransId,
  CHAIN_HEAD_SEED,
  type CurrencyCode,
  type EventId,
} from '../../src/contract/types';
import type {
  JournalEventInput,
  JournalTransactionInput,
  TransactionLineInput,
  TransactionPaymentInput,
} from '../../src/journal/repository';

export const ID = {
  company: '018f6a00-0000-7000-8000-000000000001',
  location: '018f6a00-0000-7000-8000-000000000002',
  register: '018f6a00-0000-7000-8000-000000000003',
  employee: '018f6a00-0000-7000-8000-000000000004',
  signingKey: '018f6a00-0000-7000-8000-000000000005',
  chainSegment: '018f6a00-0000-7000-8000-000000000006',
} as const;

/** `CurrencyCode` is branded but `src/contract/types.ts` ships no `asCurrencyCode`. See the report. */
export const DKK = 'DKK' as CurrencyCode;

export function eventId(suffix: string): EventId {
  return asEventId(`018f6a00-0000-7000-8000-0000000${suffix.padStart(5, '0')}`);
}

/**
 * A reset, migrated, seeded database, returned as the APP handle (`pos_app` on the Postgres leg).
 * The reset and migration run on the owner handle (`tests/support/db-handles.ts`); the guarded reset
 * (D-13, R-3) still asks the connection what it is before dropping anything. Seeding runs as the
 * app: the privilege matrix (AC-O4-7) grants it INSERT on every table seeded here.
 */
export async function migratedDb(): Promise<DbDriver> {
  const { app } = await freshTestDb();
  await seed(app);
  return app;
}

export async function closeAll(): Promise<void> {
  await closeTestHandles();
}

export async function seed(db: Db): Promise<void> {
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
    ID.company,
    '12345678',
    'Test Café',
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
  await db.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, $3, 'Test', 'Medarbejder-' || $3::text)`, [
    ID.employee,
    ID.company,
    '1002',
  ]);
  await db.query(
    `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from)
     VALUES ($1, $2, $3, 'v1', '-----BEGIN CERTIFICATE-----test-----END CERTIFICATE-----', now())`,
    [ID.signingKey, ID.company, ID.register],
  );
  await db.query(
    `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
     VALUES ($1, $2, $3, $4, $5, now())`,
    [ID.chainSegment, ID.company, ID.register, ID.signingKey, CHAIN_HEAD_SEED],
  );
}

export function anEvent(overrides: Partial<JournalEventInput> = {}): JournalEventInput {
  const eventType = overrides.eventType ?? 'sale.finalised';
  return {
    eventId: eventId('a1'),
    companyId: ID.company,
    locationId: ID.location,
    cashRegisterId: ID.register,
    employeeId: ID.employee,
    eventType,
    occurredAt: new Date('2026-10-25T01:30:00.000Z'),
    payload: { lines: 1 },
    schemaVersion: 1,
    // NOT NULL since item 16 S-U-6 (F-9). A production writer stores the event type verbatim
    // (`finalise.ts`, O-20), so the fixture does the same unless the test overrides it.
    saftEventType: eventType,
    ...overrides,
  };
}

export function aTransaction(
  overrides: Partial<JournalTransactionInput> = {},
): JournalTransactionInput {
  const id = overrides.id ?? eventId('a1');
  return {
    id,
    eventId: eventId('a1'),
    companyId: ID.company,
    cashRegisterId: ID.register,
    nr: asConsecutiveNumber('1'),
    transId: asTransId(id),
    transType: 'sale',
    // The Danish DST fallback date, deliberately: the local rendering must survive it verbatim.
    transDate: '2026-10-25',
    transTime: '02:30:00',
    empId: '1002',
    transAmntInMinor: 5000n,
    transAmntExMinor: 4000n,
    currency: DKK,
    amntTp: 'C',
    // Both statutory Flags are STATED by the fixture, never left for the write path to assume
    // (N-1): `appendTransaction` requires them and throws on anything but a boolean.
    voidTransaction: false,
    trainingId: false,
    signature: 'sig-1',
    previousSignature: CHAIN_HEAD_SEED,
    signedMessage: '0;1;…',
    signingKeyId: ID.signingKey,
    chainSegmentId: ID.chainSegment,
    finalisedAt: new Date('2026-10-25T01:30:01.000Z'),
    ...overrides,
  };
}

export function aLine(overrides: Partial<TransactionLineInput> = {}): TransactionLineInput {
  return {
    id: eventId('b1'),
    transactionId: eventId('a1'),
    nr: '1',
    lineId: 'L1',
    lineType: 'article',
    lineAmntInMinor: 5000n,
    lineAmntExMinor: 4000n,
    amntTp: 'C',
    artId: 'COFFEE',
    // R-03's statement of the nature of the goods, in words (D-44/D-53). The fixture carries one so
    // that the default row exercises the column rather than only its NULL fallback.
    description: 'Kaffe, stor',
    qnt: '1.000000',
    taxRule: { rate: 25, basis: 'standard' },
    ...overrides,
  };
}

export function aPayment(overrides: Partial<TransactionPaymentInput> = {}): TransactionPaymentInput {
  return {
    id: eventId('c1'),
    transactionId: eventId('a1'),
    // The tender's ordinal in the SAF-T `payment` sequence, and the replay conflict key (D-21).
    nr: '1',
    // The authority sample's own paymentType — a POINTER (`basicID`), not a 12xxx code.
    paymentType: asPaymentType('101'),
    saftPredefinedBasicId: '12001',
    amountMinor: 5000n,
    empId: '1002',
    ...overrides,
  };
}
