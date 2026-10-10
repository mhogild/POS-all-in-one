// AC-12 (order-entry half), B against the in-browser fake, at 1180 × 820 and 1024 × 768:
// no tile label breaks mid-word, a tap blocked by the open sheet gives visible feedback, targets
// >= 44 px, no page scroll, axe 0 violations. Checks adapted from apps/checkout-proto/e2e (D-408).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { BASE_URL } from '../playwright.config';

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

async function open(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('request', (r) => !r.url().startsWith(BASE_URL) && !r.url().startsWith('data:') && problems.push(`request: ${r.url()}`));
  await page.goto('/');
  await expect(page.getByTestId('tile').first()).toBeVisible();
  return problems;
}

async function axe(page: Page, state: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
  expect(bad, `axe @ ${state}`).toEqual([]);
  const best = await new AxeBuilder({ page }).withRules(['landmark-one-main', 'page-has-heading-one', 'aria-prohibited-attr', 'landmark-unique']).analyze();
  expect(best.violations.map((v) => v.id), `axe best practice @ ${state}`).toEqual([]);
}

async function noPageScroll(page: Page) {
  const m = await page.evaluate(() => ({ sh: document.documentElement.scrollHeight, sw: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(m.sh, 'page scrollHeight').toBeLessThanOrEqual(m.ih);
  expect(m.sw, 'page scrollWidth').toBeLessThanOrEqual(m.iw);
}

async function columnFits(page: Page) {
  const r = await page.evaluate(() => {
    const el = document.querySelector('.panel-body');
    return el ? { sh: el.scrollHeight, ch: el.clientHeight } : null;
  });
  if (r) expect(r.sh, 'option column overflows').toBeLessThanOrEqual(r.ch + 1);
}

async function assertTargets(page: Page) {
  const small = await page.$$eval('button', (els) =>
    els
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) => ({ t: (el.textContent ?? '').trim().slice(0, 24), r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width < 44 || r.height < 44)
      .map(({ t, r }) => `${t}: ${r.width.toFixed(0)} x ${r.height.toFixed(0)}`),
  );
  expect(small, 'buttons under 44 x 44').toEqual([]);
}

/** FINDINGS must-fix 1: at most 2 lines, no overflow, and no word split except at a (soft) hyphen. */
async function tileLabelsClean(page: Page) {
  const problems = await page.$$eval('.tile-label', (els) =>
    (els as HTMLElement[]).flatMap((el) => {
      const out: string[] = [];
      const text = el.textContent ?? '';
      const lines = Math.round(el.scrollHeight / parseFloat(getComputedStyle(el).lineHeight));
      if (lines > 2) out.push(`${text}: ${lines} lines`);
      if (el.scrollWidth > el.clientWidth + 1) out.push(`${text}: overflows`);
      const node = el.firstChild;
      if (node && node.nodeType === 3) {
        const range = document.createRange();
        let prevTop: number | null = null;
        for (let i = 0; i < text.length; i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rects = range.getClientRects();
          const r = rects[rects.length - 1];
          if (!r || r.width === 0) continue;
          if (prevTop !== null && r.top > prevTop + 2) {
            const prev = text.slice(0, i).slice(-1);
            if (![' ', '-', '\u00ad'].includes(prev) && text[i] !== ' ') out.push(`${text.replace(/\u00ad/g, '')}: split before "${text.slice(i)}"`);
          }
          prevTop = r.top;
        }
      }
      return out;
    }),
  );
  expect(problems).toEqual([]);
}

async function addButtonOneLine(page: Page) {
  const r = await page.getByTestId('sheet-add').evaluate((b) => {
    const span = b.firstElementChild as HTMLElement;
    const bb = b.getBoundingClientRect();
    const sb = span.getBoundingClientRect();
    return { lines: span.getClientRects().length, inside: sb.left >= bb.left && sb.right <= bb.right, text: b.textContent };
  });
  expect(r.lines, `${r.text} wraps`).toBe(1);
  expect(r.inside, `${r.text} overflows`).toBe(true);
}

const tab = (page: Page, name: string) => page.locator('.tab', { hasText: name }).click();
const tile = (page: Page, name: string) => page.getByTestId('tile').filter({ hasText: name }).first();
const chip = (page: Page, name: string) => page.locator('.chip', { hasText: name }).first();

for (const vp of VIEWPORTS) {
  test(`every category and every sheet @ ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp);
    const problems = await open(page);
    await axe(page, 'empty');
    const tabs = await page.locator('.tab').allTextContents();
    for (const name of tabs) {
      await tab(page, name);
      await noPageScroll(page);
      await assertTargets(page);
      await tileLabelsClean(page);
      await page.screenshot({ path: `e2e-screens/grid-${vp.width}-${name.replace(/\W+/g, '_')}.png` });
      const count = await page.getByTestId('tile').count();
      for (let i = 0; i < count; i++) {
        await page.getByTestId('tile').nth(i).click();
        if (!(await page.getByTestId('sheet').isVisible())) continue; // no choices: added directly
        await noPageScroll(page);
        await columnFits(page);
        await assertTargets(page);
        await addButtonOneLine(page);
        await page.getByTestId('sheet-add').click();
        await expect(page.getByTestId('sheet')).toHaveCount(0);
        await page.getByTestId('basket-line').last().click();
        await expect(page.getByTestId('sheet-remove')).toBeVisible();
        await noPageScroll(page);
        await columnFits(page);
        await assertTargets(page);
        await page.getByTestId('sheet-remove').click();
      }
    }
    await noPageScroll(page); // a long basket scrolls inside, the page does not
    await axe(page, 'long basket');
    expect(problems).toEqual([]);
  });

  test(`a blocked tap gives visible feedback; O2 rings correctly @ ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp);
    const problems = await open(page);
    await tile(page, 'Caffè latte').click();
    await chip(page, 'Stor').click();
    await chip(page, 'Havre').click();
    await expect(page.getByTestId('sheet-add')).toHaveText('Tilføj · 53,00 kr');
    await axe(page, 'sheet open');

    await tile(page, 'Espresso').click({ force: true }); // blocked by the open sheet
    await expect(page.locator('.toast')).toHaveText('Tryk Tilføj eller Annullér først.');
    await expect(page.locator('.foot-row.nudge')).toHaveCount(1);
    const clear = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const t = box('.toast');
      const hit = (o: DOMRect) => !(t.right <= o.left || t.left >= o.right || t.bottom <= o.top || t.top >= o.bottom);
      return { column: hit(box('.column')), basket: hit(box('.basket')) };
    });
    expect(clear, 'toast clear of the sheet and basket').toEqual({ column: false, basket: false });
    await page.screenshot({ path: `e2e-screens/blocked-${vp.width}.png` });
    await expect(page.getByTestId('basket-line')).toHaveCount(0);

    await page.getByTestId('sheet-add').click();
    await expect(page.getByTestId('basket-line')).toHaveText(/Caffè latte, Stor.*Havre.*53,00 kr/);
    await expect(page.getByTestId('total')).toHaveText('53,00 kr');
    await page.getByTestId('basket-line').click();
    await page.getByTestId('qty-inc').click();
    await page.getByTestId('sheet-save').click();
    await expect(page.getByTestId('total')).toHaveText('106,00 kr');
    await axe(page, 'basket');
    await page.screenshot({ path: `e2e-screens/basket-${vp.width}.png` });
    expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')).toContain("script-src 'self'");
    expect(problems).toEqual([]);
  });
}
