// KR instrument for O1: e2e timing harness (PLAN P2 item 8, D-1435)
// Measures wall-clock time from first product tap to tender confirmation (KR1.1 proxy)
// and receipt accuracy diff (KR1.2) across 10 typical counter orders.
// Uses the real till server via e2e-main.ts (NODE_ENV=test, synthetic seed "Café Prøve").

import { expect, test } from '@playwright/test';
import { resetRegister, saleNr, watch } from './support';

// Type for order steps
interface TabStep { tab: string; }
interface TileStep { tile: string; }
interface ChipStep { chip: string; }
interface SheetAddStep { sheetAdd: true; }
interface BasketLineStep { basketLine: number; }
interface QtyIncStep { qtyInc: true; }
interface TenderStep { tender: 'cash-exact' | 'cash' | 'card-manual'; }
interface CashGivenStep { cashGiven: string; }

type OrderStep = TabStep | TileStep | ChipStep | SheetAddStep | BasketLineStep | QtyIncStep | TenderStep | CashGivenStep;

/**
 * 10 typical café counter orders based on seed menu (Varme drikke, Kolde drikke, Kage, Frokost).
 */
const ORDERS = [
  {
    label: 'Espresso cash exact',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Espresso' },
      { tender: 'cash-exact' } as const,
    ],
    expectedLines: ['Espresso 28,00 kr'],
    expectedTotal: '28,00 kr',
    expectedTender: 'Kontant (CASH) 28,00 kr',
  },
  {
    label: 'Cappuccino with Havre milk card manual',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Cappuccino' },
      { chip: 'Mælk' },
      { chip: 'Havre' },
      { sheetAdd: true } as const,
      { tender: 'card-manual' } as const,
    ],
    expectedLines: ['Cappuccino 38,00 kr', 'Havre +5,00 kr'],
    expectedTotal: '43,00 kr',
    expectedTender: 'Betalt: Kort',
  },
  {
    label: 'Caffè latte Stor with Ekstra shot cash with change',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Caffè latte' },
      { chip: 'Størrelse' },
      { chip: 'Stor' },
      { chip: 'Mælk' },
      { chip: 'Sødmælk' },
      { chip: 'Ekstra' },
      { chip: 'Ekstra shot' },
      { sheetAdd: true } as const,
      { tender: 'cash' } as const,
      { cashGiven: '100' },
    ],
    expectedLines: ['Caffè latte, Stor 48,00 kr', 'Ekstra shot +6,00 kr'],
    expectedTotal: '54,00 kr',
    expectedTender: 'Kontant (CASH) 54,00 kr',
  },
  {
    label: 'Two cookies cash exact',
    steps: [
      { tab: 'Kage' },
      { tile: 'Cookie' },
      { basketLine: 0 },
      { qtyInc: true } as const,
      { tender: 'cash-exact' } as const,
    ],
    expectedLines: ['Cookie 22,00 kr', 'Cookie 22,00 kr'],
    expectedTotal: '44,00 kr',
    expectedTender: 'Kontant (CASH) 44,00 kr',
  },
  {
    label: 'Iskaffe with Soja and Vaniljesirup card manual',
    steps: [
      { tab: 'Kolde drikke' },
      { tile: 'Iskaffe' },
      { chip: 'Mælk' },
      { chip: 'Soja' },
      { chip: 'Ekstra' },
      { chip: 'Vaniljesirup' },
      { sheetAdd: true } as const,
      { tender: 'card-manual' } as const,
    ],
    expectedLines: ['Iskaffe 42,00 kr', 'Soja +5,00 kr', 'Vaniljesirup +5,00 kr'],
    expectedTotal: '52,00 kr',
    expectedTender: 'Betalt: Kort',
  },
  {
    label: 'Sandwich med kylling without Løg cash with change',
    steps: [
      { tab: 'Frokost' },
      { tile: 'Sandwich med kylling' },
      { chip: 'Uden' },
      { chip: 'Løg' },
      { sheetAdd: true } as const,
      { tender: 'cash' } as const,
      { cashGiven: '100' },
    ],
    expectedLines: ['Sandwich med kylling 85,00 kr', 'Uden Løg 0,00 kr'],
    expectedTotal: '85,00 kr',
    expectedTender: 'Kontant (CASH) 85,00 kr',
  },
  {
    label: 'Te + Kanelsnegl combo cash exact',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Te' },
      { tab: 'Kage' },
      { tile: 'Kanelsnegl' },
      { tender: 'cash-exact' } as const,
    ],
    expectedLines: ['Te 28,00 kr', 'Kanelsnegl 32,00 kr'],
    expectedTotal: '60,00 kr',
    expectedTender: 'Kontant (CASH) 60,00 kr',
  },
  {
    label: 'Varm kakao Lille with Sødmælk card manual',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Varm kakao' },
      { chip: 'Størrelse' },
      { chip: 'Lille' },
      { chip: 'Mælk' },
      { chip: 'Sødmælk' },
      { sheetAdd: true } as const,
      { tender: 'card-manual' } as const,
    ],
    expectedLines: ['Varm kakao, Lille 35,00 kr'],
    expectedTotal: '35,00 kr',
    expectedTender: 'Betalt: Kort',
  },
  {
    label: 'Salat Stor cash with change',
    steps: [
      { tab: 'Frokost' },
      { tile: 'Salat' },
      { chip: 'Størrelse' },
      { chip: 'Stor' },
      { sheetAdd: true } as const,
      { tender: 'cash' } as const,
      { cashGiven: '100' },
    ],
    expectedLines: ['Salat, Stor 89,00 kr'],
    expectedTotal: '89,00 kr',
    expectedTender: 'Kontant (CASH) 89,00 kr',
  },
  {
    label: 'Flat white with Sødmælk cash exact',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Flat white' },
      { chip: 'Mælk' },
      { chip: 'Sødmælk' },
      { sheetAdd: true } as const,
      { tender: 'cash-exact' } as const,
    ],
    expectedLines: ['Flat white 42,00 kr'],
    expectedTotal: '42,00 kr',
    expectedTender: 'Kontant (CASH) 42,00 kr',
  },
] as const;

type Order = typeof ORDERS[number];

interface OrderResult {
  index: number;
  label: string;
  ms: number;
  saleNr: number;
  discrepancies: string[];
}

interface Summary {
  runAt: string;
  viewport: { width: number; height: number };
  perOrder: OrderResult[];
  summary: {
    orders: number;
    medianMs: number;
    p90Ms: number;
    meanMs: number;
    discrepancyPct: number;
    wrongTender: number;
    kr12Target: string;
    note: string;
  };
}

// Helper to process a step
async function processStep(page: any, step: OrderStep): Promise<void> {
  if ('tab' in step) {
    await page.locator('.tab', { hasText: step.tab }).click();
  } else if ('tile' in step) {
    await page.getByTestId('tile').filter({ hasText: step.tile }).first().click();
  } else if ('chip' in step) {
    await page.locator('.chip', { hasText: step.chip }).first().click();
  } else if ('sheetAdd' in step && step.sheetAdd) {
    await page.getByTestId('sheet-add').click();
  } else if ('basketLine' in step) {
    await page.getByTestId('basket-line').nth(step.basketLine).click();
  } else if ('qtyInc' in step && step.qtyInc) {
    await page.getByTestId('qty-inc').click();
  } else if ('tender' in step) {
    if (step.tender === 'cash-exact') {
      await page.getByTestId('tender-cash').click();
      await page.getByTestId('cash-exact').click();
    } else if (step.tender === 'cash') {
      await page.getByTestId('tender-cash').click();
    } else if (step.tender === 'card-manual') {
      await page.getByTestId('tender-card').click();
      await page.getByTestId('card-approved').check();
    }
  } else if ('cashGiven' in step) {
    await page.getByTestId('cash-given').fill(step.cashGiven);
  }
}

test('KR instrument: 10 typical counter orders with timing and accuracy check', async ({ page }) => {
  const problems = watch(page);
  const vp = { width: 1180, height: 820 };
  await page.setViewportSize(vp);
  
  // Reset register once at start with open drawer (cash sales need it)
  await page.goto('/');
  await resetRegister(page, 'manager', { openDrawer: true });

  const results: OrderResult[] = [];
  let previousSaleNr = 0;

  for (let i = 0; i < ORDERS.length; i++) {
    const ord = ORDERS[i]!;
    const startTime = Date.now();
    
    let currentSaleNr: number = -1;
    let elapsedMs: number = 0;
    let discrepancies: string[] = [];
    
    try {
      // Execute order steps
      for (const step of ord.steps) {
        await processStep(page, step);
      }
      
      // Finalise the sale
      await page.getByTestId('commit').click();
      
      // Wait for final-head to show sale number
      await expect(page.getByTestId('final-head')).toBeVisible();
      
      const endTime = Date.now();
      elapsedMs = endTime - startTime;
      currentSaleNr = await saleNr(page);
      
      // Verify incrementing sale numbers
      if (i > 0) {
        expect(currentSaleNr).toBeGreaterThan(previousSaleNr);
      }
      previousSaleNr = currentSaleNr;
      
      // Read and validate receipt
      const receiptText = (await page.getByTestId('receipt').textContent()) ?? '';
      
      // Check expected lines are present
      for (const expectedLine of ord.expectedLines) {
        if (!receiptText.includes(expectedLine)) {
          discrepancies.push(`Missing: ${expectedLine}`);
        }
      }
      
      // Check total is correct
      if (!receiptText.includes(ord.expectedTotal)) {
        discrepancies.push(`Total mismatch: expected "${ord.expectedTotal}"`);
      }
      
      // Check tender line is correct
      if (!receiptText.includes(ord.expectedTender)) {
        discrepancies.push(`Tender mismatch: expected "${ord.expectedTender}"`);
      }
      
      // Check for wrong tender type indicators
      const hasCardManual = receiptText.includes('CARD_MANUAL');
      const hasCash = receiptText.includes('Kontant') || receiptText.includes('CASH');
      const isCardOrder = ord.expectedTender.includes('Kort');
      const isCashOrder = ord.expectedTender.includes('Kontant') || ord.expectedTender.includes('CASH');
      
      if (isCardOrder && hasCash && !hasCardManual) {
        discrepancies.push('Wrong tender: expected card, got cash');
      }
      if (isCashOrder && hasCardManual && !hasCash) {
        discrepancies.push('Wrong tender: expected cash, got card');
      }
      
      // Assert: zero discrepancies for KR1.2
      expect(discrepancies, `Order ${i} (${ord.label})`).toEqual([]);
      
      // Assert: generous sanity bound (< 60s for headless)
      expect(elapsedMs).toBeLessThan(60000);
      
      // Move to next order
      await page.getByTestId('next').click();
      await expect(page.getByTestId('basket-line')).toHaveCount(0);
      
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      elapsedMs = Date.now() - startTime;
      currentSaleNr = -1;
      discrepancies = [`Exception: ${errorMsg}`];
      throw error;
    }
    
    results.push({
      index: i,
      label: ord.label,
      ms: elapsedMs,
      saleNr: currentSaleNr,
      discrepancies,
    });
  }

  // Calculate summary statistics
  const elapsedTimes = results.map(r => r.ms);
  const sortedTimes = [...elapsedTimes].sort((a, b) => a - b);
  const medianMs = sortedTimes[Math.floor(sortedTimes.length / 2)]!;
  const p90Index = Math.ceil(sortedTimes.length * 0.9) - 1;
  const p90Ms = sortedTimes[p90Index]!;
  const meanMs = elapsedTimes.reduce((a, b) => a + b, 0) / elapsedTimes.length;
  const totalDiscrepancies = results.filter(r => r.discrepancies.length > 0).length;
  const discrepancyPct = (totalDiscrepancies / results.length) * 100;
  const wrongTenderCount = results.filter(r => 
    r.discrepancies.some(d => d.includes('Wrong tender'))
  ).length;

  const summary: Summary = {
    runAt: new Date().toISOString(),
    viewport: vp,
    perOrder: results,
    summary: {
      orders: results.length,
      medianMs: medianMs,
      p90Ms: p90Ms,
      meanMs: meanMs,
      discrepancyPct,
      wrongTender: wrongTenderCount,
      kr12Target: '<=5% and zero wrong-tender (STRATEGY KR1.2)',
      note: 'KR1.1 ratio unmeasurable without participant baseline (human, S-3)',
    },
  };

  // Write JSON report
  await page.evaluate(async (summary) => {
    const fs = await import('fs');
    const path = await import('path');
    const dir = path.join(process.cwd(), 'apps', 'till', 'web', 'e2e-results');
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(
      path.join(dir, 'kr-instrument.json'),
      JSON.stringify(summary, null, 2)
    );
  }, summary);

  // Console one-line summary
  console.log(
    `KR instrument: ${summary.summary.orders} orders, ` +
    `median=${summary.summary.medianMs}ms, p90=${summary.summary.p90Ms}ms, ` +
    `discrepancy=${summary.summary.discrepancyPct}%, wrongTender=${summary.summary.wrongTender}`
  );

  // Final assertions
  expect(problems).toEqual([]);
  expect(totalDiscrepancies).toBe(0);
  expect(wrongTenderCount).toBe(0);
  expect(results.length).toBe(10);
});
