// U-H3 (item 12, desktop shell + hardware): the keyboard-wedge scan listener on the REAL till server in
// real Chromium (AC-D.3, AC-D.2; PLAN .planning/desktop-shell/PLAN.md §U-H3). A synthetic wedge burst
// (page.keyboard.type + Enter) on the order screen adds the looked-up line; an unknown code shows the
// Danish no-match toast and adds nothing; an udsolgt product is refused with the PRODUCT_UNAVAILABLE
// text; a burst typed into a form field (the split amount) never triggers (SPEC §6.2 collision rule).
// Boots its own in-process till (support.startInProcessTill, the U-D12 pattern) so the spec can write
// the seeded variant's SKU directly; the Playwright webServer (BASE_URL) keeps serving the other specs.
import { expect, test, type Page } from '@playwright/test';
import { SEED_COMPANY } from '../../../../src/catalogue/seed';
import { apiPost, resetRegister, startInProcessTill, watch } from './support';

const PORT = 4322;
const ORIGIN = `http://127.0.0.1:${PORT}`;
/** EAN-13-shaped synthetic wedge payload; digits pass normaliseSku's charset (src/catalogue/sku.ts). */
const SCAN_CODE = '5901234123457';
const MISS_CODE = 'ZZZUNKNOWN9';

const VIEWPORTS = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
] as const;

let server: Awaited<ReturnType<typeof startInProcessTill>>;
let productId: string;
let productName: string;

test.beforeAll(async () => {
  server = await startInProcessTill(PORT);
  // Give one seeded, in-stock, no-required-modifier product's active variant a scannable SKU.
  const company = await server.till.db.query<{ id: string }>('SELECT id FROM company WHERE cvr = $1', [SEED_COMPANY.cvr]);
  const picked = await server.till.db.query<{ variant_id: string; product_id: string; name: string }>(
    `SELECT v.id AS variant_id, v.product_id, p.name
       FROM catalogue_variant v
       JOIN catalogue_product p ON p.company_id = v.company_id AND p.id = v.product_id
      WHERE v.company_id = $1 AND v.archived_at IS NULL AND p.archived_at IS NULL AND p.available
        AND NOT EXISTS (
          SELECT 1 FROM catalogue_product_modifier_group l
          JOIN catalogue_modifier_group g ON g.company_id = l.company_id AND g.id = l.group_id
          WHERE l.company_id = v.company_id AND l.product_id = v.product_id
            AND l.archived_at IS NULL AND g.archived_at IS NULL AND g.min_select > 0)
      ORDER BY p.name
      LIMIT 1`,
    [company[0]!.id],
  );
  expect(picked.length, 'a seeded scannable product exists').toBe(1);
  productId = picked[0]!.product_id;
  productName = picked[0]!.name;
  await server.till.db.query('UPDATE catalogue_variant SET sku = $2 WHERE id = $1 AND company_id = $3', [
    picked[0]!.variant_id,
    SCAN_CODE,
    company[0]!.id,
  ]);
});

test.afterAll(async () => {
  await server?.close();
});

/** A lookup miss is a 404 the browser logs as a console error; that one is expected, nothing else is. */
const unexpected = (problems: string[]): string[] => problems.filter((p) => !/status of 404/.test(p));

async function open(page: Page, vp: { width: number; height: number }): Promise<string[]> {
  const problems = watch(page, ORIGIN);
  await page.setViewportSize(vp);
  await page.goto(`${ORIGIN}/`);
  await resetRegister(page, 'manager'); // signed in, empty basket, drawer open
  return problems;
}

/** Dispatch one synthetic wedge burst: the code as printable keys, terminated by Enter. */
async function scan(page: Page, code: string): Promise<void> {
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
}

for (const vp of VIEWPORTS) {
  test(`U-H3 AC-D.3: a wedge burst of a known SKU adds the line @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = await open(page, vp);
    await scan(page, SCAN_CODE);
    await expect(page.getByTestId('basket-line')).toHaveCount(1);
    await expect(page.getByTestId('basket-line').first()).toContainText(productName);
    expect(unexpected(problems), problems.join('\n')).toEqual([]);
  });

  test(`U-H3 AC-D.3: an unknown code shows the no-match toast and adds nothing @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = await open(page, vp);
    await scan(page, MISS_CODE);
    await expect(page.locator('.toast')).toHaveText('Ingen vare med den kode.');
    await expect(page.getByTestId('basket-line')).toHaveCount(0);
    expect(unexpected(problems), problems.join('\n')).toEqual([]);
  });

  test(`U-H3 AC-D.2: scanning an udsolgt product refuses with PRODUCT_UNAVAILABLE and adds nothing @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = await open(page, vp);
    const off = await apiPost(page, `/api/products/${productId}/availability`, { available: false });
    expect(off.status).toBe(200);
    await scan(page, SCAN_CODE);
    await expect(page.locator('.toast')).toHaveText('Varen er ikke tilgængelig lige nu.');
    await expect(page.getByTestId('basket-line')).toHaveCount(0);
    const on = await apiPost(page, `/api/products/${productId}/availability`, { available: true });
    expect(on.status).toBe(200);
    expect(unexpected(problems), problems.join('\n')).toEqual([]);
  });

  test(`U-H3 AC-D.3 §6.2: a burst typed into a form field never triggers @ ${vp.width}x${vp.height}`, async ({ page }) => {
    const problems = await open(page, vp);
    await scan(page, SCAN_CODE); // one line, so the split screen has something to work on
    await expect(page.getByTestId('basket-line')).toHaveCount(1);
    await page.getByTestId('split-bill').click();
    await page.getByTestId('split-by-amount').click(); // the amount input renders in by-amount mode
    const field = page.getByTestId('split-amount-field');
    await field.click(); // focus lands in the input: the burst's target is a form field
    await scan(page, MISS_CODE);
    await page.waitForTimeout(300); // the listener fires synchronously on Enter; give any wrong fire time to show
    await expect(page.locator('.toast')).toHaveCount(0); // no toast (the toast renders at the Till root, over the split screen)
    await page.getByTestId('split-back').click(); // amount mode → menu
    await page.getByTestId('split-close').click(); // split screen replaces the main area; close it to see the basket
    await expect(page.getByTestId('basket-line')).toHaveCount(1); // nothing added
    expect(unexpected(problems), problems.join('\n')).toEqual([]);
  });
}
