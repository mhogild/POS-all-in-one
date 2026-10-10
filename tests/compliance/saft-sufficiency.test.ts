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
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
/**
 * EVERY migration, in order — not just `0001`.
 *
 * ⚠️ This used to read `0001_event_core.sql` alone, which was correct while it was the only
 * migration and became a **silent lie** the moment U-S1's `0002` landed: four of §5's findings were
 * fixed there, and a model built from `0001` would have gone on reporting the defects as present
 * while `§5.1`'s probes obligingly confirmed them. The register exists so a fixed defect cannot be
 * left claimed; reading one file would have defeated it.
 */
const MIGRATION_FILES = readdirSync(url('../../db/migrations/'))
  .filter((name) => name.endsWith('.sql'))
  .sort();
const MIGRATION = MIGRATION_FILES.map((name) => readText(`../../db/migrations/${name}`)).join('\n');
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
  applyAlters(clean, tables);
  return tables;
}

/**
 * Splits SQL on `;` — but NOT on a `;` inside a string literal.
 *
 * ⚠️ This is not fussiness. `0002` §7's `CHECK` holds a literal `;` inside a string literal — it is
 * there precisely because a `;` in a canonical field re-partitions the signed message — and a naive
 * `sql.split(';')` cut that statement in half and made the model reject it as unparseable. Caught
 * by this file failing loudly, which is the behaviour `applyAlters` was written to have.
 *
 * `E'…'` treats a backslash as an escape; a plain `'…'` does not, and doubles `''` to embed a
 * quote. Both are handled by consuming the escape and by letting the doubled quote re-open the
 * literal on the next character.
 */
function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let current = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < sql.length; i += 1) {
    const c = sql.charAt(i);
    if (inString) {
      current += c;
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === "'") inString = false;
      continue;
    }
    if (c === "'") {
      inString = true;
      current += c;
      continue;
    }
    if (c === ';') {
      out.push(current);
      current = '';
      continue;
    }
    current += c;
  }
  if (current.trim() !== '') out.push(current);
  return out;
}

/**
 * Applies the `ALTER TABLE` statements the later migrations carry, on top of the `CREATE TABLE`s.
 *
 * ⚠️ IT THROWS ON ANY `ALTER TABLE` FORM IT DOES NOT MODEL. That is the whole safety property: a
 * future migration written in a shape this does not understand fails the suite loudly instead of
 * being silently ignored, which would put the model back to describing a schema that no longer
 * exists — the exact failure this function was added to fix.
 *
 * ⚠️ STATED LIMIT: `DROP CONSTRAINT` is recognised and then IGNORED. This model has no constraint
 * names for the inline `CHECK`s `0001` writes, so a dropped-and-replaced constraint leaves both
 * texts in the column's `definition`. Nothing in this file depends on that today — §5.1 has no
 * probe left (the last, `f6`, was about column EXISTENCE), and the nullable-mandatory register is
 * about NULLability, which is modelled exactly. The place `CHECK` semantics are actually proved
 * is `tests/db/migration-0002.test.ts`, which inserts real rows and lets the database answer.
 *
 * Trigger enable/disable does not change the column model.
 */
function applyAlters(clean: string, tables: Map<string, Map<string, Column>>): void {
  const statements = splitStatements(clean)
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter((s) => /^ALTER\s+TABLE\b/i.test(s));

  for (const statement of statements) {
    const head = /^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?([a-z_][a-z0-9_]*)\s+(.*)$/i.exec(statement);
    if (head === null) throw new Error(`unmodelled ALTER TABLE: ${statement}`);
    const table = at(head, 1);
    const rest = at(head, 2);
    const columns = tables.get(table);
    if (columns === undefined) throw new Error(`ALTER TABLE names an unknown table: ${table}`);

    let m: RegExpExecArray | null;

    if ((m = /^ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)\s+(.+)$/i.exec(rest))) {
      const name = at(m, 1);
      const tail = at(m, 2);
      columns.set(name, {
        notNull: /\bNOT\s+NULL\b/i.test(tail),
        definition: `${name} ${tail}`,
      });
      continue;
    }

    if ((m = /^ALTER\s+COLUMN\s+([a-z_][a-z0-9_]*)\s+SET\s+NOT\s+NULL$/i.exec(rest))) {
      const name = at(m, 1);
      const existing = columns.get(name);
      if (existing === undefined) throw new Error(`SET NOT NULL on unknown column ${table}.${name}`);
      columns.set(name, { notNull: true, definition: `${existing.definition} NOT NULL` });
      continue;
    }

    if ((m = /^ALTER\s+COLUMN\s+([a-z_][a-z0-9_]*)\s+TYPE\s+([a-z][a-z0-9_ ]*?)(?:\s+USING\s+.*)?$/i.exec(rest))) {
      const name = at(m, 1);
      const type = at(m, 2).trim();
      const existing = columns.get(name);
      if (existing === undefined) throw new Error(`ALTER TYPE on unknown column ${table}.${name}`);
      // Replace the declared type, keeping everything the definition said after it.
      columns.set(name, {
        notNull: existing.notNull,
        definition: existing.definition.replace(/^([a-z_][a-z0-9_]*)\s+\S+/i, `$1 ${type}`),
      });
      continue;
    }

    if ((m = /^ADD\s+CONSTRAINT\s+[a-z_][a-z0-9_]*\s+CHECK\s*\((.*)\)$/i.exec(rest))) {
      const expression = at(m, 1);
      // Attach the check to the column it names, when it names exactly one. A multi-column check
      // (the `receipt_digest`/`receipt_renderer_version` pairing, say) is table-level here.
      const named = [...columns.keys()].filter((c) =>
        new RegExp(`\\b${c}\\b`).test(expression),
      );
      const only = named.length === 1 ? named[0] : undefined;
      if (only !== undefined) {
        const existing = columns.get(only);
        if (existing !== undefined) {
          columns.set(only, {
            notNull: existing.notNull,
            definition: `${existing.definition} CHECK (${expression})`,
          });
        }
      }
      continue;
    }

    if (/^ADD\s+CONSTRAINT\s+[a-z_][a-z0-9_]*\s+UNIQUE\s*\(.*\)$/i.test(rest)) continue;
    if (/^DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?[a-z_][a-z0-9_]*$/i.test(rest)) continue;
    if (/^(?:ENABLE(?:\s+ALWAYS|\s+REPLICA)?|DISABLE)\s+TRIGGER\s+[a-z_][a-z0-9_]*$/i.test(rest)) continue;

    throw new Error(`unmodelled ALTER TABLE clause on ${table}: ${rest}`);
  }
}

const SCHEMA = parseMigration(MIGRATION);

const column = (table: string, name: string): Column | undefined => SCHEMA.get(table)?.get(name);

// ── The document, parsed ─────────────────────────────────────────────────────────────────────────

function tableAfter(markdown: string, marker: string, options: { allowEmpty?: boolean } = {}): string[][] {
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
  // A header row is always required. Only a register that may legitimately be empty (§5.1, emptied
  // by item 5 S-U1a) opts into a header with no body rows.
  if (rows.length < (options.allowEmpty === true ? 1 : 2)) throw new Error(`no table after <!-- ${marker} -->`);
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
const SCHEMA_DEFECT_REGISTER = tableAfter(DOC, 'saft-schema-defects', { allowEmpty: true }).map((cells) => ({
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
  // ⚠️ `f1-no-transtype-companion`, `f2-training-id-not-boolean`, `f3-event-code-excludes-13999`
  // and `f8-trans-type-unbounded` were REMOVED with their §5 and §5.1 rows when migration `0002`
  // closed those four defects. They are not commented out: a probe with no §5.1 row fails
  // "every implemented probe is claimed by §5.1", which is the check that keeps this map honest in
  // the other direction. The four fixes are proved by real insert in
  // `tests/db/migration-0002.test.ts` and recorded in §5.4.
  // `f6-employee-missing-children` was REMOVED with its §5.1 row by item 5's employee master-data
  // migration (S-U1a), which added `employee.first_name`/`sur_name` (entry date/time render
  // `created_at`, D-450). F-6 stays open in §5 as an EXPORT gap, anchored by §6.1 row 11. The map is
  // empty until the next finding that is an assertion about the migrations themselves.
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
    expect(column('journal_transaction', 'corrects_transaction_id')?.notNull).toBe(false);
    // The parser must keep CHECK clauses, or §5.1's probes silently pass on empty definitions.
    expect(column('journal_transaction', 'nr')?.definition).toMatch(/char_length/i);
  });

  /**
   * ⚠️ ADDED AFTER A SURVIVING MUTANT (D-51). `applyAlters` claims in its own docstring that it
   * throws on any `ALTER TABLE` form it does not model — *"that is the whole safety property"* —
   * and replacing that `throw` with a `continue` left the suite green. A docstring asserting a
   * behaviour nothing runs is the failure D-81 named; this is the check that makes it true.
   */
  it('applyAlters REFUSES an ALTER TABLE form it does not model, rather than ignoring it', () => {
    const base = 'CREATE TABLE t (a text NOT NULL);\n';

    // A form with no model. Silently ignoring it would leave the schema model describing a table
    // that no longer exists — which is how a fixed defect goes on reporting as present.
    expect(() => parseMigration(`${base}ALTER TABLE t DROP COLUMN a;`)).toThrow(/unmodelled/);
    expect(() => parseMigration(`${base}ALTER TABLE t RENAME TO u;`)).toThrow(/unmodelled/);

    // A table or column the CREATE statements never mentioned is a broken model, not a no-op.
    expect(() => parseMigration(`${base}ALTER TABLE nope ADD COLUMN b text;`)).toThrow(/unknown table/);
    expect(() => parseMigration(`${base}ALTER TABLE t ALTER COLUMN b SET NOT NULL;`)).toThrow(
      /unknown column/,
    );

    // The controls: every form the file DOES use parses. Without these the test above would pass
    // against a function that threw on everything, which models nothing at all.
    for (const clause of [
      'ADD COLUMN IF NOT EXISTS b text',
      'ALTER COLUMN a SET NOT NULL',
      'ALTER COLUMN a TYPE boolean USING (a::boolean)',
      "ADD CONSTRAINT t_a_chk CHECK (char_length(a) BETWEEN 1 AND 36)",
      'ADD CONSTRAINT t_a_key UNIQUE (a)',
      'DROP CONSTRAINT IF EXISTS t_a_chk',
    ]) {
      expect(() => parseMigration(`${base}ALTER TABLE t ${clause};`), clause).not.toThrow();
    }
  });

  it('models EVERY migration, not only 0001 — the ALTERs in 0002 are applied on top', () => {
    // ⚠️ Until U-S1 this file read `0001_event_core.sql` alone. Once `0002` landed, that model
    // would have gone on reporting four already-fixed defects as present, with §5.1's probes
    // confirming them — a register whose entire purpose is that a fixed defect cannot stay claimed.
    expect(MIGRATION_FILES).toContain('0002_saft_and_replay_corrections.sql');

    // A column ADDED by 0002.
    expect(column('journal_transaction', 'saft_predefined_basic_id')).toBeDefined();
    // A column whose TYPE and nullability 0002 changed. `text` -> `boolean NOT NULL`.
    expect(column('journal_transaction', 'training_id')?.notNull).toBe(true);
    expect(column('journal_transaction', 'training_id')?.definition).toMatch(/\bboolean\b/i);
    // A CHECK 0002 added to a column that had none.
    expect(column('journal_transaction', 'trans_type')?.definition).toMatch(/char_length/i);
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

/**
 * D2's fence, narrowed by item 16 (D-193): SAF-T XML may be emitted from `src/export/**` and from
 * nowhere else under `src/`. The exemption is one directory, compared by exact URL — not a name
 * pattern, so `src/export-x/` or `src/core/export/` are still walked.
 */
const SRC_DIR = url('../../src/');
const SAFT_EXPORT_DIR = url('../../src/export/');

function saftXmlEmitters(dir: URL, exempt: URL): string[] {
  const offenders: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, dir);
    if (entry.isDirectory()) {
      if (child.href !== exempt.href) offenders.push(...saftXmlEmitters(child, exempt));
    } else if (entry.name.endsWith('.ts')) {
      const body = readFileSync(child, 'utf8');
      if (/<\?xml|<auditfile|<cashtransaction|createElement\(|XMLSerializer/.test(body)) {
        offenders.push(child.href.slice(SRC_DIR.href.length));
      }
    }
  }
  return offenders;
}

describe('D2 — this is a sufficiency proof, and no XML writer ships outside src/export/', () => {
  it('nothing under src/ outside src/export/ emits SAF-T XML (D-193)', () => {
    // E-10 is item 16, and its writer lives in `src/export/`. Everywhere else the absence is still
    // asserted rather than intended: XML emission stays in one module.
    expect(saftXmlEmitters(SRC_DIR, SAFT_EXPORT_DIR), 'SAF-T XML belongs in src/export/ only').toEqual(
      [],
    );
  });

  it('the narrowed guard still catches a planted emitter under src/core/, and exempts only src/export/', () => {
    // Self-test (AC-16.8): plant the same string in three temp directories and walk the real tree.
    const probe = `__d2_guard_probe_${process.pid}_${Date.now()}`;
    const planted = [
      new URL(`core/${probe}/`, SRC_DIR), // must be caught
      new URL(`${probe}_export/`, SRC_DIR), // a look-alike sibling of src/export/ — must be caught
      new URL(`export/${probe}/`, SRC_DIR), // inside the exemption — must NOT be caught
    ];
    const offender = "export const x = '<?xml version=\"1.0\"?><auditfile/>';\n";
    try {
      for (const dir of planted) {
        mkdirSync(dir, { recursive: true });
        writeFileSync(new URL('planted.ts', dir), offender);
      }
      expect(saftXmlEmitters(SRC_DIR, SAFT_EXPORT_DIR).sort()).toEqual(
        [`${probe}_export/planted.ts`, `core/${probe}/planted.ts`].sort(),
      );
    } finally {
      for (const dir of planted) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('every finding names a severity, what it blocks, and where it is routed', () => {
    for (const f of FINDINGS) {
      expect(f.id).toMatch(/^F-\d+$/);
      expect(['HIGH', 'MEDIUM', 'LOW'], `${f.id} has severity "${f.severity}"`).toContain(f.severity);
      expect(f.evidence, `${f.id} cites no evidence`).toMatch(/XSD|tech\. desc\.|Code list|\.sql/);
      expect(f.route, `${f.id} is not routed`).toMatch(/U-S1|item\s+\*{0,2}\d+|U-\d/);
    }
  });

  /**
   * §5.4 — the four findings migration `0002` closed, F-5, closed by `0006` (item 16, S-U-A), and
   * F-9, closed by `0008` (item 16, S-U-6).
   *
   * ⚠️ THIS REPLACED "F-8 is HIGH, and leads migration 0002". That test was right while F-8 was
   * open and became wrong the moment U-S1 closed it. The claim worth keeping is not "F-8 is still
   * listed as HIGH" but "**each resolved finding really is resolved in the schema, and is still
   * explained somewhere**" — a resolved finding that vanishes without trace is how a column ends up
   * with nobody able to say why it exists, which is the failure this whole document was written
   * against.
   */
  it('every finding §5.4 claims is resolved has actually left §5 AND is gone from the schema', () => {
    const resolved = tableAfter(DOC, 'saft-resolved').map((cells) => bare(at(cells, 0)));
    expect(resolved).toEqual(['F-1', 'F-2', 'F-3', 'F-5', 'F-8', 'F-9']);

    for (const id of resolved) {
      // It cannot be in both places: §5 is the OPEN findings, §5.4 the closed ones.
      expect(FINDING_IDS, `${id} is claimed resolved but is still in §5`).not.toContain(id);
    }

    // …and the schema really does carry each fix. Read off the EFFECTIVE schema, so a `0002` that
    // was reverted or never ran turns this red rather than leaving §5.4 asserting a fiction.
    // (The constraints' BEHAVIOUR is proved by real insert in `tests/db/migration-0002.test.ts`;
    // this is the document-versus-schema tie, not a second-guess of the database.)
    expect(column('journal_transaction', 'saft_predefined_basic_id'), 'F-1').toBeDefined(); // F-1
    expect(column('journal_transaction', 'training_id')?.notNull, 'F-2').toBe(true); // F-2
    expect(column('journal_event', 'saft_predefined_basic_id')?.definition, 'F-3').toMatch(/13999/);
    expect(column('journal_transaction', 'trans_type')?.definition, 'F-8').toMatch(/char_length/i);
    // F-5, closed by `0006` §2 (item 16, S-U-A): location addresses have a table, with the XSD's five
    // mandatory children as NOT NULL columns and a location to hang off. Behaviour (CHECKs, the
    // composite tenant FK) is proved by real insert in `tests/export/master-data-schema.test.ts`.
    expect(SCHEMA.has('location_address'), 'F-5').toBe(true);
    for (const name of ['location_id', 'streetname', 'number', 'city', 'postal_code', 'country']) {
      expect(column('location_address', name)?.notNull, `F-5 location_address.${name}`).toBe(true);
    }
    // F-9, closed by `0008` §1 (item 16, S-U-6): `event/eventType` is M 1..1 and its column is now
    // NOT NULL. Behaviour (refusal, no backfill) is proved in `tests/db/migration-saft-event-type.test.ts`.
    expect(column('journal_event', 'saft_event_type')?.notNull, 'F-9').toBe(true);
  });

  it('§5.4 explains WHY each closed finding existed, so the columns stay traceable', () => {
    const rows = tableAfter(DOC, 'saft-resolved');
    for (const cells of rows) {
      expect(cells.length, `${bare(at(cells, 0))} row shape`).toBe(4);
      // "Was" and "Now" both non-trivial, and a migration section named.
      expect(at(cells, 1).length, `${bare(at(cells, 0))} has no "Was"`).toBeGreaterThan(60);
      expect(at(cells, 2).length, `${bare(at(cells, 0))} has no "Now"`).toBeGreaterThan(20);
      expect(at(cells, 3), `${bare(at(cells, 0))} names no migration section`).toMatch(/§\d/);
    }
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
    // §5.1 may be empty (it is, since item 5 S-U1a), but then so must the probe map: a register row and
    // its probe come and go together.
    expect(SCHEMA_DEFECT_REGISTER.length).toBe(Object.keys(PROBES).length);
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
 * These are `todo`, not failures. The loop below lists **every row whose carrier is `GAP`**, whatever
 * its `Req` — so it holds the optional elements we chose not to carry **and** the mandatory ones §5
 * declares as findings (a mandatory `GAP` is a hard failure above *unless* §5 declares it, and once
 * declared it is listed here too). What the loop cannot see is a mandatory element mapped to a
 * **nullable column** rather than to `GAP`: those live in §5.2's nullable-mandatory register and get
 * their own named todos after the loop. Read the whole todo list as the honest inventory of what
 * item 2b did not build.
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

/**
 * §5.2's nullable-mandatory register, named as pending work. These map to a real column, so the GAP
 * loop above never lists them — but the column is nullable, so an export cannot rely on it.
 */
describe('event — mandatory, but carried by a nullable column (§5.2)', () => {
  it.todo('event/empID [M] — F-7: journal_event.employee_id is nullable; an operator-less event (system.clock_adjusted) cannot export');
});
