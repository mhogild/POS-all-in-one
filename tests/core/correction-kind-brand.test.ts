/**
 * **U-4d review F-2 · a correction cannot be recorded by a hand-built kind.**
 *
 * `recordTransaction` is exported (so `src/core/correction.ts` can reuse the frozen order rather than
 * copy it) and takes a `TransactionKind`, which is a plain object. Before F-2, a kind carrying
 * `correction` and no `resolveBody` — or a `resolveBody` that checked nothing — skipped every §7 R-11
 * refusal and the tenant check, and recorded a signed, chained, permanent `D` transaction against any
 * original. These tests hold that it is now refused by name, before a connection is taken, and that
 * nothing is written.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { MinorUnits } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import { recordCorrection } from '../../src/core/correction';
import {
  claimCorrectionKindIssuer,
  recordTransaction,
  type TransactionKind,
} from '../../src/core/finalise';

import {
  aFullCancellation,
  aTwoLineSale,
  closeAll,
  correctionGrant,
  deps,
  eventId,
  ID,
  migratedDb,
  sell,
} from './correction-fixture';

let db: DbDriver;

beforeEach(async () => {
  db = await migratedDb();
});

afterAll(async () => {
  await closeAll();
});

async function journalCounts(): Promise<{ events: number; transactions: number; next: bigint }> {
  const [events] = await db.query<{ n: bigint | number }>('SELECT COUNT(*) AS n FROM journal_event');
  const [transactions] = await db.query<{ n: bigint | number }>(
    'SELECT COUNT(*) AS n FROM journal_transaction',
  );
  const [counter] = await db.query<{ next_value: bigint }>(
    'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
    [ID.company],
  );
  return {
    events: Number(events?.n),
    transactions: Number(transactions?.n),
    next: counter?.next_value ?? 0n,
  };
}

describe('U-4d review F-2 · only issued kinds reach the frozen order', () => {
  it('a-hand-built-correction-kind-without-resolveBody-is-refused-and-writes-nothing', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a1') }));
    const before = await journalCounts();

    // Everything a correction kind declares — except that it was not issued by correction.ts, and
    // it has no `resolveBody`, so §7 R-11 and the tenant check would never run.
    const forged: TransactionKind = {
      transType: 'FULL_CANCELLATION',
      eventType: 'correction.recorded',
      amntTp: 'D',
      lineAmntTp: 'D',
      headerFromCaller: true,
      linesFromCaller: true,
      correction: { correctsTransactionId: sale.transactionId, correctionKind: 'full_cancellation' },
    };
    const input = aTwoLineSale({ eventId: eventId('b1') });
    await expect(
      recordTransaction(
        db,
        deps(),
        {
          ...input,
          lines: input.lines?.map((line) => ({ ...line, amntTp: 'D' as const })),
        },
        forged,
      ),
    ).rejects.toThrow(/transaction-kind-not-issued/);

    expect(await journalCounts()).toEqual(before);
  });

  it('a-hand-built-kind-with-a-permissive-resolveBody-is-refused-too', async () => {
    // The brand is on the KIND OBJECT, not on its shape: a `resolveBody` that "looks right" but
    // enforces nothing is exactly the bypass F-2 names.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a2') }));
    const before = await journalCounts();
    const forged: TransactionKind = {
      transType: 'PARTIAL_REFUND',
      eventType: 'correction.recorded',
      amntTp: 'D',
      lineAmntTp: 'D',
      headerFromCaller: true,
      linesFromCaller: false,
      correction: { correctsTransactionId: sale.transactionId, correctionKind: 'partial_refund' },
      resolveBody: () =>
        Promise.resolve({
          lines: [],
          transAmntInMinor: 0n as MinorUnits,
          transAmntExMinor: 0n as MinorUnits,
        }),
    };
    const { lines: _lines, ...headerOnly } = aTwoLineSale({ eventId: eventId('b2') });
    await expect(recordTransaction(db, deps(), headerOnly, forged)).rejects.toThrow(
      /transaction-kind-not-issued/,
    );
    expect(await journalCounts()).toEqual(before);
  });

  it('a-correction-on-a-joined-transaction-handle-does-not-compile-and-is-refused-at-runtime', async () => {
    // U-4d round-2 review F-6. Both drivers' `transaction()` on a transaction handle JOINS the
    // enclosing transaction, so F-4's rollback-by-throw would roll nothing back there, and the
    // caller's COMMIT would keep a consecutive number with no row: a gap in the series. So a
    // correction takes a ROOT `DbDriver`. A transaction handle has no `close` and must not type-check
    // — the `@ts-expect-error` below fails `npm run typecheck` if that ever stops being true — and a
    // caller that builds or casts past the compiler is refused at runtime, before anything is written.
    //
    // The refusal is CAUGHT inside the outer callback so the outer transaction COMMITS (round-3
    // review): a refusal thrown out of it would roll everything back and "nothing changed" would
    // prove nothing. With the commit, unchanged journal counts and an unchanged counter `next_value`
    // show the refusal came before any write and before `allocate`.
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a3') }));
    // U-A4a: a genuine grant, minted before the baseline, so the refusal below is F-6's and not the gate's.
    const input = aFullCancellation(sale, eventId('b3'));
    const authority = await correctionGrant(db, input);
    const before = await journalCounts();
    let refusal: unknown;
    const committed = await db.transaction(async (tx) => {
      try {
        // @ts-expect-error — F-6: a joined transaction handle is not a DbDriver.
        await recordCorrection(tx, deps(), { ...input, authority });
      } catch (error) {
        refusal = error;
      }
      return 'committed';
    });
    expect(committed).toBe('committed');
    expect(String(refusal)).toMatch(/record-needs-a-root-driver/);
    expect(await journalCounts()).toEqual(before);
  });

  it('the-issuer-cannot-be-claimed-a-second-time', () => {
    // `src/core/correction.ts` claimed it at module load (imported via the fixture above).
    expect(() => claimCorrectionKindIssuer()).toThrow(/kind-issuer-already-claimed/);
  });

  it('only-correction-ts-claims-the-issuer-in-src', async () => {
    const root = new URL('../../src/', import.meta.url);
    const files: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) await walk(path);
        else if (entry.name.endsWith('.ts')) files.push(path);
      }
    };
    await walk(decodeURIComponent(root.pathname.replace(/^\/([A-Za-z]:)/, '$1')));
    expect(files.length).toBeGreaterThan(10);

    const callers: string[] = [];
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      if (/(?<!function )claimCorrectionKindIssuer\(\)/.test(text)) {
        callers.push(file.replace(/\\/g, '/').replace(/^.*\/src\//, 'src/'));
      }
    }
    // finalise.ts DEFINES it (`function claimCorrectionKindIssuer()`, excluded above); correction.ts
    // is the one call site.
    expect(callers.sort()).toEqual(['src/core/correction.ts']);
  });
});
