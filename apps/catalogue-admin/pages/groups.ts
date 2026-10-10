/**
 * Tilvalgsgrupper: the list, one group's page, and their writes — item 3, build unit U-C6
 * (AC-4, AC-5, AC-22 UA-1/UA-3, AC-27, AC-29, AC-30, AC-31, AC-35).
 *
 *  * A group is reusable: the list says how many till products use it, the group page names them.
 *  * The rule is shown and edited as a UA-1 preset; raw min/max only under "Avanceret".
 *  * Fravalg is chosen ONLY on create (D-381). On an existing removal group it is shown read-only,
 *    its options have no price field, and no route can change a group's presentation.
 *  * "Standard" (the default option) is offered only on a standard "Vælg præcis én" group (AC-29).
 *  * Each option: name, price (tillæg), short label and "Kan sælges" in one form.
 *
 * `createGroupWrite` serves both create forms. With a `productId` (the product page's inline form,
 * UA-3) it attaches the new group to that product too, and a refusal re-renders the PRODUCT page.
 */
import {
  addModifierOption,
  archiveModifierGroup,
  archiveModifierOption,
  attachModifierGroup,
  CatalogueError,
  createModifierGroup,
  getTillView,
  listModifierGroups,
  renameModifierOption,
  restoreModifierGroup,
  restoreModifierOption,
  setDefaultModifierOption,
  setOptionAvailable,
  setOptionDelta,
  setOptionShortLabel,
  SHORT_LABEL_MAX,
  updateModifierGroup,
  type GroupDetail,
  type OptionRow,
} from '../../../src/catalogue/index';
// Pure, not in the barrel; used only to pre-check the group name (review F3). See product.ts.
import { normaliseName } from '../../../src/catalogue/names';
import { html, type SafeHtml } from '../html';
import type { HandlerContext, HandlerResult } from '../routes';
import { T } from '../text-da';
import {
  buttonForm,
  domId,
  errorOf,
  errorSummary,
  field,
  FieldErrors,
  flashMessage,
  invalid,
  page,
  parseDeltaInput,
  priceInputValue,
  textField,
  urls,
  valueOf,
  type AdminDeps,
  type FormState,
} from './common';
import { groupCreateForm, optionsFromForm, ruleFields, ruleFromForm } from './group-form';
import { INLINE_GROUP_FORM, optionSummary, renderProduct } from './product';

const NEW_GROUP_FORM = 'group-new';
/** The service's group-name bound (D-165); used only to report a bad name at its own field. */
const GROUP_NAME_MAX = 80;
const GROUP_FORM = 'group';
const DEFAULT_FORM = 'group-default';
const NEW_OPTION_FORM = 'option-new';
const optionFormId = (id: string): string => `option-${id}`;
const archiveFormId = (id: string): string => `option-archive-${id}`;

async function findGroup(deps: AdminDeps, id: string): Promise<GroupDetail> {
  const all = await listModifierGroups(deps.db, deps.companyId, { includeArchived: true });
  const found = all.find((g) => g.id === id.toLowerCase());
  if (found === undefined) throw new CatalogueError('NOT_FOUND', T.notFoundGroup, `group ${JSON.stringify(id)} not found`);
  return found;
}

/** Which till products use each group (the till view is the only read of the links). */
async function usage(deps: AdminDeps): Promise<Map<string, { productId: string; name: string }[]>> {
  const till = await getTillView(deps.db, deps.companyId);
  const out = new Map<string, { productId: string; name: string }[]>();
  for (const c of till.categories) {
    for (const p of c.products) {
      for (const g of p.modifierGroups) out.set(g.groupId, [...(out.get(g.groupId) ?? []), { productId: p.productId, name: p.name }]);
    }
  }
  return out;
}

const ruleTextOf = (g: GroupDetail): string => (g.presentation === 'removal' ? T.removalRuleText : T.ruleText(g.rule.min, g.rule.max));

// ── List ──────────────────────────────────────────────────────────────────────────────────────────

async function renderGroups(deps: AdminDeps, query: URLSearchParams, state?: FormState): Promise<SafeHtml> {
  const [groups, used] = await Promise.all([listModifierGroups(deps.db, deps.companyId, { includeArchived: true }), usage(deps)]);
  const active = groups.filter((g) => g.archivedAt === null);
  const archived = groups.filter((g) => g.archivedAt !== null);
  const body = html`<div class="page-head">
<h1>${T.groupsTitle}</h1>
<div class="actions"><a class="button" href="#ny-gruppe">${T.newGroup}</a></div>
</div>
<p class="lead">${T.groupsIntro}</p>
${flashMessage(query)}
${active.length === 0 ? html`<p class="muted">${T.noGroupsYet}</p>` : html`<ul class="plain groups card">${active.map((g) => html`<li class="group-item">
<div>
<h2><a href="${urls.group(g.id)}">${g.name}</a> <span class="rule">${ruleTextOf(g)}</span></h2>
<p class="options-line">${optionSummary(g.presentation, g.options.filter((o) => o.archivedAt === null))}</p>
<p class="muted">${T.usedOn(used.get(g.id)?.length ?? 0)}</p>
</div>
<div class="actions"><a class="button-secondary button-small" href="${urls.group(g.id)}">${T.editGroup}</a></div>
</li>`)}</ul>`}
<section class="card" aria-labelledby="ny-gruppe">
<h2 id="ny-gruppe">${T.newGroup}</h2>
${groupCreateForm(NEW_GROUP_FORM, state)}
</section>
${archived.length === 0 ? '' : html`<section class="card" aria-labelledby="arkiverede-grupper">
<h2 id="arkiverede-grupper">${T.archivedGroups}</h2>
<ul class="plain">${archived.map((g) => html`<li class="row-actions"><a href="${urls.group(g.id)}">${g.name}</a>${buttonForm('/tilvalgsgruppe/gendan', { id: g.id }, T.restore, { ariaLabel: T.restoreNamed(g.name), className: 'button-small' })}</li>`)}</ul>
</section>`}`;
  return page(T.groupsTitle, 'groups', body);
}

export async function groupListPage({ deps, query }: HandlerContext): Promise<HandlerResult> {
  return { type: 'page', body: await renderGroups(deps, query) };
}

// ── One group ─────────────────────────────────────────────────────────────────────────────────────

function optionForm(group: GroupDetail, option: OptionRow, state: FormState | undefined): SafeHtml {
  const fid = optionFormId(option.id);
  const removal = group.presentation === 'removal';
  const availableId = domId(fid, 'available');
  const available = state?.formId === fid ? state.values.get('available') === 'ja' : option.available;
  return html`<li class="option-card${option.available ? '' : ' is-unavailable'}">
<form method="post" action="/tilvalg/gem" class="option-form">
<input type="hidden" name="id" value="${option.id}">
${errorSummary(state, fid)}
${textField({ formId: fid, name: 'name', label: T.optionName, value: valueOf(state, fid, 'name', option.name), state, maxlength: 80, required: true }, true)}
${removal ? '' : textField({ formId: fid, name: 'delta', label: T.optionDelta, hint: T.optionDeltaHint, value: valueOf(state, fid, 'delta', priceInputValue(option.deltaInclMinor)), state, maxlength: 14, price: true, className: 'short' }, true)}
${textField({ formId: fid, name: 'shortLabel', label: T.shortLabel, value: valueOf(state, fid, 'shortLabel', option.shortLabel ?? ''), state, maxlength: SHORT_LABEL_MAX.option, className: 'short' }, true)}
<div class="choice"><input type="checkbox" id="${availableId}" name="available" value="ja"${available ? html` checked` : ''}><label for="${availableId}">${T.availableLabel}</label></div>
<div class="option-buttons">
<button type="submit" class="button-secondary">${T.saveOption}</button>
</div>
</form>
${errorOf(state, archiveFormId(option.id), 'archive') === undefined ? '' : html`<p class="field-error" role="alert">${errorOf(state, archiveFormId(option.id), 'archive')}</p>`}
${buttonForm('/tilvalg/arkiver', { id: option.id }, T.archive, { ariaLabel: T.archiveNamed(option.name), className: 'button-small' })}
</li>`;
}

function defaultForm(group: GroupDetail, state: FormState | undefined): SafeHtml {
  if (group.presentation === 'removal' || group.rule.min !== 1 || group.rule.max !== 1) {
    return html`<p class="muted">${T.defaultOnlyForOne}</p>`;
  }
  const active = group.options.filter((o) => o.archivedAt === null);
  const chosen = valueOf(state, DEFAULT_FORM, 'optionId', group.defaultOptionId ?? '');
  const radio = (value: string, label: string): SafeHtml => {
    const id = domId(DEFAULT_FORM, value === '' ? 'none' : value);
    return html`<div class="choice"><input type="radio" id="${id}" name="optionId" value="${value}"${chosen === value ? html` checked` : ''}><label for="${id}">${label}</label></div>`;
  };
  return html`<form method="post" action="/tilvalgsgruppe/standard" class="stack">
<input type="hidden" name="id" value="${group.id}">
${errorSummary(state, DEFAULT_FORM)}
<fieldset>
<legend>${T.defaultHeading}</legend>
<p class="hint">${T.defaultIntro}</p>
${errorOf(state, DEFAULT_FORM, 'optionId') === undefined ? '' : html`<p class="field-error" role="alert">${errorOf(state, DEFAULT_FORM, 'optionId')}</p>`}
${active.map((o) => radio(o.id, o.name))}
${radio('', T.defaultNone)}
</fieldset>
<div><button type="submit" class="button-secondary">${T.saveDefault}</button></div>
</form>`;
}

async function renderGroup(deps: AdminDeps, groupId: string, query: URLSearchParams, state?: FormState): Promise<SafeHtml> {
  const group = await findGroup(deps, groupId);
  const used = (await usage(deps)).get(group.id) ?? [];
  const isArchived = group.archivedAt !== null;
  const removal = group.presentation === 'removal';
  const active = group.options.filter((o) => o.archivedAt === null);
  const archived = group.options.filter((o) => o.archivedAt !== null);

  const body = html`<p class="breadcrumb"><a href="${urls.groups()}">${T.groupsTitle}</a></p>
<div class="page-head">
<div>
<h1>${group.name}</h1>
<p class="meta">${ruleTextOf(group)}</p>
</div>
</div>
${flashMessage(query)}
${isArchived ? html`<div class="notice"><p>${T.groupArchivedNote}</p>${buttonForm('/tilvalgsgruppe/gendan', { id: group.id }, T.restoreGroup, { className: 'button' })}</div>` : ''}
<section class="card" aria-labelledby="sec-gruppe">
<h2 id="sec-gruppe">${T.groupDetails}</h2>
<form method="post" action="/tilvalgsgruppe/gem" class="stack">
<input type="hidden" name="id" value="${group.id}">
${errorSummary(state, GROUP_FORM)}
${textField({ formId: GROUP_FORM, name: 'name', label: T.groupName, value: valueOf(state, GROUP_FORM, 'name', group.name), state, maxlength: 80, required: true }, true)}
${removal ? html`<p class="notice">${T.removalReadOnly}</p>` : ruleFields({ formId: GROUP_FORM, state, rule: group.rule, allowRemoval: false })}
<div><button type="submit">${T.saveGroup}</button></div>
</form>
</section>
<section class="card card-groups" aria-labelledby="sec-tilvalg">
<h2 id="sec-tilvalg">${T.optionsOnGroup}</h2>
<ul class="plain options-list">${active.map((o) => optionForm(group, o, state))}</ul>
${archived.length === 0 ? '' : html`<h3>${T.archivedOptions}</h3><ul class="plain">${archived.map((o) => html`<li class="row-actions"><span>${o.name}</span>${buttonForm('/tilvalg/gendan', { id: o.id }, T.restore, { ariaLabel: T.restoreNamed(o.name), className: 'button-small' })}</li>`)}</ul>`}
${isArchived ? '' : html`<div class="subcard">
<h3>${T.addOptionHeading}</h3>
<form method="post" action="/tilvalg/opret" class="stack">
<input type="hidden" name="groupId" value="${group.id}">
${errorSummary(state, NEW_OPTION_FORM)}
${textField({ formId: NEW_OPTION_FORM, name: 'name', label: T.optionName, value: valueOf(state, NEW_OPTION_FORM, 'name', ''), state, maxlength: 80, required: true }, true)}
${removal ? '' : textField({ formId: NEW_OPTION_FORM, name: 'delta', label: T.optionDelta, hint: T.optionDeltaHint, value: valueOf(state, NEW_OPTION_FORM, 'delta', ''), state, maxlength: 14, price: true, className: 'short' }, true)}
<div><button type="submit">${T.addOption}</button></div>
</form>
</div>`}
</section>
<section class="card" aria-labelledby="sec-standard">
<h2 id="sec-standard">${T.defaultHeading}</h2>
${defaultForm(group, state)}
</section>
<section class="card" aria-labelledby="sec-brug">
<h2 id="sec-brug">${T.usedOnList}</h2>
${used.length === 0 ? html`<p class="muted">${T.usedOnNone}</p>` : html`<ul class="plain">${used.map((p) => html`<li><a href="${urls.product(p.productId)}">${p.name}</a></li>`)}</ul>`}
</section>
${isArchived ? '' : html`<section class="card danger-zone" aria-labelledby="sec-arkiv">
<h2 id="sec-arkiv">${T.archiveGroup}</h2>
<p class="hint">${T.archiveGroupHint}</p>
${buttonForm('/tilvalgsgruppe/arkiver', { id: group.id }, T.archiveGroup, { className: 'button-danger' })}
</section>`}`;
  return page(group.name, 'groups', body);
}

export async function groupPage({ deps, query }: HandlerContext): Promise<HandlerResult> {
  return { type: 'page', body: await renderGroup(deps, query.get('id') ?? '', query) };
}

// ── Writes ────────────────────────────────────────────────────────────────────────────────────────

export async function createGroupWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const values = form ?? new URLSearchParams();
  const productId = field(form, 'productId');
  const formId = productId === '' ? NEW_GROUP_FORM : INLINE_GROUP_FORM;
  const errors = new FieldErrors();

  // The group NAME first, so its refusal lands on the name field (review F3).
  await errors.attempt('name', () => normaliseName(field(form, 'name'), GROUP_NAME_MAX));
  const rule = ruleFromForm(values, true);
  if (!rule.ok) errors.set(rule.field, rule.message);
  const removal = rule.ok && rule.presentation === 'removal';
  const options: { name: string; deltaInclMinor: bigint }[] = [];
  for (const row of optionsFromForm(values)) {
    if (removal && row.name === '') continue; // a removal group's price fields are hidden and never read
    if (row.name === '') {
      errors.set(`optionName.${row.index}`, T.errorOptionName);
      continue;
    }
    const delta = removal ? 0n : await errors.attempt(`optionDelta.${row.index}`, () => parseDeltaInput(row.delta));
    if (delta !== undefined) options.push({ name: row.name, deltaInclMinor: delta });
  }

  // U-C8 (D-389 #1): a name an ACTIVE group already has (normalised, case-insensitive) is not created
  // silently. The form comes back (400, nothing written) with "use it, or create anyway"; the
  // "Opret alligevel" button confirms exactly this name. Admin-only: the service still allows it.
  if (!errors.any && rule.ok) {
    const wanted = normaliseName(field(form, 'name'), GROUP_NAME_MAX);
    if (field(form, 'opretAlligevel').toLowerCase() !== wanted.toLowerCase()) {
      const active = await listModifierGroups(deps.db, deps.companyId);
      const dup = active.find((g) => g.archivedAt === null && g.name.toLowerCase() === wanted.toLowerCase());
      if (dup !== undefined) {
        const attached = productId !== '' && ((await usage(deps)).get(dup.id) ?? []).some((p) => p.productId === productId.toLowerCase());
        const state: FormState = { ...errors.state(formId, values), duplicate: {
            id: dup.id,
            name: dup.name,
            ruleText: ruleTextOf(dup),
            optionsText: optionSummary(dup.presentation, dup.options.filter((o) => o.archivedAt === null)),
            confirmName: wanted,
            attached,
          },
        };
        return invalid(productId === '' ? await renderGroups(deps, query, state) : await renderProduct(deps, productId, query, state));
      }
    }
  }

  let created: GroupDetail | undefined;
  if (!errors.any && rule.ok) {
    created = await errors.attempt(
      (code) => (code === 'INVALID_RULE' ? 'rule' : 'options'),
      () => createModifierGroup(deps.db, deps.companyId, { name: field(form, 'name'), rule: rule.rule, options, presentation: rule.presentation }),
    );
  }
  if (created !== undefined && productId !== '') {
    // The group now EXISTS. If attaching it fails, the owner is taken to the new group with that said
    // plainly, never back to a re-filled create form that would make a duplicate (review F2).
    try {
      await attachModifierGroup(deps.db, deps.companyId, productId, created.id);
    } catch (error) {
      if (!(error instanceof CatalogueError)) throw error;
      return { type: 'redirect', location: urls.group(created.id, 'gruppeIkkeTilknyttet') };
    }
  }
  if (errors.any) {
    const state = errors.state(formId, values);
    return invalid(productId === '' ? await renderGroups(deps, query, state) : await renderProduct(deps, productId, query, state));
  }
  return { type: 'redirect', location: productId === '' ? urls.group(created!.id, 'gruppe') : urls.product(productId, 'tilknyttet') };
}

export async function saveGroupWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const values = form ?? new URLSearchParams();
  const group = await findGroup(deps, field(form, 'id'));
  const errors = new FieldErrors();
  const patch: { name: string; rule?: { min: number; max: number | null } } = { name: field(form, 'name') };
  if (group.presentation !== 'removal') {
    const rule = ruleFromForm(values, false);
    if (rule.ok) patch.rule = rule.rule;
    else errors.set(rule.field, rule.message);
  }
  if (!errors.any) {
    await errors.attempt((code) => (code === 'INVALID_NAME' ? 'name' : 'rule'), () => updateModifierGroup(deps.db, deps.companyId, group.id, patch));
  }
  if (errors.any) return invalid(await renderGroup(deps, group.id, query, errors.state(GROUP_FORM, values)));
  return { type: 'redirect', location: urls.group(group.id, 'gemt') };
}

export async function setDefaultOptionWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  const optionId = field(form, 'optionId');
  const errors = new FieldErrors();
  await errors.attempt('optionId', () => setDefaultModifierOption(deps.db, deps.companyId, id, optionId === '' ? null : optionId));
  if (errors.any) return invalid(await renderGroup(deps, id, query, errors.state(DEFAULT_FORM, form ?? new URLSearchParams())));
  return { type: 'redirect', location: urls.group(id, 'gemt') };
}

export async function archiveGroupWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  await archiveModifierGroup(deps.db, deps.companyId, id);
  return { type: 'redirect', location: urls.group(id, 'arkiveret') };
}

export async function restoreGroupWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  await restoreModifierGroup(deps.db, deps.companyId, id);
  return { type: 'redirect', location: urls.group(id, 'gendannet') };
}

/** The group an option belongs to (the read shapes have no option → group lookup of their own). */
async function groupOfOption(deps: AdminDeps, optionId: string): Promise<GroupDetail> {
  const all = await listModifierGroups(deps.db, deps.companyId, { includeArchived: true });
  const found = all.find((g) => g.options.some((o) => o.id === optionId.toLowerCase()));
  if (found === undefined) throw new CatalogueError('NOT_FOUND', T.notFoundOption, `option ${JSON.stringify(optionId)} not found`);
  return found;
}

export async function addOptionWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const group = await findGroup(deps, field(form, 'groupId'));
  const errors = new FieldErrors();
  const delta = group.presentation === 'removal' ? 0n : await errors.attempt('delta', () => parseDeltaInput(field(form, 'delta')));
  if (delta !== undefined) {
    await errors.attempt(
      (code) => (code === 'INVALID_PRICE' || code === 'REMOVAL_PRICED' ? 'delta' : 'name'),
      () => addModifierOption(deps.db, deps.companyId, group.id, { name: field(form, 'name'), deltaInclMinor: delta }),
    );
  }
  if (errors.any) return invalid(await renderGroup(deps, group.id, query, errors.state(NEW_OPTION_FORM, form ?? new URLSearchParams())));
  return { type: 'redirect', location: urls.group(group.id, 'gemt') };
}

/** Name, price, short label and "Kan sælges" of one option. The price is parsed before anything is saved. */
export async function saveOptionWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  const group = await groupOfOption(deps, id);
  const errors = new FieldErrors();
  const removal = group.presentation === 'removal';
  const delta = removal ? undefined : await errors.attempt('delta', () => parseDeltaInput(field(form, 'delta')));
  if (!errors.any) {
    const text = field(form, 'shortLabel').trim();
    // Every field is saved together or not at all (one transaction): a refused name never leaves a
    // changed price behind (review F1).
    await errors.allOrNothing(deps.db, async (tx, step) => {
      await step('name', () => renameModifierOption(tx, deps.companyId, id, field(form, 'name')));
      if (delta !== undefined) await step('delta', () => setOptionDelta(tx, deps.companyId, id, delta));
      await step('shortLabel', () => setOptionShortLabel(tx, deps.companyId, id, text === '' ? null : text));
      await step('available', () => setOptionAvailable(tx, deps.companyId, id, field(form, 'available') === 'ja'));
    });
  }
  if (errors.any) return invalid(await renderGroup(deps, group.id, query, errors.state(optionFormId(id.toLowerCase()), form ?? new URLSearchParams())));
  return { type: 'redirect', location: urls.group(group.id, 'gemt') };
}

export async function archiveOptionWrite({ deps, form, query }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  const group = await groupOfOption(deps, id);
  const errors = new FieldErrors();
  await errors.attempt('archive', () => archiveModifierOption(deps.db, deps.companyId, id));
  if (errors.any) return invalid(await renderGroup(deps, group.id, query, errors.state(archiveFormId(id.toLowerCase()), new URLSearchParams())));
  return { type: 'redirect', location: urls.group(group.id, 'arkiveret') };
}

export async function restoreOptionWrite({ deps, form }: HandlerContext): Promise<HandlerResult> {
  const id = field(form, 'id');
  const group = await groupOfOption(deps, id);
  await restoreModifierOption(deps.db, deps.companyId, id);
  return { type: 'redirect', location: urls.group(group.id, 'gendannet') };
}
