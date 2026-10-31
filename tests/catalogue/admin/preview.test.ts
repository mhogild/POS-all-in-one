/**
 * U-C6 — AC-23 and AC-35: the read-only till preview.
 *
 * It is a READ route, its HTML holds no form and no control that could post, a GET of it changes
 * nothing, and it renders what `getTillView` hands the till: short labels on tiles and chips, the
 * till's EFFECTIVE defaults marked, "Uden …" chips for a removal group, unavailable items greyed, and
 * a Danish hint where the owner's flagged standard is not the till's (a sparse grid; U-C7 N-5).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AdminInstance } from '../../../apps/catalogue-admin/boot';
import { ROUTES } from '../../../apps/catalogue-admin/routes';
import {
  addAxis,
  archiveVariant,
  createProduct,
  getProduct,
  getTillView,
  listCategories,
  listModifierGroups,
  listProducts,
  setDefaultAxisValue,
  setDefaultModifierOption,
  setOptionAvailable,
  setProductAvailable,
  setProductShortLabel,
} from '../../../src/catalogue/index';
import { getOk, previewPanel, previewTile, textOf } from './pages-support';
import { bootSignedIn } from './http';

let admin: AdminInstance;
let port: number;

beforeAll(async () => {
  admin = await bootSignedIn();
  port = admin.port;
}, 90_000);

afterAll(async () => {
  await admin?.close();
});

const productId = async (name: string): Promise<string> =>
  (await listProducts(admin.db, admin.companyId)).find((p) => p.name === name)!.id;

describe('AC-23 · read-only', () => {
  it('its route is a GET of kind "read", and no write route lives under /forhaandsvisning', () => {
    const routes = ROUTES.filter((r) => r.path.split('/')[1] === 'forhaandsvisning');
    expect(routes.map((r) => [r.method, r.path, r.kind])).toEqual([['GET', '/forhaandsvisning', 'read']]);
  });

  it('the page holds no form, no post, no button, no input, no select, no textarea', async () => {
    // U-A6: the one form on every authenticated page is the operator bar's "Log ud"; the preview adds none.
    const body = (await getOk(port, '/forhaandsvisning')).replace(/<form method="post" action="\/log-ud" class="operator">[\s\S]*?<\/form>/, '');
    expect(body).not.toMatch(/<form|method="post"|<button|<input|<select|<textarea|formaction/i);
  });

  it('a GET changes nothing: the till view is identical before and after', async () => {
    const before = JSON.stringify(await getTillView(admin.db, admin.companyId), (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
    await getOk(port, '/forhaandsvisning');
    const after = JSON.stringify(await getTillView(admin.db, admin.companyId), (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
    expect(after).toBe(before);
  });

  it('every category of the till view is a tab and a section, in till order, with every active product as a tile', async () => {
    const till = await getTillView(admin.db, admin.companyId);
    const body = await getOk(port, '/forhaandsvisning');
    let last = -1;
    for (const c of till.categories) {
      const at = body.indexOf(`<section class="till-category" id="kat-${c.categoryId}"`);
      expect(at, c.name).toBeGreaterThan(last);
      last = at;
      expect(body).toContain(`<a href="#kat-${c.categoryId}">${c.shortLabel ?? c.name}</a>`);
      for (const p of c.products) expect(body).toContain(`href="#vare-${p.productId}"`);
    }
  });
});

describe('AC-35 · what the preview shows', () => {
  it('tiles show shortLabel ?? name and the price with the defaults; the panel names the full product', async () => {
    const gulerod = await productId('Gulerodskage');
    await setProductShortLabel(admin.db, admin.companyId, gulerod, 'Gulerod');
    const body = await getOk(port, '/forhaandsvisning');
    expect(textOf(previewTile(body, gulerod))).toBe('Gulerod 45,00 kr');
    expect(textOf(previewPanel(body, gulerod))).toContain('Gulerodskage');
    expect(textOf(previewPanel(body, gulerod))).toContain('På knappen: Gulerod');
    const kylling = await productId('Sandwich med kylling');
    expect(textOf(previewTile(body, kylling))).toBe('Kylling 85,00 kr'); // seeded short label
  });

  it('marks the default size and the default milk; a changed default moves the mark', async () => {
    const latte = await productId('Caffè latte');
    let panel = textOf(previewPanel(await getOk(port, '/forhaandsvisning'), latte));
    expect(panel).toContain('Størrelse Lille Standard Stor');
    expect(panel).toContain('Sødmælk gratis Standard');

    const maelk = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.name === 'Mælk')!;
    await setDefaultModifierOption(admin.db, admin.companyId, maelk.id, maelk.options.find((o) => o.name === 'Havre')!.id);
    panel = textOf(previewPanel(await getOk(port, '/forhaandsvisning'), latte));
    expect(panel).toContain('Havre +5,00 kr Standard');
    expect(panel).not.toContain('Sødmælk gratis Standard');
    // 40 + Havre 5; since U-C8 (D-389 #3) the priced default is named next to the price.
    expect(panel).toContain('45,00 kr (med Havre +5,00 kr)');
    expect(textOf(previewTile(await getOk(port, '/forhaandsvisning'), latte))).toBe('Caffè latte 45,00 kr (med Havre +5,00 kr)');
  });

  it('a removal group shows "Uden …" chips with no price', async () => {
    const panel = textOf(previewPanel(await getOk(port, '/forhaandsvisning'), await productId('Sandwich med kylling')));
    expect(panel).toContain('Uden Fravalg Uden Løg Uden Tomat');
    expect(panel).not.toMatch(/Uden Løg \+|Uden Løg gratis/);
  });

  it('unavailable products and options stay, greyed and labelled "Udsolgt"', async () => {
    const brownie = await productId('Brownie');
    await setProductAvailable(admin.db, admin.companyId, brownie, false);
    const maelk = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.name === 'Mælk')!;
    await setOptionAvailable(admin.db, admin.companyId, maelk.options.find((o) => o.name === 'Soja')!.id, false);
    const body = await getOk(port, '/forhaandsvisning');
    const tile = previewTile(body, brownie);
    expect(body).toContain(`<a class="tile is-unavailable" href="#vare-${brownie}">`);
    expect(textOf(tile)).toContain('Udsolgt');
    const panel = previewPanel(body, await productId('Cappuccino'));
    expect(panel).toMatch(/<li class="chip is-unavailable">\s*Soja <span class="chip-price">\+5,00 kr<\/span> <span class="chip-flag">Udsolgt<\/span>/);
  });

  it('a sparse grid: the preview marks the till\'s effective default and says why it differs from the owner\'s standard', async () => {
    const category = (await listCategories(admin.db, admin.companyId))[0]!;
    const { productId: id } = await createProduct(admin.db, admin.companyId, { categoryId: category.id, name: 'Sparsom', priceInclMinor: 3000n });
    await addAxis(admin.db, admin.companyId, id, { name: 'Størrelse', values: ['Lille', 'Stor'] });
    await addAxis(admin.db, admin.companyId, id, { name: 'Farve', values: ['Rød', 'Blå'] });
    const product = await getProduct(admin.db, admin.companyId, id);
    const [size, colour] = product.axes;
    const stor = size!.values.find((v) => v.name === 'Stor')!;
    const blaa = colour!.values.find((v) => v.name === 'Blå')!;
    await setDefaultAxisValue(admin.db, admin.companyId, stor.id);
    await setDefaultAxisValue(admin.db, admin.companyId, blaa.id);
    const storBlaa = product.variants.find((v) => v.archivedAt === null && v.axisValueIds.includes(stor.id) && v.axisValueIds.includes(blaa.id))!;
    await archiveVariant(admin.db, admin.companyId, storBlaa.id);

    const hint = 'Den valgte standardkombination findes ikke som variant, så kassen bruger den første tilgængelige i stedet.';
    const panel = previewPanel(await getOk(port, '/forhaandsvisning'), id);
    expect(panel).toContain(hint);
    expect(textOf(panel)).toContain('Størrelse Lille Standard Stor');
    // The admin marks the owner's own choice, and says the same thing.
    const admin_ = await getOk(port, `/vare?id=${id}`);
    expect(admin_).toContain(hint);
    expect(admin_).toContain('aria-label="Gør Lille til standard"');
    expect(admin_).not.toContain('aria-label="Gør Stor til standard"');

    // A dense grid carries no hint.
    expect(previewPanel(await getOk(port, '/forhaandsvisning'), await productId('Caffè latte'))).not.toContain(hint);
  });
});
