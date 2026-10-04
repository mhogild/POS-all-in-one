/**
 * U-2d — the end-to-end gates on a file the writer built from REAL signed data
 * (PLAN §1 AC-16.1, AC-16.2, AC-16.3, AC-16.6; §3 "U-2d is the spike and the unit"; D-199, D-202,
 * D-204, D-206).
 *
 * Data: `fixtures/signed-journal.ts` — 2 registers × ≥ 2 sales plus a partial refund, through
 * `finaliseSale` / `recordCorrection`, signed with 2b's in-memory dev certificate (valid 2024–2034,
 * covering every transDate, D-206(b)). Master data: the TEST-ONLY fixture only. Payment
 * `saft_predefined_basic_id` is set on these TEST rows through the finaliser's input (J-4).
 *
 * The file is written under v1.0.9's naming pattern into a temp dir, then:
 *   - its bytes are UTF-8 with no BOM, and æ ø å survive;
 *   - gate A (XSD v1.0.4 + xmldsig, offline) is valid;
 *   - gate B (Skattestyrelsen v1.0.9 whole pipeline, offline) has zero findings outside the frozen
 *     certificate allow-list, no network attempt, and no SIGNATURE_NOT_VERIFIED (D-206(c));
 *   - AC-16.6: the pointer elements hold pointers that resolve, never Code-list values;
 *   - AC-16.3: a fixture-perturbation diff finds no fixture-supplied element outside §4.2.
 * Positive control (D-206(a)): the authority sample (dev certificate, D-204) with a Z report whose
 * totals are wrong FAILS gate B, and the same file with correct totals raises no event-report finding.
 *
 * If gate B raises ANY value finding on our own file, that is a stop-and-escalate (PLAN §3), never an
 * allow-list entry (D-199). Every line this file prints starts with `[E2E <leg>]`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { saftFileName } from '../../src/export/file-name';
import type { SaftAddress, SaftMasterData } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { sharedDevKeys } from '../signing/helpers/dev-certificates';
import { closeAll, CVR, LEG, LOCATION_NAME, SELLER_NAME } from '../core/finalise-fixture';
import { buildSignedJournal, LOCATION_B, MASTER_KEYS, REQUEST } from './fixtures/TEST-ONLY-signed-journal';
import { buildTestOnlyMasterData } from './fixtures/TEST-ONLY-master-data';
import { readAuthoritySample, SAMPLE_FILE_NAME } from './support/authority-zip';
import { gateBMode, gateBViolations, runV109, type V109Report } from './support/v109-gate';
import { validateSaftXsd } from './support/xsd-gate';

const IN_CI = process.env['CI'] === 'true' || process.env['CI'] === '1';
const say = (...parts: unknown[]): void => {
  console.log(`[E2E ${LEG}]`, ...parts);
};

// ── A minimal XML tree for the writer's own output (no DTD, CDATA or comments; one root) ──────────

interface XNode {
  readonly name: string;
  readonly children: XNode[];
  text: string;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (raw: string): string =>
  raw.replace(/&(#\d+|#x[0-9a-fA-F]+|\w+);/g, (m, e: string) => {
    if (e.startsWith('#x')) return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith('#')) return String.fromCodePoint(Number(e.slice(1)));
    const v = ENTITIES[e];
    if (v === undefined) throw new Error(`unknown entity ${m}`);
    return v;
  });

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
      continue; // the XML declaration
    } else if (close === '/') {
      if (top.name !== name) throw new Error(`mismatched </${name}> inside <${top.name}>`);
      stack.pop();
    } else {
      const node: XNode = { name, children: [], text: '' };
      top.children.push(node);
      if (selfClose !== '/') stack.push(node);
    }
  }
  if (stack.length !== 1) throw new Error('unclosed elements');
  const [doc] = root.children;
  if (doc === undefined || root.children.length !== 1) throw new Error('expected one root element');
  return doc;
}

/** Absolute child path from the root, e.g. `company/basics/basic/basicID` (the root name omitted). */
function select(root: XNode, path: string): XNode[] {
  let nodes = [root];
  for (const step of path.split('/')) nodes = nodes.flatMap((n) => n.children.filter((c) => c.name === step));
  return nodes;
}
const texts = (root: XNode, path: string): string[] => select(root, path).map((n) => n.text);
const child = (n: XNode, name: string): string | undefined => n.children.find((c) => c.name === name)?.text;

/** Every leaf (element with no element children) as `[path, text]`, in document order. */
function leaves(node: XNode, prefix = ''): Array<readonly [string, string]> {
  const path = prefix === '' ? node.name : `${prefix}/${node.name}`;
  if (node.children.length === 0) return [[path, node.text]];
  return node.children.flatMap((c) => leaves(c, path));
}

// ── The export ──────────────────────────────────────────────────────────────────────────────────

const MASTER = buildTestOnlyMasterData(MASTER_KEYS);
const work = mkdtempSync(join(tmpdir(), 'saft-u2d-e2e-'));
let xml = '';
let filePath = '';
let fileName = '';
let counts: { transactions: number; events: number; registers: number } | undefined;
let perturbedXml = '';

beforeAll(async () => {
  const { db } = await buildSignedJournal({ paymentPredefined: true });
  const result = await exportSaft(db, REQUEST, MASTER, PENDING_ADVISOR_MAPPING);
  if (result.kind !== 'xml') {
    throw new Error(`expected XML from the TEST-ONLY composition, got gaps:\n${JSON.stringify(result.gaps, null, 2)}`);
  }
  ({ xml, fileName, counts } = result);
  filePath = join(work, fileName);
  writeFileSync(filePath, xml, 'utf8');
  say(`wrote ${fileName} (${String(Buffer.byteLength(xml, 'utf8'))} bytes): ${JSON.stringify(counts)}`);

  const perturbed = await exportSaft(db, REQUEST, perturb(MASTER), PENDING_ADVISOR_MAPPING);
  if (perturbed.kind !== 'xml') throw new Error(`perturbed fixture gave gaps: ${JSON.stringify(perturbed.gaps)}`);
  perturbedXml = perturbed.xml;
}, 180_000);

afterAll(async () => {
  await closeAll();
  rmSync(work, { recursive: true, force: true });
});

describe(`the generated file [${LEG}]`, () => {
  it('is named per v1.0.9 and covers 2 registers, 5 transactions and their events', () => {
    expect(fileName).toBe(saftFileName(CVR, REQUEST.createdAt));
    expect(fileName).toMatch(/^SAF-T Cash Register_12345678_\d{14}_1_1\.xml$/);
    expect(counts).toEqual({ transactions: 5, events: 5, registers: 2 });
  });

  it('is UTF-8 without a BOM on disk, and æ ø å (and é) survive byte for byte', () => {
    const bytes = readFileSync(filePath);
    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.subarray(0, 38).toString('ascii')).toBe('<?xml version="1.0" encoding="UTF-8"?>');
    expect(bytes.toString('utf8')).toBe(xml);
    for (const [ch, utf8] of [['æ', [0xc3, 0xa6]], ['ø', [0xc3, 0xb8]], ['å', [0xc3, 0xa5]], ['Æ', [0xc3, 0x86]], ['Ø', [0xc3, 0x98]], ['Å', [0xc3, 0x85]], ['é', [0xc3, 0xa9]]] as const) {
      expect([...Buffer.from(ch, 'utf8')], ch).toEqual([...utf8]);
      expect(bytes.includes(Buffer.from(ch, 'utf8')), `${ch} on disk`).toBe(true);
    }
    for (const name of [SELLER_NAME, LOCATION_NAME, LOCATION_B.name]) {
      expect(bytes.includes(Buffer.from(`>${name}<`, 'utf8')), name).toBe(true);
    }
    // No Latin-1 single-byte rendering of ø / å / æ crept in.
    expect(bytes.includes(Buffer.from([0x3e, 0x4e, 0xf8]))).toBe(false); // '>N' + latin-1 ø
  });
});

describe(`AC-16.1 — gate A: XSD v1.0.4 [${LEG}]`, () => {
  it('is valid', async () => {
    const result = await validateSaftXsd(readFileSync(filePath, 'utf8'));
    say(`gate A on our file: valid=${String(result.valid)} errors=${String(result.errors.length)}`);
    for (const e of result.errors) say('   ', e);
    expect(result).toEqual({ valid: true, errors: [] });
  });
});

describe(`AC-16.6 — pointer elements hold resolving pointers, never Code-list values [${LEG}]`, () => {
  const CODE = /^1[0-4]\d{3}$/;
  const root = (): XNode => parseXml(xml);
  const basicsOfType = (r: XNode, type: string): Set<string> =>
    new Set(
      select(r, 'company/basics/basic')
        .filter((b) => child(b, 'basicType') === type)
        .map((b) => child(b, 'basicID')!),
    );
  const REG = 'company/location/cashregister';
  const POINTERS: ReadonlyArray<readonly [path: string, basicType: string]> = [
    [`${REG}/cashtransaction/transType`, '11'],
    [`${REG}/cashtransaction/payment/paymentType`, '12'],
    [`${REG}/event/eventType`, '13'],
    [`${REG}/cashtransaction/ctLine/lineType`, '05'],
  ];

  for (const [path, basicType] of POINTERS) {
    it(`${path} is never a Code-list value and resolves to a basic of type ${basicType}`, () => {
      const r = root();
      const values = texts(r, path);
      expect(values.length, path).toBeGreaterThan(0);
      const ids = basicsOfType(r, basicType);
      for (const v of values) {
        expect(v, path).not.toMatch(CODE);
        expect(ids.has(v), `${path}=${v} → basics type ${basicType}`).toBe(true);
      }
    });
  }

  it('ctLine/vat/vatCode is never a Code-list value and resolves to a vatCodeDetail', () => {
    const r = root();
    const values = texts(r, `${REG}/cashtransaction/ctLine/vat/vatCode`);
    expect(values.length).toBeGreaterThan(0);
    const details = new Set(texts(r, 'company/vatCodeDetails/vatCodeDetail/vatCode'));
    for (const v of values) {
      expect(v).not.toMatch(CODE);
      expect(details.has(v), `vatCode ${v}`).toBe(true);
    }
  });

  it('basic/predefinedBasicID carries the codes; vatCodeDetail/standardVatCode is a §3 value, never a rate', () => {
    const r = root();
    const predefined = texts(r, 'company/basics/basic/predefinedBasicID');
    expect(predefined.length).toBeGreaterThan(0);
    for (const p of predefined) expect(p).toMatch(CODE);
    const standard = texts(r, 'company/vatCodeDetails/vatCodeDetail/standardVatCode');
    expect(standard).toEqual(['1']);
    say(`AC-16.6 basics: ${select(r, 'company/basics/basic').map((b) => `${child(b, 'basicType')!}:${child(b, 'basicID')!}→${child(b, 'predefinedBasicID') ?? '-'}`).join(' ')}`);
  });
});

// ── AC-16.3 — provenance ─────────────────────────────────────────────────────────────────────────

/** Every §4.2 element: the only places a fixture value may reach (paths from the root, root omitted). */
const ADDRESS_LEAVES = ['streetname', 'number', 'building', 'additionalAddressDetails', 'city', 'postalCode', 'region', 'country'];
const FIXTURE_ALLOWED: ReadonlySet<string> = new Set([
  ...['fiscalYear', 'startDate', 'endDate', 'softwareDesc', 'softwareVersion', 'softwareCompanyName'].map((l) => `header/${l}`),
  'company/taxRegistrationCountry',
  ...ADDRESS_LEAVES.map((l) => `company/streetAddress/${l}`),
  'company/vatCodeDetails/vatCodeDetail/vatDesc',
  ...['periodNumber', 'periodDesc', 'startDatePeriod', 'startTimePeriod', 'endDatePeriod', 'endTimePeriod'].map((l) => `company/periods/period/${l}`),
  ...['empID', 'dateOfEntry', 'timeOfEntry', 'firstName', 'surName', 'employeeRole/roleType', 'employeeRole/roleTypeDesc'].map((l) => `company/employees/employee/${l}`),
  ...['artID', 'dateOfEntry', 'artGroupID', 'artDesc'].map((l) => `company/articles/article/${l}`),
  'company/basics/basic/basicDesc',
  ...ADDRESS_LEAVES.map((l) => `company/location/streetAddress/${l}`),
]);

/**
 * The TEST-ONLY fixture with EVERY value changed (keys kept, so the same rows are covered, and the
 * same optional fields present, so the document's shape is identical). Whatever differs between the
 * two outputs came from the fixture.
 */
function perturb(m: SaftMasterData): SaftMasterData {
  const p = (s: string): string => `${s} P`;
  const addr = (a: SaftAddress): SaftAddress => ({ ...a, streetname: p(a.streetname), number: '1', city: p(a.city), postalCode: '9998', country: 'SE' });
  const mapValues = <K, V>(map: ReadonlyMap<K, V> | undefined, f: (v: V) => V): ReadonlyMap<K, V> =>
    new Map([...(map ?? new Map<K, V>())].map(([k, v]) => [k, f(v)]));
  return {
    software: {
      softwareDesc: p(m.software.softwareDesc),
      softwareVersion: '0.0.1-test-only',
      softwareCompanyName: p(m.software.softwareCompanyName!),
    },
    fiscalYear: { fiscalYear: 'FY2026', startDate: '2025-12-31', endDate: '2027-01-01' },
    periods: (m.periods ?? []).map((x) => ({
      ...x,
      periodNumber: '2',
      periodDesc: p(x.periodDesc!),
      startDatePeriod: '2025-12-31',
      startTimePeriod: '00:00:01',
      endDatePeriod: '2027-01-01',
      endTimePeriod: '23:59:58',
    })),
    company: { taxRegistrationCountry: 'SE', streetAddresses: m.company!.streetAddresses.map(addr) },
    locationAddresses: mapValues(m.locationAddresses, (list) => list.map(addr)),
    employees: mapValues(m.employees, (e) => ({ ...e, firstName: p(e.firstName), surName: p(e.surName), dateOfEntry: '2026-01-02', timeOfEntry: '08:00:01' })),
    articles: mapValues(m.articles, (a) => ({ ...a, dateOfEntry: '2026-01-02', artDesc: p(a.artDesc) })),
    basicDesc: { lineType: mapValues(m.basicDesc!.lineType, p), paymentType: mapValues(m.basicDesc!.paymentType, p) },
    vatDesc: mapValues(m.vatDesc, p),
  };
}

describe(`AC-16.3 — the fixture reaches only §4.2 elements [${LEG}]`, () => {
  it('a full perturbation of the fixture changes no element outside the §4.2 allow-list', () => {
    const a = leaves(parseXml(xml));
    const b = leaves(parseXml(perturbedXml));
    expect(b.map(([path]) => path)).toEqual(a.map(([path]) => path)); // same shape
    const strip = (path: string): string => path.replace(/^auditfile\//, '');
    const fixtureSourced = new Set<string>();
    a.forEach(([path, value], i) => {
      if (b[i]![1] !== value) fixtureSourced.add(strip(path));
    });
    say(`AC-16.3 fixture-sourced elements: ${[...fixtureSourced].sort().join(', ')}`);
    const extra = [...fixtureSourced].filter((p) => !FIXTURE_ALLOWED.has(p)).sort();
    expect(extra).toEqual([]);
    // The perturbation really reached the output (otherwise the diff proves nothing).
    for (const reached of ['header/softwareCompanyName', 'company/streetAddress/streetname', 'company/location/streetAddress/city', 'company/employees/employee/surName', 'company/articles/article/artDesc', 'company/basics/basic/basicDesc', 'company/vatCodeDetails/vatCodeDetail/vatDesc', 'company/periods/period/endDatePeriod']) {
      expect(fixtureSourced.has(reached), reached).toBe(true);
    }
  });
});

// ── AC-16.2 — gate B, and its positive control ──────────────────────────────────────────────────

const mode = gateBMode();
if (mode.kind === 'skip') {
  process.stderr.write(`\n[E2E ${LEG}] *** GATE B (v1.0.9) SKIPPED on our generated file: ${mode.reason}. UNPROVEN here — it runs on CI. ***\n\n`);
}

describe('gate B — availability', () => {
  it('runs on CI (an unset PYTHON_V109 on CI fails, never skips)', () => {
    if (IN_CI) expect(mode).toMatchObject({ kind: 'run' });
    else expect(['run', 'skip']).toContain(mode.kind);
  });
});

function logReport(label: string, report: V109Report): void {
  say(`${label}: lxml=${String(report.lxml)} exit=${String(report.exitStatus)} findings=${String(report.findings.length)} networkAttempts=${JSON.stringify(report.networkAttempts)} unexpectedErrors=${JSON.stringify(report.unexpectedErrors)} harnessError=${String(report.harnessError)}`);
  for (const f of report.findings) say(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} element=${f.element} row=${f.row}`);
}

describe.runIf(mode.kind === 'run')(`AC-16.2 — gate B: Skattestyrelsen v1.0.9 on our file [${LEG}]`, () => {
  it('passes: zero findings outside the frozen certificate allow-list, offline, signatures verified', async () => {
    const report = await runV109(filePath);
    logReport('gate B on our file', report);
    const violations = gateBViolations(report);
    say(`gate B EXECUTED on our generated file. networkAttempts=${JSON.stringify(report.networkAttempts)} violations=${String(violations.length)}`);
    for (const v of violations) say(`   VIOLATION ${v}`);
    expect(report.networkAttempts).toEqual([]);
    expect(report.findings.filter((f) => f.type === 'SIGNATURE_NOT_VERIFIED')).toEqual([]);
    expect(report.findings.filter((f) => f.check === 'Value check' && f.status !== 'OK')).toEqual([]);
    expect(violations).toEqual([]);
  }, 300_000);
});

/**
 * D-206(a): v1.0.9 swallows some crashes on the event-report path, so a clean value check on files
 * without event reports does not prove that path checks anything. Our own eventReports are gap ITEM-7,
 * so the control is built from the authority sample (certificates swapped for the dev certificate,
 * D-204): its one X report becomes two Z reports on the same register — the first opens the
 * comparison window (v1.0.9 skips every report before the first Z), the second covers the sample's
 * three 50,00 transactions of 2023-12-04 and states either the right total or a wrong one.
 */
describe.runIf(mode.kind === 'run')(`D-206(a) positive control — a Z report with wrong totals fails gate B [${LEG}]`, () => {
  const SAMPLE = readAuthoritySample();

  function zEvent(block: string, id: string, date: string, total: string): string {
    const swap = (s: string, from: RegExp, to: string): string => {
      expect(from.test(s), String(from)).toBe(true); // the element is there to be set
      return s.replace(from, to);
    };
    let e = block;
    e = swap(e, /<eventID>[^<]*<\/eventID>/, `<eventID>${id}</eventID>`);
    e = swap(e, /<eventDate>[^<]*<\/eventDate>/, `<eventDate>${date}</eventDate>`);
    e = swap(e, /<reportID>[^<]*<\/reportID>/, `<reportID>${id}</reportID>`);
    e = swap(e, /<reportType>X report<\/reportType>/, '<reportType>Z report</reportType>');
    e = swap(e, /<reportDate>[^<]*<\/reportDate>/, `<reportDate>${date}</reportDate>`);
    e = swap(e, /<totalCashSaleAmnt>[^<]*<\/totalCashSaleAmnt>/, `<totalCashSaleAmnt>${total}</totalCashSaleAmnt>`);
    e = swap(e, /<reportGrandTotalSales>[^<]*<\/reportGrandTotalSales>/, `<reportGrandTotalSales>${total}</reportGrandTotalSales>`);
    e = swap(e, /<reportGrandTotalSalesNet>[^<]*<\/reportGrandTotalSalesNet>/, `<reportGrandTotalSalesNet>${total}</reportGrandTotalSalesNet>`);
    return e;
  }

  function sampleWithZReports(secondTotal: string, dir: string): string {
    const pem = sharedDevKeys().tenantA.certificatePem.trim();
    let doc = SAMPLE.replace(/<certificateData>[\s\S]*?<\/certificateData>/g, `<certificateData>${pem}</certificateData>`);
    const events = doc.match(/<event>[\s\S]*?<\/event>/g) ?? [];
    expect(events.length).toBe(1);
    const [block] = events as [string];
    expect(block).toContain('<reportType>X report</reportType>');
    const twoZ = `${zEvent(block, '1', '2023-12-03', '0.00')}\n${zEvent(block, '2', '2023-12-05', secondTotal)}`;
    doc = doc.replace(block, twoZ);
    // The eventType basic the sample's report points at becomes the Z-report code.
    const before = doc;
    doc = doc.replace(/(<basicID>104<\/basicID>\s*<predefinedBasicID>)13008(<\/predefinedBasicID>)/, '$113009$2');
    expect(doc).not.toBe(before);
    mkdirSync(dir, { recursive: true });
    const path = join(dir, SAMPLE_FILE_NAME);
    writeFileSync(path, doc, 'utf8');
    return path;
  }

  const eventReportFindings = (r: V109Report) => r.findings.filter((f) => f.type.startsWith('EVENT_REPORT'));

  it('correct totals: no event-report finding (the control is well-formed)', async () => {
    const report = await runV109(sampleWithZReports('150.00', join(work, 'z-correct')));
    logReport('positive control, correct Z totals', report);
    expect(report.exitStatus).toBe(0);
    expect(report.harnessError).toBeUndefined();
    expect(report.unexpectedErrors).toEqual([]);
    expect(report.networkAttempts).toEqual([]);
    expect(eventReportFindings(report)).toEqual([]);
  }, 300_000);

  it('wrong totals: gate B FAILS with EVENT_REPORT_TOTAL_CASH_SALES', async () => {
    const report = await runV109(sampleWithZReports('999.00', join(work, 'z-wrong')));
    logReport('positive control, WRONG Z totals', report);
    expect(report.exitStatus).toBe(0);
    expect(report.networkAttempts).toEqual([]);
    expect(eventReportFindings(report).map((f) => [f.check, f.type])).toContainEqual(['Value check', 'EVENT_REPORT_TOTAL_CASH_SALES']);
    const violations = gateBViolations(report);
    expect(violations.some((v) => v.startsWith('[Value check] EVENT_REPORT_TOTAL_CASH_SALES'))).toBe(true);
    say(`D-206(a) positive control: wrong Z totals → gate B FAIL (${String(violations.length)} violation(s)), as required`);
  }, 300_000);
});
