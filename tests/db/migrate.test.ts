/**
 * U-0's own gate. Not behaviour — this proves the toolchain, the driver port, the migration and the
 * constraints that carry the frozen contract are structurally real, which is the whole deliverable
 * of build unit 0.
 *
 * Runs against whichever driver `DATABASE_URL` selects (PLAN.md P-D2): PGlite locally, real
 * Postgres 17 in CI. The same file, both legs — that is what catches a divergence.
 *
 * Where a constraint carries a contract rule, it is proven by a REAL INSERT that succeeds and a
 * REAL INSERT that is rejected. Asserting on `pg_get_constraintdef` text only proves the constraint
 * mentions the right words; it does not prove the database enforces them.
 */
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import { CONTRACT_VERSION, EVENT_TYPES } from '../../src/contract/types';

const drivers: DbDriver[] = [];

async function freshDb(): Promise<DbDriver> {
  const db = await createDb();
  drivers.push(db);
  // On the Postgres leg the database is shared across the run, so each test starts from a known
  // empty schema. On PGlite this is a no-op against a brand-new in-process database.
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  return db;
}

async function migratedDb(): Promise<DbDriver> {
  const db = await freshDb();
  await migrate(db);
  return db;
}

afterEach(async () => {
  while (drivers.length > 0) {
    await drivers.pop()?.close();
  }
});

const EXPECTED_TABLES = [
  'cash_register',
  'chain_segment',
  'company',
  'consecutive_number_counter',
  'employee',
  'journal_event',
  'journal_transaction',
  'location',
  'proj_register_day_totals',
  'proj_seller_totals',
  'proj_tender_totals',
  'rendered_receipt',
  'schema_migrations',
  'signing_key',
  'transaction_line',
  'transaction_payment',
];

async function tableNames(db: Db): Promise<string[]> {
  const rows = await db.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`,
  );
  return rows.map((row) => row.table_name);
}

/** A minimal but complete row graph, so constraint tests insert real rows rather than fragments. */
const ID = {
  company: '018f5f6e-0000-7000-8000-000000000001',
  location: '018f5f6e-0000-7000-8000-000000000002',
  register: '018f5f6e-0000-7000-8000-000000000003',
  employee: '018f5f6e-0000-7000-8000-000000000004',
  signingKey: '018f5f6e-0000-7000-8000-000000000005',
  chainSegment: '018f5f6e-0000-7000-8000-000000000006',
  event: '018f5f6e-0000-7000-8000-000000000007',
  transaction: '018f5f6e-0000-7000-8000-000000000008',
} as const;

async function seed(db: Db): Promise<void> {
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [ID.company, '12345678', 'Test Café']);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [
    ID.location,
    ID.company,
    'Nørrebro',
  ]);
  await db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, $4, $5)`,
    // The sample export's own registerID shape.
    [ID.register, ID.company, ID.location, '123.45678-A', 'SN-0001'],
  );
  await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1, $2, $3)', [
    ID.employee,
    ID.company,
    '1002',
  ]);
  await db.query(
    `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from)
     VALUES ($1, $2, $3, $4, $5, now())`,
    [ID.signingKey, ID.company, ID.register, 'v1', '-----BEGIN CERTIFICATE-----test-----END CERTIFICATE-----'],
  );
  await db.query(
    `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
     VALUES ($1, $2, $3, $4, $5, now())`,
    [ID.chainSegment, ID.company, ID.register, ID.signingKey, '0'],
  );
}

async function insertEvent(db: Db, eventId: string, eventType: string): Promise<void> {
  await db.query(
    `INSERT INTO journal_event (event_id, company_id, cash_register_id, event_type, occurred_at, payload, schema_version)
     VALUES ($1, $2, $3, $4, now(), '{}'::jsonb, 1)`,
    [eventId, ID.company, ID.register, eventType],
  );
}

interface TxOverrides {
  id?: string;
  eventId?: string;
  nr?: string;
  transId?: string;
  transTime?: string;
  amountIn?: bigint;
  previousSignature?: string;
}

async function insertTransaction(db: Db, o: TxOverrides = {}): Promise<void> {
  const eventId = o.eventId ?? ID.event;
  await db.query(
    `INSERT INTO journal_transaction (
        id, event_id, company_id, cash_register_id, nr, trans_id, trans_type,
        trans_date, trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor,
        currency, amnt_tp, signature, previous_signature, signed_message,
        signing_key_id, chain_segment_id, finalised_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'sale',
             '2026-10-25', $7, '1002', $8, 4000,
             'DKK', 'C', 'sig', $9, 'msg',
             $10, $11, now())`,
    [
      o.id ?? ID.transaction,
      eventId,
      ID.company,
      ID.register,
      o.nr ?? '1',
      o.transId ?? '018f5f6e-0000-7000-8000-0000000000aa',
      o.transTime ?? '12:34:56',
      o.amountIn ?? 5000n,
      o.previousSignature ?? '0',
      ID.signingKey,
      ID.chainSegment,
    ],
  );
}

/**
 * Asserts an insert is refused by the database, BY THE NAMED CONSTRAINT.
 *
 * `rejects.toThrow()` alone would also pass on a typo'd column or a syntax error, which is how a
 * rejection test ends up proving nothing. `constraint` is the constraint Postgres must name.
 */
async function expectRejectedBy(constraint: string, fn: () => Promise<unknown>): Promise<void> {
  await expect(fn()).rejects.toThrow(new RegExp(`constraint "${constraint}"`));
}

describe('0001_event_core', () => {
  it('applies to an empty database and creates every table in the frozen contract', async () => {
    const db = await freshDb();
    const applied = await migrate(db);

    expect(applied).toEqual([{ version: '0001_event_core', skipped: false }]);
    expect(await tableNames(db)).toEqual(EXPECTED_TABLES);
  });

  it('is idempotent — the runner skips an applied version and re-running changes nothing', async () => {
    const db = await migratedDb();
    const second = await migrate(db);

    expect(second).toEqual([{ version: '0001_event_core', skipped: true }]);
    expect(await tableNames(db)).toEqual(EXPECTED_TABLES);
    const recorded = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM schema_migrations');
    expect(recorded[0]?.n).toBe(1n);
  });

  it('is idempotent as raw SQL too — applying the file twice by hand is safe', async () => {
    const db = await freshDb();
    const sql = await readFile(new URL('../../db/migrations/0001_event_core.sql', import.meta.url), 'utf8');

    await db.query(sql);
    await db.query(sql);

    expect(await tableNames(db)).toEqual(EXPECTED_TABLES.filter((t) => t !== 'schema_migrations'));
  });

  it('refuses to run when an already-applied migration has been edited', async () => {
    const db = await migratedDb();
    await db.query('UPDATE schema_migrations SET checksum = $1 WHERE version = $2', [
      'deadbeef'.repeat(8),
      '0001_event_core',
    ]);

    await expect(migrate(db)).rejects.toThrow(/has already been applied but its contents have changed/);
  });
});

describe('the Db port behaves the same on either driver', () => {
  it('reads bigint as bigint and date as a string, so money and the signed rendering cannot drift', async () => {
    const db = await migratedDb();
    await seed(db);
    await db.query('INSERT INTO consecutive_number_counter (company_id, next_value) VALUES ($1, $2)', [
      ID.company,
      9007199254740993n,
    ]);

    const [counter] = await db.query<{ next_value: bigint }>(
      'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
      [ID.company],
    );
    expect(typeof counter?.next_value).toBe('bigint');
    expect(counter?.next_value).toBe(9007199254740993n);

    // 2026-10-25 is the Danish DST fallback date. A `date` column must come back as the literal
    // rendering, never as a Date the runner's zone can shift.
    const [rendered] = await db.query<{ d: string }>("SELECT '2026-10-25'::date AS d");
    expect(rendered?.d).toBe('2026-10-25');
  });

  it('rolls a transaction back, which is what makes gap-free numbering possible (P-D6)', async () => {
    const db = await migratedDb();

    await expect(
      db.transaction(async (tx) => {
        await tx.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
          ID.company,
          '87654321',
          'Rolled back',
        ]);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM company');
    expect(rows[0]?.n).toBe(0n);
  });

  it('nests by joining the caller transaction, so allocate(tx, ...) cannot commit on its own', async () => {
    const db = await migratedDb();

    await expect(
      db.transaction(async (tx) => {
        await tx.transaction(async (inner) => {
          await inner.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
            ID.company,
            '11223344',
            'Inner',
          ]);
        });
        throw new Error('outer rolls back');
      }),
    ).rejects.toThrow('outer rolls back');

    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM company');
    expect(rows[0]?.n).toBe(0n);
  });
});

describe('the frozen contract is enforced by the database, not only by convention', () => {
  it('accepts every one of the ten event types of §4.3, by real insert', async () => {
    const db = await migratedDb();
    await seed(db);

    for (const [index, eventType] of EVENT_TYPES.entries()) {
      const eventId = `018f5f6e-0000-7000-8000-0000000001${index.toString(16).padStart(2, '0')}`;
      await insertEvent(db, eventId, eventType);
    }

    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    expect(rows[0]?.n).toBe(BigInt(EVENT_TYPES.length));
  });

  it('rejects an event type outside the ten, by real insert', async () => {
    const db = await migratedDb();
    await seed(db);

    await expectRejectedBy('journal_event_event_type_check', () =>
      insertEvent(db, '018f5f6e-0000-7000-8000-0000000001ff', 'sale.invented'),
    );
  });

  it('has no floating-point column anywhere — money is bigint minor units (C7)', async () => {
    const db = await migratedDb();

    const floats = await db.query(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND data_type IN ('real', 'double precision')`,
    );
    expect(floats).toEqual([]);
  });

  it('keeps the cash register two identifiers as two separate columns (J-06 a and b)', async () => {
    const db = await migratedDb();

    const columns = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'cash_register'
          AND column_name IN ('register_id', 'system_serial_number')
        ORDER BY column_name`,
    );
    expect(columns.map((c) => c.column_name)).toEqual(['register_id', 'system_serial_number']);
  });

  it('accepts a register_id longer than 36 chars — the XSD says String100, not IdentificationString36', async () => {
    const db = await migratedDb();
    await seed(db);

    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1, $2, $3, $4, $5)`,
      ['018f5f6e-0000-7000-8000-0000000000b1', ID.company, ID.location, 'R'.repeat(100), 'SN-0002'],
    );

    await expectRejectedBy('cash_register_register_id_check', () =>
      db.query(
        `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
         VALUES ($1, $2, $3, $4, $5)`,
        ['018f5f6e-0000-7000-8000-0000000000b2', ID.company, ID.location, 'R'.repeat(101), 'SN-0003'],
      ),
    );
  });

  it('names the two SAF-T event fields for what they hold, and has no saft_event_code', async () => {
    const db = await migratedDb();

    const columns = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'journal_event' ORDER BY column_name`,
    );
    const names = columns.map((c) => c.column_name);
    expect(names).toContain('saft_predefined_basic_id');
    expect(names).toContain('saft_event_type');
    // PLAN.md §4.3 conflated `predefinedBasicID` with `eventType`; the misleading name must not exist.
    expect(names).not.toContain('saft_event_code');
  });
});

describe('amounts are unsigned magnitudes — the sign lives on amnt_tp (P-D7)', () => {
  it('rejects a negative transaction amount', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertEvent(db, ID.event, 'sale.finalised');

    await expectRejectedBy('journal_transaction_trans_amnt_in_minor_check', () =>
      insertTransaction(db, { amountIn: -5000n }),
    );
  });

  it('rejects a negative line amount and a negative qnt', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertEvent(db, ID.event, 'sale.finalised');
    await insertTransaction(db);

    const line = (id: string, amount: bigint, qnt: string) =>
      db.query(
        `INSERT INTO transaction_line (id, transaction_id, nr, line_id, line_type,
             line_amnt_in_minor, line_amnt_ex_minor, amnt_tp, qnt, tax_rule)
         VALUES ($1, $2, $3, '1', 'article', $4, 4000, 'C', $5, '{"rate":25}'::jsonb)`,
        [id, ID.transaction, id.slice(-2), amount, qnt],
      );

    await line('018f5f6e-0000-7000-8000-000000000031', 5000n, '1.000000');
    await expectRejectedBy('transaction_line_line_amnt_in_minor_check', () =>
      line('018f5f6e-0000-7000-8000-000000000032', -5000n, '1.000000'),
    );
    await expectRejectedBy('transaction_line_qnt_check', () =>
      line('018f5f6e-0000-7000-8000-000000000033', 5000n, '-1.000000'),
    );
  });

  it('rejects a negative payment amount and a negative exchange rate', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertEvent(db, ID.event, 'sale.finalised');
    await insertTransaction(db);

    const payment = (id: string, amount: bigint, exchRt: string | null) =>
      db.query(
        `INSERT INTO transaction_payment (id, transaction_id, payment_type, amount_minor, emp_id, exch_rt)
         VALUES ($1, $2, '101', $3, '1002', $4)`,
        [id, ID.transaction, amount, exchRt],
      );

    await payment('018f5f6e-0000-7000-8000-000000000041', 5000n, null);
    await expectRejectedBy('transaction_payment_amount_minor_check', () =>
      payment('018f5f6e-0000-7000-8000-000000000042', -5000n, null),
    );
    await expectRejectedBy('transaction_payment_exch_rt_check', () =>
      payment('018f5f6e-0000-7000-8000-000000000043', 5000n, '-1.500000'),
    );
  });
});

describe('transaction_payment models the SAF-T payment sequence, not PLAN §4.2 payment_code', () => {
  it("accepts the authority sample's own paymentType of '101', which a 12001-12999 CHECK would reject", async () => {
    const db = await migratedDb();
    await seed(db);
    await insertEvent(db, ID.event, 'sale.finalised');
    await insertTransaction(db);

    await db.query(
      `INSERT INTO transaction_payment
           (id, transaction_id, payment_type, saft_predefined_basic_id, amount_minor, emp_id, cur_code, exch_rt)
       VALUES ($1, $2, '101', '12001', 5000, '1002', 'EUR', '7.460000')`,
      ['018f5f6e-0000-7000-8000-000000000051', ID.transaction],
    );

    const [row] = await db.query<{ payment_type: string; saft_predefined_basic_id: string; cur_code: string }>(
      'SELECT payment_type, saft_predefined_basic_id, cur_code FROM transaction_payment',
    );
    expect(row?.payment_type).toBe('101');
    expect(row?.saft_predefined_basic_id).toBe('12001');
    expect(row?.cur_code).toBe('EUR');
  });

  it('has no payment_code column, and requires a per-payment emp_id as the XSD does', async () => {
    const db = await migratedDb();

    const columns = await db.query<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'transaction_payment'`,
    );
    const names = columns.map((c) => c.column_name);
    expect(names).not.toContain('payment_code');
    expect(names).toEqual(expect.arrayContaining(['payment_type', 'emp_id', 'cur_code', 'exch_rt']));
    expect(columns.find((c) => c.column_name === 'emp_id')?.is_nullable).toBe('NO');

    // The projection inherits the same correction.
    const proj = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'proj_tender_totals'`,
    );
    expect(proj.map((c) => c.column_name)).toContain('payment_type');
    expect(proj.map((c) => c.column_name)).not.toContain('payment_code');
  });

  it('constrains saft_predefined_basic_id to the basicType 12 domain, as text', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertEvent(db, ID.event, 'sale.finalised');
    await insertTransaction(db);

    // 13008 is a basicType 13 (event) code. On a payment it is out of domain and must be refused.
    await expectRejectedBy('transaction_payment_saft_predefined_basic_id_check', () =>
      db.query(
        `INSERT INTO transaction_payment
             (id, transaction_id, payment_type, saft_predefined_basic_id, amount_minor, emp_id)
         VALUES ($1, $2, '101', '13008', 5000, '1002')`,
        ['018f5f6e-0000-7000-8000-000000000052', ID.transaction],
      ),
    );
  });
});

describe('the signed rendering cannot drift out of the row', () => {
  it('rejects a trans_time with fractional seconds rather than rounding it forward', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertEvent(db, ID.event, 'sale.finalised');

    await expectRejectedBy('journal_transaction_trans_time_check', () =>
      insertTransaction(db, { transTime: '12:34:56.789' }),
    );

    // ...and time(0) would have rounded it to 12:34:57, which is why the column is not time(0).
    const [rounded] = await db.query<{ v: string }>("SELECT '12:34:56.789'::time(0) AS v");
    expect(rounded?.v).toBe('12:34:57');
  });

  it('enforces the three orderings and the chain-fork guard', async () => {
    const db = await migratedDb();
    await seed(db);
    await insertEvent(db, ID.event, 'sale.finalised');
    await insertEvent(db, '018f5f6e-0000-7000-8000-000000000011', 'sale.finalised');
    await insertTransaction(db);

    const second = (o: TxOverrides) =>
      insertTransaction(db, {
        id: '018f5f6e-0000-7000-8000-000000000021',
        eventId: '018f5f6e-0000-7000-8000-000000000011',
        nr: '2',
        transId: '018f5f6e-0000-7000-8000-0000000000bb',
        previousSignature: 'sig',
        ...o,
      });

    // AC-5 — one gap-free series per CVR.
    await expectRejectedBy('journal_transaction_company_id_nr_key', () => second({ nr: '1' }));
    // The client-minted transaction identity is unique within a CVR.
    await expectRejectedBy('journal_transaction_company_id_trans_id_key', () =>
      second({ transId: '018f5f6e-0000-7000-8000-0000000000aa' }),
    );
    // AC-6 — two transactions may not both claim the same predecessor within a chain segment.
    await expectRejectedBy('journal_transaction_chain_segment_id_previous_signature_key', () =>
      second({ previousSignature: '0' }),
    );
    // One transaction per finalisation event (§3.4).
    await expectRejectedBy('journal_transaction_event_id_key', () =>
      insertTransaction(db, { id: '018f5f6e-0000-7000-8000-000000000022' }),
    );

    await second({}); // all four distinct: accepted
  });
});

describe('the contract document and the contract code agree', () => {
  it('CONTRACT_VERSION equals the version docs/CONTRACT.md declares', async () => {
    const doc = await readFile(new URL('../../docs/CONTRACT.md', import.meta.url), 'utf8');
    const declared = /^\*\*Version (\d+\.\d+\.\d+)\*\*/m.exec(doc)?.[1];

    expect(declared).toBeDefined();
    expect(CONTRACT_VERSION).toBe(declared);
  });
});
