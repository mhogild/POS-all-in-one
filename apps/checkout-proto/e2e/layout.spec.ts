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
  for (const b of await boxes(page, '.seg')) expect(b.h, `segment ${b.label}`).toBeGreaterThanOrEqual(56); // §4.3
  for (const b of await boxes(page, '.btn.xl')) expect(b.h, `primary ${b.label}`).toBeGreaterThanOrEqual(72);
}

/**
 * Heuristic pass r1: every tile label fits its box in at most 2 lines, and no word is split across
 * lines except at a hyphen (soft or hard) or a space. Best effort: walks the characters of each
 * label's text with a Range and looks at where the line top changes.
 */
async function tileLabelsClean(page: Page) {
  const problems = await page.$$eval('.tile-label', (els) =>
    (els as HTMLElement[]).flatMap((el) => {
      const out: string[] = [];
      const cs = getComputedStyle(el);
      const lines = Math.round(el.scrollHeight / parseFloat(cs.lineHeight));
      const text = el.textContent ?? '';
      if (lines > 2) out.push(`${text}: ${lines} lines`);
      if (el.scrollWidth > el.clientWidth + 1) out.push(`${text}: overflows horizontally`);
      const box = el.getBoundingClientRect();
      const tile = el.closest('.tile') as HTMLElement;
      if (box.bottom > tile.getBoundingClientRect().bottom) out.push(`${text}: below the tile`);
      const node = el.firstChild;
      if (node && node.nodeType === 3) {
        const range = document.createRange();
        let prevTop: number | null = null;
        for (let i = 0; i < text.length; i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          // A character next to a rendered soft hyphen can report two rects; the last is where it sits.
          const rects = range.getClientRects();
          const r = rects[rects.length - 1];
          if (!r || r.width === 0) continue; // soft hyphens and collapsed spaces have no box
          if (prevTop !== null && r.top > prevTop + 2) {
            const before = text.slice(0, i).replace(/\u00ad$/, '-');
            const prevChar = before[before.length - 1] ?? '';
            if (![' ', '-', '\u00ad'].includes(prevChar) && text[i] !== ' ') {
              out.push(`${text.replace(/\u00ad/g, '')}: split without a hyphen before "${text.slice(i)}"`);
            }
          }
          prevTop = r.top;
        }
      }
      return out;
    }),
  );
  expect(problems).toEqual([]);
}

/**
 * Verifier r3: every Variant B segment lies fully inside its tile, is >= 56 x 44 px, and its text
 * does not overflow the segment (the Toast tile at 1024 x 768 used to push its segments out).
 */
async function segmentsInside(page: Page) {
  const problems = await page.$$eval('.tile-seg', (tiles) =>
    (tiles as HTMLElement[]).flatMap((tile) => {
      const out: string[] = [];
      const t = tile.getBoundingClientRect();
      const name = tile.getAttribute('aria-label') ?? '?';
      for (const seg of Array.from(tile.querySelectorAll<HTMLElement>('.seg'))) {
        const s = seg.getBoundingClientRect();
        const label = (seg.textContent ?? '').trim();
        if (s.left < t.left - 0.5 || s.right > t.right + 0.5 || s.top < t.top - 0.5 || s.bottom > t.bottom + 0.5) {
          out.push(`${name} / ${label}: segment outside its tile (${s.bottom.toFixed(1)} > ${t.bottom.toFixed(1)})`);
        }
        if (s.height < 56 || s.width < 44) out.push(`${name} / ${label}: ${s.width.toFixed(0)} x ${s.height.toFixed(0)} px`);
        if (seg.scrollHeight > seg.clientHeight + 1 || seg.scrollWidth > seg.clientWidth + 1) {
          out.push(`${name} / ${label}: text overflows the segment`);
        }
        for (const part of Array.from(seg.querySelectorAll<HTMLElement>('.seg-label, .seg-price'))) {
          const p = part.getBoundingClientRect();
          if (p.top < s.top - 0.5 || p.bottom > s.bottom + 0.5 || p.left < s.left - 0.5 || p.right > s.right + 0.5) {
            out.push(`${name} / ${label}: "${part.textContent}" clipped`);
          }
        }
      }
      return out;
    }),
  );
  expect(problems).toEqual([]);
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
  test(`toasts stay over the grid, clear of the option column and basket @ ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp);
    await startSession(page, { v: 'A', b: 0 });
    const clear = async () => {
      const r = await page.evaluate(() => {
        const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
        const t = box('.toast');
        const overlaps = (o: DOMRect) => !(t.right <= o.left || t.left >= o.right || t.bottom <= o.top || t.top >= o.bottom);
        return { column: overlaps(box('.column')), basket: overlaps(box('.basket')), left: t.left };
      });
      expect(r).toMatchObject({ column: false, basket: false });
      expect(r.left).toBeGreaterThanOrEqual(0);
    };
    await page.locator('[data-log-id="tile:latte"]').click();
    await page.locator('[data-log-id="tile:mocha"]').click({ force: true }); // blocked by the open sheet
    await expect(page.locator('.toast')).toHaveText('Tryk Tilføj eller Annullér først.');
    await clear();
    await page.locator('[data-log-id="sheet:add"]').click();
    await page.locator('[data-log-id="tender:card"]').click();
    await page.getByTestId('commit').click();
    await page.locator('[data-log-id="tile:mocha"]').click({ force: true }); // blocked: finalised
    await expect(page.locator('.toast')).toContainText('Salget er afsluttet.');
    await clear();
  });

  for (const variant of ['A', 'B'] as const) {
    test(`${variant} @ ${vp.width}x${vp.height}: every category, every option panel, finalised state`, async ({ page }) => {
      await page.setViewportSize(vp);
      await startSession(page, { v: variant, b: 0 });

      for (const c of MENU.categories) {
        await selectCategory(page, c.id);
        await noPageScroll(page);
        await assertTargets(page);
        await page.screenshot({ path: `e2e-screens/grid-${variant}-${vp.width}-${c.id}.png` });
        await tileLabelsClean(page);
        await segmentsInside(page);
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
          // Edit mode has a taller footer (Fjern linje on its own row): it must still fit.
          await page.locator('[data-log-id="sheet:add"]').click();
          await page.getByTestId('basket-line').last().click();
          await expect(page.locator('[data-log-id="sheet:remove"]')).toBeVisible();
          await noPageScroll(page);
          await columnFits(page);
          await assertTargets(page);
          await page.locator('[data-log-id="sheet:remove"]').click();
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
