/**
 * Employees — item 5, build unit S-U1b. Signatures FROZEN (`.planning/staff-authority/PLAN.md` §3.1);
 * SPEC AC-5…AC-8; decisions D-450…D-456, D-463, D-478.
 *
 *  * TENANT-KEYED (AC-8, C5). Every function takes `companyId` and every statement filters on it. Another
 *    company's employee is indistinguishable from an unknown one: `null` from `getEmployee`,
 *    `employee-not-found` from the setters.
 *  * IMMUTABLE: `id`, `companyId`, `empId`, `createdAt`. No statement here writes them after the INSERT,
 *    and `created_at` is never supplied (it is the DB's `now()`, the SAF-T entry instant, D-450). The
 *    only UPDATEs name the four columns `pos_app` holds UPDATE on (D-455): `first_name`, `sur_name`,
 *    `role`, `deactivated_at`. The deprecated `name` column (D-454) is never read or written.
 *  * ONE-WAY DEACTIVATION, NO DELETE (D-453). There is no DELETE statement in `src/staff` and no
 *    reactivation.
 *  * `empId` FIELD-SAFETY has one source of truth, the DB CHECKs (`employee_emp_id_check` for 1..36,
 *    `employee_emp_id_field_safe_chk` for edge whitespace and `;`/CR/LF). Both drivers surface the
 *    constraint name, so a violation is mapped by name, not re-implemented here. `empId` is stored
 *    exactly as given: it is signed into every sale, so it is never normalised.
 *  * NAMES are NFC-normalised and trimmed, then refused if empty, longer than SAF-T's String50 /
 *    String100 (counted in code points, as Postgres `char_length` counts), or if they hold a C0/C1
 *    control character, a lone surrogate or a Cf format character. The DB CHECKs on length stay as
 *    the backstop, and a violation of one is mapped to `name-invalid`.
 *  * NO PII THROUGH ERRORS (D-495). A DB failure never escapes with the driver's error attached: its
 *    `detail` ("Failing row contains …"), `where` and message can hold a name. Known constraints map to
 *    a `StaffError`; anything else becomes a fresh `Error` carrying only SQLSTATE and constraint name.
 *  * Every statement is single-row, so there is no explicit transaction (PLAN §3.1).
 *
 * In-process only: no route, HTTP, IPC, CLI or UI reaches this file (AC-9).
 */
import { randomUUID } from 'node:crypto';

import type { Db } from '../db/port';
import { StaffError } from './errors';

export type EmployeeRole = 'staff' | 'manager'; // 'manager' is a label only until step 3 (D-452)

export interface Employee {
  readonly id: string; // uuid, minted by createEmployee (randomUUID)
  readonly companyId: string;
  readonly empId: string; // SAF-T empID, signed into every sale; immutable
  readonly firstName: string;
  readonly surName: string;
  readonly role: EmployeeRole;
  readonly createdAt: Date; // the SAF-T dateOfEntry/timeOfEntry instant (DB now())
  readonly deactivatedAt: Date | null;
}

export interface CreateEmployeeInput {
  readonly companyId: string;
  readonly empId: string;
  readonly firstName: string;
  readonly surName: string;
  readonly role?: EmployeeRole; // default 'staff'
}

export interface UpdateEmployeeInput {
  readonly firstName?: string;
  readonly surName?: string;
  readonly role?: EmployeeRole;
}

/** SAF-T `firstName` is String50, `surName` String100 (`src/export/xml.ts`); the 0009 CHECKs agree. */
export const FIRST_NAME_MAX = 50;
export const SUR_NAME_MAX = 100;

const ROLES: readonly EmployeeRole[] = ['staff', 'manager'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * C0 (U+0000–U+001F), DEL and C1 (U+007F–U+009F); lone surrogates (never valid UTF-8); and invisible
 * format characters, Unicode category Cf (bidi overrides such as U+202E, zero-width U+200B/U+200D, the
 * BOM, soft hyphen), which can make a printed name on a receipt or in a SAF-T file read as another (D-495).
 */
const FORBIDDEN_IN_NAME = /[\p{Cc}\p{Cs}\p{Cf}]/u;
/** The only keys an `UpdateEmployeeInput` may carry; any other key refuses the whole patch (D-495). */
const PATCH_KEYS: ReadonlySet<string> = new Set(['firstName', 'surName', 'role']);

const COLUMNS = 'id, company_id, emp_id, first_name, sur_name, role, created_at, deactivated_at';

interface EmployeeDbRow {
  id: string;
  company_id: string;
  emp_id: string;
  first_name: string;
  sur_name: string;
  role: EmployeeRole;
  created_at: Date;
  deactivated_at: Date | null;
}

function toEmployee(row: EmployeeDbRow): Employee {
  return {
    id: row.id,
    companyId: row.company_id,
    empId: row.emp_id,
    firstName: row.first_name,
    surName: row.sur_name,
    role: row.role,
    createdAt: row.created_at,
    deactivatedAt: row.deactivated_at,
  };
}

/**
 * Registers an employee for `input.companyId` and returns the stored record (AC-5). `empId` is the
 * owner's staff number: unique per company, deactivated rows included, and never reused (D-456).
 */
export async function createEmployee(db: Db, input: CreateEmployeeInput): Promise<Employee> {
  assertUuid(input.companyId, 'companyId');
  const empId = input.empId;
  if (typeof empId !== 'string' || empId.includes('\u0000')) {
    throw new StaffError('emp-id-invalid', 'empId', 'must be a string without NUL');
  }
  const firstName = normaliseName(input.firstName, FIRST_NAME_MAX, 'firstName');
  const surName = normaliseName(input.surName, SUR_NAME_MAX, 'surName');
  const role = input.role === undefined ? 'staff' : assertRole(input.role);
  const rows = await guarded(() =>
    db.query<EmployeeDbRow>(
      `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${COLUMNS}`,
      [randomUUID(), input.companyId, empId, firstName, surName, role],
    ),
  );
  return toEmployee(single(rows));
}

/**
 * Changes `firstName`, `surName` and/or `role` of an ACTIVE employee (AC-6) and returns the new record.
 * There is no parameter for `empId`, `companyId` or `createdAt`: they are immutable. A deactivated
 * employee is refused (`employee-deactivated`); a foreign or unknown one is `employee-not-found`.
 *
 * UNGATED UNTIL U-A5 (D-478). A role change is meant to need a `staff.manage` grant; until U-A5 adds
 * it, this function checks no authority at all. It MUST NOT be exposed through any route, HTTP, IPC,
 * CLI or UI (D-107, D-478): an exposed ungated role setter lets a staff member promote themselves. U-A5
 * adds the grant as a trailing parameter; existing in-process callers are then updated with it.
 */
export async function updateEmployee(
  db: Db,
  companyId: string,
  id: string,
  patch: UpdateEmployeeInput,
): Promise<Employee> {
  assertUuid(companyId, 'companyId');
  assertUuid(id, 'id');
  if (patch === null || typeof patch !== 'object') {
    throw new StaffError('empty-patch', 'patch', 'patch must be an object');
  }
  // StaffErrorCode is frozen (PLAN §3.1) and has no unknown-key code, so an unknown key is refused as
  // `empty-patch` on `patch`, the code a patch of only unknown keys already got. Keys only, no values.
  const unknown = Object.keys(patch).filter((key) => !PATCH_KEYS.has(key));
  if (unknown.length > 0) {
    throw new StaffError('empty-patch', 'patch', `unknown key(s) ${unknown.join(', ')}; only firstName, surName, role`);
  }
  const params: unknown[] = [id, companyId];
  const sets: string[] = [];
  const set = (column: string, value: string): void => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };
  if (patch.firstName !== undefined) set('first_name', normaliseName(patch.firstName, FIRST_NAME_MAX, 'firstName'));
  if (patch.surName !== undefined) set('sur_name', normaliseName(patch.surName, SUR_NAME_MAX, 'surName'));
  if (patch.role !== undefined) set('role', assertRole(patch.role));
  if (sets.length === 0) {
    throw new StaffError('empty-patch', 'patch', 'no firstName, surName or role to change');
  }

  const rows = await guarded(() =>
    db.query<EmployeeDbRow>(
      `UPDATE employee SET ${sets.join(', ')}
        WHERE id = $1 AND company_id = $2 AND deactivated_at IS NULL
        RETURNING ${COLUMNS}`,
      params,
    ),
  );
  const updated = rows[0];
  if (updated !== undefined) return toEmployee(updated);

  const current = await getEmployee(db, companyId, id);
  if (current?.deactivatedAt != null) {
    throw new StaffError('employee-deactivated', 'id', 'a deactivated employee cannot be changed');
  }
  throw new StaffError('employee-not-found', 'id', 'no such employee in this company');
}

/**
 * Deactivates an employee (AC-7): stamps `deactivated_at` with the DB's `now()` ONCE. A repeat call is a
 * no-op that returns the record with its original stamp. One-way: nothing clears it (D-453, D-463), and
 * the row is never deleted. A foreign or unknown employee is `employee-not-found`.
 *
 * UNGATED UNTIL U-A5 (D-478). Deactivation is meant to need a `staff.manage` grant; until U-A5 adds it,
 * this function checks no authority at all. It MUST NOT be exposed through any route, HTTP, IPC, CLI or
 * UI (D-107, D-478). U-A5 adds the grant as a trailing parameter; existing in-process callers are then
 * updated with it.
 */
export async function deactivateEmployee(db: Db, companyId: string, id: string): Promise<Employee> {
  assertUuid(companyId, 'companyId');
  assertUuid(id, 'id');
  await guarded(() =>
    db.query(
      `UPDATE employee SET deactivated_at = now()
        WHERE id = $1 AND company_id = $2 AND deactivated_at IS NULL`,
      [id, companyId],
    ),
  );
  const current = await getEmployee(db, companyId, id);
  if (current === null) throw new StaffError('employee-not-found', 'id', 'no such employee in this company');
  return current;
}

/** The employee with this id in this company, or `null` — also for another company's employee (AC-8). */
export async function getEmployee(db: Db, companyId: string, id: string): Promise<Employee | null> {
  assertUuid(companyId, 'companyId');
  assertUuid(id, 'id');
  const rows = await db.query<EmployeeDbRow>(
    `SELECT ${COLUMNS} FROM employee WHERE id = $1 AND company_id = $2`,
    [id, companyId],
  );
  const row = rows[0];
  return row === undefined ? null : toEmployee(row);
}

/**
 * The company's employees ordered by `empId` (byte order, `COLLATE "C"`, so PGlite and Postgres agree
 * whatever the database's collation). Deactivated employees are left out unless `includeDeactivated`.
 * An unknown company has no employees: the result is empty, not an error.
 */
export async function listEmployees(
  db: Db,
  companyId: string,
  opts?: { readonly includeDeactivated?: boolean },
): Promise<readonly Employee[]> {
  assertUuid(companyId, 'companyId');
  const includeDeactivated = opts?.includeDeactivated === true;
  const rows = await db.query<EmployeeDbRow>(
    `SELECT ${COLUMNS} FROM employee
      WHERE company_id = $1 AND ($2::boolean OR deactivated_at IS NULL)
      ORDER BY emp_id COLLATE "C", id`,
    [companyId, includeDeactivated],
  );
  return rows.map(toEmployee);
}

// ── internals ────────────────────────────────────────────────────────────────────────────────────

function assertUuid(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new StaffError('invalid-uuid', field, 'not a uuid');
  }
}

function assertRole(value: unknown): EmployeeRole {
  if (!ROLES.includes(value as EmployeeRole)) {
    throw new StaffError('role-invalid', 'role', `role must be one of ${ROLES.join(', ')}`);
  }
  return value as EmployeeRole;
}

/** @internal Exported for the unit tests only; not re-exported from the barrel. */
export function normaliseName(value: unknown, maxLen: number, field: string): string {
  if (typeof value !== 'string') throw new StaffError('name-invalid', field, 'must be a string');
  const nfc = value.normalize('NFC');
  const forbidden = FORBIDDEN_IN_NAME.exec(nfc);
  if (forbidden !== null) {
    const point = forbidden[0].codePointAt(0) ?? 0;
    throw new StaffError(
      'name-invalid',
      field,
      `U+${point.toString(16).toUpperCase().padStart(4, '0')} at index ${forbidden.index} is a control or format character`,
    );
  }
  const name = nfc.trim();
  const length = [...name].length;
  if (length === 0) throw new StaffError('name-invalid', field, 'empty after trim');
  if (length > maxLen) throw new StaffError('name-invalid', field, `${length} characters, limit ${maxLen}`);
  return name;
}

function single<T>(rows: readonly T[]): T {
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) throw new Error(`expected exactly one row, got ${rows.length}`);
  return row;
}

/** Runs one write, so that a DB failure leaves through `mapConstraintError` and never raw. */
async function guarded<T>(statement: () => Promise<T>): Promise<T> {
  try {
    return await statement();
  } catch (error) {
    throw mapConstraintError(error);
  }
}

/**
 * Maps a write's constraint violations to staff codes by SQLSTATE AND constraint name (both drivers
 * surface `constraint`). Anything else becomes a NEW `Error` carrying only the SQLSTATE and constraint
 * name: never the driver's message, `detail` ("Failing row contains …", which holds the names), `where`,
 * row data or the original as `cause` (D-495). An unmapped failure is still a bug to see, not one to
 * relabel; the SQLSTATE and constraint are what it takes to find it.
 *
 * @internal Exported for the unit tests only; not re-exported from the barrel.
 */
export function mapConstraintError(error: unknown): Error {
  const { code, constraint } =
    error !== null && typeof error === 'object' ? (error as { code?: unknown; constraint?: unknown }) : {};
  if (code === '23514' && (constraint === 'employee_emp_id_field_safe_chk' || constraint === 'employee_emp_id_check')) {
    return new StaffError('emp-id-invalid', 'empId', `refused by ${constraint}: 1..36 characters, no edge whitespace, no ; CR LF`);
  }
  // 0009's inline CHECKs, Postgres-default-named: char_length 1..50 / 1..100 (code points).
  if (code === '23514' && constraint === 'employee_first_name_check') {
    return new StaffError('name-invalid', 'firstName', `refused by ${constraint}: 1..${FIRST_NAME_MAX} characters`);
  }
  if (code === '23514' && constraint === 'employee_sur_name_check') {
    return new StaffError('name-invalid', 'surName', `refused by ${constraint}: 1..${SUR_NAME_MAX} characters`);
  }
  if (code === '23505' && constraint === 'employee_company_id_emp_id_key') {
    return new StaffError('emp-id-taken', 'empId', 'this empId is already used in this company (deactivated employees included)');
  }
  if (code === '23503' && constraint === 'employee_company_id_fkey') {
    return new StaffError('company-not-found', 'companyId', 'no such company');
  }
  const sqlstate = typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : 'unknown';
  const name = typeof constraint === 'string' && /^[a-z0-9_]{1,63}$/.test(constraint) ? constraint : 'none';
  const wrapped = new Error(`employee write failed: SQLSTATE ${sqlstate}, constraint ${name}`);
  wrapped.name = 'EmployeeDbError';
  return wrapped;
}
