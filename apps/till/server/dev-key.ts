/**
 * The till's throwaway dev signing key — item 4, build unit U-K5a (PLAN §3 F6, D-418, D-421 S-1-A).
 *
 * An RSA-3072 key pair and a self-signed certificate, generated IN MEMORY at every boot and gone when the
 * process exits. It is never written to disk, never read from the environment or a file, and never taken
 * from a pre-existing row. It is NOT an OCES3/VOCES certificate and must never look like one: the subject
 * carries the literal `DEV_CERT_MARKER` and Café Prøve's fictitious CVR (`SEED_COMPANY.cvr`).
 *
 * The issuer is IMPORTED from the test helper, deliberately (F6): moving it into `src/signing` would edit
 * U-2's shared module and put a certificate issuer into `src/`, which that helper's header reserves for a
 * real dependency decision; a copy would drift. This is the only file outside `tests/` that runtime code
 * loads from `tests/`, and `tests/checkout/till-boot.test.ts` enforces it.
 */
import { SEED_COMPANY } from '../../../src/catalogue/seed';
import { DN, generateDevKeyPair, type DevKeyPair } from '../../../tests/signing/helpers/dev-certificates';

export const DEV_CERT_MARKER = 'DEV – not for production';

/**
 * A fresh dev key pair for one boot. `nodeEnv` is the value `boot.ts` read once; production is refused
 * here as well as there, so this cannot be called around the boot's check.
 */
export function generateTillDevKey(nodeEnv: string | undefined, now: Date): DevKeyPair {
  if (nodeEnv === 'production') {
    throw new Error('the till dev key is refused under NODE_ENV=production; there is no production key path here');
  }
  return generateDevKeyPair({
    subject: [
      [DN.country, 'DK'],
      [DN.organisation, `POS-all-in-one till (${DEV_CERT_MARKER})`],
      [DN.commonName, `TILL-DEV-KEY ${DEV_CERT_MARKER}`],
      [DN.organizationIdentifier, SEED_COMPANY.cvr],
    ],
    notBefore: new Date(now.getTime() - 60 * 60 * 1000),
    notAfter: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    serialNumber: 1,
  });
}
