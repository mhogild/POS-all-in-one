/**
 * AC-16.4 — production composition reports the named gaps, exactly, and emits no XML
 * (PLAN §1 AC-16.4, §U-2d; D-192, D-195, D-196, D-201; lane J-4).
 *
 * Data: the same real signed journal as the end-to-end test (2 registers × ≥ 2 sales + a partial
 * refund, through `finaliseSale` / `recordCorrection`), except that every payment's
 * `saft_predefined_basic_id` is NULL — which is what production writes today (O-20).
 *
 * The expected gap set is AC-16.4's list (F-4, F-5, F-6, CAT, FISCAL_YEAR, PERIODS,
 * SOFTWARE_COMPANY_NAME, BASIC_DESC) **plus `PAYMENT_PREDEFINED`** (PLAN §U-2d "Carried from U-2c",
 * J-4): a real standing gap until a schema/mapping unit supplies payment codes, not a bug. When a
 * schema unit lands one of these fields, its gap leaves this list — on purpose, in the same diff.
 *
 * J-13 reconciliation: the journal now holds card tenders (`201`, with terminal references), a
 * two-tender sale and a full cancellation, which adds `paymentType 201` subjects to BASIC_DESC and
 * PAYMENT_PREDEFINED and no new code. PAYMENT_REF cannot fire in production today: it keys on the
 * tender's predefined code, which production leaves NULL (that is PAYMENT_PREDEFINED). QNT_MISSING and
 * NO_PAYMENT do not fire here because every line carries qnt and every transaction a tender.
 *
 * S-U-A (PLAN §6.1, AC-16.11): this file's database holds NO master-data rows in the `0006` tables, so
 * the gap list is unchanged except that `PAYMENT_PREDEFINED`'s owner is `advisor` (J-24 / D-304): which
 * predefined code a tender carries is an S5-1-family reading, not a schema gap. The seeded scenarios
 * (AC-16.12) live in `production-master-data.test.ts`.
 *
 * Phase 4 (D-413, O-20): the basics rows for the till's own pointers (`lineType article`, payment
 * `CASH`/`CARD_MANUAL`/`CASH_ROUNDING`) now carry their `basicDesc` from the S-5 mapping's built-in
 * vocabulary, so `lineType article` left BASIC_DESC above. The fixture's `101`/`201` pointers are
 * TEST-ONLY stand-ins outside that vocabulary and still gap; the real pointers would not. The 12xxx
 * predefined codes remain the advisor's (B-saft-1): `PAYMENT_PREDEFINED` stays.
 *
 * A-U-1 (PLAN §6.2.5 item 4, D-309): `productionMasterData` now also reads the catalogue's articles. This
 * file's journal carries `BUN`/`COFFEE`, which are not catalogue ids, so the expected set is UNCHANGED
 * (CAT ×2 stays). Only the SQL spy changed (J-32).
 *
 * S-U-5 (PLAN §6.5, SA-3): `productionMasterData` now reads `employee` (`0009`). The journal's one
 * employee (`1002`, TEST-ONLY `Test`/`Medarbejder-1002`, `tests/core/finalise-fixture.ts`) has names, so
 * **F-6 leaves this list on purpose**, and the old "never touches the employee table" spy is replaced
 * by AC-16.42's column check: the one employee statement selects exactly the four SAF-T columns.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Db } from '../../src/db/port';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { EMPLOYEE_MASTER_SQL } from '../../src/export/employees';
import { productionMasterData } from '../../src/export/production-master-data';
import type { SaftExportResult, SaftGap, SaftSoftwareIdentity } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { closeAll, CVR, ID, LEG } from '../core/finalise-fixture';
import { buildSignedJournal, LOCATION_B, REQUEST, type SignedJournal } from './fixtures/TEST-ONLY-signed-journal';

/** The caller's software identity WITHOUT a company name: the supplier's legal name is the human's fact (D-195). */
const SOFTWARE: SaftSoftwareIdentity = { softwareDesc: 'POS-all-in-one', softwareVersion: '0.0.0' };

/** AC-16.4's codes plus PAYMENT_PREDEFINED (J-4), minus F-6 (closed by S-U-5). */
const EXPECTED_CODES = [
  'BASIC_DESC',
  'CAT',
  'F-4',
  'F-5',
  'FISCAL_YEAR',
  'PAYMENT_PREDEFINED',
  'PERIODS',
  'SOFTWARE_COMPANY_NAME',
] as const;

const company = `company ${CVR}`;
const EXPECTED_GAPS: readonly SaftGap[] = [
  // D-413 (phase 4): `lineType article` left this list — the S-5 mapping's built-in vocabulary now
  // describes it even with an empty `saft_basic`. The TEST-ONLY fixture pointers `101`/`201` are
  // outside the till's vocabulary (CASH/CARD_MANUAL/CASH_ROUNDING), so they still gap; production
  // pointers would not.
  { code: 'BASIC_DESC', element: 'auditfile/company/basics/basic/basicDesc', subject: 'paymentType 101', owner: 'saft-schema' },
  { code: 'BASIC_DESC', element: 'auditfile/company/basics/basic/basicDesc', subject: 'paymentType 201', owner: 'saft-schema' },
  { code: 'CAT', element: 'auditfile/company/articles/article', subject: 'artID BUN', owner: 'catalogue' },
  { code: 'CAT', element: 'auditfile/company/articles/article', subject: 'artID COFFEE', owner: 'catalogue' },
  { code: 'F-4', element: 'auditfile/company/streetAddress', subject: company, owner: 'saft-schema' },
  { code: 'F-4', element: 'auditfile/company/taxRegistrationCountry', subject: company, owner: 'saft-schema' },
  { code: 'F-5', element: 'auditfile/company/location/streetAddress', subject: `location ${ID.location}`, owner: 'saft-schema' },
  { code: 'F-5', element: 'auditfile/company/location/streetAddress', subject: `location ${LOCATION_B.id}`, owner: 'saft-schema' },
  { code: 'FISCAL_YEAR', element: 'auditfile/header/fiscalYear', subject: company, owner: 'saft-schema' },
  { code: 'PAYMENT_PREDEFINED', element: 'auditfile/company/basics/basic/predefinedBasicID', subject: 'paymentType 101', owner: 'advisor' },
  { code: 'PAYMENT_PREDEFINED', element: 'auditfile/company/basics/basic/predefinedBasicID', subject: 'paymentType 201', owner: 'advisor' },
  { code: 'PERIODS', element: 'auditfile/company/periods/period', subject: company, owner: 'saft-schema' },
  { code: 'SOFTWARE_COMPANY_NAME', element: 'auditfile/header/softwareCompanyName', subject: company, owner: 'human' },
];

function spy(db: Db, log: string[]): Db {
  return {
    query: <T>(sql: string, params?: unknown[]) => {
      log.push(sql);
      return db.query<T>(sql, params);
    },
    transaction: <T>(fn: (tx: Db) => Promise<T>) => db.transaction((tx) => fn(spy(tx, log))),
  };
}

let journal: SignedJournal;
let result: SaftExportResult;
const productionSql: string[] = [];

beforeAll(async () => {
  journal = await buildSignedJournal({ paymentPredefined: false });
  const master = await productionMasterData(spy(journal.db, productionSql), REQUEST, SOFTWARE);
  result = await exportSaft(journal.db, REQUEST, master, PENDING_ADVISOR_MAPPING);
}, 120_000);

afterAll(async () => {
  await closeAll();
});

describe(`AC-16.4 — production composition returns named gaps, never XML [${LEG}]`, () => {
  it("returns kind 'gaps' and no XML at all", () => {
    expect(result.kind).toBe('gaps');
    expect(Object.keys(result).sort()).toEqual(['gaps', 'kind']);
    expect(result).not.toHaveProperty('xml');
    expect(result).not.toHaveProperty('fileName');
  });

  it('reports exactly the expected gap codes: AC-16.4 plus PAYMENT_PREDEFINED (J-4)', () => {
    if (result.kind !== 'gaps') throw new Error('expected gaps');
    const codes = [...new Set(result.gaps.map((g) => g.code))].sort();
    console.log(`[AC-16.4 ${LEG}] production gap codes: ${codes.join(', ')}`);
    expect(codes).toEqual([...EXPECTED_CODES]);
  });

  it('reports exactly the expected gaps, element by element and subject by subject, sorted', () => {
    if (result.kind !== 'gaps') throw new Error('expected gaps');
    for (const g of result.gaps) console.log(`[AC-16.4 ${LEG}]   ${g.code} ${g.element} ${g.subject} (${g.owner})`);
    expect(result.gaps).toEqual(EXPECTED_GAPS);
  });
});

describe(`productionMasterData — no defaults, no names [${LEG}]`, () => {
  it('AC-16.11: with no master-data rows it supplies the software identity as given, plus the employees (S-U-5)', async () => {
    const { employees, ...rest } = await productionMasterData(journal.db, REQUEST, SOFTWARE);
    expect(rest).toEqual({ software: SOFTWARE });
    expect(rest.software).not.toHaveProperty('softwareCompanyName');
    expect([...(employees?.values() ?? [])].map((e) => [e.empID, e.firstName, e.surName])).toEqual([
      ['1002', 'Test', 'Medarbejder-1002'],
      ['9001', 'Test', 'Leder'], // the fixture manager (U-A4a): an `employee` row the DB read returns
    ]);
  });

  // J-32 (A-U-1, PLAN §6.2.2 / D-309): narrowed, not dropped. The rule's intent is "employee.name is
  // never read". Catalogue product names are business master data, read through the catalogue's own
  // `listArticles`, so `name` is allowed in a statement that names a catalogue table, and only there.
  // SA-3 (S-U-5): replaces "(a) never touches the employee table". The table is now read, by ONE statement
  // that selects exactly emp_id, first_name, sur_name, created_at — never role, deactivated_at or name.
  it('(a) AC-16.42: the only employee statement selects the four SAF-T columns, never role/deactivated_at/name', () => {
    expect(productionSql.length).toBeGreaterThan(0);
    const touching = productionSql.filter((sql) => /\bemployee\b/i.test(sql));
    expect(touching).toEqual([EMPLOYEE_MASTER_SQL]);
    const [columns] = /^SELECT (.+?) FROM employee WHERE company_id = \$1 /.exec(EMPLOYEE_MASTER_SQL)?.slice(1) ?? [];
    expect(columns?.split(', ')).toEqual(['emp_id', 'first_name', 'sur_name', 'created_at']);
    expect(EMPLOYEE_MASTER_SQL).not.toMatch(/\brole\b|\bdeactivated_at\b|\bname\b|\*/i);
  });

  it('(b) a name column is read only by a statement that names a catalogue table', () => {
    const named = productionSql.filter((sql) => /\bname\b/i.test(sql));
    expect(named.length, 'listArticles is reached through the spied handle').toBeGreaterThan(0);
    for (const sql of named) expect(sql).toMatch(/\bcatalogue_[a-z_]+\b/);
  });

  it('(c) src/export/ holds no catalogue SQL of its own: no catalogue_ literal in any file', () => {
    const root = fileURLToPath(new URL('../../src/export/', import.meta.url));
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/catalogue_/.test(readFileSync(path, 'utf8'))) offenders.push(path);
      }
    };
    expect(readdirSync(root).length, 'the walk must see the directory').toBeGreaterThan(5);
    walk(root);
    expect(offenders).toEqual([]);
  });

  it('passes a caller-supplied softwareCompanyName through — that gap then closes, the others stay', async () => {
    const withName = { ...SOFTWARE, softwareCompanyName: 'TEST-ONLY Supplier ApS' };
    const master = await productionMasterData(journal.db, REQUEST, withName);
    const r = await exportSaft(journal.db, REQUEST, master, PENDING_ADVISOR_MAPPING);
    if (r.kind !== 'gaps') throw new Error('expected gaps');
    const codes = [...new Set(r.gaps.map((g) => g.code))].sort();
    expect(codes).toEqual(EXPECTED_CODES.filter((c) => c !== 'SOFTWARE_COMPANY_NAME'));
  });

  it('refuses a company that does not exist, by name', async () => {
    await expect(
      productionMasterData(journal.db, { ...REQUEST, companyId: '018f7b00-0004-7000-8000-00000000dead' }, SOFTWARE),
    ).rejects.toThrow(/no company/);
  });
});
