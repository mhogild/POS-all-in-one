/**
 * Shared building blocks for the owner pages — item 3, build unit U-C6.
 *
 * Every page is server-rendered HTML with plain forms: the CSP is `script-src 'none'`, so nothing here
 * may depend on JavaScript. Every interpolation goes through `html` (auto-escaping, `html.ts`); this
 * file never builds markup any other way. Every visible word comes from `text-da.ts`.
 *
 * FORM STATE. A write that the owner's input fails re-renders its page with status 400 (`invalid`),
 * the posted values put back into the form, and each Danish error next to the field it belongs to
 * (`aria-invalid`, `aria-describedby`, and `autofocus` on the first one, so keyboard and screen-reader
 * users land on it). `FormState` carries that: which form was posted, what it held, what was wrong.
 */
import { CatalogueError, formatDanishPrice, parseDanishPrice, type CatalogueErrorCode } from '../../../src/catalogue/index';
import type { Db } from '../../../src/db/port';
import { html, layout, type SafeHtml } from '../html';
import type { AdminDeps, HandlerResult } from '../routes';
import { isFlashKey, T } from '../text-da';

export type { AdminDeps, HandlerResult };

// ── URLs (ids are percent-encoded, so a Location header or href never carries raw input) ────────────

const q = (value: string): string => encodeURIComponent(value);
const withFlash = (url: string, flash?: string): string => (flash === undefined ? url : `${url}&besked=${q(flash)}`);

export const urls = Object.freeze({
  overview: (flash?: string): string => (flash === undefined ? '/' : `/?besked=${q(flash)}`),
  category: (id: string, flash?: string): string => withFlash(`/kategori?id=${q(id)}`, flash),
  product: (id: string, flash?: string): string => withFlash(`/vare?id=${q(id)}`, flash),
  newProduct: (categoryId?: string): string => (categoryId === undefined ? '/vare/ny' : `/vare/ny?kategori=${q(categoryId)}`),
  groups: (flash?: string): string => (flash === undefined ? '/tilvalgsgruppe/liste' : `/tilvalgsgruppe/liste?besked=${q(flash)}`),
  group: (id: string, flash?: string): string => withFlash(`/tilvalgsgruppe?id=${q(id)}`, flash),
  preview: (productId?: string): string => (productId === undefined ? '/forhaandsvisning' : `/forhaandsvisning#vare-${q(productId)}`),
});

// ── Page frame ────────────────────────────────────────────────────────────────────────────────────

export type NavKey = 'catalogue' | 'groups' | 'preview' | null;

function nav(active: NavKey): SafeHtml {
  const item = (key: Exclude<NavKey, null>, href: string, label: string): SafeHtml =>
    active === key
      ? html`<li><a href="${href}" aria-current="page">${label}</a></li>`
      : html`<li><a href="${href}">${label}</a></li>`;
  return html`<header class="site-header">
<nav aria-label="${T.navLabel}">
<ul>
${item('catalogue', urls.overview(), T.navCatalogue)}
${item('groups', urls.groups(), T.navGroups)}
${item('preview', urls.preview(), T.navPreview)}
</ul>
</nav>
</header>`;
}

export function page(title: string, active: NavKey, body: SafeHtml): SafeHtml {
  return layout(title, body, nav(active));
}

/** The confirmation after a save (PRG `?besked=`). Unknown keys show nothing: query text is never echoed. */
export function flashMessage(query: URLSearchParams, extra?: SafeHtml): SafeHtml | '' {
  const key = query.get('besked');
  if (!isFlashKey(key)) return '';
  return html`<div class="flash" role="status"><p>${T.flash[key]}</p>${extra ?? ''}</div>`;
}

// ── Form state ────────────────────────────────────────────────────────────────────────────────────

export interface FormState {
  /** Which form on the page was posted (pages have several). */
  readonly formId: string;
  readonly values: URLSearchParams;
  readonly errors: ReadonlyMap<string, string>;
  /** Set when a new tilvalgsgruppe's name matches an active group's (U-C8): warn, and offer both ways. */
  readonly duplicate?: DuplicateGroup;
}

export interface DuplicateGroup {
  /** The existing group. */
  readonly id: string;
  readonly name: string;
  /** Its rule as the owner reads it ("Vælg præcis én") and its active options ("Sødmælk (gratis), Havre +5,00 kr"). */
  readonly ruleText: string;
  readonly optionsText: string;
  /** The posted name, normalised. "Opret alligevel" posts it back; it confirms only that name. */
  readonly confirmName: string;
  /** On the product page: the existing group is already on this product, so it cannot be attached. */
  readonly attached: boolean;
}

/** A field name, or a function from the refusal's code to one (`null`: rethrow, e.g. a 404). */
export type FieldFor = string | ((code: CatalogueErrorCode) => string | null);
export type Step = <R>(field: FieldFor, fn: () => Promise<R>) => Promise<R>;

/** A plain field name never takes `NOT_FOUND`: that is the page's own subject, and the server answers 404. */
function fieldFor(field: FieldFor, error: CatalogueError): string | null {
  return typeof field === 'string' ? (error.code === 'NOT_FOUND' ? null : field) : field(error.code);
}

/** Carries a refused step out of the transaction, so the transaction rolls back. */
class Refusal extends Error {
  constructor(
    readonly field: string,
    readonly refusal: CatalogueError,
  ) {
    super(`refused: ${field}`);
  }
}

export class FieldErrors {
  readonly #map = new Map<string, string>();

  set(field: string, message: string): void {
    if (!this.#map.has(field)) this.#map.set(field, message);
  }

  get any(): boolean {
    return this.#map.size > 0;
  }

  get map(): ReadonlyMap<string, string> {
    return this.#map;
  }

  /**
   * Runs `fn`. A `CatalogueError` becomes an error on `field` (or on the field `field(code)` names).
   * A `NOT_FOUND` with a plain field name is about the page's own subject, so it is rethrown and the
   * server answers 404. Anything that is not a `CatalogueError` is rethrown (generic 500).
   */
  async attempt<R>(field: FieldFor, fn: () => Promise<R> | R): Promise<R | undefined> {
    try {
      return await fn();
    } catch (error) {
      if (!(error instanceof CatalogueError)) throw error;
      const target = fieldFor(field, error);
      if (target === null) throw error;
      this.set(target, error.messageDa);
      return undefined;
    }
  }

  /**
   * ALL OR NOTHING. Runs `body` in ONE transaction; every service it calls with `tx` joins it (the Db
   * port joins an enclosing transaction instead of opening a second one; `seedCafeProve` relies on
   * the same). The first refused `step` rolls back every step before it and becomes an error on its
   * field, so a multi-field form is either saved whole or not at all: never half (U-C6 review F1).
   * Returns true when everything was saved.
   */
  async allOrNothing(db: Db, body: (tx: Db, step: Step) => Promise<void>): Promise<boolean> {
    const step: Step = async (field, fn) => {
      try {
        return await fn();
      } catch (error) {
        if (!(error instanceof CatalogueError)) throw error;
        const target = fieldFor(field, error);
        if (target === null) throw error;
        throw new Refusal(target, error);
      }
    };
    try {
      await db.transaction((tx) => body(tx, step));
      return true;
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      this.set(error.field, error.refusal.messageDa);
      return false;
    }
  }

  state(formId: string, values: URLSearchParams): FormState {
    return { formId, values, errors: this.#map };
  }
}

/** A refused write: the page again, status 400 (`server.ts` allows this for writes only). */
export function invalid(body: SafeHtml): HandlerResult {
  return { type: 'page', status: 400, body };
}

export const field = (form: URLSearchParams | null, name: string): string => form?.get(name) ?? '';

/** The posted value if this form was posted, else the stored value. */
export function valueOf(state: FormState | undefined, formId: string, name: string, stored: string): string {
  return state !== undefined && state.formId === formId ? (state.values.get(name) ?? '') : stored;
}

/** The n-th posted value of a repeated field if this form was posted, else `stored`. */
export function valueAt(state: FormState | undefined, formId: string, name: string, index: number, stored: string): string {
  return state !== undefined && state.formId === formId ? (state.values.getAll(name)[index] ?? '') : stored;
}

export function errorOf(state: FormState | undefined, formId: string, name: string): string | undefined {
  return state !== undefined && state.formId === formId ? state.errors.get(name) : undefined;
}

/** True when this form was posted and refused: it shows the summary and its first error gets focus. */
export function refused(state: FormState | undefined, formId: string): boolean {
  return state !== undefined && state.formId === formId && state.errors.size > 0;
}

export function errorSummary(state: FormState | undefined, formId: string): SafeHtml | '' {
  return refused(state, formId) ? html`<p class="form-error" role="alert">${T.formErrorSummary}</p>` : '';
}

/** A DOM id from a form id and a field name: only [a-z0-9-], so it is safe in `id`/`for`/`#`. */
export function domId(formId: string, name: string): string {
  return `${formId}-${name}`.toLowerCase().replace(/[^a-z0-9-]/g, '-');
}

export interface TextFieldSpec {
  readonly formId: string;
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly state?: FormState | undefined;
  readonly hint?: string | undefined;
  readonly warning?: string | undefined;
  readonly maxlength?: number | undefined;
  readonly required?: boolean | undefined;
  /** A price: `inputmode="decimal"` brings up the number pad with a comma on phones and tablets. */
  readonly price?: boolean | undefined;
  readonly placeholder?: string | undefined;
  /** A class on the wrapper (layout only). */
  readonly className?: string | undefined;
}

/**
 * One labelled text input. The label is a real `<label for>`; the hint and the error are tied to the
 * input with `aria-describedby`; a refused field is `aria-invalid` and the page's first refused field
 * gets `autofocus`. The error sits directly above the input, so it is read before the value.
 */
export function textField(spec: TextFieldSpec, autofocus = false): SafeHtml {
  const id = domId(spec.formId, spec.name);
  const error = errorOf(spec.state, spec.formId, spec.name);
  const described = [spec.hint === undefined ? '' : `${id}-hint`, spec.warning === undefined ? '' : `${id}-warn`, error === undefined ? '' : `${id}-error`]
    .filter((s) => s !== '')
    .join(' ');
  return html`<div class="field${error === undefined ? '' : ' has-error'}${spec.className === undefined ? '' : ` ${spec.className}`}">
<label for="${id}">${spec.label}</label>
${spec.hint === undefined ? '' : html`<p class="hint" id="${id}-hint">${spec.hint}</p>`}
${spec.warning === undefined ? '' : html`<p class="warning" id="${id}-warn">${spec.warning}</p>`}
${error === undefined ? '' : html`<p class="field-error" id="${id}-error">${error}</p>`}
<input type="text" id="${id}" name="${spec.name}" value="${spec.value}"${spec.maxlength === undefined ? '' : html` maxlength="${spec.maxlength}"`}${spec.required === true ? html` required` : ''}${spec.price === true ? html` inputmode="decimal" autocomplete="off"` : ''}${spec.placeholder === undefined ? '' : html` placeholder="${spec.placeholder}"`}${described === '' ? '' : html` aria-describedby="${described}"`}${error === undefined ? '' : html` aria-invalid="true"`}${error !== undefined && autofocus ? html` autofocus` : ''}>
</div>`;
}

/** A field-level error for a group of controls (radios, repeated rows): shown under the legend. */
export function groupError(state: FormState | undefined, formId: string, name: string): SafeHtml | '' {
  const error = errorOf(state, formId, name);
  return error === undefined ? '' : html`<p class="field-error" id="${domId(formId, name)}-error" role="alert">${error}</p>`;
}

/** A one-button form (archive, restore, move, make default). */
export function buttonForm(action: string, hidden: Readonly<Record<string, string>>, label: string, opts: { className?: string; ariaLabel?: string } = {}): SafeHtml {
  const inputs = Object.entries(hidden).map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`);
  return html`<form method="post" action="${action}" class="inline-form">
${inputs}
<button type="submit" class="${opts.className ?? 'button-secondary'}"${opts.ariaLabel === undefined ? '' : html` aria-label="${opts.ariaLabel}"`}>${label}</button>
</form>`;
}

// ── Prices ────────────────────────────────────────────────────────────────────────────────────────

/** `4250n` → `"42,50"`: what an owner types back (no thousands dot, which the parser refuses, no "kr"). */
export function priceInputValue(amount: bigint): string {
  return formatDanishPrice(amount).replace(/ kr$/, '').replace(/\./g, '');
}

/**
 * The owner's price text → øre. Tolerates what Danish owners naturally add and the frozen parser does
 * not take: a trailing "kr"/"kr." and the ",-" of "42,-". Everything else is `parseDanishPrice`'s
 * call, and its refusal carries the Danish message.
 */
export function parsePriceInput(text: string): bigint {
  const cleaned = text.trim().replace(/\s*kr\.?$/i, '').replace(/,-$/, '').trim();
  return parseDanishPrice(cleaned);
}

/** An option's price: an empty field means free (0,00). */
export function parseDeltaInput(text: string): bigint {
  return text.trim() === '' ? 0n : parsePriceInput(text);
}

/** "38,00 kr", or "40,00 kr – 48,00 kr" when the variants differ. */
export function priceRange(amounts: readonly bigint[]): string {
  if (amounts.length === 0) return '';
  const min = amounts.reduce((a, b) => (b < a ? b : a));
  const max = amounts.reduce((a, b) => (b > a ? b : a));
  return min === max ? formatDanishPrice(min) : `${formatDanishPrice(min)} – ${formatDanishPrice(max)}`;
}

/** Code points, as the service and the DB count a name's length. */
export const codePoints = (text: string): number => [...text].length;
