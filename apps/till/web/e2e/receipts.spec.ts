// U-T13 (market-critic REVIEW S1, PLAN P1 item 6): reprint receipts in the till web on the REAL till
// server in real Chromium — the sales list (GET /api/receipts), "Udskriv igen" per row, and the shown
// receipt equal to the stored one (GET /api/receipts/:transactionId), at both SPEC §4.7 viewports.
import { expect, test, type Page } from '@playwright/test';
import { apiGet, apiPost, resetRegister, watch } from './support';

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

interface Sale { nr: string; transactionId: string; receiptText: string }
interface ReceiptsDto { receipts: { transactionId: string; nr: string; date: string; time: string; totalIncl: string }[] }

/** Sells one no-modifier product for cash over the API (the drawer is open after resetRegister) and moves on. */
async function sellOne(page: Page): Promise<Sale> {
  const view = await apiGet<{ categories: { products: { productId: string; defaultVariantId: string; available: boolean; modifierGroups: { required: boolean }[] }[] }[] }>(page, '/api/view');
  const p = view.categories.flatMap((c) => c.products).find((x) => x.available && x.modifierGroups.every((g) => !g.required))!;
  expect((await apiPost(page, '/api/order/lines', { productId: p.productId, variantId: p.defaultVariantId, optionIds: [], quantity: 1 })).status).toBe(200);
  const { orderId } = await apiGet<{ orderId: string }>(page, '/api/order');
  const fin = await apiPost<{ status: string; order: { sale: Sale } }>(page, '/api/order/finalise', { orderId, tender: { method: 'cash' } });
  expect(fin.status).toBe(200);
  expect(fin.json.status).toBe('finalised');
  expect((await apiPost(page, '/api/order/next', {})).status).toBe(200);
  return fin.json.order.sale;
}

for (const vp of VIEWPORTS) {
  test(`U-T13: the reprint list shows the sale, "Udskriv igen" shows the stored receipt @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.goto('/');
    await resetRegister(page, 'manager'); // drawer open, empty order, signed in

    const sale = await sellOne(page);

    await page.getByTestId('receipts-open').click();
    await expect(page.getByTestId('receipts-title')).toBeVisible();

    // The sale is listed, newest first, with nr, time and total.
    const reprint = page.getByTestId(`receipt-reprint-${sale.nr}`);
    await expect(reprint).toBeVisible();
    const box = await reprint.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44); // D-a10
    await expect(page.getByTestId(`receipt-nr-${sale.nr}`)).toContainText(`Bon nr. ${sale.nr}`);

    // The API list agrees with the screen.
    const list = await apiGet<ReceiptsDto>(page, '/api/receipts');
    expect(list.receipts[0]!.transactionId).toBe(sale.transactionId);
    expect(list.receipts[0]!.nr).toBe(sale.nr);

    // Reprint: the shown receipt is byte-equal to the stored one the API serves.
    await reprint.click();
    const onScreen = await page.getByTestId('receipt').textContent();
    const stored = (await apiGet<{ receiptText: string }>(page, `/api/receipts/${sale.transactionId}`)).receiptText;
    expect(onScreen).toBe(stored);
    expect(onScreen).toContain(`Bon-nr.     ${sale.nr}`);
    await expect(page.getByTestId('receipt-print')).toBeVisible();

    await page.getByTestId('receipts-close').click();
    await expect(page.getByTestId('receipts-title')).not.toBeVisible();

    const clean = problems.filter((p) => !p.includes('Failed to load resource'));
    expect(clean).toEqual([]);
  });
}

// U-H4 (item 12, AC-D.7/AC-D.8): the print button goes through the device port — with the e2e mock
// (`window.__posDeviceMock`) the ESC/POS byte stream lands on the mock transport; without a USB printer
// the browser fallback fires window.print. The Hardware settings screen lists paired devices and
// persists the print choice in localStorage only.
for (const vp of VIEWPORTS) {
  test(`U-H4 (AC-D.8): with the mock device, "Udskriv" drives the mock transport's ESC/POS byte stream @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.addInitScript(() => {
      (window as unknown as Record<string, unknown>).__posDeviceMock = true;
    });
    await page.goto('/');
    await resetRegister(page, 'manager');

    const sale = await sellOne(page);

    await page.getByTestId('receipts-open').click();
    await page.getByTestId(`receipt-reprint-${sale.nr}`).click();
    await expect(page.getByTestId('receipt-print')).toBeVisible();
    await page.getByTestId('receipt-print').click();

    // The mock transport captured: ESC @ … receipt text (UTF-8) … GS V 66 0 (full cut).
    await page.waitForFunction(() => {
      const t = (window as unknown as Record<string, unknown>).__posDeviceMockTransport as
        | { getAllBytes(): Uint8Array } | undefined;
      return t !== undefined && t.getAllBytes().length > 0;
    });
    const bytes = await page.evaluate(() => {
      const t = (window as unknown as { __posDeviceMockTransport: { getAllBytes(): Uint8Array } }).__posDeviceMockTransport;
      return Array.from(t.getAllBytes());
    });
    expect(bytes.slice(0, 2)).toEqual([0x1b, 0x40]); // ESC @ initialise
    expect(bytes.slice(-4)).toEqual([0x1d, 0x56, 0x42, 0x00]); // GS V 66 0 full cut
    const text = new TextDecoder().decode(new Uint8Array(bytes));
    expect(text).toContain(`Bon-nr.     ${sale.nr}`);
    expect(text).toContain('SALG');

    const clean = problems.filter((p) => !p.includes('Failed to load resource'));
    expect(clean).toEqual([]);
  });

  test(`U-H4 (AC-D.8): fallback — with no USB printer selected the print button fires window.print @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      w.__printed = false;
      w.print = () => { w.__printed = true; };
    });
    await page.goto('/');
    await resetRegister(page, 'manager');

    const sale = await sellOne(page);

    await page.getByTestId('receipts-open').click();
    await page.getByTestId(`receipt-reprint-${sale.nr}`).click();
    await page.getByTestId('receipt-print').click();
    expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__printed)).toBe(true);

    const clean = problems.filter((p) => !p.includes('Failed to load resource'));
    expect(clean).toEqual([]);
  });

  test(`U-H4 (AC-D.7): the Hardware screen lists paired devices and the print choice persists in localStorage @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.goto('/');
    await resetRegister(page, 'manager');

    await page.getByTestId('hardware-open').click();
    await expect(page.getByTestId('hardware-title')).toBeVisible();
    // Headless Chromium has no navigator.usb: the port reports no paired devices, no crash.
    await expect(page.getByTestId('hardware-devices-empty')).toBeVisible();
    await expect(page.getByTestId('print-driver-browser')).toBeChecked();

    await page.getByTestId('print-driver-usb').click();
    await expect(page.getByTestId('print-driver-usb')).toBeChecked();
    expect(await page.evaluate(() => window.localStorage.getItem('pos.printDriver'))).toBe('usb');

    await page.getByTestId('hardware-close').click();
    await expect(page.getByTestId('hardware-title')).not.toBeVisible();
    // Reopen: the persisted choice survived (localStorage only, no server state).
    await page.getByTestId('hardware-open').click();
    await expect(page.getByTestId('print-driver-usb')).toBeChecked();
    await page.getByTestId('hardware-close').click();

    const clean = problems.filter((p) => !p.includes('Failed to load resource'));
    expect(clean).toEqual([]);
  });
}
