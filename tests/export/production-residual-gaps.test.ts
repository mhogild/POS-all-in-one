/**
 * Lane saft2 unit 2 (F-4/F-5, D-1282) — the PRODUCTION residual gap set with the till's REAL
 * vocabulary: what still gaps when the journal's pointers are the ones the till actually writes
 * (`CASH` / `CARD_MANUAL`, D-413) and the lines carry real catalogue `artID`s (A-U-1)?
 *
 * Data: `buildSignedJournal({ paymentPredefined: false, realTenders: true, catalogue })` — production
 * writes NULL `saft_predefined_basic_id` on payments (O-20), and the real payment pointers — plus
 * catalogue articles created through the public services, so the lines' `artId`s resolve via
 * `listArticles`. Master data is `productionMasterData` (the DB) exactly as composed in production,
 * and the software identity carries NO company name (the human's fact, D-195).
 *
 * Two runs over one journal:
 *   A. no `0006` master-data rows at all → F-4 ×2, F-5 ×2, FISCAL_YEAR, PERIODS,
 *      PAYMENT_PREDEFINED ×2 (CASH, CARD_MANUAL — advisor-owned, J-24/D-304), SOFTWARE_COMPANY_NAME.
 *      Crucially NO `BASIC_DESC` (the D-413 vocabulary describes the real pointers even with an empty
 *      `saft_basic`) and NO `CAT` (real catalogue ids resolve) — those two gap codes are TEST-ONLY
 *      artefacts of the '101'/'201' + 'BUN'/'COFFEE' stand-ins in production-gaps.test.ts.
 *   B. addresses + country seeded (partial `0006` seed, owner handle) → F-4 and F-5 leave the list;
 *      the residual is exactly {FISCAL_YEAR, PERIODS, PAYMENT_PREDEFINED ×2, SOFTWARE_COMPANY_NAME}
 *      — every remaining gap is owned by the human, the advisor, or unseeded operator master data.
 *      The writer never fabricates an address or country (D-192/D-303).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createCategory, createProduct } from '../../src/catalogue';
import type { MinorUnits } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { productionMasterData } from '../../src/export/production-master-data';
import type { SaftExportResult, SaftGap, SaftSoftwareIdentity } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { closeAll, CVR, ID, LEG } from '../core/finalise-fixture';
import {
  DB_COMPANY_ADDRESS,
  DB_COUNTRY,
  DB_LOCATION_A_ADDRESS,
  DB_LOCATION_B_ADDRESS,
  seedDbMasterData,
  type DbAddressSeed,
} from './fixtures/TEST-ONLY-db-master-data';
import {
  buildSignedJournal,
  LOCATION_B,
  REQUEST,
  type JournalArtIds,
  type SignedJournal,
} from './fixtures/TEST-ONLY-signed-journal';

/** The caller's software identity WITHOUT a company name: the supplier's legal name is the human's (D-195). */
const SOFTWARE: SaftSoftwareIdentity = { softwareDesc: 'POS-all-in-one', softwareVersion: '0.0.0' };

/** Real catalogue articles through the public services, so the lines' `artId`s resolve (A-U-1). */
async function seedCatalogue(db: DbDriver): Promise<JournalArtIds> {
  const category = await createCategory(db, ID.company, { name: 'TEST-ONLY Varme drikke' });
  const coffee = await createProduct(db, ID.company, {
    categoryId: category.id,
    name: 'TEST-ONLY Kaffe',
    priceInclMinor: 12_500n as MinorUnits,
  });
  const bun = await createProduct(db, ID.company, {
    categoryId: category.id,
    name: 'TEST-ONLY Kanelsnegl',
    priceInclMinor: 7_500n as MinorUnits,
  });
  return { coffee: coffee.artId, bun: bun.artId };
}

const company = `company ${CVR}`;

const ADDRESS_SEED = {
  country: DB_COUNTRY,
  companyAddresses: [DB_COMPANY_ADDRESS] satisfies readonly DbAddressSeed[],
  locationAddresses: new Map<string, readonly DbAddressSeed[]>([
    [ID.location, [DB_LOCATION_A_ADDRESS]],
    [LOCATION_B.id, [DB_LOCATION_B_ADDRESS]],
  ]),
};

let journal: SignedJournal;
let runA: SaftExportResult;
let runB: SaftExportResult;

beforeAll(async () => {
  journal = await buildSignedJournal({ paymentPredefined: false, realTenders: true, catalogue: seedCatalogue });
  const masterA = await productionMasterData(journal.db, REQUEST, SOFTWARE);
  runA = await exportSaft(journal.db, REQUEST, masterA, PENDING_ADVISOR_MAPPING);
  await seedDbMasterData(journal.db, ADDRESS_SEED);
  const masterB = await productionMasterData(journal.db, REQUEST, SOFTWARE);
  runB = await exportSaft(journal.db, REQUEST, masterB, PENDING_ADVISOR_MAPPING);
}, 120_000);

afterAll(async () => {
  await closeAll();
});

function expectGaps(result: SaftExportResult): readonly SaftGap[] {
  if (result.kind !== 'gaps') throw new Error('expected named gaps, got XML');
  return result.gaps;
}

describe(`lane saft2 unit 2 — production residual gaps with the real till vocabulary [${LEG}]`, () => {
  it('run A (no master-data rows): exactly the address/fiscal/period/advisor/human gaps — no BASIC_DESC, no CAT', () => {
    expect(expectGaps(runA)).toEqual([
      { code: 'F-4', element: 'auditfile/company/streetAddress', subject: company, owner: 'saft-schema' },
      { code: 'F-4', element: 'auditfile/company/taxRegistrationCountry', subject: company, owner: 'saft-schema' },
      { code: 'F-5', element: 'auditfile/company/location/streetAddress', subject: `location ${ID.location}`, owner: 'saft-schema' },
      { code: 'F-5', element: 'auditfile/company/location/streetAddress', subject: `location ${LOCATION_B.id}`, owner: 'saft-schema' },
      { code: 'FISCAL_YEAR', element: 'auditfile/header/fiscalYear', subject: company, owner: 'saft-schema' },
      { code: 'PAYMENT_PREDEFINED', element: 'auditfile/company/basics/basic/predefinedBasicID', subject: 'paymentType CARD_MANUAL', owner: 'advisor' },
      { code: 'PAYMENT_PREDEFINED', element: 'auditfile/company/basics/basic/predefinedBasicID', subject: 'paymentType CASH', owner: 'advisor' },
      { code: 'PERIODS', element: 'auditfile/company/periods/period', subject: company, owner: 'saft-schema' },
      { code: 'SOFTWARE_COMPANY_NAME', element: 'auditfile/header/softwareCompanyName', subject: company, owner: 'human' },
    ]);
  });

  it('the real payment pointers resolve their basics rows via the D-413 vocabulary — BASIC_DESC never fires', () => {
    const codes = expectGaps(runA).map((g) => g.code);
    expect(codes).not.toContain('BASIC_DESC');
    expect(codes).not.toContain('CAT');
  });

  it('run B (addresses + country seeded): F-4/F-5 leave the list; residual is exactly fiscal/period/advisor/human', () => {
    expect(expectGaps(runB)).toEqual([
      { code: 'FISCAL_YEAR', element: 'auditfile/header/fiscalYear', subject: company, owner: 'saft-schema' },
      { code: 'PAYMENT_PREDEFINED', element: 'auditfile/company/basics/basic/predefinedBasicID', subject: 'paymentType CARD_MANUAL', owner: 'advisor' },
      { code: 'PAYMENT_PREDEFINED', element: 'auditfile/company/basics/basic/predefinedBasicID', subject: 'paymentType CASH', owner: 'advisor' },
      { code: 'PERIODS', element: 'auditfile/company/periods/period', subject: company, owner: 'saft-schema' },
      { code: 'SOFTWARE_COMPANY_NAME', element: 'auditfile/header/softwareCompanyName', subject: company, owner: 'human' },
    ]);
  });

  it('both runs return kind gaps and never XML — missing facts are reported, never fabricated (D-192)', () => {
    expect(runA.kind).toBe('gaps');
    expect(runB.kind).toBe('gaps');
    expect(runA).not.toHaveProperty('xml');
    expect(runB).not.toHaveProperty('xml');
  });
});
