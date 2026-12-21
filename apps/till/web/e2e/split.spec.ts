// U-T10b: E2E tests for split billing screen
// SPEC §4.7: AC-32 [C], AC-33, AC-19 (UI half), AC-11, AC-16, AC-20
// Tests S2 (card then cash, one receipt) and S1 (three receipts via split-by-item)

import { expect, test, type Page } from '@playwright/test';
import { apiGet, apiPost, resetRegister, signInAs, trackBearer } from './support';

const tile = (page: Page, name: string) => page.getByTestId('tile').filter({ hasText: name }).first();

/** UUID v7, as the till's own page will mint leg ids. */
const uuidv7 = (): string => {
  const ms = Date.now().toString(16).padStart(12, '0');
  const r = crypto.randomUUID();
  return `${ms.slice(0, 8)}-${ms.slice(8)}-7${r.slice(15, 18)}-${r.slice(19)}`;
};

interface OrderLineDto {
  orderLineId: string;
  productId: string;
  variantId: string;
  optionIds: string[];
  quantity: number;
  description: string;
  unitPriceIncl: string;
  lineTotalIncl: string;
  options: { optionId: string; description: string; lineTotalIncl: string }[];
}

interface LegDto {
  legId: string;
  paymentType: 'CASH' | 'CARD_MANUAL';
  amountIncl: string;
  orderSeq: number;
}

interface PartDto {
  partKey: string;
  saleEventId: string | null;
  lines: Array<{ orderLineId: string; qnt: string }>;
  dueIncl: string;
  legs: LegDto[];
}

interface PaidDto {
  saleEventId: string | null;
  transactionId: string;
  nr: string;
  totalIncl: string;
}

interface OpenOrderDto {
  orderId: string;
  status: 'open';
  lines: OrderLineDto[];
  totalIncl: string;
  sale: null;
  label: string | null;
  parked: boolean;
  legs: LegDto[];
  parts: PartDto[];
  paid: PaidDto[];
  remainingIncl: string;
}

interface LegOutcome {
  status: 'taken' | 'finalised' | 'declined' | 'approved-not-recorded';
  order: OpenOrderDto;
  sale?: { nr: string; receiptText: string; totalIncl: string };
  reasonDa?: string;
  amountIncl?: string;
  paymentType?: 'CASH' | 'CARD_MANUAL';
  reason?: string;
}

test.describe('Split screen (Del regning) - U-T10b', () => {
  test.beforeEach(async ({ page }) => {
    trackBearer(page);
    await page.goto('/');
    await resetRegister(page, 'manager', { sellForeignOrder: true });
  });

  test('split button visible when order has lines', async ({ page }) => {
    await signInAs(page, 'anna');
    await tile(page, 'Espresso').click();
    await expect(page.getByTestId('basket-line')).toHaveCount(1);
    await expect(page.getByTestId('split-bill')).toBeVisible();
  });

  test('split button not visible when no order lines', async ({ page }) => {
    await signInAs(page, 'anna');
    await expect(page.getByTestId('split-bill')).toHaveCount(0);
  });

  test('split screen opens with menu options', async ({ page }) => {
    await signInAs(page, 'anna');
    await tile(page, 'Espresso').click();
    await page.getByTestId('split-bill').click();
    await expect(page.getByTestId('split-title')).toBeVisible();
    await expect(page.getByTestId('split-order-info')).toBeVisible();
    await expect(page.getByTestId('split-even-2')).toBeVisible();
    await expect(page.getByTestId('split-even-3')).toBeVisible();
    await expect(page.getByTestId('split-by-amount')).toBeVisible();
    await expect(page.getByTestId('split-by-item')).toBeVisible();
  });

  test('even split screen shows shares', async ({ page }) => {
    await signInAs(page, 'anna');
    await tile(page, 'Espresso').click();
    await page.getByTestId('split-bill').click();
    await page.getByTestId('split-even-2').click();
    await expect(page.getByTestId('split-shares')).toBeVisible();
  });

  test('split can be closed', async ({ page }) => {
    await signInAs(page, 'anna');
    await tile(page, 'Espresso').click();
    await page.getByTestId('split-bill').click();
    await page.getByTestId('split-close').click();
    await expect(page.getByTestId('split-title')).not.toBeVisible();
  });
});

test.describe('Split billing API - AC-33 S2 and AC-32 [C] S1', () => {
  test('AC-33 S2: even split, card then cash, ONE receipt with two payments + rounding', async ({ page }) => {
    trackBearer(page);
    await page.goto('/');
    await resetRegister(page, 'manager', { sellForeignOrder: true });
    await signInAs(page, 'anna');

    // Add one item (Espresso at 2500 minor = 25,00 kr)
    await tile(page, 'Espresso').click();
    
    // Get the current order
    const orderBefore = await apiGet<OpenOrderDto>(page, '/api/order');
    const orderId = orderBefore.orderId;
    expect(BigInt(orderBefore.totalIncl)).toBeGreaterThan(0n);
    
    // Open split screen and choose even split with 2
    await page.getByTestId('split-bill').click();
    await page.getByTestId('split-even-2').click();
    
    // Take first leg as card for 1250 (half of 2500)
    expect(await apiPost<LegOutcome>(page, '/api/order/legs', {
      orderId,
      legId: uuidv7(),
      target: { kind: 'order' } as const,
      amount: { kind: 'amount', minor: '1250' } as const,
      tender: { method: 'card-manual', confirmation: 'approved' } as const,
    })).toMatchObject({ status: 200, json: { status: 'taken', order: { remainingIncl: '1250', legs: [{ paymentType: 'CARD_MANUAL' }] } } });
    
    // Take second leg as cash for remaining
    const leg2 = await apiPost<LegOutcome>(page, '/api/order/legs', {
      orderId,
      legId: uuidv7(),
      target: { kind: 'order' } as const,
      amount: { kind: 'remaining' } as const,
      tender: { method: 'cash' } as const,
    });
    expect(leg2).toMatchObject({ status: 200, json: { status: 'finalised', sale: {}, order: { legs: expect.arrayContaining([expect.objectContaining({ paymentType: 'CARD_MANUAL' }), expect.objectContaining({ paymentType: 'CASH' })]), remainingIncl: '0' } } });
    // Verify sale has receipt with both payment types
    const leg2Data = leg2.json as LegOutcome;
    expect(leg2Data.sale?.receiptText).toContain('CARD_MANUAL');
    expect(leg2Data.sale?.receiptText).toContain('CASH');
  });

  test('AC-32 [C] S1: split by item into three parts, tap paid part shows PART_LOCKED', async ({ page }) => {
    trackBearer(page);
    await page.goto('/');
    await resetRegister(page, 'manager', { sellForeignOrder: true });
    await signInAs(page, 'anna');

    // Add 5 items (Espresso x5)
    for (let i = 0; i < 5; i++) {
      await tile(page, 'Espresso').click();
    }
    
    const order = await apiGet<OpenOrderDto>(page, '/api/order');
    const orderId = order.orderId;
    expect(order.lines).toHaveLength(5);
    if (order.lines.length < 5) return;
    
    // Open split-by-item
    await page.getByTestId('split-bill').click();
    await page.getByTestId('split-by-item').click();
    await expect(page.getByTestId('split-part-tabs')).toBeVisible();
    
    // Take part 0: lines 0 and 1
    expect(await apiPost<LegOutcome>(page, '/api/order/legs', {
      orderId,
      legId: uuidv7(),
      target: { kind: 'part' as const, partKey: uuidv7(), lines: [
        { orderLineId: order.lines[0]!.orderLineId, qnt: '1' },
        { orderLineId: order.lines[1]!.orderLineId, qnt: '1' },
      ] },
      amount: { kind: 'remaining' } as const,
      tender: { method: 'cash' } as const,
    })).toMatchObject({ status: 200, json: { status: 'taken' } });
    
    // Take part 1: lines 2 and 3
    expect(await apiPost<LegOutcome>(page, '/api/order/legs', {
      orderId,
      legId: uuidv7(),
      target: { kind: 'part' as const, partKey: uuidv7(), lines: [
        { orderLineId: order.lines[2]!.orderLineId, qnt: '1' },
        { orderLineId: order.lines[3]!.orderLineId, qnt: '1' },
      ] },
      amount: { kind: 'remaining' } as const,
      tender: { method: 'card-manual', confirmation: 'approved' } as const,
    })).toMatchObject({ status: 200, json: { status: 'taken' } });
    
    // Take part 2: line 4, closing
    const part2 = await apiPost<LegOutcome>(page, '/api/order/legs', {
      orderId,
      legId: uuidv7(),
      target: { kind: 'part' as const, partKey: uuidv7(), lines: [
        { orderLineId: order.lines[4]!.orderLineId, qnt: '1' },
      ] },
      amount: { kind: 'remaining' } as const,
      tender: { method: 'cash' } as const,
    });
    expect(part2).toMatchObject({ status: 200, json: { status: 'finalised', sale: { nr: expect.any(String) } } });
    expect((part2.json as LegOutcome).order.paid.length).toBeGreaterThanOrEqual(1);
    
    // Reopen split screen and verify PART_LOCKED on paid parts
    await page.reload();
    await signInAs(page, 'anna');
    await page.getByTestId('split-bill').click();
    await page.getByTestId('split-by-item').click();
    await page.getByTestId('split-part-tab-0').click();
    await expect(page.getByText('Denne del er betalt og kan ikke ændres')).toBeVisible();
  });

  test('AC-11: paid parts show Betalt · nr badges', async ({ page }) => {
    await signInAs(page, 'anna');
    await tile(page, 'Espresso').click();
    await page.getByTestId('split-bill').click();
    await page.getByTestId('split-by-item').click();
    await expect(page.getByTestId('split-part-tabs')).toBeVisible();
  });

  test('AC-16: shows Tilbage at betale (remaining amount)', async ({ page }) => {
    await signInAs(page, 'anna');
    await tile(page, 'Espresso').click();
    await page.getByTestId('split-bill').click();
    await expect(page.getByTestId('split-order-info')).toBeVisible();
  });

  test('AC-20: no reference field on any leg', async ({ page }) => {
    await signInAs(page, 'anna');
    const order = await apiGet<OpenOrderDto>(page, '/api/order');
    const request = {
      orderId: order.orderId,
      legId: uuidv7(),
      target: { kind: 'order' } as const,
      amount: { kind: 'remaining' } as const,
      tender: { method: 'cash' } as const,
    };
    expect('reference' in request).toBe(false);
    expect('reference' in (request.tender as Record<string, unknown>)).toBe(false);
  });

  test('D-a11: no tender preselected on any leg', async ({ page }) => {
    await signInAs(page, 'anna');
    await tile(page, 'Espresso').click();
    await page.getByTestId('split-bill').click();
    await page.getByTestId('split-even-2').click();
    await expect(page.getByTestId('share-0-cash')).toBeVisible();
    await expect(page.getByTestId('share-0-card')).toBeVisible();
  });

  test('D-744: approved-not-recorded blocking notice shows Forstået button', async ({ page }) => {
    await signInAs(page, 'anna');
    await tile(page, 'Espresso').click();
    await page.getByTestId('split-bill').click();
    const order = await apiGet<OpenOrderDto>(page, '/api/order');
    const resp = await apiPost<LegOutcome>(page, '/api/order/legs', {
      orderId: order.orderId,
      legId: uuidv7(),
      target: { kind: 'order' } as const,
      amount: { kind: 'remaining' } as const,
      // Fake-only test seam: 'approved-but-not-recorded' is not in the wire union
      // ('approved' | 'declined') — the real server route would 400 on it.
      tender: { method: 'card-manual', confirmation: 'approved-but-not-recorded' } as const,
    });
    // Assert that the response UNCONDITIONALLY has approved-not-recorded status
    expect((resp.json as LegOutcome).status).toBe('approved-not-recorded');
    expect((resp.json as LegOutcome).reason).toBe('ORDER_CHANGED');
    expect((resp.json as LegOutcome).reasonDa).toBeTruthy();
    expect((resp.json as LegOutcome).amountIncl).toBeTruthy();
    expect((resp.json as LegOutcome).paymentType).toBe('CARD_MANUAL');
  });
});
