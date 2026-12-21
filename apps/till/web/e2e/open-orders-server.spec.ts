// U-T11 (D-388): the item-6 phase e2e on the REAL till server in real Chromium — AC-31, AC-32 [C] (UI half),
// AC-33 and AC-34, driven by touch only, at both SPEC §4.7 viewports (1180 × 820 and 1024 × 768).
// AC-32 [C] S1's three-receipt flow needs part-target legs, which the server refuses until U-T5
// (INVALID_PARTITION, D-635); U-T5's verifier smoke owns that flow. This file drives the by-item screen
// structure on the real server and the three rendered-browser ACs that are unblocked today.
import { expect, test, type Page } from '@playwright/test';
import { apiGet, resetRegister, signInAs, watch, STAFF } from './support';

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

const tile = (page: Page, name: string) => page.getByTestId('tile').filter({ hasText: name }).first();

interface OpenOrderDto {
  orderId: string;
  totalIncl: string;
  remainingIncl: string;
  lines: unknown[];
}

interface OpenOrdersList {
  count: number;
  orders: { orderId: string; label: string; parkedByName: string; takenIncl: string }[];
}

/** Parks the active order by touch from the open-orders screen and returns the label the server minted. */
async function parkByTouch(page: Page): Promise<string> {
  await page.getByTestId('open-orders').click();
  await expect(page.getByTestId('open-orders-title')).toBeVisible();
  const park = page.getByTestId('open-orders-park');
  await expect(park).toBeVisible();
  // D-a10: touch targets ≥ 44 px.
  const box = await park.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await park.click();
  // D-a10: no confirm modal — the screen closes straight away.
  await expect(page.getByTestId('open-orders-title')).not.toBeVisible();
  const list = await apiGet<OpenOrdersList>(page, '/api/orders');
  const parked = list.orders.find((o) => o.parkedByName);
  expect(parked, 'the parked order is listed').toBeDefined();
  return parked!.label;
}

for (const vp of VIEWPORTS) {
  test.describe(`viewport ${vp.width}×${vp.height}`, () => {
    // Resource-load noise from the reset's sign-out reload is not a page defect.
    const clean = (problems: string[]) => problems.filter((p) => !p.includes('Failed to load resource'));

    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(vp);
      await page.goto('/');
      // Reset as the manager so every line left behind is the manager's own and the next spec's reset can clear it.
      await resetRegister(page, 'manager', { sellForeignOrder: true });
    });

    test('AC-31: parked orders list by label with parker, resume works by touch', async ({ page }) => {
      const problems = watch(page);
      await tile(page, 'Espresso').click();
      await tile(page, 'Espresso').click();
      await expect(page.getByTestId('basket-line')).toHaveCount(2);

      const label = await parkByTouch(page);

      // The parked order is listed by its label, with the parker's name and line count.
      await page.getByTestId('open-orders').click();
      const row = page.getByTestId(`open-order-${label}`).first();
      await expect(row).toBeVisible();
      await expect(row.getByTestId('order-label')).toHaveText(/^Ordre \S+$/);
      await expect(row.getByTestId('order-parked-by')).toHaveText(STAFF.manager.name);
      await expect(row.getByTestId('order-lines')).toContainText('2');
      const rowBox = await row.boundingBox();
      expect(rowBox!.height).toBeGreaterThanOrEqual(44);

      // Resume by touch: the row itself is the Genoptag control (D-a10, no modal); the screen closes on resume.
      await row.click();
      await expect(page.getByTestId('open-orders-title')).not.toBeVisible();
      await expect(page.getByTestId('basket-line')).toHaveCount(2);
      // L-7: the resumed order's label shows in the header when the screen reopens.
      await page.getByTestId('open-orders').click();
      await expect(page.getByTestId('open-orders-title')).toHaveText(`Ordre ${label}`);
      await page.getByTestId('open-orders-close').click();
      await expect(page.getByTestId('basket-line')).toHaveCount(2);
      expect(clean(problems)).toEqual([]);
    });

    test('AC-33 S2: even split into 2, card then cash, one receipt with both payments', async ({ page }) => {
      const problems = watch(page);
      await tile(page, 'Espresso').click();
      const order = await apiGet<OpenOrderDto>(page, '/api/order');
      const total = BigInt(order.totalIncl);
      expect(total).toBeGreaterThan(0n);

      await page.getByTestId('split-bill').click();
      await page.getByTestId('split-even-2').click();
      // D-a11: no tender is preselected on any leg — both buttons are plain until tapped.
      await expect(page.getByTestId('share-0-cash')).toBeVisible();
      await expect(page.getByTestId('share-0-card')).toBeVisible();
      await expect(page.getByTestId('share-1-cash')).toBeVisible();
      await expect(page.getByTestId('share-1-card')).toBeVisible();

      await page.getByTestId('share-0-card').click();
      await expect(page.getByTestId('split-success')).toContainText('registreret');
      const list = await apiGet<OpenOrdersList>(page, '/api/orders');
      const active = list.orders.find((o) => o.orderId === order.orderId);
      expect(BigInt(active!.takenIncl)).toBe(total / 2n);

      // The closing leg (the rest, cash) finalises the order as ONE sale; the receipt shows both payments.
      await page.getByTestId('split-remaining-cash').click();
      await expect(page.getByTestId('final-head')).toContainText('Salg nr.');
      const receipt = await page.getByTestId('receipt').textContent();
      expect(receipt).toContain('CARD_MANUAL');
      expect(receipt).toContain('CASH');
      expect(clean(problems)).toEqual([]);
    });

    test('AC-34 (PROJECT §7 criterion 1): A parks, B resumes from another PIN, adds a line, splits and closes — by touch', async ({ page }) => {
      const problems = watch(page);
      await tile(page, 'Espresso').click();
      await tile(page, 'Espresso').click();
      const label = await parkByTouch(page);

      // Operator switch on the same register, then B signs in by PIN.
      await page.getByTestId('switch').click();
      await signInAs(page, 'bo');
      await expect(page.getByTestId('operator')).toHaveText('Bo D.');

      // B resumes A's parked order by touch and adds a line by touch.
      await page.getByTestId('open-orders').click();
      const row = page.getByTestId(`open-order-${label}`).first();
      await expect(row.getByTestId('order-parked-by')).toHaveText(STAFF.manager.name);
      await row.click();
      await expect(page.getByTestId('basket-line')).toHaveCount(2);
      await tile(page, 'Espresso').click();
      await expect(page.getByTestId('basket-line')).toHaveCount(3);

      // B splits evenly and closes: card leg then cash leg, all by touch.
      await page.getByTestId('split-bill').click();
      await page.getByTestId('split-even-2').click();
      await page.getByTestId('share-0-card').click();
      await expect(page.getByTestId('split-success')).toContainText('registreret');
      await page.getByTestId('split-remaining-cash').click();
      await expect(page.getByTestId('final-head')).toContainText('Salg nr.');
      const receipt = await page.getByTestId('receipt').textContent();
      expect(receipt).toContain('CARD_MANUAL');
      expect(receipt).toContain('CASH');
      expect(clean(problems)).toEqual([]);
    });

    test('AC-32 [C] (UI half): split by item lists parts and assigns lines by touch on the real server', async ({ page }) => {
      const problems = watch(page);
      for (let i = 0; i < 5; i++) await tile(page, 'Espresso').click();
      const order = await apiGet<OpenOrderDto>(page, '/api/order');
      expect(order.lines).toHaveLength(5);

      await page.getByTestId('split-bill').click();
      await page.getByTestId('split-by-item').click();
      await expect(page.getByTestId('split-part-tabs')).toBeVisible();
      // Three parts: assign the five lines by touch across them.
      for (let i = 0; i < 5; i++) {
        await page.getByTestId(`split-part-tab-${i % 3}`).click();
        await page.getByTestId(`split-line-${i}`).click();
      }
      await expect(page.getByTestId('split-all-assigned')).toBeVisible();
      // A part with lines shows its payment actions (the leg itself is U-T5's part target).
      await page.getByTestId('split-part-tab-0').click();
      await expect(page.getByTestId('split-part-0-actions')).toBeVisible();
      expect(clean(problems)).toEqual([]);
    });
  });
}
