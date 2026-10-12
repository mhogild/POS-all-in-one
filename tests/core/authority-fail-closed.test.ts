/**
 * U-A4a review S4 — fail closed at `recordTransaction`'s entry. An ISSUED non-SALE kind without a grant is
 * refused `authority-required` before any connection is touched, so a future kind cannot forget the gate.
 *
 * This file must NOT import `src/core/correction.ts` (directly or through a fixture): it claims the one-shot
 * kind issuer itself, which only works in a module graph where `correction.ts` has not claimed it.
 */
import { describe, expect, it } from 'vitest';

import type { DbDriver } from '../../src/db/port';
import { claimCorrectionKindIssuer, recordTransaction, type FinaliseDeps } from '../../src/core/finalise';

const untouchable: DbDriver = {
  query: () => { throw new Error('a connection was used'); },
  transaction: () => { throw new Error('a connection was used'); },
  close: () => { throw new Error('a connection was used'); },
};
const noDeps = new Proxy({}, { get: () => { throw new Error('deps were used'); } }) as FinaliseDeps;

describe('U-A4a · fail closed at recordTransaction entry', () => {
  it('a hand-ISSUED non-SALE kind without a grant is refused authority-required before a connection', async () => {
    const issue = claimCorrectionKindIssuer();
    const kind = issue({
      transType: 'FULL_CANCELLATION',
      eventType: 'correction.recorded',
      amntTp: 'D',
      lineAmntTp: 'D',
      headerFromCaller: false,
      linesFromCaller: false,
      correction: { correctsTransactionId: '018f7b00-0004-7000-8000-000000000099', correctionKind: 'full_cancellation' },
      resolveBody: () => Promise.reject(new Error('resolveBody ran')),
    });
    await expect(recordTransaction(untouchable, noDeps, {} as never, kind)).rejects.toThrow(/authority-required/);
  });
});
