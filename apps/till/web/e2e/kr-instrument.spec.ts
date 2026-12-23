// KR instrument for O1: e2e timing harness (PLAN P2 item 8, D-1435)
// Measures wall-clock time from first product tap to tender confirmation (KR1.1 proxy)
// and receipt accuracy diff (KR1.2) across 13 typical counter orders (10 baseline + 3 kitchen-bound, U-K5).
// Uses the real till server via e2e-main.ts (NODE_ENV=test, synthetic seed "Café Prøve").

import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEED_COMPANY } from '../../../../src/catalogue/seed';
import { apiGet, resetRegister, saleNr, startInProcessTill, watch } from './support';

// Type for order steps
interface TabStep { tab: string; }
interface TileStep { tile: string; }
interface ChipStep { chip: string; }
interface SheetAddStep { sheetAdd: true; }
interface SheetSaveStep { sheetSave: true; }
interface BasketLineStep { basketLine: number; }
interface QtyIncStep { qtyInc: true; }
interface TenderStep { tender: 'cash-exact' | 'cash' | 'card-manual'; }
interface CashGivenStep { cashGiven: string; }

type OrderStep = TabStep | TileStep | ChipStep | SheetAddStep | SheetSaveStep | BasketLineStep | QtyIncStep | TenderStep | CashGivenStep;

/**
 * 10 typical café counter orders based on seed menu (Varme drikke, Kolde drikke, Kage, Frokost).
 * Expected receipt format based on actual till output:
 * - Product lines: "1. <name>" with price on same or next line
 * - Total: "TOTAL inkl. moms (DKK)             <amount>"
 * - Cash tender: "Kontant (CASH)                     <amount>" with + for change
 * - Card tender: "Betalt: Kort" appears in the receipt
 *
 * Note: Modifiers appear as separate items in the receipt with their delta.
 */
const ORDERS = [
  {
    label: 'Espresso cash exact',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Espresso' },
      { tender: 'cash-exact' } as const,
    ],
    expectedProducts: ['Espresso'],
    expectedTotal: '28,00',
    expectedTender: 'Kontant (CASH)',
    shouldHaveChange: false,
  },
  {
    label: 'Cappuccino with Havre milk card manual',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Cappuccino' },
      { chip: 'Havre' },
      { sheetAdd: true } as const,
      { tender: 'card-manual' } as const,
    ],
    expectedProducts: ['Cappuccino', 'Havre'],
    expectedTotal: '43,00',
    expectedTender: 'CARD_MANUAL',
    shouldHaveChange: false,
  },
  {
    label: 'Caffè latte Stor with Ekstra shot cash with change',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Caffè latte' },
      { chip: 'Stor' },
      { chip: 'Ekstra shot' },
      { sheetAdd: true } as const,
      { tender: 'cash' } as const,
      { cashGiven: '100' },
    ],
    expectedProducts: ['Caffè latte, Stor', 'Ekstra shot'],
    expectedTotal: '54,00',
    expectedTender: 'Kontant (CASH)',
    shouldHaveChange: true,
  },
  {
    label: 'Two cookies cash exact',
    steps: [
      { tab: 'Kage' },
      { tile: 'Cookie' },
      { basketLine: 0 },
      { qtyInc: true } as const,
      { sheetSave: true } as const, // Need to save after edit
      { tender: 'cash-exact' } as const,
    ],
    expectedProducts: ['Cookie', 'Cookie'],
    expectedTotal: '44,00',
    expectedTender: 'Kontant (CASH)',
    shouldHaveChange: false,
  },
  {
    label: 'Iskaffe with Soja and Vaniljesirup card manual',
    steps: [
      { tab: 'Kolde drikke' },
      { tile: 'Iskaffe' },
      { chip: 'Soja' },
      { chip: 'Vaniljesirup' },
      { sheetAdd: true } as const,
      { tender: 'card-manual' } as const,
    ],
    expectedProducts: ['Iskaffe', 'Soja', 'Vaniljesirup'],
    expectedTotal: '52,00',
    expectedTender: 'CARD_MANUAL',
    shouldHaveChange: false,
  },
  {
    label: 'Kylling without Løg cash with change',
    steps: [
      { tab: 'Frokost' },
      { tile: 'Kylling' }, // shortLabel for Sandwich med kylling
      { chip: 'Løg' },
      { sheetAdd: true } as const,
      { tender: 'cash' } as const,
      { cashGiven: '100' },
    ],
    expectedProducts: ['Sandwich med kylling', 'Uden Løg'],
    expectedTotal: '85,00',
    expectedTender: 'Kontant (CASH)',
    shouldHaveChange: true,
  },
  {
    label: 'Espresso 2 cash exact',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Espresso' },
      { tender: 'cash-exact' } as const,
    ],
    expectedProducts: ['Espresso'],
    expectedTotal: '28,00',
    expectedTender: 'Kontant (CASH)',
    shouldHaveChange: false,
  },
  {
    label: 'Varm kakao card manual',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Varm kakao' },
      { chip: 'Lille' },
      { sheetAdd: true } as const,
      { tender: 'card-manual' } as const,
    ],
    expectedProducts: ['Varm kakao'],
    expectedTotal: '35,00',
    expectedTender: 'CARD_MANUAL',
    shouldHaveChange: false,
  },
  {
    label: 'Salat cash with change',
    steps: [
      { tab: 'Frokost' },
      { tile: 'Salat' },
      { chip: 'Stor' },
      { sheetAdd: true } as const,
      { tender: 'cash' } as const,
      { cashGiven: '100' },
    ],
    expectedProducts: ['Salat'],
    expectedTotal: '89,00',
    expectedTender: 'Kontant (CASH)',
    shouldHaveChange: true,
  },
  {
    label: 'Flat white cash exact',
    steps: [
      { tab: 'Varme drikke' },
      { tile: 'Flat white' },
      { chip: 'Sødmælk' },
      { sheetAdd: true } as const,
      { tender: 'cash-exact' } as const,
    ],
    expectedProducts: ['Flat white'],
    expectedTotal: '42,00',
    expectedTender: 'Kontant (CASH)',
    shouldHaveChange: false,
  },
  // U-K5 (item 8, SPEC §1 KR trace): 3 kitchen-bound orders (Frokost/Kage prep — in M1 every item routes,
  // D-1336) added to the timed leg. The KDS overlay stays CLOSED during the timed leg, so the ≤ 5 s poll
  // never runs while the first-tap → tender-confirmed time is measured (RESEARCH §4); these orders only
  // extend the order count and the accuracy diff. Medians are reported against the 645/656 ms baseline (D-1438).
  {
    label: 'Kylling without Løg card manual (kitchen)',
    steps: [
      { tab: 'Frokost' },
      { tile: 'Kylling' },
      { chip: 'Løg' },
      { sheetAdd: true } as const,
      { tender: 'card-manual' } as const,
    ],
    expectedProducts: ['Sandwich med kylling', 'Uden Løg'],
    expectedTotal: '85,00',
    expectedTender: 'CARD_MANUAL',
    shouldHaveChange: false,
  },
  {
    label: 'Salat Stor cash exact (kitchen)',
    steps: [
      { tab: 'Frokost' },
      { tile: 'Salat' },
      { chip: 'Stor' },
      { sheetAdd: true } as const,
      { tender: 'cash-exact' } as const,
    ],
    expectedProducts: ['Salat'],
    expectedTotal: '89,00',
    expectedTender: 'Kontant (CASH)',
    shouldHaveChange: false,
  },
  {
    label: 'Two cookies cash with change (kitchen)',
    steps: [
      { tab: 'Kage' },
      { tile: 'Cookie' },
      { basketLine: 0 },
      { qtyInc: true } as const,
      { sheetSave: true } as const,
      { tender: 'cash' } as const,
      { cashGiven: '100' },
    ],
    expectedProducts: ['Cookie', 'Cookie'],
    expectedTotal: '44,00',
    expectedTender: 'Kontant (CASH)',
    shouldHaveChange: true,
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
    // Wait for tiles to be visible
    await page.getByTestId('tile').first().waitFor();
  } else if ('tile' in step) {
    const tile = page.getByTestId('tile').filter({ hasText: step.tile }).first();
    await tile.click();
    // Wait for basket to update (async addLine)
    await page.waitForTimeout(150);
  } else if ('chip' in step) {
    const chip = page.locator('.chip', { hasText: step.chip }).first();
    await chip.click();
  } else if ('sheetAdd' in step && step.sheetAdd) {
    await page.getByTestId('sheet-add').click();
    // Wait for sheet to close - use try/catch since sheet might already be gone
    try { await page.getByTestId('sheet').waitFor({ state: 'detached', timeout: 1000 }); } catch {}
  } else if ('sheetSave' in step && step.sheetSave) {
    await page.getByTestId('sheet-save').click();
    // Wait for sheet to close
    try { await page.getByTestId('sheet').waitFor({ state: 'detached', timeout: 1000 }); } catch {}
  } else if ('basketLine' in step) {
    // Wait for basket lines to exist
    await page.getByTestId('basket-line').nth(step.basketLine).waitFor();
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

test('KR instrument: 13 typical counter orders (10 baseline + 3 kitchen-bound, U-K5) with timing and accuracy check', async ({ page }) => {
  // Increase timeout for this test - 13 orders can take > 90s
  test.setTimeout(150000);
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
      
      // Check all expected products appear
      for (const expectedProduct of ord.expectedProducts) {
        if (!receiptText.includes(expectedProduct)) {
          discrepancies.push(`Missing product: ${expectedProduct}`);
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
      

      
      // Check for wrong tender type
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
      expect(discrepancies, `Order ${i} (${ord.label}): ${discrepancies.join('; ')}`).toEqual([]);
      
      // Assert: generous sanity bound (< 60s for headless)
      expect(elapsedMs).toBeLessThan(60000);
      
      // Move to next order
      await page.getByTestId('next').click();
      await expect(page.getByTestId('basket-line')).toHaveCount(0);
      // Wait for final-head to disappear
      await expect(page.getByTestId('final-head')).toHaveCount(0);
      // Wait for the first tile to be ready
      await page.getByTestId('tile').first().waitFor();
      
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

  // Write JSON report (Node side — page.evaluate cannot import 'fs')
  const resultsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'e2e-results');
  mkdirSync(resultsDir, { recursive: true });
  writeFileSync(join(resultsDir, 'kr-instrument.json'), JSON.stringify(summary, null, 2));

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
  expect(results.length).toBe(ORDERS.length);
});

// ---------------------------------------------------------------------------
// U-H6 (item 12, AC-D.10): the scan-path leg of the KR harness. The same scripted
// orders run twice on the harness's OWN in-process till (port 4323, the scanner.spec.ts
// pattern, so the seeded variants can be given scannable SKUs): once tap-path (tab+tile,
// the existing ORDERS path) and once scan-path (2 wedge-scanned lines per order). The JSON
// report gains tap vs scan median/p90 and their ratio. The KR1.1 participant ratio itself
// stays the human's (S-3, SPEC §6.5).
// ---------------------------------------------------------------------------

const SCAN_PORT = 4323;
const SCAN_ORIGIN = `http://127.0.0.1:${SCAN_PORT}`;
/** EAN-13-shaped synthetic wedge payloads; digits pass normaliseSku's charset (src/catalogue/sku.ts). */
const SCAN_SKUS = ['5901234123457', '5901234123464'];
const SCAN_ORDER_COUNT = 6;

interface ScanProduct {
  sku: string;
  variantId: string;
  productId: string;
  name: string;
  shortLabel: string;
  categoryName: string;
  priceMinor: number;
}

interface LegResult {
  label: string;
  ms: number;
  discrepancies: string[];
}

function medianP90(times: number[]): { medianMs: number; p90Ms: number; meanMs: number } {
  const sorted = [...times].sort((a, b) => a - b);
  return {
    medianMs: sorted[Math.floor(sorted.length / 2)]!,
    p90Ms: sorted[Math.ceil(sorted.length * 0.9) - 1]!,
    meanMs: times.reduce((a, b) => a + b, 0) / times.length,
  };
}

async function scanBurst(page: any, code: string, expectLines: number): Promise<void> {
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('basket-line')).toHaveCount(expectLines);
}

async function runLeg(
  page: any,
  products: [ScanProduct, ScanProduct],
  mode: 'tap' | 'scan',
  expectedTotal: string,
): Promise<LegResult[]> {
  const results: LegResult[] = [];
  for (let i = 0; i < SCAN_ORDER_COUNT; i++) {
    const start = Date.now();
    const discrepancies: string[] = [];
    for (let k = 0; k < 2; k++) {
      const p = products[k]!;
      if (mode === 'tap') {
        const tab = page.locator('.tab', { hasText: p.categoryName });
        if ((await tab.getAttribute('aria-pressed')) !== 'true') {
          await tab.click(); // the active tab is aria-disabled — clicking it would hang
          await page.getByTestId('tile').first().waitFor();
        }
        await page.getByTestId('tile').filter({ hasText: p.shortLabel }).first().click();
        await expect(page.getByTestId('basket-line')).toHaveCount(k + 1);
      } else {
        await scanBurst(page, p.sku, k + 1);
      }
    }
    await page.getByTestId('tender-cash').click();
    await page.getByTestId('cash-exact').click();
    await page.getByTestId('commit').click();
    await expect(page.getByTestId('final-head')).toBeVisible();
    const ms = Date.now() - start;

    const receiptText = (await page.getByTestId('receipt').textContent()) ?? '';
    for (const p of products) {
      if (!receiptText.includes(p.name)) discrepancies.push(`Missing product: ${p.name}`);
    }
    if (!receiptText.includes(expectedTotal)) discrepancies.push(`Total mismatch: expected "${expectedTotal}"`);
    if (!receiptText.includes('Kontant (CASH)')) discrepancies.push('Tender mismatch: expected Kontant (CASH)');
    expect(discrepancies, `scan-leg order ${i}: ${discrepancies.join('; ')}`).toEqual([]);
    expect(ms).toBeLessThan(60000);

    results.push({ label: `${mode} order ${i}`, ms, discrepancies });
    await page.getByTestId('next').click();
    await expect(page.getByTestId('basket-line')).toHaveCount(0);
    await expect(page.getByTestId('final-head')).toHaveCount(0);
    await page.getByTestId('tile').first().waitFor();
  }
  return results;
}

test('KR instrument scan-path (U-H6, AC-D.10): 2 wedge-scanned lines per order vs the tap path, median/p90 + ratio in the JSON report', async ({ page }) => {
  test.setTimeout(240000);
  // Own in-process till so the seeded variants can be given scannable SKUs (scanner.spec.ts pattern).
  process.env['NODE_ENV'] ??= 'test';
  const server = await startInProcessTill(SCAN_PORT);
  try {
    const company = await server.till.db.query<{ id: string }>('SELECT id FROM company WHERE cvr = $1', [SEED_COMPANY.cvr]);
    const picked = await server.till.db.query<{
      variant_id: string; product_id: string; name: string; price_minor: string;
    }>(
      `SELECT v.id AS variant_id, v.product_id, p.name,
              (SELECT vp.amount_incl_minor FROM catalogue_variant_price vp
                WHERE vp.company_id = v.company_id AND vp.variant_id = v.id
                ORDER BY vp.seq DESC LIMIT 1)::text AS price_minor
         FROM catalogue_variant v
         JOIN catalogue_product p ON p.company_id = v.company_id AND p.id = v.product_id
        WHERE v.company_id = $1 AND v.archived_at IS NULL AND p.archived_at IS NULL AND p.available
          AND v.axis_value_1_id IS NULL -- no size axis: a tile tap must add the line directly, not open a sheet
          AND NOT EXISTS (
            SELECT 1 FROM catalogue_product_modifier_group l
            JOIN catalogue_modifier_group g ON g.company_id = l.company_id AND g.id = l.group_id
            WHERE l.company_id = v.company_id AND l.product_id = v.product_id
              AND l.archived_at IS NULL AND g.archived_at IS NULL AND g.min_select > 0)
        ORDER BY p.name
        LIMIT 2`,
      [company[0]!.id],
    );
    expect(picked.length, 'two seeded scannable products exist').toBe(2);
    for (let k = 0; k < 2; k++) {
      await server.till.db.query('UPDATE catalogue_variant SET sku = $2 WHERE id = $1 AND company_id = $3', [
        picked[k]!.variant_id, SCAN_SKUS[k], company[0]!.id,
      ]);
    }

    const problems = watch(page, SCAN_ORIGIN);
    const vp = { width: 1180, height: 820 };
    await page.setViewportSize(vp);
    await page.goto(`${SCAN_ORIGIN}/`);
    await resetRegister(page, 'manager', { openDrawer: true });

    // Resolve category/tab and tile label for the two products from the view the page itself reads.
    interface ViewProduct { productId: string; name: string; shortLabel: string | null; defaultVariantId: string }
    const view = await apiGet<{ categories: { name: string; products: ViewProduct[] }[] }>(page, '/api/view');
    const products: ScanProduct[] = picked.map((row, k) => {
      const cat = view.categories.find((c) => c.products.some((p) => p.productId === row.product_id))!;
      const vp2 = cat.products.find((p) => p.productId === row.product_id)!;
      return {
        sku: SCAN_SKUS[k]!,
        variantId: row.variant_id,
        productId: row.product_id,
        name: row.name,
        shortLabel: vp2.shortLabel ?? vp2.name,
        categoryName: cat.name,
        priceMinor: Number(row.price_minor),
      };
    });
    const expectedTotal = ((products[0]!.priceMinor + products[1]!.priceMinor) / 100)
      .toFixed(2).replace('.', ',');

    // Tap leg, then a clean reset, then the scan leg.
    const tap = await runLeg(page, [products[0]!, products[1]!], 'tap', expectedTotal);
    await resetRegister(page, 'manager', { openDrawer: true });
    const scan = await runLeg(page, [products[0]!, products[1]!], 'scan', expectedTotal);

    const tapStats = medianP90(tap.map((r) => r.ms));
    const scanStats = medianP90(scan.map((r) => r.ms));
    const report = {
      runAt: new Date().toISOString(),
      viewport: vp,
      note: 'AC-D.10 (U-H6): scan-path vs tap-path on the same harness; KR1.1 participant ratio stays the human\'s (S-3)',
      legs: {
        tap: { perOrder: tap, ...tapStats },
        scan: { perOrder: scan, ...scanStats },
      },
      scanToTapMedianRatio: scanStats.medianMs / tapStats.medianMs,
      scanToTapP90Ratio: scanStats.p90Ms / tapStats.p90Ms,
    };
    const resultsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'e2e-results');
    mkdirSync(resultsDir, { recursive: true });
    writeFileSync(join(resultsDir, 'kr-instrument-scan.json'), JSON.stringify(report, null, 2));
    console.log(
      `KR scan-path: tap median=${tapStats.medianMs}ms p90=${tapStats.p90Ms}ms · ` +
      `scan median=${scanStats.medianMs}ms p90=${scanStats.p90Ms}ms · ` +
      `ratio median=${report.scanToTapMedianRatio.toFixed(2)} p90=${report.scanToTapP90Ratio.toFixed(2)}`
    );

    expect(tap.every((r) => r.discrepancies.length === 0)).toBe(true);
    expect(scan.every((r) => r.discrepancies.length === 0)).toBe(true);
    expect(problems).toEqual([]);
  } finally {
    await server.close();
  }
});
