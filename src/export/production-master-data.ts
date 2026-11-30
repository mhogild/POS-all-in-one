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
 * `basicDesc` is only the FIRST source for a 05/12 pointer's description: the assembler falls back to
 * the S-5 mapping's built-in D-413 vocabulary (`article`; `CASH`/`CARD_MANUAL`/`CASH_ROUNDING`) when
 * no `saft_basic` row exists, so those pointers never report BASIC_DESC in production (assemble.ts).
 * | `listArticles` (catalogue barrel)             | `articles` (artID → article)                  | zero rows   |
 * | `employee` (`0009`, via `./employees`)         | `employees` (empID → employee)                | zero rows   |
 *
 * Everything else stays ABSENT and `assembleSaft` reports it as a named gap: `vatDesc` (optional element).
 * A referenced `empID` with no row here is still gap F-6 (fail-closed). There are **no defaults**
 * here (D-192): a value invented here would reach Skattestyrelsen as a fact. An optional XSD child
 * whose column is NULL is omitted, never `''`.
 *
 * - `software` is passed through exactly as the caller gave it. `softwareCompanyName` is the human's
 *   fact (D-195): when the caller has none it stays absent, and becomes gap `SOFTWARE_COMPANY_NAME`.
 * - **Employees (S-U-5, PLAN §6.5 J-71…J-77 / SA-1…SA-7)** come from `readSaftEmployees`
 *   (`./employees.ts`): ONE narrow SELECT of `emp_id`, `first_name`, `sur_name`, `created_at` — never
 *   `role`, `deactivated_at` or `name` (PII minimisation, D-196; `name` is deprecated, D-454). Names
 *   are verbatim, never derived; deactivated employees are included (J-75); only referenced ones reach
 *   the file (the assembler, D-196). `tests/export/production-gaps.test.ts` and
 *   `production-employees.test.ts` spy every SQL text this function issues (AC-16.42).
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
 *   An employee inserted between this read and the snapshot is a referenced `empID` with no detail:
 *   gap F-6, fail-closed (SA-1).
 *
 * - Articles (A-U-1, PLAN §6.2 J-28…J-33 / D-309) come from the catalogue's PUBLIC barrel
 *   (`listArticles(appendOnly(db), companyId)`); this directory holds no catalogue SQL of its own. The map
 *   holds EVERY article the company was ever assigned (archived and superseded included); the file still
 *   carries only the ones the window's lines reference (the assembler), and a line `artId` the catalogue
 *   does not know stays gap `CAT`. `artDesc` is the catalogue's CURRENT description from
 *   `listArticles` (names have no history, catalogue D-162/D-167): a re-export of an old window shows
 *   today's text (advisor question S5-10). For an option in a removal group that description is
 *   "Uden <name>" (`receiptNameFor`), the same text as the receipt line (D-312). `artGroupID`
 *   is never set: an article whose group no line references would dangle (J-31).
 *
 * - Art groups (D-336) come from the catalogue's public `listCategories(…, { includeArchived: true })`:
 *   `basicDesc.artGroup` maps every category's `art_group_id` to its CURRENT name (names have no
 *   history, so a re-export shows today's name, the same advisor question as S5-10). The assembler
 *   emits a basicType 04 row only for a group a line in the window names.
 *
 * ⚠️ BREAKING since contract 1.10.0 (J-26 / D-306): the second parameter is the request window, not a
 * `companyId` string — the fiscal year and periods depend on it.
 */
import { listArticles, listCategories, type ArticleRow } from '../catalogue';
import { copenhagenRendering } from '../core/finalise';
import type { Db } from '../db/port';
import { appendOnly } from '../journal/append-only';
import { readSaftEmployees } from './employees';
import type {
  SaftAddress,
  SaftArticle,
  SaftExportRequest,
  SaftMasterData,
  SaftPeriod,
  SaftSoftwareIdentity,
} from './types';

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

/**
 * One catalogue article → one SAF-T `article` (PLAN §6.2 J-30). Exported for its unit test only.
 *
 * - `artID` is the article id VERBATIM: it is the very value the till wrote into the journal line.
 * - `dateOfEntry` is the Copenhagen calendar date of the row's `created_at` (always the DB's `now()` at
 *   insert, never set by a service), through the same ICU path that renders the signed `transDate`.
 * - `artDesc` is the current description VERBATIM — no trim, no truncation; an over-long value is the
 *   serializer's `LENGTH_EXCEEDED` refusal, never a silent cut.
 * - `artGroupID` is never set (J-31).
 */
export function toSaftArticle(row: ArticleRow): SaftArticle {
  return {
    artID: row.artId,
    dateOfEntry: copenhagenRendering(row.createdAt).transDate,
    artDesc: row.description,
  };
}

/**
 * Keyed by `artID`; a repeated id is the XSD `artIDKey` violated, so it throws (fail-closed, J-30).
 * Exported for its unit test only — not public contract surface.
 */
export function toSaftArticles(rows: readonly ArticleRow[]): Map<string, SaftArticle> {
  const articles = new Map<string, SaftArticle>();
  for (const row of rows) {
    if (articles.has(row.artId)) {
      throw new Error(`productionMasterData: the catalogue returned article ${row.artId} twice (artIDKey must be unique)`);
    }
    articles.set(row.artId, toSaftArticle(row));
  }
  return articles;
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

  // Through the catalogue's own reader (J-28): every article, archived and superseded included (J-29).
  const articles = toSaftArticles(await listArticles(read, companyId));

  // Every category, archived included (D-336): a line sold last year may name a since-archived group.
  const categories = await listCategories(read, companyId, { includeArchived: true });

  // Every employee of the company, deactivated included (J-75); the assembler emits the referenced ones.
  const employees = await readSaftEmployees(read, companyId);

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

  const artGroup = new Map<string, string>();
  for (const c of categories) artGroup.set(c.artGroupId, c.name);

  return {
    software,
    ...(fy !== undefined
      ? { fiscalYear: { fiscalYear: fy.fiscal_year, startDate: fy.start_date, endDate: fy.end_date } }
      : {}),
    ...(periods.length > 0 ? { periods } : {}),
    ...(company !== undefined ? { company } : {}),
    ...(locationAddresses.size > 0 ? { locationAddresses } : {}),
    ...(employees.size > 0 ? { employees } : {}),
    ...(articles.size > 0 ? { articles } : {}),
    ...(basicRows.length > 0 || artGroup.size > 0
      ? { basicDesc: { lineType, paymentType, ...(artGroup.size > 0 ? { artGroup } : {}) } }
      : {}),
  };
}
