/**
 * U-A6 — the catalogue admin behind manager sign-in (PLAN-AUTH-UNITS §3.3 AC 1-14, §8 SA-2/SA-3/SA-4).
 *
 * Real server, real in-memory PGlite, real `verifyEmployeePin` with a counting dev pepper. Raw `node:http`,
 * so Host/Origin/Cookie can be forged. One `console.*` spy runs across the whole file (AC 11).
 */
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  ADMIN_ABSOLUTE_MS,
  ADMIN_IDLE_MS,
  ADMIN_SESSION_COOKIE,
  adminSessionCount,
  createAdminSessionsWithClock,
  startAdminSession,
} from '../../../apps/catalogue-admin/auth';
import { ADMIN_DEV_EMP_ID, type AdminInstance } from '../../../apps/catalogue-admin/boot';
import { ADMIN_CSS } from '../../../apps/catalogue-admin/admin-css';
import { html, layout, withOperatorBar } from '../../../apps/catalogue-admin/html';
import { ROUTES } from '../../../apps/catalogue-admin/routes';
import { LISTEN_HOST } from '../../../apps/catalogue-admin/server';
import {
  createDevTestPepperPort,
  createEmployee,
  generateDevTestPepperKey,
  type PepperPort,
} from '../../../src/staff/index';
import { recoverManagerPin } from '../../../src/staff/bootstrap';
import { createManagerOnHost } from '../../../src/staff/host-create';
import { bootSignedIn, cookiePair, expectHardened, managerId, post, rawSocket, send, TEST_MANAGER_PIN, type RawResponse } from './http';

const ADMIN_DIR = fileURLToPath(new URL('../../../apps/catalogue-admin/', import.meta.url));
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const GENERIC_401 = 'Forkert PIN, eller ingen adgang.';
const NOT_SIGNED_IN = 'Du er ikke logget ind.';

function countingPepper(): { port: PepperPort; calls: () => number } {
  const inner = createDevTestPepperPort({ keys: new Map([[1, generateDevTestPepperKey()]]), currentVersion: 1 });
  let n = 0;
  return {
    port: {
      current: () => {
        n += 1;
        return inner.current();
      },
      byVersion: (v) => {
        n += 1;
        return inner.byVersion(v);
      },
    },
    calls: () => n,
  };
}

// AC 11: one spy for the whole file. Anything any test makes the server log lands here.
const logs = ['log', 'info', 'warn', 'error', 'debug'].map((m) => vi.spyOn(console, m as 'log').mockImplementation(() => {}));
/** Every token this file's sign-ins minted, for the file-level log check (N-2). */
const MINTED: string[] = [];
afterAll(() => {
  // AC 11, file-wide: nothing any test made the server log holds a PIN used here or a session token.
  const logged = JSON.stringify(logs.flatMap((s) => s.mock.calls));
  for (const secret of [TEST_MANAGER_PIN, '604273', ...wrongPins, ...MINTED]) expect(logged, 'a secret in a log line').not.toContain(secret);
  for (const spy of logs) spy.mockRestore();
});

const wrongPins = ['111112', '222223', '333334', '444445', '555556', '666667'];

const signIn = async (port: number, employeeId: string, pin: string, extraHeaders: Record<string, string> = {}): Promise<RawResponse> => {
  const res = await signInRaw(port, employeeId, pin, extraHeaders);
  const set = res.headers['set-cookie'];
  if (set !== undefined) MINTED.push(cookiePair(set).split('=')[1]!);
  return res;
};

const signInRaw = (port: number, employeeId: string, pin: string, extraHeaders: Record<string, string> = {}): Promise<RawResponse> =>
  send({
    port,
    method: 'POST',
    path: '/log-ind',
    anonymous: true,
    origin: `http://127.0.0.1:${port}`,
    contentType: 'application/x-www-form-urlencoded',
    body: new URLSearchParams({ employeeId, pin }).toString(),
    headers: extraHeaders,
  });

const withCookie = (cookie: string): { Cookie: string } => ({ Cookie: cookie });

async function tableCounts(admin: AdminInstance): Promise<Record<string, number>> {
  const tables = await admin.db.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name",
  );
  const out: Record<string, number> = {};
  for (const { table_name } of tables) {
    const [row] = await admin.db.query<{ n: string }>(`SELECT count(*)::text AS n FROM "${table_name}"`);
    out[table_name] = Number(row?.n);
  }
  return out;
}

describe('AC 1, 2 · no session', () => {
  let admin: AdminInstance;
  beforeAll(async () => {
    admin = await bootSignedIn({ signIn: false });
  });
  afterAll(async () => {
    await admin.close();
  });

  it('every kind:"write" route answers an unauthenticated POST with 401, calls nothing and changes nothing', async () => {
    const before = await tableCounts(admin);
    const writes = ROUTES.filter((r) => r.kind === 'write');
    expect(writes.length).toBeGreaterThan(30);
    for (const route of writes) {
      const res = await post(admin.port, route.path, { name: 'Intet', id: 'x' }, undefined, true);
      expect(res.status, route.path).toBe(401);
      expect(res.body, route.path).toContain(NOT_SIGNED_IN);
      expectHardened(res);
    }
    expect(await tableCounts(admin)).toEqual(before);
  });

  it('an unknown path or an unsupported method with no session is also 303/401: nothing is revealed', async () => {
    expect((await send({ port: admin.port, path: '/findes-ikke', anonymous: true })).status).toBe(303);
    expect((await post(admin.port, '/findes-ikke', {}, undefined, true)).status).toBe(401);
    const put = await send({ port: admin.port, method: 'PUT', path: '/kategori/gem', origin: `http://127.0.0.1:${admin.port}`, anonymous: true });
    expect(put.status).toBe(401);
  });

  it('every read route: GET and HEAD -> 303 to /log-ind, no next= parameter, HEAD has no body', async () => {
    const reads = ROUTES.filter((r) => r.kind === 'read');
    for (const route of reads) {
      const get = await send({ port: admin.port, path: route.path, anonymous: true });
      expect(get.status, route.path).toBe(303);
      expect(get.headers.location, route.path).toBe('/log-ind');
      expectHardened(get);
      const head = await send({ port: admin.port, method: 'HEAD', path: route.path, anonymous: true });
      expect(head.status, `HEAD ${route.path}`).toBe(303);
      expect(head.headers.location).toBe('/log-ind');
      expect(head.body).toBe('');
    }
  });

  it('the CSS and the sign-in page need no session', async () => {
    expect((await send({ port: admin.port, path: '/static/admin.css', anonymous: true })).status).toBe(200);
    const page = await send({ port: admin.port, path: '/log-ind', anonymous: true });
    expect(page.status).toBe(200);
    expect(page.body).toContain('Leder – dev');
    expect(page.body).not.toContain('action="/log-ud"');
  });

  it('SA-3.5 · auth before body: an unauthenticated write with a huge declared body is refused at once, connection closing', async () => {
    const res = await rawSocket(
      admin.port,
      `POST /vare/gem HTTP/1.1\r\nHost: 127.0.0.1:${admin.port}\r\nOrigin: http://127.0.0.1:${admin.port}\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: 50000\r\n\r\nname=a`,
    );
    expect(res.status).toBe(401);
    expect(res.closed).toBe(true);
  });
});

describe('AC 3, 4, 5 · sign-in, one refusal text, the lock', () => {
  let admin: AdminInstance;
  let pepper: ReturnType<typeof countingPepper>;
  let managerUuid: string;
  let staffId: string;
  let deactivatedManagerId: string;
  beforeAll(async () => {
    pepper = countingPepper();
    admin = await bootSignedIn({ signIn: false, pepper: pepper.port });
    managerUuid = await managerId(admin);
    const staff = await createEmployee(admin.db, { companyId: admin.companyId, empId: 'S1', firstName: 'Kasse', surName: 'Medarbejder', role: 'staff' });
    staffId = staff.id;
    const second = await createManagerOnHost(admin.db, { companyId: admin.companyId, empId: 'M2', firstName: 'Anden', surName: 'Leder' });
    expect((await recoverManagerPin(admin.db, { companyId: admin.companyId, employeeId: second.id, pin: '604273', confirmation: '604273', pepper: pepper.port })).ok).toBe(true);
    // U-A5b made `deactivateEmployee` grant-gated; this test's throwaway DB just needs the row deactivated.
    await admin.db.query('UPDATE employee SET deactivated_at = now() WHERE id = $1', [second.id]);
    deactivatedManagerId = second.id;
  });
  afterAll(async () => {
    await admin.close();
  });

  it('AC 3 · the right PIN: 303 to /, a cookie with exactly HttpOnly, SameSite=Strict, Path=/ — and it authorises a write', async () => {
    const res = await signIn(admin.port, managerUuid, TEST_MANAGER_PIN);
    expect(res.status).toBe(303);
    expect(res.headers.location).toBe('/');
    expectHardened(res);
    const setCookie = res.headers['set-cookie'];
    expect(setCookie).toHaveLength(1);
    const parts = setCookie![0]!.split('; ');
    expect(parts[0]).toMatch(new RegExp(`^${ADMIN_SESSION_COOKIE}=[A-Za-z0-9_-]{43}$`));
    expect(parts.slice(1)).toEqual(['HttpOnly', 'SameSite=Strict', 'Path=/']);
    const cookie = cookiePair(setCookie);

    const write = await send({
      port: admin.port,
      method: 'POST',
      path: '/kategori/opret',
      origin: `http://127.0.0.1:${admin.port}`,
      contentType: 'application/x-www-form-urlencoded',
      body: 'name=Efter+login',
      headers: withCookie(cookie),
      anonymous: true,
    });
    expect(write.status).toBe(303);
    const overview = await send({ port: admin.port, headers: withCookie(cookie), anonymous: true });
    expect(overview.status).toBe(200);
    expect(overview.body).toContain('Efter login');
    expect(overview.body).toContain('Logget ind som Leder – dev');
    expect(overview.body).toContain('action="/log-ud"');
  }, 60_000);

  it('AC 4 · wrong PIN, unknown id, staff role, deactivated manager: the same 401 body byte for byte; staff and unknown make zero pepper calls', async () => {
    const wrong = await signIn(admin.port, managerUuid, '111112');
    expect(wrong.status).toBe(401);
    expect(wrong.body).toContain(GENERIC_401);
    expect(pepper.calls()).toBeGreaterThan(0);

    const before = pepper.calls();
    const unknown = await signIn(admin.port, '0aaaaaaa-0000-4000-8000-000000000000', TEST_MANAGER_PIN);
    const staff = await signIn(admin.port, staffId, TEST_MANAGER_PIN);
    const deactivated = await signIn(admin.port, deactivatedManagerId, '604273');
    expect(pepper.calls()).toBe(before);
    for (const res of [unknown, staff, deactivated]) {
      expect(res.status).toBe(401);
      expect(res.body).toBe(wrong.body);
      expect(res.headers['set-cookie']).toBeUndefined();
      expectHardened(res);
    }
  }, 60_000);

  it('SA-2 · a PIN of the wrong shape, or a malformed body, is 400 before the core: no pepper call', async () => {
    const before = pepper.calls();
    for (const pin of ['12a4', '123', '1234567', '1'.repeat(65), '', ' 8305']) {
      const res = await signIn(admin.port, managerUuid, pin);
      expect(res.status, JSON.stringify(pin)).toBe(400);
    }
    const raw = (body: string): Promise<RawResponse> =>
      send({ port: admin.port, method: 'POST', path: '/log-ind', anonymous: true, origin: `http://127.0.0.1:${admin.port}`, contentType: 'application/x-www-form-urlencoded', body });
    for (const body of [
      `employeeId=${managerUuid}`,
      `pin=${TEST_MANAGER_PIN}`,
      `employeeId=${managerUuid}&pin=${TEST_MANAGER_PIN}&extra=1`,
      `employeeId=${managerUuid}&employeeId=${managerUuid}&pin=${TEST_MANAGER_PIN}`,
      `employeeId=not-a-uuid&pin=${TEST_MANAGER_PIN}`,
      `employeeId=${managerUuid.toUpperCase()}&pin=${TEST_MANAGER_PIN}`, // N-3: lower-case ids only
    ]) {
      expect((await raw(body)).status, body).toBe(400);
    }
    expect(pepper.calls()).toBe(before);
    const json = await send({ port: admin.port, method: 'POST', path: '/log-ind', anonymous: true, origin: `http://127.0.0.1:${admin.port}`, contentType: 'application/json', body: '{"pin":1234}' });
    expect(json.status).toBe(415);
  });

  it('AC 5 · the 5th wrong PIN is 423 with the lock end, and a staff.account_changed "locked" event has no register or location', async () => {
    const fresh = await bootSignedIn({ signIn: false });
    try {
      const id = await managerId(fresh);
      for (let i = 0; i < 4; i += 1) expect((await signIn(fresh.port, id, wrongPins[i]!)).status).toBe(401);
      const fifth = await signIn(fresh.port, id, wrongPins[4]!);
      expect(fifth.status).toBe(423);
      expect(fifth.body).toMatch(/Kontoen er låst indtil kl\. \d{2}[.:]\d{2}\./);
      expectHardened(fifth);
      const events = await fresh.db.query<{ cash_register_id: string | null; location_id: string | null; payload: { change?: string } }>(
        "SELECT cash_register_id, location_id, payload FROM journal_event WHERE event_type = 'staff.account_changed'",
      );
      const locked = events.filter((e) => e.payload.change === 'locked');
      expect(locked).toHaveLength(1);
      expect(locked[0]).toMatchObject({ cash_register_id: null, location_id: null });
      // Even the right PIN is refused while locked.
      expect((await signIn(fresh.port, id, TEST_MANAGER_PIN)).status).toBe(423);
    } finally {
      await fresh.close();
    }
  }, 60_000);
});

describe('AC 6 · the back-office throttle is reachable', () => {
  it('after 20 failures the next attempt inside 2 s is 429 with Retry-After and no pepper call', async () => {
    const pepper = countingPepper();
    const admin = await bootSignedIn({ signIn: false, pepper: pepper.port });
    try {
      const id = await managerId(admin);
      for (let i = 0; i < 20; i += 1) {
        const res = await signIn(admin.port, id, wrongPins[i % wrongPins.length]!);
        expect([401, 423], `attempt ${i + 1}`).toContain(res.status);
      }
      const before = pepper.calls();
      const res = await signIn(admin.port, id, TEST_MANAGER_PIN);
      expect(res.status).toBe(429);
      expect(res.headers['retry-after']).toMatch(/^[1-9]\d*$/);
      expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(2);
      expect(res.body).toContain('For mange forsøg');
      expect(pepper.calls()).toBe(before);
      expectHardened(res);
      expect(res.headers['set-cookie']).toBeUndefined();
    } finally {
      await admin.close();
    }
  }, 120_000);
});

describe('AC 7, 8, 9, 10, 15, 16 · session lifetime, sign-out, CSRF, PIN-not-in-URL, cookie binding', () => {
  let now = Date.parse('2026-11-02T08:00:00Z');
  let admin: AdminInstance;
  let pepper: ReturnType<typeof countingPepper>;
  let id: string;
  beforeAll(async () => {
    pepper = countingPepper();
    admin = await bootSignedIn({ signIn: false, pepper: pepper.port, sessions: createAdminSessionsWithClock(() => new Date(now)) });
    id = await managerId(admin);
  });
  afterAll(async () => {
    await admin.close();
  });
  afterEach(() => {
    now = Date.parse('2026-11-02T08:00:00Z');
  });

  async function freshCookie(): Promise<string> {
    const res = await signIn(admin.port, id, TEST_MANAGER_PIN);
    expect(res.status).toBe(303);
    return cookiePair(res.headers['set-cookie']);
  }
  const get = (cookie: string, path = '/'): Promise<RawResponse> => send({ port: admin.port, path, headers: withCookie(cookie), anonymous: true });
  const write = (cookie: string, origin = `http://127.0.0.1:${admin.port}`): Promise<RawResponse> =>
    send({
      port: admin.port,
      method: 'POST',
      path: '/kategori/opret',
      origin,
      contentType: 'application/x-www-form-urlencoded',
      body: 'name=Tid',
      headers: withCookie(cookie),
      anonymous: true,
    });

  it('AC 7 · idle: 15 min + 1 ms ends it, activity at 14 min extends it', async () => {
    const cookie = await freshCookie();
    now += ADMIN_IDLE_MS;
    expect((await get(cookie)).status).toBe(200); // exactly 15 min is still inside
    now += ADMIN_IDLE_MS + 1;
    const ended = await get(cookie);
    expect(ended.status).toBe(303);
    expect(ended.headers.location).toBe('/log-ind');
    expect((await write(cookie)).status).toBe(401);

    const second = await freshCookie();
    now += 14 * 60_000;
    expect((await get(second)).status).toBe(200);
    now += 14 * 60_000;
    expect((await get(second)).status).toBe(200);
    now += ADMIN_IDLE_MS + 1;
    expect((await write(second)).status).toBe(401);
  });

  it('AC 7 / SA-3.3 · the 8 h absolute cap ends a session whatever the activity', async () => {
    const cookie = await freshCookie();
    for (let t = 10; t <= 480; t += 10) {
      now = Date.parse('2026-11-02T08:00:00Z') + t * 60_000;
      expect((await get(cookie)).status, `at ${t} min`).toBe(200);
    }
    now = Date.parse('2026-11-02T08:00:00Z') + ADMIN_ABSOLUTE_MS + 1;
    expect((await get(cookie)).status).toBe(303);
    expect((await write(cookie)).status).toBe(401);
  });

  it('AC 8 · POST /log-ud deletes the session server-side and expires the cookie; replaying it is 401; without a session it is 303 too', async () => {
    const cookie = await freshCookie();
    const out = await send({ port: admin.port, method: 'POST', path: '/log-ud', origin: `http://127.0.0.1:${admin.port}`, headers: withCookie(cookie), anonymous: true });
    expect(out.status).toBe(303);
    expect(out.headers.location).toBe('/log-ind');
    expect(String(out.headers['set-cookie'])).toBe(`${ADMIN_SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    expectHardened(out);
    expect((await write(cookie)).status).toBe(401);
    expect((await get(cookie)).status).toBe(303);
    const none = await post(admin.port, '/log-ud', {}, undefined, true);
    expect(none.status).toBe(303);
  });

  it('AC 9 · CSRF stays Origin-based: a valid cookie with a foreign-port or missing Origin is 403 (the guard runs before auth)', async () => {
    const cookie = await freshCookie();
    const foreign = await write(cookie, `http://127.0.0.1:${admin.port + 1}`);
    expect(foreign.status).toBe(403);
    const noOrigin = await send({ port: admin.port, method: 'POST', path: '/kategori/opret', contentType: 'application/x-www-form-urlencoded', body: 'name=x', headers: withCookie(cookie), anonymous: true });
    expect(noOrigin.status).toBe(403);
    const hostile = await send({ port: admin.port, host: `evil.example:${admin.port}`, headers: withCookie(cookie), anonymous: true });
    expect(hostile.status).toBe(403);
    const signInForeign = await send({ port: admin.port, method: 'POST', path: '/log-ind', anonymous: true, origin: 'http://evil.example', contentType: 'application/x-www-form-urlencoded', body: `employeeId=${id}&pin=${TEST_MANAGER_PIN}` });
    expect(signInForeign.status).toBe(403);
    const none = await send({ port: admin.port, method: 'POST', path: '/kategori/opret', anonymous: true, contentType: 'application/x-www-form-urlencoded', body: 'name=x' });
    expect(none.status).toBe(403);
  });

  it('AC 10 · no PIN in a URL: GET /log-ind?pin=…&employeeId=… verifies nothing; the form is a POST; the field is not a password field', async () => {
    const before = pepper.calls();
    const res = await send({ port: admin.port, path: `/log-ind?pin=${TEST_MANAGER_PIN}&employeeId=${id}&next=/vare`, anonymous: true });
    expect(res.status).toBe(200);
    expect(pepper.calls()).toBe(before);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body).toContain('<form method="post" action="/log-ind"');
    expect(res.body).not.toContain(TEST_MANAGER_PIN);
    expect(res.body).not.toContain('type="password"');
    expect(res.body).toContain('type="text" name="pin" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off" autocapitalize="off" spellcheck="false" class="pin"');
    expect(ADMIN_CSS).toContain('.pin { -webkit-text-security: disc;');
    expect(res.body).toMatch(/<input type="radio" name="employeeId" value="[0-9a-f-]{36}" required checked> Leder – dev/);
  });

  it('AC 15 · a duplicate, malformed, wrong-length or prefixed cookie is no session, and the response expires it', async () => {
    const cookie = await freshCookie();
    const token = cookie.split('=')[1]!;
    const duplicate = await get(`${cookie}; ${ADMIN_SESSION_COOKIE}=${'A'.repeat(43)}`);
    expect(duplicate.status).toBe(303);
    expect(String(duplicate.headers['set-cookie'])).toContain('Max-Age=0');
    expect((await get(`${ADMIN_SESSION_COOKIE}=${'A'.repeat(43)}; ${cookie}`)).status).toBe(303);
    expect((await write(`${cookie}; ${ADMIN_SESSION_COOKIE}=${token}`)).status).toBe(401);
    expect((await get(`${ADMIN_SESSION_COOKIE}=${token}x`)).status).toBe(303);
    expect((await get(`${ADMIN_SESSION_COOKIE}=${token.slice(1)}`)).status).toBe(303);
    expect((await get(`x${ADMIN_SESSION_COOKIE}=${token}`)).status).toBe(303);
    expect((await get(`${ADMIN_SESSION_COOKIE}2=${token}`)).status).toBe(303);
    expect((await get(`${ADMIN_SESSION_COOKIE}=`)).status).toBe(303);
    // The real cookie among unrelated ones is fine.
    expect((await get(`a=b; ${cookie}; c=d`)).status).toBe(200);
  });

  it('AC 16 · sign-in rotates and never adopts a client value: a planted cookie is no session before or after, and the old session ends', async () => {
    const planted = `${ADMIN_SESSION_COOKIE}=${'B'.repeat(43)}`;
    expect((await get(planted)).status).toBe(303);
    const res = await signIn(admin.port, id, TEST_MANAGER_PIN, { Cookie: planted });
    expect(res.status).toBe(303);
    const issued = cookiePair(res.headers['set-cookie']);
    expect(issued).not.toBe(planted);
    expect((await get(planted)).status).toBe(303);

    const old = await freshCookie();
    expect((await get(old)).status).toBe(200);
    const rotated = await signIn(admin.port, id, TEST_MANAGER_PIN, { Cookie: old });
    const next = cookiePair(rotated.headers['set-cookie']);
    expect(next).not.toBe(old);
    expect((await get(old)).status).toBe(303);
    expect((await get(next)).status).toBe(200);
  });

  it('SA-3.4 · starting a session drops every expired one first: the map is bounded', () => {
    let t = 0;
    const sessions = createAdminSessionsWithClock(() => new Date(t));
    const who = { companyId: 'c', employeeId: 'e', displayName: 'n' };
    for (let i = 0; i < 50; i += 1) startAdminSession(sessions, who);
    expect(adminSessionCount(sessions)).toBe(50);
    t = ADMIN_IDLE_MS + 1;
    startAdminSession(sessions, who);
    expect(adminSessionCount(sessions)).toBe(1);
  });
});

describe('N-1 · withOperatorBar', () => {
  it('adds the operator name and "Log ud" after the banner, escaped; a page with no banner throws instead of shipping without it', () => {
    const page = withOperatorBar(layout('T', html`<p>x</p>`), '<b>Anne</b>').toString();
    expect(page).toContain('Logget ind som &lt;b&gt;Anne&lt;/b&gt;');
    expect(page.indexOf('class="operator"')).toBeGreaterThan(page.indexOf('class="banner"'));
    expect(page).toContain('action="/log-ud"');
    expect(() => withOperatorBar(html`<main>ingen banner</main>`, 'Anne')).toThrow(/no banner/);
  });
});

describe('AC 11, 12, 13, 14 · no secret in logs, headers everywhere, bind, main.ts', () => {
  it('AC 11 · no PIN, token or cookie value in a body or Location header (log lines: the file-level afterAll)', async () => {
    const admin = await bootSignedIn({ signIn: false });
    try {
      const id = await managerId(admin);
      const ok = await signIn(admin.port, id, TEST_MANAGER_PIN);
      const token = cookiePair(ok.headers['set-cookie']).split('=')[1]!;
      expect(ok.headers.location).toBe('/');
      expect(ok.body).not.toContain(token);
      const bad = await signIn(admin.port, id, '111112');
      for (const res of [ok, bad]) {
        expect(res.body).not.toContain(TEST_MANAGER_PIN);
        expect(res.body).not.toContain('111112');
        expect(String(res.headers.location ?? '')).not.toMatch(/pin|[A-Za-z0-9_-]{43}/);
      }
      const page = await send({ port: admin.port, headers: withCookie(`${ADMIN_SESSION_COOKIE}=${token}`), anonymous: true });
      expect(page.body).not.toContain(token);
    } finally {
      await admin.close();
    }
  }, 60_000);

  it('AC 12 · Cache-Control: no-store and the four headers on 303, 400, 401, 403, 404, 423, 429 and the CSS', async () => {
    const admin = await bootSignedIn();
    try {
      const responses = [
        await send({ port: admin.port, path: '/static/admin.css', anonymous: true }),
        await send({ port: admin.port, path: '/log-ind', anonymous: true }),
        await send({ port: admin.port, path: '/vare', anonymous: true }),
        await post(admin.port, '/vare/gem', {}, undefined, true),
        await post(admin.port, '/log-ind', { employeeId: 'x', pin: '1' }, undefined, true),
        await send({ port: admin.port, host: 'evil.example' }),
        await send({ port: admin.port, path: '/findes-ikke' }),
        await send({ port: admin.port }),
      ];
      for (const res of responses) {
        expectHardened(res);
        expect(res.headers['cache-control'], String(res.status)).toBe('no-store');
      }
      expect(responses.map((r) => r.status)).toEqual([200, 200, 303, 401, 400, 403, 404, 200]);
    } finally {
      await admin.close();
    }
  });

  it('AC 13 · the bind is the literal 127.0.0.1 and no source sets an Access-Control header', () => {
    expect(LISTEN_HOST).toBe('127.0.0.1');
    for (const file of sourceFiles()) {
      const text = readFileSync(join(ADMIN_DIR, file), 'utf8');
      expect(text, file).not.toMatch(/Access-Control-(?!\s)[A-Za-z-]+['"`]\s*:/);
    }
  });

  const run = (script: string, env: Record<string, string>): Promise<{ code: number | null; out: string }> =>
    new Promise((resolve) => {
      const child = spawn(join(REPO, 'node_modules/.bin/tsx'), [join(ADMIN_DIR, script)], {
        env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let out = '';
      child.stdout.on('data', (c: Buffer) => (out += c.toString()));
      child.stderr.on('data', (c: Buffer) => (out += c.toString()));
      const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, out });
      });
    });

  it('AC 14 · main.ts with stdin not a TTY exits non-zero before listening, even with a PIN in the environment', async () => {
    const res = await run('main.ts', { ADMIN_PORT: '0', ADMIN_PIN: '830516', PIN: '830516', ADMIN_MANAGER_PIN: '830516' });
    expect(res.code).toBe(1);
    expect(res.out).not.toContain('http://127.0.0.1');
    expect(res.out).not.toContain('830516');
  }, 60_000);

  it('e2e-main.ts refuses outside NODE_ENV=test', async () => {
    const envs: Record<string, string>[] = [{}, { NODE_ENV: 'production' }, { NODE_ENV: 'development' }];
    for (const env of envs) {
      const res = await run('e2e-main.ts', { ADMIN_PORT: '0', ...env });
      expect(res.code, JSON.stringify(env)).toBe(1);
      expect(res.out).toContain('NODE_ENV=test');
      expect(res.out).not.toContain('http://127.0.0.1');
    }
  }, 60_000);

  function sourceFiles(): string[] {
    const out: string[] = [];
    const walk = (rel: string): void => {
      for (const e of readdirSync(join(ADMIN_DIR, rel), { withFileTypes: true })) {
        const p = rel === '' ? e.name : `${rel}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else out.push(p);
      }
    };
    walk('');
    return out;
  }

  it('AC 14 · source scan: no PIN from argv or env; the PIN only from the TTY; the dev-only paths stay out of the production entry', () => {
    const files = sourceFiles();
    for (const file of files) {
      const text = readFileSync(join(ADMIN_DIR, file), 'utf8');
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(code, `${file} reads argv`).not.toMatch(/process\.argv|\bargv\b/);
      const envReads = [...code.matchAll(/process\.env\b(?:\[\s*'([A-Z_]+)'\s*\])?/g)].map((m) => `${file}:${m[1] ?? '*'}`);
      for (const read of envReads) expect(['main.ts:ADMIN_PORT', 'e2e-main.ts:ADMIN_PORT', 'e2e-main.ts:NODE_ENV']).toContain(read);
      // The core that sets a manager PIN with no authorisation is imported by boot.ts only.
      if (/bootstrapManagerPin|recoverManagerPin|createManagerOnHost|bootstrap'|host-create'/.test(code)) expect(file).toBe('boot.ts');
      expect(code, file).not.toMatch(/recordCorrection|clearLock|updateEmployee|deactivateEmployee|verifyEmployeePinAt|verifyPin\b|hashNewPin/);
      if (file !== 'auth.ts') expect(code, file).not.toMatch(/createAdminSessionsWithClock/);
      if (file !== 'e2e-main.ts') expect(code, file).not.toMatch(/e2e-main|E2E_MANAGER_PIN/);
    }
    const main = readFileSync(join(ADMIN_DIR, 'main.ts'), 'utf8');
    expect(main).toContain('process.stdin.isTTY !== true');
    expect(main).toContain('setRawMode(true)');
  });

  it('G-1/D-578 · no sign-in is journalled while the DB is throwaway (SA-4): a successful sign-in writes no journal event', async () => {
    const admin = await bootSignedIn({ signIn: false });
    try {
      const [before] = await admin.db.query<{ n: string }>('SELECT count(*)::text AS n FROM journal_event');
      expect((await signIn(admin.port, await managerId(admin), TEST_MANAGER_PIN)).status).toBe(303);
      const [after] = await admin.db.query<{ n: string }>('SELECT count(*)::text AS n FROM journal_event');
      expect(after?.n).toBe(before?.n);
    } finally {
      await admin.close();
    }
  }, 60_000);

  it('the sign-in surface is not in the route table, and the dev manager is the only way in', async () => {
    for (const route of ROUTES) expect(route.path).not.toMatch(/log-(ind|ud)/);
    expect(ADMIN_DEV_EMP_ID).toBe('ADMIN-DEV');
  });
});
