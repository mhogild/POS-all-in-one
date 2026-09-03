/**
 * VERIFIER's independent exercise of PLAN.md §8 V-4 (build unit U-3, AC-5 / J-04 / X-02(a)).
 *
 * This file is NOT part of U-3's deliverable and imports NOTHING from
 * `tests/numbering/counter-allocator.test.ts`. Every fixture, every helper and every assertion here
 * is written from the SPEC and the migration, not from the coder's test. A bug in a shared helper
 * would otherwise hide from both of us.
 *
 * It drives `createCounterAllocator()` the way U-4 will: inside a CALLER-OWNED transaction, with
 * real `journal_event` / `journal_transaction` rows written in the same transaction, so that
 * `UNIQUE (company_id, nr)` is an independent second witness to every claim below.
 *
 * Legs:
 *   DATABASE_URL unset -> PGlite. Single in-process connection; `transaction()` serialises callers
 *                         before any SQL runs, so `FOR UPDATE` is NEVER contended. The contention
 *                         probes below detect that and report UNPROVEN rather than passing quietly.
 *   DATABASE_URL set   -> real Postgres 17. The only leg on which the concurrency claims are
 *                         evidence.
 */
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import { createCounterAllocator } from '../../src/numbering/counter-allocator';

const REAL_PG = Boolean(process.env['DATABASE_URL']);
const LEG = REAL_PG ? 'postgres17' : 'pglite';

const say = (message: string): void => {
  console.log(`[V-4 verifier ${LEG}] ${message}`);
};

const open: DbDriver[] = [];

async function freshDb(): Promise<DbDriver> {
  const db = await createDb();
  open.push(db);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db);
  return db;
}

/** A second, INDEPENDENT connection to the same database. Only meaningful on real Postgres. */
async function observer(): Promise<DbDriver | undefined> {
  if (!REAL_PG) return undefined;
  const db = await createDb();
  open.push(db);
  return db;
}

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

// ---------------------------------------------------------------------------
// Fixtures, written from db/migrations/0001_event_core.sql.
// ---------------------------------------------------------------------------

interface Till {
  readonly id: string;
  readonly segmentId: string;
  readonly keyId: string;
  /** Advanced ONLY on commit — a rolled-back attempt leaves no row, so its predecessor is reusable. */
  chainHead: string;
}

interface Cvr {
  readonly id: string;
  readonly cvr: string;
  readonly tills: Till[];
}

let cvrSeq = 30_000_000;

async function seed(db: Db, tillCount: number): Promise<Cvr> {
  const id = randomUUID();
  const locationId = randomUUID();
  cvrSeq += 1;
  const cvr = String(cvrSeq);

  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [id, cvr, `V4 ${cvr}`]);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [
    locationId,
    id,
    'V4 location',
  ]);

  const tills: Till[] = [];
  for (let i = 0; i < tillCount; i += 1) {
    const tillId = randomUUID();
    const keyId = randomUUID();
    const segmentId = randomUUID();
    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1, $2, $3, $4, $5)`,
      [tillId, id, locationId, `${cvr}-T${i + 1}`, `SN-${cvr}-${i + 1}`],
    );
    await db.query(
      `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from)
       VALUES ($1, $2, $3, 'v1', 'PEM', now())`,
      [keyId, id, tillId],
    );
    await db.query(
      `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
       VALUES ($1, $2, $3, $4, '0', now())`,
      [segmentId, id, tillId, keyId],
    );
    tills.push({ id: tillId, segmentId, keyId, chainHead: '0' });
  }

  return { id, cvr, tills };
}

const allocator = createCounterAllocator();

/**
 * Wraps a `Db` so a probe can pause the allocator BETWEEN its own statements without editing it.
 * `gate` is called after the Nth query the allocator issues; query 1 is the cold
 * `SELECT ... FOR UPDATE`, which on a company with no counter row locks nothing at all.
 */
function gatedTx(tx: Db, gate: (queryIndex: number) => Promise<void>): Db {
  let seen = 0;
  const wrapped: Db = {
    query: async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
      const index = (seen += 1);
      const rows = await tx.query<T>(sql, params);
      await gate(index);
      return rows;
    },
    transaction: <T>(fn: (inner: Db) => Promise<T>): Promise<T> => fn(wrapped),
  };
  return wrapped;
}

/**
 * A rendezvous that GIVES UP after `timeoutMs` instead of hanging. On PGlite the parties can never
 * be co-resident, so it always times out — and `reached` is how the probe reports that its
 * contention was nominal rather than real.
 */
class Barrier {
  /** CO-RESIDENT parties, not cumulative arrivals. A party that times out leaves again. */
  private inside = 0;
  private waiters = new Set<() => void>();
  /** True only if `parties` transactions were paused here AT THE SAME MOMENT. */
  reached = false;
  peak = 0;

  constructor(
    private readonly parties: number,
    private readonly timeoutMs: number,
  ) {}

  async arrive(): Promise<void> {
    this.inside += 1;
    this.peak = Math.max(this.peak, this.inside);
    try {
      if (this.inside >= this.parties) {
        this.reached = true;
        for (const w of this.waiters) w();
        this.waiters.clear();
        return;
      }
      let release!: () => void;
      const opened = new Promise<void>((resolve) => {
        release = resolve;
      });
      this.waiters.add(release);
      await Promise.race([opened, sleep(this.timeoutMs)]);
      this.waiters.delete(release);
    } finally {
      this.inside -= 1;
    }
  }
}

interface Attempt {
  /** Throw after allocating, so the whole finalisation rolls back. */
  readonly doomed?: boolean;
  /** Called after the allocator's Nth statement, inside the caller transaction. */
  readonly gate?: (queryIndex: number) => Promise<void>;
}

/**
 * One finalisation exactly as U-4 will assemble it: ONE transaction containing the allocation and
 * both journal rows. Returns the allocated number, or throws if `doomed`.
 */
async function finalise(db: Db, cvr: Cvr, till: Till, attempt: Attempt = {}): Promise<string> {
  const signature = `sig-${randomUUID()}`;
  const predecessor = till.chainHead;

  const nr = await db.transaction(async (raw) => {
    const tx = attempt.gate ? gatedTx(raw, attempt.gate) : raw;
    const allocated = await allocator.allocate(tx, cvr.id);
    if (attempt.doomed) throw new Error(`doomed after allocating ${allocated}`);

    const eventId = randomUUID();
    await raw.query(
      `INSERT INTO journal_event
           (event_id, company_id, cash_register_id, event_type, occurred_at, payload, schema_version)
       VALUES ($1, $2, $3, 'sale.finalised', now(), '{}'::jsonb, 1)`,
      [eventId, cvr.id, till.id],
    );
    await raw.query(
      `INSERT INTO journal_transaction (
          id, event_id, company_id, cash_register_id, nr, trans_id, trans_type,
          trans_date, trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor,
          currency, amnt_tp, signature, previous_signature, signed_message,
          signing_key_id, chain_segment_id, finalised_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'sale',
               '2026-09-03', '10:00:00', '9001', 2500, 2000,
               'DKK', 'C', $7, $8, 'msg', $9, $10, now())`,
      [
        randomUUID(),
        eventId,
        cvr.id,
        till.id,
        allocated,
        randomUUID(),
        signature,
        predecessor,
        till.keyId,
        till.segmentId,
      ],
    );
    return allocated as string;
  });

  till.chainHead = signature; // only on commit
  return nr;
}

/** The committed series for a CVR, straight out of the journal. */
async function series(db: Db, cvr: Cvr): Promise<number[]> {
  const rows = await db.query<{ nr: string }>(
    'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY nr::bigint',
    [cvr.id],
  );
  return rows.map((r) => Number(r.nr));
}

async function counter(db: Db, cvr: Cvr): Promise<bigint | undefined> {
  const rows = await db.query<{ next_value: bigint }>(
    'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
    [cvr.id],
  );
  return rows[0]?.next_value;
}

const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

/** THE criterion, in one place: k committed finalisations must be exactly 1..k, and no more. */
async function expectGapFree(db: Db, cvr: Cvr, committed: number): Promise<void> {
  expect(await series(db, cvr)).toEqual(upTo(committed));
  expect(await counter(db, cvr)).toBe(BigInt(committed + 1));
}

// ---------------------------------------------------------------------------
// V-4 clause 1 — two registers interleaving under one CVR => ONE gap-free series.
// ---------------------------------------------------------------------------

describe('V-4 clause 1: two registers, one CVR, interleaved', () => {
  it('is one gap-free series that spans both tills, and cannot be two per-till series', async () => {
    const db = await freshDb();
    const cvr = await seed(db, 2);
    const [a, b] = cvr.tills as [Till, Till];

    const order: Array<'a' | 'b'> = [];
    for (let i = 0; i < 9; i += 1) {
      await finalise(db, cvr, a);
      order.push('a');
      await finalise(db, cvr, b);
      order.push('b');
    }
    // Deliberately break the strict alternation so a "per-till, then merged" implementation cannot
    // coincidentally produce the same answer: three in a row on till B.
    for (let i = 0; i < 3; i += 1) {
      await finalise(db, cvr, b);
      order.push('b');
    }

    await expectGapFree(db, cvr, 21);

    const forTill = async (till: Till): Promise<number[]> => {
      const rows = await db.query<{ nr: string }>(
        'SELECT nr FROM journal_transaction WHERE cash_register_id = $1 ORDER BY nr::bigint',
        [till.id],
      );
      return rows.map((r) => Number(r.nr));
    };

    // The numbers each till actually received must match the ORDER OF FINALISATION across the CVR.
    const expectedA = order.map((who, i) => (who === 'a' ? i + 1 : 0)).filter(Boolean);
    const expectedB = order.map((who, i) => (who === 'b' ? i + 1 : 0)).filter(Boolean);
    expect(await forTill(a)).toEqual(expectedA);
    expect(await forTill(b)).toEqual(expectedB);

    // A per-register allocator would give BOTH tills a run starting at 1. Neither may.
    expect(expectedA[0]).toBe(1);
    expect(expectedB[0]).toBe(2);
    expect(await forTill(a)).not.toEqual(upTo(9));
    expect(await forTill(b)).not.toEqual(upTo(12));

    // The scope is structural, not incidental: exactly one counter row per CVR, keyed by company
    // alone, with no register column anywhere on it.
    const rows = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'consecutive_number_counter'
        ORDER BY column_name`,
      [],
    );
    expect(rows.map((r) => r.column_name)).toEqual(['company_id', 'next_value']);

    const [count] = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM consecutive_number_counter',
      [],
    );
    expect(count?.n).toBe(1);
    say(`clause 1: 21 finalisations over 2 tills -> series 1..21, one counter row`);
  });
});

// ---------------------------------------------------------------------------
// V-4 clause 2 — roll one back => STILL gap-free.
// ---------------------------------------------------------------------------

describe('V-4 clause 2: rollbacks consume no number', () => {
  it('rolls back mid-series, at the very first allocation, and twice in a row', async () => {
    const db = await freshDb();
    const cvr = await seed(db, 2);
    const [a, b] = cvr.tills as [Till, Till];

    // (i) the FIRST EVER finalisation fails — the counter row itself is created and rolled back.
    await expect(finalise(db, cvr, a, { doomed: true })).rejects.toThrow('doomed after allocating 1');
    expect(await counter(db, cvr)).toBeUndefined();
    expect(await series(db, cvr)).toEqual([]);

    // (ii) the next one still gets 1.
    expect(await finalise(db, cvr, a)).toBe('1');
    await expectGapFree(db, cvr, 1);

    // (iii) two consecutive failures mid-series, on different tills, then a success.
    await expect(finalise(db, cvr, b, { doomed: true })).rejects.toThrow('doomed after allocating 2');
    await expect(finalise(db, cvr, a, { doomed: true })).rejects.toThrow('doomed after allocating 2');
    expect(await counter(db, cvr)).toBe(2n);
    expect(await finalise(db, cvr, b)).toBe('2');
    await expectGapFree(db, cvr, 2);

    // (iv) and the series keeps going contiguously afterwards.
    await finalise(db, cvr, a);
    await finalise(db, cvr, b);
    await expectGapFree(db, cvr, 4);
    say('clause 2: 3 rolled-back finalisations (one of them the first ever) consumed 0 numbers');
  });

  it('rolls back a failure caused by a REAL constraint violation, not a thrown Error', async () => {
    // A hand-thrown Error proves the transaction unwinds. A duplicate-key failure proves the
    // database's own abort path does too, which is the shape a signing/insert failure really takes.
    const db = await freshDb();
    const cvr = await seed(db, 1);
    const [till] = cvr.tills as [Till];

    await finalise(db, cvr, till);

    const clashingEventId = randomUUID();
    await db.query(
      `INSERT INTO journal_event
           (event_id, company_id, cash_register_id, event_type, occurred_at, payload, schema_version)
       VALUES ($1, $2, $3, 'sale.started', now(), '{}'::jsonb, 1)`,
      [clashingEventId, cvr.id, till.id],
    );

    await expect(
      db.transaction(async (tx) => {
        await allocator.allocate(tx, cvr.id);
        // Same primary key as the row inserted above -> Postgres aborts the transaction itself.
        await tx.query(
          `INSERT INTO journal_event
               (event_id, company_id, cash_register_id, event_type, occurred_at, payload, schema_version)
           VALUES ($1, $2, $3, 'sale.started', now(), '{}'::jsonb, 1)`,
          [clashingEventId, cvr.id, till.id],
        );
      }),
    ).rejects.toThrow();

    expect(await counter(db, cvr)).toBe(2n);
    expect(await finalise(db, cvr, till)).toBe('2');
    await expectGapFree(db, cvr, 2);
    say('clause 2: a database-driven abort also consumed 0 numbers');
  });
});

// ---------------------------------------------------------------------------
// The path nobody was assigned: COLD START UNDER CONTENTION.
//
// Both probes gate every party immediately after the allocator's first statement — the cold
// `SELECT ... FOR UPDATE`, which finds no row and therefore locks NOTHING. Only then are they
// released, so they all race into `INSERT ... ON CONFLICT DO NOTHING` together. This is the
// ordering the happy path never produces on its own.
// ---------------------------------------------------------------------------

describe('cold start under contention (unassigned path, P-D6)', () => {
  it('four simultaneous FIRST-EVER allocations, all committing, produce 1..4', async () => {
    const db = await freshDb();
    const cvr = await seed(db, 4);
    const barrier = new Barrier(4, 600);

    const results = await Promise.all(
      cvr.tills.map((till) =>
        finalise(db, cvr, till, {
          gate: async (index) => {
            if (index === 1) await barrier.arrive();
          },
        }),
      ),
    );

    say(
      `cold-start (all commit): co-resident-at-the-cold-SELECT=${barrier.peak}/4 ` +
        `genuinely contended=${barrier.reached} ` +
        `returned=[${[...results].sort().join(',')}]`,
    );
    expect([...results].map(Number).sort((l, r) => l - r)).toEqual(upTo(4));
    await expectGapFree(db, cvr, 4);
    if (REAL_PG) expect(barrier.reached).toBe(true);
  });

  it('six simultaneous FIRST-EVER allocations, half of them rolling back, produce 1..3', async () => {
    // THE sharp one. If `INSERT ... ON CONFLICT DO NOTHING` did not make the losers wait on the
    // winner's uncommitted row, a rolled-back winner would leave its number stranded and the
    // committed series would start at 2 — a gap at 1, on a company's very first sale, on Postgres
    // only. Tills 0, 2 and 4 roll back; 1, 3 and 5 commit.
    const db = await freshDb();
    const cvr = await seed(db, 6);
    const barrier = new Barrier(6, 600);

    const outcomes = await Promise.allSettled(
      cvr.tills.map((till, i) =>
        finalise(db, cvr, till, {
          doomed: i % 2 === 0,
          gate: async (index) => {
            if (index === 1) await barrier.arrive();
          },
        }),
      ),
    );

    const committed = outcomes.filter((o) => o.status === 'fulfilled');
    const rejected = outcomes.filter((o) => o.status === 'rejected');
    say(
      `cold-start (3 roll back): co-resident-at-the-cold-SELECT=${barrier.peak}/6 ` +
        `genuinely contended=${barrier.reached} ` +
        `committed=${committed.length} rejected=${rejected.length} ` +
        `numbers=[${committed.map((o) => (o as PromiseFulfilledResult<string>).value).sort().join(',')}]`,
    );

    expect(committed).toHaveLength(3);
    expect(rejected).toHaveLength(3);
    // *** THE CRITERION: three committed finalisations must be numbered exactly 1, 2, 3. ***
    await expectGapFree(db, cvr, 3);
    if (REAL_PG) expect(barrier.reached).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Warm contention with rollbacks mixed in — V-4's two clauses at the same time.
// ---------------------------------------------------------------------------

describe('sustained contention with interleaved rollbacks', () => {
  it('keeps the series gap-free while a third of the finalisations fail', async () => {
    const db = await freshDb();
    const TILLS = 6;
    const ROUNDS = 6;
    const db2 = db;
    const cvr = await seed(db2, TILLS);

    let committed = 0;
    let failed = 0;

    await Promise.all(
      cvr.tills.map(async (till, tillIndex) => {
        for (let round = 0; round < ROUNDS; round += 1) {
          const doomed = (tillIndex + round) % 3 === 0;
          try {
            await finalise(db, cvr, till, { doomed });
            committed += 1;
          } catch (error) {
            if (!doomed) throw error;
            failed += 1;
          }
        }
      }),
    );

    say(`sustained: ${committed} committed, ${failed} rolled back, over ${TILLS} tills`);
    expect(committed + failed).toBe(TILLS * ROUNDS);
    expect(failed).toBeGreaterThan(0);
    await expectGapFree(db, cvr, committed);
  });
});

// ---------------------------------------------------------------------------
// Cross-CVR independence, including concurrently.
// ---------------------------------------------------------------------------

describe('cross-company independence', () => {
  it('three CVRs allocating at the same time keep three separate series, each from 1', async () => {
    const db = await freshDb();
    const companies = [await seed(db, 3), await seed(db, 3), await seed(db, 3)];

    await Promise.all(
      companies.flatMap((cvr) =>
        cvr.tills.map(async (till) => {
          for (let i = 0; i < 4; i += 1) await finalise(db, cvr, till);
        }),
      ),
    );

    for (const cvr of companies) {
      await expectGapFree(db, cvr, 12);
    }

    const [rows] = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM consecutive_number_counter',
      [],
    );
    expect(rows?.n).toBe(3);

    // No CVR's numbers leaked into another's journal.
    const spread = await db.query<{ company_id: string; n: number }>(
      'SELECT company_id, count(*)::int AS n FROM journal_transaction GROUP BY company_id',
      [],
    );
    expect(spread.map((r) => r.n).sort()).toEqual([12, 12, 12]);
    say('cross-company: 3 CVRs x 12 concurrent finalisations -> three independent 1..12 series');
  });
});

// ---------------------------------------------------------------------------
// The MECHANISM, observed on the running system rather than read in a comment.
// ---------------------------------------------------------------------------

describe('mechanism (P-D6, P-D2) checked against the live database', () => {
  it('has no sequence and no identity column, read from the catalogue directly', async () => {
    const db = await freshDb();

    // pg_class/pg_attribute rather than information_schema — a different code path from the
    // coder's test, so a wrong view definition cannot make both of us agree.
    const [seqs] = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'S' AND n.nspname = 'public'`,
      [],
    );
    expect(seqs?.n).toBe(0);

    const [idents] = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_attribute a
         JOIN pg_class c ON c.oid = a.attrelid
         JOIN pg_namespace ns ON ns.oid = c.relnamespace
        WHERE ns.nspname = 'public' AND c.relkind = 'r' AND a.attidentity <> ''`,
      [],
    );
    expect(idents?.n).toBe(0);

    // And nothing in the migration is wired to a sequence behind the scenes.
    const [serials] = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_attrdef d
         JOIN pg_class c ON c.oid = d.adrelid
         JOIN pg_namespace ns ON ns.oid = c.relnamespace
        WHERE ns.nspname = 'public'
          AND pg_get_expr(d.adbin, d.adrelid) LIKE '%nextval%'`,
      [],
    );
    expect(serials?.n).toBe(0);
    say('mechanism: 0 sequences, 0 identity columns, 0 nextval defaults in the live schema');
  });

  it('takes a ROW LOCK and no advisory lock, observed from a second connection', async () => {
    const db = await freshDb();
    const cvr = await seed(db, 2);
    await finalise(db, cvr, cvr.tills[0] as Till); // warm the counter row

    const watcher = await observer();
    if (!watcher) {
      say('mechanism: lock observation UNPROVEN on this leg — PGlite has one connection');
      return;
    }

    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    let observed: { advisory: number; onCounter: number; waiting: number } | undefined;

    const holder = db.transaction(async (tx) => {
      const mine = await allocator.allocate(tx, cvr.id);
      await held;
      return mine;
    });

    await sleep(250);
    // A second allocation that must block on the first one's row lock.
    const blocked = db.transaction(async (tx) => allocator.allocate(tx, cvr.id));
    await sleep(750);

    const [advisory] = await watcher.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory'`,
      [],
    );
    const [onCounter] = await watcher.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_locks l
         JOIN pg_class c ON c.oid = l.relation
        WHERE c.relname = 'consecutive_number_counter'`,
      [],
    );
    const [waiting] = await watcher.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`,
      [],
    );
    observed = { advisory: advisory?.n ?? -1, onCounter: onCounter?.n ?? -1, waiting: waiting?.n ?? -1 };

    release();
    const first = await holder;
    const second = await blocked;

    say(
      `mechanism: advisory locks held during allocation=${observed.advisory}, ` +
        `locks on consecutive_number_counter=${observed.onCounter}, ` +
        `ungranted lock waits=${observed.waiting}; first=${first} second=${second}`,
    );

    // P-D6: no advisory locks, ever. This is the claim being checked, not the comment.
    expect(observed.advisory).toBe(0);
    // The counter row really is the serialisation point: someone was queued behind a lock on it.
    expect(observed.onCounter).toBeGreaterThan(0);
    expect(observed.waiting).toBeGreaterThan(0);
    // And the blocked allocation got the NEXT number, not the same one.
    expect(Number(second)).toBe(Number(first) + 1);
  });
});
