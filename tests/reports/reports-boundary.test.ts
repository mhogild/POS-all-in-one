/**
 * Z-2 — AC-Z.16 (PLAN §10.6, ZB-5): `src/reports/**` cannot reach a disk, a socket or a process.
 *
 * An ALLOW-LIST over every direct import (type-only included), read from the TypeScript AST as in
 * `tests/catalogue/import-boundary.test.ts`: `./*`, `../contract/types`, `../db/port` (type-only),
 * `../core/money`, `../core/tax`. No `node:*`, no package. Plus a token ban on the raw source:
 * `fetch`, `XMLHttpRequest`, `WebSocket`, `process.stdout`, `import(`, `require(`.
 * The checker is shown RED on planted sources.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const REPORTS = fileURLToPath(new URL('../../src/reports/', import.meta.url));
const ALLOWED = new Set(['../contract/types', '../core/money', '../core/tax']);
const TYPE_ONLY = new Set(['../db/port']);
const BANNED_TOKENS = ['fetch', 'XMLHttpRequest', 'WebSocket', 'process.stdout', 'import(', 'require('];

function specifiers(source: string): Array<{ spec: string; typeOnly: boolean }> {
  const out: Array<{ spec: string; typeOnly: boolean }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push({ spec: node.moduleSpecifier.text, typeOnly: node.importClause?.isTypeOnly === true });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push({ spec: node.moduleSpecifier.text, typeOnly: node.isTypeOnly });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression)) {
      out.push({ spec: node.moduleReference.expression.text, typeOnly: node.isTypeOnly });
    } else if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require');
      if (dynamic && first !== undefined && ts.isStringLiteralLike(first)) out.push({ spec: first.text, typeOnly: false });
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      out.push({ spec: node.argument.literal.text, typeOnly: true });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS));
  return out;
}

/** Every violation in one `src/reports` file; empty means clean. */
function violations(file: string, source: string): string[] {
  const found: string[] = [];
  for (const { spec, typeOnly } of specifiers(source)) {
    const sibling = /^\.\/[A-Za-z0-9_-]+(?:\.js|\.ts)?$/.test(spec);
    if (!(sibling || ALLOWED.has(spec) || (TYPE_ONLY.has(spec) && typeOnly))) found.push(`${file}: import '${spec}'`);
  }
  for (const token of BANNED_TOKENS) if (source.includes(token)) found.push(`${file}: token '${token}'`);
  return found;
}

function sources(dir: string, out: Array<[string, string]> = []): Array<[string, string]> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/.test(name)) out.push([relative(REPORTS, path), readFileSync(path, 'utf8')]);
  }
  return out;
}

describe('AC-Z.16: the src/reports S-4 boundary', () => {
  it('every file in src/reports is on the allow-list and free of banned tokens', () => {
    const files = sources(REPORTS);
    expect(files.map(([f]) => f)).toEqual(expect.arrayContaining(['index.ts', 'z-report.ts', 'z-summary.ts']));
    expect(files.flatMap(([file, source]) => violations(file, source))).toEqual([]);
  });

  it('is RED on planted imports and tokens', () => {
    expect(violations('plant.ts', "import 'node:fs';")).toEqual(["plant.ts: import 'node:fs'"]);
    expect(violations('plant.ts', "import { readFile } from 'fs';")).toEqual(["plant.ts: import 'fs'"]);
    expect(violations('plant.ts', "export * from 'pg';")).toEqual(["plant.ts: import 'pg'"]);
    expect(violations('plant.ts', "import { createDb } from '../db/port';")).toEqual(["plant.ts: import '../db/port'"]);
    expect(violations('plant.ts', "import { x } from '../core/finalise';")).toEqual(["plant.ts: import '../core/finalise'"]);
    expect(violations('plant.ts', "const m = await import('node:net');")).toEqual(
      ["plant.ts: import 'node:net'", "plant.ts: token 'import('"]);
    expect(violations('plant.ts', "const m = require('node:http');")).toEqual(
      ["plant.ts: import 'node:http'", "plant.ts: token 'require('"]);
    for (const token of ['fetch', 'XMLHttpRequest', 'WebSocket', 'process.stdout']) {
      expect(violations('plant.ts', `void ${token};`)).toEqual([`plant.ts: token '${token}'`]);
    }
    // The allowed shapes stay green.
    expect(violations('ok.ts', "import type { DbDriver } from '../db/port';\nimport { x } from './z-report';")).toEqual([]);
  });
});
