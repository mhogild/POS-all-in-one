/**
 * U-A5a — first-manager bootstrap and recovery cores (AUTH-DESIGN §6.3, D-467/D-468 human-approved S-1
 * design; D-511…D-514 here). The CLI wrapper is NOT in this unit.
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally (PG17-unproven, D-224). Every value is
 * synthetic; PINs are test constants chosen to pass U-A1's policy.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/port';
import { createDevTestPepperPort, decodePinCredential, hashNewPin, encodePinCredential, type PepperPort } from '../../src/staff';
import {
  bootstrapManagerPin,
  bootstrapManagerPinAt,
  recoverManagerPin,
  recoverManagerPinAt,
  StaffBootstrapError,
} from '../../src/staff/bootstrap';
import { verifyEmployeePinAt } from '../../src/staff/pin-attempts';
import { closeTestHandles, freshTestDb, type TestHandles } from '../support/db-handles';

const ID = {
  company: '018f7c00-00b5-7000-8000-000000000001',
  otherCompany: '018f7c00-00b5-7000-8000-000000000002',
  location: '018f7c00-00b5-7000-8000-000000000003',
  register: '018f7c00-00b5-7000-8000-000000000005',
  mgrA: '018f7c00-00b5-7000-8000-000000000011',
  mgrB: '018f7c00-00b5-7000-8000-000000000012',
  staff: '018f7c00-00b5-7000-8000-000000000013',
  gone: '018f7c00-00b5-7000-8000-000000000014',
  foreign: '018f7c00-00b5-7000-8000-000000000015',
  unknown: '018f7c00-00b5-7000-8000-0000000000ff',
} as const;

const PIN = '830516';
const PIN2 = '604273';
const NOW = new Date('2026-10-20T09:00:00.000Z');
const KEY = Buffer.alloc(32, 0x3c);

let h: TestHandles;
let app: Db;
let pepper: PepperPort;

/** Fixture credential row written as the owner; setting a PIN through the module is what is under test. */
async function plantCredential(
  employeeId: string,
  row: { pin?: string; mustSet?: boolean; failed?: number; lockedUntil?: string | null } = {},
): Promise<void> {
  let encoded: string | null = null;
  if (row.pin !== undefined) {
    const made = await hashNewPin(
      { pin: row.pin, confirmation: row.pin, role: 'manager', companyId: ID.company, employeeId },
      pepper,
    );
    if (!made.ok) throw new Error('fixture PIN refused by policy');
    encoded = encodePinCredential(made.credential);
  }
  await h.owner.query(
    `INSERT INTO employee_credential (employee_id, company_id, pin_credential, failed_count, locked_until, set_at, must_set)
     VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7)`,
    [employeeId, ID.company, encoded, row.failed ?? 0, row.lockedUntil ?? null, encoded === null ? null : '2026-10-01T08:00:00Z', row.mustSet ?? encoded === null],
  );
}

interface CredRow {
  pin_credential: string | null;
  failed_count: number;
  locked_until: Date | null;
  must_set: boolean;
  set_at: Date | null;
  setup_expires_at: Date | null;
}
async function credential(employeeId: string): Promise<CredRow | undefined> {
  const rows = await h.owner.query<CredRow>(
    'SELECT pin_credential, failed_count, locked_until, must_set, set_at, setup_expires_at FROM employee_credential WHERE employee_id = $1',
    [employeeId],
  );
  return rows[0];
}

async function events(): Promise<{ employee_id: string; event_type: string; saft_event_type: string; cash_register_id: string | null; occurred_at: Date; payload: Record<string, unknown> }[]> {
  return h.owner.query(
    'SELECT employee_id, event_type, saft_event_type, cash_register_id, occurred_at, payload FROM journal_event ORDER BY event_id',
  );
}

const boot = (employeeId: string, pin = PIN, confirmation = pin, port: PepperPort = pepper) =>
  bootstrapManagerPinAt(app, { companyId: ID.company, employeeId, pin, confirmation, pepper: port, now: NOW });
const recover = (employeeId: string, pin = PIN, confirmation = pin, port: PepperPort = pepper) =>
  recoverManagerPinAt(app, { companyId: ID.company, employeeId, pin, confirmation, pepper: port, now: NOW });

async function expectCode(p: Promise<unknown>, code: string): Promise<StaffBootstrapError> {
  const error = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(StaffBootstrapError);
  expect((error as StaffBootstrapError).code).toBe(code);
  return error as StaffBootstrapError;
}

async function nothingWritten(): Promise<void> {
  expect(await events()).toEqual([]);
}

beforeEach(async () => {
  h = await freshTestDb();
  app = h.app;
  pepper = createDevTestPepperPort({ keys: new Map([[1, KEY]]), currentVersion: 1, env: {} });
  const o = h.owner;
  await o.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3), ($4, $5, $6)', [
    ID.company, '15150051', 'TEST-ONLY U-A5a ApS', ID.otherCompany, '15150052', 'TEST-ONLY U-A5a Anden ApS',
  ]);
  await o.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [ID.location, ID.company, 'Test']);
  await o.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, 'R-1', 'SN-A5')`,
    [ID.register, ID.company, ID.location],
  );
  await o.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, deactivated_at) VALUES
       ($1, $5, '5001', 'Test', 'ManagerA', 'manager', NULL),
       ($2, $5, '5002', 'Test', 'ManagerB', 'manager', NULL),
       ($3, $5, '5003', 'Test', 'Staff', 'staff', NULL),
       ($4, $5, '5004', 'Test', 'Gone', 'manager', '2026-10-05T00:00:00Z'),
       ($6, $7, '5005', 'Test', 'Foreign', 'manager', NULL)`,
    [ID.mgrA, ID.mgrB, ID.staff, ID.gone, ID.company, ID.foreign, ID.otherCompany],
  );
});

afterEach(async () => {
  await closeTestHandles();
});

describe('bootstrapManagerPin — the first manager', () => {
  it('sets a PIN that verifyEmployeePin then accepts; must_set cleared; one pin_set event with bootstrap:true', async () => {
    expect(await boot(ID.mgrA)).toEqual({ ok: true });

    const row = (await credential(ID.mgrA))!;
    expect(row.must_set).toBe(false);
    expect(row.failed_count).toBe(0);
    expect(row.locked_until).toBeNull();
    expect(row.setup_expires_at).toBeNull();
    expect(new Date(row.set_at!).toISOString()).toBe(NOW.toISOString());
    // The stored value is U-A1's encoded form, and it is not the PIN.
    expect(decodePinCredential(row.pin_credential!).kdf).toBe('scrypt');
    expect(row.pin_credential).not.toContain(PIN);

    const verified = await verifyEmployeePinAt(app, {
      companyId: ID.company, employeeId: ID.mgrA, pin: PIN, registerId: ID.register, pepper, now: NOW,
    });
    expect(verified).toEqual({ ok: true });

    const ev = await events();
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({
      employee_id: ID.mgrA, // the subject sets its own PIN (§5)
      event_type: 'staff.account_changed',
      saft_event_type: 'staff.account_changed',
      cash_register_id: null,
    });
    expect(new Date(ev[0]!.occurred_at).toISOString()).toBe(NOW.toISOString());
    expect(ev[0]!.payload).toEqual({ change: 'pin_set', subjectEmployeeId: ID.mgrA, bootstrap: true });
  });

  it('overwrites a must_set placeholder row (a manager created by createEmployee-style flow)', async () => {
    await plantCredential(ID.mgrA, { mustSet: true });
    expect(await boot(ID.mgrA)).toEqual({ ok: true });
    expect((await credential(ID.mgrA))!.must_set).toBe(false);
  });

  it('is refused (manager-exists) when another active manager already has a usable PIN — nothing written', async () => {
    await plantCredential(ID.mgrB, { pin: PIN2 });
    await expectCode(boot(ID.mgrA), 'manager-exists');
    expect(await credential(ID.mgrA)).toBeUndefined();
    await nothingWritten();
  });

  it('is refused for the manager who already has a PIN too (that is recovery, not bootstrap)', async () => {
    await plantCredential(ID.mgrA, { pin: PIN2 });
    const before = (await credential(ID.mgrA))!.pin_credential;
    await expectCode(boot(ID.mgrA), 'manager-exists');
    expect((await credential(ID.mgrA))!.pin_credential).toBe(before);
    await nothingWritten();
  });

  it('does not count a manager without a usable PIN, a deactivated manager, a staff PIN, or another company', async () => {
    await plantCredential(ID.mgrB, { mustSet: true }); // no PIN yet
    await plantCredential(ID.gone, { pin: PIN2 }); // deactivated
    await plantCredential(ID.staff, { pin: PIN2 }); // not a manager
    await h.owner.query(
      `INSERT INTO employee_credential (employee_id, company_id, pin_credential, set_at, must_set)
       VALUES ($1, $2, $3, '2026-10-01T08:00:00Z', false)`,
      [
        ID.foreign,
        ID.otherCompany,
        encodePinCredential(
          (await hashNewPin({ pin: PIN2, confirmation: PIN2, role: 'manager', companyId: ID.otherCompany, employeeId: ID.foreign }, pepper) as { ok: true; credential: Parameters<typeof encodePinCredential>[0] }).credential,
        ),
      ],
    );
    expect(await boot(ID.mgrA)).toEqual({ ok: true });
  });

  it('refuses a target that is not an active manager of THIS company (no promotion, no hint)', async () => {
    await expectCode(boot(ID.staff), 'not-a-manager'); // role staff: promotion is a gated action (U-A5b)
    await expectCode(boot(ID.gone), 'not-a-manager'); // deactivated
    const foreign = await expectCode(boot(ID.foreign), 'unknown-employee'); // other company == unknown
    const unknown = await expectCode(boot(ID.unknown), 'unknown-employee');
    expect(foreign.message).toBe(unknown.message.replace(ID.unknown, ID.foreign));
    await nothingWritten();
    expect((await h.owner.query('SELECT 1 FROM employee_credential')).length).toBe(0);
  });

  it('refuses PINs the manager policy refuses (5 digits, all-same, run) and a confirmation mismatch — returned, nothing written', async () => {
    for (const bad of ['58394', '12345', '111111', '123456', 'abcdef', '']) {
      const r = await boot(ID.mgrA, bad, bad);
      expect(r.ok).toBe(false);
    }
    const mismatch = await boot(ID.mgrA, PIN, PIN2);
    expect(mismatch).toEqual({ ok: false, refusal: 'confirmation_mismatch' });
    await nothingWritten();
    expect(await credential(ID.mgrA)).toBeUndefined();
  });

  it('serialises two simultaneous bootstraps for DIFFERENT managers: exactly one wins', async () => {
    const results = await Promise.allSettled([boot(ID.mgrA, PIN), boot(ID.mgrB, PIN2)]);
    const ok = results.filter((r) => r.status === 'fulfilled' && (r.value as { ok: boolean }).ok);
    const refused = results.filter(
      (r) => r.status === 'rejected' && (r.reason as StaffBootstrapError).code === 'manager-exists',
    );
    expect(ok).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect((await events()).length).toBe(1);
  });

  it('an unavailable pepper version throws and writes nothing', async () => {
    const broken: PepperPort = {
      current: () => {
        throw new Error('pepper offline');
      },
      byVersion: () => {
        throw new Error('pepper offline');
      },
    };
    await expect(boot(ID.mgrA, PIN, PIN, broken)).rejects.toThrow('pepper offline');
    await nothingWritten();
    expect(await credential(ID.mgrA)).toBeUndefined();
  });

  it('rejects malformed ids and a bad clock before touching the DB', async () => {
    await expectCode(boot('not-a-uuid'), 'invalid-input');
    await expectCode(
      bootstrapManagerPinAt(app, { companyId: ID.company, employeeId: ID.mgrA, pin: PIN, confirmation: PIN, pepper, now: new Date('nope') }),
      'invalid-input',
    );
  });
});

describe('recoverManagerPin — a forgotten or locked-out manager PIN', () => {
  it('replaces the PIN of an existing manager even though managers exist, clears count and lock, journals recover:true', async () => {
    await plantCredential(ID.mgrA, { pin: PIN2, failed: 10, lockedUntil: '2026-10-20T09:30:00Z' });
    await plantCredential(ID.mgrB, { pin: PIN2 });

    expect(await recover(ID.mgrA)).toEqual({ ok: true });

    const row = (await credential(ID.mgrA))!;
    expect(row.failed_count).toBe(0);
    expect(row.locked_until).toBeNull();
    expect(row.must_set).toBe(false);
    const attempt = (pin: string) =>
      verifyEmployeePinAt(app, { companyId: ID.company, employeeId: ID.mgrA, pin, registerId: ID.register, pepper, now: NOW });
    expect(await attempt(PIN2)).toEqual({ ok: false, reason: 'rejected' }); // the old PIN is gone
    expect(await attempt(PIN)).toEqual({ ok: true });

    const ev = await events();
    expect(ev.filter((e) => e.event_type === 'staff.account_changed').map((e) => e.payload)).toContainEqual({
      change: 'pin_set',
      subjectEmployeeId: ID.mgrA,
      recover: true,
    });
    // the other manager is untouched
    expect((await credential(ID.mgrB))!.failed_count).toBe(0);
  });

  it('creates the credential row for a manager that has none', async () => {
    expect(await recover(ID.mgrA)).toEqual({ ok: true });
    expect((await credential(ID.mgrA))!.must_set).toBe(false);
  });

  it('refuses staff, deactivated, other-company and unknown targets, and bad PINs — nothing written', async () => {
    await expectCode(recover(ID.staff), 'not-a-manager');
    await expectCode(recover(ID.gone), 'not-a-manager');
    await expectCode(recover(ID.foreign), 'unknown-employee');
    await expectCode(recover(ID.unknown), 'unknown-employee');
    expect((await recover(ID.mgrA, '111111')).ok).toBe(false);
    expect(await recover(ID.mgrA, PIN, PIN2)).toEqual({ ok: false, refusal: 'confirmation_mismatch' });
    await nothingWritten();
  });
});

describe('what these cores must never do', () => {
  it('no PIN, hash or credential in any event or error message', async () => {
    await boot(ID.mgrA);
    await recover(ID.mgrA, PIN2);
    const stored = (await credential(ID.mgrA))!.pin_credential!;
    const dump = JSON.stringify(await events());
    for (const secret of [PIN, PIN2, stored, '$pos-pin$']) expect(dump).not.toContain(secret);

    const err = await expectCode(boot(ID.mgrA, PIN), 'manager-exists');
    for (const secret of [PIN, stored]) expect(err.message).not.toContain(secret);
  });

  it('the public functions take no clock, and the At variants are not in the barrel', () => {
    expect(bootstrapManagerPin.length).toBe(2);
    expect(recoverManagerPin.length).toBe(2);
    const barrel = readFileSync(fileURLToPath(new URL('../../src/staff/index.ts', import.meta.url)), 'utf8');
    // D-512: credential-setting cores are reached by path from the (future) CLI only — never the barrel.
    expect(barrel).not.toMatch(/bootstrap|recoverManager/i);
  });
});
