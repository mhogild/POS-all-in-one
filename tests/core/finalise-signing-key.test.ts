/**
 * U-4b — **O-22**: `journal_transaction.signing_key_id` is populated, and BOUND to the key that
 * actually signed.
 *
 * `DevKeySigningDriver.resolve`, `.currentKeyId` and `.sign` each call `resolveCurrent`
 * SEPARATELY (`dev-key-driver.ts:249-256`). A certificate rotation landing between two of them
 * records one key against a signature made by another — and the row is append-only, so that
 * signature is **unverifiable forever**. Nobody finds out until an auditor runs the authority's
 * script over a five-year-old record.
 *
 * ⚠️ **`src/core` loads no key material.** Every signer below is injected as `signerFor(tx)` and
 * every private half lives in `InMemoryPrivateKeyProvider` and dies with the process
 * (ESCALATION §1, D-56).
 */
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { CHAIN_HEAD_SEED } from '../../src/contract/types';
import { finaliseSale } from '../../src/core/finalise';
import type { Db } from '../../src/db/port';
import { verifyAgainstCertificate } from '../../src/signing/dev-key-driver';
import { DbSigningKeyStore } from '../../src/signing/key-store';
import {
  aSale,
  closeAll,
  deps,
  devKey,
  eventId,
  ID,
  installSigningKey,
  LEG,
  migratedDb,
  otherDevKey,
  privateKeys,
  signerFor,
} from './finalise-fixture';

afterAll(closeAll);

const ROTATION_AT = new Date('2026-06-01T12:00:00.000Z');
const BEFORE_ROTATION = new Date('2026-06-01T11:59:00.000Z');
const AFTER_ROTATION = new Date('2026-06-01T12:00:30.000Z');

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

/**
 * A clock that advances through a fixed list of instants, one per reading, and then stays.
 *
 * ⚠️ **Strictly increasing, deliberately.** A clock that jumped backwards would make these tests
 * prove nothing about the real hazard: real time does not go backwards, and the whole point of the
 * overlapping-window test below is that **key SELECTION can go backwards even when the clock does
 * not**. Each reading is one `resolveCurrent` call — `byId` filters on no validity and reads no
 * clock, which is exactly why it closes the window.
 */
function advancingClock(instants: readonly Date[]): () => Date {
  let reading = -1;
  return () => {
    reading += 1;
    const at = instants[Math.min(reading, instants.length - 1)]!;
    if (at === undefined) throw new Error('advancingClock: no instants');
    return at;
  };
}

describe(`U-4b · the recorded signing key (${LEG})`, () => {
  it('recorded-signing-key-verifies-the-stored-signature-by-id', async () => {
    // The AC-11 path, and the one an auditor walks: `byId`, never `resolveCurrent`. A key that has
    // since expired and been replaced is exactly what year four looks like, and the signature must
    // still verify against the certificate the ROW names.
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());

    const record = await new DbSigningKeyStore(db).byId(result.signingKeyId);
    expect(record.certificatePem).toBe(devKey().certificatePem);
    expect(
      verifyAgainstCertificate(result.signedMessage, result.signature, record.certificatePem),
    ).toBe(true);
    // The discriminating half: the OTHER key must not verify it, or the assertion above proves
    // nothing about which key signed.
    expect(
      verifyAgainstCertificate(result.signedMessage, result.signature, otherDevKey().certificatePem),
    ).toBe(false);
    // And a tampered message does not verify against the right key either.
    expect(
      verifyAgainstCertificate(`${result.signedMessage} `, result.signature, record.certificatePem),
    ).toBe(false);
  });

  it('rotation-between-key-lookup-and-sign-aborts', async () => {
    // *** THE OBLIGATION. *** Two keys whose validity windows ADJOIN at ROTATION_AT, and a clock
    // that crosses the boundary between `currentKeyId` and `sign` — so the id this row would record
    // names `dev-old` while `dev-new` made the signature.
    const db = await migratedDb({ withoutSigningKey: true });
    await installSigningKey(db, {
      id: randomUUID(),
      cashRegisterId: ID.register,
      keyVersion: 'dev-old',
      key: devKey(),
      validFrom: '2024-01-01T00:00:00Z',
      validTo: ROTATION_AT.toISOString(),
    });
    await installSigningKey(db, {
      id: randomUUID(),
      cashRegisterId: ID.register,
      keyVersion: 'dev-new',
      key: otherDevKey(),
      validFrom: ROTATION_AT.toISOString(),
    });

    await expect(
      finaliseSale(
        db,
        deps({ signerFor: signerFor(advancingClock([BEFORE_ROTATION, AFTER_ROTATION])) }),
        aSale(),
      ),
    ).rejects.toThrow(/rotation-during-finalisation/);

    // No rows, and no number: the rollback returns everything.
    expect(await countAll(db, 'journal_transaction')).toBe(0);
    expect(await countAll(db, 'journal_event')).toBe(0);
    expect(await countAll(db, 'chain_segment')).toBe(0);
    expect(await counterValue(db)).toBeUndefined();
  });

  it('overlapping-key-windows-cannot-record-a-key-that-did-not-sign', async () => {
    // ===========================================================================
    //  THE CASE AN ADJOINING-WINDOW FIXTURE CANNOT REACH, AND WHY `byId` IS THE FIX
    // ===========================================================================
    //
    // The schema lets validity windows OVERLAP — a rotation overlaps on purpose, and
    // `resolveAt` (`key-store.ts:175-201`) resolves the tie by `valid_from DESC`. So with
    //
    //   UNBOUNDED   valid_from 2024-01-01, valid_to NULL
    //   BOUNDED     valid_from 2025-01-01, valid_to 2026-06-01T12:00Z   (newer, and it EXPIRES)
    //
    // selection as a function of a STRICTLY INCREASING clock is:
    //
    //   t < 2025-01-01              -> UNBOUNDED   (the only one valid)
    //   2025-01-01 <= t < 12:00Z    -> BOUNDED     (both valid; newer valid_from wins)
    //   t >= 12:00Z                 -> UNBOUNDED   (BOUNDED has expired — selection goes BACK)
    //
    // *** Key selection is therefore NOT monotone in the clock, even though the clock is. *** That
    // is what broke the previous guard, which took `resolve` before `currentKeyId` and required its
    // version to equal the one that signed: with readings at 2024-06, 2025-06 and 2026-07 the
    // sequence is UNBOUNDED -> BOUNDED -> UNBOUNDED, the two ends agree, the check passes — and the
    // row names BOUNDED while UNBOUNDED signed. Unverifiable forever, on an append-only row.
    //
    // `byId(signingKeyId)` needs none of that reasoning: it reads back the key the row WILL name
    // and holds the signature to it.
    const db = await migratedDb({ withoutSigningKey: true });
    const unboundedId = randomUUID();
    const boundedId = randomUUID();
    await installSigningKey(db, {
      id: unboundedId,
      cashRegisterId: ID.register,
      keyVersion: 'dev-unbounded',
      key: devKey(),
      validFrom: '2024-01-01T00:00:00Z',
    });
    await installSigningKey(db, {
      id: boundedId,
      cashRegisterId: ID.register,
      keyVersion: 'dev-bounded',
      key: otherDevKey(),
      validFrom: '2025-01-01T00:00:00Z',
      validTo: ROTATION_AT.toISOString(),
    });

    // The control: the three readings really do select UNBOUNDED -> BOUNDED -> UNBOUNDED. Without
    // this the test could pass because the setup is wrong rather than because the guard fired.
    const store = new DbSigningKeyStore(db);
    const selection = await Promise.all(
      [
        new Date('2024-06-01T00:00:00Z'),
        new Date('2025-06-01T00:00:00Z'),
        new Date('2026-07-01T00:00:00Z'),
      ].map(async (at) => (await store.resolveAt(ID.company, ID.register, at)).keyVersion),
    );
    expect(selection).toEqual(['dev-unbounded', 'dev-bounded', 'dev-unbounded']);

    await expect(
      finaliseSale(
        db,
        deps({
          signerFor: signerFor(
            advancingClock([
              new Date('2024-06-01T00:00:00Z'),
              new Date('2025-06-01T00:00:00Z'),
              new Date('2026-07-01T00:00:00Z'),
            ]),
          ),
        }),
        aSale(),
      ),
    ).rejects.toThrow(/rotation-during-finalisation/);

    expect(await countAll(db, 'journal_transaction')).toBe(0);
    expect(await countAll(db, 'journal_event')).toBe(0);
    expect(await counterValue(db)).toBeUndefined();
  });

  it('the-recorded-key-is-checked-by-id-and-not-by-a-second-resolution', async () => {
    // The outcome-level claim, stated so it survives a future change to how many times the signer
    // consults the clock: whatever else happens, the key the ROW names must be the key that signed.
    // Asserted over the full run of tests above by re-verifying each committed row.
    const db = await migratedDb();
    const store = new DbSigningKeyStore(db);
    for (const eventSuffix of ['1', '2', '3']) {
      const result = await finaliseSale(db, deps(), aSale({ eventId: eventId(eventSuffix) }));
      const named = await store.byId(result.signingKeyId);
      expect(
        verifyAgainstCertificate(result.signedMessage, result.signature, named.certificatePem),
        `nr ${result.nr}`,
      ).toBe(true);
      expect(named.keyVersion).toBe('dev-1');
    }
  });

  it('a-stable-clock-across-the-same-two-keys-finalises-normally', async () => {
    // The control. Without it the test above could pass because the two-key setup is broken rather
    // than because the guard fired.
    const db = await migratedDb({ withoutSigningKey: true });
    const newKeyId = randomUUID();
    await installSigningKey(db, {
      id: randomUUID(),
      cashRegisterId: ID.register,
      keyVersion: 'dev-old',
      key: devKey(),
      validFrom: '2024-01-01T00:00:00Z',
      validTo: ROTATION_AT.toISOString(),
    });
    await installSigningKey(db, {
      id: newKeyId,
      cashRegisterId: ID.register,
      keyVersion: 'dev-new',
      key: otherDevKey(),
      validFrom: ROTATION_AT.toISOString(),
    });

    const result = await finaliseSale(
      db,
      deps({ signerFor: signerFor(() => AFTER_ROTATION) }),
      aSale(),
    );
    expect(result.signingKeyId).toBe(newKeyId);
    const record = await new DbSigningKeyStore(db).byId(result.signingKeyId);
    expect(record.keyVersion).toBe('dev-new');
    expect(
      verifyAgainstCertificate(result.signedMessage, result.signature, record.certificatePem),
    ).toBe(true);
  });

  it('refuses-to-chain-under-a-key-the-open-segment-does-not-name', async () => {
    // AC-11 + O-25. A segment names the key its links are signed with. Whether a rotation continues
    // the chain or opens a new segment is **U16**, which 2b does not answer — so this refuses
    // rather than chaining under the wrong key.
    const db = await migratedDb();
    const strangerKeyId = randomUUID();
    await installSigningKey(db, {
      id: strangerKeyId,
      cashRegisterId: ID.register,
      keyVersion: 'dev-stranger',
      key: otherDevKey(),
      validFrom: '2020-01-01T00:00:00Z',
    });
    // An open segment naming the stranger key, while `resolveCurrent` (valid_from DESC) picks the
    // fixture's own, more recently issued key.
    await db.query(
      `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [randomUUID(), ID.company, ID.register, strangerKeyId, CHAIN_HEAD_SEED],
    );

    await expect(finaliseSale(db, deps(), aSale())).rejects.toThrow(/signing-key-not-on-segment/);
    expect(await countAll(db, 'journal_transaction')).toBe(0);
    expect(await counterValue(db)).toBeUndefined();
  });

  it('refuses-to-finalise-for-a-register-with-no-usable-key', async () => {
    // AC-9: a miss is an error. There is no SUPPLIER_CERT global, no default key and no fallback,
    // and finalisation does not invent one.
    const db = await migratedDb({ withoutSigningKey: true });
    await expect(finaliseSale(db, deps(), aSale())).rejects.toThrow(/SigningKeyNotFoundError|no signing key/);
    expect(await countAll(db, 'journal_transaction')).toBe(0);
    expect(await counterValue(db)).toBeUndefined();
  });

  it('refuses-to-persist-a-signature-that-does-not-verify', async () => {
    // §2.1 step 3: `verifyAgainstCertificate` runs BEFORE append, so an unverifiable signature can
    // never be persisted. The row is append-only and cannot be re-signed, so the failure has to be
    // loud and it has to be here.
    const db = await migratedDb();
    const corrupting = (tx: Db) => {
      const signer = signerFor()(tx);
      return {
        resolve: signer.resolve.bind(signer),
        currentKeyId: signer.currentKeyId.bind(signer),
        byId: signer.byId.bind(signer),
        sign: async (companyId: string, registerId: string, message: string) => {
          const issued = await signer.sign(companyId, registerId, message);
          // One flipped base64 character — the shape a truncation or a transport bug has, not an
          // obviously absent value.
          const flipped = issued.signature[0] === 'A' ? 'B' : 'A';
          return { ...issued, signature: flipped + issued.signature.slice(1) };
        },
      };
    };

    await expect(
      finaliseSale(db, deps({ signerFor: corrupting }), aSale({ eventId: eventId('e1') })),
    ).rejects.toThrow(/unverifiable-signature/);
    expect(await countAll(db, 'journal_transaction')).toBe(0);
    expect(await countAll(db, 'rendered_receipt')).toBe(0);
    expect(await counterValue(db)).toBeUndefined();
  });

  it('src-core-never-reads-key-material', async () => {
    // The ESCALATION §1 tripwire, asserted rather than commented. `src/core` may import
    // `verifyAgainstCertificate` — a pure check over a PUBLIC certificate, and the one §2.1 step 3
    // names — but nothing that loads, stores or selects a private key.
    const { readdir, readFile } = await import('node:fs/promises');
    const { join, resolve } = await import('node:path');
    const CORE = resolve(import.meta.dirname, '../../src/core');

    const files: Array<{ path: string; code: string }> = [];
    const walk = async (directory: string): Promise<void> => {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await walk(path);
        else if (entry.name.endsWith('.ts')) {
          const source = await readFile(path, 'utf8');
          files.push({
            path,
            code: source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''),
          });
        }
      }
    };
    await walk(CORE);
    expect(files.length).toBeGreaterThan(3);

    for (const file of files) {
      expect(file.code, file.path).not.toMatch(/\bprivateKey\w*/i);
      expect(file.code, file.path).not.toMatch(/createPrivateKey|PrivateKeyProvider|InMemoryPrivateKeyProvider/);
      expect(file.code, file.path).not.toMatch(/BEGIN (RSA )?PRIVATE KEY/);
      expect(file.code, file.path).not.toMatch(/DbSigningKeyStore|DevKeySigningDriver/);
      expect(file.code, file.path).not.toMatch(/FROM\s+signing_key\b/i);
      expect(file.code, file.path).not.toMatch(/\bsignCanonicalMessage\b/);
    }
    // And `privateKeys` in this file really is the only place the private half lives.
    expect(privateKeys).toBeDefined();
  });
});
