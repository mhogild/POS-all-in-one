/**
 * U-K5b — structural checks on the server's source (PLAN §3 U-K5b, F8/R3; D-417; D-421 S-1-A; D-437 (10)).
 *
 * The server only ever runs the in-memory dev boot: no database URL, no dataDir, no key from the
 * environment. `main.ts` reads exactly one variable (`TILL_PORT`); `static.ts` is the only file that
 * touches the filesystem; the guard is the admin's, imported, not copied; the host is a literal.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { listen, LISTEN_HOST } from '../../../apps/till/server/server';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SERVER = ['main', 'server', 'routes', 'routes/day-end', 'routes/z-download', 'static', 'headers', 'auth', 'dev-staff', 'e2e-main'].map((f) => `apps/till/server/${f}.ts`);
const src = (f: string): ts.SourceFile => ts.createSourceFile(f, readFileSync(`${ROOT}${f}`, 'utf8'), ts.ScriptTarget.Latest, true);

function nodes(sf: ts.SourceFile): ts.Node[] {
  const out: ts.Node[] = [];
  const visit = (n: ts.Node): void => { out.push(n); ts.forEachChild(n, visit); };
  visit(sf);
  return out;
}
const imports = (sf: ts.SourceFile): string[] =>
  sf.statements.filter(ts.isImportDeclaration).map((d) => (d.moduleSpecifier as ts.StringLiteral).text);

describe('U-K5b source scans', () => {
  it('no persistent or remote DB, no env key: none of the server files names one', () => {
    const FORBIDDEN = /^(?:createDb|createPGliteDriver|dataDir|DATABASE_URL|envPrivateKeyProvider|privateKeyEnvVar|InMemoryPrivateKeyProvider|generateTillDevKey)$/;
    for (const f of SERVER) {
      const sf = src(f);
      for (const spec of imports(sf)) expect(spec, `${f} imports ${spec}`).not.toMatch(/^(?:pg|pg\/.*)$|db\/postgres|db\/pglite|signing\/|dev-key|tests\//);
      for (const n of nodes(sf)) {
        if (ts.isIdentifier(n)) expect(n.text, `${f}`).not.toMatch(FORBIDDEN);
        if (ts.isStringLiteralLike(n)) expect(n.text, `${f}`).not.toMatch(/DATABASE_URL|dataDir|POS_SIGNING_KEY|0\.0\.0\.0|^::$|\.(?:pem|key|p12|pfx)$/i);
      }
    }
  });

  it('the till instance comes only from bootTill(): server.ts imports it from ./boot and calls it once', () => {
    const sf = src('apps/till/server/server.ts');
    expect(imports(sf)).toContain('./boot');
    const calls = nodes(sf).filter((n): n is ts.CallExpression => ts.isCallExpression(n)).map((c) => c.expression.getText(sf));
    expect(calls.filter((c) => c === 'bootTill')).toHaveLength(1);
  });

  it('process.env: only main.ts / e2e-main.ts read TILL_PORT and NODE_ENV, dev-staff.ts reads NODE_ENV, nothing else reads it (U-A7b: NODE_ENV is the dev-only gate; no PIN from env)', () => {
    const EXPECTED: Record<string, string[]> = {
      'apps/till/server/main.ts': ["process.env['NODE_ENV']", "process.env['TILL_PORT']"],
      'apps/till/server/e2e-main.ts': ["process.env['NODE_ENV']", "process.env['TILL_PORT']"],
      'apps/till/server/dev-staff.ts': ["process.env['NODE_ENV']"],
    };
    for (const f of SERVER) {
      const sf = src(f);
      const reads = nodes(sf).filter((n) => ts.isPropertyAccessExpression(n) && n.getText(sf) === 'process.env').map((n) => n.parent.getText(sf));
      expect(reads, f).toEqual(EXPECTED[f] ?? []);
      expect(nodes(sf).filter((n) => ts.isIdentifier(n) && n.text === 'env' && !ts.isPropertyAccessExpression(n.parent)), f).toEqual([]);
    }
  });

  it('only static.ts touches the filesystem, with readFileSync only, under the dist URL', () => {
    for (const f of SERVER) {
      const fs = imports(src(f)).filter((s) => /^(?:node:)?fs(?:\/promises)?$/.test(s));
      expect(fs, f).toEqual(f.endsWith('static.ts') ? ['node:fs'] : []);
    }
    const sf = src('apps/till/server/static.ts');
    const fsNames = sf.statements.filter(ts.isImportDeclaration).filter((d) => (d.moduleSpecifier as ts.StringLiteral).text === 'node:fs')
      .flatMap((d) => (d.importClause?.namedBindings as ts.NamedImports).elements.map((e) => e.name.text));
    expect(fsNames).toEqual(['readFileSync']);
    const reads = nodes(sf).filter((n): n is ts.CallExpression => ts.isCallExpression(n) && n.expression.getText(sf) === 'readFileSync');
    expect(reads.map((c) => c.arguments[0]!.getText(sf))).toEqual(['new URL(rel, dist)']);
    expect(sf.getFullText()).toContain("new URL('../web/dist/', import.meta.url)");
  });

  it('D-417: the guard is the catalogue admin’s, imported — no guard is defined under apps/till', () => {
    const sf = src('apps/till/server/server.ts');
    expect(imports(sf)).toContain('../../catalogue-admin/guard');
    for (const f of SERVER) {
      expect(nodes(src(f)).filter((n) => ts.isFunctionDeclaration(n) && n.name?.text === 'guard'), f).toEqual([]);
    }
  });

  it('S-1-A: the host is the literal 127.0.0.1, `listen` takes no host, and server.listen is only ever given LISTEN_HOST', () => {
    expect(LISTEN_HOST).toBe('127.0.0.1');
    expect(listen.length).toBe(2);
    const sf = src('apps/till/server/server.ts');
    const decl = nodes(sf).find((n): n is ts.VariableDeclaration => ts.isVariableDeclaration(n) && n.name.getText(sf) === 'LISTEN_HOST')!;
    expect(decl.initializer && ts.isStringLiteral(decl.initializer) && decl.initializer.text).toBe('127.0.0.1');
    const listens = nodes(sf).filter((n): n is ts.CallExpression => ts.isCallExpression(n) && /\.listen$/.test(n.expression.getText(sf)));
    expect(listens.map((c) => c.arguments[1]?.getText(sf))).toEqual(['LISTEN_HOST']);
  });

  it('D-437 (10): main.ts declares itself a dev entry point, not a production one', () => {
    expect(readFileSync(`${ROOT}apps/till/server/main.ts`, 'utf8')).toMatch(/DEV entry point[\s\S]*NOT a production entry point/);
  });
});
