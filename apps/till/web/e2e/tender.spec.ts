// AC-12 (tender and locked half), AC-6 UI half (F4), D-403 cash, against the REAL till server (U-K5b), at
// 1180 × 820 and 1024 × 768: no tender preselected, cash change (the seed has whole-kroner prices, so cash
// rounding is proven in jsdom and the service tests, not here), card approve/decline, the
// locked state until "Næste ordre", the receipt, axe 0, no page scroll, targets >= 44 px.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { apiGet, resetRegister, saleNr, signInAs, watch } from './support';

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

async function open(page: Page, vp: { width: number; height: number }) {
  const problems = watch(page);
  await page.setViewportSize(vp);
  await page.goto('/');
  await expect(page.getByTestId('staff-tile').first()).toBeVisible();
  await resetRegister(page);
  return problems;
}

async function checks(page: Page, state: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(r.violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), `axe @ ${state}`).toEqual([]);
  const m = await page.evaluate(() => ({ sh: document.documentElement.scrollHeight, sw: document.documentElement.scrollWidth, ih: innerHeight, iw: innerWidth }));
  expect(m.sh, `page scroll @ ${state}`).toBeLessThanOrEqual(m.ih);
  expect(m.sw, `page scroll @ ${state}`).toBeLessThanOrEqual(m.iw);
  const small = await page.$$eval('button', (els) =>
    els.filter((el) => (el as HTMLElement).offsetParent !== null).map((el) => ({ t: (el.textContent ?? '').trim().slice(0, 20), r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width < 44 || r.height < 44).map(({ t }) => t),
  );
  expect(small, `buttons under 44 px @ ${state}`).toEqual([]);
}

const tile = (page: Page, name: string) => page.getByTestId('tile').filter({ hasText: name }).first();

for (const vp of VIEWPORTS) {
  test(`cash: change, the locked state and the receipt @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = await open(page, vp);
    await page.locator('.tab', { hasText: 'Kage' }).click();
    await tile(page, 'Cookie').click();
    await expect(page.getByTestId('commit')).toHaveText('Vælg betaling');
    await expect(page.getByTestId('commit')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.tender[aria-pressed="true"]')).toHaveCount(0); // D-a11
    await page.getByTestId('tender-cash').click();
    await expect(page.getByTestId('payable')).toHaveText('22,00 kr');
    await page.getByTestId('cash-given').fill('50');
    await expect(page.getByTestId('commit')).toHaveText('Afslut salg · 22,00 kr');
    await checks(page, 'cash panel');
    await page.screenshot({ path: `e2e-screens/cash-${vp.width}.png` });
    await page.getByTestId('commit').click();

    const nr = await saleNr(page);
    await expect(page.getByTestId('change')).toHaveText('28,00 kr');
    const receipt = (await page.getByTestId('receipt').textContent()) ?? '';
    expect(receipt).toMatch(/Kontant \(CASH\) +22,00/);
    expect(receipt).not.toContain('CASH_ROUNDING');
    expect(receipt).not.toContain('50,00');
    const fits = await page.getByTestId('receipt').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fits, 'the 40-column receipt fits its column').toBe(true);

    // D-a12: nothing changes until "Næste ordre"; each blocked tap says why.
    await tile(page, 'Brownie').click({ force: true });
    await expect(page.locator('.toast')).toHaveText('Salget er afsluttet. Tryk “Næste ordre” for at starte en ny.');
    await page.getByTestId('basket-line').click();
    await expect(page.locator('.toast')).toHaveText(`Salg nr. ${nr} er registreret og kan ikke ændres.`);
    await expect(page.getByTestId('basket-line')).toHaveCount(1);
    await expect(page.getByTestId('sheet')).toHaveCount(0);
    const words = await page.evaluate(() => document.body.innerText);
    expect(words).not.toMatch(/annull|refus|retur|rabat|void/i); // D-425: the locked page
    await checks(page, 'locked');
    await page.screenshot({ path: `e2e-screens/locked-${vp.width}.png` });

    await page.getByTestId('next').click();
    await expect(page.getByTestId('basket-line')).toHaveCount(0);
    await expect(page.getByTestId('commit')).toHaveText('Afslut salg');
    expect(problems).toEqual([]);
  });

  // Verifier (double tap): "Næste ordre" renders where "Afslut salg" was. The second tap of a double tap,
  // touch or mouse, or a second Enter, must not skip the locked state, the change or the receipt (D-a12,
  // D-403), and must not use up a sale number (AC-7).
  test(`a double tap on Afslut keeps the locked state, the change and the receipt @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = await open(page, vp);
    // focus: where focus must be once the sale is locked and the dust has settled. The second tap of a double
    // tap lands at the old "Afslut" point, which is now the non-interactive locked message (the change row and
    // message sit above "Næste ordre"); a tap on plain text blurs the focused control in every browser, so for
    // those rounds focus is "Næste ordre" or the body, never another control. The focus-on-lock itself is
    // asserted by the two rounds whose second tap or key leaves it alone (guard window, keyboard).
    const rounds: { name: string; focus: 'next' | 'next-or-body'; second(x: number, y: number): Promise<void> }[] = [
      ...[80, 250, 600].map((ms) => ({
        name: `touch ${ms} ms`,
        focus: 'next-or-body' as const,
        async second(x: number, y: number) {
          await page.touchscreen.tap(x, y);
          await page.waitForTimeout(ms);
          await page.touchscreen.tap(x, y);
        },
      })),
      ...[80, 250, 600].map((ms) => ({
        name: `mouse ${ms} ms`,
        focus: 'next-or-body' as const,
        async second(x: number, y: number) {
          await page.mouse.click(x, y);
          await page.waitForTimeout(ms);
          await page.mouse.click(x, y);
        },
      })),
      {
        // The guard itself: the second tap lands on "Næste ordre" inside its arming window (D-432).
        name: 'touch on Næste ordre inside the guard window',
        focus: 'next',
        async second(x: number, y: number) {
          await page.touchscreen.tap(x, y);
          await expect(page.getByTestId('next')).toBeFocused();
          const nb = (await page.getByTestId('next').boundingBox())!;
          await page.touchscreen.tap(nb.x + nb.width / 2, nb.y + nb.height / 2);
        },
      },
      { name: 'mouse dblclick', focus: 'next-or-body', second: (x: number, y: number) => page.mouse.dblclick(x, y) },
      {
        name: 'keyboard Enter twice',
        focus: 'next',
        async second() {
          await page.getByTestId('commit').focus();
          await page.keyboard.press('Enter');
          await page.waitForTimeout(80);
          await page.keyboard.press('Enter');
        },
      },
    ];
    let nr = 0;
    for (const round of rounds) {
      await page.locator('.tab', { hasText: 'Kage' }).click();
    await tile(page, 'Cookie').click();
      await page.getByTestId('tender-cash').click();
      await page.getByTestId('cash-given').fill('50');
      await expect(page.getByTestId('commit')).toHaveText('Afslut salg · 22,00 kr');
      const box = (await page.getByTestId('commit').boundingBox())!;
      await round.second(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(900); // past the guard window: whatever the second tap did has happened
      await expect(page.getByTestId('final-head'), round.name).toBeVisible();
      const got = await saleNr(page);
      if (nr !== 0) expect(got, `${round.name}: one number per sale`).toBe(nr + 1);
      nr = got;
      await expect(page.getByTestId('locked-msg'), round.name).toBeVisible();
      await expect(page.getByTestId('change'), round.name).toHaveText('28,00 kr');
      await expect(page.getByTestId('receipt'), round.name).toBeVisible();
      await expect(page.getByTestId('live'), round.name).toHaveText('Registreret — kan ikke ændres. Byttepenge 28,00 kr');
      if (round.focus === 'next') await expect(page.getByTestId('next'), round.name).toBeFocused();
      else {
        const active = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? document.activeElement?.tagName);
        expect(['next', 'BODY'], `${round.name}: focus is on "Næste ordre" or nowhere, not on another control`).toContain(active);
      }
      await page.getByTestId('next').click();
      await expect(page.getByTestId('final-head'), round.name).toHaveCount(0);
      await expect(page.getByTestId('tile').first(), round.name).toBeFocused();
    }
    // One more sale shows each round used exactly one number.
    await page.locator('.tab', { hasText: 'Kage' }).click();
    await tile(page, 'Cookie').click();
    await page.getByTestId('tender-cash').click();
    await page.getByTestId('cash-exact').click();
    await page.getByTestId('commit').click();
    await expect(page.getByTestId('final-head')).toContainText(`Salg nr. ${nr + 1}`);
    expect(problems).toEqual([]);
  });

  test(`manual card: nothing to type a card into, decline, then approve @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = await open(page, vp);
    await tile(page, 'Espresso').click();
    await page.getByTestId('tender-card').click();
    const panel = page.getByTestId('card-panel');
    expect(await panel.locator('input').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).type))).toEqual(['checkbox']); // F4
    await expect(panel.locator('textarea, [contenteditable]')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0); // D-a10
    await expect(page.getByTestId('commit')).toHaveAttribute('aria-disabled', 'true');
    expect(await page.getByTestId('tender-panel').innerText()).not.toMatch(/annull|refus|retur|rabat|void/i); // D-425
    await checks(page, 'card panel');
    await page.screenshot({ path: `e2e-screens/card-${vp.width}.png` });

    await page.getByTestId('card-declined').click();
    await expect(page.locator('.toast')).toHaveText('Kortbetalingen blev afvist.');
    await expect(page.getByTestId('final-head')).toHaveCount(0);

    await page.getByTestId('card-approved').check();
    await page.getByTestId('commit').click();
    await expect(page.getByTestId('final-head')).toBeVisible(); // the decline used no number: service + server tests
    await expect(page.getByTestId('final-block')).toContainText('Betalt: Kort');
    await expect(page.getByTestId('change')).toHaveCount(0);
    await expect(page.getByTestId('receipt')).toContainText('CARD_MANUAL');
    await checks(page, 'card locked');
    expect(problems).toEqual([]);
  });

  test(`verifier (c): the selected tab stays legible while the sheet is open @ ${vp.width}x${vp.height}`, async ({ page }) => {
    await open(page, vp);
    await tile(page, 'Caffè latte').click();
    const s = await page.locator('.tab.on').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { opacity: cs.opacity, bg: cs.backgroundColor, color: cs.color, parentOpacity: getComputedStyle(el.parentElement!).opacity };
    });
    expect(s).toEqual({ opacity: '1', parentOpacity: '1', bg: 'rgb(91, 102, 112)', color: 'rgb(255, 255, 255)' }); // 5.9:1
  });
}

for (const vp of VIEWPORTS) {
  test(`U-T4c: a card sale whose answer is lost, then cash: staff are told to give the cash back, also after Lås @ ${vp.width}x${vp.height}`, async ({ page }) => {
    await open(page, vp);   // its problem list is not asserted: the dropped answers are console errors
    await page.locator('.tab', { hasText: 'Kage' }).click();
    await tile(page, 'Cookie').click();
    await page.getByTestId('tender-card').click();
    await page.getByTestId('card-approved').click();
    let dropped = 0;
    await page.route('**/api/order/finalise', async (route) => {
      await route.fetch();                               // the server records the sale …
      dropped += 1;
      await route.abort();                               // … and the till never hears of it
    });
    await page.getByTestId('commit').click();
    await expect(page.locator('.toast')).toHaveText('Noget gik galt. Prøv igen.');
    expect(dropped).toBe(3);
    await page.unroute('**/api/order/finalise');

    await page.getByTestId('tender-cash').click();
    await page.getByTestId('cash-given').fill('50');
    await page.getByTestId('commit').click();
    const text = 'Ordren er allerede betalt, og denne betaling er ikke registreret på salget. Giv kontantbeløbet tilbage.';
    const shown = async () => {
      await expect(page.getByTestId('payment-notice')).toHaveText(text);
      await expect(page.getByTestId('change')).toHaveCount(0);
      await expect(page.locator('.paid')).toHaveCount(0);
      await expect(page.getByTestId('receipt')).toContainText('CARD_MANUAL');
      await expect(page.getByTestId('next')).toBeInViewport({ ratio: 1 });
    };
    await shown();
    const nr = await saleNr(page);
    await checks(page, 'payment notice');
    await page.screenshot({ path: `e2e-screens/payment-notice-${vp.width}.png` });

    await page.getByTestId('lock').click();
    await signInAs(page, 'anna');                        // not Bo: sign-in.spec.ts leaves them locked for a while
    await shown();
    expect(await saleNr(page)).toBe(nr);
    await page.waitForTimeout(800);                      // NEXT_GUARD_MS
    await page.getByTestId('next').click();
    await expect(page.getByTestId('payment-notice')).toHaveCount(0);
    expect(await apiGet<{ status: string; lines: unknown[] }>(page, '/api/order')).toMatchObject({ status: 'open', lines: [] });
  });
}

// U-H5 (item 12, AC-D.9): on a finalised CASH sale the device port fires exactly one drawer kick
// (ESC p 0 25 250 = 1B 70 00 19 FA) on the mock transport — one per sale, never on card/manual.
// The kick happens after the sale is journalled and never fails it (journal-first rule).
const KICK = [0x1b, 0x70, 0x00, 0x19, 0xfa];

async function kickCount(page: Page): Promise<number> {
  return page.evaluate((kick) => {
    const t = (window as unknown as Record<string, unknown>).__posDeviceMockTransport as
      | { getAllBytes(): Uint8Array } | undefined;
    if (!t) return 0;
    const b = Array.from(t.getAllBytes());
    let n = 0;
    for (let i = 0; i + kick.length <= b.length; i++) {
      if (kick.every((v, j) => b[i + j] === v)) n++;
    }
    return n;
  }, KICK);
}

async function cashSale(page: Page, product: string): Promise<void> {
  await page.locator('.tab', { hasText: 'Kage' }).click();
  await tile(page, product).click();
  await page.getByTestId('tender-cash').click();
  await page.getByTestId('cash-exact').click();
  await page.getByTestId('commit').click();
  await expect(page.getByTestId('final-head')).toBeVisible();
  await page.getByTestId('next').click();
  await expect(page.getByTestId('basket-line')).toHaveCount(0);
}

for (const vp of VIEWPORTS) {
  test(`U-H5 (AC-D.9): one drawer kick per finalised cash sale, none on card @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize(vp);
    await page.addInitScript(() => {
      (window as unknown as Record<string, unknown>).__posDeviceMock = true;
    });
    await page.goto('/');
    await resetRegister(page, 'manager');

    // Cash sale 1 → exactly one kick.
    await cashSale(page, 'Cookie');
    await page.waitForFunction((kick) => {
      const t = (window as unknown as Record<string, unknown>).__posDeviceMockTransport as
        | { getAllBytes(): Uint8Array } | undefined;
      if (!t) return false;
      const b = Array.from(t.getAllBytes());
      for (let i = 0; i + kick.length <= b.length; i++) {
        if (kick.every((v: number, j: number) => b[i + j] === v)) return true;
      }
      return false;
    }, KICK);
    expect(await kickCount(page)).toBe(1);

    // Card sale → no kick.
    await page.locator('.tab', { hasText: 'Varme drikke' }).click();
    await tile(page, 'Espresso').click();
    await page.getByTestId('tender-card').click();
    await page.getByTestId('card-approved').check();
    await page.getByTestId('commit').click();
    await expect(page.getByTestId('final-head')).toBeVisible();
    expect(await kickCount(page)).toBe(1);
    await page.getByTestId('next').click();
    await expect(page.getByTestId('basket-line')).toHaveCount(0);

    // Cash sale 2 → exactly one more kick (one per finalised cash sale, never per leg).
    await cashSale(page, 'Brownie');
    await page.waitForFunction((n: number) => {
      const t = (window as unknown as Record<string, unknown>).__posDeviceMockTransport as
        | { getAllBytes(): Uint8Array } | undefined;
      if (!t) return false;
      const b = Array.from(t.getAllBytes());
      let c = 0;
      for (let i = 0; i + 5 <= b.length; i++) {
        if (b[i] === 0x1b && b[i + 1] === 0x70 && b[i + 2] === 0x00 && b[i + 3] === 0x19 && b[i + 4] === 0xfa) c++;
      }
      return c >= n;
    }, 2);
    expect(await kickCount(page)).toBe(2);

    expect(problems).toEqual([]);
  });
}
