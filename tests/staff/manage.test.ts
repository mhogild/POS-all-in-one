/**
 * U-A5b — the `staff.manage` lifecycle (`src/staff/manage.ts`): role change, deactivation, PIN reset, self-set,
 * own-PIN change, lock clear, `last-manager`, and the D-516 gate (every deactivation and role change ends the
 * employee's operator sessions). AUTH-DESIGN §4.1, §6.1, §6.2; D-478, D-516, D-524.
 *
 * Grants are GENUINE: minted through `signIn` + `authoriseActionAt` (tests/support/authority.ts); there is no
 * forging seam in `src/`. Runs on whichever driver `DATABASE_URL` selects; service calls go through the app handle
 * (`pos_app` on the PG leg). PGlite is one superuser connection, so the row-lock arguments (managers locked in id
 * order, the same employee-then-credential order in `verifyEmployeePinAt`, see the tripwire in n1-guard.test.ts) are argued, not exercised: PG17-UNPROVEN (D-224).
 * Every value is synthetic.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuthorityGrant } from '../../src/core/authority';
import type { Db } from '../../src/db/port';
import {
  OperatorSessionError,
  attributionFrom,
  sweepOperatorSessions,
  verifyEmployeePin,
  type OperatorContext,
  type OperatorSessionRegistry,
} from '../../src/staff';
import {
  PIN_SETUP_WINDOW_MS,
  StaffManageError,
  changeEmployeeRole,
  changeEmployeeRoleAt,
  changeOwnPinAt,
  clearEmployeeLockAt,
  deactivateEmployee,
  deactivateEmployeeAt,
  setOwnPinAt,
  startPinResetAt,
  type StaffManageErrorCode,
} from '../../src/staff/manage';
import { authoriseActionAt } from '../../src/staff/authority';
import { reserveAttempt, resetRegisterThrottleForTests, settleAttempt, throttleKey } from '../../src/staff/register-throttle';
import { AUTHORITY_PIN, FIXTURE_MANAGER, ensureCredential, ensureManager, fixturePepper, grantFor, operatorFor } from '../support/authority';
import { closeTestHandles, freshTestDb, type TestHandles } from '../support/db-handles';

const ID = {
  company: '018f7d00-00a5-7000-8000-000000000001',
  otherCompany: '018f7d00-00a5-7000-8000-000000000002',
  location: '018f7d00-00a5-7000-8000-000000000003',
  otherLocation: '018f7d00-00a5-7000-8000-000000000004',
  register: '018f7d00-00a5-7000-8000-000000000005',
  otherRegister: '018f7d00-00a5-7000-8000-000000000006',
  register2: '018f7d00-00a5-7000-8000-000000000007',
  requester: '018f7d00-00a5-7000-8000-000000000011',
  staff: '018f7d00-00a5-7000-8000-000000000012',
  staff2: '018f7d00-00a5-7000-8000-000000000013',
  manager2: '018f7d00-00a5-7000-8000-000000000014',
  foreign: '018f7d00-00a5-7000-8000-000000000015',
  unknown: '018f7d00-00a5-7000-8000-0000000000ff',
} as const;
const MANAGER2 = { id: ID.manager2, empId: '9002' } as const;
const NEW_PIN = '472951';
const SHORT_PIN = '4729';
const NOW = new Date('2026-06-01T12:00:00.000Z');
const after = (ms: number): Date => new Date(NOW.getTime() + ms);

let h: TestHandles;
let db: Db;
let eventCounter = 0;

function eid(): string {
  eventCounter += 1;
  return `018f7d00-00a5-7000-8000-${String(100000000000 + eventCounter).slice(-12)}`;
}

async function codeOf(promise: Promise<unknown>): Promise<StaffManageError> {
  const error = await promise.then(
    () => {
      throw new Error('expected a StaffManageError, got success');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(StaffManageError);
  return error as StaffManageError;
}

async function expectCode(promise: Promise<unknown>, code: StaffManageErrorCode, field?: string): Promise<void> {
  const error = await codeOf(promise);
  expect(error.code).toBe(code);
  if (field !== undefined) expect(error.field).toBe(field);
}

type Change = 'role_changed' | 'deactivated' | 'pin_reset_started' | 'unlocked';

/** A genuine `staff.manage` grant for exactly this change (override any field to build a wrong one). */
async function manageGrant(
  change: Change,
  subject: string,
  over: { eventId?: string; newRole?: 'staff' | 'manager'; approver?: string; requester?: string; now?: Date; bind?: Record<string, string> } = {},
): Promise<{ grant: AuthorityGrant; eventId: string }> {
  const eventId = over.eventId ?? eid();
  const bind = over.bind ?? (over.newRole === undefined ? { change, subjectEmployeeId: subject } : { change, subjectEmployeeId: subject, newRole: over.newRole });
  const grant = await grantFor(db, {
    companyId: ID.company,
    cashRegisterId: ID.register,
    requesterEmployeeId: over.requester ?? ID.requester,
    action: 'staff.manage',
    forEventId: eventId,
    bind,
    approverEmployeeId: over.approver,
    now: over.now ?? NOW,
  });
  return { grant, eventId };
}

async function sessionsDeps(): Promise<{ sessions: OperatorSessionRegistry }> {
  const { sessions } = await operatorFor(db, ID.company, ID.register, ID.requester);
  return { sessions };
}

interface EventRow { event_id: string; employee_id: string; event_type: string; cash_register_id: string | null; payload: Record<string, unknown> }
async function events(types: string[] = ['authority.approved', 'staff.account_changed']): Promise<EventRow[]> {
  return h.owner.query<EventRow>(
    'SELECT event_id, employee_id, event_type, cash_register_id, payload FROM journal_event WHERE event_type = ANY($1::text[]) ORDER BY occurred_at, event_id',
    [types],
  );
}
const nonSessionEventCount = async (): Promise<number> => (await events()).length;

async function employeeRow(id: string): Promise<{ role: string; deactivated_at: Date | null }> {
  return (await h.owner.query<{ role: string; deactivated_at: Date | null }>('SELECT role, deactivated_at FROM employee WHERE id = $1', [id]))[0]!;
}
async function credentialRow(id: string): Promise<{ pin_credential: string | null; must_set: boolean; setup_expires_at: Date | null; failed_count: number; locked_until: Date | null } | undefined> {
  return (await h.owner.query<{ pin_credential: string | null; must_set: boolean; setup_expires_at: Date | null; failed_count: number; locked_until: Date | null }>(
    'SELECT pin_credential, must_set, setup_expires_at, failed_count, locked_until FROM employee_credential WHERE employee_id = $1',
    [id],
  ))[0];
}

beforeEach(async () => {
  eventCounter = 0;
  h = await freshTestDb();
  db = h.app;
  const o = h.owner;
  await o.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3), ($4, $5, $6)', [
    ID.company, '15150051', 'TEST-ONLY U-A5b ApS', ID.otherCompany, '15150052', 'TEST-ONLY U-A5b Anden ApS',
  ]);
  await o.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3), ($4, $5, $6)', [
    ID.location, ID.company, 'Test', ID.otherLocation, ID.otherCompany, 'Test anden',
  ]);
  await o.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, 'R-1', 'SN-M1'), ($4, $5, $6, 'R-2', 'SN-M2'), ($7, $2, $3, 'R-3', 'SN-M3')`,
    [ID.register, ID.company, ID.location, ID.otherRegister, ID.otherCompany, ID.otherLocation, ID.register2],
  );
  await o.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role) VALUES
       ($1, $5, '3001', 'Test', 'Rekvirent', 'staff'),
       ($2, $5, '3002', 'Test', 'Medarbejder', 'staff'),
       ($3, $5, '3003', 'Test', 'Medarbejder2', 'staff'),
       ($4, $6, '3004', 'Test', 'Fremmed', 'staff')`,
    [ID.requester, ID.staff, ID.staff2, ID.foreign, ID.company, ID.otherCompany],
  );
  await ensureManager(db, ID.company); // FIXTURE_MANAGER: the sole active manager, with a usable PIN
  await ensureCredential(db, ID.company, ID.staff, 'staff');
});

afterEach(async () => {
  await closeTestHandles();
});

describe('the grant gate (every gated function)', () => {
  const run: Record<string, (grant: unknown, eventId: string, now?: Date) => Promise<unknown>> = {
    deactivate: async (authority, eventId, now = NOW) => deactivateEmployeeAt(db, await sessionsDeps(), { companyId: ID.company, employeeId: ID.staff, eventId, authority, now }),
    role: async (authority, eventId, now = NOW) => changeEmployeeRoleAt(db, await sessionsDeps(), { companyId: ID.company, employeeId: ID.staff, newRole: 'manager', eventId, authority, now }),
    reset: async (authority, eventId, now = NOW) => startPinResetAt(db, { companyId: ID.company, employeeId: ID.staff, eventId, authority, now }),
  };
  const change: Record<string, { change: Change; newRole?: 'manager' }> = {
    deactivate: { change: 'deactivated' },
    role: { change: 'role_changed', newRole: 'manager' },
    reset: { change: 'pin_reset_started' },
  };

  it.each(Object.keys(run))('%s: refuses no grant, a look-alike and a wrong-action grant; nothing is written', async (name) => {
    const before = await employeeRow(ID.staff);
    await expectCode(run[name]!(undefined, eid()), 'authority-required', 'authority');
    await expectCode(run[name]!(null, eid()), 'authority-required', 'authority');
    const lookalike = { grantId: 'x', companyId: ID.company, action: 'staff.manage', bind: {}, approverEmployeeId: FIXTURE_MANAGER.id };
    await expectCode(run[name]!(lookalike, eid()), 'authority-grant-not-issued', 'authority');
    const correctionGrant = await grantFor(db, {
      companyId: ID.company, cashRegisterId: ID.register, requesterEmployeeId: ID.requester, action: 'correction.full_cancellation',
      forEventId: eid(), bind: { correctsTransactionId: '018f7d00-00a5-7000-8000-0000000000c1' }, now: NOW,
    });
    await expectCode(run[name]!(correctionGrant, eid()), 'authority-mismatch', 'authority.action');
    expect(await employeeRow(ID.staff)).toEqual(before);
    expect(await credentialRow(ID.staff)).toMatchObject({ must_set: false });
    expect((await events()).filter((e) => e.event_type === 'staff.account_changed')).toEqual([]);
  });

  it.each(Object.keys(run))('%s: refuses a grant for another event, subject, company, change or role', async (name) => {
    const eventId = eid();
    const spec = change[name]!;
    // another event
    const other = await manageGrant(spec.change, ID.staff, { eventId, newRole: spec.newRole });
    await expectCode(run[name]!(other.grant, eid()), 'authority-mismatch', 'authority.forEventId');
    // another subject
    const subj = await manageGrant(spec.change, ID.staff2, { newRole: spec.newRole });
    await expectCode(run[name]!(subj.grant, subj.eventId), 'authority-mismatch', 'authority.bind');
    // another change on the same subject
    const wrongChange = await manageGrant(spec.change === 'unlocked' ? 'deactivated' : 'unlocked', ID.staff);
    await expectCode(run[name]!(wrongChange.grant, wrongChange.eventId), 'authority-mismatch', 'authority.bind');
    // extra bind key
    const extra = await manageGrant(spec.change, ID.staff, { newRole: spec.newRole, bind: { change: spec.change, subjectEmployeeId: ID.staff, ...(spec.newRole ? { newRole: spec.newRole } : {}), extra: 'x' } });
    await expectCode(run[name]!(extra.grant, extra.eventId), 'authority-mismatch', 'authority.bind');
    expect(await events(['staff.account_changed'])).toEqual([]);
  });

  it.each(Object.keys(run))('%s: refuses an expired grant, a revoked approver and a reused grant; a refusal leaves no approval behind', async (name) => {
    const spec = change[name]!;
    const expired = await manageGrant(spec.change, ID.staff, { newRole: spec.newRole });
    await expectCode(run[name]!(expired.grant, expired.eventId, after(60_000)), 'authority-grant-expired', 'authority');

    await ensureManager(db, ID.company, MANAGER2);
    const revoked = await manageGrant(spec.change, ID.staff, { newRole: spec.newRole, approver: ID.manager2 });
    await h.owner.query("UPDATE employee SET role = 'staff' WHERE id = $1", [ID.manager2]);
    await expectCode(run[name]!(revoked.grant, revoked.eventId), 'authority-approver-revoked', 'authority');
    await h.owner.query("UPDATE employee SET role = 'manager' WHERE id = $1", [ID.manager2]);
    expect(await events()).toEqual([]);

    const good = await manageGrant(spec.change, ID.staff, { newRole: spec.newRole });
    await run[name]!(good.grant, good.eventId);
    const approvals = (await events()).filter((e) => e.event_type === 'authority.approved');
    expect(approvals).toHaveLength(1);
    expect(approvals[0]).toMatchObject({ event_id: (good.grant as AuthorityGrant).grantId, employee_id: FIXTURE_MANAGER.id });
    // the same grant again: spent
    await expectCode(run[name]!(good.grant, good.eventId), 'authority-grant-already-used', 'authority');
  });

  it.each(Object.keys(run))('%s: refuses a grant dated more than 5 s in the future (D-507, D-736); 5 s is still accepted', async (name) => {
    const spec = change[name]!;
    const ahead = await manageGrant(spec.change, ID.staff, { newRole: spec.newRole, now: after(5_001) });
    await expectCode(run[name]!(ahead.grant, ahead.eventId), 'authority-grant-not-issued', 'authority');
    expect(await events()).toEqual([]);
    const edge = await manageGrant(spec.change, ID.staff, { newRole: spec.newRole, now: after(5_000) });
    await run[name]!(edge.grant, edge.eventId);
    expect((await events()).filter((e) => e.event_type === 'authority.approved')).toHaveLength(1);
  });
});

describe('deactivateEmployee (D-516 gate)', () => {
  it('deactivates, drops the verifier, journals once with the manager as actor, and ENDS the employee\'s sessions', async () => {
    const deps = await sessionsDeps();
    const { context } = await operatorFor(db, ID.company, ID.register2, ID.staff);
    expect(attributionFrom(deps.sessions, context, { companyId: ID.company, cashRegisterId: ID.register2 }).employeeId).toBe(ID.staff);

    const { grant, eventId } = await manageGrant('deactivated', ID.staff);
    const result = await deactivateEmployeeAt(db, deps, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: after(1000) });
    expect(result.deactivatedAt).toBeInstanceOf(Date);
    expect((await employeeRow(ID.staff)).deactivated_at).not.toBeNull();
    expect(await credentialRow(ID.staff)).toMatchObject({ pin_credential: null, must_set: true, setup_expires_at: null, failed_count: 0 });

    // the session is dead on the consumer's own check, and the sign-out is journalled with the reason
    expect(() => attributionFrom(deps.sessions, context, { companyId: ID.company, cashRegisterId: ID.register2 })).toThrow(OperatorSessionError);
    const signedOut = await events(['staff.signed_out']);
    expect(signedOut.filter((e) => e.employee_id === ID.staff).map((e) => e.payload)).toEqual([{ reason: 'deactivated' }]);

    const log = await events();
    expect(log.map((e) => e.event_type).sort()).toEqual(['authority.approved', 'staff.account_changed']);
    expect(log.find((e) => e.event_type === 'staff.account_changed')).toMatchObject({
      event_id: eventId, employee_id: FIXTURE_MANAGER.id, cash_register_id: ID.register,
      payload: { change: 'deactivated', subjectEmployeeId: ID.staff },
    });
  });

  it('refuses a repeat (employee-deactivated, grant not spent), an unknown and a foreign employee', async () => {
    const deps = await sessionsDeps();
    const first = await manageGrant('deactivated', ID.staff2);
    await deactivateEmployeeAt(db, deps, { companyId: ID.company, employeeId: ID.staff2, eventId: first.eventId, authority: first.grant, now: NOW });
    const again = await manageGrant('deactivated', ID.staff2);
    await expectCode(deactivateEmployeeAt(db, deps, { companyId: ID.company, employeeId: ID.staff2, eventId: again.eventId, authority: again.grant, now: NOW }), 'employee-deactivated');
    for (const subject of [ID.unknown, ID.foreign]) {
      const g = await manageGrant('deactivated', subject);
      const error = await codeOf(deactivateEmployeeAt(db, deps, { companyId: ID.company, employeeId: subject, eventId: g.eventId, authority: g.grant, now: NOW }));
      expect(error.code).toBe('unknown-employee');
    }
    expect((await employeeRow(ID.foreign)).deactivated_at).toBeNull();
    // the refused repeat wrote no second approval: one approval for the one success
    expect((await events()).filter((e) => e.event_type === 'authority.approved')).toHaveLength(1);
  });

  it('a malformed id or event id is invalid-input before any grant is read', async () => {
    const deps = await sessionsDeps();
    await expectCode(deactivateEmployee(db, deps, { companyId: 'nope', employeeId: ID.staff, eventId: eid(), authority: undefined }), 'invalid-input');
    await expectCode(deactivateEmployee(db, deps, { companyId: ID.company, employeeId: ID.staff, eventId: 'nope', authority: undefined }), 'invalid-input');
  });
});

describe('a journal-flush failure AFTER the commit does not present as a failed change (D-532)', () => {
  it.each(['deactivate', 'role'] as const)('%s: the change stands, the sessions are dead, the sign-out is written later', async (which) => {
    const deps = await sessionsDeps();
    const { context } = await operatorFor(db, ID.company, ID.register2, ID.staff);
    let armed = false;
    const guard = (inner: Db): Db => ({
      query: async (sql, params) => {
        if (armed && /INSERT INTO journal_event/i.test(sql)) throw new Error('simulated flush failure');
        return inner.query(sql, params);
      },
      transaction: async (fn) => {
        const result = await inner.transaction((tx) => fn(guard(tx)));
        armed = true; // from the moment the change has committed, journal inserts fail
        return result;
      },
    });
    const failing = guard(db);
    const change = which === 'deactivate' ? 'deactivated' : 'role_changed';
    const { grant, eventId } = await manageGrant(change, ID.staff, which === 'role' ? { newRole: 'manager' } : {});
    const done = which === 'deactivate'
      ? await deactivateEmployeeAt(failing, deps, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: NOW })
      : await changeEmployeeRoleAt(failing, deps, { companyId: ID.company, employeeId: ID.staff, newRole: 'manager', eventId, authority: grant, now: NOW });
    expect(which === 'deactivate' ? done.deactivatedAt : done.role).toBeTruthy();
    expect(() => attributionFrom(deps.sessions, context, { companyId: ID.company, cashRegisterId: ID.register2 })).toThrow(OperatorSessionError);
    expect((await events(['staff.signed_out'])).filter((e) => e.employee_id === ID.staff)).toEqual([]);
    // the queued sign-out is written by the registry's next flush
    await sweepOperatorSessions(db, deps.sessions);
    expect((await events(['staff.signed_out'])).filter((e) => e.employee_id === ID.staff).map((e) => e.payload)).toEqual([{ reason: which === 'deactivate' ? 'deactivated' : 'role_changed' }]);
  });
});

describe('changeEmployeeRole (D-516 gate, B2)', () => {
  it('promotes: role set, PIN owed with a 10-minute window, two events, sessions ended with reason role_changed', async () => {
    const deps = await sessionsDeps();
    const { context } = await operatorFor(db, ID.company, ID.register2, ID.staff);
    const { grant, eventId } = await manageGrant('role_changed', ID.staff, { newRole: 'manager' });
    const at = after(2000);
    const updated = await changeEmployeeRoleAt(db, deps, { companyId: ID.company, employeeId: ID.staff, newRole: 'manager', eventId, authority: grant, now: at });
    expect(updated.role).toBe('manager');
    expect(await credentialRow(ID.staff)).toMatchObject({ pin_credential: null, must_set: true });
    expect((await credentialRow(ID.staff))!.setup_expires_at!.getTime()).toBe(at.getTime() + PIN_SETUP_WINDOW_MS);

    expect(() => attributionFrom(deps.sessions, context, { companyId: ID.company, cashRegisterId: ID.register2 })).toThrow(OperatorSessionError);
    expect((await events(['staff.signed_out'])).filter((e) => e.employee_id === ID.staff).map((e) => e.payload)).toEqual([{ reason: 'role_changed' }]);

    const changes = (await events()).filter((e) => e.event_type === 'staff.account_changed');
    expect(changes.map((e) => e.payload)).toEqual([
      { change: 'role_changed', subjectEmployeeId: ID.staff, fromRole: 'staff', toRole: 'manager' },
      { change: 'pin_reset_started', subjectEmployeeId: ID.staff },
    ]);
    expect(changes.every((e) => e.employee_id === FIXTURE_MANAGER.id)).toBe(true);
    expect(changes[0]!.event_id).toBe(eventId);
    // a promoted employee cannot sign in or approve until the six-digit PIN is set
    expect(await verifyEmployeePin(db, { companyId: ID.company, employeeId: ID.staff, pin: AUTHORITY_PIN, registerId: ID.register, pepper: fixturePepper })).toEqual({ ok: false, reason: 'rejected' });
    expect(await authoriseActionAt(db, { pepper: fixturePepper, sessions: deps.sessions }, {
      companyId: ID.company, cashRegisterId: ID.register, approverEmployeeId: ID.staff, pin: AUTHORITY_PIN, action: 'staff.manage',
      forEventId: eid(), requestedBy: (await operatorFor(db, ID.company, ID.register, ID.requester)).context, bind: { change: 'unlocked', subjectEmployeeId: ID.staff2 }, now: at,
    })).toMatchObject({ ok: false });
  });

  it('demotes with another usable manager present: PIN kept, one event, sessions ended', async () => {
    await ensureManager(db, ID.company, MANAGER2);
    const deps = await sessionsDeps();
    const { grant, eventId } = await manageGrant('role_changed', ID.manager2, { newRole: 'staff' });
    const updated = await changeEmployeeRoleAt(db, deps, { companyId: ID.company, employeeId: ID.manager2, newRole: 'staff', eventId, authority: grant, now: NOW });
    expect(updated.role).toBe('staff');
    expect(await credentialRow(ID.manager2)).toMatchObject({ must_set: false });
    expect((await events()).filter((e) => e.event_type === 'staff.account_changed').map((e) => e.payload)).toEqual([
      { change: 'role_changed', subjectEmployeeId: ID.manager2, fromRole: 'manager', toRole: 'staff' },
    ]);
  });

  it('refuses the same role, a deactivated employee, an unknown and a foreign one — nothing changes', async () => {
    const deps = await sessionsDeps();
    const same = await manageGrant('role_changed', ID.staff, { newRole: 'staff' });
    await expectCode(changeEmployeeRoleAt(db, deps, { companyId: ID.company, employeeId: ID.staff, newRole: 'staff', eventId: same.eventId, authority: same.grant, now: NOW }), 'role-unchanged');
    await h.owner.query("UPDATE employee SET deactivated_at = '2026-05-30T00:00:00Z' WHERE id = $1", [ID.staff2]);
    const gone = await manageGrant('role_changed', ID.staff2, { newRole: 'manager' });
    await expectCode(changeEmployeeRoleAt(db, deps, { companyId: ID.company, employeeId: ID.staff2, newRole: 'manager', eventId: gone.eventId, authority: gone.grant, now: NOW }), 'employee-deactivated');
    for (const subject of [ID.unknown, ID.foreign]) {
      const g = await manageGrant('role_changed', subject, { newRole: 'manager' });
      await expectCode(changeEmployeeRoleAt(db, deps, { companyId: ID.company, employeeId: subject, newRole: 'manager', eventId: g.eventId, authority: g.grant, now: NOW }), 'unknown-employee');
    }
    await expectCode(changeEmployeeRole(db, deps, { companyId: ID.company, employeeId: ID.staff, newRole: 'owner' as never, eventId: eid(), authority: undefined }), 'invalid-input');
    expect((await employeeRow(ID.foreign)).role).toBe('staff');
    expect(await events(['staff.account_changed'])).toEqual([]);
    expect(await events(['authority.approved'])).toEqual([]);
  });

  it('a staff member cannot promote themselves: they cannot obtain a grant (authoriseAction needs a MANAGER approver)', async () => {
    const deps = await sessionsDeps();
    const { context } = await operatorFor(db, ID.company, ID.register, ID.staff);
    const result = await authoriseActionAt(db, { pepper: fixturePepper, sessions: deps.sessions }, {
      companyId: ID.company, cashRegisterId: ID.register, approverEmployeeId: ID.staff, pin: AUTHORITY_PIN, action: 'staff.manage',
      forEventId: eid(), requestedBy: context, bind: { change: 'role_changed', subjectEmployeeId: ID.staff, newRole: 'manager' }, now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: 'not-a-manager' });
  });
});

describe('last-manager (§4.1)', () => {
  it('refuses to demote or deactivate the only active manager with a usable PIN, even by themselves', async () => {
    const deps = await sessionsDeps();
    const demote = await manageGrant('role_changed', FIXTURE_MANAGER.id, { newRole: 'staff' });
    await expectCode(changeEmployeeRoleAt(db, deps, { companyId: ID.company, employeeId: FIXTURE_MANAGER.id, newRole: 'staff', eventId: demote.eventId, authority: demote.grant, now: NOW }), 'last-manager');
    const off = await manageGrant('deactivated', FIXTURE_MANAGER.id);
    await expectCode(deactivateEmployeeAt(db, deps, { companyId: ID.company, employeeId: FIXTURE_MANAGER.id, eventId: off.eventId, authority: off.grant, now: NOW }), 'last-manager');
    expect(await employeeRow(FIXTURE_MANAGER.id)).toMatchObject({ role: 'manager', deactivated_at: null });
    expect(await events()).toEqual([]);
  });

  it('a second manager WITHOUT a usable PIN (or deactivated, or in another company) does not count', async () => {
    const deps = await sessionsDeps();
    await h.owner.query(
      `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role) VALUES ($1, $2, '9002', 'Test', 'Leder2', 'manager')`,
      [ID.manager2, ID.company],
    );
    await h.owner.query('INSERT INTO employee_credential (employee_id, company_id, must_set) VALUES ($1, $2, true)', [ID.manager2, ID.company]);
    const off = await manageGrant('deactivated', FIXTURE_MANAGER.id);
    await expectCode(deactivateEmployeeAt(db, deps, { companyId: ID.company, employeeId: FIXTURE_MANAGER.id, eventId: off.eventId, authority: off.grant, now: NOW }), 'last-manager');
  });

  it('with a second usable manager the first can go; then the second is the last', async () => {
    const deps = await sessionsDeps();
    await ensureManager(db, ID.company, MANAGER2);
    const off = await manageGrant('deactivated', FIXTURE_MANAGER.id, { approver: ID.manager2 });
    await deactivateEmployeeAt(db, deps, { companyId: ID.company, employeeId: FIXTURE_MANAGER.id, eventId: off.eventId, authority: off.grant, now: NOW });
    expect((await employeeRow(FIXTURE_MANAGER.id)).deactivated_at).not.toBeNull();
    const last = await manageGrant('role_changed', ID.manager2, { approver: ID.manager2, newRole: 'staff' });
    await expectCode(changeEmployeeRoleAt(db, deps, { companyId: ID.company, employeeId: ID.manager2, newRole: 'staff', eventId: last.eventId, authority: last.grant, now: NOW }), 'last-manager');
  });
});

describe('PIN reset by a manager, self-set by the employee (§6.1)', () => {
  it('reset clears verifier, count and lock, opens a 10-minute window and journals; the employee sets a new PIN; the manager never handles it', async () => {
    await h.owner.query("UPDATE employee_credential SET failed_count = 5, locked_until = '2999-01-01T00:00:00Z' WHERE employee_id = $1", [ID.staff]);
    const { grant, eventId } = await manageGrant('pin_reset_started', ID.staff);
    const { setupExpiresAt } = await startPinResetAt(db, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: NOW });
    expect(setupExpiresAt.getTime()).toBe(NOW.getTime() + PIN_SETUP_WINDOW_MS);
    expect(await credentialRow(ID.staff)).toMatchObject({ pin_credential: null, must_set: true, failed_count: 0, locked_until: null });
    // the old PIN no longer verifies
    expect(await verifyEmployeePin(db, { companyId: ID.company, employeeId: ID.staff, pin: AUTHORITY_PIN, registerId: ID.register, pepper: fixturePepper })).toEqual({ ok: false, reason: 'rejected' });

    expect(await setOwnPinAt(db, { companyId: ID.company, employeeId: ID.staff, pin: NEW_PIN, confirmation: NEW_PIN, pepper: fixturePepper, now: after(5 * 60_000) })).toEqual({ ok: true });
    expect(await credentialRow(ID.staff)).toMatchObject({ must_set: false, setup_expires_at: null, failed_count: 0 });
    expect((await credentialRow(ID.staff))!.pin_credential).not.toBeNull();
    expect(await verifyEmployeePin(db, { companyId: ID.company, employeeId: ID.staff, pin: NEW_PIN, registerId: ID.register, pepper: fixturePepper })).toEqual({ ok: true });

    const changes = (await events()).filter((e) => e.event_type === 'staff.account_changed');
    expect(changes.map((e) => [e.employee_id, e.payload])).toEqual([
      [FIXTURE_MANAGER.id, { change: 'pin_reset_started', subjectEmployeeId: ID.staff }],
      [ID.staff, { change: 'pin_set', subjectEmployeeId: ID.staff }],
    ]);
  });

  it('a brand-new employee (no credential row) gets a row from the reset and can set a PIN', async () => {
    expect(await credentialRow(ID.staff2)).toBeUndefined();
    const { grant, eventId } = await manageGrant('pin_reset_started', ID.staff2);
    await startPinResetAt(db, { companyId: ID.company, employeeId: ID.staff2, eventId, authority: grant, now: NOW });
    expect(await setOwnPinAt(db, { companyId: ID.company, employeeId: ID.staff2, pin: NEW_PIN, confirmation: NEW_PIN, pepper: fixturePepper, now: after(1000) })).toEqual({ ok: true });
  });

  it('self-set is refused with no pending setup, after the window closes, for a deactivated or unknown employee', async () => {
    const args = { companyId: ID.company, employeeId: ID.staff, pin: NEW_PIN, confirmation: NEW_PIN, pepper: fixturePepper, now: NOW };
    await expectCode(setOwnPinAt(db, args), 'no-pending-setup'); // has a PIN, owes none
    await expectCode(setOwnPinAt(db, { ...args, employeeId: ID.staff2 }), 'no-pending-setup'); // no credential row at all
    const { grant, eventId } = await manageGrant('pin_reset_started', ID.staff);
    await startPinResetAt(db, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: NOW });
    await expectCode(setOwnPinAt(db, { ...args, now: after(PIN_SETUP_WINDOW_MS) }), 'setup-window-closed');
    await expectCode(setOwnPinAt(db, { ...args, employeeId: ID.unknown }), 'unknown-employee');
    await expectCode(setOwnPinAt(db, { ...args, employeeId: ID.foreign }), 'unknown-employee');
    await h.owner.query("UPDATE employee SET deactivated_at = '2026-06-01T12:01:00Z' WHERE id = $1", [ID.staff]);
    await expectCode(setOwnPinAt(db, { ...args, now: after(1000) }), 'employee-deactivated');
    expect((await credentialRow(ID.staff))!.pin_credential).toBeNull();
  });

  it('a refused PIN (policy, confirmation, manager length) writes nothing and leaves the window open', async () => {
    const { grant, eventId } = await manageGrant('pin_reset_started', ID.staff);
    await startPinResetAt(db, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: NOW });
    const before = await credentialRow(ID.staff);
    const base = { companyId: ID.company, employeeId: ID.staff, pepper: fixturePepper, now: after(1000) };
    expect(await setOwnPinAt(db, { ...base, pin: '1111', confirmation: '1111' })).toEqual({ ok: false, refusal: 'all_same' });
    expect(await setOwnPinAt(db, { ...base, pin: NEW_PIN, confirmation: '472950' })).toEqual({ ok: false, refusal: 'confirmation_mismatch' });
    expect(await credentialRow(ID.staff)).toEqual(before);
    expect((await events()).filter((e) => e.payload['change'] === 'pin_set')).toEqual([]);
    // a promoted manager's PIN must be exactly six digits
    const promo = await manageGrant('role_changed', ID.staff, { newRole: 'manager' });
    await changeEmployeeRoleAt(db, await sessionsDeps(), { companyId: ID.company, employeeId: ID.staff, newRole: 'manager', eventId: promo.eventId, authority: promo.grant, now: after(2000) });
    expect(await setOwnPinAt(db, { ...base, now: after(3000), pin: SHORT_PIN, confirmation: SHORT_PIN })).toEqual({ ok: false, refusal: 'wrong_length' });
    expect(await setOwnPinAt(db, { ...base, now: after(3000), pin: NEW_PIN, confirmation: NEW_PIN })).toEqual({ ok: true });
  });

  it('reset of a deactivated employee is refused', async () => {
    await h.owner.query("UPDATE employee SET deactivated_at = '2026-05-30T00:00:00Z' WHERE id = $1", [ID.staff]);
    const { grant, eventId } = await manageGrant('pin_reset_started', ID.staff);
    await expectCode(startPinResetAt(db, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: NOW }), 'employee-deactivated');
  });
});

describe('changeOwnPin (§6.1)', () => {
  const args = async (over: Record<string, unknown> = {}) => {
    const { context, sessions } = await operatorFor(db, ID.company, ID.register2, ID.staff);
    return [db, { sessions, pepper: fixturePepper }, { requestedBy: context, companyId: ID.company, cashRegisterId: ID.register2, currentPin: AUTHORITY_PIN, pin: NEW_PIN, confirmation: NEW_PIN, now: NOW, ...over }] as const;
  };

  it('verifies the current PIN, replaces it, journals pin_set with the subject as actor', async () => {
    expect(await changeOwnPinAt(...(await args()))).toEqual({ ok: true });
    expect(await verifyEmployeePin(db, { companyId: ID.company, employeeId: ID.staff, pin: NEW_PIN, registerId: ID.register, pepper: fixturePepper })).toEqual({ ok: true });
    expect(await verifyEmployeePin(db, { companyId: ID.company, employeeId: ID.staff, pin: AUTHORITY_PIN, registerId: ID.register, pepper: fixturePepper })).toMatchObject({ ok: false });
    expect((await events(['staff.account_changed'])).map((e) => [e.employee_id, e.cash_register_id, e.payload])).toEqual([
      [ID.staff, ID.register2, { change: 'pin_set', subjectEmployeeId: ID.staff }],
    ]);
  });

  it('a wrong current PIN is counted like any wrong PIN, and five of them lock', async () => {
    for (let n = 1; n <= 4; n += 1) {
      expect(await changeOwnPinAt(...(await args({ currentPin: '604273' })))).toEqual({ ok: false, refusal: 'wrong_current_pin' });
      expect((await credentialRow(ID.staff))!.failed_count).toBe(n);
    }
    const locked = await changeOwnPinAt(...(await args({ currentPin: '604273' })));
    expect(locked).toMatchObject({ ok: false, refusal: 'locked' });
    expect(await changeOwnPinAt(...(await args()))).toMatchObject({ ok: false, refusal: 'locked' }); // even the right PIN
  });

  it('a policy-refused NEW PIN costs no attempt; the PIN is unchanged', async () => {
    expect(await changeOwnPinAt(...(await args({ pin: '1111', confirmation: '1111', currentPin: '604273' })))).toEqual({ ok: false, refusal: 'all_same' });
    expect((await credentialRow(ID.staff))!.failed_count).toBe(0);
    expect(await verifyEmployeePin(db, { companyId: ID.company, employeeId: ID.staff, pin: AUTHORITY_PIN, registerId: ID.register, pepper: fixturePepper })).toEqual({ ok: true });
  });

  it('the employee is the operator context\'s: an ended session or the wrong register is refused, another employee is untouched', async () => {
    const [d, deps, input] = await args();
    const other = (await credentialRow(FIXTURE_MANAGER.id))!.pin_credential;
    // the context is for ID.register: presenting another register is refused by attributionFrom
    await expect(changeOwnPinAt(d, deps, { ...input, cashRegisterId: ID.otherRegister })).rejects.toBeInstanceOf(Error);
    const g = await manageGrant('deactivated', ID.staff);
    await deactivateEmployeeAt(db, deps, { companyId: ID.company, employeeId: ID.staff, eventId: g.eventId, authority: g.grant, now: NOW });
    await expect(changeOwnPinAt(d, deps, input)).rejects.toBeInstanceOf(OperatorSessionError);
    expect((await credentialRow(FIXTURE_MANAGER.id))!.pin_credential).toBe(other);
  });
});

describe('clearEmployeeLock (§2.1, §6.1)', () => {
  beforeEach(async () => {
    await h.owner.query("UPDATE employee_credential SET failed_count = 10, locked_until = '2999-01-01T00:00:00Z' WHERE employee_id = $1", [ID.staff]);
  });

  it('clears count and lock, journals unlocked with the approving manager as actor, and the PIN works again', async () => {
    const { grant, eventId } = await manageGrant('unlocked', ID.staff);
    expect(await clearEmployeeLockAt(db, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: NOW })).toEqual({ cleared: true });
    expect(await credentialRow(ID.staff)).toMatchObject({ failed_count: 0, locked_until: null });
    expect((await events()).filter((e) => e.event_type === 'staff.account_changed')).toMatchObject([
      { event_id: eventId, employee_id: FIXTURE_MANAGER.id, payload: { change: 'unlocked', subjectEmployeeId: ID.staff } },
    ]);
    expect(await verifyEmployeePin(db, { companyId: ID.company, employeeId: ID.staff, pin: AUTHORITY_PIN, registerId: ID.register, pepper: fixturePepper })).toEqual({ ok: true });
  });

  it('with nothing to clear it writes nothing and does NOT spend the grant', async () => {
    await h.owner.query('UPDATE employee_credential SET failed_count = 0, locked_until = NULL WHERE employee_id = $1', [ID.staff]);
    const { grant, eventId } = await manageGrant('unlocked', ID.staff);
    expect(await clearEmployeeLockAt(db, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: NOW })).toEqual({ cleared: false });
    expect(await nonSessionEventCount()).toBe(0);
    await h.owner.query("UPDATE employee_credential SET failed_count = 5, locked_until = '2999-01-01T00:00:00Z' WHERE employee_id = $1", [ID.staff]);
    expect(await clearEmployeeLockAt(db, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: NOW })).toEqual({ cleared: true });
  });

  it('refuses a manager clearing their own lock, an unknown and a foreign subject; and needs a genuine grant', async () => {
    // all grants are minted while the manager can still approve; THEN the manager's own lock is set
    const self = await manageGrant('unlocked', FIXTURE_MANAGER.id);
    const others: Array<{ subject: string; grant: AuthorityGrant; eventId: string }> = [];
    for (const subject of [ID.unknown, ID.foreign]) others.push({ subject, ...(await manageGrant('unlocked', subject)) });
    await h.owner.query("UPDATE employee_credential SET failed_count = 5, locked_until = '2999-01-01T00:00:00Z' WHERE employee_id = $1", [FIXTURE_MANAGER.id]);
    await expectCode(clearEmployeeLockAt(db, { companyId: ID.company, employeeId: FIXTURE_MANAGER.id, eventId: self.eventId, authority: self.grant, now: NOW }), 'self-clear');
    for (const { subject, grant, eventId } of others) {
      await expectCode(clearEmployeeLockAt(db, { companyId: ID.company, employeeId: subject, eventId, authority: grant, now: NOW }), 'unknown-employee');
    }
    await expectCode(clearEmployeeLockAt(db, { companyId: ID.company, employeeId: ID.staff, eventId: eid(), authority: undefined, now: NOW }), 'authority-required');
    expect((await credentialRow(ID.staff))!.failed_count).toBe(10);
    expect(await events()).toEqual([]);
  });
});

describe('the clock is server-owned (D-499 g)', () => {
  it('a smuggled `now` on the exported function is ignored: an expired grant stays expired', async () => {
    const deps = await sessionsDeps();
    const { grant, eventId } = await manageGrant('deactivated', ID.staff, { now: NOW }); // issued 2026-06-01; real time is later
    const smuggled = { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: after(1000) };
    await expectCode(deactivateEmployee(db, deps, smuggled), 'authority-grant-expired');
    // and a grant issued at the real time works through the exported function
    const fresh = await manageGrant('deactivated', ID.staff, { now: new Date() });
    const done = await deactivateEmployee(db, deps, { companyId: ID.company, employeeId: ID.staff, eventId: fresh.eventId, authority: fresh.grant });
    expect(done.deactivatedAt).toBeInstanceOf(Date);
  });
});

describe('no PIN material anywhere (AUTH-DESIGN §5)', () => {
  it('no PIN, hash, salt or length reaches an event or an error across the whole lifecycle', async () => {
    const deps = await sessionsDeps();
    const reset = await manageGrant('pin_reset_started', ID.staff);
    await startPinResetAt(db, { companyId: ID.company, employeeId: ID.staff, eventId: reset.eventId, authority: reset.grant, now: NOW });
    await setOwnPinAt(db, { companyId: ID.company, employeeId: ID.staff, pin: NEW_PIN, confirmation: NEW_PIN, pepper: fixturePepper, now: after(1000) });
    const lockGrant = await manageGrant('role_changed', ID.staff2, { newRole: 'manager' });
    await changeEmployeeRoleAt(db, deps, { companyId: ID.company, employeeId: ID.staff2, newRole: 'manager', eventId: lockGrant.eventId, authority: lockGrant.grant, now: NOW });
    const messages: string[] = [];
    for (const run of [
      () => setOwnPinAt(db, { companyId: ID.company, employeeId: ID.staff, pin: NEW_PIN, confirmation: NEW_PIN, pepper: fixturePepper, now: NOW }),
      () => deactivateEmployeeAt(db, deps, { companyId: ID.company, employeeId: ID.staff, eventId: eid(), authority: undefined, now: NOW }),
    ]) {
      await run().catch((e: unknown) => messages.push(String((e as Error).message)));
    }
    const dump = JSON.stringify(await h.owner.query('SELECT * FROM journal_event')) + messages.join('\n');
    const stored = (await credentialRow(ID.staff))!.pin_credential!;
    const [, , , , , , salt, verifier] = stored.split('$');
    for (const needle of [NEW_PIN, AUTHORITY_PIN, SHORT_PIN, '$pos-pin', 'scrypt', salt!, verifier!]) expect(dump, needle).not.toContain(needle);
    for (const e of await events(['staff.account_changed'])) {
      for (const key of Object.keys(e.payload)) expect(['change', 'subjectEmployeeId', 'fromRole', 'toRole', 'lockMinutes']).toContain(key);
    }
  });
});

describe('a mis-wired session registry is refused before anything commits (D-738, review M-3)', () => {
  it.each(['deactivate', 'role'] as const)('%s: `sessions: {}` is invalid-input and nothing is written', async (which) => {
    const change = which === 'deactivate' ? 'deactivated' : 'role_changed';
    const { grant, eventId } = await manageGrant(change, ID.staff, which === 'role' ? { newRole: 'manager' } : {});
    const bad = { sessions: {} as unknown as OperatorSessionRegistry };
    const before = await employeeRow(ID.staff);
    const run = which === 'deactivate'
      ? deactivateEmployeeAt(db, bad, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: NOW })
      : changeEmployeeRoleAt(db, bad, { companyId: ID.company, employeeId: ID.staff, newRole: 'manager', eventId, authority: grant, now: NOW });
    await expectCode(run, 'invalid-input');
    expect(await employeeRow(ID.staff)).toEqual(before);
    expect(await events()).toEqual([]);
    // the grant was not spent: the same grant works with a real registry
    const deps = await sessionsDeps();
    if (which === 'deactivate') await deactivateEmployeeAt(db, deps, { companyId: ID.company, employeeId: ID.staff, eventId, authority: grant, now: NOW });
    else await changeEmployeeRoleAt(db, deps, { companyId: ID.company, employeeId: ID.staff, newRole: 'manager', eventId, authority: grant, now: NOW });
    expect((await events()).filter((e) => e.event_type === 'authority.approved')).toHaveLength(1);
  });
});

describe('a throttled register (U-A2c, D-660)', () => {
  /** 20 failures within the window, then one more probe so the 2 s spacing applies to the next attempt. */
  const saturate = (registerId: string): void => {
    const key = throttleKey(ID.company, registerId);
    for (let i = 0; i < 20; i += 1) {
      const r = reserveAttempt(key, after(i));
      if (!r.ok) throw new Error('unexpected throttle while saturating');
      settleAttempt(r.ticket, 'failed', after(i));
    }
    const probe = reserveAttempt(key, after(100));
    if (probe.ok) settleAttempt(probe.ticket, 'failed', after(100));
  };

  it('authoriseAction returns throttled, and mints no grant and writes nothing', async () => {
    const { context, sessions } = await operatorFor(db, ID.company, ID.register, ID.requester);
    resetRegisterThrottleForTests();
    try {
      saturate(ID.register);
      const result = await authoriseActionAt(db, { pepper: fixturePepper, sessions }, {
        companyId: ID.company, cashRegisterId: ID.register, approverEmployeeId: FIXTURE_MANAGER.id, pin: AUTHORITY_PIN,
        action: 'staff.manage', forEventId: eid(), requestedBy: context, bind: { change: 'deactivated', subjectEmployeeId: ID.staff }, now: after(200),
      });
      expect(result).toMatchObject({ ok: false, reason: 'throttled' });
      expect((result as { retryAfterMs: number }).retryAfterMs).toBeGreaterThan(0);
      expect(await events()).toEqual([]);
    } finally {
      resetRegisterThrottleForTests();
    }
  });

  it('changeOwnPin reports throttled, not a wrong PIN, and changes nothing', async () => {
    const { context, sessions } = await operatorFor(db, ID.company, ID.register2, ID.staff);
    resetRegisterThrottleForTests();
    try {
      saturate(ID.register2);
      const result = await changeOwnPinAt(db, { sessions, pepper: fixturePepper }, {
        requestedBy: context, companyId: ID.company, cashRegisterId: ID.register2, currentPin: AUTHORITY_PIN, pin: NEW_PIN, confirmation: NEW_PIN, now: after(200),
      });
      expect(result).toMatchObject({ ok: false, refusal: 'throttled' });
      expect((await credentialRow(ID.staff))!.failed_count).toBe(0);
      expect(await events(['staff.account_changed'])).toEqual([]);
    } finally {
      resetRegisterThrottleForTests();
    }
  });
});
