/**
 * AC-16.13 / AC-16.9b — an XML file whose master data comes from the DATABASE (S-U-A, PLAN §6.1.4).
 *
 * Data: `buildSignedJournal({ paymentPredefined: true })` (TEST-ONLY predefined codes on test rows,
 * J-4), the full TEST-ONLY DB seed (`fixtures/TEST-ONLY-db-master-data.ts`, written through the owner
 * handle), and — for the facts S-U-A does not store — the TEST-ONLY in-memory fixture's employees and
 * articles plus a TEST-ONLY software company name. Master data is `productionMasterData` (the DB)
 * overlaid with exactly those three fields; nothing else comes from the in-memory fixture.
 *
 * Then: gate A valid; gate B (CI) zero findings outside the D-199 allow-list, `networkAttempts=[]`;
 * provenance — every company/location street address, header fiscalYear/startDate/endDate, period and
 * 05/12 basicDesc value equals the DB seed, whose `TEST-ONLY DB-…` labels differ from the in-memory
 * fixture's, so a fixture value would be detected.
 *
 * AC-16.9b: a stored country that passes the DB's `^[A-Z]{2}$` but is not an XSD Countrycode (`XX`)
 * yields NO file — the serializer's existing `TypeError` (J-7), not a `SaftExportError` (no refusal
 * rule matches, and none is added).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { productionMasterData } from '../../src/export/production-master-data';
import { SaftExportError, type SaftMasterData } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { closeAll, ID, LEG, LOCATION_NAME } from '../core/finalise-fixture';
import { ownerFor } from '../support/db-handles';
import {
  DB_ARCHIVED_COMPANY_ADDRESS,
  DB_COMPANY_ADDRESS,
  DB_COUNTRY,
  DB_FISCAL_YEAR,
  DB_LINE_TYPES,
  DB_LOCATION_A_ADDRESS,
  DB_LOCATION_B_ADDRESS,
  DB_PAYMENT_TYPES,
  DB_PERIOD,
  type DbAddressSeed,
  FULL_DB_SEED,
  seedDbMasterData,
} from './fixtures/TEST-ONLY-db-master-data';
import { buildTestOnlyMasterData } from './fixtures/TEST-ONLY-master-data';
import { buildSignedJournal, LOCATION_B, MASTER_KEYS, REQUEST, type SignedJournal } from './fixtures/TEST-ONLY-signed-journal';
import { gateBMode, gateBViolations, runV109 } from './support/v109-gate';
import { validateSaftXsd } from './support/xsd-gate';

const IN_CI = process.env['CI'] === 'true' || process.env['CI'] === '1';
const say = (...parts: unknown[]): void => {
  console.log(`[E2E-DB ${LEG}]`, ...parts);
};

/** The in-memory TEST-ONLY fixture: ONLY its employees, articles and software identity are used. */
const FIXTURE = buildTestOnlyMasterData(MASTER_KEYS);

// ── A minimal XML reader for the writer's own output (one root, no DTD/CDATA/comments) ─────────────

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
function select(root: XNode, path: string): XNode[] {
  let nodes = [root];
  for (const step of path.split('/')) nodes = nodes.flatMap((n) => n.children.filter((c) => c.name === step));
  return nodes;
}
const child = (n: XNode, name: string): string | undefined => n.children.find((c) => c.name === name)?.text;

/** An address element as the DB seed shape, so it compares 1:1 with the seed. */
function addressOf(n: XNode): DbAddressSeed {
  const opt = (name: string, key: keyof DbAddressSeed): Partial<DbAddressSeed> => {
    const v = child(n, name);
    return v === undefined ? {} : { [key]: v };
  };
  return {
    streetname: child(n, 'streetname')!,
    number: child(n, 'number')!,
    city: child(n, 'city')!,
    postalCode: child(n, 'postalCode')!,
    country: child(n, 'country')!,
    ...opt('building', 'building'),
    ...opt('additionalAddressDetails', 'additionalAddressDetails'),
    ...opt('region', 'region'),
  };
}

// ── The export ──────────────────────────────────────────────────────────────────────────────────

const work = mkdtempSync(join(tmpdir(), 'saft-sua-e2e-'));
let journal: SignedJournal;
let master: SaftMasterData;
let xml = '';
let filePath = '';

async function compose(): Promise<SaftMasterData> {
  const fromDb = await productionMasterData(journal.db, REQUEST, FIXTURE.software);
  return { ...fromDb, employees: FIXTURE.employees!, articles: FIXTURE.articles! };
}

beforeAll(async () => {
  journal = await buildSignedJournal({ paymentPredefined: true });
  await seedDbMasterData(journal.db, FULL_DB_SEED);
  master = await compose();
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

describe(`AC-16.13 — the composition takes only employees, articles and the software name from the fixture [${LEG}]`, () => {
  it('every other master-data field is the DB read, unchanged', async () => {
    // S-U-5: the DB now supplies employees too (the journal's `1002`); the overlay replaces them, so this
    // file's XML is unchanged. The DB employee path under gates A and B is production-employees.test.ts.
    const { employees: dbEmployees, ...fromDb } = await productionMasterData(journal.db, REQUEST, FIXTURE.software);
    const { employees: _e, articles: _a, ...rest } = master;
    expect(rest).toEqual(fromDb);
    // +9001: the fixture manager (tests/support/authority.ts, U-A4a) is an `employee` row and the journal's approval events name it.
    expect([...(dbEmployees?.keys() ?? [])]).toEqual(['1002', '9001']);
    expect(fromDb).not.toHaveProperty('articles');
    expect(fromDb).not.toHaveProperty('vatDesc');
  });
});

describe(`AC-16.13 — gate A: XSD v1.0.4 [${LEG}]`, () => {
  it('is valid', async () => {
    const result = await validateSaftXsd(xml);
    for (const e of result.errors) say('   ', e);
    expect(result).toEqual({ valid: true, errors: [] });
  });
});

describe(`AC-16.13 — provenance: the S-U-A elements carry the DB seed, never the fixture [${LEG}]`, () => {
  it('company/taxRegistrationCountry and company/streetAddress are the DB rows (archived excluded)', () => {
    const r = parseXml(xml);
    expect(select(r, 'company/taxRegistrationCountry').map((n) => n.text)).toEqual([DB_COUNTRY]);
    expect(select(r, 'company/streetAddress').map(addressOf)).toEqual([DB_COMPANY_ADDRESS]);
    expect(xml).not.toContain(DB_ARCHIVED_COMPANY_ADDRESS.streetname);
  });

  it('each location/streetAddress is that location’s DB row', () => {
    const r = parseXml(xml);
    const byName = new Map(select(r, 'company/location').map((l) => [child(l, 'name'), l]));
    expect(select(byName.get(LOCATION_NAME)!, 'streetAddress').map(addressOf)).toEqual([DB_LOCATION_A_ADDRESS]);
    expect(select(byName.get(LOCATION_B.name)!, 'streetAddress').map(addressOf)).toEqual([DB_LOCATION_B_ADDRESS]);
  });

  it('header fiscalYear / startDate / endDate are the DB fiscal_year row', () => {
    const r = parseXml(xml);
    const [header] = select(r, 'header');
    expect([child(header!, 'fiscalYear'), child(header!, 'startDate'), child(header!, 'endDate')]).toEqual([
      DB_FISCAL_YEAR.fiscalYear,
      DB_FISCAL_YEAR.startDate,
      DB_FISCAL_YEAR.endDate,
    ]);
  });

  it('periods/period is the DB accounting_period row', () => {
    const r = parseXml(xml);
    const periods = select(r, 'company/periods/period').map((p) =>
      Object.fromEntries(p.children.map((c) => [c.name, c.text])),
    );
    expect(periods).toEqual([
      {
        periodNumber: String(DB_PERIOD.periodNumber),
        periodDesc: DB_PERIOD.periodDesc,
        startDatePeriod: DB_PERIOD.startDate,
        startTimePeriod: DB_PERIOD.startTime,
        endDatePeriod: DB_PERIOD.endDate,
        endTimePeriod: DB_PERIOD.endTime,
      },
    ]);
  });

  it('the 05 and 12 basic rows carry the DB saft_basic descriptions', () => {
    const r = parseXml(xml);
    const descs = (type: string): Map<string, string> =>
      new Map(
        select(r, 'company/basics/basic')
          .filter((b) => child(b, 'basicType') === type)
          .map((b) => [child(b, 'basicID')!, child(b, 'basicDesc')!]),
      );
    expect(descs('05')).toEqual(DB_LINE_TYPES);
    expect(descs('12')).toEqual(DB_PAYMENT_TYPES);
  });

  it('no in-memory fixture value for these elements reached the file', () => {
    for (const fixtureLabel of ['TEST-ONLY Fiktivvej', 'TEST-ONLY By', 'TEST-ONLY period 2026', 'TEST-ONLY line type', 'TEST-ONLY payment type']) {
      expect(xml, fixtureLabel).not.toContain(fixtureLabel);
    }
  });
});

// ── AC-16.13 — gate B (CI) ──────────────────────────────────────────────────────────────────────

const mode = gateBMode();
if (mode.kind === 'skip') {
  process.stderr.write(`\n[E2E-DB ${LEG}] *** GATE B (v1.0.9) SKIPPED on the DB-master-data file: ${mode.reason}. UNPROVEN here — it runs on CI. ***\n\n`);
}

describe('gate B — availability', () => {
  it('runs on CI (an unset PYTHON_V109 on CI fails, never skips)', () => {
    if (IN_CI) expect(mode).toMatchObject({ kind: 'run' });
    else expect(['run', 'skip']).toContain(mode.kind);
  });
});

describe.runIf(mode.kind === 'run')(`AC-16.13 — gate B: Skattestyrelsen v1.0.9 on the DB-master-data file [${LEG}]`, () => {
  it('passes: zero findings outside the frozen certificate allow-list, offline', async () => {
    const report = await runV109(filePath);
    for (const f of report.findings) say(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} element=${f.element} row=${f.row}`);
    const violations = gateBViolations(report);
    say(`gate B EXECUTED on the DB-master-data file. networkAttempts=${JSON.stringify(report.networkAttempts)} violations=${String(violations.length)}`);
    expect(report.networkAttempts).toEqual([]);
    expect(report.findings.filter((f) => f.type === 'SIGNATURE_NOT_VERIFIED')).toEqual([]);
    expect(report.findings.filter((f) => f.check === 'Value check' && f.status !== 'OK')).toEqual([]);
    expect(violations).toEqual([]);
  }, 300_000);
});

// ── AC-16.9b — a DB-valid but XSD-unknown country produces no file ─────────────────────────────────

describe(`AC-16.9b — country 'XX' passes the DB regex but yields no file: the serializer's TypeError [${LEG}]`, () => {
  async function expectTypeError(): Promise<void> {
    const m = await compose();
    const failure = exportSaft(journal.db, REQUEST, m, PENDING_ADVISOR_MAPPING);
    await expect(failure).rejects.toThrow(TypeError);
    await expect(failure).rejects.toThrow(/Countrycode/);
    await expect(failure).rejects.not.toBeInstanceOf(SaftExportError);
  }

  it('in company.tax_registration_country', async () => {
    const owner = ownerFor(journal.db);
    await owner.query("UPDATE company SET tax_registration_country = 'XX' WHERE id = $1", [ID.company]);
    try {
      await expectTypeError();
    } finally {
      await owner.query('UPDATE company SET tax_registration_country = $1 WHERE id = $2', [DB_COUNTRY, ID.company]);
    }
  });

  it('in an address country', async () => {
    const owner = ownerFor(journal.db);
    await owner.query("UPDATE location_address SET country = 'XX' WHERE location_id = $1", [ID.location]);
    try {
      await expectTypeError();
    } finally {
      await owner.query("UPDATE location_address SET country = 'DK' WHERE location_id = $1", [ID.location]);
    }
  });

  it('afterwards the restored seed exports again (the probe left nothing behind)', async () => {
    const r = await exportSaft(journal.db, REQUEST, await compose(), PENDING_ADVISOR_MAPPING);
    expect(r.kind).toBe('xml');
  });
});
