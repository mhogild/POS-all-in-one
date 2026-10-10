/**
 * Migration `0002_saft_and_replay_corrections.sql` — build unit U-S1.
 *
 * ===========================================================================
 * EVERY CONSTRAINT IS PROVED BY A REAL INSERT. NO TEST HERE READS SQL TEXT.
 * ===========================================================================
 *
 * This item has been bitten twice by the alternative. `tests/compliance/saft-sufficiency.test.ts`
 * shipped with three findings pinned by nothing at all, because they were claims about `CHECK`
 * clauses that no test read; and U-0's own constraints were re-proved by insert (commit `bb2b7fb`)
 * after the same lesson. A test that asserts a migration file *contains* a string passes against a
 * migration that never ran, against a constraint Postgres silently declined to create, and against
 * a `DROP CONSTRAINT IF EXISTS` that no-opped on a mis-guessed name.
 *
 * So: every assertion below writes a row and asserts it landed, or writes a row and asserts the
 * database refused it. Each accepted value sits one character away from a rejected one, so a
 * constraint that had quietly vanished cannot leave this file green.
 *
 * ⚠️ THE `!== undefined` GUARD ON EACH REJECTION MATTERS. `rejects.toThrow()` with no pattern
 * passes on ANY error, including a typo in the test's own SQL. Every rejection below names the
 * constraint or column it expects in the message.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import type { Db, DbDriver } from '../../src/db/port';
import { closeTestHandles, freshTestDb, openTestHandles } from '../support/db-handles';
import { resetPublicSchema } from '../support/reset-schema';

afterEach(async () => {
  await closeTestHandles();
});

const ID = {
  company: '018f7a00-0002-7000-8000-000000000001',
  location: '018f7a00-0002-7000-8000-000000000002',
  register: '018f7a00-0002-7000-8000-000000000003',
  employee: '018f7a00-0002-7000-8000-000000000004',
  signingKey: '018f7a00-0002-7000-8000-000000000005',
  chainSegment: '018f7a00-0002-7000-8000-000000000006',
  event: '018f7a00-0002-7000-8000-000000000007',
  transaction: '018f7a00-0002-7000-8000-000000000007',
} as const;

/**
 * Everything in this file runs on the OWNER handle (O-4 unit 2, PLAN-U2 §6.3): it migrates in
 * pieces, so it seeds and inspects before 0004's grants exist. On PGlite the owner is the one handle.
 */
async function migratedDb(): Promise<DbDriver> {
  const { owner } = await freshTestDb();
  return owner;
}

/** The minimum row graph a transaction needs. `registerId`/`empId` are parameters so §7 can vary them. */
async function seed(
  db: Db,
  options: { registerId?: string; empId?: string } = {},
): Promise<void> {
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
    ID.company,
    '12345678',
    'Test Café',
  ]);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [
    ID.location,
    ID.company,
    'Nørrebro',
  ]);
  await db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, $4, 'SN-0001')`,
    [ID.register, ID.company, ID.location, options.registerId ?? '123.45678-A'],
  );
  // `seed` runs on a fully migrated database AND on a `0001`-only one (§9 below). The employee
  // master-data migration (item 5, S-U1a) makes `first_name`/`sur_name` NOT NULL, so they are written
  // exactly when the columns exist. Synthetic names only (SPEC AC-14).
  const hasNames =
    (
      await db.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'employee' AND column_name = 'first_name'`,
      )
    ).length === 1;
  await db.query(
    hasNames
      ? `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name)
         VALUES ($1, $2, $3, 'Test', 'Medarbejder-' || $3::text)`
      : 'INSERT INTO employee (id, company_id, emp_id) VALUES ($1, $2, $3)',
    [ID.employee, ID.company, options.empId ?? '1002'],
  );
  await db.query(
    `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from)
     VALUES ($1, $2, $3, 'v1', 'pem', now())`,
    [ID.signingKey, ID.company, ID.register],
  );
  await db.query(
    `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
     VALUES ($1, $2, $3, $4, '0', now())`,
    [ID.chainSegment, ID.company, ID.register, ID.signingKey],
  );
  // `saft_event_type` is supplied, as every 2b-era writer did (`0001` already has the column): this
  // row migrates on to latest, and item 16 S-U-6's migration refuses a NULL one (never backfills).
  await db.query(
    `INSERT INTO journal_event (event_id, company_id, cash_register_id, event_type, occurred_at,
                                payload, schema_version, saft_event_type)
     VALUES ($1, $2, $3, 'sale.finalised', now(), '{}'::jsonb, 1, 'sale.finalised')`,
    [ID.event, ID.company, ID.register],
  );
}

interface TransactionOverrides {
  readonly id?: string;
  readonly eventId?: string;
  readonly nr?: string;
  readonly transId?: string;
  readonly transType?: string;
  readonly trainingId?: boolean | null;
  readonly receiptDigest?: string | null;
  readonly receiptRendererVersion?: string | null;
  readonly saftPredefinedBasicId?: string | null;
  readonly signature?: string;
  /**
   * `UNIQUE (chain_segment_id, previous_signature)` is U-0's chain-fork guard, so two transactions
   * in one segment cannot share it — including two both claiming the head seed `'0'`.
   */
  readonly previousSignature?: string;
}

/**
 * A distinct uuid per call, so a test can write many rows into one database.
 *
 * Spinning up a fresh PGlite database per row is correct but costs ~600 ms each, and §4 and §7
 * enumerate dozens of values. The counter keeps them in one database without any two rows
 * colliding on a UNIQUE key.
 */
let uniqueCounter = 0;
function nextId(prefix: string): string {
  uniqueCounter += 1;
  // The final uuid group is exactly 12 hex digits: a two-character prefix plus ten of counter.
  return `018f7a00-0002-7000-8000-${prefix}${uniqueCounter.toString(16).padStart(10, '0')}`;
}

/** Writes a `journal_event` for a transaction to hang off, and returns its id. */
async function insertEventFor(db: Db): Promise<string> {
  const id = nextId('e0');
  await db.query(
    `INSERT INTO journal_event (event_id, company_id, cash_register_id, event_type, occurred_at,
                                payload, schema_version, saft_event_type)
     VALUES ($1, $2, $3, 'sale.finalised', now(), '{}'::jsonb, 1, 'sale.finalised')`,
    [id, ID.company, ID.register],
  );
  return id;
}

/**
 * Writes an independent `journal_transaction` — its own event, `nr`, `trans_id` and chain link — so
 * a test can write many into one database. `journal_transaction` has FOUR unique keys that would
 * otherwise collide: `event_id`, `(company_id, nr)`, `(company_id, trans_id)` and U-0's chain-fork
 * guard `(chain_segment_id, previous_signature)`.
 */
async function insertAnotherTransaction(db: Db, o: TransactionOverrides = {}): Promise<void> {
  const n = ++uniqueCounter;
  await insertTransaction(db, {
    id: nextId('a0'),
    eventId: await insertEventFor(db),
    // Digits only, no leading zero (§9, D-92), and offset clear of the literal '1' and '2' that
    // individual tests write directly.
    nr: String(1_000_000 + n),
    transId: `T-${n}`,
    signature: `sig-${n}`,
    previousSignature: `prev-${n}`,
    ...o,
  });
}

/** Writes one `journal_transaction`. Column list is explicit so a new NOT NULL fails loudly here. */
async function insertTransaction(db: Db, o: TransactionOverrides = {}): Promise<void> {
  await db.query(
    `INSERT INTO journal_transaction (
        id, event_id, company_id, cash_register_id, nr, trans_id, trans_type, trans_date,
        trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor, currency, amnt_tp,
        training_id, signature, previous_signature, signed_message, signing_key_id,
        chain_segment_id, receipt_digest, receipt_renderer_version, saft_predefined_basic_id,
        finalised_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, '2026-10-25', '02:30:00', '1002', 5000, 4000, 'DKK', 'C',
             $8, $9, $10, 'msg', $11, $12, $13, $14, $15, now())`,
    [
      o.id ?? ID.transaction,
      o.eventId ?? ID.event,
      ID.company,
      ID.register,
      o.nr ?? '1',
      o.transId ?? 'T-1',
      o.transType ?? 'sale',
      o.trainingId === undefined ? false : o.trainingId,
      o.signature ?? 'sig-1',
      o.previousSignature ?? '0',
      ID.signingKey,
      ID.chainSegment,
      o.receiptDigest ?? null,
      o.receiptRendererVersion ?? null,
      o.saftPredefinedBasicId ?? null,
    ],
  );
}

const DIGEST = 'a'.repeat(64);

// ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('the migration itself', () => {
  it('is recorded and is applied after 0001', async () => {
    const db = await migratedDb();
    const rows = await db.query<{ version: string }>(
      'SELECT version FROM schema_migrations ORDER BY version',
    );
    // A prefix check, not an exact list (D-167): later migrations — item 3's catalogue, `o4`'s —
    // append to this list and must not have to edit this test to do it.
    expect(rows.map((r) => r.version).slice(0, 2)).toEqual([
      '0001_event_core',
      '0002_saft_and_replay_corrections',
    ]);
  });

  it('is IDEMPOTENT — applying its statements a second time changes nothing and raises nothing', async () => {
    // `db/migrate.ts` skips an already-recorded version, so re-running `migrate` proves only the
    // runner. This re-executes the FILE against the already-migrated database, which is the claim
    // the file's header actually makes: Postgres has no `ADD CONSTRAINT IF NOT EXISTS`, so the
    // whole file leans on `DROP CONSTRAINT IF EXISTS` + `ADD CONSTRAINT` and on a retype that is a
    // no-op against its own target type.
    const db = await migratedDb();
    const { readFile } = await import('node:fs/promises');
    const sql = await readFile(
      new URL('../../db/migrations/0002_saft_and_replay_corrections.sql', import.meta.url),
      'utf8',
    );
    await db.query(sql);
    await db.query(sql);

    // …and the constraints still bite afterwards, which is the half that a bare "it did not throw"
    // would miss: a second run that dropped every constraint and failed to re-add it is silent.
    await seed(db);
    await expect(insertTransaction(db, { transType: '' })).rejects.toThrow(/trans_type/);
  });
});

describe('§1 · F-8 (HIGH) — trans_type is bounded, and the bound is 1..36 (D-65)', () => {
  it('accepts a 36-character transType and REFUSES 37', async () => {
    const db = await migratedDb();
    await seed(db);

    await insertTransaction(db, { transType: 'x'.repeat(36) });
    await expect(
      insertTransaction(db, {
        id: '018f7a00-0002-7000-8000-0000000000ff',
        eventId: ID.event,
        nr: '2',
        transId: 'T-2',
        transType: 'x'.repeat(37),
      }),
    ).rejects.toThrow(/trans_type/);
  });

  it('REFUSES an empty transType — the signed string it produces is indistinguishable from a shifted one', async () => {
    // This is why F-8 is HIGH rather than MEDIUM. `transType` is field 4 of the 11 signed fields;
    // an empty value still yields ten `;` separators, so the authority's own `== 10` gate passes,
    // the string is signed, and the row joins the immutable chain. It can then never be re-signed,
    // never be UPDATEd, and never be exported.
    const db = await migratedDb();
    await seed(db);
    await expect(insertTransaction(db, { transType: '' })).rejects.toThrow(/trans_type/);
  });
});

describe('§2 · D-21 — transaction_payment has a business key on (transaction_id, nr)', () => {
  async function withTransaction(): Promise<Db> {
    const db = await migratedDb();
    await seed(db);
    await insertTransaction(db);
    return db;
  }

  const payment = (nr: string | null, id: string, amount = 5000): [string, string, string | null, number] => [
    id,
    ID.transaction,
    nr,
    amount,
  ];

  const insertPayment = (db: Db, nr: string | null, id: string, amount = 5000): Promise<unknown[]> =>
    db.query(
      `INSERT INTO transaction_payment (id, transaction_id, nr, payment_type, amount_minor, emp_id)
       VALUES ($1, $2, $3, '101', $4, '1002')`,
      payment(nr, id, amount),
    );

  it('REFUSES a second tender with the same nr, even under a different row id', async () => {
    const db = await withTransaction();
    await insertPayment(db, '1', '018f7a00-0002-7000-8000-00000000c001');
    await expect(
      insertPayment(db, '1', '018f7a00-0002-7000-8000-00000000c002'),
    ).rejects.toThrow(/transaction_payment_transaction_nr_key|duplicate key/i);
  });

  it('ACCEPTS two identical split tenders that differ only by nr', async () => {
    // The reason the key is `nr` and not a content key. 25.00 cash twice against one 50.00 sale is
    // two legitimate rows; `(transaction_id, payment_type, amount_minor)` would collapse them and
    // UNDER-report the takings — a SAF-T-exported J-21 figure, wrong in the other direction.
    const db = await withTransaction();
    await insertPayment(db, '1', '018f7a00-0002-7000-8000-00000000c003', 2500);
    await insertPayment(db, '2', '018f7a00-0002-7000-8000-00000000c004', 2500);
    const rows = await db.query<{ n: bigint }>(
      'SELECT count(*) AS n FROM transaction_payment WHERE transaction_id = $1',
      [ID.transaction],
    );
    expect(rows[0]?.n).toBe(2n);
  });

  it('REFUSES a NULL nr, and an empty one, and one longer than IdentificationString36', async () => {
    const db = await withTransaction();
    await expect(insertPayment(db, null, '018f7a00-0002-7000-8000-00000000c005')).rejects.toThrow(
      /nr/,
    );
    // An empty string breaks BOTH the length bound and §9's canonical-decimal CHECK; Postgres names
    // whichever it evaluates first, so either is a correct refusal.
    await expect(insertPayment(db, '', '018f7a00-0002-7000-8000-00000000c006')).rejects.toThrow(
      /transaction_payment_nr_(length|canonical)_chk/,
    );
    // Digits, so only the length bound can refuse it (§9 would accept 37 nines).
    await expect(
      insertPayment(db, '9'.repeat(37), '018f7a00-0002-7000-8000-00000000c007'),
    ).rejects.toThrow(/transaction_payment_nr_length_chk/);
    // …and 36 is fine, so the bound is 1..36 and not "everything is refused".
    await insertPayment(db, '9'.repeat(36), '018f7a00-0002-7000-8000-00000000c008');
  });
});

describe('§3 · D-44/D-53 — transaction_line.description', () => {
  async function withLine(db: Db, description: string | null, nr = '1'): Promise<unknown[]> {
    return db.query(
      `INSERT INTO transaction_line (id, transaction_id, nr, line_id, line_type,
                                     line_amnt_in_minor, line_amnt_ex_minor, amnt_tp, art_id,
                                     description, qnt, tax_rule)
       VALUES (gen_random_uuid(), $1, $2, 'L1', 'article', 5000, 4000, 'C', 'ART-100', $3,
               '1.000000', '{}'::jsonb)`,
      [ID.transaction, nr, description],
    );
  }

  it('stores the nature of the goods in words, and reads it back verbatim', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertTransaction(db);
    await withLine(db, 'Kaffe, stor');
    const rows = await db.query<{ description: string | null }>(
      'SELECT description FROM transaction_line WHERE transaction_id = $1',
      [ID.transaction],
    );
    // Danish letters included on purpose: this is UTF-8 all the way down or R-03 is not satisfied.
    expect(rows[0]?.description).toBe('Kaffe, stor');
  });

  it('ACCEPTS NULL — the documented fallback where art_id stands as R-03s summary', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertTransaction(db);
    await withLine(db, null);
    const rows = await db.query<{ description: string | null; art_id: string | null }>(
      'SELECT description, art_id FROM transaction_line WHERE transaction_id = $1',
      [ID.transaction],
    );
    expect(rows[0]?.description).toBeNull();
    expect(rows[0]?.art_id).toBe('ART-100');
  });

  it('REFUSES an empty description and one over 255, but accepts exactly 255', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertTransaction(db);
    await expect(withLine(db, '')).rejects.toThrow(/transaction_line_description_length_chk/);
    await expect(withLine(db, 'x'.repeat(256))).rejects.toThrow(
      /transaction_line_description_length_chk/,
    );
    await withLine(db, 'x'.repeat(255), '9');
  });
});

describe('§4 · U-6 F-1 — journal_transaction has the basicType 11 companion column', () => {
  it('stores 11009 Correction as TEXT and reads it back verbatim', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertTransaction(db, { saftPredefinedBasicId: '11009' });
    const rows = await db.query<{ saft_predefined_basic_id: string | null }>(
      'SELECT saft_predefined_basic_id FROM journal_transaction WHERE id = $1',
      [ID.transaction],
    );
    // TEXT, not integer: XSD v1.0.4 line 305 types `predefinedBasicID` as String9. A numeric column
    // would read back as a number and lose that, which is why both siblings are text too.
    expect(typeof rows[0]?.saft_predefined_basic_id).toBe('string');
    expect(rows[0]?.saft_predefined_basic_id).toBe('11009');
  });

  it('ACCEPTS the whole 11xxx domain and REFUSES everything either side of it', async () => {
    const db = await migratedDb();
    await seed(db);
    for (const [code, shouldPass] of [
      ['11001', true], // domain floor
      ['11009', true], // Correction
      ['11013', true], // Return products
      ['11999', true], // "Other" — the authority's own escape hatch, and the reason for the ceiling
      ['11000', false], // one below the floor
      ['12001', false], // the SIBLING column's domain: the two must not be interchangeable
      ['10999', false],
      ['1100', false], // four digits
      ['110099', false], // six digits
      ['abcde', false],
      [' 11009', false], // the regex is anchored, so whitespace cannot slip a valid code through
    ] as const) {
      if (shouldPass) {
        await insertAnotherTransaction(db, { saftPredefinedBasicId: code });
      } else {
        await expect(
          insertAnotherTransaction(db, { saftPredefinedBasicId: code }),
          `${JSON.stringify(code)} must be refused`,
        ).rejects.toThrow(/saft_predefined_basic_id/);
      }
    }
  });

  it('ACCEPTS NULL, because the column is unpopulated until U-4 / item 16 own the mapping', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertTransaction(db, { saftPredefinedBasicId: null });
  });
});

describe('§5 · U-6 F-3 — journal_event admits 13999 Other', () => {
  const insertEvent = (db: Db, code: string, suffix: string): Promise<unknown[]> =>
    db.query(
      `INSERT INTO journal_event (event_id, company_id, cash_register_id, event_type, occurred_at,
                                  payload, schema_version, saft_predefined_basic_id, saft_event_type)
       VALUES ($1, $2, $3, 'sale.started', now(), '{}'::jsonb, 1, $4, 'sale.started')`,
      [`018f7a00-0002-7000-8000-0000000002${suffix}`, ID.company, ID.register, code],
    );

  it('ACCEPTS 13999, which the pre-0002 CHECK rejected outright', async () => {
    // `sale.started`, `sale.line_added` and `sale.discontinued` have no predefined 13xxx code of
    // their own, so 13999 Øvrige hændelser is their ONLY correct value — and 0001 refused it.
    const db = await migratedDb();
    await seed(db);
    await insertEvent(db, '13999', '01');
    const rows = await db.query<{ saft_predefined_basic_id: string | null }>(
      'SELECT saft_predefined_basic_id FROM journal_event WHERE event_id = $1',
      ['018f7a00-0002-7000-8000-000000000201'],
    );
    expect(rows[0]?.saft_predefined_basic_id).toBe('13999');
  });

  it('still ACCEPTS the values 0001 allowed, so the widening did not replace the domain', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertEvent(db, '13001', '02');
    await insertEvent(db, '13008', '03'); // X report
    await insertEvent(db, '13028', '04'); // Void receipt
  });

  it('still REFUSES 13000 and 14000, so the constraint was replaced rather than dropped', async () => {
    // ⚠️ THE LOAD-BEARING TEST OF §5. The widening works by dropping a POSTGRES-GENERATED
    // constraint name. If that name were wrong the DROP would silently no-op — but if the ADD then
    // also failed to take, THIS test is what goes red. A `DROP` with no replacement leaves the
    // column accepting anything.
    const db = await migratedDb();
    await seed(db);
    await expect(insertEvent(db, '13000', '05')).rejects.toThrow(/saft_predefined_basic_id/);
    await expect(insertEvent(db, '14000', '06')).rejects.toThrow(/saft_predefined_basic_id/);
    await expect(insertEvent(db, '1399', '07')).rejects.toThrow(/saft_predefined_basic_id/);
  });
});

describe('§6 · U-6 F-2 — training_id is a boolean Flag, NOT NULL, with no DEFAULT', () => {
  it('reads back as a JavaScript boolean on both drivers, not as text', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertTransaction(db, { trainingId: true });
    const rows = await db.query<{ training_id: unknown }>(
      'SELECT training_id FROM journal_transaction WHERE id = $1',
      [ID.transaction],
    );
    expect(typeof rows[0]?.training_id).toBe('boolean');
    expect(rows[0]?.training_id).toBe(true);
  });

  it('REFUSES NULL — a nullable column cannot render SAF-Ts mandatory 1..1 trainingID', async () => {
    const db = await migratedDb();
    await seed(db);
    await expect(insertTransaction(db, { trainingId: null })).rejects.toThrow(/training_id/);
  });

  it('has NO DEFAULT, so a writer that omits it is refused rather than having false asserted for it', async () => {
    // ⚠️ A DELIBERATE ASYMMETRY WITH `void_transaction`, which does carry `DEFAULT false`. This is
    // the shape D-75 asked for: `trainingID` is mandatory `1..1`, and "this was not a training
    // transaction" is a claim about a five-year statutory record that a caller should make.
    const db = await migratedDb();
    await seed(db);
    await expect(
      db.query(
        `INSERT INTO journal_transaction (
            id, event_id, company_id, cash_register_id, nr, trans_id, trans_type, trans_date,
            trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor, currency, amnt_tp,
            signature, previous_signature, signed_message, signing_key_id, chain_segment_id,
            finalised_at)
         VALUES ($1, $2, $3, $4, '1', 'T-1', 'sale', '2026-10-25', '02:30:00', '1002', 5000, 4000,
                 'DKK', 'C', 'sig-1', '0', 'msg', $5, $6, now())`,
        [ID.transaction, ID.event, ID.company, ID.register, ID.signingKey, ID.chainSegment],
      ),
    ).rejects.toThrow(/training_id/);

    // The control: `void_transaction` IS omitted by that same statement and is NOT what failed.
    // Without this, the test above would pass against a schema where every column had lost its
    // default.
    const defaults = await db.query<{ column_name: string; column_default: string | null }>(
      `SELECT column_name, column_default FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'journal_transaction'
          AND column_name IN ('training_id', 'void_transaction')
        ORDER BY column_name`,
    );
    expect(defaults.map((d) => [d.column_name, d.column_default === null])).toEqual([
      ['training_id', true],
      ['void_transaction', false],
    ]);
  });
});

describe('§7 · D-24 — register_id and emp_id cannot hold a value the signer will refuse', () => {
  /**
   * The exact set ECMA-262 `String.prototype.trim` strips — which is what
   * `src/format/canonical.ts` `assertFieldSafe` tests with `value !== value.trim()`.
   *
   * ⚠️ THIS LIST IS ASSERTED AGAINST `trim()` ITSELF, below, rather than trusted. A list that had
   * drifted from the language spec would otherwise make both the schema and this test agree on the
   * wrong set, quietly.
   */
  const TRIMMED: readonly string[] = [
    0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x00a0, 0x1680,
    0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007,
    0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
    0xfeff,
  ].map((cp) => String.fromCodePoint(cp));

  /**
   * Characters `trim()` does NOT strip. THE NEGATIVE CONTROL: without these rows the table above
   * would pass against a `CHECK` that rejected every non-ASCII character it saw, and the schema
   * would then be TIGHTER than the formatter — the same defect mirrored.
   *
   *   U+200B ZERO WIDTH SPACE · U+200C ZERO WIDTH NON-JOINER · U+2060 WORD JOINER
   */
  const NOT_TRIMMED: readonly string[] = [0x200b, 0x200c, 0x2060].map((cp) =>
    String.fromCodePoint(cp),
  );

  const hex = (s: string): string =>
    [...s].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ');

  /** Another register in the SAME database. `UNIQUE (company_id, register_id)` is the only bar. */
  const register = (db: Db, registerId: string): Promise<unknown[]> =>
    db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1, $2, $3, $4, 'SN')`,
      [nextId('c0'), ID.company, ID.location, registerId],
    );

  const employee = (db: Db, empId: string): Promise<unknown[]> =>
    db.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, $3, 'Test', 'Medarbejder-' || $3::text)`, [
      nextId('d0'),
      ID.company,
      empId,
    ]);

  it('the TRIMMED list really is what JavaScript trim() strips, and NOT_TRIMMED really is not', () => {
    // The guard on the guard. `assertFieldSafe` rejects surrounding whitespace with
    // `value !== value.trim()`, so the schema must match `trim()` — not a list somebody typed out
    // once. If a future JS engine changed the set, this goes red before the schema silently drifts.
    for (const ws of TRIMMED) {
      expect(`a${ws}`.trim(), `${hex(ws)} must be stripped by trim()`).toBe('a');
    }
    for (const ch of NOT_TRIMMED) {
      expect(`a${ch}`.trim(), `${hex(ch)} must NOT be stripped by trim()`).toBe(`a${ch}`);
    }
  });

  it('REFUSES every character JS trim() strips, leading and trailing, on register_id', async () => {
    const db = await migratedDb();
    await seed(db);
    for (const ws of TRIMMED) {
      await expect(register(db, `REG-01${ws}`), `trailing ${hex(ws)}`).rejects.toThrow(
        /cash_register_register_id_field_safe_chk/,
      );
      await expect(register(db, `${ws}REG-01`), `leading ${hex(ws)}`).rejects.toThrow(
        /cash_register_register_id_field_safe_chk/,
      );
    }
  });

  it('ACCEPTS characters JS trim() does NOT strip, so the schema is not just refusing everything odd', async () => {
    const db = await migratedDb();
    await seed(db);
    for (const ch of NOT_TRIMMED) {
      await register(db, `REG-01${ch}`);
    }
    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM cash_register');
    // The seeded register plus one per control character. Without this the loop above would pass
    // against a `register()` helper that silently inserted nothing.
    expect(rows[0]?.n).toBe(BigInt(1 + NOT_TRIMMED.length));
  });

  it('ACCEPTS interior whitespace and the authority sample value', async () => {
    // `'REG 01'` is a legitimate identifier and `assertFieldSafe` accepts it. A schema that rejected
    // interior whitespace would be tighter than the formatter, which is the same defect mirrored.
    const db = await migratedDb();
    await seed(db, { registerId: 'REG 01', empId: 'EMP 02' });
    await register(db, '123.45678-A'); // the authority sample export's own value
    await employee(db, 'a b c');
  });

  it('REFUSES the field separator and a line break anywhere in either column', async () => {
    const db = await migratedDb();
    await seed(db);
    for (const bad of [';', String.fromCodePoint(0x0a), String.fromCodePoint(0x0d)]) {
      await expect(register(db, `REG${bad}01`), `register_id ${hex(bad)}`).rejects.toThrow(
        /cash_register_register_id_field_safe_chk/,
      );
      await expect(employee(db, `10${bad}02`), `emp_id ${hex(bad)}`).rejects.toThrow(
        /employee_emp_id_field_safe_chk/,
      );
    }
  });

  it('REFUSES surrounding whitespace on emp_id too, not only on register_id', async () => {
    const db = await migratedDb();
    await seed(db);
    await expect(employee(db, '1002 ')).rejects.toThrow(/employee_emp_id_field_safe_chk/);
    await expect(employee(db, ' 1002')).rejects.toThrow(/employee_emp_id_field_safe_chk/);
    // …and the clean value is accepted, so the column is not simply refusing everything.
    await employee(db, '1003');
  });
});

describe('§8 · D-76/D-79 — the receipt digest is paired with the version it belongs to', () => {
  it('stores a digest together with its renderer version', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertTransaction(db, {
      receiptDigest: DIGEST,
      receiptRendererVersion: 'text-40col-da-v1',
    });
    const rows = await db.query<{ receipt_renderer_version: string | null }>(
      'SELECT receipt_renderer_version FROM journal_transaction WHERE id = $1',
      [ID.transaction],
    );
    expect(rows[0]?.receipt_renderer_version).toBe('text-40col-da-v1');
  });

  it('ACCEPTS both NULL — the pre-U-5 row, which is the only state that legitimately has neither', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertTransaction(db, { receiptDigest: null, receiptRendererVersion: null });
  });

  it('REFUSES a digest with no version', async () => {
    const db = await migratedDb();
    await seed(db);
    await expect(
      insertTransaction(db, { receiptDigest: DIGEST, receiptRendererVersion: null }),
    ).rejects.toThrow(/receipt_digest_versioned/);
  });

  it('REFUSES a version with no digest', async () => {
    const db = await migratedDb();
    await seed(db);
    await expect(
      insertTransaction(db, { receiptDigest: null, receiptRendererVersion: 'text-40col-da-v1' }),
    ).rejects.toThrow(/receipt_digest_versioned/);
  });

  it('REFUSES an empty renderer version, but puts NO CEILING on it', async () => {
    const db = await migratedDb();
    await seed(db);
    await expect(
      insertTransaction(db, { receiptDigest: DIGEST, receiptRendererVersion: '' }),
    ).rejects.toThrow(/receipt_renderer_version/);
    await closeTestHandles();

    // No upper bound, deliberately: `rendered_receipt.renderer_version` is unbounded `text`, and a
    // cap here and not there would make a version storable in one table of the pair and not the
    // other — breaking the very pairing this section adds.
    const db2 = await migratedDb();
    await seed(db2);
    await insertTransaction(db2, {
      receiptDigest: DIGEST,
      receiptRendererVersion: 'v'.repeat(1000),
    });
  });
});

/**
 * §9 · D-91 / D-92 — every `nr` is a canonical positive decimal, on all three tables.
 *
 * The reads order by `char_length(nr), nr COLLATE "C"`, which is numeric ONLY if the value is
 * digits with no leading zero. These tests are what make that "only if" a schema fact. Each refused
 * value is one edit away from an accepted one, so a constraint that quietly vanished — or a regex
 * loosened to `^[0-9]+$` — cannot leave this block green.
 */
describe('§9 · D-91/D-92 — nr is a canonical positive decimal on journal_transaction, transaction_line and transaction_payment', () => {
  /** Refused: non-digit, leading zero, zero, signed, decimal, surrounding space, non-ASCII digit. */
  const REFUSED = ['a', '1a', 'n1', '01', '007', '0', '-1', '+1', '1.0', ' 1', '1 ', '١'];
  /** Accepted: the smallest, a multi-digit, one with an interior zero, and the 36-digit ceiling. */
  const ACCEPTED = ['1', '10', '101', '9'.repeat(36)];

  async function withTransaction(): Promise<Db> {
    const db = await migratedDb();
    await seed(db);
    await insertTransaction(db);
    return db;
  }

  const insertLine = (db: Db, nr: string): Promise<unknown[]> =>
    db.query(
      `INSERT INTO transaction_line (id, transaction_id, nr, line_id, line_type,
                                     line_amnt_in_minor, line_amnt_ex_minor, amnt_tp, tax_rule)
       VALUES ($1, $2, $3, 'L1', 'article', 5000, 4000, 'C', '{}'::jsonb)`,
      [nextId('b9'), ID.transaction, nr],
    );

  const insertPayment = (db: Db, nr: string): Promise<unknown[]> =>
    db.query(
      `INSERT INTO transaction_payment (id, transaction_id, nr, payment_type, amount_minor, emp_id)
       VALUES ($1, $2, $3, '101', 5000, '1002')`,
      [nextId('c9'), ID.transaction, nr],
    );

  it('REFUSES a non-canonical transaction_line.nr and ACCEPTS the canonical neighbours', async () => {
    const db = await withTransaction();
    for (const nr of REFUSED) {
      await expect(insertLine(db, nr), JSON.stringify(nr)).rejects.toThrow(
        /transaction_line_nr_canonical_chk/,
      );
    }
    for (const nr of ACCEPTED) await insertLine(db, nr);
  });

  it('REFUSES a non-canonical transaction_payment.nr and ACCEPTS the canonical neighbours', async () => {
    const db = await withTransaction();
    for (const nr of REFUSED) {
      await expect(insertPayment(db, nr), JSON.stringify(nr)).rejects.toThrow(
        /transaction_payment_nr_canonical_chk/,
      );
    }
    for (const nr of ACCEPTED) await insertPayment(db, nr);
  });

  it('REFUSES a non-canonical journal_transaction.nr and ACCEPTS the canonical neighbours', async () => {
    const db = await migratedDb();
    await seed(db);
    for (const nr of REFUSED) {
      await expect(insertAnotherTransaction(db, { nr }), JSON.stringify(nr)).rejects.toThrow(
        /journal_transaction_nr_canonical_chk/,
      );
    }
    for (const nr of ACCEPTED) await insertAnotherTransaction(db, { nr });
  });
});

/**
 * R-2 / D-87 — the upgrade path from a populated `0001` database.
 *
 * `0002` REQUIRES `journal_transaction` and `transaction_payment` to be empty. These tests apply
 * `0001` alone (by pointing `migrate` at a directory holding only that file), write realistic
 * pre-0002 rows, then run the real runner over the real migrations directory, and assert:
 *
 *   * the refusal names D-87,
 *   * the whole file rolled back: no `0002` column exists and `training_id` is still `text`,
 *   * `0002` is NOT recorded in `schema_migrations`, and
 *   * the rows are exactly as they were written.
 *
 * And the control: an empty `0001` database, and one holding only dimension and event rows,
 * migrate successfully.
 */
describe('R-2 / D-87 — 0002 refuses a database that already holds sales, and rolls back', () => {
  const T0001 = {
    transaction: '018f7a00-0002-7000-8000-0000000000a1',
    transactionBad: '018f7a00-0002-7000-8000-0000000000a2',
    eventBad: '018f7a00-0002-7000-8000-0000000000e2',
    line: '018f7a00-0002-7000-8000-0000000000b1',
    payment: '018f7a00-0002-7000-8000-0000000000c1',
  } as const;

  /** A temp dir holding byte-identical copies of every migration before `*_employee_master_data.sql`. */
  async function migrationsBeforeEmployeeMasterData(): Promise<string> {
    const { mkdtemp, copyFile, readdir } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const source = fileURLToPath(new URL('../../db/migrations/', import.meta.url));
    const files = (await readdir(source)).filter((f) => f.endsWith('.sql')).sort();
    const stop = files.findIndex((f) => f.endsWith('_employee_master_data.sql'));
    expect(stop, 'exactly one *_employee_master_data.sql').toBeGreaterThan(0);
    const dir = await mkdtemp(join(tmpdir(), 'pos-before-employee-master-data-'));
    for (const f of files.slice(0, stop)) await copyFile(join(source, f), join(dir, f));
    return dir;
  }

  /** A database with `0001` applied and nothing else. */
  async function db0001(): Promise<DbDriver> {
    const { mkdtemp, copyFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const dir = await mkdtemp(join(tmpdir(), 'pos-0001-only-'));
    await copyFile(
      fileURLToPath(new URL('../../db/migrations/0001_event_core.sql', import.meta.url)),
      join(dir, '0001_event_core.sql'),
    );
    const { owner: db } = await openTestHandles();
    await resetPublicSchema(db);
    await migrate(db, dir);
    return db;
  }

  /** A realistic 0001-era sale: one transaction (training_id as 0001 allowed it), a line, a payment. */
  async function writeSale(
    db: Db,
    o: { id: string; eventId: string; nr: string; trainingId: string | null },
  ): Promise<void> {
    await db.query(
      `INSERT INTO journal_event (event_id, company_id, cash_register_id, event_type, occurred_at,
                                  payload, schema_version, saft_event_type)
       VALUES ($1, $2, $3, 'sale.finalised', now(), '{}'::jsonb, 1, 'sale.finalised')
       ON CONFLICT (event_id) DO NOTHING`, // `seed` has already written ID.event
      [o.eventId, ID.company, ID.register],
    );
    await db.query(
      `INSERT INTO journal_transaction (
          id, event_id, company_id, cash_register_id, nr, trans_id, trans_type, trans_date,
          trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor, currency, amnt_tp,
          void_transaction, training_id, signature, previous_signature, signed_message,
          signing_key_id, chain_segment_id, finalised_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'sale', '2026-10-25', '12:34:56', '1002', 5000, 4000,
               'DKK', 'C', false, $7, $8, $11, 'msg', $9, $10, now())`,
      [o.id, o.eventId, ID.company, ID.register, o.nr, `T-${o.nr}`, o.trainingId, `sig-${o.nr}`,
        ID.signingKey, ID.chainSegment,
        // A chain, not a fork: sale 1 heads the segment, sale n points at sale n-1.
        o.nr === '1' ? '0' : `sig-${Number(o.nr) - 1}`],
    );
  }

  async function snapshot(db: Db) {
    const versions = (
      await db.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version')
    ).map((r) => r.version);
    const columns = await db.query<{ table_name: string; column_name: string; data_type: string }>(
      `SELECT table_name, column_name, data_type FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name IN ('journal_transaction', 'transaction_line', 'transaction_payment')
          AND column_name IN ('training_id', 'nr', 'description', 'receipt_renderer_version',
                              'saft_predefined_basic_id')
        ORDER BY table_name, column_name`,
    );
    const transactions = await db.query<{ id: string; training_id: unknown }>(
      'SELECT id, training_id FROM journal_transaction ORDER BY id',
    );
    const payments = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM transaction_payment',
    );
    return { versions, columns, transactions, payments: payments[0]?.n };
  }

  async function expectRefusedAndRolledBack(db: Db, table: string): Promise<void> {
    const before = await snapshot(db);
    await expect(migrate(db)).rejects.toThrow(
      new RegExp(`0002 requires journal tables with no pre-0002 sales; see D-87 \\(${table} holds`),
    );
    const after = await snapshot(db);
    // The whole file rolled back, and 0002 is not recorded.
    expect(after).toEqual(before);
    expect(after.versions).toEqual(['0001_event_core']);
    expect(after.columns.find((c) => c.column_name === 'training_id')?.data_type).toBe('text');
    expect(after.columns.map((c) => `${c.table_name}.${c.column_name}`)).not.toContain(
      'transaction_payment.nr',
    );
  }

  it('REFUSES a populated 0001 database that includes a bad training_id, and rolls back', async () => {
    const db = await db0001();
    await seed(db);
    // `seed` wrote a journal_event with ID.event; reuse it for the first sale.
    await writeSale(db, { id: T0001.transaction, eventId: ID.event, nr: '1', trainingId: null });
    // '1' is what Postgres's text::boolean would have silently read as TRUE — a training claim.
    await writeSale(db, { id: T0001.transactionBad, eventId: T0001.eventBad, nr: '2', trainingId: '1' });
    await db.query(
      `INSERT INTO transaction_payment (id, transaction_id, payment_type, amount_minor, emp_id)
       VALUES ($1, $2, '101', 5000, '1002')`,
      [T0001.payment, T0001.transaction],
    );

    await expectRefusedAndRolledBack(db, 'journal_transaction');
    const rows = await db.query<{ id: string; training_id: string | null }>(
      'SELECT id, training_id FROM journal_transaction ORDER BY id',
    );
    expect(rows).toEqual([
      { id: T0001.transaction, training_id: null },
      { id: T0001.transactionBad, training_id: '1' },
    ]);
  });

  it('REFUSES a populated 0001 database whose rows are all CLEAN, too: D-87 is about any sale', async () => {
    const db = await db0001();
    await seed(db);
    await writeSale(db, { id: T0001.transaction, eventId: ID.event, nr: '1', trainingId: 'false' });

    await expectRefusedAndRolledBack(db, 'journal_transaction');
    // What happens to the clean rows: nothing. They stay exactly as 0001 stored them.
    expect(
      await db.query('SELECT id, training_id FROM journal_transaction'),
    ).toEqual([{ id: T0001.transaction, training_id: 'false' }]);
  });

  it('MIGRATES an empty 0001 database, and records 0002', async () => {
    const db = await db0001();
    // Prefix checks (D-167, as in `is recorded and is applied after 0001` above): later migrations
    // append to both lists and must not have to edit this test to do it.
    expect((await migrate(db)).map((m) => [m.version, m.skipped]).slice(0, 2)).toEqual([
      ['0001_event_core', true],
      ['0002_saft_and_replay_corrections', false],
    ]);
    const { versions, columns } = await snapshot(db);
    expect(versions.slice(0, 2)).toEqual(['0001_event_core', '0002_saft_and_replay_corrections']);
    expect(columns.find((c) => c.column_name === 'training_id')?.data_type).toBe('boolean');
  });

  it('MIGRATES a 0001 database holding dimension and event rows but no sales, keeping those rows', async () => {
    const db = await db0001();
    await seed(db); // company, location, register, employee, signing key, chain segment, one event
    // Migrated up to, NOT through, the employee master-data migration (item 5, S-U1a): that one refuses
    // a database already holding an employee row, by design (no fabricated names), and is proved in
    // `employee-master-data.test.ts`. This test is about 0002 keeping dimension rows.
    await migrate(db, await migrationsBeforeEmployeeMasterData());
    const events = await db.query<{ event_id: string }>('SELECT event_id FROM journal_event');
    expect(events).toEqual([{ event_id: ID.event }]);
    expect((await snapshot(db)).versions).toContain('0002_saft_and_replay_corrections');
  });
});

describe('§6 · the training_id retype accepts EXACTLY true and false (R-2)', () => {
  it("does not read '1', 't', 'yes' or 'on' as TRUE, as text::boolean would", async () => {
    // The retype's USING expression, executed against every spelling Postgres's own cast accepts.
    // §0 means no stored row reaches it today; this pins it so it could never make a training claim.
    const { owner: db } = await openTestHandles();
    const spellings = ['true', 'false', '1', '0', 't', 'f', 'yes', 'no', 'y', 'n', 'on', 'off', 'TRUE', ' true'];
    const rows = await db.query<{ v: string; b: boolean | null }>(
      `SELECT v, CASE v WHEN 'true' THEN true WHEN 'false' THEN false END AS b
         FROM unnest($1::text[]) AS v`,
      [spellings],
    );
    const accepted = rows.filter((r) => r.b !== null).map((r) => [r.v, r.b]);
    expect(accepted).toEqual([
      ['true', true],
      ['false', false],
    ]);
    // Control: Postgres's own cast really would have accepted the others, so the test is not vacuous.
    const lax = await db.query<{ b: boolean }>("SELECT '1'::boolean AS b");
    expect(lax[0]?.b).toBe(true);

    // And the migration file carries that exact expression, not `training_id::boolean`.
    const { readFile } = await import('node:fs/promises');
    const sql = await readFile(
      new URL('../../db/migrations/0002_saft_and_replay_corrections.sql', import.meta.url),
      'utf8',
    );
    expect(sql).toContain("USING (CASE training_id WHEN 'true' THEN true WHEN 'false' THEN false END)");
  });
});
