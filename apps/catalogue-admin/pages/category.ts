/**
 * Category page and category writes — item 3, build unit U-C6 (AC-1, AC-22, AC-27, AC-33, AC-35).
 *
 * The page: name and short label (one form), the order of the products in the till (up/down), the
 * category's own place in the till order, archive/restore, and the archived products with "Gendan".
 * Writes are POST + PRG; a refused one re-renders the page with the error next to the field.
 */
import {
  archiveCategory,
  archiveProduct,
  createCategory,
  getTillView,
  listCategories,
  listProducts,
  renameCategory,
  reorderCategories,
  reorderProducts,
  restoreCategory,
  restoreProduct,
  setCategoryShortLabel,
  SHORT_LABEL_MAX,
  CatalogueError,
  type CategoryRow,
} from '../../../src/catalogue/index';
import { html, type SafeHtml } from '../html';
import type { HandlerContext, HandlerResult } from '../routes';
import { T } from '../text-da';
import {
  buttonForm,
  codePoints,
  errorSummary,
  field,
  FieldErrors,
  flashMessage,
  invalid,
  page,
  priceRange,
  textField,
  urls,
  valueOf,
  type AdminDeps,
  type FormState,
} from './common';
import { NEW_CATEGORY_FORM, renderOverview, tileWarning } from './overview';

const DETAILS_FORM = 'category';

async function findCategory(deps: AdminDeps, id: string): Promise<CategoryRow> {
  const all = await listCategories(deps.db, deps.companyId, { includeArchived: true });
  const found = all.find((c) => c.id === id.toLowerCase());
  if (found === undefined) throw new CatalogueError('NOT_FOUND', T.notFoundCategory, `category ${JSON.stringify(id)} not found`);
  return found;
}

/** `item` one step up or down in `ids`; `null` when it is already at that end. */
export function moved(ids: readonly string[], item: string, direction: string): string[] | null {
  const i = ids.indexOf(item);
  const j = direction === 'op' ? i - 1 : direction === 'ned' ? i + 1 : -1;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  const out = [...ids];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

function moveButtons(action: string, hidden: Readonly<Record<string, string>>, name: string, first: boolean, last: boolean): SafeHtml {
  return html`<span class="move">
${first ? '' : buttonForm(action, { ...hidden, retning: 'op' }, T.up, { ariaLabel: T.moveUp(name), className: 'button-small' })}
${last ? '' : buttonForm(action, { ...hidden, retning: 'ned' }, T.down, { ariaLabel: T.moveDown(name), className: 'button-small' })}
</span>`;
}

export async function renderCategory(deps: AdminDeps, categoryId: string, query: URLSearchParams, state?: FormState): Promise<SafeHtml> {
  const category = await findCategory(deps, categoryId);
  const [active, products, till] = await Promise.all([
    listCategories(deps.db, deps.companyId),
    listProducts(deps.db, deps.companyId, { categoryId: category.id, includeArchived: true }),
    getTillView(deps.db, deps.companyId),
  ]);
  const activeProducts = products.filter((p) => p.archivedAt === null);
  const archivedProducts = products.filter((p) => p.archivedAt !== null);
  const isArchived = category.archivedAt !== null;
  const position = active.findIndex((c) => c.id === category.id);

  const shortValue = valueOf(state, DETAILS_FORM, 'shortLabel', category.shortLabel ?? '');
  const needsShort = category.shortLabel === null && codePoints(category.name) > SHORT_LABEL_MAX.category;

  const productList = activeProducts.length === 0
    ? html`<p class="muted">${T.emptyCategory}</p>`
    : html`<ol class="order-list">${activeProducts.map((p, i) => html`<li class="row-actions">
<a href="${urls.product(p.id)}">${p.name}</a>
<span class="muted num">${priceRange(p.variants.filter((v) => v.archivedAt === null).map((v) => v.priceInclMinor))}</span>
${moveButtons('/vare/flyt', { id: p.id }, p.name, i === 0, i === activeProducts.length - 1)}
</li>`)}</ol>`;

  const body = html`<p class="breadcrumb"><a href="${urls.overview()}">${T.backToCatalogue}</a></p>
<div class="page-head">
<h1>${category.name}</h1>
${isArchived ? '' : html`<div class="actions"><a class="button" href="${urls.newProduct(category.id)}">${T.newProductIn(category.name)}</a></div>`}
</div>
${flashMessage(query)}
${isArchived ? html`<div class="notice"><p>${T.categoryArchivedNote}</p>${buttonForm('/kategori/gendan', { id: category.id }, T.restoreCategory, { className: 'button' })}</div>` : ''}
${tileWarning(till.categories.find((c) => c.categoryId === category.id))}
<section class="card" aria-labelledby="kategori-navn">
<h2 id="kategori-navn">${T.categoryDetails}</h2>
<form method="post" action="/kategori/gem" class="stack">
<input type="hidden" name="id" value="${category.id}">
${errorSummary(state, DETAILS_FORM)}
${textField({ formId: DETAILS_FORM, name: 'name', label: T.categoryName, value: valueOf(state, DETAILS_FORM, 'name', category.name), state, maxlength: 80, required: true }, true)}
${textField({ formId: DETAILS_FORM, name: 'shortLabel', label: T.shortLabel, hint: T.shortLabelHint(SHORT_LABEL_MAX.category), warning: needsShort ? T.shortLabelNeeded(SHORT_LABEL_MAX.category) : undefined, value: shortValue, state, maxlength: SHORT_LABEL_MAX.category, className: 'short' }, true)}
<div><button type="submit">${T.save}</button></div>
</form>
</section>
<section class="card" aria-labelledby="kategori-orden">
<h2 id="kategori-orden">${T.orderHeading}</h2>
${isArchived || position < 0 ? '' : html`<p class="row-actions"><span>${category.name}</span>${moveButtons('/kategori/flyt', { id: category.id }, category.name, position === 0, position === active.length - 1)}</p>`}
${productList}
</section>
<section class="card" aria-labelledby="kategori-arkiv">
<h2 id="kategori-arkiv">${T.archivedProducts}</h2>
${archivedProducts.length === 0
    ? html`<p class="muted">${T.noArchivedProducts}</p>`
    : html`<ul class="plain">${archivedProducts.map((p) => html`<li class="row-actions"><a href="${urls.product(p.id)}">${p.name}</a>${isArchived ? '' : buttonForm('/vare/gendan', { id: p.id }, T.restore, { ariaLabel: T.restoreNamed(p.name) })}</li>`)}</ul>`}
</section>
${isArchived ? '' : html`<section class="card danger-zone" aria-labelledby="kategori-arkiver">
<h2 id="kategori-arkiver">${T.archiveCategory}</h2>
<p class="hint">${T.archiveCategoryHint}</p>
${buttonForm('/kategori/arkiver', { id: category.id }, T.archiveCategory, { className: 'button-danger' })}
</section>`}`;
  return page(category.name, 'catalogue', body);
}

export async function categoryPage({ deps, query }: HandlerContext): Promise<HandlerResult> {
  return { type: 'page', body: await renderCategory(deps, query.get('id') ?? '', query) };
}

// ── Writes ────────────────────────────────────────────────────────────────────────────────────────

export async function createCategoryWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const errors = new FieldErrors();
  const created = await errors.attempt('name', () => createCategory(deps.db, deps.companyId, { name: field(form, 'name') }));
  if (created === undefined) return invalid(await renderOverview(deps, query, errors.state(NEW_CATEGORY_FORM, form ?? new URLSearchParams())));
  // U-C8 (D-389 #4): the new category's own page, with a confirmation, not back to the start page.
  return { type: 'redirect', location: urls.category(created.id, 'kategori') };
}

export async function saveCategoryWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  const category = await findCategory(deps, id);
  const errors = new FieldErrors();
  const shortText = field(form, 'shortLabel').trim();
  // Name and short label are saved together or not at all (one transaction).
  await errors.allOrNothing(deps.db, async (tx, step) => {
    await step('name', () => renameCategory(tx, deps.companyId, category.id, field(form, 'name')));
    await step('shortLabel', () => setCategoryShortLabel(tx, deps.companyId, category.id, shortText === '' ? null : shortText));
  });
  if (errors.any) return invalid(await renderCategory(deps, category.id, query, errors.state(DETAILS_FORM, form ?? new URLSearchParams())));
  return { type: 'redirect', location: urls.category(category.id, 'gemt') };
}

export async function moveCategoryWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  const ids = (await listCategories(deps.db, deps.companyId)).map((c) => c.id);
  const order = moved(ids, id.toLowerCase(), field(form, 'retning'));
  if (order !== null) await reorderCategories(deps.db, deps.companyId, order);
  return { type: 'redirect', location: urls.category(id) };
}

export async function moveProductWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id').toLowerCase();
  const all = await listProducts(deps.db, deps.companyId, { includeArchived: true });
  const product = all.find((p) => p.id === id);
  if (product === undefined) throw new CatalogueError('NOT_FOUND', T.notFoundProduct, `product ${JSON.stringify(id)} not found`);
  const ids = all.filter((p) => p.categoryId === product.categoryId && p.archivedAt === null).map((p) => p.id);
  const order = moved(ids, id, field(form, 'retning'));
  if (order !== null) await reorderProducts(deps.db, deps.companyId, product.categoryId, order);
  return { type: 'redirect', location: urls.category(product.categoryId) };
}

export async function archiveCategoryWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  await archiveCategory(deps.db, deps.companyId, id);
  return { type: 'redirect', location: urls.overview('arkiveret') };
}

export async function restoreCategoryWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  await restoreCategory(deps.db, deps.companyId, id);
  return { type: 'redirect', location: urls.category(id, 'gendannet') };
}

export async function archiveProductWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id').toLowerCase();
  const all = await listProducts(deps.db, deps.companyId, { includeArchived: true });
  const product = all.find((p) => p.id === id);
  await archiveProduct(deps.db, deps.companyId, id);
  return { type: 'redirect', location: product === undefined ? urls.overview() : urls.category(product.categoryId, 'arkiveret') };
}

export async function restoreProductWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  await restoreProduct(deps.db, deps.companyId, id);
  return { type: 'redirect', location: urls.product(id, 'gendannet') };
}
