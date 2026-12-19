/**
 * U-C6 — AC-25 rehearsed in code: DISCOVERY §8's tasks T1–T4 walked through the REAL admin server.
 *
 * Every step is what an owner's click sends: a GET of the page they are on, the form POST it holds
 * (same-origin Origin, urlencoded), the 303 it answers, and the page the redirect lands on. Ids are
 * read from the rendered HTML or the `Location`, never from the service. Only T4's article-id check
 * reads `listArticles`, because the success key names article ids.
 *
 * This proves the tasks are COMPLETABLE in a few obvious steps. It does not prove owners can do them
 * unaided: KR1.3 stays unmeasured until the human runs the sessions (S-3).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AdminInstance } from '../../../apps/catalogue-admin/boot';
import { listArticles, listModifierGroups } from '../../../src/catalogue/index';
import {
  categoryIdByName,
  getOk,
  idFromLocation,
  postForm,
  postOk,
  previewPanel,
  previewTile,
  productIdByName,
  textOf,
} from './pages-support';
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

describe('KR1.3 tasks through the real admin (DISCOVERY §8)', () => {
  let chaiId: string;
  let cappuccinoId: string;

  it('T1 · "Tilføj en Chai latte under Varme drikke til 42 kr … mælk: sødmælk, havre +5, soja +5 — præcis én"', async () => {
    // 1. Start page → "Ny vare i Varme drikke".
    const overview = await getOk(port, '/');
    const varme = categoryIdByName(overview, 'Varme drikke');
    expect(overview).toContain(`href="/vare/ny?kategori=${varme}"`);
    const form = await getOk(port, `/vare/ny?kategori=${varme}`);
    expect(form).toContain(`<option value="${varme}" selected>Varme drikke</option>`);
    expect(form).toMatch(/<input type="radio" id="new-product-vat-1" name="vatCode" value="1" checked>/);

    // 2. Name + price (typed Danish-style), Moms left at its default → "Opret vare".
    const created = await postOk(port, '/vare/opret', { name: 'Chai latte', categoryId: varme, price: '42', vatCode: '1' });
    chaiId = idFromLocation(created);
    const productPage = await getOk(port, created);
    expect(productPage).toContain('Varen er oprettet.');

    // 3. Tilvalg section → "Opret en ny tilvalgsgruppe": Mælk, "Vælg præcis én", three options.
    expect(productPage).toContain('Opret en ny tilvalgsgruppe');
    const typed = {
      productId: chaiId,
      name: 'Mælk',
      preset: 'one',
      optionName: ['Sødmælk', 'Havre', 'Soja', '', '', ''],
      optionDelta: ['', '5', '5,00', '', '', ''],
    };
    // U-C8 (D-389 #1): Café Prøve already HAS a Mælk. The form comes back (nothing created) saying
    // so, with "Brug den eksisterende" — which posts the same form to the attach route — and
    // "Opret alligevel". She uses the existing one: the verifier's two-identical-Mælk case is gone.
    const warned = await postForm(port, '/tilvalgsgruppe/opret', typed);
    expect(warned.status).toBe(400);
    expect(warned.body).toContain('Der findes allerede en tilvalgsgruppe ved navn Mælk — brug den, eller opret alligevel.');
    const seedMaelk = /formaction="\/vare\/tilvalgsgruppe\/tilknyt" formnovalidate name="groupId" value="([0-9a-f-]{36})">Brug den eksisterende</.exec(warned.body)?.[1];
    expect(seedMaelk, 'the "use it" button names the existing Mælk').toBeDefined();
    const attached = await postOk(port, '/vare/tilvalgsgruppe/tilknyt', { ...typed, groupId: seedMaelk! });
    expect(attached).toBe(`/vare?id=${chaiId}&besked=tilknyttet`);

    // Success key, on the admin: right category, 42,00, Moms 25 %, group 1/1 with 0/5/5.
    const after = await getOk(port, attached);
    expect(after).toContain('<h1>Chai latte</h1>');
    expect(after).toContain('Kategori: Varme drikke · Moms 25 %');
    expect(after).toMatch(/value="42,00"/);
    expect(textOf(after)).toContain('Mælk Vælg præcis én Sødmælk (gratis), Havre +5,00 kr, Soja +5,00 kr');
  });

  it('T2 · "Cappuccino stiger fra 38 til 40 kr. Ret prisen."', async () => {
    const overview = await getOk(port, '/');
    cappuccinoId = productIdByName(overview, 'Cappuccino');
    const page = await getOk(port, `/vare?id=${cappuccinoId}`);
    const variant = /name="price\.([0-9a-f-]{36})" value="38,00"/.exec(page);
    expect(variant, 'Cappuccino shows one price field holding 38,00').not.toBeNull();
    expect(page).toContain('Gælder fra næste salg');

    const saved = await postOk(port, '/variant/priser', { productId: cappuccinoId, [`price.${variant![1]}`]: '40' });
    const after = await getOk(port, saved);
    expect(after).toContain('Ændringerne er gemt. En ny pris gælder fra næste salg.');
    expect(after).toContain('value="40,00"');
    expect(after).toContain(`href="/forhaandsvisning#vare-${cappuccinoId}"`);
  });

  it('T3 · "Vis mig, at baristaen kan se begge dele nu." — one click to the preview, both visible', async () => {
    const chaiPage = await getOk(port, `/vare?id=${chaiId}`);
    expect(chaiPage).toContain(`<a class="button" href="/forhaandsvisning#vare-${chaiId}">Se varen i kassen</a>`);
    const preview = await getOk(port, '/forhaandsvisning');

    const chaiTile = textOf(previewTile(preview, chaiId));
    expect(chaiTile).toContain('Chai latte');
    expect(chaiTile).toContain('42,00 kr');
    const chai = textOf(previewPanel(preview, chaiId));
    expect(chai).toContain('Moms 25 %');
    expect(chai).toContain('Mælk Vælg præcis én');
    expect(chai).toMatch(/Sødmælk gratis Standard/);
    expect(chai).toContain('Havre +5,00 kr');
    expect(chai).toContain('Soja +5,00 kr');

    expect(textOf(previewTile(preview, cappuccinoId))).toContain('40,00 kr');
    expect(textOf(previewPanel(preview, cappuccinoId))).toContain('40,00 kr');

    // The success key's group really is 1/1 with exactly 0/5/5. Since U-C8 T1 reuses the seed's Mælk
    // (the duplicate warning), so there is ONE Mælk, and it reads exactly that.
    const groups = (await listModifierGroups(admin.db, admin.companyId)).filter((g) => g.name === 'Mælk');
    expect(groups).toHaveLength(1);
    for (const g of groups) {
      expect(g.rule).toEqual({ min: 1, max: 1 });
      expect(g.options.map((o) => [o.name, o.deltaInclMinor])).toEqual([['Sødmælk', 0n], ['Havre', 500n], ['Soja', 500n]]);
    }
  });

  it('T4 · "Tilføj en T-shirt i S, M, L og farverne sort og hvid, 199 kr." — 6 variants, 6 article ids, visible', async () => {
    // A shop has no clothes category: "Ny kategori" on the start page.
    // U-C8 (D-389 #4): she lands on the new category's page, told it was created, one click from
    // "Ny vare i Tøj".
    const made = await postOk(port, '/kategori/opret', { name: 'Tøj' });
    expect(made).toMatch(/^\/kategori\?id=[0-9a-f-]{36}&besked=kategori$/);
    const categoryPage = await getOk(port, made);
    expect(categoryPage).toContain('Kategorien er oprettet.');
    const overview = await getOk(port, '/');
    const toj = categoryIdByName(overview, 'Tøj');
    expect(made).toContain(toj);
    expect(categoryPage).toContain(`href="/vare/ny?kategori=${toj}"`);

    const created = await postOk(port, '/vare/opret', { name: 'T-shirt', categoryId: toj, price: '199', vatCode: '1' });
    const tshirt = idFromLocation(created);
    const first = await getOk(port, created);
    expect(first).toContain('Tilføj størrelser/varianter');

    await postOk(port, '/akse/opret', { productId: tshirt, name: 'Størrelse', value: ['S', 'M', 'L', '', '', ''] });
    const second = await getOk(port, `/vare?id=${tshirt}`);
    expect(second).toContain('Tilføj endnu en egenskab');
    // U-C8 (D-389 #2): the 2nd-axis form is OPEN, not folded behind a <details> summary.
    expect(second).not.toMatch(/<summary>Tilføj endnu en egenskab<\/summary>/);
    expect(second).toMatch(/<h3 id="sec-ny-egenskab">Tilføj endnu en egenskab<\/h3><form method="post" action="\/akse\/opret"/);
    const final = await postOk(port, '/akse/opret', { productId: tshirt, name: 'Farve', value: ['Sort', 'Hvid', '', '', '', ''] });

    const page = await getOk(port, final);
    expect(page).toContain('Pris og SKU pr. variant');
    const rows = [...page.matchAll(/<td class="muted mono">(V[0-9a-f]{32})<\/td>/g)].map((m) => m[1]);
    expect(rows).toHaveLength(6);
    expect(new Set(rows).size).toBe(6);
    for (const label of ['S · Sort', 'S · Hvid', 'M · Sort', 'M · Hvid', 'L · Sort', 'L · Hvid']) expect(page).toContain(label);
    expect([...page.matchAll(/value="199,00"/g)]).toHaveLength(6);

    const articles = (await listArticles(admin.db, admin.companyId)).filter((a) => a.description.startsWith('T-shirt, '));
    expect(articles.filter((a) => !a.archived).map((a) => a.artId).sort()).toEqual([...rows].sort());

    const preview = await getOk(port, '/forhaandsvisning');
    const panel = previewPanel(preview, tshirt);
    expect([...panel.matchAll(/<td class="num">199,00 kr<\/td>/g)]).toHaveLength(6);
    expect(textOf(panel)).toContain('Størrelse S Standard M L');
    expect(textOf(panel)).toContain('Farve Sort Standard Hvid');
  });
});
