/**
 * First-manager bootstrap and manager recovery — AUTH-DESIGN §6.3 (human-approved S-1 design, D-467);
 * build unit U-A5a (D-511…D-514). The CORES only: there is no CLI, route, IPC or UI here.
 *
 * WHY THIS EXISTS. Every other staff action needs a manager (`staff.manage`, §6.2), so the first manager's
 * PIN has to be set some way that does not. The design makes that way "the machine itself": whoever has
 * OS access to the server already holds the database and the pepper, so a local command adds no trust
 * that did not exist (§6.3). These two functions are what that command will call. Nothing else sets a
 * PIN without a manager's say-so, and nothing here may be reached from a network path.
 *
 *   `bootstrapManagerPin` — only while the company has NO active manager with a usable PIN.
 *   `recoverManagerPin`   — for an existing active manager even when managers exist (a forgotten PIN,
 *                           every manager waiting out a lock): the `--recover` mode of §6.3.
 *
 * Both: policy-check the new PIN as a MANAGER PIN (exactly six digits, §1.4) and enrol it with U-A1; set
 * the credential usable (`must_set` false), clear the failure count and any lock and any setup window;
 * append ONE `staff.account_changed` `pin_set` event (`bootstrap: true` / `recover: true`) whose
 * `employee_id` is the subject (§5: "the subject itself for PIN set/lock"). No PIN, hash, credential or
 * PIN length ever reaches the event or an error message.
 *
 * WHAT THEY DO NOT DO (so a reviewer need not wonder):
 *   - They do not CREATE an employee and do not PROMOTE one. The target must already be an active
 *     `manager` of the company — role changes are a `staff.manage` action (U-A5b, B2).
 *   - They are NOT exported from the `src/staff` barrel. They set a credential with no authorisation by
 *     design, so they are reachable only by importing this path — which the CLI wrapper will do and a
 *     route must not. `tests/staff/bootstrap.test.ts` pins the barrel; a reviewer greps for importers.
 *   - They take no clock (`…At` variants are for tests, as in `pin-attempts.ts`) and read no environment.
 *     The pepper is injected; where the production pepper lives is S-2 and is not decided here.
 *
 * CONCURRENCY. Two simultaneous bootstraps for two DIFFERENT managers must not both pass the "no usable
 * manager" check. Every active manager row of the company is locked `FOR UPDATE` in `id` order before the
 * check, so any bootstrap (whose target is necessarily an active manager) serialises with every other;
 * the loser re-reads after the winner commits and is refused. (PGlite is one connection and serialises
 * anyway; the row-lock argument is for Postgres and is PG17-unproven, D-224.)
 */
import { asEventId } from '../contract/types';
import { uuidv7 } from '../checkout/ids';
import type { Db } from '../db/port';
import { append } from '../journal/repository';
import type { PepperPort } from './pepper';
import { encodePinCredential, hashNewPin, type PinPolicyRefusal } from './pin';
import { ACCOUNT_CHANGED_SCHEMA_VERSION } from './pin-attempts';

export type StaffBootstrapErrorCode =
  | 'invalid-input'
  | 'unknown-employee'
  | 'not-a-manager'
  | 'manager-exists'
  | 'journal-not-written';

/** A refusal of the CALL (not of the PIN — those are returned). Names ids and codes only, never PIN material. */
export class StaffBootstrapError extends Error {
  constructor(readonly code: StaffBootstrapErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'StaffBootstrapError';
  }
}

export interface SetManagerPinInput {
  readonly companyId: string;
  /** The existing, active manager whose PIN is set. */
  readonly employeeId: string;
  readonly pin: string;
  /** The PIN typed a second time (§1.4). */
  readonly confirmation: string;
  readonly pepper: PepperPort;
}

/** `ok: false` is a PIN the policy refused (the CLI re-prompts); a refused CALL throws `StaffBootstrapError`. */
export type SetManagerPinResult = { readonly ok: true } | { readonly ok: false; readonly refusal: PinPolicyRefusal };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new StaffBootstrapError('invalid-input', `${field} is not a uuid`);
}

function assertNow(now: unknown): asserts now is Date {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new StaffBootstrapError('invalid-input', 'now is not a valid Date');
}

/** Bootstrap: refused unless the company has no active manager holding a usable PIN. */
export async function bootstrapManagerPin(db: Db, input: SetManagerPinInput): Promise<SetManagerPinResult> {
  return bootstrapManagerPinAt(db, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — `bootstrapManagerPin` with an explicit clock. Not in the barrel. */
export async function bootstrapManagerPinAt(db: Db, input: SetManagerPinInput & { readonly now: Date }): Promise<SetManagerPinResult> {
  return setManagerPin(db, input, 'bootstrap');
}

/** Recovery: an existing active manager, whether or not other managers hold PINs. */
export async function recoverManagerPin(db: Db, input: SetManagerPinInput): Promise<SetManagerPinResult> {
  return recoverManagerPinAt(db, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — `recoverManagerPin` with an explicit clock. Not in the barrel. */
export async function recoverManagerPinAt(db: Db, input: SetManagerPinInput & { readonly now: Date }): Promise<SetManagerPinResult> {
  return setManagerPin(db, input, 'recover');
}

async function setManagerPin(
  db: Db,
  input: SetManagerPinInput & { readonly now: Date },
  mode: 'bootstrap' | 'recover',
): Promise<SetManagerPinResult> {
  const { companyId, employeeId, pin, confirmation, pepper, now } = input;
  assertUuid(companyId, 'companyId');
  assertUuid(employeeId, 'employeeId');
  assertNow(now);

  // Policy + KDF BEFORE the transaction: no row lock is held through ~81 ms of scrypt, and a refused or
  // unavailable-pepper attempt has written nothing. (A pepper that cannot answer throws from here.)
  const made = await hashNewPin({ pin, confirmation, role: 'manager', companyId, employeeId }, pepper);
  if (!made.ok) return { ok: false, refusal: made.refusal };
  const encoded = encodePinCredential(made.credential);

  await db.transaction(async (tx) => {
    // Serialise with every other bootstrap/recover of this company (see the file header).
    const managers = await tx.query<{ id: string }>(
      `SELECT id FROM employee
        WHERE company_id = $1 AND role = 'manager' AND deactivated_at IS NULL
        ORDER BY id
          FOR UPDATE`,
      [companyId],
    );
    const target = (
      await tx.query<{ role: string; deactivated_at: unknown }>(
        'SELECT role, deactivated_at FROM employee WHERE id = $1 AND company_id = $2',
        [employeeId, companyId],
      )
    )[0];
    // Another company's employee is indistinguishable from an unknown one (no hint, as S-U1b).
    if (target === undefined) throw new StaffBootstrapError('unknown-employee', `${employeeId} is not in company ${companyId}`);
    if (target.role !== 'manager' || target.deactivated_at !== null || !managers.some((m) => m.id.toLowerCase() === employeeId.toLowerCase())) {
      throw new StaffBootstrapError('not-a-manager', `${employeeId} is not an active manager of company ${companyId}`);
    }

    if (mode === 'bootstrap') {
      const usable = await tx.query<{ employee_id: string }>(
        `SELECT c.employee_id
           FROM employee_credential c
           JOIN employee e ON e.id = c.employee_id AND e.company_id = c.company_id
          WHERE c.company_id = $1 AND e.role = 'manager' AND e.deactivated_at IS NULL
            AND c.pin_credential IS NOT NULL AND c.must_set = false
          LIMIT 1`,
        [companyId],
      );
      if (usable.length > 0) {
        throw new StaffBootstrapError('manager-exists', `company ${companyId} already has an active manager with a PIN; use recover`);
      }
    }

    const existing = await tx.query<{ employee_id: string }>(
      'SELECT employee_id FROM employee_credential WHERE employee_id = $1 AND company_id = $2 FOR UPDATE',
      [employeeId, companyId],
    );
    if (existing.length === 0) {
      await tx.query(
        `INSERT INTO employee_credential
           (employee_id, company_id, pin_credential, failed_count, locked_until, set_at, must_set, setup_expires_at)
         VALUES ($1, $2, $3, 0, NULL, $4::timestamptz, false, NULL)`,
        [employeeId, companyId, encoded, now.toISOString()],
      );
    } else {
      await tx.query(
        `UPDATE employee_credential
            SET pin_credential = $3, failed_count = 0, locked_until = NULL,
                set_at = $4::timestamptz, must_set = false, setup_expires_at = NULL
          WHERE employee_id = $1 AND company_id = $2`,
        [employeeId, companyId, encoded, now.toISOString()],
      );
    }

    const payload =
      mode === 'bootstrap'
        ? { change: 'pin_set', subjectEmployeeId: employeeId, bootstrap: true }
        : { change: 'pin_set', subjectEmployeeId: employeeId, recover: true };
    const { inserted } = await append(tx, {
      eventId: asEventId(uuidv7()),
      companyId,
      locationId: null,
      cashRegisterId: null,
      employeeId, // §5: the subject itself for a PIN set
      eventType: 'staff.account_changed',
      occurredAt: now,
      payload,
      schemaVersion: ACCOUNT_CHANGED_SCHEMA_VERSION,
      saftEventType: 'staff.account_changed',
      saftPredefinedBasicId: null,
    });
    if (!inserted) throw new StaffBootstrapError('journal-not-written', 'pin_set event was not inserted');
  });
  return { ok: true };
}
