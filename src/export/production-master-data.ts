/**
 * `productionMasterData` — PLAN §4.4, build unit U-2d.
 *
 * Supplies only what today's schema can, and today's schema can supply **none** of the
 * `SaftMasterData` fields: there is no fiscal-year or period table, no company or location address,
 * no employee first/last name or entry timestamp, no article table, and no `basicDesc` for line or
 * payment types (F-4, F-5, F-6, CAT, FISCAL_YEAR, PERIODS, BASIC_DESC; each a queued schema unit
 * behind lane `catalogue`, D-197). Every one of them is therefore ABSENT, and `assembleSaft` reports
 * each as a named gap. There are **no defaults** here (D-192): a value invented here would reach
 * Skattestyrelsen as a fact.
 *
 * - `software` is passed through exactly as the caller gave it. `softwareCompanyName` is the human's
 *   fact (D-195): when the caller has none it stays absent, and becomes gap `SOFTWARE_COMPANY_NAME`.
 * - **`employee.name` is never read** (PII, `0001_event_core.sql:71`; D-196, D-201), and nothing here
 *   derives a `firstName`/`surName`. `employees` stays absent, so F-6 is reported.
 * - The one query confirms that the company exists, so a mistyped id fails here by name rather than
 *   yielding master data for nobody. It is SELECT-only, through `appendOnly`.
 *
 * When a schema unit lands one of these fields (S-U-1…S-U-6), this function gains a SELECT for it,
 * and that gap leaves `tests/export/production-gaps.test.ts` in the same diff.
 */
import type { Db } from '../db/port';
import { appendOnly } from '../journal/append-only';
import type { SaftMasterData, SaftSoftwareIdentity } from './types';

// src/export/production-master-data.ts — what today's schema can supply; everything else absent
export async function productionMasterData(db: Db, companyId: string, software: SaftSoftwareIdentity): Promise<SaftMasterData> {
  const rows = await appendOnly(db).query<{ id: string }>('SELECT id FROM company WHERE id = $1', [companyId]);
  if (rows.length === 0) throw new Error(`productionMasterData: no company ${companyId}`);
  return { software };
}
