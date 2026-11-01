/**
 * Cash amounts and denominations — AC-Z.23 (S5-35 default). Pure; shared by U-D4 (open) and U-D5 (count).
 *
 * A total is a non-negative `bigint` multiple of 50 øre. A breakdown is a list of `{ denominationMinor, count }` over the eleven
 * DKK denominations, each at most once, `count` a non-negative safe integer, and Σ denominationMinor × count must equal the total.
 * Refusals are `DrawerError`s, thrown before anything is written.
 */
import { CASH_UNIT_MINOR, DKK_DENOMINATIONS_MINOR, type DenominationCount } from './types';
import { DrawerError } from './errors';

/** `value` must be a bigint >= 0 and a multiple of 50 øre; anything else is `not-a-cash-amount` (a non-bigint is `invalid-input`). */
export function parseCashAmount(value: unknown, field: string): bigint {
  if (typeof value !== 'bigint') throw new DrawerError('invalid-input', `${field} must be an amount in minor units (bigint)`);
  if (value < 0n || value % CASH_UNIT_MINOR !== 0n) throw new DrawerError('not-a-cash-amount', `${field} must be >= 0 and a multiple of 50 øre`);
  return value;
}

/**
 * `undefined` -> `null` (a total-only entry; an explicit `null` is refused, N-3). Otherwise a fresh, validated copy in the caller's order. Unknown keys,
 * a denomination outside the list, a repeat, a bad count are refused; a breakdown that does not sum to `totalMinor` is
 * `denomination-sum-mismatch`.
 */
export function parseDenominations(value: unknown, totalMinor: bigint, field: string): readonly DenominationCount[] | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) throw new DrawerError('invalid-input', `${field} must be a list`);
  const seen = new Set<number>();
  let sum = 0n;
  const out: DenominationCount[] = [];
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) throw new DrawerError('invalid-input', `${field} entries must be objects`);
    const keys = Object.keys(entry);
    if (keys.length !== 2 || !keys.includes('denominationMinor') || !keys.includes('count')) {
      throw new DrawerError('invalid-input', `${field} entries are exactly { denominationMinor, count }`);
    }
    const { denominationMinor, count } = entry as { denominationMinor: unknown; count: unknown };
    if (typeof denominationMinor !== 'number' || !(DKK_DENOMINATIONS_MINOR as readonly number[]).includes(denominationMinor)) {
      throw new DrawerError('invalid-denomination', `${field}: ${String(denominationMinor)} is not a DKK denomination`);
    }
    if (seen.has(denominationMinor)) throw new DrawerError('invalid-denomination', `${field} repeats denomination ${denominationMinor}`);
    seen.add(denominationMinor);
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new DrawerError('invalid-input', `${field}: count of ${denominationMinor} must be a non-negative integer`);
    }
    sum += BigInt(denominationMinor) * BigInt(count);
    out.push({ denominationMinor, count });
  }
  if (sum !== totalMinor) throw new DrawerError('denomination-sum-mismatch', `${field} sums to ${sum} but the total is ${totalMinor}`);
  return out;
}
