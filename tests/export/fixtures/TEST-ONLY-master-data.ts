/**
 * ████  TEST-ONLY  ████  TEST-ONLY  ████  TEST-ONLY  ████
 *
 * TEST-ONLY SAF-T master data (D-192, PLAN §4.2, AC-16.3). NEVER import this from `src/`.
 *
 * Every value here is an obviously fake placeholder. It exists so tests can prove that the
 * writer's output is XSD-valid while today's schema still lacks addresses, fiscal year, periods,
 * employee names, articles and `basicDesc` (F-4, F-5, F-6, CAT, …). In production these fields are
 * ABSENT and the writer reports each one as a named gap; nothing here is a default.
 *
 * - No real person, company, CVR or address appears in this file.
 * - `softwareCompanyName` is a test placeholder. The real supplier's legal name is the human's
 *   fact and production has NO default for it (D-195).
 * - No year-one date sentinel; every date is a plausible real one (v2.0 O-1, D-198).
 * - It supplies ONLY the `SaftMasterData` fields of PLAN §4.2; `tests/export/contract.test.ts`
 *   checks the key set, and U-2d's provenance diff checks the emitted element paths.
 *
 * Keys follow `tests/core/finalise-fixture.ts` (location id, empID `1002`, artID `COFFEE`,
 * lineType `article`, paymentType `101`) and the minted vatCode `VAT2500` (D-199). For other data,
 * build your own with `buildTestOnlyMasterData`.
 */
import type {
  SaftAddress,
  SaftArticle,
  SaftEmployeeDetail,
  SaftMasterData,
} from '../../../src/export/types';
import { ID } from '../../core/finalise-fixture';

/** An obviously fake address. `9999` is not a Danish postcode in use for a street address. */
function testOnlyAddress(label: string): SaftAddress {
  return {
    streetname: `TEST-ONLY Fiktivvej (${label})`,
    number: '0',
    city: 'TEST-ONLY By',
    postalCode: '9999',
    country: 'DK',
  };
}

export interface TestOnlyMasterDataKeys {
  readonly locationIds: readonly string[];
  readonly empIds: readonly string[];
  readonly artIds: readonly string[];
  readonly lineTypes: readonly string[];
  readonly paymentTypes: readonly string[];
  readonly vatCodes: readonly string[];
}

/** TEST-ONLY: builds fake master data covering exactly the given keys. */
export function buildTestOnlyMasterData(keys: TestOnlyMasterDataKeys): SaftMasterData {
  return {
    software: {
      softwareDesc: 'TEST-ONLY POS software description',
      softwareVersion: '0.0.0-test-only',
      softwareCompanyName: 'TEST-ONLY Fixture ApS',
    },
    fiscalYear: { fiscalYear: '2026', startDate: '2026-01-01', endDate: '2026-12-31' },
    periods: [
      {
        periodNumber: '1',
        periodDesc: 'TEST-ONLY period 2026',
        startDatePeriod: '2026-01-01',
        startTimePeriod: '00:00:00',
        endDatePeriod: '2026-12-31',
        endTimePeriod: '23:59:59',
      },
    ],
    company: {
      taxRegistrationCountry: 'DK',
      streetAddresses: [testOnlyAddress('company')],
    },
    locationAddresses: new Map(keys.locationIds.map((id) => [id, [testOnlyAddress(`location ${id}`)]])),
    employees: new Map(
      keys.empIds.map((empID): [string, SaftEmployeeDetail] => [
        empID,
        {
          empID,
          firstName: 'TEST-ONLY',
          surName: `Fixture Employee ${empID} TEST-ONLY`,
          dateOfEntry: '2026-01-01',
          timeOfEntry: '08:00:00',
        },
      ]),
    ),
    articles: new Map(
      keys.artIds.map((artID): [string, SaftArticle] => [
        artID,
        { artID, dateOfEntry: '2026-01-01', artDesc: `TEST-ONLY article ${artID}` },
      ]),
    ),
    basicDesc: {
      lineType: new Map(keys.lineTypes.map((t) => [t, `TEST-ONLY line type ${t}`])),
      paymentType: new Map(keys.paymentTypes.map((t) => [t, `TEST-ONLY payment type ${t}`])),
    },
    vatDesc: new Map(keys.vatCodes.map((c) => [c, `TEST-ONLY VAT ${c}`])),
  };
}

/** TEST-ONLY master data for the data `tests/core/finalise-fixture.ts` produces. */
export const TEST_ONLY_MASTER_DATA: SaftMasterData = buildTestOnlyMasterData({
  locationIds: [ID.location],
  empIds: ['1002'],
  artIds: ['COFFEE'],
  lineTypes: ['article'],
  paymentTypes: ['101'],
  vatCodes: ['VAT2500'],
});
