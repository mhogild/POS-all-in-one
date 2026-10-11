/**
 * The FIRST shipped `FinalisationSigner` adapter — item 4, build unit U-K5a (PLAN §3, D-418, D-102, D-95).
 *
 * `finaliseSale` takes `signerFor(tx)`: a FACTORY over the finalisation transaction, never a signer built
 * once over the driver handle (`src/core/finalise.ts`, `FinaliseDeps.signerFor`). This adapter builds ONE
 * `DbSigningKeyStore`, from `tx` and nothing else, and puts it behind all four methods — `resolve`,
 * `sign`, `currentKeyId` (through U-2's `DevKeySigningDriver`) and `byId` (straight on the store). So the
 * key the row records, the key that signed, and the certificate the signature is checked against are all
 * read from the same snapshot. A handle-bound store hangs on PGlite and signs with the previously
 * committed key on Postgres (S-3); `tests/checkout/signer.test.ts` proves this one is not that.
 *
 * There is no default `PrivateKeyProvider` and no fallback: the caller names the provider, and a missing
 * one is a `TypeError`, not "use the dev key". This file reads no environment and no file.
 */
import type { FinalisationSigner } from '../core/finalise';
import type { Db } from '../db/port';
import { DevKeySigningDriver } from '../signing/dev-key-driver';
import { DbSigningKeyStore, type PrivateKeyProvider } from '../signing/key-store';

export function finalisationSignerFor(privateKeys: PrivateKeyProvider, clock: () => Date): (tx: Db) => FinalisationSigner {
  // A runtime guard behind the required parameter: an untyped caller gets a loud refusal, never a default.
  if (typeof privateKeys?.privateKeyPem !== 'function') {
    throw new TypeError('finalisationSignerFor: a PrivateKeyProvider is required; there is no default');
  }
  if (typeof clock !== 'function') throw new TypeError('finalisationSignerFor: a clock is required');
  return (tx: Db): FinalisationSigner => {
    const keys = new DbSigningKeyStore(tx, clock);
    const driver = new DevKeySigningDriver(keys, privateKeys);
    return {
      resolve: (companyId, cashRegisterId) => driver.resolve(companyId, cashRegisterId),
      sign: (companyId, cashRegisterId, message) => driver.sign(companyId, cashRegisterId, message),
      currentKeyId: (companyId, cashRegisterId) => driver.currentKeyId(companyId, cashRegisterId),
      byId: async (signingKeyId) => {
        const record = await keys.byId(signingKeyId);
        return { keyVersion: record.keyVersion, certificatePem: record.certificatePem };
      },
    };
  };
}
