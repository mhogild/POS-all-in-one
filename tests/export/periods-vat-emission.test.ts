/**
 * Lane saft2 unit 3 — `periods` + `vatCodeDetails` emitted from real records, under both gates (D-1283).
 *
 * Data (TEST-ONLY throughout): `buildSignedJournal({ paymentPredefined: true, catalogue })` — real
 * catalogue `artID`s, TEST-ONLY predefined codes on the test rows (J-4) — plus one more sale on
 * 2026-05-20, BEFORE the window, so `vatCodeDetail/dateOfEntry` must be the first use over ALL
 * history (D-199), not the window. Master data is the full production composition
 * (`productionMasterData` over the DB, incl. `0006` rows seeded through the owner handle) with only a
 * TEST-ONLY software company name added (the human's fact, D-195).
 *
 * Run X — FULL_DB_SEED (fiscal year + period + addresses + country): `kind: 'xml'`; gate A valid;
 * gate B (v1.0.9 whole pipeline, offline) zero findings outside the D-199 allow-list and
 * `networkAttempts=[]`; and the file's `company/periods/period` is exactly the DB `accounting_period`
 * row (number, desc, start/end date+time) while `company/vatCodeDetails/vatCodeDetail` is the
 * journal's one rate — `VAT2500` minted per D-199, `standardVatCode` `1` (Code list §3, never `25`),
 * `dateOfEntry` 2026-05-20 from the pre-window sale — and every `ctLine/vat/vatCode` pointer resolves
 * to that row (AC-16.6).
 *
 * Run Y — same journal shape, seed WITHOUT periods: `kind: 'gaps'` and the gap list is exactly one
 * `PERIODS` for the company — periods are master data, never derived from the request window (D-197),
 * and their absence is reported, never fabricated.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createCategory, createProduct } from '../../src/catalogue';
import type { MinorUnits } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { productionMasterData } from '../../src/export/production-master-data';
import type { SaftExportResult, SaftSoftwareIdentity } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { sell } from '../core/correction-fixture';
import { aSale, closeAll, CVR, eventId, ID, LEG, STANDARD_RATE } from '../core/finalise-fixture';
import {
  DB_PERIOD,
  FULL_DB_SEED,
  seedDbMasterData,
  type DbMasterSeed,
} from './fixtures/TEST-ONLY-db-master-data';
import { buildSignedJournal, REQUEST, type JournalArtIds, type SignedJournal } from './fixtures/TEST-ONLY-signed-journal';
import { gateBMode, gateBViolations, runV109 } from './support/v109-gate';
import { validateSaftXsd } from './support/xsd-gate';

const IN_CI = process.env['CI'] === 'true' || process.env['CI'] === '1';
const say = (...parts: unknown[]): void => {
  console.log(`[PERIODS-VAT ${LEG}]`, ...parts);
};

/** TEST-ONLY software identity WITH a company name, so the header gap does not block XML (D-195). */
const SOFTWARE: SaftSoftwareIdentity = {
  softwareDesc: 'POS-all-in-one',
  softwareVersion: '0.0.0',
  softwareCompanyName: 'TEST-ONLY Software ApS',
};

const seededIds: { coffee?: string } = {};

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
  seededIds.coffee = coffee.artId;
  return { coffee: coffee.artId, bun: bun.artId };
}

/** A sale dated BEFORE the window: VAT first use is over all history (D-199), and it is not exported. */
async function sellPreWindow(db: DbDriver): Promise<void> {
  const coffee = seededIds.coffee;
  if (coffee === undefined) throw new Error('catalogue not seeded yet');
  await sell(
    db,
    aSale({
      eventId: eventId('ff01'),
      occurredAt: new Date('2026-05-20T09:00:00.000Z'),
      lines: [
        {
          nr: '1',
          lineId: 'L1',
          lineType: 'article',
          description: 'TEST-ONLY Kaffe pre-window',
          lineAmntInMinor: 12_500n as MinorUnits,
          lineAmntExMinor: 10_000n as MinorUnits,
          qnt: '1.000000',
          artId: coffee,
          taxRule: STANDARD_RATE,
        },
      ],
    }),
  );
}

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
function all(node: XNode, name: string): XNode[] {
  return node.children.flatMap((c) => [...(c.name === name ? [c] : []), ...all(c, name)]);
}
function child(n: XNode, name: string): XNode | undefined {
  return n.children.find((c) => c.name === name);
}
const textOf = (n: XNode | undefined, name: string): string | undefined => (n === undefined ? undefined : child(n, name)?.text);

// ── The exports ─────────────────────────────────────────────────────────────────────────────────

const work = mkdtempSync(join(tmpdir(), 'saft2-periods-vat-'));
let journalX: SignedJournal;
let journalY: SignedJournal;
let resultX: SaftExportResult;
let resultY: SaftExportResult;

beforeAll(async () => {
  journalX = await buildSignedJournal({ paymentPredefined: true, catalogue: seedCatalogue });
  await sellPreWindow(journalX.db);
  await seedDbMasterData(journalX.db, FULL_DB_SEED);
  resultX = await exportSaft(journalX.db, REQUEST, await productionMasterData(journalX.db, REQUEST, SOFTWARE), PENDING_ADVISOR_MAPPING);

  journalY = await buildSignedJournal({ paymentPredefined: true, catalogue: seedCatalogue });
  const noPeriods: DbMasterSeed = { ...FULL_DB_SEED, periods: [] };
  await seedDbMasterData(journalY.db, noPeriods);
  resultY = await exportSaft(journalY.db, REQUEST, await productionMasterData(journalY.db, REQUEST, SOFTWARE), PENDING_ADVISOR_MAPPING);
}, 180_000);

afterAll(async () => {
  rmSync(work, { recursive: true, force: true });
  await closeAll();
});

describe(`lane saft2 unit 3 — periods + vatCodeDetails from real records [${LEG}]`, () => {
  it('run X (full DB seed): kind xml, gate A valid', async () => {
    if (resultX.kind !== 'xml') throw new Error(`expected xml, got gaps: ${JSON.stringify((resultX as { gaps: unknown }).gaps)}`);
    const filePath = join(work, resultX.fileName);
    writeFileSync(filePath, resultX.xml, 'utf8');
    const gateA = await validateSaftXsd(resultX.xml);
    expect(gateA.valid).toBe(true);
    say('gate A valid on', resultX.fileName);
  });

  it('run X: periods/period is exactly the DB accounting_period row (number, desc, start/end)', () => {
    if (resultX.kind !== 'xml') throw new Error('no xml');
    const doc = parseXml(resultX.xml);
    const periods = all(doc, 'period');
    expect(periods.length).toBe(1);
    const p = periods[0]!;
    expect(textOf(p, 'periodNumber')).toBe(String(DB_PERIOD.periodNumber));
    expect(textOf(p, 'periodDesc')).toBe(DB_PERIOD.periodDesc);
    expect(textOf(p, 'startDatePeriod')).toBe(DB_PERIOD.startDate);
    expect(textOf(p, 'startTimePeriod')).toBe(DB_PERIOD.startTime);
    expect(textOf(p, 'endDatePeriod')).toBe(DB_PERIOD.endDate);
    expect(textOf(p, 'endTimePeriod')).toBe(DB_PERIOD.endTime);
  });

  it('run X: vatCodeDetails is the journal rate — VAT2500, standardVatCode 1 (never 25), dateOfEntry = pre-window first use 2026-05-20; every ctLine/vat/vatCode resolves', () => {
    if (resultX.kind !== 'xml') throw new Error('no xml');
    const doc = parseXml(resultX.xml);
    const details = all(doc, 'vatCodeDetail');
    expect(details.length).toBe(1);
    const d = details[0]!;
    expect(textOf(d, 'vatCode')).toBe('VAT2500');
    expect(textOf(d, 'standardVatCode')).toBe('1');
    expect(textOf(d, 'dateOfEntry')).toBe('2026-05-20');
    const lineVats = all(doc, 'vat').filter((v) => textOf(v, 'vatCode') !== undefined);
    expect(lineVats.length).toBeGreaterThan(0);
    for (const v of lineVats) expect(textOf(v, 'vatCode')).toBe('VAT2500');
  });

  it('run Y (no periods seeded): kind gaps, exactly one PERIODS gap for the company — never derived from the window', () => {
    expect(resultY.kind).toBe('gaps');
    if (resultY.kind !== 'gaps') throw new Error('unreachable');
    expect(resultY.gaps).toEqual([
      { code: 'PERIODS', element: 'auditfile/company/periods/period', subject: `company ${CVR}`, owner: 'saft-schema' },
    ]);
  });

  it('gate B availability: runs where PYTHON_V109 exists, fails on CI when it does not', () => {
    const mode = gateBMode();
    if (IN_CI) expect(mode.kind).toBe('run');
    else expect(['run', 'skip']).toContain(mode.kind);
  });
});

describe.runIf(gateBMode().kind === 'run')(`run X — gate B: v1.0.9 whole pipeline on the periods+vat file [${LEG}]`, () => {
  it('zero findings outside the frozen allow-list, offline', async () => {
    if (resultX.kind !== 'xml') throw new Error('no xml');
    const filePath = join(work, resultX.fileName);
    writeFileSync(filePath, resultX.xml, 'utf8');
    const report = await runV109(filePath);
    say(`gate B EXECUTED. networkAttempts=${JSON.stringify(report.networkAttempts)}`);
    expect(report.networkAttempts).toEqual([]);
    expect(gateBViolations(report)).toEqual([]);
  }, 120_000);
});
