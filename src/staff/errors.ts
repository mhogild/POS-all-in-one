/**
 * The staff API's one error type — item 5, build unit S-U1b. FROZEN (`.planning/staff-authority/PLAN.md`
 * §3.1).
 *
 * `field` names the input that was refused (`companyId`, `id`, `empId`, `firstName`, `surName`, `role`,
 * `patch`). `detail` is for the developer and goes into `Error.message`; it never carries SQL, a stack
 * trace or another company's data. A foreign employee id is `employee-not-found`, exactly as an unknown
 * one is (AC-8), so the error cannot be used to probe another tenant.
 */

export type StaffErrorCode =
  | 'invalid-uuid' | 'company-not-found' | 'employee-not-found' | 'employee-deactivated'
  | 'emp-id-invalid' | 'emp-id-taken' | 'name-invalid' | 'role-invalid' | 'empty-patch'
  // U-A5b (D-517, additive; UNNUMBERED, PENDING R-2): a role change needs a `staff.manage` grant (manage.ts).
  | 'authority-required';

export class StaffError extends Error {
  constructor(
    readonly code: StaffErrorCode,
    readonly field: string,
    detail: string,
  ) {
    super(`${code} (${field}): ${detail}`);
    this.name = 'StaffError';
  }
}
