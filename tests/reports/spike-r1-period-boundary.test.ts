/**
 * **S-R1 · period boundary under concurrency** (item 7 day-end; PLAN §4, RESEARCH §R-1, D-650, D-654).
 * Test-only spike. Nothing here is exported or promoted: U-D2 builds `lockCompanyCounter` / `nrRangeSql`.
 *
 * ===========================================================================
 *  WHAT THIS FILE PROVES, AND WHAT IT DOES NOT
 * ===========================================================================
 *
 *  * **PGlite leg (what runs locally): "serialised by construction", NOT a race proof.** PGlite is a
 *    single connection, so every "concurrent" call is a queue. Those tests pass without telling us
 *    anything about a race; their names say `serialised`.
 *  * **Postgres leg (`it.runIf(ON_PG)`, DATABASE_URL set): the real race proof - PG17-UNPROVEN.**
 *    GitHub Actions has been down since 2026-10-09 (D-224) and this machine has no Postgres, so
 *    every `[PG]` test below was WRITTEN and has NEVER BEEN RUN. Do not report them as passed.
 *  * Criterion 3 (the `nr` predicate) is pure SQL over a VALUES list, so it IS proven on PGlite (PG 18.3);
 *    on PG 17 it is unproven like everything else (D-224).
 *  * The 20- and 36-digit `nr` values are seeded inline, not through the counter: the counter's
 *    `next_value` is `bigint` (19 digits at most).
 *
 * The lock is implemented INLINE (`lockCompanyCounter`, below) as the same SQL `allocate` uses
 * (`src/numbering/counter-allocator.ts`), minus the increment. No advisory locks (the allocator bans them).
 */
import { afterAll, describe, expect, it } from 'vitest';

import type { Db, DbDriver } from '../../src/db/port';
import { ON_PG } from '../sync/verify-batch-fixtures';
import { closeAll, eventId, ID, LEG, migratedDb, sell, aSale } from '../core/correction-fixture';

afterAll(closeAll);

// ---- the lock, as U-D2 must write it ------------------------------------------------------------------
const ENSURE_ROW = `INSERT INTO consecutive_number_counter (company_id, next_value) VALUES ($1, 1)
  ON CONFLICT (company_id) DO NOTHING`;
const LOCK_ROW = `SELECT next_value FROM consecutive_number_counter WHERE company_id = $1 FOR UPDATE`;

/** Lock the company counter row inside `tx`; return the value the NEXT sale would get. No increment. */
async function lockCompanyCounter(tx: Db, companyId: string): Promise<bigint> {
  await tx.query(ENSURE_ROW, [companyId]);
  const rows = await tx.query<{ next_value: bigint }>(LOCK_ROW, [companyId]);
  return BigInt(rows[0]!.next_value);
}

// ---- the nr predicate, as U-D2 must write it ------------------------------------------------------------
const NR_AFTER = `(char_length(nr), nr COLLATE "C") > (char_length($2::text), $2::text COLLATE "C")`;
const NR_THROUGH = `(char_length(nr), nr COLLATE "C") <= (char_length($2::text), $2::text COLLATE "C")`;
const NR_DESC = 'char_length(nr) DESC, nr COLLATE "C" DESC';

interface ZLike {
  readonly throughNr: string; // highest nr visible after the lock ('0' if none)
  readonly counterNext: bigint;
  readonly count: number; // rows of the company, nr <= throughNr
  readonly countAll: number; // rows of the company, any nr
  readonly countAboveThrough: number;
}

/** Everything a Z computes, under the lock, in the caller's transaction. */
async function readZLike(tx: Db): Promise<ZLike> {
  const counterNext = await lockCompanyCounter(tx, ID.company);
  return readFigures(tx, counterNext);
}

async function readFigures(tx: Db, counterNext: bigint): Promise<ZLike> {
  const top = await tx.query<{ nr: string }>(
    `SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY ${NR_DESC} LIMIT 1`,
    [ID.company],
  );
  const throughNr = top[0]?.nr ?? '0';
  const c = await tx.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM journal_transaction WHERE company_id = $1 AND ${NR_THROUGH}`,
    [ID.company, throughNr],
  );
  const all = await tx.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM journal_transaction WHERE company_id = $1`,
    [ID.company],
  );
  const above = await tx.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM journal_transaction WHERE company_id = $1 AND ${NR_AFTER}`,
    [ID.company, throughNr],
  );
  return {
    throughNr,
    counterNext,
    count: Number(c[0]!.n),
    countAll: Number(all[0]!.n),
    countAboveThrough: Number(above[0]!.n),
  };
}

const sale = (db: Db, suffix: string) => sell(db, aSale({ eventId: eventId(suffix) }));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe(`S-R1 criterion 1 + 2 · lock vs finalisation (${LEG})`, () => {
  it('[PGlite+PG] serialised, not a race proof: interleaved Z-like reads and sales see a gap-free prefix equal to counter-1', async () => {
    const db: DbDriver = await migratedDb();
    const N = 6;
    const zs: ZLike[] = [];
    const nrs: string[] = [];
    // Launch sales and Z-like reads together, alternating. On PGlite this is a queue; on PG it races.
    const jobs: Array<Promise<void>> = [];
    for (let i = 0; i < N; i += 1) {
      jobs.push(sale(db, `a${i}`).then((r) => void nrs.push(String(r.nr))));
      jobs.push(db.transaction(readZLike).then((z) => void zs.push(z)));
    }
    await Promise.all(jobs);
    zs.push(await db.transaction(readZLike));

    for (const z of zs) {
      // (1) sees every finalised sale <= the counter value it read, and none above.
      expect(BigInt(z.throughNr)).toBe(z.counterNext - 1n);
      expect(z.count).toBe(Number(z.counterNext - 1n)); // gap-free prefix: count == highest nr
      expect(z.countAll).toBe(z.count);
      expect(z.countAboveThrough).toBe(0);
    }
    const last = zs[zs.length - 1]!;
    expect(last.countAll).toBe(N);
    expect(new Set(nrs).size).toBe(N);
    console.log(`[S-R1/${LEG}] criterion 1 observed: throughNr per Z = ${zs.map((z) => z.throughNr).join(',')}; sale nrs = ${[...nrs].sort().join(',')}`);
  }, 240_000);

  it('[PGlite+PG] serialised: a sale started after the Z-like transaction committed gets nr > throughNr, and the lock does not move next_value', async () => {
    const db = await migratedDb();
    await sale(db, 'b1');
    await sale(db, 'b2');
    const z = await db.transaction(readZLike);
    const after = await db.query<{ next_value: bigint }>(
      `SELECT next_value FROM consecutive_number_counter WHERE company_id = $1`,
      [ID.company],
    );
    expect(BigInt(after[0]!.next_value)).toBe(z.counterNext); // no increment
    const s3 = await sale(db, 'b3');
    expect(BigInt(s3.nr)).toBeGreaterThan(BigInt(z.throughNr));
    expect(String(s3.nr)).toBe(String(BigInt(z.throughNr) + 1n));
    console.log(`[S-R1/${LEG}] criterion 2 (serialised) observed: throughNr=${z.throughNr}, next sale nr=${s3.nr}`);
  }, 240_000);

  it.runIf(ON_PG)('[PG, PG17-UNPROVEN, never run] a sale started while the Z-like tx holds the lock blocks until commit, then commits with nr > throughNr', async () => {
    const db = await migratedDb();
    await sale(db, 'c0');
    let saleDone = false;
    let pending: Promise<{ nr: string }> | undefined;
    const z = await db.transaction(async (tx) => {
      const counterNext = await lockCompanyCounter(tx, ID.company);
      pending = sale(db, 'c1').then((r) => {
        saleDone = true;
        return { nr: String(r.nr) };
      });
      await sleep(750); // generous: the sale must still be parked on the row lock
      const figures = await readFigures(tx, counterNext);
      expect(saleDone).toBe(false);
      return figures;
    });
    const s = await pending!;
    expect(BigInt(s.nr)).toBeGreaterThan(BigInt(z.throughNr));
    expect(z.countAll).toBe(z.count);
    console.log(`[S-R1/PG] criterion 2 observed: throughNr=${z.throughNr}, blocked sale nr=${s.nr}`);
  }, 240_000);

  it.runIf(ON_PG)('[PG, PG17-UNPROVEN, never run] N=20 Z-like reads racing sales: every Z is a gap-free prefix; overlap printed and asserted', async () => {
    const db = await migratedDb();
    const N = 20;
    const spans: Array<{ start: number; end: number }> = [];
    const zs: ZLike[] = [];
    const timed = async <T>(fn: () => Promise<T>): Promise<T> => {
      const start = performance.now();
      try {
        return await fn();
      } finally {
        spans.push({ start, end: performance.now() });
      }
    };
    await Promise.all(
      Array.from({ length: N }, (_, i) => [
        timed(() => sale(db, `d${i.toString(16)}`)),
        timed(() => db.transaction(readZLike).then((z) => void zs.push(z))),
      ]).flat(),
    );
    for (const z of zs) {
      expect(z.count).toBe(Number(z.counterNext - 1n));
      expect(z.countAboveThrough).toBe(0);
    }
    const overlap = peakOverlap(spans);
    console.log(`[S-R1/PG] criterion 2 race: ${N} sales x ${N} Zs, peak overlap ${overlap}`);
    expect(overlap).toBeGreaterThan(1);
  }, 240_000);

  it.runIf(ON_PG)('[PG, PG17-UNPROVEN, never run] NEGATIVE CONTROL: without the lock a concurrent sale slips between the Z reads (a miss)', async () => {
    const db = await migratedDb();
    await sale(db, 'e0');
    const z = await db.transaction(async (tx) => {
      const top = await tx.query<{ nr: string }>(
        `SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY ${NR_DESC} LIMIT 1`,
        [ID.company],
      );
      await sale(db, 'e1'); // commits on another connection while the Z is open: nothing blocks it
      const all = await tx.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM journal_transaction WHERE company_id = $1`,
        [ID.company],
      );
      return { throughNr: top[0]!.nr, countAll: Number(all[0]!.n) };
    });
    // The figures include a sale ABOVE throughNr: throughNr and the figures disagree. The lock prevents this.
    expect(z.countAll).toBeGreaterThan(Number(z.throughNr));
  }, 240_000);
});

describe(`S-R1 criterion 3 · double open on the same lock (${LEG})`, () => {
  /** Stand-in for `openDrawer`: under the lock read the session count, yield, then "append" (JS state). */
  async function standInOpen(db: Db, state: { opened: number }, locked: boolean): Promise<'opened' | 'refused'> {
    return db.transaction(async (tx) => {
      if (locked) await lockCompanyCounter(tx, ID.company);
      const seen = state.opened;
      await sleep(100); // widen the window between the read and the write
      if (seen > 0) return 'refused';
      state.opened += 1;
      return 'opened';
    });
  }

  it('[PGlite+PG] serialised, not a race proof: two concurrent opens give exactly one drawer.opened', async () => {
    const db = await migratedDb();
    const state = { opened: 0 };
    const out = await Promise.all([standInOpen(db, state, true), standInOpen(db, state, true)]);
    expect(out.filter((o) => o === 'opened')).toHaveLength(1);
    expect(state.opened).toBe(1);
  }, 240_000);

  it.runIf(ON_PG)('[PG, PG17-UNPROVEN, never run] NEGATIVE CONTROL: the same two opens without the lock both succeed', async () => {
    const db = await migratedDb();
    const state = { opened: 0 };
    const out = await Promise.all([standInOpen(db, state, false), standInOpen(db, state, false)]);
    expect(out.filter((o) => o === 'opened')).toHaveLength(2);
  }, 240_000);
});

describe(`S-R1 criterion 4 · the nr range predicate (${LEG})`, () => {
  const D19_MAX = '9'.repeat(19);
  const D20 = `1${'0'.repeat(19)}`;
  const D36 = `1${'0'.repeat(35)}`;
  const D36_MAX = '9'.repeat(36);
  const VALUES = ['9', '10', D19_MAX, '1000000000000000000', D20, D36, D36_MAX];
  const SRC = `(VALUES ${VALUES.map((_, i) => `($${i + 2}::text)`).join(',')}) AS v(nr)`;

  it('tuple predicate with COLLATE "C" is numerically correct for 19-, 20- and 36-digit nr; plain text < is wrong (negative control)', async () => {
    const db = await migratedDb();
    const fromSql = async (where: string, bound: string) =>
      (await db.query<{ nr: string }>(`SELECT nr FROM ${SRC} WHERE ${where} ORDER BY char_length(nr) ASC, nr COLLATE "C" ASC`, [bound, ...VALUES])).map((r) => r.nr);
    const numeric = (pred: (n: bigint) => boolean) =>
      VALUES.filter((v) => pred(BigInt(v))).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));

    // lastZNr = 19 nines: only the 20- and 36-digit values are after it.
    const bound = D19_MAX;
    const tupleAfter = await fromSql(
      `(char_length(nr), nr COLLATE "C") > (char_length($1::text), $1::text COLLATE "C")`,
      bound,
    );
    expect(tupleAfter).toEqual(numeric((n) => n > BigInt(bound)));
    expect(tupleAfter).toEqual([D20, D36, D36_MAX]);

    // throughNr = a 20-digit value: <= keeps it and everything shorter.
    const tupleThrough = await fromSql(
      `(char_length(nr), nr COLLATE "C") <= (char_length($1::text), $1::text COLLATE "C")`,
      D20,
    );
    expect(tupleThrough).toEqual(numeric((n) => n <= BigInt(D20)));

    // Negative control: a plain text comparison loses the 20-digit value ('1000...' < '9999...' as text).
    const textAfter = await fromSql(`nr COLLATE "C" > $1::text`, bound);
    expect(textAfter).not.toEqual(tupleAfter);
    expect(textAfter).not.toContain(D20);
    console.log(`[S-R1/${LEG}] criterion 4: tuple > ${bound} gave ${tupleAfter.length} rows (20-digit and 36-digit included); plain text gave ${textAfter.length} and lost the 20-digit nr`);
  });
});

/** The largest number of spans in flight at the same instant (correction-concurrency precedent). */
function peakOverlap(spans: ReadonlyArray<{ start: number; end: number }>): number {
  const ev = spans
    .flatMap((s) => [
      { at: s.start, d: 1 },
      { at: s.end, d: -1 },
    ])
    .sort((a, b) => a.at - b.at || a.d - b.d);
  let live = 0;
  let peak = 0;
  for (const e of ev) {
    live += e.d;
    peak = Math.max(peak, live);
  }
  return peak;
}
