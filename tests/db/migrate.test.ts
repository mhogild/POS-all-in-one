/**
 * U-0's own gate. Not behaviour — this proves the toolchain, the driver port and the migration
 * are structurally real, which is the entire deliverable of build unit 0.
 *
 * Runs against whichever driver `DATABASE_URL` selects (PLAN.md P-D2): PGlite locally, real
 * Postgres 17 in CI. The same file, both legs — that is what catches a divergence.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import { createDb, type DbDriver } from '../../src/db/port';
import { EVENT_TYPES } from '../../src/contract/types';

const drivers: DbDriver[] = [];

async function freshDb(): Promise<DbDriver> {
  const db = await createDb();
  drivers.push(db);
  // On the Postgres leg the database is shared across the run, so each test starts from a known
  // empty schema. On PGlite this is a no-op against a brand-new in-process database.
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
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

async function tableNames(db: DbDriver): Promise<string[]> {
  const rows = await db.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`,
  );
  return rows.map((row) => row.table_name);
}

describe('0001_event_core', () => {
  it('applies to an empty database and creates every table in the frozen contract', async () => {
    const db = await freshDb();
    const applied = await migrate(db);

    expect(applied).toEqual([{ version: '0001_event_core', skipped: false }]);
    expect(await tableNames(db)).toEqual(EXPECTED_TABLES);
  });

  it('is idempotent — the runner skips an applied version and re-running changes nothing', async () => {
    const db = await freshDb();
    await migrate(db);
    const second = await migrate(db);

    expect(second).toEqual([{ version: '0001_event_core', skipped: true }]);
    expect(await tableNames(db)).toEqual(EXPECTED_TABLES);
    const recorded = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM schema_migrations');
    expect(recorded[0]?.n).toBe(1n);
  });

  it('is idempotent as raw SQL too — applying the file twice by hand is safe', async () => {
    const db = await freshDb();
    const { readFile } = await import('node:fs/promises');
    const sql = await readFile(new URL('../../db/migrations/0001_event_core.sql', import.meta.url), 'utf8');

    await db.query(sql);
    await db.query(sql);

    expect(await tableNames(db)).toEqual(EXPECTED_TABLES.filter((t) => t !== 'schema_migrations'));
  });
});

describe('the Db port behaves the same on either driver', () => {
  it('reads bigint as bigint and date as a string, so money and the signed rendering cannot drift', async () => {
    const db = await freshDb();
    await migrate(db);

    const companyId = '018f5f6e-0000-7000-8000-000000000001';
    await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [companyId, '12345678', 'Test Café']);
    await db.query('INSERT INTO consecutive_number_counter (company_id, next_value) VALUES ($1, $2)', [
      companyId,
      9007199254740993n,
    ]);

    const [counter] = await db.query<{ next_value: bigint }>(
      'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
      [companyId],
    );
    expect(typeof counter?.next_value).toBe('bigint');
    expect(counter?.next_value).toBe(9007199254740993n);

    // 2026-10-25 is the Danish DST fallback date. A `date` column must come back as the literal
    // rendering, never as a Date the runner's zone can shift.
    const [rendered] = await db.query<{ d: string }>("SELECT '2026-10-25'::date AS d");
    expect(rendered?.d).toBe('2026-10-25');
  });

  it('rolls a transaction back, which is what makes gap-free numbering possible (P-D6)', async () => {
    const db = await freshDb();
    await migrate(db);

    await expect(
      db.transaction(async (tx) => {
        await tx.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
          '018f5f6e-0000-7000-8000-000000000002',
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
    const db = await freshDb();
    await migrate(db);

    await expect(
      db.transaction(async (tx) => {
        await tx.transaction(async (inner) => {
          await inner.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
            '018f5f6e-0000-7000-8000-000000000003',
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

describe('the frozen contract is enforced by the schema, not only by convention', () => {
  it('accepts exactly the ten event types of §4.3 and nothing else', async () => {
    const db = await freshDb();
    await migrate(db);

    const [allowed] = await db.query<{ src: string }>(
      `SELECT pg_get_constraintdef(oid) AS src FROM pg_constraint
        WHERE conrelid = 'journal_event'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%event_type%'`,
    );
    expect(allowed?.src).toBeDefined();
    for (const eventType of EVENT_TYPES) {
      expect(allowed?.src).toContain(eventType);
    }
  });

  it('has no floating-point column anywhere — money is bigint minor units (C7)', async () => {
    const db = await freshDb();
    await migrate(db);

    const floats = await db.query<{ table_name: string; column_name: string; data_type: string }>(
      `SELECT table_name, column_name, data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND data_type IN ('real', 'double precision')`,
    );
    expect(floats).toEqual([]);
  });

  it('keeps the cash register two identifiers as two separate columns (J-06 a and b)', async () => {
    const db = await freshDb();
    await migrate(db);

    const columns = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'cash_register'
          AND column_name IN ('register_id', 'system_serial_number')
        ORDER BY column_name`,
    );
    expect(columns.map((c) => c.column_name)).toEqual(['register_id', 'system_serial_number']);
  });

  it('names the two SAF-T event fields for what they hold, and has no saft_event_code', async () => {
    const db = await freshDb();
    await migrate(db);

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
