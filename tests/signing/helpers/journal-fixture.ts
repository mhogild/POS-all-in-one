/**
 * A minimal journal harness for U-2's chain tests.
 *
 * *** THIS IS NOT U-4's FINALISATION. *** U-4 owns `src/core/finalise.ts` and the real ordering
 * (allocate `nr` -> format -> sign -> append -> project, in one transaction). What this helper
 * does is the narrow slice U-2 needs to produce REAL chains against the REAL schema: it formats
 * with the real `canonicalMessage`, signs with the real `DevKeySigningDriver`, and writes rows the
 * real constraints have to accept. `nr` is handed in by the test rather than allocated, because
 * allocation is U-3's unit and borrowing it here would couple two parallel units.
 */
import { randomUUID } from 'node:crypto';
import { asConsecutiveNumber, asTransId } from '../../../src/contract/types';
import { canonicalMessage } from '../../../src/format/canonical';
import type { Db } from '../../../src/db/port';
import { chainTipSignature } from '../../../src/signing/chain';
import { DevKeySigningDriver } from '../../../src/signing/dev-key-driver';
import { DbSigningKeyStore, InMemoryPrivateKeyProvider } from '../../../src/signing/key-store';
import type { DevKeyPair } from './dev-certificates';

export interface TenantFixture {
  readonly companyId: string;
  readonly cvr: string;
  readonly locationId: string;
  readonly employeeId: string;
  readonly empId: string;
}

export interface RegisterFixture {
  readonly cashRegisterId: string;
  readonly registerId: string;
  readonly signingKeyId: string;
  readonly keyVersion: string;
  readonly chainSegmentId: string;
}

/** Creates a company, one location and one employee. */
export async function createTenant(
  db: Db,
  options: { cvr: string; name?: string; empId?: string },
): Promise<TenantFixture> {
  const companyId = randomUUID();
  const locationId = randomUUID();
  const employeeId = randomUUID();
  const empId = options.empId ?? '1003';

  await db.query(`INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)`, [
    companyId,
    options.cvr,
    options.name ?? `Cafe ${options.cvr}`,
  ]);
  await db.query(`INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)`, [
    locationId,
    companyId,
    'Main',
  ]);
  await db.query(`INSERT INTO employee (id, company_id, emp_id, name, first_name, sur_name) VALUES ($1, $2, $3, $4, 'Test', 'Medarbejder-' || $3::text)`, [
    employeeId,
    companyId,
    empId,
    'Test Employee',
  ]);

  return { companyId, cvr: options.cvr, locationId, employeeId, empId };
}

/**
 * Creates a cash register, installs a signing key for it, and opens its first chain segment.
 *
 * The segment seeds with `seedSignature`, defaulting to the literal `'0'` of AC-6. A test that
 * wants to exercise the U16 "continue across rotation" reading passes the previous segment's last
 * signature instead — the schema forecloses neither, and neither does this helper.
 */
export async function createRegister(
  db: Db,
  tenant: TenantFixture,
  keys: InMemoryPrivateKeyProvider,
  options: {
    registerId: string;
    keyPair: DevKeyPair;
    keyVersion?: string;
    seedSignature?: string;
    validFrom?: Date;
    validTo?: Date | null;
  },
): Promise<RegisterFixture> {
  const cashRegisterId = randomUUID();
  const signingKeyId = randomUUID();
  const chainSegmentId = randomUUID();
  const keyVersion = options.keyVersion ?? 'dev-1';
  const validFrom = options.validFrom ?? new Date('2020-01-01T00:00:00Z');

  await db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      cashRegisterId,
      tenant.companyId,
      tenant.locationId,
      options.registerId,
      // J-06 (b) — the statutory system serial number. A DIFFERENT identifier from `register_id`,
      // never signed, and deliberately given a visibly different value here so a test that
      // confused the two would fail rather than coincidentally pass.
      `SYS-SERIAL-${options.registerId}`,
    ],
  );

  await db.query(
    `INSERT INTO signing_key
       (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      signingKeyId,
      tenant.companyId,
      cashRegisterId,
      keyVersion,
      options.keyPair.certificatePem,
      validFrom,
      options.validTo ?? null,
    ],
  );

  // The private half goes to the in-memory provider and NOWHERE else. It is never written to the
  // database, never to a file, and it dies with this process.
  keys.set(tenant.companyId, cashRegisterId, keyVersion, options.keyPair.privateKeyPem);

  await db.query(
    `INSERT INTO chain_segment
       (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      chainSegmentId,
      tenant.companyId,
      cashRegisterId,
      signingKeyId,
      options.seedSignature ?? '0',
      validFrom,
    ],
  );

  return {
    cashRegisterId,
    registerId: options.registerId,
    signingKeyId,
    keyVersion,
    chainSegmentId,
  };
}

export interface RecordedTransaction {
  readonly transactionId: string;
  readonly nr: string;
  readonly transId: string;
  readonly signedMessage: string;
  readonly signature: string;
  readonly previousSignature: string;
}

/**
 * Formats, signs and appends one transaction — the real formatter and the real signer.
 *
 * The predecessor comes from `chainTipSignature`, i.e. from the chain itself, so a test cannot
 * accidentally build a chain that only looks sound because the helper told it what to point at.
 */
export async function recordTransaction(
  db: Db,
  signer: DevKeySigningDriver,
  tenant: TenantFixture,
  register: RegisterFixture,
  options: {
    nr: string;
    transType?: string;
    transDate?: string;
    transTime?: string;
    amountInMinor?: bigint;
    amountExMinor?: bigint;
    amntTp?: 'C' | 'D';
  },
): Promise<RecordedTransaction> {
  const previousSignature = await chainTipSignature(db, register.chainSegmentId);

  const transactionId = randomUUID();
  const eventId = randomUUID();
  const transId = randomUUID();
  const transDate = options.transDate ?? '2024-01-29';
  const transTime = options.transTime ?? '23:59:59';
  const amountInMinor = options.amountInMinor ?? 125_000n;
  const amountExMinor = options.amountExMinor ?? 100_000n;

  const signedMessage = canonicalMessage({
    previousSignature,
    nr: asConsecutiveNumber(options.nr),
    transId: asTransId(transId),
    transType: options.transType ?? 'CASHSAL',
    transDate,
    transTime,
    empId: tenant.empId,
    transAmntIn: amountInMinor,
    transAmntEx: amountExMinor,
    registerId: register.registerId,
    // THE CAFÉ's CVR — not the identity in the certificate that signs it (AC-10).
    companyIdent: tenant.cvr,
  });

  const issued = await signer.sign(tenant.companyId, register.cashRegisterId, signedMessage);

  await db.query(
    `INSERT INTO journal_event
       (event_id, company_id, location_id, cash_register_id, employee_id, event_type,
        occurred_at, payload, schema_version, saft_event_type)
     VALUES ($1, $2, $3, $4, $5, 'sale.finalised', $6, $7, 1, 'sale.finalised')`,
    [
      eventId,
      tenant.companyId,
      tenant.locationId,
      register.cashRegisterId,
      tenant.employeeId,
      new Date(`${transDate}T${transTime}Z`),
      JSON.stringify({ nr: options.nr }),
    ],
  );

  await db.query(
    `INSERT INTO journal_transaction
       (id, event_id, company_id, cash_register_id, nr, trans_id, trans_type,
        trans_date, trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor,
        currency, amnt_tp, training_id, signature, previous_signature, signed_message,
        signing_key_id, chain_segment_id, finalised_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'DKK', $13, false, $14, $15, $16, $17, $18, $19)`,
    [
      transactionId,
      eventId,
      tenant.companyId,
      register.cashRegisterId,
      options.nr,
      transId,
      options.transType ?? 'CASHSAL',
      transDate,
      transTime,
      tenant.empId,
      amountInMinor,
      amountExMinor,
      options.amntTp ?? 'C',
      issued.signature,
      previousSignature,
      signedMessage,
      register.signingKeyId,
      register.chainSegmentId,
      new Date(`${transDate}T${transTime}Z`),
    ],
  );

  return {
    transactionId,
    nr: options.nr,
    transId,
    signedMessage,
    signature: issued.signature,
    previousSignature,
  };
}

/** Wires the real key store and the real driver over a database. */
export function makeSigner(
  db: Db,
  keys: InMemoryPrivateKeyProvider,
): DevKeySigningDriver {
  return new DevKeySigningDriver(new DbSigningKeyStore(db), keys);
}
