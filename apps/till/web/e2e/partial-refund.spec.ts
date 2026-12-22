// U-T16 (market-critic PLAN P1 item 6 residual, D-1449 follow-up): a PARTIAL refund of a recorded sale from the
// till web's Kvitteringer screen on the REAL till server in real Chromium — "Delvis refundering" per row opens a
// line picker fed by the new read-only GET /api/receipts/:transactionId/lines, the selected lines' Σ is shown,
// continue with none selected is refused client-side, and the manager-approval dialog (right PIN) records the
// correction through the ONE approved route POST /api/corrections with kind 'partial_refund' (U-A4b, D-1128).
// Both viewports.
import { expect, test, type Page } from '@playwright/test';
import { apiGet, apiPost, resetRegister, watch, STAFF } from './support';

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

interface Sale { nr: string; transactionId: string; totalIncl: string }

/** Sells a TWO-line order for cash over the API (the drawer is open after resetRegister) and moves on. */
async function sellTwoLines(page: Page): Promise<Sale> {
  const view = await apiGet<{ categories: { products: { productId: string; defaultVariantId: string; available: boolean; modifierGroups: { required: boolean }[] }[] }[] }>(page, '/api/view');
  const p = view.categories.flatMap((c) => c.products).find((x) => x.available && x.modifierGroups.every((g) => !g.required))!;
  for (let i = 0; i < 2; i++) {
    expect((await apiPost(page, '/api/order/lines', { productId: p.productId, variantId: p.defaultVariantId, optionIds: [], quantity: 1 })).status).toBe(200);
  }
  const { orderId } = await apiGet<{ orderId: string }>(page, '/api/order');
  const fin = await apiPost<{ status: string; order: { sale: Sale } }>(page, '/api/order/finalise', { orderId, tender: { method: 'cash' } });
  expect(fin.status).toBe(200);
  expect(fin.json.status).toBe('finalised');
  expect((await apiPost(page, '/api/order/next', {})).status).toBe(200);
  return fin.json.order.sale;
}

for (const vp of VIEWPORTS) {
  test(`U-T16: partial refund of one line with manager PIN — the picker's lineIds drive kind 'partial_refund' @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.goto('/');
    await resetRegister(page, 'manager'); // drawer open, empty order, signed in

    const sale = await sellTwoLines(page);

    // The new read route serves the picker's data: two lines, Σ = the sale's total.
    const linesDto = await apiGet<{ transactionId: string; lines: { lineId: string; nr: string; lineAmntInMinor: string; qnt: string | null }[] }>(page, `/api/receipts/${sale.transactionId}/lines`);
    expect(linesDto.lines.length).toBe(2);
    expect(linesDto.lines.map((l) => l.nr)).toEqual(['1', '2']);
    const firstTotal = BigInt(linesDto.lines[0]!.lineAmntInMinor);
    expect(linesDto.lines.reduce((a, l) => a + BigInt(l.lineAmntInMinor), 0n)).toBe(BigInt(sale.totalIncl));

    await page.getByTestId('receipts-open').click();
    await expect(page.getByTestId('receipts-title')).toBeVisible();

    // "Delvis refundering" on the sale's row → the line picker.
    await page.getByTestId(`receipt-partial-${sale.nr}`).click();
    await expect(page.getByTestId('partial-lines')).toBeVisible();
    await expect(page.getByTestId(`partial-line-${linesDto.lines[0]!.lineId}`)).toBeVisible();
    await expect(page.getByTestId('correction-target')).toContainText(`Bon nr. ${sale.nr}`);

    // Continue with NO line selected is refused client-side: the error shows, no approval dialog.
    await page.getByTestId('correction-continue').click();
    await expect(page.getByTestId('partial-lines-error')).toBeVisible();
    await expect(page.getByTestId('manager-approval-dialog')).not.toBeVisible();

    // Select line 1 only: the Σ shown is that line's amount, formatted like the row totals ("1.234,56 kr").
    await page.getByTestId(`partial-line-${linesDto.lines[0]!.lineId}`).check();
    const expected = `${(firstTotal / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${(firstTotal % 100n).toString().padStart(2, '0')} kr`;
    await expect(page.getByTestId('partial-total')).toHaveText(expected);

    // Method cash, then the manager-approval dialog; right PIN records the partial refund.
    await page.getByTestId('correction-method-cash').click();
    await page.getByTestId('correction-continue').click();
    await expect(page.getByTestId('manager-approval-dialog')).toBeVisible();
    await page.getByTestId('manager-approval-select').selectOption({ label: STAFF.manager.name });
    await page.getByTestId('manager-approval-pin').fill(STAFF.manager.pin);
    await page.getByTestId('manager-approval-approve').click();
    await expect(page.getByTestId('correction-done')).toContainText(`Bon nr. ${sale.nr}`);
    const onScreen = await page.getByTestId('receipt').textContent();
    expect(onScreen).toContain('DELVIS RETURNERING');
    await expect(page.getByTestId('manager-approval-dialog')).not.toBeVisible();

    // The original sale is still listed (the journal keeps it; the correction is its own transaction).
    await expect(page.getByTestId(`receipt-nr-${sale.nr}`)).toBeVisible();

    const clean = problems.filter((p) => !p.includes('Failed to load resource'));
    expect(clean).toEqual([]);
  });

  test(`U-T16: selecting BOTH lines refunds the whole bon through the partial path (Σ = total) @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.goto('/');
    await resetRegister(page, 'manager');

    const sale = await sellTwoLines(page);
    const linesDto = await apiGet<{ lines: { lineId: string }[] }>(page, `/api/receipts/${sale.transactionId}/lines`);

    await page.getByTestId('receipts-open').click();
    await page.getByTestId(`receipt-partial-${sale.nr}`).click();
    await expect(page.getByTestId('partial-lines')).toBeVisible();
    for (const l of linesDto.lines) await page.getByTestId(`partial-line-${l.lineId}`).check();
    // Both lines selected: the Σ equals the bon's total (same kr. formatting as the row).
    const total = BigInt(sale.totalIncl);
    const expectedTotal = `${(total / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${(total % 100n).toString().padStart(2, '0')} kr`;
    await expect(page.getByTestId('partial-total')).toHaveText(expectedTotal);

    await page.getByTestId('correction-method-card').click();
    await page.getByTestId('correction-continue').click();
    await page.getByTestId('manager-approval-select').selectOption({ label: STAFF.manager.name });
    await page.getByTestId('manager-approval-pin').fill(STAFF.manager.pin);
    await page.getByTestId('manager-approval-approve').click();
    await expect(page.getByTestId('correction-done')).toContainText(`Bon nr. ${sale.nr}`);
    const onScreen = await page.getByTestId('receipt').textContent();
    expect(onScreen).toContain('DELVIS RETURNERING');

    const clean = problems.filter((p) => !p.includes('Failed to load resource'));
    expect(clean).toEqual([]);
  });
}
