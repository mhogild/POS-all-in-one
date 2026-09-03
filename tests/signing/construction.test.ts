/**
 * The frozen signing construction, and the two traps that are SILENT — AC-8. Build unit U-2.
 *
 * PLAN.md §6 U-2 note 1: "This trap caught the orchestrator during review; assume it will catch
 * you." RESEARCH §3 showed the hex misreading produces a different signature with no warning of
 * any kind, locally. So both variants get a TEST, not a comment.
 *
 * ⚠️ The assertion about the single-hash variant is deliberately worded "produces a DIFFERENT
 * signature", never "the authority rejects it" — because the authority does NOT reject it (SPIKE.md
 * §1; re-proved from the vendored scripts in `tests/acceptance/authority-script.test.ts`). Do not
 * "improve" this to a rejection assertion; it would be false, and it would fail.
 *
 * These tests use the S-2 fixture's PUBLIC key. The private half was thrown away by design, so
 * these vectors can be VERIFIED but never re-signed — which is exactly what makes them independent
 * evidence rather than a restatement of our own signer.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  constants,
  createHash,
  createPrivateKey,
  createPublicKey,
  sign as cryptoSign,
  verify as cryptoVerify,
} from 'node:crypto';
import {
  innerDigest,
  signCanonicalMessage,
  verifyAgainstCertificate,
  verifyCanonicalSignature,
} from '../../src/signing/dev-key-driver';
import { SIGNATURE_ALGORITHM } from '../../src/contract/types';
import { generateDevKeyPair, DN } from './helpers/dev-certificates';

interface Vector {
  readonly id: string;
  readonly message: string;
  readonly signature: string;
  readonly traps: { readonly single_hash: string; readonly hex_misread: string };
}

const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/authority-vectors.json', import.meta.url), 'utf8'),
) as {
  key_material: { public_key_pem: string; certificate_pem: string; certificate_subject: string };
  vectors: Vector[];
};

const spikePublicKey = createPublicKey(fixture.key_material.public_key_pem);

describe('the frozen construction, against the S-2 reference vectors', () => {
  it.each(fixture.vectors.map((v) => [v.id, v] as const))(
    'verifies %s under inner-SHA512 -> RSA-PKCS1v15-SHA512',
    (_id, vector) => {
      expect(verifyCanonicalSignature(vector.message, vector.signature, spikePublicKey)).toBe(true);
    },
  );

  it.each(fixture.vectors.map((v) => [v.id, v] as const))(
    'verifies %s through the stored CERTIFICATE, which is the year-four path',
    (_id, vector) => {
      expect(
        verifyAgainstCertificate(
          vector.message,
          vector.signature,
          fixture.key_material.certificate_pem,
        ),
      ).toBe(true);
    },
  );

  it('is exactly what the fixture documents: sign(sha512, sha512(msg).digest())', () => {
    const vector = fixture.vectors[0]!;
    // Spelled out here rather than called, so this test would still catch a change to
    // `innerDigest`/`signCanonicalMessage` that made them internally consistent but wrong.
    const inner = createHash('sha512').update(vector.message, 'utf8').digest();
    expect(inner).toHaveLength(64);
    expect(innerDigest(vector.message).equals(inner)).toBe(true);
    expect(
      cryptoVerify(
        'sha512',
        inner,
        { key: spikePublicKey, padding: constants.RSA_PKCS1_PADDING },
        Buffer.from(vector.signature, 'base64'),
      ),
    ).toBe(true);
  });

  it('produces a 384-byte / 512-character base64 signature (RSA-3072)', () => {
    for (const vector of fixture.vectors) {
      expect(Buffer.from(vector.signature, 'base64')).toHaveLength(384);
      expect(vector.signature).toHaveLength(512);
      // Comfortably inside String999, which is what `signature`'s CHECK bounds it at.
      expect(vector.signature.length).toBeLessThan(999);
    }
  });
});

describe('trap 1 — the hex-string misreading (RESEARCH §3: SILENT)', () => {
  it.each(fixture.vectors.map((v) => [v.id, v] as const))(
    'produces a DIFFERENT signature for %s',
    (_id, vector) => {
      expect(vector.traps.hex_misread).not.toBe(vector.signature);
    },
  );

  it('does not verify under the frozen construction', () => {
    for (const vector of fixture.vectors) {
      expect(
        verifyCanonicalSignature(vector.message, vector.traps.hex_misread, spikePublicKey),
      ).toBe(false);
    }
  });

  it('is reproduced exactly by passing the inner digest as 128 hex CHARACTERS', () => {
    // Naming the mistake precisely. `.digest()` gives 64 raw bytes; `.digest('hex')` gives 128
    // ASCII characters, and RSA will happily sign either one.
    const vector = fixture.vectors[0]!;
    const hexDigest = createHash('sha512').update(vector.message, 'utf8').digest('hex');
    expect(hexDigest).toHaveLength(128);
    expect(
      cryptoVerify(
        'sha512',
        Buffer.from(hexDigest, 'utf8'),
        { key: spikePublicKey, padding: constants.RSA_PKCS1_PADDING },
        Buffer.from(vector.traps.hex_misread, 'base64'),
      ),
    ).toBe(true);
  });
});

describe('trap 2 — the single-hash variant', () => {
  it.each(fixture.vectors.map((v) => [v.id, v] as const))(
    'produces a DIFFERENT signature for %s',
    (_id, vector) => {
      // *** "DIFFERS", NOT "IS REJECTED". *** SPIKE.md §1: both authority scripts try a list of
      // (padding x message-form) combinations and ACCEPT this variant, reporting it as
      // `type was: encoded`. Only a byte comparison catches it. Do not strengthen this wording.
      expect(vector.traps.single_hash).not.toBe(vector.signature);
    },
  );

  it('does not verify under the frozen construction, even though the authority accepts it', () => {
    for (const vector of fixture.vectors) {
      expect(
        verifyCanonicalSignature(vector.message, vector.traps.single_hash, spikePublicKey),
      ).toBe(false);
    }
  });

  it('is reproduced exactly by signing the RAW MESSAGE instead of its digest', () => {
    const vector = fixture.vectors[0]!;
    expect(
      cryptoVerify(
        'sha512',
        Buffer.from(vector.message, 'utf8'),
        { key: spikePublicKey, padding: constants.RSA_PKCS1_PADDING },
        Buffer.from(vector.traps.single_hash, 'base64'),
      ),
    ).toBe(true);
  });
});

describe('our own signer round-trips', () => {
  const keyPair = generateDevKeyPair({
    subject: [
      [DN.country, 'DK'],
      [DN.commonName, 'construction-test'],
      [DN.organizationIdentifier, 'NTRDK-99999999'],
    ],
  });
  const message = fixture.vectors[0]!.message;

  it('signs and verifies with the frozen construction', () => {
    const signature = signCanonicalMessage(message, keyPair.privateKeyPem);
    expect(verifyAgainstCertificate(message, signature, keyPair.certificatePem)).toBe(true);
  });

  it('is deterministic — PKCS#1 v1.5 has no salt, unlike PSS', () => {
    // Load-bearing for a statutory record: re-signing the same message in year four must give the
    // same bytes. PSS would not, which is one reason §4.4 pins v1.5.
    expect(signCanonicalMessage(message, keyPair.privateKeyPem)).toBe(
      signCanonicalMessage(message, keyPair.privateKeyPem),
    );
  });

  it('fails to verify when a single character of the message changes', () => {
    const signature = signCanonicalMessage(message, keyPair.privateKeyPem);
    const tampered = message.replace('1250.00', '1250.01');
    expect(tampered).not.toBe(message);
    expect(verifyAgainstCertificate(tampered, signature, keyPair.certificatePem)).toBe(false);
  });

  it('fails to verify under a different key (AC-9 — keys are not interchangeable)', () => {
    const other = generateDevKeyPair({
      subject: [[DN.commonName, 'other']],
    });
    const signature = signCanonicalMessage(message, keyPair.privateKeyPem);
    expect(verifyAgainstCertificate(message, signature, other.certificatePem)).toBe(false);
  });

  it('rejects malformed input without throwing', () => {
    expect(verifyCanonicalSignature(message, '', spikePublicKey)).toBe(false);
    expect(verifyCanonicalSignature(message, 'not base64 at all !!!', spikePublicKey)).toBe(false);
    expect(verifyAgainstCertificate(message, 'AAAA', 'not a certificate')).toBe(false);
  });

  it('pins the contract constants the construction is built from', () => {
    expect(SIGNATURE_ALGORITHM).toEqual({
      key: 'RSA-3072',
      padding: 'PKCS#1 v1.5',
      innerHash: 'sha512',
      outerHash: 'sha512',
      signatureEncoding: 'base64',
    });
  });

  it('is NOT what hashing twice and raw-signing the result would give', () => {
    // The wrong reading of "SHA-512(SHA-512(message))", built EXACTLY: the RAW 64 bytes of
    // sha512(sha512(message)), raw-signed with no DigestInfo wrapper. This is the variant that
    // caught the orchestrator at review of the S-2 spike.
    //
    // ⚠️ THIS TEST WAS BROKEN TWICE OVER WHEN FIRST WRITTEN (F-3, fixed 2026-09-03):
    //   1. it built sha512(HEX(sha512(msg))) — folding in the OTHER trap — so it never exercised
    //      the variant it names. Payload was 1defc244…, where the real one is 322724d6….
    //   2. it asserted `not.toBe` between the base64 of a raw-signed 64-byte payload and a full
    //      PKCS#1 v1.5 DigestInfo signature. Those are structurally incapable of colliding, so
    //      the assertion held for ANY implementation, correct or broken. A test that cannot fail.
    //
    // Both halves are fixed. The payload is pinned by digest, and the assertion is one that
    // genuinely fails if this variant is ever adopted: `verifyCanonicalSignature` is the exact
    // inverse of `signCanonicalMessage`, so a signer built this way would emit a signature its
    // own verifier ACCEPTS, and the expectation below would flip to true.
    const doubleHashed = createHash('sha512').update(innerDigest(message)).digest();
    expect(doubleHashed).toHaveLength(64);
    expect(doubleHashed.toString('hex').slice(0, 16)).toBe('322724d6b98ef402');
    // ...and it is NOT the hex-folded value this test used to build.
    expect(doubleHashed.toString('hex').slice(0, 16)).not.toBe('1defc24429915ee0');

    const rawSigned = cryptoSign(null, doubleHashed, {
      key: createPrivateKey(keyPair.privateKeyPem),
      padding: constants.RSA_PKCS1_PADDING,
    }).toString('base64');

    expect(verifyAgainstCertificate(message, rawSigned, keyPair.certificatePem)).toBe(false);
  });
});
