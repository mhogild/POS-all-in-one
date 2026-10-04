/**
 * U-1 · Gate B's tolerated findings — FROZEN (D-199). Adding, removing or widening an entry needs
 * its own logged decision in `.planning/DECISIONS.md`. Value findings never go here.
 *
 * Enumerated from CI run 36750485869 (verify branch `verify/2b-phase-202609301200`, V-2), where
 * v1.0.9's whole pipeline ran over files carrying 2b's in-memory dev-certificate signatures. Across
 * both legs that run's `[Certificate check]` rows were exactly:
 *   64 × status=Error type=CERTIFICATE_NOT_TRUSTED_ISSUER  element=certificateData
 *    8 × status=Error type=CERTIFICATE_OCSP_COMPLETE_ERROR element=certificateData
 * and nothing else. Both follow from the dev certificate being self-signed and carrying no AIA
 * extension — by design (S-2: no real OCES3 VOCES certificate is ever used here).
 *
 * Matching is on the (check, type, element) triple: an allow-listed TYPE reported under any other
 * check, or on any other element, is still a violation (D-199: allow-listing by check name was
 * rejected because it would also hide non-certificate failures).
 */

export const V109_ALLOW_LIST_SOURCE_RUN = '36750485869';

export interface AllowedV109Finding {
  readonly check: 'Certificate check';
  readonly type: string;
  readonly element: 'certificateData';
  /** The v1.0.9 line that emits it: `modules/validate_certificate.py:<line>` (a test reads that line). */
  readonly source: string;
  readonly why: string;
}

export const V109_ALLOW_LIST: readonly AllowedV109Finding[] = Object.freeze([
  Object.freeze({
    check: 'Certificate check',
    type: 'CERTIFICATE_NOT_TRUSTED_ISSUER',
    element: 'certificateData',
    source: 'modules/validate_certificate.py:243',
    why:
      'No AIA → `__get_issuer` raises (:105-108) → issuer certificate is None (:167-168) → ' +
      '`trusted_certificates.validate_certificate(None)` is false (:241). The dev certificate is self-signed, ' +
      'not issued by a CA in templates/approved_root_certificates/. One row per certificateData element.',
  } as const),
  Object.freeze({
    check: 'Certificate check',
    type: 'CERTIFICATE_OCSP_COMPLETE_ERROR',
    element: 'certificateData',
    source: 'modules/validate_certificate.py:157',
    why:
      'No AIA → `__get_ocsp_server` raises ExtensionNotFound (:90) before any request is built → caught at ' +
      ':154-157. No network call is made (D-202 checks that). One row per distinct certificate.',
  } as const),
]);
