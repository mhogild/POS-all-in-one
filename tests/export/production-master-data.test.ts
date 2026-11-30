/**
 * S-U-A — `productionMasterData` reads the `0006_saft_master_data` tables (PLAN §6.1.3, §6.1.4:
 * AC-16.11, AC-16.12, AC-16.14; J-19…J-26 / D-302…D-306).
 *
 * Data: the real signed journal (`buildSignedJournal({ paymentPredefined: false })` — NULL predefined
 * codes, as production writes today), once. Each case clears every master-data row through the owner
 * handle and seeds its own TEST-ONLY rows (`fixtures/TEST-ONLY-db-master-data.ts`), then runs the
 * production composition: `productionMasterData` → `exportSaft` with the pending-advisor mapping and NO
 * supplier name.
 *
 * Expected end state with the full seed (AC-16.12): exactly CAT ×2, PAYMENT_PREDEFINED ×2
 * (owner `advisor`), SOFTWARE_COMPANY_NAME ×1 — the gaps no S-U-A table can close. F-6 ×1 left this list
 * with S-U-5 (PLAN §6.5, SA-3): the journal's employee `1002` has TEST-ONLY names in `employee` (`0009`),
 * which `productionMasterData` now reads; `withoutEmployees` checks that read and strips it so the
 * S-U-A expectations stay as they were.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Db } from '../../src/db/port';
import { EMPLOYEE_MASTER_SQL } from '../../src/export/employees';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { productionMasterData } from '../../src/export/production-master-data';
import type { SaftGap, SaftMasterData, SaftSoftwareIdentity } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { closeAll, CVR, eventId, ID, LEG } from '../core/finalise-fixture';
import { ownerFor } from '../support/db-handles';
import {
  clearDbMasterData,
  DB_COMPANY_ADDRESS,
  DB_COUNTRY,
  DB_FISCAL_YEAR,
  DB_LINE_TYPES,
  DB_LOCATION_A_ADDRESS,
  DB_LOCATION_B_ADDRESS,
  DB_PAYMENT_TYPES,
  DB_PERIOD,
  type DbMasterSeed,
  FULL_DB_SEED,
  seedDbMasterData,
} from './fixtures/TEST-ONLY-db-master-data';
import { buildSignedJournal, LOCATION_B, REQUEST, type SignedJournal } from './fixtures/TEST-ONLY-signed-journal';

/** No supplier name: the human's fact (D-195). */
const SOFTWARE: SaftSoftwareIdentity = { softwareDesc: 'POS-all-in-one', softwareVersion: '0.0.0' };

const company = `company ${CVR}`;
const gap = (code: SaftGap['code'], element: string, subject: string, owner: SaftGap['owner']): SaftGap => ({
  code,
  element: `auditfile/${element}`,
  subject,
  owner,
});

/** AC-16.12: what the full seed leaves — nothing an S-U-A table could close. */
const FULL_SEED_GAPS: readonly SaftGap[] = [
  gap('CAT', 'company/articles/article', 'artID BUN', 'catalogue'),
  gap('CAT', 'company/articles/article', 'artID COFFEE', 'catalogue'),
  gap('PAYMENT_PREDEFINED', 'company/basics/basic/predefinedBasicID', 'paymentType 101', 'advisor'),
  gap('PAYMENT_PREDEFINED', 'company/basics/basic/predefinedBasicID', 'paymentType 201', 'advisor'),
  gap('SOFTWARE_COMPANY_NAME', 'header/softwareCompanyName', company, 'human'),
];

const compareGaps = (a: SaftGap, b: SaftGap): number =>
  a.code.localeCompare(b.code) || a.element.localeCompare(b.element) || a.subject.localeCompare(b.subject);
const plus = (...extra: SaftGap[]): SaftGap[] => [...FULL_SEED_GAPS, ...extra].sort(compareGaps);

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
const sqlLog: string[] = [];

/** S-U-5: asserts the journal's one TEST-ONLY employee was read from `employee`, and returns the rest. */
function withoutEmployees(master: SaftMasterData): Omit<SaftMasterData, 'employees'> {
  const { employees, ...rest } = master;
  expect([...(employees?.values() ?? [])].map((e) => [e.empID, e.firstName, e.surName])).toEqual([
    ['1002', 'Test', 'Medarbejder-1002'],
    ['9001', 'Test', 'Leder'], // the fixture manager (U-A4a): an `employee` row the DB read returns
  ]);
  return rest;
}

async function gapsWith(seed: DbMasterSeed): Promise<readonly SaftGap[]> {
  await clearDbMasterData(journal.db);
  await seedDbMasterData(journal.db, seed);
  const master = await productionMasterData(spy(journal.db, sqlLog), REQUEST, SOFTWARE);
  const r = await exportSaft(journal.db, REQUEST, master, PENDING_ADVISOR_MAPPING);
  if (r.kind !== 'gaps') throw new Error('expected gaps (no supplier name is given)');
  for (const g of r.gaps) console.log(`[S-U-A ${LEG}]   ${g.code} ${g.element} ${g.subject} (${g.owner})`);
  return r.gaps;
}

beforeAll(async () => {
  journal = await buildSignedJournal({ paymentPredefined: false });
}, 120_000);

beforeEach(async () => {
  await clearDbMasterData(journal.db);
});

afterAll(async () => {
  await closeAll();
});

describe(`AC-16.11 — no master-data rows: no defaults [${LEG}]`, () => {
  it('returns exactly { software }', async () => {
    const master = withoutEmployees(await productionMasterData(journal.db, REQUEST, SOFTWARE));
    expect(master).toEqual({ software: SOFTWARE });
    expect(Object.keys(master)).toEqual(['software']);
  });
});

describe(`AC-16.12 — full DB seed: only the gaps S-U-A cannot close remain [${LEG}]`, () => {
  it('gap list is exactly CAT ×2, PAYMENT_PREDEFINED ×2 (advisor), SOFTWARE_COMPANY_NAME ×1 (F-6 closed, S-U-5)', async () => {
    expect(await gapsWith(FULL_DB_SEED)).toEqual(FULL_SEED_GAPS);
  });

  it('maps every row as stored: optional children present only when non-NULL, archived rows excluded, deterministic order', async () => {
    await seedDbMasterData(journal.db, FULL_DB_SEED);
    const master = withoutEmployees(await productionMasterData(journal.db, REQUEST, SOFTWARE));
    const expected: Omit<SaftMasterData, 'employees'> = {
      software: SOFTWARE,
      fiscalYear: { fiscalYear: DB_FISCAL_YEAR.fiscalYear, startDate: DB_FISCAL_YEAR.startDate, endDate: DB_FISCAL_YEAR.endDate },
      periods: [
        {
          startDatePeriod: DB_PERIOD.startDate,
          startTimePeriod: DB_PERIOD.startTime,
          endDatePeriod: DB_PERIOD.endDate,
          endTimePeriod: DB_PERIOD.endTime,
          periodNumber: String(DB_PERIOD.periodNumber),
          periodDesc: DB_PERIOD.periodDesc!,
        },
      ],
      company: { taxRegistrationCountry: DB_COUNTRY, streetAddresses: [DB_COMPANY_ADDRESS] },
      locationAddresses: new Map([
        [ID.location, [DB_LOCATION_A_ADDRESS]],
        [LOCATION_B.id, [DB_LOCATION_B_ADDRESS]],
      ]),
      basicDesc: { lineType: DB_LINE_TYPES, paymentType: DB_PAYMENT_TYPES },
    };
    expect(master).toEqual(expected);
    // Location A's address has no building/region/details: the keys are ABSENT, never ''.
    const a = master.locationAddresses?.get(ID.location)?.[0];
    expect(a).toBeDefined();
    expect(Object.keys(a!).sort()).toEqual(['city', 'country', 'number', 'postalCode', 'streetname']);
    // Date and time arrive as plain strings in their XSD lexical form on both drivers.
    expect(master.periods?.[0]?.startTimePeriod).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(master.fiscalYear?.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('a period with neither number nor description omits both keys', async () => {
    const { periodNumber: _n, periodDesc: _d, ...bare } = DB_PERIOD;
    await seedDbMasterData(journal.db, { periods: [bare] });
    const master = await productionMasterData(journal.db, REQUEST, SOFTWARE);
    expect(master.periods).toEqual([
      { startDatePeriod: '2026-06-01', startTimePeriod: '00:00:00', endDatePeriod: '2026-06-30', endTimePeriod: '23:59:59' },
    ]);
  });

  it('boundary: a period ending on fromDate and one starting on toDate both overlap, so both are emitted', async () => {
    await seedDbMasterData(journal.db, {
      periods: [
        { periodNumber: 2, startDate: REQUEST.toDate, startTime: '00:00:00', endDate: '2026-07-31', endTime: '23:59:59' },
        { periodNumber: 1, startDate: '2026-05-01', startTime: '00:00:00', endDate: REQUEST.fromDate, endTime: '23:59:59' },
      ],
    });
    const master = await productionMasterData(journal.db, REQUEST, SOFTWARE);
    expect(master.periods?.map((p) => p.periodNumber)).toEqual(['1', '2']);
  });

  it('periods outside the window are not emitted; overlapping ones are, ordered by start', async () => {
    await seedDbMasterData(journal.db, {
      periods: [
        { periodNumber: 13, startDate: '2026-07-01', startTime: '00:00:00', endDate: '2026-07-31', endTime: '23:59:59' },
        { periodNumber: 12, startDate: '2026-06-15', startTime: '00:00:00', endDate: '2026-06-30', endTime: '23:59:59' },
        { periodNumber: 11, startDate: '2026-05-01', startTime: '00:00:00', endDate: '2026-06-14', endTime: '23:59:59' },
        { periodNumber: 10, startDate: '2026-04-01', startTime: '00:00:00', endDate: '2026-04-30', endTime: '23:59:59' },
      ],
    });
    const master = await productionMasterData(journal.db, REQUEST, SOFTWARE);
    expect(master.periods?.map((p) => p.periodNumber)).toEqual(['11', '12']);
  });
});

describe(`AC-16.12 — partial seeds: each missing fact is its own gap, and only that one [${LEG}]`, () => {
  it('country only (no company address) → F-4 streetAddress only', async () => {
    const { companyAddresses: _c, archivedCompanyAddresses: _a, ...seed } = FULL_DB_SEED;
    expect(await gapsWith(seed)).toEqual(plus(gap('F-4', 'company/streetAddress', company, 'saft-schema')));
  });

  it('addresses only (country NULL) → F-4 taxRegistrationCountry only', async () => {
    const { country: _c, ...seed } = FULL_DB_SEED;
    expect(await gapsWith(seed)).toEqual(plus(gap('F-4', 'company/taxRegistrationCountry', company, 'saft-schema')));
  });

  it('one location addressed → F-5 for the other only', async () => {
    const seed: DbMasterSeed = { ...FULL_DB_SEED, locationAddresses: new Map([[ID.location, [DB_LOCATION_A_ADDRESS]]]) };
    expect(await gapsWith(seed)).toEqual(
      plus(gap('F-5', 'company/location/streetAddress', `location ${LOCATION_B.id}`, 'saft-schema')),
    );
  });

  it('a window across two fiscal years → FISCAL_YEAR (never a computed year)', async () => {
    const seed: DbMasterSeed = {
      ...FULL_DB_SEED,
      fiscalYears: [
        { fiscalYear: '2025-2026', startDate: '2025-06-16', endDate: '2026-06-15' },
        { fiscalYear: '2026-2027', startDate: '2026-06-16', endDate: '2027-06-15' },
      ],
    };
    expect(await gapsWith(seed)).toEqual(plus(gap('FISCAL_YEAR', 'header/fiscalYear', company, 'saft-schema')));
  });

  it('boundary: a fiscal year exactly equal to the window is accepted', async () => {
    const seed: DbMasterSeed = {
      ...FULL_DB_SEED,
      fiscalYears: [{ fiscalYear: '2026', startDate: REQUEST.fromDate, endDate: REQUEST.toDate }],
    };
    expect(await gapsWith(seed)).toEqual(FULL_SEED_GAPS);
  });

  it('boundary: a fiscal year one day short at the start → FISCAL_YEAR', async () => {
    const seed: DbMasterSeed = {
      ...FULL_DB_SEED,
      fiscalYears: [{ fiscalYear: '2026', startDate: '2026-06-02', endDate: REQUEST.toDate }],
    };
    expect(await gapsWith(seed)).toEqual(plus(gap('FISCAL_YEAR', 'header/fiscalYear', company, 'saft-schema')));
  });

  it('boundary: a fiscal year one day short at the end → FISCAL_YEAR', async () => {
    const seed: DbMasterSeed = {
      ...FULL_DB_SEED,
      fiscalYears: [{ fiscalYear: '2026', startDate: REQUEST.fromDate, endDate: '2026-06-29' }],
    };
    expect(await gapsWith(seed)).toEqual(plus(gap('FISCAL_YEAR', 'header/fiscalYear', company, 'saft-schema')));
  });

  it('no fiscal year declared → the same FISCAL_YEAR gap (stated limitation, J-19)', async () => {
    const { fiscalYears: _f, ...seed } = FULL_DB_SEED;
    expect(await gapsWith(seed)).toEqual(plus(gap('FISCAL_YEAR', 'header/fiscalYear', company, 'saft-schema')));
  });

  it('two overlapping fiscal years that both contain the window → a plain Error naming company and window', async () => {
    await seedDbMasterData(journal.db, {
      ...FULL_DB_SEED,
      fiscalYears: [DB_FISCAL_YEAR, { fiscalYear: '2026', startDate: '2026-01-01', endDate: '2026-12-31' }],
    });
    const failure = productionMasterData(journal.db, REQUEST, SOFTWARE);
    await expect(failure).rejects.toThrow(Error);
    await expect(failure).rejects.toThrow(new RegExp(`${ID.company}.*2 fiscal years.*2026-06-01\\.\\.2026-06-30`));
    await expect(failure).rejects.not.toHaveProperty('rule');
  });

  it('a period hole over one sale → PERIODS for exactly the instants in the hole', async () => {
    // a1 is finalised at 2026-06-01T08:00:00Z = 10:00:00 Copenhagen (CEST); the hole is exactly that second.
    const seed: DbMasterSeed = {
      ...FULL_DB_SEED,
      periods: [
        { periodNumber: 1, startDate: '2026-06-01', startTime: '00:00:00', endDate: '2026-06-01', endTime: '09:59:59' },
        { periodNumber: 2, startDate: '2026-06-01', startTime: '10:00:01', endDate: '2026-06-30', endTime: '23:59:59' },
      ],
    };
    // a1's transaction and its sale.finalised event share that instant; nothing else is uncovered.
    expect(await gapsWith(seed)).toEqual(
      plus(
        gap('PERIODS', 'company/periods/period', `event ${eventId('a1')}`, 'saft-schema'),
        gap('PERIODS', 'company/periods/period', 'transaction nr 1', 'saft-schema'),
      ),
    );
  });

  it('an archived-only company address → F-4 streetAddress (archived rows never reach the file)', async () => {
    const { companyAddresses: _c, ...seed } = FULL_DB_SEED;
    expect(seed.archivedCompanyAddresses?.length).toBe(1);
    expect(await gapsWith(seed)).toEqual(plus(gap('F-4', 'company/streetAddress', company, 'saft-schema')));
  });

  it('no saft_basic rows → BASIC_DESC only for 05/12 pointers outside the D-413 mapping vocabulary', async () => {
    // D-413 (phase 4): `lineType article` is described by the S-5 mapping's built-in vocabulary even
    // with zero saft_basic rows, so it no longer gaps. The TEST-ONLY fixture pointers `101`/`201`
    // are outside the till's vocabulary (CASH/CARD_MANUAL/CASH_ROUNDING) and still do.
    const { lineTypes: _l, paymentTypes: _p, ...seed } = FULL_DB_SEED;
    expect(await gapsWith(seed)).toEqual(
      plus(
        gap('BASIC_DESC', 'company/basics/basic/basicDesc', 'paymentType 101', 'saft-schema'),
        gap('BASIC_DESC', 'company/basics/basic/basicDesc', 'paymentType 201', 'saft-schema'),
      ),
    );
  });

  it("another company's rows never leak into this company's master data", async () => {
    const other = '018f7b00-0006-7000-8000-0000000000c1';
    const owner = ownerFor(journal.db);
    await owner.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [other, '87650000', 'TEST-ONLY DB-Anden ApS']);
    await seedDbMasterData(journal.db, { ...FULL_DB_SEED, locationAddresses: new Map() }, other);
    expect(withoutEmployees(await productionMasterData(journal.db, REQUEST, SOFTWARE))).toEqual({ software: SOFTWARE });
    await clearDbMasterData(journal.db);
    await owner.query('DELETE FROM company WHERE id = $1', [other]);
  });
});

describe(`AC-16.14 — hygiene [${LEG}]`, () => {
  // J-32 (A-U-1, D-309): `name` only in a statement naming a catalogue table (listArticles).
  // SA-3 (S-U-5): "employee never" is replaced by AC-16.42 — the employee table only through the one
  // four-column statement.
  it('productionMasterData SQL names employee only in the four-column reader; a name column only in catalogue SQL (D-196, J-32, AC-16.42)', async () => {
    await seedDbMasterData(journal.db, FULL_DB_SEED);
    await productionMasterData(spy(journal.db, sqlLog), REQUEST, SOFTWARE);
    expect(sqlLog.length).toBeGreaterThanOrEqual(6);
    for (const sql of sqlLog) {
      if (/\bemployee\b/i.test(sql)) expect(sql).toBe(EMPLOYEE_MASTER_SQL);
      if (/\bname\b/i.test(sql)) expect(sql).toMatch(/\bcatalogue_[a-z_]+\b/);
    }
  });
});
