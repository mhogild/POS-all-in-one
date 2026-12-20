// U-D12 — AC-Z.48's day flow in a real browser against a REAL till server, plus one case per SPEC 5.1
// err.* trigger (AC-Z.49). The server is booted IN THIS PROCESS (the same `startTill` e2e-main.ts uses,
// fixed synthetic PINs, idle 300 s) on its own loopback port, so the spec can read the journal directly
// through `server.till.db` while the browser drives the real UI over HTTP. The Playwright `webServer`
// (BASE_URL, e2e-main.ts) keeps serving the other specs on its own instance.
//
// The drawer gate is ON (boot.ts literal `true`, D-670/D-711): every cash sale below happens with the
// drawer open, and `resetRegister(..., { openDrawer: false })` leaves it closed where a case needs that.
//
// PGlite only (PG17-unproven, R-4a local-only mode D-956).
import { randomUUID } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';

import { asEventId } from '../../../../src/contract/types';
import { appendDrawerOpened } from '../../../../src/journal/day-end-events';
import { apiGet, apiPost, resetRegister, startInProcessTill, watch } from './support';

const PORT = 4320;
const ORIGIN = `http://127.0.0.1:${PORT}`;

let server: Awaited<ReturnType<typeof startInProcessTill>>;
test.beforeAll(async () => {
  server = await startInProcessTill(PORT);
});
test.afterAll(async () => {
  await server?.close();
});

const tile = (page: Page, name: string) => page.getByTestId('tile').filter({ hasText: name }).first();

/** A refused call is a 4xx the browser logs as a console error; those are expected in these cases, nothing else is. */
const unexpected = (problems: string[]) => problems.filter((p) => !/status of (400|409)/.test(p));

/** Past the D-432 arming window, then "Næste ordre". */
async function nextOrder(page: Page): Promise<void> {
  await page.waitForTimeout(800);
  await page.getByTestId('next').click();
  await expect(page.getByTestId('basket-line')).toHaveCount(0);
}

/** Sign in as Anna on a clean register with the drawer CLOSED (day-end cases manage it themselves). */
async function open(page: Page): Promise<string[]> {
  const problems = watch(page, ORIGIN);
  await page.goto(`${ORIGIN}/`);
  await resetRegister(page, 'anna', { openDrawer: false, sellForeignOrder: true }); // two cases leave Anna's order open
  // That reset's one "Ryd ordre" is refused 403 (a manager must approve). Only that one is expected: a 403 later is a failure.
  const refused = problems.findIndex((p) => /status of 403/.test(p));
  if (refused !== -1) problems.splice(refused, 1);
  return problems;
}

/** drawer.* / report.* journal events on the shared server. */
async function dayEndEvents(): Promise<number> {
  const rows = await server.till.db.query<{ n: bigint }>(
    `SELECT count(*) AS n FROM journal_event WHERE event_type LIKE 'drawer.%' OR event_type LIKE 'report.%'`, [],
  );
  return Number(rows[0]!.n);
}

/** One cash sale of a no-modifier product, exact tender, then "Næste ordre". */
async function sellCash(page: Page, name: string): Promise<void> {
  await tile(page, name).click();
  await expect(page.getByTestId('basket-line')).toHaveCount(1);
  await page.getByTestId('tender-cash').click();
  await page.getByTestId('cash-exact').click();
  await page.getByTestId('commit').click();
  await expect(page.getByTestId('receipt')).toBeVisible();
  await nextOrder(page);
}

test('AC-Z.48: sign in → Åbn kasse 1 000,00 → cash 45,00 + cash 32,00 + card 60,00 → X-rapport → Luk dagen → blind count 1 057,00 → variance → reason → Z screen; the journal carries the four events with the signed-in employee', async ({ page }) => {
  const problems = watch(page, ORIGIN);
  // The network log for the blind-count rule: no day-end response may carry the expected figure before the count.
  const seen: string[] = [];
  page.on('response', (r) => {
    const p = new URL(r.url()).pathname;
    if (p.startsWith('/api/drawer') || p.startsWith('/api/reports')) void r.text().then((t) => seen.push(t));
  });
  await page.goto(`${ORIGIN}/`);
  await resetRegister(page, 'anna', { openDrawer: false });

  // "Åbn kasse" with 1 000,00 through the UI.
  await page.getByTestId('dayend-open').click();
  await expect(page.getByTestId('de-open')).toBeVisible();
  await page.getByTestId('de-float').fill('1000');
  await page.getByTestId('de-open-submit').click();
  await expect(page.getByTestId('tile').first()).toBeVisible(); // back on the till, drawer open

  // Sell 45,00 cash (Chokoladekage) and 32,00 cash (Kanelsnegl), then 60,00 card (2 × Americano, lille).
  await page.locator('.tab', { hasText: 'Kage' }).click();
  await sellCash(page, 'Chokoladekage'); // 45,00
  await sellCash(page, 'Kanelsnegl'); // 32,00
  await page.locator('.tab', { hasText: 'Varme drikke' }).click();
  await tile(page, 'Americano').click();
  await page.locator('.chip', { hasText: 'Lille' }).click();
  await page.getByTestId('qty-inc').click(); // 2 × 30,00 = 60,00
  await page.getByTestId('sheet-add').click();
  await expect(page.getByTestId('total')).toHaveText('60,00 kr');
  await page.getByTestId('tender-card').click();
  await page.getByTestId('card-approved').check();
  await page.getByTestId('commit').click();
  await expect(page.getByTestId('receipt')).toBeVisible();
  await nextOrder(page);

  // "X-rapport" shows the takings, with the provisional banner.
  await page.getByTestId('dayend-x').click();
  await expect(page.getByTestId('de-x-report')).toBeVisible();
  await expect(page.getByTestId('de-report-nr')).toHaveText('X-nr. 1');
  await expect(page.getByTestId('de-provisional')).toHaveText('Foreløbig – afventer rådgivers bekræftelse');
  await expect(page.getByTestId('de-tenders')).toContainText('Kontant');
  await expect(page.getByTestId('de-tenders')).toContainText('77,00 kr');
  await expect(page.getByTestId('de-tenders')).toContainText('Kort');
  await expect(page.getByTestId('de-tenders')).toContainText('60,00 kr');
  await page.getByTestId('de-report-done').click();
  await expect(page.getByTestId('tile').first()).toBeVisible();

  // "Luk dagen" → the blind count screen: no expected figure in the DOM, none in the network log so far.
  await page.getByTestId('dayend-close').click();
  await expect(page.getByTestId('de-count')).toBeVisible();
  const dom = await page.evaluate(() => document.body.innerText);
  expect(dom).not.toContain('Forventet');
  expect(dom).not.toContain('1.077,00');
  expect(seen.join('\n')).not.toContain('107700'); // the expected figure never left the server before the count

  // Enter 1 057,00 → Forventet / Optalt / Difference appear (only now, from the count route's response).
  await page.getByTestId('de-count-input').fill('1057');
  await page.getByTestId('de-count-submit').click();
  await expect(page.getByTestId('de-variance')).toBeVisible();
  await expect(page.getByTestId('de-expected')).toHaveText('1.077,00 kr');
  await expect(page.getByTestId('de-counted')).toHaveText('1.057,00 kr');
  await expect(page.getByTestId('de-diff')).toHaveText('-20,00 kr');

  // The close (which produces the Z) is refused until a reason is picked.
  await page.getByTestId('de-confirm').click();
  await expect(page.getByTestId('dayend-error')).toHaveText('Vælg en årsag til differencen.');
  await expect(page.getByTestId('de-reason')).toBeVisible();
  await page.getByTestId('de-reason-OTHER').click();
  await page.getByTestId('de-confirm').click();

  // The Z screen: number, period, tenders, VAT, seller totals, provisional banner.
  await expect(page.getByTestId('de-z')).toBeVisible();
  await expect(page.getByTestId('de-report-nr')).toHaveText('Z-nr. 1');
  await expect(page.getByTestId('de-provisional')).toHaveText('Foreløbig – afventer rådgivers bekræftelse');
  await expect(page.getByTestId('de-period')).toBeVisible();
  await expect(page.getByTestId('de-tenders')).toContainText('Kontant');
  await expect(page.getByTestId('de-tenders')).toContainText('77,00 kr');
  await expect(page.getByTestId('de-vat')).toContainText('Moms 25%');
  await expect(page.getByTestId('de-sellers')).toBeVisible();

  // The journal: the four events, in order, each attributed to the signed-in employee (Anna).
  const annaId = server.till.staff.find((s) => s.key === 'staff-1')!.employeeId;
  const rows = await server.till.db.query<{ event_type: string; employee_id: string }>(
    `SELECT event_type, employee_id FROM journal_event
      WHERE event_type IN ('drawer.opened','report.x_generated','drawer.closed','report.z_generated')
        AND employee_id = $1 ORDER BY event_id`, [annaId],
  );
  expect(rows.map((r) => r.event_type)).toEqual(['drawer.opened', 'report.x_generated', 'drawer.closed', 'report.z_generated']);
  expect(rows.every((r) => r.employee_id === annaId)).toBe(true);
  expect(unexpected(problems)).toEqual([]);
});

test('AC-Z.49 · err.drawerOpen and err.notCash on the open screen (Danish, nothing journalled)', async ({ page }) => {
  const problems = await open(page);
  // Open once through the UI.
  await page.getByTestId('dayend-open').click();
  await page.getByTestId('de-float').fill('1000');
  await page.getByTestId('de-open-submit').click();
  await expect(page.getByTestId('tile').first()).toBeVisible();
  const before = await dayEndEvents();
  // Second open → err.drawerOpen.
  await page.getByTestId('dayend-open').click();
  await page.getByTestId('de-float').fill('500');
  await page.getByTestId('de-open-submit').click();
  await expect(page.getByTestId('dayend-error')).toHaveText('Kassen er allerede åben.');
  expect(await dayEndEvents()).toBe(before);
  // A float that is not a multiple of 50 øre → err.notCash.
  await page.getByTestId('dayend-back').click();
  await page.getByTestId('dayend-open').click();
  await page.getByTestId('de-float').fill('0,30');
  await page.getByTestId('de-open-submit').click();
  await expect(page.getByTestId('dayend-error')).toHaveText('Beløbet skal gå op i 50 øre.');
  expect(await dayEndEvents()).toBe(before);
  expect(unexpected(problems)).toEqual([]);
});

test('AC-Z.49 · err.drawerNotOpen: "Luk dagen" → count with no open session (Danish, nothing journalled)', async ({ page }) => {
  const problems = await open(page); // drawer closed
  const before = await dayEndEvents();
  await page.getByTestId('dayend-close').click();
  await page.getByTestId('de-count-input').fill('1000');
  await page.getByTestId('de-count-submit').click();
  await expect(page.getByTestId('dayend-error')).toHaveText('Kassen er ikke åben.');
  expect(await dayEndEvents()).toBe(before);
  expect(unexpected(problems)).toEqual([]);
});

test('AC-Z.49 · err.cashNeedsDrawer: a cash sale with no drawer open renders the server text and offers "Åbn kasse" only after GET /api/drawer answered { open: false } (F-6, D-854)', async ({ page }) => {
  const problems = await open(page); // drawer closed
  const drawerReads: string[] = [];
  page.on('response', (r) => {
    if (new URL(r.url()).pathname === '/api/drawer') void r.text().then((t) => drawerReads.push(t));
  });
  const before = await dayEndEvents();
  await tile(page, 'Espresso').click();
  await page.getByTestId('tender-cash').click();
  await page.getByTestId('cash-exact').click();
  await page.getByTestId('commit').click();
  await expect(page.locator('.toast')).toHaveText('Åbn kassen før kontant betaling.');
  // The offer appears only after the drawer-state read answered { open: false } without error.
  await expect(page.getByTestId('dayend-offer')).toBeVisible();
  await expect(page.getByTestId('offer-open-drawer')).toHaveText('Åbn kasse');
  expect(drawerReads.join('\n')).toContain('{"open":false}');
  await page.getByTestId('offer-open-drawer').click();
  await expect(page.getByTestId('de-open')).toBeVisible();
  expect(await dayEndEvents()).toBe(before); // the refused sale journalled nothing
  expect(unexpected(problems)).toEqual([]);
});

test('AC-Z.49 · err.reasonRequired: the close is refused until a reason is picked (Danish, nothing journalled)', async ({ page }) => {
  const problems = await open(page);
  await apiPost(page, '/api/drawer/open', { floatMinor: '100000' });
  await sellCash(page, 'Espresso'); // 28,00 cash → expected 1 028,00
  const before = await dayEndEvents();
  await page.getByTestId('dayend-close').click();
  await page.getByTestId('de-count-input').fill('1000');
  await page.getByTestId('de-count-submit').click();
  await expect(page.getByTestId('de-variance')).toBeVisible();
  await expect(page.getByTestId('de-diff')).toHaveText('-28,00 kr');
  await page.getByTestId('de-confirm').click(); // no reason picked
  await expect(page.getByTestId('dayend-error')).toHaveText('Vælg en årsag til differencen.');
  await expect(page.getByTestId('de-reason')).toBeVisible();
  expect(await dayEndEvents()).toBe(before); // the refusal journalled nothing
  expect(unexpected(problems)).toEqual([]);
});

test('AC-Z.49 · err.activeOrder: the close succeeds but the Z is refused while the order on screen has a line (Danish, nothing journalled by the refusal)', async ({ page }) => {
  const problems = await open(page);
  await apiPost(page, '/api/drawer/open', { floatMinor: '100000' });
  await tile(page, 'Espresso').click(); // an OPEN order (a line, never finalised)
  await expect(page.getByTestId('basket-line')).toHaveCount(1);
  await page.getByTestId('dayend-x').click(); // an X is never refused, and shows the order as open
  await expect(page.getByTestId('de-open-orders')).toContainText('Åbne ordrer (1)');
  await page.getByTestId('de-report-done').click();
  await page.getByTestId('dayend-close').click();
  await page.getByTestId('de-count-input').fill('1000'); // expected is exactly the float: no cash sales
  await page.getByTestId('de-count-submit').click();
  await expect(page.getByTestId('de-diff')).toHaveText('0,00 kr');
  const before = await dayEndEvents();
  await page.getByTestId('de-confirm').click();
  await expect(page.getByTestId('dayend-error')).toHaveText('Afslut eller ryd den aktive ordre før dagsafslutning.');
  expect(await dayEndEvents()).toBe(before + 1); // only the drawer.closed journalled; the Z refusal journalled nothing
  expect(unexpected(problems)).toEqual([]);
});

test('AC-Z.49 · err.countExhausted: after 20 counts the 21st is refused in Danish (nothing journalled), then the last count is confirmed', async ({ page }) => {
  const problems = await open(page);
  await apiPost(page, '/api/drawer/open', { floatMinor: '100000' });
  for (let i = 0; i < 20; i++) {
    const r = await apiPost<{ expectedMinor: string }>(page, '/api/drawer/count', { countedMinor: '0' });
    expect(r.status).toBe(200);
    expect(r.json.expectedMinor).toBe('100000');
  }
  const before = await dayEndEvents();
  await page.getByTestId('dayend-close').click();
  await page.getByTestId('de-count-input').fill('1000');
  await page.getByTestId('de-count-submit').click();
  await expect(page.getByTestId('dayend-error')).toHaveText('Der er talt 20 gange. Bekræft den seneste optælling.');
  expect(await dayEndEvents()).toBe(before); // the refusal journalled nothing
  // Cleanup: confirm the latest count (variance ≠ 0 → a reason) so the next reset starts clean.
  const closed = await apiPost(page, '/api/drawer/close', { reasonCode: 'UNKNOWN' });
  expect(closed.status).toBe(200);
  expect(await dayEndEvents()).toBe(before + 1); // only the close
  expect(unexpected(problems)).toEqual([]);
});

test('AC-Z.49 · API-level SPEC 5.1 refusals (err.countRequired, countFirst, invalidDenomination, denominationSum, notCash on a count, reasonNotApplicable, invalidInput, countStale): Danish bodies, nothing journalled', async ({ page }) => {
  const problems = await open(page); // drawer closed
  const before = await dayEndEvents();
  const da = async <T,>(path: string, body: unknown) => {
    const r = await apiPost<T>(page, path, body);
    return r as { status: number; json: { code?: string; messageDa?: string } & T };
  };
  // err.drawerNotOpen over the API too: a close with no session at all.
  let r = await da('/api/drawer/close', {});
  expect(r.status).toBe(409);
  expect(r.json).toMatchObject({ code: 'DRAWER_NOT_OPEN', messageDa: 'Kassen er ikke åben.' });
  await apiPost(page, '/api/drawer/open', { floatMinor: '100000' });
  // err.countRequired — session open, but no count in this service's memory.
  r = await da('/api/drawer/close', {});
  expect(r.status).toBe(409);
  expect(r.json).toMatchObject({ code: 'COUNT_REQUIRED', messageDa: 'Tæl kassen, før dagen lukkes.' });
  // err.countFirst — Z while the session is open.
  r = await da('/api/reports/z', {});
  expect(r.status).toBe(409);
  expect(r.json).toMatchObject({ code: 'DRAWER_OPEN', messageDa: 'Tæl kassen før Z-rapporten.' });
  // err.invalidDenomination / err.denominationSum / err.notCash on the count.
  r = await da('/api/drawer/count', { countedMinor: '100000', denominations: [{ denominationMinor: 9999, count: 1 }] });
  expect(r.status).toBe(400);
  expect(r.json).toMatchObject({ code: 'INVALID_DENOMINATION', messageDa: 'Ukendt mønt eller seddel.' });
  r = await da('/api/drawer/count', { countedMinor: '100000', denominations: [{ denominationMinor: 100, count: 1 }] });
  expect(r.status).toBe(400);
  expect(r.json).toMatchObject({ code: 'DENOMINATION_SUM_MISMATCH', messageDa: 'Mønter og sedler giver ikke det indtastede beløb.' });
  r = await da('/api/drawer/count', { countedMinor: '30' });
  expect(r.status).toBe(400);
  expect(r.json).toMatchObject({ code: 'NOT_A_CASH_AMOUNT', messageDa: 'Beløbet skal gå op i 50 øre.' });
  // err.reasonNotApplicable — an exact count, then a close WITH a reason.
  r = await da<{ expectedMinor: string }>('/api/drawer/count', { countedMinor: '100000' });
  expect(r.status).toBe(200);
  r = await da('/api/drawer/close', { reasonCode: 'OTHER' });
  expect(r.status).toBe(409);
  expect(r.json).toMatchObject({ code: 'REASON_NOT_APPLICABLE', messageDa: 'Der er ingen difference, så der skal ikke vælges en årsag.' });
  // err.invalidInput — a free-text reason code.
  r = await da('/api/drawer/close', { reasonCode: 'FREE_TEXT' });
  expect(r.status).toBe(400);
  expect(r.json).toMatchObject({ code: 'INVALID_INPUT', messageDa: 'Ugyldig indtastning.' });
  // err.countStale — a cash sale after the count, then a close on the old count.
  const view = await apiGet<{ categories: { products: { productId: string; defaultVariantId: string; available: boolean; modifierGroups: { required: boolean }[] }[] }[] }>(page, '/api/view');
  const p = view.categories.flatMap((c) => c.products).find((x) => x.available && x.modifierGroups.every((g) => !g.required))!;
  expect((await apiPost(page, '/api/order/lines', { productId: p.productId, variantId: p.defaultVariantId, optionIds: [], quantity: 1 })).status).toBe(200);
  const { orderId } = await apiGet<{ orderId: string }>(page, '/api/order');
  expect((await apiPost(page, '/api/order/finalise', { orderId, tender: { method: 'cash' } })).status).toBe(200); // the drawer is open: the gate lets it through
  r = await da('/api/drawer/close', { reasonCode: 'OTHER' });
  expect(r.status).toBe(409);
  expect(r.json).toMatchObject({ code: 'COUNT_STALE', messageDa: 'Kassebeholdningen har ændret sig siden optællingen. Tæl igen.' });
  // Every refusal journalled nothing: only the drawer.opened from this test is new.
  expect(await dayEndEvents()).toBe(before + 1);
  expect(unexpected(problems)).toEqual([]);
});

test('AC-Z.49 · err.drawerState: a wedged register reaches the support message in ≤ 2 taps from "Luk dagen", with no retry loop and nothing journalled (own server instance)', async ({ page }) => {
  const wedged = await startInProcessTill(PORT + 1);
  const origin = `http://127.0.0.1:${PORT + 1}`;
  try {
    const problems = watch(page, origin);
    await page.goto(`${origin}/`);
    await resetRegister(page, 'anna', { openDrawer: false });
    await apiPost(page, '/api/drawer/open', { floatMinor: '100000' }); // sessionSeq 1 through the app
    // Plant a duplicate sessionSeq as an owner write outside the app (the O-4 bypass; PGlite test only) —
    // exactly what tests/checkout/till-server/day-end-routes.test.ts plants.
    const staff1 = wedged.till.staff.find((s) => s.key === 'staff-1')!.employeeId;
    await wedged.till.db.transaction((tx) =>
      appendDrawerOpened(tx, {
        eventId: asEventId(randomUUID()), companyId: wedged.till.ctx.companyId, locationId: wedged.till.ctx.locationId,
        cashRegisterId: wedged.till.ctx.cashRegisterId, employeeId: staff1, occurredAt: new Date(),
      }, {
        schemaVersion: 1, sessionId: randomUUID(), sessionSeq: 1, periodZNumber: 1,
        cashRegisterId: wedged.till.ctx.cashRegisterId, floatMinor: '0', denominations: null,
        openedAfterNr: null, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null,
      }),
    );
    const countRows = async () =>
      Number((await wedged.till.db.query<{ n: bigint }>(`SELECT count(*) AS n FROM journal_event WHERE event_type LIKE 'drawer.%' OR event_type LIKE 'report.%'`, []))[0]!.n);
    const before = await countRows();
    let countCalls = 0;
    page.on('request', (rq) => {
      if (new URL(rq.url()).pathname === '/api/drawer/count') countCalls += 1;
    });
    await page.getByTestId('dayend-close').click(); // tap 1 from "Luk dagen"
    await expect(page.getByTestId('de-count')).toBeVisible();
    await page.getByTestId('de-count-input').fill('1000');
    await page.getByTestId('de-count-submit').click(); // tap 2
    await expect(page.getByTestId('dayend-error')).toHaveText('Kassens tilstand kan ikke læses. Kontakt support.');
    expect(countCalls).toBe(1); // no retry loop
    expect(await countRows()).toBe(before); // nothing journalled
    expect(unexpected(problems)).toEqual([]);
  } finally {
    await wedged.close();
  }
});
