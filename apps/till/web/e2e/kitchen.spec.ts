// U-K5 (item 8): AC-K.9…AC-K.13 in real headless Chromium against the REAL till server, both SPEC §4.7
// viewports. The KDS overlay lists the unsettled lines of open orders as cards (AC-K.9), a newly added
// line appears via the ≤ 5 s poll without a reload (AC-K.11), "Færdig" clears a card on success (AC-K.10)
// and a refused tap keeps the card and shows the server's Danish error (AC-K.10, exercised as a second
// done over the API while the card is still on screen → 409 ALREADY_DONE), a paid order's tickets leave
// the feed at finalisation (D-1465 / AC-K.3), and the idle sign-out is opted out while the overlay is
// open and restored on close (AC-K.12). Danish strings and L-7 labels are asserted from COPY itself.
//
// Timing note: the overlay's first poll fires at mount, so the assertions right after the cards appear
// run inside the next 5 s poll window — the refusal tap lands well before the poll that would remove the
// card (no route interception needed; the poll is the only writer of the card list).
import { expect, test, type Page } from '@playwright/test';
import { apiGet, apiPost, resetRegister, watch } from './support';
import { COPY } from '../src/copy';

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

interface KitchenTicketDto {
  orderId: string;
  orderLineId: string;
  label: string | null;
  description: string;
  quantity: number;
  options: string[];
  addedByName: string | null;
  addedAt: string;
}
interface Feed { tickets: KitchenTicketDto[] }

const tile = (page: Page, name: string) => page.getByTestId('tile').filter({ hasText: name }).first();
const card = (page: Page, desc: string) => page.getByTestId('kds-card').filter({ hasText: desc }).first();

/** Adds one no-modifier product to the ACTIVE order over the page's own bearer (as the till's own api client does). */
async function addPlainLine(page: Page): Promise<string> {
  const view = await apiGet<{ categories: { products: { productId: string; defaultVariantId: string; available: boolean; name: string; modifierGroups: { required: boolean }[] }[] }[] }>(page, '/api/view');
  const p = view.categories.flatMap((c) => c.products).find((x) => x.available && x.modifierGroups.every((g) => !g.required))!;
  expect((await apiPost(page, '/api/order/lines', { productId: p.productId, variantId: p.defaultVariantId, optionIds: [], quantity: 1 })).status).toBe(200);
  return p.name;
}

for (const vp of VIEWPORTS) {
  test.describe(`viewport ${vp.width}×${vp.height}`, () => {
    test('U-K5: overlay lists open-order lines, poll adds new, Færdig clears, refusal shows Danish error, paid order leaves the feed', async ({ page }) => {
      test.setTimeout(120_000);
      const problems = watch(page);
      await page.setViewportSize(vp);
      await page.goto('/');
      await resetRegister(page, 'manager'); // drawer open, empty active order, signed in as Leder D.

      // Two lines on the active order via the UI, then park it with a label so the tickets carry "Ordre 5".
      await page.locator('.tab', { hasText: 'Varme drikke' }).click();
      await tile(page, 'Espresso').click();
      await expect(page.getByTestId('basket-line')).toHaveCount(1);
      await tile(page, 'Cappuccino').click();
      await page.locator('.chip', { hasText: 'Havre' }).first().click();
      await page.getByTestId('sheet-add').click();
      await expect(page.getByTestId('basket-line')).toHaveCount(2);
      expect((await apiPost(page, '/api/orders/park', { label: '5' })).status).toBe(200);

      // AC-K.9: the overlay opens from the header (≤ 2 taps) and lists one card per unsettled line,
      // newest first, with quantity, modifiers, order label, added-by name and minutes-since-added.
      await page.getByTestId('kds-open').click();
      await expect(page.getByTestId('kds-overlay')).toBeVisible();
      await expect(page.getByTestId('kds-title')).toHaveText(COPY.kitchen.title);
      await expect(page.getByTestId('kds-card')).toHaveCount(2);
      const esp = card(page, 'Espresso');
      await expect(esp.getByTestId('kds-qty')).toHaveText('1×');
      await expect(esp.getByTestId('kds-label')).toHaveText(COPY.kitchen.orderLabel('5'));
      await expect(esp).toContainText(COPY.kitchen.addedBy('Leder D.'));
      await expect(esp.getByTestId('kds-minutes')).toContainText('min');
      const cap = card(page, 'Cappuccino');
      await expect(cap.getByTestId('kds-options')).toContainText('Havre');

      // AC-K.11: a line added while the overlay is open appears on the next poll, without a reload.
      const addedName = await addPlainLine(page);
      await expect(page.getByTestId('kds-card')).toHaveCount(3, { timeout: 8_000 }); // poll ≤ 5 s
      await expect(card(page, addedName)).toBeVisible();

      // AC-K.10 refusal, deterministically: freeze the poll responses (the card list is only written by
      // polls), mark the parked Espresso line done over the API (200; a second tap is a 409 — AC-K.4
      // idempotency), then tap its still-on-screen "Færdig": the server refuses, the card stays and the
      // Danish error line shows. Unfreezing lets the next poll apply the done.
      let frozen: string | null = null;
      await page.route('**/api/kitchen/tickets', (route) => {
        if (route.request().method() !== 'GET') return void route.continue();
        if (frozen !== null) return void route.fulfill({ contentType: 'application/json', body: frozen });
        return void route.continue();
      });
      const before = await apiGet<Feed>(page, '/api/kitchen/tickets');
      frozen = JSON.stringify(before);
      const victim = before.tickets.find((t) => t.label === '5' && t.description === 'Espresso')!;
      expect((await apiPost(page, '/api/kitchen/tickets/done', { orderId: victim.orderId, orderLineId: victim.orderLineId })).status).toBe(200);
      const again = await apiPost<{ code: string; messageDa: string }>(page, '/api/kitchen/tickets/done', { orderId: victim.orderId, orderLineId: victim.orderLineId });
      expect(again.status).toBe(409);
      expect(again.json.messageDa.length).toBeGreaterThan(0); // the Danish support string AC-K.8 requires
      // the parked card is the one carrying the order label (the active order's line has none)
      await page.getByTestId('kds-card').filter({ hasText: 'Espresso', has: page.getByTestId('kds-label') }).getByTestId('kds-done').click();
      await expect(page.getByTestId('kds-error')).toBeVisible();
      await expect(page.getByTestId('kds-error')).toHaveText(again.json.messageDa);
      await expect(page.getByTestId('kds-card')).toHaveCount(3); // the refusal keeps the card
      frozen = null;
      await expect(page.getByTestId('kds-card')).toHaveCount(2, { timeout: 8_000 }); // the poll applies the done

      // AC-K.10 success: "Færdig" on a live card clears it (one journalled kitchen.ticket_done, AC-K.4).
      await card(page, 'Cappuccino').getByTestId('kds-done').click();
      await expect(page.getByTestId('kds-card')).toHaveCount(1, { timeout: 8_000 });
      const after = await apiGet<Feed>(page, '/api/kitchen/tickets');
      expect(after.tickets.map((t) => t.label === null ? t.description : `${t.description}#${t.label}`)).toEqual([addedName]);

      // D-1465 / AC-K.3: finalising (paying) the active order removes its remaining ticket from the feed.
      const { orderId } = await apiGet<{ orderId: string }>(page, '/api/order');
      expect((await apiPost(page, '/api/order/finalise', { orderId, tender: { method: 'card-manual', confirmation: 'approved' } })).status).toBe(200);
      await expect(page.getByTestId('kds-empty')).toHaveText(COPY.kitchen.empty, { timeout: 10_000 });
      expect((await apiGet<Feed>(page, '/api/kitchen/tickets')).tickets).toEqual([]);

      // AC-K.12 (half): closing the overlay needs no PIN (D-1466).
      await page.getByTestId('kds-close').click();
      await expect(page.getByTestId('kds-overlay')).toHaveCount(0);
      await expect(page.getByTestId('operator')).toHaveText('Leder D.'); // still signed in

      // the browser logs the two deliberate 409 refusals as console errors — expected, filter them
      expect(problems.splice(0).filter((p) => !p.includes('409'))).toEqual([]);

      // Leave no parked order behind for the next spec: resume it, sell it by manual card, move on.
      const list = await apiGet<{ orders: { orderId: string }[] }>(page, '/api/orders');
      for (const o of list.orders) {
        expect((await apiPost(page, `/api/orders/${o.orderId}/resume`, {})).status).toBe(200);
        const active = await apiGet<{ orderId: string }>(page, '/api/order');
        expect((await apiPost(page, '/api/order/finalise', { orderId: active.orderId, tender: { method: 'card-manual', confirmation: 'approved' } })).status).toBe(200);
        expect((await apiPost(page, '/api/order/next', {})).status).toBe(200);
      }
      await resetRegister(page, 'manager', { sellForeignOrder: true });
    });
  });
}

test('U-K5 AC-K.12: the idle sign-out does not fire while the KDS overlay is open, and fires again after close', async ({ page }) => {
  test.setTimeout(150_000);
  const problems = watch(page);
  await page.setViewportSize(VIEWPORTS[0]);
  await page.goto('/');
  await resetRegister(page, 'manager'); // e2e idle rule is 15 s (E2E_IDLE_SECONDS)

  await page.getByTestId('kds-open').click();
  await expect(page.getByTestId('kds-overlay')).toBeVisible();
  // D-1466: the poll is validate-only, so the SERVER session still expires at the 15 s e2e idle — the
  // opt-out under test is the CLIENT timer (useIdle), which must not fire while the overlay is open.
  // A session-refreshing call at t=10 s keeps the server session alive past 15 s; without the opt-out
  // the client timer (last pointer at t≈0) would have signed the till out at 15 s anyway.
  await page.waitForTimeout(10_000);
  await apiGet(page, '/api/order'); // bearer, not validateOnly: refreshes the server idle clock
  await page.waitForTimeout(8_000); // now past 15 s since the last pointer input
  await expect(page.getByTestId('kds-overlay')).toBeVisible();
  await expect(page.getByTestId('operator')).toHaveText('Leder D.');

  await page.getByTestId('kds-close').click(); // the close tap restarts the client idle timer
  await expect(page.getByTestId('kds-overlay')).toHaveCount(0);
  await page.waitForTimeout(17_000); // > 15 s without pointer input: the till signs out again
  await expect(page.getByTestId('staff-tile').first()).toBeVisible();
  expect(problems).toEqual([]);
});
