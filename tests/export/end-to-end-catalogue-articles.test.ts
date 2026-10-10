/**
 * AC-16.17 — an XML file whose `articles` come from the CATALOGUE (item 16 A-U-1, PLAN §6.2.4; D-309).
 *
 * Data (TEST-ONLY throughout): `buildSignedJournal({ paymentPredefined: true, catalogue })` — the coffee
 * and bun lines carry real catalogue `V…` ids, created through the catalogue's public services — plus one
 * more sale with a coffee line, an OPTION line (`M…`) and a REMOVAL-group option line (D-312: its
 * `artDesc` is "Uden <name>"), and NO `GHOST`. S-U-A's full DB master seed. An
 * UNSOLD catalogue product. Master data = `productionMasterData` (the DB, articles included) overlaid
 * with ONLY the in-memory fixture's employees and its TEST-ONLY software identity (company name).
 *
 * Then: `kind: 'xml'`; gate A valid; gate B (CI) zero findings outside the D-199 allow-list — in
 * particular no `NO_RELATION_TO_ARTICLES_FOUND` — and `networkAttempts=[]`; provenance: each
 * `article/artDesc` is the catalogue description and no fixture label; `count(//article)` equals the
 * number of distinct `ctLine/artID`s, so the unsold article is absent; no `artGroupID` anywhere.
 *
 * Test-data residue: catalogue `created_at` is the DB's real `now()`, so `dateOfEntry` here is the run
 * date, later than the fixed 2026-06-01 sales. Production should not produce that ordering (an article id
 * exists before any line can carry it), barring clock skew between till and catalogue; neither gate checks it (v1.0.9 reads `dateOfEntry` unchecked).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createCategory,
  createModifierGroup,
  createProduct,
  listArticles,
  type ArticleRow,
} from '../../src/catalogue';
import { asPaymentType, type MinorUnits } from '../../src/contract/types';
import { copenhagenRendering } from '../../src/core/finalise';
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
  console.log(`[E2E-CAT ${LEG}]`, ...parts);
};

/** The in-memory TEST-ONLY fixture: ONLY its employees and software identity are used. */
const FIXTURE = buildTestOnlyMasterData(MASTER_KEYS);

const ids: { coffee?: string; bun?: string; option?: string; removal?: string; unsold?: string } = {};
const need = (k: keyof typeof ids): string => {
  const v = ids[k];
  if (v === undefined) throw new Error(`not seeded: ${k}`);
  return v;
};

async function seedCatalogue(db: DbDriver): Promise<{ coffee: string; bun: string }> {
  const category = await createCategory(db, ID.company, { name: 'TEST-ONLY Varme drikke' });
  const coffee = await createProduct(db, ID.company, { categoryId: category.id, name: 'TEST-ONLY Kaffe', priceInclMinor: 12_500n as MinorUnits });
  const bun = await createProduct(db, ID.company, { categoryId: category.id, name: 'TEST-ONLY Kanelsnegl', priceInclMinor: 7_500n as MinorUnits });
  const group = await createModifierGroup(db, ID.company, {
    name: 'TEST-ONLY Mælk',
    rule: { min: 0, max: 1 },
    options: [{ name: 'TEST-ONLY Havremælk', deltaInclMinor: 500n as MinorUnits }],
  });
  // D-312: a REMOVAL-group option. `listArticles` describes it as `receiptNameFor('removal', name)`,
  // i.e. "Uden <name>" — the receipt line's text — and that is what reaches `artDesc`.
  const removal = await createModifierGroup(db, ID.company, {
    name: 'TEST-ONLY Uden',
    rule: { min: 0, max: null },
    presentation: 'removal',
    options: [{ name: 'TEST-ONLY Løg', deltaInclMinor: 0n as MinorUnits }],
  });
  const unsold = await createProduct(db, ID.company, { categoryId: category.id, name: 'TEST-ONLY Aldrig solgt', priceInclMinor: 1_000n as MinorUnits });
  Object.assign(ids, {
    coffee: coffee.artId,
    bun: bun.artId,
    option: group.options[0]!.artId,
    removal: removal.options[0]!.artId,
    unsold: unsold.artId,
  });
  return { coffee: coffee.artId, bun: bun.artId };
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
/** Every descendant (any depth) named `name`. */
function all(node: XNode, name: string): XNode[] {
  return node.children.flatMap((c) => [...(c.name === name ? [c] : []), ...all(c, name)]);
}
const child = (n: XNode, name: string): string | undefined => n.children.find((c) => c.name === name)?.text;

// ── The export ──────────────────────────────────────────────────────────────────────────────────

const work = mkdtempSync(join(tmpdir(), 'saft-au1-e2e-'));
let journal: SignedJournal;
let master: SaftMasterData;
let catalogue: ArticleRow[];
let xml = '';
let filePath = '';

beforeAll(async () => {
  journal = await buildSignedJournal({ paymentPredefined: true, catalogue: seedCatalogue });
  // A coffee with an option line right after it (D-160 shape), on register A. No GHOST line.
  await sell(
    journal.db,
    aSale({
      eventId: eventId('d1'),
      occurredAt: new Date('2026-06-01T11:30:00.000Z'),
      lines: [
        { nr: '1', lineId: 'L1', lineType: 'article', description: 'TEST-ONLY Kaffe', lineAmntInMinor: 12_500n as MinorUnits, lineAmntExMinor: 10_000n as MinorUnits, qnt: '1.000000', artId: need('coffee'), taxRule: STANDARD_RATE },
        { nr: '2', lineId: 'L2', lineType: 'article', description: 'TEST-ONLY Havremælk & "fløde" <stor>', lineAmntInMinor: 500n as MinorUnits, lineAmntExMinor: 400n as MinorUnits, qnt: '1.000000', artId: need('option'), taxRule: STANDARD_RATE },
        // D-312: a removal option on the sold coffee, unpriced, as the till's receipt line reads it.
        { nr: '3', lineId: 'L3', lineType: 'article', description: 'Uden TEST-ONLY Løg', lineAmntInMinor: 0n as MinorUnits, lineAmntExMinor: 0n as MinorUnits, qnt: '1.000000', artId: need('removal'), taxRule: STANDARD_RATE },
        // P3-2: a line stored with NO description → no cashTransLineDescr, and no fallback.
        { nr: '4', lineId: 'L4', lineType: 'article', lineAmntInMinor: 7_500n as MinorUnits, lineAmntExMinor: 6_000n as MinorUnits, qnt: '1.000000', artId: need('bun'), taxRule: STANDARD_RATE },
      ],
      transAmntInMinor: 20_500n as MinorUnits,
      transAmntExMinor: 16_400n as MinorUnits,
      payments: [
        { nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 20_500n as MinorUnits, empId: '1002', label: 'Kontant' },
      ],
    }),
  );
  await seedDbMasterData(journal.db, FULL_DB_SEED);
  catalogue = await listArticles(journal.db, ID.company);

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

describe(`AC-16.17 — the composition takes articles from the catalogue, not the fixture [${LEG}]`, () => {
  it('master.articles is the DB read; the fixture supplied only employees and the software identity', () => {
    expect(master.articles).toBeDefined();
    expect([...master.articles!.keys()].sort()).toEqual(catalogue.map((a) => a.artId).sort());
    expect(master.software).toEqual(FIXTURE.software);
  });
});

describe(`AC-16.17 — gate A: XSD v1.0.4 [${LEG}]`, () => {
  it('is valid', async () => {
    const result = await validateSaftXsd(xml);
    for (const e of result.errors) say('   ', e);
    expect(result).toEqual({ valid: true, errors: [] });
  });
});

describe(`AC-16.17 — provenance and minimisation of articles [${LEG}]`, () => {
  it('each article/artDesc is the catalogue description; no fixture label reached the file', () => {
    const r = parseXml(xml);
    const byId = new Map(catalogue.map((a) => [a.artId, a.description]));
    const articles = all(r, 'article');
    expect(articles.length).toBeGreaterThan(0);
    for (const a of articles) {
      const id = child(a, 'artID')!;
      expect(child(a, 'artDesc'), id).toBe(byId.get(id));
    }
    for (const fixture of FIXTURE.articles!.values()) expect(xml).not.toContain(fixture.artDesc);
    expect(xml).not.toContain('TEST-ONLY article ');
  });

  it('count(//article) = count(distinct //ctLine/artID): the unsold article is absent', () => {
    const r = parseXml(xml);
    const emitted = all(r, 'article').map((a) => child(a, 'artID')!).sort();
    const referenced = [...new Set(all(r, 'ctLine').map((l) => child(l, 'artID')!))].sort();
    expect(emitted).toEqual(referenced);
    expect(emitted.sort()).toEqual([need('bun'), need('coffee'), need('option'), need('removal')].sort());
    expect(emitted).not.toContain(need('unsold'));
    expect(xml).not.toContain('TEST-ONLY Aldrig solgt');
  });

  it("D-312: a removal-group option's artDesc is 'Uden <name>', the catalogue's description and the receipt text", () => {
    const r = parseXml(xml);
    const article = all(r, 'article').find((a) => child(a, 'artID') === need('removal'));
    expect(article, 'the sold removal option is an article').toBeDefined();
    expect(child(article!, 'artDesc')).toBe('Uden TEST-ONLY Løg');
    expect(catalogue.find((a) => a.artId === need('removal'))?.description).toBe('Uden TEST-ONLY Løg');
  });

  it('count(//article/artGroupID) = 0', () => {
    expect(all(parseXml(xml), 'artGroupID')).toEqual([]);
    expect(xml).not.toContain('artGroupID');
  });

  it('dateOfEntry is the Copenhagen date of each article’s created_at', () => {
    const r = parseXml(xml);
    for (const a of all(r, 'article')) {
      const id = child(a, 'artID')!;
      const row = catalogue.find((c) => c.artId === id);
      expect(row, id).toBeDefined();
      expect(child(a, 'dateOfEntry'), id).toBe(copenhagenRendering(row!.createdAt).transDate);
      expect(child(a, 'dateOfEntry')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

describe(`AC-16.35 — ctLine/cashTransLineDescr is the name sold (P3-2, J-44/J-45) [${LEG}]`, () => {
  it('each ctLine carries its stored description verbatim; the removal line reads "Uden …"; artDesc unchanged', async () => {
    const rows = await journal.db.query<{ trans_id: string; nr: string; description: string | null }>(
      `SELECT t.trans_id, l.nr, l.description
         FROM transaction_line l JOIN journal_transaction t ON t.id = l.transaction_id
        WHERE t.company_id = $1`,
      [ID.company],
    );
    const sold = new Map(rows.map((r) => [`${r.trans_id}/${r.nr}`, r.description]));
    const r = parseXml(xml);
    let checked = 0;
    for (const t of all(r, 'cashtransaction')) {
      for (const l of t.children.filter((c) => c.name === 'ctLine')) {
        const key = `${child(t, 'transID')!}/${child(l, 'nr')!}`;
        expect(sold.has(key), key).toBe(true);
        expect(child(l, 'cashTransLineDescr'), key).toBe(sold.get(key) ?? undefined);
        checked += 1;
      }
    }
    expect(checked).toBe(rows.length);
    const descrs = all(r, 'cashTransLineDescr').map((n) => n.text);
    expect(descrs).toEqual(expect.arrayContaining(['TEST-ONLY Kaffe', 'TEST-ONLY Havremælk & "fløde" <stor>', 'Uden TEST-ONLY Løg']));
    expect(xml).toContain('<cashTransLineDescr>TEST-ONLY Havremælk &amp; &quot;fløde&quot; &lt;stor&gt;</cashTransLineDescr>');
    expect(rows.filter((row) => row.description === null).length).toBeGreaterThan(0);
    // The NULL-description line (sale d1, nr 4): no element at all, never a fallback.
    const d1 = all(r, 'cashtransaction').find((t) => t.children.some((l) => l.name === 'ctLine' && child(l, 'lineID') === 'L4'))!;
    const bare = d1.children.find((l) => l.name === 'ctLine' && child(l, 'lineID') === 'L4')!;
    expect(bare.children.map((c) => c.name)).not.toContain('cashTransLineDescr');
    const removal = all(r, 'ctLine').find((l) => child(l, 'artID') === need('removal'))!;
    expect(child(removal, 'cashTransLineDescr')).toBe('Uden TEST-ONLY Løg');
    const article = all(r, 'article').find((a) => child(a, 'artID') === need('removal'))!;
    expect(child(article, 'artDesc')).toBe(catalogue.find((a) => a.artId === need('removal'))!.description);
  });
});

// ── AC-16.17 — gate B (CI) ──────────────────────────────────────────────────────────────────────

const mode = gateBMode();
if (mode.kind === 'skip') {
  process.stderr.write(`\n[E2E-CAT ${LEG}] *** GATE B (v1.0.9) SKIPPED on the catalogue-articles file: ${mode.reason}. UNPROVEN here — it runs on CI. ***\n\n`);
}

describe('gate B — availability', () => {
  it('runs on CI (an unset PYTHON_V109 on CI fails, never skips)', () => {
    if (IN_CI) expect(mode).toMatchObject({ kind: 'run' });
    else expect(['run', 'skip']).toContain(mode.kind);
  });
});

describe.runIf(mode.kind === 'run')(`AC-16.17 — gate B: Skattestyrelsen v1.0.9 on the catalogue-articles file [${LEG}]`, () => {
  it('passes: zero findings outside the frozen certificate allow-list, offline; no NO_RELATION_TO_ARTICLES_FOUND', async () => {
    const report = await runV109(filePath);
    for (const f of report.findings) say(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} element=${f.element} row=${f.row}`);
    const violations = gateBViolations(report);
    say(`gate B EXECUTED on the catalogue-articles file. networkAttempts=${JSON.stringify(report.networkAttempts)} violations=${String(violations.length)}`);
    expect(report.networkAttempts).toEqual([]);
    expect(report.findings.filter((f) => f.type === 'NO_RELATION_TO_ARTICLES_FOUND')).toEqual([]);
    expect(report.findings.filter((f) => f.check === 'Value check' && f.status !== 'OK')).toEqual([]);
    expect(violations).toEqual([]);
  }, 300_000);
});
