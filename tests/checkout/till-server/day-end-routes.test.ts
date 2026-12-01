/**
 * U-D11 — the day-end routes over the real server (7-A = A, D-1128; PLAN §U-D11; spec-ref AC-Z.50, AC-Z.54 route
 * half, AC-Z.48/49 server half). A real `bootTill()` behind `createTillServer` on 127.0.0.1, port 0, per test.
 *
 * Binding conditions exercised here (S1-ASKS.md, 7-A = A): (1) bearer on every route — 401 without; (2) the
 * route-table test in server.test.ts pins the list and that no correction/refund/void/discount route exists
 * (D-107); (3) expected/variance leave only the count route's response, before a confirm; (4) no route touches
 * `requireDrawerSession`/`standardFloatMinor` (drawer-settings-surface.test.ts); strict bodies — `employeeId`,
 * `expectedMinor`, `throughNr`, a register or a `grant` in a body are a 400 before the service (AC-Z.50); the
 * server derives employee/register/period (every journalled event carries the signed-in employee); the idempotency
 * fingerprint includes SHA-256(token) (server.ts), so a replay journals nothing twice. `GET /api/drawer` returns
 * `{ open }` and no other key (AC-Z.54, D-755). Refusals answer in Danish with the SPEC §5.1 text (AC-Z.49 server
 * half); `drawer-state-inconsistent` and the ZReportError family map to the support message (D-938).
 *
 * PGlite only (PG17-unproven, R-4a local-only mode D-956).
 */
import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { asEventId } from '../../../src/contract/types';
import { appendDrawerOpened } from '../../../src/journal/day-end-events';
import { bearerOf, events, get, journalRows, own, post, raw, signInAs, simpleLine, staffId, startTestTill, useToken, type TestTill } from './helpers';

const SUPPORT_DA = 'Kassens tilstand kan ikke læses. Kontakt support.';

let t: TestTill;
beforeEach(async () => { t = await startTestTill(); }, 120_000);
afterEach(async () => { await t.close(); });

/** Opens the drawer with float 1 000,00 through the API. */
const openDrawer = async (floatMinor = '100000'): Promise<string> => {
  const res = await post(t.port, '/api/drawer/open', { floatMinor });
  expect(res.status).toBe(200);
  return (res.json as { eventId: string }).eventId;
};
/** Sells one simple line for cash through the API; returns the finalised order. */
const sellCash = async (): Promise<void> => {
  const line = await simpleLine(t.port);
  expect((await post(t.port, '/api/order/lines', line)).status).toBe(200);
  const fin = await post(t.port, '/api/order/finalise', { method: 'cash' });
  expect(fin.status).toBe(200);
  expect((fin.json as { status: string }).status).toBe('finalised');
};

describe('U-D11 · auth and strict bodies (7-A conditions 1–3, AC-Z.50)', () => {
  it('every day-end route is 401 without a bearer, before the body is even read', async () => {
    for (const path of ['/api/drawer', `/api/reports/${randomUUID()}`]) {
      expect((await get(t.port, path, { authorization: undefined })).status, path).toBe(401);
    }
    for (const [path, body] of [
      ['/api/drawer/open', { floatMinor: '100000' }], ['/api/drawer/count', { countedMinor: '0' }],
      ['/api/drawer/close', {}], ['/api/reports/x', {}], ['/api/reports/z', {}],
    ] as const) {
      expect((await post(t.port, path, body, { authorization: undefined })).status, path).toBe(401);
    }
  });

  it('strict bodies: a server-derived field in the request is a 400, never honoured (AC-Z.50 falsifier)', async () => {
    for (const extra of [{ employeeId: staffId(t.till, 'staff-1') }, { expectedMinor: '1' }, { throughNr: '1' },
      { cashRegisterId: t.till.ctx.cashRegisterId }, { grant: {} }, { register: 'x' }]) {
      const res = await post(t.port, '/api/drawer/open', { floatMinor: '100000', ...extra });
      expect(res.status, JSON.stringify(extra)).toBe(400);
      expect((res.json as { code: string }).code).toBe('BAD_REQUEST');
    }
    expect((await post(t.port, '/api/drawer/count', { countedMinor: '0', expectedMinor: '0' })).status).toBe(400);
    expect((await post(t.port, '/api/drawer/close', { grant: 'manager' })).status).toBe(400); // 7-B = GA (D-877): no grant key
    expect((await post(t.port, '/api/reports/z', { throughNr: '9' })).status).toBe(400);
    expect((await post(t.port, '/api/drawer/open', { floatMinor: 100000 })).status).toBe(400); // amounts are text, not numbers
    expect(await events(t.till, 'drawer.opened')).toBe(0); // nothing reached the service, nothing journalled
  });
});

describe('U-D11 · drawer state, open, count, close', () => {
  it('GET /api/drawer returns { open } and no other key (AC-Z.54, D-755)', async () => {
    const res = await get(t.port, '/api/drawer');
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ open: false });
    await openDrawer();
    expect((await get(t.port, '/api/drawer')).json).toEqual({ open: true });
  });

  it('close/count without an open session: 409 DRAWER_NOT_OPEN, Danish, nothing journalled (err.drawerNotOpen)', async () => {
    const before = await journalRows(t.till);
    const close = await post(t.port, '/api/drawer/close', {});
    expect(close.status).toBe(409);
    expect(close.json).toEqual({ code: 'DRAWER_NOT_OPEN', messageDa: 'Kassen er ikke åben.' });
    const count = await post(t.port, '/api/drawer/count', { countedMinor: '0' });
    expect(count.status).toBe(409);
    expect((count.json as { code: string }).code).toBe('DRAWER_NOT_OPEN');
    expect(await journalRows(t.till)).toBe(before);
  });

  it('open journals drawer.opened attributed to the signed-in operator; a second open is refused (err.drawerOpen)', async () => {
    const eventId = await openDrawer();
    expect(await events(t.till, 'drawer.opened')).toBe(1);
    const rows = await t.till.db.query<{ event_id: string; employee_id: string }>(
      `SELECT event_id, employee_id FROM journal_event WHERE event_type = 'drawer.opened'`, []);
    expect(rows).toEqual([{ event_id: eventId, employee_id: staffId(t.till, 'staff-1') }]);
    const again = await post(t.port, '/api/drawer/open', { floatMinor: '5000' });
    expect(again.status).toBe(409);
    expect(again.json).toEqual({ code: 'DRAWER_ALREADY_OPEN', messageDa: 'Kassen er allerede åben.' });
    expect(await events(t.till, 'drawer.opened')).toBe(1);
  });

  it('a float that is not a multiple of 50 øre is refused err.notCash and journals nothing', async () => {
    const res = await post(t.port, '/api/drawer/open', { floatMinor: '30' }); // 30 øre: not a multiple of 50
    expect(res.status).toBe(400);
    expect(res.json).toEqual({ code: 'NOT_A_CASH_AMOUNT', messageDa: 'Beløbet skal gå op i 50 øre.' });
    expect(await events(t.till, 'drawer.opened')).toBe(0);
  });

  it('close without a count: 409 COUNT_REQUIRED — the code routes the client back to the count step (D-908)', async () => {
    await openDrawer();
    const res = await post(t.port, '/api/drawer/close', {});
    expect(res.status).toBe(409);
    expect(res.json).toEqual({ code: 'COUNT_REQUIRED', messageDa: 'Tæl kassen, før dagen lukkes.' });
    expect(await events(t.till, 'drawer.closed')).toBe(0);
  });

  it('the blind count: expected/variance only in the count response; a zero-variance close needs no reason', async () => {
    await openDrawer();
    await sellCash();
    const first = await post(t.port, '/api/drawer/count', { countedMinor: '0' });
    expect(first.status).toBe(200);
    const expected = (first.json as { expectedMinor: string }).expectedMinor;
    expect(expected).toBe('102800'); // float 1 000,00 + one Espresso 28,00 cash sale (the seed's simplest line)
    expect((first.json as { varianceMinor: string }).varianceMinor).toBe('-102800');
    expect((first.json as { attempt: number }).attempt).toBe(1);
    // the drawer-state read still carries no figures
    expect((await get(t.port, '/api/drawer')).json).toEqual({ open: true });
    const second = await post(t.port, '/api/drawer/count', { countedMinor: expected });
    expect((second.json as { varianceMinor: string }).varianceMinor).toBe('0');
    // a reason on a zero variance is refused (err.reasonNotApplicable)
    const withReason = await post(t.port, '/api/drawer/close', { reasonCode: 'OTHER' });
    expect(withReason.status).toBe(409);
    expect((withReason.json as { code: string }).code).toBe('REASON_NOT_APPLICABLE');
    const closed = await post(t.port, '/api/drawer/close', {});
    expect(closed.status).toBe(200);
    expect(closed.json).toMatchObject({ expectedMinor: expected, countedMinor: expected, varianceMinor: '0', reasonCode: null });
    expect(await events(t.till, 'drawer.closed')).toBe(1);
    expect((await get(t.port, '/api/drawer')).json).toEqual({ open: false });
  });

  it('a non-zero variance needs a reason from the closed list (err.reasonRequired, GA: no grant)', async () => {
    await openDrawer();
    await sellCash();
    const first = await post(t.port, '/api/drawer/count', { countedMinor: '0' });
    const expected = (first.json as { expectedMinor: string }).expectedMinor;
    const off = await post(t.port, '/api/drawer/count', { countedMinor: String(BigInt(expected) - 500n) });
    expect((off.json as { varianceMinor: string }).varianceMinor).toBe('-500');
    const noReason = await post(t.port, '/api/drawer/close', {});
    expect(noReason.status).toBe(409);
    expect(noReason.json).toEqual({ code: 'REASON_REQUIRED', messageDa: 'Vælg en årsag til differencen.' });
    const badReason = await post(t.port, '/api/drawer/close', { reasonCode: 'FREE_TEXT' });
    expect(badReason.status).toBe(400);
    expect((badReason.json as { code: string }).code).toBe('INVALID_INPUT');
    const closed = await post(t.port, '/api/drawer/close', { reasonCode: 'COUNT_ERROR' });
    expect(closed.status).toBe(200);
    expect(closed.json).toMatchObject({ varianceMinor: '-500', reasonCode: 'COUNT_ERROR' });
    const closedRow = await t.till.db.query<{ payload: { countAttempts: unknown[]; xReportsInSession: string[] } }>(
      `SELECT payload FROM journal_event WHERE event_type = 'drawer.closed'`, []);
    expect(closedRow[0]!.payload.countAttempts).toHaveLength(2); // every attempt journalled (D-671)
  });
});

describe('U-D11 · X and Z reports', () => {
  it('Z while the drawer is open: 409 DRAWER_OPEN (err.countFirst); X always runs; stored reports read back', async () => {
    await openDrawer();
    await sellCash();
    const zEarly = await post(t.port, '/api/reports/z', {});
    expect(zEarly.status).toBe(409);
    expect(zEarly.json).toEqual({ code: 'DRAWER_OPEN', messageDa: 'Tæl kassen før Z-rapporten.' });
    expect(await events(t.till, 'report.z_generated')).toBe(0);

    const x = await post(t.port, '/api/reports/x', {});
    expect(x.status).toBe(200);
    const xEventId = (x.json as { eventId: string }).eventId;
    const stored = await get(t.port, `/api/reports/${xEventId}`);
    expect(stored.status).toBe(200);
    expect((stored.json as { eventType: string }).eventType).toBe('report.x_generated');
    expect((stored.json as { payload: { xNumber: number; provisional: boolean } }).payload.xNumber).toBe(1);

    // the close lists the session's X event ids (P-2 / D-719)
    const probe = await post(t.port, '/api/drawer/count', { countedMinor: '0' });
    const expected = (probe.json as { expectedMinor: string }).expectedMinor;
    const c = await post(t.port, '/api/drawer/count', { countedMinor: expected });
    expect((c.json as { varianceMinor: string }).varianceMinor).toBe('0');
    expect((await post(t.port, '/api/drawer/close', {})).status).toBe(200);
    const closedRow = await t.till.db.query<{ payload: { xReportsInSession: string[] } }>(
      `SELECT payload FROM journal_event WHERE event_type = 'drawer.closed'`, []);
    expect(closedRow[0]!.payload.xReportsInSession).toEqual([xEventId]);

    const z = await post(t.port, '/api/reports/z', {});
    expect(z.status).toBe(200);
    const zEventId = (z.json as { eventId: string }).eventId;
    const storedZ = await get(t.port, `/api/reports/${zEventId}`);
    expect((storedZ.json as { eventType: string }).eventType).toBe('report.z_generated');
    expect((storedZ.json as { payload: { zNumber: number; provisional: boolean } }).payload.zNumber).toBe(1);
    expect((storedZ.json as { payload: { provisional: boolean } }).payload.provisional).toBe(true);
    // journal order: opened, x, closed, z — each with the operator
    const order = await t.till.db.query<{ event_type: string; employee_id: string }>(
      `SELECT event_type, employee_id FROM journal_event WHERE event_type LIKE 'drawer.%' OR event_type LIKE 'report.%' ORDER BY event_id`, []); // uuidv7: time-ordered
    expect(order.map((r) => r.event_type)).toEqual(['drawer.opened', 'report.x_generated', 'drawer.closed', 'report.z_generated']);
    expect(order.every((r) => r.employee_id === staffId(t.till, 'staff-1'))).toBe(true);
  });

  it('GET /api/reports/:eventId: 404 for a malformed id, an unknown id and an event of another type', async () => {
    expect((await get(t.port, '/api/reports/not-a-uuid')).status).toBe(404);
    expect((await get(t.port, `/api/reports/${randomUUID()}`)).status).toBe(404);
    const signedIn = await t.till.db.query<{ event_id: string }>(
      `SELECT event_id FROM journal_event WHERE event_type = 'staff.signed_in' LIMIT 1`, []);
    expect(signedIn.length).toBe(1);
    expect((await get(t.port, `/api/reports/${signedIn[0]!.event_id}`)).status).toBe(404);
  });
});

describe('U-D11 · idempotency and the inconsistent state', () => {
  it('a replayed Idempotency-Key gets the same answer and journals nothing twice; a changed body is a 409', async () => {
    const key = randomUUID();
    const mk = (body: string) => raw(t.port, {
      method: 'POST', path: '/api/drawer/open', body,
      headers: { ...own(t.port), 'content-type': 'application/json', 'idempotency-key': key, ...bearerOf(t.port) },
    });
    const first = await mk(JSON.stringify({ floatMinor: '100000' }));
    const replay = await mk(JSON.stringify({ floatMinor: '100000' }));
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.text).toBe(first.text);
    expect(await events(t.till, 'drawer.opened')).toBe(1);
    const changed = await mk(JSON.stringify({ floatMinor: '5000' }));
    expect(changed.status).toBe(409);
    expect((changed.json as { code: string }).code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await events(t.till, 'drawer.opened')).toBe(1);
  });

  it('drawer-state-inconsistent over HTTP: the support message, 409, on state, count and Z (D-827/D-938)', async () => {
    await openDrawer(); // sessionSeq 1 through the app
    // plant a duplicate sessionSeq as an owner write outside the app (the O-4 bypass; PGlite test only)
    await t.till.db.transaction((tx) => appendDrawerOpened(tx, {
      eventId: asEventId(randomUUID()), companyId: t.till.ctx.companyId, locationId: t.till.ctx.locationId,
      cashRegisterId: t.till.ctx.cashRegisterId, employeeId: staffId(t.till, 'staff-1'), occurredAt: new Date(),
    }, {
      schemaVersion: 1, sessionId: randomUUID(), sessionSeq: 1, periodZNumber: 1,
      cashRegisterId: t.till.ctx.cashRegisterId, floatMinor: '0', denominations: null,
      openedAfterNr: null, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null,
    }));
    const before = await journalRows(t.till);
    for (const [path, body] of [['/api/drawer', undefined], ['/api/drawer/count', { countedMinor: '0' }], ['/api/reports/z', {}]] as const) {
      const res = body === undefined ? await get(t.port, path) : await post(t.port, path, body);
      expect(res.status, path).toBe(409);
      expect(res.json, path).toEqual({ code: 'DRAWER_STATE_INCONSISTENT', messageDa: SUPPORT_DA });
    }
    expect(await journalRows(t.till)).toBe(before); // reads and refusals journal nothing
  });
});

describe('U-D14 · POST /api/drawer/recover (YES, D-1128; design D-1132)', () => {
  /** Plants a duplicate sessionSeq (owner write outside the app; PGlite test only) — inserted now, so before any recovery. */
  const plantWedge = async (): Promise<void> => {
    await t.till.db.transaction((tx) => appendDrawerOpened(tx, {
      eventId: asEventId(randomUUID()), companyId: t.till.ctx.companyId, locationId: t.till.ctx.locationId,
      cashRegisterId: t.till.ctx.cashRegisterId, employeeId: staffId(t.till, 'staff-1'), occurredAt: new Date(),
    }, {
      schemaVersion: 1, sessionId: randomUUID(), sessionSeq: 1, periodZNumber: 1,
      cashRegisterId: t.till.ctx.cashRegisterId, floatMinor: '0', denominations: null,
      openedAfterNr: null, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null,
    }));
  };
  const asManager = async (): Promise<void> => {
    const { token } = await signInAs(t.port, t.till, 'manager');
    useToken(t.port, token);
  };

  it('401 without a bearer; 403 for a staff token (role checked before any query); 400 on a wrong body', async () => {
    expect((await post(t.port, '/api/drawer/recover', { reasonCode: 'OTHER' }, { authorization: undefined })).status).toBe(401);
    // staff-1 is the default token
    const res = await post(t.port, '/api/drawer/recover', { reasonCode: 'OTHER' });
    expect(res.status).toBe(403);
    expect(res.json).toEqual({ code: 'FORBIDDEN', messageDa: 'Adgang nægtet.' });
    await asManager();
    expect((await post(t.port, '/api/drawer/recover', {})).status).toBe(400);          // reasonCode required
    expect((await post(t.port, '/api/drawer/recover', { reasonCode: 'FREE TEXT' })).status).toBe(400);
    expect((await post(t.port, '/api/drawer/recover', { reasonCode: 'OTHER', grant: {} })).status).toBe(400); // strict body
    expect(await events(t.till, 'drawer.state_corrected')).toBe(0);
  });

  it('recover on a readable register: 409 NOT_INCONSISTENT, nothing appended', async () => {
    await asManager();
    const before = await journalRows(t.till);
    const res = await post(t.port, '/api/drawer/recover', { reasonCode: 'OTHER' });
    expect(res.status).toBe(409);
    expect(res.json).toEqual({ code: 'NOT_INCONSISTENT', messageDa: 'Kassens tilstand er ikke låst. Ingen gendannelse nødvendig.' });
    expect(await journalRows(t.till)).toBe(before);
  });

  it('the full recovery over HTTP: wedge → support message → manager recover → state reads → next open continues above the waived seq', async () => {
    await openDrawer(); // sessionSeq 1 through the app
    await plantWedge(); // duplicate sessionSeq 1, inserted after → the register is wedged
    expect((await get(t.port, '/api/drawer')).json).toEqual({ code: 'DRAWER_STATE_INCONSISTENT', messageDa: SUPPORT_DA });
    expect((await get(t.port, '/api/drawer')).status).toBe(409);
    await asManager(); // the manager's sign-in journals staff.signed_in/out — measure AFTER it
    const before = await journalRows(t.till);
    const res = await post(t.port, '/api/drawer/recover', { reasonCode: 'UNKNOWN' });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ reasonCode: 'UNKNOWN' });
    expect(await journalRows(t.till)).toBe(before + 1); // append-only: exactly the corrective event
    const row = await t.till.db.query<{ employee_id: string; payload: { reasonCode: string; cashRegisterId: string } }>(
      `SELECT employee_id, payload FROM journal_event WHERE event_type = 'drawer.state_corrected'`);
    expect(row).toHaveLength(1);
    expect(row[0]!.employee_id).toBe(staffId(t.till, 'manager'));
    expect(row[0]!.payload).toMatchObject({ reasonCode: 'UNKNOWN', cashRegisterId: t.till.ctx.cashRegisterId });
    // the state reads again, closed
    expect((await get(t.port, '/api/drawer')).json).toEqual({ open: false });
    // the next open continues above the waived seq (1), i.e. sessionSeq 2 — no re-wedge
    const reopen = await post(t.port, '/api/drawer/open', { floatMinor: '50000' });
    expect(reopen.status).toBe(200);
    const openRow = await t.till.db.query<{ p: { sessionSeq: number } }>(
      `SELECT payload AS p FROM journal_event WHERE event_type = 'drawer.opened' ORDER BY (payload->>'sessionSeq')::int DESC LIMIT 1`);
    expect(openRow[0]!.p.sessionSeq).toBe(2);
    expect((await get(t.port, '/api/drawer')).json).toEqual({ open: true });
  });

  it('a replayed recover is idempotent: same answer, one corrective event', async () => {
    await openDrawer();
    await plantWedge();
    await asManager();
    const key = randomUUID();
    const mk = () => raw(t.port, {
      method: 'POST', path: '/api/drawer/recover', body: JSON.stringify({ reasonCode: 'OTHER' }),
      headers: { ...own(t.port), 'content-type': 'application/json', 'idempotency-key': key, ...bearerOf(t.port) },
    });
    const first = await mk();
    const replay = await mk();
    expect(first.status).toBe(200);
    expect(replay.text).toBe(first.text);
    expect(await events(t.till, 'drawer.state_corrected')).toBe(1);
  });
});
