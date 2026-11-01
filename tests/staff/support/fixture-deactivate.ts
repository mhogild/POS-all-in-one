/**
 * TEST SUPPORT ONLY (U-A5b). Deactivation as a FIXTURE: the S-U1b tests need "a deactivated employee" and no longer
 * have an ungated setter to get one (the real one needs a `staff.manage` grant and ends sessions — see
 * `manage.test.ts`). The statement is the one S-U1b's setter used, so `pos_app`'s column grant is still exercised.
 */
import type { Db } from '../../../src/db/port';
import { StaffError, getEmployee, type Employee } from '../../../src/staff';

export async function fixtureDeactivate(db: Db, companyId: string, id: string): Promise<Employee> {
  await db.query('UPDATE employee SET deactivated_at = now() WHERE id = $1 AND company_id = $2 AND deactivated_at IS NULL', [id, companyId]);
  const current = await getEmployee(db, companyId, id);
  if (current === null) throw new StaffError('employee-not-found', 'id', 'no such employee in this company');
  return current;
}
