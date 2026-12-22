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
import type { Db, DbDriver } from '../../src/db/port';
import { closeTestHandles, openTestHandles } from '../support/db-handles';
import { resetPublicSchema } from '../support/reset-schema';
import { CHAIN_HEAD_SEED, CONTRACT_VERSION, EVENT_TYPES } from '../../src/contract/types';

/**
 * Every query, reset and migrate in this file runs on the OWNER handle (O-4 unit 2, PLAN-U2 §6.3):
 * `pos_owner` on the Postgres leg, the single superuser on PGlite. This file is the runner's gate,
 * and only the owner may migrate.
 */
async function freshDb(): Promise<DbDriver> {
  const { owner: db } = await openTestHandles();
  // On the Postgres leg the database is shared across the run, so each test starts from a known
  // empty schema. On PGlite this is a no-op against a brand-new in-process database.
  // GUARDED (D-13, R-3): asks this connection what it is, and refuses unless it is PGlite,
  // its current_database() is a test database, or the opt-in is exactly 1. See
  // `tests/support/reset-schema.ts`.
  await resetPublicSchema(db);
  return db;
}

async function migratedDb(): Promise<DbDriver> {
  const db = await freshDb();
  await migrate(db);
  return db;
}

afterEach(async () => {
  await closeTestHandles();
});

const EXPECTED_TABLES = [
  'accounting_period',
  'cash_register',
  'catalogue_axis_value',
  'catalogue_category',
  'catalogue_modifier_group',
  'catalogue_modifier_option',
  'catalogue_option_axis',
  'catalogue_option_price',
  'catalogue_product',
  'catalogue_product_modifier_group',
  'catalogue_variant',
  'catalogue_variant_price',
  'chain_segment',
  'company',
  'company_address',
  'consecutive_number_counter',
  'employee',
  'employee_credential',
  'fiscal_year',
  'journal_event',
  'journal_transaction',
  'location',
  'location_address',
  'proj_register_day_totals',
  'proj_seller_totals',
  'proj_tender_totals',
  'rendered_receipt',
  'saft_basic',
  'schema_migrations',
  'signing_key',
  'transaction_line',
  'transaction_payment',
];

/** Tables created by a migration after 0001 — named, not matched by prefix (S-U-A, PLAN §6.1.5). */
const LATER_MIGRATION_TABLES: ReadonlySet<string> = new Set([
  // 0005_catalogue (item 3)
  'catalogue_axis_value',
  'catalogue_category',
  'catalogue_modifier_group',
  'catalogue_modifier_option',
  'catalogue_option_axis',
  'catalogue_option_price',
  'catalogue_product',
  'catalogue_product_modifier_group',
  'catalogue_variant',
  'catalogue_variant_price',
  // 0006_saft_master_data (item 16, S-U-A)
  'accounting_period',
  'company_address',
  'fiscal_year',
  'location_address',
  'saft_basic',
  // the employee-credential migration (item 5, U-A2a; numbered at merge)
  'employee_credential',
]);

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
  chainSegment2: '018f5f6e-0000-7000-8000-000000000009',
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
  await db.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, $3, 'Test', 'Medarbejder-' || $3::text)`, [
    ID.employee,
    ID.company,
    '1002',
  ]);
  await db.query(
    `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from)
     VALUES ($1, $2, $3, $4, $5, now())`,
    [ID.signingKey, ID.company, ID.register, 'v1', '-----BEGIN CERTIFICATE-----test-----END CERTIFICATE-----'],
  );
  for (const segment of [ID.chainSegment, ID.chainSegment2]) {
    await db.query(
      `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      // Two segments on one register: the shape a certificate rotation produces (AC-11, U16 open).
      [segment, ID.company, ID.register, ID.signingKey, CHAIN_HEAD_SEED],
    );
  }
}

async function insertEvent(db: Db, eventId: string, eventType: string): Promise<void> {
  await db.query(
    // `saft_event_type` is NOT NULL since item 16 S-U-6 (F-9), and NOT NULL is checked before the
    // CHECKs these callers probe — so it is supplied (verbatim, as `finalise.ts` writes it).
    `INSERT INTO journal_event (event_id, company_id, cash_register_id, event_type, occurred_at, payload, schema_version,
                                saft_event_type)
     VALUES ($1, $2, $3, $4, now(), '{}'::jsonb, 1, $5)`,
    [eventId, ID.company, ID.register, eventType, eventType],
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
  signature?: string;
  chainSegmentId?: string;
}

async function insertTransaction(db: Db, o: TxOverrides = {}): Promise<void> {
  const eventId = o.eventId ?? ID.event;
  await db.query(
    `INSERT INTO journal_transaction (
        id, event_id, company_id, cash_register_id, nr, trans_id, trans_type,
        trans_date, trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor,
        currency, amnt_tp, training_id, signature, previous_signature, signed_message,
        signing_key_id, chain_segment_id, finalised_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'sale',
             '2026-10-25', $7, '1002', $8, 4000,
             'DKK', 'C', false, $12, $9, 'msg',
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
      o.chainSegmentId ?? ID.chainSegment,
      o.signature ?? 'sig',
    ],
  );
}

/** Appends one transaction to a register, in a named segment, claiming `previousSignature`. */
let sequence = 0;
async function appendTransaction(
  db: Db,
  segmentId: string,
  previousSignature: string,
  signature: string,
): Promise<void> {
  sequence += 1;
  const suffix = (0x200 + sequence).toString(16);
  const id = `018f5f6e-0000-7000-8000-0000000${suffix.padStart(5, '0')}`;
  await insertEvent(db, id, 'sale.finalised');
  await insertTransaction(db, {
    id,
    eventId: id,
    nr: String(sequence),
    transId: id,
    chainSegmentId: segmentId,
    previousSignature,
    signature,
  });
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

    expect(applied).toEqual([
      { version: '0001_event_core', skipped: false },
      { version: '0002_saft_and_replay_corrections', skipped: false },
      { version: '0003_journal_immutability', skipped: false },
      { version: '0004_role_grants', skipped: false },
      { version: '0005_catalogue', skipped: false },
      { version: '0006_saft_master_data', skipped: false },
      { version: '0007_catalogue_presentation', skipped: false },
      { version: '0008_journal_event_saft_event_type_not_null', skipped: false },
      { version: '0009_employee_master_data', skipped: false },
      { version: '0010_employee_credential_and_auth_events', skipped: false },
      { version: '0011_transaction_line_art_group_ppu', skipped: false },
      { version: '0012_drawer_event_types', skipped: false },
      { version: '0013_drawer_state_corrected_event_type', skipped: false }, // U-D14
      { version: '0014_open_order_event_types', skipped: false }, // item 6 U-T1
      { version: '0015_open_orders_index', skipped: false }, // item 6 U-T7 index
      { version: '0016_variant_sku', skipped: false }, // P1 item 5, D-1410
      { version: '0017_kitchen_ticket_done', skipped: false }, // item 8 U-K1
    ]);
    expect(await tableNames(db)).toEqual(EXPECTED_TABLES);
  });

  it('is idempotent — the runner skips an applied version and re-running changes nothing', async () => {
    const db = await migratedDb();
    const second = await migrate(db);

    expect(second).toEqual([
      { version: '0001_event_core', skipped: true },
      { version: '0002_saft_and_replay_corrections', skipped: true },
      { version: '0003_journal_immutability', skipped: true },
      { version: '0004_role_grants', skipped: true },
      { version: '0005_catalogue', skipped: true },
      { version: '0006_saft_master_data', skipped: true },
      { version: '0007_catalogue_presentation', skipped: true },
      { version: '0008_journal_event_saft_event_type_not_null', skipped: true },
      { version: '0009_employee_master_data', skipped: true },
      { version: '0010_employee_credential_and_auth_events', skipped: true },
      { version: '0011_transaction_line_art_group_ppu', skipped: true },
      { version: '0012_drawer_event_types', skipped: true },
      { version: '0013_drawer_state_corrected_event_type', skipped: true }, // U-D14
      { version: '0014_open_order_event_types', skipped: true }, // item 6 U-T1
      { version: '0015_open_orders_index', skipped: true }, // item 6 U-T7 index
      { version: '0016_variant_sku', skipped: true }, // P1 item 5, D-1410
      { version: '0017_kitchen_ticket_done', skipped: true }, // item 8 U-K1
    ]);
    expect(await tableNames(db)).toEqual(EXPECTED_TABLES);
    const recorded = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM schema_migrations');
    expect(recorded[0]?.n).toBe(17n);
  });

  it('is idempotent as raw SQL too — applying the file twice by hand is safe', async () => {
    const db = await freshDb();
    const sql = await readFile(new URL('../../db/migrations/0001_event_core.sql', import.meta.url), 'utf8');

    await db.query(sql);
    await db.query(sql);

    // Only 0001 is applied here, so tables created by a later migration (the catalogue's, item 3;
    // the SAF-T master data, item 16) are not expected; 0002, 0003 and 0004 add no table, so this
    // is exactly the 0001 set (D-167).
    expect(await tableNames(db)).toEqual(
      EXPECTED_TABLES.filter((t) => t !== 'schema_migrations' && !LATER_MIGRATION_TABLES.has(t)),
    );
  });

  it('0003 is idempotent as raw SQL too — re-applying the trigger file by hand keeps all ten triggers ALWAYS-enabled', async () => {
    const db = await freshDb();
    await migrate(db);
    const sql = await readFile(
      new URL('../../db/migrations/0003_journal_immutability.sql', import.meta.url),
      'utf8',
    );

    // `CREATE OR REPLACE TRIGGER` resets `tgenabled` to 'O'; the file's trailing `ENABLE ALWAYS`
    // lines must put it back every time, or a re-apply would silently weaken the guard.
    await db.query(sql);
    await db.query(sql);

    const triggers = await db.query<{ tgname: string; tgenabled: string }>(
      `SELECT t.tgname, t.tgenabled::text AS tgenabled
         FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE NOT t.tgisinternal AND n.nspname = 'public'
        ORDER BY t.tgname`,
    );
    // Ten journal triggers (0003) plus `employee_immutable_columns` (the employee master-data
    // migration, item 5 S-U1a, D-463), every one ALWAYS-enabled.
    expect(triggers).toHaveLength(11);
    expect(triggers.every((row) => row.tgenabled === 'A')).toBe(true);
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
  it('accepts every one of the sixteen event types (§4.3, the four of AUTH-DESIGN §5, the two drawer types of item 7), by real insert', async () => {
    const db = await migratedDb();
    await seed(db);

    for (const [index, eventType] of EVENT_TYPES.entries()) {
      const eventId = `018f5f6e-0000-7000-8000-0000000001${index.toString(16).padStart(2, '0')}`;
      await insertEvent(db, eventId, eventType);
    }

    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    expect(rows[0]?.n).toBe(BigInt(EVENT_TYPES.length));
  });

  it('rejects an event type outside the sixteen, by real insert', async () => {
    const db = await migratedDb();
    await seed(db);

    // Since item 5 U-A2a the CHECK is the explicitly named `_chk` that replaced 0001's inline one.
    await expectRejectedBy('journal_event_event_type_chk', () =>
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
        `INSERT INTO transaction_payment (id, transaction_id, nr, payment_type, amount_minor, emp_id, exch_rt)
         VALUES ($1, $2, $3, '101', $4, '1002', $5)`,
        [id, ID.transaction, id.slice(-2), amount, exchRt],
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
           (id, transaction_id, nr, payment_type, saft_predefined_basic_id, amount_minor, emp_id, cur_code, exch_rt)
       VALUES ($1, $2, '1', '101', '12001', 5000, '1002', 'EUR', '7.460000')`,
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
             (id, transaction_id, nr, payment_type, saft_predefined_basic_id, amount_minor, emp_id)
         VALUES ($1, $2, '1', '101', '13008', 5000, '1002')`,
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
    // AC-6 — two heads in one segment. Cross-segment forks have their own describe block below.
    await expectRejectedBy('journal_transaction_chain_segment_id_previous_signature_key', () =>
      second({ previousSignature: CHAIN_HEAD_SEED }),
    );
    // One transaction per finalisation event (§3.4).
    await expectRejectedBy('journal_transaction_event_id_key', () =>
      insertTransaction(db, { id: '018f5f6e-0000-7000-8000-000000000022' }),
    );

    await second({}); // all four distinct: accepted
  });
});

describe('chain-fork detection (AC-6) — the two constraints, and why neither subsumes the other', () => {
  it('ACCEPTS two segments on one register both seeding with the chain head', async () => {
    const db = await migratedDb();
    await seed(db);

    await appendTransaction(db, ID.chainSegment, CHAIN_HEAD_SEED, 'sig-a1');
    // A rotated segment reseeding at '0' is legal while U16 is open. Both are exempted by the
    // partial index's WHERE clause, and they differ by chain_segment_id for the table UNIQUE.
    await appendTransaction(db, ID.chainSegment2, CHAIN_HEAD_SEED, 'sig-b1');

    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction');
    expect(rows[0]?.n).toBe(2n);
  });

  it('REJECTS the same predecessor claimed twice within one segment', async () => {
    const db = await migratedDb();
    await seed(db);

    await appendTransaction(db, ID.chainSegment, CHAIN_HEAD_SEED, 'sig-a1');
    await appendTransaction(db, ID.chainSegment, 'sig-a1', 'sig-a2');

    // Both constraints would catch this one; the segment-scoped UNIQUE is simply evaluated first.
    // The case only the partial index can see is the cross-segment one, below.
    await expectRejectedBy('journal_transaction_chain_segment_id_previous_signature_key', () =>
      appendTransaction(db, ID.chainSegment, 'sig-a1', 'sig-a3'),
    );
  });

  // *** The regression test for the whole change. *** Before the partial unique index this was
  // ACCEPTED: the table-level UNIQUE is scoped to one segment, so a segment-2 transaction claiming
  // a predecessor that lives in segment 1 slipped straight past it.
  it('REJECTS a cross-segment fork — a segment-2 row claiming a segment-1 predecessor', async () => {
    const db = await migratedDb();
    await seed(db);

    await appendTransaction(db, ID.chainSegment, CHAIN_HEAD_SEED, 'sig-a1');
    await appendTransaction(db, ID.chainSegment, 'sig-a1', 'sig-a2');

    await expectRejectedBy('journal_transaction_chain_fork_idx', () =>
      appendTransaction(db, ID.chainSegment2, 'sig-a1', 'sig-b1'),
    );
  });

  // ...and this is why the table-level UNIQUE is KEPT rather than replaced. The partial index's
  // WHERE clause exempts exactly the rows carrying the head seed, so it cannot see this one.
  it('REJECTS two heads in the SAME segment, which the partial index alone would accept', async () => {
    const db = await migratedDb();
    await seed(db);

    await appendTransaction(db, ID.chainSegment, CHAIN_HEAD_SEED, 'sig-a1');

    await expectRejectedBy('journal_transaction_chain_segment_id_previous_signature_key', () =>
      appendTransaction(db, ID.chainSegment, CHAIN_HEAD_SEED, 'sig-a2'),
    );
  });

  it('keeps the SQL index predicate and CHAIN_HEAD_SEED in agreement', async () => {
    const db = await migratedDb();

    const [index] = await db.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes
        WHERE schemaname = 'public' AND indexname = 'journal_transaction_chain_fork_idx'`,
    );
    expect(index?.indexdef).toBeDefined();
    // Plain SQL cannot reference a TypeScript constant, so this is the guard against drift.
    expect(index?.indexdef).toContain(`previous_signature <> '${CHAIN_HEAD_SEED}'`);
    expect(index?.indexdef).toContain('UNIQUE');
  });

  it('bounds signature and previous_signature at String999, as the XSD does', async () => {
    const db = await migratedDb();
    await seed(db);

    await appendTransaction(db, ID.chainSegment, CHAIN_HEAD_SEED, 'S'.repeat(999));
    await expectRejectedBy('journal_transaction_signature_check', () =>
      appendTransaction(db, ID.chainSegment2, CHAIN_HEAD_SEED, 'S'.repeat(1000)),
    );
    await expectRejectedBy('journal_transaction_previous_signature_check', () =>
      appendTransaction(db, ID.chainSegment2, 'P'.repeat(1000), 'sig-b1'),
    );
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
