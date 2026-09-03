/**
 * Append-only enforcement — PLAN.md §6 U-1, SPEC AC-1, J-14 stk. 2, C-01, C-02.
 *
 * AC-1 is not "we intend not to mutate the journal". It is: *no application code path can*
 * `UPDATE` or `DELETE` a journal row, demonstrated by a test that attempts each and fails.
 *
 * THREE LAYERS, because any one of them alone is defeatable:
 *
 *   1. API SHAPE   — `src/journal/repository.ts` exports `append*` and `read*` and nothing else.
 *                    There is no `update*` or `delete*` at any visibility, so the mutating call
 *                    a caller would reach for does not exist to be reached for.
 *   2. RUNTIME     — `appendOnly(db)` returns a `Db` that refuses a mutating statement against a
 *                    journal table before it reaches a driver. This is what catches raw SQL
 *                    handed to `Db.query` — the hole layer 1 cannot close, because `Db.query`
 *                    takes an arbitrary string by design.
 *   3. STATIC      — `tools/lint/no-journal-mutation.ts` scans the whole `src/` tree with the
 *                    same patterns this module defines, and fails CI on a hit. That is what
 *                    catches code which simply never went through layer 2.
 *
 * All three share ONE definition of "a mutating statement against a journal table": the patterns
 * below. There is deliberately not a second list that agrees with this one today.
 *
 * WHAT THIS UNIT IS NOT. Database-level `GRANT`s, role separation and backup posture are SPEC
 * O-4's *named residue* (`docs/CONTRACT.md` §7.5) — deferred with eyes open and sequenced before
 * Milestone 1 exits. This module is application-code enforcement, and says so rather than
 * implying it is the whole of § 64 stk. 3.
 */
import type { Db } from '../db/port';

// ---------------------------------------------------------------------------
// What is a journal row?
// ---------------------------------------------------------------------------

/**
 * The tables an application code path may never `UPDATE` or `DELETE`.
 *
 * PLAN.md §6 U-1's verification names two — `journal_event` and `journal_transaction`. The other
 * three are here because protecting only the two named ones would be trivially bypassable:
 *
 *   * `transaction_line` and `transaction_payment` ARE the content of a `journal_transaction`.
 *     Repricing a line or retyping a tender rewrites the recorded transaction without touching
 *     its header row, and every SAF-T `ctLine`/`payment` obligation would follow the edit.
 *   * `rendered_receipt` is the document that was actually issued (AC-15, bogføringsloven § 22).
 *     `docs/CONTRACT.md` §7.2 makes its digest tamper-evident *by placing it under the
 *     append-only journal*; a mutable receipt table would make that sentence false.
 *
 * NOT here, and each for a reason — this list is a judgement about which tables carry the record,
 * not a blanket ban on writing to the database:
 *
 *   * `proj_register_day_totals`, `proj_tender_totals`, `proj_seller_totals` — derived only, and
 *     `docs/CONTRACT.md` §7.5 names them as the tables a later unit MAY legitimately mutate.
 *   * `consecutive_number_counter` — §7.6 requires `SELECT … FOR UPDATE` / `UPDATE … RETURNING`
 *     on it. U-3 could not exist if this were protected.
 *   * `chain_segment` — a certificate rotation closes a segment by setting `closed_at` (AC-11).
 *   * `company`, `location`, `cash_register`, `employee`, `signing_key` — configuration and
 *     dimensions. A café renames a location; that is not a journal edit.
 *   * `schema_migrations` — the migration runner's own bookkeeping.
 */
export const JOURNAL_TABLES = [
  'journal_event',
  'journal_transaction',
  'transaction_line',
  'transaction_payment',
  'rendered_receipt',
] as const;

export type JournalTable = (typeof JOURNAL_TABLES)[number];

// ---------------------------------------------------------------------------
// The one definition of "a mutating statement against a journal table".
// ---------------------------------------------------------------------------

/**
 * The statement forms that destroy or rewrite recorded rows.
 *
 * `INSERT` is absent on purpose — appending is the whole point. So is `SELECT … FOR UPDATE`: a row
 * lock is not a mutation, and the pattern below requires the table name to follow the verb
 * *immediately*, so `FOR UPDATE OF journal_event` does not match.
 *
 * ⚠️ The verb fragments and `JOURNAL_TABLES` are kept in SEPARATE lists and joined at runtime, so
 * that the literal text this module hunts for never appears in this module's own source. That is
 * what lets `tools/lint/no-journal-mutation.ts` scan `src/` — including this file — without
 * special-casing itself. An allowlisted file is a hole; there is none.
 */
const MUTATING_VERBS: ReadonlyArray<{
  readonly rule: string;
  readonly verb: string;
  /** Postgres lets this verb take a COMMA LIST of objects. See `OBJECT_LIST_PREFIX`. */
  readonly takesObjectList?: boolean;
}> = [
  { rule: 'update', verb: 'update' },
  { rule: 'delete', verb: 'delete\\s+from' },
  { rule: 'truncate', verb: 'truncate(?:\\s+table)?', takesObjectList: true },
  { rule: 'merge', verb: 'merge\\s+into' },
  { rule: 'drop-table', verb: 'drop\\s+table(?:\\s+if\\s+exists)?', takesObjectList: true },
  { rule: 'alter-table', verb: 'alter\\s+table(?:\\s+if\\s+exists)?' },
];

/**
 * How a table can be SPELLED, which is the thing the first version of this file got wrong.
 *
 * ⚠️ A narrower version of `IDENTIFIER` matched the schema qualifier bare only, and `pg_dump`'s own
 * spelling — `UPDATE "public"."journal_event"` — walked straight past every rule. It was found by
 * executing it against a real database through the guard, not by reading the regex. Any change
 * here needs the same treatment: the spelling matrix in `tests/journal/append-only.test.ts` is
 * where a narrowing gets caught, and it must grow before this shrinks.
 *
 * `QUOTE` allows a leading backslash because SQL embedded in a double-quoted JavaScript string
 * arrives with its quotes escaped.
 */
const QUOTE = '\\\\?"';
const IDENTIFIER = `(?:[a-z_][a-z0-9_$]*|${QUOTE}[^"]+${QUOTE})`;
/** An optional `schema.` prefix, quoted or bare — `public.`, `"public".`, `"public" . `. */
const QUALIFIER = `(?:${IDENTIFIER}\\s*\\.\\s*)?`;
/** Right after the table name: refuse to match a LONGER identifier that merely starts with it. */
const NOT_IDENTIFIER_CHAR = '(?![a-z0-9_$])';

/**
 * The objects a `TRUNCATE` or `DROP TABLE` names BEFORE the one we care about.
 *
 * ⚠️ Both verbs take a comma list, and the first version of this file checked only the object
 * immediately after the verb. `TRUNCATE TABLE proj_tender_totals, journal_event CASCADE` was
 * therefore allowed — and leading with a permitted table is the natural thing to write, because
 * `docs/CONTRACT.md` §7.5 advertises the three projections as freely mutable.
 */
const OBJECT_LIST_PREFIX = `(?:(?:only\\s+)?${QUALIFIER}${IDENTIFIER}\\s*(?:\\*\\s*)?,\\s*)*`;

function tableReference(table: JournalTable): string {
  return `${QUALIFIER}(?:${QUOTE})?${table}${NOT_IDENTIFIER_CHAR}`;
}

/**
 * What a finding is aimed at. `DROP SCHEMA` takes out all five tables in one statement, so it has
 * no single table to name.
 */
export const WHOLE_SCHEMA = 'the whole schema' as const;
export type MutationTarget = JournalTable | typeof WHOLE_SCHEMA;

interface Rule {
  readonly rule: string;
  readonly target: MutationTarget;
  readonly pattern: RegExp;
  /**
   * When set, the rule fires only if `pattern` AND this both match the same statement. Used for
   * the upsert, where the two halves can be arbitrarily far apart.
   */
  readonly alsoRequires?: RegExp;
}

/** `ON CONFLICT … DO UPDATE`. `DO NOTHING` — which §3.4 REQUIRES — is deliberately not matched. */
const DO_UPDATE = /\bdo\s+update\b/i;

function buildRules(): Rule[] {
  const rules: Rule[] = [];
  for (const table of JOURNAL_TABLES) {
    for (const { rule, verb, takesObjectList } of MUTATING_VERBS) {
      const list = takesObjectList === true ? OBJECT_LIST_PREFIX : '';
      rules.push({
        rule,
        target: table,
        pattern: new RegExp(`\\b${verb}\\s+${list}(?:only\\s+)?${tableReference(table)}`, 'gi'),
      });
    }
    // An upsert is an UPDATE wearing an INSERT's clothes.
    //
    // ⚠️ This used to be one regex with a `[^;]{0,4000}` window between the two halves, on the
    // reasoning that no statement terminator can fall between them. It can — inside a string
    // literal — and a payload holding `a;b` sailed through and tampered with a recorded event.
    // The 4000-char cap was a second escape, since a real finalisation payload exceeds it.
    // BOTH are gone: `findJournalMutations` blanks literal CONTENTS and then splits on `;`, so
    // "the same statement" is now a fact about the text rather than a guess about its length.
    rules.push({
      rule: 'upsert-do-update',
      target: table,
      pattern: new RegExp(`\\binsert\\s+into\\s+(?:only\\s+)?${tableReference(table)}`, 'gi'),
      alsoRequires: DO_UPDATE,
    });
  }
  // Not table-scoped: this one statement removes every protected table at once, and the guard was
  // entirely silent on it.
  rules.push({
    rule: 'drop-schema',
    target: WHOLE_SCHEMA,
    pattern: /\bdrop\s+schema\b/gi,
  });
  return rules;
}

const RULES: readonly Rule[] = buildRules();

/** One detected mutating statement. `offset` is a character index into the text that was scanned. */
export interface JournalMutation {
  readonly rule: string;
  readonly target: MutationTarget;
  readonly offset: number;
  /** The matched text, collapsed to one line and capped, so a finding is readable in CI output. */
  readonly excerpt: string;
}

function excerptOf(match: string): string {
  const flat = match.replace(/\s+/g, ' ').trim();
  return flat.length > 120 ? `${flat.slice(0, 117)}...` : flat;
}

/**
 * Every mutating statement against a journal table in `sql`, in the order they appear.
 *
 * Takes RAW SQL. It blanks comments and then the CONTENTS of string literals itself, so no caller
 * can forget to — that was how the upsert bypass got in. Blanking is offset-preserving, so a
 * finding still points at the right place in the text that was passed in.
 *
 * Matching is then done PER STATEMENT, split on `;`. Because literal contents are already gone, a
 * `;` that survives really is a statement terminator, which is what makes the upsert rule's
 * "both halves in the same statement" test sound rather than a length heuristic.
 */
export function findJournalMutations(sql: string): JournalMutation[] {
  const scannable = blankSqlStringLiterals(stripSqlComments(sql));
  const found: JournalMutation[] = [];

  let statementStart = 0;
  while (statementStart <= scannable.length) {
    const terminator = scannable.indexOf(';', statementStart);
    const statementEnd = terminator === -1 ? scannable.length : terminator;
    const statement = scannable.slice(statementStart, statementEnd);

    for (const { rule, target, pattern, alsoRequires } of RULES) {
      if (alsoRequires !== undefined && !alsoRequires.test(statement)) continue;
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(statement)) !== null) {
        found.push({
          rule,
          target,
          offset: statementStart + match.index,
          // Report the real text, not the blanked one — a finding with its literals whited out
          // would be unreadable in CI.
          excerpt: excerptOf(sql.slice(statementStart + match.index, statementStart + statementEnd)),
        });
        if (match[0].length === 0) pattern.lastIndex += 1;
      }
    }

    if (terminator === -1) break;
    statementStart = terminator + 1;
  }
  return found.sort((a, b) => a.offset - b.offset || a.rule.localeCompare(b.rule));
}

// ---------------------------------------------------------------------------
// Layer 2 — the runtime guard.
// ---------------------------------------------------------------------------

/**
 * Thrown instead of executing a statement that would rewrite the journal.
 *
 * It carries the rule and the table rather than only a message, so a test can assert on WHICH
 * protection fired. A test that only asserts "it threw" also passes on a typo.
 */
export class JournalMutationError extends Error {
  readonly rule: string;
  readonly target: MutationTarget;
  readonly statement: string;

  constructor(mutation: JournalMutation, statement: string) {
    const against =
      mutation.target === WHOLE_SCHEMA
        ? 'the schema holding every journal table'
        : `the journal table "${mutation.target}"`;
    super(
      `Append-only violation (AC-1): a "${mutation.rule}" statement against ${against} ` +
        `was refused before it reached the database. ` +
        `No application code path may UPDATE or DELETE a journal row. ` +
        `Offending fragment: ${mutation.excerpt}`,
    );
    this.name = 'JournalMutationError';
    this.rule = mutation.rule;
    this.target = mutation.target;
    this.statement = statement;
  }
}

/**
 * Blank the CONTENTS of SQL string literals, preserving offsets and newlines.
 *
 * ⚠️ THIS EXISTS BECAUSE OF AN EXECUTED BYPASS. `stripSqlComments` deliberately preserves literals
 * — it is a comment stripper — and the upsert rule used to bound itself with `[^;]`, reasoning
 * that no statement terminator could fall between `INSERT INTO` and `DO UPDATE`. One inside a
 * literal can:
 *
 *     … VALUES (…, '{"note":"a;b"}'::jsonb, 1) ON CONFLICT (event_id) DO UPDATE SET …
 *
 * That statement executed through the guard and tampered with an already-recorded event. Blanking
 * literal contents first is what makes the `;` split mean what it says.
 *
 * Handles standard `'…'` with the `''` escape, `E'…'` with backslash escapes, and `$tag$…$tag$`
 * dollar quoting. The delimiters are kept; only what is between them is blanked, so a literal
 * cannot hide SQL and cannot swallow the statement around it either.
 */
export function blankSqlStringLiterals(sql: string): string {
  const out = sql.split('');
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to && k < out.length; k += 1) {
      if (out[k] !== '\n') out[k] = ' ';
    }
  };

  let i = 0;
  while (i < sql.length) {
    const dollarTag = /^\$[a-z_]*\$/i.exec(sql.slice(i, i + 64));
    if (dollarTag !== null) {
      const tag = dollarTag[0];
      const close = sql.indexOf(tag, i + tag.length);
      const end = close === -1 ? sql.length : close;
      blank(i + tag.length, end);
      i = close === -1 ? sql.length : close + tag.length;
      continue;
    }
    if (sql[i] === "'") {
      // `E'…'` (and `e'…'`) gives backslash its escaping meaning; plain literals do not, where
      // `standard_conforming_strings` is on — which is the Postgres default.
      const escapes = i > 0 && (sql[i - 1] === 'E' || sql[i - 1] === 'e');
      const contentStart = i + 1;
      let j = contentStart;
      while (j < sql.length) {
        if (escapes && sql[j] === '\\') {
          j += 2;
          continue;
        }
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            j += 2;
            continue;
          }
          break;
        }
        j += 1;
      }
      blank(contentStart, Math.min(j, sql.length));
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return out.join('');
}

/**
 * Blank out SQL comments so a comment cannot trip the guard — and, equally, cannot hide a
 * mutation from it. Handles `--` to end of line, `/* … *\/` blocks, and `'…'` literals with the
 * SQL `''` escape. Characters are replaced with spaces rather than removed, so offsets survive.
 */
export function stripSqlComments(sql: string): string {
  const out = sql.split(""); // by UTF-16 code unit, so indices match `sql[i]` and `sql.length` exactly
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to && k < out.length; k += 1) {
      if (out[k] !== '\n') out[k] = ' ';
    }
  };

  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === "'") {
      i += 1;
      while (i < sql.length) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (c === '-' && sql[i + 1] === '-') {
      let j = i;
      while (j < sql.length && sql[j] !== '\n') j += 1;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '/' && sql[i + 1] === '*') {
      const close = sql.indexOf('*/', i + 2);
      const j = close === -1 ? sql.length : close + 2;
      blank(i, j);
      i = j;
      continue;
    }
    i += 1;
  }
  return out.join('');
}

/**
 * Refuse `sql` if it would mutate a journal row. Called on every statement the guarded `Db`
 * executes, and directly by the repository, so the check cannot be skipped by not using the
 * wrapper.
 */
export function assertNoJournalMutation(sql: string): void {
  // Raw SQL: `findJournalMutations` owns the comment stripping and the literal blanking, so no
  // caller can forget a step. Forgetting one is how the upsert bypass shipped.
  const [first] = findJournalMutations(sql);
  if (first !== undefined) throw new JournalMutationError(first, sql);
}

/**
 * Wrap a `Db` so that append-only is enforced at execution time.
 *
 * This IMPLEMENTS the frozen `Db` port (PLAN.md §4.5) and does not widen it: same two methods,
 * same signatures. `transaction()` re-wraps the transaction handle it is given, so a `tx` handed
 * to `NumberAllocator.allocate(tx, …)` or to `append(tx, …)` is guarded too — an unguarded handle
 * cannot leak out of a guarded one.
 *
 * Wrapping is idempotent in effect (a guarded guard simply checks twice) but cheap; the check is a
 * handful of regexes over a statement that is about to cross a process boundary anyway.
 */
export function appendOnly(db: Db): Db {
  return {
    // `async`, deliberately. `Db.query` is declared to return a `Promise`, so a caller is entitled
    // to write `db.query(...).catch(...)`. A synchronous `throw` out of a Promise-typed method
    // would escape that handler entirely and surface somewhere unrelated. The refusal is returned
    // as a REJECTION, which is what the port's own signature promises.
    query: async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
      assertNoJournalMutation(sql);
      return db.query<T>(sql, params);
    },
    transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> =>
      db.transaction<T>((tx) => fn(appendOnly(tx))),
  };
}

// ---------------------------------------------------------------------------
// Layer 3's scanner — shared with `tools/lint/no-journal-mutation.ts`.
// ---------------------------------------------------------------------------

/**
 * Every string and template literal in a TypeScript source file, as SQL CANDIDATES with their
 * absolute offsets. Comments are skipped; `${…}` interpolations are excluded, so each candidate is
 * a contiguous run of literal text.
 *
 * ⚠️ WHY CANDIDATES AND NOT ONE BLANKED BLOB. The lint used to scan the whole comment-stripped file
 * as a single string, which meant `findJournalMutations` could not do to it what it does to real
 * SQL: blank the contents of SQL string literals. It cannot, because in a `.ts` file the OUTER
 * quotes are the SQL container — blanking them would erase the very SQL being looked for. Handing
 * it one literal at a time resolves that: inside a candidate, quotes mean what they mean in SQL.
 * The upsert bypass (a `;` inside a JSON payload) is invisible to the old shape and caught by this
 * one.
 *
 * Comments are skipped rather than scanned because otherwise the first honest comment someone
 * writes ("we never UPDATE journal_event here") turns CI red for saying the right thing, and the
 * lint gets deleted by the first person it annoys.
 *
 * Known limits, stated rather than discovered: a regex literal containing a quote character, and a
 * template literal nested inside a `${…}` interpolation, can each confuse the walk. Both err toward
 * extracting too little — a false negative in layer 3 only, which layers 1 and 2 still cover. SQL
 * concatenated across two literals is likewise only seen one piece at a time.
 */
export interface SqlCandidate {
  readonly text: string;
  /** Absolute character offset of `text` within the source file. */
  readonly offset: number;
}

/** Written as escapes rather than inline so this file stays easy to read at the byte level. */
const NEWLINE_CHAR = String.fromCharCode(10);
const BACKSLASH_CHAR = String.fromCharCode(92);

export function extractSqlCandidates(source: string): SqlCandidate[] {
  const candidates: SqlCandidate[] = [];
  const take = (from: number, to: number): void => {
    if (to > from) candidates.push({ text: source.slice(from, to), offset: from });
  };

  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];

    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== NEWLINE_CHAR) i += 1;
      continue;
    }
    if (c === '/' && next === '*') {
      const close = source.indexOf('*/', i + 2);
      i = close === -1 ? source.length : close + 2;
      continue;
    }
    if (c === "'" || c === '"') {
      const quote = c;
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === BACKSLASH_CHAR) {
          j += 2;
          continue;
        }
        if (source[j] === quote || source[j] === NEWLINE_CHAR) break;
        j += 1;
      }
      take(i + 1, Math.min(j, source.length));
      i = j + 1;
      continue;
    }
    if (c === '`') {
      let j = i + 1;
      let segmentStart = j;
      let depth = 0;
      while (j < source.length) {
        const d = source[j];
        if (d === BACKSLASH_CHAR) {
          j += 2;
          continue;
        }
        if (depth === 0) {
          if (d === '`') break;
          if (d === '$' && source[j + 1] === '{') {
            take(segmentStart, j);
            depth = 1;
            j += 2;
            continue;
          }
          j += 1;
          continue;
        }
        if (d === '{') depth += 1;
        else if (d === '}') {
          depth -= 1;
          if (depth === 0) segmentStart = j + 1;
        }
        j += 1;
      }
      if (depth === 0) take(segmentStart, Math.min(j, source.length));
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return candidates;
}
