/**
 * Append-only enforcement — PLAN.md §6 U-1, SPEC AC-1, J-14 stk. 2, C-01, C-02.
 *
 * *** READ THIS BEFORE TRUSTING ANYTHING BELOW. ***
 *
 * AC-1's verification is three things: no mutating path on any exported repository function, the
 * lint failing CI on mutating SQL in source, and a reviewer's read of the data layer. THE
 * GUARANTEE IS CARRIED BY THE FIRST OF THOSE — the repository's SHAPE. `src/journal/repository.ts`
 * exports `append*` and `read*` and nothing else, at any visibility, so the mutating call a caller
 * would reach for does not exist to be reached for. That is a property of the module's surface,
 * not of a text match, and it is what two independent reviews confirmed.
 *
 * `appendOnly(db)` — this module's runtime interception — is DEFENCE IN DEPTH. It is a textual
 * guard over arbitrary SQL strings, and **a textual guard over arbitrary SQL cannot be complete.**
 * It is a very good net. It is not a proof, and no sentence here may say that a statement "cannot"
 * reach a journal table through it. What is true is narrower and worth having:
 *
 *   Every mutating statement form and spelling in `tests/journal/append-only.test.ts`'s matrix is
 *   refused, and that matrix is what fails when the patterns are narrowed.
 *
 * This distinction is not pedantry. This unit has been BLOCKED TWICE, both times because a textual
 * guard was written from what seemed reasonable and then described as though it were a lexer. Four
 * bypasses were executed against a real database the second time, two of them inside the literal
 * blanker that the first fix introduced. `KNOWN_LIMITS` below is the honest list; it is expected to
 * grow, and growing it is not a defect report against this file.
 *
 * THE FOUR LAYERS, restated with the right weights (layer 4 added by SPEC O-4 unit 1):
 *
 *   1. API SHAPE (carries the guarantee) — the repository exposes no mutating function.
 *   2. RUNTIME (defence in depth)        — `appendOnly(db)` refuses recognised mutating statements
 *                                          against journal tables before a driver is reached. This
 *                                          covers raw SQL handed to `Db.query`, which layer 1
 *                                          cannot, because `Db.query` takes an arbitrary string by
 *                                          design — and cannot cover it completely.
 *   3. STATIC (defence in depth)         — `tools/lint/no-journal-mutation.ts` scans `src/` and
 *                                          `db/` with the SAME patterns and fails CI on a hit.
 *                                          Shares layers 2's limits by construction.
 *   4. DATABASE (defence in depth)       — migration `0003_journal_immutability.sql`: row and
 *                                          statement triggers, `ENABLE ALWAYS`, refuse UPDATE,
 *                                          DELETE and TRUNCATE on the five journal tables with
 *                                          SQLSTATE `P0001`, whatever handle sent them; plus, on
 *                                          Postgres, the role split (`0004_role_grants.sql`): the
 *                                          app role `pos_app` is refused by privilege (`42501`)
 *                                          first, and cannot disable the triggers. BYPASSABLE BY
 *                                          THE OWNER: `pos_owner` (through the migration login) or
 *                                          a superuser. On PGlite tills the single connection is a
 *                                          superuser, so only the triggers apply (D-186).
 *
 * Layers 2 and 3 share ONE definition of "a mutating statement against a journal table" — the
 * patterns below. There is deliberately not a second list that agrees with this one today.
 *
 * *** THE STANDING BAR FOR CHANGING THIS FILE. ***
 *
 * A spelling goes into the matrix (`tests/journal/mutation-spellings.ts`) BEFORE a pattern is
 * tightened, never after. And any change to the patterns or to `blankSqlNonCode` must be checked
 * by MUTATION: narrow the thing you changed, confirm the matrix goes red, restore. Reading the
 * regex and concluding it looks right is exactly the step that failed twice here. Execute it.
 *
 * WHAT THIS UNIT IS NOT. Database-level `GRANT`s and role separation were SPEC O-4's *named
 * residue* (`docs/CONTRACT.md` §7.5); they now exist on Postgres (O-4 unit 2, below), not on PGlite
 * tills, and backup posture is still residue. This module is application-code enforcement and says
 * so, rather than implying it is the whole of § 64 stk. 3.
 *
 * Below it, since SPEC O-4 unit 1, sits a fourth layer, and since unit 2 it has two parts.
 * POSTGRES (CI today; any future server deployment): the application connects as `pos_app`, which
 * holds only SELECT, INSERT on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by
 * privilege (`42501`) before the `ENABLE ALWAYS` triggers (migration `0003`, `P0001`) are reached.
 * Those triggers refuse every principal that does hold the privilege. `pos_app` is neither owner nor
 * superuser, so it cannot disable or drop the triggers, replace the function, drop the tables or
 * set `session_replication_role`, and the app refuses to start as the owner or a superuser. Still
 * able to bypass: the owner role `pos_owner` (through the migration login) and any superuser — that
 * is credential custody and operations (bogføringsloven § 15 nr. 1–2), not a database setting.
 * PGLITE OFFLINE TILLS: the database is single-user and that user is a superuser, so role separation
 * cannot apply. The control there is the O-4 triggers plus DETECTION by the signature chain and
 * receipt digest — a stated temporary control (D-186), not prevention.
 * (`tests/journal/db-immutability.test.ts`, `tests/db/role-separation.test.ts`.)
 */
import type { Db } from '../db/port';

/**
 * *** WHAT LAYERS 2 AND 3 DO NOT CATCH. One list, kept here, kept current. ***
 *
 * None of these is a hole in AC-1: layer 1 — the repository exposing no mutating function — is
 * what carries the guarantee, and every item below requires an application path that has already
 * left the repository behind and is issuing hand-written SQL.
 *
 *  1. SQL ASSEMBLED AT RUNTIME. `'DELETE FROM ' + table` defeats both layers: the table name is
 *     not in the text. Layer 3 sees one literal at a time and layer 2 sees a string that is only
 *     dangerous once a variable is substituted.
 *  2. AN INTERPOLATED TABLE NAME. `UPDATE ${table} SET …` — same reason.
 *  3. SQL FROM OUTSIDE `src/` AND `db/`. Migrations, psql sessions, a DBA at a console.
 *     DML from these sources is now refused by the database triggers (O-4 unit 1); DDL and an
 *     owner or superuser are not.
 *  4. LEXICAL CONSTRUCTS NOT MODELLED. `blankSqlNonCode` covers the constructs enumerated from
 *     PostgreSQL 17 §4.1 that can carry a semicolon. Anything Postgres adds later, or that the
 *     enumeration missed, can in principle split a statement and hide the second half of an
 *     upsert. Two such misses have already been found by execution rather than by reading.
 *  5. `DROP OWNED BY <role> CASCADE` removes every journal table and is NOT matched. This is a
 *     DBA statement that no application code path issues, and catching it in a text guard would
 *     add false-positive surface for no real coverage. It belongs to **SPEC O-4** — database-level
 *     roles and permissions — and is named here so the gap is visible rather than discovered.
 *     Not stopped by triggers. On Postgres the app role cannot issue it (it owns nothing, AC-O4-7);
 *     the owner and superusers can. On PGlite tills it remains open (D-186).
 *  6. A CALLER THAT NEVER WRAPS ITS `Db`. Layer 3 is the backstop for that, and layer 3 only sees
 *     the two trees it scans.
 *
 * *** AND ONE THE OTHER WAY — THE GUARD CAN ALSO OVER-MATCH. ***
 *
 *  7. A QUOTED IDENTIFIER THAT READS LIKE A MUTATION IS REFUSED, THOUGH IT IS NOT ONE:
 *
 *         SELECT 1 AS "delete from journal_event"    -- valid SQL; Postgres returns that column
 *         SELECT 1 AS "Update journal_event count"   -- a plausible report label
 *
 *     This is the price of blanking only the SEMICOLONS inside a quoted identifier rather than its
 *     whole contents, and the trade is deliberate: full blanking would erase the table name out of
 *     `UPDATE "public"."journal_event"` and re-open F-1 — a HIGH finding, idiomatic, and what
 *     `pg_dump` emits. Semicolon-only preserves strictly more text, so it can only ADD matches,
 *     never lose one.
 *
 *     Erring this way is right: it fails loudly at development time instead of silently corrupting
 *     a five-year statutory record, and the workaround is to rename the column. It is written down
 *     because a limits list that only ever admits to MISSING things is a half-honest list, and the
 *     person this costs an hour should find it here rather than discover it.
 */
export const KNOWN_LIMITS = [
  'SQL assembled from fragments at runtime',
  'a table name supplied by interpolation',
  'SQL originating outside src/ and db/',
  'Postgres lexical constructs not modelled by blankSqlNonCode',
  'DROP OWNED BY <role> CASCADE — SPEC O-4 residue, deliberately not matched',
  'a caller that never wraps its Db and is not in a scanned tree',
  // ⚠️ The two example spellings live in the doc comment above, NOT here. Written out in this
  // array they are a string literal in `src/`, and the lint — which allowlists no file, including
  // this one — matches them and fails CI. It caught exactly that on the first attempt. The comment
  // is where a reader looks anyway, and comments are skipped by `extractSqlCandidates`.
  'OVER-matches: a quoted identifier whose text spells a mutation against a journal table (item 7)',
] as const;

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
 * here needs the same treatment: the spelling matrix (`tests/journal/mutation-spellings.ts`) is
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
 * Takes RAW SQL. It runs the lexical pass itself, so no caller can forget a step — forgetting one
 * is how the first upsert bypass shipped. Blanking is offset-preserving, so a finding still points
 * at the right place in the text that was passed in.
 *
 * Matching is then done PER STATEMENT, split on `;`. A `;` survives the lexical pass only when it
 * is outside every construct in `blankSqlNonCode`'s list, so the upsert rule's "both halves in the
 * same statement" test is sound *for the constructs that pass models* — see `KNOWN_LIMITS`. It is
 * no longer a length heuristic, and it is not a parser either.
 */
export function findJournalMutations(sql: string): JournalMutation[] {
  const scannable = blankSqlNonCode(sql);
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


// ---------------------------------------------------------------------------
// The lexical pass.
//
// ⚠️ THIS IS THE PART THAT HAS BEEN WRONG TWICE. Both blocks on this unit came from writing a
// scanner out of what seemed reasonable instead of out of Postgres's lexical structure. It is now
// written from the enumeration in PostgreSQL 17 §4.1 "Lexical Structure", construct by construct,
// with one test per construct in `tests/journal/append-only.test.ts`. If a construct is added
// here, its test goes in first.
// ---------------------------------------------------------------------------

/** Letters, digits, `_` and `$` — what may continue an unquoted identifier (PG §4.1.1). */
const IDENTIFIER_CHAR = /[A-Za-z0-9_$\u0080-\uFFFF]/;

/**
 * A dollar-quote delimiter: `$$`, or `$tag$` where the tag "follows the same rules as an unquoted
 * identifier, except that it cannot contain a dollar sign" (PG §4.1.2.4) — so it may contain
 * DIGITS after the first character, which the previous `[a-z_]*` pattern refused. `$q1$` went
 * unrecognised, its contents stayed unblanked, and an embedded `;` split the statement.
 *
 * Sticky, so it is anchored at the scan position with no slicing and no tag-length limit.
 *
 * It deliberately does NOT match a `$1` placeholder: a tag must start with a letter or underscore,
 * so `$1` leaves the optional group empty and then fails to find the closing `$`. A test pins that,
 * because every parameterised statement in this repository depends on it.
 */
const DOLLAR_QUOTE_TAG = /\$(?:[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\u0080-\uFFFF]*)?\$/y;

/**
 * Is the quote at `index` the start of an `E'…'` escape-string constant?
 *
 * ⚠️ The previous version asked only whether the preceding character was `E` or `e`. That is a
 * test for the LETTER, not for the construct, and `ESCAPE'\'` — the idiomatic way to declare a
 * `LIKE` escape character — satisfied it. The blanker then read the closing `\'` as an escaped
 * quote, ran past the end of the literal, and blanked every statement downstream, hiding a
 * `DELETE FROM journal_event` that then executed. `DATE'…'`, `TIME'…'`, `LIKE'…'` and `TABLE'…'`
 * all reached the same branch.
 *
 * `E` must therefore be a token of its own: preceded by the start of the string or by something
 * that cannot continue an identifier.
 */
function isEscapeStringConstant(sql: string, index: number): boolean {
  const marker = sql[index - 1];
  if (marker !== 'E' && marker !== 'e') return false;
  return isTokenStart(sql, index - 1);
}

/**
 * Does a token START at `index`, rather than continuing the identifier in front of it?
 *
 * ⚠️ THE PREDICATE ABOVE, EXTRACTED — because writing it once and applying it to only one of the
 * three constructs that need it is exactly what R3-1 was. `E'…'` got this check; `$tag$…$tag$` did
 * not. PostgreSQL §4.1.1 permits `$` INSIDE an unquoted identifier, and §4.1.2.4 defines a dollar
 * tag as "the same rules as an unquoted identifier, except that it cannot contain a dollar sign" —
 * so a `$` immediately after an identifier character belongs to that identifier and opens nothing.
 *
 * Without this, `SELECT a$b$c FROM t$x$y; DELETE FROM journal_event` opened a dollar quote at
 * `$b$`, found no closing tag, blanked to end of input and lost the `DELETE`. Confirmed against a
 * real server first: Postgres accepts `SELECT 1 AS a$b$c`.
 *
 * `journal_event$old` was never affected — a trailing `$` has no second `$` to close on — and a
 * test pins that, because it is the plausible shape.
 */
function isTokenStart(sql: string, index: number): boolean {
  if (index < 1) return true;
  const before = sql[index - 1];
  return before === undefined || !IDENTIFIER_CHAR.test(before);
}

/**
 * Blank everything that is not executable SQL code, preserving offsets and newlines, so that the
 * `;` characters which survive really are statement terminators.
 *
 * ONE left-to-right pass, because the constructs interact: a `--` inside a string constant is not
 * a comment, a `'` inside a comment is not a string, and a `;` inside either is not a terminator.
 * The previous two-pass arrangement (comments, then literals) could not see those interactions,
 * and each pass carried its own idea of where a literal ended.
 *
 * *** TWO DIFFERENT BLANKING RULES, and the difference is load-bearing: ***
 *
 *   * STRING CONSTANTS and COMMENTS are blanked ENTIRELY. They are values and prose; nothing in
 *     them is a table reference.
 *   * QUOTED IDENTIFIERS have ONLY their semicolons blanked. Blanking them entirely would erase
 *     the table name out of `UPDATE "public"."journal_event"` and re-open the very bypass the
 *     previous round fixed. What must not survive an identifier is a `;` (PG §4.1.1 permits one
 *     there, which is how `AS "a;b"` split a statement and let an upsert through); the letters
 *     must survive, or the rules have nothing to match.
 *
 * Constructs handled, from PostgreSQL 17 §4.1:
 *
 *   `-- …` to end of line                      · comment, blanked
 *   `/* … *\/`, NESTING as the SQL standard     · comment, blanked
 *   `'…'` with the `''` escape                 · string, blanked
 *   `E'…'` with C-style backslash escapes      · string, blanked
 *   `U&'…'` (`''` escape; `\` is a UNICODE     · string, blanked — reached by the `'` branch,
 *      introducer, NOT a quote escape)             which is correct for finding its end
 *   `B'…'`, `X'…'` bit-string constants        · string, blanked — same branch
 *   `$tag$…$tag$` dollar quoting, nestable     · string, blanked
 *   `"…"` with the `""` escape                 · identifier, semicolons blanked
 *   `U&"…"`                                    · identifier, same branch
 *   `UESCAPE 'c'`                              · an ordinary `'…'`, already covered
 *
 * String-constant continuation across a newline (`'foo'\n'bar'`, PG §4.1.2.1) needs nothing: each
 * half is blanked on its own and the whitespace between them holds no `;`.
 */
export function blankSqlNonCode(sql: string): string {
  const out = sql.split(''); // by UTF-16 code unit, so indices match `sql[i]` and `sql.length`
  const blankAll = (from: number, to: number): void => {
    for (let k = from; k < to && k < out.length; k += 1) {
      if (out[k] !== '\n') out[k] = ' ';
    }
  };
  const blankSemicolons = (from: number, to: number): void => {
    for (let k = from; k < to && k < out.length; k += 1) {
      if (out[k] === ';') out[k] = ' ';
    }
  };

  let i = 0;
  while (i < sql.length) {
    const c = sql[i];

    // `-- …` to end of line.
    if (c === '-' && sql[i + 1] === '-') {
      let j = i;
      while (j < sql.length && sql[j] !== '\n') j += 1;
      blankAll(i, j);
      i = j;
      continue;
    }

    // `/* … */`, which NESTS in Postgres unlike in C (PG §4.1.5). Stopping at the first `*/` — as
    // the previous version did — ends the comment early and reads the remainder as live SQL.
    if (c === '/' && sql[i + 1] === '*') {
      let depth = 1;
      let j = i + 2;
      while (j < sql.length && depth > 0) {
        if (sql[j] === '/' && sql[j + 1] === '*') {
          depth += 1;
          j += 2;
          continue;
        }
        if (sql[j] === '*' && sql[j + 1] === '/') {
          depth -= 1;
          j += 2;
          continue;
        }
        j += 1;
      }
      blankAll(i, j);
      i = j;
      continue;
    }

    // `$tag$ … $tag$`. No escapes exist inside; it ends at the next identical tag.
    // `isTokenStart` is R3-1: a `$` continuing an identifier (`a$b$c`) opens nothing.
    if (c === '$' && isTokenStart(sql, i)) {
      DOLLAR_QUOTE_TAG.lastIndex = i;
      const tag = DOLLAR_QUOTE_TAG.exec(sql);
      if (tag !== null) {
        const contentStart = i + tag[0].length;
        const close = sql.indexOf(tag[0], contentStart);
        const contentEnd = close === -1 ? sql.length : close;
        blankAll(contentStart, contentEnd);
        i = close === -1 ? sql.length : close + tag[0].length;
        continue;
      }
    }

    // `"…"` and `U&"…"` — quoted identifiers. Semicolons only; the name must stay readable.
    if (c === '"') {
      const contentStart = i + 1;
      let j = contentStart;
      while (j < sql.length) {
        if (sql[j] === '"') {
          if (sql[j + 1] === '"') {
            j += 2;
            continue;
          }
          break;
        }
        j += 1;
      }
      blankSemicolons(contentStart, Math.min(j, sql.length));
      i = j + 1;
      continue;
    }

    // `'…'`, `E'…'`, `U&'…'`, `B'…'`, `X'…'` — string constants. Blanked entirely.
    if (c === "'") {
      const escapes = isEscapeStringConstant(sql, i);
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
      blankAll(contentStart, Math.min(j, sql.length));
      i = j + 1;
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
