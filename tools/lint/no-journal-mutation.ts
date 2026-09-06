/**
 * `no-journal-mutation` — the static half of AC-1's enforcement (PLAN.md §6 U-1).
 *
 *   "`tools/lint/no-journal-mutation.ts` greps the whole `src/` tree for mutating SQL against
 *    journal tables and **fails CI** on a hit."
 *
 * This is layer 3 of three (see `src/journal/append-only.ts`). Layer 1 is the repository's API
 * shape; layer 2 is the runtime guard. This layer exists to catch the case neither of those can:
 * code that never goes through the repository and never wraps its `Db`.
 *
 * IT SHARES THE PATTERNS RATHER THAN RESTATING THEM. `findJournalMutations` and `JOURNAL_TABLES`
 * are imported from `src/journal/append-only.ts`, so the lint and the runtime guard cannot drift
 * into disagreeing about what a mutation is.
 *
 * NO FILE IS ALLOWLISTED, INCLUDING THE MODULE THAT DEFINES THE PATTERNS. `append-only.ts` keeps
 * its verb fragments and its table names in separate lists and joins them at runtime, so the text
 * this lint hunts for never appears in it. An allowlist would be a hole, and holes get widened.
 *
 * WHAT IT DELIBERATELY DOES NOT SCAN. `db/migrations/*.sql` is not scanned: a future migration may
 * legitimately need `ALTER TABLE journal_event ADD COLUMN`, which is a schema change under review,
 * not an application code path rewriting a recorded row. AC-1 is about the latter.
 *
 * LIMITS, STATED. This is a text scan, not a parser. SQL assembled from fragments at runtime, or
 * sent from outside these trees, is invisible to it. That is exactly why it is one layer of three
 * and not the whole guarantee.
 *
 * Run: `npm run lint:append-only` (also runs in CI, and `tests/journal/lint.test.ts` runs the same
 * scan over the real trees plus a planted violation, so the red path is proven, not assumed).
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  extractSqlCandidates,
  findJournalMutations,
  JOURNAL_TABLES,
  KNOWN_LIMITS,
} from '../../src/journal/append-only';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** The trees a code path can live in. `db/` is here because the migration runner is data layer. */
export const DEFAULT_ROOTS = ['src', 'db'] as const;

const SOURCE_EXTENSIONS = ['.ts', '.mts', '.cts'] as const;
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', '.git']);

export interface Finding {
  /** Repo-relative, forward-slashed, so the message is identical on Windows and on the runner. */
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly table: string;
  readonly excerpt: string;
}

export interface ScanReport {
  readonly filesScanned: number;
  readonly findings: readonly Finding[];
}

async function collectSourceFiles(directory: string, into: string[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return; // A root that does not exist contributes nothing; `filesScanned` reports the truth.
  }
  for (const entry of entries) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) await collectSourceFiles(full, into);
      continue;
    }
    if (SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension))) into.push(full);
  }
}

/** 1-based line and column for a character offset. */
function positionOf(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text[i] === '\n') {
      line += 1;
      lastNewline = i;
    }
  }
  return { line, column: offset - lastNewline };
}

/**
 * Scan one or more trees. Exported so tests can point it at a fixture directory containing a
 * PLANTED violation — a lint that has only ever been green is not known to work.
 */
export async function scanTree(
  base: string,
  roots: readonly string[] = DEFAULT_ROOTS,
): Promise<ScanReport> {
  const files: string[] = [];
  for (const root of roots) await collectSourceFiles(resolve(base, root), files);
  files.sort();

  const findings: Finding[] = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    // One literal at a time, each scanned as SQL. `extractSqlCandidates` explains why the whole
    // file cannot be scanned as one blob without reopening the upsert bypass.
    for (const candidate of extractSqlCandidates(source)) {
      for (const mutation of findJournalMutations(candidate.text)) {
        const { line, column } = positionOf(source, candidate.offset + mutation.offset);
        findings.push({
          file: relative(base, file).split(sep).join('/'),
          line,
          column,
          rule: mutation.rule,
          table: mutation.target,
          excerpt: mutation.excerpt,
        });
      }
    }
  }
  return { filesScanned: files.length, findings };
}

function render(report: ScanReport, roots: readonly string[]): string[] {
  const lines: string[] = [];
  for (const finding of report.findings) {
    lines.push(
      `  ${finding.file}:${finding.line}:${finding.column}  [${finding.rule}] ` +
        `mutating SQL against journal table "${finding.table}"\n      ${finding.excerpt}`,
    );
  }
  if (report.findings.length > 0) {
    lines.unshift(
      `no-journal-mutation: ${report.findings.length} violation(s) of AC-1 — no application code ` +
        `path may UPDATE or DELETE a journal row (J-14 stk. 2).\n` +
        `Protected tables: ${JOURNAL_TABLES.join(', ')}.\n`,
    );
    lines.push(
      `\nAppending is the only write. If you believe this unit cannot be built without a mutating ` +
        `path, that is an escalation to the tech-lead, not a change to this lint.`,
    );
  } else {
    lines.push(
      `no-journal-mutation: clean — ${report.filesScanned} file(s) in ${roots.join(', ')}, ` +
        `0 mutating statements against ${JOURNAL_TABLES.length} protected journal tables.`,
    );
    // A clean run must not read as a proof. This lint is a net over SQL TEXT; the guarantee AC-1
    // rests on is the repository exposing no mutating function at all. Printing what is NOT
    // covered, every run, is the cheapest place to keep that honest — a green line with no
    // caveat is how "the lint passed" turns into "it cannot happen".
    lines.push(
      `  Not covered by this scan (see src/journal/append-only.ts KNOWN_LIMITS):\n` +
        KNOWN_LIMITS.map((limit) => `    · ${limit}`).join('\n') +
        `\n  The guarantee is carried by the repository's shape, not by this scan.`,
    );
  }
  return lines;
}

export async function main(argv: readonly string[] = []): Promise<number> {
  const roots = argv.length > 0 ? argv : DEFAULT_ROOTS;
  const report = await scanTree(REPO_ROOT, roots);

  // A lint that scanned nothing is not a passing lint — it is a broken path pretending to be one.
  if (report.filesScanned === 0) {
    process.stderr.write(
      `no-journal-mutation: scanned 0 files under ${roots.join(', ')}. Refusing to report a pass.\n`,
    );
    return 2;
  }

  const output = render(report, roots).join('\n');
  if (report.findings.length > 0) {
    process.stderr.write(`${output}\n`);
    return 1;
  }
  process.stdout.write(`${output}\n`);
  return 0;
}

const invokedDirectly =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (invokedDirectly) {
  process.exitCode = await main(process.argv.slice(2));
}
