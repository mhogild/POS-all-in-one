/**
 * S-U-5 — employee names in the SAF-T export (PLAN §6.5: J-71…J-77, AC-16.37…AC-16.42; amendments
 * SA-1…SA-7). ALL DATA IS TEST-ONLY: synthetic names, a TEST-ONLY software company name, TEST-ONLY
 * predefined payment codes (J-4).
 *
 * Data: the real signed journal (`buildSignedJournal({ paymentPredefined: true })`) with the full TEST-ONLY
 * DB master-data seed. Employees are inserted the way `tests/db/employee-master-data.test.ts` does — a
 * plain INSERT of `0009`'s columns, here through the app handle — with explicit `created_at`s:
 *
 * | empID          | created_at (UTC)        | Copenhagen            | referenced | note                       |
 * |----------------|-------------------------|-----------------------|------------|----------------------------|
 * | `1002`         | 2026-05-01T08:00:00Z    | 2026-05-01 10:00:00   | yes        | `Test` / `Medarbejder-1002` |
 * | `2001`         | 2026-03-31T22:00:30Z    | 2026-04-01 00:00:30   | yes        | XML specials (AC-16.40/41)  |
 * | `2002`         | 2026-01-31T23:30:00Z    | 2026-02-01 00:30:00   | yes        | 50 cp with 𝔄 / 100 cp (SA-6) |
 * | `2003`         | 2026-05-15T08:00:00Z    | 2026-05-15 10:00:00   | yes        | deactivated after its sale  |
 * | `9001`         | 2026-05-01T08:00:00Z    | 2026-05-01 10:00:00   | yes        | fixture manager (U-A4a): approves the journal's corrections, so its `authority.approved` events reference it; names `Test` / `Leder` |
 * | `UNREF-7731`   | 2026-05-01T08:00:00Z    | —                     | no         | must never appear           |
 * | `FOREIGN-7732` | (another company)       | —                     | —          | must never appear           |
 *
 * Each referenced employee rings up one cash sale on register A inside the window (2026-06-01). The
 * production composition is `productionMasterData` (now including employees) with ONLY the in-memory
 * fixture's articles and software identity overlaid (the gaps S-U-5 cannot close), so every `employee`
 * element is the DB read.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asPaymentType, type MinorUnits } from '../../src/contract/types';
import type { Db } from '../../src/db/port';
import { EMPLOYEE_MASTER_SQL } from '../../src/export/employees';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { productionMasterData } from '../../src/export/production-master-data';
import { SaftExportError, type SaftGap, type SaftMasterData } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { sell } from '../core/correction-fixture';
import { aSale, closeAll, eventId, ID, LEG } from '../core/finalise-fixture';
import { ownerFor } from '../support/db-handles';
import { FULL_DB_SEED, seedDbMasterData } from './fixtures/TEST-ONLY-db-master-data';
import { buildTestOnlyMasterData } from './fixtures/TEST-ONLY-master-data';
import { buildSignedJournal, MASTER_KEYS, REQUEST, type SignedJournal } from './fixtures/TEST-ONLY-signed-journal';
import { gateBMode, gateBViolations, runV109 } from './support/v109-gate';
import { validateSaftXsd } from './support/xsd-gate';

const say = (...parts: unknown[]): void => {
  console.log(`[S-U-5 ${LEG}]`, ...parts);
};

/** ONLY its articles and software identity are used. */
const FIXTURE = buildTestOnlyMasterData(MASTER_KEYS);

const FIRST_50 = `𝔄${'Ø'.repeat(49)}`; // 50 code points, 51 UTF-16 units (SA-6)
const SUR_100 = `TEST-ONLY ${'å'.repeat(90)}`; // 100 code points

interface Emp {
  readonly id: string;
  readonly empId: string;
  readonly first: string;
  readonly sur: string;
  readonly createdAt: string;
}
const DST: Emp = { id: '018f7b00-0005-7000-8000-000000002001', empId: '2001', first: 'Æblegrød & "Ø" <Å>', sur: "TEST-ONLY O'Brien & <Søn>", createdAt: '2026-03-31T22:00:30Z' };
const WINTER: Emp = { id: '018f7b00-0005-7000-8000-000000002002', empId: '2002', first: FIRST_50, sur: SUR_100, createdAt: '2026-01-31T23:30:00Z' };
const DEACTIVATED: Emp = { id: '018f7b00-0005-7000-8000-000000002003', empId: '2003', first: 'TEST-ONLY Afmeldt', sur: 'Medarbejder-2003', createdAt: '2026-05-15T08:00:00Z' };
const UNREF: Emp = { id: '018f7b00-0005-7000-8000-000000007731', empId: 'UNREF-7731', first: 'TEST-ONLY Uberørt', sur: 'Ikkerefereret-7731', createdAt: '2026-05-01T08:00:00Z' };
const FOREIGN_COMPANY = '018f7b00-0005-7000-8000-0000000000c9';
const FOREIGN: Emp = { id: '018f7b00-0005-7000-8000-000000007732', empId: 'FOREIGN-7732', first: 'TEST-ONLY Fremmed', sur: 'Udenlandsk-7732', createdAt: '2026-05-01T08:00:00Z' };

function insertEmployee(db: Db, e: Emp, companyId: string = ID.company): Promise<unknown> {
  return db.query('INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [
    e.id,
    companyId,
    e.empId,
    e.first,
    e.sur,
    e.createdAt,
  ]);
}

function saleBy(e: Emp, suffix: string, at: string): Parameters<typeof sell>[1] {
  return aSale({
    eventId: eventId(suffix),
    cashRegisterId: ID.register,
    employeeId: e.id,
    empId: e.empId,
    occurredAt: new Date(at),
    payments: [{ nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 12_500n as MinorUnits, empId: e.empId, label: 'Kontant' }],
  });
}

function spy(db: Db, log: string[]): Db {
  return {
    query: <T>(sql: string, params?: unknown[]) => {
      log.push(sql);
      return db.query<T>(sql, params);
    },
    transaction: <T>(fn: (tx: Db) => Promise<T>) => db.transaction((tx) => fn(spy(tx, log))),
  };
}

// ── employee elements of the writer's own output ─────────────────────────────────────────────────

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (raw: string): string => raw.replace(/&(\w+);/g, (m, e: string) => ENTITIES[e] ?? m);
type Element = Record<string, string>;
function employeeElements(doc: string): Element[] {
  return [...doc.matchAll(/<employee>([\s\S]*?)<\/employee>/g)].map(([, body]) =>
    Object.fromEntries([...body!.matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map(([, k, v]) => [k!, decode(v!)])),
  );
}

// ── the export ───────────────────────────────────────────────────────────────────────────────────

const work = mkdtempSync(join(tmpdir(), 'saft-su5-'));
let journal: SignedJournal;
let master: SaftMasterData;
const sqlLog: string[] = [];
let xml = '';
let filePath = '';

beforeAll(async () => {
  journal = await buildSignedJournal({ paymentPredefined: true });
  await seedDbMasterData(journal.db, FULL_DB_SEED);
  for (const e of [DST, WINTER, DEACTIVATED, UNREF]) await insertEmployee(journal.db, e);
  await ownerFor(journal.db).query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [FOREIGN_COMPANY, '87650009', 'TEST-ONLY S-U-5 Anden ApS']);
  await insertEmployee(journal.db, FOREIGN, FOREIGN_COMPANY);

  await sell(journal.db, saleBy(DST, 'e01', '2026-06-01T13:00:00.000Z'));
  await sell(journal.db, saleBy(WINTER, 'e02', '2026-06-01T13:30:00.000Z'));
  await sell(journal.db, saleBy(DEACTIVATED, 'e03', '2026-06-01T14:00:00.000Z'));
  // Deactivation is one-way and never deletes (D-453); pos_app holds UPDATE (deactivated_at) (0009).
  await journal.db.query("UPDATE employee SET deactivated_at = '2026-06-15T00:00:00Z' WHERE id = $1", [DEACTIVATED.id]);

  const fromDb = await productionMasterData(spy(journal.db, sqlLog), REQUEST, FIXTURE.software);
  master = { ...fromDb, articles: FIXTURE.articles! };
  const result = await exportSaft(journal.db, REQUEST, master, PENDING_ADVISOR_MAPPING);
  if (result.kind !== 'xml') throw new Error(`expected XML, got gaps:\n${JSON.stringify(result.gaps, null, 2)}`);
  xml = result.xml;
  filePath = join(work, result.fileName);
  writeFileSync(filePath, xml, 'utf8');
  say(`wrote ${result.fileName} (${String(Buffer.byteLength(xml, 'utf8'))} bytes): ${JSON.stringify(result.counts)}`);
}, 180_000);

afterAll(async () => {
  await closeAll();
  rmSync(work, { recursive: true, force: true });
});

describe(`AC-16.37 — production export emits exactly the referenced employees, from the DB [${LEG}]`, () => {
  it('master.employees is the DB read (the overlay supplied only articles and the software identity)', () => {
    expect([...master.employees!.keys()]).toEqual(['1002', '2001', '2002', '2003', '9001', 'UNREF-7731']); // +9001, see the table
  });

  it('F-6 is gone: the production composition yields XML, not gaps', () => {
    expect(xml.startsWith('<?xml')).toBe(true);
  });

  it('one employee element per referenced empID, names verbatim, Copenhagen entry date/time, nothing else', () => {
    const els = employeeElements(xml);
    for (const e of els) say('   employee', JSON.stringify(e));
    expect(els.map((e) => e['empID'])).toEqual(['1002', '2001', '2002', '2003', '9001']); // +9001: referenced by the manager-approval events
    const byId = new Map(els.map((e) => [e['empID'], e]));
    expect(byId.get('1002')).toEqual({ empID: '1002', dateOfEntry: '2026-05-01', timeOfEntry: '10:00:00', firstName: 'Test', surName: 'Medarbejder-1002' });
    expect(byId.get('2001')).toEqual({ empID: '2001', dateOfEntry: '2026-04-01', timeOfEntry: '00:00:30', firstName: DST.first, surName: DST.sur });
    expect(byId.get('2002')).toEqual({ empID: '2002', dateOfEntry: '2026-02-01', timeOfEntry: '00:30:00', firstName: FIRST_50, surName: SUR_100 });
    expect(byId.get('2003')).toEqual({ empID: '2003', dateOfEntry: '2026-05-15', timeOfEntry: '10:00:00', firstName: DEACTIVATED.first, surName: DEACTIVATED.sur });
  });

  it('gate A: XSD v1.0.4 valid (including the 50/100 code-point names, SA-6)', async () => {
    const result = await validateSaftXsd(xml);
    for (const e of result.errors) say('   ', e);
    expect(result).toEqual({ valid: true, errors: [] });
  });
});

describe(`AC-16.38 — unreferenced and foreign employees never appear [${LEG}]`, () => {
  it('neither their names nor their empIDs occur anywhere in the XML string', () => {
    for (const e of [UNREF, FOREIGN]) {
      for (const s of [e.empId, e.first, e.sur]) expect(xml, s).not.toContain(s);
    }
  });

  it("the reader is company-scoped: the foreign company's employee is not even in memory", () => {
    expect(master.employees!.has(FOREIGN.empId)).toBe(false);
  });
});

describe(`AC-16.39 — a referenced, deactivated employee is exported [${LEG}]`, () => {
  it('2003 is deactivated in the DB and present in the file', async () => {
    const [row] = await journal.db.query<{ deactivated: boolean }>('SELECT deactivated_at IS NOT NULL AS deactivated FROM employee WHERE id = $1', [DEACTIVATED.id]);
    expect(row?.deactivated).toBe(true);
    expect(employeeElements(xml).some((e) => e['empID'] === '2003')).toBe(true);
  });
});

describe(`AC-16.40 — Danish letters, XML specials, length limits [${LEG}]`, () => {
  it('specials are escaped in the string and round-trip', () => {
    expect(xml).toContain('<firstName>Æblegrød &amp; ');
    expect(xml).not.toContain('<Å>');
    expect(employeeElements(xml).find((e) => e['empID'] === '2001')?.['firstName']).toBe(DST.first);
  });

  it('SA-6: the non-BMP first name is 50 code points but 51 UTF-16 units — DB and serializer both count code points', () => {
    expect([...FIRST_50]).toHaveLength(50);
    expect(FIRST_50.length).toBe(51);
    expect([...SUR_100]).toHaveLength(100);
  });

  it('the DB refuses a 51-code-point first name and a 101-code-point surname', async () => {
    const base = { ...UNREF, id: '018f7b00-0005-7000-8000-000000007799', empId: 'LONG-7799' };
    await expect(insertEmployee(journal.db, { ...base, first: `${FIRST_50}x` })).rejects.toThrow(/employee_first_name_check|check constraint/);
    await expect(insertEmployee(journal.db, { ...base, sur: `${SUR_100}x` })).rejects.toThrow(/employee_sur_name_check|check constraint/);
  });

  it("the serializer's LENGTH_EXCEEDED stays the backstop for a value the DB never held", async () => {
    const employees = new Map(master.employees!);
    employees.set('2002', { ...employees.get('2002')!, firstName: `${FIRST_50}x` });
    const failure = exportSaft(journal.db, REQUEST, { ...master, employees }, PENDING_ADVISOR_MAPPING);
    await expect(failure).rejects.toBeInstanceOf(SaftExportError);
    await expect(failure).rejects.toMatchObject({ rule: 'LENGTH_EXCEEDED' });
  });
});

describe(`AC-16.41 — entry date/time is the Copenhagen rendering of created_at, not UTC [${LEG}]`, () => {
  it('CEST: 2026-03-31T22:00:30Z → 2026-04-01 00:00:30; CET: 2026-01-31T23:30:00Z → 2026-02-01 00:30:00', () => {
    expect(master.employees!.get('2001')).toMatchObject({ dateOfEntry: '2026-04-01', timeOfEntry: '00:00:30' });
    expect(master.employees!.get('2002')).toMatchObject({ dateOfEntry: '2026-02-01', timeOfEntry: '00:30:00' });
    // Falsifier: a UTC slice would give 2026-03-31 / 22:00:30 and 2026-01-31 / 23:30:00.
    expect(xml).not.toContain('<dateOfEntry>2026-03-31</dateOfEntry>');
    expect(xml).not.toContain('<dateOfEntry>2026-01-31</dateOfEntry>');
  });
});

describe(`AC-16.42 — no employeeRole; the reader never selects role, deactivated_at or name [${LEG}]`, () => {
  it('no employeeRole element is emitted, and no master employee carries roles', () => {
    expect(xml).not.toContain('employeeRole');
    for (const e of master.employees!.values()) expect(e).not.toHaveProperty('employeeRoles');
  });

  it('the one employee statement is the four-column SELECT', () => {
    const touching = sqlLog.filter((sql) => /\bemployee\b/i.test(sql));
    expect(touching).toEqual([EMPLOYEE_MASTER_SQL]);
    expect(EMPLOYEE_MASTER_SQL).toMatch(/^SELECT emp_id, first_name, sur_name, created_at FROM employee WHERE company_id = \$1 /);
    expect(EMPLOYEE_MASTER_SQL).not.toMatch(/\brole\b|\bdeactivated_at\b|\bname\b|\*/i);
  });
});

// ── SA-1: the race between the master read and the snapshot fails closed ─────────────────────────

describe(`SA-1 — an employee inserted after the master read is gap F-6, never a guessed name [${LEG}]`, () => {
  it('master read → insert employee + attributed sale → export: F-6 for that empID', async () => {
    const LATE: Emp = { id: '018f7b00-0005-7000-8000-000000002004', empId: '2004', first: 'TEST-ONLY Sen', sur: 'Medarbejder-2004', createdAt: '2026-06-01T14:30:00Z' };
    const before: SaftMasterData = { ...(await productionMasterData(journal.db, REQUEST, FIXTURE.software)), articles: FIXTURE.articles! };
    await insertEmployee(journal.db, LATE);
    await sell(journal.db, saleBy(LATE, 'e04', '2026-06-01T15:00:00.000Z'));
    const r = await exportSaft(journal.db, REQUEST, before, PENDING_ADVISOR_MAPPING);
    if (r.kind !== 'gaps') throw new Error('expected gaps');
    const expected: SaftGap = { code: 'F-6', element: 'auditfile/company/employees/employee', subject: 'empID 2004', owner: 'item-5' };
    expect(r.gaps).toEqual([expected]);
  });
});

// ── gate B ────────────────────────────────────────────────────────────────────────────────────────

const mode = gateBMode();
if (mode.kind === 'skip') {
  process.stderr.write(`\n[S-U-5 ${LEG}] *** GATE B (v1.0.9) SKIPPED: ${mode.reason}. UNPROVEN here — it runs on CI. ***\n\n`);
}

describe.runIf(mode.kind === 'run')(`AC-16.37 — gate B: Skattestyrelsen v1.0.9 on the DB-employee file [${LEG}]`, () => {
  it('passes: zero findings outside the frozen certificate allow-list, offline', async () => {
    const report = await runV109(filePath);
    for (const f of report.findings) say(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} element=${f.element} row=${f.row}`);
    const violations = gateBViolations(report);
    say(`gate B EXECUTED on the DB-employee file. networkAttempts=${JSON.stringify(report.networkAttempts)} violations=${String(violations.length)}`);
    expect(report.networkAttempts).toEqual([]);
    expect(report.findings.filter((f) => f.check === 'Value check' && f.status !== 'OK')).toEqual([]);
    expect(violations).toEqual([]);
  }, 300_000);
});
