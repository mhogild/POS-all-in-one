/**
 * U-A2b — `verifyEmployeePin` and `clearLock` (AUTH-DESIGN §2.1, §2.3, §5; D-471, D-482, D-496).
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, Postgres 17 in CI (service calls go
 * through the app handle, `pos_app` on the PG leg; fixtures through the owner handle).
 *
 * Every value is synthetic. Credentials are enrolled with U-A1's `hashNewPin` under a fixed test pepper;
 * the INSERT below is TEST SUPPORT ONLY — setting a PIN is U-A5's.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/port';
import {
  createDevTestPepperPort,
  encodePinCredential,
  hashNewPin,
  PepperVersionUnavailableError,
  PinInputError,
  type PepperPort,
} from '../../src/staff';
import { registerThrottleSizeForTests, resetRegisterThrottleForTests } from '../../src/staff/register-throttle';
import { createOperatorSessionRegistry, signIn } from '../../src/staff';
import { clearLock, clearLockAt, lockMinutesFor, StaffAuthError, verifyEmployeePin, verifyEmployeePinAt } from '../../src/staff/pin-attempts';
import { closeTestHandles, freshTestDb, type TestHandles } from '../support/db-handles';

const ID = {
  company: '018f7c00-00b2-7000-8000-000000000001',
  otherCompany: '018f7c00-00b2-7000-8000-000000000002',
  location: '018f7c00-00b2-7000-8000-000000000003',
  otherLocation: '018f7c00-00b2-7000-8000-000000000004',
  register: '018f7c00-00b2-7000-8000-000000000005',
  otherRegister: '018f7c00-00b2-7000-8000-000000000006',
  staff: '018f7c00-00b2-7000-8000-000000000011',
  manager: '018f7c00-00b2-7000-8000-000000000012',
  noRow: '018f7c00-00b2-7000-8000-000000000013',
  mustSet: '018f7c00-00b2-7000-8000-000000000014',
  gone: '018f7c00-00b2-7000-8000-000000000015',
  unknown: '018f7c00-00b2-7000-8000-0000000000ff',
} as const;

const PIN = '830516';
const WRONG = '604273';
const NOW = new Date('2026-10-11T10:00:00.000Z');
const KEY1 = Buffer.alloc(32, 0x5a);
const KEY2 = Buffer.alloc(32, 0xa5);

/** Counts every pepper access: a verify (real or dummy) always touches the port; a refusal never does. */
function countingPepper(keys: Map<number, Buffer>, currentVersion: number): PepperPort & { calls: number } {
  const inner = createDevTestPepperPort({ keys, currentVersion, env: {} });
  const port = {
    calls: 0,
    current: () => (port.calls++, inner.current()),
    byVersion: (v: number) => (port.calls++, inner.byVersion(v)),
  };
  return port;
}

let h: TestHandles;
let app: Db;
let pepper: ReturnType<typeof countingPepper>;
const enrolled = new Map<string, string>();

async function enrol(employeeId: string, role: 'staff' | 'manager', port: PepperPort, row: { failed?: number; lockedUntil?: string | null } = {}): Promise<void> {
  const made = await hashNewPin({ pin: PIN, confirmation: PIN, role, companyId: ID.company, employeeId }, port);
  if (!made.ok) throw new Error('fixture PIN refused by policy');
  const encoded = encodePinCredential(made.credential);
  enrolled.set(employeeId, encoded);
  await h.owner.query(
    `INSERT INTO employee_credential (employee_id, company_id, pin_credential, failed_count, locked_until, set_at, must_set)
     VALUES ($1, $2, $3, $4, $5::timestamptz, '2026-10-01T08:00:00Z', false)`,
    [employeeId, ID.company, encoded, row.failed ?? 0, row.lockedUntil ?? null],
  );
}

async function credential(employeeId: string): Promise<{ failed_count: number; locked_until: Date | null; pin_credential: string | null }> {
  const rows = await h.owner.query<{ failed_count: number; locked_until: Date | null; pin_credential: string | null }>(
    'SELECT failed_count, locked_until, pin_credential FROM employee_credential WHERE employee_id = $1',
    [employeeId],
  );
  return rows[0]!;
}

async function events(): Promise<{ employee_id: string; cash_register_id: string | null; event_type: string; saft_event_type: string; payload: Record<string, unknown> }[]> {
  return h.owner.query(
    `SELECT employee_id, cash_register_id, event_type, saft_event_type, payload FROM journal_event ORDER BY event_id`,
  );
}

const attempt = (employeeId: string, pin: string, now: Date = NOW, registerId: string = ID.register) =>
  verifyEmployeePinAt(app, { companyId: ID.company, employeeId, pin, registerId, pepper, now });

beforeEach(async () => {
  resetRegisterThrottleForTests();
  h = await freshTestDb();
  app = h.app;
  pepper = countingPepper(new Map([[1, KEY1]]), 1);
  enrolled.clear();
  const o = h.owner;
  await o.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3), ($4, $5, $6)', [
    ID.company, '15150031', 'TEST-ONLY U-A2b ApS', ID.otherCompany, '15150032', 'TEST-ONLY U-A2b Anden ApS',
  ]);
  await o.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3), ($4, $5, $6)', [
    ID.location, ID.company, 'Test', ID.otherLocation, ID.otherCompany, 'Test anden',
  ]);
  await o.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, 'R-1', 'SN-B1'), ($4, $5, $6, 'R-2', 'SN-B2')`,
    [ID.register, ID.company, ID.location, ID.otherRegister, ID.otherCompany, ID.otherLocation],
  );
  await o.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, deactivated_at) VALUES
       ($1, $6, '3001', 'Test', 'Staff', 'staff', NULL),
       ($2, $6, '3002', 'Test', 'Manager', 'manager', NULL),
       ($3, $6, '3003', 'Test', 'NoRow', 'staff', NULL),
       ($4, $6, '3004', 'Test', 'MustSet', 'staff', NULL),
       ($5, $6, '3005', 'Test', 'Gone', 'staff', NULL)`,
    [ID.staff, ID.manager, ID.noRow, ID.mustSet, ID.gone, ID.company],
  );
  await enrol(ID.staff, 'staff', pepper);
  await enrol(ID.manager, 'manager', pepper);
  await enrol(ID.gone, 'staff', pepper);
  await o.query("UPDATE employee SET deactivated_at = '2026-10-05T00:00:00Z' WHERE id = $1", [ID.gone]);
  await o.query(
    "INSERT INTO employee_credential (employee_id, company_id, must_set, setup_expires_at) VALUES ($1, $2, true, '2026-10-11T10:10:00Z')",
    [ID.mustSet, ID.company],
  );
  pepper.calls = 0;
});

afterEach(async () => {
  await closeTestHandles();
});

describe('lockMinutesFor (AUTH-DESIGN §2.1)', () => {
  it('locks every 5th consecutive failure for 1, 5, 15, then 30 minutes (cap), never otherwise', () => {
    expect([5, 10, 15, 20, 25, 100].map(lockMinutesFor)).toEqual([1, 5, 15, 30, 30, 30]);
    for (const n of [0, 1, 4, 6, 9, 11, -5, 2.5, Number.NaN]) expect(lockMinutesFor(n), String(n)).toBeUndefined();
  });
});

describe('verifyEmployeePin', () => {
  it('accepts the right PIN, resets the count and clears an expired lock (D-496); writes no event', async () => {
    await h.owner.query("UPDATE employee_credential SET failed_count = 7, locked_until = '2026-10-11T09:00:00Z' WHERE employee_id = $1", [ID.staff]);
    expect(await attempt(ID.staff, PIN)).toEqual({ ok: true });
    expect(await credential(ID.staff)).toMatchObject({ failed_count: 0, locked_until: null });
    expect(await events()).toHaveLength(0);
  });

  it('the 5th consecutive wrong PIN locks for 1 minute and journals it in the same transaction', async () => {
    for (let i = 1; i <= 4; i += 1) expect(await attempt(ID.staff, WRONG)).toEqual({ ok: false, reason: 'rejected' });
    expect(await events()).toHaveLength(0); // failed attempts are not journalled (§5)
    const fifth = await attempt(ID.staff, WRONG);
    expect(fifth).toEqual({ ok: false, reason: 'locked', lockedUntil: new Date('2026-10-11T10:01:00.000Z') });
    const row = await credential(ID.staff);
    expect(row.failed_count).toBe(5);
    expect(new Date(row.locked_until!).toISOString()).toBe('2026-10-11T10:01:00.000Z');
    expect(await events()).toEqual([{
      employee_id: ID.staff, cash_register_id: ID.register, event_type: 'staff.account_changed',
      saft_event_type: 'staff.account_changed',
      payload: { change: 'locked', subjectEmployeeId: ID.staff, lockMinutes: 1 },
    }]);
  });

  it('while locked, refuses even the right PIN WITHOUT running scrypt and without counting', async () => {
    await h.owner.query("UPDATE employee_credential SET failed_count = 5, locked_until = '2026-10-11T10:01:00Z' WHERE employee_id = $1", [ID.staff]);
    pepper.calls = 0;
    expect(await attempt(ID.staff, PIN)).toEqual({ ok: false, reason: 'locked', lockedUntil: new Date('2026-10-11T10:01:00Z') });
    expect(await attempt(ID.staff, WRONG)).toMatchObject({ ok: false, reason: 'locked' });
    expect(pepper.calls).toBe(0);
    expect((await credential(ID.staff)).failed_count).toBe(5);
    // Once it expires the PIN is checked again.
    expect(await attempt(ID.staff, PIN, new Date('2026-10-11T10:01:00.001Z'))).toEqual({ ok: true });
  });

  it('escalates 1 → 5 → 15 → 30 → 30 minutes across blocks, each lock journalled', async () => {
    let at = NOW;
    for (const [count, minutes] of [[4, 1], [9, 5], [14, 15], [19, 30], [24, 30]] as const) {
      await h.owner.query('UPDATE employee_credential SET failed_count = $2, locked_until = NULL WHERE employee_id = $1', [ID.staff, count]);
      const r = await attempt(ID.staff, WRONG, at);
      expect(r).toEqual({ ok: false, reason: 'locked', lockedUntil: new Date(at.getTime() + minutes * 60_000) });
      at = new Date(at.getTime() + 3_600_000);
    }
    expect((await events()).map((e) => e.payload['lockMinutes'])).toEqual([1, 5, 15, 30, 30]);
  });

  it('unknown, credential-less, must-set and deactivated employees get the generic rejection at full cost, uncounted', async () => {
    for (const who of [ID.unknown, ID.noRow, ID.mustSet, ID.gone]) {
      pepper.calls = 0;
      expect(await attempt(who, PIN), who).toEqual({ ok: false, reason: 'rejected' });
      expect(pepper.calls, `${who}: the dummy verify ran`).toBeGreaterThan(0);
    }
    expect((await credential(ID.gone)).failed_count).toBe(0);
    expect((await credential(ID.mustSet)).failed_count).toBe(0);
    // Another company's employee id is "unknown" here (tenant-scoped lookups).
    expect(await verifyEmployeePinAt(app, { companyId: ID.otherCompany, employeeId: ID.staff, pin: PIN, registerId: ID.otherRegister, pepper, now: NOW }))
      .toEqual({ ok: false, reason: 'rejected' });
    expect(await events()).toHaveLength(0);
  });

  it('a pepper version this process lacks throws and never counts (D-482)', async () => {
    const other = countingPepper(new Map([[2, KEY2]]), 2);
    await h.owner.query('UPDATE employee_credential SET failed_count = 4 WHERE employee_id = $1', [ID.staff]);
    await expect(verifyEmployeePinAt(app, { companyId: ID.company, employeeId: ID.staff, pin: WRONG, registerId: ID.register, pepper: other, now: NOW }))
      .rejects.toThrow(PepperVersionUnavailableError);
    expect(await credential(ID.staff)).toMatchObject({ failed_count: 4, locked_until: null });
  });

  it('an unknown or foreign register is refused before any verify (no free guess on the locking attempt)', async () => {
    await h.owner.query('UPDATE employee_credential SET failed_count = 4 WHERE employee_id = $1', [ID.staff]);
    for (const reg of [ID.unknown, ID.otherRegister]) {
      await expect(attempt(ID.staff, PIN, NOW, reg)).rejects.toMatchObject({ name: 'StaffAuthError', code: 'unknown-register' });
    }
    await expect(attempt('not-a-uuid', PIN)).rejects.toBeInstanceOf(StaffAuthError);
    expect(pepper.calls).toBe(0);
    expect((await credential(ID.staff)).failed_count).toBe(4);
  });

  it('re-enrols on success when the pepper rotated (needsRehash), and the new credential verifies', async () => {
    const before = (await credential(ID.staff)).pin_credential!;
    pepper = countingPepper(new Map([[1, KEY1], [2, KEY2]]), 2);
    expect(await attempt(ID.staff, PIN)).toEqual({ ok: true });
    const after = (await credential(ID.staff)).pin_credential!;
    expect(after).not.toBe(before);
    expect(after).toContain('$pv=2$');
    pepper = countingPepper(new Map([[2, KEY2]]), 2);
    expect(await attempt(ID.staff, PIN)).toEqual({ ok: true });
  });

  it('concurrent wrong attempts cannot skip a lock (row lock, §2.3)', async () => {
    // From 3: whatever the interleaving, exactly attempts 4 and 5 are counted, 5 locks, the rest are
    // refused as locked. Without the row lock, four readers of "3" would each write 4 and never lock.
    // On PGlite transactions are serialised by the driver, so this proves the outcome, not the lock.
    // On the Postgres leg the app handle is a `pg.Pool` (src/db/postgres.ts `createPostgresDriver`; each
    // `transaction()` checks out its own client; tests/support/db-handles.ts `freshTestDb` opens it via
    // `createDb(DATABASE_URL)`), so the four attempts run on separate connections and contend on `FOR UPDATE`.
    await h.owner.query('UPDATE employee_credential SET failed_count = 3 WHERE employee_id = $1', [ID.staff]);
    const results = await Promise.all([1, 2, 3, 4].map(() => attempt(ID.staff, WRONG)));
    expect(results.filter((r) => !r.ok && r.reason === 'locked')).toHaveLength(3);
    expect((await credential(ID.staff)).failed_count).toBe(5);
    expect(await events()).toHaveLength(1);
  });
});

describe('clearLock (manager primitive; staff.manage gate is U-A5)', () => {
  beforeEach(async () => {
    await h.owner.query("UPDATE employee_credential SET failed_count = 10, locked_until = '2026-10-11T10:05:00Z' WHERE employee_id = $1", [ID.staff]);
  });

  it('clears count and lock and journals `unlocked` with the manager as the event employee', async () => {
    expect(await clearLockAt(app, { companyId: ID.company, employeeId: ID.staff, by: ID.manager, now: NOW })).toEqual({ cleared: true });
    expect(await credential(ID.staff)).toMatchObject({ failed_count: 0, locked_until: null });
    expect(await events()).toEqual([{
      employee_id: ID.manager, cash_register_id: null, event_type: 'staff.account_changed',
      saft_event_type: 'staff.account_changed', payload: { change: 'unlocked', subjectEmployeeId: ID.staff },
    }]);
    expect(await attempt(ID.staff, PIN)).toEqual({ ok: true });
    expect(await clearLockAt(app, { companyId: ID.company, employeeId: ID.staff, by: ID.manager, now: NOW })).toEqual({ cleared: false });
    expect(await events()).toHaveLength(1);
  });

  it('refuses self-clear, a non-manager, and a foreign subject; nothing changes', async () => {
    await h.owner.query('UPDATE employee_credential SET failed_count = 5, locked_until = $2::timestamptz WHERE employee_id = $1', [ID.manager, '2026-10-11T10:01:00Z']);
    await expect(clearLock(app, { companyId: ID.company, employeeId: ID.manager, by: ID.manager })).rejects.toMatchObject({ code: 'self-clear' });
    await expect(clearLock(app, { companyId: ID.company, employeeId: ID.manager, by: ID.staff })).rejects.toMatchObject({ code: 'not-a-manager' });
    await expect(clearLock(app, { companyId: ID.company, employeeId: ID.unknown, by: ID.manager })).rejects.toMatchObject({ code: 'unknown-employee' });
    expect((await credential(ID.staff)).failed_count).toBe(10);
    expect((await credential(ID.manager)).failed_count).toBe(5);
    expect(await events()).toHaveLength(0);
  });
});

describe('journal events carry no PIN material (AUTH-DESIGN §5)', () => {
  it('lock and unlock payloads hold only the closed key set — no PIN, hash, salt, credential or length', async () => {
    await h.owner.query('UPDATE employee_credential SET failed_count = 4 WHERE employee_id = $1', [ID.staff]);
    await attempt(ID.staff, WRONG);
    await clearLockAt(app, { companyId: ID.company, employeeId: ID.staff, by: ID.manager, now: NOW });
    const all = await events();
    expect(all.map((e) => e.payload['change'])).toEqual(['locked', 'unlocked']);
    const stored = enrolled.get(ID.staff)!;
    const [, , , , , , salt, verifier] = stored.split('$');
    const rows = JSON.stringify(await h.owner.query('SELECT * FROM journal_event'));
    for (const needle of [PIN, WRONG, '$pos-pin', 'scrypt', salt!, verifier!]) expect(rows, needle).not.toContain(needle);
    for (const e of all) {
      for (const key of Object.keys(e.payload)) expect(['change', 'subjectEmployeeId', 'lockMinutes']).toContain(key);
      expect(JSON.stringify(e.payload)).not.toMatch(/pin|hash|length|verifier|salt/i);
    }
  });
});

describe('the clock is server-owned (review fix 1)', () => {
  it('the exported functions take no `now`; a smuggled one is ignored', async () => {
    await h.owner.query("UPDATE employee_credential SET failed_count = 5, locked_until = '2999-01-01T00:00:00Z' WHERE employee_id = $1", [ID.staff]);
    const smuggled = { companyId: ID.company, employeeId: ID.staff, pin: PIN, registerId: ID.register, pepper, now: new Date('3000-01-01T00:00:00Z') };
    expect(await verifyEmployeePin(app, smuggled)).toMatchObject({ ok: false, reason: 'locked' });
    expect(await clearLock(app, { companyId: ID.company, employeeId: ID.staff, by: ID.manager })).toEqual({ cleared: true });
  });
});

describe('per-register throttle through verifyEmployeePinAt (U-A2c, PLAN-AUTH-UNITS §2.4 + SA-1; D-530)', () => {
  const at = (ms: number): Date => new Date(NOW.getTime() + ms);
  /** 19 sequential wrong attempts (unknown employee: cheap, rejected, counted), 1 ms apart. */
  async function nineteen(): Promise<void> {
    for (let i = 0; i < 19; i++) expect(await attempt(ID.noRow, WRONG, at(i))).toEqual({ ok: false, reason: 'rejected' });
  }

  it('AC1/AC2: the 20th is admitted, the 21st within 2 s is throttled with retryAfterMs in 1..2000, one per 2 s after', async () => {
    await nineteen();
    expect(await attempt(ID.noRow, WRONG, at(19))).toEqual({ ok: false, reason: 'rejected' });
    const r = await attempt(ID.noRow, WRONG, at(20));
    expect(r).toMatchObject({ ok: false, reason: 'throttled' });
    if (r.ok === false && r.reason === 'throttled') {
      expect(Number.isInteger(r.retryAfterMs)).toBe(true);
      expect(r.retryAfterMs).toBeGreaterThanOrEqual(1);
      expect(r.retryAfterMs).toBeLessThanOrEqual(2000);
      expect(Object.keys(r).sort()).toEqual(['ok', 'reason', 'retryAfterMs']);
    }
    expect(await attempt(ID.noRow, WRONG, at(19 + 2000))).toEqual({ ok: false, reason: 'rejected' });
  });

  it('AC3 (the D-499 h test): a throttled attempt makes zero pepper calls, changes nothing, writes no journal row — even with the right PIN or an unknown employee', async () => {
    await nineteen();
    await attempt(ID.noRow, WRONG, at(19));
    const before = await credential(ID.manager);
    pepper.calls = 0;
    for (const [who, pin] of [[ID.manager, PIN], [ID.manager, WRONG], [ID.unknown, PIN], [ID.staff, PIN]] as const) {
      expect(await attempt(who, pin, at(100))).toMatchObject({ ok: false, reason: 'throttled' });
    }
    expect(pepper.calls).toBe(0);
    expect(await credential(ID.manager)).toEqual(before);
    expect(await events()).toHaveLength(0);
  });

  it('AC4: a locked employee still runs no scrypt and counts toward the 20', async () => {
    await h.owner.query("UPDATE employee_credential SET failed_count = 5, locked_until = $2::timestamptz WHERE employee_id = $1", [ID.staff, at(3_600_000).toISOString()]);
    for (let i = 0; i < 20; i++) expect(await attempt(ID.staff, PIN, at(i))).toMatchObject({ reason: 'locked' });
    expect(pepper.calls).toBe(0);
    expect(await attempt(ID.staff, PIN, at(21))).toMatchObject({ reason: 'throttled' });
  });

  it('AC5: 40 parallel wrong attempts on a fresh register — exactly 20 reach scrypt, the rest are throttled', async () => {
    await attempt(ID.noRow, WRONG, at(-1_000_000));
    const perVerify = pepper.calls;
    expect(perVerify).toBeGreaterThan(0);
    resetRegisterThrottleForTests();
    pepper.calls = 0;
    const results = await Promise.all(Array.from({ length: 40 }, () => attempt(ID.noRow, WRONG, NOW)));
    expect(results.filter((r) => r.ok === false && r.reason === 'rejected')).toHaveLength(20);
    expect(results.filter((r) => r.ok === false && r.reason === 'throttled')).toHaveLength(20);
    expect(pepper.calls).toBe(20 * perVerify);
  });

  it('AC6: a thrown attempt (pepper version unavailable) never counts', async () => {
    const other = countingPepper(new Map([[2, KEY2]]), 2);
    for (let i = 0; i < 30; i++) {
      await expect(verifyEmployeePinAt(app, { companyId: ID.company, employeeId: ID.staff, pin: PIN, registerId: ID.register, pepper: other, now: at(i) }))
        .rejects.toThrow(PepperVersionUnavailableError);
    }
    expect(await attempt(ID.noRow, WRONG, at(40))).toEqual({ ok: false, reason: 'rejected' });
    expect(await attempt(ID.manager, PIN, at(41))).toEqual({ ok: true });
  });

  it('AC7: ends 10 min after the 20th failure; another company is unaffected', async () => {
    await nineteen();
    await attempt(ID.noRow, WRONG, at(19));
    expect(await attempt(ID.manager, PIN, at(100))).toMatchObject({ reason: 'throttled' });
    expect(await verifyEmployeePinAt(app, { companyId: ID.otherCompany, employeeId: ID.unknown, pin: WRONG, registerId: ID.otherRegister, pepper, now: at(100) }))
      .toEqual({ ok: false, reason: 'rejected' });
    expect(await attempt(ID.manager, PIN, at(19 + 600_000 + 1))).toEqual({ ok: true });
  });

  it('AC8: registerId null works end to end — the lock event has null register and location and still carries saft_event_type', async () => {
    await h.owner.query('UPDATE employee_credential SET failed_count = 4 WHERE employee_id = $1', [ID.staff]);
    const r = await verifyEmployeePinAt(app, { companyId: ID.company, employeeId: ID.staff, pin: WRONG, registerId: null, pepper, now: NOW });
    expect(r).toMatchObject({ ok: false, reason: 'locked' });
    const [event] = await h.owner.query<{ cash_register_id: string | null; location_id: string | null; saft_event_type: string }>(
      'SELECT cash_register_id, location_id, saft_event_type FROM journal_event',
    );
    expect(event).toEqual({ cash_register_id: null, location_id: null, saft_event_type: 'staff.account_changed' });
    expect(await verifyEmployeePinAt(app, { companyId: ID.company, employeeId: ID.manager, pin: PIN, registerId: null, pepper, now: NOW })).toEqual({ ok: true });
  });

  it('AC8: signIn with a null register throws invalid-input', async () => {
    const registry = createOperatorSessionRegistry();
    await expect(signIn(app, registry, { companyId: ID.company, cashRegisterId: null as unknown as string, employeeId: ID.staff, pin: PIN, pepper }))
      .rejects.toMatchObject({ code: 'invalid-input' });
    expect(pepper.calls).toBe(0);
  });

  it('AC9: an unknown register, or an unknown company with a null register, throws and creates no throttle entry', async () => {
    await attempt(ID.noRow, WRONG, NOW); // one real entry
    const size = registerThrottleSizeForTests();
    await expect(attempt(ID.staff, PIN, NOW, ID.unknown)).rejects.toMatchObject({ code: 'unknown-register' });
    await expect(attempt(ID.staff, PIN, NOW, ID.otherRegister)).rejects.toMatchObject({ code: 'unknown-register' });
    await expect(verifyEmployeePinAt(app, { companyId: ID.unknown, employeeId: ID.staff, pin: PIN, registerId: null, pepper, now: NOW }))
      .rejects.toMatchObject({ name: 'StaffAuthError', code: 'unknown-company' });
    expect(registerThrottleSizeForTests()).toBe(size);
  });

  it('a malformed PIN throws PinInputError before the throttle: no slot used, no entry, PIN not echoed', async () => {
    const size = registerThrottleSizeForTests();
    const long = '9'.repeat(65);
    for (const bad of [long, 123456 as unknown as string, undefined as unknown as string]) {
      const err = await attempt(ID.staff, bad).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(PinInputError);
      expect(String((err as Error).message) + String((err as Error).stack)).not.toContain(long);
    }
    expect(registerThrottleSizeForTests()).toBe(size);
    expect(pepper.calls).toBe(0);
  });

  it('AC11: no PIN in any result or journal row across a throttled run', async () => {
    await nineteen();
    await attempt(ID.noRow, WRONG, at(19));
    const r = await attempt(ID.manager, PIN, at(50));
    expect(JSON.stringify(r)).not.toContain(PIN);
    expect(JSON.stringify(r)).not.toContain(WRONG);
    expect(JSON.stringify(await h.owner.query('SELECT * FROM journal_event'))).not.toContain(WRONG);
  });
});
