/**
 * `tools/lint/no-journal-mutation.ts` — PLAN.md §6 U-1's second verification step:
 *
 *   "greps the whole `src/` tree for mutating SQL against journal tables and **fails CI** on a
 *    hit. Prove it works both ways: it must actually fail on a planted violation, not just pass on
 *    clean code. A lint that has never gone red is not known to work."
 *
 * So it is exercised RED first, against planted violations in a temporary tree, and only then
 * green against the real one. A green-only lint test proves the scanner ran, not that it sees
 * anything.
 *
 * The third verification step — "a reviewer's read of the data layer finds no mutating statement"
 * — is a human gate and cannot be a test. What CAN be automated is the fact the reviewer would be
 * confirming, so the last block below asserts it over the whole scanned tree.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_ROOTS, main, scanTree } from '../../tools/lint/no-journal-mutation';
import { JOURNAL_TABLES } from '../../src/journal/append-only';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

const temporaryDirectories: string[] = [];

async function fixture(files: Record<string, string>): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), 'no-journal-mutation-'));
  temporaryDirectories.push(base);
  for (const [name, contents] of Object.entries(files)) {
    const path = join(base, name);
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, contents, 'utf8');
  }
  return base;
}

afterEach(async () => {
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop();
    if (directory !== undefined) await rm(directory, { recursive: true, force: true });
  }
});

describe('RED — the lint fails on a planted violation', () => {
  it('catches an UPDATE of a journal table and reports file, line and rule', async () => {
    const base = await fixture({
      'src/core/finalise.ts': [
        'export async function fixTheTotal(db: Db, id: string) {',
        '  await db.query(`UPDATE journal_transaction SET trans_amnt_in_minor = 0 WHERE id = $1`, [id]);',
        '}',
      ].join('\n'),
    });

    const report = await scanTree(base, ['src']);

    expect(report.filesScanned).toBe(1);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]).toMatchObject({
      file: 'src/core/finalise.ts',
      line: 2,
      rule: 'update',
      table: 'journal_transaction',
    });
    expect(report.findings[0]?.excerpt).toContain('UPDATE journal_transaction');
  });

  it('catches every mutating form, on every protected table', async () => {
    const forms = [
      { rule: 'update', sql: (t: string) => `UPDATE ${t} SET x = 1` },
      { rule: 'delete', sql: (t: string) => `DELETE FROM ${t} WHERE id = $1` },
      { rule: 'truncate', sql: (t: string) => `TRUNCATE ${t}` },
      { rule: 'merge', sql: (t: string) => `MERGE INTO ${t} USING s ON true` },
      { rule: 'drop-table', sql: (t: string) => `DROP TABLE IF EXISTS ${t}` },
      { rule: 'alter-table', sql: (t: string) => `ALTER TABLE ${t} DROP COLUMN x` },
      {
        rule: 'upsert-do-update',
        sql: (t: string) => `INSERT INTO ${t} (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET x = 1`,
      },
    ];

    for (const table of JOURNAL_TABLES) {
      for (const { rule, sql } of forms) {
        const base = await fixture({ 'src/x.ts': `const q = \`${sql(table)}\`;` });
        const report = await scanTree(base, ['src']);
        expect(report.findings.map((f) => f.rule), `${rule} on ${table}`).toContain(rule);
        expect(report.findings.map((f) => f.table), `${rule} on ${table}`).toContain(table);
      }
    }
  });

  /**
   * Layer 3 imports `findJournalMutations` from layer 2, so every layer-2 bypass was automatically
   * a lint bypass — the code review confirmed the lint was silent on all five of its probes. These
   * are those probes, written as source a coder would actually commit.
   */
  it('catches every statement the code review executed, written as real source', async () => {
    const violations = [
      'const a = `UPDATE "public"."journal_event" SET schema_version = 99`;',
      'const b = `DELETE FROM "public"."journal_event"`;',
      'const c = `DELETE FROM "public".journal_event`;',
      'const d = `TRUNCATE TABLE proj_tender_totals, journal_event CASCADE`;',
      'const e = `DROP TABLE IF EXISTS proj_tender_totals, rendered_receipt CASCADE`;',
      'const f = `TRUNCATE public.company, public.journal_event`;',
      'const g = `DROP SCHEMA public CASCADE`;',
      // The `;` lives inside a SQL literal nested in a TS template literal — the exact shape that
      // defeated the old `[^;]` window, and the reason the lint now scans literal by literal.
      'const h = `INSERT INTO journal_event (event_id, payload) VALUES ($1, \'{"note":"a;b"}\'::jsonb)' +
        ' ON CONFLICT (event_id) DO UPDATE SET payload = $2`;',
    ];

    for (const [index, line] of violations.entries()) {
      const base = await fixture({ 'src/x.ts': line });
      const report = await scanTree(base, ['src']);
      expect(report.findings.length, `probe #${index}: ${line.slice(0, 70)}`).toBeGreaterThan(0);
    }
  });

  it('sees a mutation in a plain string and in a schema-qualified or quoted name', async () => {
    const base = await fixture({
      'src/a.ts': "const q = 'DELETE FROM public.journal_event';",
      // The escaped-quote spelling, which is what SQL in a double-quoted JS string looks like.
      'src/b.ts': 'const q = "update \\"journal_transaction\\" set nr = 1";',
    });

    const report = await scanTree(base, ['src']);
    expect(report.findings.map((finding) => finding.file).sort()).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('returns exit code 1 from the CLI when it finds something', async () => {
    const base = await fixture({ 'src/x.ts': 'const q = `DELETE FROM journal_event`;' });
    expect(await main([join(base, 'src')])).toBe(1);
  });

  it('returns exit code 2 rather than a false pass when it scans nothing', async () => {
    expect(await main([join(REPO_ROOT, 'no-such-directory')])).toBe(2);
  });
});

describe('GREEN — the lint does not fire on what the contract allows', () => {
  it('ignores a mutation that only appears in a comment', async () => {
    const base = await fixture({
      'src/x.ts': [
        '// No application code path may UPDATE journal_event or DELETE FROM journal_transaction.',
        '/*',
        ' * DELETE FROM journal_event is exactly what AC-1 forbids.',
        ' */',
        'export const ok = 1;',
      ].join('\n'),
    });

    expect((await scanTree(base, ['src'])).findings).toEqual([]);
  });

  it('ignores appends, reads, row locks and mutation of the derived projections', async () => {
    const base = await fixture({
      'src/x.ts': [
        'const a = `INSERT INTO journal_event (event_id) VALUES ($1) ON CONFLICT (event_id) DO NOTHING`;',
        'const b = `SELECT * FROM journal_transaction WHERE id = $1 FOR UPDATE`;',
        'const c = `SELECT nr FROM journal_transaction t JOIN company c ON true FOR UPDATE OF journal_transaction`;',
        'const d = `DELETE FROM proj_tender_totals WHERE company_id = $1`;',
        'const e = `UPDATE consecutive_number_counter SET next_value = next_value + 1 RETURNING next_value`;',
        'const f = `UPDATE chain_segment SET closed_at = now() WHERE id = $1`;',
        'const g = `UPDATE schema_migrations SET checksum = $1 WHERE version = $2`;',
      ].join('\n'),
    });

    expect((await scanTree(base, ['src'])).findings).toEqual([]);
  });

  it('scans an empty-but-present tree without claiming a pass it did not earn', async () => {
    const base = await fixture({ 'src/.keep': '' });
    const report = await scanTree(base, ['src']);
    expect(report.filesScanned).toBe(0);
    expect(report.findings).toEqual([]);
  });
});

describe("the real tree is clean — the fact a reviewer's read would confirm", () => {
  it('finds no mutating statement anywhere in src/ or db/', async () => {
    const report = await scanTree(REPO_ROOT, DEFAULT_ROOTS);

    expect(report.findings).toEqual([]);
    // A lint that scanned nothing is not a passing lint. Guard the glob, not just the result.
    expect(report.filesScanned).toBeGreaterThan(5);
  });

  it('is clean including the module that DEFINES the patterns — no file is allowlisted', async () => {
    // `append-only.ts` keeps its verb fragments and its table names in separate lists precisely so
    // that it can be scanned like any other file. If someone joins them into a literal, this fails.
    // The count is pinned, not derived: `day-end-events.ts` joined the directory at U-D1 (row 47),
    // so a NEW file here must fail this test until someone confirms the lint covers it clean.
    const report = await scanTree(REPO_ROOT, ['src/journal']);
    expect(report.filesScanned).toBe(3);
    expect(report.findings).toEqual([]);
  });

  it('returns exit code 0 from the CLI against the real tree', async () => {
    expect(await main([])).toBe(0);
  });
});
