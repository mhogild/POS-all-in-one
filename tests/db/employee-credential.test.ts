/**
 * Item 5 build unit U-A2a — the `employee_credential` table and the four audit event types
 * (`.planning/staff-authority/AUTH-DESIGN.md` §1.3, §2, §5; decisions D-467, D-471, D-475, D-479, D-493).
 * Schema only: `verifyPin` and the lock arithmetic are U-A2b.
 *
 * The migration is found by its `_employee_credential_and_auth_events.sql` suffix, NEVER by number: it is
 * numbered at integration (LANES R-2) and a renumber must not touch this file.
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, Postgres 17 in CI. The grant itself is
 * pinned by `role-separation.test.ts` (PRIVILEGE_MATRIX + 7c/7d); the SAF-T mapping and the distinct
 * `basics` rows by `tests/export/contract.test.ts` and `tests/export/assemble.test.ts`.
 *
 * Every value below is synthetic. The encoded credentials are U-A1-SHAPED strings built from fixed bytes;
 * none was derived from a PIN.
 */
import { copyFile, mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import { EVENT_TYPES } from '../../src/contract/types';
import { TRANSACTION_BEARING_EVENT_TYPES } from '../../src/core/replay';
import { createDb, type Db } from '../../src/db/port';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { createDevTestPepperPort, encodePinCredential, hashNewPin } from '../../src/staff';
import { closeTestHandles, freshTestDb, IS_POSTGRES_LEG, openTestHandles } from '../support/db-handles';
import { resetPublicSchema } from '../support/reset-schema';

const LEG = IS_POSTGRES_LEG ? 'Postgres' : 'PGlite';
const SUFFIX = '_employee_credential_and_auth_events.sql';
const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations/', import.meta.url));

/** The four audit event types of AUTH-DESIGN §5, by their exact names. */
const AUTH_EVENT_TYPES = ['staff.signed_in', 'staff.signed_out', 'authority.approved', 'staff.account_changed'] as const;

const ID = {
  company: '018f7c00-00a2-7000-8000-000000000001',
  otherCompany: '018f7c00-00a2-7000-8000-000000000002',
  employee: '018f7c00-00a2-7000-8000-000000000011',
  employee2: '018f7c00-00a2-7000-8000-000000000012',
  otherEmployee: '018f7c00-00a2-7000-8000-000000000013',
  missingEmployee: '018f7c00-00a2-7000-8000-0000000000ff',
} as const;

/** A U-A1-shaped encoded credential (`$pos-pin$v1$scrypt$…`) from fixed bytes — derived from no PIN. */
const SYNTHETIC_CREDENTIAL = `$pos-pin$v1$scrypt$ln=15,r=8,p=1,len=32$pv=1$${Buffer.alloc(16, 0x01).toString('base64')}$${Buffer.alloc(32, 0xcd).toString('base64')}`;

afterEach(async () => {
  await closeTestHandles();
});

async function migrationFile(): Promise<string> {
  const matches = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(SUFFIX));
  expect(matches, `exactly one migration ending ${SUFFIX}`).toHaveLength(1);
  return matches[0] as string;
}

async function migrationSql(): Promise<string> {
  return readFile(join(MIGRATIONS_DIR, await migrationFile()), 'utf8');
}

async function seed(db: Db): Promise<void> {
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3), ($4, $5, $6)', [
    ID.company,
    '15150021',
    'TEST-ONLY U-A2a ApS',
    ID.otherCompany,
    '15150022',
    'TEST-ONLY U-A2a Anden ApS',
  ]);
  await db.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES
       ($1, $4, '2001', 'Test', 'Medarbejder-2001'),
       ($2, $4, '2002', 'Test', 'Medarbejder-2002'),
       ($3, $5, '2001', 'Test', 'Medarbejder-Anden-2001')`,
    [ID.employee, ID.employee2, ID.otherEmployee, ID.company, ID.otherCompany],
  );
}

interface CredentialRow {
  readonly employeeId?: string;
  readonly companyId?: string;
  readonly pinCredential?: string | null;
  readonly failedCount?: number;
  readonly lockedUntil?: string | null;
  readonly setAt?: string | null;
  readonly mustSet?: boolean;
  readonly setupExpiresAt?: string | null;
}

async function insertCredential(db: Db, row: CredentialRow = {}): Promise<unknown[]> {
  return db.query(
    `INSERT INTO employee_credential
       (employee_id, company_id, pin_credential, failed_count, locked_until, set_at, must_set, setup_expires_at)
     VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7, $8::timestamptz)`,
    [
      row.employeeId ?? ID.employee,
      row.companyId ?? ID.company,
      row.pinCredential === undefined ? SYNTHETIC_CREDENTIAL : row.pinCredential,
      row.failedCount ?? 0,
      row.lockedUntil ?? null,
      row.setAt === undefined ? '2026-10-11T08:00:00Z' : row.setAt,
      row.mustSet ?? false,
      row.setupExpiresAt ?? null,
    ],
  );
}

async function expectCode(code: string, attempt: () => Promise<unknown>, label: string): Promise<string> {
  const error = await attempt().then(
    () => undefined,
    (e: unknown) => e as { code?: unknown; message?: unknown },
  );
  expect(error, `${label}: must be refused`).toBeDefined();
  expect(String(error?.code), `${label}: ${String(error?.message)}`).toBe(code);
  return String(error?.message);
}

async function insertEvent(db: Db, eventId: string, eventType: string, saftEventType: string | null): Promise<unknown[]> {
  return db.query(
    `INSERT INTO journal_event (event_id, company_id, employee_id, event_type, occurred_at, payload, schema_version,
                                saft_event_type)
     VALUES ($1, $2, $3, $4, now(), '{}'::jsonb, 1, $5)`,
    [eventId, ID.company, ID.employee, eventType, saftEventType],
  );
}

async function credentialColumns(db: Db) {
  return db.query<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
    `SELECT column_name, data_type, is_nullable, column_default
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'employee_credential'
      ORDER BY column_name`,
  );
}

async function eventTypeChecks(db: Db): Promise<string[]> {
  const rows = await db.query<{ conname: string }>(
    `SELECT conname::text AS conname FROM pg_constraint
      WHERE conrelid = 'public.journal_event'::regclass AND contype = 'c'
        AND conname::text LIKE 'journal\\_event\\_event\\_type%'
      ORDER BY conname`,
  );
  return rows.map((r) => r.conname);
}

// ---------------------------------------------------------------------------------------------------

describe(`§1.3 — the employee_credential table [${LEG}]`, () => {
  it('has exactly the designed columns: the encoded credential, the lock counters, the set/reset state', async () => {
    const { owner } = await freshTestDb();
    const columns = await credentialColumns(owner);
    const byName = new Map(columns.map((c) => [c.column_name, c]));
    expect(columns.map((c) => c.column_name)).toEqual([
      'company_id',
      'employee_id',
      'failed_count',
      'locked_until',
      'must_set',
      'pin_credential',
      'set_at',
      'setup_expires_at',
    ]);
    expect(byName.get('pin_credential')).toMatchObject({ data_type: 'text', is_nullable: 'YES', column_default: null });
    expect(byName.get('failed_count')).toMatchObject({ data_type: 'integer', is_nullable: 'NO', column_default: '0' });
    expect(byName.get('must_set')).toMatchObject({ data_type: 'boolean', is_nullable: 'NO', column_default: 'true' });
    for (const ts of ['locked_until', 'set_at', 'setup_expires_at']) {
      expect(byName.get(ts), ts).toMatchObject({ data_type: 'timestamp with time zone', is_nullable: 'YES', column_default: null });
    }
    expect(byName.get('employee_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
    expect(byName.get('company_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
  });

  it('no PIN material anywhere in the schema except employee_credential.pin_credential; no PIN length is stored', async () => {
    const { owner } = await freshTestDb();
    const rows = await owner.query<{ c: string }>(
      `SELECT table_name || '.' || column_name AS c FROM information_schema.columns
        WHERE table_schema = 'public'
          AND column_name ~ '(pin|verifier|salt|pepper|kdf|secret|passw|passcode|credential)'
        ORDER BY 1`,
    );
    expect(rows.map((r) => r.c)).toEqual(['employee_credential.pin_credential']);
    // `employee` (read by SAF-T and the staff API) carries no credential column at all (§1.3).
    const employeeCols = await owner.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'employee'`,
    );
    expect(employeeCols.map((c) => c.column_name).sort()).toEqual(
      ['company_id', 'created_at', 'deactivated_at', 'emp_id', 'first_name', 'id', 'name', 'role', 'sur_name'],
    );
  });

  it('is mutable state, not a journal table: no trigger on it', async () => {
    const { owner } = await freshTestDb();
    const rows = await owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
        WHERE NOT t.tgisinternal AND c.relname = 'employee_credential'`,
    );
    expect(rows[0]?.n).toBe(0);
  });

  it('accepts a fresh must_set row with no credential, a set credential, an update of the lock columns, and a delete', async () => {
    const { app } = await freshTestDb();
    await seed(app);
    // A new employee (§6.1): must set a PIN, holds none.
    await insertCredential(app, { employeeId: ID.employee2, pinCredential: null, setAt: null, mustSet: true });
    // A reset (§6.1): credential cleared, a 10-minute self-set window.
    await app.query(
      `UPDATE employee_credential SET setup_expires_at = now() + interval '10 minutes' WHERE employee_id = $1`,
      [ID.employee2],
    );
    await insertCredential(app);
    // The fifth consecutive failure locks for one minute (§2.1); the counter keeps counting.
    const [locked] = await app.query<{ failed_count: number; locked: boolean }>(
      `UPDATE employee_credential SET failed_count = 5, locked_until = now() + interval '1 minute'
        WHERE employee_id = $1 RETURNING failed_count, locked_until IS NOT NULL AS locked`,
      [ID.employee],
    );
    expect(locked).toEqual({ failed_count: 5, locked: true });
    // A manager's clear resets both (§2.1).
    await app.query('UPDATE employee_credential SET failed_count = 0, locked_until = NULL WHERE employee_id = $1', [ID.employee]);
    // Deactivation deletes the verifier (§6.1).
    expect(await app.query('DELETE FROM employee_credential WHERE employee_id = $1 RETURNING 1', [ID.employee])).toHaveLength(1);
    const left = await app.query<{ employee_id: string }>('SELECT employee_id FROM employee_credential');
    expect(left).toEqual([{ employee_id: ID.employee2 }]);
  });

  it('accepts a real hashNewPin output (dev/test pepper) encoded by encodePinCredential, and an Argon2id-shaped future form', async () => {
    const { app } = await freshTestDb();
    await seed(app);
    const pepper = createDevTestPepperPort({
      keys: new Map([[1, Buffer.alloc(32, 0x5a)]]),
      currentVersion: 1,
      env: { NODE_ENV: 'test' } as NodeJS.ProcessEnv,
    });
    // A synthetic PIN for a synthetic employee; only its encoded verifier reaches the database.
    const result = await hashNewPin({ pin: '3719', confirmation: '3719', role: 'staff', companyId: ID.company, employeeId: ID.employee }, pepper);
    if (!result.ok) throw new Error(`enrolment refused: ${result.refusal}`);
    const encoded = encodePinCredential(result.credential);
    expect(encoded).not.toContain('3719');
    await insertCredential(app, { pinCredential: encoded });
    const lazyUpgrade = `$pos-pin$v2$argon2id$m=19456,t=2,p=1,len=32$pv=2$${Buffer.alloc(16, 2).toString('base64')}$${Buffer.alloc(32, 3).toString('base64')}`;
    await insertCredential(app, { employeeId: ID.employee2, pinCredential: lazyUpgrade });
    const rows = await app.query<{ pin_credential: string }>('SELECT pin_credential FROM employee_credential ORDER BY employee_id');
    expect(rows.map((r) => r.pin_credential)).toEqual([encoded, lazyUpgrade]);
  });

  it('refuses every shape the design rules out (23514), and a missing, foreign or duplicate employee (23503/23505)', async () => {
    const { app } = await freshTestDb();
    await seed(app);
    const refusals: [string, string, CredentialRow][] = [
      ['23514', 'a credential not in the U-A1 encoded form', { pinCredential: '1234' }],
      ['23514', 'a bare scrypt hash without the $pos-pin$ prefix', { pinCredential: `$scrypt$${'A'.repeat(40)}` }],
      ['23514', 'an empty credential', { pinCredential: '' }],
      ['23514', 'a plaintext PIN behind the prefix', { pinCredential: '$pos-pin$1234' }],
      ['23514', 'a plaintext PIN in the verifier slot', { pinCredential: SYNTHETIC_CREDENTIAL.replace(/[^$]+$/, '1234!') }],
      ['23514', 'a missing verifier segment', { pinCredential: SYNTHETIC_CREDENTIAL.replace(/[$][^$]+$/, '') }],
      ['23514', 'a trailing extra segment', { pinCredential: `${SYNTHETIC_CREDENTIAL}$AAAA` }],
      ['23514', 'pepper version 0', { pinCredential: SYNTHETIC_CREDENTIAL.replace('$pv=1$', '$pv=0$') }],
      ['23514', 'a newline inside', { pinCredential: `${SYNTHETIC_CREDENTIAL}
` }],
      ['23514', 'an over-long credential', { pinCredential: `$pos-pin$${'A'.repeat(600)}` }],
      ['23514', 'a negative failure count', { failedCount: -1 }],
      ['23514', 'a credential without set_at', { setAt: null }],
      ['23514', 'set_at without a credential', { pinCredential: null, mustSet: true }],
      ['23514', 'a usable row (must_set false) with no credential', { pinCredential: null, setAt: null, mustSet: false }],
      ['23514', 'a self-set window on a row that need not set a PIN', { setupExpiresAt: '2026-10-11T08:10:00Z' }],
      ['23514', 'a lock before five consecutive failures', { failedCount: 4, lockedUntil: '2026-10-11T08:01:00Z' }],
      ['23503', 'an employee that does not exist', { employeeId: ID.missingEmployee }],
      ['23503', "another company's employee under this company (tenant key)", { employeeId: ID.otherEmployee }],
      ['23503', "this company's employee under another company (tenant key)", { companyId: ID.otherCompany }],
    ];
    for (const [code, label, row] of refusals) {
      await expectCode(code, () => insertCredential(app, row), label);
    }
    await insertCredential(app);
    await expectCode('23505', () => insertCredential(app), 'a second credential row for one employee');
    await expectCode(
      '23502',
      () => app.query('INSERT INTO employee_credential (employee_id, company_id) VALUES ($1, NULL)', [ID.employee2]),
      'no company',
    );
    const n = await app.query<{ n: number }>('SELECT count(*)::int AS n FROM employee_credential');
    expect(n[0]?.n).toBe(1);
  });
});

describe(`§5 — the four audit event types in journal_event [${LEG}]`, () => {
  it('EVENT_TYPES is the seventeen (item 7 adds the drawer events after these); the design\'s four names sit at 10..13; none is transaction-bearing (replay materialises nothing)', () => {
    expect(EVENT_TYPES).toHaveLength(24);   // item 6 U-T1 adds the six open-order types (0014); item 8 U-K1 adds kitchen.ticket_done (0017)
    expect(EVENT_TYPES.slice(10, 14)).toEqual([...AUTH_EVENT_TYPES]);
    for (const type of AUTH_EVENT_TYPES) {
      expect(TRANSACTION_BEARING_EVENT_TYPES).not.toContain(type);
      expect(PENDING_ADVISOR_MAPPING.eventType[type], type).toBeDefined();
    }
  });

  it('each new type is insertable with its saft_event_type pointer, refused without one (23502)', async () => {
    const { app } = await freshTestDb();
    await seed(app);
    for (const [i, type] of AUTH_EVENT_TYPES.entries()) {
      await expectCode('23502', () => insertEvent(app, `018f7c00-00a2-7000-8000-0000000002${i}0`, type, null), `${type} without saft_event_type`);
      await insertEvent(app, `018f7c00-00a2-7000-8000-0000000002${i}1`, type, type);
    }
    const rows = await app.query<{ event_type: string; saft_event_type: string }>(
      'SELECT event_type, saft_event_type FROM journal_event ORDER BY event_id',
    );
    expect(rows).toEqual(AUTH_EVENT_TYPES.map((t) => ({ event_type: t, saft_event_type: t })));
  });

  it('an event type outside the sixteen is refused by journal_event_event_type_chk; 0001\'s inline CHECK is gone', async () => {
    const { app, owner } = await freshTestDb();
    await seed(app);
    for (const invented of ['staff.pin_failed', 'staff.signed_in ', 'authority.denied']) {
      const message = await expectCode('23514', () => insertEvent(app, '018f7c00-00a2-7000-8000-0000000003ff', invented, invented), invented);
      expect(message).toMatch(/journal_event_event_type_chk/);
    }
    expect(await eventTypeChecks(owner)).toEqual(['journal_event_event_type_chk']);
  });
});

describe(`idempotence and applying over an existing journal [${LEG}]`, () => {
  it('re-executing the raw file on a migrated database is a no-op: one event-type CHECK, same columns, rows kept', async () => {
    const { owner } = await freshTestDb();
    await seed(owner);
    await insertCredential(owner);
    await insertEvent(owner, '018f7c00-00a2-7000-8000-000000000401', 'staff.signed_in', 'staff.signed_in');
    const columnsBefore = await credentialColumns(owner);
    const sql = await migrationSql();

    await owner.query(sql);
    await owner.query(sql);

    expect(await credentialColumns(owner)).toEqual(columnsBefore);
    expect(await eventTypeChecks(owner)).toEqual(['journal_event_event_type_chk']);
    const creds = await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM employee_credential');
    expect(creds[0]?.n).toBe(1);
    const events = await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM journal_event');
    expect(events[0]?.n).toBe(1);
    const idx = await owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'employee_company_id_id_key'`,
    );
    expect(idx[0]?.n).toBe(1);
  });

  it('the migration runner skips it on a second run, and records it once', async () => {
    const { owner } = await freshTestDb();
    const version = (await migrationFile()).replace(/\.sql$/, '');
    const second = await migrate(owner);
    expect(second.find((m) => m.version === version)).toEqual({ version, skipped: true });
    const rows = await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM schema_migrations WHERE version = $1', [version]);
    expect(rows[0]?.n).toBe(1);
  });

  it('applies to a database whose journal already holds events, and leaves every row as it was', async () => {
    const file = await migrationFile();
    const earlier = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql') && f < file).sort();
    const dir = await mkdtemp(join(tmpdir(), 'pos-before-employee-credential-'));
    for (const f of earlier) await copyFile(join(MIGRATIONS_DIR, f), join(dir, f));
    const { owner } = await openTestHandles();
    await resetPublicSchema(owner);
    await migrate(owner, dir);
    await seed(owner);
    await insertEvent(owner, '018f7c00-00a2-7000-8000-000000000501', 'sale.started', 'sale.started');
    await expectCode('23514', () => insertEvent(owner, '018f7c00-00a2-7000-8000-000000000502', 'staff.signed_in', 'staff.signed_in'), 'before');
    const before = await owner.query<{ r: string }>('SELECT row_to_json(e)::text AS r FROM journal_event e');

    await migrate(owner);

    expect(await owner.query<{ r: string }>('SELECT row_to_json(e)::text AS r FROM journal_event e')).toEqual(before);
    await insertEvent(owner, '018f7c00-00a2-7000-8000-000000000502', 'staff.signed_in', 'staff.signed_in');
  });
});

describe('D-464 — the grants block refuses when pos_owner exists but pos_app does not', () => {
  // A dedicated in-process PGlite cluster, so creating a role touches nothing else. On the Postgres
  // leg both roles are provisioned cluster-wide and pos_app cannot be removed for one test: named skip.
  it.skipIf(IS_POSTGRES_LEG)('raises P0001 naming provision [PGlite only]', async () => {
    const db = await createDb('');
    try {
      await migrate(db); // no roles yet: every grants block NOTICEs and returns
      await db.query('CREATE ROLE pos_owner NOLOGIN');
      const sql = await migrationSql();
      const message = await expectCode('P0001', () => db.query(sql), 'grants block without pos_app');
      expect(message).toMatch(/pos_owner exists but pos_app does not/);
    } finally {
      await db.close();
    }
  });
});
