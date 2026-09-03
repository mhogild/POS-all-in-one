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
const MUTATING_VERBS: ReadonlyArray<{ readonly rule: string; readonly verb: string }> = [
  { rule: 'update', verb: 'update' },
  { rule: 'delete', verb: 'delete\\s+from' },
  { rule: 'truncate', verb: 'truncate(?:\\s+table)?' },
  { rule: 'merge', verb: 'merge\\s+into' },
  { rule: 'drop-table', verb: 'drop\\s+table(?:\\s+if\\s+exists)?' },
  { rule: 'alter-table', verb: 'alter\\s+table(?:\\s+if\\s+exists)?' },
];

/**
 * The spellings of one table name that all mean the same table: bare, quoted, schema-qualified,
 * and — because SQL embedded in a double-quoted JavaScript string arrives with its quotes escaped
 * — quoted with a leading backslash.
 */
function tablePattern(table: JournalTable): string {
  return `(?:public\\s*\\.\\s*)?\\\\?"?${table}\\\\?"?\\b`;
}

interface Rule {
  readonly rule: string;
  readonly table: JournalTable;
  readonly pattern: RegExp;
}

function buildRules(): Rule[] {
  const rules: Rule[] = [];
  for (const table of JOURNAL_TABLES) {
    for (const { rule, verb } of MUTATING_VERBS) {
      rules.push({
        rule,
        table,
        pattern: new RegExp(`\\b${verb}\\s+(?:only\\s+)?${tablePattern(table)}`, 'gi'),
      });
    }
    // An upsert is an UPDATE wearing an INSERT's clothes. `ON CONFLICT … DO NOTHING` is the
    // idempotent-replay clause the contract REQUIRES (§3.4) and is not matched here; only
    // `DO UPDATE` is. `[^;]` bounds the search to the one statement — `ON CONFLICT` is part of
    // the INSERT, so no statement terminator can legitimately fall between the two.
    rules.push({
      rule: 'upsert-do-update',
      table,
      pattern: new RegExp(
        `\\binsert\\s+into\\s+(?:only\\s+)?${tablePattern(table)}[^;]{0,4000}?\\bdo\\s+update\\b`,
        'gi',
      ),
    });
  }
  return rules;
}

const RULES: readonly Rule[] = buildRules();

/** One detected mutating statement. `offset` is a character index into the text that was scanned. */
export interface JournalMutation {
  readonly rule: string;
  readonly table: JournalTable;
  readonly offset: number;
  /** The matched text, collapsed to one line and capped, so a finding is readable in CI output. */
  readonly excerpt: string;
}

function excerptOf(match: string): string {
  const flat = match.replace(/\s+/g, ' ').trim();
  return flat.length > 120 ? `${flat.slice(0, 117)}...` : flat;
}

/**
 * Every mutating statement against a journal table in `text`, in the order they appear.
 *
 * `text` is expected to be comment-free — use `stripSqlComments` for SQL and
 * `stripTypeScriptComments` for source. Scanning raw text would flag a comment that merely
 * *mentions* a mutation, which is how a lint gets disabled by the first person it annoys.
 */
export function findJournalMutations(text: string): JournalMutation[] {
  const found: JournalMutation[] = [];
  for (const { rule, table, pattern } of RULES) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      found.push({ rule, table, offset: match.index, excerpt: excerptOf(match[0]) });
      if (match[0].length === 0) pattern.lastIndex += 1;
    }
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
  readonly table: JournalTable;
  readonly statement: string;

  constructor(mutation: JournalMutation, statement: string) {
    super(
      `Append-only violation (AC-1): a "${mutation.rule}" statement against the journal table ` +
        `"${mutation.table}" was refused before it reached the database. ` +
        `No application code path may UPDATE or DELETE a journal row. ` +
        `Offending fragment: ${mutation.excerpt}`,
    );
    this.name = 'JournalMutationError';
    this.rule = mutation.rule;
    this.table = mutation.table;
    this.statement = statement;
  }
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
  const [first] = findJournalMutations(stripSqlComments(sql));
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
 * Blank out TypeScript comments, preserving offsets and newlines, and leaving string and template
 * literal CONTENTS intact — that is where SQL lives, and it is what must still be scanned.
 *
 * Why this exists at all: without it the first honest comment someone writes ("we never UPDATE
 * journal_event here") turns CI red for saying the right thing, and the lint gets deleted.
 *
 * Known limits, stated rather than discovered: a regex literal whose source ends in `//`, and a
 * nested template literal inside a `${…}` interpolation, can each confuse the scan. Both err
 * toward blanking too much — a false negative in layer 3 only, which layers 1 and 2 still cover.
 */
export function stripTypeScriptComments(source: string): string {
  const out = source.split(""); // by UTF-16 code unit, so indices match `source[i]` exactly
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to && k < out.length; k += 1) {
      if (out[k] !== '\n') out[k] = ' ';
    }
  };

  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];

    if (c === '/' && next === '/') {
      let j = i;
      while (j < source.length && source[j] !== '\n') j += 1;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '/' && next === '*') {
      const close = source.indexOf('*/', i + 2);
      const j = close === -1 ? source.length : close + 2;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "'" || c === '"') {
      const quote = c;
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === '\\') {
          j += 2;
          continue;
        }
        if (source[j] === quote || source[j] === '\n') {
          j += 1;
          break;
        }
        j += 1;
      }
      i = j;
      continue;
    }
    if (c === '`') {
      let j = i + 1;
      let depth = 0;
      while (j < source.length) {
        const d = source[j];
        if (d === '\\') {
          j += 2;
          continue;
        }
        if (depth === 0) {
          if (d === '`') {
            j += 1;
            break;
          }
          if (d === '$' && source[j + 1] === '{') {
            depth = 1;
            j += 2;
            continue;
          }
          j += 1;
          continue;
        }
        if (d === '{') depth += 1;
        else if (d === '}') depth -= 1;
        j += 1;
      }
      i = j;
      continue;
    }
    i += 1;
  }
  return out.join('');
}
