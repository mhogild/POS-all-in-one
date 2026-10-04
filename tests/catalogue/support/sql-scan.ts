/**
 * Catalogue source scan — item 3, build unit U-C2 (AC-6, AC-8, AC-9). Not a test file.
 *
 * Scans the SQL CANDIDATES (every string and template literal, comments skipped) of each `.ts` file
 * under the given roots, using the journal lint's own extractor so the two scans agree on what a
 * candidate is. Rules:
 *
 *   DELETE          no `DELETE` or `TRUNCATE` anywhere (AC-6: archive, never delete).
 *   HISTORY_UPDATE  no `UPDATE catalogue_variant_price` / `catalogue_option_price` (also `ONLY`,
 *                   `public.`-qualified and double-quoted spellings), and no
 *                   `ON CONFLICT … DO UPDATE` on either (AC-8: history is append-only).
 *   ARTID_REWRITE   no `SET` clause that names `art_id` or `art_group_id` (AC-9: ids never change).
 *   DYNAMIC_SET     no `UPDATE … SET ${…}` (a candidate that is `UPDATE … SET` or a bare `SET`,
 *                   followed by an interpolation) — the shape that would hide an `art_id` rewrite.
 *
 * This is APPLICATION-LAYER enforcement only. Nothing in the database stops an UPDATE or DELETE on
 * these tables; never describe them as DB-protected.
 *
 * Limits, stated: a text scan, not a parser. SQL assembled across several literals, or a column name
 * interpolated after the first one in a SET list, is only seen piece by piece. Case-insensitive on
 * purpose, so an English developer message saying "delete" is flagged too: reword it.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { extractSqlCandidates } from '../../../src/journal/append-only';

export type ScanRule = 'DELETE' | 'HISTORY_UPDATE' | 'ARTID_REWRITE' | 'DYNAMIC_SET';

export interface ScanFinding {
  readonly file: string;
  readonly line: number;
  readonly rule: ScanRule;
  readonly excerpt: string;
}

const HISTORY_TABLE = /\bcatalogue_(?:variant|option)_price\b/i;
const SET_CLAUSE = /\bSET\b([\s\S]*?)(?=\bWHERE\b|\bFROM\b|\bRETURNING\b|$)/gi;

function rulesFor(text: string): ScanRule[] {
  const hits: ScanRule[] = [];
  if (/\b(?:DELETE|TRUNCATE)\b/i.test(text)) hits.push('DELETE');
  if (
    /\bUPDATE\s+(?:ONLY\s+)?(?:"?public"?\s*\.\s*)?"?catalogue_(?:variant|option)_price\b/i.test(text) ||
    (HISTORY_TABLE.test(text) && /\bDO\s+UPDATE\b/i.test(text))
  ) {
    hits.push('HISTORY_UPDATE');
  }
  for (const match of text.matchAll(SET_CLAUSE)) {
    if (/\bart_(?:group_)?id\b/i.test(match[1] ?? '')) {
      hits.push('ARTID_REWRITE');
      break;
    }
  }
  if (/\bUPDATE\b[\s\S]*\bSET\s*$/i.test(text) || /^\s*SET\s*$/i.test(text)) hits.push('DYNAMIC_SET');
  return hits;
}

/** Findings for one source text. `file` is only a label. */
export function scanSource(source: string, file: string): ScanFinding[] {
  const findings: ScanFinding[] = [];
  for (const candidate of extractSqlCandidates(source)) {
    for (const rule of rulesFor(candidate.text)) {
      findings.push({
        file,
        line: source.slice(0, candidate.offset).split('\n').length,
        rule,
        excerpt: candidate.text.replace(/\s+/g, ' ').trim().slice(0, 120),
      });
    }
  }
  return findings;
}

async function tsFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const out: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await tsFiles(full)));
    else if (entry.isFile() && entry.name.endsWith('.ts')) out.push(full);
  }
  return out.sort();
}

/** Scans every `.ts` file under each root. Returns the findings and the files scanned. */
export async function scanTree(roots: readonly string[], base: string): Promise<{ files: string[]; findings: ScanFinding[] }> {
  const files: string[] = [];
  const findings: ScanFinding[] = [];
  for (const root of roots) {
    for (const file of await tsFiles(root)) {
      const label = relative(base, file).split('\\').join('/');
      files.push(label);
      findings.push(...scanSource(await readFile(file, 'utf8'), label));
    }
  }
  return { files, findings };
}
