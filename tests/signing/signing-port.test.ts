/**
 * AC-9, AC-10, AC-11 — resolution per (company, cash register); the two identities; key versions
 * and chain segments across rotation. Build unit U-2.
 *
 * Runs against whichever driver `DATABASE_URL` selects (PLAN.md P-D2): PGlite locally, real
 * Postgres 17 in CI. Same file, both legs.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { generateKeyPairSync, randomUUID, X509Certificate } from 'node:crypto';
import { migrate } from '../../db/migrate';
import { createDb, type DbDriver } from '../../src/db/port';
import { resetPublicSchema } from '../support/reset-schema';
import {
  DbSigningKeyStore,
  InMemoryPrivateKeyProvider,
  envPrivateKeyProvider,
  firstAvailable,
  privateKeyEnvVar,
} from '../../src/signing/key-store';
import {
  DevKeySigningDriver,
  signCanonicalMessage,
  verifyAgainstCertificate,
} from '../../src/signing/dev-key-driver';
import { SigningKeyNotFoundError, SigningKeyUnusableError } from '../../src/signing/port';
import { generateDevKeyPair, sharedDevKeys, DN } from './helpers/dev-certificates';
import { createRegister, createTenant, makeSigner, recordTransaction } from './helpers/journal-fixture';

const drivers: DbDriver[] = [];

async function migratedDb(): Promise<DbDriver> {
  const db = await createDb();
  drivers.push(db);
  // GUARDED (D-13, R-3): asks this connection what it is, and refuses unless it is PGlite,
  // its current_database() is a test database, or the opt-in is exactly 1. See
  // `tests/support/reset-schema.ts`.
  await resetPublicSchema(db);
  await migrate(db);
  return db;
}

afterEach(async () => {
  while (drivers.length > 0) await drivers.pop()?.close();
});

/** RSA-3072 keygen once for the whole file, per PLAN.md §6 U-2. */
let keys: ReturnType<typeof sharedDevKeys>;
beforeAll(() => {
  keys = sharedDevKeys();
});

/** The two cafés. Neither CVR is the leverandør identity in either certificate. */
const CVR_A = '12345678';
const CVR_B = '87654321';

describe('AC-9 — certificate and key resolved per (company, cash register), never a constant', () => {
  it('two tenants with two different keys both sign and verify', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();

    const tenantA = await createTenant(db, { cvr: CVR_A });
    const tenantB = await createTenant(db, { cvr: CVR_B });
    const registerA = await createRegister(db, tenantA, privateKeys, {
      registerId: 'REG-A',
      keyPair: keys.tenantA,
      keyVersion: 'tenant-a-v1',
    });
    const registerB = await createRegister(db, tenantB, privateKeys, {
      registerId: 'REG-B',
      keyPair: keys.tenantB,
      keyVersion: 'tenant-b-v1',
    });

    const signer = makeSigner(db, privateKeys);

    const resolvedA = await signer.resolve(tenantA.companyId, registerA.cashRegisterId);
    const resolvedB = await signer.resolve(tenantB.companyId, registerB.cashRegisterId);

    // Two genuinely different keys, not the same one resolved twice.
    expect(resolvedA.keyVersion).toBe('tenant-a-v1');
    expect(resolvedB.keyVersion).toBe('tenant-b-v1');
    expect(resolvedA.certificatePem).not.toBe(resolvedB.certificatePem);

    const message = 'probe';
    const signedA = await signer.sign(tenantA.companyId, registerA.cashRegisterId, message);
    const signedB = await signer.sign(tenantB.companyId, registerB.cashRegisterId, message);

    // The SAME message under two tenants gives two different signatures. If a global certificate
    // or a cached key had crept in, these would be equal — which is the failure AC-9 exists for.
    expect(signedA.signature).not.toBe(signedB.signature);

    expect(verifyAgainstCertificate(message, signedA.signature, resolvedA.certificatePem)).toBe(true);
    expect(verifyAgainstCertificate(message, signedB.signature, resolvedB.certificatePem)).toBe(true);

    // And neither verifies under the other's certificate.
    expect(verifyAgainstCertificate(message, signedA.signature, resolvedB.certificatePem)).toBe(false);
    expect(verifyAgainstCertificate(message, signedB.signature, resolvedA.certificatePem)).toBe(false);
  });

  it('two registers under ONE company can carry different keys', async () => {
    // The port resolves per (company, cash register) — not per company. A per-company-only lookup
    // would pass the test above and fail this one.
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR_A });

    const one = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-1',
      keyPair: keys.tenantA,
      keyVersion: 'reg-1-v1',
    });
    const two = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-2',
      keyPair: keys.tenantB,
      keyVersion: 'reg-2-v1',
    });

    const signer = makeSigner(db, privateKeys);
    expect((await signer.resolve(tenant.companyId, one.cashRegisterId)).keyVersion).toBe('reg-1-v1');
    expect((await signer.resolve(tenant.companyId, two.cashRegisterId)).keyVersion).toBe('reg-2-v1');
  });

  it('a miss is an error — there is no fallback to "the supplier certificate"', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR_A });
    const signer = makeSigner(db, privateKeys);

    await expect(signer.resolve(tenant.companyId, randomUUID())).rejects.toThrow(
      SigningKeyNotFoundError,
    );
  });

  it('refuses to sign when the process holds no private key for that register', async () => {
    // A read-only reporting deployment resolves the certificate happily and cannot sign. That is
    // the correct behaviour, not a bug.
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR_A });
    const register = await createRegister(db, tenant, new InMemoryPrivateKeyProvider(), {
      registerId: 'REG-A',
      keyPair: keys.tenantA,
    });

    const signer = makeSigner(db, privateKeys);
    await expect(signer.resolve(tenant.companyId, register.cashRegisterId)).resolves.toBeDefined();
    await expect(
      signer.sign(tenant.companyId, register.cashRegisterId, 'probe'),
    ).rejects.toThrow(/cannot sign/);
  });
});

describe('AC-10 — the two identities are not collapsed', () => {
  it('the certificate identifies the leverandør; companyIdent is the café CVR', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR_A });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: '123.45678-A',
      keyPair: keys.tenantA,
    });
    const signer = makeSigner(db, privateKeys);

    const resolved = await signer.resolve(tenant.companyId, register.cashRegisterId);
    const subject = new X509Certificate(resolved.certificatePem).subject;

    // The certificate's organizationIdentifier is OURS, the leverandør's.
    expect(subject).toContain('NTRDK-99999999');
    // *** AND IT IS NOT THE CAFÉ'S CVR. *** Asserted, not commented.
    expect(subject).not.toContain(CVR_A);
    expect(subject).not.toContain(tenant.cvr);

    const recorded = await recordTransaction(db, signer, tenant, register, { nr: '1' });

    // The signed string carries the CAFÉ's CVR in the last field...
    const fields = recorded.signedMessage.split(';');
    expect(fields).toHaveLength(11);
    expect(fields[10]).toBe(CVR_A);
    // ...and never the leverandør identity.
    expect(recorded.signedMessage).not.toContain('NTRDK');
    expect(recorded.signedMessage).not.toContain('99999999');

    // One signature, two identities, both in their correct place.
    expect(
      verifyAgainstCertificate(recorded.signedMessage, recorded.signature, resolved.certificatePem),
    ).toBe(true);
  });

  it('the two SAF-T register identifiers are also not collapsed (J-06)', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR_A });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: '123.45678-A',
      keyPair: keys.tenantA,
    });
    const signer = makeSigner(db, privateKeys);
    const recorded = await recordTransaction(db, signer, tenant, register, { nr: '1' });

    // `registerID` is signed; `system_serial_number` is not, and never appears in the message.
    expect(recorded.signedMessage.split(';')[9]).toBe('123.45678-A');
    expect(recorded.signedMessage).not.toContain('SYS-SERIAL');
  });
});

describe('AC-11 — keyVersion per transaction, chain segments across rotation', () => {
  it('stores the key version and key id that actually signed each transaction', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR_A });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-A',
      keyPair: keys.tenantA,
      keyVersion: 'oces3-2024',
    });
    const signer = makeSigner(db, privateKeys);

    const issued = await signer.sign(tenant.companyId, register.cashRegisterId, 'probe');
    expect(issued.keyVersion).toBe('oces3-2024');
    expect(await signer.currentKeyId(tenant.companyId, register.cashRegisterId)).toBe(
      register.signingKeyId,
    );
  });

  it('a rotated certificate does not make earlier transactions unverifiable', async () => {
    // OCES3 certificates last 3 years inside a 5-year retention window, so this is the ordinary
    // case rather than an edge case. `signing_key_id` on the transaction is what makes it work:
    // an old transaction is verified against the certificate that SIGNED it, never against today's.
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const store = new DbSigningKeyStore(db);
    const tenant = await createTenant(db, { cvr: CVR_A });

    const oldKey = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-A',
      keyPair: keys.tenantA,
      keyVersion: 'v1-expired',
      validFrom: new Date('2020-01-01T00:00:00Z'),
      validTo: new Date('2023-01-01T00:00:00Z'),
    });

    const oldSigner = new DevKeySigningDriver(
      new DbSigningKeyStore(db, () => new Date('2022-06-01T00:00:00Z')),
      privateKeys,
    );
    const message = 'a transaction signed in 2022';
    const signedThen = await oldSigner.sign(tenant.companyId, oldKey.cashRegisterId, message);
    expect(signedThen.keyVersion).toBe('v1-expired');

    // Rotation: a NEW key for the same register, valid from 2023.
    const rotatedKeyId = randomUUID();
    await db.query(
      `INSERT INTO signing_key
         (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
       VALUES ($1, $2, $3, 'v2-current', $4, $5, NULL)`,
      [
        rotatedKeyId,
        tenant.companyId,
        oldKey.cashRegisterId,
        keys.tenantB.certificatePem,
        new Date('2023-01-01T00:00:00Z'),
      ],
    );
    privateKeys.set(
      tenant.companyId,
      oldKey.cashRegisterId,
      'v2-current',
      keys.tenantB.privateKeyPem,
    );

    // "Now" resolves the new key...
    const nowSigner = new DevKeySigningDriver(
      new DbSigningKeyStore(db, () => new Date('2024-06-01T00:00:00Z')),
      privateKeys,
    );
    expect((await nowSigner.resolve(tenant.companyId, oldKey.cashRegisterId)).keyVersion).toBe(
      'v2-current',
    );

    // ...but the 2022 transaction still verifies, because `byId` returns the expired certificate
    // rather than filtering it out. Filtering would be the bug.
    const signedWith = await store.byId(oldKey.signingKeyId);
    expect(signedWith.keyVersion).toBe('v1-expired');
    expect(verifyAgainstCertificate(message, signedThen.signature, signedWith.certificatePem)).toBe(
      true,
    );
    // And it does NOT verify against the current certificate — which is exactly why the column exists.
    const current = await store.byId(rotatedKeyId);
    expect(verifyAgainstCertificate(message, signedThen.signature, current.certificatePem)).toBe(
      false,
    );
  });

  it('chain_segment can seed at "0" OR continue from a prior signature — U16 stays open', async () => {
    // SPEC O-1 / AC-11: 2b must not foreclose either answer to U16. Both shapes are storable.
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR_A });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-A',
      keyPair: keys.tenantA,
    });
    const signer = makeSigner(db, privateKeys);
    const first = await recordTransaction(db, signer, tenant, register, { nr: '1' });

    // A second segment that CONTINUES from the first segment's last signature.
    const continuing = randomUUID();
    await db.query(
      `INSERT INTO chain_segment
         (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        continuing,
        tenant.companyId,
        register.cashRegisterId,
        register.signingKeyId,
        first.signature,
        new Date('2024-02-01T00:00:00Z'),
      ],
    );
    const rows = await db.query<{ seed_signature: string }>(
      `SELECT seed_signature FROM chain_segment WHERE id = $1`,
      [continuing],
    );
    expect(rows[0]?.seed_signature).toBe(first.signature);
  });
});

describe('key material never comes from a file', () => {
  it('accepts a private key injected by environment variable', () => {
    const pair = generateDevKeyPair({ subject: [[DN.commonName, 'env-injected']] });
    const name = privateKeyEnvVar('company-1', 'register-1', 'v1');
    expect(name).toMatch(/^POS_SIGNING_KEY__/);

    const provider = envPrivateKeyProvider({ [name]: pair.privateKeyPem });
    expect(provider.privateKeyPem('company-1', 'register-1', 'v1')).toBe(pair.privateKeyPem);
    expect(provider.privateKeyPem('company-1', 'register-1', 'v2')).toBeUndefined();
  });

  it('expands \\n escapes, which is how every secret manager hands a PEM over', () => {
    const pair = generateDevKeyPair({ subject: [[DN.commonName, 'escaped']] });
    const name = privateKeyEnvVar('c', 'r', 'v1');
    const provider = envPrivateKeyProvider({ [name]: pair.privateKeyPem.replace(/\n/g, '\\n') });
    const recovered = provider.privateKeyPem('c', 'r', 'v1')!;
    // Round-trips to something that still signs.
    expect(signCanonicalMessage('probe', recovered)).toBe(
      signCanonicalMessage('probe', pair.privateKeyPem),
    );
  });

  it('falls through providers in order', () => {
    const pair = generateDevKeyPair({ subject: [[DN.commonName, 'chained']] });
    const memory = new InMemoryPrivateKeyProvider().set('c', 'r', 'v1', pair.privateKeyPem);
    const provider = firstAvailable(envPrivateKeyProvider({}), memory);
    expect(provider.privateKeyPem('c', 'r', 'v1')).toBe(pair.privateKeyPem);
    expect(provider.privateKeyPem('c', 'r', 'nope')).toBeUndefined();
  });
});

describe('a key that would produce permanently unverifiable signatures is refused', () => {
  it('rejects a private key that does not match the stored certificate', async () => {
    // The worst failure this unit can have: the transaction lands in an APPEND-ONLY journal, it
    // cannot be re-signed, and nobody finds out until an auditor runs the authority's script over
    // a five-year-old record. So it is checked before every use.
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR_A });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-A',
      keyPair: keys.tenantA,
      keyVersion: 'mismatched',
    });
    // Swap in the OTHER tenant's private key under the same version.
    privateKeys.set(
      tenant.companyId,
      register.cashRegisterId,
      'mismatched',
      keys.tenantB.privateKeyPem,
    );

    const signer = makeSigner(db, privateKeys);
    await expect(
      signer.sign(tenant.companyId, register.cashRegisterId, 'probe'),
    ).rejects.toThrow(SigningKeyUnusableError);
    await expect(
      signer.sign(tenant.companyId, register.cashRegisterId, 'probe'),
    ).rejects.toThrow(/does not match/);
  });

  it('rejects a key that is not RSA-3072', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR_A });
    const weak = generateDevKeyPairWithModulus2048();
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-A',
      keyPair: weak,
      keyVersion: 'too-short',
    });
    const signer = makeSigner(db, privateKeys);
    await expect(
      signer.sign(tenant.companyId, register.cashRegisterId, 'probe'),
    ).rejects.toThrow(/modulus is 2048 bits, expected 3072/);
  });

  it('rejects a public-key PEM handed over where a private key was expected', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR_A });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-A',
      keyPair: keys.tenantA,
      keyVersion: 'public-half-only',
    });
    const publicOnly = new X509Certificate(keys.tenantA.certificatePem).publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString();
    privateKeys.set(tenant.companyId, register.cashRegisterId, 'public-half-only', publicOnly);

    const signer = makeSigner(db, privateKeys);
    await expect(
      signer.sign(tenant.companyId, register.cashRegisterId, 'probe'),
    ).rejects.toThrow(/not a readable private-key PEM/);
  });
});

/** A deliberately too-short key, to prove the modulus guard is real. */
function generateDevKeyPairWithModulus2048(): { privateKeyPem: string; certificatePem: string; subject: string } {
  // `generateDevKeyPair` is hard-wired to 3072 on purpose, so this builds the weak case directly.
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    // The certificate does not matter here: the modulus check fires before the match check.
    certificatePem: sharedDevKeys().tenantA.certificatePem,
    subject: '',
  };
}
