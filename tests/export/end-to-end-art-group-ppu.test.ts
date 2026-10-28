/**
 * D-336 — an XML file whose lines carry `ctLine/artGroupID` and `ctLine/ppu` (written by `finaliseSale`
 * as payload v2, migration `0011`) and whose `basics` hold the matching basicType 04 rows, described by
 * the CATALOGUE's category names through `productionMasterData`.
 *
 * Data (TEST-ONLY throughout): `buildSignedJournal({ paymentPredefined: true, catalogue })`, one more sale
 * with a variant line (group + ppu), an option line (a ppu = the option's delta, NO group — D-414) and a
 * bun line, and a second category that no line names. The journal's own sales are v1-style (neither value).
 *
 * Then: `kind: 'xml'`; gate A valid; gate B (CI) zero findings outside the frozen allow-list, offline;
 * the XML carries exactly one type 04 `basic` row (the named category's current name; an unnamed one is
 * absent), `artGroupID` precedes `artID` and `ppu` follows `amntTp` on each ctLine.
 *
 * Unproven on Postgres 17: this has run on PGlite only (R-4a, D-224).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createCategory, createModifierGroup, createProduct } from '../../src/catalogue';
import { asPaymentType, type MinorUnits } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { productionMasterData } from '../../src/export/production-master-data';
import type { SaftMasterData } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { sell } from '../core/correction-fixture';
import { aSale, closeAll, eventId, ID, LEG, STANDARD_RATE } from '../core/finalise-fixture';
import { FULL_DB_SEED, seedDbMasterData } from './fixtures/TEST-ONLY-db-master-data';
import { buildTestOnlyMasterData } from './fixtures/TEST-ONLY-master-data';
import { buildSignedJournal, MASTER_KEYS, REQUEST, type SignedJournal } from './fixtures/TEST-ONLY-signed-journal';
import { gateBMode, gateBViolations, runV109 } from './support/v109-gate';
import { validateSaftXsd } from './support/xsd-gate';

const IN_CI = process.env['CI'] === 'true' || process.env['CI'] === '1';
const say = (...parts: unknown[]): void => {
  console.log(`[E2E-ARTGROUP ${LEG}]`, ...parts);
};
const FIXTURE = buildTestOnlyMasterData(MASTER_KEYS);

const seeded: { coffee?: string; bun?: string; option?: string; group?: string; otherGroup?: string } = {};
const need = (k: keyof typeof seeded): string => {
  const v = seeded[k];
  if (v === undefined) throw new Error(`not seeded: ${k}`);
  return v;
};

async function seedCatalogue(db: DbDriver): Promise<{ coffee: string; bun: string }> {
  const category = await createCategory(db, ID.company, { name: 'TEST-ONLY Varme <drikke> & co' });
  const other = await createCategory(db, ID.company, { name: 'TEST-ONLY Aldrig nævnt' });
  const coffee = await createProduct(db, ID.company, { categoryId: category.id, name: 'TEST-ONLY Kaffe', priceInclMinor: 12_500n as MinorUnits });
  const bun = await createProduct(db, ID.company, { categoryId: category.id, name: 'TEST-ONLY Kanelsnegl', priceInclMinor: 7_500n as MinorUnits });
  const milk = await createModifierGroup(db, ID.company, {
    name: 'TEST-ONLY Mælk',
    rule: { min: 0, max: 1 },
    options: [{ name: 'TEST-ONLY Havremælk', deltaInclMinor: 500n as MinorUnits }],
  });
  Object.assign(seeded, {
    coffee: coffee.artId,
    bun: bun.artId,
    option: milk.options[0]!.artId,
    group: category.artGroupId,
    otherGroup: other.artGroupId,
  });
  return { coffee: coffee.artId, bun: bun.artId };
}

const work = mkdtempSync(join(tmpdir(), 'saft-artgroup-e2e-'));
let journal: SignedJournal;
let master: SaftMasterData;
let xml = '';
let filePath = '';

/** The element names of one ctLine's own (non-nested) children, in document order. */
function ctLineNames(text: string, lineId: string): string[] {
  const at = text.indexOf(`<lineID>${lineId}</lineID>`);
  const start = text.lastIndexOf('<ctLine>', at);
  const end = text.indexOf('</ctLine>', at);
  const body = text.slice(start + '<ctLine>'.length, end);
  const beforeVat = body.slice(0, body.indexOf('<vat>'));
  return [...beforeVat.matchAll(/<([A-Za-z]+)>/g)].map((m) => m[1]!);
}

beforeAll(async () => {
  journal = await buildSignedJournal({ paymentPredefined: true, catalogue: seedCatalogue });
  await sell(
    journal.db,
    aSale({
      eventId: eventId('d1'),
      occurredAt: new Date('2026-06-01T11:30:00.000Z'),
      lines: [
        { nr: '1', lineId: 'GL1', lineType: 'article', description: 'TEST-ONLY Kaffe', lineAmntInMinor: 12_500n as MinorUnits, lineAmntExMinor: 10_000n as MinorUnits, qnt: '1.000000', artId: need('coffee'), taxRule: STANDARD_RATE, artGroupId: need('group'), ppu: '125.000000' },
        { nr: '2', lineId: 'GL2', lineType: 'article', description: 'TEST-ONLY Havremælk', lineAmntInMinor: 500n as MinorUnits, lineAmntExMinor: 400n as MinorUnits, qnt: '1.000000', artId: need('option'), taxRule: STANDARD_RATE, ppu: '5.000000' },
        { nr: '3', lineId: 'GL3', lineType: 'article', description: 'TEST-ONLY Kanelsnegl', lineAmntInMinor: 15_000n as MinorUnits, lineAmntExMinor: 12_000n as MinorUnits, qnt: '2.000000', artId: need('bun'), taxRule: STANDARD_RATE, artGroupId: need('group'), ppu: '75.000000' },
      ],
      transAmntInMinor: 28_000n as MinorUnits,
      transAmntExMinor: 22_400n as MinorUnits,
      payments: [
        { nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 28_000n as MinorUnits, empId: '1002', label: 'Kontant' },
      ],
    }),
  );
  await seedDbMasterData(journal.db, FULL_DB_SEED);
  const fromDb = await productionMasterData(journal.db, REQUEST, FIXTURE.software);
  master = { ...fromDb, employees: FIXTURE.employees! };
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

describe(`D-336 — master data [${LEG}]`, () => {
  it('productionMasterData maps EVERY category (named or not) art_group_id → name, from the catalogue', () => {
    expect(master.basicDesc?.artGroup).toEqual(
      new Map([[need('group'), 'TEST-ONLY Varme <drikke> & co'], [need('otherGroup'), 'TEST-ONLY Aldrig nævnt']]),
    );
  });
});

describe(`D-336 — gate A: XSD v1.0.4 [${LEG}]`, () => {
  it('is valid (including artGroupID before artID and ppu after amntTp)', async () => {
    const result = await validateSaftXsd(xml);
    for (const e of result.errors) say('   ', e);
    expect(result).toEqual({ valid: true, errors: [] });
  });
});

describe(`D-336 — the file [${LEG}]`, () => {
  it('has exactly one type 04 basic row: the NAMED category, its current name, escaped; the unnamed one is absent', () => {
    const rows = [...xml.matchAll(/<basicType>04<\/basicType>\s*<basicID>([^<]*)<\/basicID>\s*<basicDesc>([^<]*)<\/basicDesc>/g)];
    expect(rows.map((m) => [m[1], m[2]])).toEqual([[need('group'), 'TEST-ONLY Varme &lt;drikke&gt; &amp; co']]);
    expect(xml).not.toContain(need('otherGroup'));
    expect(xml).not.toContain('Aldrig nævnt');
  });

  it('variant lines carry group + ppu; the option line carries a ppu and NO group; XSD order holds', () => {
    expect(ctLineNames(xml, 'GL1')).toEqual(['nr', 'lineID', 'lineType', 'artGroupID', 'artID', 'qnt', 'lineAmntIn', 'lineAmntEx', 'amntTp', 'ppu', 'cashTransLineDescr']);
    expect(ctLineNames(xml, 'GL2')).toEqual(['nr', 'lineID', 'lineType', 'artID', 'qnt', 'lineAmntIn', 'lineAmntEx', 'amntTp', 'ppu', 'cashTransLineDescr']);
    expect(xml).toContain('<ppu>125.000000</ppu>');
    expect(xml).toContain('<ppu>5.000000</ppu>');
    expect(xml).toContain('<ppu>75.000000</ppu>');
    expect(xml.split(`<artGroupID>${need('group')}</artGroupID>`).length - 1).toBe(2);
  });

  it('every other line of the journal (v1-style, neither value) is unchanged: no group, no ppu', () => {
    const others = [...xml.matchAll(/<lineID>(?!GL)([^<]+)<\/lineID>/g)].map((m) => m[1]!);
    expect(others.length).toBeGreaterThan(0);
    for (const id of others) {
      const names = ctLineNames(xml, id);
      expect(names, id).not.toContain('artGroupID');
      expect(names, id).not.toContain('ppu');
    }
  });

  it('ppu × qnt = lineAmntIn on each line that states one (D-414), read back from the XML', () => {
    for (const [id, ppu, qnt] of [['GL1', 125, 1], ['GL2', 5, 1], ['GL3', 75, 2]] as const) {
      const at = xml.indexOf(`<lineID>${id}</lineID>`);
      const body = xml.slice(at, xml.indexOf('</ctLine>', at));
      expect(body).toContain(`<lineAmntIn>${(ppu * qnt).toFixed(2)}</lineAmntIn>`);
      expect(body).toContain(`<qnt>${qnt.toFixed(6)}</qnt>`);
    }
  });
});

const mode = gateBMode();
if (mode.kind === 'skip') {
  process.stderr.write(`\n[E2E-ARTGROUP ${LEG}] *** GATE B (v1.0.9) SKIPPED: ${mode.reason}. UNPROVEN here — it runs on CI. ***\n\n`);
}

describe('gate B — availability', () => {
  it('runs on CI (an unset PYTHON_V109 on CI fails, never skips)', () => {
    if (IN_CI) expect(mode).toMatchObject({ kind: 'run' });
    else expect(['run', 'skip']).toContain(mode.kind);
  });
});

describe.runIf(mode.kind === 'run')(`D-336 — gate B: Skattestyrelsen v1.0.9 [${LEG}]`, () => {
  it('passes: zero findings outside the frozen certificate allow-list, offline', async () => {
    const report = await runV109(filePath);
    for (const f of report.findings) say(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} element=${f.element} row=${f.row}`);
    const violations = gateBViolations(report);
    say(`gate B EXECUTED. networkAttempts=${JSON.stringify(report.networkAttempts)} violations=${String(violations.length)}`);
    expect(report.networkAttempts).toEqual([]);
    expect(report.findings.filter((f) => f.check === 'Value check' && f.status !== 'OK')).toEqual([]);
    expect(violations).toEqual([]);
  }, 300_000);
});
