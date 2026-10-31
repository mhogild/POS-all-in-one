/**
 * U-C5 — AC-20: one `escapeHtml`, in element AND attribute context (D-167).
 *
 * Unit-level: all five of `& < > " '`, and the `html` template escapes every interpolation. End to end:
 * hostile product names stored through the real service render inert on the admin's real pages, in an
 * element (`<script>…`) and inside a double-quoted `value="…"` attribute (`" autofocus onfocus=…`).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AdminInstance } from '../../../apps/catalogue-admin/boot';
import { escapeHtml, html, isSafeHtml, layout } from '../../../apps/catalogue-admin/html';
import { productUrl } from '../../../apps/catalogue-admin/routes';
import { createProduct, listCategories } from '../../../src/catalogue/index';
import { expectHardened, post, send, bootSignedIn } from './http';

const ELEMENT_ATTACK = '<script>alert(1)</script>';
const ATTRIBUTE_ATTACK = '" autofocus onfocus=alert(1) x="';
const SINGLE_QUOTE_ATTACK = "' autofocus onfocus=alert(2) x='";

const unescape = (s: string): string =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

describe('escapeHtml', () => {
  it('escapes each of & < > " \'', () => {
    expect(escapeHtml('&')).toBe('&amp;');
    expect(escapeHtml('<')).toBe('&lt;');
    expect(escapeHtml('>')).toBe('&gt;');
    expect(escapeHtml('"')).toBe('&quot;');
    expect(escapeHtml("'")).toBe('&#39;');
  });

  it('escapes & first (no double decoding), leaves everything else alone, and round-trips', () => {
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
    expect(escapeHtml('Rødgrød med fløde, 42,00 kr')).toBe('Rødgrød med fløde, 42,00 kr');
    for (const s of [ELEMENT_ATTACK, ATTRIBUTE_ATTACK, SINGLE_QUOTE_ATTACK, `a&b<c>d"e'f`]) {
      expect(escapeHtml(s)).not.toMatch(/[<>"']/);
      expect(unescape(escapeHtml(s))).toBe(s);
    }
  });

  it('the html template escapes every interpolation, does not re-escape SafeHtml, and refuses non-text', () => {
    const inner = html`<b>${ELEMENT_ATTACK}</b>`;
    expect(inner.toString()).toBe('<b>&lt;script&gt;alert(1)&lt;/script&gt;</b>');
    expect(html`<i>${inner}</i>`.toString()).toBe('<i><b>&lt;script&gt;alert(1)&lt;/script&gt;</b></i>');
    expect(html`<input value="${ATTRIBUTE_ATTACK}">`.toString()).toBe('<input value="&quot; autofocus onfocus=alert(1) x=&quot;">');
    expect(html`${[ELEMENT_ATTACK, 42, 7n, null, undefined, false]}`.toString()).toBe('&lt;script&gt;alert(1)&lt;/script&gt;427');
    expect(() => html`${{ toString: () => '<x>' } as unknown as string}`).toThrow(TypeError);
    expect(layout(ELEMENT_ATTACK, html``).toString()).toContain('<title>&lt;script&gt;alert(1)&lt;/script&gt; · Katalog</title>');
  });
});

describe('SafeHtml cannot be forged outside html.ts', () => {
  it('the constructor is not exported: html.ts exports only the type and the isSafeHtml guard', async () => {
    const mod: Record<string, unknown> = await import('../../../apps/catalogue-admin/html');
    expect(Object.keys(mod)).not.toContain('SafeHtml');
    expect(isSafeHtml(html`<b></b>`)).toBe(true);
    expect(isSafeHtml('<b></b>')).toBe(false);
    expect(isSafeHtml({ toString: () => '<b></b>' })).toBe(false);
  });

  it('`new SafeHtml(` appears only in apps/catalogue-admin/html.ts (source scan)', () => {
    const dir = fileURLToPath(new URL('../../../apps/catalogue-admin/', import.meta.url));
    const hits: string[] = [];
    const walk = (rel: string): void => {
      for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
        const p = rel === '' ? e.name : `${rel}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else if (/new\s+SafeHtml\s*\(/.test(readFileSync(join(dir, p), 'utf8'))) hits.push(p);
      }
    };
    walk('');
    expect(hits).toEqual(['html.ts']);
  });
});

describe('end to end on the real pages', () => {
  let admin: AdminInstance;
  let categoryId: string;

  beforeAll(async () => {
    admin = await bootSignedIn();
    const [first] = await listCategories(admin.db, admin.companyId);
    categoryId = first!.id;
  });

  afterAll(async () => {
    await admin?.close();
  });

  /** The name field, whole: its value holds no raw `"` and the tag has no attribute it should not. */
  const INPUT_TAG = /<input type="text" id="product-name" name="name" value="[^"<>]*" maxlength="80" required>/;
  const nameAttribute = (body: string): string | undefined =>
    /<input type="text" id="product-name" name="name" value="([^"]*)"/.exec(body)?.[1];

  it('ELEMENT context: a stored <script> product name renders escaped on the overview and product page', async () => {
    const { productId } = await createProduct(admin.db, admin.companyId, { categoryId, name: ELEMENT_ATTACK, priceInclMinor: 4200n });
    const overview = await send({ port: admin.port });
    expect(overview.status).toBe(200);
    expect(overview.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(overview.body).not.toContain(ELEMENT_ATTACK);
    expect(overview.body).not.toMatch(/<script/i);
    expectHardened(overview);

    const page = await send({ port: admin.port, path: productUrl(productId) });
    expect(page.status).toBe(200);
    expect(page.body).toContain('<h1>&lt;script&gt;alert(1)&lt;/script&gt;</h1>');
    expect(page.body).toContain('<title>&lt;script&gt;alert(1)&lt;/script&gt; · Katalog</title>');
    expect(page.body).not.toMatch(/<script/i);
  });

  it('ATTRIBUTE context: `" autofocus onfocus=alert(1) x="` stays inside value="…", inert and lossless', async () => {
    const { productId } = await createProduct(admin.db, admin.companyId, { categoryId, name: ATTRIBUTE_ATTACK, priceInclMinor: 4200n });
    const page = await send({ port: admin.port, path: productUrl(productId) });
    expect(page.status).toBe(200);
    expect(page.body).toContain('value="&quot; autofocus onfocus=alert(1) x=&quot;"');
    expect(page.body).not.toContain(ATTRIBUTE_ATTACK);
    // The tag keeps exactly its own attributes: nothing escaped out of value="…" into the tag.
    expect(page.body).toMatch(INPUT_TAG);
    expect(unescape(nameAttribute(page.body) ?? '')).toBe(ATTRIBUTE_ATTACK);
  });

  it('a hostile name written THROUGH the admin (POST + PRG) renders inert in both contexts', async () => {
    const { productId } = await createProduct(admin.db, admin.companyId, { categoryId, name: 'Testvare til omdøbning', priceInclMinor: 3000n });
    for (const name of [SINGLE_QUOTE_ATTACK, ATTRIBUTE_ATTACK, ELEMENT_ATTACK]) {
      const res = await post(admin.port, '/vare/gem', { id: productId, name });
      expect(res.status, name).toBe(303);
      expect(res.headers.location).toBe(`${productUrl(productId)}&besked=gemt`);
      expectHardened(res);
      const page = await send({ port: admin.port, path: res.headers.location! });
      expect(unescape(nameAttribute(page.body) ?? ''), name).toBe(name);
      expect(page.body, name).not.toContain(name);
      expect(page.body, name).toMatch(INPUT_TAG);
      expect(page.body, name).not.toMatch(/<script/i);
    }
  });
});
