/**
 * Host-only manager creation — the "creates a manager" half of AUTH-DESIGN §6.3 (U-A5b, D-530, D-526).
 *
 * `createEmployee` refuses `role: 'manager'` (a manager is authority, and nothing grant-free may mint one). The host
 * CLI's `--create-manager` is the one exception, because whoever has OS access to the server is the root of trust
 * (§6.3). This module is NOT in the barrel, and its only importers are `src/staff/cli.ts` and, since U-A6 (D-796), the
 * catalogue admin's host-side boot `apps/catalogue-admin/boot.ts` (`tests/staff/n1-guard.test.ts` pins that list for
 * `src/`, `apps/` and `tools/`). It creates the row only; the PIN is `bootstrap.ts`'s.
 */
import type { Db } from '../db/port';
import { insertEmployee, type CreateEmployeeInput, type Employee } from './employees';

export async function createManagerOnHost(db: Db, input: Omit<CreateEmployeeInput, 'role'>): Promise<Employee> {
  return insertEmployee(db, { ...input, role: 'manager' });
}
