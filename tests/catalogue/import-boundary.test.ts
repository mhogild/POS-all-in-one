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
 *   3. THE ADMIN CANNOT SELL. Nothing under `apps/catalogue-admin/` (when it exists) IS a write path,
 *      imports one directly (type-only included), or loads one at runtime transitively. Every leaf it
 *      or its runtime closure imports is `node:*` or a package declared in `package.json` (R-2).
 *      ONE exemption (D-1289): the `AUTH_EVENT_WRITERS` in `src/staff` may call the repository's `append`,
 *      because the admin's own sign-in is journalled; it is withdrawn the moment such a file does more.
 *
 * The catalogue and admin rules test the file ITSELF too, not only what it reaches (R-1).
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
 * Parsing (F-2, R-2): the TypeScript compiler's own parser (`ts.createSourceFile`), for `.ts`/`.tsx`
 * and for `.js`/`.jsx`/`.mjs`/`.cjs` alike, so comments, strings, regex literals and missing
 * semicolons cannot fool it, and no JavaScript file is opaque.
 *
 * STATED LIMITS — what this static walk cannot see (R-4):
 *   * an interpolated or computed specifier: `import()` of a template literal with a `${…}`
 *     substitution, `import(name)`, `require(path)`;
 *   * a loader the parser does not recognise: `createRequire(import.meta.url)(…)`, `module.require(…)`;
 *   * a worker or other URL-loaded module: `new Worker(new URL('./w.js', import.meta.url))`;
 *   * journal SQL assembled at runtime from pieces that name NO journal table in any literal (e.g. a
 *     table name read from config or built from fragments such as `'journal' + '_event'`).
 * Writer derivation is a heuristic over literals: precise for ordinary SQL, deliberately over-broad in
 * its coarse belt, and blind to the last case above.
 *
 * ONE OF THREE BACKSTOPS for D-107 (no sale, refund or correction reachable from the admin), not the
 * only one: this static check; U-C5's route-table test (AC-21: only catalogue routes, every GET is
 * `kind: 'read'`, nothing that sells, refunds, corrects or finalises); and code review, which reads
 * what a static walk cannot.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { extractSqlCandidates, JOURNAL_TABLES } from '../../src/journal/append-only';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCOPES = ['src', 'apps'] as const;
/** TypeScript AND JavaScript (R-2): a `.js`/`.mjs`/`.cjs` file is parsed and walked, never opaque. */
const SOURCE_EXT = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);

/** The root `package.json`'s declared packages (R-2's admin leaf rule). */
const PACKAGE_JSON = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
const RUNTIME_DEPENDENCIES = new Set(Object.keys(PACKAGE_JSON.dependencies ?? {}));
const ALL_DEPENDENCIES = new Set([...RUNTIME_DEPENDENCIES, ...Object.keys(PACKAGE_JSON.devDependencies ?? {})]);

// ── The graph ─────────────────────────────────────────────────────────────────────────────────────

interface Specifier { readonly spec: string; readonly typeOnly: boolean }

function scriptKind(file: string): ts.ScriptKind {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (/\.(?:js|mjs|cjs)$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function parse(file: string, source: string): ts.SourceFile {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind(file));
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
 * Every string-literal text in the file, from the AST: string literals, no-substitution templates, and
 * each literal piece of a template expression (head, middles, tail). Module specifiers are skipped.
 */
function stringLiterals(source: string, file: string): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    const parent = node.parent;
    const isSpecifier =
      parent !== undefined &&
      ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) && parent.moduleSpecifier === node);
    if (!isSpecifier && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) out.push(node.text);
    if (ts.isTemplateExpression(node)) {
      out.push(node.head.text);
      for (const span of node.templateSpans) out.push(span.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(file, source));
  return out;
}

/**
 * WHICH FILES WRITE THE JOURNAL — derived, not listed (DC-18, R-3). Two tests, either suffices:
 *
 *  * PRECISE: one literal holds `INSERT INTO t`, `UPDATE t`, `DELETE FROM t`, `MERGE INTO t` or
 *    `COPY t … FROM` for a `t` in `JOURNAL_TABLES`. Checked over the AST's literals AND over the journal
 *    lint's own extractor (`extractSqlCandidates`), so this test and the lint agree.
 *  * COARSE BELT: the literals, taken together, name a journal table AND contain a mutation verb
 *    (INSERT/UPDATE/DELETE/MERGE/COPY/TRUNCATE, any case). Catches SQL assembled from pieces —
 *    `'INSERT INTO ' + 'journal_event'`, or a template `${t}` fed by a separate `'journal_event'`.
 *    Deliberately over-broad: a file that is not a writer but trips it must be exempted BY NAME below.
 *  * N-1 BELT (U-C4 review carry-over, landed in U-C5): the file takes `JOURNAL_TABLES` as a VALUE
 *    (see `takesJournalTablesAsValue`) AND any of its literals holds a mutation verb. Catches journal SQL
 *    built from the constant itself, where no literal names a table.
 *
 * EXEMPT, by name: `src/journal/append-only.ts` (the guard: it spells mutations against journal tables
 * in order to REFUSE them, and holds `JOURNAL_TABLES` itself) and `src/db/role-check.ts` (it inspects
 * the app role's privileges on those tables; it mutates nothing). Both are covered by their own suites,
 * and U-C5's boot loads both. Nothing else is exempt.
 */
const TABLES = JOURNAL_TABLES.join('|');
const QUALIFIED = String.raw`(?:ONLY\s+)?(?:"?public"?\s*\.\s*)?"?(?:${TABLES})"?\b`;
const JOURNAL_MUTATION = [
  new RegExp(String.raw`\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM|MERGE\s+INTO)\s+${QUALIFIED}`, 'i'),
  new RegExp(String.raw`\bCOPY\s+${QUALIFIED}(?:\s*\([^)]*\))?\s+FROM\b`, 'i'),
];
const NAMES_JOURNAL_TABLE = new RegExp(String.raw`\b(?:${TABLES})\b`, 'i');
const MUTATION_VERB = /\b(?:INSERT|UPDATE|DELETE|MERGE|COPY|TRUNCATE)\b/i;
const EXEMPT_FROM_WRITER_DERIVATION = ['src/journal/append-only.ts', 'src/db/role-check.ts'] as const;

/**
 * N-1 (U-C4 review carry-over, U-C5): the file takes `JOURNAL_TABLES` as a VALUE, so it can build
 * journal SQL without any journal table name in a literal (`'INSERT INTO ' + JOURNAL_TABLES[0]`).
 * Seen as: a non-type named import or re-export of `JOURNAL_TABLES` (renamed or not), a destructuring
 * binding of it (`const { JOURNAL_TABLES } = await import(…)`), or a property access `x.JOURNAL_TABLES`
 * (a namespace import). Stated limit: a computed access such as `ns['JOURNAL_' + 'TABLES']` is unseen.
 */
function takesJournalTablesAsValue(source: string, file: string): boolean {
  const NAME = 'JOURNAL_TABLES';
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isImportDeclaration(node) && node.importClause !== undefined && !node.importClause.isTypeOnly) {
      const bindings = node.importClause.namedBindings;
      if (bindings !== undefined && ts.isNamedImports(bindings)) {
        if (bindings.elements.some((e) => !e.isTypeOnly && (e.propertyName ?? e.name).text === NAME)) found = true;
      }
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.exportClause !== undefined && ts.isNamedExports(node.exportClause)) {
      if (node.exportClause.elements.some((e) => !e.isTypeOnly && (e.propertyName ?? e.name).text === NAME)) found = true;
    } else if (ts.isBindingElement(node)) {
      const key = node.propertyName ?? node.name;
      if ((ts.isIdentifier(key) || ts.isStringLiteral(key)) && key.text === NAME) found = true;
    } else if (ts.isPropertyAccessExpression(node) && node.name.text === NAME) {
      found = true;
    } else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === NAME) {
      found = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(file, source));
  return found;
}

function writesJournal(source: string, file: string): boolean {
  if ((EXEMPT_FROM_WRITER_DERIVATION as readonly string[]).includes(file)) return false;
  const literals = stringLiterals(source, file);
  const texts = [...literals, ...extractSqlCandidates(source).map((c) => c.text)];
  if (texts.some((t) => JOURNAL_MUTATION.some((re) => re.test(t)))) return true;
  const hasVerb = literals.some((t) => MUTATION_VERB.test(t));
  if (hasVerb && takesJournalTablesAsValue(source, file)) return true; // N-1
  return literals.some((t) => NAMES_JOURNAL_TABLE.test(t)) && hasVerb;
}

type Target =
  | { readonly kind: 'file'; readonly path: string; readonly typeOnly: boolean }
  /** A package, a `node:` builtin, or (`asset: true`) a resolved non-code file named by its repo path. */
  | { readonly kind: 'external'; readonly id: string; readonly typeOnly: boolean; readonly asset?: true }
  | { readonly kind: 'unresolved'; readonly spec: string; readonly typeOnly: boolean };

const posix = (root: string, path: string): string => relative(root, path).split('\\').join('/');

function resolveSpecifier(root: string, fromFile: string, { spec, typeOnly }: Specifier): Target {
  if (!spec.startsWith('.')) return { kind: 'external', id: spec, typeOnly };
  const base = resolve(join(root, dirname(fromFile)), spec);
  // `./x.js` in TS-ESM style names `./x.ts`; a real `./x.js` / `./writer.mjs` file is taken as itself first.
  const stem = base.replace(/\.(?:js|mjs|cjs|jsx)$/, '');
  const candidates = [
    base,
    ...['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'].map((ext) => `${stem}.${ext}`),
    ...['index.ts', 'index.tsx', 'index.js', 'index.mjs'].map((index) => join(base, index)),
  ];
  for (const candidate of candidates) {
    if (SOURCE_EXT.test(candidate) && existsSync(candidate) && statSync(candidate).isFile()) {
      return { kind: 'file', path: posix(root, candidate), typeOnly };
    }
  }
  // A non-code file (`./styles.css`, `./key.json`): a leaf, named by its path. Under src/catalogue it
  // is outside the allow-list, and under the admin it is an undeclared leaf (R-2).
  if (existsSync(base) && statSync(base).isFile()) return { kind: 'external', id: posix(root, base), typeOnly, asset: true };
  return { kind: 'unresolved', spec, typeOnly };
}

interface Graph {
  /** The CHECKED files: everything under `src/` and `apps/`. */
  readonly files: readonly string[];
  /** Edges of every parsed file: the checked ones and every file they reach, wherever it lives. */
  readonly edges: ReadonlyMap<string, readonly Target[]>;
  /** Parsed files that export `recordCorrection` (a write path wherever it lives). */
  readonly correctionExporters: ReadonlySet<string>;
  /** Parsed files that write the journal, derived (DC-18, R-3). */
  readonly journalWriters: ReadonlySet<string>;
  /** `AUTH_EVENT_WRITERS` that pass `authWriterMisuse`: only these get the U-A6 exemption. */
  readonly cleanAuthWriters: ReadonlySet<string>;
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
  const cleanAuthWriters = new Set<string>();
  const queue = [...files];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (edges.has(file)) continue;
    const source = await readFile(join(root, file), 'utf8');
    if (exportsRecordCorrection(source, file)) correctionExporters.add(file);
    if (writesJournal(source, file)) journalWriters.add(file);
    if (AUTH_EVENT_WRITERS.has(file) && authWriterMisuse(root, file, source).length === 0) cleanAuthWriters.add(file);
    const targets = importSpecifiers(source, file).map((s) => resolveSpecifier(root, file, s));
    edges.set(file, targets);
    for (const t of targets) if (t.kind === 'file' && !edges.has(t.path)) queue.push(t.path);
  }
  return { files, edges, correctionExporters, journalWriters, cleanAuthWriters };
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
 * load anything that sells, refunds, corrects, numbers, signs or appends to the journal — and must not
 * BE one either (R-1: a file is tested itself, not only what it reaches).
 *
 *  * Named: `src/core/finalise*`, `src/core/correction*` and `src/journal/repository.ts`.
 *  * Any file exporting `recordCorrection` (D-107: exposing it before item 5's PIN is an S-1 stop).
 *  * DERIVED: any file that writes the journal (see `writesJournal`; e.g. `src/receipt/store.ts`).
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

/** `'@scope/name/sub'` -> `'@scope/name'`; `'name/sub'` -> `'name'`. */
function packageName(spec: string): string {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? spec);
}

/**
 * R-2: a leaf the admin (or anything it loads at runtime) may import. `node:*`; a package declared in
 * `dependencies` (a VALUE import must be installable in production); for a TYPE-only import, also a
 * `devDependencies` package. Anything else fails — an unresolved path, an asset such as `./style.css`
 * (not expected in a server-rendered admin; if one is ever needed it must be named here explicitly), or
 * an undeclared package.
 */
const ADMIN_ALLOWED_ASSETS: readonly string[] = [];
function allowedAdminLeaf(target: Target): boolean {
  if (target.kind === 'file') return true;
  if (target.kind === 'unresolved') return false;
  if (target.asset === true) return ADMIN_ALLOWED_ASSETS.includes(target.id);
  if (target.id.startsWith('node:')) return true;
  const name = packageName(target.id);
  return target.typeOnly ? ALL_DEPENDENCIES.has(name) : RUNTIME_DEPENDENCIES.has(name);
}

function describeTarget(target: Target): string {
  return target.kind === 'file' ? target.path : target.kind === 'external' ? target.id : `unresolved ${target.spec}`;
}

/**
 * U-A6 (D-796), D-1289: the admin signs its manager in, and every PIN attempt, lock and dev-boot credential is
 * journalled (`staff.*` and `authority.approved` events). So exactly these `src/staff` files may hand the admin ONE
 * edge, to `src/journal/repository.ts`. The edge is cut, not the target: any other route to the repository is RED.
 *
 * FAIL-CLOSED: the edge is cut only while `authWriterMisuse` finds nothing, i.e. the file takes `append` (one event
 * row) by one plain static import and only ever CALLS it. `appendTransaction*`, a dynamic import, a second specifier
 * or handing `append` on restores the edge, and the admin goes RED. Stated limit: a wrapper function in one of these
 * files that forwards a caller's event type is code review's.
 */
const AUTH_EVENT_WRITERS: ReadonlySet<string> = new Set([
  'src/staff/bootstrap.ts', 'src/staff/manage.ts', 'src/staff/pin-attempts.ts', 'src/staff/session.ts',
]);
const JOURNAL_REPOSITORY = 'src/journal/repository.ts';

function authWriterMisuse(root: string, file: string, source: string): string[] {
  const out: string[] = [];
  let imports = 0;
  const isRepository = (spec: string): boolean => {
    const target = resolveSpecifier(root, file, { spec, typeOnly: false });
    return target.kind === 'file' && target.path === JOURNAL_REPOSITORY;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && isRepository(node.moduleSpecifier.text)) {
      imports += 1;
      const named = node.importClause?.namedBindings;
      const plain = node.importClause?.name === undefined && named !== undefined && ts.isNamedImports(named) &&
        named.elements.length === 1 && named.elements[0]!.propertyName === undefined && named.elements[0]!.name.text === 'append';
      if (!plain) out.push('imports something other than plain `append`');
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier) && isRepository(node.moduleSpecifier.text)) {
      out.push('re-exports from the repository');
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      out.push('import = require');
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const [first] = node.arguments;
      if (first === undefined || !ts.isStringLiteralLike(first) || isRepository(first.text)) out.push('dynamic import or require');
    } else if (ts.isIdentifier(node) && node.text === 'append') {
      const p = node.parent;
      if (!ts.isImportSpecifier(p) && !(ts.isCallExpression(p) && p.expression === node)) out.push('`append` used other than as a direct call');
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(file, source));
  if (imports !== 1) out.push(`${String(imports)} imports of the repository, expected 1`);
  return out;
}

function withoutAuthEventEdges(graph: Graph): Graph {
  const edges = new Map(graph.edges);
  for (const file of graph.cleanAuthWriters) {
    edges.set(file, (edges.get(file) ?? []).filter((t) => !(t.kind === 'file' && t.path === JOURNAL_REPOSITORY)));
  }
  return { ...graph, edges };
}

type Rule =
  | 'CORE_REACHES_CATALOGUE'
  | 'CATALOGUE_ALLOW_LIST'
  | 'CATALOGUE_REACHES_SALE_PATH'
  | 'ADMIN_REACHES_SALE_PATH'
  | 'ADMIN_UNDECLARED_LEAF';
interface Violation { readonly rule: Rule; readonly detail: string }

function violations(graph: Graph): Violation[] {
  const out: Violation[] = [];
  const adminGraph = withoutAuthEventEdges(graph);
  for (const file of graph.files) {
    const direct = graph.edges.get(file) ?? [];
    if (isCoreSide(file)) {
      for (const [hit, chain] of reach(graph, file, 'all')) {
        if (isCatalogue(hit)) out.push({ rule: 'CORE_REACHES_CATALOGUE', detail: chain.join(' -> ') });
      }
    }
    if (isCatalogue(file)) {
      // R-1: the file itself, then what it imports and loads.
      if (isWritePath(graph, file)) out.push({ rule: 'CATALOGUE_REACHES_SALE_PATH', detail: `${file} (itself)` });
      for (const target of direct) {
        if (!allowedForCatalogue(target)) out.push({ rule: 'CATALOGUE_ALLOW_LIST', detail: `${file} -> ${describeTarget(target)}` });
      }
      for (const [hit, chain] of reach(graph, file, 'runtime')) {
        if (isWritePath(graph, hit)) out.push({ rule: 'CATALOGUE_REACHES_SALE_PATH', detail: chain.join(' -> ') });
      }
    }
    if (isAdmin(file)) {
      // R-1: the file itself.
      if (isWritePath(graph, file)) out.push({ rule: 'ADMIN_REACHES_SALE_PATH', detail: `${file} (itself)` });
      const runtime = reach(adminGraph, file, 'runtime');
      const hits = new Map<string, string[]>(runtime);
      for (const t of direct) if (t.kind === 'file' && !hits.has(t.path)) hits.set(t.path, [file, t.path]);
      for (const [hit, chain] of hits) {
        if (isWritePath(graph, hit)) out.push({ rule: 'ADMIN_REACHES_SALE_PATH', detail: chain.join(' -> ') });
      }
      // R-2: every leaf of the file itself, and every VALUE leaf of what it loads at runtime.
      const leafSources: readonly (readonly [string, readonly Target[]])[] = [
        [file, direct],
        ...[...runtime.keys()].map((hit) => [hit, (graph.edges.get(hit) ?? []).filter((t) => !t.typeOnly)] as const),
      ];
      for (const [from, targets] of leafSources) {
        for (const t of targets) {
          if (!allowedAdminLeaf(t)) out.push({ rule: 'ADMIN_UNDECLARED_LEAF', detail: `${from} -> ${describeTarget(t)}` });
        }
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

  it('U-A6: only the auth-event writers may hand the admin the repository; they take `append` alone, and it loads no other write path', async () => {
    const graph = await buildGraph(REPO_ROOT);
    for (const file of AUTH_EVENT_WRITERS) {
      expect(authWriterMisuse(REPO_ROOT, file, await readFile(join(REPO_ROOT, file), 'utf8')), file).toEqual([]);
    }
    expect([...graph.cleanAuthWriters].sort()).toEqual([...AUTH_EVENT_WRITERS].sort());
    expect([...reach(graph, JOURNAL_REPOSITORY, 'runtime').keys()].filter((p) => isWritePath(graph, p))).toEqual([]);
    // RED: another src/staff file, and an admin file next to a sanctioned chain
    const found = await plant({
      'src/staff/planted.ts': "import { append } from '../journal/repository';\nexport const a = append;\n",
      'apps/catalogue-admin/main.ts': "export { a } from '../../src/staff/planted';\nexport { verifyEmployeePin } from '../../src/staff/index';\n",
      'apps/catalogue-admin/direct.ts': "import { append } from '../../src/journal/repository';\nexport { verifyEmployeePin } from '../../src/staff/index';\nexport const b = append;\n",
    });
    expect(found.map((v) => v.detail).sort()).toEqual([
      'apps/catalogue-admin/direct.ts -> src/journal/repository.ts',
      'apps/catalogue-admin/main.ts -> src/staff/planted.ts -> src/journal/repository.ts',
    ]);
  });

  it.each([
    ["a second import by another specifier", "import { appendTransaction } from '../journal/repository.js';\nexport const z = appendTransaction;\n"],
    ['a dynamic import', 'export const z = () => import("../journal/repository");\n'],
    ['a computed dynamic import', "export const z = (p: string) => import(p);\n"],
    ['a re-export of append', 'export { append };\n'],
    ['an alias of append', 'export const z = append;\n'],
    ['a re-export from the repository', "export { appendTransaction } from '../journal/repository';\n"],
  ])('U-A6: an auth-event writer loses its exemption on misuse: %s is RED', async (_what, added) => {
    const file = 'src/staff/session.ts';
    const found = await plant({
      [file]: `${await readFile(join(REPO_ROOT, file), 'utf8')}\n${added}`,
      'apps/catalogue-admin/main.ts': "export * from '../../src/staff/session';\n",
    });
    expect(found).toContainEqual({
      rule: 'ADMIN_REACHES_SALE_PATH', detail: `apps/catalogue-admin/main.ts -> ${file} -> ${JOURNAL_REPOSITORY}`,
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

describe('R-1..R-3 · a file is tested itself, JS is parsed, undeclared leaves fail, pieced-together SQL is caught', () => {
  async function plant(plants: Readonly<Record<string, string>>): Promise<Violation[]> {
    const dir = await mkdtemp(join(tmpdir(), 'catalogue-boundary-r-'));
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

  it('R-1: an admin file that itself holds INSERT INTO journal_event is RED', async () => {
    const found = await plant({
      'apps/catalogue-admin/main.ts': "export const q = 'INSERT INTO journal_event (event_id) VALUES ($1)';\n",
    });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/main.ts (itself)' });
  });

  it('R-1: a catalogue file that itself holds INSERT INTO journal_event is RED', async () => {
    const found = await plant({
      'src/catalogue/planted.ts': "export const q = 'INSERT INTO journal_event (event_id) VALUES ($1)';\n",
    });
    expect(found).toContainEqual({ rule: 'CATALOGUE_REACHES_SALE_PATH', detail: 'src/catalogue/planted.ts (itself)' });
  });

  it('R-2: an admin import of ./writer.mjs holding INSERT INTO journal_event is RED (JS is parsed, not opaque)', async () => {
    const found = await plant({
      'apps/catalogue-admin/main.ts': "import { write } from './writer.mjs';\nexport const w = write;\n",
      'apps/catalogue-admin/writer.mjs': "export const write = (db) => db.query('INSERT INTO journal_event (event_id) VALUES ($1)', ['x']);\n",
    });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/main.ts -> apps/catalogue-admin/writer.mjs' });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/writer.mjs (itself)' });
  });

  it('R-2: a .cjs required by the admin, reaching repository.ts, is RED', async () => {
    const found = await plant({
      'apps/catalogue-admin/main.ts': "const legacy = require('./legacy.cjs');\nexport const l = legacy;\n",
      'apps/catalogue-admin/legacy.cjs': "module.exports = require('../../src/journal/repository');\n",
    });
    expect(found).toContainEqual({
      rule: 'ADMIN_REACHES_SALE_PATH',
      detail: 'apps/catalogue-admin/main.ts -> apps/catalogue-admin/legacy.cjs -> src/journal/repository.ts',
    });
  });

  it('R-2: an undeclared package, an asset and an unresolved path are RED for the admin; node: and declared packages pass', async () => {
    const found = await plant({
      'apps/catalogue-admin/main.ts': [
        "import { createServer } from 'node:http';",
        "import { PGlite } from '@electric-sql/pglite';",
        "import pg from 'pg';",
        "import leftPad from 'left-pad';",
        "import { readFileSync } from 'fs';",
        "import './style.css';",
        "import { gone } from './missing';",
        'export const a = [createServer, PGlite, pg, leftPad, readFileSync, gone];',
        '',
      ].join('\n'),
      'apps/catalogue-admin/style.css': 'body { color: black; }\n',
    });
    const leaves = found.filter((v) => v.rule === 'ADMIN_UNDECLARED_LEAF').map((v) => v.detail).sort();
    expect(leaves).toEqual([
      'apps/catalogue-admin/main.ts -> apps/catalogue-admin/style.css',
      'apps/catalogue-admin/main.ts -> fs',
      'apps/catalogue-admin/main.ts -> left-pad',
      'apps/catalogue-admin/main.ts -> unresolved ./missing',
    ]);
  });

  it('R-2: a devDependency is a leaf only for a TYPE import; as a value import it is RED', async () => {
    const found = await plant({
      'apps/catalogue-admin/main.ts': "import type { Plugin } from 'vitest/config';\nimport { defineConfig } from 'vitest/config';\nexport type P = Plugin;\nexport const d = defineConfig;\n",
    });
    expect(found.filter((v) => v.rule === 'ADMIN_UNDECLARED_LEAF')).toEqual([
      { rule: 'ADMIN_UNDECLARED_LEAF', detail: 'apps/catalogue-admin/main.ts -> vitest/config' },
    ]);
    // The same package as type-only alone passes.
    const typeOnly = await plant({ 'apps/catalogue-admin/main.ts': "import type { Plugin } from 'vitest/config';\nexport type P = Plugin;\n" });
    expect(typeOnly).toEqual([]);
  });

  it("R-3: 'INSERT INTO ' + 'journal_event' (SQL in pieces) is RED", async () => {
    const found = await plant({
      'apps/catalogue-admin/hop.ts': "export const q = 'INSERT INTO ' + 'journal_event' + ' (event_id) VALUES ($1)';\n",
      'apps/catalogue-admin/main.ts': "import { q } from './hop';\nexport const m = q;\n",
    });
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/main.ts -> apps/catalogue-admin/hop.ts' });
  });

  it("R-3: a template with ${t} fed by a separate 'journal_event' literal is RED", async () => {
    const found = await plant({
      'src/format/planted-writer.ts': "const t = 'journal_event';\nexport const q = `DELETE FROM ${t} WHERE event_id = $1`;\n",
      'src/catalogue/planted.ts': "export { q } from '../format/planted-writer';\n",
    });
    expect(found).toContainEqual({
      rule: 'CATALOGUE_REACHES_SALE_PATH',
      detail: 'src/catalogue/planted.ts -> src/format/planted-writer.ts',
    });
  });

  it('R-3: MERGE INTO and COPY … FROM against a journal table are RED', async () => {
    for (const sql of [
      'MERGE INTO journal_transaction t USING x ON t.id = x.id WHEN MATCHED THEN DO NOTHING',
      'COPY transaction_line (id, nr) FROM STDIN',
    ]) {
      const found = await plant({ 'apps/catalogue-admin/main.ts': `export const q = ${JSON.stringify(sql)};\n` });
      expect(found, sql).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/main.ts (itself)' });
    }
  });

  it('R-3: the guard and role-check are exempt BY NAME; the same text elsewhere is a writer', async () => {
    const graph = await buildGraph(REPO_ROOT);
    for (const p of ['src/journal/append-only.ts', 'src/db/role-check.ts']) expect(graph.journalWriters.has(p), p).toBe(false);
    const guardText = await readFile(join(REPO_ROOT, 'src/journal/append-only.ts'), 'utf8');
    expect(writesJournal(guardText, 'src/format/copied-guard.ts')).toBe(true);
  });

  it('N-1: a file importing JOURNAL_TABLES as a value AND holding a mutation verb is a writer (RED), in every import form', async () => {
    const plants: Readonly<Record<string, string>> = {
      'apps/catalogue-admin/named.ts':
        "import { JOURNAL_TABLES } from '../../src/journal/append-only';\nexport const q = 'INSERT INTO ' + JOURNAL_TABLES[0] + ' (event_id) VALUES ($1)';\n",
      'apps/catalogue-admin/renamed.ts':
        "import { JOURNAL_TABLES as T } from '../../src/journal/append-only';\nexport const q = `update ${T[1]} set x = 1`;\n",
      'apps/catalogue-admin/namespace.ts':
        "import * as guard from '../../src/journal/append-only';\nexport const q = (i: number) => 'DELETE FROM ' + guard.JOURNAL_TABLES[i];\n",
      'apps/catalogue-admin/dynamic.ts':
        "export async function q(): Promise<string> {\n  const { JOURNAL_TABLES } = await import('../../src/journal/append-only');\n  return 'TRUNCATE ' + JOURNAL_TABLES.join(', ');\n}\n",
      'src/format/planted-reexport.ts': "export { JOURNAL_TABLES } from '../journal/append-only';\nexport const verb = 'MERGE INTO ';\n",
      'apps/catalogue-admin/hop.ts': "import { verb } from '../../src/format/planted-reexport';\nexport const h = verb;\n",
    };
    const found = await plant(plants);
    for (const file of ['named', 'renamed', 'namespace', 'dynamic']) {
      expect(found, file).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: `apps/catalogue-admin/${file}.ts (itself)` });
    }
    expect(found).toContainEqual({ rule: 'ADMIN_REACHES_SALE_PATH', detail: 'apps/catalogue-admin/hop.ts -> src/format/planted-reexport.ts' });
    // Before N-1 none of these named a journal table in a literal, so the coarse belt missed them all.
    for (const [path, text] of Object.entries(plants)) {
      expect(stringLiterals(text, path).some((t) => NAMES_JOURNAL_TABLE.test(t)), path).toBe(false);
    }
  });

  it('N-1 controls: JOURNAL_TABLES without a mutation verb, a type-only import, and the exempt guard files stay green', async () => {
    const found = await plant({
      'apps/catalogue-admin/reader.ts':
        "import { JOURNAL_TABLES } from '../../src/journal/append-only';\nexport const label = 'tables: ' + JOURNAL_TABLES.join(', ');\n",
      'apps/catalogue-admin/typed.ts':
        "import type { JournalTable } from '../../src/journal/append-only';\nexport const q = 'INSERT INTO catalogue_category (id) VALUES ($1)';\nexport type J = JournalTable;\n",
    });
    expect(found).toEqual([]);
    expect(writesJournal("import type { JOURNAL_TABLES } from './x';\nexport const v = 'INSERT';\n", 'apps/catalogue-admin/t.ts')).toBe(false);
    // role-check.ts really does take JOURNAL_TABLES as a value, so its by-name exemption is load-bearing.
    const roleCheck = await readFile(join(REPO_ROOT, 'src/db/role-check.ts'), 'utf8');
    expect(takesJournalTablesAsValue(roleCheck, 'src/db/role-check.ts')).toBe(true);
    for (const p of EXEMPT_FROM_WRITER_DERIVATION) {
      expect(writesJournal(await readFile(join(REPO_ROOT, p), 'utf8'), p), p).toBe(false);
    }
  });

  it('real tree: 0 violations with R-1..R-3 in force, and the boot chain still passes', async () => {
    expect(violations(await buildGraph(REPO_ROOT))).toEqual([]);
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
    expect(internal.sort()).toEqual(['assertSameSet', 'isUuid', 'lockCategory', 'lockCategorySet', 'notFound', 'reorderMismatch', 'requireCompany', 'single']);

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
