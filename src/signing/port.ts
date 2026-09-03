/**
 * The `SigningPort` — PLAN.md §4.5, build unit U-2.
 *
 * FROZEN. A unit may IMPLEMENT this interface. No unit may WIDEN it without coming back to
 * `.planning/event-core-sale-contract/PLAN.md`. If you need something this port does not give you,
 * that is an escalation, not an edit.
 *
 * *** `resolve` TAKES (company, cashRegister) AND THERE IS NO OTHER OVERLOAD. *** (AC-9.) No
 * `SUPPLIER_CERT` global, nothing baked into the signer's construction. In Milestone 1 every real
 * lookup returns the same supplier certificate — THE INDIRECTION IS THE POINT, and PLAN.md §4.5
 * names it as the one condition with a real migration cost if skipped. A real OCES3 certificate
 * arrives as a SECOND DRIVER behind this interface, not as a rewrite (SPEC §2 D1).
 */

/**
 * What a signing key looks like from outside the port: a version and a certificate. Never a
 * private key — see the module note on `dev-key-driver.ts`. Nothing that crosses this boundary
 * can be used to sign.
 */
export interface ResolvedCertificate {
  /**
   * Load-bearing for AC-11: stored per transaction, so a signature stays verifiable after the
   * certificate that made it has expired. OCES3 certificates last 3 years inside a 5-year
   * retention window, so this is not hypothetical.
   */
  readonly keyVersion: string;
  /**
   * The certificate that identifies *** US, THE LEVERANDØR ***.
   *
   * ⚠️ It is NOT the café. `companyIdent` in the signed string is the café's 8-digit CVR. Two
   * values, two meanings, one signature (AC-10) — asserted by a test, never by a comment.
   */
  readonly certificatePem: string;
}

/** What signing returns: the base64 signature, and the key version that produced it. */
export interface IssuedSignature {
  /** base64, PKCS#1 v1.5 over RSA-3072 — 512 base64 characters, comfortably inside String999. */
  readonly signature: string;
  readonly keyVersion: string;
}

/**
 * The frozen signature, transcribed verbatim from PLAN.md §4.5.
 *
 * ```ts
 * interface SigningPort {
 *   resolve(companyId: string, cashRegisterId: string): Promise<{ keyVersion: string; certificatePem: string }>;
 *   sign(companyId: string, cashRegisterId: string, message: string): Promise<{ signature: string; keyVersion: string }>;
 * }
 * ```
 *
 * `ResolvedCertificate` and `IssuedSignature` are those two anonymous shapes given names. They add
 * no member and remove none; the structural type is identical, so this is documentation rather
 * than a widening.
 *
 * `sign` takes an ALREADY-FORMATTED message. It does not build the canonical form and it does not
 * get to — `src/format/canonical.ts` is the single formatter (RESEARCH §4.5), and a signer that
 * quietly re-derived the string would be the second implementation that rule exists to prevent.
 */
export interface SigningPort {
  resolve(companyId: string, cashRegisterId: string): Promise<ResolvedCertificate>;
  sign(companyId: string, cashRegisterId: string, message: string): Promise<IssuedSignature>;
}

/** Raised when no usable signing key exists for a `(company, cash register)` pair. */
export class SigningKeyNotFoundError extends Error {
  constructor(companyId: string, cashRegisterId: string, detail: string) {
    super(`no signing key for company ${companyId} / cash register ${cashRegisterId}: ${detail}`);
    this.name = 'SigningKeyNotFoundError';
  }
}

/**
 * Raised when key material exists but cannot be used to produce a statutory signature — the wrong
 * modulus length, or a private key that does not match the certificate we would publish alongside
 * the signature.
 *
 * This is deliberately fatal rather than a warning. A transaction signed with a key that does not
 * match its published certificate is unverifiable FOREVER: it is in an append-only journal, it
 * cannot be re-signed, and nobody finds out until an auditor runs the authority's script against a
 * five-year-old record.
 */
export class SigningKeyUnusableError extends Error {
  constructor(keyVersion: string, detail: string) {
    super(`signing key ${keyVersion} is unusable: ${detail}`);
    this.name = 'SigningKeyUnusableError';
  }
}
