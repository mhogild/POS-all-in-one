/**
 * Lane saft2 unit 4 — employee children from the staff tables, and the F-7 fail-closed path, in the
 * PRODUCTION composition (D-1284).
 *
 * Data (TEST-ONLY throughout): two journals from `buildSignedJournal({ paymentPredefined: true,
 * catalogue })` (real catalogue ids; TEST-ONLY predefined codes on test rows, J-4), `FULL_DB_SEED`
 * through the owner handle, software identity WITH a TEST-ONLY company name — i.e. everything the
 * schema can supply is supplied, so only the deliberate gaps can fire.
 *
 * Run C (control): `kind: 'xml'`; gate A valid; gate B (local venv) zero violations, offline; the
 * file's single `employees/employee` is the referenced `empID` 1002 read from the staff table
 * (`employee`, `0009` — S-U-5): `firstName` 'Test', `surName` 'Medarbejder-1002' VERBATIM from the DB
 * row, `dateOfEntry`/`timeOfEntry` = `created_at` (2026-05-01T08:00:00Z) rendered in Europe/Copenhagen
 * (CEST → 2026-05-01 10:00:00, D-450/J-73) — never a UTC slice, never derived from `name`.
 *
 * Run F — the same journal plus one in-window `system.clock_adjusted` event on register A with
 * `employee_id` NULL (appended through the journal port, as a till writing a system event would):
 * `kind: 'gaps'` and the gap list is EXACTLY one `F-7` on `event/empID` for that event, owner
 * `advisor` (D-662) — no pseudo-employee is invented (S5-3 `systemEmpId` stays undefined), no XML.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createCategory, createProduct } from '../../src/catalogue';
import { asEventId, type EventType, type MinorUnits } from '../../src/contract/types';
import type { Db, DbDriver } from '../../src/db/port';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { productionMasterData } from '../../src/export/production-master-data';
import type { SaftExportResult, SaftSoftwareIdentity } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { appendOnly } from '../../src/journal/append-only';
import { append } from '../../src/journal/repository';
import { closeAll, EMPLOYEE_CREATED_AT, eventId, ID, LEG } from '../core/finalise-fixture';
import { FULL_DB_SEED, seedDbMasterData } from './fixtures/TEST-ONLY-db-master-data';
import { buildSignedJournal, REQUEST, type JournalArtIds, type SignedJournal } from './fixtures/TEST-ONLY-signed-journal';
import { gateBMode, gateBViolations, runV109 } from './support/v109-gate';
import { validateSaftXsd } from './support/xsd-gate';

const IN_CI = process.env['CI'] === 'true' || process.env['CI'] === '1';
const say = (...parts: unknown[]): void => {
  console.log(`[EMP-F7 ${LEG}]`, ...parts);
};

const SOFTWARE: SaftSoftwareIdentity = {
  softwareDesc: 'POS-all-in-one',
  softwareVersion: '0.0.0',
  softwareCompanyName: 'TEST-ONLY Software ApS',
};

async function seedCatalogue(db: DbDriver): Promise<JournalArtIds> {
  const category = await createCategory(db, ID.company, { name: 'TEST-ONLY Varme drikke' });
  const coffee = await createProduct(db, ID.company, {
    categoryId: category.id,
    name: 'TEST-ONLY Kaffe',
    priceInclMinor: 12_500n as MinorUnits,
  });
  const bun = await createProduct(db, ID.company, {
    categoryId: category.id,
    name: 'TEST-ONLY Kanelsnegl',
    priceInclMinor: 7_500n as MinorUnits,
  });
  return { coffee: coffee.artId, bun: bun.artId };
}

/** The F-7 event: on a register, no operator. Appended through the journal port (test-only row). */
const F7_EVENT_SUFFIX = 'e9';
async function appendOperatorlessEvent(db: Db): Promise<string> {
  const id = eventId(F7_EVENT_SUFFIX);
  await db.transaction(async (raw) => {
    await append(appendOnly(raw), {
      eventId: asEventId(String(id)),
      companyId: ID.company,
      locationId: ID.location,
      cashRegisterId: ID.register,
      employeeId: null,
      eventType: 'system.clock_adjusted' as EventType,
      occurredAt: new Date('2026-06-01T09:30:00.000Z'),
      payload: { fixture: 'saft2 unit 4 F-7' },
      schemaVersion: 1,
      saftEventType: 'system.clock_adjusted',
    });
  });
  return String(id);
}

// ── Minimal XML reader (writer's own well-formed output only) ────────────────────────────────────

interface XNode {
  readonly name: string;
  readonly children: XNode[];
  text: string;
}
const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (raw: string): string => raw.replace(/&(\w+);/g, (m, e: string) => ENTITIES[e] ?? m);
function parseXml(xml: string): XNode {
  const root: XNode = { name: '#document', children: [], text: '' };
  const stack: XNode[] = [root];
  const re = /<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.:-]*)([^>]*?)(\/?)>|([^<]+)/g;
  for (let m = re.exec(xml); m !== null; m = re.exec(xml)) {
    const [, close, name, , selfClose, text] = m;
    const top = stack[stack.length - 1]!;
    if (text !== undefined) {
      if (text.trim() !== '') top.text += decode(text);
    } else if (name === undefined) {
      continue;
    } else if (close === '/') {
      stack.pop();
    } else {
      const node: XNode = { name, children: [], text: '' };
      top.children.push(node);
      if (selfClose !== '/') stack.push(node);
    }
  }
  return root.children[0]!;
}
function all(node: XNode, name: string): XNode[] {
  return node.children.flatMap((c) => [...(c.name === name ? [c] : []), ...all(c, name)]);
}
const textOf = (n: XNode | undefined, name: string): string | undefined =>
  n === undefined ? undefined : n.children.find((c) => c.name === name)?.text;

// ── The exports ─────────────────────────────────────────────────────────────────────────────────

const work = mkdtempSync(join(tmpdir(), 'saft2-emp-f7-'));
let journalC: SignedJournal;
let journalF: SignedJournal;
let f7EventId: string;
let resultC: SaftExportResult;
let resultF: SaftExportResult;

beforeAll(async () => {
  journalC = await buildSignedJournal({ paymentPredefined: true, catalogue: seedCatalogue });
  await seedDbMasterData(journalC.db, FULL_DB_SEED);
  resultC = await exportSaft(journalC.db, REQUEST, await productionMasterData(journalC.db, REQUEST, SOFTWARE), PENDING_ADVISOR_MAPPING);

  journalF = await buildSignedJournal({ paymentPredefined: true, catalogue: seedCatalogue });
  await seedDbMasterData(journalF.db, FULL_DB_SEED);
  f7EventId = await appendOperatorlessEvent(journalF.db);
  resultF = await exportSaft(journalF.db, REQUEST, await productionMasterData(journalF.db, REQUEST, SOFTWARE), PENDING_ADVISOR_MAPPING);
}, 180_000);

afterAll(async () => {
  rmSync(work, { recursive: true, force: true });
  await closeAll();
});

describe(`lane saft2 unit 4 — employee children from the staff tables + F-7 fail-closed [${LEG}]`, () => {
  it('run C (control): kind xml; employees/employee carries the referenced empIDs verbatim from the staff table — 1002 with the Copenhagen entry instant', () => {
    if (resultC.kind !== 'xml') throw new Error(`expected xml, got gaps: ${JSON.stringify((resultC as { gaps: unknown }).gaps)}`);
    const doc = parseXml(resultC.xml);
    const employees = all(doc, 'employee');
    // 1002 (the till operator) and 9001 (the fixture manager whose grant the correction records) —
    // only referenced employees reach the file (D-196).
    expect(employees.map((e) => textOf(e, 'empID')).sort()).toEqual(['1002', '9001']);
    const e = employees.find((x) => textOf(x, 'empID') === '1002')!;
    expect(textOf(e, 'empID')).toBe('1002');
    expect(textOf(e, 'firstName')).toBe('Test');
    expect(textOf(e, 'surName')).toBe('Medarbejder-1002');
    // 2026-05-01T08:00:00Z in Europe/Copenhagen (CEST, UTC+2) — never a UTC slice (J-73).
    expect(new Date(EMPLOYEE_CREATED_AT).toISOString()).toBe('2026-05-01T08:00:00.000Z');
    expect(textOf(e, 'dateOfEntry')).toBe('2026-05-01');
    expect(textOf(e, 'timeOfEntry')).toBe('10:00:00');
    // XSD sequence: empID, dateOfEntry, timeOfEntry, firstName, surName.
    expect(childNames(e)).toEqual(['empID', 'dateOfEntry', 'timeOfEntry', 'firstName', 'surName']);
  });

  it('run C: gate A valid', async () => {
    if (resultC.kind !== 'xml') throw new Error('no xml');
    writeFileSync(join(work, resultC.fileName), resultC.xml, 'utf8');
    expect((await validateSaftXsd(resultC.xml)).valid).toBe(true);
  });

  it('run F: an operator-less in-window event yields exactly one F-7 gap (advisor) and no XML — no pseudo-employee invented (D-662, S5-3)', () => {
    expect(resultF.kind).toBe('gaps');
    if (resultF.kind !== 'gaps') throw new Error('unreachable');
    expect(resultF.gaps).toEqual([
      {
        code: 'F-7',
        element: 'auditfile/company/location/cashregister/event/empID',
        subject: `event ${f7EventId}`,
        owner: 'advisor',
      },
    ]);
    expect(resultF).not.toHaveProperty('xml');
  });

  it('gate B availability: runs where PYTHON_V109 exists, fails on CI when it does not', () => {
    const mode = gateBMode();
    if (IN_CI) expect(mode.kind).toBe('run');
    else expect(['run', 'skip']).toContain(mode.kind);
  });
});

function childNames(n: XNode): string[] {
  return n.children.map((c) => c.name);
}

describe.runIf(gateBMode().kind === 'run')(`run C — gate B on the employee-children file [${LEG}]`, () => {
  it('zero findings outside the frozen allow-list, offline', async () => {
    if (resultC.kind !== 'xml') throw new Error('no xml');
    const filePath = join(work, resultC.fileName);
    writeFileSync(filePath, resultC.xml, 'utf8');
    const report = await runV109(filePath);
    say(`gate B EXECUTED. networkAttempts=${JSON.stringify(report.networkAttempts)}`);
    expect(report.networkAttempts).toEqual([]);
    expect(gateBViolations(report)).toEqual([]);
  }, 120_000);
});
