/**
 * U-A7b — structural checks on the till server's source for the session routes (PLAN-AUTH-UNITS §4.2 ACs 11-12;
 * §5 items 1, 3, 12, 15; SA-5 (5), (7)). The behavioural twins are `session-routes.test.ts` and, for the bind, guard and
 * headers, `tests/checkout/till-server/server.test.ts` + `scan.test.ts`.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { SECURITY_HEADERS } from '../../../apps/till/server/headers';
import { LISTEN_HOST } from '../../../apps/till/server/server';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const DIR = 'apps/till/server';
// Recursive, so a new file in a subdirectory (e.g. U-A4b's routes/correction.ts) is scanned and pinned too.
const FILES: string[] = [];
{
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist') continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.ts')) FILES.push(relative(ROOT, full).split('\\').join('/'));
    }
  };
  walk(join(ROOT, DIR));
}
const src = (f: string): ts.SourceFile => ts.createSourceFile(f, readFileSync(join(ROOT, f), 'utf8'), ts.ScriptTarget.Latest, true);
const nodes = (sf: ts.SourceFile): ts.Node[] => { const out: ts.Node[] = []; const v = (n: ts.Node): void => { out.push(n); ts.forEachChild(n, v); }; v(sf); return out; };
const specs = (sf: ts.SourceFile, valuesOnly = false): string[] => nodes(sf).flatMap((n) =>
  (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier !== undefined && ts.isStringLiteral(n.moduleSpecifier)
    && !(valuesOnly && ((ts.isImportDeclaration(n) && n.importClause?.isTypeOnly === true) || (ts.isExportDeclaration(n) && n.isTypeOnly)))
    ? [n.moduleSpecifier.text] : []);

describe('AC 11 · loopback, guard and headers are unchanged', () => {
  it('the files are the expected set (a new file in apps/till/server is a review event)', () => {
    expect(FILES.map((f) => f.slice(DIR.length + 1)).sort()).toEqual(
      ['auth.ts', 'boot.ts', 'dev-key.ts', 'dev-staff.ts', 'e2e-main.ts', 'headers.ts', 'main.ts', 'routes.ts', 'routes/catalogue-lookup.ts', 'routes/correction.ts', 'routes/day-end.ts', 'routes/kitchen.ts', 'routes/z-download.ts', 'server.ts', 'static.ts']);   // routes/catalogue-lookup.ts: U-H1 (item 12); routes/kitchen.ts: U-K3 (item 8, D-1462)
  });

  it('LISTEN_HOST is the literal 127.0.0.1, server.ts imports the admin\'s guard and SECURITY_HEADERS, and no file names a wider address', () => {
    expect(LISTEN_HOST).toBe('127.0.0.1');
    const sf = src(`${DIR}/server.ts`);
    expect(specs(sf)).toEqual(expect.arrayContaining(['../../catalogue-admin/guard', './headers']));
    expect(nodes(sf).filter((n): n is ts.CallExpression => ts.isCallExpression(n) && n.expression.getText(sf) === 'guard')).toHaveLength(1);
    expect(sf.getFullText()).toMatch(/\.\.\.SECURITY_HEADERS/);
    expect(Object.keys(SECURITY_HEADERS).sort()).toEqual(['Cache-Control', 'Content-Security-Policy', 'Referrer-Policy', 'X-Content-Type-Options', 'X-Frame-Options']);
    for (const f of FILES) {
      for (const n of nodes(src(f))) if (ts.isStringLiteralLike(n)) expect(n.text, f).not.toMatch(/0\.0\.0\.0|^::$|^localhost$|Access-Control/i);
    }
  });

  it('the guard runs first in handle(): it is the first statement after the method is read', () => {
    const text = readFileSync(join(ROOT, DIR, 'server.ts'), 'utf8');
    const handle = text.slice(text.indexOf('async function handle('));
    expect(handle.indexOf('guard(')).toBeGreaterThan(0);
    expect(handle.indexOf('guard(')).toBeLessThan(handle.indexOf('bearerToken('));
    expect(handle.indexOf('bearerToken(')).toBeLessThan(handle.indexOf('isJson(req)'));
    expect(handle.indexOf('isJson(req)')).toBeLessThan(handle.indexOf("req.headers['idempotency-key']"));
    expect(handle.indexOf("req.headers['idempotency-key']")).toBeLessThan(handle.indexOf('readBody('));
    expect(handle.indexOf('readBody(')).toBeLessThan(handle.indexOf('cache.run('));
  });
});

describe('SA-5 (5) / §5 item 15 · the one bearer parser; no Cookie read; no header ever logged', () => {
  it('only auth.ts reads `authorization`, and only inside bearerToken; no file reads `cookie` or `rawHeaders`', () => {
    const reads: string[] = [];
    for (const f of FILES) {
      const sf = src(f);
      for (const n of nodes(sf)) {
        const name = ts.isPropertyAccessExpression(n) ? n.name.text : ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression) ? n.argumentExpression.text : undefined;
        if (name === undefined) continue;
        if (/^(?:authorization|cookie|rawHeaders|set-cookie|setcookie)$/i.test(name)) {
          let p: ts.Node | undefined = n;
          while (p !== undefined && !(ts.isFunctionDeclaration(p) && p.name !== undefined)) p = p.parent;
          reads.push(`${f}:${name}:${p !== undefined && ts.isFunctionDeclaration(p) ? p.name!.text : '<top>'}`);
        }
      }
    }
    expect(reads).toEqual([`${DIR}/auth.ts:authorization:bearerToken`]);
  });

  it('no console.* call in apps/till/server passes a request, response, header, body, PIN or token value', () => {
    const calls: string[] = [];
    for (const f of FILES) {
      const sf = src(f);
      for (const n of nodes(sf)) {
        if (!ts.isCallExpression(n) || !/^console\.(?:log|info|warn|error|debug|trace)$/.test(n.expression.getText(sf))) continue;
        for (const a of n.arguments) {
          for (const id of [a, ...nodes(a as unknown as ts.SourceFile).filter(ts.isIdentifier)] as ts.Node[]) {
            if (ts.isIdentifier(id) && /^(?:req|res|request|response|headers|body|text|pin|confirmation|token|typed|authorization|employeeId|operator|error|e|err)$/i.test(id.text)) {
              calls.push(`${f}: console arg ${id.text}`);
            }
          }
        }
      }
    }
    // The only console calls that name an error say `name` (a class name matched against /^[A-Za-z]{1,64}$/), never the error itself.
    expect(calls).toEqual([]);
  });

  it('no file in apps/till/server stringifies a request body or header (JSON.stringify is only ever given a reply body or a startup value)', () => {
    for (const f of FILES) {
      const sf = src(f);
      for (const n of nodes(sf)) {
        if (ts.isCallExpression(n) && n.expression.getText(sf) === 'JSON.stringify') {
          expect(n.arguments[0]!.getText(sf), f).toMatch(/^(?:r\.body|nodeEnv|address|raw|f)$/); // a reply body, or an env/address/port/manifest value in a startup error
        }
      }
    }
  });
});

describe('§5 items 2, 11, 12 · who may reach what', () => {
  it('no apps/till/server file other than dev-staff.ts calls hashNewPin, and none calls verifyPin or verifyEmployeePin (every PIN check is signIn -> verifyEmployeePin)', () => {
    for (const f of FILES) {
      const ids = new Set(nodes(src(f)).filter(ts.isIdentifier).map((n) => n.text));
      expect(ids.has('verifyPin'), f).toBe(false);
      expect(ids.has('verifyEmployeePin'), f).toBe(false);
      expect(ids.has('hashNewPin'), f).toBe(f === `${DIR}/dev-staff.ts`);
    }
  });

  it('routes.ts takes NO value import from src/staff or src/core (types only): a handler cannot call a core function', () => {
    const sf = src(`${DIR}/routes.ts`);
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
      if (/src\/(?:staff|core)/.test(st.moduleSpecifier.text)) expect(st.importClause?.isTypeOnly, st.moduleSpecifier.text).toBe(true);
    }
    // No file under apps/till/server imports src/core or an authority path, ever. U-A4b's one wiring is exact:
    // routes.ts spreads CORRECTION_ROUTES from './routes/correction' (value), and that file reaches core ONLY
    // through src/checkout/correction — the single file the D-107 boundary scan allows (tests/checkout/boundary).
    for (const f of FILES) {
      expect(specs(src(f)).filter((s) => /src\/core|authority/.test(s)), f).toEqual([]);
      for (const s of specs(src(f), true)) {   // value imports only
        if (/correction/.test(s)) {
          expect([
            `${DIR}/routes.ts|./routes/correction`,                              // spreads CORRECTION_ROUTES
            `${DIR}/routes/correction.ts|../../../../src/checkout/correction`,   // the route talks to the service
            `${DIR}/boot.ts|../../../src/checkout/correction`,                   // wires createCorrectionService
            `${DIR}/server.ts|../../../src/checkout/correction`,                 // maps CorrectionRefusal in toErrorReply
          ], `${f} value-imports ${s}`).toContain(`${f}|${s}`);
        }
      }
    }
  });

  it('dev-only files: only boot.ts imports dev-staff.ts; nothing imports e2e-main.ts or main.ts; nothing under src/ or the other apps imports apps/till/server', () => {
    const importers = (target: string): string[] => {
      const out: string[] = [];
      const walkDir = (dir: string): void => {
        for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
          if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.git') continue;
          const rel = `${dir}/${e.name}`;
          if (e.isDirectory()) walkDir(rel);
          else if (/\.(?:ts|tsx|mts)$/.test(e.name) && !rel.startsWith('tests/')) {
            for (const s of specs(src(rel), true)) { // value imports: `main.ts`/`e2e-main.ts` take the `DevStaffKey` TYPE only
              if (s.startsWith('.') && relative(ROOT, resolve(dirname(join(ROOT, rel)), s)).replace(/\.(?:js|ts)$/, '') === target) out.push(rel);
            }
          }
        }
      };
      for (const d of ['src', 'apps', 'db', 'tools']) walkDir(d);
      return out;
    };
    expect(importers(`${DIR}/dev-staff`)).toEqual([`${DIR}/boot.ts`]);
    expect(importers(`${DIR}/e2e-main`)).toEqual([]);
    expect(importers(`${DIR}/main`)).toEqual([]);
    expect(importers(`${DIR}/boot`)).toEqual([`${DIR}/server.ts`]);
  });
});

describe('AC 12 · main.ts: no TTY or a bad NODE_ENV exits BEFORE listening; no PIN from env, argv, a file or a default', () => {
  it('main.ts reads no argv, no file, and its console output never names a PIN variable', () => {
    for (const f of [`${DIR}/main.ts`, `${DIR}/dev-staff.ts`, `${DIR}/boot.ts`]) {
      const text = readFileSync(join(ROOT, f), 'utf8');
      expect(text, f).not.toMatch(/process\.argv|readFileSync|readFile\(|createReadStream|process\.env\[['"](?!NODE_ENV|TILL_PORT)/);
    }
    const sf = src(`${DIR}/main.ts`);
    const hidden = nodes(sf).filter((n): n is ts.CallExpression => ts.isCallExpression(n) && n.expression.getText(sf) === 'readHidden');
    expect(hidden.length).toBeGreaterThanOrEqual(2); // the PIN and its confirmation are read hidden, from the TTY
    expect(readFileSync(join(ROOT, DIR, 'main.ts'), 'utf8')).toContain('setRawMode(true)');
    // the exits come before the first call that boots or listens
    const text = sf.getFullText();
    expect(text.indexOf("nodeEnv !== 'development'")).toBeLessThan(text.indexOf('await startTill('));
    expect(text.indexOf('process.stdin.isTTY')).toBeLessThan(text.indexOf('await startTill('));
  });

  const run = (file: string, env: Record<string, string | undefined>): { status: number | null; stdout: string; stderr: string } => {
    const full: Record<string, string> = {};
    for (const [k, v] of Object.entries({ ...process.env, ...env })) if (v !== undefined) full[k] = v;
    const r = spawnSync(process.execPath, [join(ROOT, 'node_modules/tsx/dist/cli.mjs'), join(ROOT, file)], {
      env: full, input: '830516\n830516\n', encoding: 'utf8', timeout: 60_000, cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  const freePort = (): Promise<number> => new Promise((ok, no) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); });
    s.on('error', no);
  });
  const listening = (port: number): Promise<boolean> => new Promise((done) => {
    const s = createServer();
    s.once('error', () => done(true)); // EADDRINUSE: something is listening
    s.listen(port, '127.0.0.1', () => s.close(() => done(false)));
  });

  it('without a TTY on stdin (piped PINs are ignored), NODE_ENV=development: exit 1, nothing printed to stdout, nothing listening', async () => {
    const port = await freePort();
    const r = run(`${DIR}/main.ts`, { NODE_ENV: 'development', TILL_PORT: String(port) });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/terminal/i);
    expect(r.stdout).toBe('');
    expect(r.stderr + r.stdout).not.toContain('830516');
    expect(await listening(port)).toBe(false);
  }, 70_000);

  it.each([[undefined], ['production'], ['Production'], ['staging'], ['']])('NODE_ENV=%j: exit 1 before it prompts, seeds or listens', async (nodeEnv) => {
    const port = await freePort();
    const r = run(`${DIR}/main.ts`, { NODE_ENV: nodeEnv, TILL_PORT: String(port) });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/NODE_ENV/);
    expect(r.stdout).toBe('');
    expect(await listening(port)).toBe(false);
  }, 70_000);

  it('e2e-main.ts refuses unless NODE_ENV is exactly "test" (development, unset, production)', async () => {
    for (const nodeEnv of ['development', undefined, 'production']) {
      const port = await freePort();
      const r = run(`${DIR}/e2e-main.ts`, { NODE_ENV: nodeEnv, TILL_PORT: String(port) });
      expect(r.status, String(nodeEnv)).toBe(1);
      expect(r.stderr).toMatch(/NODE_ENV=test/);
      expect(await listening(port)).toBe(false);
    }
  }, 120_000);
});
