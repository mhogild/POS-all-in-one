/**
 * Page helpers for the U-C6 admin tests. Not a test file.
 *
 * Everything goes through the real server (`./http`): GETs as a browser sends them, POSTs with the
 * admin's own Origin. Ids are read back from the rendered HTML or the PRG `Location`, as a person
 * clicking through would find them.
 */
import { expect } from 'vitest';

import { expectHardened, post, send, type RawResponse } from './http';

export async function get(port: number, path: string): Promise<RawResponse> {
  const res = await send({ port, path });
  expectHardened(res);
  return res;
}

export async function getOk(port: number, path: string): Promise<string> {
  const res = await get(port, path);
  expect(res.status, `GET ${path}: ${res.body.slice(0, 400)}`).toBe(200);
  return res.body;
}

/** A form POST that must succeed: 303, hardened, and the Location it redirects to. */
export async function postOk(port: number, path: string, form: Readonly<Record<string, string | readonly string[]>>): Promise<string> {
  const res = await postForm(port, path, form);
  expect(res.status, `POST ${path}: ${res.body.replace(/\s+/g, ' ').slice(0, 600)}`).toBe(303);
  expectHardened(res);
  return res.headers.location ?? '';
}

/** A form POST with repeated fields allowed (arrays become repeated keys, in order). */
export function postForm(port: number, path: string, form: Readonly<Record<string, string | readonly string[]>>): Promise<RawResponse> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(form)) {
    if (typeof value === 'string') params.append(key, value);
    else for (const v of value) params.append(key, v);
  }
  return send({
    port,
    method: 'POST',
    path,
    origin: `http://127.0.0.1:${port}`,
    contentType: 'application/x-www-form-urlencoded',
    body: params.toString(),
  });
}

export { post };

export const idFromLocation = (location: string): string => {
  const id = /[?&]id=([0-9a-f-]{36})/.exec(location)?.[1];
  expect(id, location).toBeDefined();
  return id!;
};

/** The category id from the overview's `<h2 id="kat-<id>">Name</h2>`. */
export function categoryIdByName(overview: string, name: string): string {
  const match = new RegExp(`<h2 id="kat-([0-9a-f-]{36})">${escapeRe(name)}</h2>`).exec(overview);
  expect(match, `category ${name} on the overview`).not.toBeNull();
  return match![1]!;
}

/** The product id from a link `<a href="/vare?id=<id>">Name</a>`. */
export function productIdByName(htmlText: string, name: string): string {
  const match = new RegExp(`<a href="/vare\\?id=([0-9a-f-]{36})">${escapeRe(name)}</a>`).exec(htmlText);
  expect(match, `product link ${name}`).not.toBeNull();
  return match![1]!;
}

/** The till panel of one product in the preview (`<article … id="vare-<id>">…</article>`). */
export function previewPanel(preview: string, productId: string): string {
  const start = preview.indexOf(`<article class="till-panel`, preview.indexOf(`id="vare-${productId}"`) - 80);
  const open = preview.indexOf(`id="vare-${productId}"`);
  expect(open, `panel for ${productId}`).toBeGreaterThan(0);
  const from = start >= 0 && start < open ? start : open;
  return preview.slice(from, preview.indexOf('</article>', open) + '</article>'.length);
}

/** The tile of one product in the preview. */
export function previewTile(preview: string, productId: string): string {
  const at = preview.indexOf(`href="#vare-${productId}"`);
  expect(at, `tile for ${productId}`).toBeGreaterThan(0);
  return preview.slice(preview.lastIndexOf('<a ', at), preview.indexOf('</a>', at) + '</a>'.length);
}

/** Text with tags removed and whitespace collapsed (entities left as-is). */
export const textOf = (htmlText: string): string => htmlText.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

export const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
