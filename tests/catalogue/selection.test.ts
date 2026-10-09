/**
 * U-C3 · AC-15 — the pure modifier-selection validator.
 *
 * `validateModifierSelection(group, chosenOptionIds)` takes a till-view group (or anything with
 * `min`, `max`, `options[].optionId`). The till view lists ACTIVE options only, so an archived option
 * and a foreign company's option look the same to the validator: an id the group does not offer,
 * `UNKNOWN_OPTION`.
 *
 * The seven AC-15 cases: exactly-one (1/1), up-to-N (0/N), unbounded (0/∞), below min, above max,
 * duplicate option, archived or foreign option. Every refusal carries a non-empty Danish message.
 */
import { describe, expect, it } from 'vitest';

import { validateModifierSelection } from '../../src/catalogue/selection';
import type { SelectionResult, SelectionRuleSource, TillModifierGroup } from '../../src/catalogue/types';

const group = (min: number, max: number | null, ids: readonly string[]): SelectionRuleSource => ({
  min,
  max,
  options: ids.map((optionId) => ({ optionId })),
});

const MILK = ['soedmaelk', 'havre', 'soja'] as const;
const exactlyOne = group(1, 1, MILK);
const upToTwo = group(0, 2, MILK);
const unbounded = group(0, null, MILK);
const atLeastTwo = group(2, null, MILK);

function refused(result: SelectionResult, code: string): void {
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.code).toBe(code);
  expect(typeof result.messageDa).toBe('string');
  expect(result.messageDa.trim().length).toBeGreaterThan(0);
  // Owner-facing: no code names, ids or stack traces leak into the message.
  expect(result.messageDa).not.toMatch(/BELOW_MIN|ABOVE_MAX|DUPLICATE_OPTION|UNKNOWN_OPTION|Error|\n\s+at /);
}

describe('AC-15 · exactly one (1/1)', () => {
  it('accepts exactly one offered option', () => {
    for (const id of MILK) expect(validateModifierSelection(exactlyOne, [id])).toEqual({ ok: true });
  });
  it('refuses none as BELOW_MIN', () => {
    refused(validateModifierSelection(exactlyOne, []), 'BELOW_MIN');
  });
  it('refuses two as ABOVE_MAX', () => {
    refused(validateModifierSelection(exactlyOne, ['havre', 'soja']), 'ABOVE_MAX');
  });
});

describe('AC-15 · up to N (0/N)', () => {
  it('accepts 0, 1 and N', () => {
    expect(validateModifierSelection(upToTwo, [])).toEqual({ ok: true });
    expect(validateModifierSelection(upToTwo, ['havre'])).toEqual({ ok: true });
    expect(validateModifierSelection(upToTwo, ['havre', 'soja'])).toEqual({ ok: true });
  });
  it('refuses N + 1 as ABOVE_MAX', () => {
    refused(validateModifierSelection(upToTwo, ['havre', 'soja', 'soedmaelk']), 'ABOVE_MAX');
  });
});

describe('AC-15 · unbounded (0/∞)', () => {
  it('accepts none and every offered option', () => {
    expect(validateModifierSelection(unbounded, [])).toEqual({ ok: true });
    expect(validateModifierSelection(unbounded, [...MILK])).toEqual({ ok: true });
  });
});

describe('AC-15 · below min', () => {
  it('refuses fewer than min, accepts min and more when max is unbounded', () => {
    refused(validateModifierSelection(atLeastTwo, []), 'BELOW_MIN');
    refused(validateModifierSelection(atLeastTwo, ['havre']), 'BELOW_MIN');
    expect(validateModifierSelection(atLeastTwo, ['havre', 'soja'])).toEqual({ ok: true });
    expect(validateModifierSelection(atLeastTwo, [...MILK])).toEqual({ ok: true });
  });
  it('words a min of one differently from a min of many (both Danish, both non-empty)', () => {
    const one = validateModifierSelection(group(1, null, MILK), []);
    const two = validateModifierSelection(atLeastTwo, []);
    expect(one.ok || two.ok).toBe(false);
    if (!one.ok && !two.ok) {
      expect(one.messageDa).not.toBe(two.messageDa);
      expect(two.messageDa).toContain('2');
    }
  });
});

describe('AC-15 · above max', () => {
  it('refuses more than max and names the limit', () => {
    const result = validateModifierSelection(group(0, 2, MILK), [...MILK]);
    refused(result, 'ABOVE_MAX');
    if (!result.ok) expect(result.messageDa).toContain('2');
  });
});

describe('AC-15 · duplicate option', () => {
  it('refuses the same option twice even when the count is inside the rule', () => {
    refused(validateModifierSelection(unbounded, ['havre', 'havre']), 'DUPLICATE_OPTION');
    refused(validateModifierSelection(upToTwo, ['havre', 'havre']), 'DUPLICATE_OPTION');
  });
  it('reports the duplicate before the count (1/1 with [havre, havre] is a duplicate, not ABOVE_MAX)', () => {
    refused(validateModifierSelection(exactlyOne, ['havre', 'havre']), 'DUPLICATE_OPTION');
  });
});

describe('AC-15 · archived or foreign option', () => {
  it('refuses an id the group does not offer (archived options are not in a till-view group)', () => {
    const activeOnly = group(1, 1, ['soedmaelk', 'havre']); // 'soja' archived
    refused(validateModifierSelection(activeOnly, ['soja']), 'UNKNOWN_OPTION');
  });
  it("refuses another group's or another company's option id", () => {
    refused(validateModifierSelection(exactlyOne, ['foreign-option-id']), 'UNKNOWN_OPTION');
    refused(validateModifierSelection(unbounded, ['havre', 'foreign-option-id']), 'UNKNOWN_OPTION');
  });
  it('reports an unknown id before the count (1/1 with [] is BELOW_MIN, with [foreign] is UNKNOWN_OPTION)', () => {
    refused(validateModifierSelection(exactlyOne, ['foreign-option-id']), 'UNKNOWN_OPTION');
  });
  it('refuses a non-string id as unknown rather than throwing', () => {
    refused(validateModifierSelection(unbounded, [42 as unknown as string]), 'UNKNOWN_OPTION');
  });
});

describe('purity and shape', () => {
  it('accepts a full TillModifierGroup (the till-view type satisfies SelectionRuleSource)', () => {
    const till: TillModifierGroup = {
      groupId: 'g',
      name: 'Mælk',
      min: 1,
      max: 1,
      options: [
        { optionId: 'a', groupId: 'g', artId: `M${'0'.repeat(32)}`, name: 'Sødmælk', deltaInclMinor: 0n, shortLabel: null, available: true, receiptName: 'Sødmælk' },
        { optionId: 'b', groupId: 'g', artId: `M${'1'.repeat(32)}`, name: 'Havre', deltaInclMinor: 500n, shortLabel: null, available: true, receiptName: 'Havre' },
      ],
      kind: 'modifier',
      presentation: 'standard',
      select: 'single',
      required: true,
      defaultOptionIds: ['a'],
    };
    expect(validateModifierSelection(till, ['b'])).toEqual({ ok: true });
  });
  it('does not mutate its inputs', () => {
    const g = group(0, 2, MILK);
    const chosen = ['soja', 'havre'];
    const before = JSON.stringify([g, chosen]);
    validateModifierSelection(g, chosen);
    validateModifierSelection(g, ['x', 'x', 'y']);
    expect(JSON.stringify([g, chosen])).toBe(before);
  });
  it('a 0/1 group accepts none or one', () => {
    const optional = group(0, 1, MILK);
    expect(validateModifierSelection(optional, [])).toEqual({ ok: true });
    expect(validateModifierSelection(optional, ['soja'])).toEqual({ ok: true });
    refused(validateModifierSelection(optional, ['soja', 'havre']), 'ABOVE_MAX');
  });
});
