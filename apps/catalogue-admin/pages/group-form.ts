/**
 * The tilvalgsgruppe form and its presets — item 3, build unit U-C6 (AC-22 UA-1, AC-35).
 *
 * UA-1: owners do not think in min/max. The rule is chosen as one of three plain presets, with raw
 * min/max only under "Avanceret":
 *
 *   Vælg præcis én            → (1, 1)
 *   Vælg op til N             → (0, N)
 *   Valgfri, så mange de vil  → (0, ∞)
 *   Fravalg ("Uden …")        → (0, ∞), presentation 'removal', every price 0,00 — CREATE ONLY (D-381)
 *   Avanceret: Mindst/Højst   → (min, max), an empty Højst is unbounded
 *
 * No JavaScript: the "N" field and the price fields show and hide with CSS `:has()` on the checked
 * radio (`admin-css.ts`); the server ignores what does not apply (a removal group's prices are never
 * read). The radios are `required`, so the browser itself asks for a choice before posting.
 */
import { REMOVAL_PREFIX_DA, type GroupPresentation, type ModifierRule } from '../../../src/catalogue/index';
import { html, type SafeHtml } from '../html';
import { T } from '../text-da';
import { domId, errorOf, errorSummary, groupError, textField, urls, valueAt, valueOf, type DuplicateGroup, type FormState } from './common';

export type Preset = 'one' | 'upto' | 'any' | 'removal' | 'advanced';

export const OPTION_ROWS = 6;

export type RuleFromForm =
  | { readonly ok: true; readonly rule: ModifierRule; readonly presentation: GroupPresentation }
  | { readonly ok: false; readonly field: string; readonly message: string };

const WHOLE = /^\d{1,9}$/;

/** The posted preset → the stored rule. `allowRemoval` is true only on the create form (D-381). */
export function ruleFromForm(form: URLSearchParams, allowRemoval: boolean): RuleFromForm {
  const preset = form.get('preset') ?? '';
  switch (preset) {
    case 'one':
      return { ok: true, rule: { min: 1, max: 1 }, presentation: 'standard' };
    case 'any':
      return { ok: true, rule: { min: 0, max: null }, presentation: 'standard' };
    case 'upto': {
      const n = (form.get('upTo') ?? '').trim();
      if (!WHOLE.test(n) || Number(n) < 1) return { ok: false, field: 'upTo', message: T.errorUpToN };
      return { ok: true, rule: { min: 0, max: Number(n) }, presentation: 'standard' };
    }
    case 'removal':
      if (!allowRemoval) return { ok: false, field: 'preset', message: T.errorChoosePreset };
      return { ok: true, rule: { min: 0, max: null }, presentation: 'removal' };
    case 'advanced': {
      const min = (form.get('min') ?? '').trim();
      const max = (form.get('max') ?? '').trim();
      if (min !== '' && !WHOLE.test(min)) return { ok: false, field: 'min', message: T.errorWholeNumber };
      if (max !== '' && !WHOLE.test(max)) return { ok: false, field: 'max', message: T.errorWholeNumber };
      return { ok: true, rule: { min: min === '' ? 0 : Number(min), max: max === '' ? null : Number(max) }, presentation: 'standard' };
    }
    default:
      return { ok: false, field: 'preset', message: T.errorChoosePreset };
  }
}

/** A stored rule → the preset that shows it (anything else is "Avanceret"). */
export function presetOf(rule: ModifierRule): Exclude<Preset, 'removal'> {
  if (rule.min === 1 && rule.max === 1) return 'one';
  if (rule.min === 0 && rule.max === null) return 'any';
  if (rule.min === 0 && rule.max !== null && rule.max >= 1) return 'upto';
  return 'advanced';
}

/** Chip text for an option in the till: short label, else name; a removal option reads "Uden …". */
export function chipText(presentation: GroupPresentation, name: string, shortLabel: string | null): string {
  const label = shortLabel ?? name;
  return presentation === 'removal' ? `${REMOVAL_PREFIX_DA}${label}` : label;
}

interface RuleFieldsSpec {
  readonly formId: string;
  readonly state: FormState | undefined;
  /** The stored rule (edit form), or undefined (create form). */
  readonly rule?: ModifierRule;
  readonly allowRemoval: boolean;
}

function presetRadio(formId: string, value: Preset, checked: boolean, label: string, hint: string, describedBy: string): SafeHtml {
  const id = domId(formId, `preset-${value}`);
  return html`<div class="choice">
<input type="radio" id="${id}" name="preset" value="${value}" required${checked ? html` checked` : ''} aria-describedby="${id}-hint${describedBy}">
<label for="${id}">${label}</label>
<p class="hint" id="${id}-hint">${hint}</p>
</div>`;
}

/** The UA-1 rule chooser: three presets, Fravalg on create, raw min/max under "Avanceret". */
export function ruleFields(spec: RuleFieldsSpec): SafeHtml {
  const { formId, state } = spec;
  const stored: Preset | '' = spec.rule === undefined ? '' : presetOf(spec.rule);
  const chosen = valueOf(state, formId, 'preset', stored);
  const presetError = errorOf(state, formId, 'preset') ?? errorOf(state, formId, 'rule');
  const errId = presetError === undefined ? '' : ` ${domId(formId, 'preset')}-error`;
  const upTo = valueOf(state, formId, 'upTo', spec.rule !== undefined && stored === 'upto' ? String(spec.rule.max) : '');
  const min = valueOf(state, formId, 'min', spec.rule === undefined ? '' : String(spec.rule.min));
  const max = valueOf(state, formId, 'max', spec.rule === undefined || spec.rule.max === null ? '' : String(spec.rule.max));
  return html`<fieldset class="presets">
<legend>${T.rule}</legend>
${presetError === undefined ? '' : html`<p class="field-error" id="${domId(formId, 'preset')}-error" role="alert">${presetError}</p>`}
${presetRadio(formId, 'one', chosen === 'one', T.presetOne, T.presetOneHint, errId)}
${presetRadio(formId, 'upto', chosen === 'upto', T.presetUpTo, T.presetUpToHint, errId)}
<div class="upto-n">
${textField({ formId, name: 'upTo', label: T.presetUpToN, value: upTo, state, maxlength: 3, className: 'tiny' }, true)}
</div>
${presetRadio(formId, 'any', chosen === 'any', T.presetAny, T.presetAnyHint, errId)}
${spec.allowRemoval ? presetRadio(formId, 'removal', chosen === 'removal', T.presetRemoval, T.presetRemovalHint, errId) : ''}
<details class="advanced"${chosen === 'advanced' ? html` open` : ''}>
<summary>${T.advanced}</summary>
<div class="choice">
<input type="radio" id="${domId(formId, 'preset-advanced')}" name="preset" value="advanced" required${chosen === 'advanced' ? html` checked` : ''}>
<label for="${domId(formId, 'preset-advanced')}">${T.presetAdvanced}</label>
</div>
<div class="inline-fields">
${textField({ formId, name: 'min', label: T.minSelect, value: min, state, maxlength: 3, className: 'tiny' }, true)}
${textField({ formId, name: 'max', label: T.maxSelect, hint: T.maxSelectHint, value: max, state, maxlength: 3, className: 'tiny' }, true)}
</div>
</details>
</fieldset>`;
}

/**
 * U-C8 (D-389 #1): the posted name matches an active group's. Nothing is created yet; the form comes
 * back with everything the owner typed, the warning at the top (with what the existing group holds,
 * review F2), and two more ways on beside the primary submit, all plain submit buttons (no JavaScript):
 *
 *   * use the existing group: on the product page a `formaction` button posts THIS form to the
 *     existing attach route with `groupId` (the form already carries `productId`; the attach handler
 *     reads only those two). On the group list it is a link to the existing group;
 *   * "Opret alligevel": posts `opretAlligevel` = the normalised name. The server skips the check only
 *     when that still equals the posted name, so editing the name to another taken one warns again.
 *
 * ORDER MATTERS (review F1): Enter in a text field clicks the form's FIRST submit button. The primary
 * submit is rendered before both of these, so Enter never attaches or creates the duplicate.
 */
const duplicateOf = (formId: string, state: FormState | undefined): DuplicateGroup | undefined =>
  state?.formId === formId ? state.duplicate : undefined;

function duplicateWarning(dup: DuplicateGroup | undefined): SafeHtml | '' {
  if (dup === undefined) return '';
  return html`<div class="warning duplicate-warning" role="alert">
<p>${T.duplicateGroup(dup.name)}</p>
<p class="duplicate-contents">${T.duplicateContents(dup.ruleText, dup.optionsText)}</p>
</div>`;
}

function duplicateActions(dup: DuplicateGroup | undefined, productId: string | undefined): SafeHtml | '' {
  if (dup === undefined) return '';
  const useIt = productId === undefined
    ? html`<a class="button-secondary" href="${urls.group(dup.id)}">${T.openExistingGroup}</a>`
    : dup.attached
      ? html`<span class="muted">${T.duplicateAlreadyOnProduct}</span>`
      : html`<button type="submit" class="button-secondary" formaction="/vare/tilvalgsgruppe/tilknyt" formnovalidate name="groupId" value="${dup.id}">${T.useExistingGroup}</button>`;
  return html`
${useIt}
<button type="submit" class="button-secondary" name="opretAlligevel" value="${dup.confirmName}">${T.createAnyway}</button>`;
}

/** The create form: name, rule, up to six options. With `productId`, the new group is also attached. */
export function groupCreateForm(formId: string, state: FormState | undefined, productId?: string): SafeHtml {
  const rows = Array.from({ length: OPTION_ROWS }, (_, i) => {
    const n = i + 1;
    const nameError = errorOf(state, formId, `optionName.${i}`);
    const deltaError = errorOf(state, formId, `optionDelta.${i}`);
    const nameId = domId(formId, `option-name-${n}`);
    const deltaId = domId(formId, `option-delta-${n}`);
    return html`<div class="option-row">
<div class="field${nameError === undefined ? '' : ' has-error'}">
<label for="${nameId}">${T.optionNameN(n)}</label>
${nameError === undefined ? '' : html`<p class="field-error" id="${nameId}-error">${nameError}</p>`}
<input type="text" id="${nameId}" name="optionName" value="${valueAt(state, formId, 'optionName', i, '')}" maxlength="80"${nameError === undefined ? '' : html` aria-invalid="true" aria-describedby="${nameId}-error"`}>
</div>
<div class="field option-price${deltaError === undefined ? '' : ' has-error'}">
<label for="${deltaId}">${T.optionDeltaN(n)}</label>
${deltaError === undefined ? '' : html`<p class="field-error" id="${deltaId}-error">${deltaError}</p>`}
<input type="text" id="${deltaId}" name="optionDelta" value="${valueAt(state, formId, 'optionDelta', i, '')}" inputmode="decimal" autocomplete="off" maxlength="12"${deltaError === undefined ? '' : html` aria-invalid="true" aria-describedby="${deltaId}-error"`}>
</div>
</div>`;
  });
  return html`<form method="post" action="/tilvalgsgruppe/opret" class="stack group-form">
${productId === undefined ? '' : html`<input type="hidden" name="productId" value="${productId}">`}
${errorSummary(state, formId)}
${duplicateWarning(duplicateOf(formId, state))}
${textField({ formId, name: 'name', label: T.groupName, hint: T.groupNameHint, value: valueOf(state, formId, 'name', ''), state, maxlength: 80, required: true }, true)}
${ruleFields({ formId, state, allowRemoval: true })}
<fieldset class="options">
<legend>${T.options}</legend>
<p class="hint">${T.optionsHint} <span class="option-price-hint">${T.optionDeltaHint}</span></p>
${groupError(state, formId, 'options')}
${rows}
</fieldset>
<div class="actions"><button type="submit">${productId === undefined ? T.createGroup : T.createGroupAndAttach}</button>${duplicateActions(duplicateOf(formId, state), productId)}</div>
</form>`;
}

/** The posted option rows: blank rows skipped; a row with a price but no name is an error. */
export function optionsFromForm(form: URLSearchParams): { name: string; delta: string; index: number }[] {
  const names = form.getAll('optionName');
  const deltas = form.getAll('optionDelta');
  const out: { name: string; delta: string; index: number }[] = [];
  for (let i = 0; i < Math.max(names.length, deltas.length) && i < OPTION_ROWS; i += 1) {
    const name = (names[i] ?? '').trim();
    const delta = (deltas[i] ?? '').trim();
    if (name === '' && delta === '') continue;
    out.push({ name, delta, index: i });
  }
  return out;
}
