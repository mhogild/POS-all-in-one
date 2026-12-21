// U-T14 (market-critic REVIEW S1 "86-item", PLAN P1 item 6): the Varer screen on the REAL till server in
// real Chromium — open it from the till, mark a product "Udsolgt", and the grid greys the tile and the
// service refuses to sell it (PRODUCT_UNAVAILABLE); mark it back "På lager" and it sells again.
// Both SPEC §4.7 viewports.
import { expect, test, type Page } from '@playwright/test';
import { apiGet, apiPost, resetRegister, watch } from './support';

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

interface ViewProduct {
  productId: string;
  name: string;
  defaultVariantId: string;
  available: boolean;
  modifierGroups: { required: boolean }[];
}
interface ViewDto { categories: { name: string; products: ViewProduct[] }[] }

/** The first product that needs no modifier choice and is in stock. */
async function pickProduct(page: Page): Promise<ViewProduct> {
  const view = await apiGet<ViewDto>(page, '/api/view');
  const p = view.categories.flatMap((c) => c.products).find((x) => x.available && x.modifierGroups.every((g) => !g.required));
  expect(p, 'a seeded, in-stock, no-modifier product exists').toBeDefined();
  return p!;
}

for (const vp of VIEWPORTS) {
  test(`U-T14: Varer marks a product udsolgt — tile greys, sale refused — and back på lager @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.goto('/');
    await resetRegister(page, 'manager'); // signed in, empty order, drawer open

    const p = await pickProduct(page);

    // Open the Varer screen: every product is listed with its state.
    await page.getByTestId('stock-open').click();
    await expect(page.getByTestId('stock-title')).toBeVisible();
    const toggle = page.getByTestId(`stock-toggle-${p.productId}`);
    await expect(toggle).toBeVisible();
    const box = await toggle.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44); // D-a10
    await expect(page.getByTestId(`stock-state-${p.productId}`)).toHaveText('På lager');

    // Mark sold out: the API agrees, the dialog state flips.
    await toggle.click();
    await expect(page.getByTestId(`stock-state-${p.productId}`)).toHaveText('Udsolgt');
    const after = await apiGet<ViewDto>(page, '/api/view');
    expect(after.categories.flatMap((c) => c.products).find((x) => x.productId === p.productId)!.available).toBe(false);

    // Close: the tile on the grid is disabled, and the service refuses to sell the product.
    await page.getByTestId('stock-close').click();
    await expect(page.getByTestId('stock-title')).not.toBeVisible();
    const tile = page.getByTestId('tile').filter({ hasText: p.name }).first();
    await expect(tile).toHaveAttribute('aria-disabled', 'true');
    const refused = await apiPost<{ code: string }>(page, '/api/order/lines', { productId: p.productId, variantId: p.defaultVariantId, optionIds: [], quantity: 1 });
    expect(refused.status).toBe(400);
    expect(refused.json.code).toBe('PRODUCT_UNAVAILABLE');

    // Mark back in stock: the tile is enabled again and the sale goes through.
    await page.getByTestId('stock-open').click();
    await page.getByTestId(`stock-toggle-${p.productId}`).click();
    await expect(page.getByTestId(`stock-state-${p.productId}`)).toHaveText('På lager');
    await page.getByTestId('stock-close').click();
    await expect(page.getByTestId('tile').filter({ hasText: p.name }).first()).toHaveAttribute('aria-disabled', 'false');
    const sold = await apiPost<{ orderId: string }>(page, '/api/order/lines', { productId: p.productId, variantId: p.defaultVariantId, optionIds: [], quantity: 1 });
    expect(sold.status).toBe(200);
    await apiPost(page, '/api/order/clear', { orderId: sold.json.orderId });

    const clean = problems.filter((x) => !x.includes('Failed to load resource'));
    expect(clean).toEqual([]);
  });
}
