/**
 * U-3's gate — the consecutive number allocator (AC-5, J-04, X-02(a), PLAN.md P-D6).
 *
 * Runs against whichever driver `DATABASE_URL` selects (P-D2): PGlite locally, real Postgres 17 in
 * CI. The same file, both legs.
 *
 * ⚠️ *** THIS IS THE UNIT WHERE LOCAL GREEN PROVES THE LEAST. *** PGlite is Postgres-in-WASM on a
 * single in-process connection, and its `transaction()` serialises callers before any SQL runs. So
 * on the PGlite leg the concurrency test below is *nominally* concurrent only: `FOR UPDATE` is
 * never actually contended, because two transactions are never actually open at once. The test
 * measures and asserts that difference rather than papering over it — see
 * `describe('concurrent allocation under load')`. **Only the Postgres 17 leg is evidence that
 * `FOR UPDATE` does what this module claims.**
 *
 * Every assertion here is against real rows in `journal_transaction`, not against numbers returned
 * into a JavaScript array and nothing else. AC-5's demonstration is about a series that lands in
 * the journal across registers, so the tests land it there and let `UNIQUE (company_id, nr)` be a
 * second, independent witness.
 */
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import { resetPublicSchema } from '../support/reset-schema';
import { CHAIN_HEAD_SEED } from '../../src/contract/types';
import { createCounterAllocator } from '../../src/numbering/counter-allocator';

const ON_REAL_POSTGRES = Boolean(process.env['DATABASE_URL']);

const drivers: DbDriver[] = [];

async function migratedDb(): Promise<DbDriver> {
  const db = await createDb();
  drivers.push(db);
  // On the Postgres leg the database is shared across the run, so each test starts from a known
  // empty schema. On PGlite this is a no-op against a brand-new in-process database.
  // GUARDED (D-13, R-3): asks this connection what it is, and refuses unless it is PGlite,
  // its current_database() is a test database, or the opt-in is exactly 1. See
  // `tests/support/reset-schema.ts`.
  await resetPublicSchema(db);
  await migrate(db);
  return db;
}

afterEach(async () => {
  while (drivers.length > 0) {
    await drivers.pop()?.close();
  }
});

// ---------------------------------------------------------------------------
// Fixtures — a company with N registers, each with its own signing key and chain segment.
// ---------------------------------------------------------------------------

/** One cash register, plus the chain state a finalisation needs in order to append to it. */
interface Register {
  readonly id: string;
  readonly tag: string;
  readonly chainSegmentId: string;
  readonly signingKeyId: string;
  /** The previous transaction's signature for THIS register. Seeds at the literal `0` (AC-6). */
  lastSignature: string;
  /** Per-register counter, only so signatures are distinct. NOT the consecutive number. */
  appended: number;
}

interface Company {
  readonly id: string;
  readonly cvr: string;
  readonly registers: Register[];
}

let cvrCounter = 10_000_000;

async function seedCompany(db: Db, registerCount: number): Promise<Company> {
  const companyId = randomUUID();
  const locationId = randomUUID();
  cvrCounter += 1;
  const cvr = String(cvrCounter);

  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [companyId, cvr, `Café ${cvr}`]);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [
    locationId,
    companyId,
    'Nørrebro',
  ]);
  await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1, $2, $3)', [
    randomUUID(),
    companyId,
    '1002',
  ]);

  const registers: Register[] = [];
  for (let index = 0; index < registerCount; index += 1) {
    const id = randomUUID();
    const signingKeyId = randomUUID();
    const chainSegmentId = randomUUID();
    const tag = `${cvr}-R${index + 1}`;

    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, companyId, locationId, tag, `SN-${tag}`],
    );
    await db.query(
      `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from)
       VALUES ($1, $2, $3, 'v1', '-----BEGIN CERTIFICATE-----test-----END CERTIFICATE-----', now())`,
      [signingKeyId, companyId, id],
    );
    await db.query(
      `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [chainSegmentId, companyId, id, signingKeyId, CHAIN_HEAD_SEED],
    );

    registers.push({
      id,
      tag,
      chainSegmentId,
      signingKeyId,
      lastSignature: CHAIN_HEAD_SEED,
      appended: 0,
    });
  }

  return { id: companyId, cvr, registers };
}

const allocator = createCounterAllocator();

/**
 * One finalisation, in the shape U-4 will assemble it (PLAN.md §6 U-4): allocate `nr` → append the
 * event → append the transaction, ALL IN ONE TRANSACTION. Signing and projections are U-2's and
 * U-4's and are not simulated here; what matters for AC-5 is that the number is drawn inside the
 * same transaction the journal rows are written in.
 *
 * `hooks.onOpen` runs as the FIRST thing inside the transaction — before `allocate`, and therefore
 * before the counter row lock is taken. `hooks.onClose` runs as the last. That placement is
 * load-bearing for the concurrency test: instrumentation placed AFTER `allocate` would sit inside
 * the critical section, where by construction only one transaction can ever be, and would report
 * "one at a time" on every leg including a genuinely concurrent one.
 */
interface FinaliseHooks {
  onOpen?: () => Promise<void>;
  onClose?: () => void;
}

async function finalise(
  db: Db,
  company: Company,
  register: Register,
  hooks?: FinaliseHooks,
): Promise<string> {
  register.appended += 1;
  const signature = `sig-${register.tag}-${register.appended}`;
  const previousSignature = register.lastSignature;

  const nr = await db.transaction(async (tx) => {
    if (hooks?.onOpen) {
      await hooks.onOpen();
    }
    try {
      const allocated = await allocator.allocate(tx, company.id);

      const eventId = randomUUID();
      await tx.query(
        `INSERT INTO journal_event
             (event_id, company_id, cash_register_id, event_type, occurred_at, payload, schema_version)
         VALUES ($1, $2, $3, 'sale.finalised', now(), '{}'::jsonb, 1)`,
        [eventId, company.id, register.id],
      );
      await tx.query(
        `INSERT INTO journal_transaction (
            id, event_id, company_id, cash_register_id, nr, trans_id, trans_type,
            trans_date, trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor,
            currency, amnt_tp, training_id, signature, previous_signature, signed_message,
            signing_key_id, chain_segment_id, finalised_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'sale',
                 '2026-09-03', '12:34:56', '1002', 5000, 4000,
                 'DKK', 'C', false, $7, $8, 'msg',
                 $9, $10, now())`,
        [
          randomUUID(),
          eventId,
          company.id,
          register.id,
          allocated,
          randomUUID(),
          signature,
          previousSignature,
          register.signingKeyId,
          register.chainSegmentId,
        ],
      );

      return allocated;
    } finally {
      hooks?.onClose?.();
    }
  });

  register.lastSignature = signature;
  return nr;
}

/** Every `nr` recorded for a company, as numbers, ascending. */
async function seriesOf(db: Db, company: Company): Promise<number[]> {
  const rows = await db.query<{ nr: string }>(
    'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY nr::bigint',
    [company.id],
  );
  return rows.map((row) => Number(row.nr));
}

async function counterValue(db: Db, company: Company): Promise<bigint | undefined> {
  const rows = await db.query<{ next_value: bigint }>(
    'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
    [company.id],
  );
  return rows[0]?.next_value;
}

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

// ---------------------------------------------------------------------------
// PLAN.md §6 U-3, verification 1 — AC-5's own stated demonstration.
// ---------------------------------------------------------------------------

describe('two registers under one CVR interleaving transactions (AC-5)', () => {
  it('produce a SINGLE gap-free series that spans both registers', async () => {
    const db = await migratedDb();
    const company = await seedCompany(db, 2);
    const [a, b] = company.registers as [Register, Register];

    // Strict interleave: A, B, A, B, … Ten finalisations on each.
    for (let round = 0; round < 10; round += 1) {
      await finalise(db, company, a);
      await finalise(db, company, b);
    }

    // The series is 1…20 with no gap and no duplicate.
    expect(await seriesOf(db, company)).toEqual(range(1, 20));

    // …and it genuinely SPANS the registers rather than being two series that happen to sum.
    // A per-register allocator would give each register 1…10; the correct one gives A the odds and
    // B the evens, so neither register's own numbers are contiguous. That asymmetry is the
    // assertion that a per-register-only number (which breaches § 64) cannot pass.
    const perRegister = async (register: Register): Promise<number[]> => {
      const rows = await db.query<{ nr: string }>(
        'SELECT nr FROM journal_transaction WHERE cash_register_id = $1 ORDER BY nr::bigint',
        [register.id],
      );
      return rows.map((row) => Number(row.nr));
    };

    expect(await perRegister(a)).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17, 19]);
    expect(await perRegister(b)).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);

    // The counter is left pointing at the next number, not at the last one issued.
    expect(await counterValue(db, company)).toBe(21n);
  });
});

// ---------------------------------------------------------------------------
// PLAN.md §6 U-3, verification 2 — the defect P-D6 exists to prevent.
// ---------------------------------------------------------------------------

describe('a rolled-back finalisation consumes no number (P-D6)', () => {
  it('leaves the next finalisation with the number the failed one was holding', async () => {
    const db = await migratedDb();
    const company = await seedCompany(db, 1);
    const [register] = company.registers as [Register];

    await finalise(db, company, register);
    await finalise(db, company, register);
    expect(await counterValue(db, company)).toBe(3n);

    // A finalisation that allocates and then fails — the shape of a signing failure, a constraint
    // violation, or a crash between allocation and commit.
    await expect(
      db.transaction(async (tx) => {
        const doomed = await allocator.allocate(tx, company.id);
        expect(doomed).toBe('3');
        throw new Error('signing failed');
      }),
    ).rejects.toThrow('signing failed');

    // *** A `SEQUENCE` OR `IDENTITY` WOULD HAVE ROLLED FORWARD HERE AND THIS WOULD READ 4. ***
    expect(await counterValue(db, company)).toBe(3n);

    await finalise(db, company, register);
    expect(await seriesOf(db, company)).toEqual([1, 2, 3]);
    expect(await counterValue(db, company)).toBe(4n);
  });

  it('holds for the FIRST EVER finalisation, where the counter row itself is created lazily', async () => {
    const db = await migratedDb();
    const company = await seedCompany(db, 1);
    const [register] = company.registers as [Register];

    expect(await counterValue(db, company)).toBeUndefined();

    await expect(
      db.transaction(async (tx) => {
        expect(await allocator.allocate(tx, company.id)).toBe('1');
        throw new Error('signing failed');
      }),
    ).rejects.toThrow('signing failed');

    // The lazily created row rolled back with the transaction that created it, so the series has
    // still not started — and the first number issued is 1, not 2.
    expect(await counterValue(db, company)).toBeUndefined();
    expect(await finalise(db, company, register)).toBe('1');
    expect(await seriesOf(db, company)).toEqual([1]);
  });
});

// ---------------------------------------------------------------------------
// PLAN.md §6 U-3, verification 3.
// ---------------------------------------------------------------------------

describe("two companies' series are independent", () => {
  it('each starts at 1 and neither sees the other, even when interleaved', async () => {
    const db = await migratedDb();
    const first = await seedCompany(db, 1);
    const second = await seedCompany(db, 1);
    const [firstRegister] = first.registers as [Register];
    const [secondRegister] = second.registers as [Register];

    await finalise(db, first, firstRegister);
    await finalise(db, second, secondRegister);
    await finalise(db, first, firstRegister);
    await finalise(db, second, secondRegister);
    await finalise(db, first, firstRegister);

    expect(await seriesOf(db, first)).toEqual([1, 2, 3]);
    expect(await seriesOf(db, second)).toEqual([1, 2]);
    expect(await counterValue(db, first)).toBe(4n);
    expect(await counterValue(db, second)).toBe(3n);
  });
});

// ---------------------------------------------------------------------------
// PLAN.md §6 U-3, verification 4 — and the one whose value depends on which leg is running.
// ---------------------------------------------------------------------------

const WORKERS = 8;
const PER_WORKER = 12;
const TOTAL = WORKERS * PER_WORKER;

describe('concurrent allocation under load', () => {
  it('produces no duplicate and no gap, and reports how concurrent it actually was', async () => {
    const db = await migratedDb();
    // One register per worker: eight registers under one CVR, all finalising at once. That is the
    // AC-5 scenario at load, not a loop wearing a Promise.all costume.
    const company = await seedCompany(db, WORKERS);

    let inFlight = 0;
    let maxInFlight = 0;

    const worker = async (register: Register): Promise<string[]> => {
      const allocated: string[] = [];
      for (let index = 0; index < PER_WORKER; index += 1) {
        allocated.push(
          await finalise(db, company, register, {
            // Counted at transaction OPEN, before `allocate` takes the row lock — so this measures
            // how many transactions are genuinely open at once, which is the thing in question.
            // The 2 ms sleep lets the other workers get their own transactions open before this
            // one races ahead to `FOR UPDATE`; without it a fast machine can hand them out one at
            // a time and under-report real concurrency.
            onOpen: async () => {
              inFlight += 1;
              maxInFlight = Math.max(maxInFlight, inFlight);
              await sleep(2);
            },
            onClose: () => {
              inFlight -= 1;
            },
          }),
        );
      }
      return allocated;
    };

    const returned = (await Promise.all(company.registers.map(worker))).flat().map(Number);

    // 1. Nothing was handed out twice, and nothing was skipped — as returned by the allocator…
    expect([...returned].sort((left, right) => left - right)).toEqual(range(1, TOTAL));
    // …and as recorded in the journal, where `UNIQUE (company_id, nr)` is a second, independent
    // witness: a duplicate would have failed the insert, not just this assertion.
    expect(await seriesOf(db, company)).toEqual(range(1, TOTAL));
    expect(await counterValue(db, company)).toBe(BigInt(TOTAL + 1));

    // 2. Was it GENUINELY concurrent? This is the assertion that stops the test lying on the leg
    //    where it cannot be. The observed figure is printed so the CI log carries the evidence
    //    rather than only the verdict.
    console.log(
      `[U-3 concurrency] driver=${ON_REAL_POSTGRES ? 'postgres' : 'pglite'} ` +
        `workers=${WORKERS} allocations=${TOTAL} max concurrently-open transactions=${maxInFlight}`,
    );

    if (ON_REAL_POSTGRES) {
      // Real Postgres, real connection pool: several transactions are open at once and are made to
      // take turns by `FOR UPDATE` and by nothing else. THIS is the evidence for P-D6.
      expect(maxInFlight).toBeGreaterThanOrEqual(2);
    } else {
      // PGlite is one in-process connection and serialises `transaction()` callers before any SQL
      // runs, so the transactions never overlap and `FOR UPDATE` is never contended. The result
      // above is therefore correct but UNPROVEN as a concurrency result on this leg.
      //
      // Asserted rather than merely commented: if a future PGlite gains real concurrency this
      // fails, and that failure is worth having — it would change what a local green run means.
      expect(maxInFlight).toBe(1);
    }
  });
});

// ---------------------------------------------------------------------------
// The mechanism itself — a guard against a later unit "simplifying" it back into a sequence.
// ---------------------------------------------------------------------------

describe('the mechanism is a counter row, not a sequence (P-D6)', () => {
  it('has no sequence and no identity column anywhere in the schema', async () => {
    const db = await migratedDb();
    const company = await seedCompany(db, 1);

    // ⚠️ ALLOCATE FIRST (U-3 review finding A, closed by U-S1). This guard used to read the schema
    // without ever calling `allocate`, so it could not catch the regression it names: a rewrite
    // that created a sequence LAZILY, on first allocation, left the catalogue empty at migration
    // time and the test green. One real allocation is what makes the query mean anything.
    expect(await allocator.allocate(db, company.id)).toBe('1');

    // A `SEQUENCE`, a `serial`/`bigserial` column or a `GENERATED … AS IDENTITY` column would all
    // show up here, and all three roll forward on rollback.
    //
    // ⚠️ `sequence_schema = 'public'` (U-3 review finding B). Its sibling below already filtered on
    // the schema and this one did not — an asymmetry that would have made this half of the guard
    // report a system sequence from another schema and fail for the wrong reason, or, once the
    // application runs under a non-`public` search_path, miss the sequence it exists to catch.
    //
    // ⚠️ ONE EXACT, NAMED EXCEPTION (item 3, U-C1, D-169). The catalogue's two price-history tables
    // order their rows by a `GENERATED ALWAYS AS IDENTITY` `seq` (frozen DDL, `.planning/menu-catalogue/
    // PLAN.md` §2.1, AC-8). That is ordering, not numbering: a gap there loses nothing, nothing
    // statutory reads it, and it is not `nr`. They are listed BY NAME, so any other sequence or
    // identity column — above all one on a journal or numbering table — still turns this red.
    const CATALOGUE_HISTORY_IDENTITIES = [
      { table_name: 'catalogue_option_price', column_name: 'seq' },
      { table_name: 'catalogue_variant_price', column_name: 'seq' },
    ];
    // (`information_schema.sequences` does not list an identity column's internal sequence, so the
    // exception touches only the identity half below; this half is unchanged and stays empty.)
    const sequences = await db.query(
      `SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public'`,
    );
    expect(sequences).toEqual([]);

    const identities = await db.query(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND is_identity = 'YES'
        ORDER BY table_name, column_name`,
    );
    expect(identities).toEqual(CATALOGUE_HISTORY_IDENTITIES);

    const [counter] = await db.query<{ data_type: string; column_default: string | null }>(
      `SELECT data_type, column_default FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'consecutive_number_counter'
          AND column_name = 'next_value'`,
    );
    expect(counter?.data_type).toBe('bigint');
    expect(counter?.column_default).toBe('1');
  });

  it('allocates inside the caller transaction and never opens one of its own', async () => {
    const db = await migratedDb();
    const company = await seedCompany(db, 1);

    // If `allocate` opened its own transaction, this inner allocation would commit independently
    // and survive the outer rollback — which is exactly how the gaps come back.
    await expect(
      db.transaction(async (tx) => {
        await allocator.allocate(tx, company.id);
        await allocator.allocate(tx, company.id);
        throw new Error('outer rolls back');
      }),
    ).rejects.toThrow('outer rolls back');

    expect(await counterValue(db, company)).toBeUndefined();
  });

  /**
   * ⚠️ A KNOWN HAZARD, PINNED RATHER THAN LEFT TO BE DISCOVERED (U-3 review finding E, written down
   * by U-S1).
   *
   * `src/numbering/port.ts` warned at length about passing the WRONG TRANSACTION and said nothing
   * about the other way to break the same guarantee: **allocating twice inside one finalisation.**
   * Every call consumes a number. A finalisation that allocates, re-allocates on some retry path,
   * then COMMITS has burned a number that appears on no transaction — a permanent gap in a series
   * § 64 nr. 2 litra b requires to be gap-free.
   *
   * **Nothing catches it, and no constraint could**: the counter cannot tell a number that was
   * consumed and used from one that was consumed and dropped, and the transaction commits, so
   * nothing rolls back. It is invisible until an audit counts the series.
   *
   * This test ASSERTS THE HAZARD EXISTS. It is the shape U-1 used for the `transaction_payment`
   * duplicate before D-21 closed it: if a later unit adds a guard — a per-finalisation allocation
   * token, say — this goes red and somebody removes it deliberately rather than the guard being
   * added on top of a test that never noticed. **U-4 is the consumer that could make this mistake.**
   */
  it('BURNS A NUMBER when one finalisation allocates twice and commits — an undetectable gap', async () => {
    const db = await migratedDb();
    const company = await seedCompany(db, 1);

    const used: string[] = [];
    await db.transaction(async (tx) => {
      // The accident: an allocation, then a "retry" that allocates again inside the same
      // transaction instead of retrying the transaction.
      const abandoned = await allocator.allocate(tx, company.id);
      const actuallyUsed = await allocator.allocate(tx, company.id);
      expect(abandoned).toBe('1');
      used.push(actuallyUsed);
    });
    await db.transaction(async (tx) => {
      used.push(await allocator.allocate(tx, company.id));
    });

    // '1' was consumed and dropped on the floor. The series that reaches the journal starts at '2'.
    expect(used).toEqual(['2', '3']);
    // And the counter agrees with itself — there is no state anywhere recording that '1' is missing.
    expect(await counterValue(db, company)).toBe(4n);
  });
});
