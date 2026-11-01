/**
 * Item 5 build unit S-U1b — SPEC AC-9: the import boundary around `src/staff`, both directions, and
 * D-453's "no DELETE in `src/staff`".
 *
 *   1. `src/staff/**` imports nothing under `src/core/`, `src/export/`, `src/catalogue/` or `apps/`,
 *      directly (type-only included) or transitively over value edges, and no network/process module
 *      (`http`, `https`, `http2`, `net`, `tls`, `dgram`, `child_process`, `worker_threads`, `cluster`,
 *      bare or `node:`-prefixed). No route, HTTP, IPC or CLI can live in a module that loads none of these.
 *   2. Nothing under `src/core/` or `src/export/` imports `src/staff/` (type-only included).
 *   3. No string literal in `src/staff` holds a `DELETE FROM` / `TRUNCATE` statement.
 *
 * Specifiers are read from the TypeScript AST (comments and strings cannot fool it). A type-only
 * import is erased, so the transitive walk follows VALUE edges only (`import type { Db }` from
 * `src/db/port` loads nothing); direct edges, type-only included, are all checked. Stated limit: a
 * computed specifier (`import(name)`) is invisible to a static walk; code review covers it. Each rule
 * is shown RED on a planted source.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCE_EXT = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
const FORBIDDEN_DIRS = ['src/core/', 'src/export/', 'src/catalogue/', 'apps/'];
/**
 * The ONE `src/core` file `src/staff` may import (U-A4a, D-473/D-477): the `AuthorityGrant` brand registry, which
 * the issuer in `src/staff/authority.ts` claims and `manage.ts` reads snapshots from. It must itself import nothing
 * (pinned below), so allowing it opens no transitive path into `src/core`.
 */
const ALLOWED_CORE_FILE = 'src/core/authority.ts';
const NETWORK_MODULES = new Set(['http', 'https', 'http2', 'net', 'tls', 'dgram', 'child_process', 'worker_threads', 'cluster']);

interface Specifier { readonly spec: string; readonly typeOnly: boolean }

function parse(file: string, source: string): ts.SourceFile {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function importSpecifiers(source: string, file = 'planted.ts'): Specifier[] {
  const found = new Map<string, boolean>();
  const add = (spec: string, typeOnly: boolean): void => {
    found.set(spec, (found.get(spec) ?? true) && typeOnly);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node.moduleSpecifier.text, node.importClause?.isTypeOnly === true);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node.moduleSpecifier.text, node.isTypeOnly);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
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

function stringLiterals(source: string, file: string): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) out.push(node.text);
    if (ts.isTemplateExpression(node)) {
      out.push(node.head.text);
      for (const span of node.templateSpans) out.push(span.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(file, source));
  return out;
}

function filesUnder(dir: string): string[] {
  const abs = join(REPO_ROOT, dir);
  if (!existsSync(abs)) return [];
  const out: string[] = [];
  for (const name of readdirSync(abs)) {
    const path = join(abs, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(relative(REPO_ROOT, path)));
    else if (SOURCE_EXT.test(name)) out.push(path);
  }
  return out;
}

/** Repo-relative, forward-slashed path of a resolved relative specifier, or null for a package/builtin. */
function resolveSpec(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec);
  const stripped = base.replace(/\.(?:js|mjs|cjs)$/, '');
  for (const candidate of [base, `${stripped}.ts`, `${stripped}.tsx`, `${stripped}.mts`, join(base, 'index.ts')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return base; // unresolved: still classified by its directory
}

const rel = (abs: string): string => relative(REPO_ROOT, abs).split('\\').join('/');
const bareModule = (spec: string): string => spec.replace(/^node:/, '').split('/')[0] ?? spec;

/** Violations of rule 1 for one staff file's source (direct edges, type-only included). */
function staffDirectViolations(file: string, source: string): string[] {
  const out: string[] = [];
  for (const { spec } of importSpecifiers(source, file)) {
    if (NETWORK_MODULES.has(bareModule(spec))) out.push(`${rel(file)} -> ${spec} (network/process module)`);
    const target = resolveSpec(file, spec);
    if (target !== null && rel(target) !== ALLOWED_CORE_FILE && FORBIDDEN_DIRS.some((d) => rel(target).startsWith(d))) out.push(`${rel(file)} -> ${rel(target)}`);
  }
  return out;
}

/** Rule 1, transitively over value edges, from every file under `src/staff`. */
function staffTransitiveViolations(): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const queue = filesUnder('src/staff');
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    out.push(...staffDirectViolations(file, source));
    for (const { spec, typeOnly } of importSpecifiers(source, file)) {
      if (typeOnly) continue;
      const target = resolveSpec(file, spec);
      if (target !== null && existsSync(target)) queue.push(target);
    }
  }
  return out;
}

function reachesStaff(file: string, source: string): string[] {
  return importSpecifiers(source, file)
    .map(({ spec }) => resolveSpec(file, spec))
    .filter((t): t is string => t !== null && rel(t).startsWith('src/staff/'))
    .map((t) => `${rel(file)} -> ${rel(t)}`);
}

const DESTRUCTIVE_SQL = /\b(?:DELETE\s+FROM|TRUNCATE)\b/i;

describe('AC-9 the src/staff import boundary', () => {
  it('src/staff exists and is scanned', () => {
    expect(filesUnder('src/staff').map(rel)).toEqual(expect.arrayContaining(['src/staff/employees.ts', 'src/staff/errors.ts', 'src/staff/index.ts']));
  });

  it('src/staff reaches nothing under src/core, src/export, src/catalogue or apps, and no network/process module', () => {
    expect(staffTransitiveViolations()).toEqual([]);
  });

  it('the one allowed core file (the grant brand) imports nothing at all', () => {
    const source = readFileSync(join(REPO_ROOT, ALLOWED_CORE_FILE), 'utf8');
    expect(importSpecifiers(source, ALLOWED_CORE_FILE)).toEqual([]);
    // RED on a planted second core file, and on the allowed file growing an import
    expect(staffDirectViolations(join(REPO_ROOT, 'src/staff/planted.ts'), "import { x } from '../core/finalise';")).toHaveLength(1);
    expect(staffDirectViolations(join(REPO_ROOT, 'src/staff/planted.ts'), "import { x } from '../core/authority';")).toEqual([]);
  });

  it('nothing under src/core or src/export imports src/staff', () => {
    const files = [...filesUnder('src/core'), ...filesUnder('src/export')];
    expect(files.length).toBeGreaterThan(0);
    expect(files.flatMap((f) => reachesStaff(f, readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('nothing under apps/ except the two reviewed host-side boots, and not the src/staff barrel, imports staff/bootstrap or host-create (D-512, D-796, D-867)', () => {
    // The authoritative list is `tests/staff/n1-guard.test.ts` (importers of the host-only cores). U-A6's catalogue-admin boot
    // was left out of THIS copy when it merged (red on main since row 46); U-A7b adds the till's dev-staff.ts and fixes both.
    const HOST_SIDE_BOOTS = new Set(['apps/catalogue-admin/boot.ts', 'apps/till/server/dev-staff.ts']);
    const reachesBootstrap = (file: string, source: string): string[] =>
      importSpecifiers(source, file)
        .map(({ spec }) => resolveSpec(file, spec))
        .filter((t): t is string => t !== null && /^src\/staff\/(?:bootstrap|host-create)(?:\.ts)?$/.test(rel(t)))
        .map((t) => `${rel(file)} -> ${rel(t)}`);
    const appFiles = filesUnder('apps').filter((f) => !f.split(/[\\/]/).includes('node_modules'));
    expect(appFiles.length).toBeGreaterThan(0);
    expect(appFiles.filter((f) => !HOST_SIDE_BOOTS.has(rel(f))).flatMap((f) => reachesBootstrap(f, readFileSync(f, 'utf8')))).toEqual([]);
    expect(appFiles.filter((f) => HOST_SIDE_BOOTS.has(rel(f))).length).toBeGreaterThanOrEqual(1); // on main only catalogue-admin/boot.ts exists; U-A7b restores .toBe(HOST_SIDE_BOOTS.size)
    const barrel = join(REPO_ROOT, 'src/staff/index.ts');
    expect(reachesBootstrap(barrel, readFileSync(barrel, 'utf8'))).toEqual([]);
    // RED on planted sources
    expect(reachesBootstrap(join(REPO_ROOT, 'apps/till/server/planted.ts'), "import { bootstrapAdmin } from '../../../src/staff/bootstrap';")).toHaveLength(1);
    expect(reachesBootstrap(barrel, "export * from './bootstrap';")).toHaveLength(1);
  });

  it('no DELETE FROM / TRUNCATE statement in src/staff (D-453)', () => {
    const hits = filesUnder('src/staff').flatMap((f) =>
      stringLiterals(readFileSync(f, 'utf8'), f).filter((s) => DESTRUCTIVE_SQL.test(s)).map((s) => `${rel(f)}: ${s}`),
    );
    expect(hits).toEqual([]);
  });

  describe('each rule goes RED on a planted source', () => {
    const staffFile = join(REPO_ROOT, 'src/staff/planted.ts');
    const coreFile = join(REPO_ROOT, 'src/core/planted.ts');

    it.each([
      ["import { x } from '../core/finalise';", 'src/core/finalise.ts'],
      ["import type { X } from '../export/read';", 'src/export/read.ts'],
      ["export { y } from '../catalogue';", 'src/catalogue/index.ts'],
      ["const m = await import('../../apps/catalogue-admin/main');", 'apps/catalogue-admin/main'],
      ["import http from 'node:http';", 'node:http'],
      ["import { createServer } from 'net';", 'net'],
      ["const cp = require('child_process');", 'child_process'],
    ])('staff: %s', (source, needle) => {
      const v = staffDirectViolations(staffFile, source);
      expect(v).toHaveLength(1);
      expect(v[0]).toContain(needle);
    });

    it('core/export: an import of src/staff, type-only included', () => {
      expect(reachesStaff(coreFile, "import type { Employee } from '../staff';")).toHaveLength(1);
      expect(reachesStaff(coreFile, "import { getEmployee } from '../staff/employees';")).toHaveLength(1);
      expect(reachesStaff(coreFile, '// import { x } from "../staff";')).toEqual([]);
    });

    it('a DELETE statement in a literal', () => {
      expect(stringLiterals("await db.query('DELETE FROM employee WHERE id = $1');", 'p.ts').some((s) => DESTRUCTIVE_SQL.test(s))).toBe(true);
    });
  });
});
