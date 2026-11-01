/**
 * U-C8 — admin polish before the first KR1.3 owner session (D-389), through the real server.
 *
 *   #1 a new tilvalgsgruppe whose name an ACTIVE group has is held back with a Danish warning and two
 *      ways on (use it / "Opret alligevel"); the attach dropdown says how many products use each group;
 *   #2 the 2nd-axis form is open, not folded away, while the product has fewer than 3 axes;
 *   #3 a preview price that includes priced default options names them: "(med Havre +5,00 kr)";
 *   #4 a new category lands on its own page with "Kategorien er oprettet.";
 *   #5 a table wider than its card shows a scroll cue (CSS only);
 *   #6 price fields: `autocomplete="off"`, and still no script or inline handler anywhere.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ADMIN_CSS } from '../../../apps/catalogue-admin/admin-css';
import type { AdminInstance } from '../../../apps/catalogue-admin/boot';
import { escapeHtml } from '../../../apps/catalogue-admin/html';
import { T } from '../../../apps/catalogue-admin/text-da';
import {
  addAxis,
  archiveModifierGroup,
  attachModifierGroup,
  createModifierGroup,
  createProduct,
  getTillView,
  listCategories,
  listModifierGroups,
  setDefaultModifierOption,
} from '../../../src/catalogue/index';
import { getOk, idFromLocation, postForm, postOk, previewPanel, previewTile, productIdByName, escapeRe } from './pages-support';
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

const blankRows = (first: string): string[] => [first, '', '', '', '', ''];
const groupCount = async (): Promise<number> => (await listModifierGroups(admin.db, admin.companyId)).length;
const groupIdByName = async (name: string): Promise<string> => {
  const found = (await listModifierGroups(admin.db, admin.companyId)).find((g) => g.name === name);
  expect(found, name).toBeDefined();
  return found!.id;
};
async function usageCount(groupId: string): Promise<number> {
  const till = await getTillView(admin.db, admin.companyId);
  return till.categories.flatMap((c) => c.products).filter((p) => p.modifierGroups.some((g) => g.groupId === groupId)).length;
}
/**
 * Review F1: Enter in a text field clicks the form's FIRST submit button. In the re-rendered create
 * form that must be the primary one: no `formaction` (attach) and no `opretAlligevel` (duplicate).
 */
function firstSubmitOfCreateForm(body: string): string {
  const start = body.indexOf('<form method="post" action="/tilvalgsgruppe/opret"');
  expect(start, 'the create form').toBeGreaterThan(0);
  const formHtml = body.slice(start, body.indexOf('</form>', start));
  const first = /<button type="submit"[^>]*>[^<]*<\/button>/.exec(formHtml)?.[0] ?? '';
  expect(first).not.toContain('formaction');
  expect(first).not.toContain('opretAlligevel');
  expect(first).not.toContain('name=');
  return first;
}

async function productId(name: string): Promise<string> {
  return productIdByName(await getOk(port, '/'), name);
}

describe('U-C8 #1 · duplicate tilvalgsgruppe names are not created silently', () => {
  it('group list: "  mælk " (other case, extra spaces) is held back (400), nothing is written, the form keeps what was typed', async () => {
    const maelk = await groupIdByName('Mælk');
    const before = await groupCount();
    const res = await postForm(port, '/tilvalgsgruppe/opret', { name: '  mælk ', preset: 'one', optionName: blankRows('Mandel'), optionDelta: blankRows('4') });
    expect(res.status).toBe(400);
    expect(await groupCount()).toBe(before);
    expect(res.body).toContain(escapeHtml(T.duplicateGroup('Mælk')));
    expect(res.body).toContain('Der findes allerede en tilvalgsgruppe ved navn Mælk — brug den, eller opret alligevel.');
    expect(res.body).toMatch(/class="warning duplicate-warning" role="alert"/);
    // Review F2: what the existing group holds, so the owner can tell whether it is the one she wants.
    expect(res.body).toContain('<p class="duplicate-contents">Den eksisterende: Vælg præcis én · Sødmælk (gratis), Havre +5,00 kr, Soja +5,00 kr.</p>');
    // Review F1: Enter still means the primary submit, never "Opret alligevel".
    expect(firstSubmitOfCreateForm(res.body)).toBe(`<button type="submit">${T.createGroup}</button>`);
    // "Brug den" on the list page opens the existing group; "Opret alligevel" confirms THIS name.
    expect(res.body).toContain(`<a class="button-secondary" href="/tilvalgsgruppe?id=${maelk}">${T.openExistingGroup}</a>`);
    expect(res.body).toContain(`name="opretAlligevel" value="mælk">${T.createAnyway}</button>`);
    expect(res.body).toContain('value="Mandel"');
    expect(res.body).toMatch(/value="one" required checked/);
    // No error summary: nothing is WRONG with the input, it is a question.
    expect(res.body).not.toContain(T.formErrorSummary);
  });

  it('"Opret alligevel" creates it (303 to the new group); the count goes up by exactly one', async () => {
    const before = await groupCount();
    const location = await postOk(port, '/tilvalgsgruppe/opret', {
      name: '  mælk ',
      preset: 'one',
      optionName: blankRows('Mandel'),
      optionDelta: blankRows('4'),
      opretAlligevel: 'mælk',
    });
    expect(location).toMatch(/^\/tilvalgsgruppe\?id=[0-9a-f-]{36}&besked=gruppe$/);
    expect(await groupCount()).toBe(before + 1);
  });

  it('the confirmation covers only the name it confirmed: changed to another taken name, it warns again', async () => {
    const before = await groupCount();
    const res = await postForm(port, '/tilvalgsgruppe/opret', { name: 'EKSTRA', preset: 'any', opretAlligevel: 'mælk' });
    expect(res.status).toBe(400);
    expect(res.body).toContain(escapeHtml(T.duplicateGroup('Ekstra')));
    expect(res.body).toContain('name="opretAlligevel" value="EKSTRA"');
    expect(await groupCount()).toBe(before);
  });

  it('an ARCHIVED group with the name does not warn; a fresh name does not warn', async () => {
    const old = await createModifierGroup(admin.db, admin.companyId, { name: 'Sirup gammel', rule: { min: 0, max: null }, options: [{ name: 'Hassel', deltaInclMinor: 500n }] });
    await archiveModifierGroup(admin.db, admin.companyId, old.id);
    await postOk(port, '/tilvalgsgruppe/opret', { name: 'sirup gammel', preset: 'any', optionName: blankRows('Hassel'), optionDelta: blankRows('5') });
    await postOk(port, '/tilvalgsgruppe/opret', { name: 'Topping', preset: 'any', optionName: blankRows('Flødeskum'), optionDelta: blankRows('6') });
  });

  it('product page: the inline form warns too, and "Brug den eksisterende" attaches the existing group from the same form', async () => {
    const maelk = await groupIdByName('Mælk');
    const espresso = await productId('Espresso');
    const before = await groupCount();
    const fields = { productId: espresso, name: 'MÆLK', preset: 'one', optionName: blankRows('Havre'), optionDelta: blankRows('5') };
    const res = await postForm(port, '/tilvalgsgruppe/opret', fields);
    expect(res.status).toBe(400);
    expect(await groupCount()).toBe(before);
    expect(res.body).toContain(escapeHtml(T.duplicateGroup('Mælk')));
    // The inline create form stays open, and the "use it" button posts THIS form to the attach route.
    expect(res.body).toMatch(/<details class="subcard" open>/);
    // Review F1: Enter is the primary "Opret og tilføj til varen", never the attach (formaction) button.
    expect(firstSubmitOfCreateForm(res.body)).toBe(`<button type="submit">${T.createGroupAndAttach}</button>`);
    expect(res.body).toContain(escapeHtml(T.duplicateContents('Vælg præcis én', 'Sødmælk (gratis), Havre +5,00 kr, Soja +5,00 kr')));
    expect(res.body).toContain(
      `<button type="submit" class="button-secondary" formaction="/vare/tilvalgsgruppe/tilknyt" formnovalidate name="groupId" value="${maelk}">${T.useExistingGroup}</button>`,
    );
    // What the browser sends for that button: the whole form plus groupId, to the existing route.
    const attached = await postOk(port, '/vare/tilvalgsgruppe/tilknyt', { ...fields, groupId: maelk });
    expect(attached).toBe(`/vare?id=${espresso}&besked=tilknyttet`);
    expect(await groupCount()).toBe(before);
    const till = await getTillView(admin.db, admin.companyId);
    const tillEspresso = till.categories.flatMap((c) => c.products).find((p) => p.productId === espresso);
    expect(tillEspresso?.modifierGroups.map((g) => g.groupId)).toContain(maelk);

    // Once it is on the product, it cannot be attached again: the warning says so instead.
    const again = await postForm(port, '/tilvalgsgruppe/opret', fields);
    expect(again.status).toBe(400);
    expect(again.body).toContain(T.duplicateAlreadyOnProduct);
    expect(again.body).not.toContain('formaction=');
    expect(again.body).toContain(`name="opretAlligevel" value="MÆLK">${T.createAnyway}</button>`);
    expect(firstSubmitOfCreateForm(again.body)).toBe(`<button type="submit">${T.createGroupAndAttach}</button>`);
  });

  it('hostile names are escaped inside the warning text and in the confirm button\'s value', async () => {
    const hostile = `<img src=x onerror=alert(1)>"q'`;
    const hostileOption = `<b onmouseover=x>"o'`;
    await createModifierGroup(admin.db, admin.companyId, { name: hostile, rule: { min: 0, max: null }, options: [{ name: hostileOption, deltaInclMinor: 0n }] });
    const res = await postForm(port, '/tilvalgsgruppe/opret', { name: hostile, preset: 'any' });
    expect(res.status).toBe(400);
    expect(res.body).not.toContain('<img src=x');
    expect(res.body).not.toMatch(/"q'/);
    expect(res.body).toContain(escapeHtml(T.duplicateGroup(hostile)));
    expect(res.body).toContain(`name="opretAlligevel" value="${escapeHtml(hostile)}"`);
    // The existing group's contents (F2) are escaped too: its option name is owner data.
    expect(res.body).not.toContain('<b onmouseover');
    expect(res.body).toContain(`<p class="duplicate-contents">${escapeHtml(T.duplicateContents(T.ruleText(0, null), `${hostileOption} (${T.free})`))}</p>`);
    expect(firstSubmitOfCreateForm(res.body)).toBe(`<button type="submit">${T.createGroup}</button>`);
  });
});

describe('U-C8 #1 · how many products use each group', () => {
  it('the attach dropdown says "bruges på N varer" per group, N from the till; the group list says the same', async () => {
    const te = await productId('Te');
    const page = await getOk(port, `/vare?id=${te}`);
    for (const name of ['Mælk', 'Ekstra']) {
      const id = await groupIdByName(name);
      const n = await usageCount(id);
      expect(n, name).toBeGreaterThan(0);
      expect(page).toMatch(new RegExp(`<option value="${id}">${escapeRe(name)} · [^<]* · ${escapeRe(T.usedOnInline(n))}</option>`));
    }
    const maelk = await groupIdByName('Mælk');
    const list = await getOk(port, '/tilvalgsgruppe/liste');
    const item = list.slice(list.indexOf(`href="/tilvalgsgruppe?id=${maelk}">Mælk</a>`), list.indexOf('</li>', list.indexOf(`href="/tilvalgsgruppe?id=${maelk}">Mælk</a>`)));
    expect(item).toContain(T.usedOn(await usageCount(maelk)));
    expect(T.usedOnInline(1)).toBe('bruges på 1 vare');
    expect(T.usedOnInline(3)).toBe('bruges på 3 varer');
  });
});

describe('U-C8 #2 · the next axis is in plain sight', () => {
  it('open (not a folded <details>) with 1 and 2 axes; gone at 3, with the limit said', async () => {
    const [category] = await listCategories(admin.db, admin.companyId);
    const { productId: id } = await createProduct(admin.db, admin.companyId, { categoryId: category!.id, name: 'Akse-prøve', priceInclMinor: 10000n, vatCode: '1' });
    const openForm = /<div class="subcard"><h3 id="sec-ny-egenskab">Tilføj endnu en egenskab<\/h3><form method="post" action="\/akse\/opret"/;
    await addAxis(admin.db, admin.companyId, id, { name: 'Størrelse', values: ['S', 'M'] });
    expect(await getOk(port, `/vare?id=${id}`)).toMatch(openForm);
    await addAxis(admin.db, admin.companyId, id, { name: 'Farve', values: ['Sort', 'Hvid'] });
    expect(await getOk(port, `/vare?id=${id}`)).toMatch(openForm);
    await addAxis(admin.db, admin.companyId, id, { name: 'Pasform', values: ['Slim', 'Regular'] });
    const full = await getOk(port, `/vare?id=${id}`);
    expect(full).not.toContain('action="/akse/opret"');
    expect(full).toContain(T.axisLimitReached);
  });
});

describe('U-C8 #3 · a price that includes priced defaults says which', () => {
  it('tile and panel: "40,00 kr (med Havre +5,00 kr)"; a free default (Sødmælk) is not named', async () => {
    const [category] = await listCategories(admin.db, admin.companyId);
    const { productId: id } = await createProduct(admin.db, admin.companyId, { categoryId: category!.id, name: 'Havrelatte', priceInclMinor: 3500n, vatCode: '1' });
    const group = await createModifierGroup(admin.db, admin.companyId, {
      name: 'Mælketype',
      rule: { min: 1, max: 1 },
      options: [{ name: 'Sødmælk', deltaInclMinor: 0n }, { name: 'Havre', deltaInclMinor: 500n }],
    });
    await setDefaultModifierOption(admin.db, admin.companyId, group.id, group.options.find((o) => o.name === 'Havre')!.id);
    await attachModifierGroup(admin.db, admin.companyId, id, group.id);

    const preview = await getOk(port, '/forhaandsvisning');
    const tile = previewTile(preview, id);
    expect(tile).toContain('40,00 kr <span class="tile-included">(med Havre +5,00 kr)</span>');
    expect(previewPanel(preview, id)).toContain('<span class="till-included">(med Havre +5,00 kr)</span>');
    // The named cue replaces the vaguer "Med standardvalgene" (kept where nothing priced is included).
    expect(previewPanel(preview, id)).not.toContain(T.previewBaseNote);

    // Cappuccino's default is Sødmælk (free): the price is the variant's own, nothing to explain.
    const cappuccino = await productId('Cappuccino');
    expect(previewTile(preview, cappuccino)).not.toContain('tile-included');
    expect(previewPanel(preview, cappuccino)).not.toContain('till-included');
    expect(previewPanel(preview, cappuccino)).toContain(T.previewBaseNote);
  });
});

describe('U-C8 #4 · a new category is confirmed', () => {
  it('303 to the category\'s own page, which says "Kategorien er oprettet." and offers "Ny vare i …"', async () => {
    const location = await postOk(port, '/kategori/opret', { name: 'Gaver' });
    expect(location).toMatch(/^\/kategori\?id=[0-9a-f-]{36}&besked=kategori$/);
    const id = idFromLocation(location);
    const page = await getOk(port, location);
    expect(page).toContain(`<div class="flash" role="status"><p>${T.flash.kategori}</p>`);
    expect(T.flash.kategori).toBe('Kategorien er oprettet.');
    expect(page).toContain('<h1>Gaver</h1>');
    expect(page).toContain(`href="/vare/ny?kategori=${id}"`);
  });
});

describe('U-C8 #5 · scroll cue on tables wider than their card', () => {
  it('the table wrapper carries scroll shadows (local covers over scroll shades), in light and dark', () => {
    const rule = /\.table-scroll \{[^}]*\}/.exec(ADMIN_CSS)?.[0] ?? '';
    expect(rule).toContain('overflow-x: auto');
    expect(rule.match(/no-repeat local/g)).toHaveLength(2);
    expect(rule.match(/no-repeat scroll/g)).toHaveLength(2);
    expect(rule).toContain('var(--scroll-shade)');
    expect(ADMIN_CSS.match(/--scroll-shade:/g)).toHaveLength(2);
  });
});

describe('U-C8 #6 · price fields, and still no script', () => {
  it('every price input says autocomplete="off"; no page carries a script or an inline on* handler', async () => {
    const cappuccino = await productId('Cappuccino');
    const pages = [await getOk(port, `/vare?id=${cappuccino}`), await getOk(port, '/vare/ny'), await getOk(port, '/tilvalgsgruppe/liste')];
    for (const page of pages) {
      for (const input of page.match(/<input[^>]*inputmode="decimal"[^>]*>/g) ?? []) expect(input).toContain('autocomplete="off"');
      // Inside a tag only: an escaped hostile NAME ("&lt;img … onerror=…") is text, not a handler.
      expect(page).not.toMatch(/<script|<[^>]*\son[a-z]+=/i);
    }
    expect(pages[0]).toMatch(/name="price\.[0-9a-f-]{36}" value="38,00" inputmode="decimal" autocomplete="off"/);
  });
});
