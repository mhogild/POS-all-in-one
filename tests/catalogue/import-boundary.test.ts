/**
 * U-C4 — AC-17: the import boundary around the catalogue, and the barrel's surface (DC-9).
 *
 * Three rules, checked for every file under `src/` and `apps/`:
 *
 *   1. CORE NEVER SEES THE CATALOGUE. No file under `src/core/`, `src/journal/` or `src/receipt/`
 *      reaches `src/catalogue/`, directly or transitively — type-only imports INCLUDED, because a
 *      type dependency is still a dependency of the sale path on the catalogue.
 *   2. THE CATALOGUE'S ALLOW-LIST (PLAN §2.4, D-167). Every DIRECT import of a file under
 *      `src/catalogue/` (type-only included) is one of: `src/contract/types`, `src/core/tax`,
 *      `src/core/money`, `src/format/**`, `src/db/port`, a `node:*` builtin, or another
 *      `src/catalogue/` file. Anything else fails, packages included: an allow-list, not a deny-list.
 *      As a second belt, nothing the catalogue loads AT RUNTIME may reach a WRITE PATH (below).
 *   3. THE ADMIN CANNOT SELL. Nothing under `apps/catalogue-admin/` (when it exists) imports a WRITE
 *      PATH directly (type-only included), or loads one at runtime transitively.
 *
 * WRITE PATHS (D-107's intent, narrowed by DC-17): the modules that sell, refund, correct or append to
 * the journal: `src/core/finalise*`, `src/core/correction*`, any file that exports
 * `recordCorrection`, and `src/journal/repository.ts`. NOT write paths, and allowed:
 * `src/journal/append-only.ts` (the guard; it holds `JOURNAL_TABLES`) and `src/db/role-check.ts`. The
 * admin's prescribed boot (`createPGliteDriver` -> `migrate` -> `seedCafeProve`) loads both through
 * `db/migrate.ts` and `src/db/port.ts`; before DC-17 the rule said "`src/journal/**`" and would have
 * refused that boot.
 *
 * "At runtime" = the transitive walk follows VALUE edges only: `import type` / `export type` are
 * erased by the compiler (`verbatimModuleSyntax`) and load nothing. This matters on today's tree:
 * every catalogue module imports `src/db/port` as `import type { Db }`, while `port.ts`'s `createDb`
 * dynamically imports `role-check.ts`, which imports `src/journal/append-only.ts`. The catalogue never
 * loads that path; counting the type edge would make the allow-listed `src/db/port` a violation.
 * Dynamic `import()` IS a value edge.
 *
 * Checked files are those under `src/` and `apps/` only: `tests/` legitimately crosses these lines
 * (e.g. `names.test.ts` drives the real receipt renderer for its parity check). The WALK, however,
 * follows a reached file wherever it lives (e.g. `db/migrate.ts`), so a hop outside the scope is not a
 * blind spot. Every rule is shown RED on a planted import in a temporary copy of the tree.
 *
 * Parsing (F-2): the TypeScript compiler's own parser (`ts.createSourceFile`), so comments, strings,
 * regex literals and missing semicolons cannot fool it. Limit, stated: only LITERAL specifiers are seen;
 * a computed `import(name)` is invisible to it.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { extractSqlCandidates, JOURNAL_TABLES } from '../../src/journal/append-only';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCOPES = ['src', 'apps'] as const;
const SOURCE_EXT = /\.(?:ts|tsx|mts|cts)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);

// ── The graph ─────────────────────────────────────────────────────────────────────────────────────

interface Specifier { readonly spec: string; readonly typeOnly: boolean }

function parse(file: string, source: string): ts.SourceFile {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
}

/**
 * Every literal module specifier in the file, read from the TypeScript AST (F-2): import and export
 * declarations, `import x = require('…')`, `import('…')`, `require('…')` and `import('…')` TYPES.
 *
 * Type-only means ERASED: `import type …`, `export type … from`, and `typeof import('…')` in a type.
 * `import { type A } from 'x'` is NOT erased: under `verbatimModuleSyntax` it is emitted as
 * `import {} from 'x'`, which still loads the module, so a mixed or all-inline-type import is a VALUE
 * edge. A specifier imported both ways counts as a value.
 */
function importSpecifiers(source: string, file = 'source.ts'): Specifier[] {
  const found = new Map<string, boolean>();
  const add = (spec: string, typeOnly: boolean): void => {
    found.set(spec, (found.get(spec) ?? true) && typeOnly);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node.moduleSpecifier.text, node.importClause?.isTypeOnly === true);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node.moduleSpecifier.text, node.isTypeOnly);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression)
    ) {
      add(node.moduleReference.expression.text, node.isTypeOnly);
    } else if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      if ((isImport || isRequire) && first !== undefined && ts.isStringLiteralLike(first)) add(first.text, false);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      add(node.argument.literal.text, true);
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(file, source));
  return [...found].map(([spec, typeOnly]) => ({ spec, typeOnly }));
}

const isExported = (node: ts.Node): boolean =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** The file exports a binding named `recordCorrection` (declared here or re-exported by name). */
function exportsRecordCorrection(source: string, file: string): boolean {
  for (const st of parse(file, source).statements) {
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && isExported(st) && st.name?.text === 'recordCorrection') return true;
    if (ts.isVariableStatement(st) && isExported(st)) {
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === 'recordCorrection') return true;
    }
    if (ts.isExportDeclaration(st) && st.exportClause !== undefined && ts.isNamedExports(st.exportClause)) {
      if (st.exportClause.elements.some((e) => e.name.text === 'recordCorrection')) return true;
    }
  }
  return false;
}

/**
 * The file holds SQL that mutates a journal table (DC-18): `INSERT INTO t`, `UPDATE t` or `DELETE FROM t`
 * for any `t` in `JOURNAL_TABLES`, read from its string and template literals with comments skipped —
 * the journal lint's own extractor, so the two agree on what a SQL candidate is. Derived, not listed:
 * a new writer is caught without editing this test.
 */
const JOURNAL_MUTATION = new RegExp(
  String.raw`\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:ONLY\s+)?(?:"?public"?\s*\.\s*)?"?(?:${JOURNAL_TABLES.join('|')})"?\b`,
  'i',
);
function writesJournal(source: string): boolean {
  return extractSqlCandidates(source).some((c) => JOURNAL_MUTATION.test(c.text));
}

type Target =
  | { readonly kind: 'file'; readonly path: string; readonly typeOnly: boolean }
  | { readonly kind: 'external'; readonly id: string; readonly typeOnly: boolean }
  | { readonly kind: 'unresolved'; readonly spec: string; readonly typeOnly: boolean };

const posix = (root: string, path: string): string => relative(root, path).split('\\').join('/');

function resolveSpecifier(root: string, fromFile: string, { spec, typeOnly }: Specifier): Target {
  if (!spec.startsWith('.')) return { kind: 'external', id: spec, typeOnly };
  const base = resolve(join(root, dirname(fromFile)), spec);
  const stem = base.replace(/\.(?:js|mjs|cjs|jsx)$/, '');
  const candidates = [base, `${stem}.ts`, `${stem}.tsx`, `${stem}.mts`, `${stem}.cts`, join(base, 'index.ts'), join(base, 'index.tsx')];
  for (const candidate of candidates) {
    if (SOURCE_EXT.test(candidate) && existsSync(candidate) && statSync(candidate).isFile()) {
      return { kind: 'file', path: posix(root, candidate), typeOnly };
    }
  }
  // A non-code file (`./styles.css`, `./key.json`): a leaf, named by its path. Under src/catalogue it
  // is outside the allow-list like any other non-`node:` leaf.
  if (existsSync(base) && statSync(base).isFile()) return { kind: 'external', id: posix(root, base), typeOnly };
  return { kind: 'unresolved', spec, typeOnly };
}

interface Graph {
  /** The CHECKED files: everything under `src/` and `apps/`. */
  readonly files: readonly string[];
  /** Edges of every parsed file: the checked ones and every file they reach, wherever it lives. */
  readonly edges: ReadonlyMap<string, readonly Target[]>;
  /** Parsed files that export `recordCorrection` (a write path wherever it lives). */
  readonly correctionExporters: ReadonlySet<string>;
  /** Parsed files whose SQL mutates a journal table (DC-18). */
  readonly journalWriters: ReadonlySet<string>;
}

function walk(root: string, dir: string, out: string[]): void {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(root, rel, out);
    } else if (entry.isFile() && SOURCE_EXT.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      out.push(rel);
    }
  }
}

async function buildGraph(root: string): Promise<Graph> {
  const files: string[] = [];
  for (const scope of SCOPES) if (existsSync(join(root, scope))) walk(root, scope, files);
  files.sort();
  const edges = new Map<string, Target[]>();
  const correctionExporters = new Set<string>();
  const journalWriters = new Set<string>();
  const queue = [...files];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (edges.has(file)) continue;
    const source = await readFile(join(root, file), 'utf8');
    if (exportsRecordCorrection(source, file)) correctionExporters.add(file);
    if (writesJournal(source)) journalWriters.add(file);
    const targets = importSpecifiers(source, file).map((s) => resolveSpecifier(root, file, s));
    edges.set(file, targets);
    for (const t of targets) if (t.kind === 'file' && !edges.has(t.path)) queue.push(t.path);
  }
  return { files, edges, correctionExporters, journalWriters };
}

/**
 * Every file reachable from `start` (excluding `start`), with the chain that first reached it.
 * `runtime` follows value edges only (type-only imports load nothing).
 */
function reach(graph: Graph, start: string, mode: 'all' | 'runtime'): Map<string, string[]> {
  const seen = new Map<string, string[]>([[start, [start]]]);
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.shift()!;
    for (const target of graph.edges.get(file) ?? []) {
      if (target.kind !== 'file' || seen.has(target.path) || (mode === 'runtime' && target.typeOnly)) continue;
      seen.set(target.path, [...seen.get(file)!, target.path]);
      queue.push(target.path);
    }
  }
  seen.delete(start);
  return seen;
}

// ── The rules ─────────────────────────────────────────────────────────────────────────────────────

const ALLOWED_FILES = new Set(['src/contract/types.ts', 'src/core/tax.ts', 'src/core/money.ts', 'src/db/port.ts']);
const isCatalogue = (p: string): boolean => p.startsWith('src/catalogue/');
const isCoreSide = (p: string): boolean => /^src\/(?:core|journal|receipt)\//.test(p);
const isAdmin = (p: string): boolean => p.startsWith('apps/catalogue-admin/');

/**
 * WRITE PATHS (D-107; DC-17, superseded in its list by DC-18). The admin and the catalogue must never
 * load anything that sells, refunds, corrects, numbers, signs or appends to the journal.
 *
 *  * Named: `src/core/finalise*`, `src/core/correction*` and `src/journal/repository.ts`.
 *  * Any file exporting `recordCorrection` (D-107: exposing it before item 5's PIN is an S-1 stop).
 *  * DERIVED: any file whose SQL mutates a `JOURNAL_TABLES` table (e.g. `src/receipt/store.ts`).
 *  * `src/numbering/counter-allocator.ts`: allocating burns a consecutive number (momsbek. § 64).
 *  * Everything under `src/signing/` except `port.ts`: key stores, private-key providers, the signing
 *    driver and the chain verifier all touch key material or sign. `port.ts` is interfaces plus two
 *    error classes; it imports nothing and touches no key (pinned by a real-tree test below).
 *
 * Deliberately NOT write paths: `src/journal/append-only.ts` (the guard) and `src/db/role-check.ts`,
 * which U-C5's boot (`createPGliteDriver` -> `migrate` -> `seedCafeProve`) loads.
 */
const WRITE_PATH_PREFIXES = ['src/core/finalise', 'src/core/correction', 'src/signing/'] as const;
const WRITE_PATH_FILES = ['src/journal/repository.ts', 'src/numbering/counter-allocator.ts'] as const;
const NOT_WRITE_PATHS = ['src/signing/port.ts'] as const;
const isWritePath = (graph: Graph, p: string): boolean =>
  !(NOT_WRITE_PATHS as readonly string[]).includes(p) &&
  (WRITE_PATH_PREFIXES.some((prefix) => p.startsWith(prefix)) ||
    (WRITE_PATH_FILES as readonly string[]).includes(p) ||
    graph.correctionExporters.has(p) ||
    graph.journalWriters.has(p));

function allowedForCatalogue(target: Target): boolean {
  if (target.kind === 'external') return target.id.startsWith('node:');
  if (target.kind === 'unresolved') return false;
  return isCatalogue(target.path) || ALLOWED_FILES.has(target.path) || target.path.startsWith('src/format/');
}

function describeTarget(target: Target): string {
  return target.kind === 'file' ? target.path : target.kind === 'external' ? target.id : `unresolved ${target.spec}`;
}

type Rule = 'CORE_REACHES_CATALOGUE' | 'CATALOGUE_ALLOW_LIST' | 'CATALOGUE_REACHES_SALE_PATH' | 'ADMIN_REACHES_SALE_PATH';
interface Violation { readonly rule: Rule; readonly detail: string }

function violations(graph: Graph): Violation[] {
  const out: Violation[] = [];
  for (const file of graph.files) {
    const direct = graph.edges.get(file) ?? [];
    if (isCoreSide(file)) {
      for (const [hit, chain] of reach(graph, file, 'all')) {
        if (isCatalogue(hit)) out.push({ rule: 'CORE_REACHES_CATALOGUE', detail: chain.join(' -> ') });
      }
    }
    if (isCatalogue(file)) {
      for (const target of direct) {
        if (!allowedForCatalogue(target)) out.push({ rule: 'CATALOGUE_ALLOW_LIST', detail: `${file} -> ${describeTarget(target)}` });
      }
      for (const [hit, chain] of reach(graph, file, 'runtime')) {
        if (isWritePath(graph, hit)) out.push({ rule: 'CATALOGUE_REACHES_SALE_PATH', detail: chain.join(' -> ') });
      }
    }
    if (isAdmin(file)) {
      const hits = new Map<string, string[]>(reach(graph, file, 'runtime'));
      for (const t of direct) if (t.kind === 'file' && !hits.has(t.path)) hits.set(t.path, [file, t.path]);
      for (const [hit, chain] of hits) {
        if (isWritePath(graph, hit)) out.push({ rule: 'ADMIN_REACHES_SALE_PATH', detail: chain.join(' -> ') });
      }
    }
  }
  return out;
}

// ── Tests ─────────────────────────────────────────────────────────────────────────────────────────

describe('the real tree', () => {
  it('has no boundary violation', async () => {
    expect(violations(await buildGraph(REPO_ROOT))).toEqual([]);
  });

  it('the scan actually sees the graph (an empty graph would also be green)', async () => {
    const graph = await buildGraph(REPO_ROOT);
    expect(graph.files).toContain('src/catalogue/index.ts');
    expect(graph.files).toContain('src/core/finalise.ts');
    const finaliseReaches = reach(graph, 'src/core/finalise.ts', 'runtime');
    expect(finaliseReaches.has('src/journal/repository.ts')).toBe(true);
    expect(finaliseReaches.has('src/receipt/render.ts')).toBe(true);
    // The barrel reaches every catalogue module, and core/tax through vat.ts, at runtime.
    const barrelReaches = reach(graph, 'src/catalogue/index.ts', 'runtime');
    for (const m of ['till-view', 'articles', 'seed', 'products', 'modifiers', 'selection', 'vat', 'categories']) {
      expect(barrelReaches.has(`src/catalogue/${m}.ts`), m).toBe(true);
    }
    expect(barrelReaches.has('src/core/tax.ts')).toBe(true);
    // The catalogue's edge to the port is type-only (see the header), and the walk does see it.
    expect(graph.edges.get('src/catalogue/till-view.ts')).toContainEqual({ kind: 'file', path: 'src/db/port.ts', typeOnly: true });
    // No unresolved relative import anywhere (an unresolved edge would be a blind spot).
    const unresolved = [...graph.edges].flatMap(([file, targets]) => targets.filter((t) => t.kind === 'unresolved').map((t) => `${file}: ${describeTarget(t)}`));
    expect(unresolved).toEqual([]);
  });

  it('reads every import form, tells type-only from value, and ignores imports inside comments and strings', () => {
    const source = [
      "import type { A } from './a';",
      'import {',
      '  b,',
      "} from '../b.js';",
      "import { type C1, c } from './c';",
      "export * from './d';",
      "export type { E } from './e-types';",
      "import './e';",
      "const f = await import('./f');",
      "import type { G } from './g';",
      "import { g } from './g';",
      "// import { x } from './commented';",
      "/* import y from './block'; */",
      "const s = 'not an import from ./h';",
      "import { type T1, type T2 } from './inline-types';",
      "export { type X } from './inline-export';",
      "import type from './default-named-type';",
      "type L = typeof import('./type-query');",
      "const r = require('./req');",
      "const re = /'/; import { q } from './after-regex'",
    ].join('\n');
    expect(importSpecifiers(source).sort((x, y) => x.spec.localeCompare(y.spec))).toEqual([
      { spec: '../b.js', typeOnly: false },
      { spec: './a', typeOnly: true },
      { spec: './after-regex', typeOnly: false },
      { spec: './c', typeOnly: false },
      { spec: './d', typeOnly: false },
      { spec: './default-named-type', typeOnly: false },
      { spec: './e', typeOnly: false },
      { spec: './e-types', typeOnly: true },
      { spec: './f', typeOnly: false },
      { spec: './g', typeOnly: false },
      { spec: './inline-export', typeOnly: false },
      { spec: './inline-types', typeOnly: false },
      { spec: './req', typeOnly: false },
      { spec: './type-query', typeOnly: true },
    ]);
  });
});

describe('planted imports turn it red', () => {
  async function withPlants(plants: Readonly<Record<string, string>>): Promise<Violation[]> {
    const dir = await mkdtemp(join(tmpdir(), 'catalogue-boundary-'));
    try {
      await cp(join(REPO_ROOT, 'src'), join(dir, 'src'), { recursive: true });
      await cp(join(REPO_ROOT, 'db'), join(dir, 'db'), { recursive: true });
      for (const [path, text] of Object.entries(plants)) {
        await mkdir(dirname(join(dir, path)), { recursive: true });
        await writeFile(join(dir, path), text);
      }
      return violations(await buildGraph(dir));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it('the copied tree is green before planting (so a red below is the plant)', async () => {
    expect(await withPlants({})).toEqual([]);
  });

  it('src/core -> src/catalogue, directly', async () => {
    const found = await withPlants({ 'src/core/planted.ts': "import { getTillView } from '../catalogue/till-view';\nexport const x = getTillView;\n" });
    expect(found).toContainEqual({ rule: 'CORE_REACHES_CATALOGUE', detail: 'src/core/planted.ts -> src/catalogue/till-view.ts' });
  });

  it('src/receipt -> src/catalogue, transitively through an innocent file, by a TYPE-only import', async () => {
    const found = await withPlants({
      'src/receipt/planted.ts': "export type { Y } from '../format/planted-hop';\n",
      'src/format/planted-hop.ts': "import type { TillView } from '../catalogue/types';\nexport type Y = TillView;\n",
    });
    expect(found).toContainEqual({
      rule: 'CORE_REACHES_CATALOGUE',
      detail: 'src/receipt/planted.ts -> src/format/planted-hop.ts -> src/catalogue/types.ts',
    });
  });

  it('src/journal -> src/catalogue via a dynamic import', async () => {
    const found = await withPlants({ 'src/journal/planted.ts': "export const m = () => import('../catalogue/index');\n" });
    expect(found).toContainEqual({ rule: 'CORE_REACHES_CATALOGUE', detail: 'src/journal/planted.ts -> src/catalogue/index.ts' });
  });

  it('src/catalogue -> src/core/finalise is outside the allow-list', async () => {
    const found = await withPlants({ 'src/catalogue/planted.ts': "import { finaliseSale } from '../core/finalise';\nexport const f = finaliseSale;\n" });
    expect(found).toContainEqual({ rule: 'CATALOGUE_ALLOW_LIST', detail: 'src/catalogue/planted.ts -> src/core/finalise.ts' });
    expect(found.map((v) => v.rule)).toContain('CATALOGUE_REACHES_SALE_PATH');
  });

  it('src/catalogue -> src/receipt/render is outside the allow-list, even type-only', async () => {
    const found = await withPlants({ 'src/catalogue/planted.ts': "import type { ReceiptSource } from '../receipt/render';\nexport type R = ReceiptSource;\n" });
    expect(found).toContainEqual({ rule: 'CATALOGUE_ALLOW_LIST', detail: 'src/catalogue/planted.ts -> src/receipt/render.ts' });
  });

  it('src/catalogue -> an unlisted module that is NOT on the sale path is still refused (an allow-list, not a deny-list)', async () => {
    const found = await withPlants({
      'src/catalogue/planted.ts':
        "import { SigningKeyNotFoundError } from '../signing/port';\nimport pg from 'pg';\nimport { readFile } from 'node:fs/promises';\nexport const a = [SigningKeyNotFoundError, pg, readFile];\n",
    });
    expect(found).toContainEqual({ rule: 'CATALOGUE_ALLOW_LIST', detail: 'src/catalogue/planted.ts -> src/signing/port.ts' });
    // Not a write path (DC-18): refused by the allow-list alone.
    expect(found.filter((v) => v.rule === 'CATALOGUE_REACHES_SALE_PATH')).toEqual([]);
    expect(found).toContainEqual({ rule: 'CATALOGUE_ALLOW_LIST', detail: 'src/catalogue/planted.ts -> pg' });
    expect(found.filter((v) => v.detail.includes('node:fs'))).toEqual([]);
  });

  it('a runtime sale-path reach through an ALLOWED module is caught too', async () => {
    const found = await withPlants({
      'src/format/planted-leak.ts': "export * from '../journal/repository';\n",
      'src/catalogue/planted.ts': "export * from '../format/planted-leak';\n",
    });
    expect(found).toContainEqual({
      rule: 'CATALOGUE_REACHES_SALE_PATH',
      detail: 'src/catalogue/planted.ts -> src/format/planted-leak.ts -> src/journal/repository.ts',
    });
  });

  it('apps/catalogue-admin -> the sale path: directly, type-only, and through a hop; the barrel alone is fine', async () => {
    const found = await withPlants({
      'apps/catalogue-admin/main.ts':
        "import { getTillView } from '../../src/catalogue/index';\nimport { append } from '../../src/journal/repository';\nexport const a = [getTillView, append];\n",
      'apps/catalogue-admin/types.ts': "import type { FinaliseSaleInput } from '../../src/core/finalise';\nexport type F = FinaliseSaleInput;\n",
      'apps/catalogue-admin/routes.ts': "export { h } from './hop';\n",
      'apps/catalogue-admin/hop.ts': "import { recordCorrection } from '../../src/core/correction';\nexport const h = recordCorrection;\n",
      'apps/catalogue-admin/ok.ts': "import { getTillView, seedCafeProve } from '../../src/catalogue/index';\nexport const ok = [getTillView, seedCafeProve];\n",
    });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/main.ts -> src/journal/repository.ts' });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/types.ts -> src/core/finalise.ts' });
    expect(found).toContainEqual({
      rule: 'ADMIN_REACHES_SALE_PATH',
      detail: 'apps/catalogue-admin/routes.ts -> apps/catalogue-admin/hop.ts -> src/core/correction.ts',
    });
    expect(found.filter((v) => v.detail.startsWith('apps/catalogue-admin/ok.ts'))).toEqual([]);
  });
});

describe('DC-17 · write paths only: the guard is reachable, the writers are not', () => {
  async function plant(plants: Readonly<Record<string, string>>): Promise<Violation[]> {
    const dir = await mkdtemp(join(tmpdir(), 'catalogue-boundary-dc17-'));
    try {
      await cp(join(REPO_ROOT, 'src'), join(dir, 'src'), { recursive: true });
      await cp(join(REPO_ROOT, 'db'), join(dir, 'db'), { recursive: true });
      for (const [path, text] of Object.entries(plants)) {
        await mkdir(dirname(join(dir, path)), { recursive: true });
        await writeFile(join(dir, path), text);
      }
      return violations(await buildGraph(dir));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it('the admin reaching src/journal/repository.ts (through a hop) is RED', async () => {
    const found = await plant({
      'apps/catalogue-admin/main.ts': "export { j } from './hop';\n",
      'apps/catalogue-admin/hop.ts': "import { appendTransaction } from '../../src/journal/repository';\nexport const j = appendTransaction;\n",
    });
    expect(found).toContainEqual({
      rule: 'ADMIN_REACHES_SALE_PATH',
      detail: 'apps/catalogue-admin/main.ts -> apps/catalogue-admin/hop.ts -> src/journal/repository.ts',
    });
  });

  it('the admin reaching src/core/correction.ts is RED, and so is any other file exporting recordCorrection', async () => {
    const found = await plant({
      'apps/catalogue-admin/refund.ts': "import { recordCorrection } from '../../src/core/correction';\nexport const r = recordCorrection;\n",
      'src/numbering/planted-refund.ts': 'export async function recordCorrection(): Promise<void> {}\n',
      'apps/catalogue-admin/other.ts': "import { recordCorrection } from '../../src/numbering/planted-refund';\nexport const o = recordCorrection;\n",
    });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/refund.ts -> src/core/correction.ts' });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/other.ts -> src/numbering/planted-refund.ts' });
  });

  it('the admin reaching src/journal/append-only.ts (the guard) and src/db/role-check.ts PASSES', async () => {
    const found = await plant({
      'apps/catalogue-admin/guard.ts':
        "import { JOURNAL_TABLES } from '../../src/journal/append-only';\nimport { assertAppConnection } from '../../src/db/role-check';\nexport const g = [JOURNAL_TABLES, assertAppConnection];\n",
    });
    expect(found).toEqual([]);
  });

  it("U-C5's prescribed boot chain (createPGliteDriver -> migrate -> seedCafeProve) PASSES", async () => {
    const found = await plant({
      'apps/catalogue-admin/main.ts': [
        "import { createPGliteDriver } from '../../src/db/pglite';",
        "import { migrate } from '../../db/migrate';",
        "import { getTillView, seedCafeProve, SEED_COMPANY } from '../../src/catalogue/index';",
        'export const boot = [createPGliteDriver, migrate, seedCafeProve, getTillView, SEED_COMPANY];',
        '',
      ].join('\n'),
    });
    expect(found).toEqual([]);
  });

  it('the catalogue loading the guard through an allowed module PASSES; loading repository.ts that way is RED', async () => {
    const pass = await plant({
      'src/format/planted-guard.ts': "export { JOURNAL_TABLES } from '../journal/append-only';\n",
      'src/catalogue/planted.ts': "export { JOURNAL_TABLES } from '../format/planted-guard';\n",
    });
    expect(pass).toEqual([]);
    const red = await plant({
      'src/format/planted-writer.ts': "export { appendTransaction } from '../journal/repository';\n",
      'src/catalogue/planted.ts': "export { appendTransaction } from '../format/planted-writer';\n",
    });
    expect(red).toContainEqual({
      rule: 'CATALOGUE_REACHES_SALE_PATH',
      detail: 'src/catalogue/planted.ts -> src/format/planted-writer.ts -> src/journal/repository.ts',
    });
  });

  it('the write-path list sees the real writers (a stale list would be silently green)', async () => {
    const graph = await buildGraph(REPO_ROOT);
    expect(graph.correctionExporters.has('src/core/correction.ts')).toBe(true);
    for (const p of ['src/core/finalise.ts', 'src/core/correction.ts', 'src/journal/repository.ts']) {
      expect(graph.edges.has(p), p).toBe(true);
      expect(isWritePath(graph, p), p).toBe(true);
    }
    for (const p of ['src/journal/append-only.ts', 'src/db/role-check.ts']) expect(isWritePath(graph, p), p).toBe(false);
  });
});

describe('DC-18 · write paths are derived, and numbering and signing are write paths too', () => {
  async function plant(plants: Readonly<Record<string, string>>): Promise<Violation[]> {
    const dir = await mkdtemp(join(tmpdir(), 'catalogue-boundary-dc18-'));
    try {
      await cp(join(REPO_ROOT, 'src'), join(dir, 'src'), { recursive: true });
      await cp(join(REPO_ROOT, 'db'), join(dir, 'db'), { recursive: true });
      for (const [path, text] of Object.entries(plants)) {
        await mkdir(dirname(join(dir, path)), { recursive: true });
        await writeFile(join(dir, path), text);
      }
      return violations(await buildGraph(dir));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it('the admin reaching src/receipt/store.ts (appendRenderedReceipt, INSERT INTO rendered_receipt) is RED', async () => {
    const found = await plant({
      'apps/catalogue-admin/receipt.ts': "import { appendRenderedReceipt } from '../../src/receipt/store';\nexport const r = appendRenderedReceipt;\n",
    });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/receipt.ts -> src/receipt/store.ts' });
  });

  it('the admin reaching the counter allocator is RED', async () => {
    const found = await plant({
      'apps/catalogue-admin/number.ts': "import { createCounterAllocator } from '../../src/numbering/counter-allocator';\nexport const n = createCounterAllocator;\n",
    });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/number.ts -> src/numbering/counter-allocator.ts' });
  });

  it('the admin reaching DbSigningKeyStore is RED', async () => {
    const found = await plant({
      'apps/catalogue-admin/keys.ts': "import { DbSigningKeyStore } from '../../src/signing/key-store';\nexport const k = DbSigningKeyStore;\n",
    });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/keys.ts -> src/signing/key-store.ts' });
  });

  it('a NEW journal writer anywhere is caught without editing the list (derived from JOURNAL_TABLES)', async () => {
    const found = await plant({
      'src/format/planted-writer.ts': "export const sql = 'UPDATE journal_event SET payload = $1 WHERE event_id = $2';\n",
      'apps/catalogue-admin/hop.ts': "import { sql } from '../../src/format/planted-writer';\nexport const h = sql;\n",
    });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/hop.ts -> src/format/planted-writer.ts' });
  });

  it('a semicolon-less file cannot hide a value import (F-2)', async () => {
    const found = await plant({
      'src/catalogue/planted.ts': "export type Id = string\nimport { appendTransaction } from '../journal/repository'\nexport const a = appendTransaction\n",
    });
    expect(found).toContainEqual({ rule: 'CATALOGUE_ALLOW_LIST', detail: 'src/catalogue/planted.ts -> src/journal/repository.ts' });
    expect(found).toContainEqual({ rule: 'CATALOGUE_REACHES_SALE_PATH', detail: 'src/catalogue/planted.ts -> src/journal/repository.ts' });
    expect(importSpecifiers("export type Id = string\nimport { appendTransaction } from '../journal/repository'")).toEqual([
      { spec: '../journal/repository', typeOnly: false },
    ]);
  });

  it("`import type from './x'` is a default import NAMED type: a value edge", () => {
    expect(importSpecifiers("import type from './x'\nexport const t = type")).toEqual([{ spec: './x', typeOnly: false }]);
    expect(importSpecifiers("import type X from './y'")).toEqual([{ spec: './y', typeOnly: true }]);
  });

  it("real tree: the writers are seen, the guard and role-check are not writers, and the boot chain's files are clean", async () => {
    const graph = await buildGraph(REPO_ROOT);
    for (const p of ['src/journal/repository.ts', 'src/receipt/store.ts']) {
      expect(graph.journalWriters.has(p), p).toBe(true);
      expect(isWritePath(graph, p), p).toBe(true);
    }
    for (const p of ['src/numbering/counter-allocator.ts', 'src/signing/key-store.ts', 'src/signing/dev-key-driver.ts', 'src/signing/chain.ts']) {
      expect(isWritePath(graph, p), p).toBe(true);
    }
    for (const p of ['src/journal/append-only.ts', 'src/db/role-check.ts', 'src/db/port.ts', 'src/db/pglite.ts', 'src/signing/port.ts']) {
      expect(isWritePath(graph, p), p).toBe(false);
    }
  });

  it('real tree: src/signing/port.ts, the one allowed signing file, imports nothing and touches no key material', async () => {
    const source = await readFile(join(REPO_ROOT, 'src/signing/port.ts'), 'utf8');
    expect(importSpecifiers(source, 'port.ts')).toEqual([]);
    const declarations = parse('port.ts', source).statements.filter((st) => !ts.isInterfaceDeclaration(st) && !ts.isTypeAliasDeclaration(st));
    // Only the two error classes are runtime code.
    expect(declarations.map((st) => (ts.isClassDeclaration(st) ? st.name?.text : ts.SyntaxKind[st.kind])).sort()).toEqual([
      'SigningKeyNotFoundError',
      'SigningKeyUnusableError',
    ]);
    expect(source).not.toMatch(/privateKey|createSign|\.sign\(/);
  });

  it("U-C5's boot chain (createPGliteDriver -> migrate -> seedCafeProve) still PASSES under DC-18", async () => {
    const found = await plant({
      'apps/catalogue-admin/main.ts': [
        "import { createPGliteDriver } from '../../src/db/pglite';",
        "import { migrate } from '../../db/migrate';",
        "import { getTillView, seedCafeProve, SEED_COMPANY } from '../../src/catalogue/index';",
        'export const boot = [createPGliteDriver, migrate, seedCafeProve, getTillView, SEED_COMPANY];',
        '',
      ].join('\n'),
    });
    expect(found).toEqual([]);
  });
});

describe('the barrel (src/catalogue/index.ts)', () => {
  it('re-exports none of the @internal helpers of categories.ts (DC-9), and uses no export *', async () => {
    const categories = await readFile(join(REPO_ROOT, 'src/catalogue/categories.ts'), 'utf8');
    const internal = [...categories.matchAll(/@internal[^\n]*\n(?:\s*\*[^\n]*\n)*?\s*export\s+(?:async\s+)?function\s+(\w+)/g)].map((m) => m[1]!);
    expect(internal.sort()).toEqual(['assertSameSet', 'isUuid', 'lockCategory', 'notFound', 'reorderMismatch', 'requireCompany', 'single']);

    const barrel = await import('../../src/catalogue/index');
    for (const name of internal) expect(Object.keys(barrel), name).not.toContain(name);
    const barrelSource = await readFile(join(REPO_ROOT, 'src/catalogue/index.ts'), 'utf8');
    const starExports = parse('index.ts', barrelSource).statements.filter(
      (st) => ts.isExportDeclaration(st) && (st.exportClause === undefined || ts.isNamespaceExport(st.exportClause)),
    );
    expect(starExports).toHaveLength(0);
  });

  it('exposes the frozen PLAN §2.4 surface item 4 and the admin consume', async () => {
    const barrel = await import('../../src/catalogue/index');
    for (const name of [
      'getTillView', 'listArticles', 'seedCafeProve', 'SEED_COMPANY', 'validateModifierSelection',
      'parseDanishPrice', 'formatDanishPrice', 'VAT_CLASSES', 'DEFAULT_VAT_CODE', 'isVatClassCode', 'taxRuleFor',
      'CatalogueError', 'createCategory', 'listCategories', 'createProduct', 'setVariantPrice', 'addAxis',
      'createModifierGroup', 'attachModifierGroup', 'setOptionDelta',
    ]) {
      expect(Object.keys(barrel), name).toContain(name);
    }
    expect(Object.keys(barrel)).not.toContain('newArtId');
    expect(Object.keys(barrel)).not.toContain('normaliseName');
  });
});
