import { test } from '@playwright/test';
import { VIEWPORTS, chip, startSession, tile } from './helpers';

// Not an assertion suite: renders the key states to e2e-screens/ for a human/verifier look.
for (const vp of VIEWPORTS) {
  for (const v of ['A', 'B'] as const) {
    test(`screens ${v} ${vp.width}x${vp.height}`, async ({ page }) => {
      await page.setViewportSize(vp);
      await startSession(page, { v, b: 1 });
      const shot = (name: string) => page.screenshot({ path: `e2e-screens/${vp.width}-${v}-${name}.png` });
      await shot('1-empty');
      if (v === 'A') {
        await tile(page, 'Cappuccino');
        await shot('2-sheet');
        await chip(page, 'Stor');
        await chip(page, 'Havre');
        await page.getByRole('button', { name: /Tilføj/ }).click();
      } else {
        await page.locator('[data-log-id="tile:cappuccino:seg:stor"]').click();
        await chip(page, 'Havre');
        await shot('2-rail');
      }
      await page.locator('[data-log-id="tender:card"]').click();
      await shot('3-ready');
      await page.getByTestId('commit').click();
      await shot('4-final');
      await page.locator('[data-log-id="void:open"]').click();
      await shot('5-void');
    });
  }
}
