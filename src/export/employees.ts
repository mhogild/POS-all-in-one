/**
 * Employee master data for the SAF-T export — lane saft S-U-5 (PLAN §6.5, J-71…J-77; amendments SA-1…SA-7).
 *
 * Internal reader, not public contract surface. One narrow, company-scoped SELECT of exactly the four
 * columns SAF-T `employee` needs: `emp_id`, `first_name`, `sur_name`, `created_at` (`0009`, D-450).
 *
 * - **Never selects `role`, `deactivated_at` or `name`** (AC-16.42). `role` is an authority label whose
 *   SAF-T reading is not designed (J-74, S-1), so no `employeeRole` is ever built. `name` (`0001`) is
 *   deprecated and never written (D-454). `tests/export/production-employees.test.ts` asserts the SQL text.
 * - **Deactivated employees are included** (J-75): the file must resolve every referenced `empID`, and
 *   retention applies. Names have no history, so an old window shows the CURRENT name (advisor S5-26).
 * - The map holds every employee of the company; the assembler still emits only the referenced ones
 *   (D-196, J-72) — an unreferenced name never reaches the XML.
 * - Names are copied VERBATIM: no trim, no split, no fallback (J-74). `0009`'s NOT NULL and
 *   `char_length` CHECKs equal the XSD String50/String100 facets; the serializer's `LENGTH_EXCEEDED`
 *   (code points) stays the backstop.
 * - `dateOfEntry`/`timeOfEntry` are `copenhagenRendering(created_at)` (J-73), never a UTC slice.
 *
 * SA-2: this reads the table directly, not through staff's in-process reader (S-U1b, now on `main`), so the
 * column set stays the four-column minimisation of AC-16.42. A future switch to staff's `listEmployees` MUST pass
 * `includeDeactivated: true` (J-75), and AC-16.42 must be revisited then, because that reader returns
 * `role` and `deactivated_at`.
 */
import { copenhagenRendering } from '../core/finalise';
import type { Db } from '../db/port';
import type { SaftEmployeeDetail } from './types';

/** The one statement this reader issues. Exported for AC-16.42's SQL-text assertion only. */
export const EMPLOYEE_MASTER_SQL =
  'SELECT emp_id, first_name, sur_name, created_at FROM employee WHERE company_id = $1 ORDER BY emp_id';

interface EmployeeRow {
  readonly emp_id: string;
  readonly first_name: string;
  readonly sur_name: string;
  readonly created_at: Date;
}

/** Every employee of `companyId`, keyed by `empID`. `read` is the caller's SELECT-only handle. */
export async function readSaftEmployees(read: Db, companyId: string): Promise<Map<string, SaftEmployeeDetail>> {
  const rows = await read.query<EmployeeRow>(EMPLOYEE_MASTER_SQL, [companyId]);
  const employees = new Map<string, SaftEmployeeDetail>();
  for (const r of rows) {
    // `UNIQUE (company_id, emp_id)` (0001) makes this unreachable; fail closed rather than overwrite.
    if (employees.has(r.emp_id)) throw new Error(`productionMasterData: employee ${r.emp_id} returned twice`);
    const { transDate, transTime } = copenhagenRendering(r.created_at);
    employees.set(r.emp_id, {
      empID: r.emp_id,
      dateOfEntry: transDate,
      timeOfEntry: transTime,
      firstName: r.first_name,
      surName: r.sur_name,
    });
  }
  return employees;
}
