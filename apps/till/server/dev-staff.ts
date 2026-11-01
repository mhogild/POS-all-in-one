/**
 * The till's dev staff — build unit U-A7b (PLAN-AUTH-UNITS §4.2 "Boot", D-578 pattern, D-867). DEV ONLY.
 *
 * Seeds ONE manager and TWO staff into this boot's own in-memory database, all synthetic ("Dev" surname, `DEV-*` empIds).
 * The manager's PIN is set through U-A5a's `bootstrapManagerPin` (the host-only core: whoever runs this process is the root
 * of trust, AUTH-DESIGN §6.3) on a row made by `createManagerOnHost` (D-796: `createEmployee` refuses `manager`). The staff
 * PINs are enrolled with `hashNewPin` (the PIN policy applies) plus a direct `employee_credential` INSERT: DEV SEEDING ONLY,
 * inside `apps/till/server`, never importable from `src/`. U-A5b's real flow (a manager sets a staff PIN) replaces it.
 *
 * WHERE THE PINS COME FROM: the caller's `obtainPin`. `main.ts` types them at the terminal with no echo; `e2e-main.ts` passes
 * fixed synthetic test PINs and refuses unless `NODE_ENV=test`. This module reads NO PIN from the environment, the command
 * line, a file or a default, and never prints or logs one.
 *
 * REFUSES unless `NODE_ENV` is exactly `development` or `test` (SA-5 (7)) — stricter than `dev-key.ts`, which also takes
 * "unset". It re-reads the variable itself, so no caller can talk it past the check. No production entry may import this file
 * (D-437 (10) pattern; `tests/till/server/scan.test.ts` pins the importer list).
 *
 * `tests/staff/n1-guard.test.ts` lists this file in `ALLOWED_IN_FILE` for exactly `bootstrapManagerPin` and `createManagerOnHost`.
 * It exports neither, and exposes no row, hash or PIN: only the ids of the employees it made.
 */
import type { Db } from '../../../src/db/port';
import {
  createEmployee, encodePinCredential, hashNewPin,
  type EmployeeRole, type PepperPort, type PinPolicyRefusal,
} from '../../../src/staff';
import { bootstrapManagerPin } from '../../../src/staff/bootstrap';
import { createManagerOnHost } from '../../../src/staff/host-create';

import { displayNameOf } from './auth';

export type DevStaffKey = 'manager' | 'staff-1' | 'staff-2';
export interface DevStaffSpec { readonly key: DevStaffKey; readonly empId: string; readonly firstName: string; readonly surName: string; readonly role: EmployeeRole }
export interface DevStaffRow { readonly key: DevStaffKey; readonly employeeId: string; readonly empId: string; readonly role: EmployeeRole; readonly displayName: string }

/** Synthetic people. The tile shows first name + surname initial ("Leder D."). */
export const DEV_STAFF: readonly DevStaffSpec[] = Object.freeze([
  { key: 'manager', empId: 'DEV-MGR', firstName: 'Leder', surName: 'Dev', role: 'manager' },
  { key: 'staff-1', empId: 'DEV-S1', firstName: 'Anna', surName: 'Dev', role: 'staff' },
  { key: 'staff-2', empId: 'DEV-S2', firstName: 'Bo', surName: 'Dev', role: 'staff' },
]);

/** Hands over a PIN and its confirmation for one dev person; called again, with the refusal, until the policy accepts it. */
export type ObtainPin = (who: DevStaffKey, previousRefusal?: PinPolicyRefusal) => Promise<{ readonly pin: string; readonly confirmation: string }>;

const MAX_PIN_ATTEMPTS = 10;

/** `development` or `test`, exactly (SA-5 (7)): unset, `production`, `Production`, a typo are all refused. */
export function isSeedableEnvironment(nodeEnv: string | undefined): boolean {
  return nodeEnv === 'development' || nodeEnv === 'test';
}

export async function seedDevStaff(
  db: Db,
  input: { readonly companyId: string; readonly pepper: PepperPort; readonly obtainPin: ObtainPin },
): Promise<readonly DevStaffRow[]> {
  const nodeEnv = process.env['NODE_ENV'];
  if (!isSeedableEnvironment(nodeEnv)) {
    throw new Error(`dev-staff seeds only when NODE_ENV is "development" or "test"; got ${JSON.stringify(nodeEnv)}`);
  }
  const { companyId, pepper, obtainPin } = input;
  const rows: DevStaffRow[] = [];
  for (const spec of DEV_STAFF) {
    let refusal: PinPolicyRefusal | undefined;
    let employeeId: string | undefined;
    if (spec.role === 'manager') {
      const manager = await createManagerOnHost(db, { companyId, empId: spec.empId, firstName: spec.firstName, surName: spec.surName });
      employeeId = manager.id;
      for (let attempt = 1; ; attempt += 1) {
        if (attempt > MAX_PIN_ATTEMPTS) throw new Error('till dev boot: no acceptable manager PIN was given');
        const { pin, confirmation } = await obtainPin(spec.key, refusal);
        const set = await bootstrapManagerPin(db, { companyId, employeeId, pin, confirmation, pepper });
        if (set.ok) break;
        refusal = set.refusal;
      }
    } else {
      const staff = await createEmployee(db, { companyId, empId: spec.empId, firstName: spec.firstName, surName: spec.surName, role: 'staff' });
      employeeId = staff.id;
      for (let attempt = 1; ; attempt += 1) {
        if (attempt > MAX_PIN_ATTEMPTS) throw new Error(`till dev boot: no acceptable PIN was given for ${spec.empId}`);
        const { pin, confirmation } = await obtainPin(spec.key, refusal);
        const made = await hashNewPin({ pin, confirmation, role: 'staff', companyId, employeeId }, pepper);
        if (made.ok) {
          await db.query(
            `INSERT INTO employee_credential (employee_id, company_id, pin_credential, set_at, must_set)
             VALUES ($1, $2, $3, now(), false)`,
            [employeeId, companyId, encodePinCredential(made.credential)],
          );
          break;
        }
        refusal = made.refusal;
      }
    }
    rows.push({ key: spec.key, employeeId, empId: spec.empId, role: spec.role, displayName: displayNameOf(spec) });
  }
  return rows;
}
