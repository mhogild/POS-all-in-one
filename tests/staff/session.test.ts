/**
 * U-A3 — operator sessions (AUTH-DESIGN §3, §5; D-472, D-477, D-499 g).
 *
 * Runs on whichever driver `DATABASE_URL` selects (PGlite locally; Postgres 17 in CI, service calls as `pos_app`).
 * Every value is synthetic. The credential INSERT is TEST SUPPORT ONLY — setting a PIN is U-A5's.
 */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/port';
import {
  attributionFrom,
  createDevTestPepperPort,
  encodePinCredential,
  endSessionsForEmployee,
  hashNewPin,
  isOperatorContext,
  resolveOperator,
  signIn,
  signOut,
  sweepOperatorSessions,
  type OperatorContext,
  type OperatorSessionRegistry,
  type PepperPort,
} from '../../src/staff';
import * as barrel from '../../src/staff';
import { createOperatorSessionRegistryWithClock } from '../../src/staff/session';
import { closeTestHandles, freshTestDb, type TestHandles } from '../support/db-handles';

const ID = {
  company: '018f7c00-00b3-7000-8000-000000000001',
  location: '018f7c00-00b3-7000-8000-000000000003',
  register: '018f7c00-00b3-7000-8000-000000000005',
  register2: '018f7c00-00b3-7000-8000-000000000006',
  anna: '018f7c00-00b3-7000-8000-000000000011',
  bo: '018f7c00-00b3-7000-8000-000000000012',
} as const;
const PIN = '830516';
const T0 = new Date('2026-10-11T10:00:00.000Z');

let h: TestHandles;
let app: Db;
let pepper: PepperPort;
let clock: Date;
let registry: OperatorSessionRegistry;
const issuedTokens: string[] = [];

const advance = (seconds: number) => (clock = new Date(clock.getTime() + seconds * 1000));
const signInAs = async (employeeId: string, cashRegisterId: string = ID.register, pin = PIN) => {
  const result = await signIn(app, registry, { companyId: ID.company, cashRegisterId, employeeId, pin, pepper });
  if (result.ok) issuedTokens.push(result.token);
  return result;
};
const signedIn = async (employeeId: string, cashRegisterId: string = ID.register) => {
  const result = await signInAs(employeeId, cashRegisterId);
  if (!result.ok) throw new Error(`fixture sign-in refused: ${result.reason}`);
  return result;
};

type EventRow = { event_id: string; employee_id: string; cash_register_id: string; location_id: string; event_type: string; saft_event_type: string; saft_predefined_basic_id: string | null; occurred_at: Date | string; payload: Record<string, unknown> };
const sessionEvents = (): Promise<EventRow[]> =>
  h.owner.query(
    `SELECT event_id, employee_id, cash_register_id, location_id, event_type, saft_event_type, saft_predefined_basic_id, occurred_at, payload
       FROM journal_event WHERE event_type IN ('staff.signed_in', 'staff.signed_out') ORDER BY occurred_at, event_id`,
  );
const AT = { companyId: ID.company, cashRegisterId: ID.register } as const;
const brief = (rows: EventRow[]) => rows.map((r) => [r.event_type, r.employee_id, r.event_type === 'staff.signed_out' ? r.payload.reason : r.payload.cashRegisterId]);

beforeEach(async () => {
  h = await freshTestDb();
  app = h.app;
  pepper = createDevTestPepperPort({ keys: new Map([[1, Buffer.alloc(32, 0x3c)]]), currentVersion: 1, env: {} });
  clock = T0;
  registry = createOperatorSessionRegistryWithClock(() => clock);
  issuedTokens.length = 0;
  const o = h.owner;
  await o.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [ID.company, '15150041', 'TEST-ONLY U-A3 ApS']);
  await o.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [ID.location, ID.company, 'Test']);
  await o.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $3, $4, 'R-1', 'SN-C1'), ($2, $3, $4, 'R-2', 'SN-C2')`,
    [ID.register, ID.register2, ID.company, ID.location],
  );
  await o.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role) VALUES
       ($1, $3, '4001', 'Test', 'Anna', 'staff'), ($2, $3, '4002', 'Test', 'Bo', 'manager')`,
    [ID.anna, ID.bo, ID.company],
  );
  for (const [employeeId, role] of [[ID.anna, 'staff'], [ID.bo, 'manager']] as const) {
    const made = await hashNewPin({ pin: PIN, confirmation: PIN, role, companyId: ID.company, employeeId }, pepper);
    if (!made.ok) throw new Error('fixture PIN refused by policy');
    await o.query(
      `INSERT INTO employee_credential (employee_id, company_id, pin_credential, set_at, must_set)
       VALUES ($1, $2, $3, '2026-10-01T08:00:00Z', false)`,
      [employeeId, ID.company, encodePinCredential(made.credential)],
    );
  }
});

afterEach(async () => {
  await closeTestHandles();
});

describe('signIn (§3, §5)', () => {
  it('mints a branded context and a 256-bit base64url token, and journals staff.signed_in', async () => {
    const { token, context } = await signedIn(ID.anna);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(isOperatorContext(context)).toBe(true);
    expect(context).toMatchObject({ companyId: ID.company, cashRegisterId: ID.register, employeeId: ID.anna, empId: '4001', role: 'staff' });
    expect(attributionFrom(registry, context, AT)).toEqual({ employeeId: ID.anna, empId: '4001' });

    const [event, ...rest] = await sessionEvents();
    expect(rest).toEqual([]);
    expect(event).toMatchObject({
      employee_id: ID.anna, cash_register_id: ID.register, location_id: ID.location,
      event_type: 'staff.signed_in', saft_event_type: 'staff.signed_in', saft_predefined_basic_id: null,
      payload: { cashRegisterId: ID.register },
    });
    expect(event!.event_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(new Date(event!.occurred_at).toISOString()).toBe(T0.toISOString());
  });

  it('a wrong PIN creates no session and writes no session event', async () => {
    expect(await signInAs(ID.anna, ID.register, '604273')).toEqual({ ok: false, reason: 'rejected' });
    expect(await sessionEvents()).toEqual([]);
  });

  it('a deactivated employee is rejected (U-A2b) with no session event', async () => {
    await h.owner.query("UPDATE employee SET deactivated_at = '2026-10-05T00:00:00Z' WHERE id = $1", [ID.anna]);
    expect(await signInAs(ID.anna)).toEqual({ ok: false, reason: 'rejected' });
    expect(await sessionEvents()).toEqual([]);
  });

  it('another employee signing in on the register ends the first session (switched), in the same transaction', async () => {
    const anna = await signedIn(ID.anna);
    const annaElsewhere = await signedIn(ID.anna, ID.register2);
    advance(5);
    await signedIn(ID.bo);
    expect(resolveOperator(registry, { token: anna.token, cashRegisterId: ID.register })).toEqual({ ok: false, reason: 'unknown-token' });
    expect(() => attributionFrom(registry, anna.context, AT)).toThrow(/session-ended/);
    expect(resolveOperator(registry, { token: annaElsewhere.token, cashRegisterId: ID.register2 }).ok).toBe(true);
    expect(brief(await sessionEvents())).toEqual([
      ['staff.signed_in', ID.anna, ID.register],
      ['staff.signed_in', ID.anna, ID.register2],
      ['staff.signed_out', ID.anna, 'switched'],
      ['staff.signed_in', ID.bo, ID.register],
    ]);
  });
});

describe('resolveOperator (§3, D-472)', () => {
  it('refuses an unknown token and a malformed one, without touching the session', async () => {
    const { token, context } = await signedIn(ID.anna);
    expect(resolveOperator(registry, { token: 'A'.repeat(43), cashRegisterId: ID.register })).toEqual({ ok: false, reason: 'unknown-token' });
    for (const bad of [undefined, 42, '', token + '=', token.slice(1)]) {
      expect(resolveOperator(registry, { token: bad, cashRegisterId: ID.register })).toEqual({ ok: false, reason: 'unknown-token' });
    }
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register.toUpperCase() })).toEqual({ ok: true, context });
  });

  it('times out after 60 s idle by default; each successful resolve refreshes the clock', async () => {
    const { token, context } = await signedIn(ID.anna);
    advance(59);
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register }).ok).toBe(true);
    advance(59);
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register }).ok).toBe(true);
    advance(60);
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register })).toEqual({ ok: false, reason: 'idle' });
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register })).toEqual({ ok: false, reason: 'unknown-token' });
    expect(() => attributionFrom(registry, context, AT)).toThrow(/session-ended/);

    advance(30);
    await sweepOperatorSessions(app, registry);
    const out = (await sessionEvents()).find((e) => e.event_type === 'staff.signed_out')!;
    expect(out.payload).toEqual({ reason: 'idle' });
    // The instant it went idle (last activity at T0+118 s, plus 60 s) — not when it was noticed.
    expect(new Date(out.occurred_at).toISOString()).toBe(new Date(T0.getTime() + 178_000).toISOString());
  });

  it('a token presented at another register is refused AND its session ends, journalled locked', async () => {
    const { token, context } = await signedIn(ID.anna);
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register2 })).toEqual({ ok: false, reason: 'wrong-register' });
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register })).toEqual({ ok: false, reason: 'unknown-token' });
    expect(() => attributionFrom(registry, context, AT)).toThrow(/session-ended/);
    await sweepOperatorSessions(app, registry);
    expect(brief(await sessionEvents())).toEqual([['staff.signed_in', ID.anna, ID.register], ['staff.signed_out', ID.anna, 'locked']]);
  });

  it('uses the company idle setting, whole seconds 15–300 only', async () => {
    for (const bad of [14, 301, 15.5, Number.NaN]) expect(() => registry.setIdleTimeoutSeconds(ID.company, bad)).toThrow(/invalid-input/);
    expect(registry.idleTimeoutSeconds(ID.company)).toBe(60);
    registry.setIdleTimeoutSeconds(ID.company, 15);
    const { token } = await signedIn(ID.anna);
    advance(15);
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register })).toEqual({ ok: false, reason: 'idle' });
  });

  it('a sweep ends idle sessions nobody touched', async () => {
    await signedIn(ID.anna);
    advance(61);
    await sweepOperatorSessions(app, registry);
    expect(brief(await sessionEvents())).toEqual([['staff.signed_in', ID.anna, ID.register], ['staff.signed_out', ID.anna, 'idle']]);
  });
});

describe('signOut and endSessionsForEmployee', () => {
  it('the lock button ends the session and journals locked', async () => {
    const { token } = await signedIn(ID.anna);
    expect((await signOut(app, registry, { token, cashRegisterId: ID.register })).ok).toBe(true);
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register })).toEqual({ ok: false, reason: 'unknown-token' });
    expect(brief(await sessionEvents())).toEqual([['staff.signed_in', ID.anna, ID.register], ['staff.signed_out', ID.anna, 'locked']]);
  });

  it('deactivation ends every session of that employee, on every register', async () => {
    const a = await signedIn(ID.anna);
    const b = await signedIn(ID.anna, ID.register2);
    expect(await endSessionsForEmployee(app, registry, { employeeId: ID.anna, reason: 'deactivated' })).toEqual({ ended: 2 });
    for (const s of [a, b]) expect(resolveOperator(registry, { token: s.token, cashRegisterId: s.context.cashRegisterId }).ok).toBe(false);
    const outs = (await sessionEvents()).filter((e) => e.event_type === 'staff.signed_out');
    expect(outs.map((e) => [e.cash_register_id, e.payload.reason]).sort()).toEqual([[ID.register, 'deactivated'], [ID.register2, 'deactivated']]);
  });

  it('a sign-in in flight when the employee is deactivated never becomes a session', async () => {
    const pending = signInAs(ID.anna);
    await endSessionsForEmployee(app, registry, { employeeId: ID.anna, reason: 'deactivated' });
    expect(await pending).toEqual({ ok: false, reason: 'rejected' });
    expect(brief(await sessionEvents())).toEqual([['staff.signed_in', ID.anna, ID.register], ['staff.signed_out', ID.anna, 'deactivated']]);
  });

  it('a role change ends the sessions and journals role_changed', async () => {
    const { token } = await signedIn(ID.anna);
    expect(await endSessionsForEmployee(app, registry, { employeeId: ID.anna, reason: 'role_changed' })).toEqual({ ended: 1 });
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register })).toEqual({ ok: false, reason: 'unknown-token' });
    expect(brief(await sessionEvents())).toEqual([['staff.signed_in', ID.anna, ID.register], ['staff.signed_out', ID.anna, 'role_changed']]);
  });

  it('refuses a reason other than deactivated or role_changed', async () => {
    for (const bad of ['locked', 'idle', 'switched', 'other']) {
      await expect(endSessionsForEmployee(app, registry, { employeeId: ID.anna, reason: bad as 'deactivated' })).rejects.toThrow(/invalid-input/);
    }
  });
});

describe('attributionFrom on a held context (review fix)', () => {
  it('refuses once the idle deadline passes on the registry clock, ending the session and queuing idle', async () => {
    const { token, context } = await signedIn(ID.anna);
    advance(59);
    expect(attributionFrom(registry, context, AT)).toEqual({ employeeId: ID.anna, empId: '4001' });
    advance(1); // attributionFrom does not refresh the clock: 60 s since sign-in
    expect(() => attributionFrom(registry, context, AT)).toThrow(/session-ended/);
    expect(resolveOperator(registry, { token, cashRegisterId: ID.register })).toEqual({ ok: false, reason: 'unknown-token' });
    await sweepOperatorSessions(app, registry);
    expect(brief(await sessionEvents())).toEqual([['staff.signed_in', ID.anna, ID.register], ['staff.signed_out', ID.anna, 'idle']]);
  });

  it('refuses a context for another company or register', async () => {
    const { context } = await signedIn(ID.anna);
    expect(() => attributionFrom(registry, context, { companyId: ID.company, cashRegisterId: ID.register2 })).toThrow(/context-mismatch/);
    expect(() => attributionFrom(registry, context, { companyId: '018f7c00-00b3-7000-8000-0000000000ee', cashRegisterId: ID.register })).toThrow(/context-mismatch/);
    expect(attributionFrom(registry, context, { companyId: ID.company.toUpperCase(), cashRegisterId: ID.register })).toEqual({ employeeId: ID.anna, empId: '4001' });
  });
});

describe('deactivation races', () => {
  it('an employee deactivated between PIN verify and the session SELECT gets no session and no session event', async () => {
    // No production seam: a Db wrapper deactivates the employee (owner handle) right after verifyEmployeePin's
    // transaction commits, i.e. before signIn's next query — the employee/register SELECT.
    let verified = false;
    const racing: Db = {
      query: async (sql, params) => {
        if (verified) {
          verified = false;
          await h.owner.query("UPDATE employee SET deactivated_at = '2026-10-11T09:59:00Z' WHERE id = $1", [ID.anna]);
        }
        return app.query(sql, params);
      },
      transaction: async (fn) => {
        const result = await app.transaction(fn);
        verified = true;
        return result;
      },
    };
    expect(await signIn(racing, registry, { companyId: ID.company, cashRegisterId: ID.register, employeeId: ID.anna, pin: PIN, pepper })).toEqual({ ok: false, reason: 'rejected' });
    expect(verified).toBe(false); // the wrapper fired
    expect(await sessionEvents()).toEqual([]);
  });
});

describe('the brand and the secrets', () => {
  it('attributionFrom refuses a look-alike context; a look-alike registry has no state', async () => {
    const real = (await signedIn(ID.anna)).context;
    const fake = { ...real } as OperatorContext;
    expect(isOperatorContext(fake)).toBe(false);
    expect(() => attributionFrom(registry, fake, AT)).toThrow(/not-an-operator-context/);
    const otherRegistry = createOperatorSessionRegistryWithClock(() => clock);
    expect(() => attributionFrom(otherRegistry, real, AT)).toThrow(/not-an-operator-context/);
    const fakeRegistry = { setIdleTimeoutSeconds: () => {}, idleTimeoutSeconds: () => 60 };
    expect(() => resolveOperator(fakeRegistry, { token: 'x', cashRegisterId: ID.register })).toThrow(/invalid-input/);
  });

  it('the test clock is not in the barrel (D-499 g)', () => {
    expect(Object.keys(barrel)).not.toContain('createOperatorSessionRegistryWithClock');
  });

  it('no token, token digest or PIN appears in any event or error', async () => {
    const { token } = await signedIn(ID.anna);
    await signedIn(ID.bo);
    const second = await signedIn(ID.anna, ID.register2);
    await signOut(app, registry, { token: second.token, cashRegisterId: ID.register2 });
    const errors: string[] = [];
    try { await signIn(app, registry, { companyId: 'nope', cashRegisterId: ID.register, employeeId: ID.anna, pin: PIN, pepper }); } catch (e) { errors.push(String(e)); }
    try { attributionFrom(registry, { token } as unknown as OperatorContext, AT); } catch (e) { errors.push(String(e)); }
    const rows = await h.owner.query<{ payload: unknown }>('SELECT payload FROM journal_event');
    const haystack = JSON.stringify(rows) + errors.join('\n');
    expect(errors).toHaveLength(2);
    for (const secret of [...issuedTokens, ...issuedTokens.map((t) => createHash('sha256').update(t).digest('hex')), PIN]) {
      expect(haystack).not.toContain(secret);
    }
  });
});
