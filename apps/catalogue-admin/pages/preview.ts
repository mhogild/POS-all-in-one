/**
 * The read-only till preview — item 3, build unit U-C6 (AC-23, AC-35; UA-5; D-151).
 *
 * Rendered ONLY from `getTillView`, exactly what item 4's till will read. It has NO form, NO button
 * and NO write control of any kind, and its route is `kind: 'read'` (AC-21). It is reached in one
 * click from a saved product ("Se varen i kassen" → `#vare-<id>`).
 *
 * Like the till: category tabs, then a grid of tiles per category, each tile showing the till label
 * (`shortLabel ?? name`) and the price with the default choices (`basePriceInclMinor`). Tapping a tile
 * opens that product's panel with CSS `:target` (no JavaScript, CSP `script-src 'none'`): its sizes
 * with the default marked, the price of every variant, and every tilvalgsgruppe with its rule and its
 * option chips — "Uden …" for a removal group, the default marked, unavailable items greyed.
 *
 * The marked default is the till's EFFECTIVE one (`isDefault`). Where the owner's flagged standard
 * differs from it (a sparse grid), a short hint says so; that comparison is the page's only other read
 * (`listProducts`), and it is a read.
 *
 * This is a stand-in for item 4's layout, not that layout (D-151): it shows WHAT the till receives.
 */
import { formatDanishPrice, getTillView, listProducts, type ProductDetail, type TillModifierGroup, type TillProduct } from '../../../src/catalogue/index';
import { html, type SafeHtml } from '../html';
import type { HandlerContext, HandlerResult } from '../routes';
import { T, vatLabelDa } from '../text-da';
import { page, urls } from './common';
import { chipText } from './group-form';
import { tileWarning } from './overview';
import { standardMismatch } from './product';

const tileLabel = (p: { name: string; shortLabel: string | null }): string => p.shortLabel ?? p.name;

/**
 * U-C8 (D-389 #3): `basePriceInclMinor` already includes every default option's tillæg (AC-32). Name
 * the priced ones next to the price, "40,00 kr (med Havre +5,00 kr)", so the owner is not left
 * wondering why it is not the 35,00 they typed. Read from the same `defaultOptionIds` the till-view sums;
 * a free default adds nothing and is not named. `''` when no default is priced.
 */
export function pricedDefaults(product: TillProduct): string {
  const parts: string[] = [];
  for (const group of product.modifierGroups) {
    for (const id of group.defaultOptionIds) {
      const option = group.options.find((o) => o.optionId === id);
      if (option !== undefined && option.deltaInclMinor !== 0n) parts.push(`${option.name} ${T.plus(option.deltaInclMinor)}`);
    }
  }
  return parts.length === 0 ? '' : T.previewPriceIncludes(parts.join(', '));
}

function tile(product: TillProduct): SafeHtml {
  const included = pricedDefaults(product);
  return html`<li><a class="tile${product.available ? '' : ' is-unavailable'}" href="#vare-${product.productId}">
<span class="tile-label">${tileLabel(product)}</span>
<span class="tile-price">${formatDanishPrice(product.basePriceInclMinor)}${included === '' ? '' : html` <span class="tile-included">${included}</span>`}</span>
${product.available ? '' : html`<span class="tile-status">${T.previewUnavailable}</span>`}
</a></li>`;
}

function axesBlock(product: TillProduct): SafeHtml | '' {
  if (product.axes.length === 0) return '';
  const chips = product.axes.map((axis) => html`<div class="choice-group">
<h4>${axis.name}</h4>
<ul class="chips">${axis.values.map((v) => html`<li class="chip${v.isDefault ? ' is-default' : ''}">${v.shortLabel ?? v.name}${v.isDefault ? html` <span class="chip-flag">${T.previewDefault}</span>` : ''}</li>`)}</ul>
</div>`);
  const names = new Map(product.axes.flatMap((a) => a.values.map((v) => [v.valueId, v.shortLabel ?? v.name] as const)));
  const variants = html`<table class="list variant-prices">
<caption>${T.previewVariantsHeading}</caption>
<tbody>${product.variants.map((v) => html`<tr${v.variantId === product.defaultVariantId ? html` class="is-default"` : ''}><th scope="row">${v.axisValueIds.map((id) => names.get(id) ?? '').join(' · ')}</th><td class="num">${formatDanishPrice(v.unitPriceInclMinor)}</td></tr>`)}</tbody>
</table>`;
  return html`${chips}${variants}`;
}

function groupBlock(group: TillModifierGroup): SafeHtml {
  const defaults = new Set(group.defaultOptionIds);
  const rule = group.presentation === 'removal' ? T.removalRuleText : T.ruleText(group.min, group.max);
  return html`<div class="choice-group${group.presentation === 'removal' ? ' is-removal' : ''}">
<h4>${group.name} <span class="rule">${rule}</span></h4>
<ul class="chips">${group.options.map((o) => html`<li class="chip${defaults.has(o.optionId) ? ' is-default' : ''}${o.available ? '' : ' is-unavailable'}">
${chipText(group.presentation, o.name, o.shortLabel)}${group.presentation === 'removal' ? '' : html` <span class="chip-price">${o.deltaInclMinor === 0n ? T.free : T.plus(o.deltaInclMinor)}</span>`}${defaults.has(o.optionId) ? html` <span class="chip-flag">${T.previewDefault}</span>` : ''}${o.available ? '' : html` <span class="chip-flag">${T.previewUnavailable}</span>`}
</li>`)}</ul>
</div>`;
}

function panel(product: TillProduct, stored: ProductDetail | undefined): SafeHtml {
  const included = pricedDefaults(product);
  const defaultVariant = product.variants.find((v) => v.variantId === product.defaultVariantId) ?? product.variants[0];
  return html`<article class="till-panel${product.available ? '' : ' is-unavailable'}" id="vare-${product.productId}" aria-labelledby="vare-${product.productId}-navn">
<div class="till-panel-head">
<h3 id="vare-${product.productId}-navn">${product.name}</h3>
<a class="till-close" href="#top">${T.previewCloseItem}</a>
</div>
<p class="till-panel-meta">
${product.shortLabel === null ? '' : html`<span>${T.previewButtonLabel(product.shortLabel)}</span>`}
<span class="till-price">${formatDanishPrice(product.basePriceInclMinor)}</span>
${included !== ''
    ? html`<span class="till-included">${included}</span>`
    : product.axes.length === 0 && product.modifierGroups.length === 0 ? '' : html`<span class="muted">${T.previewBaseNote}</span>`}
${defaultVariant === undefined ? '' : html`<span>${vatLabelDa(defaultVariant.vatCode)}</span>`}
${product.available ? '' : html`<span class="badge">${T.previewUnavailable}</span>`}
</p>
${axesBlock(product)}
${stored !== undefined && standardMismatch(stored, product) ? html`<p class="hint">${T.standardMismatch}</p>` : ''}
${product.modifierGroups.map(groupBlock)}
${product.axes.length === 0 && product.modifierGroups.length === 0 ? html`<p class="muted">${T.previewNoChoices}</p>` : ''}
<p class="till-panel-foot"><a href="${urls.product(product.productId)}">${T.previewEdit}</a></p>
</article>`;
}

export async function previewPage({ deps }: HandlerContext): Promise<HandlerResult> {
  const till = await getTillView(deps.db, deps.companyId);
  // Read only to compare the owner's standard flags with the till's effective defaults (the hint).
  const stored = new Map((await listProducts(deps.db, deps.companyId)).map((p) => [p.id, p]));
  const tabs = till.categories.map((c) => html`<li><a href="#kat-${c.categoryId}">${c.shortLabel ?? c.name}</a></li>`);
  const sections = till.categories.map((c) => html`<section class="till-category" id="kat-${c.categoryId}" aria-labelledby="kat-${c.categoryId}-navn">
<h2 id="kat-${c.categoryId}-navn">${c.name}</h2>
${tileWarning(c)}
${c.products.length === 0 ? html`<p class="muted">${T.previewEmptyCategory}</p>` : html`<ul class="tiles">${c.products.map(tile)}</ul>`}
${c.products.map((p) => panel(p, stored.get(p.productId)))}
</section>`);
  const body = html`<div class="till" id="top">
<h1>${T.previewTitle}</h1>
<p class="lead">${T.previewIntro}</p>
<nav aria-label="${T.previewCategories}"><ul class="till-tabs">${tabs}</ul></nav>
${sections}
</div>`;
  return { type: 'page', body: page(T.previewTitle, 'preview', body) };
}
