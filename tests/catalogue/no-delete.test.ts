/**
 * U-C2 — no DELETE, no history UPDATE, no art_id rewrite under `src/catalogue/**` (AC-6, AC-8, AC-9).
 *
 * Green on the real tree, and shown RED on a planted string for every rule, so the scan is proven able
 * to fail rather than assumed to. U-C4 extends `ROOTS` to `apps/catalogue-admin/**`.
 *
 * Application-layer only: the database itself stops none of this.
 */
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { extractSqlCandidates } from '../../src/journal/append-only';
import { scanSource, scanTree, type ScanRule } from './support/sql-scan';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ROOTS = [join(REPO_ROOT, 'src', 'catalogue')];

describe('the real tree', () => {
  it('src/catalogue/** issues no DELETE, never updates price history and never rewrites an article id', async () => {
    const { files, findings } = await scanTree(ROOTS, REPO_ROOT);
    expect(files).toContain('src/catalogue/categories.ts');
    expect(files).toContain('src/catalogue/products.ts');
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

  it('a planted file in a copy of the tree is found, with its path and line', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'catalogue-scan-'));
    try {
      const tree = join(dir, 'src', 'catalogue');
      await cp(ROOTS[0] as string, tree, { recursive: true });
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
