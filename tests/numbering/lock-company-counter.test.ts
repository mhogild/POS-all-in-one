/**
 * U-D2 · `lockCompanyCounter` (item 7, D-650, D-757).
 *
 * PGlite is a single connection, so "lock then allocate in another transaction" is SERIALISED BY
 * CONSTRUCTION there, not a race proof. The blocking test is `it.runIf(ON_PG)`: first run and
 * passed on Postgres 17 in CI run 50522446137, 2026-12-19.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { LockOutsideTransactionError, createCounterAllocator, lockCompanyCounter } from '../../src/numbering/counter-allocator';
import { closeAll, ID, LEG, migratedDb } from '../core/finalise-fixture';
import { ON_PG } from '../sync/verify-batch-fixtures';

afterEach(closeAll);

const nextValue = async (db: { query: <T>(s: string, p?: unknown[]) => Promise<T[]> }) =>
  (await db.query<{ next_value: bigint }>(`SELECT next_value FROM consecutive_number_counter WHERE company_id = $1`, [ID.company]))[0]?.next_value;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe(`U-D2 · lockCompanyCounter (${LEG})`, () => {
  it('returns void, seeds the missing row at 1 and does not increment', async () => {
    const db = await migratedDb();
    expect(await nextValue(db)).toBeUndefined();
    const out = await db.transaction((tx) => lockCompanyCounter(tx, ID.company));
    expect(out).toBeUndefined();
    expect(await nextValue(db)).toBe(1n);
    await db.transaction(async (tx) => {
      await lockCompanyCounter(tx, ID.company);
      await lockCompanyCounter(tx, ID.company); // re-entrant within one transaction
    });
    expect(await nextValue(db)).toBe(1n);
  });

  it('refuses a root driver with a typed error and leaves no row behind', async () => {
    const db = await migratedDb();
    await expect(lockCompanyCounter(db, ID.company)).rejects.toBeInstanceOf(LockOutsideTransactionError);
    expect(await nextValue(db)).toBeUndefined();
  });

  it('an unknown company is refused by the foreign key, not silently seeded', async () => {
    const db = await migratedDb();
    await expect(
      db.transaction((tx) => lockCompanyCounter(tx, '018f7b00-0004-7000-8000-0000000000ff')),
    ).rejects.toThrow(/foreign key/);   // B-U-D2 N-2: the FK violation itself, not any throw
  });

  it('[PGlite+PG] serialised, not a race proof: allocate in another transaction after a lock gets the unchanged next value', async () => {
    const db = await migratedDb();
    await db.transaction((tx) => lockCompanyCounter(tx, ID.company));
    const nr = await db.transaction((tx) => createCounterAllocator().allocate(tx, ID.company));
    expect(String(nr)).toBe('1');
    await db.transaction((tx) => lockCompanyCounter(tx, ID.company));
    expect(await nextValue(db)).toBe(2n);
  });

  it.runIf(ON_PG)('[PG] allocate blocks while the lock is held, then gets the unchanged value', async () => {
    const db = await migratedDb();
    await db.transaction((tx) => lockCompanyCounter(tx, ID.company)); // ensure the row exists
    let done = false;
    let pending: Promise<unknown> | undefined;
    try {
      await db.transaction(async (tx) => {
        await lockCompanyCounter(tx, ID.company);
        pending = db.transaction((t2) => createCounterAllocator().allocate(t2, ID.company)).then((n) => {
          done = true;
          return n;
        });
        await sleep(750);
        expect(done).toBe(false);
        expect(await nextValue(tx)).toBe(1n);
      });
    } finally {
      await pending?.catch(() => undefined);
    }
    expect(String(await pending)).toBe('1');
  }, 240_000);
});
