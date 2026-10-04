/**
 * U-6's gate on SPEC **AC-12** and **AC-16**.
 *
 * PLAN.md §6 U-6 Verify: *"the field-contract test enumerates all 27 rows and fails on any
 * unaccounted one"* and *"`docs/ERD.md` exists — drawn from the frozen contract and checked against
 * §A."*
 *
 * ─── Why this test is not vacuous ────────────────────────────────────────────────────────────────
 *
 * A test that hard-codes 27 J-row IDs and asserts `length === 27` proves nothing: it restates its
 * own fixture. Two units in this item have already shipped a test that could not fail. So NOTHING
 * here is hard-coded that could instead be derived:
 *
 *   * the 27 obligations are parsed out of `.planning/danish-compliance-research/FIELD-CONTRACT.md`
 *     §A + §A.2 — the upstream source of truth, which U-6 does not own — and the map is asserted
 *     EQUAL to that set. A row added upstream and not answered here goes red; so does a row here
 *     that upstream does not have;
 *   * every `table.column` the map names is resolved against the schema ALL of `db/migrations/`
 *     builds, parsed at test time with each later `ALTER TABLE` applied. A renamed column goes red;
 *   * every `event.type` the map names is resolved against `EVENT_TYPES` in the frozen contract;
 *   * the ERD's table list is compared to the schema's, and each ERD attribute block's column names
 *     to that table's columns, in both directions.
 *
 * The only literals below are the four disposition kinds `PLAN.md` §6 U-6 fixes as this document's
 * contract, and `schema_migrations` — which `db/migrate.ts` bootstraps and the migration file
 * therefore does not contain.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EVENT_TYPES } from '../../src/contract/types';

// Line endings are normalised at the door. `core.autocrlf` gives this repo CRLF working copies
// on Windows and LF on the ubuntu CI runner, and a regex anchored on `\n` would then pass on one
// and fail on the other — the exact PGlite-versus-Postgres divergence class P-D2 exists to catch.
const read = (relative: string): string =>
  readFileSync(new URL(relative, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** `noUncheckedIndexedAccess` is on: index once, loudly, rather than sprinkling `!`. */
function at<T>(items: readonly T[], index: number): T {
  const value = items[index];
  if (value === undefined) throw new Error(`expected an element at index ${index}`);
  return value;
}

const FIELD_CONTRACT = read('../../.planning/danish-compliance-research/FIELD-CONTRACT.md');
const COMPLIANCE_MAP = read('../../docs/COMPLIANCE-MAP.md');
const SUFFICIENCY = read('../../docs/SAFT-SUFFICIENCY.md');
const ERD = read('../../docs/ERD.md');
/**
 * EVERY migration, in order — not just `0001`.
 *
 * ⚠️ This used to read `0001_event_core.sql` alone. That was correct while it was the only
 * migration, and stopped being correct when U-S1's `0002` landed: `docs/ERD.md` went on drawing
 * `training_id` as nullable `text` and saying `0002` "does not exist yet", and this file stayed
 * green, because the schema it compared the ERD against was also the pre-`0002` one.
 * `tests/compliance/saft-sufficiency.test.ts` made the same change for the same reason (D-69 keeps
 * the two parsers as copies).
 */
const MIGRATION_FILES = readdirSync(new URL('../../db/migrations/', import.meta.url))
  .filter((name) => name.endsWith('.sql'))
  .sort();
const MIGRATION = MIGRATION_FILES.map((name) => read(`../../db/migrations/${name}`)).join('\n');
const ROADMAP = read('../../ROADMAP.md');

// ── Migration parsing ────────────────────────────────────────────────────────────────────────────
//
// Hand-rolled, and deliberately so: PLAN.md P-D9 keeps the SQL plain and visible precisely so it can
// be read by eye and by machine. `--` comments are stripped outside single-quoted literals; the
// migration is heavily commented and several comments contain commas and parentheses.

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

/** Split a `CREATE TABLE` body on commas that are not inside parentheses. */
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

const CONSTRAINT_KEYWORDS = new Set([
  'unique',
  'check',
  'primary',
  'foreign',
  'constraint',
  'exclude',
]);

export interface ParsedColumn {
  readonly name: string;
  readonly notNull: boolean;
}

function parseMigration(sql: string): Map<string, Map<string, ParsedColumn>> {
  const clean = stripSqlComments(sql);
  const tables = new Map<string, Map<string, ParsedColumn>>();
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(clean)) !== null) {
    const name = at(match, 1);
    // Walk to the matching close paren so a CHECK(...) does not end the body early.
    let depth = 1;
    let i = re.lastIndex;
    for (; i < clean.length && depth > 0; i += 1) {
      if (clean.charAt(i) === '(') depth += 1;
      else if (clean.charAt(i) === ')') depth -= 1;
    }
    const body = clean.slice(re.lastIndex, i - 1);
    const columns = new Map<string, ParsedColumn>();
    for (const part of splitTopLevel(body)) {
      const trimmed = part.trim();
      if (trimmed === '') continue;
      const first = (trimmed.split(/\s+/)[0] ?? '').toLowerCase();
      if (CONSTRAINT_KEYWORDS.has(first)) continue;
      if (!/^[a-z_][a-z0-9_]*$/.test(first)) continue;
      columns.set(first, {
        name: first,
        notNull: /\bNOT\s+NULL\b/i.test(trimmed) || /\bPRIMARY\s+KEY\b/i.test(trimmed),
      });
    }
    tables.set(name, columns);
  }
  applyAlters(clean, tables);
  return tables;
}

/**
 * Splits SQL on `;`, but not on a `;` inside a string literal. `0002` §7's `CHECK` holds a literal
 * `;`, and a naive split cuts that statement in half. `E'…'` backslash escapes are consumed.
 * A copy of the function in `saft-sufficiency.test.ts` (D-69).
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
 * Applies the later migrations' `ALTER TABLE` statements to the column model: which columns
 * exist, and whether each is `NOT NULL`. That is all this file reads.
 *
 * ⚠️ IT THROWS ON ANY `ALTER TABLE` FORM IT DOES NOT MODEL. A migration written in a shape this
 * does not understand fails the suite loudly. Ignoring it would put the model back to describing a
 * schema that no longer exists, which is the failure this function was added to fix.
 * `CHECK`, `UNIQUE` and `DROP CONSTRAINT` are recognised and do not change the column model.
 * Trigger enable/disable does not change the column model.
 */
function applyAlters(clean: string, tables: Map<string, Map<string, ParsedColumn>>): void {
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
      columns.set(name, { name, notNull: /\bNOT\s+NULL\b/i.test(at(m, 2)) });
      continue;
    }
    if ((m = /^ALTER\s+COLUMN\s+([a-z_][a-z0-9_]*)\s+SET\s+NOT\s+NULL$/i.exec(rest))) {
      const name = at(m, 1);
      if (!columns.has(name)) throw new Error(`SET NOT NULL on unknown column ${table}.${name}`);
      columns.set(name, { name, notNull: true });
      continue;
    }
    if ((m = /^ALTER\s+COLUMN\s+([a-z_][a-z0-9_]*)\s+TYPE\s+[a-z][a-z0-9_ ]*?(?:\s+USING\s+.*)?$/i.exec(rest))) {
      if (!columns.has(at(m, 1))) throw new Error(`ALTER TYPE on unknown column ${table}.${at(m, 1)}`);
      continue;
    }
    if (/^ADD\s+CONSTRAINT\s+[a-z_][a-z0-9_]*\s+(?:CHECK|UNIQUE)\s*\(.*\)$/i.test(rest)) continue;
    if (/^DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?[a-z_][a-z0-9_]*$/i.test(rest)) continue;
    if (/^(?:ENABLE(?:\s+ALWAYS|\s+REPLICA)?|DISABLE)\s+TRIGGER\s+[a-z_][a-z0-9_]*$/i.test(rest)) continue;

    throw new Error(`unmodelled ALTER TABLE clause on ${table}: ${rest}`);
  }
}

const SCHEMA = parseMigration(MIGRATION);

/** Bootstrapped by `db/migrate.ts` so the runner can record the first migration; not in the file. */
const RUNNER_TABLE = 'schema_migrations';

// ── Markdown parsing ─────────────────────────────────────────────────────────────────────────────

/** The rows of the first markdown table appearing after `<!-- marker -->`, header excluded. */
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

/** Backticked lowercase snake identifiers, optionally `table.column`. Anything else is prose. */
const IDENTIFIER = /`([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)?)`/g;

function identifiersIn(cell: string): string[] {
  return [...cell.matchAll(IDENTIFIER)].map((m) => at(m, 1));
}

// ── The obligations, parsed from upstream ────────────────────────────────────────────────────────
//
// `FIELD-CONTRACT.md` §A and §A.2 open every obligation row with `| **J-nn**`. Prose references to
// J-rows elsewhere in that file are not at the start of a table row, so the anchor is what keeps
// this parse honest.

const OBLIGATION_ROW = /^\|\s*\*\*(J-\d{2})\*\*/gm;

const UPSTREAM_OBLIGATIONS: string[] = [
  ...new Set([...FIELD_CONTRACT.matchAll(OBLIGATION_ROW)].map((m) => at(m, 1))),
].sort();

const MAP_ROWS = tableAfter(COMPLIANCE_MAP, 'compliance-map').map((cells) => ({
  id: at(cells, 0).replace(/\*/g, '').trim(),
  obligation: at(cells, 1),
  disposition: at(cells, 2),
  landsIn: at(cells, 3),
  evidence: at(cells, 4),
}));

const DISPOSITION_KINDS = ['field', 'event type', 'deferred', 'deployment constraint'] as const;

function dispositionKinds(cell: string): string[] {
  return cell
    .replace(/\*\*/g, '')
    .split('+')
    .map((part) => part.trim())
    .map((part) => (part.toLowerCase().startsWith('deferred') ? 'deferred' : part.toLowerCase()));
}

/** §2.1 — the J-rows whose disposition looks discharged but whose `Lands in` names a blocker. */
const BLOCKING_ROWS = tableAfter(COMPLIANCE_MAP, 'compliance-blocking').map((cells) => ({
  id: at(cells, 0).replace(/\*/g, '').trim(),
  finding: (/\bF-\d+\b/.exec(at(cells, 2)) ?? [''])[0],
}));

const findingsIn = (text: string): string[] => [...text.matchAll(/\bF-\d+\b/g)].map((m) => at(m, 0));

/** Every `F-n` `docs/SAFT-SUFFICIENCY.md` §5 actually declares. */
const SUFFICIENCY_FINDINGS = new Set(
  [...SUFFICIENCY.matchAll(/^\|\s*\*\*(F-\d+)\*\*\s*\|/gm)].map((m) => at(m, 1)),
);

/** Item numbers `ROADMAP.md` actually has. `2a`/`2b` collapse to `2`; no route names them. */
const ROADMAP_ITEMS = new Set(
  [...ROADMAP.matchAll(/^\|\s*\*{0,2}(\d+)[a-z]?\*{0,2}\s*\|/gm)].map((m) => at(m, 1)),
);

/** Roadmap items a row claims to route to. Bold is optional: `→ **item 12**` and `item 12` both. */
const routedItemsIn = (text: string): string[] =>
  [...text.matchAll(/\bitem\s+\*{0,2}(\d+)/gi)].map((m) => at(m, 1));

// ─────────────────────────────────────────────────────────────────────────────────────────────────

describe('the parse itself (guards against a silently empty test)', () => {
  it('finds the 27 obligations upstream, not 17 and not 0', () => {
    // Item 2a grew §A from 17 rows to 27. If this parse ever returns 17, the regex is reading the
    // pre-2a file; if it returns 0, it is reading nothing and every assertion below is vacuous.
    expect(UPSTREAM_OBLIGATIONS.length).toBe(27);
    expect(UPSTREAM_OBLIGATIONS[0]).toBe('J-01');
    expect(UPSTREAM_OBLIGATIONS.at(-1)).toBe('J-27');
  });

  it('parses the migrations into the tables they actually declare, with every ALTER applied', () => {
    expect(SCHEMA.size).toBeGreaterThan(10);
    expect(MIGRATION_FILES).toContain('0002_saft_and_replay_corrections.sql');
    // Spot-check a column whose absence would mean the SQL parser silently returned junk.
    expect(SCHEMA.get('journal_transaction')?.get('previous_signature')?.notNull).toBe(true);
    // `0001` declares `training_id` nullable; `0002` §6 makes it NOT NULL. If this reads `false`,
    // the ALTERs were not applied and every schema check below is against the old schema.
    expect(SCHEMA.get('journal_transaction')?.get('training_id')?.notNull).toBe(true);
    // Added by `0002` §2 through ADD COLUMN and then SET NOT NULL: both ALTER forms, one column.
    expect(SCHEMA.get('transaction_payment')?.get('nr')?.notNull).toBe(true);
  });

  it('applyAlters REFUSES an ALTER TABLE form it does not model, rather than ignoring it', () => {
    const base = 'CREATE TABLE t (a text);\n';
    expect(() => parseMigration(`${base}ALTER TABLE t RENAME COLUMN a TO b;`)).toThrow(/unmodelled/);
    expect(() => parseMigration(`${base}ALTER TABLE t DROP COLUMN a;`)).toThrow(/unmodelled/);
    // Controls: every form the migrations actually use is accepted.
    expect(() =>
      parseMigration(
        `${base}ALTER TABLE t ADD COLUMN IF NOT EXISTS c text;` +
          `ALTER TABLE t ALTER COLUMN c SET NOT NULL;` +
          `ALTER TABLE t ALTER COLUMN a TYPE boolean USING (a::boolean);` +
          `ALTER TABLE t DROP CONSTRAINT IF EXISTS k;` +
          `ALTER TABLE t ADD CONSTRAINT k CHECK (char_length(c) >= 1);` +
          `ALTER TABLE t ADD CONSTRAINT u UNIQUE (a, c);` +
          `ALTER TABLE t ENABLE ALWAYS TRIGGER t_row;` +
          `ALTER TABLE t DISABLE TRIGGER t_row;`,
      ),
    ).not.toThrow();
  });

  it('parses a compliance-map row per obligation', () => {
    expect(MAP_ROWS.length).toBe(UPSTREAM_OBLIGATIONS.length);
  });
});

describe('AC-12 — all 27 obligations are accounted for', () => {
  it('the map answers exactly the obligations FIELD-CONTRACT.md states — no more, no fewer', () => {
    const mapped = MAP_ROWS.map((r) => r.id).sort();
    // Set equality, both directions. This is the assertion the whole unit exists for.
    expect(mapped).toEqual(UPSTREAM_OBLIGATIONS);
  });

  it('no obligation is answered twice', () => {
    const ids = MAP_ROWS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(UPSTREAM_OBLIGATIONS)('%s names a disposition PLAN.md §6 U-6 allows', (id) => {
    const row = MAP_ROWS.find((r) => r.id === id);
    expect(row, `${id} has no row in docs/COMPLIANCE-MAP.md`).toBeDefined();
    const kinds = dispositionKinds((row as (typeof MAP_ROWS)[number]).disposition);
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds) {
      expect(DISPOSITION_KINDS as readonly string[]).toContain(kind);
    }
  });

  it.each(UPSTREAM_OBLIGATIONS)('%s says where it lands, and cites something', (id) => {
    const row = MAP_ROWS.find((r) => r.id === id) as (typeof MAP_ROWS)[number];
    expect(row.obligation.length, `${id} has an empty obligation`).toBeGreaterThan(10);
    expect(row.landsIn.length, `${id} does not say where it lands`).toBeGreaterThan(10);
    // Citation hygiene (U14 / SPEC O-3): the provision AND the date it was read. Asserting only
    // that the cell contains *a* date is too weak — a row citing two sources stayed green with one
    // of them stripped. EVERY bracketed grade must carry its own date, which is the actual rule.
    expect(row.evidence, `${id} cites no source`).toMatch(/§|guideline|FAQ|SAF-T|Code list/);
    const grades = [...row.evidence.matchAll(/\[([^\]]*)\]/g)].map((m) => at(m, 1));
    expect(grades.length, `${id} carries no [grade, read date] citation`).toBeGreaterThan(0);
    for (const grade of grades) {
      expect(grade, `${id} cites "[${grade}]" with no read date`).toMatch(/\d{4}-\d{2}-\d{2}/);
    }
  });

  it('every deferred capability names a roadmap item or says "unscheduled"', () => {
    const deferred = MAP_ROWS.filter((r) => dispositionKinds(r.disposition).includes('deferred'));
    expect(deferred.length).toBeGreaterThan(0);
    for (const row of deferred) {
      const text = `${row.disposition} ${row.landsIn}`;
      expect(text, `${row.id} defers a capability without naming where it goes`).toMatch(
        /item\s+\*{0,2}\d+|unscheduled/i,
      );
    }
  });

  it('and the inverse: a row that names a roadmap item must BE deferred', () => {
    // The check above selects its population *by disposition*, so relabelling a row from
    // `deferred` to `field` removes it from the check rather than failing it — a shrinking
    // population, found at review. Relabelling J-19 to `field` claims the Z-report obligation is
    // discharged by a column while its own cell still routes the work to item 7. That is the first
    // failure mode this document exists to prevent, so it is asserted from both ends.
    const wrong: string[] = [];
    for (const row of MAP_ROWS) {
      const items = routedItemsIn(`${row.disposition} ${row.landsIn}`);
      if (items.length > 0 && !dispositionKinds(row.disposition).includes('deferred')) {
        wrong.push(`${row.id} routes work to item ${items.join(', ')} but is not marked deferred`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('every roadmap item a row routes to actually exists', () => {
    // `toMatch(/item \d+/)` never resolved the number, so `→ item 47` was green. This document's
    // own §4 exists precisely because E-10 routed to an item nobody had created; that gap is now
    // roadmap item 16, and this is the check that would have caught it.
    expect(ROADMAP_ITEMS.size, 'ROADMAP.md parsed to nothing').toBeGreaterThan(10);
    const unknown: string[] = [];
    for (const row of MAP_ROWS) {
      for (const n of routedItemsIn(`${row.disposition} ${row.landsIn}`)) {
        if (!ROADMAP_ITEMS.has(n)) unknown.push(`${row.id} routes to item ${n}, which ROADMAP.md lacks`);
      }
    }
    expect(unknown).toEqual([]);
  });
});

describe('§2.1 — a disposition that reads discharged but is blocked', () => {
  it('names exactly the rows whose "Lands in" cites a finding', () => {
    // §2's summary counts the Disposition column, so a blocked row reads as discharged while a
    // schema defect stops it. It was J-01, J-07 and J-17 until migration `0002` resolved F-3 and
    // F-2; it is J-07 alone now. The `Lands in` cells were honest; the summary was not.
    const citing = MAP_ROWS.filter((r) => findingsIn(r.landsIn).length > 0).map((r) => r.id).sort();
    expect(BLOCKING_ROWS.map((r) => r.id).sort()).toEqual(citing);
  });

  it('each blocked row names the same finding its "Lands in" cell does, and that finding is real', () => {
    for (const blocked of BLOCKING_ROWS) {
      const row = MAP_ROWS.find((r) => r.id === blocked.id);
      expect(row, `§2.1 lists ${blocked.id}, which §1 does not have`).toBeDefined();
      expect(findingsIn((row as (typeof MAP_ROWS)[number]).landsIn)).toContain(blocked.finding);
      // Cross-document: a finding cited here must exist in the sufficiency proof's §5.
      expect(
        SUFFICIENCY_FINDINGS,
        `${blocked.id} cites ${blocked.finding}, which docs/SAFT-SUFFICIENCY.md §5 does not have`,
      ).toContain(blocked.finding);
    }
  });

  it('every finding the map cites anywhere exists in the sufficiency proof', () => {
    const dangling: string[] = [];
    for (const row of MAP_ROWS) {
      for (const id of findingsIn(row.landsIn)) {
        if (!SUFFICIENCY_FINDINGS.has(id)) dangling.push(`${row.id} cites ${id}, which §5 lacks`);
      }
    }
    expect(dangling).toEqual([]);
  });
});

describe('the map resolves against the schema and the frozen contract', () => {
  it('every table.column the map names exists in the schema every migration builds', () => {
    const unresolved: string[] = [];
    for (const row of MAP_ROWS) {
      for (const identifier of identifiersIn(row.landsIn)) {
        if (identifier.includes('.')) {
          const [table = '', column = ''] = identifier.split('.');
          if (SCHEMA.has(table)) {
            if (!SCHEMA.get(table)?.has(column)) {
              unresolved.push(`${row.id}: ${identifier} — no such column on ${table}`);
            }
          } else if (!(EVENT_TYPES as readonly string[]).includes(identifier)) {
            unresolved.push(`${row.id}: ${identifier} — neither a table.column nor an event type`);
          }
        } else if (!SCHEMA.has(identifier) && identifier !== RUNNER_TABLE) {
          unresolved.push(`${row.id}: \`${identifier}\` — no such table`);
        }
      }
    }
    expect(unresolved).toEqual([]);
  });

  it('every event type the map names is one of the ten in the frozen contract', () => {
    const named = new Set(
      MAP_ROWS.flatMap((r) => identifiersIn(r.landsIn)).filter((i) =>
        (EVENT_TYPES as readonly string[]).includes(i),
      ),
    );
    // The map must reach the event types AC-12 explicitly enumerates: X-report (J-20), Z-report
    // (J-19), clock adjustment (J-22), training (J-17), and the discontinued sale (J-01 + J-05).
    for (const required of [
      'report.x_generated',
      'report.z_generated',
      'system.clock_adjusted',
      'training.registration',
      'sale.discontinued',
    ]) {
      expect([...named], `AC-12 names ${required}; the map does not`).toContain(required);
    }
  });
});

describe('U15 is recorded as open, and is not resolved here', () => {
  it('the map carries bogføringsloven § 19 as an open, human-owned question', () => {
    // ESCALATION.md S-5. U-6 may record how a settled reading is written down; it may not decide
    // what a statute requires. Scoped to the section that carries it, not to the file: a
    // whole-file `toMatch` stays green while the section is deleted, which is how the first
    // version of this test survived a mutation that removed the heading.
    const section = /^## \d+\..*U15.*$([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(COMPLIANCE_MAP);
    expect(section, 'no section of docs/COMPLIANCE-MAP.md is about U15').not.toBeNull();
    const body = at(section as RegExpExecArray, 1);
    expect(body, 'U15 must cite bogføringsloven § 19').toMatch(/§\s*19/);
    expect(body, 'U15 must be marked ESCALATION.md S-5').toMatch(/S-5/);
    expect(body, 'U15 must be stated as unresolved').toMatch(/unresolved|open/i);
    expect(body, "U15 is the human's, and no agent may resolve it").toMatch(/human/i);
  });

  it('no J-row claims to discharge it', () => {
    for (const row of MAP_ROWS) {
      expect(`${row.obligation} ${row.landsIn}`, `${row.id} must not answer U15`).not.toMatch(
        /U15/,
      );
    }
  });
});

describe('AC-16 — docs/ERD.md exists and matches the schema', () => {
  it('draws every table the migration creates, and no table it does not', () => {
    const drawn = tableAfter(ERD, 'erd-tables')
      .map((cells) => identifiersIn(at(cells, 0))[0])
      .filter((t): t is string => t !== undefined)
      .sort();
    const expected = [...SCHEMA.keys(), RUNNER_TABLE].sort();
    expect(drawn).toEqual(expected);
  });

  it('states the table count, and the count is right', () => {
    // An arithmetic slip in prose is exactly the class of error this unit's own review would catch
    // by eye and then not catch again. Pin it.
    expect(ERD).toContain(`**${SCHEMA.size + 1} tables.**`);
  });

  it('states what it is drawn from, naming EVERY migration, and what it deliberately omits', () => {
    // Every file in db/migrations/ must be named, so a `0003` that lands without the ERD moving
    // turns this red instead of leaving the ERD silently one migration behind, as it was for `0002`.
    for (const file of MIGRATION_FILES) {
      expect(ERD, `docs/ERD.md does not name db/migrations/${file}`).toContain(
        `db/migrations/${file}`,
      );
    }
    expect(ERD).toMatch(/docs\/CONTRACT\.md/);
    expect(ERD).toMatch(/does \*\*not\*\* show|What this ERD does/);
  });

  it('every attribute block draws exactly the columns the migrated schema has', () => {
    // The diagrams used to be prose to this test, which is how §2 kept drawing `training_id` as
    // nullable text after `0002` retyped it. Column NAMES are now checked in both directions for
    // every entity drawn with attributes: a column added by a migration and not drawn goes red, and
    // so does a drawn column that does not exist. Types and comments stay prose.
    const blocks = new Map<string, string[]>();
    for (const fence of ERD.matchAll(/```mermaid\n([\s\S]*?)```/g)) {
      for (const block of at(fence, 1).matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*\{\n([\s\S]*?)^\s*\}/gm)) {
        const table = at(block, 1).toLowerCase();
        const columns = at(block, 2)
          .split('\n')
          .map((line) => line.trim().split(/\s+/)[1])
          .filter((c): c is string => c !== undefined && c !== '');
        blocks.set(table, [...(blocks.get(table) ?? []), ...columns]);
      }
    }
    blocks.delete(RUNNER_TABLE);
    // Guard against a parse that silently finds nothing: the core, dimensions and projections.
    expect(blocks.size).toBe(SCHEMA.size);

    const mismatches: string[] = [];
    for (const [table, drawn] of blocks) {
      const actual = SCHEMA.get(table);
      if (actual === undefined) {
        mismatches.push(`${table}: drawn, but no such table`);
        continue;
      }
      for (const column of actual.keys()) {
        if (!drawn.includes(column)) mismatches.push(`${table}.${column}: in the schema, not drawn`);
      }
      for (const column of drawn) {
        if (!actual.has(column)) mismatches.push(`${table}.${column}: drawn, not in the schema`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('renders as Mermaid so GitHub draws it and git diffs it', () => {
    const fences = [...ERD.matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => at(m, 1));
    // Pinned exactly, not `>= 3`: under a floor, one whole diagram can be deleted silently, which
    // is the same shrinking-population hole review found in the deferred check. Five diagrams —
    // the whole schema, the journal core, the dimensions, the projections, the catalogue (item 3).
    expect(fences.length, 'docs/ERD.md must carry exactly five erDiagram blocks').toBe(5);
    for (const fence of fences) {
      expect(fence.trimStart().startsWith('erDiagram')).toBe(true);
    }
  });
});
