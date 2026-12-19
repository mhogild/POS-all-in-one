/**
 * Z-2 — AC-Z.16 (PLAN §10.6, ZB-5): `src/reports/**` cannot reach a disk, a socket or a process.
 *
 * An ALLOW-LIST over every direct import (type-only included), read from the TypeScript AST as in
 * `tests/catalogue/import-boundary.test.ts`: `./*`, `../contract/types`, `../db/port` (type-only),
 * `../core/money`, `../core/tax`. No `node:*`, no package. Every `import(…)` / `require(…)` CALL
 * is refused whatever its argument or spacing. Plus a token ban on the raw source:
 * `fetch`, `XMLHttpRequest`, `WebSocket`, `process.stdout`, `import(`, `require(`.
 * The checker is shown RED on planted sources.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const REPORTS = fileURLToPath(new URL('../../src/reports/', import.meta.url));
// '../drawer/types' (item 7, U-D0, D-775): a pure constants+types leaf the day-end payload checks import at runtime.
// '../staff/session' is type-only (the OperatorContext/registry types in day-end.ts).
// '../drawer/leg-arithmetic' and '../drawer/payload-checks' (U-D7a1, D-893): the pure leg arithmetic + leg lookup (split out of expected-cash,
// which stays unreachable from here, AC-Z.24) and the strict drawer v1 checks the period assembly applies to every drawer event it reads.
const ALLOWED = new Set(['../contract/types', '../core/money', '../core/tax', '../drawer/types', '../drawer/leg-arithmetic', '../drawer/payload-checks']);
const TYPE_ONLY = new Set(['../db/port', '../staff/session']);
const BANNED_TOKENS = ['fetch', 'XMLHttpRequest', 'WebSocket', 'process.stdout', 'import(', 'require('];

interface Edge { readonly spec: string; readonly typeOnly: boolean; readonly dynamic?: true }

function specifiers(source: string): Edge[] {
  const out: Edge[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push({ spec: node.moduleSpecifier.text, typeOnly: node.importClause?.isTypeOnly === true });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push({ spec: node.moduleSpecifier.text, typeOnly: node.isTypeOnly });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression)) {
      out.push({ spec: node.moduleReference.expression.text, typeOnly: node.isTypeOnly });
    } else if (ts.isCallExpression(node)) {
      // EVERY `import(…)` / `require(…)` call is a violation, whatever its argument (a computed one
      // included) and however it is spaced: the token ban alone misses `import (x)`.
      const callee = node.expression.kind === ts.SyntaxKind.ImportKeyword ? 'import'
        : ts.isIdentifier(node.expression) && node.expression.text === 'require' ? 'require' : null;
      if (callee !== null) {
        out.push({ spec: `${callee}(${node.arguments.map((a) => a.getText()).join(', ')})`, typeOnly: false, dynamic: true });
      }
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      out.push({ spec: node.argument.literal.text, typeOnly: true });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS));
  return out;
}

/**
 * The allow-lists are spelled from `src/reports/`. A file in a subdirectory (`kr/`) names the same module one `../`
 * deeper, so a relative specifier is judged by where it points, not by its text.
 */
const fromReportsRoot = (file: string, spec: string): string => (spec.startsWith('.') && file.includes('/') ? posix.join(posix.dirname(file), spec) : spec);

/** Every violation in one `src/reports` file; empty means clean. */
function violations(file: string, source: string): string[] {
  const found: string[] = [];
  for (const { spec, typeOnly, dynamic } of specifiers(source)) {
    if (dynamic === true) {
      found.push(`${file}: dynamic ${spec}`);
      continue;
    }
    const sibling = /^\.\/[A-Za-z0-9_-]+(?:\.js|\.ts)?$/.test(spec);
    const target = fromReportsRoot(file, spec);
    if (!(sibling || ALLOWED.has(target) || (TYPE_ONLY.has(target) && typeOnly))) found.push(`${file}: import '${spec}'`);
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

const DRAWER_TYPES = fileURLToPath(new URL('../../src/drawer/types.ts', import.meta.url));

/** D-793: `src/drawer/types.ts` is allow-listed for `src/reports`, so it must stay a pure leaf: every import type-only. */
function leafViolations(source: string): string[] {
  return specifiers(source).filter((e) => e.dynamic === true || !e.typeOnly).map((e) => `types.ts: non-type import '${e.spec}'`);
}

const LEG_ARITHMETIC = fileURLToPath(new URL('../../src/drawer/leg-arithmetic.ts', import.meta.url));
/** D-898 (PLAN-fix-3 P3-1): `src/drawer/leg-arithmetic.ts` is allow-listed for `src/reports`, so it stays a leaf: type-only `../db/port`, plus the pure `./errors`, `./payload-checks`, `./types`. */
function legLeafViolations(source: string): string[] {
  return specifiers(source).filter((e) => e.dynamic === true || !(
    (e.spec === '../db/port' && e.typeOnly) || ['./errors', './payload-checks', './types'].includes(e.spec))).map((e) => `leg-arithmetic.ts: import '${e.spec}'`);
}
/** D-899 (review N-1): the file runs one SELECT on a caller's `Db`; any write, lock or transaction keyword in it is a violation. */
const WRITE_WORDS = /\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE)\b|FOR\s+UPDATE|pg_advisory|transaction\s*\(/i;
function legWriteViolations(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');     // comments may name the words
  const m = WRITE_WORDS.exec(code);
  return m === null ? [] : [`leg-arithmetic.ts: write/lock keyword '${m[0]}'`];
}

const PAYLOAD_CHECKS = fileURLToPath(new URL('../../src/drawer/payload-checks.ts', import.meta.url));
/** D-939 note (PLAN-fix-4 F-1): `src/drawer/payload-checks.ts` is allow-listed for `src/reports`, so it stays a pure leaf: imports only `../reports/strict-payload` and `./types`. */
function payloadLeafViolations(source: string): string[] {
  return specifiers(source).filter((e) => e.dynamic === true || !['../reports/strict-payload', './types'].includes(e.spec)).map((e) => `payload-checks.ts: import '${e.spec}'`);
}
const PAYLOAD_BANNED = /\b(INSERT|UPDATE|DELETE)\b|FOR\s+UPDATE|transaction\s*\(|lockCompanyCounter|\bappend\w*\s*\(/i;
function payloadTokenViolations(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const m = PAYLOAD_BANNED.exec(code);
  return m === null ? [] : [`payload-checks.ts: write/lock token '${m[0]}'`];
}

describe('AC-Z.16: the src/reports S-4 boundary', () => {
  it('src/drawer/payload-checks.ts stays a pure leaf (strict-payload and types only; no write, lock or transaction token), RED on planted ones', () => {
    const src = readFileSync(PAYLOAD_CHECKS, 'utf8');
    expect(payloadLeafViolations(src)).toEqual([]);
    expect(payloadTokenViolations(src)).toEqual([]);
    expect(payloadLeafViolations("import { appendDrawerOpened } from '../journal/day-end-events';")).toEqual(["payload-checks.ts: import '../journal/day-end-events'"]);
    expect(payloadLeafViolations("import type { Db } from '../db/port';")).toEqual(["payload-checks.ts: import '../db/port'"]);
    expect(payloadLeafViolations("import { arrayOf } from '../reports/strict-payload';\nimport type { X } from './types';")).toEqual([]);
    expect(payloadTokenViolations('await lockCompanyCounter(tx, c);')).toEqual(["payload-checks.ts: write/lock token 'lockCompanyCounter'"]);
    expect(payloadTokenViolations("db.query('INSERT INTO t VALUES (1)')")).toEqual(["payload-checks.ts: write/lock token 'INSERT'"]);
    expect(payloadTokenViolations('await db.transaction(async () => 1);')).toEqual(["payload-checks.ts: write/lock token 'transaction('"]);
    expect(payloadTokenViolations('// INSERT is only named in a comment')).toEqual([]);
  });

  it('src/drawer/leg-arithmetic.ts stays a leaf (no service, expected-cash or runtime db), and the guard is RED on planted imports', () => {
    expect(legLeafViolations(readFileSync(LEG_ARITHMETIC, 'utf8'))).toEqual([]);
    expect(legLeafViolations("import { createDrawerService } from './service';")).toEqual(["leg-arithmetic.ts: import './service'"]);
    expect(legLeafViolations("import { computeExpectedCash } from './expected-cash';")).toEqual(["leg-arithmetic.ts: import './expected-cash'"]);
    expect(legLeafViolations("import { createDb } from '../db/port';")).toEqual(["leg-arithmetic.ts: import '../db/port'"]);
    expect(legLeafViolations("import type { Db } from '../db/port';")).toEqual([]);
    expect(legWriteViolations(readFileSync(LEG_ARITHMETIC, 'utf8'))).toEqual([]);
    expect(legWriteViolations("const q = `UPDATE journal_event SET payload = '{}'`;")).toEqual(["leg-arithmetic.ts: write/lock keyword 'UPDATE'"]);
    expect(legWriteViolations('const q = `SELECT 1 FOR UPDATE`;')).toHaveLength(1);
    expect(legWriteViolations('await db.query("SELECT pg_advisory_xact_lock(1)");')).toHaveLength(1);
    expect(legWriteViolations('await d.transaction(async () => 1);')).toHaveLength(1);
    expect(legWriteViolations('// an UPDATE would be wrong\nconst q = `SELECT 1`;')).toEqual([]);
  });

  it('src/drawer/types.ts stays a pure leaf (type-only imports), and the guard is RED on planted value imports', () => {
    expect(leafViolations(readFileSync(DRAWER_TYPES, 'utf8'))).toEqual([]);
    expect(leafViolations("import { createDrawerService } from './service';")).toEqual(["types.ts: non-type import './service'"]);
    expect(leafViolations("import { OperatorSessionRegistry } from '../staff/session';")).toEqual(["types.ts: non-type import '../staff/session'"]);
    expect(leafViolations("import { x } from './messages';")).toEqual(["types.ts: non-type import './messages'"]);
    expect(leafViolations("import type { Db } from '../db/port';")).toEqual([]);
  });

  it('D-893: expected-cash stays outside the allow-list (AC-Z.24); the two U-D7a1 drawer entries are exact', () => {
    expect(violations('plant.ts', "import { computeExpectedCash } from '../drawer/expected-cash';")).toEqual(["plant.ts: import '../drawer/expected-cash'"]);
    expect(violations('ok.ts', "import { cashOutsideSessionsMinor } from '../drawer/leg-arithmetic';\nimport { isDrawerClosedV1 } from '../drawer/payload-checks';")).toEqual([]);
  });

  it('the D-776 entries are RED on planted misuse', () => {
    expect(violations('plant.ts', "import { createDrawerService } from '../drawer/service';")).toEqual(["plant.ts: import '../drawer/service'"]);
    expect(violations('plant.ts', "import { signIn } from '../staff/session';")).toEqual(["plant.ts: import '../staff/session'"]);
    expect(violations('ok.ts', "import type { OperatorContext } from '../staff/session';\nimport { VARIANCE_REASON_CODES } from '../drawer/types';")).toEqual([]);
  });

  it('every file in src/reports is on the allow-list and free of banned tokens', () => {
    const files = sources(REPORTS);
    expect(files.map(([f]) => f)).toEqual(expect.arrayContaining(['index.ts', 'z-report.ts', 'z-summary.ts']));
    expect(files.flatMap(([file, source]) => violations(file, source))).toEqual([]);
  });

  it('AC-Z.52 (U-D13): the download handler module apps/till/server/routes/z-download.ts is inside the no-sending scan', () => {
    const HANDLER = fileURLToPath(new URL('../../apps/till/server/routes/z-download.ts', import.meta.url));
    const src = readFileSync(HANDLER, 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    // no network/sending token at all: the AC-Z.16 list plus SMTP and any HTTP client
    for (const token of ['fetch', 'XMLHttpRequest', 'WebSocket', 'process.stdout', 'import(', 'require(', 'node:http', 'node:net', 'node:smtp', 'nodemailer', 'smtp']) {
      expect(code.includes(token), `z-download.ts token '${token}'`).toBe(false);
    }
    // only reviewable imports: the pure report formatters, the route table and the day-end refusal class
    for (const [, source] of [['handler', src]] as const) {
      for (const spec of specifiers(source).map((e) => e.spec)) {
        expect(spec, `z-download.ts import '${spec}'`).toMatch(/^(\.\.\/\.\.\/\.\.\/\.\.\/src\/reports\/|\.\.\/routes|\.\/day-end)/);
        expect(specifiers(source).find((e) => e.spec === spec)?.dynamic === true, `dynamic import '${spec}'`).toBe(false);
      }
    }
    // RED on a planted sender: the same stripping + token scan catches it
    const planted = "import { createServer } from 'node:http';\nvoid fetch('/x');\n// fetch in a comment is stripped\n";
    const plantedCode = planted.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(plantedCode.includes('node:http')).toBe(true);
    expect(plantedCode.includes('fetch')).toBe(true);
    expect(plantedCode.includes('comment')).toBe(false);
  });

  it('a file in a subdirectory gets the same allow-list, resolved from its own directory', () => {
    expect(violations('kr/ok.ts', "import type { Db } from '../../db/port';")).toEqual([]);
    expect(violations('kr/plant.ts', "import { createDb } from '../../db/port';")).toEqual(["kr/plant.ts: import '../../db/port'"]);
    expect(violations('kr/plant.ts', "import { finaliseSale } from '../../core/finalise';")).toEqual(["kr/plant.ts: import '../../core/finalise'"]);
    expect(violations('kr/plant.ts', "import type { Db } from '../db/port';")).toEqual(["kr/plant.ts: import '../db/port'"]);
  });

  it('is RED on planted imports and tokens', () => {
    expect(violations('plant.ts', "import 'node:fs';")).toEqual(["plant.ts: import 'node:fs'"]);
    expect(violations('plant.ts', "import { readFile } from 'fs';")).toEqual(["plant.ts: import 'fs'"]);
    expect(violations('plant.ts', "export * from 'pg';")).toEqual(["plant.ts: import 'pg'"]);
    expect(violations('plant.ts', "import { createDb } from '../db/port';")).toEqual(["plant.ts: import '../db/port'"]);
    expect(violations('plant.ts', "import { x } from '../core/finalise';")).toEqual(["plant.ts: import '../core/finalise'"]);
    expect(violations('plant.ts', "const m = await import('node:net');")).toEqual(
      ["plant.ts: dynamic import('node:net')", "plant.ts: token 'import('"]);
    expect(violations('plant.ts', "const m = require('node:http');")).toEqual(
      ["plant.ts: dynamic require('node:http')", "plant.ts: token 'require('"]);
    // Computed and spaced: no string literal, and the token ban does not see them.
    expect(violations('plant.ts', 'const m = await import (x);')).toEqual(['plant.ts: dynamic import(x)']);
    expect(violations('plant.ts', 'const m = require (name);')).toEqual(['plant.ts: dynamic require(name)']);
    // Even an allow-listed specifier is refused when loaded dynamically.
    expect(violations('plant.ts', "void import ('./z-report');")).toEqual(["plant.ts: dynamic import('./z-report')"]);
    for (const token of ['fetch', 'XMLHttpRequest', 'WebSocket', 'process.stdout']) {
      expect(violations('plant.ts', `void ${token};`)).toEqual([`plant.ts: token '${token}'`]);
    }
    // The allowed shapes stay green.
    expect(violations('ok.ts', "import type { DbDriver } from '../db/port';\nimport { x } from './z-report';")).toEqual([]);
  });
});
