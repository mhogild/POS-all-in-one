/**
 * U-A7b — the till's session routes (PLAN-AUTH-UNITS §4.2 ACs 1-10, 13; §5 items 1-3, 5-10, 13-16; §8 SA-2, SA-5).
 *
 * Every request here is real HTTP against the real server over a real `bootTill()` on 127.0.0.1 port 0. curl-level
 * proof only: the real-browser smoke (D-388) is the verifier's (`va7b/` script). All PINs are synthetic test PINs.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { SESSION_SWEEP_MS } from '../../../apps/till/server/boot';
import { ROUTE_TABLE } from '../../../apps/till/server/server';
import { createDevTestPepperPort, createEmployee, generateDevTestPepperKey, type PepperPort } from '../../../src/staff';
import { createOperatorSessionRegistryWithClock } from '../../../src/staff/session';
import { bearerOf, get, own, post, raw, simpleLine, staffId, startTestTill, TEST_PINS, useToken, type Res, type TestTill, clearOrder, finalise } from '../../checkout/till-server/helpers';

const SIGN_IN = '/api/session/sign-in';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A pepper port that counts every call (scrypt cannot start without one), so "no scrypt" is observable. */
function countingPepper(): { port: PepperPort; calls(): number; reset(): void } {
  const inner = createDevTestPepperPort({ keys: new Map([[1, generateDevTestPepperKey()]]), currentVersion: 1 });
  let n = 0;
  return {
    port: { current: () => (n += 1, inner.current()), byVersion: (v) => (n += 1, inner.byVersion(v)) },
    calls: () => n,
    reset: () => { n = 0; },
  };
}

const signInBody = (t: TestTill, who: 'manager' | 'staff-1' | 'staff-2', pin: string = TEST_PINS[who]): { employeeId: string; pin: string } =>
  ({ employeeId: staffId(t.till, who), pin });
const signIn = (t: TestTill, body: unknown, extra: Record<string, string | undefined> = {}): Promise<Res> =>
  raw(t.port, { method: 'POST', path: SIGN_IN, body: JSON.stringify(body), headers: { ...own(t.port), 'content-type': 'application/json', ...extra } });
const withToken = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });
const tokenOf = (r: Res): string => (r.json as { token: string }).token;
const count = async (t: TestTill, sql: string, params: unknown[] = []): Promise<number> =>
  Number((await t.till.db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${sql}`, params))[0]!.n);

let t: TestTill;
/** Cash needs an open drawer session (U-D12). The tests share one till, so whichever sells first opens it. */
async function ensureDrawerOpen(token: string): Promise<void> {
  if (((await get(t.port, '/api/drawer', withToken(token))).json as { open: boolean }).open) return;
  const operator = t.till.auth.resolve(token);
  if (operator === undefined) throw new Error('test: the token did not resolve');
  await t.till.drawer.openDrawer(operator, { floatMinor: 100_000n });
}
const pepper = countingPepper();
let clock = new Date();
const registry = createOperatorSessionRegistryWithClock(() => clock);

beforeAll(async () => { t = await startTestTill({ pepper: pepper.port, sessions: registry, sweepMs: 40 }); });
afterAll(async () => { await t.close(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('AC 1 · every API route but tiles and sign-in needs a bearer, resolved BEFORE the content type, key, body and service (SA-5 (1))', () => {
  const lineId = randomUUID();
  const protectedRoutes: [string, string][] = [
    ['GET', '/api/view'], ['GET', '/api/order'], ['GET', '/api/receipts'], ['GET', `/api/receipts/${randomUUID()}`], ['GET', `/api/receipts/${randomUUID()}/lines`], ['GET', '/api/session'],
    ['POST', '/api/order/lines'], ['POST', `/api/order/lines/${lineId}/update`], ['POST', `/api/order/lines/${lineId}/remove`],
    ['POST', '/api/order/clear'], ['POST', '/api/order/finalise'], ['POST', '/api/order/next'],
    ['GET', '/api/orders'], ['POST', '/api/orders/new'], ['POST', '/api/orders/park'], ['POST', `/api/orders/${randomUUID()}/resume`], ['POST', '/api/order/legs'], ['GET', '/api/kitchen/tickets'], ['POST', '/api/kitchen/tickets/done'], ['POST', '/api/session/sign-out'],
    ['POST', '/api/corrections'],   // U-A4b (D-1128): bearer route like the rest
  ];
  it.each(protectedRoutes)('%s %s without a bearer is 401 NOT_SIGNED_IN and no service method runs', async (method, path) => {
    const spies = (['view', 'ready', 'current', 'addLine', 'updateLine', 'removeLine', 'clear', 'finalise', 'next', 'receipt', 'recentReceipts', 'receiptLines', 'openOrders', 'newOrder', 'park', 'resume', 'takeLeg'] as const)
      .map((m) => vi.spyOn(t.till.checkout, m));
    const before = await count(t, 'journal_event');
    // No Content-Type, no Idempotency-Key, no body: the 401 must win over 415 and 400.
    const r = method === 'GET' ? await get(t.port, path, { authorization: undefined }) : await raw(t.port, { method, path, body: '{', headers: own(t.port) });
    expect(r.status).toBe(401);
    expect(r.json).toEqual({ code: 'NOT_SIGNED_IN', messageDa: 'Du er ikke logget ind. Log ind igen.' });
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    expect(await count(t, 'journal_event')).toBe(before);
  });

  it('a malformed, duplicated or look-alike credential is "absent"; a cookie or query token is never read', async () => {
    const good = (await signIn(t, signInBody(t, 'staff-1'))).json as { token: string };
    expect((await get(t.port, '/api/order', withToken(good.token))).status).toBe(200);
    // (a leading/trailing space is trimmed by Node's header parser before we see it, so it is not a distinct case)
    for (const authorization of [`bearer ${good.token}`, `Bearer  ${good.token}`, `Bearer ${good.token.slice(1)}`, `Bearer ${good.token}x`,
      `Basic ${good.token}`, good.token, 'Bearer ', `Bearer ${'A'.repeat(43)}`, `Bearer ${good.token.slice(0, 42)}!`]) {
      expect((await get(t.port, '/api/order', { authorization })).status, authorization).toBe(401);
    }
    expect((await get(t.port, '/api/order', { authorization: undefined, cookie: `token=${good.token}; pos_session=${good.token}` })).status).toBe(401);
    expect((await get(t.port, `/api/order?token=${good.token}&access_token=${good.token}`, { authorization: undefined })).status).toBe(401);
    expect((await get(t.port, '/api/order', { authorization: undefined, 'x-auth-token': good.token })).status).toBe(401);
  });

  it('a request carrying a body to a bearer route without a bearer gets the 401 and the connection closes (no body is read)', async () => {
    const r = await raw(t.port, { method: 'POST', path: '/api/order/clear', body: JSON.stringify({ pad: 'x'.repeat(10_000) }), headers: { ...own(t.port), 'content-type': 'application/json', 'idempotency-key': randomUUID() } });
    expect(r.status).toBe(401);
    expect(r.headers['connection']).toBe('close');
  });
});

describe('sign-in: AC 2, AC 3, SA-5 (6)', () => {
  it('success returns a 43-char token, the operator and the idle rule; the token never appears in a log, a header, another response or the journal', async () => {
    const logs: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
    const r = await signIn(t, signInBody(t, 'staff-2'));
    expect(r.status).toBe(200);
    const body = r.json as { token: string; operator: { employeeId: string; displayName: string; role: string }; idleSeconds: number };
    expect(Object.keys(body).sort()).toEqual(['idleSeconds', 'operator', 'token']);
    expect(body.token).toMatch(TOKEN);
    expect(body.operator).toEqual({ employeeId: staffId(t.till, 'staff-2'), displayName: 'Bo D.', role: 'staff' });
    expect(body.idleSeconds).toBe(60);
    expect(r.headers['set-cookie']).toBeUndefined();
    expect(r.headers['location']).toBeUndefined();
    expect(r.headers['cache-control']).toBe('no-store');
    // every other response, and every other header of this one, is token-free
    const others = [await get(t.port, '/api/session', withToken(body.token)), await get(t.port, '/api/view', withToken(body.token)),
      await get(t.port, '/api/order', withToken(body.token)), await get(t.port, '/api/staff/tiles'), await get(t.port, '/nope')];
    for (const o of others) {
      expect(o.text).not.toContain(body.token);
      expect(JSON.stringify(o.headers)).not.toContain(body.token);
    }
    expect(JSON.stringify(r.headers)).not.toContain(body.token);
    expect(logs.join('\n')).not.toContain(body.token);
    expect(logs.join('\n')).not.toContain(TEST_PINS['staff-2']);
    // the journal holds neither the token nor any PIN, anywhere in a payload
    const hits = await count(t, 'journal_event WHERE payload::text LIKE $1 OR payload::text LIKE $2', [`%${body.token}%`, `%${TEST_PINS['staff-2']}%`]);
    expect(hits).toBe(0);
    useToken(t.port, body.token);
  });

  it('GET /api/session echoes the operator and refreshes; sign-out ends it (journalled locked) and the token is dead', async () => {
    const token = tokenOf(await signIn(t, signInBody(t, 'manager')));
    const s = await get(t.port, '/api/session', withToken(token));
    expect(s.json).toEqual({ operator: { employeeId: staffId(t.till, 'manager'), displayName: 'Leder D.', role: 'manager' }, idleSeconds: 60 });
    const out = await post(t.port, '/api/session/sign-out', {}, withToken(token));
    expect(out.status).toBe(200);
    expect(out.json).toEqual({});
    expect((await get(t.port, '/api/session', withToken(token))).status).toBe(401);
    const rows = await t.till.db.query<{ reason: string }>(
      "SELECT payload->>'reason' AS reason FROM journal_event WHERE event_type = 'staff.signed_out' AND employee_id = $1 ORDER BY occurred_at DESC LIMIT 1", [staffId(t.till, 'manager')]);
    expect(rows[0]?.reason).toBe('locked');
    // a body on sign-out is a 400 (strict), and still needs the bearer first
    const again = tokenOf(await signIn(t, signInBody(t, 'manager')));
    expect((await post(t.port, '/api/session/sign-out', { x: 1 }, withToken(again))).status).toBe(400);
    expect((await post(t.port, '/api/session/sign-out', {})).status).toBe(401);
  });

  it('five different failures — unknown, another company\'s, deactivated, no PIN, wrong PIN — are the same status and the same bytes', async () => {
    const { companyId } = t.till.ctx;
    const noPin = await createEmployee(t.till.db, { companyId, empId: 'NOPIN-1', firstName: 'Ingen', surName: 'Pin' });
    const gone = await createEmployee(t.till.db, { companyId, empId: 'GONE-1', firstName: 'Gået', surName: 'Væk' });
    await t.till.db.query('UPDATE employee SET deactivated_at = now() WHERE id = $1', [gone.id]);
    const otherCo = randomUUID();
    await t.till.db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [otherCo, '87654321', 'Anden']);
    const foreign = await createEmployee(t.till.db, { companyId: otherCo, empId: 'F-1', firstName: 'Fremmed', surName: 'Person' });
    const cases: Res[] = [];
    for (const employeeId of [randomUUID(), foreign.id, gone.id, noPin.id, staffId(t.till, 'staff-1')]) {
      cases.push(await signIn(t, { employeeId, pin: '1359' }));
    }
    for (const r of cases) {
      expect(r.status).toBe(401);
      expect(r.json).toEqual({ code: 'PIN_REJECTED', messageDa: 'Forkert PIN.' });
      expect(r.text).toBe(cases[0]!.text);
      expect(r.headers['retry-after']).toBeUndefined();
    }
    // the lock tally of the real employee moved by one only: the other four counted nothing anywhere
    const rows = await t.till.db.query<{ failed_count: number }>('SELECT failed_count FROM employee_credential WHERE employee_id = $1', [staffId(t.till, 'staff-1')]);
    expect(rows[0]!.failed_count).toBe(1);
    // and the tiles list every ACTIVE employee, with or without a PIN, none deactivated, in display order
    const tiles = ((await get(t.port, '/api/staff/tiles')).json as { tiles: { employeeId: string; displayName: string }[] }).tiles;
    expect(tiles.map((x) => x.employeeId)).toContain(noPin.id);
    expect(tiles.map((x) => x.employeeId)).not.toContain(gone.id);
    expect(tiles.map((x) => x.employeeId)).not.toContain(foreign.id);
    await t.till.db.query('UPDATE employee_credential SET failed_count = 0 WHERE employee_id = $1', [staffId(t.till, 'staff-1')]);
  });
});

describe('AC 4 · a lock is 423 with lockedUntil; AC 5 · the register throttle is 429 with Retry-After and no scrypt', () => {
  it('the 5th wrong PIN locks (423, lockedUntil ISO); the right PIN is then still 423', async () => {
    const id = staffId(t.till, 'staff-2');
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) seen.push((await signIn(t, { employeeId: id, pin: '1359' })).status);
    expect(seen).toEqual([401, 401, 401, 401, 423]);
    const locked = await signIn(t, signInBody(t, 'staff-2'));
    expect(locked.status).toBe(423);
    const b = locked.json as { code: string; messageDa: string; lockedUntil: string };
    expect(b.code).toBe('EMPLOYEE_LOCKED');
    expect(new Date(b.lockedUntil).toISOString()).toBe(b.lockedUntil);
    expect(new Date(b.lockedUntil).getTime()).toBeGreaterThan(Date.now());
    expect(b.messageDa).toBe('Medarbejderen er låst.');
    await t.till.db.query('UPDATE employee_credential SET failed_count = 0, locked_until = NULL WHERE employee_id = $1', [id]);
  });

  it('twenty failures at this register, then the next attempt is 429 + Retry-After and ZERO pepper calls (own till: the throttle holds the register for 10 min)', async () => {
    const counting = countingPepper();
    const own2 = await startTestTill({ pepper: counting.port });
    try {
      const { companyId } = own2.till.ctx;
      // fresh people, so no per-employee lock gets in the way of the register count
      const ids: string[] = [];
      for (let i = 0; i < 6; i++) ids.push((await createEmployee(own2.till.db, { companyId, empId: `THR-${i}`, firstName: 'T', surName: 'T' })).id);
      let throttledAt = -1;
      for (let i = 0; i < 40 && throttledAt < 0; i++) {
        const r = await signIn(own2, { employeeId: ids[i % 6]!, pin: '1359' });
        if (r.status === 429) throttledAt = i;
      }
      // the no-PIN path is "rejected" at the cost of a real verify and counts like any other failure; exactly 20 reach scrypt (SA-1)
      expect(throttledAt).toBe(20);
      counting.reset();
      const r = await signIn(own2, signInBody(own2, 'staff-1'));
      expect(r.status).toBe(429);
      const b = r.json as { code: string; messageDa: string; retryAfterMs: number };
      expect(b.code).toBe('REGISTER_THROTTLED');
      expect(Number.isInteger(b.retryAfterMs) && b.retryAfterMs >= 1 && b.retryAfterMs <= 2000).toBe(true);
      expect(r.headers['retry-after']).toBe(String(Math.ceil(b.retryAfterMs / 1000)));
      expect(Object.keys(b).sort()).toEqual(['code', 'messageDa', 'retryAfterMs']);
      expect(b.messageDa).toBe('Vent et øjeblik, og prøv igen.');
      expect(counting.calls()).toBe(0);
    } finally {
      await own2.close();
    }
  }, 60_000);
});

describe('SA-2 · the PIN shape and the body shape are refused at the edge: 400, zero pepper calls, no throttle slot', () => {
  const cases: [string, unknown][] = [
    ['letters', '12a4'], ['three digits', '123'], ['seven digits', '1234567'], ['65 chars', '1'.repeat(65)], ['a number', 1234], ['null', null],
    ['a space', '1234 '], ['unicode digits', '١٢٣٤'], ['empty', ''], ['an array', ['1234']], ['an object', { pin: '1234' }],
  ];
  it.each(cases)('pin: %s -> 400', async (_label, pin) => {
    pepper.reset();
    const before = await count(t, 'journal_event');
    const r = await signIn(t, { employeeId: staffId(t.till, 'staff-1'), pin });
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ code: 'BAD_REQUEST', messageDa: 'Forespørgslen kunne ikke læses.' });
    expect(pepper.calls()).toBe(0);
    expect(await count(t, 'journal_event')).toBe(before);
  });

  it('AC 8 · a body naming cashRegisterId (or any extra/missing/duplicate key, or a bad employeeId) is 400; the register is the till\'s own', async () => {
    const id = staffId(t.till, 'staff-1');
    pepper.reset();
    for (const body of [
      { employeeId: id, pin: TEST_PINS['staff-1'], cashRegisterId: t.till.ctx.cashRegisterId }, { employeeId: id, pin: TEST_PINS['staff-1'], registerId: 'x' },
      { employeeId: id, pin: TEST_PINS['staff-1'], companyId: t.till.ctx.companyId }, { employeeId: id, pin: TEST_PINS['staff-1'], empId: 'DEV-S1' },
      { pin: TEST_PINS['staff-1'] }, { employeeId: id }, {}, [], 'x', null,
      { employeeId: id.toUpperCase(), pin: TEST_PINS['staff-1'] }, { employeeId: 'DEV-S1', pin: TEST_PINS['staff-1'] }, { employeeId: 7, pin: TEST_PINS['staff-1'] },
    ]) {
      expect((await signIn(t, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await raw(t.port, { method: 'POST', path: SIGN_IN, body: '{"employeeId":"x","employeeId":"y"', headers: { ...own(t.port), 'content-type': 'application/json' } })).status).toBe(400);
    expect(pepper.calls()).toBe(0);
    // a query string on a session route is refused too, so nothing in the URL can name a register
    expect((await signIn(t, signInBody(t, 'staff-1')).then(() => raw(t.port, {
      method: 'POST', path: `${SIGN_IN}?cashRegisterId=${randomUUID()}`, body: JSON.stringify(signInBody(t, 'staff-1')), headers: { ...own(t.port), 'content-type': 'application/json' } }))).status).toBe(400);
  });
});

describe('AC 6, 7 · one session per register; idle ends it and the sweep writes the event', () => {
  it('sign-in by B ends A\'s token (A\'s next call is 401) and journals A\'s sign-out as switched', async () => {
    const a = tokenOf(await signIn(t, signInBody(t, 'staff-1')));
    expect((await get(t.port, '/api/order', withToken(a))).status).toBe(200);
    const b = tokenOf(await signIn(t, signInBody(t, 'manager')));
    expect((await get(t.port, '/api/order', withToken(a))).status).toBe(401);
    expect((await get(t.port, '/api/order', withToken(b))).status).toBe(200);
    const rows = await t.till.db.query<{ reason: string }>(
      "SELECT payload->>'reason' AS reason FROM journal_event WHERE event_type = 'staff.signed_out' AND employee_id = $1 ORDER BY occurred_at DESC LIMIT 1", [staffId(t.till, 'staff-1')]);
    expect(rows[0]?.reason).toBe('switched');
    useToken(t.port, tokenOf(await signIn(t, signInBody(t, 'staff-1'))));
  });

  it('idle 60 s on the server clock -> 401, and the sweep (not a request) writes staff.signed_out idle within a few sweeps', async () => {
    const token = tokenOf(await signIn(t, signInBody(t, 'staff-2')));
    const before = await count(t, "journal_event WHERE event_type = 'staff.signed_out' AND payload->>'reason' = 'idle'");
    clock = new Date(Date.now() + 61_000); // registry clock only; real time is untouched
    let after = before;
    for (let i = 0; i < 50 && after === before; i++) {
      await new Promise((r) => setTimeout(r, 40));
      after = await count(t, "journal_event WHERE event_type = 'staff.signed_out' AND payload->>'reason' = 'idle'");
    }
    expect(after).toBe(before + 1); // written by the timer: no request was made since the clock moved
    expect((await get(t.port, '/api/order', withToken(token))).status).toBe(401);
    clock = new Date(Date.now() + 61_000 + 1);
    useToken(t.port, tokenOf(await signIn(t, signInBody(t, 'staff-1'))));
  });

  it('a request refreshes the idle clock; sixty seconds of silence does not survive a probe at 59 s', async () => {
    clock = new Date();
    const token = tokenOf(await signIn(t, signInBody(t, 'staff-1')));
    clock = new Date(clock.getTime() + 59_000);
    expect((await get(t.port, '/api/order', withToken(token))).status).toBe(200);
    clock = new Date(clock.getTime() + 59_000);
    expect((await get(t.port, '/api/order', withToken(token))).status).toBe(200);
    clock = new Date(clock.getTime() + 60_000);
    expect((await get(t.port, '/api/order', withToken(token))).status).toBe(401);
    useToken(t.port, tokenOf(await signIn(t, signInBody(t, 'staff-1'))));
  });

  it('D-1466: the kitchen poll is validate-only — it answers 200 but does NOT refresh the idle clock, so an open kitchen screen does not keep the session alive', async () => {
    clock = new Date();
    const token = tokenOf(await signIn(t, signInBody(t, 'staff-1')));
    clock = new Date(clock.getTime() + 59_000);
    // the poll resolves the operator (validate-only) and answers, but must not extend the deadline
    expect((await get(t.port, '/api/kitchen/tickets', withToken(token))).status).toBe(200);
    clock = new Date(clock.getTime() + 2_000);   // 61 s since sign-in: the poll at 59 s did not refresh
    expect((await get(t.port, '/api/kitchen/tickets', withToken(token))).status).toBe(401);
    expect((await get(t.port, '/api/order', withToken(token))).status).toBe(401);
    // contrast: a refreshing route at 59 s would have carried the session past 61 s
    const token2 = tokenOf(await signIn(t, signInBody(t, 'staff-1')));
    clock = new Date(clock.getTime() + 59_000);
    expect((await get(t.port, '/api/order', withToken(token2))).status).toBe(200);   // refreshes
    clock = new Date(clock.getTime() + 59_000);   // 118 s since sign-in, 59 s since the refresh
    expect((await get(t.port, '/api/order', withToken(token2))).status).toBe(200);
    useToken(t.port, tokenOf(await signIn(t, signInBody(t, 'staff-1'))));
  });
});

describe('AC 9 · SA-5 (2), (3): the reply cache and the session routes', () => {
  it('session routes neither need nor read Idempotency-Key and are never served from the cache', async () => {
    const key = randomUUID();
    const first = await signIn(t, signInBody(t, 'staff-1'), { 'idempotency-key': key });
    const second = await signIn(t, signInBody(t, 'staff-1'), { 'idempotency-key': key });
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(tokenOf(first)).not.toBe(tokenOf(second)); // executed twice, not replayed
    expect((await get(t.port, '/api/order', withToken(tokenOf(first)))).status).toBe(401); // the second sign-in switched the first
    expect((await signIn(t, signInBody(t, 'staff-1'), { 'idempotency-key': 'not a valid key !' })).status).toBe(200); // the header is not even read
    useToken(t.port, tokenOf(await signIn(t, signInBody(t, 'staff-1'))));
  });

  it('the same key replayed with ANOTHER operator\'s token is 409, the service is not called and the first reply is not returned', async () => {
    const aTok = tokenOf(await signIn(t, signInBody(t, 'staff-1')));
    useToken(t.port, aTok); // `simpleLine` reads the view with the default bearer
    const line = await simpleLine(t.port);
    const key = randomUUID();
    const sent = await post(t.port, '/api/order/lines', line, { 'idempotency-key': key, ...withToken(aTok) });
    expect(sent.status).toBe(200);
    const bTok = tokenOf(await signIn(t, signInBody(t, 'manager')));
    const spy = vi.spyOn(t.till.checkout, 'addLine');
    const replay = await post(t.port, '/api/order/lines', line, { 'idempotency-key': key, ...withToken(bTok) });
    expect(replay.status).toBe(409);
    expect((replay.json as { code: string }).code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(replay.text).not.toBe(sent.text);
    expect(spy).not.toHaveBeenCalled();
    // and A's own retry after its token ended is 401, never a cached reply
    const retry = await post(t.port, '/api/order/lines', line, { 'idempotency-key': key, ...withToken(aTok) });
    expect(retry.status).toBe(401);
    // the same operator replaying the same key still gets the same answer (the cache works)
    const bKey = randomUUID();
    const one = await post(t.port, '/api/order/lines', line, { 'idempotency-key': bKey, ...withToken(bTok) });
    const two = await post(t.port, '/api/order/lines', line, { 'idempotency-key': bKey, ...withToken(bTok) });
    expect(two.text).toBe(one.text);
    // the order now holds A's line too, so B's clear needs a manager's approval (6-A = A, D-647; the route
    // takes none until U-T8c). Sell it instead
    const refused = await clearOrder(t.port, withToken(bTok));
    expect((refused.json as { code: string }).code).toBe('authority-required');
    expect(refused.status).toBe(403);
    expect(((await get(t.port, '/api/order', withToken(bTok))).json as { lines: unknown[] }).lines).toHaveLength(2);
    await ensureDrawerOpen(bTok);
    expect((await finalise(t.port, { method: 'cash' }, withToken(bTok))).status).toBe(200);
    expect((await post(t.port, '/api/order/next', {}, withToken(bTok))).status).toBe(200);
    useToken(t.port, tokenOf(await signIn(t, signInBody(t, 'staff-1'))));
  });

  it('attribution comes from the signed-in operator and an order survives a switch (sale.started = A, the signed transaction = B)', async () => {
    const aTok = tokenOf(await signIn(t, signInBody(t, 'staff-1')));
    useToken(t.port, aTok);
    expect((await clearOrder(t.port, withToken(aTok))).status).toBe(200);
    await post(t.port, '/api/order/lines', await simpleLine(t.port), withToken(aTok));
    const bTok = tokenOf(await signIn(t, signInBody(t, 'manager')));
    expect(((await get(t.port, '/api/order', withToken(bTok))).json as { lines: unknown[] }).lines).toHaveLength(1);
    // U-D12: the checkout drawer gate is ON in boot.ts (D-670/D-711) — the cash finalise needs an open
    // session, opened through the till's own drawer service (U-D11) with the token's resolved operator.
    await ensureDrawerOpen(bTok);
    const fin = await finalise(t.port, { method: 'cash' }, withToken(bTok));
    expect(fin.status).toBe(200);
    const nr = (fin.json as { order: { sale: { transactionId: string } } }).order.sale.transactionId;
    const tx = await t.till.db.query<{ emp_id: string }>('SELECT emp_id FROM journal_transaction WHERE id = $1', [nr]);
    expect(tx[0]?.emp_id).toBe('DEV-MGR');
    const started = await t.till.db.query<{ employee_id: string }>("SELECT employee_id FROM journal_event WHERE event_type = 'sale.started' ORDER BY occurred_at DESC LIMIT 1");
    expect(started[0]?.employee_id).toBe(staffId(t.till, 'staff-1'));
    await post(t.port, '/api/order/next', {}, withToken(bTok));
    useToken(t.port, tokenOf(await signIn(t, signInBody(t, 'staff-1'))));
  });
});

describe('AC 10, 13 · the route table, and what GET /api/staff/tiles shows and to whom', () => {
  it('the route table is exactly the frozen list plus U-A4b’s one correction route (exact allow-list, D-1128), and names nothing else an employee, lock, PIN or correction could hide behind', () => {
    expect([...ROUTE_TABLE].sort()).toEqual([
      'GET /', 'GET /api/catalogue/lookup',   // U-H1 (item 12): read-only scanner lookup (sorted position)
      'GET /api/drawer', 'GET /api/kitchen/tickets',   // U-K3 (item 8, D-1462)
      'GET /api/order', 'GET /api/orders',   // U-T9 (sorted position: '/api/order' < '/api/orders')
      'GET /api/receipts', 'GET /api/receipts/:transactionId', 'GET /api/receipts/:transactionId/lines', 'GET /api/reports/:eventId',
      'GET /api/reports/summary',   // U-D13 (7-A = A, D-1128)
      'GET /api/session', 'GET /api/staff/tiles', 'GET /api/view', 'GET /assets/*',
      'POST /api/corrections',   // U-A4b (D-1128, PLAN-U-A4B): the single allowed correction route (sorted position)
      'POST /api/drawer/close', 'POST /api/drawer/count', 'POST /api/drawer/open',   // U-D11 (7-A = A, D-1128)
      'POST /api/drawer/recover',   // U-D14 (YES, D-1128): manager-only recovery route (exempted below like U_A4B_ROUTE)
      'POST /api/kitchen/tickets/done',   // U-K3 (item 8, D-1462): any signed-in operator, no money, no correction
      'POST /api/order/clear', 'POST /api/order/clear-with-approval', 'POST /api/order/finalise', 'POST /api/order/legs',   // U-T9 + U-T8c
      'POST /api/order/lines', 'POST /api/order/lines/:id/change-with-approval', 'POST /api/order/lines/:id/remove', 'POST /api/order/lines/:id/update',
      'POST /api/order/next',
      'POST /api/orders/:orderId/close-unpaid', 'POST /api/orders/:orderId/resume', 'POST /api/orders/new', 'POST /api/orders/park',   // U-T9 + U-T8b
      'POST /api/products/:productId/availability',   // U-T14 (REVIEW S1 "86-item"): catalogue master data, NOT a post-sale route
      'POST /api/reports/x', 'POST /api/reports/z', 'POST /api/session/sign-in', 'POST /api/session/sign-out',
    ]);
    // D-107 as narrowed: exactly this one entry is exempt; every other entry still matches nothing.
    // U-T8c: the order.line_void approval routes are allowed (D-745), still no correction/void/refund/recordCorrection
    const U_A4B_ROUTE = 'POST /api/corrections';
    const U_D14_ROUTE = 'POST /api/drawer/recover';   // U-D14 YES (D-1128): the approved recovery route; the 'recover' denylist token is exempted for exactly this one
    expect(ROUTE_TABLE.filter((r) => r === U_A4B_ROUTE)).toEqual([U_A4B_ROUTE]);
    expect(ROUTE_TABLE.filter((r) => r === U_D14_ROUTE)).toEqual([U_D14_ROUTE]);
    for (const r of ROUTE_TABLE) if (r !== U_A4B_ROUTE && r !== U_D14_ROUTE) expect(r).not.toMatch(/correct|void|refund|discount|lock|pin|employee|bootstrap|recover|role|manage|grant|authori|annul|retur|rabat/i);
  });

  it('no employee-creation, lock-clear, PIN-set or role route answers, whatever the method', async () => {
    for (const path of ['/api/employees', '/api/staff', '/api/staff/create', '/api/staff/lock', '/api/staff/clear-lock', '/api/session/pin', '/api/pin',
      '/api/session/set-pin', '/api/admin', '/api/employees/' + randomUUID() + '/deactivate', '/api/staff/' + randomUUID()]) {
      expect((await get(t.port, path)).status, `GET ${path}`).toBe(404);
      expect((await post(t.port, path)).status, `POST ${path}`).toBe(404);
    }
    expect((await post(t.port, '/api/staff/tiles')).status).toBe(405);
    expect((await get(t.port, SIGN_IN)).status).toBe(405);
  });

  it('tiles: employeeId + displayName only (no role, empId, PIN flag), ordered, no-store, readable without a bearer', async () => {
    const r = await get(t.port, '/api/staff/tiles', { authorization: undefined });
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    const tiles = (r.json as { tiles: Record<string, unknown>[] }).tiles;
    for (const tile of tiles) expect(Object.keys(tile).sort()).toEqual(['displayName', 'employeeId']);
    const names = tiles.map((x) => x['displayName'] as string);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'da')));
    expect(r.text).not.toMatch(/role|manager|empId|DEV-|hasPin|pin/i);
    expect(names).toEqual(expect.arrayContaining(['Anna D.', 'Bo D.', 'Leder D.']));
  });

  it('tiles with a foreign or rebinding Host is 403 (a DNS-rebinding read of staff names), with no-store', async () => {
    for (const host of [`evil.example:${t.port}`, `192.168.1.10:${t.port}`, 'localhost.evil.test']) {
      const r = await raw(t.port, { path: '/api/staff/tiles', headers: { host } });
      expect(r.status, host).toBe(403);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.text).not.toMatch(/Anna|Leder|Bo D/);
    }
  });
});

describe('§5 item 5 · CSRF rests on the exact-Origin guard: a valid credential with a foreign-port Origin is 403 on every write', () => {
  it('sign-in, sign-out and the sale writes with a foreign, null, missing or other-port Origin', async () => {
    const token = tokenOf(await signIn(t, signInBody(t, 'staff-1')));
    const p = t.port;
    const spy = vi.spyOn(t.till.checkout, 'addLine');
    for (const origin of ['http://evil.example', 'null', undefined, `http://127.0.0.1:${p + 1}`, `http://localhost:${p}`, `https://127.0.0.1:${p}`]) {
      for (const path of [SIGN_IN, '/api/session/sign-out', '/api/order/lines', '/api/order/finalise', '/api/orders/new', '/api/orders/park', '/api/order/legs']) {
        const r = await raw(p, { method: 'POST', path, body: JSON.stringify(path === SIGN_IN ? signInBody(t, 'staff-1') : {}),
          headers: { host: `127.0.0.1:${p}`, origin, 'content-type': 'application/json', 'idempotency-key': randomUUID(), ...withToken(token) } });
        expect(r.status, `${path} ${String(origin)}`).toBe(403);
      }
    }
    expect(spy).not.toHaveBeenCalled();
    expect((await get(p, '/api/session', withToken(token))).status).toBe(200); // the session survived every forged attempt
    useToken(t.port, token);
  });

  it('no response ever sets a cookie or carries a CORS header', async () => {
    const rs = [await signIn(t, signInBody(t, 'staff-1')), await signIn(t, { employeeId: randomUUID(), pin: '1359' }), await get(t.port, '/api/staff/tiles'), await get(t.port, '/api/session')];
    for (const r of rs) {
      expect(r.headers['set-cookie']).toBeUndefined();
      expect(Object.keys(r.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
    }
    useToken(t.port, tokenOf(rs[0]!));
  });
});

describe('§5 item 3 · nothing secret is logged: a wrong PIN, a right one, malformed JSON and a forced internal error', () => {
  it('console spies see no PIN, no token, no employee id and no header across all of them', async () => {
    const logs: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : String(x))).join(' ')); });
    const SECRET = '7413';
    const wrong = await signIn(t, { employeeId: staffId(t.till, 'staff-1'), pin: SECRET });
    const ok = await signIn(t, signInBody(t, 'staff-1'));
    await raw(t.port, { method: 'POST', path: SIGN_IN, body: `{"employeeId":"${staffId(t.till, 'staff-1')}","pin":"${SECRET}"`, headers: { ...own(t.port), 'content-type': 'application/json' } });
    await get(t.port, '/api/order', { authorization: `Bearer ${tokenOf(ok)}`, cookie: 'secret-cookie=abc', 'x-trace': 'header-value-123' });
    vi.spyOn(t.till.checkout, 'view').mockRejectedValue(new Error(`boom ${SECRET} ${tokenOf(ok)}`));
    await get(t.port, '/api/view', withToken(tokenOf(ok)));
    const all = logs.join('\n');
    for (const s of [SECRET, tokenOf(ok), staffId(t.till, 'staff-1'), 'secret-cookie', 'header-value-123', 'boom']) expect(all, s).not.toContain(s);
    expect(wrong.text + ok.text.replace(tokenOf(ok), '')).not.toContain(SECRET);
    useToken(t.port, tokenOf(ok));
  });
});

describe('D-502 · the sweep timer is cleared by close()', () => {
  it('a booted till sets exactly one interval (the 5 s sweep by default) and close() clears that handle', async () => {
    const si = vi.spyOn(globalThis, 'setInterval');
    const ci = vi.spyOn(globalThis, 'clearInterval');
    const own2 = await startTestTill({ sweepMs: SESSION_SWEEP_MS });
    const handles = si.mock.calls.map((c, i) => ({ ms: c[1], handle: si.mock.results[i]!.value as unknown })).filter((x) => x.ms === SESSION_SWEEP_MS);
    expect(handles).toHaveLength(1);
    expect(SESSION_SWEEP_MS).toBe(5_000);
    await own2.close();
    expect(ci.mock.calls.map((c) => c[0])).toContain(handles[0]!.handle);
  });
});

void bearerOf;
