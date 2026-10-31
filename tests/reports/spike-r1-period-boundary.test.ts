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
 *  * Numbering follows RESEARCH R-1: 1 partition, 2 Z vs finalise, 3 double open, 4 lock-removed negative
 *    control (PG only, never run), 5 = 1-3 as a queue on PGlite. The `nr` predicate is NOT an R-1 criterion;
 *    it is D-654 L-2. It is pure SQL over a VALUES list, so it IS proven on PGlite (PG 18.3);
 *    on PG 17 it is unproven like everything else (D-224).
 *  * The 20- and 36-digit `nr` values are seeded inline, not through the counter: the counter's
 *    `next_value` is `bigint` (19 digits at most).
 *
 * The lock is implemented INLINE (`lockCompanyCounter`, below) as the same SQL `allocate` uses
 * (`src/numbering/counter-allocator.ts`), minus the increment. No advisory locks (the allocator bans them).
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import type { Db, DbDriver } from '../../src/db/port';
import { ON_PG } from '../sync/verify-batch-fixtures';
import { closeAll, eventId, ID, LEG, migratedDb, sell, aSale } from '../core/correction-fixture';

// One live PGlite at a time: each test needs fresh counters, so close after each test (B-4, PLAN §5).
afterEach(closeAll);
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

describe(`S-R1 criteria 2 + 5 · lock vs finalisation (${LEG})`, () => {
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
    console.log(`[S-R1/${LEG}] criterion 2/5 observed: throughNr per Z = ${zs.map((z) => z.throughNr).join(',')}; sale nrs = ${[...nrs].sort().join(',')}`);
  }, 240_000);

  it('[PGlite+PG] serialised, not a race proof: a sale started after the Z-like transaction committed gets nr > throughNr, and the lock does not move next_value', async () => {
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
    let z: ZLike;
    try {
      z = await db.transaction(async (tx) => {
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
    } finally {
      await pending?.catch(() => undefined); // never leave a floating promise if an expect threw
    }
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
    const nrs: string[] = [];
    await Promise.all(
      Array.from({ length: N }, (_, i) => [
        timed(() => sale(db, `d${i.toString(16)}`)).then((r) => void nrs.push(String(r.nr))),
        timed(() => db.transaction(readZLike).then((z) => void zs.push(z))),
      ]).flat(),
    );
    zs.push(await db.transaction(readZLike)); // closing Z, so every sale falls in some period
    for (const z of zs) {
      expect(z.count).toBe(Number(z.counterNext - 1n));
      expect(z.countAboveThrough).toBe(0);
    }
    // Each sale is in exactly one Z: periods are (previous distinct throughNr, throughNr].
    const throughs = [...new Set(zs.map((z) => BigInt(z.throughNr)))].sort((a, b) => (a < b ? -1 : 1));
    const periods = throughs.map((t, i) => ({ from: i === 0 ? 0n : throughs[i - 1]!, to: t }));
    for (const nr of nrs) {
      expect(periods.filter((pd) => BigInt(nr) > pd.from && BigInt(nr) <= pd.to)).toHaveLength(1);
    }
    // Figures equal a recount outside the lock: each period holds exactly (to - from) rows.
    for (const pd of periods) {
      const n = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM journal_transaction WHERE company_id = $1
            AND (char_length(nr), nr COLLATE "C") > (char_length($2::text), $2::text COLLATE "C")
            AND (char_length(nr), nr COLLATE "C") <= (char_length($3::text), $3::text COLLATE "C")`,
        [ID.company, String(pd.from), String(pd.to)],
      );
      expect(BigInt(n[0]!.n)).toBe(pd.to - pd.from);
    }
    const overlap = peakOverlap(spans);
    console.log(`[S-R1/PG] criterion 2 race: ${N} sales x ${N} Zs, peak overlap ${overlap}`);
    expect(overlap).toBeGreaterThan(1);
  }, 240_000);

  it.runIf(ON_PG)('[PG, PG17-UNPROVEN, never run] criterion 4 NEGATIVE CONTROL: without the lock a concurrent sale slips between the Z reads (a miss)', async () => {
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

describe(`S-R1 criteria 1 + 5 · partition of one register's rows by two Zs (${LEG})`, () => {
  /** A Z for ONE register under the company lock: rows with fromExclusive < nr <= throughNr (highest nr of that register). */
  async function registerZ(db: Db, register: string, fromExclusive: string | null) {
    return db.transaction(async (tx) => {
      await lockCompanyCounter(tx, ID.company);
      const top = await tx.query<{ nr: string }>(
        `SELECT nr FROM journal_transaction WHERE company_id = $1 AND cash_register_id = $2 ORDER BY ${NR_DESC} LIMIT 1`,
        [ID.company, register],
      );
      const throughNr = top[0]!.nr;
      const rows = await tx.query<{ nr: string; trans_date: string; training_id: boolean; void_transaction: boolean }>(
        `SELECT nr, trans_date::text AS trans_date, training_id, void_transaction FROM journal_transaction
          WHERE company_id = $1 AND cash_register_id = $2
            AND ${fromExclusive === null ? 'TRUE' : NR_AFTER.replaceAll('$2', '$4')}
            AND (char_length(nr), nr COLLATE "C") <= (char_length($3::text), $3::text COLLATE "C")`,
        fromExclusive === null ? [ID.company, register, throughNr] : [ID.company, register, throughNr, fromExclusive],
      );
      return { throughNr, rows };
    });
  }

  it('[PGlite+PG] serialised, not a race proof: two Zs split register A with no gap and no overlap; training, voided, both trans_dates, register scope', async () => {
    const db = await migratedDb({ withSecondRegister: true });
    const A = ID.register;
    const B = ID.registerB;
    const at = (iso: string) => new Date(iso);
    // Z1 period: A real, A training, A voided, B real (interleaved by nr; must not appear in A's Zs).
    const a1 = await sell(db, aSale({ eventId: eventId('f1'), occurredAt: at('2026-06-01T10:00:00Z') }));
    const a2 = await sell(db, aSale({ eventId: eventId('f2'), occurredAt: at('2026-06-01T10:05:00Z'), trainingId: true }));
    const b1 = await sell(db, aSale({ eventId: eventId('f3'), cashRegisterId: B }));
    const a3 = await sell(db, aSale({ eventId: eventId('f4'), occurredAt: at('2026-06-01T10:10:00Z'), voidTransaction: true }));
    const z1 = await registerZ(db, A, null);
    // Z2 period: A before and after Copenhagen midnight (21:30Z = 23:30 local 06-01; 22:30Z = 00:30 local 06-02), plus B.
    const a4 = await sell(db, aSale({ eventId: eventId('f5'), occurredAt: at('2026-06-01T21:30:00Z') }));
    const b2 = await sell(db, aSale({ eventId: eventId('f6'), cashRegisterId: B }));
    const a5 = await sell(db, aSale({ eventId: eventId('f7'), occurredAt: at('2026-06-01T22:30:00Z') }));
    const z2 = await registerZ(db, A, z1.throughNr);

    const aAll = [a1, a2, a3, a4, a5].map((r) => String(r.nr));
    const bAll = [b1, b2].map((r) => String(r.nr));
    const n1 = z1.rows.map((r) => r.nr).sort();
    const n2 = z2.rows.map((r) => r.nr).sort();
    // First Z covers everything the register had (incl. training + voided), and not B's rows.
    expect(n1).toEqual([a1, a2, a3].map((r) => String(r.nr)).sort());
    expect(z1.throughNr).toBe(String(a3.nr));
    expect(z1.rows.filter((r) => r.training_id)).toHaveLength(1);
    expect(z1.rows.filter((r) => r.void_transaction)).toHaveLength(1);
    // Z2 is bounded by Z1's throughNr: exactly the later A rows, none of B's.
    expect(n2).toEqual([a4, a5].map((r) => String(r.nr)).sort());
    expect(z2.throughNr).toBe(String(a5.nr));
    // Partition: union == all of A's rows, intersection empty, no B row in either.
    expect([...n1, ...n2].sort()).toEqual([...aAll].sort());
    expect(n1.filter((n) => n2.includes(n))).toEqual([]);
    expect([...n1, ...n2].filter((n) => bAll.includes(n))).toEqual([]);
    // A period past midnight lists both trans_dates.
    expect([...new Set(z2.rows.map((r) => r.trans_date))].sort()).toEqual(['2026-06-01', '2026-06-02']);
    console.log(`[S-R1/${LEG}] criteria 1/5: A nrs ${aAll.join(',')}; B nrs ${bAll.join(',')}; Z1 through ${z1.throughNr}, Z2 through ${z2.throughNr}; Z2 trans_dates ${[...new Set(z2.rows.map((r) => r.trans_date))].join(',')}`);
  }, 240_000);
});

describe(`S-R1 criteria 3 + 5 · double open on the same lock (${LEG})`, () => {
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

  it.runIf(ON_PG)('[PG, PG17-UNPROVEN, never run] criterion 4 NEGATIVE CONTROL: the same two opens without the lock both succeed', async () => {
    const db = await migratedDb();
    const state = { opened: 0 };
    const out = await Promise.all([standInOpen(db, state, false), standInOpen(db, state, false)]);
    expect(out.filter((o) => o === 'opened')).toHaveLength(2);
  }, 240_000);
});

describe(`S-R1 D-654 L-2 (not an R-1 criterion) · the nr range predicate (${LEG})`, () => {
  const D19_MAX = '9'.repeat(19);
  const D20 = `1${'0'.repeat(19)}`;
  const D36 = `1${'0'.repeat(35)}`;
  const D36_MAX = '9'.repeat(36);
  const VALUES = ['9', '10', D19_MAX, '1000000000000000000', D20, D36, D36_MAX];
  const SRC = `(VALUES ${VALUES.map((_, i) => `($${i + 2}::text)`).join(',')}) AS v(nr)`;

  it('[PGlite-proven (PG 18.3); PG17-unproven] tuple predicate with COLLATE "C" is numerically correct for 19-, 20- and 36-digit nr; plain text < is wrong (negative control)', async () => {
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
    console.log(`[S-R1/${LEG}] D-654 L-2: tuple > ${bound} gave ${tupleAfter.length} rows (20-digit and 36-digit included); plain text gave ${textAfter.length} and lost the 20-digit nr`);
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
