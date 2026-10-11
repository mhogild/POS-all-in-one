// Variant A's sheet as pure state (D-401: configure, then commit). Axes first, then modifier groups.
//
// Sparse grids: an axis value is offered only when a variant exists for it TOGETHER with the values
// picked on the earlier axes; changing an axis re-resolves the later ones to the nearest existing
// variant. So the sheet always names a real variant and never offers a tuple the catalogue lacks.
// Groups: the defaults are pre-ticked (pricing never injects them); a required group with no default
// starts empty, so the cashier must tap (catalogue hand-off e).
import { validateModifierSelection } from '../../../../../src/catalogue/selection';
import type { OrderLineDto, TillModifierGroupDto, TillProductDto, TillVariantDto } from '../../../shared/api';

export interface SheetState {
  readonly mode: 'add' | 'edit';
  readonly openId: number;                       // which opening this is; edits keep it, a new open changes it
  readonly productId: string;
  readonly orderLineId: string | null;
  readonly axisValueIds: readonly string[];      // one per axis, in axis order
  readonly picked: Readonly<Record<string, readonly string[]>>; // groupId -> option ids, in option order
  readonly quantity: number;
}

const matches = (v: TillVariantDto, prefix: readonly string[]): boolean => prefix.every((id, i) => v.axisValueIds[i] === id);

export function variantFor(product: TillProductDto, axisValueIds: readonly string[]): TillVariantDto | null {
  if (product.axes.length === 0) return product.variants.find((v) => v.variantId === product.defaultVariantId) ?? null;
  return product.variants.find((v) => v.axisValueIds.length === axisValueIds.length && matches(v, axisValueIds)) ?? null;
}

/** Is `valueId` on axis `axis` sold together with the values picked on the earlier axes? */
export function axisValueEnabled(product: TillProductDto, state: SheetState, axis: number, valueId: string): boolean {
  const prefix = [...state.axisValueIds.slice(0, axis), valueId];
  return product.variants.some((v) => matches(v, prefix));
}

export function pickAxisValue(product: TillProductDto, state: SheetState, axis: number, valueId: string): SheetState {
  if (!axisValueEnabled(product, state, axis, valueId)) return state;
  const ids = [...state.axisValueIds.slice(0, axis), valueId];
  for (let a = axis + 1; a < product.axes.length; a++) {
    const keep = state.axisValueIds[a];
    const values = product.axes[a]!.values;
    const ordered = [...values.filter((v) => v.valueId === keep), ...values.filter((v) => v.isDefault), ...values];
    const next = ordered.find((v) => product.variants.some((x) => matches(x, [...ids, v.valueId])));
    if (!next) return state; // unreachable: the axis value was offered, so some variant continues it
    ids.push(next.valueId);
  }
  return { ...state, axisValueIds: ids };
}

function inOptionOrder(group: TillModifierGroupDto, ids: readonly string[]): string[] {
  return group.options.map((o) => o.optionId).filter((id) => ids.includes(id));
}

export type ToggleResult = { kind: 'changed'; state: SheetState } | { kind: 'noop' } | { kind: 'rejected-max' };

export function toggleOption(group: TillModifierGroupDto, state: SheetState, optionId: string): ToggleResult {
  const option = group.options.find((o) => o.optionId === optionId);
  if (!option || !option.available) return { kind: 'noop' };
  const current = state.picked[group.groupId] ?? [];
  const on = current.includes(optionId);
  let next: string[];
  if (group.select === 'single') {
    if (on && group.required) return { kind: 'noop' };
    next = on ? [] : [optionId];
  } else if (on) {
    next = current.filter((id) => id !== optionId);
  } else {
    if (group.max !== null && current.length >= group.max) return { kind: 'rejected-max' };
    next = inOptionOrder(group, [...current, optionId]);
  }
  return { kind: 'changed', state: { ...state, picked: { ...state.picked, [group.groupId]: next } } };
}

export function openForAdd(product: TillProductDto): SheetState {
  const variant = product.variants.find((v) => v.variantId === product.defaultVariantId);
  const picked: Record<string, string[]> = {};
  for (const g of product.modifierGroups) {
    picked[g.groupId] = g.defaultOptionIds.filter((id) => g.options.some((o) => o.optionId === id && o.available));
  }
  return { mode: 'add', openId: 0, productId: product.productId, orderLineId: null, axisValueIds: variant?.axisValueIds ?? [], picked, quantity: 1 };
}

export function openForEdit(product: TillProductDto, line: OrderLineDto): SheetState {
  const variant = product.variants.find((v) => v.variantId === line.variantId);
  const picked: Record<string, string[]> = {};
  for (const g of product.modifierGroups) picked[g.groupId] = inOptionOrder(g, line.optionIds);
  return {
    mode: 'edit', openId: 0, productId: product.productId, orderLineId: line.orderLineId,
    axisValueIds: variant?.axisValueIds ?? [], picked, quantity: line.quantity,
  };
}

export const selectedOptionIds = (product: TillProductDto, state: SheetState): string[] =>
  product.modifierGroups.flatMap((g) => state.picked[g.groupId] ?? []);

/** The first reason the sheet cannot commit, as the catalogue's own Danish text; null when it can. */
export function blocker(product: TillProductDto, state: SheetState): { groupId: string | null; messageDa: string } | null {
  if (!variantFor(product, state.axisValueIds)) return { groupId: null, messageDa: 'Den valgte variant findes ikke.' }; // pricing.ts DA.unknownVariant
  for (const g of product.modifierGroups) {
    const r = validateModifierSelection(g, state.picked[g.groupId] ?? []);
    if (!r.ok) return { groupId: g.groupId, messageDa: r.messageDa };
  }
  return null;
}

/** Display-only (D-426): never submitted; the basket shows the API-confirmed amount once the line is added. */
export function previewUnit(product: TillProductDto, state: SheetState): bigint {
  const v = variantFor(product, state.axisValueIds);
  let ore = v ? BigInt(v.unitPriceInclMinor) : 0n;
  for (const g of product.modifierGroups) {
    for (const o of g.options) if ((state.picked[g.groupId] ?? []).includes(o.optionId)) ore += BigInt(o.deltaInclMinor);
  }
  return ore;
}
