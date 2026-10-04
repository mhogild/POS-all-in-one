/**
 * U-C2 — no DELETE, no history UPDATE, no art_id rewrite under `src/catalogue/**` (AC-6, AC-8, AC-9).
 *
 * Green on the real tree, and shown RED on a planted string for every rule, so the scan is proven able
 * to fail rather than assumed to. U-C4 extends the roots to `apps/catalogue-admin/**` (AC-6): it is
 * scanned whenever it exists, so U-C5/U-C6's admin is covered from its first commit.
 *
 * Application-layer only: the database itself stops none of this.
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { extractSqlCandidates } from '../../src/journal/append-only';
import { scanSource, scanTree, type ScanRule } from './support/sql-scan';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CATALOGUE = join(REPO_ROOT, 'src', 'catalogue');

/** `src/catalogue/**` always; `apps/catalogue-admin/**` whenever it exists (U-C4, AC-6). */
function scanRoots(base: string): string[] {
  return [join(base, 'src', 'catalogue'), join(base, 'apps', 'catalogue-admin')].filter((root) => existsSync(root));
}

describe('the real tree', () => {
  it('src/catalogue/** and apps/catalogue-admin/** issue no DELETE, never update price history and never rewrite an article id', async () => {
    const roots = scanRoots(REPO_ROOT);
    expect(roots).toContain(CATALOGUE);
    const { files, findings } = await scanTree(roots, REPO_ROOT);
    expect(files).toContain('src/catalogue/categories.ts');
    expect(files).toContain('src/catalogue/products.ts');
    expect(files).toContain('src/catalogue/till-view.ts');
    expect(files).toContain('src/catalogue/seed.ts');
    if (existsSync(join(REPO_ROOT, 'apps', 'catalogue-admin'))) {
      expect(files.some((f) => f.startsWith('apps/catalogue-admin/'))).toBe(true);
    }
    expect(findings).toEqual([]);
  });

  it('the scan actually sees the service SQL (a scan that reads nothing would be green too)', () => {
    const sample = "await tx.query('UPDATE catalogue_variant SET archived_at = now() WHERE id = $1', [id]);";
    expect(extractSqlCandidates(sample).length).toBeGreaterThan(0);
    expect(scanSource(sample, 'sample.ts')).toEqual([]);
  });
});

describe('planted violations turn it red', () => {
  const plants: readonly (readonly [ScanRule, string])[] = [
    ['DELETE', "await db.query('DELETE FROM catalogue_variant WHERE id = $1', [id]);"],
    ['DELETE', 'await db.query(`delete from catalogue_category where company_id = $1`, [c]);'],
    ['DELETE', "await db.query('TRUNCATE catalogue_product');"],
    ['HISTORY_UPDATE', "await db.query('UPDATE catalogue_variant_price SET amount_incl_minor = $1 WHERE seq = $2', [p, s]);"],
    ['HISTORY_UPDATE', 'await db.query(`UPDATE catalogue_option_price SET amount_incl_minor = 0`);'],
    ['HISTORY_UPDATE', "await db.query('UPDATE public.catalogue_variant_price SET amount_incl_minor = 0');"],
    ['HISTORY_UPDATE', "await db.query('UPDATE ONLY public . catalogue_option_price SET amount_incl_minor = 0');"],
    ['HISTORY_UPDATE', 'await db.query(`UPDATE "catalogue_variant_price" SET amount_incl_minor = 0`);'],
    ['HISTORY_UPDATE', 'await db.query(`UPDATE "public"."catalogue_option_price" SET amount_incl_minor = 0`);'],
    [
      'HISTORY_UPDATE',
      "await db.query('INSERT INTO catalogue_variant_price (company_id, variant_id, amount_incl_minor) VALUES ($1, $2, $3) ON CONFLICT (seq) DO UPDATE SET amount_incl_minor = 0');",
    ],
    ['ARTID_REWRITE', "await db.query('UPDATE catalogue_variant SET art_id = $1 WHERE id = $2', [a, id]);"],
    ['ARTID_REWRITE', 'await db.query(`UPDATE catalogue_category SET name = $1, art_group_id = $2 WHERE id = $3`, [n, g, id]);'],
    ['ARTID_REWRITE', "await db.query('UPDATE catalogue_modifier_option SET art_id = $1 WHERE id = $2', [a, id]);"],
    ['DYNAMIC_SET', 'await db.query(`UPDATE catalogue_variant SET ${column} = $1 WHERE id = $2`, [v, id]);'],
    ['DYNAMIC_SET', 'await db.query(`UPDATE ${table} SET ${column} = $1 WHERE id = $2`, [v, id]);'],
  ];

  for (const [rule, source] of plants) {
    it(`${rule}: ${source.slice(0, 70)}`, () => {
      expect(scanSource(source, 'planted.ts').map((f) => f.rule)).toContain(rule);
    });
  }

  it('comments are not flagged (an honest "we never DELETE" comment stays green)', () => {
    const source = '// we never DELETE here\n/* nor UPDATE catalogue_variant_price, nor SET art_id */\nconst x = 1;';
    expect(scanSource(source, 'commented.ts')).toEqual([]);
  });

  it('English prose containing "set" is not a dynamic SET', () => {
    expect(scanSource("throw new Error('list is not exactly the active set');", 'p.ts')).toEqual([]);
  });

  it('a WHERE on art_id is not a rewrite', () => {
    expect(scanSource("db.query('UPDATE catalogue_variant SET archived_at = now() WHERE art_id = $1')", 'w.ts')).toEqual([]);
  });

  it('apps/catalogue-admin/** is scanned when it exists, and a planted DELETE there is found (AC-6, U-C4)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'catalogue-scan-admin-'));
    try {
      await cp(CATALOGUE, join(dir, 'src', 'catalogue'), { recursive: true });
      expect(scanRoots(dir)).toEqual([join(dir, 'src', 'catalogue')]);
      const admin = join(dir, 'apps', 'catalogue-admin', 'pages');
      await mkdir(admin, { recursive: true });
      await writeFile(join(admin, 'planted.ts'), "export const q = 'DELETE FROM catalogue_category WHERE id = $1';\n");
      expect(scanRoots(dir)).toEqual([join(dir, 'src', 'catalogue'), join(dir, 'apps', 'catalogue-admin')]);
      const { findings } = await scanTree(scanRoots(dir), dir);
      expect(findings).toEqual([
        expect.objectContaining({ file: 'apps/catalogue-admin/pages/planted.ts', line: 1, rule: 'DELETE' }),
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('a planted file in a copy of the tree is found, with its path and line', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'catalogue-scan-'));
    try {
      const tree = join(dir, 'src', 'catalogue');
      await cp(CATALOGUE, tree, { recursive: true });
      await writeFile(join(tree, 'nested-planted.ts'), "\n\nexport const q = 'DELETE FROM catalogue_variant';\n");
      const { findings } = await scanTree([tree], dir);
      expect(findings).toEqual([
        expect.objectContaining({ file: 'src/catalogue/nested-planted.ts', line: 3, rule: 'DELETE' }),
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
