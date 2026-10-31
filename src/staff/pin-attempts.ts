/**
 * PIN attempts, escalating locks and the manager clear — AUTH-DESIGN §2.1, §2.3, §5, §6.1; build unit
 * U-A2b (D-467 human-approved S-1 design; D-468, D-471, D-475, D-482, D-484, D-496, D-497).
 *
 * THE RULE (§2.1, D-471, D-496). `employee_credential.failed_count` is the CONSECUTIVE failure count.
 * Every 5th consecutive failure sets `locked_until` = now + 1, 5, 15, then 30 minutes for every further
 * block (cap 30; never permanent). The tier is derived from the count — there is no tier column.
 *
 * THE ORDER INSIDE ONE TRANSACTION (§2.3) — read it before moving a line:
 *   1. the register is checked BEFORE the transaction: an unknown register is a thrown error, never a
 *      verify. (A lock event names the register; an FK failure on the 5th wrong PIN would roll the
 *      count back and turn every 5th attempt into a free guess.)
 *   2. `SELECT … FOR UPDATE` on the credential row: two tills cannot both see "attempt 4" and skip a
 *      lock. Everything below runs while that lock is held (scrypt included, ~81 ms).
 *   3. no usable credential (unknown or deactivated employee, no row, no verifier, `must_set`): ONE
 *      dummy verify at full cost (U-A1), the same generic `rejected`, nothing counted, nothing written.
 *   4. locked (`locked_until > now`): `locked`, WITHOUT scrypt, not counted.
 *   5. verify. A corrupt credential (D-484) or a pepper version this process lacks (D-482) THROWS:
 *      the transaction rolls back and the attempt is never counted.
 *   6. wrong PIN: count +1; on a multiple of 5 set `locked_until` and append the `locked` event in this
 *      same transaction. Right PIN: count 0 and `locked_until` NULL (D-496), lazy rehash if due.
 *
 * Failed attempts are NOT journalled one by one (§5, D-475); the lock they cause is. Event payloads
 * carry no PIN, no hash, no credential and no PIN length (§5) — `tests/staff/pin-attempts.test.ts`
 * asserts that over every event this module writes.
 *
 * THE PER-REGISTER THROTTLE (§2.2, U-A2c, D-535) wraps all of the above, inside `verifyEmployeePinAt`:
 *   1. validate ids, `now`, and that the PIN is a string of at most MAX_PIN_INPUT_LENGTH (`PinInputError`);
 *   2. a non-null register must exist in the company (`unknown-register`); a null register (back-office,
 *      D-536) needs its company to exist (`unknown-company`) — neither creates a throttle entry;
 *   3. `reserveAttempt` (register-throttle.ts): refused → `throttled`, with NO transaction, NO row lock,
 *      NO scrypt and NO pepper call;
 *   4. the transaction above, unchanged;
 *   5. `settleAttempt` in a `finally`: failed (rejected or locked) / succeeded / faulted (it threw).
 * Throttled per register before any transaction or scrypt (`register-throttle.ts`, U-A2c). Exposure only
 * through a reviewed route unit meeting PLAN-AUTH-UNITS §5. D-499 (h) retired 2026-10-31 at integration
 * (merge-queue row 35, D-582): throttle ACs 3, 5 and 9 green on the integrated head; D-499 (a)–(g) stay in force.
 *
 * NOT HERE: sessions (U-A3), the `staff.manage` gate (U-A5), any route, UI or CLI.
 */
import { asEventId } from '../contract/types';
import { uuidv7 } from '../checkout/ids';
import type { Db } from '../db/port';
import { append } from '../journal/repository';
import type { PepperPort } from './pepper';
import { MAX_PIN_INPUT_LENGTH, PinInputError, decodePinCredential, encodePinCredential, rehashVerifiedPin, verifyPin } from './pin';
import { reserveAttempt, settleAttempt, throttleKey } from './register-throttle';

/** Schema version of the `staff.account_changed` payload (AUTH-DESIGN §5, "Payload v1"). */
export const ACCOUNT_CHANGED_SCHEMA_VERSION = 1;

/** Consecutive failures per lock block (§2.1). */
export const FAILURES_PER_LOCK = 5;

/** Lock length, in minutes, of the 1st, 2nd and 3rd block; every later block uses the last (§2.1). */
export const LOCK_MINUTES: readonly number[] = Object.freeze([1, 5, 15, 30]);

/**
 * Minutes a lock lasts when the consecutive failure count reaches `failedCount`, or `undefined` when
 * that count does not lock (it is not a positive multiple of `FAILURES_PER_LOCK`).
 */
export function lockMinutesFor(failedCount: number): number | undefined {
  if (!Number.isSafeInteger(failedCount) || failedCount <= 0 || failedCount % FAILURES_PER_LOCK !== 0) {
    return undefined;
  }
  const block = failedCount / FAILURES_PER_LOCK;
  return LOCK_MINUTES[Math.min(block, LOCK_MINUTES.length) - 1];
}

/** The answer to one attempt. `rejected` is the same for a wrong PIN and an unusable credential. */
export type EmployeePinResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'rejected' }
  | { readonly ok: false; readonly reason: 'locked'; readonly lockedUntil: Date }
  /** U-A2c: the register's throttle refused the attempt before any transaction or scrypt; not counted. */
  | { readonly ok: false; readonly reason: 'throttled'; readonly retryAfterMs: number };

export interface VerifyEmployeePinInput {
  readonly companyId: string;
  /** The employee the operator SELECTED (D-468). Never derived from the PIN. */
  readonly employeeId: string;
  readonly pin: string;
  /**
   * The `cash_register.id` the attempt was made at; must belong to `companyId`. `null` = a back-office
   * surface with no register (U-A6, D-536): one throttle bucket per company, lock events carry no
   * register or location. The server's own id — never taken from a request.
   */
  readonly registerId: string | null;
  readonly pepper: PepperPort;
}

export interface ClearLockInput {
  readonly companyId: string;
  /** Whose lock is cleared. */
  readonly employeeId: string;
  /** The manager clearing it; the event's `employee_id`. Must not be the subject. */
  readonly by: string;
}

export type StaffAuthErrorCode =
  | 'invalid-input'
  | 'unknown-register'
  | 'unknown-company'
  | 'unknown-employee'
  | 'not-a-manager'
  | 'self-clear'
  | 'journal-not-written';

/** A refusal of the CALL, not of the PIN. The message names ids and codes only, never PIN material. */
export class StaffAuthError extends Error {
  constructor(readonly code: StaffAuthErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'StaffAuthError';
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new StaffAuthError('invalid-input', `${field} is not a uuid`);
}

/**
 * `now` IS SERVER-OWNED. The exported functions take no clock: a caller-supplied `now` (a request, a till
 * clock) could place every attempt after `locked_until` and skip every lock. Only the `…At` variants take
 * one, and they are for tests — not in the barrel, never reachable from a route, IPC, UI or CLI.
 */
function assertNow(now: unknown): asserts now is Date {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new StaffAuthError('invalid-input', 'now is not a valid Date');
}

interface CredentialRow {
  readonly pin_credential: string | null;
  readonly failed_count: number;
  readonly locked_until: Date | string | null;
  readonly must_set: boolean;
}

/** The row lock of §2.3. Tenant-scoped: another company's employee has no row here. */
async function lockCredentialRow(tx: Db, companyId: string, employeeId: string): Promise<CredentialRow | undefined> {
  const rows = await tx.query<CredentialRow>(
    `SELECT pin_credential, failed_count, locked_until, must_set
       FROM employee_credential
      WHERE employee_id = $1 AND company_id = $2
      FOR UPDATE`,
    [employeeId, companyId],
  );
  return rows[0];
}

async function readEmployee(tx: Db, companyId: string, employeeId: string): Promise<{ active: boolean; role: string } | undefined> {
  const rows = await tx.query<{ deactivated_at: unknown; role: string }>(
    'SELECT deactivated_at, role FROM employee WHERE id = $1 AND company_id = $2',
    [employeeId, companyId],
  );
  const row = rows[0];
  return row === undefined ? undefined : { active: row.deactivated_at === null, role: row.role };
}

async function appendAccountChanged(
  tx: Db,
  event: { companyId: string; employeeId: string; locationId: string | null; cashRegisterId: string | null; occurredAt: Date; payload: object },
): Promise<void> {
  const { inserted } = await append(tx, {
    eventId: asEventId(uuidv7()),
    companyId: event.companyId,
    locationId: event.locationId,
    cashRegisterId: event.cashRegisterId,
    employeeId: event.employeeId,
    eventType: 'staff.account_changed',
    occurredAt: event.occurredAt,
    payload: event.payload,
    schemaVersion: ACCOUNT_CHANGED_SCHEMA_VERSION,
    // The pointer (the event-type name), never the code: the 13999 lives on its `basics` row
    // (`mapping-defaults.ts`, D-498). `saft_predefined_basic_id` stays NULL, as for every event.
    saftEventType: 'staff.account_changed',
    saftPredefinedBasicId: null,
  });
  if (!inserted) throw new StaffAuthError('journal-not-written', 'account_changed event was not inserted');
}

/**
 * One PIN attempt for the SELECTED employee at `registerId` (AUTH-DESIGN §2). See the file header for
 * the exact order. Throws `StaffAuthError` for a bad call, and lets U-A1's `PinInputError`,
 * `PinCredentialFormatError` and `PepperVersionUnavailableError` through — none of them counts.
 */
export async function verifyEmployeePin(db: Db, input: VerifyEmployeePinInput): Promise<EmployeePinResult> {
  return verifyEmployeePinAt(db, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — `verifyEmployeePin` with an explicit clock. Not in the barrel; see `assertNow`. */
export async function verifyEmployeePinAt(db: Db, input: VerifyEmployeePinInput & { readonly now: Date }): Promise<EmployeePinResult> {
  const { companyId, employeeId, registerId, pin, pepper, now } = input;
  assertUuid(companyId, 'companyId');
  assertUuid(employeeId, 'employeeId');
  if (registerId !== null) assertUuid(registerId, 'registerId');
  assertNow(now);
  // A malformed request must not consume a throttle slot (SA-1). Never echoes the PIN.
  if (typeof pin !== 'string' || pin.length > MAX_PIN_INPUT_LENGTH) throw new PinInputError('pin');

  let locationId: string | null = null;
  if (registerId !== null) {
    const registers = await db.query<{ location_id: string }>(
      'SELECT location_id FROM cash_register WHERE id = $1 AND company_id = $2',
      [registerId, companyId],
    );
    const register = registers[0];
    if (register === undefined) throw new StaffAuthError('unknown-register', `register ${registerId} is not in company ${companyId}`);
    locationId = register.location_id;
  } else {
    const companies = await db.query<{ one: number }>('SELECT 1 AS one FROM company WHERE id = $1', [companyId]);
    if (companies[0] === undefined) throw new StaffAuthError('unknown-company', `company ${companyId} does not exist`);
  }

  // Synchronous check-and-reserve: nothing awaits between the gate and the reservation (SA-1).
  const reservation = reserveAttempt(throttleKey(companyId, registerId), now);
  if (!reservation.ok) return { ok: false, reason: 'throttled', retryAfterMs: reservation.retryAfterMs };

  let outcome: 'failed' | 'succeeded' | 'faulted' = 'faulted';
  try {
    const result = await attemptInTransaction(db, { companyId, employeeId, registerId, locationId, pin, pepper, now });
    outcome = result.ok ? 'succeeded' : 'failed';
    return result;
  } finally {
    settleAttempt(reservation.ticket, outcome, now);
  }
}

async function attemptInTransaction(
  db: Db,
  a: { companyId: string; employeeId: string; registerId: string | null; locationId: string | null; pin: string; pepper: PepperPort; now: Date },
): Promise<EmployeePinResult> {
  const { companyId, employeeId, registerId, locationId, pin, pepper, now } = a;
  return db.transaction(async (tx) => {
    const row = await lockCredentialRow(tx, companyId, employeeId);
    const employee = await readEmployee(tx, companyId, employeeId);

    if (row === undefined || row.pin_credential === null || row.must_set || employee === undefined || !employee.active) {
      // Same cost as a real verify (U-A1's dummy path); same answer as a wrong PIN; nothing counted.
      await verifyPin({ pin, companyId, employeeId, credential: undefined }, pepper);
      return { ok: false, reason: 'rejected' } as const;
    }

    if (row.locked_until !== null) {
      const lockedUntil = new Date(row.locked_until);
      if (lockedUntil.getTime() > now.getTime()) return { ok: false, reason: 'locked', lockedUntil } as const;
    }

    const credential = decodePinCredential(row.pin_credential);
    const result = await verifyPin({ pin, companyId, employeeId, credential }, pepper);

    if (result.ok) {
      const upgraded = result.needsRehash
        ? encodePinCredential(await rehashVerifiedPin({ pin, companyId, employeeId }, pepper))
        : row.pin_credential;
      await tx.query(
        `UPDATE employee_credential SET failed_count = 0, locked_until = NULL, pin_credential = $3
          WHERE employee_id = $1 AND company_id = $2`,
        [employeeId, companyId, upgraded],
      );
      return { ok: true } as const;
    }

    const failedCount = row.failed_count + 1;
    const minutes = lockMinutesFor(failedCount);
    if (minutes === undefined) {
      await tx.query(
        'UPDATE employee_credential SET failed_count = $3 WHERE employee_id = $1 AND company_id = $2',
        [employeeId, companyId, failedCount],
      );
      return { ok: false, reason: 'rejected' } as const;
    }

    const lockedUntil = new Date(now.getTime() + minutes * 60_000);
    await tx.query(
      `UPDATE employee_credential SET failed_count = $3, locked_until = $4::timestamptz
        WHERE employee_id = $1 AND company_id = $2`,
      [employeeId, companyId, failedCount, lockedUntil.toISOString()],
    );
    // §5: the actor of a lock is the subject itself; register and time are on the row.
    await appendAccountChanged(tx, {
      companyId,
      employeeId,
      locationId,
      cashRegisterId: registerId,
      occurredAt: now,
      payload: { change: 'locked', subjectEmployeeId: employeeId, lockMinutes: minutes },
    });
    return { ok: false, reason: 'locked', lockedUntil } as const;
  });
}

/**
 * The manager-clear primitive (AUTH-DESIGN §2.1, §6.1): resets `failed_count` and `locked_until` and
 * journals `unlocked`, with the clearing manager as the event's employee. Returns `{ cleared: false }`
 * and writes nothing when there is nothing to clear (no row, count 0, no lock).
 *
 * Refuses: `by` not an active manager of the company, `by` === `employeeId` (a locked manager waits
 * or uses `--recover`, §2.1/§6.3), an employee of another company.
 *
 * TODO(U-A5, D-478): require a `staff.manage` AuthorityGrant here. Until then this is NOT exposed —
 * no route, IPC, UI or CLI may call it, and the barrel does not export it.
 */
export async function clearLock(db: Db, input: ClearLockInput): Promise<{ readonly cleared: boolean }> {
  return clearLockAt(db, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — `clearLock` with an explicit clock (it only stamps the event). */
export async function clearLockAt(db: Db, input: ClearLockInput & { readonly now: Date }): Promise<{ readonly cleared: boolean }> {
  const { companyId, employeeId, by, now } = input;
  assertUuid(companyId, 'companyId');
  assertUuid(employeeId, 'employeeId');
  assertUuid(by, 'by');
  assertNow(now);
  if (by.toLowerCase() === employeeId.toLowerCase()) throw new StaffAuthError('self-clear', 'a manager cannot clear their own lock');

  return db.transaction(async (tx) => {
    const manager = await readEmployee(tx, companyId, by);
    if (manager === undefined || !manager.active || manager.role !== 'manager') {
      throw new StaffAuthError('not-a-manager', `${by} is not an active manager of company ${companyId}`);
    }
    if ((await readEmployee(tx, companyId, employeeId)) === undefined) {
      throw new StaffAuthError('unknown-employee', `${employeeId} is not in company ${companyId}`);
    }
    const row = await lockCredentialRow(tx, companyId, employeeId);
    if (row === undefined || (row.failed_count === 0 && row.locked_until === null)) return { cleared: false } as const;

    await tx.query(
      'UPDATE employee_credential SET failed_count = 0, locked_until = NULL WHERE employee_id = $1 AND company_id = $2',
      [employeeId, companyId],
    );
    await appendAccountChanged(tx, {
      companyId,
      employeeId: by,
      locationId: null,
      cashRegisterId: null,
      occurredAt: now,
      payload: { change: 'unlocked', subjectEmployeeId: employeeId },
    });
    return { cleared: true } as const;
  });
}
