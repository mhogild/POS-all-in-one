/**
 * Fixtures for U-1's tests. Not a test file itself — `vitest.config.ts` collects `*.test.ts` only.
 *
 * Runs against whichever driver `DATABASE_URL` selects (P-D2): PGlite locally, real Postgres 17 in
 * CI. Same file, both legs. The dimension rows below are the minimum graph a `journal_event` and a
 * `journal_transaction` need to exist at all, so every assertion is made against real rows.
 */
import { migrate } from '../../db/migrate';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import { resetPublicSchema } from '../support/reset-schema';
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

const openDrivers: DbDriver[] = [];

export async function migratedDb(): Promise<DbDriver> {
  const db = await createDb();
  openDrivers.push(db);
  // On the Postgres leg the database is shared across the run, so every test starts from a known
  // empty schema. On PGlite this is a no-op against a brand-new in-process database.
  // GUARDED (D-13, R-3): asks this connection what it is, and refuses unless it is PGlite,
  // its current_database() is a test database, or the opt-in is exactly 1. See
  // `tests/support/reset-schema.ts`.
  await resetPublicSchema(db);
  await migrate(db);
  await seed(db);
  return db;
}

export async function closeAll(): Promise<void> {
  while (openDrivers.length > 0) {
    await openDrivers.pop()?.close();
  }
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
  await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1, $2, $3)', [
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
  return {
    eventId: eventId('a1'),
    companyId: ID.company,
    locationId: ID.location,
    cashRegisterId: ID.register,
    employeeId: ID.employee,
    eventType: 'sale.finalised',
    occurredAt: new Date('2026-10-25T01:30:00.000Z'),
    payload: { lines: 1 },
    schemaVersion: 1,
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
