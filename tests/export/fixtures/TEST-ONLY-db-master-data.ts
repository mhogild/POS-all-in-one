/**
 * ████  TEST-ONLY  ████  TEST-ONLY  ████  TEST-ONLY  ████
 *
 * TEST-ONLY SAF-T master-data ROWS for the `0006_saft_master_data` tables (S-U-A, PLAN §6.1.6,
 * AC-16.12, AC-16.13). NEVER import this from `src/`. Not a test file.
 *
 * Every value is an obviously fake placeholder, labelled `TEST-ONLY DB-…`. Those labels deliberately
 * DIFFER from `TEST-ONLY-master-data.ts`'s (`TEST-ONLY Fiktivvej …`, fiscal year `2026`, period 1), so
 * a value in the file that came from the in-memory fixture instead of the database is detectable
 * (AC-16.13 provenance).
 *
 * - No real person, company, CVR or address. `9990`/`9991`/`9992` are fake postcodes.
 * - No `1xxxx` Code-list value is stored: `saft_basic.basic_id` holds the journal's POINTER values
 *   (`article`, `101`, `201`), which is all the table may hold (0006 §5, AC-16.6).
 * - Rows are written through the OWNER handle (`ownerFor`): `pos_app` has SELECT only on these tables
 *   (J-25). On PGlite the owner is the one superuser.
 * - No supplier legal name here: that is the human's fact (D-195); tests that need XML pass a
 *   TEST-ONLY software name explicitly.
 */
import type { Db } from '../../../src/db/port';
import { ownerFor } from '../../support/db-handles';
import { ID } from '../../core/finalise-fixture';
import { LOCATION_B } from './TEST-ONLY-signed-journal';

export interface DbAddressSeed {
  readonly streetname: string;
  readonly number: string;
  readonly city: string;
  readonly postalCode: string;
  readonly country: string;
  readonly building?: string;
  readonly additionalAddressDetails?: string;
  readonly region?: string;
}

export interface DbFiscalYearSeed {
  readonly fiscalYear: string;
  readonly startDate: string;
  readonly endDate: string;
}

export interface DbPeriodSeed {
  readonly periodNumber?: number;
  readonly periodDesc?: string;
  readonly startDate: string;
  readonly startTime: string;
  readonly endDate: string;
  readonly endTime: string;
}

export interface DbMasterSeed {
  /** `company.tax_registration_country`; absent → left NULL. */
  readonly country?: string;
  readonly companyAddresses?: readonly DbAddressSeed[];
  /** Archived company addresses (must never reach the file). */
  readonly archivedCompanyAddresses?: readonly DbAddressSeed[];
  readonly locationAddresses?: ReadonlyMap<string, readonly DbAddressSeed[]>;
  readonly fiscalYears?: readonly DbFiscalYearSeed[];
  readonly periods?: readonly DbPeriodSeed[];
  readonly lineTypes?: ReadonlyMap<string, string>;
  readonly paymentTypes?: ReadonlyMap<string, string>;
}

// ── The TEST-ONLY DB values ─────────────────────────────────────────────────────────────────────

export const DB_COUNTRY = 'DK';

export const DB_COMPANY_ADDRESS: DbAddressSeed = {
  streetname: 'TEST-ONLY DB-Gade (company)',
  number: '7A',
  building: 'TEST-ONLY DB-bygn',
  additionalAddressDetails: 'TEST-ONLY DB-detail (company)',
  city: 'TEST-ONLY DB-By',
  postalCode: '9990',
  region: 'TEST-ONLY DB-Region',
  country: 'DK',
};

/** An archived company address: present in the table, never in the file. */
export const DB_ARCHIVED_COMPANY_ADDRESS: DbAddressSeed = {
  streetname: 'TEST-ONLY DB-Gammelvej (archived)',
  number: '1',
  city: 'TEST-ONLY DB-Fortid',
  postalCode: '9989',
  country: 'DK',
};

export const DB_LOCATION_A_ADDRESS: DbAddressSeed = {
  streetname: 'TEST-ONLY DB-Butiksgade (location A)',
  number: '2',
  city: 'TEST-ONLY DB-Købstad',
  postalCode: '9991',
  country: 'DK',
};

export const DB_LOCATION_B_ADDRESS: DbAddressSeed = {
  streetname: 'TEST-ONLY DB-Gårdvej (location B)',
  number: '3',
  city: 'TEST-ONLY DB-Ærø',
  postalCode: '9992',
  country: 'DK',
};

/** Contains `REQUEST`'s window (2026-06-01..2026-06-30); differs from the in-memory fixture's '2026'. */
export const DB_FISCAL_YEAR: DbFiscalYearSeed = { fiscalYear: '2025-2026', startDate: '2025-07-01', endDate: '2026-06-30' };

/** Covers every exported instant of the signed journal (all on 2026-06-01). */
export const DB_PERIOD: DbPeriodSeed = {
  periodNumber: 12,
  periodDesc: 'TEST-ONLY DB-periode juni',
  startDate: '2026-06-01',
  startTime: '00:00:00',
  endDate: '2026-06-30',
  endTime: '23:59:59',
};

export const DB_LINE_TYPES: ReadonlyMap<string, string> = new Map([['article', 'TEST-ONLY DB-linjetype article']]);
export const DB_PAYMENT_TYPES: ReadonlyMap<string, string> = new Map([
  ['101', 'TEST-ONLY DB-betalingstype 101'],
  ['201', 'TEST-ONLY DB-betalingstype 201'],
]);

/** Everything AC-16.12's full seed needs for the signed journal's company. */
export const FULL_DB_SEED: DbMasterSeed = {
  country: DB_COUNTRY,
  companyAddresses: [DB_COMPANY_ADDRESS],
  archivedCompanyAddresses: [DB_ARCHIVED_COMPANY_ADDRESS],
  locationAddresses: new Map([
    [ID.location, [DB_LOCATION_A_ADDRESS]],
    [LOCATION_B.id, [DB_LOCATION_B_ADDRESS]],
  ]),
  fiscalYears: [DB_FISCAL_YEAR],
  periods: [DB_PERIOD],
  lineTypes: DB_LINE_TYPES,
  paymentTypes: DB_PAYMENT_TYPES,
};

// ── Writers (owner handle) ──────────────────────────────────────────────────────────────────────

let counter = 0;
/** A fresh uuid with a recognisable TEST-ONLY prefix. */
function nextId(): string {
  counter += 1;
  return `018f7b00-0006-7000-8000-${counter.toString(16).padStart(12, '0')}`;
}

async function insertAddress(
  owner: Db,
  table: 'company_address' | 'location_address',
  companyId: string,
  locationId: string | undefined,
  a: DbAddressSeed,
  sortOrder: number,
  archived: boolean,
): Promise<void> {
  const cols = ['id', 'company_id', 'streetname', 'number', 'building', 'additional_address_details', 'city', 'postal_code', 'region', 'country', 'sort_order', 'archived_at'];
  const vals: unknown[] = [
    nextId(), companyId, a.streetname, a.number, a.building ?? null, a.additionalAddressDetails ?? null,
    a.city, a.postalCode, a.region ?? null, a.country, sortOrder, archived ? '2026-01-01T00:00:00Z' : null,
  ];
  if (locationId !== undefined) {
    cols.push('location_id');
    vals.push(locationId);
  }
  await owner.query(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
    vals,
  );
}

/** TEST-ONLY: writes `seed` for `companyId` through the owner handle of `db`. */
export async function seedDbMasterData(db: Db, seed: DbMasterSeed, companyId: string = ID.company): Promise<void> {
  const owner = ownerFor(db);
  if (seed.country !== undefined) {
    await owner.query('UPDATE company SET tax_registration_country = $1 WHERE id = $2', [seed.country, companyId]);
  }
  let sort = 0;
  for (const a of seed.companyAddresses ?? []) await insertAddress(owner, 'company_address', companyId, undefined, a, sort++, false);
  for (const a of seed.archivedCompanyAddresses ?? []) await insertAddress(owner, 'company_address', companyId, undefined, a, sort++, true);
  for (const [locationId, list] of seed.locationAddresses ?? new Map<string, readonly DbAddressSeed[]>()) {
    let i = 0;
    for (const a of list) await insertAddress(owner, 'location_address', companyId, locationId, a, i++, false);
  }
  for (const fy of seed.fiscalYears ?? []) {
    await owner.query('INSERT INTO fiscal_year (id, company_id, fiscal_year, start_date, end_date) VALUES ($1, $2, $3, $4, $5)', [
      nextId(), companyId, fy.fiscalYear, fy.startDate, fy.endDate,
    ]);
  }
  for (const p of seed.periods ?? []) {
    await owner.query(
      `INSERT INTO accounting_period (id, company_id, period_number, period_desc, start_date, start_time, end_date, end_time)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [nextId(), companyId, p.periodNumber ?? null, p.periodDesc ?? null, p.startDate, p.startTime, p.endDate, p.endTime],
    );
  }
  for (const [type, map] of [['05', seed.lineTypes], ['12', seed.paymentTypes]] as const) {
    for (const [basicId, desc] of map ?? new Map<string, string>()) {
      await owner.query('INSERT INTO saft_basic (id, company_id, basic_type, basic_id, basic_desc) VALUES ($1, $2, $3, $4, $5)', [
        nextId(), companyId, type, basicId, desc,
      ]);
    }
  }
}

/** TEST-ONLY: removes every S-U-A master-data row and the company's country (owner handle). */
export async function clearDbMasterData(db: Db): Promise<void> {
  const owner = ownerFor(db);
  for (const table of ['company_address', 'location_address', 'fiscal_year', 'accounting_period', 'saft_basic']) {
    await owner.query(`DELETE FROM ${table}`);
  }
  await owner.query('UPDATE company SET tax_registration_country = NULL');
}
