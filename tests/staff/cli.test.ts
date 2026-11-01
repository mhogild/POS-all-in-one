/**
 * U-A5b — the host-only CLI wrapper (`src/staff/cli.ts`): AUTH-DESIGN §6.3. The terminal, the database opener and the
 * pepper source are injected, so every refusal is exercised without a TTY, a socket or a key. The real entry
 * (`cli-main.ts`) configures no pepper source (S-2 open); a test pins that too.
 *
 * PGlite only here (PG17-unproven, D-224). Every value is synthetic.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DbDriver } from '../../src/db/port';
import { createDevTestPepperPort, verifyEmployeePin } from '../../src/staff';
import { assertLocalDatabaseUrl, runStaffCli, type CliHost } from '../../src/staff/cli';
import { closeTestHandles, freshTestDb, type TestHandles } from '../support/db-handles';

const ID = {
  company: '018f7e00-00a5-7000-8000-000000000001',
  otherCompany: '018f7e00-00a5-7000-8000-000000000002',
  location: '018f7e00-00a5-7000-8000-000000000003',
  register: '018f7e00-00a5-7000-8000-000000000005',
  manager: '018f7e00-00a5-7000-8000-000000000011',
  staff: '018f7e00-00a5-7000-8000-000000000012',
  foreign: '018f7e00-00a5-7000-8000-000000000013',
  unknown: '018f7e00-00a5-7000-8000-0000000000ff',
} as const;
const PIN = '830516';
const PIN2 = '604273';
const LOCAL_URL = 'postgres://pos_app:hunter2-test@localhost:5432/pos';
const pepper = createDevTestPepperPort({ keys: new Map([[1, Buffer.alloc(32, 0x3c)]]), currentVersion: 1, env: {} });

let h: TestHandles;

interface Harness { host: CliHost; out: string[]; err: string[]; calls: { open: number; pepper: number; secret: number } }

function harness(over: { tty?: boolean; url?: string | undefined; secrets?: string[]; pepperFails?: Error } = {}): Harness {
  const out: string[] = [];
  const err: string[] = [];
  const calls = { open: 0, pepper: 0, secret: 0 };
  const secrets = [...(over.secrets ?? [])];
  const tty = over.tty ?? true;
  const host: CliHost = {
    env: { DATABASE_URL: 'url' in over ? over.url : LOCAL_URL },
    io: {
      stdinIsTTY: tty,
      stdoutIsTTY: tty,
      out: (line) => void out.push(line),
      err: (line) => void err.push(line),
      readSecret: async () => {
        calls.secret += 1;
        const next = secrets.shift();
        if (next === undefined) throw new Error('test script ran out of secrets');
        return next;
      },
    },
    openDb: async () => {
      calls.open += 1;
      const db = h.app;
      return { query: (sql, params) => db.query(sql, params), transaction: (fn) => db.transaction(fn), close: async () => undefined } as DbDriver;
    },
    loadPepper: () => {
      calls.pepper += 1;
      if (over.pepperFails !== undefined) throw over.pepperFails;
      return pepper;
    },
  };
  return { host, out, err, calls };
}

const noEffects = (x: Harness): void => expect(x.calls).toEqual({ open: 0, pepper: 0, secret: 0 });
const credential = async (id: string) =>
  (await h.owner.query<{ pin_credential: string | null; must_set: boolean }>('SELECT pin_credential, must_set FROM employee_credential WHERE employee_id = $1', [id]))[0];
const accountEvents = async () =>
  h.owner.query<{ employee_id: string; payload: Record<string, unknown> }>("SELECT employee_id, payload FROM journal_event WHERE event_type = 'staff.account_changed' ORDER BY occurred_at");

beforeEach(async () => {
  h = await freshTestDb();
  await h.owner.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3), ($4, $5, $6)', [
    ID.company, '15150061', 'TEST-ONLY U-A5b CLI ApS', ID.otherCompany, '15150062', 'TEST-ONLY U-A5b CLI Anden ApS',
  ]);
  await h.owner.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [ID.location, ID.company, 'Test']);
  await h.owner.query(`INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, 'R-1', 'SN-C1')`, [ID.register, ID.company, ID.location]);
  await h.owner.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role) VALUES
       ($1, $4, '5001', 'Test', 'Leder', 'manager'), ($2, $4, '5002', 'Test', 'Medarbejder', 'staff'), ($3, $5, '5003', 'Test', 'Fremmed', 'manager')`,
    [ID.manager, ID.staff, ID.foreign, ID.company, ID.otherCompany],
  );
});

afterEach(async () => {
  await closeTestHandles();
});

describe('refusals before anything happens', () => {
  it.each([
    [[]],
    [['hello']],
    [['bootstrap']],
    [['bootstrap', '--company', ID.company]],
    [['bootstrap', '--company', ID.company, '--employee', 'not-a-uuid']],
    [['bootstrap', '--company', ID.company, '--employee', ID.manager, '--pin', PIN]],
    [['bootstrap', '--company', ID.company, '--employee', ID.manager, `--pin=${PIN}`]],
    [['bootstrap', '--company', ID.company, '--employee', ID.manager, PIN]],
    [['bootstrap', '--company', ID.company, '--employee', ID.manager, '--create-manager']],
    [['recover', '--company', ID.company]],
    [['recover', '--company', ID.company, '--employee', ID.manager, '--create-manager']],
    [['recover', '--company', ID.company, '--employee', ID.manager, '--company', ID.company]],
  ])('bad invocation %j: exit 2, no database, no pepper, no PIN read; a PIN in argv is never echoed', async (argv) => {
    const x = harness({ secrets: [PIN, PIN] });
    expect(await runStaffCli(argv, x.host)).toBe(2);
    expect(x.calls).toEqual({ open: 0, pepper: 0, secret: 0 });
    expect([...x.out, ...x.err].join('\n')).not.toContain(PIN);
    expect(x.err.join('\n')).toContain('usage');
  });

  it('refuses when stdin or stdout is not a TTY (exit 2) before anything else', async () => {
    for (const shape of [{ tty: false }]) {
      const x = harness({ ...shape, secrets: [PIN, PIN] });
      expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', ID.manager], x.host)).toBe(2);
      noEffects(x);
      expect(x.err.join('\n')).toContain('terminal');
    }
    const half = harness({ secrets: [PIN, PIN] });
    const host: CliHost = { ...half.host, io: { ...half.host.io, stdoutIsTTY: false } };
    expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', ID.manager], host)).toBe(2);
    noEffects(half);
  });

  it.each([
    ['unset', undefined, 'DATABASE_URL is not set'],
    ['blank', '  ', 'DATABASE_URL is not set'],
    ['remote host', 'postgres://pos_app:secretpw@db.example.com:5432/pos', 'not on this machine'],
    ['remote host with a loopback-looking name', 'postgres://localhost.example.com/pos', 'not on this machine'],
    ['remote host via ?host=', 'postgres://localhost/pos?host=db.example.com', 'not on this machine'],
    ['hostaddr', 'postgres://localhost/pos?hostaddr=10.0.0.5', 'not on this machine'],
    ['two hosts', 'postgres://localhost/pos?host=/var/run/postgresql&host=db.example.com', 'not on this machine'],
    ['wrong scheme', 'mysql://localhost/pos', 'not a postgres URL'],
    ['unreadable', 'not a url', 'not a postgres URL'],
  ])('refuses a database that is not this machine: %s (exit 1, nothing opened, the URL\'s password never printed)', async (_name, url, message) => {
    const x = harness({ url, secrets: [PIN, PIN] });
    expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', ID.manager], x.host)).toBe(1);
    noEffects(x);
    const text = [...x.out, ...x.err].join('\n');
    expect(text).toContain(message);
    expect(text).not.toMatch(/secretpw|hunter2|db\.example/);
  });

  it('accepts loopback hosts and a unix-socket directory', () => {
    for (const url of [LOCAL_URL, 'postgres://127.0.0.1/pos', 'postgresql://[::1]:5432/pos', 'postgres:///pos?host=/var/run/postgresql']) {
      expect(() => assertLocalDatabaseUrl(url), url).not.toThrow();
    }
  });

  it('without a configured pepper it stops before opening the database or reading a PIN', async () => {
    const missing = Object.assign(new Error('internal detail that must not be printed'), { name: 'PepperSourceNotConfiguredError' });
    const x = harness({ pepperFails: missing, secrets: [PIN, PIN] });
    expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', ID.manager], x.host)).toBe(1);
    expect(x.calls).toEqual({ open: 0, pepper: 1, secret: 0 });
    expect(x.err.join('\n')).toContain('S-2');
    expect(x.err.join('\n')).not.toContain('internal detail');
    const other = harness({ pepperFails: new Error(`bad key ${PIN}`), secrets: [PIN, PIN] });
    expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', ID.manager], other.host)).toBe(1);
    expect(other.calls.open).toBe(0);
    expect([...other.out, ...other.err].join('\n')).not.toContain(PIN);
  });

  it('the real entry point configures NO pepper source and reads no key file or pepper variable (S-2 open)', () => {
    const raw = readFileSync(fileURLToPath(new URL('../../src/staff/cli-main.ts', import.meta.url)), 'utf8');
    const source = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); // code only, not the header prose
    expect(source).toMatch(/loadPepper:[\s\S]*throw new PepperSourceNotConfiguredError/);
    expect(source).not.toMatch(/readFile|readFileSync|createDevTestPepperPort|PEPPER|process\.env\[['"][A-Z_]*(KEY|PEPPER)/);
  });
});

describe('bootstrap', () => {
  it('sets the first manager\'s PIN from two no-echo reads, journals bootstrap:true, and prints no PIN', async () => {
    const x = harness({ secrets: [PIN, PIN] });
    expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', ID.manager], x.host)).toBe(0);
    expect(x.calls).toEqual({ open: 1, pepper: 1, secret: 2 });
    expect(await credential(ID.manager)).toMatchObject({ must_set: false });
    expect(await accountEvents()).toEqual([{ employee_id: ID.manager, payload: { change: 'pin_set', subjectEmployeeId: ID.manager, bootstrap: true } }]);
    expect(await verifyEmployeePin(h.app, { companyId: ID.company, employeeId: ID.manager, pin: PIN, registerId: ID.register, pepper })).toEqual({ ok: true });
    expect([...x.out, ...x.err].join('\n')).not.toContain(PIN);
  });

  it('creates the manager when asked, then sets the PIN (synthetic names only)', async () => {
    await h.owner.query('DELETE FROM employee WHERE id = $1', [ID.manager]);
    const x = harness({ secrets: [PIN, PIN] });
    const argv = ['bootstrap', '--company', ID.company, '--create-manager', '--emp-id', '7001', '--first-name', 'Testa', '--sur-name', 'Testesen'];
    expect(await runStaffCli(argv, x.host)).toBe(0);
    const [created] = await h.owner.query<{ id: string; role: string }>("SELECT id, role FROM employee WHERE company_id = $1 AND emp_id = '7001'", [ID.company]);
    expect(created!.role).toBe('manager');
    expect(await credential(created!.id)).toMatchObject({ must_set: false });
  });

  it('refuses while a manager with a PIN exists — BEFORE a PIN is typed and before creating anyone', async () => {
    const first = harness({ secrets: [PIN, PIN] });
    expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', ID.manager], first.host)).toBe(0);
    const second = harness({ secrets: [PIN2, PIN2] });
    const argv = ['bootstrap', '--company', ID.company, '--create-manager', '--emp-id', '7002', '--first-name', 'Testb', '--sur-name', 'Testesen'];
    expect(await runStaffCli(argv, second.host)).toBe(1);
    expect(second.calls.secret).toBe(0);
    expect(second.err.join('\n')).toContain('manager-exists');
    expect(await h.owner.query("SELECT 1 FROM employee WHERE emp_id = '7002'")).toEqual([]);
    expect(await h.owner.query("SELECT 1 FROM journal_event WHERE event_type = 'staff.account_changed'")).toHaveLength(1);
  });

  it('refuses a non-manager, an unknown and a foreign employee (exit 1, nothing written)', async () => {
    for (const employee of [ID.staff, ID.unknown, ID.foreign]) {
      const x = harness({ secrets: [PIN, PIN] });
      expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', employee], x.host)).toBe(1);
      expect(x.err.join('\n')).toMatch(/not-a-manager|unknown-employee/);
    }
    expect(await h.owner.query('SELECT 1 FROM employee_credential')).toEqual([]);
    expect(await accountEvents()).toEqual([]);
  });

  it('re-prompts a policy-refused PIN (names the rule, not the PIN) and gives up after three', async () => {
    const ok = harness({ secrets: ['111111', '111111', '123456', '123456', PIN, PIN] });
    expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', ID.manager], ok.host)).toBe(0);
    expect(ok.calls.secret).toBe(6);
    expect(ok.err.join('\n')).toMatch(/all_same/);
    expect([...ok.out, ...ok.err].join('\n')).not.toMatch(/111111|123456/);

    const fresh = await freshTestDb();
    h = fresh;
    await h.owner.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [ID.company, '15150061', 'TEST-ONLY U-A5b CLI ApS']);
    await h.owner.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role) VALUES ($1, $2, '5001', 'Test', 'Leder', 'manager')`, [ID.manager, ID.company]);
    const bad = harness({ secrets: ['111111', '111111', '222222', '222222', '333333', '333333'] });
    expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', ID.manager], bad.host)).toBe(1);
    expect(bad.err.join('\n')).toContain('nothing was written');
    expect(await h.owner.query('SELECT 1 FROM employee_credential')).toEqual([]);
  });
});

describe('recover', () => {
  it('replaces an existing manager\'s PIN even when a manager holds one, journals recover:true', async () => {
    const first = harness({ secrets: [PIN, PIN] });
    expect(await runStaffCli(['bootstrap', '--company', ID.company, '--employee', ID.manager], first.host)).toBe(0);
    const x = harness({ secrets: [PIN2, PIN2] });
    expect(await runStaffCli(['recover', '--company', ID.company, '--employee', ID.manager], x.host)).toBe(0);
    expect(await verifyEmployeePin(h.app, { companyId: ID.company, employeeId: ID.manager, pin: PIN2, registerId: ID.register, pepper })).toEqual({ ok: true });
    expect((await accountEvents()).map((e) => e.payload)).toEqual([
      { change: 'pin_set', subjectEmployeeId: ID.manager, bootstrap: true },
      { change: 'pin_set', subjectEmployeeId: ID.manager, recover: true },
    ]);
    expect([...x.out, ...x.err].join('\n')).not.toContain(PIN2);
  });

  it('recover refuses a non-manager and never creates one', async () => {
    const x = harness({ secrets: [PIN, PIN] });
    expect(await runStaffCli(['recover', '--company', ID.company, '--employee', ID.staff], x.host)).toBe(1);
    expect(x.err.join('\n')).toContain('not-a-manager');
    expect(await h.owner.query('SELECT 1 FROM employee_credential')).toEqual([]);
  });
});
