/**
 * U-C6 — the Danish owner pages (AC-22, AC-33, AC-35; AC-20/AC-21 kept), through the real server.
 *
 * Pure parts first (presets ↔ rules, price input), then every page and every new field against a
 * booted admin (in-memory PGlite, Café Prøve), then escaping on every page with hostile names AND
 * hostile short labels, in element and attribute context.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AdminInstance } from '../../../apps/catalogue-admin/boot';
import { parsePriceInput, priceInputValue, urls } from '../../../apps/catalogue-admin/pages/common';
import { presetOf, ruleFromForm } from '../../../apps/catalogue-admin/pages/group-form';
import { ROUTES } from '../../../apps/catalogue-admin/routes';
import { T } from '../../../apps/catalogue-admin/text-da';
import {
  createCategory,
  createModifierGroup,
  createProduct,
  getProduct,
  listCategories,
  listModifierGroups,
  listProducts,
  addAxis,
  setAxisValueShortLabel,
  setCategoryShortLabel,
  setOptionShortLabel,
  setProductShortLabel,
} from '../../../src/catalogue/index';
import { send, bootSignedIn } from './http';
import { getOk, idFromLocation, postForm, postOk, productIdByName, categoryIdByName, textOf, get } from './pages-support';

let admin: AdminInstance;
let port: number;

beforeAll(async () => {
  admin = await bootSignedIn();
  port = admin.port;
}, 90_000);

afterAll(async () => {
  await admin?.close();
});

const form = (o: Record<string, string>): URLSearchParams => new URLSearchParams(o);

describe('UA-1 presets ↔ stored rules (pure)', () => {
  it('presets map to (1,1) / (0,N) / (0,∞), Fravalg to (0,∞) removal on create only, raw min/max under Avanceret', () => {
    expect(ruleFromForm(form({ preset: 'one' }), false)).toEqual({ ok: true, rule: { min: 1, max: 1 }, presentation: 'standard' });
    expect(ruleFromForm(form({ preset: 'upto', upTo: '3' }), false)).toEqual({ ok: true, rule: { min: 0, max: 3 }, presentation: 'standard' });
    expect(ruleFromForm(form({ preset: 'any' }), false)).toEqual({ ok: true, rule: { min: 0, max: null }, presentation: 'standard' });
    expect(ruleFromForm(form({ preset: 'removal' }), true)).toEqual({ ok: true, rule: { min: 0, max: null }, presentation: 'removal' });
    expect(ruleFromForm(form({ preset: 'removal' }), false)).toMatchObject({ ok: false, field: 'preset' });
    expect(ruleFromForm(form({ preset: 'advanced', min: '2', max: '' }), false)).toEqual({ ok: true, rule: { min: 2, max: null }, presentation: 'standard' });
    expect(ruleFromForm(form({ preset: 'advanced', min: '1', max: '4' }), false)).toEqual({ ok: true, rule: { min: 1, max: 4 }, presentation: 'standard' });
    for (const bad of [{ preset: 'upto', upTo: '0' }, { preset: 'upto', upTo: 'to' }, { preset: 'upto', upTo: '' }]) {
      expect(ruleFromForm(form(bad), false), JSON.stringify(bad)).toMatchObject({ ok: false, field: 'upTo' });
    }
    expect(ruleFromForm(form({ preset: 'advanced', min: '-1' }), false)).toMatchObject({ ok: false, field: 'min' });
    expect(ruleFromForm(form({}), true)).toMatchObject({ ok: false, field: 'preset' });
    expect(presetOf({ min: 1, max: 1 })).toBe('one');
    expect(presetOf({ min: 0, max: 2 })).toBe('upto');
    expect(presetOf({ min: 0, max: null })).toBe('any');
    expect(presetOf({ min: 2, max: 2 })).toBe('advanced');
  });

  it('prices are typed Danish-style: "42", "42,5", "42,50 kr", "42,-"; shown back as "42,50" (no thousands dot)', () => {
    expect(parsePriceInput('42')).toBe(4200n);
    expect(parsePriceInput(' 42,5 ')).toBe(4250n);
    expect(parsePriceInput('42,50 kr')).toBe(4250n);
    expect(parsePriceInput('42 kr.')).toBe(4200n);
    expect(parsePriceInput('42,-')).toBe(4200n);
    for (const bad of ['42.50', 'abc', '', '-1', '1.000']) expect(() => parsePriceInput(bad), bad).toThrow();
    expect(priceInputValue(4250n)).toBe('42,50');
    expect(priceInputValue(123456n)).toBe('1234,56');
    expect(parsePriceInput(priceInputValue(123456n))).toBe(123456n);
  });
});

describe('every page: Danish, the banner, the menu, prices as "42,00 kr"', () => {
  it('each GET route renders with lang="da", the reset banner and the three-item menu', async () => {
    const productId = productIdByName(await getOk(port, '/'), 'Caffè latte');
    const categoryId = (await listCategories(admin.db, admin.companyId))[0]!.id;
    const groupId = (await listModifierGroups(admin.db, admin.companyId))[0]!.id;
    const pathFor: Record<string, string> = {
      '/': '/',
      '/kategori': `/kategori?id=${categoryId}`,
      '/vare': `/vare?id=${productId}`,
      '/vare/ny': '/vare/ny',
      '/tilvalgsgruppe/liste': '/tilvalgsgruppe/liste',
      '/tilvalgsgruppe': `/tilvalgsgruppe?id=${groupId}`,
      '/forhaandsvisning': '/forhaandsvisning',
    };
    const reads = ROUTES.filter((r) => r.method === 'GET').map((r) => r.path);
    expect(reads.sort()).toEqual(Object.keys(pathFor).sort());
    for (const path of Object.values(pathFor)) {
      const body = await getOk(port, path);
      expect(body, path).toContain('<html lang="da">');
      expect(body, path).toContain('nulstilles til Café Prøve');
      expect(body, path).toMatch(/<nav aria-label="Hovedmenu">[\s\S]*Varer[\s\S]*Tilvalgsgrupper[\s\S]*Se i kassen/);
      expect(body, path).not.toMatch(/<script|style="/i);
    }
  });

  it('the overview lists prices as "38,00 kr" and a sized product as a range', async () => {
    const text = textOf(await getOk(port, '/'));
    expect(text).toMatch(/Espresso 28,00 kr/);
    expect(text).toMatch(/Caffè latte 40,00 kr – 48,00 kr Mælk, Ekstra/);
  });

  it('a GET of an unknown or malformed id is a Danish 404, never a stack', async () => {
    for (const path of ['/vare?id=nope', '/kategori?id=00000000-0000-4000-8000-000000000000', '/tilvalgsgruppe?id=x']) {
      const res = await get(port, path);
      expect(res.status, path).toBe(404);
      expect(res.body, path).toContain('lang="da"');
      expect(res.body, path).not.toMatch(/NOT_FOUND|\n\s+at /);
    }
  });
});

describe('new product (UA-2, UA-4, UA-6)', () => {
  it('one price field, labelled and described with "Gælder fra næste salg"; Moms 25 % preselected; 0 % visible', async () => {
    const body = await getOk(port, '/vare/ny');
    expect([...body.matchAll(/inputmode="decimal"/g)]).toHaveLength(1);
    expect(body).toContain('<label for="new-product-price">Pris</label>');
    expect(body).toMatch(/<p class="hint" id="new-product-price-hint">[^<]*Gælder fra næste salg\.<\/p>/);
    expect(body).toMatch(/id="new-product-price" name="price"[^>]*aria-describedby="new-product-price-hint"/);
    expect(body).toMatch(/value="1" checked><label for="new-product-vat-1">Moms 25 % \(det normale\)<\/label>/);
    expect(body).toMatch(/value="0"><label for="new-product-vat-0">Moms 0 %<\/label>/);
    expect(body).toContain('<option value="" selected disabled>Vælg kategori</option>');
  });

  it('a refused price re-renders 400 with the Danish error next to the field, the typed values kept, focus on it', async () => {
    const categoryId = (await listCategories(admin.db, admin.companyId))[0]!.id;
    const res = await postForm(port, '/vare/opret', { name: 'Fejlvare', categoryId, price: '42.50', vatCode: '1' });
    expect(res.status).toBe(400);
    expect(res.body).toContain('<p class="form-error" role="alert">');
    expect(res.body).toMatch(/<p class="field-error" id="new-product-price-error">Prisen skal være et beløb i kroner, fx 42 eller 42,50\.<\/p>\s*<input type="text" id="new-product-price" name="price" value="42\.50"[^>]*aria-describedby="new-product-price-hint new-product-price-error" aria-invalid="true" autofocus>/);
    expect(res.body).toContain('value="Fejlvare"');
    expect(res.body).toContain(`<option value="${categoryId}" selected>`);
    expect((await listProducts(admin.db, admin.companyId)).some((p) => p.name === 'Fejlvare')).toBe(false);

    const noCategory = await postForm(port, '/vare/opret', { name: 'Fejlvare', categoryId: '', price: '10' });
    expect(noCategory.status).toBe(400);
    expect(noCategory.body).toContain('Vælg en kategori.');
  });
});

describe('product page fields (AC-35)', () => {
  it('Kort navn and Kan sælges render and post; the hint shows on a long name with no short name; the till sees both', async () => {
    const overview = await getOk(port, '/');
    const id = productIdByName(overview, 'Bolle med smør'); // 14 code points: no hint
    const sandwich = productIdByName(overview, 'Dagens suppe');
    const long = idFromLocation(await postOk(port, '/vare/opret', { name: 'Hjemmebagt rugbrød med ost', categoryId: categoryIdByName(overview, 'Frokost'), price: '45' }));
    expect(await getOk(port, `/vare?id=${long}`)).toContain('Navnet er længere end 14 tegn');
    expect(await getOk(port, `/vare?id=${id}`)).not.toContain('Navnet er længere end 14 tegn');
    expect(await getOk(port, `/vare?id=${id}`)).toMatch(/id="product-short-shortlabel" name="shortLabel" value="" maxlength="14"/);

    await postOk(port, '/vare/kort-navn', { id: long, shortLabel: 'Rugbrød' });
    expect((await getProduct(admin.db, admin.companyId, long)).shortLabel).toBe('Rugbrød');
    expect(await getOk(port, `/vare?id=${long}`)).not.toContain('Navnet er længere end 14 tegn');
    const tooLong = await postForm(port, '/vare/kort-navn', { id: long, shortLabel: 'Alt for langt kort navn' });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body).toMatch(/<p class="field-error" id="product-short-shortlabel-error">Navnet må højst være 14 tegn langt\.<\/p>/);
    await postOk(port, '/vare/kort-navn', { id: long, shortLabel: '' });
    expect((await getProduct(admin.db, admin.companyId, long)).shortLabel).toBeNull();

    await postOk(port, '/vare/kan-saelges', { id: sandwich }); // box unticked: not sent
    expect((await getProduct(admin.db, admin.companyId, sandwich)).available).toBe(false);
    expect(await getOk(port, `/vare?id=${sandwich}`)).toMatch(/id="available-available" name="available" value="ja" aria-describedby/);
    await postOk(port, '/vare/kan-saelges', { id: sandwich, available: 'ja' });
    expect((await getProduct(admin.db, admin.companyId, sandwich)).available).toBe(true);
  });

  it('name, category and Moms save in one form; moving to another category works', async () => {
    const overview = await getOk(port, '/');
    const id = productIdByName(overview, 'Kombucha');
    const kage = categoryIdByName(overview, 'Kage');
    const loc = await postOk(port, '/vare/gem', { id, name: 'Kombucha øko', categoryId: kage, vatCode: '1' });
    expect(loc).toBe(`/vare?id=${id}&besked=gemt`);
    const p = await getProduct(admin.db, admin.companyId, id);
    expect([p.name, p.categoryId, p.vatCode]).toEqual(['Kombucha øko', kage, '1']);
  });

  it('"Standard" is offered on size values (marking only the owner\'s flag) and on "Vælg præcis én" groups only', async () => {
    const overview = await getOk(port, '/');
    const latte = productIdByName(overview, 'Caffè latte'); // seeded Lille flagged
    const espresso = productIdByName(overview, 'Espresso'); // no sizes
    const lattePage = await getOk(port, `/vare?id=${latte}`);
    expect(lattePage).toContain('<span class="badge badge-default">Standard</span>');
    expect(lattePage).toContain('aria-label="Gør Stor til standard"');
    expect(await getOk(port, `/vare?id=${espresso}`)).not.toMatch(/Gør til standard|badge-default/);

    const stor = (await getProduct(admin.db, admin.companyId, latte)).axes[0]!.values.find((v) => v.name === 'Stor')!;
    await postOk(port, '/akse/standard', { id: stor.id, productId: latte });
    const flagged = (await getProduct(admin.db, admin.companyId, latte)).axes[0]!.values.filter((v) => v.isDefault).map((v) => v.name);
    expect(flagged).toEqual(['Stor']);
    expect(await getOk(port, `/vare?id=${latte}`)).toContain('aria-label="Gør Lille til standard"');

    const groups = await listModifierGroups(admin.db, admin.companyId);
    const maelk = groups.find((g) => g.name === 'Mælk')!;
    const ekstra = groups.find((g) => g.name === 'Ekstra')!;
    expect(await getOk(port, `/tilvalgsgruppe?id=${maelk.id}`)).toContain('action="/tilvalgsgruppe/standard"');
    const ekstraPage = await getOk(port, `/tilvalgsgruppe?id=${ekstra.id}`);
    expect(ekstraPage).not.toContain('action="/tilvalgsgruppe/standard"');
    expect(ekstraPage).toContain('Standardvalg kan kun sættes, når kunden skal vælge præcis én.');

    const havre = maelk.options.find((o) => o.name === 'Havre')!;
    await postOk(port, '/tilvalgsgruppe/standard', { id: maelk.id, optionId: havre.id });
    expect((await listModifierGroups(admin.db, admin.companyId)).find((g) => g.id === maelk.id)!.defaultOptionId).toBe(havre.id);
    await postOk(port, '/tilvalgsgruppe/standard', { id: maelk.id, optionId: '' });
    expect((await listModifierGroups(admin.db, admin.companyId)).find((g) => g.id === maelk.id)!.defaultOptionId).toBeNull();
  });

  it('size values: rename + short label, add a value with its price, archive and restore', async () => {
    const latte = productIdByName(await getOk(port, '/'), 'Varm kakao');
    const axis = (await getProduct(admin.db, admin.companyId, latte)).axes[0]!;
    const lille = axis.values.find((v) => v.name === 'Lille')!;
    await postOk(port, '/akse/vaerdi/gem', { id: lille.id, productId: latte, name: 'Lille', shortLabel: 'L' });
    expect((await getProduct(admin.db, admin.companyId, latte)).axes[0]!.values.find((v) => v.id === lille.id)!.shortLabel).toBe('L');

    await postOk(port, '/akse/vaerdi/opret', { axisId: axis.id, productId: latte, name: 'Mellem', price: '39' });
    const after = await getProduct(admin.db, admin.companyId, latte);
    const mellem = after.axes[0]!.values.find((v) => v.name === 'Mellem')!;
    expect(after.variants.find((v) => v.axisValueIds[0] === mellem.id)!.priceInclMinor).toBe(3900n);

    await postOk(port, '/akse/vaerdi/arkiver', { id: mellem.id, productId: latte });
    expect(await getOk(port, `/vare?id=${latte}`)).toContain('aria-label="Gendan Mellem"');
    await postOk(port, '/akse/vaerdi/gendan', { id: mellem.id, productId: latte });
    expect((await getProduct(admin.db, admin.companyId, latte)).axes[0]!.values.find((v) => v.id === mellem.id)!.archivedAt).toBeNull();

    const missingPrice = await postForm(port, '/akse/vaerdi/opret', { axisId: axis.id, productId: latte, name: 'Kæmpe', price: '' });
    expect(missingPrice.status).toBe(400);
    expect(missingPrice.body).toContain('Prisen skal være et beløb i kroner');
  });

  it('a variant price table: one bad price refuses the whole form and saves nothing', async () => {
    const id = productIdByName(await getOk(port, '/'), 'Smoothie');
    const variants = (await getProduct(admin.db, admin.companyId, id)).variants.filter((v) => v.archivedAt === null);
    expect(variants).toHaveLength(2);
    const res = await postForm(port, '/variant/priser', { productId: id, [`price.${variants[0]!.id}`]: '50', [`price.${variants[1]!.id}`]: 'halvtreds' });
    expect(res.status).toBe(400);
    expect(res.body).toContain('value="halvtreds"');
    expect(res.body).toContain('value="50"');
    const unchanged = (await getProduct(admin.db, admin.companyId, id)).variants.filter((v) => v.archivedAt === null).map((v) => v.priceInclMinor);
    expect(unchanged).toEqual(variants.map((v) => v.priceInclMinor));
  });

  it('SKUs are saved by the price form: set, swapped, refused whole on a clash, and cleared', async () => {
    const id = productIdByName(await getOk(port, '/'), 'Smoothie');
    const active = async (): Promise<{ id: string; sku: string | null; priceInclMinor: bigint }[]> =>
      (await getProduct(admin.db, admin.companyId, id)).variants.filter((v) => v.archivedAt === null);
    const [a, b] = await active();
    const save = (skuA: string, skuB: string, price = '50'): ReturnType<typeof postForm> =>
      postForm(port, '/variant/priser', {
        productId: id, [`price.${a!.id}`]: price, [`price.${b!.id}`]: price, [`sku.${a!.id}`]: skuA, [`sku.${b!.id}`]: skuB,
      });
    const skus = async (): Promise<(string | null)[]> => (await active()).map((v) => v.sku);

    expect((await save('sm-1', 'SM-2')).status).toBe(303);
    expect(await skus()).toEqual(['SM-1', 'SM-2']);
    expect(await getOk(port, `/vare?id=${id}`)).toContain(`name="sku.${a!.id}" value="SM-1"`);
    expect((await save('SM-2', 'SM-1')).status).toBe(303);
    expect(await skus()).toEqual(['SM-2', 'SM-1']);

    const twice = await save('SM-9', 'sm-9', '60');
    expect(twice.status).toBe(400);
    expect(twice.body).toContain('Koden står ved mere end én variant.');
    const bad = await save('SM 9', 'SM-1', '60');
    expect(bad.status).toBe(400);
    expect(bad.body).toContain('uden mellemrum');
    const other = productIdByName(await getOk(port, '/'), 'Cappuccino');
    const otherVariant = (await getProduct(admin.db, admin.companyId, other)).variants.find((v) => v.archivedAt === null)!;
    expect((await postForm(port, '/variant/priser', { productId: other, [`sku.${otherVariant.id}`]: 'CAP' })).status).toBe(303);
    const taken = await save('SM-3', 'cap', '60');
    expect(taken.status).toBe(400);
    expect(taken.body).toContain('SKU CAP bruges allerede på Cappuccino.');
    // The refusal sits on b's SKU field, and only there.
    const refused = [...taken.body.matchAll(/<input[^>]*aria-invalid="true"[^>]*>/g)].map((m) => /name="([^"]+)"/.exec(m[0])?.[1]);
    expect(refused).toEqual([`sku.${b!.id}`]);
    // Nothing from the three refused forms was saved, prices included.
    expect(await skus()).toEqual(['SM-2', 'SM-1']);
    expect((await active()).map((v) => v.priceInclMinor)).toEqual([5000n, 5000n]);

    // A form without SKU fields leaves them alone; empty fields clear them.
    expect((await postForm(port, '/variant/priser', { productId: id, [`price.${a!.id}`]: '50' })).status).toBe(303);
    expect(await skus()).toEqual(['SM-2', 'SM-1']);
    expect((await save('', '')).status).toBe(303);
    expect(await skus()).toEqual([null, null]);
  });
});

describe('tilvalgsgrupper (UA-1, UA-3, AC-30, AC-35)', () => {
  it('raw min/max appear only under "Avanceret"', async () => {
    const page = await getOk(port, '/tilvalgsgruppe/liste');
    const details = page.indexOf('<details class="advanced"');
    const end = page.indexOf('</details>', details);
    expect(details).toBeGreaterThan(0);
    expect(page.slice(details, end)).toContain('<summary>Avanceret</summary>');
    for (const name of ['name="min"', 'name="max"']) {
      const at = page.indexOf(name);
      expect(at, name).toBeGreaterThan(details);
      expect(at, name).toBeLessThan(end);
      expect(page.indexOf(name, end), `${name} outside Avanceret`).toBe(-1);
    }
    for (const label of ['Vælg præcis én', 'Vælg op til N', 'Valgfri, så mange de vil', 'Fravalg (vises som &quot;Uden …&quot;)']) expect(page).toContain(label);
  });

  it('a group created inline on one product is attached there AND offered on the next product (UA-3)', async () => {
    const overview = await getOk(port, '/');
    const first = productIdByName(overview, 'Flat white');
    const next = productIdByName(overview, 'Americano');
    await postOk(port, '/tilvalgsgruppe/opret', { productId: first, name: 'Sirup', preset: 'upto', upTo: '2', optionName: ['Vanilje', 'Hasselnød'], optionDelta: ['4', '4,00'] });
    const firstPage = textOf(await getOk(port, `/vare?id=${first}`));
    expect(firstPage).toContain('Sirup Vælg op til 2 Vanilje +4,00 kr, Hasselnød +4,00 kr');
    const nextPage = await getOk(port, `/vare?id=${next}`);
    const sirup = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.name === 'Sirup')!;
    expect(nextPage).toMatch(new RegExp(`<option value="${sirup.id}">Sirup · Vælg op til 2 · Vanilje \\+4,00 kr, Hasselnød \\+4,00 kr · bruges på 1 vare</option>`)); // U-C8: usage count
    await postOk(port, '/vare/tilvalgsgruppe/tilknyt', { productId: next, groupId: sirup.id });
    expect(textOf(await getOk(port, `/vare?id=${next}`))).toContain('Sirup Vælg op til 2');
    await postOk(port, '/vare/tilvalgsgruppe/fjern', { productId: next, groupId: sirup.id });
    expect(textOf(await getOk(port, `/vare?id=${next}`))).toContain('Varen har ingen tilvalg.');
  });

  it('Fravalg creates a removal group 0/∞ with every price 0,00 (typed prices ignored); its page has no price input and no preset to change', async () => {
    const loc = await postOk(port, '/tilvalgsgruppe/opret', { name: 'Uden ekstra', preset: 'removal', optionName: ['Agurk', 'Ost'], optionDelta: ['5', ''] });
    const group = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.name === 'Uden ekstra')!;
    expect(loc).toBe(`/tilvalgsgruppe?id=${group.id}&besked=gruppe`);
    expect(group.presentation).toBe('removal');
    expect(group.rule).toEqual({ min: 0, max: null });
    expect(group.options.map((o) => o.deltaInclMinor)).toEqual([0n, 0n]);
    const page = await getOk(port, loc);
    expect(page).not.toMatch(/name="delta"/);
    expect(page).not.toMatch(/name="preset"/);
    expect(page).toContain('Fravalgsgruppe: står som &quot;Uden …&quot; på bonen');
    // Saving the group never turns it back: the route reads no preset for a removal group.
    await postOk(port, '/tilvalgsgruppe/gem', { id: group.id, name: 'Uden ekstra', preset: 'one' });
    const again = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.id === group.id)!;
    expect([again.presentation, again.rule]).toEqual(['removal', { min: 0, max: null }]);
    // There is no route that sets presentation (D-381).
    expect(ROUTES.map((r) => r.path).filter((p) => /praesent|presentation|fravalg/i.test(p))).toEqual([]);
  });

  it('options: name, price, short label and Kan sælges in one form; add, archive (with Danish refusal), restore', async () => {
    const groups = await listModifierGroups(admin.db, admin.companyId);
    const ekstra = groups.find((g) => g.name === 'Ekstra')!;
    const shot = ekstra.options.find((o) => o.name === 'Ekstra shot')!;
    await postOk(port, '/tilvalg/gem', { id: shot.id, name: 'Ekstra shot', delta: '7', shortLabel: 'Shot' });
    const saved = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.id === ekstra.id)!.options.find((o) => o.id === shot.id)!;
    expect([saved.deltaInclMinor, saved.shortLabel, saved.available]).toEqual([700n, 'Shot', false]);
    await postOk(port, '/tilvalg/gem', { id: shot.id, name: 'Ekstra shot', delta: '7', shortLabel: 'Shot', available: 'ja' });

    await postOk(port, '/tilvalg/opret', { groupId: ekstra.id, name: 'Kanel', delta: '' });
    const kanel = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.id === ekstra.id)!.options.find((o) => o.name === 'Kanel')!;
    expect(kanel.deltaInclMinor).toBe(0n);
    await postOk(port, '/tilvalg/arkiver', { id: kanel.id });
    await postOk(port, '/tilvalg/gendan', { id: kanel.id });

    // A 1/1 group with one option left cannot lose it: the refusal is shown next to that option.
    const solo = await createModifierGroup(admin.db, admin.companyId, { name: 'Solo', rule: { min: 1, max: 1 }, options: [{ name: 'Eneste', deltaInclMinor: 0n }] });
    const refused = await postForm(port, '/tilvalg/arkiver', { id: solo.options[0]!.id });
    expect(refused.status).toBe(400);
    expect(refused.body).toMatch(/<p class="field-error" role="alert">Tilvalget kan ikke arkiveres/);
    expect(refused.body).toContain('value="Eneste"');
  });

  it('a group rule is edited as a preset, and a refused rule is explained in Danish', async () => {
    const solo = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.name === 'Solo')!;
    await postOk(port, '/tilvalgsgruppe/gem', { id: solo.id, name: 'Solo', preset: 'any' });
    expect((await listModifierGroups(admin.db, admin.companyId)).find((g) => g.id === solo.id)!.rule).toEqual({ min: 0, max: null });
    const res = await postForm(port, '/tilvalgsgruppe/gem', { id: solo.id, name: 'Solo', preset: 'advanced', min: '3', max: '' });
    expect(res.status).toBe(400);
    expect(res.body).toContain('Gruppen kræver mindst 3 valg, men har kun 1 aktive tilvalg.');
    expect(res.body).toMatch(/<details class="advanced" open>/);
  });
});

describe('AC-33 · the tile-limit warning (never a refusal)', () => {
  it('appears on the 13th active product of a category, on the overview and on the product page, and the save still succeeds', async () => {
    const category = await createCategory(admin.db, admin.companyId, { name: 'Tolv' });
    for (let i = 1; i <= 12; i += 1) await createProduct(admin.db, admin.companyId, { categoryId: category.id, name: `Vare ${i}`, priceInclMinor: 1000n });
    const warn = 'Kassen har plads til 12 varer pr. kategori. Tolv har 13.';
    expect(await getOk(port, '/')).not.toContain('Tolv har 12');
    const loc = await postOk(port, '/vare/opret', { name: 'Vare 13', categoryId: category.id, price: '10' });
    expect(await getOk(port, loc)).toContain(warn);
    expect(await getOk(port, '/')).toContain(warn);
    expect(await getOk(port, `/kategori?id=${category.id}`)).toContain(warn);
    expect(await getOk(port, '/forhaandsvisning')).toContain(warn);
  });
});

describe('categories (AC-1, AC-27)', () => {
  it('name + short label, move, archive (gone from the overview, listed with Gendan), restore', async () => {
    const category = await createCategory(admin.db, admin.companyId, { name: 'Sæsonens specialiteter' });
    expect(await getOk(port, `/kategori?id=${category.id}`)).toContain('Navnet er længere end 12 tegn');
    await postOk(port, '/kategori/gem', { id: category.id, name: 'Sæsonens specialiteter', shortLabel: 'Sæson' });
    expect((await listCategories(admin.db, admin.companyId)).find((c) => c.id === category.id)!.shortLabel).toBe('Sæson');
    const before = (await listCategories(admin.db, admin.companyId)).map((c) => c.id);
    await postOk(port, '/kategori/flyt', { id: category.id, retning: 'op' });
    const after = (await listCategories(admin.db, admin.companyId)).map((c) => c.id);
    expect(after.indexOf(category.id)).toBe(before.indexOf(category.id) - 1);

    expect(await postOk(port, '/kategori/arkiver', { id: category.id })).toBe('/?besked=arkiveret');
    const overview = await getOk(port, '/');
    expect(overview).not.toContain(`<h2 id="kat-${category.id}">`);
    expect(overview).toContain('aria-label="Gendan Sæsonens specialiteter"');
    await postOk(port, '/kategori/gendan', { id: category.id });
    expect(await getOk(port, '/')).toContain(`<h2 id="kat-${category.id}">`);
  });

  it('product order: "Ned" moves a product one place in the till order; archive and restore a product', async () => {
    const kage = (await listCategories(admin.db, admin.companyId)).find((c) => c.name === 'Kage')!;
    const before = (await listProducts(admin.db, admin.companyId, { categoryId: kage.id })).map((p) => p.id);
    await postOk(port, '/vare/flyt', { id: before[0]!, retning: 'ned' });
    const after = (await listProducts(admin.db, admin.companyId, { categoryId: kage.id })).map((p) => p.id);
    expect(after.slice(0, 2)).toEqual([before[1], before[0]]);

    const loc = await postOk(port, '/vare/arkiver', { id: before[0]! });
    expect(loc).toBe(`/kategori?id=${kage.id}&besked=arkiveret`);
    expect(await getOk(port, loc)).toContain(`aria-label="Gendan`);
    await postOk(port, '/vare/gendan', { id: before[0]! });
    expect((await getProduct(admin.db, admin.companyId, before[0]!)).archivedAt).toBeNull();
  });
});

describe('AC-20 kept · escaping on every page, names AND short labels, element AND attribute context', () => {
  const ELEMENT = '<script>alert(1)</script>';
  const ATTRIBUTE = '" autofocus onfocus=alert(1) x="';
  // Short labels are at most 12/14 characters, and HTML-like text is not receipt-forbidden (U-C7 verifier).
  const SHORT_ELEMENT = '<script>';
  const SHORT_ATTRIBUTE = '" onfocus=x';
  const SHORT_MIXED = `<b>&'"`;

  it('hostile names and short labels on a category, a product, a size value, a group and an option render inert everywhere', async () => {
    const category = await createCategory(admin.db, admin.companyId, { name: ELEMENT });
    await setCategoryShortLabel(admin.db, admin.companyId, category.id, SHORT_ATTRIBUTE);
    const { productId } = await createProduct(admin.db, admin.companyId, { categoryId: category.id, name: ATTRIBUTE, priceInclMinor: 1000n });
    await setProductShortLabel(admin.db, admin.companyId, productId, SHORT_ELEMENT);
    const axis = await addAxis(admin.db, admin.companyId, productId, { name: ELEMENT, values: [ATTRIBUTE.slice(0, 30), 'B'] });
    await setAxisValueShortLabel(admin.db, admin.companyId, axis.values[0]!.id, SHORT_MIXED);
    const group = await createModifierGroup(admin.db, admin.companyId, { name: ATTRIBUTE, rule: { min: 1, max: 1 }, options: [{ name: ELEMENT, deltaInclMinor: 0n }] });
    await setOptionShortLabel(admin.db, admin.companyId, group.options[0]!.id, SHORT_ATTRIBUTE);
    await postOk(port, '/vare/tilvalgsgruppe/tilknyt', { productId, groupId: group.id });

    const pages = [
      '/',
      `/kategori?id=${category.id}`,
      `/vare?id=${productId}`,
      '/vare/ny',
      '/tilvalgsgruppe/liste',
      `/tilvalgsgruppe?id=${group.id}`,
      '/forhaandsvisning',
    ];
    for (const path of pages) {
      const body = await getOk(port, path);
      for (const hostile of [ELEMENT, ATTRIBUTE, SHORT_ELEMENT, SHORT_ATTRIBUTE, SHORT_MIXED, ATTRIBUTE.slice(0, 30)]) {
        expect(body.includes(hostile), `${path} carries raw ${hostile}`).toBe(false);
      }
      expect(body, path).not.toMatch(/<script/i);
      expect(body, path).not.toMatch(/<b>&/);
      // No attribute escaped its quotes: every onfocus/autofocus text sits inside an escaped value.
      expect(body, path).not.toMatch(/"\s*(?:autofocus\s+)?onfocus=/);
    }
    // The values do arrive, escaped, in attribute context (lossless) and element context.
    const productPage = await getOk(port, `/vare?id=${productId}`);
    expect(productPage).toContain('value="&quot; autofocus onfocus=alert(1) x=&quot;"');
    expect(productPage).toContain('value="&lt;script&gt;"');
    expect(productPage).toContain('value="&lt;b&gt;&amp;&#39;&quot;"');
    const preview = await getOk(port, '/forhaandsvisning');
    expect(preview).toContain('<span class="tile-label">&lt;script&gt;</span>');
    expect(preview).toContain('&quot; onfocus=x');
  });
});

describe('U-C6 security review fixes (F1–F7)', () => {
  it('F1 · an option renamed to blanks WITH a price change is refused whole: 400, and the price is not changed', async () => {
    const ekstra = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.name === 'Ekstra')!;
    const option = ekstra.options.find((o) => o.name === 'Vaniljesirup')!;
    const res = await postForm(port, '/tilvalg/gem', { id: option.id, name: '   ', delta: '9', shortLabel: 'Van', available: 'ja' });
    expect(res.status).toBe(400);
    expect(res.body).toContain('Intet er gemt. Ret det markerede felt, og prøv igen.');
    expect(res.body).toContain('Navnet må ikke være tomt.');
    const after = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.id === ekstra.id)!.options.find((o) => o.id === option.id)!;
    expect([after.name, after.deltaInclMinor, after.shortLabel]).toEqual([option.name, option.deltaInclMinor, option.shortLabel]);
  });

  it('F1 · a duplicate size-value rename WITH a short-label change saves neither, and the summary says nothing was saved', async () => {
    const id = productIdByName(await getOk(port, '/'), 'Americano');
    const axis = (await getProduct(admin.db, admin.companyId, id)).axes[0]!;
    const lille = axis.values.find((v) => v.name === 'Lille')!;
    // The short label is valid; the duplicate name is found only by the service, inside the transaction.
    const res = await postForm(port, '/akse/vaerdi/gem', { id: lille.id, productId: id, shortLabel: 'Lil', name: 'Stor' });
    expect(res.status).toBe(400);
    expect(res.body).toContain('Intet er gemt. Ret det markerede felt, og prøv igen.');
    expect(res.body).toContain('findes allerede på denne egenskab');
    const after = (await getProduct(admin.db, admin.companyId, id)).axes[0]!.values.find((v) => v.id === lille.id)!;
    expect([after.name, after.shortLabel]).toEqual(['Lille', lille.shortLabel]);
    // The form shows what was POSTED (so the owner can correct it); the summary says none was saved.
    expect(res.body).toContain('value="Lil"');
  });

  it('F1 · a category name refused after a valid short label saves neither', async () => {
    const category = await createCategory(admin.db, admin.companyId, { name: 'Atomisk' });
    const res = await postForm(port, '/kategori/gem', { id: category.id, name: 'x'.repeat(81), shortLabel: 'Atom' });
    expect(res.status).toBe(400);
    const after = (await listCategories(admin.db, admin.companyId)).find((c) => c.id === category.id)!;
    expect([after.name, after.shortLabel]).toEqual(['Atomisk', null]);
  });

  it('F2 · inline create-and-attach whose attach fails: 303 to the NEW group with a plain message, not a re-filled form', async () => {
    const category = await createCategory(admin.db, admin.companyId, { name: 'Arkivtest' });
    const { productId } = await createProduct(admin.db, admin.companyId, { categoryId: category.id, name: 'Arkiveret vare', priceInclMinor: 1000n });
    await postOk(port, '/vare/arkiver', { id: productId });
    const res = await postForm(port, '/tilvalgsgruppe/opret', { productId, name: 'Forældreløs', preset: 'any', optionName: ['A'], optionDelta: [''] });
    expect(res.status).toBe(303);
    const group = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.name === 'Forældreløs')!;
    expect(res.headers.location).toBe(`/tilvalgsgruppe?id=${group.id}&besked=gruppeIkkeTilknyttet`);
    expect(await getOk(port, res.headers.location!)).toContain('Gruppen er oprettet, men ikke tilknyttet varen.');
  });

  it('F3 · a refused axis name and a refused group name land on their own name fields', async () => {
    const id = productIdByName(await getOk(port, '/'), 'Te');
    const axis = await postForm(port, '/akse/opret', { productId: id, name: 'Stør\u0007relse', value: ['Lille', 'Stor'] });
    expect(axis.status).toBe(400);
    expect(axis.body).toMatch(/<p class="field-error" id="axis-new-name-error">Navnet indeholder et tegn/);
    expect((await getProduct(admin.db, admin.companyId, id)).axes).toEqual([]);

    const group = await postForm(port, '/tilvalgsgruppe/opret', { name: '   ', preset: 'any', optionName: ['A'], optionDelta: [''] });
    expect(group.status).toBe(400);
    expect(group.body).toMatch(/<p class="field-error" id="group-new-name-error">Navnet må ikke være tomt\.<\/p>/);
  });

  it('F4 · hostile input posted into a REFUSED write comes back escaped in attribute and element context', async () => {
    const ATTRIBUTE = '" autofocus onfocus=alert(1) x="';
    const ELEMENT = '<script>alert(1)</script>';
    const categoryId = (await listCategories(admin.db, admin.companyId))[0]!.id;
    const res = await postForm(port, '/vare/opret', { name: ATTRIBUTE, categoryId, price: ELEMENT });
    expect(res.status).toBe(400);
    expect(res.body).toContain('value="&quot; autofocus onfocus=alert(1) x=&quot;"');
    expect(res.body).toContain('value="&lt;script&gt;alert(1)&lt;/script&gt;"');
    expect(res.body.includes(ATTRIBUTE)).toBe(false);
    expect(res.body).not.toMatch(/<script/i);
    const group = await postForm(port, '/tilvalgsgruppe/opret', { name: ATTRIBUTE, preset: 'upto', upTo: ELEMENT, optionName: [ELEMENT], optionDelta: [ATTRIBUTE] });
    expect(group.status).toBe(400);
    expect(group.body.includes(ATTRIBUTE)).toBe(false);
    expect(group.body).not.toMatch(/<script/i);
  });

  it('F4 · EVERY write route in ROUTES refuses a POST with no Origin (403), and writes nothing', async () => {
    const writes = ROUTES.filter((r) => r.kind === 'write');
    expect(writes.length).toBe(31);
    const before = await getOk(port, '/');
    for (const route of writes) {
      const res = await send({ port, method: 'POST', path: route.path, contentType: 'application/x-www-form-urlencoded', body: 'name=Uden+origin' });
      expect(res.status, route.path).toBe(403);
    }
    expect(await getOk(port, '/')).toBe(before);

    // Positive control (review N3): the same POST WITH the admin's own Origin passes the guard. It may
    // then be refused by the route (400/404 for a missing id), but never 403.
    for (const route of writes) {
      const res = await send({ port, method: 'POST', path: route.path, origin: `http://127.0.0.1:${port}`, contentType: 'application/x-www-form-urlencoded', body: 'name=Uden+origin' });
      expect(res.status, route.path).not.toBe(403);
    }
  });

  it('N2 · the copied name bounds match the service: a 41-character axis name and an 81-character group name are refused ON the name field', async () => {
    const id = productIdByName(await getOk(port, '/'), 'Cola');
    const ok = await postForm(port, '/akse/opret', { productId: id, name: 'a'.repeat(40), value: ['Lille', 'Stor'] });
    expect(ok.status).toBe(303);
    const id2 = productIdByName(await getOk(port, '/'), 'Danskvand');
    const axis = await postForm(port, '/akse/opret', { productId: id2, name: 'a'.repeat(41), value: ['Lille', 'Stor'] });
    expect(axis.status).toBe(400);
    expect(axis.body).toMatch(/<p class="field-error" id="axis-new-name-error">Navnet må højst være 40 tegn langt\.<\/p>/);

    const group = await postForm(port, '/tilvalgsgruppe/opret', { name: 'g'.repeat(81), preset: 'any', optionName: ['A'], optionDelta: [''] });
    expect(group.status).toBe(400);
    expect(group.body).toMatch(/<p class="field-error" id="group-new-name-error">Navnet må højst være 80 tegn langt\.<\/p>/);
    expect(await postOk(port, '/tilvalgsgruppe/opret', { name: 'g'.repeat(80), preset: 'any', optionName: ['A'], optionDelta: [''] })).toMatch(/^\/tilvalgsgruppe\?id=/);
  });

  it('F5 · the preview link percent-encodes the id', () => {
    expect(urls.preview('a b#"x')).toBe('/forhaandsvisning#vare-a%20b%23%22x');
  });

  it('F6 · the product page says archived groups are not listed and where to restore them', async () => {
    const id = productIdByName(await getOk(port, '/'), 'Espresso');
    expect(await getOk(port, `/vare?id=${id}`)).toContain('Arkiverede tilvalgsgrupper vises ikke – gendan dem under Tilvalgsgrupper.');
  });

  it('F7 · every flash key is used by a redirect somewhere in the pages', () => {
    const dir = new URL('../../../apps/catalogue-admin/pages/', import.meta.url);
    const source = readdirSync(dir).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
    for (const key of Object.keys(T.flash)) expect(source, key).toContain(`'${key}'`);
  });
});
