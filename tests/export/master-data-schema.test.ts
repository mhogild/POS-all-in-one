/**
 * AC-16.9 — the `0006_saft_master_data` schema, on both legs (PLAN §6.1.2, §6.1.4; J-19…J-23).
 *
 * For EVERY CHECK in §6.1.2 a boundary value is accepted and the first out-of-facet value is refused
 * with `23514`, including `''` in each text column, the review-fix-1/3 values (`infinity`, `-infinity`,
 * a BC date in each of the four date columns, `24:00:00` in both time columns, the fiscal-year label
 * shapes). A `location_address` pointing at another company's location is refused `23503`; one
 * `basic_id` as both `05` and `12` in one company is refused `23505` but accepted across two companies;
 * re-executing the raw file on a migrated DB is a no-op.
 *
 * Every write goes through the OWNER handle (`pos_app` is SELECT-only on these tables, J-25). Accepted
 * probe rows are deleted again right away, so unique keys never collide between probes. The migration
 * is found by its `_saft_master_data.sql` suffix, never by number (R-2 renumbers it at merge).
 */
import { readdirSync, readFileSync } from 'node:fs';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Db } from '../../src/db/port';
import { closeAll, ID, LEG, migratedDb } from '../core/finalise-fixture';
import { ownerFor } from '../support/db-handles';

const MIGRATIONS_DIR = new URL('../../db/migrations/', import.meta.url);
function migrationSql(): string {
  const matches = readdirSync(MIGRATIONS_DIR).filter((n) => /_saft_master_data\.sql$/.test(n));
  if (matches.length !== 1) throw new Error(`expected exactly one *_saft_master_data.sql, found ${JSON.stringify(matches)}`);
  return readFileSync(new URL(matches[0]!, MIGRATIONS_DIR), 'utf8');
}

const OTHER_COMPANY = '018f7b00-0006-7000-8000-0000000000c2';
const OTHER_LOCATION = '018f7b00-0006-7000-8000-0000000000c3';

let db: Db;
let owner: Db;
let seq = 0;
const newId = (): string => `018f7b00-0006-7000-8000-${(0x900000 + ++seq).toString(16).padStart(12, '0')}`;

type Row = Record<string, unknown>;
type Table = 'company_address' | 'location_address' | 'fiscal_year' | 'accounting_period' | 'saft_basic';

const ADDRESS: Row = {
  streetname: 'TEST-ONLY DB-vej',
  number: '1',
  building: null,
  additional_address_details: null,
  city: 'TEST-ONLY DB-by',
  postal_code: '9990',
  region: null,
  country: 'DK',
  sort_order: 0,
};

const BASE: Record<Table, () => Row> = {
  company_address: () => ({ company_id: ID.company, ...ADDRESS }),
  location_address: () => ({ company_id: ID.company, location_id: ID.location, ...ADDRESS }),
  fiscal_year: () => ({ company_id: ID.company, fiscal_year: '2026', start_date: '2026-01-01', end_date: '2026-12-31' }),
  accounting_period: () => ({
    company_id: ID.company,
    period_number: null,
    period_desc: null,
    start_date: '2026-06-01',
    start_time: '00:00:00',
    end_date: '2026-06-30',
    end_time: '23:59:59',
  }),
  saft_basic: () => ({ company_id: ID.company, basic_type: '05', basic_id: 'article', basic_desc: 'TEST-ONLY DB-desc' }),
};

async function insert(table: Table, over: Row): Promise<string> {
  const row: Row = { id: newId(), ...BASE[table](), ...over };
  const cols = Object.keys(row);
  await owner.query(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
    cols.map((c) => row[c]),
  );
  return row['id'] as string;
}

async function errorCode(attempt: () => Promise<unknown>): Promise<string | undefined> {
  return attempt().then(
    () => undefined,
    (e: unknown) => String((e as { code?: unknown }).code),
  );
}

/** Accepted, then removed again so the next probe starts clean. */
async function accepts(table: Table, over: Row): Promise<void> {
  const id = await insert(table, over);
  await owner.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
}

async function refuses(table: Table, over: Row, code = '23514'): Promise<void> {
  const got = await errorCode(() => insert(table, over));
  expect(got, `${table} ${JSON.stringify(over)} must be refused ${code}`).toBe(code);
}

const s = (n: number): string => 'x'.repeat(n);

beforeAll(async () => {
  db = await migratedDb();
  owner = ownerFor(db);
  await owner.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [OTHER_COMPANY, '87650001', 'TEST-ONLY DB-Anden ApS']);
  await owner.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [OTHER_LOCATION, OTHER_COMPANY, 'TEST-ONLY DB-Anden butik']);
}, 120_000);

afterAll(async () => {
  await closeAll();
});

describe(`AC-16.9 — the tables and the column exist [${LEG}]`, () => {
  it('the five tables have exactly the §6.1.2 columns', async () => {
    const columns = async (t: string): Promise<string[]> =>
      (
        await db.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
          [t],
        )
      ).map((r) => r.column_name);
    const address = ['streetname', 'number', 'building', 'additional_address_details', 'city', 'postal_code', 'region', 'country', 'sort_order', 'archived_at', 'created_at'];
    expect(await columns('company_address')).toEqual(['id', 'company_id', ...address]);
    expect(await columns('location_address')).toEqual(['id', 'company_id', 'location_id', ...address]);
    expect(await columns('fiscal_year')).toEqual(['id', 'company_id', 'fiscal_year', 'start_date', 'end_date', 'created_at']);
    expect(await columns('accounting_period')).toEqual([
      'id', 'company_id', 'period_number', 'period_desc', 'start_date', 'start_time', 'end_date', 'end_time', 'created_at',
    ]);
    expect(await columns('saft_basic')).toEqual(['id', 'company_id', 'basic_type', 'basic_id', 'basic_desc', 'created_at']);
  });

  it('company.tax_registration_country is a nullable text column with NO default', async () => {
    const rows = await db.query<{ is_nullable: string; column_default: string | null; data_type: string }>(
      `SELECT is_nullable, column_default, data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'company' AND column_name = 'tax_registration_country'`,
    );
    expect(rows).toEqual([{ is_nullable: 'YES', column_default: null, data_type: 'text' }]);
    const [seeded] = await db.query<{ c: string | null }>('SELECT tax_registration_country AS c FROM company WHERE id = $1', [ID.company]);
    expect(seeded?.c).toBeNull(); // existing rows are not back-filled with a guess
  });

  it('the unique index location (company_id, id) backs the composite FK', async () => {
    const rows = await db.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'location_company_id_id_key'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.indexdef).toMatch(/UNIQUE INDEX location_company_id_id_key ON public\.location USING btree \(company_id, id\)/);
  });
});

describe(`AC-16.9 — company.tax_registration_country CHECK [${LEG}]`, () => {
  const set = (v: string | null) => owner.query('UPDATE company SET tax_registration_country = $1 WHERE id = $2', [v, ID.company]);
  it("accepts 'DK' and NULL", async () => {
    await set('DK');
    await set(null);
  });
  for (const bad of ['dk', 'DNK', '', 'D']) {
    it(`refuses ${JSON.stringify(bad)} with 23514`, async () => {
      expect(await errorCode(() => set(bad))).toBe('23514');
    });
  }
});

describe(`AC-16.9 — address CHECKs (company_address and location_address) [${LEG}]`, () => {
  const FACETS: ReadonlyArray<readonly [column: string, max: number, required: boolean]> = [
    ['streetname', 100, true],
    ['number', 20, true],
    ['building', 20, false],
    ['additional_address_details', 100, false],
    ['city', 50, true],
    ['postal_code', 20, true],
    ['region', 50, false],
  ];
  for (const table of ['company_address', 'location_address'] as const) {
    for (const [column, max, required] of FACETS) {
      it(`${table}.${column}: ${max} chars accepted; ${max + 1} and '' refused${required ? '' : '; NULL accepted'}`, async () => {
        await accepts(table, { [column]: s(max) });
        await accepts(table, { [column]: s(1) });
        await refuses(table, { [column]: s(max + 1) });
        await refuses(table, { [column]: '' });
        if (!required) await accepts(table, { [column]: null });
        else await refuses(table, { [column]: null }, '23502');
      });
    }
    it(`${table}.country: 'DK' accepted; 'dk', 'DNK', '' refused`, async () => {
      await accepts(table, { country: 'DK' });
      for (const bad of ['dk', 'DNK', '', 'D1']) await refuses(table, { country: bad });
    });
    it(`${table}.sort_order: 0 accepted; -1 refused`, async () => {
      await accepts(table, { sort_order: 0 });
      await refuses(table, { sort_order: -1 });
    });
  }

  it("a location_address pointing at ANOTHER company's location is refused 23503", async () => {
    await refuses('location_address', { company_id: ID.company, location_id: OTHER_LOCATION }, '23503');
    await refuses('location_address', { company_id: OTHER_COMPANY, location_id: ID.location }, '23503');
    await accepts('location_address', { company_id: OTHER_COMPANY, location_id: OTHER_LOCATION });
  });
});

describe(`AC-16.9 — fiscal_year CHECKs [${LEG}]`, () => {
  it("label: '2026' and '2025-2026' accepted; '26', '2026/27', '2026-', 'FY2026' refused", async () => {
    await accepts('fiscal_year', { fiscal_year: '2026' });
    await accepts('fiscal_year', { fiscal_year: '2025-2026' });
    for (const bad of ['26', '2026/27', '2026-', 'FY2026', '', '2025-2026-2027']) {
      await refuses('fiscal_year', { fiscal_year: bad });
    }
  });

  for (const column of ['start_date', 'end_date'] as const) {
    it(`${column}: 'infinity', '-infinity' and a BC date refused; 0001-01-01 accepted`, async () => {
      for (const bad of ['infinity', '-infinity', '0001-12-31 BC']) await refuses('fiscal_year', { [column]: bad });
      await accepts('fiscal_year', { start_date: '0001-01-01', end_date: '0001-01-01' });
    });
  }

  it('a reversed year is refused; a one-day year is accepted', async () => {
    await refuses('fiscal_year', { start_date: '2026-12-31', end_date: '2026-01-01' });
    await accepts('fiscal_year', { start_date: '2026-06-01', end_date: '2026-06-01' });
  });

  it('UNIQUE (company_id, fiscal_year) and (company_id, start_date) are enforced 23505', async () => {
    const id = await insert('fiscal_year', {});
    await refuses('fiscal_year', { start_date: '2027-01-01', end_date: '2027-12-31' }, '23505'); // same label
    await refuses('fiscal_year', { fiscal_year: '2027' }, '23505'); // same start_date
    await owner.query('DELETE FROM fiscal_year WHERE id = $1', [id]);
  });
});

describe(`AC-16.9 — accounting_period CHECKs [${LEG}]`, () => {
  it('period_number: 0 and 999 accepted; -1 and 1000 refused; NULL accepted', async () => {
    await accepts('accounting_period', { period_number: 0 });
    await accepts('accounting_period', { period_number: 999 });
    await accepts('accounting_period', { period_number: null });
    await refuses('accounting_period', { period_number: -1 });
    await refuses('accounting_period', { period_number: 1000 });
  });

  it("period_desc: 50 chars accepted; 51 and '' refused; NULL accepted", async () => {
    await accepts('accounting_period', { period_desc: s(50) });
    await refuses('accounting_period', { period_desc: s(51) });
    await refuses('accounting_period', { period_desc: '' });
    await accepts('accounting_period', { period_desc: null });
  });

  for (const column of ['start_date', 'end_date'] as const) {
    it(`${column}: 'infinity', '-infinity' and a BC date refused`, async () => {
      for (const bad of ['infinity', '-infinity', '0001-12-31 BC']) await refuses('accounting_period', { [column]: bad });
      await accepts('accounting_period', { start_date: '0001-01-01', end_date: '0001-01-01' });
    });
  }

  for (const column of ['start_time', 'end_time'] as const) {
    it(`${column}: '24:00:00' and '12:00:00.5' refused; '23:59:59' and '00:00:00' accepted`, async () => {
      for (const bad of ['24:00:00', '12:00:00.5']) {
        await refuses('accounting_period', { start_time: '00:00:00', end_time: '23:59:59', [column]: bad });
      }
      await accepts('accounting_period', { start_date: '2026-06-01', end_date: '2026-06-01', start_time: '00:00:00', end_time: '23:59:59' });
    });
  }

  it('a reversed period is refused (by date, and by time on one date); an instant period is accepted', async () => {
    await refuses('accounting_period', { start_date: '2026-06-30', end_date: '2026-06-01' });
    await refuses('accounting_period', { start_date: '2026-06-01', end_date: '2026-06-01', start_time: '12:00:00', end_time: '11:59:59' });
    await accepts('accounting_period', { start_date: '2026-06-01', end_date: '2026-06-01', start_time: '12:00:00', end_time: '12:00:00' });
  });

  it('time reads back as HH:MM:SS and date as YYYY-MM-DD (no parser added)', async () => {
    const id = await insert('accounting_period', {});
    const [row] = await db.query<{ start_date: unknown; start_time: unknown }>(
      'SELECT start_date, start_time FROM accounting_period WHERE id = $1',
      [id],
    );
    expect(row).toEqual({ start_date: '2026-06-01', start_time: '00:00:00' });
    await owner.query('DELETE FROM accounting_period WHERE id = $1', [id]);
  });
});

describe(`AC-16.9 — saft_basic CHECKs and the cross-type unique key [${LEG}]`, () => {
  it("basic_type: '05' and '12' accepted; '11', '13', '5' refused", async () => {
    await accepts('saft_basic', { basic_type: '05' });
    await accepts('saft_basic', { basic_type: '12' });
    for (const bad of ['11', '13', '5', '']) await refuses('saft_basic', { basic_type: bad });
  });

  it("basic_id: 36 chars and pointer values accepted; 37 chars, '' and every 1xxxx code shape refused", async () => {
    for (const ok of [s(36), 'article', '101', '9999', '15000', '1000']) await accepts('saft_basic', { basic_id: ok });
    // AC-16.6 at rest: a value of the Code-list shape ^1[0-4]\d{3}$ can never be a pointer target.
    for (const bad of [s(37), '', '12001', '10000', '14999', '11001', '13999']) await refuses('saft_basic', { basic_id: bad });
  });

  it("basic_desc: 999 chars accepted; 1000 and '' refused", async () => {
    await accepts('saft_basic', { basic_desc: s(999) });
    await refuses('saft_basic', { basic_desc: s(1000) });
    await refuses('saft_basic', { basic_desc: '' });
  });

  it('one basic_id as both 05 and 12 in ONE company is refused 23505; across two companies it is accepted', async () => {
    const a = await insert('saft_basic', { basic_type: '05', basic_id: 'shared' });
    await refuses('saft_basic', { basic_type: '12', basic_id: 'shared' }, '23505');
    const b = await insert('saft_basic', { company_id: OTHER_COMPANY, basic_type: '12', basic_id: 'shared' });
    await owner.query('DELETE FROM saft_basic WHERE id IN ($1, $2)', [a, b]);
  });
});

describe(`AC-16.9 — re-executing the raw migration on a migrated DB is a no-op [${LEG}]`, () => {
  it('twice more, with no error, no catalog change and no row change', async () => {
    const catalog = async (): Promise<unknown> => ({
      columns: await db.query(
        `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
          WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`,
      ),
      constraints: await db.query(
        `SELECT conrelid::regclass::text AS rel, conname::text AS name, pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2`,
      ),
      indexes: await db.query(`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname`),
    });
    const fy = await insert('fiscal_year', {});
    await owner.query('UPDATE company SET tax_registration_country = $1 WHERE id = $2', ['DK', ID.company]);
    const before = await catalog();

    const sql = migrationSql();
    await owner.query(sql);
    await owner.query(sql);

    expect(await catalog()).toEqual(before);
    const [row] = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM fiscal_year');
    expect(row?.n).toBe(1n);
    const [c] = await db.query<{ c: string | null }>('SELECT tax_registration_country AS c FROM company WHERE id = $1', [ID.company]);
    expect(c?.c).toBe('DK');
    await owner.query('DELETE FROM fiscal_year WHERE id = $1', [fy]);
    await owner.query('UPDATE company SET tax_registration_country = NULL WHERE id = $1', [ID.company]);
  });
});
