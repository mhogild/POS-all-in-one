/**
 * Fixtures for U-4b's finalisation tests. Not a test file — `vitest.config.ts` collects
 * `*.test.ts` only.
 *
 * ⚠️ *** THIS IS U-4b's REAL FINALISATION PATH, NOT A STAND-IN. *** `tests/receipt/fixture.ts` and
 * `tests/signing/helpers/journal-fixture.ts` both carry a banner saying *"THIS IS NOT U-4's
 * FINALISATION"*, and they still are not: they assemble rows by hand. Everything here goes through
 * `finaliseSale`, and the only things it fakes are the two things the brief says are injected — the
 * clock and the key provider.
 *
 * Runs on whichever driver `DATABASE_URL` selects (P-D2): PGlite locally, real Postgres 17 in CI.
 * Same file, both legs. **The Postgres leg is the proof** (D-91): PGlite is PostgreSQL 18.3 and is
 * single-connection, so concurrency and transaction-visibility claims are Postgres-only.
 *
 * ⚠️ **No key material touches the filesystem** (PLAN §6 U-2, RESEARCH R-3). Every certificate here
 * is generated in memory by `tests/signing/helpers/dev-certificates.ts` and dies with the process.
 * `src/core` never sees a private key: it takes `deps.signerFor(tx)` and nothing else.
 */
import { randomUUID } from 'node:crypto';

import {
  asEventId,
  asPaymentType,
  asTransId,
  type CurrencyCode,
  type EventId,
} from '../../src/contract/types';
import type { FinaliseDeps, FinalisationSigner, FinaliseSaleInput } from '../../src/core/finalise';
import { buildTaxRule } from '../../src/core/tax';
import { createCounterAllocator } from '../../src/numbering/counter-allocator';
import type { Db, DbDriver } from '../../src/db/port';
import { DevKeySigningDriver } from '../../src/signing/dev-key-driver';
import { DbSigningKeyStore, InMemoryPrivateKeyProvider } from '../../src/signing/key-store';
import { generateDevKeyPair, DN, sharedDevKeys, type DevKeyPair } from '../signing/helpers/dev-certificates';
import { closeTestHandles, freshTestDb } from '../support/db-handles';

/** Which leg this run is on. Printed by the tests whose claims are leg-specific (D-10, D-91). */
export const LEG = process.env['DATABASE_URL'] === undefined ? 'PGlite' : 'Postgres';

export const ID = {
  company: '018f7b00-0004-7000-8000-000000000001',
  location: '018f7b00-0004-7000-8000-000000000002',
  register: '018f7b00-0004-7000-8000-000000000003',
  registerB: '018f7b00-0004-7000-8000-000000000013',
  employee: '018f7b00-0004-7000-8000-000000000004',
  signingKey: '018f7b00-0004-7000-8000-000000000005',
  signingKeyB: '018f7b00-0004-7000-8000-000000000015',
} as const;

export const CVR = '12345678';
export const REGISTER_ID = '123.45678-A';
export const REGISTER_ID_B = '123.45678-B';
export const SELLER_NAME = 'Café Nordstjernen';
export const LOCATION_NAME = 'Nørrebro';
/** `employee.created_at` of `1002` — fixed, before every test window (S-U-5 review). */
export const EMPLOYEE_CREATED_AT = '2026-05-01T08:00:00Z';
export const KEY_VERSION = 'dev-1';
export const DKK = 'DKK' as CurrencyCode;

/**
 * A FIXED clock. `DbSigningKeyStore.resolveCurrent` filters on `valid_from <= now`, so with
 * `new Date()` the answer to "which key resolved?" would depend on the runner's wall clock — and
 * several tests here exist to answer exactly that (O-22). Every `valid_from` below sits before it.
 */
export const FIXED_NOW = new Date('2026-06-01T12:00:00.000Z');

/**
 * A certificate whose `organizationIdentifier` is a **bare 8-digit CVR that is not the café's**.
 *
 * ⚠️ This is the shape AC-10 / **O-2** needs, and `sharedDevKeys()` cannot provide it: its
 * certificates carry `NTRDK-99999999`, which `COMPANY_IDENT_PATTERN` (`^\d{8}$`) would reject on
 * sight. A *collapsed* `companyIdent` only goes undetected when the value taken from the certificate
 * is itself eight digits — so that is what this certificate carries, and the test asserts field 11
 * of the signed message is `company.cvr` and not this.
 */
export const CERTIFICATE_CVR = '87654321';

let cachedKey: DevKeyPair | undefined;

export function devKey(): DevKeyPair {
  cachedKey ??= generateDevKeyPair({
    subject: [
      [DN.country, 'DK'],
      [DN.organisation, 'U-4b Dev Leverandoer ApS'],
      [DN.commonName, 'U-4B-DEV-KEY'],
      // Eight bare digits, deliberately: see CERTIFICATE_CVR.
      [DN.organizationIdentifier, CERTIFICATE_CVR],
    ],
    serialNumber: 41,
  });
  return cachedKey;
}

/** A second, DIFFERENT key — for the rotation tests (O-22) and register B (O-23). */
export function otherDevKey(): DevKeyPair {
  return sharedDevKeys().tenantB;
}

export const privateKeys = new InMemoryPrivateKeyProvider();

/**
 * §2.0, verbatim: a **factory over `tx`**, never a signer built once over the driver handle.
 *
 * S-3 (D-95) measured what the alternative does: PGlite HANGS, and real Postgres signs silently
 * with the previously committed key version.
 */
export function signerFor(clock: () => Date = () => FIXED_NOW): (tx: Db) => FinalisationSigner {
  return (tx: Db): FinalisationSigner => {
    // ONE store, bound to `tx`, behind both the driver and the `byId` lookup — so the key the row
    // names is read from the same snapshot the signature was made in.
    const keys = new DbSigningKeyStore(tx, clock);
    const driver = new DevKeySigningDriver(keys, privateKeys);
    return {
      resolve: (companyId, registerId) => driver.resolve(companyId, registerId),
      sign: (companyId, registerId, message) => driver.sign(companyId, registerId, message),
      currentKeyId: (companyId, registerId) => driver.currentKeyId(companyId, registerId),
      // `DevKeySigningDriver` does not expose this, and it is U-2's file — not U-4b's to widen. The
      // composition happens HERE, at the wiring, which is exactly where `FinalisationSigner` is
      // meant to be satisfied: `src/core` declares the capability and constructs none of it.
      byId: (signingKeyId) => keys.byId(signingKeyId),
    };
  };
}

export function deps(overrides: Partial<FinaliseDeps> = {}): FinaliseDeps {
  return {
    allocator: createCounterAllocator(),
    signerFor: signerFor(),
    now: () => FIXED_NOW,
    ...overrides,
  };
}

export interface SeedOptions {
  /** Install a second register (and its own key) for the two-register concurrency test. */
  readonly withSecondRegister?: boolean;
  /** Skip the `signing_key` row entirely — for the "no key for this register" refusals. */
  readonly withoutSigningKey?: boolean;
}

/** The dimension graph a finalisation needs. **No `chain_segment`** — `finaliseSale` opens the first. */
export async function seed(db: Db, options: SeedOptions = {}): Promise<void> {
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
    ID.company,
    CVR,
    SELLER_NAME,
  ]);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [
    ID.location,
    ID.company,
    LOCATION_NAME,
  ]);
  await db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, $4, $5)`,
    [ID.register, ID.company, ID.location, REGISTER_ID, 'SN-0001'],
  );
  // A FIXED entry instant (SAF-T dateOfEntry/timeOfEntry, D-450) before every test window, so an export
  // that emits this employee is byte-stable across runs (item 16 S-U-5 review). Copenhagen: 2026-05-01 10:00:00.
  await db.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, created_at)
     VALUES ($1, $2, $3, 'Test', 'Medarbejder-' || $3::text, $4)`,
    [ID.employee, ID.company, '1002', EMPLOYEE_CREATED_AT],
  );
  if (options.withSecondRegister === true) {
    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1, $2, $3, $4, $5)`,
      [ID.registerB, ID.company, ID.location, REGISTER_ID_B, 'SN-0002'],
    );
  }
  if (options.withoutSigningKey === true) return;

  await installSigningKey(db, {
    id: ID.signingKey,
    cashRegisterId: ID.register,
    keyVersion: KEY_VERSION,
    key: devKey(),
    validFrom: '2024-01-01T00:00:00Z',
  });
  if (options.withSecondRegister === true) {
    await installSigningKey(db, {
      id: ID.signingKeyB,
      cashRegisterId: ID.registerB,
      keyVersion: KEY_VERSION,
      key: devKey(),
      validFrom: '2024-01-01T00:00:00Z',
    });
  }
}

/** Installs the PUBLIC half in `signing_key` and the private half in memory, never on disk. */
export async function installSigningKey(
  db: Db,
  options: {
    id: string;
    cashRegisterId: string;
    keyVersion: string;
    key: DevKeyPair;
    validFrom: string;
    validTo?: string;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO signing_key
         (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      options.id,
      ID.company,
      options.cashRegisterId,
      options.keyVersion,
      options.key.certificatePem,
      new Date(options.validFrom),
      options.validTo === undefined ? null : new Date(options.validTo),
    ],
  );
  privateKeys.set(ID.company, options.cashRegisterId, options.keyVersion, options.key.privateKeyPem);
}

/**
 * A migrated, seeded database.
 *
 * On the Postgres leg the database is shared across the whole run, so every call starts from a
 * known-empty schema; on PGlite every fresh handle is already a brand-new in-process database. The reset
 * is GUARDED (D-13, R-3): it asks the connection what it is and refuses anything that is not PGlite,
 * a test database, or an explicit opt-in.
 */
export async function migratedDb(options: SeedOptions = {}): Promise<DbDriver> {
  // Reset + migrate on the OWNER handle; the test runs as the APP (pos_app on Postgres).
  // The reset is GUARDED (D-13, R-3). See `tests/support/db-handles.ts`.
  const { app: db } = await freshTestDb();
  await seed(db, options);
  return db;
}

export async function closeAll(): Promise<void> {
  await closeTestHandles();
}

/**
 * A uuid v7-shaped id whose last digits are `suffix`, so a failure names the sale it came from.
 *
 * The HEX guard is not decoration: `event_id` is a `uuid` column, and a suffix like `'t1'` produced
 * `invalid input syntax for type uuid` from inside PGlite's wasm — a stack trace that names the
 * parser and not the test. Refused here, by name.
 */
export function eventId(suffix: string): EventId {
  if (!/^[0-9a-f]{1,5}$/.test(suffix)) {
    throw new Error(`eventId: ${JSON.stringify(suffix)} is not 1-5 lowercase hex digits`);
  }
  return asEventId(`018f7b00-0004-7000-8000-0000000${suffix.padStart(5, '0')}`);
}

export const STANDARD_RATE = buildTaxRule({ label: 'Moms 25%', rateBasisPoints: 2500n });

/**
 * One 125,00 kr coffee at 25 % VAT, paid in cash. The amounts are exact: 100,00 ex + 25,00 moms.
 *
 * Overrides are shallow, so a test that wants different lines passes the whole array — which is what
 * makes each test's data visible in the test rather than buried in a merge here.
 */
export function aSale(overrides: Partial<FinaliseSaleInput> = {}): FinaliseSaleInput {
  const id = overrides.eventId ?? eventId('a1');
  return {
    eventId: id,
    // The same 36-character uuid, deliberately re-branded rather than re-used: `EventId` and
    // `TransId` are not interchangeable (§4.1, O-16), and `String()` is the one place this fixture
    // crosses between them.
    transId: asTransId(String(id)),
    companyId: ID.company,
    cashRegisterId: ID.register,
    employeeId: ID.employee,
    empId: '1002',
    occurredAt: new Date('2026-06-01T10:15:30.000Z'),
    currency: DKK,
    transAmntInMinor: 12_500n,
    transAmntExMinor: 10_000n,
    trainingId: false,
    voidTransaction: false,
    lines: [
      {
        nr: '1',
        lineId: 'L1',
        lineType: 'article',
        description: 'Kaffe, stor',
        lineAmntInMinor: 12_500n,
        lineAmntExMinor: 10_000n,
        qnt: '1.000000',
        artId: 'COFFEE',
        taxRule: STANDARD_RATE,
      },
    ],
    payments: [
      {
        nr: '1',
        paymentType: asPaymentType('101'),
        saftPredefinedBasicId: '12001',
        amountMinor: 12_500n,
        empId: '1002',
        label: 'Kontant',
      },
    ],
    ...overrides,
  };
}

/** A fresh uuid, for the tests that need one and do not care which. */
export const uuid = (): string => randomUUID();
