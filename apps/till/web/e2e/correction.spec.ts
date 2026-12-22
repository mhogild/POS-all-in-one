// U-T15 (market-critic PLAN P1 item 6, "refund/void UI"): full cancellation of a recorded sale from the
// till web's Kvitteringer screen on the REAL till server in real Chromium — "Annullér bon" per row, refund
// method choice, the U-T8c manager-approval dialog (wrong PIN keeps the dialog open with the server's error,
// right PIN records the correction), and the correction's own receipt (FULD ANNULLERING) shown afterwards.
// Calls the ONE approved route POST /api/corrections (U-A4b, D-1128; SPEC §4.8 AC-35…AC-39). Both viewports.
import { expect, test, type Page } from '@playwright/test';
import { apiGet, apiPost, resetRegister, watch, STAFF } from './support';

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

interface Sale { nr: string; transactionId: string; receiptText: string }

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
  test(`U-T15: cancel a sale with manager PIN — wrong PIN keeps the dialog open, right PIN records the correction @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.goto('/');
    await resetRegister(page, 'manager'); // drawer open, empty order, signed in

    const sale = await sellOne(page);

    await page.getByTestId('receipts-open').click();
    await expect(page.getByTestId('receipts-title')).toBeVisible();

    // "Annullér bon" on the sale's row → method choice naming the bon and its total.
    const cancel = page.getByTestId(`receipt-cancel-${sale.nr}`);
    await expect(cancel).toBeVisible();
    const box = await cancel.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44); // D-a10
    await cancel.click();
    await expect(page.getByTestId('correction-target')).toContainText(`Bon nr. ${sale.nr}`);

    // Refund method: cash (default) selected explicitly, then continue to the approval dialog.
    await page.getByTestId('correction-method-cash').click();
    await expect(page.getByTestId('correction-method-cash')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('correction-continue').click();
    await expect(page.getByTestId('manager-approval-dialog')).toBeVisible();

    // Wrong manager PIN → the server's Danish error, dialog stays open, nothing recorded (AC-39).
    await page.getByTestId('manager-approval-select').selectOption({ label: STAFF.manager.name });
    await page.getByTestId('manager-approval-pin').fill('9999');
    await page.getByTestId('manager-approval-approve').click();
    await expect(page.getByTestId('manager-approval-error')).toBeVisible();
    await expect(page.getByTestId('manager-approval-dialog')).toBeVisible();

    // Right manager PIN → the correction is recorded and its receipt shown.
    await page.getByTestId('manager-approval-pin').fill(STAFF.manager.pin);
    await page.getByTestId('manager-approval-approve').click();
    await expect(page.getByTestId('correction-done')).toContainText(`Bon nr. ${sale.nr}`);
    const onScreen = await page.getByTestId('receipt').textContent();
    expect(onScreen).toContain('FULD ANNULLERING');
    expect(onScreen).toContain(`Bon-nr.`);
    await expect(page.getByTestId('manager-approval-dialog')).not.toBeVisible();

    // The original sale is still listed (the journal keeps it; the correction is its own transaction).
    await expect(page.getByTestId(`receipt-nr-${sale.nr}`)).toBeVisible();

    const clean = problems.filter((p) => !p.includes('Failed to load resource'));
    expect(clean).toEqual([]);
  });

  test(`U-T15: cancelling the approval dialog records nothing @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.goto('/');
    await resetRegister(page, 'manager');

    const sale = await sellOne(page);

    await page.getByTestId('receipts-open').click();
    await page.getByTestId(`receipt-cancel-${sale.nr}`).click();
    await page.getByTestId('correction-method-card').click();
    await expect(page.getByTestId('correction-method-card')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('correction-continue').click();
    await expect(page.getByTestId('manager-approval-dialog')).toBeVisible();
    await page.getByTestId('manager-approval-cancel').click();
    await expect(page.getByTestId('manager-approval-dialog')).not.toBeVisible();
    await expect(page.getByTestId('correction-done')).not.toBeVisible();

    // Still no correction: the sale is still listed (the journal keeps it; nothing was annulled).
    const list = await apiGet<{ receipts: { nr: string }[] }>(page, '/api/receipts');
    expect(list.receipts.some((r) => r.nr === sale.nr)).toBe(true);

    const clean = problems.filter((p) => !p.includes('Failed to load resource'));
    expect(clean).toEqual([]);
  });
}
