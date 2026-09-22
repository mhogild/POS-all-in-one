/**
 * Money — item 2b, build sub-unit **U-4a**. Obligations **O-15 (money half)** and **O-19**,
 * plus the Σ-tenders rule of `U4-BRIEF.md` §7 **R-8**.
 *
 * ===========================================================================
 *  THERE IS NO FLOAT HERE, AND THE TYPE SYSTEM IS THE FIRST LINE OF DEFENCE
 * ===========================================================================
 *
 * Every amount is `MinorUnits` — a `bigint`, in minor units (øre for DKK), and always a
 * MAGNITUDE. `number` is not assignable to `bigint` in TypeScript, so a float literal, a
 * `parseFloat` result or a `JSON.parse`d `50` cannot reach any function below without a compile
 * error. `tests/core/money.typecheck.ts` asserts exactly that, with `@ts-expect-error` on every
 * money function and every money-bearing contract field, and it runs under `npm run typecheck`
 * (the CI command and scope). Deleting any one of those directives fails the typecheck.
 *
 * The type system is necessary and NOT sufficient: values also arrive from `JSON.parse`, from a
 * `jsonb` column and from an HTTP body, all of which are `unknown` at the boundary and all of
 * which happily carry `50`. That is what `assertMinorUnits` is for (NF-3, D-57).
 *
 * ---------------------------------------------------------------------------
 *  WHY NEGATIVE IS REFUSED RATHER THAN NORMALISED (P-D7, confirmed by S-2)
 * ---------------------------------------------------------------------------
 *
 * The sign is carried by `amntTp` (`C` = revenue increase, `D` = decrease), never by the amount.
 * The authority applies `abs()` to the published amount BEFORE applying that sign
 * (v1.0.9 `modules/conventions/variables_value_test.py`, at both `cashtransaction` and `ctLine`
 * level), so `-50.00` with `amntTp = C` is read as `+50.00` — silently. The XSD does not catch it
 * either: `Amount2decimals` is `xsd:decimal` with `totalDigits 20` / `fractionDigits 2` and NO
 * `minInclusive`, so a negative amount is schema-valid. Nothing downstream will ever complain,
 * which is why it is refused here, at the boundary, before a consecutive number is drawn.
 *
 * `src/format/canonical.ts` refuses it a second time at the formatting boundary. That is
 * deliberate redundancy on a five-year statutory record, not an accident.
 *
 * ---------------------------------------------------------------------------
 *  WHAT THIS MODULE DELIBERATELY DOES NOT DO
 * ---------------------------------------------------------------------------
 *
 *  * **No two-decimal formatting.** That happens exactly once, at the canonical-form boundary in
 *    `src/format/canonical.ts` (`formatAmount`). `src/core/tax.ts` imports it rather than growing
 *    a second implementation that agrees today.
 *  * **No Danish cash rounding.** `U4-BRIEF.md` §1.4 routes it out of 2b to the tender item, and
 *    §7 R-8 fixes where it will live when it arrives: **on the tender, never on the line**. A line
 *    is the VAT base and rounding it would move the VAT. What 2b enforces instead is the invariant
 *    that makes the later change safe — `assertTendersBalanceHeader` below requires Σ tender
 *    magnitudes to equal the header magnitude EXACTLY, so a rounding difference has to be an
 *    explicit tender and cannot be absorbed silently.
 *  * **No currency arithmetic across currencies.** Every amount in one transaction is in the
 *    transaction's own currency (CONTRACT §4.3); exchange is a later item.
 */
import type { MinorUnits } from '../contract/types';

/** Re-exported so a caller can spell the money type without reaching past this module. */
export type { MinorUnits };

/**
 * A refusal at the money boundary. Thrown BEFORE a consecutive number is allocated, which is the
 * property O-15's acceptance test asserts: a refused amount consumes no number and writes no row.
 */
export class MoneyError extends Error {
  constructor(
    readonly field: string,
    readonly detail: string,
  ) {
    super(`${field} ${detail}`);
    this.name = 'MoneyError';
  }
}

/**
 * Canonical base-10 magnitude text: no sign, no separators, no leading zeros, no decimal point,
 * no exponent. This is the wire form amounts take in the `sale.finalised` payload (§7 R-3 pins
 * amounts there as base-10 integer STRINGS, because JSON has no integer type that survives a
 * `bigint` and `JSON.stringify` throws on one).
 */
const MAGNITUDE_TEXT = /^(?:0|[1-9][0-9]*)$/;

/**
 * Names what a rejected value actually was, including its constructor for objects.
 *
 * Exported because `src/core/tax.ts` refuses the same class of value and a second copy of this
 * would be a second copy that drifts. `String(value)` rather than any numeric conversion, so this
 * diagnostic cannot itself become the float path the module exists to forbid.
 */
export function describeValue(value: unknown): string {
  if (value === null) return 'null';
  const kind = typeof value;
  if (kind === 'object') {
    const name = (value as { constructor?: { name?: string } }).constructor?.name;
    return `an object (${name ?? 'anonymous'})`;
  }
  if (kind === 'undefined') return 'undefined';
  if (kind === 'function') return 'a function';
  if (kind === 'symbol') return 'a symbol';
  return `a ${kind} (${String(value)})`;
}

/**
 * The runtime half of "no float in any money path" (O-19, NF-3) and of "no negative magnitude"
 * (O-15, P-D7).
 *
 * `typeof value === 'bigint'` is the whole check for the first part, and it is exact: a `number`
 * fails it whether it is `50`, `50.0` or `49.999999999999996`. There is deliberately no coercion
 * path — no `BigInt(value)` fallback for a numeric input — because a coercion is precisely how a
 * float that has already lost precision gets laundered into an exact type.
 */
export function assertMinorUnits(value: unknown, field: string): MinorUnits {
  if (typeof value !== 'bigint') {
    throw new MoneyError(
      field,
      `is ${describeValue(value)}, not a bigint; money is integer minor units and a number is never ` +
        'accepted, not even a whole one (C7, NF-3). Nothing coerces it for you.',
    );
  }
  if (value < 0n) {
    throw new MoneyError(
      field,
      `is negative (${String(value)}); amounts are magnitudes and the sign is carried by amntTp ` +
        '(P-D7). The authority applies abs() before applying that sign, so a leading "-" would ' +
        'be silently swallowed rather than rejected.',
    );
  }
  return value;
}

/**
 * Parses the payload/wire form of an amount. Strict by construction: `'-1'`, `'1.5'`, `'1e3'`,
 * `'01'`, `''`, `' 1'` and `'0x10'` are all refused, so a malformed amount cannot become a
 * plausible-looking number.
 */
export function minorUnitsFromText(value: unknown, field: string): MinorUnits {
  if (typeof value !== 'string') {
    throw new MoneyError(
      field,
      `is ${describeValue(value)}, not a string; payload amounts are base-10 integer text (§7 R-3).`,
    );
  }
  if (!MAGNITUDE_TEXT.test(value)) {
    throw new MoneyError(
      field,
      `is ${JSON.stringify(value)}, which is not a canonical base-10 magnitude ` +
        '(/^(?:0|[1-9][0-9]*)$/): no sign, no decimal point, no exponent, no leading zeros.',
    );
  }
  return BigInt(value);
}

/** The inverse of {@link minorUnitsFromText}. Validates first, so a negative can never be written. */
export function minorUnitsToText(value: unknown, field: string): string {
  return String(assertMinorUnits(value, field));
}

/**
 * Adds a list of magnitudes, validating each one on the way in so the failure names the offending
 * element rather than the sum.
 */
export function sumMinorUnits(values: Iterable<unknown>, field: string): MinorUnits {
  let total = 0n;
  let index = 0;
  for (const value of values) {
    total += assertMinorUnits(value, `${field}[${index}]`);
    index += 1;
  }
  return total;
}

/**
 * The in/ex pair on a line or on the header: both are magnitudes, and the EXCLUSIVE amount can
 * never exceed the INCLUSIVE one. Returns the VAT, which is the difference.
 *
 * `ex > in` would make `vatAmnt` negative. Under XSD v1.0.4 that is schema-VALID — `Decimal8` lost
 * `minInclusive="0"` between v1.0.3 and v1.0.4, and `Decimal8` is what types `vatPerc`
 * (`docs/SAFT-SUFFICIENCY.md` §0.1 trap 1) — so again nothing downstream complains. It is refused
 * here. §7 R-9 keeps the same property at transaction level by refusing mixed `C`/`D` lines in one
 * sale, which is the other way a header could end up with `ex > in`.
 */
export function vatOfAmountPair(
  inMinor: unknown,
  exMinor: unknown,
  field: string,
): MinorUnits {
  const inclusive = assertMinorUnits(inMinor, `${field}.in`);
  const exclusive = assertMinorUnits(exMinor, `${field}.ex`);
  if (exclusive > inclusive) {
    throw new MoneyError(
      field,
      `has ex (${String(exclusive)}) greater than in (${String(inclusive)}); the VAT would be ` +
        'negative, which XSD v1.0.4 accepts and no downstream check would catch.',
    );
  }
  return inclusive - exclusive;
}

/**
 * **§7 R-8.** Σ tender magnitudes must equal the header's inclusive magnitude EXACTLY.
 *
 * Not "within a rounding tolerance", and not "after rounding". There is no tolerance on a
 * statutory document: a kassebon that does not add up is a kassebon that does not add up. When
 * Danish cash rounding arrives (routed out of 2b, §1.4), it arrives as its own tender line so that
 * this equality still holds exactly — which is the whole reason the rule is stated as equality
 * rather than as a comparison with slack.
 */
export function assertTendersBalanceHeader(
  tenderMinorAmounts: Iterable<unknown>,
  headerInMinor: unknown,
  field = 'payments',
): MinorUnits {
  const header = assertMinorUnits(headerInMinor, 'transAmntInMinor');
  const total = sumMinorUnits(tenderMinorAmounts, field);
  if (total !== header) {
    throw new MoneyError(
      field,
      `sum to ${String(total)} minor units but the header is ${String(header)}; Σ tenders must ` +
        'equal the header amount exactly (§7 R-8). Cash rounding, when it lands, is its own ' +
        'tender and never an adjustment to a line.',
    );
  }
  return total;
}
