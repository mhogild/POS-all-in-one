/**
 * The dev-key `SigningPort` driver, and the frozen signing construction — AC-7…AC-11. Unit U-2.
 *
 * SPEC §2 D1: 2b builds the real chain mechanics behind a port, with a self-signed RSA-3072 dev
 * key as the Milestone-1 driver. A real OCES3 VOCES certificate arrives as a SECOND DRIVER behind
 * `SigningPort`, not as a rewrite of this file.
 *
 * =====================================================================================
 *  THE CONSTRUCTION. Read this before changing a character below it.
 * =====================================================================================
 *
 * PLAN.md §4.4 and SPEC AC-8 both carry the phrase "SHA-512(SHA-512(message))".
 * *** THAT PHRASE IS AMBIGUOUS AND THE WRONG READING IS SILENT. *** It has already caught two
 * people on this project, including the orchestrator at review of the S-2 spike. What is meant:
 *
 *     inner SHA-512 over the UTF-8 message  ->  its RAW 64 BYTES are handed to an ordinary
 *     RSA-PKCS1v15-SHA512 sign, WHICH APPLIES THE OUTER SHA-512 ITSELF.
 *
 * Hashing twice yourself and raw-signing the 64-byte result is a DIFFERENT signature and nothing
 * warns you. Passing the inner digest as a 128-character hex STRING instead of raw bytes is the
 * other trap, and it is also silent. Both are asserted as tests in `tests/signing/`, not left as
 * comments here — RESEARCH §3 showed the hex trap is invisible locally, so it gets a test.
 *
 * ⚠️ AND THE THING THAT MAKES "just run the authority's script" INSUFFICIENT: both vendored
 * authority scripts try a LIST of (padding × message-form) combinations, so they ACCEPT the
 * single-hash variant too, reporting it as `type was: encoded` (SPIKE.md §1, re-confirmed by
 * `tests/acceptance/authority-script.test.ts`). Passing the authority's script proves our
 * signature is in the set it accepts. It does NOT prove we picked the right member of that set.
 * Only byte-equality against the S-2 reference vectors proves that. Both legs are required, and
 * neither substitutes for the other.
 *
 * Reference recipe and a verifying one-liner: `tests/fixtures/authority-vectors.json` ->
 * `canonical_form.construction`. Matches `signature-guideline-v152.pdf` §2.4.7's published Python.
 */
import {
  constants,
  createHash,
  createPrivateKey,
  createPublicKey,
  sign as cryptoSign,
  verify as cryptoVerify,
  X509Certificate,
  type KeyObject,
} from 'node:crypto';

import { SIGNATURE_ALGORITHM } from '../contract/types';
import {
  SigningKeyNotFoundError,
  SigningKeyUnusableError,
  type IssuedSignature,
  type ResolvedCertificate,
  type SigningPort,
} from './port';
import type { DbSigningKeyStore, PrivateKeyProvider, SigningKeyRecord } from './key-store';

/** RSA-3072, as mandated. A shorter key produces a signature the authority will not accept. */
const REQUIRED_MODULUS_LENGTH = 3072;

/**
 * The inner hash: SHA-512 over the UTF-8 message, as RAW BYTES.
 *
 * `.digest()` — never `.digest('hex')`. The 128-character hex string is the silent trap; the
 * authority's own Python sample uses `.digest()`, not `.hexdigest()`.
 */
export function innerDigest(message: string): Buffer {
  return createHash(SIGNATURE_ALGORITHM.innerHash).update(message, 'utf8').digest();
}

/**
 * Signs a canonical message with the frozen construction and returns base64.
 *
 * The `sign` call applies the OUTER SHA-512 itself. Do not pre-hash `innerDigest`'s output again.
 */
export function signCanonicalMessage(message: string, privateKey: KeyObject | string): string {
  // Normalised to a `KeyObject` first: `crypto.sign` overloads on the shape of `key`, and handing
  // it a `string | KeyObject` union resolves to the JSON Web Key overload rather than either of
  // the two intended ones.
  const key = typeof privateKey === 'string' ? createPrivateKey(privateKey) : privateKey;
  return cryptoSign(SIGNATURE_ALGORITHM.outerHash, innerDigest(message), {
    key,
    padding: constants.RSA_PKCS1_PADDING,
  }).toString(SIGNATURE_ALGORITHM.signatureEncoding);
}

/**
 * Verifies a base64 signature over a canonical message, under a public key.
 *
 * This is the exact inverse of `signCanonicalMessage`, and it is deliberately STRICTER than the
 * authority's scripts: it accepts one construction, where they accept twelve. That is what makes
 * it useful as a chain-walk check (`src/signing/chain.ts`) — it fails on the single-hash variant
 * that the authority's own scripts would wave through.
 */
export function verifyCanonicalSignature(
  message: string,
  signatureBase64: string,
  publicKey: KeyObject | string,
): boolean {
  let signature: Buffer;
  try {
    signature = Buffer.from(signatureBase64, SIGNATURE_ALGORITHM.signatureEncoding);
  } catch {
    return false;
  }
  if (signature.length === 0) return false;
  try {
    const key = typeof publicKey === 'string' ? createPublicKey(publicKey) : publicKey;
    return cryptoVerify(SIGNATURE_ALGORITHM.outerHash, innerDigest(message), {
      key,
      padding: constants.RSA_PKCS1_PADDING,
    }, signature);
  } catch {
    // A malformed key or a signature of the wrong length throws rather than returning false.
    // For our purposes both mean the same thing: this signature does not verify.
    return false;
  }
}

/** Extracts the public key from a PEM certificate — the year-four re-verification path. */
export function publicKeyFromCertificate(certificatePem: string): KeyObject {
  return new X509Certificate(certificatePem).publicKey;
}

/**
 * Verifies a signature against the CERTIFICATE stored with the transaction, rather than against a
 * key held in the process. This is the function an auditor's re-verification runs through, and it
 * is why `certificate_pem` is journal data.
 */
export function verifyAgainstCertificate(
  message: string,
  signatureBase64: string,
  certificatePem: string,
): boolean {
  let publicKey: KeyObject;
  try {
    publicKey = publicKeyFromCertificate(certificatePem);
  } catch {
    return false;
  }
  return verifyCanonicalSignature(message, signatureBase64, publicKey);
}

/**
 * Asserts a private key and the certificate we publish alongside its signatures are the same key.
 *
 * A mismatch here is unrecoverable in a way almost nothing else in this system is: the transaction
 * lands in an APPEND-ONLY journal, it cannot be re-signed, and the defect surfaces only when
 * somebody runs the authority's script over a five-year-old record. So it is checked before every
 * key is used rather than trusted from configuration.
 */
function assertKeyUsable(record: SigningKeyRecord, privateKeyPem: string): void {
  // `createPrivateKey`, NOT `createPublicKey`. A public-key PEM handed over by mistake would sail
  // through `createPublicKey`, match the certificate on the SPKI comparison below, and then fail
  // at the sign call with an opaque OpenSSL error. This is the line that names the actual problem.
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(privateKeyPem);
  } catch (cause) {
    throw new SigningKeyUnusableError(
      record.keyVersion,
      `private key is not a readable private-key PEM: ${(cause as Error).message}`,
    );
  }

  if (privateKey.asymmetricKeyType !== 'rsa') {
    throw new SigningKeyUnusableError(
      record.keyVersion,
      `key type is ${String(privateKey.asymmetricKeyType)}, expected rsa (${SIGNATURE_ALGORITHM.key})`,
    );
  }
  const modulusLength = privateKey.asymmetricKeyDetails?.modulusLength;
  if (modulusLength !== REQUIRED_MODULUS_LENGTH) {
    throw new SigningKeyUnusableError(
      record.keyVersion,
      `modulus is ${String(modulusLength)} bits, expected ${REQUIRED_MODULUS_LENGTH}`,
    );
  }

  let certificatePublicKey: KeyObject;
  try {
    certificatePublicKey = publicKeyFromCertificate(record.certificatePem);
  } catch (cause) {
    throw new SigningKeyUnusableError(
      record.keyVersion,
      `certificate_pem is not a readable X.509 certificate: ${(cause as Error).message}`,
    );
  }

  const derivedPublic = createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  const certificatePublic = certificatePublicKey.export({ type: 'spki', format: 'der' });
  if (!derivedPublic.equals(certificatePublic)) {
    throw new SigningKeyUnusableError(
      record.keyVersion,
      'the private key does not match the public key in certificate_pem; every signature it ' +
        'produced would be unverifiable, permanently, in an append-only journal',
    );
  }
}

/**
 * The Milestone-1 `SigningPort`: resolves per `(company, cash register)` from `signing_key`, takes
 * the private half from a `PrivateKeyProvider`, and signs with the frozen construction.
 *
 * Note what this class does NOT contain: any certificate constant, any default key, any fallback
 * to "the supplier certificate" when a lookup misses. A miss is an error (AC-9).
 */
export class DevKeySigningDriver implements SigningPort {
  constructor(
    private readonly keys: DbSigningKeyStore,
    private readonly privateKeys: PrivateKeyProvider,
  ) {}

  async resolve(companyId: string, cashRegisterId: string): Promise<ResolvedCertificate> {
    const record = await this.keys.resolveCurrent(companyId, cashRegisterId);
    return { keyVersion: record.keyVersion, certificatePem: record.certificatePem };
  }

  /**
   * Signs an ALREADY-FORMATTED canonical message. Building that message is
   * `src/format/canonical.ts`'s job and only its job — see the note on `SigningPort.sign`.
   */
  async sign(
    companyId: string,
    cashRegisterId: string,
    message: string,
  ): Promise<IssuedSignature> {
    const record = await this.keys.resolveCurrent(companyId, cashRegisterId);
    const privateKeyPem = this.privateKeys.privateKeyPem(
      companyId,
      cashRegisterId,
      record.keyVersion,
    );
    if (privateKeyPem === undefined) {
      throw new SigningKeyNotFoundError(
        companyId,
        cashRegisterId,
        `no private key available for key version ${record.keyVersion}; this process cannot sign ` +
          'for that register',
      );
    }

    assertKeyUsable(record, privateKeyPem);

    return {
      signature: signCanonicalMessage(message, privateKeyPem),
      keyVersion: record.keyVersion,
    };
  }

  /**
   * The `signing_key.id` a signature should be recorded against. Not part of the frozen port —
   * U-4 needs it to populate `journal_transaction.signing_key_id` (AC-11), and widening `sign`'s
   * return shape would have been a contract change.
   */
  async currentKeyId(companyId: string, cashRegisterId: string): Promise<string> {
    return (await this.keys.resolveCurrent(companyId, cashRegisterId)).signingKeyId;
  }
}
