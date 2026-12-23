// U-H6 (item 12, desktop shell + hardware): the AC-D.11 exit gate in a real browser, both viewports —
// ring an order, finalise with cash, and on the mock device transport verify exactly ONE drawer kick
// (ESC p 0 25 250 = 1B 70 00 19 FA, AC-D.9/J-26) and no kick on reprint; then open Kvitteringer and
// reprint on demand and verify the ESC/POS receipt byte stream (ESC @ … GS V 66 0, AC-D.8/J-24) on the
// SAME mock transport. CI proves the drivers over the mock transport; the one physical hardware smoke
// at first install is owner-assisted (S-3) and is NOT a CI gate (SPEC §3 AC-D.11, PLAN §U-H6).
import { expect, test, type Page } from '@playwright/test';
import { resetRegister, saleNr, watch } from './support';

const KICK = [0x1b, 0x70, 0x00, 0x19, 0xfa]; // ESC p 0 25 250
const INIT = [0x1b, 0x40]; // ESC @
const CUT = [0x1d, 0x56, 0x42, 0x00]; // GS V 66 0

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

type Transport = { getAllBytes(): Uint8Array };

async function transport(page: Page): Promise<Transport> {
  return (await page.evaluate(() => {
    const t = (window as unknown as Record<string, unknown>).__posDeviceMockTransport as Transport | undefined;
    expect(t, 'the e2e device mock transport exists (addInitScript __posDeviceMock)').toBeDefined();
    return t;
  })) as Transport;
}

async function bytes(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const t = (window as unknown as Record<string, unknown>).__posDeviceMockTransport as Transport;
    return Array.from(t.getAllBytes());
  });
}

function countSeq(b: number[], seq: number[]): number {
  let n = 0;
  for (let i = 0; i + seq.length <= b.length; i++) {
    if (seq.every((v, j) => b[i + j] === v)) n++;
  }
  return n;
}

async function waitForKicks(page: Page, n: number): Promise<void> {
  await page.waitForFunction((arg: { k: number[]; n: number }) => {
    const t = (window as unknown as Record<string, unknown>).__posDeviceMockTransport as Transport | undefined;
    if (!t) return false;
    const b = Array.from(t.getAllBytes());
    let c = 0;
    for (let i = 0; i + arg.k.length <= b.length; i++) if (arg.k.every((v, j) => b[i + j] === v)) c++;
    return c >= arg.n;
  }, { k: KICK, n });
}

for (const vp of VIEWPORTS) {
  test(`U-H6 AC-D.11 exit gate: cash finalise kicks the drawer once; Kvitteringer reprint sends the ESC/POS receipt @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.addInitScript(() => {
      (window as unknown as Record<string, unknown>).__posDeviceMock = true;
    });
    await page.goto('/');
    await resetRegister(page, 'manager', { openDrawer: true });

    // Ring one order and finalise it with exact cash.
    await page.locator('.tab', { hasText: 'Kage' }).click();
    await page.getByTestId('tile').filter({ hasText: 'Cookie' }).first().click();
    await page.getByTestId('basket-line').first().waitFor();
    await page.getByTestId('tender-cash').click();
    await page.getByTestId('cash-exact').click();
    await page.getByTestId('commit').click();
    await expect(page.getByTestId('final-head')).toBeVisible();
    const nr = await saleNr(page);

    // AC-D.9 / J-26: exactly one drawer kick for the finalised cash sale (journal-first, never fails the sale).
    await waitForKicks(page, 1);
    expect(countSeq(await bytes(page), KICK)).toBe(1);

    await page.getByTestId('next').click();
    await expect(page.getByTestId('basket-line')).toHaveCount(0);

    // AC-D.8 / J-24: Kvitteringer reprint on demand drives the receipt byte stream on the SAME port.
    await page.getByTestId('receipts-open').click();
    await expect(page.getByTestId('receipts-title')).toBeVisible();
    await page.getByTestId(`receipt-reprint-${nr}`).click();
    await expect(page.getByTestId('receipt-print')).toBeVisible();
    await page.getByTestId('receipt-print').click();

    await page.waitForFunction((cut: number[]) => {
      const t = (window as unknown as Record<string, unknown>).__posDeviceMockTransport as Transport | undefined;
      if (!t) return false;
      const b = Array.from(t.getAllBytes());
      for (let i = 0; i + cut.length <= b.length; i++) if (cut.every((v, j) => b[i + j] === v)) return true;
      return false;
    }, CUT);

    const all = await bytes(page);
    expect(countSeq(all, INIT)).toBeGreaterThanOrEqual(1); // ESC @ initialise
    expect(countSeq(all, CUT)).toBeGreaterThanOrEqual(1); // GS V 66 0 full cut
    // The receipt text itself went over the wire as UTF-8 lines.
    const text = new TextDecoder().decode(new Uint8Array(all));
    expect(text).toContain('Bon-nr.');
    expect(text).toContain(String(nr));
    // Reprinting is not a sale: still exactly one drawer kick in total.
    expect(countSeq(all, KICK)).toBe(1);

    expect(problems).toEqual([]);
  });
}
