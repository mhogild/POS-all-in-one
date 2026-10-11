/**
 * Item 5 build unit S-U1b — the in-process employee API (`.planning/staff-authority/PLAN.md` §3; SPEC
 * AC-5…AC-8; D-453, D-455, D-456, D-463, D-478).
 *
 * Runs on whichever driver `DATABASE_URL` selects. Everything goes through the APP handle, which on the
 * Postgres leg is `pos_app` with UPDATE on `(first_name, sur_name, role, deactivated_at)` only (D-455),
 * so a green Postgres leg also proves every statement here is `pos_app`-compatible. PGlite is a single
 * superuser and proves nothing about privilege (D-186).
 *
 * Every name comes from `./support/synthetic` (AC-14); the last block checks that.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import type { Db } from '../../src/db/port';
import {
  FIRST_NAME_MAX,
  SUR_NAME_MAX,
  StaffError,
  createEmployee,
  deactivateEmployee,
  getEmployee,
  listEmployees,
  updateEmployee,
  type CreateEmployeeInput,
  type StaffErrorCode,
  type UpdateEmployeeInput,
} from '../../src/staff';
import { mapConstraintError } from '../../src/staff/employees';
import { closeTestHandles, freshTestDb } from '../support/db-handles';
import { SYNTHETIC, syntheticOfLength } from './support/synthetic';

const A = '018f7a00-0005-7000-8000-0000000000a1';
const B = '018f7a00-0005-7000-8000-0000000000b1';
const UNKNOWN_COMPANY = '018f7a00-0005-7000-8000-0000000000c1';
const UNKNOWN_EMPLOYEE = '018f7a00-0005-7000-8000-0000000000e1';

afterEach(async () => {
  await closeTestHandles();
});

async function setup(): Promise<Db> {
  const { app } = await freshTestDb();
  await app.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3), ($4, $5, $6)', [
    A, '15150101', 'TEST-ONLY S-U1b A ApS',
    B, '15150102', 'TEST-ONLY S-U1b B ApS',
  ]);
  return app;
}

function input(over: Partial<CreateEmployeeInput> = {}): CreateEmployeeInput {
  return { companyId: A, empId: '1002', firstName: SYNTHETIC.first, surName: SYNTHETIC.sur, ...over };
}

async function refusal(promise: Promise<unknown>): Promise<StaffError> {
  const error = await promise.then(
    () => { throw new Error('expected a StaffError, got success'); },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(StaffError);
  return error as StaffError;
}

async function expectCode(promise: Promise<unknown>, code: StaffErrorCode, field?: string): Promise<void> {
  const error = await refusal(promise);
  expect(error.code).toBe(code);
  if (field !== undefined) expect(error.field).toBe(field);
}

interface RawRow {
  id: string; company_id: string; emp_id: string; name: string | null; first_name: string; sur_name: string;
  role: string; created_at: Date; deactivated_at: Date | null;
}
async function raw(db: Db): Promise<RawRow[]> {
  return db.query<RawRow>(
    `SELECT id, company_id, emp_id, name, first_name, sur_name, role, created_at, deactivated_at
       FROM employee ORDER BY company_id, emp_id COLLATE "C"`,
  );
}

describe('AC-5 createEmployee', () => {
  it('stores a validated record and returns it; created_at is the DB instant; name stays NULL', async () => {
    const db = await setup();
    const before = (await db.query<{ now: Date }>('SELECT now() AS now'))[0]!.now;
    const e = await createEmployee(db, input());
    expect(e).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown as string,
      companyId: A, empId: '1002', firstName: SYNTHETIC.first, surName: SYNTHETIC.sur, role: 'staff',
      createdAt: expect.any(Date) as unknown as Date, deactivatedAt: null,
    });
    const after = (await db.query<{ now: Date }>('SELECT now() AS now'))[0]!.now;
    // created_at is the DB's now() at the INSERT (D-450), bracketed by the DB clock on both sides;
    // createEmployee never supplies it (pos_app's table-level INSERT could, so the code must not).
    expect(e.createdAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(e.createdAt.getTime()).toBeLessThanOrEqual(after.getTime());
    const [row] = await raw(db);
    expect(row).toMatchObject({ id: e.id, company_id: A, emp_id: '1002', name: null, role: 'staff', deactivated_at: null });
    expect(row!.created_at.getTime()).toBe(e.createdAt.getTime());
    expect(await getEmployee(db, A, e.id)).toEqual(e);
  });

  it('accepts role manager; refuses any other role', async () => {
    const db = await setup();
    expect((await createEmployee(db, input({ role: 'manager' }))).role).toBe('manager');
    await expectCode(createEmployee(db, input({ empId: '1003', role: 'owner' as never })), 'role-invalid', 'role');
  });

  it('NFC-normalises and trims names', async () => {
    const db = await setup();
    const e = await createEmployee(db, input({ firstName: `  ${SYNTHETIC.decomposed} `, surName: `　${SYNTHETIC.sur} ` }));
    expect(e.firstName).toBe(SYNTHETIC.composed);
    expect(e.surName).toBe(SYNTHETIC.sur);
    expect((await raw(db))[0]!.first_name).toBe(SYNTHETIC.composed);
  });

  it('bounds names in code points (String50 / String100), like the DB CHECK', async () => {
    const db = await setup();
    const ok = await createEmployee(db, input({ firstName: syntheticOfLength(FIRST_NAME_MAX), surName: syntheticOfLength(SUR_NAME_MAX) }));
    expect([...ok.firstName]).toHaveLength(50);
    expect([...ok.surName]).toHaveLength(100);
    await expectCode(createEmployee(db, input({ empId: '2', firstName: syntheticOfLength(FIRST_NAME_MAX + 1) })), 'name-invalid', 'firstName');
    await expectCode(createEmployee(db, input({ empId: '3', surName: syntheticOfLength(SUR_NAME_MAX + 1) })), 'name-invalid', 'surName');
  });

  it.each([
    ['empty', ''],
    ['whitespace only', ' 　 '],
    ['C0 inside', `${SYNTHETIC.first}\u0001x`],
    ['tab inside', `${SYNTHETIC.first}\tx`],
    ['trailing newline', `${SYNTHETIC.first}\n`],
    ['DEL', `${SYNTHETIC.first}\u007F`],
    ['C1 (NEL)', `${SYNTHETIC.first}\u0085`],
    ['lone surrogate', `${SYNTHETIC.first}\uD800`],
    ['RLO bidi override U+202E (Cf)', `${SYNTHETIC.first}‮x`],
    ['LRI bidi isolate U+2066 (Cf)', `⁦${SYNTHETIC.first}`],
    ['zero-width space U+200B (Cf)', `${SYNTHETIC.first}​x`],
    ['zero-width joiner U+200D (Cf)', `${SYNTHETIC.first}‍x`],
    ['BOM U+FEFF (Cf)', `﻿${SYNTHETIC.first}`],
    ['soft hyphen U+00AD (Cf)', `${SYNTHETIC.first}­x`],
    ['not a string', 42 as unknown as string],
  ])('refuses a name that is %s (name-invalid), writing nothing', async (_label, bad) => {
    const db = await setup();
    await expectCode(createEmployee(db, input({ firstName: bad })), 'name-invalid', 'firstName');
    await expectCode(createEmployee(db, input({ surName: bad })), 'name-invalid', 'surName');
    expect(await raw(db)).toEqual([]);
  });

  it.each([
    ['empty', ''],
    ['leading space', ' 1002'],
    ['trailing space', '1002 '],
    ['leading NBSP', ' 1002'],
    ['trailing ideographic space', '1002　'],
    ['semicolon', '10;02'],
    ['LF inside', '10\n02'],
    ['37 characters', '1'.repeat(37)],
    ['NUL', '10\u000002'],
  ])('refuses an empId that is %s (emp-id-invalid), from the DB CHECK', async (_label, bad) => {
    const db = await setup();
    await expectCode(createEmployee(db, input({ empId: bad })), 'emp-id-invalid', 'empId');
    expect(await raw(db)).toEqual([]);
  });

  it('stores empId exactly as given (36 characters, inner space)', async () => {
    const db = await setup();
    const e = await createEmployee(db, input({ empId: 'A'.repeat(35) + 'Z' }));
    expect(e.empId).toBe('A'.repeat(35) + 'Z');
    const f = await createEmployee(db, input({ empId: 'kasse 2' }));
    expect(f.empId).toBe('kasse 2');
  });

  it('empId is unique per company, deactivated included (emp-id-taken); another company may reuse it', async () => {
    const db = await setup();
    const first = await createEmployee(db, input());
    await expectCode(createEmployee(db, input({ firstName: SYNTHETIC.first2 })), 'emp-id-taken', 'empId');
    await deactivateEmployee(db, A, first.id);
    await expectCode(createEmployee(db, input({ firstName: SYNTHETIC.first2 })), 'emp-id-taken', 'empId');
    const inB = await createEmployee(db, input({ companyId: B }));
    expect(inB.empId).toBe('1002');
  });

  it('an unknown company is company-not-found; a malformed one invalid-uuid', async () => {
    const db = await setup();
    await expectCode(createEmployee(db, input({ companyId: UNKNOWN_COMPANY })), 'company-not-found', 'companyId');
    await expectCode(createEmployee(db, input({ companyId: 'not-a-uuid' })), 'invalid-uuid', 'companyId');
    expect(await raw(db)).toEqual([]);
  });

  it('never takes created_at or id from the caller', async () => {
    const db = await setup();
    const sneaky = { ...input(), id: UNKNOWN_EMPLOYEE, createdAt: new Date('2000-01-01T00:00:00Z') } as CreateEmployeeInput;
    const e = await createEmployee(db, sneaky);
    expect(e.id).not.toBe(UNKNOWN_EMPLOYEE);
    expect(e.createdAt.getUTCFullYear()).toBeGreaterThan(2000);
  });
});

describe('AC-6 updateEmployee', () => {
  it('changes firstName, surName and role only; immutable columns are untouched', async () => {
    const db = await setup();
    const e = await createEmployee(db, input());
    const [before] = await raw(db);
    const u = await updateEmployee(db, A, e.id, { firstName: ` ${SYNTHETIC.decomposed}`, surName: SYNTHETIC.sur2, role: 'manager' });
    expect(u).toEqual({ ...e, firstName: SYNTHETIC.composed, surName: SYNTHETIC.sur2, role: 'manager' });
    const [after] = await raw(db);
    expect(after).toEqual({ ...before, first_name: SYNTHETIC.composed, sur_name: SYNTHETIC.sur2, role: 'manager' });
  });

  it('a partial patch changes only what it names', async () => {
    const db = await setup();
    const e = await createEmployee(db, input());
    expect(await updateEmployee(db, A, e.id, { surName: SYNTHETIC.sur2 })).toEqual({ ...e, surName: SYNTHETIC.sur2 });
    expect(await updateEmployee(db, A, e.id, { role: 'manager' })).toEqual({ ...e, surName: SYNTHETIC.sur2, role: 'manager' });
  });

  it('validates like create, and writes nothing on refusal', async () => {
    const db = await setup();
    const e = await createEmployee(db, input());
    await expectCode(updateEmployee(db, A, e.id, { firstName: '  ' }), 'name-invalid', 'firstName');
    await expectCode(updateEmployee(db, A, e.id, { surName: syntheticOfLength(SUR_NAME_MAX + 1) }), 'name-invalid', 'surName');
    await expectCode(updateEmployee(db, A, e.id, { firstName: SYNTHETIC.first2, role: 'owner' as never }), 'role-invalid', 'role');
    expect(await getEmployee(db, A, e.id)).toEqual(e);
  });

  it('an empty patch is empty-patch; empId is not a parameter (an empId key changes nothing)', async () => {
    const db = await setup();
    const e = await createEmployee(db, input());
    await expectCode(updateEmployee(db, A, e.id, {}), 'empty-patch', 'patch');
    await expectCode(updateEmployee(db, A, e.id, null as unknown as UpdateEmployeeInput), 'empty-patch', 'patch');
    const smuggled = { empId: '9999', companyId: B, createdAt: new Date(0) } as unknown as UpdateEmployeeInput;
    await expectCode(updateEmployee(db, A, e.id, smuggled), 'empty-patch', 'patch');
    expect(await getEmployee(db, A, e.id)).toEqual(e);
  });

  it('a patch with any unknown key is refused whole, even beside valid keys (D-495)', async () => {
    const db = await setup();
    const e = await createEmployee(db, input());
    for (const extra of [{ empId: '9999' }, { companyId: B }, { deactivatedAt: null }, { firstname: SYNTHETIC.first3 }]) {
      const mixed = { firstName: SYNTHETIC.first2, role: 'manager', ...extra } as unknown as UpdateEmployeeInput;
      const err = await refusal(updateEmployee(db, A, e.id, mixed));
      expect(err.code).toBe('empty-patch');
      expect(err.field).toBe('patch');
      expect(err.message).toContain(Object.keys(extra)[0]!);
      expect(err.message).not.toContain(SYNTHETIC.first3);
    }
    expect(await getEmployee(db, A, e.id)).toEqual(e);
  });

  it('refuses a deactivated employee (employee-deactivated)', async () => {
    const db = await setup();
    const e = await createEmployee(db, input());
    const d = await deactivateEmployee(db, A, e.id);
    await expectCode(updateEmployee(db, A, e.id, { firstName: SYNTHETIC.first2 }), 'employee-deactivated', 'id');
    expect(await getEmployee(db, A, e.id)).toEqual(d);
  });

  it('an unknown employee is employee-not-found; malformed ids are invalid-uuid', async () => {
    const db = await setup();
    await expectCode(updateEmployee(db, A, UNKNOWN_EMPLOYEE, { role: 'manager' }), 'employee-not-found', 'id');
    await expectCode(updateEmployee(db, A, 'x', { role: 'manager' }), 'invalid-uuid', 'id');
    await expectCode(updateEmployee(db, 'x', UNKNOWN_EMPLOYEE, { role: 'manager' }), 'invalid-uuid', 'companyId');
  });
});

describe('AC-7 deactivateEmployee', () => {
  it('stamps deactivated_at once; a repeat returns the original stamp; the row stays', async () => {
    const db = await setup();
    const e = await createEmployee(db, input());
    const first = await deactivateEmployee(db, A, e.id);
    expect(first).toEqual({ ...e, deactivatedAt: expect.any(Date) as unknown as Date });
    expect(first.deactivatedAt!.getTime()).toBeGreaterThanOrEqual(e.createdAt.getTime());
    await new Promise((r) => setTimeout(r, 5));
    const second = await deactivateEmployee(db, A, e.id);
    expect(second).toEqual(first);
    const rows = await raw(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.deactivated_at!.getTime()).toBe(first.deactivatedAt!.getTime());
  });

  it('an unknown employee is employee-not-found; malformed ids are invalid-uuid', async () => {
    const db = await setup();
    await expectCode(deactivateEmployee(db, A, UNKNOWN_EMPLOYEE), 'employee-not-found', 'id');
    await expectCode(deactivateEmployee(db, A, 'nope'), 'invalid-uuid', 'id');
    await expectCode(deactivateEmployee(db, '', UNKNOWN_EMPLOYEE), 'invalid-uuid', 'companyId');
  });
});

describe('AC-8 tenant isolation', () => {
  it("company B's id on company A's employee: get null, update/deactivate employee-not-found, nothing changes", async () => {
    const db = await setup();
    const a = await createEmployee(db, input());
    const b = await createEmployee(db, input({ companyId: B, firstName: SYNTHETIC.first2 }));
    const before = await raw(db);

    expect(await getEmployee(db, B, a.id)).toBeNull();
    expect(await getEmployee(db, A, b.id)).toBeNull();
    for (const [company, target] of [[B, a.id], [A, b.id], [UNKNOWN_COMPANY, a.id]] as const) {
      const u = await refusal(updateEmployee(db, company, target, { role: 'manager' }));
      const d = await refusal(deactivateEmployee(db, company, target));
      for (const err of [u, d]) {
        expect(err.code).toBe('employee-not-found');
        expect(err.message).not.toContain(SYNTHETIC.first);
        expect(err.message).not.toContain(SYNTHETIC.first2);
      }
    }
    // A foreign deactivated employee looks exactly like an unknown one, not like `employee-deactivated`.
    await deactivateEmployee(db, B, b.id);
    await expectCode(updateEmployee(db, A, b.id, { role: 'manager' }), 'employee-not-found');

    const after = await raw(db);
    expect(after.find((r) => r.id === a.id)).toEqual(before.find((r) => r.id === a.id));
  });

  it('lists only that company, ordered by emp_id (byte order), deactivated only on request', async () => {
    const db = await setup();
    const e10 = await createEmployee(db, input({ empId: '10' }));
    const e2 = await createEmployee(db, input({ empId: '2', firstName: SYNTHETIC.first2 }));
    const eB = await createEmployee(db, input({ empId: 'B', firstName: SYNTHETIC.first3 }));
    const ea = await createEmployee(db, input({ empId: 'a' }));
    await createEmployee(db, input({ companyId: B, empId: '1' }));

    expect((await listEmployees(db, A)).map((e) => e.empId)).toEqual(['10', '2', 'B', 'a']);
    const d = await deactivateEmployee(db, A, e2.id);
    expect(await listEmployees(db, A)).toEqual([e10, eB, ea]);
    expect(await listEmployees(db, A, { includeDeactivated: false })).toEqual([e10, eB, ea]);
    expect(await listEmployees(db, A, { includeDeactivated: true })).toEqual([e10, d, eB, ea]);
    expect((await listEmployees(db, B)).map((e) => e.empId)).toEqual(['1']);
    expect(await listEmployees(db, UNKNOWN_COMPANY)).toEqual([]);
    await expectCode(listEmployees(db, 'bad'), 'invalid-uuid', 'companyId');
  });
});

describe('D-495 no PII through DB errors', () => {
  const synthetic = (code: string, constraint: string): Error =>
    Object.assign(new Error(`new row for relation "employee" violates check constraint "${constraint}" (${SYNTHETIC.first})`), {
      code,
      constraint,
      severity: 'ERROR',
      table: 'employee',
      detail: `Failing row contains (x, ${SYNTHETIC.first}, ${SYNTHETIC.sur}, staff).`,
      where: `SQL statement with ${SYNTHETIC.sur2}`,
      cause: { detail: SYNTHETIC.first2 },
    });

  function expectNoNames(err: Error): void {
    const everything = [
      err.message,
      String(err.stack),
      JSON.stringify(err),
      JSON.stringify(err, Object.getOwnPropertyNames(err)),
    ].join('\n');
    for (const name of [SYNTHETIC.first, SYNTHETIC.sur, SYNTHETIC.sur2, SYNTHETIC.first2]) {
      expect(everything).not.toContain(name);
    }
    expect((err as { cause?: unknown }).cause).toBeUndefined();
    expect((err as { detail?: unknown }).detail).toBeUndefined();
    expect((err as { where?: unknown }).where).toBeUndefined();
  }

  it('the 0009 name CHECKs carry the constraint names the mapper expects', async () => {
    const db = await setup();
    for (const [column, len, constraint] of [
      ['first_name', FIRST_NAME_MAX + 1, 'employee_first_name_check'],
      ['sur_name', SUR_NAME_MAX + 1, 'employee_sur_name_check'],
    ] as const) {
      const other = column === 'first_name' ? 'sur_name' : 'first_name';
      const error = await db
        .query(`INSERT INTO employee (id, company_id, emp_id, ${column}, ${other}) VALUES ($1, $2, $3, $4, $5)`, [
          UNKNOWN_EMPLOYEE, A, '1', syntheticOfLength(len), SYNTHETIC.sur,
        ])
        .then(() => undefined, (e: unknown) => e as { code?: unknown; constraint?: unknown });
      expect(error).toMatchObject({ code: '23514', constraint });
    }
  });

  it.each([
    ['employee_first_name_check', 'firstName'],
    ['employee_sur_name_check', 'surName'],
  ])('a %s violation is name-invalid on %s, without the row', (constraint, field) => {
    const err = mapConstraintError(synthetic('23514', constraint));
    expect(err).toBeInstanceOf(StaffError);
    expect((err as StaffError).code).toBe('name-invalid');
    expect((err as StaffError).field).toBe(field);
    expectNoNames(err);
  });

  it('any other DB error is wrapped: SQLSTATE and constraint only, no message, detail, where, row or cause', () => {
    const err = mapConstraintError(synthetic('23514', 'employee_role_check'));
    expect(err).not.toBeInstanceOf(StaffError);
    expect(err.message).toBe('employee write failed: SQLSTATE 23514, constraint employee_role_check');
    expectNoNames(err);
    const bare = mapConstraintError(Object.assign(new Error(SYNTHETIC.first), { code: 'XX000' }));
    expect(bare.message).toBe('employee write failed: SQLSTATE XX000, constraint none');
    expectNoNames(bare);
    expect(mapConstraintError(SYNTHETIC.first).message).not.toContain(SYNTHETIC.first);
  });
});

describe('AC-14 fixture names are synthetic', () => {
  const dir = fileURLToPath(new URL('./', import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));

  it('every SYNTHETIC name begins with "Test"', () => {
    for (const value of Object.values(SYNTHETIC)) expect(value.normalize('NFC')).toMatch(/^Test/);
  });

  it('no tests/staff file writes a firstName/surName string literal holding a letter of its own', () => {
    expect(files).toContain('employees.test.ts');
    // A quoted or template value; `${…}` substitutions (which must come from SYNTHETIC) are stripped
    // before looking for letters, so `\` ${SYNTHETIC.first}\`` passes and `'Planted'` fails.
    const nameValue = /\b(?:first|sur)_?[nN]ame\s*:\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/gu;
    const offenders: string[] = [];
    for (const file of files) {
      for (const m of readFileSync(`${dir}${file}`, 'utf8').matchAll(nameValue)) {
        if (/\p{L}/u.test((m[2] ?? '').replace(/\$\{[^}]*\}/g, ''))) offenders.push(`${file}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the check itself goes red on a planted literal', () => {
    const nameValue = /\b(?:first|sur)_?[nN]ame\s*:\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/gu;
    const planted = ['fir', 'stName: ', "'Planted'"].join('');
    const hits = [...planted.matchAll(nameValue)].filter((m) => /\p{L}/u.test(m[2] ?? ''));
    expect(hits).toHaveLength(1);
  });
});
