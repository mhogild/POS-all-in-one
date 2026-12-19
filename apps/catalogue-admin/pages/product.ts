/**
 * New-product form, product page and the product's writes — item 3, build unit U-C6
 * (AC-2, AC-3, AC-4, AC-22 UA-2…UA-6, AC-27, AC-28, AC-31, AC-33, AC-35).
 *
 * UA-2: a new product has ONE price. "Tilføj størrelser/varianter" turns it into a price table (one
 * row per variant, each with its own price and its own varenummer). Tilvalg sit in their own, visibly
 * different section. UA-3: a group created here is attached AND reusable (it is offered on the next
 * product). UA-4: Moms 25 % is preselected; 0 % is visible, never prompted. UA-5: "Se varen i kassen"
 * is one click from the saved product. UA-6: every price field says "Gælder fra næste salg".
 *
 * The page's list of attached tilvalgsgrupper comes from the till view: the service has no other read
 * of a product's links, so a product the till does not show (archived, or in an archived category)
 * shows a note instead of its groups.
 */
import {
  addAxis,
  addAxisValue,
  archiveAxisValue,
  attachModifierGroup,
  createProduct,
  detachModifierGroup,
  getProduct,
  getTillView,
  listCategories,
  listModifierGroups,
  normaliseSku,
  renameAxis,
  renameAxisValue,
  restoreAxisValue,
  setAxisValueShortLabel,
  setDefaultAxisValue,
  setProductAvailable,
  setProductShortLabel,
  setVariantPrice,
  setVariantSku,
  SHORT_LABEL_MAX,
  SKU_MAX,
  updateProduct,
  type AxisRow,
  type GroupDetail,
  type GroupPresentation,
  type ProductDetail,
  type TillModifierGroup,
  type TillProduct,
  type VatClassCode,
} from '../../../src/catalogue/index';
// `normaliseName` is not in the barrel. It is pure (it imports only `errors.ts`), and the admin uses
// it ONLY to pre-check a name so a refusal lands on the right field (review F3); the service still
// normalises and stores the name itself.
import { normaliseName } from '../../../src/catalogue/names';
import { html, type SafeHtml } from '../html';
import type { HandlerContext, HandlerResult } from '../routes';
import { T, vatLabelDa } from '../text-da';
import {
  buttonForm,
  codePoints,
  domId,
  errorOf,
  errorSummary,
  field,
  FieldErrors,
  flashMessage,
  groupError,
  invalid,
  page,
  parsePriceInput,
  priceInputValue,
  textField,
  urls,
  valueAt,
  valueOf,
  type AdminDeps,
  type FormState,
} from './common';
import { chipText, groupCreateForm } from './group-form';
import { tileWarning } from './overview';

const NEW_FORM = 'new-product';
const BASICS_FORM = 'product';
const SHORT_FORM = 'product-short';
const PRICES_FORM = 'prices';
const AXIS_FORM = 'axis-new';
const INLINE_GROUP_FORM = 'group-inline';
const ATTACH_FORM = 'attach';
const AXIS_VALUES = 6;
/** The service's axis-name bound (D-165); used only to report a bad axis name at its own field. */
const AXIS_NAME_MAX = 40;

const valueFormId = (valueId: string): string => `value-${valueId}`;
const addValueFormId = (axisId: string): string => `value-new-${axisId}`;
const axisFormId = (axisId: string): string => `axis-${axisId}`;

// ── Shared bits ───────────────────────────────────────────────────────────────────────────────────

/** Moms radios: 25 % preselected (UA-4), 0 % visible but never suggested. */
function vatFields(formId: string, state: FormState | undefined, stored: VatClassCode): SafeHtml {
  const chosen = valueOf(state, formId, 'vatCode', stored);
  const radio = (code: VatClassCode, label: string): SafeHtml => {
    const id = domId(formId, `vat-${code}`);
    return html`<div class="choice choice-inline"><input type="radio" id="${id}" name="vatCode" value="${code}"${chosen === code ? html` checked` : ''}><label for="${id}">${label}</label></div>`;
  };
  return html`<fieldset class="vat">
<legend>${T.vat}</legend>
${groupError(state, formId, 'vatCode')}
${radio('1', T.vat25)}
${radio('0', T.vat0)}
</fieldset>`;
}

function categorySelect(formId: string, state: FormState | undefined, categories: readonly { id: string; name: string }[], stored: string): SafeHtml {
  const id = domId(formId, 'categoryId');
  const chosen = valueOf(state, formId, 'categoryId', stored);
  const error = errorOf(state, formId, 'categoryId');
  return html`<div class="field${error === undefined ? '' : ' has-error'}">
<label for="${id}">${T.category}</label>
${error === undefined ? '' : html`<p class="field-error" id="${id}-error">${error}</p>`}
<select id="${id}" name="categoryId" required${error === undefined ? '' : html` aria-invalid="true" aria-describedby="${id}-error" autofocus`}>
${chosen === '' ? html`<option value="" selected disabled>${T.chooseCategory}</option>` : ''}
${categories.map((c) => html`<option value="${c.id}"${c.id === chosen ? html` selected` : ''}>${c.name}</option>`)}
</select>
</div>`;
}

/** "Sødmælk (gratis), Havre +5,00 kr"; a removal group reads "Uden Løg, Uden Tomat". */
export const optionSummary = (presentation: GroupPresentation, options: readonly { name: string; deltaInclMinor: bigint }[]): string =>
  options
    .map((o) =>
      presentation === 'removal'
        ? chipText('removal', o.name, null)
        : o.deltaInclMinor === 0n
          ? `${o.name} (${T.free})`
          : `${o.name} ${T.plus(o.deltaInclMinor)}`,
    )
    .join(', ');

const groupRuleText = (g: { presentation: string; min: number; max: number | null }): string =>
  g.presentation === 'removal' ? T.removalRuleText : T.ruleText(g.min, g.max);

/**
 * True when the owner flagged a standard value on some axis but the till's effective default for that
 * axis is another value: the flagged combination has no active variant (a sparse grid), so the till
 * falls back to its first variant (D-381; U-C7 verifier N-5).
 */
export function standardMismatch(product: Pick<ProductDetail, 'axes'>, till: Pick<TillProduct, 'axes'>): boolean {
  return product.axes.some((axis) => {
    const flagged = axis.values.find((v) => v.isDefault && v.archivedAt === null);
    if (flagged === undefined) return false;
    const effective = till.axes.find((a) => a.axisId === axis.id)?.values.find((v) => v.isDefault);
    return effective?.valueId !== flagged.id;
  });
}

// ── New product ───────────────────────────────────────────────────────────────────────────────────

async function renderNewProduct(deps: AdminDeps, preselect: string, state?: FormState): Promise<SafeHtml> {
  const categories = await listCategories(deps.db, deps.companyId);
  const stored = categories.some((c) => c.id === preselect.toLowerCase()) ? preselect.toLowerCase() : '';
  const body = categories.length === 0
    ? html`<h1>${T.newProductTitle}</h1><p>${T.noActiveCategory}</p><p><a class="button" href="${urls.overview()}#ny-kategori">${T.newCategory}</a></p>`
    : html`<p class="breadcrumb"><a href="${urls.overview()}">${T.backToCatalogue}</a></p>
<h1>${T.newProductTitle}</h1>
<p class="lead">${T.newProductIntro}</p>
<section class="card">
<form method="post" action="/vare/opret" class="stack">
${errorSummary(state, NEW_FORM)}
${textField({ formId: NEW_FORM, name: 'name', label: T.productName, hint: T.productNameHint, value: valueOf(state, NEW_FORM, 'name', ''), state, maxlength: 80, required: true }, true)}
${categorySelect(NEW_FORM, state, categories, stored)}
${textField({ formId: NEW_FORM, name: 'price', label: T.price, hint: T.priceHint, value: valueOf(state, NEW_FORM, 'price', ''), state, maxlength: 14, required: true, price: true, className: 'short' }, true)}
${vatFields(NEW_FORM, state, '1')}
<div><button type="submit">${T.createProduct}</button></div>
</form>
</section>`;
  return page(T.newProductTitle, 'catalogue', body);
}

export async function newProductPage({ deps, query }: HandlerContext): Promise<HandlerResult> {
  return { type: 'page', body: await renderNewProduct(deps, query.get('kategori') ?? '') };
}

export async function createProductWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const values = form ?? new URLSearchParams();
  const errors = new FieldErrors();
  const categoryId = field(form, 'categoryId');
  if (categoryId === '') errors.set('categoryId', T.errorChooseCategory);
  const price = await errors.attempt('price', () => parsePriceInput(field(form, 'price')));
  const vatCode = field(form, 'vatCode') === '0' ? '0' : '1';
  let created: { productId: string } | undefined;
  if (!errors.any && price !== undefined) {
    created = await errors.attempt(
      (code) => (code === 'INVALID_NAME' ? 'name' : code === 'INVALID_PRICE' ? 'price' : code === 'INVALID_VAT_CLASS' ? 'vatCode' : 'categoryId'),
      () => createProduct(deps.db, deps.companyId, { categoryId, name: field(form, 'name'), priceInclMinor: price, vatCode }),
    );
  }
  if (created === undefined) return invalid(await renderNewProduct(deps, categoryId, errors.state(NEW_FORM, values)));
  return { type: 'redirect', location: urls.product(created.productId, 'oprettet') };
}

// ── Product page ──────────────────────────────────────────────────────────────────────────────────

function variantLabel(product: ProductDetail, axisValueIds: readonly string[]): string {
  const names = new Map(product.axes.flatMap((a) => a.values.map((v) => [v.id, v.name] as const)));
  return axisValueIds.map((id) => names.get(id) ?? '').join(' · ');
}

function pricesCard(product: ProductDetail, state: FormState | undefined, disabled: boolean): SafeHtml {
  const active = product.variants.filter((v) => v.archivedAt === null);
  const single = product.axes.length === 0 && active.length === 1;
  const rows = active.map((v) => {
    const name = `price.${v.id}`;
    const id = domId(PRICES_FORM, `price-${v.id}`);
    const error = errorOf(state, PRICES_FORM, name);
    const label = single ? T.price : variantLabel(product, v.axisValueIds);
    const skuName = `sku.${v.id}`;
    const skuId = domId(PRICES_FORM, `sku-${v.id}`);
    const skuError = errorOf(state, PRICES_FORM, skuName);
    return html`<tr${error === undefined && skuError === undefined ? '' : html` class="has-error"`}>
<th scope="row"><label for="${id}">${label}</label></th>
<td class="muted mono">${v.artId}</td>
<td>${error === undefined ? '' : html`<p class="field-error" id="${id}-error">${error}</p>`}<input type="text" id="${id}" name="${name}" value="${valueOf(state, PRICES_FORM, name, priceInputValue(v.priceInclMinor))}" inputmode="decimal" autocomplete="off" maxlength="14" required class="price-input" aria-describedby="prices-hint${error === undefined ? '' : ` ${id}-error`}"${error === undefined ? '' : html` aria-invalid="true" autofocus`}${disabled ? html` disabled` : ''}> <span aria-hidden="true">${T.krSuffix}</span></td>
<td><label for="${skuId}"${single ? '' : html` class="visually-hidden"`}>${single ? T.sku : T.skuFor(label)}</label>${skuError === undefined ? '' : html`<p class="field-error" id="${skuId}-error">${skuError}</p>`}<input type="text" id="${skuId}" name="${skuName}" value="${valueOf(state, PRICES_FORM, skuName, v.sku ?? '')}" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="${SKU_MAX}" class="sku-input" aria-describedby="sku-hint${skuError === undefined ? '' : ` ${skuId}-error`}"${skuError === undefined ? '' : html` aria-invalid="true" autofocus`}${disabled ? html` disabled` : ''}></td>
</tr>`;
  });
  return html`<form method="post" action="/variant/priser" class="stack">
<input type="hidden" name="productId" value="${product.id}">
<p class="hint" id="prices-hint">${T.pricesHint}</p>
<p class="hint" id="sku-hint">${T.skuHint}</p>
${errorSummary(state, PRICES_FORM)}
<div class="table-scroll"><table class="list prices">
<thead${single ? html` class="visually-hidden"` : ''}><tr><th scope="col">${single ? T.colProduct : T.previewVariantsHeading}</th><th scope="col">${T.articleId}</th><th scope="col">${T.colPrice}</th><th scope="col">${T.sku}</th></tr></thead>
<tbody>${rows}</tbody>
</table></div>
${disabled ? '' : html`<div><button type="submit">${single ? T.savePrice : T.savePrices}</button></div>`}
</form>`;
}

function axisValuesInputs(formId: string, state: FormState | undefined): SafeHtml {
  const inputs = Array.from({ length: AXIS_VALUES }, (_, i) => {
    const id = domId(formId, `value-${i + 1}`);
    return html`<span class="value-input"><label for="${id}" class="visually-hidden">${T.axisValueN(i + 1)}</label><input type="text" id="${id}" name="value" value="${valueAt(state, formId, 'value', i, '')}" maxlength="40" aria-describedby="${domId(formId, 'values')}-hint"></span>`;
  });
  return html`<fieldset class="axis-values${errorOf(state, formId, 'values') === undefined ? '' : ' has-error'}">
<legend>${T.axisValues}</legend>
<p class="hint" id="${domId(formId, 'values')}-hint">${T.axisValuesHint}</p>
${groupError(state, formId, 'values')}
<div class="value-grid">${inputs}</div>
</fieldset>`;
}

function newAxisForm(product: ProductDetail, state: FormState | undefined): SafeHtml {
  const first = product.axes.length === 0;
  return html`<form method="post" action="/akse/opret" class="stack">
<input type="hidden" name="productId" value="${product.id}">
<p class="hint">${first ? T.addVariantsIntro : T.addAnotherAxisIntro}</p>
${errorSummary(state, AXIS_FORM)}
${textField({ formId: AXIS_FORM, name: 'name', label: T.axisName, hint: T.axisNameHint, value: valueOf(state, AXIS_FORM, 'name', ''), state, maxlength: 40, required: true, className: 'short' }, true)}
${axisValuesInputs(AXIS_FORM, state)}
<div><button type="submit">${T.createAxis}</button></div>
</form>`;
}

function axisBlock(product: ProductDetail, axis: AxisRow, state: FormState | undefined): SafeHtml {
  const active = axis.values.filter((v) => v.archivedAt === null);
  const archived = axis.values.filter((v) => v.archivedAt !== null);
  const hasFlag = active.some((v) => v.isDefault);
  const rows = active.map((value) => {
    const fid = valueFormId(value.id);
    // The owner's own choice (the DB flag). The till's EFFECTIVE default can differ (no flag, or a
    // sparse grid); the preview shows that one and says so (D-381, N-5).
    const isDefault = value.isDefault;
    return html`<li class="value-row">
<form method="post" action="/akse/vaerdi/gem" class="value-form">
<input type="hidden" name="id" value="${value.id}">
<input type="hidden" name="productId" value="${product.id}">
${errorSummary(state, fid)}
${textField({ formId: fid, name: 'name', label: T.valueName, value: valueOf(state, fid, 'name', value.name), state, maxlength: 40, required: true }, true)}
${textField({ formId: fid, name: 'shortLabel', label: T.shortLabel, value: valueOf(state, fid, 'shortLabel', value.shortLabel ?? ''), state, maxlength: SHORT_LABEL_MAX.axisValue, className: 'short' }, true)}
<button type="submit" class="button-secondary">${T.saveValue}</button>
</form>
<div class="value-actions">
${isDefault ? html`<span class="badge badge-default">${T.standard}</span>` : buttonForm('/akse/standard', { id: value.id, productId: product.id }, T.makeStandard, { ariaLabel: T.makeStandardFor(value.name), className: 'button-small' })}
${active.length > 1 ? buttonForm('/akse/vaerdi/arkiver', { id: value.id, productId: product.id }, T.archive, { ariaLabel: T.archiveNamed(value.name), className: 'button-small' }) : ''}
</div>
</li>`;
  });
  const addId = addValueFormId(axis.id);
  return html`<div class="axis">
<form method="post" action="/akse/omdoeb" class="axis-name-form">
<input type="hidden" name="id" value="${axis.id}">
<input type="hidden" name="productId" value="${product.id}">
${errorSummary(state, axisFormId(axis.id))}
${textField({ formId: axisFormId(axis.id), name: 'name', label: T.axisName, value: valueOf(state, axisFormId(axis.id), 'name', axis.name), state, maxlength: 40, required: true, className: 'short' }, true)}
<button type="submit" class="button-secondary">${T.renameAxis}</button>
</form>
<p class="hint">${T.standardHint}</p>
${hasFlag ? '' : html`<p class="muted">${T.noStandardChosen}</p>`}
<ul class="plain values">${rows}</ul>
${archived.length === 0 ? '' : html`<p class="muted">${T.archivedValues}</p><ul class="plain">${archived.map((v) => html`<li class="row-actions"><span>${v.name}</span>${buttonForm('/akse/vaerdi/gendan', { id: v.id, productId: product.id }, T.restore, { ariaLabel: T.restoreNamed(v.name), className: 'button-small' })}</li>`)}</ul>`}
<details class="add-value"${errorOf(state, addId, 'name') !== undefined || errorOf(state, addId, 'price') !== undefined ? html` open` : ''}>
<summary>${T.addValueHeading(axis.name)}</summary>
<form method="post" action="/akse/vaerdi/opret" class="stack">
<input type="hidden" name="axisId" value="${axis.id}">
<input type="hidden" name="productId" value="${product.id}">
${textField({ formId: addId, name: 'name', label: T.valueName, value: valueOf(state, addId, 'name', ''), state, maxlength: 40, required: true, className: 'short' }, true)}
${textField({ formId: addId, name: 'price', label: T.newValuePrice, hint: T.priceHint, value: valueOf(state, addId, 'price', ''), state, maxlength: 14, required: true, price: true, className: 'short' }, true)}
<div><button type="submit">${T.addValue}</button></div>
</form>
</details>
</div>`;
}

function attachedGroup(product: ProductDetail, group: TillModifierGroup): SafeHtml {
  return html`<li class="group-item">
<div>
<h3>${group.name} <span class="rule">${groupRuleText(group)}</span></h3>
<p class="options-line">${optionSummary(group.presentation, group.options)}</p>
</div>
<div class="actions">
<a class="button-secondary button-small" href="${urls.group(group.groupId)}">${T.editGroup}</a>
${buttonForm('/vare/tilvalgsgruppe/fjern', { productId: product.id, groupId: group.groupId }, T.detachGroup, { ariaLabel: T.detachGroupNamed(group.name), className: 'button-small' })}
</div>
</li>`;
}

/** How many till products use each group (U-C8): from the till view, the only read of the links. */
function usageCounts(till: { categories: readonly { products: readonly TillProduct[] }[] }): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of till.categories) for (const p of c.products) for (const g of p.modifierGroups) out.set(g.groupId, (out.get(g.groupId) ?? 0) + 1);
  return out;
}

function groupsCard(
  product: ProductDetail,
  attached: readonly TillModifierGroup[] | null,
  groups: readonly GroupDetail[],
  usedOn: ReadonlyMap<string, number>,
  state: FormState | undefined,
): SafeHtml {
  if (attached === null) return html`<p class="muted">${T.notInTillNoGroups}</p>`;
  const attachedIds = new Set(attached.map((g) => g.groupId));
  const candidates = groups.filter((g) => g.archivedAt === null && !attachedIds.has(g.id));
  const selectId = domId(ATTACH_FORM, 'groupId');
  const attachError = errorOf(state, ATTACH_FORM, 'groupId');
  const inlineOpen = state?.formId === INLINE_GROUP_FORM;
  return html`<p class="hint">${T.groupsOnProductIntro}</p>
${attached.length === 0 ? html`<p class="muted">${T.noGroupsOnProduct}</p>` : html`<ul class="plain groups">${attached.map((g) => attachedGroup(product, g))}</ul>`}
<p class="hint">${T.archivedGroupsHidden}</p>
<div class="subcard">
<h3>${T.attachHeading}</h3>
${candidates.length === 0
    ? html`<p class="muted">${T.noGroupsToAttach}</p>`
    : html`<form method="post" action="/vare/tilvalgsgruppe/tilknyt" class="attach-form">
<input type="hidden" name="productId" value="${product.id}">
<div class="field${attachError === undefined ? '' : ' has-error'}">
<label for="${selectId}">${T.attachSelect}</label>
${attachError === undefined ? '' : html`<p class="field-error" id="${selectId}-error">${attachError}</p>`}
<select id="${selectId}" name="groupId" required${attachError === undefined ? '' : html` aria-invalid="true" aria-describedby="${selectId}-error" autofocus`}>
<option value="" selected disabled>${T.attachChoose}</option>
${candidates.map((g) => html`<option value="${g.id}">${g.name} · ${g.presentation === 'removal' ? T.removalRuleText : T.ruleText(g.rule.min, g.rule.max)} · ${optionSummary(g.presentation, g.options.filter((o) => o.archivedAt === null))} · ${T.usedOnInline(usedOn.get(g.id) ?? 0)}</option>`)}
</select>
</div>
<button type="submit">${T.attach}</button>
</form>`}
</div>
<details class="subcard"${inlineOpen ? html` open` : ''}>
<summary>${T.createInlineHeading}</summary>
<p class="hint">${T.createInlineIntro}</p>
${groupCreateForm(INLINE_GROUP_FORM, state, product.id)}
</details>`;
}

export async function renderProduct(deps: AdminDeps, productId: string, query: URLSearchParams, state?: FormState): Promise<SafeHtml> {
  const product = await getProduct(deps.db, deps.companyId, productId);
  const [categories, till, groups] = await Promise.all([
    listCategories(deps.db, deps.companyId, { includeArchived: true }),
    getTillView(deps.db, deps.companyId),
    listModifierGroups(deps.db, deps.companyId),
  ]);
  const category = categories.find((c) => c.id === product.categoryId);
  const tillCategory = till.categories.find((c) => c.categoryId === product.categoryId);
  const tillProduct = tillCategory?.products.find((p) => p.productId === product.id);
  const archived = product.archivedAt !== null;
  const inTill = tillProduct !== undefined;
  const seeInTill = inTill ? html`<a class="button" href="${urls.preview(product.id)}">${T.seeInTill}</a>` : '';

  const shortValue = valueOf(state, SHORT_FORM, 'shortLabel', product.shortLabel ?? '');
  const needsShort = product.shortLabel === null && codePoints(product.name) > SHORT_LABEL_MAX.product;
  const availableId = domId('available', 'available');

  const body = html`<p class="breadcrumb"><a href="${urls.overview()}">${T.backToCatalogue}</a>${category === undefined ? '' : html` · <a href="${urls.category(category.id)}">${category.name}</a>`}</p>
<div class="page-head">
<div>
<h1>${product.name}</h1>
<p class="meta">${category === undefined ? '' : T.productInCategory(category.name)} · ${vatLabelDa(product.vatCode)}${product.available ? '' : html` · <span class="badge">${T.notForSale}</span>`}</p>
</div>
<div class="actions">${seeInTill}</div>
</div>
${flashMessage(query, inTill ? html`<p><a href="${urls.preview(product.id)}">${T.previewLinkAfterSave}</a></p>` : undefined)}
${archived ? html`<div class="notice"><p>${T.productArchivedNote}</p>${buttonForm('/vare/gendan', { id: product.id }, T.restoreProduct, { className: 'button' })}</div>` : ''}
${tileWarning(tillCategory)}

<section class="card" aria-labelledby="sec-pris">
<h2 id="sec-pris">${product.axes.length === 0 ? T.pricesHeading : T.pricesHeadingVariants}</h2>
${pricesCard(product, state, archived)}
</section>

<section class="card" aria-labelledby="sec-varianter">
<h2 id="sec-varianter">${product.axes.length === 0 ? T.addVariantsHeading : T.variantsHeading}</h2>
${tillProduct !== undefined && standardMismatch(product, tillProduct) ? html`<p class="warning" role="note">${T.standardMismatch}</p>` : ''}
${product.axes.map((axis) => axisBlock(product, axis, state))}
${archived ? '' : product.axes.length >= 3
    ? html`<p class="muted">${T.axisLimitReached}</p>`
    : product.axes.length === 0
      ? newAxisForm(product, state)
      : html`<div class="subcard"><h3 id="sec-ny-egenskab">${T.addAnotherAxisHeading}</h3>${newAxisForm(product, state)}</div>`}
</section>

<section class="card card-groups" aria-labelledby="sec-tilvalg">
<h2 id="sec-tilvalg">${T.groupsOnProduct}</h2>
${groupsCard(product, inTill ? tillProduct.modifierGroups : null, groups, usageCounts(till), state)}
</section>

<section class="card" aria-labelledby="sec-vare">
<h2 id="sec-vare">${T.productDetails}</h2>
<form method="post" action="/vare/gem" class="stack">
<input type="hidden" name="id" value="${product.id}">
${errorSummary(state, BASICS_FORM)}
${textField({ formId: BASICS_FORM, name: 'name', label: T.productName, value: valueOf(state, BASICS_FORM, 'name', product.name), state, maxlength: 80, required: true }, true)}
${categorySelect(BASICS_FORM, state, categories.filter((c) => c.archivedAt === null || c.id === product.categoryId), product.categoryId)}
${vatFields(BASICS_FORM, state, product.vatCode)}
<div><button type="submit">${T.saveProduct}</button></div>
</form>
</section>

<section class="card" aria-labelledby="sec-kasse">
<h2 id="sec-kasse">${T.tillSection}</h2>
<form method="post" action="/vare/kort-navn" class="stack">
<input type="hidden" name="id" value="${product.id}">
${errorSummary(state, SHORT_FORM)}
${textField({ formId: SHORT_FORM, name: 'shortLabel', label: T.shortLabel, hint: T.shortLabelHint(SHORT_LABEL_MAX.product), warning: needsShort ? T.shortLabelNeeded(SHORT_LABEL_MAX.product) : undefined, value: shortValue, state, maxlength: SHORT_LABEL_MAX.product, className: 'short' }, true)}
<div><button type="submit" class="button-secondary">${T.saveShortLabel}</button></div>
</form>
<form method="post" action="/vare/kan-saelges" class="stack">
<input type="hidden" name="id" value="${product.id}">
<div class="choice">
<input type="checkbox" id="${availableId}" name="available" value="ja"${product.available ? html` checked` : ''} aria-describedby="${availableId}-hint">
<label for="${availableId}">${T.availableLabel}</label>
<p class="hint" id="${availableId}-hint">${T.availableHint}</p>
</div>
<div><button type="submit" class="button-secondary">${T.saveAvailable}</button></div>
</form>
</section>

${archived ? '' : html`<section class="card danger-zone" aria-labelledby="sec-arkiv">
<h2 id="sec-arkiv">${T.archiveProduct}</h2>
<p class="hint">${T.archiveProductHint}</p>
${buttonForm('/vare/arkiver', { id: product.id }, T.archiveProduct, { className: 'button-danger' })}
</section>`}`;
  return page(product.name, 'catalogue', body);
}

export async function productPage({ deps, query }: HandlerContext): Promise<HandlerResult> {
  return { type: 'page', body: await renderProduct(deps, query.get('id') ?? '', query) };
}

// ── Product writes ────────────────────────────────────────────────────────────────────────────────

const refuse = async (deps: AdminDeps, productId: string, query: URLSearchParams, errors: FieldErrors, formId: string, form: URLSearchParams | null): Promise<HandlerResult> =>
  invalid(await renderProduct(deps, productId, query, errors.state(formId, form ?? new URLSearchParams())));

export async function saveProductWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  const errors = new FieldErrors();
  const patch: { name?: string; categoryId?: string; vatCode?: VatClassCode } = {};
  if (form?.has('name') === true) patch.name = field(form, 'name');
  if (form?.has('categoryId') === true) patch.categoryId = field(form, 'categoryId');
  if (form?.has('vatCode') === true) patch.vatCode = field(form, 'vatCode') === '0' ? '0' : '1';
  await errors.attempt(
    (code) => (code === 'INVALID_NAME' ? 'name' : code === 'INVALID_VAT_CLASS' ? 'vatCode' : code === 'PARENT_ARCHIVED' ? 'categoryId' : null),
    () => updateProduct(deps.db, deps.companyId, id, patch),
  );
  if (errors.any) return refuse(deps, id, query, errors, BASICS_FORM, form);
  return { type: 'redirect', location: urls.product(id, 'gemt') };
}

export async function setProductShortLabelWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  const text = field(form, 'shortLabel').trim();
  const errors = new FieldErrors();
  await errors.attempt('shortLabel', () => setProductShortLabel(deps.db, deps.companyId, id, text === '' ? null : text));
  if (errors.any) return refuse(deps, id, query, errors, SHORT_FORM, form);
  return { type: 'redirect', location: urls.product(id, 'gemt') };
}

export async function setProductAvailableWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  await setProductAvailable(deps.db, deps.companyId, id, field(form, 'available') === 'ja');
  return { type: 'redirect', location: urls.product(id, 'gemt') };
}

/**
 * Every price on the form is parsed FIRST; one bad price refuses the whole form and nothing is saved.
 * Then each variant whose price changed is saved (an unchanged price appends no history, AC-8).
 * The SKU column is saved by the same form, under the same rule (D-1410).
 * Only variants of THIS product are read from the form: other `price.*` and `sku.*` keys are ignored.
 */
export async function setPricesWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'productId');
  const product = await getProduct(deps.db, deps.companyId, productId);
  const errors = new FieldErrors();
  const updates: { variantId: string; price: bigint }[] = [];
  const skus: { variantId: string; from: string | null; to: string | null }[] = [];
  const typed = new Set<string>();
  for (const variant of product.variants.filter((v) => v.archivedAt === null)) {
    const name = `price.${variant.id}`;
    if (form?.has(name) === true) {
      const price = await errors.attempt(name, () => parsePriceInput(field(form, name)));
      if (price !== undefined) updates.push({ variantId: variant.id, price });
    }
    const skuName = `sku.${variant.id}`;
    if (form?.has(skuName) === true) {
      const sku = await errors.attempt(skuName, () => normaliseSku(field(form, skuName)));
      if (sku === undefined) continue;
      if (sku !== null && typed.has(sku)) errors.set(skuName, T.skuTwice);
      if (sku !== null) typed.add(sku);
      if (sku !== variant.sku) skus.push({ variantId: variant.id, from: variant.sku, to: sku });
    }
  }
  if (errors.any) return refuse(deps, product.id, query, errors, PRICES_FORM, form);
  // All prices in ONE transaction: a refusal of any (e.g. a variant archived meanwhile) saves none
  // (review N1).
  await errors.allOrNothing(deps.db, async (tx, step) => {
    // SKUs before prices: `setVariantSku` locks the product, which must come before its variants
    // (lock order in products.ts). Every changed code is cleared first, so two variants can swap.
    for (const s of skus.filter((x) => x.from !== null)) {
      await step(`sku.${s.variantId}`, () => setVariantSku(tx, deps.companyId, s.variantId, null));
    }
    for (const s of skus.filter((x) => x.to !== null)) {
      await step(`sku.${s.variantId}`, () => setVariantSku(tx, deps.companyId, s.variantId, s.to));
    }
    for (const u of updates) {
      await step(`price.${u.variantId}`, () => setVariantPrice(tx, deps.companyId, u.variantId, u.price));
    }
  });
  if (errors.any) return refuse(deps, product.id, query, errors, PRICES_FORM, form);
  return { type: 'redirect', location: urls.product(product.id, 'pris') };
}

// ── Axes and values ───────────────────────────────────────────────────────────────────────────────

export async function createAxisWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'productId');
  const values = (form?.getAll('value') ?? []).map((v) => v.trim()).filter((v) => v !== '');
  const errors = new FieldErrors();
  // The axis NAME is checked on its own first, so its refusal lands on the name field; any
  // INVALID_NAME from `addAxis` after that is about a value (review F3).
  await errors.attempt('name', () => normaliseName(field(form, 'name'), AXIS_NAME_MAX));
  if (!errors.any) {
    await errors.attempt(
      (code) => (code === 'NOT_FOUND' ? null : 'values'),
      () => addAxis(deps.db, deps.companyId, productId, { name: field(form, 'name'), values }),
    );
  }
  if (errors.any) return refuse(deps, productId, query, errors, AXIS_FORM, form);
  return { type: 'redirect', location: urls.product(productId, 'varianter') };
}

export async function renameAxisWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'productId');
  const id = field(form, 'id');
  const errors = new FieldErrors();
  await errors.attempt('name', () => renameAxis(deps.db, deps.companyId, id, field(form, 'name')));
  if (errors.any) return refuse(deps, productId, query, errors, axisFormId(id), form);
  return { type: 'redirect', location: urls.product(productId, 'gemt') };
}

export async function saveAxisValueWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'productId');
  const id = field(form, 'id');
  const errors = new FieldErrors();
  const text = field(form, 'shortLabel').trim();
  // Name and short label are saved together or not at all (one transaction).
  await errors.allOrNothing(deps.db, async (tx, step) => {
    await step('name', () => renameAxisValue(tx, deps.companyId, id, field(form, 'name')));
    await step('shortLabel', () => setAxisValueShortLabel(tx, deps.companyId, id, text === '' ? null : text));
  });
  if (errors.any) return refuse(deps, productId, query, errors, valueFormId(id), form);
  return { type: 'redirect', location: urls.product(productId, 'gemt') };
}

export async function setDefaultAxisValueWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'productId');
  await setDefaultAxisValue(deps.db, deps.companyId, field(form, 'id'));
  return { type: 'redirect', location: urls.product(productId, 'gemt') };
}

export async function addAxisValueWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'productId');
  const axisId = field(form, 'axisId');
  const errors = new FieldErrors();
  const price = await errors.attempt('price', () => parsePriceInput(field(form, 'price')));
  if (price !== undefined) {
    await errors.attempt(
      (code) => (code === 'INVALID_PRICE' ? 'price' : code === 'NOT_FOUND' ? null : 'name'),
      () => addAxisValue(deps.db, deps.companyId, axisId, { name: field(form, 'name'), priceInclMinor: price }),
    );
  }
  if (errors.any) return refuse(deps, productId, query, errors, addValueFormId(axisId), form);
  return { type: 'redirect', location: urls.product(productId, 'varianter') };
}

export async function archiveAxisValueWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'productId');
  await archiveAxisValue(deps.db, deps.companyId, field(form, 'id'));
  return { type: 'redirect', location: urls.product(productId, 'arkiveret') };
}

export async function restoreAxisValueWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'productId');
  await restoreAxisValue(deps.db, deps.companyId, field(form, 'id'));
  return { type: 'redirect', location: urls.product(productId, 'gendannet') };
}

// ── Tilvalgsgrupper on the product ────────────────────────────────────────────────────────────────

export async function attachGroupWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'productId');
  const groupId = field(form, 'groupId');
  const errors = new FieldErrors();
  if (groupId === '') errors.set('groupId', T.errorChooseGroup);
  else await errors.attempt((code) => (code === 'NOT_FOUND' ? null : 'groupId'), () => attachModifierGroup(deps.db, deps.companyId, productId, groupId));
  if (errors.any) return refuse(deps, productId, query, errors, ATTACH_FORM, form);
  return { type: 'redirect', location: urls.product(productId, 'tilknyttet') };
}

export async function detachGroupWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const productId = field(form, 'productId');
  await detachModifierGroup(deps.db, deps.companyId, productId, field(form, 'groupId'));
  return { type: 'redirect', location: urls.product(productId, 'fjernet') };
}

export { INLINE_GROUP_FORM };
