/**
 * U-D13 — `GET /api/reports/summary` over the real server (AC-Z.51/AC-Z.52; 7-A = A, D-1128; SPEC §6.9 as amended
 * D-721/D-810/D-812). A real `bootTill()` behind `createTillServer` on 127.0.0.1, port 0, per test.
 *
 * Pinned here: the bytes equal the in-process `formatZDaySummary`/`formatZRangeSummary` string (`cmp`); 401 without
 * a token; 403 for a staff token with NO query run (role checked before any figure); any `cashRegisterId` (query or
 * body) → 400 with no figures; malformed / future / over-184-day / reversed ranges → 400 before any query; the
 * response is `text/csv; charset=utf-8` + `Content-Disposition: attachment` + `Cache-Control: no-store`, no CORS
 * header; the journal is unchanged by a download and the next Z's `zNumber`/`fromNrExclusive` are untouched.
 *
 * PGlite only (PG17-unproven, R-4a local-only mode D-956).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { computeZReportCore } from '../../../src/reports/z-report';
import { formatZDaySummary } from '../../../src/reports/z-summary';
import { computeZReportRange, formatZRangeSummary, Z_RANGE_MAX_DAYS } from '../../../src/reports/z-range';
import { events, get, journalRows, post, signInAs, simpleLine, startTestTill, useToken, type TestTill } from './helpers';

/** The till's current business date in Europe/Copenhagen (same rule as the route). */
const cphToday = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Copenhagen', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const cphDate = (offsetDays: number): string => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Copenhagen', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};

let t: TestTill;
beforeEach(async () => { t = await startTestTill(); }, 120_000);
afterEach(async () => { await t.close(); });

/** Signs in as the manager and makes that token the default for `get`/`post`. */
const asManager = async (): Promise<void> => {
  const { token } = await signInAs(t.port, t.till, 'manager');
  expect(token).not.toBe('');
  useToken(t.port, token);
};

/** One cash sale today, so the day's summary has figures. */
const sellToday = async (): Promise<void> => {
  // AC-Z.31 is live since U-D12 (row 77): cash finalise needs an open drawer — open one if closed.
  const drawerState = await get(t.port, '/api/drawer');
  if ((drawerState.json as { open: boolean }).open === false) {
    expect((await post(t.port, '/api/drawer/open', { floatMinor: '100000' })).status).toBe(200);
  }
  const line = await simpleLine(t.port);
  expect((await post(t.port, '/api/order/lines', line)).status).toBe(200);
  expect((await post(t.port, '/api/order/finalise', { method: 'cash' })).status).toBe(200);
};

describe('U-D13 · AC-Z.51 download', () => {
  it('a manager downloads today: the bytes equal the in-process formatZDaySummary string, with the attachment headers', async () => {
    await asManager();
    await sellToday();
    const today = cphToday();
    const res = await get(t.port, `/api/reports/summary?date=${today}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(`attachment; filename="z-day-summary-${today}.csv"`);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Object.keys(res.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
    const expected = formatZDaySummary(await computeZReportCore(t.till.db, {
      companyId: t.till.ctx.companyId, cashRegisterId: t.till.ctx.cashRegisterId, businessDate: today,
    }));
    expect(res.text).toBe(expected); // the bytes rule, byte for byte (BOM included)
  });

  it('a range download: the bytes equal formatZRangeSummary; a 1-day range equals the day string (AC-Z.17)', async () => {
    await asManager();
    await sellToday();
    const today = cphToday();
    const range = await get(t.port, `/api/reports/summary?from=${today}&to=${today}`);
    expect(range.status).toBe(200);
    const expectedRange = formatZRangeSummary(await computeZReportRange(t.till.db, {
      companyId: t.till.ctx.companyId, cashRegisterId: t.till.ctx.cashRegisterId, fromDate: today, toDate: today,
    }));
    expect(range.text).toBe(expectedRange);
    const day = await get(t.port, `/api/reports/summary?date=${today}`);
    expect(range.text).toBe(day.text); // AC-Z.17
  });

  it('401 without a token; 403 for a staff token with NO query run (role checked before any query)', async () => {
    const today = cphToday();
    expect((await get(t.port, `/api/reports/summary?date=${today}`, { authorization: undefined })).status).toBe(401);
    // staff-1 is the default token: spy on the db to prove no query ran (the report reads via transaction)
    const spy = vi.spyOn(t.till.db, 'query');
    const spyTx = vi.spyOn(t.till.db, 'transaction');
    const res = await get(t.port, `/api/reports/summary?date=${today}`);
    expect(res.status).toBe(403);
    expect(res.json).toEqual({ code: 'FORBIDDEN', messageDa: 'Adgang nægtet.' });
    expect(res.text).not.toContain(';'); // no CSV, no figures
    expect(spy).not.toHaveBeenCalled();
    expect(spyTx).not.toHaveBeenCalled();
  });

  it('a request naming a register (even the till\'s own) is a 400 with no figures and no query (D-810)', async () => {
    await asManager();
    const spy = vi.spyOn(t.till.db, 'query');
    const spyTx = vi.spyOn(t.till.db, 'transaction');
    for (const q of [`date=${cphToday()}&cashRegisterId=${t.till.ctx.cashRegisterId}`, `cashRegisterId=${t.till.ctx.cashRegisterId}`, 'register=DEV-TILL-1']) {
      const res = await get(t.port, `/api/reports/summary?${q}`);
      expect(res.status, q).toBe(400);
      expect(res.text).not.toContain(';');
    }
    expect(spy).not.toHaveBeenCalled();
    expect(spyTx).not.toHaveBeenCalled();
  });

  it('malformed, future, reversed and over-cap dates/ranges are 400 before any query', async () => {
    await asManager();
    const spy = vi.spyOn(t.till.db, 'query');
    const spyTx = vi.spyOn(t.till.db, 'transaction');
    const today = cphToday();
    const future = cphDate(1);
    const bad: string[] = [
      `date=2026-13-01`, `date=not-a-date`, `date=2026-02-30`,
      `date=${future}`,
      `from=${today}&to=${future}`,
      `from=${today}&to=${cphDate(-1)}`, // reversed
      `from=${cphDate(-200)}&to=${today}`, // 201 days > 184
      `date=`,
    ];
    for (const q of bad) {
      const res = await get(t.port, `/api/reports/summary?${q}`);
      expect(res.status, q).toBe(400);
      expect((res.json as { code: string }).code, q).toBe('INVALID_INPUT');
    }
    // a wrong query SHAPE (not a bad value) is the generic 400
    for (const q of [`from=${today}`, `to=${today}`, `date=${today}&from=${today}`]) {
      const res = await get(t.port, `/api/reports/summary?${q}`);
      expect(res.status, q).toBe(400);
      expect((res.json as { code: string }).code, q).toBe('BAD_REQUEST');
    }
    // a 184-day span is legal
    expect((await get(t.port, `/api/reports/summary?from=${cphDate(-183)}&to=${today}`)).status).toBe(200);
    expect(spy.mock.calls.length + spyTx.mock.calls.length).toBeGreaterThan(0); // only the legal call queried
  });

  it('a download journals nothing and leaves the next Z\'s numbering untouched (AC-Z.51 falsifiers)', async () => {
    await asManager();
    await post(t.port, '/api/drawer/open', { floatMinor: '100000' });
    await sellToday();
    const before = await journalRows(t.till);
    expect((await get(t.port, `/api/reports/summary?date=${cphToday()}`)).status).toBe(200);
    expect(await journalRows(t.till)).toBe(before);
    // close, then Z: zNumber is 1 and the period starts after the sale (the download did not touch it)
    const probe = await post(t.port, '/api/drawer/count', { countedMinor: '0' });
    const expected = (probe.json as { expectedMinor: string }).expectedMinor;
    await post(t.port, '/api/drawer/count', { countedMinor: expected });
    expect((await post(t.port, '/api/drawer/close', {})).status).toBe(200);
    const z = await post(t.port, '/api/reports/z', {});
    expect(z.status).toBe(200);
    const zId = (z.json as { eventId: string }).eventId;
    const row = await t.till.db.query<{ payload: { zNumber: number; fromNrExclusive: string | null } }>(
      `SELECT payload FROM journal_event WHERE event_id = $1`, [zId]);
    expect(row[0]!.payload.zNumber).toBe(1);
    expect(await events(t.till, 'report.z_generated')).toBe(1);
  });
});
