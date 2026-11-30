/**
 * Item 7, U-D7b review M-3 (D-939): the import boundary of `src/day-end/**`, the X/Z writers. They sit outside `src/reports` because they
 * append, lock and read the operator registry (AC-Z.16, D-776), so they get their own fixed allow-list. AST-based like `reports-boundary`;
 * every rule is shown RED on a planted source.
 *   (a) imports only the modules the writers use (below); `../staff/session` only for `attributionFrom` and types; `../db/port` type-only;
 *   (b) no `signIn`, `resolveOperator`, `verifyEmployeePin`, `authoriseAction`, `recordCorrection`;
 *   (c) no `node:*`, no package, no dynamic import/require, no network/stdout tokens;
 *   (d) never `drawer/expected-cash` and never `core/correction*` (the (a) allow-list excludes them; named for the planted cases);
 *   (e) nothing else under `src/` imports `src/day-end`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const DAY_END = join(SRC, 'day-end');

const ALLOWED = new Set([
  '../contract/types', '../checkout/ids',
  '../drawer/errors', '../drawer/open-orders-interim', '../drawer/state', '../drawer/types',
  '../journal/day-end-events', '../numbering/counter-allocator',
  '../reports/day-end', '../reports/errors', '../reports/grand-totals', '../reports/period-assembly', '../reports/report-events',
]);
const FORBIDDEN_NAMES = ['signIn', 'resolveOperator', 'verifyEmployeePin', 'authoriseAction', 'recordCorrection'];
const BANNED_TOKENS = ['fetch', 'XMLHttpRequest', 'WebSocket', 'process.stdout', 'import(', 'require('];

interface Edge { readonly spec: string; readonly typeOnly: boolean; readonly names: readonly string[]; readonly dynamic?: true }

function edges(source: string): Edge[] {
  const out: Edge[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const c = node.importClause;
      const declTypeOnly = c?.isTypeOnly === true;
      const named = c?.namedBindings !== undefined && ts.isNamedImports(c.namedBindings) ? c.namedBindings.elements : [];
      const valueNames = declTypeOnly ? [] : named.filter((el) => !el.isTypeOnly).map((el) => (el.propertyName ?? el.name).text);
      if (c?.name !== undefined && !declTypeOnly) valueNames.push('default');
      if (c?.namedBindings !== undefined && ts.isNamespaceImport(c.namedBindings) && !declTypeOnly) valueNames.push('*');
      out.push({ spec: node.moduleSpecifier.text, typeOnly: declTypeOnly || (c !== undefined && valueNames.length === 0), names: valueNames });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push({ spec: node.moduleSpecifier.text, typeOnly: node.isTypeOnly, names: node.isTypeOnly ? [] : ['*'] });
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression.kind === ts.SyntaxKind.ImportKeyword ? 'import' : ts.isIdentifier(node.expression) && node.expression.text === 'require' ? 'require' : null;
      if (callee !== null) out.push({ spec: `${callee}(${node.arguments.map((a) => a.getText()).join(', ')})`, typeOnly: false, names: [], dynamic: true });
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      out.push({ spec: node.argument.literal.text, typeOnly: true, names: [] });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS));
  return out;
}

const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** Every violation in one `src/day-end` file; empty means clean. */
function violations(file: string, source: string): string[] {
  const found: string[] = [];
  for (const e of edges(source)) {
    if (e.dynamic === true) { found.push(`${file}: dynamic ${e.spec}`); continue; }
    if (/^\.\/[A-Za-z0-9_-]+$/.test(e.spec) || ALLOWED.has(e.spec)) continue;
    if (e.spec === '../db/port' && e.typeOnly) continue;
    if (e.spec === '../staff/session') {
      const bad = e.names.filter((nm) => nm !== 'attributionFrom');
      if (bad.length > 0) found.push(`${file}: import '${e.spec}' of ${bad.join(', ')}`);
      continue;
    }
    found.push(`${file}: import '${e.spec}'`);
  }
  const code = stripComments(source);
  for (const nm of FORBIDDEN_NAMES) if (new RegExp(`\\b${nm}\\b`).test(code)) found.push(`${file}: forbidden name '${nm}'`);
  for (const t of BANNED_TOKENS) if (source.includes(t)) found.push(`${file}: token '${t}'`);
  return found;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/.test(name)) out.push(p);
  }
  return out;
}

/** (e) files outside `src/day-end` whose imports resolve into it. */
function importersOfDayEnd(file: string, source: string): string[] {
  if (file.startsWith(DAY_END + '/')) return [];
  return edges(source).filter((e) => e.spec.startsWith('.') && (() => { const t = resolve(dirname(file), e.spec); return t === DAY_END || t.startsWith(DAY_END + '/'); })())
    .map((e) => `${relative(SRC, file)}: imports '${e.spec}'`);
}

describe('src/day-end boundary (D-939)', () => {
  it('every file in src/day-end is clean, and there is at least report-service.ts', () => {
    const files = walk(DAY_END);
    expect(files.map((f) => relative(DAY_END, f))).toContain('report-service.ts');
    expect(files.flatMap((f) => violations(relative(DAY_END, f), readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('RED on planted imports, names and tokens; green on the allowed shapes', () => {
    expect(violations('p.ts', "import { signIn } from '../staff/session';")).toEqual(["p.ts: import '../staff/session' of signIn", "p.ts: forbidden name 'signIn'"]);
    expect(violations('p.ts', "import { attributionFrom, resolveOperator } from '../staff/session';")).toEqual(["p.ts: import '../staff/session' of resolveOperator", "p.ts: forbidden name 'resolveOperator'"]);
    expect(violations('p.ts', "import { attributionFrom, type OperatorContext } from '../staff/session';\nimport type { OperatorSessionRegistry } from '../staff/session';")).toEqual([]);
    expect(violations('p.ts', "import { verifyEmployeePin } from '../staff';")).toEqual(["p.ts: import '../staff'", "p.ts: forbidden name 'verifyEmployeePin'"]);
    expect(violations('p.ts', "import { recordCorrection } from '../core/correction';")).toEqual(["p.ts: import '../core/correction'", "p.ts: forbidden name 'recordCorrection'"]);
    expect(violations('p.ts', "import { computeExpectedCash } from '../drawer/expected-cash';")).toEqual(["p.ts: import '../drawer/expected-cash'"]);
    expect(violations('p.ts', "import { x } from '../core/correction-fixture';")).toEqual(["p.ts: import '../core/correction-fixture'"]);
    expect(violations('p.ts', "import { readFile } from 'node:fs';")).toEqual(["p.ts: import 'node:fs'"]);
    expect(violations('p.ts', "import pg from 'pg';")).toEqual(["p.ts: import 'pg'"]);
    expect(violations('p.ts', "import { createDb } from '../db/port';")).toEqual(["p.ts: import '../db/port'"]);
    expect(violations('p.ts', "import type { Db } from '../db/port';")).toEqual([]);
    expect(violations('p.ts', "const m = await import ('../core/finalise');")).toEqual(["p.ts: dynamic import('../core/finalise')"]);
    expect(violations('p.ts', 'void fetch;')).toEqual(["p.ts: token 'fetch'"]);
    expect(violations('p.ts', "import { appendZReport } from '../journal/day-end-events';\nimport { lockCompanyCounter } from '../numbering/counter-allocator';")).toEqual([]);
    expect(violations('p.ts', '// signIn is only named in a comment')).toEqual([]);
  });

  it('(e) nothing under src/ outside src/day-end imports it, and the scan is RED on a planted importer', () => {
    const offenders = walk(SRC).flatMap((f) => importersOfDayEnd(f, readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
    expect(importersOfDayEnd(join(SRC, 'reports/plant.ts'), "import { createReportService } from '../day-end/report-service';")).toEqual(["reports/plant.ts: imports '../day-end/report-service'"]);
    expect(importersOfDayEnd(join(SRC, 'journal/plant.ts'), "import { x } from './day-end-events';")).toEqual([]);
    expect(importersOfDayEnd(join(DAY_END, 'plant.ts'), "import { x } from './report-service';")).toEqual([]);
  });
});
