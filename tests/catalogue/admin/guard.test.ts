/**
 * U-C5 — AC-20: the pure request guard, full matrix (D-163, D-168).
 */
import { describe, expect, it } from 'vitest';

import { guard, type GuardInput } from '../../../apps/catalogue-admin/guard';
import { SECURITY_HEADERS } from '../../../apps/catalogue-admin/headers';

const PORT = 4317;
const OK = { ok: true };
const DENY = { ok: false, status: 403 };
const g = (input: Partial<GuardInput>): ReturnType<typeof guard> =>
  guard({ method: 'GET', host: `127.0.0.1:${PORT}`, origin: undefined, port: PORT, ...input });

describe('guard · Host (every method)', () => {
  for (const host of [`127.0.0.1:${PORT}`, `localhost:${PORT}`, `LOCALHOST:${PORT}`]) {
    it(`accepts the loopback Host ${host} for GET and HEAD without an Origin`, () => {
      expect(g({ host })).toEqual(OK);
      expect(g({ host, method: 'HEAD' })).toEqual(OK);
    });
  }

  const bad: readonly (readonly [string, string | undefined])[] = [
    ['missing Host', undefined],
    ['empty Host', ''],
    ['DNS-rebinding name on the right port', `evil.example:${PORT}`],
    ['a name that merely starts with localhost', `localhost.evil.example:${PORT}`],
    ['loopback without a port', '127.0.0.1'],
    ['localhost without a port', 'localhost'],
    ['wrong port', `127.0.0.1:${PORT + 1}`],
    ['another loopback address', `127.0.0.2:${PORT}`],
    ['IPv6 loopback', `[::1]:${PORT}`],
    ['the any-address', `0.0.0.0:${PORT}`],
    ['a LAN address', `192.168.1.10:${PORT}`],
    ['userinfo smuggling', `127.0.0.1:${PORT}@evil.example`],
    ['trailing junk', `127.0.0.1:${PORT}/`],
  ];
  for (const [label, host] of bad) {
    it(`refuses ${label} (${JSON.stringify(host)}) with 403, for GET and for a same-origin POST`, () => {
      expect(g({ host })).toEqual(DENY);
      expect(g({ host, method: 'POST', origin: `http://${host ?? ''}` })).toEqual(DENY);
    });
  }

  it('refuses everything when the port is not a real port', () => {
    for (const port of [0, -1, 65536, Number.NaN, 4317.5]) {
      expect(g({ port, host: `127.0.0.1:${port}` }), String(port)).toEqual(DENY);
    }
  });
});

describe('guard · Origin on writes', () => {
  for (const host of [`127.0.0.1:${PORT}`, `localhost:${PORT}`]) {
    it(`a POST from the same origin (http://${host}) passes`, () => {
      expect(g({ host, method: 'POST', origin: `http://${host}` })).toEqual(OK);
    });
  }

  const badOrigins: readonly (readonly [string, string | undefined])[] = [
    ['no Origin', undefined],
    ['Origin null (sandboxed frame, file:, redirect)', 'null'],
    ['a foreign site', 'http://evil.example'],
    ['a rebinding name on the right port', `http://evil.example:${PORT}`],
    ['https instead of http', `https://127.0.0.1:${PORT}`],
    ['the wrong port', `http://127.0.0.1:${PORT + 1}`],
    ['the other loopback spelling (a different origin)', `http://localhost:${PORT}`],
    ['a trailing slash', `http://127.0.0.1:${PORT}/`],
    ['empty', ''],
  ];
  for (const method of ['POST', 'PUT', 'PATCH', 'OPTIONS', 'get', 'TRACE']) {
    for (const [label, origin] of badOrigins) {
      it(`${method} with ${label} -> 403`, () => {
        expect(g({ method, origin })).toEqual(DENY);
      });
    }
  }

  it('GET and HEAD need no Origin, and a foreign Origin on a GET does not unlock anything (reads only)', () => {
    expect(g({ method: 'GET' })).toEqual(OK);
    expect(g({ method: 'HEAD' })).toEqual(OK);
    expect(g({ method: 'GET', origin: 'http://evil.example' })).toEqual(OK);
  });

  it('a non-GET/HEAD method with a good Origin passes the guard (routing then answers 405)', () => {
    expect(g({ method: 'OPTIONS', origin: `http://127.0.0.1:${PORT}` })).toEqual(OK);
  });
});

/**
 * D-388 regression. The tests elsewhere set a synthetic `Origin`, so they never saw what a REAL
 * browser sends. Fetch spec, "append a request `Origin` header": for a request whose method is
 * neither GET nor HEAD, when the request's referrer policy is `no-referrer` the serialized origin is
 * set to `null`; otherwise the request's origin is serialized. (For a same-origin POST, no other
 * policy changes the value.) So under `Referrer-Policy: no-referrer` every form POST arrives with
 * `Origin: null` and the guard refuses it: every write in Chrome was a 403.
 */
function browserOriginOnSameOriginFormPost(referrerPolicy: string, pageOrigin: string): string {
  return referrerPolicy.trim().toLowerCase() === 'no-referrer' ? 'null' : pageOrigin;
}

describe('guard · what a real browser sends on the admin\'s own form POST (D-388)', () => {
  const page = `http://127.0.0.1:${PORT}`;

  it('the model: no-referrer gives "null", any other policy gives the page origin', () => {
    expect(browserOriginOnSameOriginFormPost('no-referrer', page)).toBe('null');
    for (const policy of ['same-origin', 'strict-origin', 'strict-origin-when-cross-origin', 'origin', 'no-referrer-when-downgrade']) {
      expect(browserOriginOnSameOriginFormPost(policy, page), policy).toBe(page);
    }
  });

  it('the admin\'s served Referrer-Policy makes the browser send the real origin, and the guard accepts it', () => {
    const served = SECURITY_HEADERS['Referrer-Policy']!;
    const origin = browserOriginOnSameOriginFormPost(served, page);
    expect(origin).toBe(page);
    expect(g({ method: 'POST', origin })).toEqual(OK);
    expect(g({ method: 'POST', host: `localhost:${PORT}`, origin: browserOriginOnSameOriginFormPost(served, `http://localhost:${PORT}`) })).toEqual(OK);
  });

  it('the guard still refuses Origin "null" (it is not loosened to make browsers work)', () => {
    expect(g({ method: 'POST', origin: 'null' })).toEqual(DENY);
    expect(g({ method: 'POST', origin: browserOriginOnSameOriginFormPost('no-referrer', page) })).toEqual(DENY);
  });
});
