/**
 * The start page: every category with its products — item 3, build unit U-C6 (AC-22, AC-33).
 *
 * Read-only. From here every task starts in one click: "Ny vare i <kategori>" (T1, T4), a product
 * name (T2), "Se i kassen" in the header (T3), "Ny kategori" (T4's shop has no clothes category).
 * A category with more active products than one till page shows gets the AC-33 warning.
 */
import {
  getTillView,
  isOverTileLimit,
  listCategories,
  listProducts,
  type ProductDetail,
  type TillCategory,
} from '../../../src/catalogue/index';
import { html, type SafeHtml } from '../html';
import type { HandlerContext, HandlerResult } from '../routes';
import { T } from '../text-da';
import { buttonForm, errorSummary, flashMessage, page, priceRange, textField, urls, type AdminDeps, type FormState } from './common';

export const NEW_CATEGORY_FORM = 'new-category';

export function tileWarning(category: TillCategory | undefined): SafeHtml | '' {
  if (category === undefined || !isOverTileLimit(category)) return '';
  return html`<p class="warning" role="note">${T.tileWarning(category.name, category.products.length)}</p>`;
}

function productRow(product: ProductDetail, groupNames: readonly string[]): SafeHtml {
  const prices = product.variants.filter((v) => v.archivedAt === null).map((v) => v.priceInclMinor);
  return html`<tr${product.available ? '' : html` class="is-unavailable"`}>
<th scope="row"><a href="${urls.product(product.id)}">${product.name}</a>${product.available ? '' : html` <span class="badge">${T.notForSale}</span>`}</th>
<td class="num">${priceRange(prices)}</td>
<td class="wrap">${groupNames.length === 0 ? html`<span class="muted">${T.noGroups}</span>` : groupNames.join(', ')}</td>
</tr>`;
}

export async function renderOverview(deps: AdminDeps, query: URLSearchParams, state?: FormState): Promise<SafeHtml> {
  const [categories, archived, products, till] = await Promise.all([
    listCategories(deps.db, deps.companyId),
    listCategories(deps.db, deps.companyId, { includeArchived: true }).then((all) => all.filter((c) => c.archivedAt !== null)),
    listProducts(deps.db, deps.companyId),
    getTillView(deps.db, deps.companyId),
  ]);
  const tillCategory = new Map(till.categories.map((c) => [c.categoryId, c]));
  const groupsOf = new Map<string, string[]>();
  for (const c of till.categories) for (const p of c.products) groupsOf.set(p.productId, p.modifierGroups.map((g) => g.name));

  const sections = categories.map((category) => {
    const rows = products.filter((p) => p.categoryId === category.id).map((p) => productRow(p, groupsOf.get(p.id) ?? []));
    return html`<section class="card category-card" aria-labelledby="kat-${category.id}">
<div class="card-head">
<h2 id="kat-${category.id}">${category.name}</h2>
<div class="actions">
<a class="button" href="${urls.newProduct(category.id)}">${T.newProductIn(category.name)}</a>
<a class="button-secondary" href="${urls.category(category.id)}">${T.editCategory}</a>
</div>
</div>
${tileWarning(tillCategory.get(category.id))}
${rows.length === 0
    ? html`<p class="muted">${T.emptyCategory}</p>`
    : html`<div class="table-scroll"><table class="list">
<thead><tr><th scope="col">${T.colProduct}</th><th scope="col" class="num">${T.colPrice}</th><th scope="col">${T.colGroups}</th></tr></thead>
<tbody>${rows}</tbody>
</table></div>`}
</section>`;
  });

  const archivedList = archived.length === 0
    ? ''
    : html`<section class="card" aria-labelledby="arkiverede">
<h2 id="arkiverede">${T.archivedCategories}</h2>
<ul class="plain">${archived.map((c) => html`<li class="row-actions"><span>${c.name}</span>${buttonForm('/kategori/gendan', { id: c.id }, T.restore, { ariaLabel: T.restoreNamed(c.name) })}</li>`)}</ul>
</section>`;

  const body = html`<div class="page-head">
<h1>${T.overviewTitle}</h1>
<div class="actions">
<a class="button" href="${urls.newProduct()}">${T.newProduct}</a>
<a class="button-secondary" href="#ny-kategori">${T.newCategory}</a>
</div>
</div>
<p class="lead">${T.overviewIntro}</p>
${flashMessage(query)}
${sections}
<section class="card" aria-labelledby="ny-kategori">
<h2 id="ny-kategori">${T.newCategory}</h2>
<form method="post" action="/kategori/opret" class="stack">
${errorSummary(state, NEW_CATEGORY_FORM)}
${textField({ formId: NEW_CATEGORY_FORM, name: 'name', label: T.categoryName, hint: T.categoryNameHint, value: state?.formId === NEW_CATEGORY_FORM ? (state.values.get('name') ?? '') : '', state, maxlength: 80, required: true }, true)}
<div><button type="submit">${T.createCategory}</button></div>
</form>
</section>
${archivedList}`;
  return page(T.overviewTitle, 'catalogue', body);
}

export async function overviewPage({ deps, query }: HandlerContext): Promise<HandlerResult> {
  return { type: 'page', body: await renderOverview(deps, query) };
}
