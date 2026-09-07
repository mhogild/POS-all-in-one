/**
 * U-6's gate on SPEC **AC-14** and decision **D2**.
 *
 * PLAN.md §6 U-6 Verify: *"the sufficiency test fails on any unmapped mandatory element."*
 * PLAN.md §6 U-6 Must not: *"every unmapped element gets a pending or failing test naming it."*
 *
 * ─── Why this test is not vacuous ────────────────────────────────────────────────────────────────
 *
 * The element names, types and repetitions in `docs/SAFT-SUFFICIENCY.md` are NOT restated here.
 * This file **inflates `tools/authority/saf-t.zip` and parses `SAF-T.xsd` v1.0.4 itself**, derives
 * each parent's children in schema order, and asserts the document matches. A wrong type, a wrong
 * repetition, a dropped element or a reordered table all go red — and so does a swapped archive,
 * because the XSD's own `doc:Version` is asserted to be `1.0.4` rather than assumed.
 *
 * Three things it therefore proves that a hand-written table cannot:
 *
 *   1. `ctLine`'s `vat` is `0..1` and `savings` is `0..U`. Read out of technical description §6.2
 *      with `pdftotext` they come out **reversed**; this test reads the XSD, so the document cannot
 *      inherit that defect (PLAN.md §6 U-6, second ⚠️ box).
 *   2. The `Req` column, which is hand-read from the v1.5.3 PDF because the XSD cannot express a
 *      conditional `(M)`, is consistent with the XSD: **`Req` is `M` exactly when the XSD makes the
 *      element mandatory.** That is a real cross-check between two independent sources.
 *   3. The 16 mandatory `cashtransaction` elements are re-derived, and cross-checked against the
 *      list `FIELD-CONTRACT.md` **E-09** states — a third source, which U-6 does not own.
 *
 * ─── Where the failures are, and where the todos are ─────────────────────────────────────────────
 *
 * **A mandatory element that is not carried is a hard failure**, with one escape and only one: a
 * `GAP` cell naming a finding ID that exists in §5's findings table. That is how a real defect stays
 * visible instead of turning the suite permanently red — and an *undeclared* gap cannot use it.
 * Optional elements that are not carried become `it.todo`, one per element, named. That is R1's
 * "under-building stays visible" in mechanical form.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { AUTHORITY_PINS } from '../../src/contract/types';

const url = (relative: string): URL => new URL(relative, import.meta.url);
// Line endings normalised at the door — see the note in `field-contract.test.ts`. The XSD is read
// out of a ZIP and is unaffected; the markdown is not.
const readText = (relative: string): string =>
  readFileSync(url(relative), 'utf8').replace(/\r\n/g, '\n');

/** `noUncheckedIndexedAccess` is on: index once, loudly, rather than sprinkling `!`. */
function at<T>(items: readonly T[], index: number): T {
  const value = items[index];
  if (value === undefined) throw new Error(`expected an element at index ${index}`);
  return value;
}

const DOC = readText('../../docs/SAFT-SUFFICIENCY.md');
const FIELD_CONTRACT = readText('../../.planning/danish-compliance-research/FIELD-CONTRACT.md');
const MIGRATION = readText('../../db/migrations/0001_event_core.sql');
const ROADMAP = readText('../../ROADMAP.md');

// ── The authoritative XSD, read out of the vendored archive ──────────────────────────────────────

/**
 * Minimal ZIP reader. `saf-t.zip` holds exactly one stored/deflated entry and no data descriptor,
 * so the local file header carries real sizes; anything else throws rather than guessing.
 * Deliberately dependency-free — `package.json` is shared with three other units in flight.
 */
function readFromZip(zipPath: URL, wanted: string): string {
  const zip = readFileSync(zipPath);
  let offset = 0;
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    const flags = zip.readUInt16LE(offset + 6);
    const method = zip.readUInt16LE(offset + 8);
    const compressedSize = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const name = zip.toString('utf8', offset + 30, offset + 30 + nameLength);
    const dataStart = offset + 30 + nameLength + extraLength;
    if ((flags & 0x08) !== 0 || compressedSize === 0) {
      throw new Error(`${name}: local header carries no size (data descriptor); cannot read`);
    }
    const data = zip.subarray(dataStart, dataStart + compressedSize);
    if (name === wanted) {
      if (method === 0) return data.toString('utf8');
      if (method === 8) return inflateRawSync(data).toString('utf8');
      throw new Error(`${name}: unsupported ZIP compression method ${method}`);
    }
    offset = dataStart + compressedSize;
  }
  throw new Error(`${wanted} not found in ${zipPath.pathname}`);
}

const XSD_SOURCE = readFromZip(url('../../tools/authority/saf-t.zip'), 'SAF-T.xsd');

// ── A small XML reader. The XSD is well-formed, entity-free and pinned. ──────────────────────────

interface XmlNode {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: XmlNode[];
  text: string;
}

function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  const tag =
    /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = tag.exec(source)) !== null) {
    const between = source.slice(cursor, match.index).trim();
    if (between !== '') at(stack, stack.length - 1).text += between;
    cursor = tag.lastIndex;
    const tagName = match[2];
    if (tagName === undefined) continue; // processing instruction or comment
    if (match[1] === '/') {
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (match[3] ?? '').matchAll(/([\w.:-]+)\s*=\s*"([^"]*)"/g)) {
      attrs[at(a, 1)] = at(a, 2);
    }
    const node: XmlNode = { name: tagName, attrs, children: [], text: '' };
    at(stack, stack.length - 1).children.push(node);
    if (match[4] !== '/') stack.push(node);
  }
  return root;
}

const XSD = parseXml(XSD_SOURCE);

function findFirst(node: XmlNode, predicate: (n: XmlNode) => boolean): XmlNode | undefined {
  if (predicate(node)) return node;
  for (const child of node.children) {
    const hit = findFirst(child, predicate);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

const findElement = (name: string): XmlNode => {
  const hit = findFirst(XSD, (n) => n.name === 'xsd:element' && n.attrs.name === name);
  if (hit === undefined) throw new Error(`XSD has no element named ${name}`);
  return hit;
};

interface XsdChild {
  readonly name: string;
  /** The declared type, or `<structure>` for an inline `complexType`. */
  readonly type: string;
  readonly repetition: string;
  readonly mandatory: boolean;
}

/** The direct children of an element's `complexType/sequence`, in schema order. */
function childrenOf(elementName: string): XsdChild[] {
  const element = findElement(elementName);
  const complexType = element.children.find((c) => c.name === 'xsd:complexType');
  const sequence = complexType?.children.find((c) => c.name === 'xsd:sequence');
  if (sequence === undefined) throw new Error(`${elementName} has no complexType/sequence`);
  return sequence.children
    .filter((c) => c.name === 'xsd:element')
    .map((c) => {
      const min = c.attrs.minOccurs ?? '1';
      const max = c.attrs.maxOccurs ?? '1';
      return {
        name: c.attrs.name ?? '',
        type: c.attrs.type ?? '<structure>',
        repetition: `${min}..${max === 'unbounded' ? 'U' : max}`,
        mandatory: min !== '0',
      };
    });
}

// ── The migration, parsed for column existence and nullability ───────────────────────────────────

function stripSqlComments(sql: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < sql.length; i += 1) {
    const c = sql.charAt(i);
    if (inString) {
      out += c;
      if (c === "'") inString = false;
      continue;
    }
    if (c === "'") {
      inString = true;
      out += c;
      continue;
    }
    if (c === '-' && sql.charAt(i + 1) === '-') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end - 1;
      continue;
    }
    out += c;
  }
  return out;
}

function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  let inString = false;
  for (const c of body) {
    if (inString) {
      current += c;
      if (c === "'") inString = false;
      continue;
    }
    if (c === "'") inString = true;
    else if (c === '(') depth += 1;
    else if (c === ')') depth -= 1;
    else if (c === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += c;
  }
  if (current.trim() !== '') parts.push(current);
  return parts;
}

const CONSTRAINT_KEYWORDS = new Set(['unique', 'check', 'primary', 'foreign', 'constraint']);

interface Column {
  readonly notNull: boolean;
  /**
   * The column's whole definition, `CHECK` clauses included. Independent review found that the
   * parser previously kept only `notNull`, which is why F-3 and F-8 — findings *about* `CHECK`
   * clauses — could not be pinned by anything and could be deleted with the suite green. The
   * probes in §5.1 read this.
   */
  readonly definition: string;
}

function parseMigration(sql: string): Map<string, Map<string, Column>> {
  const clean = stripSqlComments(sql);
  const tables = new Map<string, Map<string, Column>>();
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(clean)) !== null) {
    let depth = 1;
    let i = re.lastIndex;
    for (; i < clean.length && depth > 0; i += 1) {
      if (clean.charAt(i) === '(') depth += 1;
      else if (clean.charAt(i) === ')') depth -= 1;
    }
    const columns = new Map<string, Column>();
    for (const part of splitTopLevel(clean.slice(re.lastIndex, i - 1))) {
      const trimmed = part.trim().replace(/\s+/g, ' ');
      const first = trimmed.split(' ')[0]?.toLowerCase() ?? '';
      if (first === '' || CONSTRAINT_KEYWORDS.has(first)) continue;
      if (!/^[a-z_][a-z0-9_]*$/.test(first)) continue;
      columns.set(first, {
        notNull: /\bNOT\s+NULL\b/i.test(trimmed) || /\bPRIMARY\s+KEY\b/i.test(trimmed),
        definition: trimmed,
      });
    }
    tables.set(at(match, 1), columns);
  }
  return tables;
}

const SCHEMA = parseMigration(MIGRATION);

const column = (table: string, name: string): Column | undefined => SCHEMA.get(table)?.get(name);

// ── The document, parsed ─────────────────────────────────────────────────────────────────────────

function tableAfter(markdown: string, marker: string): string[][] {
  const start = markdown.indexOf(`<!-- ${marker} -->`);
  if (start === -1) throw new Error(`marker <!-- ${marker} --> not found`);
  const lines = markdown.slice(start).split('\n').slice(1);
  const rows: string[][] = [];
  let started = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '' && !started) continue;
    if (!trimmed.startsWith('|')) {
      // The table must follow its marker immediately. Without this, a marker lookup that silently
      // returned the wrong offset would parse some *other* table and quietly assert nothing.
      if (!started) throw new Error(`<!-- ${marker} --> is not immediately followed by a table`);
      break;
    }
    started = true;
    const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // separator
    rows.push(cells);
  }
  if (rows.length < 2) throw new Error(`no table after <!-- ${marker} -->`);
  return rows.slice(1); // drop the header row
}

const IDENTIFIER = /`([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)?)`/g;
const bare = (cell: string): string => cell.replace(/`/g, '').replace(/\*\*/g, '').trim();

interface DocRow {
  readonly element: string;
  readonly type: string;
  readonly req: string;
  readonly repetition: string;
  readonly carriedBy: string;
}

function docTable(marker: string): DocRow[] {
  const rows = tableAfter(DOC, `saft-table: ${marker}`);
  for (const cells of rows) {
    if (cells.length !== 6) {
      throw new Error(`saft-table: ${marker} has a row with ${cells.length} cells, expected 6`);
    }
  }
  return rows.map((cells) => ({
    element: bare(at(cells, 1)),
    type: bare(at(cells, 2)),
    req: bare(at(cells, 3)),
    repetition: bare(at(cells, 4)),
    carriedBy: at(cells, 5),
  }));
}

/** §5's findings table: `| ID | Sev. | Finding | Evidence | Blocks | Route |`. */
const FINDINGS = tableAfter(DOC, 'saft-findings').map((cells) => ({
  id: bare(at(cells, 0)),
  severity: bare(at(cells, 1)),
  finding: at(cells, 2),
  evidence: at(cells, 3),
  blocks: at(cells, 4),
  route: at(cells, 5),
}));
const FINDING_IDS = new Set(FINDINGS.map((f) => f.id));

/** §5.1 — one probe per finding that is an assertion about the migration rather than a mapping. */
const SCHEMA_DEFECT_REGISTER = tableAfter(DOC, 'saft-schema-defects').map((cells) => ({
  finding: bare(at(cells, 0)),
  probeKey: bare(at(cells, 2)),
}));

/** §5.2 — mandatory elements that rest on a nullable column, each with its finding. */
const NULLABLE_MANDATORY_REGISTER = tableAfter(DOC, 'saft-nullable-mandatory').map((cells) => ({
  element: at(bare(at(cells, 0)).split(' on '), 0).trim(),
  finding: bare(at(cells, 2)),
}));

const isGap = (carriedBy: string): boolean => bare(carriedBy).startsWith('GAP');

const findingsIn = (text: string): string[] => [...text.matchAll(/\bF-\d+\b/g)].map((m) => at(m, 0));

/** Roadmap item numbers a routing arrow may legitimately name. */
const ROADMAP_ITEMS = new Set(
  [...ROADMAP.matchAll(/^\|\s*\*{0,2}(\d+)[a-z]?\*{0,2}\s*\|/gm)].map((m) => at(m, 1)),
);

const routedItemsIn = (text: string): string[] =>
  [...text.matchAll(/\bitem\s+\*{0,2}(\d+)/gi)].map((m) => at(m, 1));

/**
 * The parents covered. `cashtransaction` is the only one whose conditional `(M)` children count
 * toward the mandatory floor — that is AC-14's "all 16 mandatory `cashtransaction` elements", and
 * `ctLine` and `payment` are the two elements it turns on.
 */
const PARENTS = [
  'cashtransaction',
  'ctLine',
  'payment',
  'company',
  'location',
  'cashregister',
  'event',
] as const;

const requiredIn = (parent: string, row: DocRow): boolean =>
  row.req === 'M' || (parent === 'cashtransaction' && row.req === '(M)');

/**
 * §5.1's probes. Each returns **true while the defect is still present** in the migration.
 *
 * These exist because independent review deleted each finding row in turn and found F-1, F-3, F-6
 * and F-8 could all go with the suite green: three of them are claims about `CHECK` clauses and
 * column types that nothing read. A probe makes the finding's *subject* checkable, so the row can
 * only be removed once the defect is actually gone.
 */
const PROBES: Readonly<Record<string, () => boolean>> = {
  'f1-no-transtype-companion': () => column('journal_transaction', 'saft_predefined_basic_id') === undefined,
  'f2-training-id-not-boolean': () => {
    const c = column('journal_transaction', 'training_id');
    return c === undefined || !c.notNull || !/\bboolean\b/i.test(c.definition);
  },
  'f3-event-code-excludes-13999': () => {
    const c = column('journal_event', 'saft_predefined_basic_id');
    return c !== undefined && /13028/.test(c.definition) && !/13999/.test(c.definition);
  },
  'f6-employee-missing-children': () => {
    const employee = SCHEMA.get('employee');
    return (
      employee !== undefined &&
      ['date_of_entry', 'time_of_entry', 'first_name', 'sur_name'].every((n) => !employee.has(n))
    );
  },
  'f8-trans-type-unbounded': () => {
    const c = column('journal_transaction', 'trans_type');
    return c !== undefined && !/char_length/i.test(c.definition);
  },
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('the source this proof is built from', () => {
  it('is the XSD from saf-t.zip, and it really is v1.0.4', () => {
    // `xsd-schema-definition-v103.zip` holds v1.0.3, which differs semantically (`Decimal8` keeps
    // `minInclusive="0"`, and `Decimal8` types `vatPerc`). Swapping the archive must fail here, not
    // silently change the answer.
    const number = findFirst(XSD, (n) => n.name === 'doc:Number');
    expect(number?.text).toBe('1.0.4');
    expect(AUTHORITY_PINS.xsd).toBe('v1.0.4');
  });

  it('records all four pins, and the read dates', () => {
    for (const pin of Object.values(AUTHORITY_PINS)) expect(DOC).toContain(pin);
    expect(DOC).toMatch(/2026-09-05/);
  });

  it('parses the migration rather than trusting a hard-coded column list', () => {
    expect(column('journal_transaction', 'signature')?.notNull).toBe(true);
    expect(column('journal_transaction', 'training_id')?.notNull).toBe(false);
    // The parser must keep CHECK clauses, or §5.1's probes silently pass on empty definitions.
    expect(column('journal_transaction', 'nr')?.definition).toMatch(/char_length/i);
  });
});

describe.each(PARENTS)('%s — the document matches the XSD', (parent) => {
  const xsdChildren = childrenOf(parent);
  const rows = docTable(parent);

  it('lists every child, in schema order, and no others', () => {
    expect(rows.map((r) => r.element)).toEqual(xsdChildren.map((c) => c.name));
  });

  it('states the XSD type of every child', () => {
    expect(rows.map((r) => `${r.element}:${r.type}`)).toEqual(
      xsdChildren.map((c) => `${c.name}:${c.type}`),
    );
  });

  it('states the XSD repetition of every child', () => {
    // This is the assertion that makes the §6.2 PDF column-interleaving trap unrepeatable:
    // `ctLine/vat` is 0..1 and `ctLine/savings` is 0..U, whatever the PDF appears to say.
    expect(rows.map((r) => `${r.element}:${r.repetition}`)).toEqual(
      xsdChildren.map((c) => `${c.name}:${c.repetition}`),
    );
  });

  it('uses a Req flag from the technical description, and agrees with the XSD on plain M', () => {
    for (const row of rows) {
      expect(['M', '(M)', 'O'], `${parent}/${row.element} has Req "${row.req}"`).toContain(row.req);
    }
    // Cross-check between two independent sources: `Req` is hand-read from the v1.5.3 PDF, while
    // `mandatory` is machine-read from the XSD. They must agree on the unconditional cases.
    const byPdf = rows.filter((r) => r.req === 'M').map((r) => r.element);
    const byXsd = xsdChildren.filter((c) => c.mandatory).map((c) => c.name);
    expect(byPdf).toEqual(byXsd);
  });
});

describe('AC-14 — every mandatory element is carried', () => {
  it('the 16 mandatory cashtransaction elements are exactly what E-09 states', () => {
    const rows = docTable('cashtransaction');
    const derived = rows.filter((r) => requiredIn('cashtransaction', r)).map((r) => r.element);

    // Third source: FIELD-CONTRACT.md E-09's own "Mandatory:" sentence, which U-6 does not own.
    const e09 = /\*\*Mandatory:\*\*([^|]*)/.exec(FIELD_CONTRACT);
    expect(e09, 'FIELD-CONTRACT.md E-09 no longer states a Mandatory list').not.toBeNull();
    const upstream = [...at(e09 as RegExpExecArray, 1).matchAll(/`([A-Za-z]+)`/g)].map((m) =>
      at(m, 1),
    );

    expect(upstream.length).toBe(16);
    expect([...derived].sort()).toEqual([...upstream].sort());
  });

  it.each(PARENTS)('%s: no mandatory element is an undeclared gap', (parent) => {
    const undeclared: string[] = [];
    for (const row of docTable(parent)) {
      if (!requiredIn(parent, row) || !isGap(row.carriedBy)) continue;
      // The only escape: the gap names a finding that actually exists in §5.
      const named = [...bare(row.carriedBy).matchAll(/\bF-\d+\b/g)].map((m) => m[0]);
      const declared = named.filter((id) => FINDING_IDS.has(id));
      if (declared.length === 0) {
        undeclared.push(`${parent}/${row.element} is mandatory, is a GAP, and names no finding`);
      }
    }
    expect(undeclared).toEqual([]);
  });

  it.each(PARENTS)('%s: every carried element resolves to a real table or column', (parent) => {
    const unresolved: string[] = [];
    for (const row of docTable(parent)) {
      if (isGap(row.carriedBy)) continue;
      const identifiers = [...row.carriedBy.matchAll(IDENTIFIER)].map((m) => at(m, 1));
      if (identifiers.length === 0) {
        unresolved.push(`${parent}/${row.element}: "Carried by" names nothing`);
        continue;
      }
      for (const identifier of identifiers) {
        if (identifier.includes('.')) {
          const [table = '', column = ''] = identifier.split('.');
          if (!SCHEMA.has(table)) unresolved.push(`${parent}/${row.element}: no table ${table}`);
          else if (!SCHEMA.get(table)?.has(column)) {
            unresolved.push(`${parent}/${row.element}: no column ${identifier}`);
          }
        } else if (!SCHEMA.has(identifier)) {
          unresolved.push(`${parent}/${row.element}: no table ${identifier}`);
        }
      }
    }
    expect(unresolved).toEqual([]);
  });

  it('a mandatory element never rests on a nullable column unless §5.1 declares it', () => {
    // A `NULL` cannot render a `1..1` element. Every exception must be in the register AND carry a
    // finding — this is what caught F-2 (trainingID), F-7 (event/empID) and F-9 (event/eventType).
    const registered = new Set(NULLABLE_MANDATORY_REGISTER.map((e) => e.element));
    const offenders: string[] = [];
    for (const parent of PARENTS) {
      for (const row of docTable(parent)) {
        if (!requiredIn(parent, row) || isGap(row.carriedBy)) continue;
        const nullable = [...row.carriedBy.matchAll(IDENTIFIER)]
          .map((m) => at(m, 1))
          .filter((i) => i.includes('.'))
          .filter((i) => {
            const [table = '', name = ''] = i.split('.');
            return column(table, name)?.notNull === false;
          });
        if (nullable.length > 0 && !registered.has(row.element)) {
          offenders.push(`${parent}/${row.element} rests on nullable ${nullable.join(', ')}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('every entry in the nullable-mandatory register carries a real finding', () => {
    expect(NULLABLE_MANDATORY_REGISTER.length).toBeGreaterThan(0);
    for (const entry of NULLABLE_MANDATORY_REGISTER) {
      expect(FINDING_IDS, `${entry.element} cites ${entry.finding}`).toContain(entry.finding);
    }
  });
});

describe('D2 — this is a sufficiency proof, and no XML writer ships', () => {
  it('nothing under src/ emits SAF-T XML', () => {
    // E-10 is its own later item. The single easiest way to blow this unit's scope is to start
    // emitting XML "just to prove the mapping", so the absence is asserted rather than intended.
    const offenders: string[] = [];
    const walk = (dir: URL): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, dir);
        if (entry.isDirectory()) walk(child);
        else if (entry.name.endsWith('.ts')) {
          const body = readFileSync(child, 'utf8');
          if (/<\?xml|<auditfile|<cashtransaction|createElement\(|XMLSerializer/.test(body)) {
            offenders.push(entry.name);
          }
        }
      }
    };
    walk(url('../../src/'));
    expect(offenders, 'D2 is a sufficiency proof, not the writer').toEqual([]);
  });

  it('every finding names a severity, what it blocks, and where it is routed', () => {
    for (const f of FINDINGS) {
      expect(f.id).toMatch(/^F-\d+$/);
      expect(['HIGH', 'MEDIUM', 'LOW'], `${f.id} has severity "${f.severity}"`).toContain(f.severity);
      expect(f.evidence, `${f.id} cites no evidence`).toMatch(/XSD|tech\. desc\.|Code list|\.sql/);
      expect(f.route, `${f.id} is not routed`).toMatch(/U-S1|item\s+\*{0,2}\d+|U-\d/);
    }
  });

  it('F-8 is HIGH, and leads migration 0002', () => {
    // Raised from MEDIUM at review (D-65): `transType` is field 4 of the 11 signed fields, the form
    // is `;`-joined, and an empty value is indistinguishable from a shifted one. Unfixable after
    // signing — the row cannot be re-signed, cannot be UPDATEd, cannot be exported.
    const f8 = FINDINGS.find((f) => f.id === 'F-8');
    expect(f8, 'F-8 has left the findings table').toBeDefined();
    expect((f8 as (typeof FINDINGS)[number]).severity).toBe('HIGH');
    expect((f8 as (typeof FINDINGS)[number]).route).toMatch(/leads migration `0002`/);
  });

  it('states plainly that the export is not valid today', () => {
    expect(DOC).toMatch(/No claim that the export is valid/);
  });

  it('states plainly what a green suite does NOT prove about the mapping', () => {
    // The one mutant that survived the round after review: the caveat is prose, so deleting it
    // left the suite green while the document silently started claiming more than it verifies.
    // `Carried by` is resolved structurally — the table and column exist, and a mandatory element
    // does not rest on a nullable one. Nothing checks the column is the *right* one.
    expect(DOC, 'the limits of what the test proves must stay stated').toMatch(
      /verified structurally, not semantically/,
    );
    expect(DOC).toMatch(/human assertion/);
  });
});

/**
 * The claim §5 makes about itself. Independent review deleted each finding row in turn and found
 * **F-1, F-3, F-6 and F-8 could all go with the suite green** — in a unit whose whole purpose is
 * that nothing is silently unmapped, that was the one claim that had to be true. These four tests
 * are what makes it true, and each of them was verified by mutation.
 */
describe('no finding can quietly disappear', () => {
  /** Every place the test actually reads that may cite an `F-n`. */
  const anchors = (): Map<string, string[]> => {
    const found = new Map<string, string[]>();
    const note = (id: string, where: string): void => {
      found.set(id, [...(found.get(id) ?? []), where]);
    };
    for (const parent of PARENTS) {
      for (const row of docTable(parent)) {
        for (const id of findingsIn(row.carriedBy)) note(id, `${parent}/${row.element}`);
      }
    }
    for (const e of NULLABLE_MANDATORY_REGISTER) note(e.finding, `§5.2 (${e.element})`);
    for (const e of SCHEMA_DEFECT_REGISTER) note(e.finding, `§5.1 (${e.probeKey})`);
    return found;
  };

  it('every finding in §5 is cited from somewhere the test reads', () => {
    const cited = anchors();
    const orphans = FINDINGS.filter((f) => !cited.has(f.id)).map(
      (f) => `${f.id} is in §5 but nothing the test reads cites it — add a §5.1 probe or a GAP cell`,
    );
    expect(orphans).toEqual([]);
  });

  it('nothing cites a finding that §5 does not have', () => {
    const dangling = [...anchors().entries()]
      .filter(([id]) => !FINDING_IDS.has(id))
      .map(([id, where]) => `${id} is cited by ${where.join(', ')} but is not in §5`);
    expect(dangling).toEqual([]);
  });

  it('every §5.1 probe key is implemented, and every probe still finds its defect', () => {
    expect(SCHEMA_DEFECT_REGISTER.length).toBeGreaterThan(0);
    for (const entry of SCHEMA_DEFECT_REGISTER) {
      const probe = PROBES[entry.probeKey];
      expect(probe, `§5.1 names probe "${entry.probeKey}", which the test does not implement`).toBeDefined();
      expect(
        (probe as () => boolean)(),
        `${entry.finding} appears FIXED in 0001_event_core.sql — remove it from §5 and from §5.1`,
      ).toBe(true);
    }
  });

  it('every implemented probe is claimed by §5.1, so none is dead code', () => {
    const claimed = new Set(SCHEMA_DEFECT_REGISTER.map((e) => e.probeKey));
    expect(Object.keys(PROBES).filter((k) => !claimed.has(k))).toEqual([]);
  });
});

describe('a route points at a roadmap item that exists', () => {
  it('ROADMAP.md parses into real item numbers', () => {
    // Guard: if this ever comes back empty the membership checks below assert nothing.
    expect(ROADMAP_ITEMS.size).toBeGreaterThan(10);
    expect([...ROADMAP_ITEMS]).toContain('16'); // the SAF-T writer, added because this document found it missing
  });

  it('every item a mapping or a finding routes to is on the roadmap', () => {
    const unknown: string[] = [];
    for (const parent of PARENTS) {
      for (const row of docTable(parent)) {
        for (const n of routedItemsIn(row.carriedBy)) {
          if (!ROADMAP_ITEMS.has(n)) unknown.push(`${parent}/${row.element} routes to item ${n}`);
        }
      }
    }
    for (const f of FINDINGS) {
      for (const n of routedItemsIn(`${f.blocks} ${f.route}`)) {
        if (!ROADMAP_ITEMS.has(n)) unknown.push(`${f.id} routes to item ${n}`);
      }
    }
    expect(unknown, 'a deferral that routes nowhere is how E-10 stayed invisible').toEqual([]);
  });
});

/**
 * R1, mechanically: **every unmapped element gets a pending test naming it.**
 *
 * These are `todo`, not failures, because each one is an *optional* SAF-T element we have chosen not
 * to carry — none can invalidate an export. Mandatory gaps do not appear here; they are hard
 * failures above unless §5 declares them. Read the todo list as the honest inventory of what item 2b
 * did not build.
 */
for (const parent of PARENTS) {
  const gaps = docTable(parent).filter((row) => isGap(row.carriedBy));
  if (gaps.length === 0) continue;
  describe(`${parent} — not carried (${gaps.length} of ${docTable(parent).length})`, () => {
    for (const row of gaps) {
      const route = bare(row.carriedBy).replace(/^GAP\s*—\s*/, '');
      it.todo(`${parent}/${row.element} [${row.req}] — ${route}`);
    }
  });
}
