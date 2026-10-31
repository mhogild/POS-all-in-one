/**
 * The `staff.manage` lifecycle — AUTH-DESIGN §4.1, §6.1, §6.2; build unit U-A5b (D-467 human-approved S-1 design;
 * D-478, D-499, D-516 merge-queue gate, D-524…). Merges together with U-A4a (D-478): this file is the reason
 * the D-107 tripwire can close.
 *
 * WHAT IS GATED, AND HOW. Role change, deactivation, PIN reset and lock clear each take a `staff.manage`
 * `AuthorityGrant` (U-A4a) and spend it in the SAME transaction as the change, the way `src/core/finalise.ts`
 * spends a correction's grant at step A-1:
 *   ingress (no DB)   the grant is genuine (private snapshot, not the object's mutable fields), its action is
 *                     `staff.manage`, and company, `forEventId` and `bind` equal exactly this change;
 *   in the tx         managers locked `FOR UPDATE` (id order) → grant not expired on the server clock → approver
 *                     still an active manager (revocation between approve and use wins) → the approval is appended
 *                     with `event_id = grantId` (a second spend finds the row: `authority-grant-already-used`) →
 *                     the change → ONE `staff.account_changed` event whose `event_id` is `forEventId`
 *                     (`employee_id` = the approving manager, §5). A refusal rolls everything back, the approval too.
 *   after the commit  `endSessionsForEmployee` for a deactivation or role change (D-516, AUTH-DESIGN §3): the
 *                     in-memory revocation is recorded BEFORE its journal flush, so a flush failure still leaves
 *                     the subject's sessions dead; a restart empties the registry anyway.
 * The bind of a grant for these actions is `{ change, subjectEmployeeId }` (+ `newRole` for a role change); values
 * are lower-case uuids / closed words, compared exactly. The grant's own `requestedByEmployeeId` is the signed-in
 * operator who asked (U-A3); `cashRegisterId` is the register the approval was typed at.
 *
 * LAST MANAGER (§4.1). Demoting or deactivating an active manager is refused `last-manager` unless another active
 * manager with a USABLE PIN (verifier present, `must_set` false) remains. All active managers are locked in `id`
 * order first, so two concurrent demotions serialise and the second sees the first.
 *
 * NOT DONE, ON PURPOSE: reactivation (deactivation is one-way by trigger, D-453/D-463), and gating the creation of a
 * `staff` employee (AUTH-DESIGN §6.1 wants a `staff.manage` grant; `createEmployee` refuses `manager` since D-530 but
 * a `staff` row is still ungated). D-737 defers it with a merge-queue gate: no route may expose employee creation
 * before it is gated.
 *
 * `setOwnPin` is the one function here WITHOUT a grant: the 10-minute window a manager's reset opens is its
 * authority (§6.1; anyone who can tap the tile inside the window can set that employee's PIN — accepted by the
 * approved design). `changeOwnPin` needs the CURRENT PIN through `verifyEmployeePin` (counters and locks apply)
 * and a live operator context for the same employee.
 *
 * NO PIN, hash, pepper, token or session id in any result, error or event. The clock is server-owned (D-499 g):
 * the exported functions take none; the `…At` variants are for tests and are not in the barrel.
 *
 * **No route, IPC, UI or CLI may call anything here except the host-only CLI wrapper's bootstrap/recover (cli.ts,
 * which does not use this file at all).** `changeOwnPin` reaches `verifyEmployeePin`; exposure only through a reviewed
 * route unit meeting PLAN-AUTH-UNITS §5 (D-499 (h) is retired, D-582).
 */
import { asEventId } from '../contract/types';
import { uuidv7 } from '../checkout/ids';
import { snapshotOf, type AuthorityGrantSnapshot } from '../core/authority';
import type { Db } from '../db/port';
import { append } from '../journal/repository';
import { getEmployee, type Employee, type EmployeeRole } from './employees';
import type { PepperPort } from './pepper';
import { encodePinCredential, hashNewPin, type PinPolicyRefusal } from './pin';
import { appendAccountChanged, lockCredentialRow, verifyEmployeePinAt } from './pin-attempts';
import {
  assertOperatorSessionRegistry,
  attributionFrom,
  endSessionsForEmployee,
  OperatorSessionError,
  type OperatorContext,
  type OperatorSessionRegistry,
} from './session';

export type StaffManageErrorCode =
  | 'invalid-input'
  | 'authority-required'
  | 'authority-grant-not-issued'
  | 'authority-mismatch'
  | 'authority-grant-expired'
  | 'authority-approver-revoked'
  | 'authority-grant-already-used'
  | 'unknown-employee'
  | 'employee-deactivated'
  | 'role-unchanged'
  | 'last-manager'
  | 'self-clear'
  | 'no-pending-setup'
  | 'setup-window-closed'
  | 'wrong-pin'
  | 'locked'
  | 'journal-not-written';

/** A refusal of the CALL. Names ids and codes only, never PIN material. `field` names the grant field on a mismatch. */
export class StaffManageError extends Error {
  constructor(readonly code: StaffManageErrorCode, detail: string, readonly field?: string) {
    super(`${code}: ${detail}`);
    this.name = 'StaffManageError';
  }
}

/** The 10-minute self-set window a reset opens (§6.1). */
export const PIN_SETUP_WINDOW_MS = 10 * 60_000;

/** What the registry-ending half of the gate needs. */
export interface ManageDeps {
  readonly sessions: OperatorSessionRegistry;
}

export interface ManageInput {
  readonly companyId: string;
  readonly employeeId: string;
  /** The client-minted id of the write this grant authorises; becomes the `staff.account_changed` `event_id`. */
  readonly eventId: string;
  readonly authority: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new StaffManageError('invalid-input', `${field} is not a uuid`);
  return value.toLowerCase();
}

function assertNow(now: unknown): asserts now is Date {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new StaffManageError('invalid-input', 'now is not a valid Date');
}

type ManageChange = 'role_changed' | 'deactivated' | 'pin_reset_started' | 'unlocked';

/** The exact bind a grant must carry for this change. */
function expectedBind(change: ManageChange, subjectEmployeeId: string, newRole?: EmployeeRole): Readonly<Record<string, string>> {
  return newRole === undefined ? { change, subjectEmployeeId } : { change, subjectEmployeeId, newRole };
}

function sameBind(actual: Readonly<Record<string, string>>, expected: Readonly<Record<string, string>>): boolean {
  const a = Object.keys(actual).sort();
  const e = Object.keys(expected).sort();
  return a.length === e.length && a.every((key, i) => key === e[i] && actual[key] === expected[key]);
}

/** Ingress (no DB): the grant is genuine and bound to exactly this change. Expiry and approver are the tx's. */
function grantAtIngress(
  raw: unknown,
  want: { companyId: string; eventId: string; bind: Readonly<Record<string, string>> },
): AuthorityGrantSnapshot {
  if (raw === undefined || raw === null) throw new StaffManageError('authority-required', 'a staff.manage AuthorityGrant is required', 'authority');
  const grant = snapshotOf(raw);
  if (grant === undefined) {
    throw new StaffManageError('authority-grant-not-issued', 'not a grant issued by authoriseAction in this process', 'authority');
  }
  const mismatch = (field: string): StaffManageError =>
    new StaffManageError('authority-mismatch', 'the grant does not authorise this change', `authority.${field}`);
  if (grant.action !== 'staff.manage') throw mismatch('action');
  if (grant.companyId !== want.companyId) throw mismatch('companyId');
  if (grant.forEventId !== want.eventId) throw mismatch('forEventId');
  if (!sameBind(grant.bind, want.bind)) throw mismatch('bind');
  return grant;
}

interface RegisterFacts { readonly locationId: string }

async function registerFacts(tx: Db, grant: AuthorityGrantSnapshot): Promise<RegisterFacts> {
  const [row] = await tx.query<{ location_id: string }>('SELECT location_id FROM cash_register WHERE id = $1 AND company_id = $2', [
    grant.cashRegisterId,
    grant.companyId,
  ]);
  if (row === undefined) throw new StaffManageError('invalid-input', `register ${grant.cashRegisterId} is not in company ${grant.companyId}`);
  return { locationId: row.location_id };
}

/**
 * The in-tx half of the spend. Caller already holds the managers' row locks (`lockActiveManagers`), so the plain
 * approver read cannot race a demotion. Appends `authority.approved` with `event_id = grantId`.
 */
async function spendInTx(tx: Db, now: Date, grant: AuthorityGrantSnapshot, register: RegisterFacts): Promise<void> {
  if (now.getTime() >= grant.expiresAtMs) {
    throw new StaffManageError('authority-grant-expired', 'the grant has expired; the manager must approve again', 'authority');
  }
  // D-507 / D-736: a grant dated more than 5 s ahead of this server's clock was not issued by it.
  if (grant.issuedAtMs > now.getTime() + 5_000) {
    throw new StaffManageError('authority-grant-not-issued', 'the grant is dated in the future', 'authority');
  }
  const [approver] = await tx.query<{ role: string; deactivated_at: unknown }>(
    'SELECT role, deactivated_at FROM employee WHERE id = $1 AND company_id = $2',
    [grant.approverEmployeeId, grant.companyId],
  );
  if (approver === undefined || approver.deactivated_at !== null || approver.role !== 'manager') {
    throw new StaffManageError('authority-approver-revoked', `approver ${grant.approverEmployeeId} is no longer an active manager`, 'authority');
  }
  const approval = await append(tx, {
    eventId: asEventId(grant.grantId),
    companyId: grant.companyId,
    locationId: register.locationId,
    cashRegisterId: grant.cashRegisterId,
    employeeId: grant.approverEmployeeId,
    eventType: 'authority.approved',
    occurredAt: new Date(grant.issuedAtMs),
    payload: {
      action: grant.action,
      forEventId: grant.forEventId,
      requestedByEmployeeId: grant.requestedByEmployeeId,
      selfApproved: grant.selfApproved,
      bind: grant.bind,
    },
    schemaVersion: 1,
    saftEventType: 'authority.approved',
    saftPredefinedBasicId: null,
  });
  if (!approval.inserted) {
    throw new StaffManageError('authority-grant-already-used', `grant ${grant.grantId} has already been spent`, 'authority');
  }
}

/** Every active manager of the company, locked `FOR UPDATE` in id order (same discipline as `bootstrap.ts`). */
async function lockActiveManagers(tx: Db, companyId: string): Promise<readonly string[]> {
  const rows = await tx.query<{ id: string }>(
    `SELECT id FROM employee WHERE company_id = $1 AND role = 'manager' AND deactivated_at IS NULL ORDER BY id FOR UPDATE`,
    [companyId],
  );
  return rows.map((r) => r.id.toLowerCase());
}

interface SubjectRow { readonly id: string; readonly role: EmployeeRole; readonly deactivated_at: unknown }

async function lockSubject(tx: Db, companyId: string, employeeId: string): Promise<SubjectRow> {
  const [row] = await tx.query<SubjectRow>('SELECT id, role, deactivated_at FROM employee WHERE id = $1 AND company_id = $2 FOR UPDATE', [
    employeeId,
    companyId,
  ]);
  // Another company's employee is indistinguishable from an unknown one.
  if (row === undefined) throw new StaffManageError('unknown-employee', `${employeeId} is not in company ${companyId}`);
  return row;
}

/** Another active manager with a usable PIN than `subjectId` must remain (§4.1). */
async function assertAnotherUsableManager(tx: Db, companyId: string, subjectId: string): Promise<void> {
  const rows = await tx.query<{ employee_id: string }>(
    `SELECT c.employee_id
       FROM employee_credential c
       JOIN employee e ON e.id = c.employee_id AND e.company_id = c.company_id
      WHERE c.company_id = $1 AND e.role = 'manager' AND e.deactivated_at IS NULL AND e.id <> $2
        AND c.pin_credential IS NOT NULL AND c.must_set = false
      LIMIT 1`,
    [companyId, subjectId],
  );
  if (rows.length === 0) {
    throw new StaffManageError('last-manager', 'the company would be left without an active manager holding a usable PIN');
  }
}

/** Clears the verifier, count, lock and window and marks the PIN as owed; creates the row when there is none. */
async function writeOwedPin(tx: Db, companyId: string, employeeId: string, setupExpiresAt: Date | null): Promise<void> {
  const row = await lockCredentialRow(tx, companyId, employeeId);
  if (row === undefined) {
    await tx.query(
      `INSERT INTO employee_credential (employee_id, company_id, pin_credential, failed_count, locked_until, set_at, must_set, setup_expires_at)
       VALUES ($1, $2, NULL, 0, NULL, NULL, true, $3::timestamptz)`,
      [employeeId, companyId, setupExpiresAt === null ? null : setupExpiresAt.toISOString()],
    );
    return;
  }
  await tx.query(
    `UPDATE employee_credential
        SET pin_credential = NULL, set_at = NULL, failed_count = 0, locked_until = NULL, must_set = true, setup_expires_at = $3::timestamptz
      WHERE employee_id = $1 AND company_id = $2`,
    [employeeId, companyId, setupExpiresAt === null ? null : setupExpiresAt.toISOString()],
  );
}

interface Actor { readonly grant: AuthorityGrantSnapshot; readonly register: RegisterFacts; readonly now: Date }

async function journalChange(tx: Db, actor: Actor, eventId: string | null, payload: object): Promise<void> {
  const { inserted } = await append(tx, {
    eventId: asEventId(eventId ?? uuidv7()),
    companyId: actor.grant.companyId,
    locationId: actor.register.locationId,
    cashRegisterId: actor.grant.cashRegisterId,
    employeeId: actor.grant.approverEmployeeId, // §5: the actor of a manager action
    eventType: 'staff.account_changed',
    occurredAt: actor.now,
    payload,
    schemaVersion: 1,
    saftEventType: 'staff.account_changed',
    saftPredefinedBasicId: null,
  });
  if (!inserted) throw new StaffManageError('journal-not-written', 'account_changed event was not inserted');
}

/**
 * D-516 gate, after the COMMIT (D-532). `endSessionsForEmployee` records the in-memory revocation FIRST and journals the
 * `staff.signed_out` events second. If that journal flush fails the change is already committed and the sessions are
 * already dead, so the failure must not present as a failed change (a retry would find a spent grant and an
 * already-changed employee). The flush error is swallowed here; the sign-out events stay queued in the registry and are
 * written by its next `signIn` / `signOut` / `endSessionsForEmployee` / `sweepOperatorSessions` (U-A3).
 *
 * A WIRING error is the opposite case and is NOT swallowed (D-738, review M-3): the callers check the registry with
 * `assertSessionsWired` BEFORE the transaction, so a `{}` as `sessions` is refused with nothing written; and any
 * `OperatorSessionError` reaching this point is rethrown, because no session was ended and the caller must know.
 */
async function endSessionsAfterCommit(db: Db, sessions: OperatorSessionRegistry, employeeId: string, reason: 'deactivated' | 'role_changed'): Promise<void> {
  try {
    await endSessionsForEmployee(db, sessions, { employeeId, reason });
  } catch (error) {
    if (error instanceof OperatorSessionError) throw error;
    // Otherwise only the journal flush can have failed, after the revocation was recorded: see above.
    // No message is kept (it could carry driver detail).
  }
}

/** Refuses a `deps.sessions` that is not a real registry, before anything commits (D-738). */
function assertSessionsWired(deps: ManageDeps): void {
  try {
    assertOperatorSessionRegistry((deps as { sessions?: unknown } | null)?.sessions);
  } catch (error) {
    if (error instanceof OperatorSessionError) {
      throw new StaffManageError('invalid-input', 'deps.sessions is not an OperatorSessionRegistry; nothing was changed');
    }
    throw error;
  }
}

// ── role change ──────────────────────────────────────────────────────────────────────────────────────────────

export interface ChangeRoleInput extends ManageInput {
  readonly newRole: EmployeeRole;
}

/**
 * Staff ↔ manager (§6.1, B2). Needs a `staff.manage` grant bound to `{ change: 'role_changed', subjectEmployeeId,
 * newRole }`. Promotion forces a new PIN (`must_set`, window opened, `pin_reset_started` journalled after
 * `role_changed`); a demotion of an active manager is refused `last-manager` when no other usable manager remains.
 * Ends the subject's operator sessions after the commit (reason `role_changed`). Returns the new record.
 */
export async function changeEmployeeRole(db: Db, deps: ManageDeps, input: ChangeRoleInput): Promise<Employee> {
  return changeEmployeeRoleAt(db, deps, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — with an explicit clock. Not in the barrel (D-499 g). */
export async function changeEmployeeRoleAt(db: Db, deps: ManageDeps, input: ChangeRoleInput & { readonly now: Date }): Promise<Employee> {
  const companyId = uuid(input.companyId, 'companyId');
  const employeeId = uuid(input.employeeId, 'employeeId');
  const eventId = uuid(input.eventId, 'eventId');
  if (input.newRole !== 'staff' && input.newRole !== 'manager') throw new StaffManageError('invalid-input', 'newRole must be staff or manager');
  assertNow(input.now);
  assertSessionsWired(deps);
  const grant = grantAtIngress(input.authority, { companyId, eventId, bind: expectedBind('role_changed', employeeId, input.newRole) });
  const { now, newRole } = input;

  await db.transaction(async (tx) => {
    const managers = await lockActiveManagers(tx, companyId);
    const register = await registerFacts(tx, grant);
    const subject = await lockSubject(tx, companyId, employeeId);
    await spendInTx(tx, now, grant, register);
    if (subject.deactivated_at !== null) throw new StaffManageError('employee-deactivated', 'a deactivated employee cannot be changed');
    if (subject.role === newRole) throw new StaffManageError('role-unchanged', `${employeeId} already has role ${newRole}`);
    if (subject.role === 'manager' && managers.includes(employeeId)) await assertAnotherUsableManager(tx, companyId, employeeId);

    await tx.query('UPDATE employee SET role = $3 WHERE id = $1 AND company_id = $2', [employeeId, companyId, newRole]);
    const actor: Actor = { grant, register, now };
    await journalChange(tx, actor, eventId, { change: 'role_changed', subjectEmployeeId: employeeId, fromRole: subject.role, toRole: newRole });
    if (newRole === 'manager') {
      // Promotion forces a new 6-digit PIN (§6.1): any old verifier (a staff PIN may be 4 digits) is dropped.
      await writeOwedPin(tx, companyId, employeeId, new Date(now.getTime() + PIN_SETUP_WINDOW_MS));
      await journalChange(tx, actor, null, { change: 'pin_reset_started', subjectEmployeeId: employeeId });
    }
  });
  // D-516: a role change ends the subject's sessions. After the commit; the revocation is recorded before the flush.
  await endSessionsAfterCommit(db, deps.sessions, employeeId, 'role_changed');
  const updated = await getEmployee(db, companyId, employeeId);
  if (updated === null) throw new StaffManageError('unknown-employee', `${employeeId} is not in company ${companyId}`);
  return updated;
}

// ── deactivation ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Deactivates an employee (one-way, D-453/D-463; the row stays — signed transactions and the SAF-T export refer to
 * it). Needs a `staff.manage` grant bound to `{ change: 'deactivated', subjectEmployeeId }`. Deletes the verifier,
 * count, lock and window; journals `deactivated`; ends the employee's sessions after the commit (reason
 * `deactivated`, D-516). An already-deactivated employee is refused `employee-deactivated` and the grant is not spent.
 * Deactivating an active manager is refused `last-manager` unless another usable manager remains.
 */
export async function deactivateEmployee(db: Db, deps: ManageDeps, input: ManageInput): Promise<Employee> {
  return deactivateEmployeeAt(db, deps, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — with an explicit clock. Not in the barrel (D-499 g). */
export async function deactivateEmployeeAt(db: Db, deps: ManageDeps, input: ManageInput & { readonly now: Date }): Promise<Employee> {
  const companyId = uuid(input.companyId, 'companyId');
  const employeeId = uuid(input.employeeId, 'employeeId');
  const eventId = uuid(input.eventId, 'eventId');
  assertNow(input.now);
  assertSessionsWired(deps);
  const grant = grantAtIngress(input.authority, { companyId, eventId, bind: expectedBind('deactivated', employeeId) });
  const { now } = input;

  await db.transaction(async (tx) => {
    const managers = await lockActiveManagers(tx, companyId);
    const register = await registerFacts(tx, grant);
    const subject = await lockSubject(tx, companyId, employeeId);
    await spendInTx(tx, now, grant, register);
    if (subject.deactivated_at !== null) throw new StaffManageError('employee-deactivated', 'the employee is already deactivated');
    if (subject.role === 'manager' && managers.includes(employeeId)) await assertAnotherUsableManager(tx, companyId, employeeId);

    await tx.query('UPDATE employee SET deactivated_at = now() WHERE id = $1 AND company_id = $2 AND deactivated_at IS NULL', [employeeId, companyId]);
    // "Verifier deleted" (§6.1): the row is kept (FK, history) but holds no credential and owes none.
    const credential = await lockCredentialRow(tx, companyId, employeeId);
    if (credential !== undefined) await writeOwedPin(tx, companyId, employeeId, null);
    await journalChange(tx, { grant, register, now }, eventId, { change: 'deactivated', subjectEmployeeId: employeeId });
  });
  // D-516 MERGE-QUEUE GATE: every deactivation ends the employee's sessions.
  await endSessionsAfterCommit(db, deps.sessions, employeeId, 'deactivated');
  const updated = await getEmployee(db, companyId, employeeId);
  if (updated === null) throw new StaffManageError('unknown-employee', `${employeeId} is not in company ${companyId}`);
  return updated;
}

// ── PIN reset (manager) and self-set (employee) ──────────────────────────────────────────────────────────────

/**
 * A manager starts a PIN reset (§6.1): clears the verifier, count and lock, sets `must_set` and a 10-minute
 * `setup_expires_at`, journals `pin_reset_started`. The manager never sees or types the employee's PIN. Needs a grant
 * bound to `{ change: 'pin_reset_started', subjectEmployeeId }`. Also how a brand-new employee gets a first PIN.
 */
export async function startPinReset(db: Db, input: ManageInput): Promise<{ readonly setupExpiresAt: Date }> {
  return startPinResetAt(db, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — with an explicit clock. Not in the barrel (D-499 g). */
export async function startPinResetAt(db: Db, input: ManageInput & { readonly now: Date }): Promise<{ readonly setupExpiresAt: Date }> {
  const companyId = uuid(input.companyId, 'companyId');
  const employeeId = uuid(input.employeeId, 'employeeId');
  const eventId = uuid(input.eventId, 'eventId');
  assertNow(input.now);
  const grant = grantAtIngress(input.authority, { companyId, eventId, bind: expectedBind('pin_reset_started', employeeId) });
  const { now } = input;
  const setupExpiresAt = new Date(now.getTime() + PIN_SETUP_WINDOW_MS);

  await db.transaction(async (tx) => {
    await lockActiveManagers(tx, companyId);
    const register = await registerFacts(tx, grant);
    const subject = await lockSubject(tx, companyId, employeeId);
    await spendInTx(tx, now, grant, register);
    if (subject.deactivated_at !== null) throw new StaffManageError('employee-deactivated', 'a deactivated employee cannot be reset');
    await writeOwedPin(tx, companyId, employeeId, setupExpiresAt);
    await journalChange(tx, { grant, register, now }, eventId, { change: 'pin_reset_started', subjectEmployeeId: employeeId });
  });
  return { setupExpiresAt };
}

export interface SetOwnPinInput {
  readonly companyId: string;
  readonly employeeId: string;
  readonly pin: string;
  readonly confirmation: string;
  readonly pepper: PepperPort;
}

/** `ok: false` is a PIN the policy refused (the till re-prompts); a refused CALL throws `StaffManageError`. */
export type SetPinResult = { readonly ok: true } | { readonly ok: false; readonly refusal: PinPolicyRefusal };

/**
 * The employee types a new PIN twice inside the window a manager's reset (or a promotion) opened (§6.1). The
 * window is the authority: refused `no-pending-setup` when no PIN is owed, `setup-window-closed` after it ended (a
 * new reset is needed). Policy as the employee's CURRENT role (managers: exactly six digits). Hashing happens before
 * the transaction; a refused PIN or an unavailable pepper writes nothing. Journals `pin_set` (`employee_id` = subject).
 */
export async function setOwnPin(db: Db, input: SetOwnPinInput): Promise<SetPinResult> {
  return setOwnPinAt(db, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — with an explicit clock. Not in the barrel (D-499 g). */
export async function setOwnPinAt(db: Db, input: SetOwnPinInput & { readonly now: Date }): Promise<SetPinResult> {
  const companyId = uuid(input.companyId, 'companyId');
  const employeeId = uuid(input.employeeId, 'employeeId');
  assertNow(input.now);
  const { now, pepper } = input;

  const [employee] = await db.query<{ role: EmployeeRole; deactivated_at: unknown }>(
    'SELECT role, deactivated_at FROM employee WHERE id = $1 AND company_id = $2',
    [employeeId, companyId],
  );
  if (employee === undefined) throw new StaffManageError('unknown-employee', `${employeeId} is not in company ${companyId}`);
  if (employee.deactivated_at !== null) throw new StaffManageError('employee-deactivated', 'a deactivated employee cannot set a PIN');
  const made = await hashNewPin({ pin: input.pin, confirmation: input.confirmation, role: employee.role, companyId, employeeId }, pepper);
  if (!made.ok) return { ok: false, refusal: made.refusal };
  const encoded = encodePinCredential(made.credential);

  await db.transaction(async (tx) => {
    const subject = await lockSubject(tx, companyId, employeeId);
    if (subject.deactivated_at !== null) throw new StaffManageError('employee-deactivated', 'a deactivated employee cannot set a PIN');
    if (subject.role !== employee.role) throw new StaffManageError('invalid-input', 'the role changed while the PIN was being set; try again');
    const row = await tx.query<{ must_set: boolean; setup_expires_at: Date | string | null }>(
      'SELECT must_set, setup_expires_at FROM employee_credential WHERE employee_id = $1 AND company_id = $2 FOR UPDATE',
      [employeeId, companyId],
    );
    const credential = row[0];
    if (credential === undefined || !credential.must_set) throw new StaffManageError('no-pending-setup', 'no PIN is owed; a manager must start a reset');
    if (credential.setup_expires_at === null || new Date(credential.setup_expires_at).getTime() <= now.getTime()) {
      throw new StaffManageError('setup-window-closed', 'the setup window has ended; a manager must start a new reset');
    }
    await tx.query(
      `UPDATE employee_credential
          SET pin_credential = $3, set_at = $4::timestamptz, must_set = false, setup_expires_at = NULL, failed_count = 0, locked_until = NULL
        WHERE employee_id = $1 AND company_id = $2`,
      [employeeId, companyId, encoded, now.toISOString()],
    );
    await appendAccountChanged(tx, { companyId, employeeId, locationId: null, cashRegisterId: null, occurredAt: now, payload: { change: 'pin_set', subjectEmployeeId: employeeId } });
  });
  return { ok: true };
}

// ── own PIN change ───────────────────────────────────────────────────────────────────────────────────────────

export interface ChangeOwnPinInput {
  /** The signed-in operator (U-A3). The employee whose PIN changes is the context's, never a value the caller sends. */
  readonly requestedBy: OperatorContext;
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly currentPin: string;
  readonly pin: string;
  readonly confirmation: string;
}

export type ChangeOwnPinResult =
  | SetPinResult
  | { readonly ok: false; readonly refusal: 'wrong_current_pin' }
  | { readonly ok: false; readonly refusal: 'locked'; readonly lockedUntil: Date }
  | { readonly ok: false; readonly refusal: 'throttled'; readonly retryAfterMs: number };

/**
 * Own-PIN change (§6.1): the CURRENT PIN is verified through `verifyEmployeePin` (so counters and escalating locks
 * apply — a wrong current PIN counts like any wrong PIN), then the new PIN replaces it. The employee is the live
 * operator context's (`attributionFrom`, checked before any attempt is spent). The new PIN is checked for policy
 * BEFORE the current one is verified, so a bad new PIN costs no attempt. Journals `pin_set`.
 * Exposure only through a reviewed route unit meeting PLAN-AUTH-UNITS §5 (D-499 (h) is retired, D-582).
 */
export async function changeOwnPin(db: Db, deps: ManageDeps & { readonly pepper: PepperPort }, input: ChangeOwnPinInput): Promise<ChangeOwnPinResult> {
  return changeOwnPinAt(db, deps, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — with an explicit clock. Not in the barrel (D-499 g). */
export async function changeOwnPinAt(
  db: Db,
  deps: ManageDeps & { readonly pepper: PepperPort },
  input: ChangeOwnPinInput & { readonly now: Date },
): Promise<ChangeOwnPinResult> {
  const companyId = uuid(input.companyId, 'companyId');
  const cashRegisterId = uuid(input.cashRegisterId, 'cashRegisterId');
  assertNow(input.now);
  const { now } = input;
  // Throws OperatorSessionError for a look-alike, an ended or idle session, or another company/register.
  const { employeeId } = attributionFrom(deps.sessions, input.requestedBy, { companyId, cashRegisterId });

  const [employee] = await db.query<{ role: EmployeeRole; deactivated_at: unknown }>(
    'SELECT role, deactivated_at FROM employee WHERE id = $1 AND company_id = $2',
    [employeeId, companyId],
  );
  if (employee === undefined || employee.deactivated_at !== null) throw new StaffManageError('employee-deactivated', 'the operator is not an active employee');
  const made = await hashNewPin({ pin: input.pin, confirmation: input.confirmation, role: employee.role, companyId, employeeId }, deps.pepper);
  if (!made.ok) return { ok: false, refusal: made.refusal };
  const encoded = encodePinCredential(made.credential);

  const verdict = await verifyEmployeePinAt(db, { companyId, employeeId, pin: input.currentPin, registerId: cashRegisterId, pepper: deps.pepper, now });
  if (!verdict.ok) {
    if (verdict.reason === 'locked') return { ok: false, refusal: 'locked', lockedUntil: verdict.lockedUntil };
    if (verdict.reason === 'throttled') return { ok: false, refusal: 'throttled', retryAfterMs: verdict.retryAfterMs };
    return { ok: false, refusal: 'wrong_current_pin' };
  }

  await db.transaction(async (tx) => {
    // Employee row first, credential second: the order every writer here and `verifyEmployeePinAt` use (D-531; deadlock behaviour PG17-unproven).
    const subject = await lockSubject(tx, companyId, employeeId);
    const row = await lockCredentialRow(tx, companyId, employeeId);
    // A reset or deactivation between the verify and here wins: the credential is no longer the one that verified.
    if (row === undefined || row.pin_credential === null || row.must_set || subject.deactivated_at !== null || subject.role !== employee.role) {
      throw new StaffManageError('invalid-input', 'the account changed while the PIN was being changed; try again');
    }
    await tx.query(
      'UPDATE employee_credential SET pin_credential = $3, set_at = $4::timestamptz, failed_count = 0, locked_until = NULL WHERE employee_id = $1 AND company_id = $2',
      [employeeId, companyId, encoded, now.toISOString()],
    );
    await appendAccountChanged(tx, { companyId, employeeId, locationId: null, cashRegisterId, occurredAt: now, payload: { change: 'pin_set', subjectEmployeeId: employeeId } });
  });
  return { ok: true };
}

// ── clear a lock ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Clears a lock (§2.1, §6.1): resets `failed_count` and `locked_until`, journals `unlocked` with the approving manager
 * as the event's employee. Needs a grant bound to `{ change: 'unlocked', subjectEmployeeId }`. A manager cannot clear
 * their OWN lock (`self-clear`; a locked manager waits or uses the host-only recover). When there is nothing to clear
 * it returns `{ cleared: false }`, writes nothing and does NOT spend the grant.
 */
export async function clearEmployeeLock(db: Db, input: ManageInput): Promise<{ readonly cleared: boolean }> {
  return clearEmployeeLockAt(db, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — with an explicit clock. Not in the barrel (D-499 g). */
export async function clearEmployeeLockAt(db: Db, input: ManageInput & { readonly now: Date }): Promise<{ readonly cleared: boolean }> {
  const companyId = uuid(input.companyId, 'companyId');
  const employeeId = uuid(input.employeeId, 'employeeId');
  const eventId = uuid(input.eventId, 'eventId');
  assertNow(input.now);
  const grant = grantAtIngress(input.authority, { companyId, eventId, bind: expectedBind('unlocked', employeeId) });
  if (grant.approverEmployeeId === employeeId) throw new StaffManageError('self-clear', 'a manager cannot clear their own lock');
  const { now } = input;

  return db.transaction(async (tx) => {
    await lockActiveManagers(tx, companyId);
    const register = await registerFacts(tx, grant);
    await lockSubject(tx, companyId, employeeId);
    const row = await lockCredentialRow(tx, companyId, employeeId);
    if (row === undefined || (row.failed_count === 0 && row.locked_until === null)) return { cleared: false } as const;
    await spendInTx(tx, now, grant, register);
    await tx.query('UPDATE employee_credential SET failed_count = 0, locked_until = NULL WHERE employee_id = $1 AND company_id = $2', [employeeId, companyId]);
    await journalChange(tx, { grant, register, now }, eventId, { change: 'unlocked', subjectEmployeeId: employeeId });
    return { cleared: true } as const;
  });
}
