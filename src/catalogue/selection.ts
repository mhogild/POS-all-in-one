/**
 * Modifier-selection validator — item 3, build unit U-C3. Pure. Signature FROZEN (PLAN §2.4, AC-15).
 *
 * The till (item 4) calls this before it builds option lines for a sale (AC-14): one call per attached
 * group, with the option ids the cashier picked. It is pure — no DB, no clock — so the till can run it
 * offline against the till view it already holds.
 *
 * `group` is a till-view group (`TillModifierGroup`) or anything with `min`, `max` and
 * `options[].optionId`. A till-view group lists ACTIVE options only, so an archived option and another
 * group's or another company's option are the same thing here: an id the group does not offer.
 *
 * Order of checks, first failure wins:
 *   1. UNKNOWN_OPTION   — an id the group does not offer (archived, foreign, or not a string).
 *   2. DUPLICATE_OPTION — the same option chosen twice. Checked before the counts, so 1/1 with
 *                         [havre, havre] says "chosen twice", not "too many".
 *   3. BELOW_MIN        — fewer than `min`.
 *   4. ABOVE_MAX        — more than `max` (`max === null` is unbounded).
 *
 * `messageDa` is owner/cashier-facing Danish: plain, no codes, no ids.
 */
import type { SelectionResult, SelectionRuleSource } from './types';

const UNKNOWN_DA = 'Et valgt tilvalg findes ikke (længere) i denne tilvalgsgruppe.';
const DUPLICATE_DA = 'Det samme tilvalg er valgt mere end én gang.';

function belowMinDa(min: number, max: number | null): string {
  if (min === 1 && max === 1) return 'Vælg præcis ét tilvalg.';
  if (min === 1) return 'Vælg mindst ét tilvalg.';
  if (max === min) return `Vælg præcis ${min} tilvalg.`;
  return `Vælg mindst ${min} tilvalg.`;
}

function aboveMaxDa(min: number, max: number): string {
  if (max === 1 && min === 1) return 'Vælg præcis ét tilvalg.';
  if (max === 1) return 'Vælg højst ét tilvalg.';
  if (max === min) return `Vælg præcis ${max} tilvalg.`;
  return `Vælg højst ${max} tilvalg.`;
}

export function validateModifierSelection(
  group: SelectionRuleSource,
  chosenOptionIds: readonly string[],
): SelectionResult {
  const offered = new Set<string>(group.options.map((option) => option.optionId));

  for (const id of chosenOptionIds) {
    if (typeof id !== 'string' || !offered.has(id)) {
      return { ok: false, code: 'UNKNOWN_OPTION', messageDa: UNKNOWN_DA };
    }
  }

  if (new Set(chosenOptionIds).size !== chosenOptionIds.length) {
    return { ok: false, code: 'DUPLICATE_OPTION', messageDa: DUPLICATE_DA };
  }

  const count = chosenOptionIds.length;
  if (count < group.min) {
    return { ok: false, code: 'BELOW_MIN', messageDa: belowMinDa(group.min, group.max) };
  }
  if (group.max !== null && count > group.max) {
    return { ok: false, code: 'ABOVE_MAX', messageDa: aboveMaxDa(group.min, group.max) };
  }
  return { ok: true };
}
