/**
 * U-C5 — the admin server end to end (AC-19, AC-20; D-163, D-167, D-168).
 *
 * A real server on an ephemeral port on 127.0.0.1, booted exactly as `npm run admin` boots it
 * (in-memory PGlite -> migrate -> Café Prøve), driven with raw `node:http` so that Host and Origin
 * can be forged. Closed after the file. Every response checked carries the four headers and no
 * `Access-Control-*` header (`expectHardened`).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { type AdminInstance } from '../../../apps/catalogue-admin/boot';
import { ADMIN_SESSION_COOKIE, createAdminSessions, startAdminSession } from '../../../apps/catalogue-admin/auth';
import { createDevTestPepperPort, generateDevTestPepperKey } from '../../../src/staff/index';
import { FORM_BODY_LIMIT_BYTES } from '../../../apps/catalogue-admin/forms';
import { createAdminServer, listen, LISTEN_HOST } from '../../../apps/catalogue-admin/server';
import { STATIC_PATHS } from '../../../apps/catalogue-admin/static';
import type { Db } from '../../../src/db/port';
import { SECURITY_HEADERS } from '../../../apps/catalogue-admin/headers';
import { bootSignedIn, expectHardened, post, rawSocket, send, sessionCookieOf } from './http';

let admin: AdminInstance;
let port: number;

beforeAll(async () => {
  admin = await bootSignedIn();
  port = admin.port;
});

afterAll(async () => {
  await admin?.close();
});

describe('AC-19 · bound to 127.0.0.1 only', () => {
  it('the server is listening on 127.0.0.1 (IPv4) and nowhere else', () => {
    const address = admin.server.address();
    expect(address).not.toBeNull();
    expect(typeof address).toBe('object');
    if (address === null || typeof address === 'string') throw new Error('unreachable');
    expect(address.address).toBe('127.0.0.1');
    expect(address.family).toBe('IPv4');
    expect(LISTEN_HOST).toBe('127.0.0.1');
  });

  function connects(host: string): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = createConnection({ host, port, timeout: 2000 });
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('timeout', () => {
        socket.destroy();
        resolve(false);
      });
      socket.once('error', () => resolve(false));
    });
  }

  it('a connection to this machine\'s non-loopback addresses (and to ::1) is not accepted', async () => {
    const others = Object.values(networkInterfaces())
      .flat()
      .filter((i) => i !== undefined && !i.internal)
      .map((i) => i!.address);
    const hosts = [...others, '::1'];
    const results = await Promise.all(hosts.map(async (host) => [host, await connects(host)] as const));
    expect(results.filter(([, connected]) => connected)).toEqual([]);
    expect(results.length).toBe(hosts.length);
    // The control: the same probe does connect on loopback, so a "false" above means something.
    expect(await connects('127.0.0.1')).toBe(true);
  });
});

describe('AC-20 · the guard runs first, on every request', () => {
  it('GET / with a loopback Host (either spelling) is 200 and hardened', async () => {
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) {
      const res = await send({ port, host });
      expect(res.status, host).toBe(200);
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(res.body).toContain('Varme drikke');
      expectHardened(res);
    }
  });

  it('a forged Host is 403 — rebinding name, wrong port, no port — and still hardened', async () => {
    for (const host of [`evil.example:${port}`, `127.0.0.1:${port + 1}`, '127.0.0.1']) {
      const res = await send({ port, host });
      expect(res.status, String(host)).toBe(403);
      expect(res.body).not.toContain('Varme drikke');
      expectHardened(res);
    }
  });

  it('HTTP/1.1 with NO Host is refused by Node itself (requireHostHeader): a bare 400, no catalogue content, no CORS', async () => {
    // Node answers before our handler runs, so our headers are not on it; it is still a refusal.
    const res = await send({ port, host: null });
    expect(res.status).toBe(400);
    expect(res.body).not.toContain('Varme drikke');
    expect(res.body).not.toContain('Katalog');
    expect(Object.keys(res.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
  });

  it('HTTP/1.0 with NO Host reaches the guard: 403 with the security headers', async () => {
    const res = await rawSocket(port, 'GET / HTTP/1.0\r\n\r\n');
    expect(res.status).toBe(403);
    expect(res.body).not.toContain('Varme drikke');
    expectHardened(res);
  });

  it('a malformed request line gets a minimal hardened 400 with Connection: close (clientError), and the socket closes', async () => {
    for (const text of ['GARBAGE\r\n\r\n', `GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nBad Header Line\r\n\r\n`]) {
      const res = await rawSocket(port, text);
      expect(res.status, JSON.stringify(text)).toBe(400);
      expect(res.headers.connection, JSON.stringify(text)).toBe('close');
      expect(res.body, JSON.stringify(text)).toBe('');
      expect(res.closed, JSON.stringify(text)).toBe(true);
      expectHardened(res);
    }
  });

  it('garbage pipelined after a valid request (response still in flight) closes that socket without a crash', async () => {
    const valid = `GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nCookie: ${sessionCookieOf(port)}\r\n\r\n`;
    const res = await rawSocket(port, `${valid}GARBAGE\r\n\r\n`, 3000);
    expect(res.closed).toBe(true);
    // No raw 400 spliced into the in-flight response: whatever arrived, if anything, is the GET's own
    // response (or nothing at all), never a second status line after it.
    expect((res.body.match(/HTTP\/1\.[01] \d{3}/g) ?? []).length).toBe(0);
    if (res.status !== 0) expect(res.status).toBe(200);
    // The server is still up and serving.
    const after = await send({ port });
    expect(after.status).toBe(200);
    expectHardened(after);
  });

  it('a forged Host is 403 even for a static file and an unknown path (the guard precedes everything)', async () => {
    for (const path of ['/static/admin.css', '/no-such-page']) {
      const res = await send({ port, path, host: `evil.example:${port}` });
      expect(res.status, path).toBe(403);
      expectHardened(res);
    }
  });

  it('a POST without Origin, with Origin null, with a foreign Origin, or cross-loopback is 403 and writes nothing', async () => {
    const before = await send({ port });
    const cases: readonly { origin?: string; host?: string }[] = [
      {},
      { origin: 'null' },
      { origin: 'http://evil.example' },
      { origin: `http://evil.example:${port}` },
      { origin: `http://localhost:${port}` },
      { host: `localhost:${port}`, origin: `http://127.0.0.1:${port}` },
      { host: `evil.example:${port}`, origin: `http://evil.example:${port}` },
    ];
    for (const c of cases) {
      const res = await send({
        port,
        method: 'POST',
        path: '/kategori/opret',
        host: c.host ?? `127.0.0.1:${port}`,
        ...(c.origin === undefined ? {} : { origin: c.origin }),
        contentType: 'application/x-www-form-urlencoded',
        body: 'name=Forfalsket',
      });
      expect(res.status, JSON.stringify(c)).toBe(403);
      expectHardened(res);
    }
    const after = await send({ port });
    expect(after.body).toBe(before.body);
    expect(after.body).not.toContain('Forfalsket');
  });

  it('a same-origin POST passes, is answered 303 (Post/Redirect/Get), and the write is visible on the next GET', async () => {
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) {
      const name = `Ny kategori via ${host.split(':')[0]}`;
      const res = await post(port, '/kategori/opret', { name }, host);
      expect(res.status, host).toBe(303);
      // U-C8 (D-389 #4) moved this pin deliberately: a new category lands on ITS page with a
      // confirmation (`/kategori?id=<uuid>&besked=kategori`), no longer back on `/`. Still 303 + PRG.
      expect(res.headers.location).toMatch(/^\/kategori\?id=[0-9a-f-]{36}&besked=kategori$/);
      expect(res.body).toBe('');
      expectHardened(res);
      expect((await send({ port, host })).body).toContain(name);
    }
  });

  it('HEAD is served as GET with no body; OPTIONS is never a CORS preflight (403 without Origin, 405 with one)', async () => {
    const head = await send({ port, method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
    expectHardened(head);

    const preflight = await send({
      port,
      method: 'OPTIONS',
      origin: 'http://evil.example',
      headers: { 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.status).toBe(403);
    expectHardened(preflight);

    const sameOrigin = await send({ port, method: 'OPTIONS', origin: `http://127.0.0.1:${port}` });
    expect(sameOrigin.status).toBe(405);
    expectHardened(sameOrigin);
  });

  it('404 for an unknown path, 405 (with Allow) for a known path on the wrong method — both hardened', async () => {
    const missing = await send({ port, path: '/nope' });
    expect(missing.status).toBe(404);
    expectHardened(missing);

    const wrongMethod = await send({ port, path: '/kategori/opret' });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.allow).toBe('POST');
    expectHardened(wrongMethod);

    const putToGet = await send({ port, method: 'PUT', path: '/', origin: `http://127.0.0.1:${port}`, contentType: 'application/x-www-form-urlencoded', body: '' });
    expect(putToGet.status).toBe(405);
    expect(putToGet.headers.allow).toBe('GET, HEAD');
    expectHardened(putToGet);
  });
});

describe('AC-20 · static files come from a fixed allow-list, never from a path join', () => {
  it('the allow-list is exactly /static/admin.css, served as text/css and hardened', async () => {
    expect(STATIC_PATHS).toEqual(['/static/admin.css']);
    const res = await send({ port, path: '/static/admin.css' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/css; charset=utf-8');
    expect(res.body).toContain('.banner');
    expectHardened(res);
  });

  it('traversal, encoded traversal, variants and unlisted paths are 404', async () => {
    for (const path of [
      '/static/../package.json',
      '/static/%2e%2e/package.json',
      '/static/..%2fpackage.json',
      '/static/..\\package.json',
      '/package.json',
      '/static/',
      '/static',
      '/static/admin.css/',
      '/static/ADMIN.css',
      '/static//admin.css',
      '/static/admin.css%00',
      '/apps/catalogue-admin/admin-css.ts',
    ]) {
      const res = await send({ port, path });
      expect(res.status, path).toBe(404);
      expect(res.body, path).not.toContain('"name": "pos-all-in-one"');
      expectHardened(res);
    }
  });

  it('static.ts and server.ts never touch the filesystem or join a path', () => {
    const dir = fileURLToPath(new URL('../../../apps/catalogue-admin/', import.meta.url));
    for (const file of ['static.ts', 'server.ts']) {
      const source = readFileSync(join(dir, file), 'utf8');
      expect(source, file).not.toMatch(/node:fs|node:path|readFile|createReadStream|path\.join|path\.resolve|process\.cwd/);
    }
  });
});

describe('forms · 64 KiB cap, urlencoded only', () => {
  const big = (bytes: number): string => `name=${'x'.repeat(bytes - 'name='.length)}`;

  it('a declared body over the cap is 413 and hardened, before the body is read', async () => {
    // Raw socket, a few body bytes only: the 413 goes out with Connection: close before the body
    // arrives, so writing the whole oversize body would race the close (a reset, not a test result).
    const CRLF = String.fromCharCode(13, 10);
    const res = await rawSocket(
      port,
      [
        'POST /kategori/opret HTTP/1.1',
        `Host: 127.0.0.1:${port}`, `Cookie: ${sessionCookieOf(port)}`,
        `Origin: http://127.0.0.1:${port}`,
        'Content-Type: application/x-www-form-urlencoded',
        `Content-Length: ${FORM_BODY_LIMIT_BYTES + 1}`,
        '',
        'name=x',
      ].join(CRLF),
    );
    expect(res.status).toBe(413);
    expect(res.closed).toBe(true);
    expectHardened(res);
  });

  it('a chunked body that streams just past the cap is 413 with Connection: close, and the socket closes', async () => {
    // Raw socket, deterministic: one chunk frame 16 bytes past the cap, no terminating 0-chunk, then
    // nothing more is written. The server must refuse on the overflow, not wait for the body to end.
    const CRLF = String.fromCharCode(13, 10);
    const payload = big(FORM_BODY_LIMIT_BYTES + 16);
    const res = await rawSocket(
      port,
      [
        'POST /kategori/opret HTTP/1.1',
        `Host: 127.0.0.1:${port}`, `Cookie: ${sessionCookieOf(port)}`,
        `Origin: http://127.0.0.1:${port}`,
        'Content-Type: application/x-www-form-urlencoded',
        'Transfer-Encoding: chunked',
        '',
        payload.length.toString(16),
        payload,
      ].join(CRLF) + CRLF,
      3000,
    );
    expect(res.status).toBe(413);
    expect(res.headers.connection).toBe('close');
    expect(res.closed).toBe(true);
    expectHardened(res);
  });

  it('a body exactly at the cap is read (then refused by the service as too long a name: 400, Danish)', async () => {
    const res = await send({
      port,
      method: 'POST',
      path: '/kategori/opret',
      origin: `http://127.0.0.1:${port}`,
      contentType: 'application/x-www-form-urlencoded',
      body: big(FORM_BODY_LIMIT_BYTES),
    });
    expect(res.status).toBe(400);
    expectHardened(res);
  });

  it('a non-form content type is 415', async () => {
    for (const contentType of ['application/json', 'multipart/form-data; boundary=x', 'text/plain']) {
      const res = await send({ port, method: 'POST', path: '/kategori/opret', origin: `http://127.0.0.1:${port}`, contentType, body: '{"name":"x"}' });
      expect(res.status, contentType).toBe(415);
      expectHardened(res);
    }
  });
});

describe('unread bodies · the socket is closed, never drained', () => {
  const CRLF = String.fromCharCode(13, 10);
  const huge = (method: string, path: string, extra: string): string =>
    [`${method} ${path} HTTP/1.1`, `Host: 127.0.0.1:${port}`, `Cookie: ${sessionCookieOf(port)}`, `${extra}Content-Length: 50000000`, '', 'name=x'].join(CRLF);
  const form = `Content-Type: application/x-www-form-urlencoded${CRLF}`;
  const origin = (): string => `Origin: http://127.0.0.1:${port}${CRLF}`;

  const cases = (): readonly (readonly [string, string, number])[] => [
    ['guard 403 (no Origin)', huge('POST', '/kategori/opret', form), 403],
    ['guard 403 (forged Host)', huge('POST', '/kategori/opret', form).replace(`Host: 127.0.0.1:${port}`, `Host: evil.example:${port}`), 403],
    ['413 on a declared length', huge('POST', '/kategori/opret', form + origin()), 413],
    ['415 with a body pending', huge('POST', '/kategori/opret', `Content-Type: application/json${CRLF}` + origin()), 415],
    ['404 with a body pending', huge('POST', '/nope', form + origin()), 404],
    ['405 with a body pending', huge('POST', '/', form + origin()), 405],
  ];

  it('Content-Length: 50_000_000 with a few bytes of body: the refusal arrives with Connection: close, and the socket closes promptly', async () => {
    for (const [label, text, status] of cases()) {
      const res = await rawSocket(port, text, 3000);
      expect(res.status, label).toBe(status);
      expect(res.headers.connection, label).toBe('close');
      expect(res.closed, `${label}: socket still open after ${res.elapsedMs} ms`).toBe(true);
      expect(res.elapsedMs, label).toBeLessThan(2000);
      expectHardened(res);
    }
  });

  it('a complete request keeps its connection (no needless close on an ordinary GET or a fully read POST)', async () => {
    // Raw sockets: node:http with `agent: false` would ask for Connection: close itself.
    const body = 'name=Keep-alive+kategori';
    const requests = [
      [`GET / HTTP/1.1`, `Host: 127.0.0.1:${port}`, `Cookie: ${sessionCookieOf(port)}`, '', ''],
      [
        'POST /kategori/opret HTTP/1.1',
        `Host: 127.0.0.1:${port}`, `Cookie: ${sessionCookieOf(port)}`,
        `Origin: http://127.0.0.1:${port}`,
        'Content-Type: application/x-www-form-urlencoded',
        `Content-Length: ${body.length}`,
        '',
        body,
      ],
    ];
    const expected = [200, 303];
    for (const [i, lines] of requests.entries()) {
      const res = await rawSocket(port, lines.join(CRLF), 750);
      expect(res.status).toBe(expected[i]);
      expect(res.headers.connection).not.toBe('close');
      expect(res.closed, `request ${i} was closed`).toBe(false);
      expectHardened(res);
    }
  });
});

describe('AC-20 · the security headers are pinned', () => {
  it('SECURITY_HEADERS is exactly the four headers plus no-store (U-A6), with the tightened CSP', () => {
    expect(SECURITY_HEADERS).toEqual({
      'Content-Security-Policy':
        "default-src 'self'; base-uri 'none'; script-src 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin', // D-388: no-referrer makes browsers send Origin: null on form POSTs
      'Cache-Control': 'no-store', // U-A6
    });
    expect(Object.isFrozen(SECURITY_HEADERS)).toBe(true);
  });
});

describe('errors · Danish, no stack trace, still hardened', () => {
  it('a CatalogueError on a write is 400 with its Danish message and no stack', async () => {
    const res = await post(port, '/kategori/opret', { name: '   ' });
    expect(res.status).toBe(400);
    expect(res.body).toContain('lang="da"');
    expect(res.body).not.toMatch(/INVALID_NAME|CatalogueError|\n\s+at |\.ts:\d+/);
    expectHardened(res);
  });

  it('NOT_FOUND on a read is 404 with a Danish message', async () => {
    const res = await send({ port, path: '/vare?id=00000000-0000-4000-8000-000000000000' });
    expect(res.status).toBe(404);
    expect(res.body).not.toMatch(/NOT_FOUND|\n\s+at /);
    expectHardened(res);
  });

  it('any other error is one generic Danish 500 page: no message, no stack, hardened', async () => {
    const failing: Db = {
      query: () => Promise.reject(new Error('boom SECRET-DETAIL relation "x" does not exist')),
      transaction: () => Promise.reject(new Error('boom SECRET-DETAIL')),
    };
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sessions = createAdminSessions();
    const token = startAdminSession(sessions, { companyId: '00000000-0000-4000-8000-000000000001', employeeId: '00000000-0000-4000-8000-000000000002', displayName: 'Test' });
    const pepper = createDevTestPepperPort({ keys: new Map([[1, generateDevTestPepperKey()]]), currentVersion: 1 });
    const server = createAdminServer({ db: failing, companyId: '00000000-0000-4000-8000-000000000001', sessions, pepper });
    try {
      const bound = await listen(server, 0);
      const res = await send({ port: bound.port, headers: { Cookie: `${ADMIN_SESSION_COOKIE}=${token}` } });
      expect(res.status).toBe(500);
      expect(res.body).toContain('Der skete en fejl');
      expect(res.body).not.toMatch(/SECRET-DETAIL|boom|relation|\n\s+at |Error/);
      expectHardened(res);
      expect(quiet).toHaveBeenCalled();
      // U-A6: the log line carries the error's class name only, never its message (a sign-in route sits behind this handler).
      expect(JSON.stringify(quiet.mock.calls)).not.toMatch(/SECRET-DETAIL|boom/);
    } finally {
      quiet.mockRestore();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('AC-19 · source scan: the host is a literal, never configurable', () => {
  const DIR = fileURLToPath(new URL('../../../apps/catalogue-admin/', import.meta.url));
  const files = (): string[] => {
    const out: string[] = [];
    const walk = (rel: string): void => {
      for (const e of readdirSync(join(DIR, rel), { withFileTypes: true })) {
        const p = rel === '' ? e.name : `${rel}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else if (/\.(?:ts|js|mjs|cjs)$/.test(e.name)) out.push(p);
      }
    };
    walk('');
    return out.sort();
  };
  const ast = (file: string): ts.SourceFile => ts.createSourceFile(file, readFileSync(join(DIR, file), 'utf8'), ts.ScriptTarget.Latest, true);
  const each = (node: ts.Node, fn: (n: ts.Node) => void): void => {
    fn(node);
    ts.forEachChild(node, (child) => each(child, fn));
  };

  it('the scan sees the admin files', () => {
    expect(files()).toEqual(expect.arrayContaining(['server.ts', 'guard.ts', 'main.ts', 'boot.ts', 'routes.ts', 'static.ts']));
  });

  it("server.ts declares `export const LISTEN_HOST = '127.0.0.1'` as a plain string literal", () => {
    const decls: ts.VariableDeclaration[] = [];
    each(ast('server.ts'), (n) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === 'LISTEN_HOST') decls.push(n);
    });
    expect(decls).toHaveLength(1);
    const [decl] = decls;
    expect(decl!.initializer !== undefined && ts.isStringLiteral(decl!.initializer) && decl!.initializer.text === '127.0.0.1').toBe(true);
    expect((decl!.parent.flags & ts.NodeFlags.Const) !== 0).toBe(true);
    // Declared in server.ts only: no second LISTEN_HOST anywhere in the admin.
    for (const file of files().filter((f) => f !== 'server.ts')) {
      each(ast(file), (n) => {
        if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) expect(n.name.text, file).not.toBe('LISTEN_HOST');
      });
    }
  });

  it('every `.listen(` call passes LISTEN_HOST as the host, and every bare `listen(` takes only (server, port)', () => {
    let methodCalls = 0;
    for (const file of files()) {
      each(ast(file), (n) => {
        if (!ts.isCallExpression(n)) return;
        const callee = n.expression;
        if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'listen') {
          methodCalls += 1;
          const host = n.arguments[1];
          expect(host !== undefined && ts.isIdentifier(host) && host.text === 'LISTEN_HOST', `${file}: ${n.getText()}`).toBe(true);
        } else if (ts.isIdentifier(callee) && callee.text === 'listen') {
          expect(n.arguments, `${file}: ${n.getText()}`).toHaveLength(2);
        }
      });
    }
    expect(methodCalls).toBe(1);
  });

  it('no admin file reads argv; process.env is read only as ADMIN_PORT (main.ts, e2e-main.ts) and NODE_ENV (e2e-main.ts)', () => {
    const envReads: string[] = [];
    for (const file of files()) {
      each(ast(file), (n) => {
        if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'process') {
          expect(n.name.text, `${file}: ${n.getText()}`).not.toBe('argv');
          if (n.name.text === 'env') {
            const parent = n.parent;
            const key =
              ts.isPropertyAccessExpression(parent) && parent.expression === n
                ? parent.name.text
                : ts.isElementAccessExpression(parent) && parent.expression === n && ts.isStringLiteralLike(parent.argumentExpression)
                  ? parent.argumentExpression.text
                  : '<whole process.env>';
            envReads.push(`${file}:${key}`);
          }
        }
      });
      expect(readFileSync(join(DIR, file), 'utf8'), file).not.toMatch(/\bargv\b|\bparseArgs\b/);
    }
    // U-A6: the test-only entry also reads NODE_ENV (to refuse anything but `test`) and ADMIN_PORT.
    expect([...envReads].sort()).toEqual(['e2e-main.ts:ADMIN_PORT', 'e2e-main.ts:NODE_ENV', 'main.ts:ADMIN_PORT']);
  });
});
