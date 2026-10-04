/**
 * The admin's route table — item 3, build unit U-C5 (AC-21, D-107, D-167).
 *
 * EVERY route the admin serves is in `ROUTES` (static files aside, which come from `static.ts`'s fixed
 * allow-list). `tests/catalogue/admin/routes.test.ts` runs over the whole table, so U-C6's additions are
 * covered the moment they land:
 *
 *   * only catalogue and preview paths; no path or handler name that sells, refunds, corrects,
 *     finalises, touches the journal or takes payment (D-107 — `recordCorrection` has no caller
 *     authorisation, so exposing it through any route is an S-1 stop);
 *   * every GET route is `kind: 'read'`, and every `kind: 'write'` route is POST (D-167);
 *   * a write answers with Post/Redirect/Get: a `redirect` result, sent as 303. `server.ts` refuses a
 *     write handler that returns a page, and a read handler that returns a redirect.
 *
 * U-C5 ships the SHELL: an overview, a product page, and two writes, enough to prove routing, PRG and
 * escaping in element and attribute context end to end. U-C6 replaces the pages with the Danish owner
 * UI (`pages/*.ts`, `text-da.ts`) and adds its routes here.
 */
import {
  createCategory,
  formatDanishPrice,
  getProduct,
  listCategories,
  listProducts,
  updateProduct,
} from '../../src/catalogue/index';
import type { Db } from '../../src/db/port';
import { html, layout, type SafeHtml } from './html';

export interface AdminDeps {
  readonly db: Db;
  readonly companyId: string;
}

export interface HandlerContext {
  readonly deps: AdminDeps;
  /** The query string of the request URL. */
  readonly query: URLSearchParams;
  /** The parsed form body: present for POST, `null` for GET/HEAD. */
  readonly form: URLSearchParams | null;
}

export type HandlerResult =
  | { readonly type: 'page'; readonly status?: 200; readonly body: SafeHtml }
  | { readonly type: 'redirect'; readonly location: string };

export type Handler = (ctx: HandlerContext) => Promise<HandlerResult>;

export interface Route {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly kind: 'read' | 'write';
  readonly handler: Handler;
}

const field = (form: URLSearchParams | null, name: string): string => form?.get(name) ?? '';

/** The product page's URL. `id` is percent-encoded, so a Location header never carries raw input. */
export const productUrl = (productId: string): string => `/vare?id=${encodeURIComponent(productId)}`;

async function overviewPage({ deps }: HandlerContext): Promise<HandlerResult> {
  const categories = await listCategories(deps.db, deps.companyId);
  const products = await listProducts(deps.db, deps.companyId);
  const sections = categories.map((category) => {
    const items = products
      .filter((p) => p.categoryId === category.id)
      .map((p) => html`<li><a href="${productUrl(p.id)}">${p.name}</a></li>`);
    return html`<section>
<h2>${category.name}</h2>
<ul>${items}</ul>
</section>`;
  });
  const body = html`<h1>Katalog</h1>
${sections}
<form method="post" action="/kategori/opret">
<label>Ny kategori <input type="text" name="name" maxlength="80" required></label>
<button type="submit">Opret kategori</button>
</form>`;
  return { type: 'page', body: layout('Katalog', body) };
}

async function productPage({ deps, query }: HandlerContext): Promise<HandlerResult> {
  const product = await getProduct(deps.db, deps.companyId, query.get('id') ?? '');
  const variants = product.variants
    .filter((v) => v.archivedAt === null)
    .map((v) => html`<li>${v.artId}: ${formatDanishPrice(v.priceInclMinor)}</li>`);
  const body = html`<p><a href="/">Tilbage til kataloget</a></p>
<h1>${product.name}</h1>
<form method="post" action="/vare/omdoeb">
<input type="hidden" name="id" value="${product.id}">
<label>Navn <input type="text" name="name" value="${product.name}" maxlength="80" required></label>
<button type="submit">Gem</button>
</form>
<h2>Varianter</h2>
<ul>${variants}</ul>`;
  return { type: 'page', body: layout(product.name, body) };
}

async function createCategoryWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  await createCategory(deps.db, deps.companyId, { name: field(form, 'name') });
  return { type: 'redirect', location: '/' };
}

async function renameProductWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'id');
  await updateProduct(deps.db, deps.companyId, productId, { name: field(form, 'name') });
  return { type: 'redirect', location: productUrl(productId) };
}

export const ROUTES: readonly Route[] = Object.freeze([
  Object.freeze({ method: 'GET', path: '/', kind: 'read', handler: overviewPage }),
  Object.freeze({ method: 'GET', path: '/vare', kind: 'read', handler: productPage }),
  Object.freeze({ method: 'POST', path: '/kategori/opret', kind: 'write', handler: createCategoryWrite }),
  Object.freeze({ method: 'POST', path: '/vare/omdoeb', kind: 'write', handler: renameProductWrite }),
] satisfies Route[]);
