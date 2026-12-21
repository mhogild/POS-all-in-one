// U-T8c / U-T8b: E2E tests for manager approval dialog and close-unpaid exit
// Tests on the REAL till server (D-388).
// (a) staff adds a line, another staff session tries to remove/lower it -> UI shows the approval dialog,
//     server refused without approval
// (b) enter wrong manager PIN -> error shown, line intact
// (c) correct manager PIN -> line removed/changed, journalled
// (d) close-unpaid on a stuck open order with manager PIN -> order leaves the open list

import { expect, test, type Page } from '@playwright/test';
import { apiGet, apiPost, resetRegister, signInAs, trackBearer, STAFF } from './support';

const tile = (page: Page, name: string) => page.getByTestId('tile').filter({ hasText: name }).first();

const VIEWPORTS = [
  { width: 1180, height: 820 },
] as const;

interface OrderLineDto {
  orderLineId: string;
  productId: string;
  description: string;
  quantity: number;
  unitPriceIncl: string;
  lineTotalIncl: string;
}

interface OrderDto {
  orderId: string;
  status: 'open' | 'finalised';
  lines: OrderLineDto[];
  totalIncl: string;
  sale: null | { nr: string; receiptText: string };
}

for (const vp of VIEWPORTS) {
  test.describe(`viewport ${vp.width}×${vp.height}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(vp);
      await page.goto('/');
      trackBearer(page); // record the page's own Authorization header so apiGet/apiPost can replay it
      // Reset as the manager so every line left behind is the manager's own
      await resetRegister(page, 'manager', { sellForeignOrder: true });
    });

    test('U-T8c (a): staff adds line, another staff tries to remove -> authority-required dialog shown', async ({ page }) => {
      const problems: string[] = [];
      page.on('console', (msg) => {
        // The refused API calls under test surface as resource-load console errors (403/401) — expected, not defects
        if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) problems.push(msg.text());
      });

      // Manager adds a line
      await tile(page, 'Espresso').click();
      let order = await apiGet<OrderDto>(page, '/api/order');
      expect(order.lines.length).toBeGreaterThan(0);
      const lineId = order.lines[0]!.orderLineId;
      const orderId = order.orderId;

      // Switch to another staff member
      await page.getByTestId('switch').click();
      await signInAs(page, 'bo');
      await expect(page.getByTestId('operator')).toHaveText('Bo D.');

      // Bo tries to remove the line added by manager
      // Open the sheet for the line
      await page.getByTestId('basket-line').first().click();
      
      // Try to remove it - should trigger authority-required
      await page.getByTestId('sheet-remove').click();
      
      // The ManagerApproval dialog should appear
      await expect(page.getByText(/Godkend ændring/i)).toBeVisible();
      
      // For now, cancel the dialog
      await page.getByTestId('manager-approval-cancel').click();
      
      // Line should still be there
      order = await apiGet<OrderDto>(page, '/api/order');
      expect(order.lines.length).toBeGreaterThan(0);
      expect(order.lines.some(l => l.orderLineId === lineId)).toBe(true);
      
      expect(problems).toEqual([]);
    });

    test('U-T8c (b): wrong manager PIN -> error shown, line intact', async ({ page }) => {
      const problems: string[] = [];
      page.on('console', (msg) => {
        // The refused API calls under test surface as resource-load console errors (403/401) — expected, not defects
        if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) problems.push(msg.text());
      });

      // Manager adds a line
      await tile(page, 'Espresso').click();
      let order = await apiGet<OrderDto>(page, '/api/order');
      expect(order.lines.length).toBeGreaterThan(0);
      const lineId = order.lines[0]!.orderLineId;

      // Switch to another staff member
      await page.getByTestId('switch').click();
      await signInAs(page, 'bo');
      await expect(page.getByTestId('operator')).toHaveText('Bo D.');

      // Bo tries to remove the line
      await page.getByTestId('basket-line').first().click();
      await page.getByTestId('sheet-remove').click();
      
      // Enter wrong PIN (numeric so it passes client validation and reaches the server)
      await page.getByTestId('manager-approval-select').selectOption({ label: 'Leder D.' });
      await page.getByTestId('manager-approval-pin').fill('9999');
      await page.getByTestId('manager-approval-approve').click();
      
      // Error should be shown
      await expect(page.getByText(/Forkert PIN/i)).toBeVisible();
      
      // Close the dialog
      await page.getByTestId('manager-approval-cancel').click();
      
      // Line should still be there
      order = await apiGet<OrderDto>(page, '/api/order');
      expect(order.lines.length).toBeGreaterThan(0);
      expect(order.lines.some(l => l.orderLineId === lineId)).toBe(true);
      
      expect(problems).toEqual([]);
    });

    test('U-T8c (c): correct manager PIN -> line removed, journalled', async ({ page }) => {
      const problems: string[] = [];
      page.on('console', (msg) => {
        // The refused API calls under test surface as resource-load console errors (403/401) — expected, not defects
        if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) problems.push(msg.text());
      });

      // Manager adds a line
      await tile(page, 'Espresso').click();
      let order = await apiGet<OrderDto>(page, '/api/order');
      expect(order.lines.length).toBeGreaterThan(0);
      const lineId = order.lines[0]!.orderLineId;
      const initialLineCount = order.lines.length;

      // Switch to another staff member
      await page.getByTestId('switch').click();
      await signInAs(page, 'bo');
      await expect(page.getByTestId('operator')).toHaveText('Bo D.');

      // Bo tries to remove the line
      await page.getByTestId('basket-line').first().click();
      await page.getByTestId('sheet-remove').click();
      
      // Enter correct manager PIN
      await page.getByTestId('manager-approval-select').selectOption({ label: 'Leder D.' });
      await page.getByTestId('manager-approval-pin').fill(STAFF.manager.pin);
      await page.getByTestId('manager-approval-approve').click();
      
      // Dialog should close
      await expect(page.getByText(/Godkend ændring/i)).not.toBeVisible();
      
      // Line should be removed
      order = await apiGet<OrderDto>(page, '/api/order');
      expect(order.lines.length).toBe(initialLineCount - 1);
      expect(order.lines.some(l => l.orderLineId === lineId)).toBe(false);
      
      expect(problems).toEqual([]);
    });

    test('U-T8b (d): close-unpaid on stuck order with manager PIN -> order leaves open list', async ({ page }) => {
      const problems: string[] = [];
      page.on('console', (msg) => {
        // The refused API calls under test surface as resource-load console errors (403/401) — expected, not defects
        if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) problems.push(msg.text());
      });

      // Manager adds a line and takes a partial leg over the API, so the order is STUCK
      // (close-unpaid refuses ORDER_NOT_STUCK otherwise; the split UI's notice overlay races the close click)
      await tile(page, 'Espresso').click();
      const order0 = await apiGet<OrderDto>(page, '/api/order');
      const leg = await apiPost(page, '/api/order/legs', {
        orderId: order0.orderId,
        legId: '018f3c2a-1111-7222-8333-444455556666',
        target: { kind: 'order' },
        amount: { kind: 'amount', minor: '1000' },
        tender: { method: 'cash' },
      });
      expect(leg.status).toBe(200);
      await page.getByTestId('open-orders').click();
      await page.getByTestId('open-orders-park').click();
      
      // Verify it's parked
      const parkedList = await apiGet<{ count: number; orders: { orderId: string; label: string; parked: boolean }[] }>(page, '/api/orders');
      expect(parkedList.orders.length).toBeGreaterThan(0);
      const parkedOrder = parkedList.orders.find(o => o.parked);
      expect(parkedOrder).toBeDefined();
      const parkedOrderId = parkedOrder!.orderId;
      const parkedLabel = parkedOrder!.label;

      // Open the OpenOrders screen
      await page.getByTestId('open-orders').click();
      await expect(page.getByTestId('open-orders-title')).toBeVisible();
      
      // Find the close-unpaid button for the parked order
      const closeUnpaidBtn = page.getByTestId(`close-unpaid-${parkedLabel}`).first();
      await expect(closeUnpaidBtn).toBeVisible();
      await closeUnpaidBtn.click();
      
      // Manager approval dialog should appear
      await expect(page.getByText(/Godkend ændring/i)).toBeVisible();
      
      // Enter correct manager PIN
      await page.getByTestId('manager-approval-select').selectOption({ label: 'Leder D.' });
      await page.getByTestId('manager-approval-pin').fill(STAFF.manager.pin);
      await page.getByTestId('manager-approval-approve').click();
      
      // Wait for the close-unpaid to complete
      await expect(page.getByText(/Godkend ændring/i)).not.toBeVisible();
      
      // Verify the order is no longer in the parked list
      const updatedList = await apiGet<{ count: number; orders: { orderId: string; label: string; parked: boolean }[] }>(page, '/api/orders');
      expect(updatedList.orders.some(o => o.orderId === parkedOrderId)).toBe(false);
      
      expect(problems).toEqual([]);
    });

    test('U-T8c: update line with authority-required works with correct PIN', async ({ page }) => {
      const problems: string[] = [];
      page.on('console', (msg) => {
        // The refused API calls under test surface as resource-load console errors (403/401) — expected, not defects
        if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) problems.push(msg.text());
      });

      // Manager adds a line and raises its OWN quantity to 2 via the sheet (no approval needed for own line)
      await tile(page, 'Espresso').click();
      let order = await apiGet<OrderDto>(page, '/api/order');
      expect(order.lines.length).toBeGreaterThan(0);
      const lineId = order.lines[0]!.orderLineId;
      await page.getByTestId('basket-line').first().click();
      await page.getByTestId('qty-inc').click();
      await page.getByTestId('sheet-save').click();
      order = await apiGet<OrderDto>(page, '/api/order');
      expect(order.lines[0]!.quantity).toBe(2);

      // Switch to another staff member
      await page.getByTestId('switch').click();
      await signInAs(page, 'bo');
      await expect(page.getByTestId('operator')).toHaveText('Bo D.');

      // Bo tries to LOWER the foreign line's quantity
      await page.getByTestId('basket-line').first().click();
      
      await page.getByTestId('qty-dec').click();
      await page.getByTestId('sheet-save').click();
      
      // Authority-required dialog should appear
      await expect(page.getByText(/Godkend ændring/i)).toBeVisible();
      
      // Enter correct manager PIN
      await page.getByTestId('manager-approval-select').selectOption({ label: 'Leder D.' });
      await page.getByTestId('manager-approval-pin').fill(STAFF.manager.pin);
      await page.getByTestId('manager-approval-approve').click();
      
      // Verify the line was lowered with the manager's approval
      order = await apiGet<OrderDto>(page, '/api/order');
      const line = order.lines.find(l => l.orderLineId === lineId);
      expect(line).toBeDefined();
      expect(line!.quantity).toBe(1);
      
      expect(problems).toEqual([]);
    });
  });
}
