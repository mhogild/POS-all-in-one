// AC-P16 touch targets and AC-P17 no page scroll, at 1180 x 820 and 1024 x 768.
import { expect, test, type Page } from '@playwright/test';
import { MENU } from '../src/catalogue/menu';
import { VIEWPORTS, columnFits, noPageScroll, startSession } from './helpers';

const ITEMS_WITH_GROUPS = MENU.items.filter((i) => i.groupIds.length > 0);

interface Box {
  sel: string;
  label: string;
  w: number;
  h: number;
}

async function boxes(page: Page, selector: string): Promise<Box[]> {
  return page.$$eval(selector, (els) =>
    els
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { sel: el.className, label: (el.textContent ?? '').trim().slice(0, 30), w: r.width, h: r.height };
      }),
  );
}

async function assertTargets(page: Page) {
  const small = (await boxes(page, 'button')).filter((b) => b.w < 44 || b.h < 44);
  expect(small, 'buttons under 44 x 44').toEqual([]);
  for (const b of await boxes(page, 'button.tile, .tile-seg')) {
    expect(b.w, `tile ${b.label}`).toBeGreaterThanOrEqual(56);
    expect(b.h, `tile ${b.label}`).toBeGreaterThanOrEqual(56);
  }
  for (const b of await boxes(page, '.chip')) expect(b.h, `chip ${b.label}`).toBeGreaterThanOrEqual(48);
  for (const b of await boxes(page, '.tender')) expect(b.h, `tender ${b.label}`).toBeGreaterThanOrEqual(64);
  for (const b of await boxes(page, '.seg')) expect(b.h, `segment ${b.label}`).toBeGreaterThanOrEqual(44);
  for (const b of await boxes(page, '.btn.xl')) expect(b.h, `primary ${b.label}`).toBeGreaterThanOrEqual(72);
}

async function selectCategory(page: Page, id: string) {
  await page.locator(`[data-log-id="tab:${id}"]`).click();
}

/** Variant A's "Tilføj · 45,00 kr" stays on one line, inside the button, and at least 64 px tall. */
async function addButtonOneLine(page: Page) {
  const r = await page.locator('[data-log-id="sheet:add"]').evaluate((b) => {
    const span = b.firstElementChild as HTMLElement;
    const bb = b.getBoundingClientRect();
    const sb = span.getBoundingClientRect();
    return { lines: span.getClientRects().length, h: bb.height, inside: sb.left >= bb.left && sb.right <= bb.right, text: b.textContent };
  });
  expect(r.lines, `${r.text} wraps`).toBe(1);
  expect(r.inside, `${r.text} overflows`).toBe(true);
  expect(r.h).toBeGreaterThanOrEqual(64);
}

test('A @ 1024x768: Tilføj stays on one line up to a 4-digit total (qty 20)', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS[1]);
  await startSession(page, { v: 'A', b: 0 });
  await selectCategory(page, 'frokost');
  await page.locator('[data-log-id="tile:sw_serrano"]').click();
  for (let i = 1; i < 20; i++) await page.locator('[data-log-id="sheet:qty:inc"]').click();
  await expect(page.locator('[data-log-id="sheet:add"]')).toHaveText('Tilføj · 1.580,00 kr');
  await addButtonOneLine(page);
});

for (const vp of VIEWPORTS) {
  for (const variant of ['A', 'B'] as const) {
    test(`${variant} @ ${vp.width}x${vp.height}: every category, every option panel, finalised state`, async ({ page }) => {
      await page.setViewportSize(vp);
      await startSession(page, { v: variant, b: 0 });

      for (const c of MENU.categories) {
        await selectCategory(page, c.id);
        await noPageScroll(page);
        await assertTargets(page);
      }

      // Open every item that has option groups: A's sheet, B's rail.
      for (const item of ITEMS_WITH_GROUPS) {
        await selectCategory(page, item.categoryId);
        await page.locator(`[data-log-id="tile:${item.id}"]`).click();
        await expect(page.locator('.panel')).toBeVisible();
        await noPageScroll(page);
        await columnFits(page);
        await assertTargets(page);
        if (variant === 'A') {
          await addButtonOneLine(page);
          await page.locator('[data-log-id="sheet:cancel"]').click();
        } else await page.locator('[data-log-id="rail:remove"]').click();
      }

      // A long basket: the line list scrolls internally, the page does not.
      await selectCategory(page, 'kolde');
      for (let i = 0; i < 14; i++) await page.locator('[data-log-id="tile:cola"]').click();
      await noPageScroll(page);
      await page.locator('[data-log-id="tender:mobilepay"]').click();
      await assertTargets(page);
      await page.getByTestId('commit').click();
      await expect(page.getByTestId('final-head')).toBeVisible();
      await noPageScroll(page);
      await assertTargets(page);
      await page.locator('[data-log-id="void:open"]').click();
      await expect(page.getByTestId('voidmock')).toBeVisible();
      await noPageScroll(page);
      await assertTargets(page);
    });
  }

  test(`start screen @ ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp);
    await page.goto('/?p=P01&v=A&b=1');
    await noPageScroll(page);
    await assertTargets(page);
  });
}
