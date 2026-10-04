/**
 * `productionMasterData` — PLAN §4.4 (U-2d), amended by S-U-A (PLAN §6.1.3, J-19…J-26 / D-302…D-306).
 *
 * Supplies what the schema can, and nothing else. Since `0006_saft_master_data` that is:
 *
 * | Read (SELECT-only, via `appendOnly`)          | `SaftMasterData` field                        | Absent when |
 * |-----------------------------------------------|-----------------------------------------------|-------------|
 * | `company.tax_registration_country`            | `company.taxRegistrationCountry`              | NULL        |
 * | `company_address`, unarchived                 | `company.streetAddresses`                     | — (`company` absent iff no country AND no address) |
 * | `location_address`, unarchived                | `locationAddresses` (location id → addresses) | zero rows   |
 * | `fiscal_year` containing the WHOLE window     | `fiscalYear`                                  | zero rows (≥ 2 → `Error`, J-19) |
 * | `accounting_period` overlapping the window    | `periods`                                     | zero rows   |
 * | `saft_basic` (basic types 05 / 12)            | `basicDesc.lineType` / `basicDesc.paymentType`| zero rows   |
 *
 * Everything else stays ABSENT and `assembleSaft` reports it as a named gap: `employees` (F-6, item 5),
 * `articles` (CAT, catalogue adapter A-U-1), `vatDesc` (optional element). There are **no defaults**
 * here (D-192): a value invented here would reach Skattestyrelsen as a fact. An optional XSD child
 * whose column is NULL is omitted, never `''`.
 *
 * - `software` is passed through exactly as the caller gave it. `softwareCompanyName` is the human's
 *   fact (D-195): when the caller has none it stays absent, and becomes gap `SOFTWARE_COMPANY_NAME`.
 * - **The employee table is never read** (PII, `0001_event_core.sql:71`; D-196, D-201), and nothing
 *   here derives a `firstName`/`surName`. `employees` stays absent, so F-6 is reported.
 *   `tests/export/production-gaps.test.ts` spies every SQL text this function issues.
 * - The company query confirms that the company exists, so a mistyped id fails here by name rather
 *   than yielding master data for nobody.
 * - The fiscal year is the ONE declared row whose `[start_date, end_date]` contains the whole request
 *   window. None, or a window spanning two years, leaves it absent (gap `FISCAL_YEAR`; both causes give
 *   the same gap — a stated limitation, J-19). Two or more containing rows are overlapping master data
 *   and throw a plain `Error` naming the company and window.
 * - Addresses are the CURRENT (unarchived) rows: a re-export of an old window shows today's address
 *   (J-21; advisor question S5-9).
 * - It opens no transaction of its own: master data is read outside `exportSaft`'s `REPEATABLE READ`
 *   (residue, negligible for operator-entered data, PLAN §6.1.3).
 *
 * ⚠️ BREAKING since contract 1.10.0 (J-26 / D-306): the second parameter is the request window, not a
 * `companyId` string — the fiscal year and periods depend on it.
 */
import type { Db } from '../db/port';
import { appendOnly } from '../journal/append-only';
import type { SaftAddress, SaftExportRequest, SaftMasterData, SaftPeriod, SaftSoftwareIdentity } from './types';

interface AddressRow {
  readonly streetname: string;
  readonly number: string;
  readonly building: string | null;
  readonly additional_address_details: string | null;
  readonly city: string;
  readonly postal_code: string;
  readonly region: string | null;
  readonly country: string;
}

const ADDRESS_COLUMNS =
  'streetname, number, building, additional_address_details, city, postal_code, region, country';

function toAddress(r: AddressRow): SaftAddress {
  return {
    streetname: r.streetname,
    number: r.number,
    city: r.city,
    postalCode: r.postal_code,
    country: r.country,
    ...(r.building !== null ? { building: r.building } : {}),
    ...(r.additional_address_details !== null ? { additionalAddressDetails: r.additional_address_details } : {}),
    ...(r.region !== null ? { region: r.region } : {}),
  };
}

export async function productionMasterData(
  db: Db,
  req: Pick<SaftExportRequest, 'companyId' | 'fromDate' | 'toDate'>,
  software: SaftSoftwareIdentity,
): Promise<SaftMasterData> {
  const read = appendOnly(db);
  const { companyId, fromDate, toDate } = req;

  const companies = await read.query<{ id: string; tax_registration_country: string | null }>(
    'SELECT id, tax_registration_country FROM company WHERE id = $1',
    [companyId],
  );
  const companyRow = companies[0];
  if (companyRow === undefined) throw new Error(`productionMasterData: no company ${companyId}`);

  // Current rows only (PLAN §6.1 J-21, D-303): ANY archived_at excludes the row — a future-dated
  // archive too, so an address scheduled to end is already gone from the export.
  const companyAddresses = await read.query<AddressRow>(
    `SELECT ${ADDRESS_COLUMNS} FROM company_address
      WHERE company_id = $1 AND archived_at IS NULL
      ORDER BY sort_order, id`,
    [companyId],
  );

  // Same rule as above: any archived_at, even a future one, excludes the row (D-303).
  const locationRows = await read.query<AddressRow & { location_id: string }>(
    `SELECT location_id, ${ADDRESS_COLUMNS} FROM location_address
      WHERE company_id = $1 AND archived_at IS NULL
      ORDER BY location_id, sort_order, id`,
    [companyId],
  );

  // The one declared year containing the WHOLE window [fromDate, toDate] (J-19).
  const fiscalYears = await read.query<{ fiscal_year: string; start_date: string; end_date: string }>(
    `SELECT fiscal_year, start_date, end_date FROM fiscal_year
      WHERE company_id = $1 AND start_date <= $2::date AND end_date >= $3::date
      ORDER BY start_date, id`,
    [companyId, fromDate, toDate],
  );
  if (fiscalYears.length > 1) {
    throw new Error(
      `productionMasterData: company ${companyId} has ${fiscalYears.length} fiscal years containing ` +
        `${fromDate}..${toDate} (overlapping master data; exactly one may contain the window)`,
    );
  }

  // Every period overlapping the window by date (J-20); coverage of each exported instant is the
  // assembler's check.
  const periodRows = await read.query<{
    period_number: number | null;
    period_desc: string | null;
    start_date: string;
    start_time: string;
    end_date: string;
    end_time: string;
  }>(
    `SELECT period_number, period_desc, start_date, start_time, end_date, end_time FROM accounting_period
      WHERE company_id = $1 AND start_date <= $2::date AND end_date >= $3::date
      ORDER BY start_date, start_time, id`,
    [companyId, toDate, fromDate],
  );

  const basicRows = await read.query<{ basic_type: string; basic_id: string; basic_desc: string }>(
    `SELECT basic_type, basic_id, basic_desc FROM saft_basic
      WHERE company_id = $1
      ORDER BY basic_type, basic_id`,
    [companyId],
  );

  // ── compose: every field present only when the DB holds it ──────────────────────────────────────
  const country = companyRow.tax_registration_country;
  const company =
    country === null && companyAddresses.length === 0
      ? undefined
      : {
          ...(country !== null ? { taxRegistrationCountry: country } : {}),
          streetAddresses: companyAddresses.map(toAddress),
        };

  const locationAddresses = new Map<string, SaftAddress[]>();
  for (const row of locationRows) {
    const list = locationAddresses.get(row.location_id) ?? [];
    list.push(toAddress(row));
    locationAddresses.set(row.location_id, list);
  }

  const [fy] = fiscalYears;

  const periods: SaftPeriod[] = periodRows.map((p) => ({
    startDatePeriod: p.start_date,
    startTimePeriod: p.start_time,
    endDatePeriod: p.end_date,
    endTimePeriod: p.end_time,
    ...(p.period_number !== null ? { periodNumber: String(p.period_number) } : {}),
    ...(p.period_desc !== null ? { periodDesc: p.period_desc } : {}),
  }));

  // basic_type is CHECKed to '05' | '12' at rest (0006 §5).
  const lineType = new Map<string, string>();
  const paymentType = new Map<string, string>();
  for (const b of basicRows) {
    if (b.basic_type === '05') lineType.set(b.basic_id, b.basic_desc);
    else if (b.basic_type === '12') paymentType.set(b.basic_id, b.basic_desc);
    else throw new Error(`productionMasterData: saft_basic row of unexpected basic_type ${JSON.stringify(b.basic_type)}`);
  }

  return {
    software,
    ...(fy !== undefined
      ? { fiscalYear: { fiscalYear: fy.fiscal_year, startDate: fy.start_date, endDate: fy.end_date } }
      : {}),
    ...(periods.length > 0 ? { periods } : {}),
    ...(company !== undefined ? { company } : {}),
    ...(locationAddresses.size > 0 ? { locationAddresses } : {}),
    ...(basicRows.length > 0 ? { basicDesc: { lineType, paymentType } } : {}),
  };
}
