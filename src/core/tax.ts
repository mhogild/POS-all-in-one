/**
 * Tax — item 2b, build sub-unit **U-4a**. Obligations **O-6 (builder half)**, **O-10** and **O-21**.
 *
 * ===========================================================================
 *  THE RULE LIVES ON THE LINE. THAT IS THE WHOLE MECHANISM BEHIND AC-3.
 * ===========================================================================
 *
 * VAT is computed PER LINE, and the rule as applied is recorded ON that line
 * (`transaction_line.tax_rule`, jsonb). Nothing in this module — and nothing downstream of it —
 * ever looks a rate up at read time. That is why a historical receipt re-derives byte-for-byte
 * after a VAT-rate change (AC-3, R-10, C7): the rate it prints came off the line it was issued
 * from, not off today's configuration. `src/receipt/render.ts` treats the rule as OPAQUE data and
 * reads `label` and nothing else for display.
 *
 * ---------------------------------------------------------------------------
 *  R-A / O-21 — THE jsonb SHAPE, PINNED
 * ---------------------------------------------------------------------------
 *
 * `docs/SAFT-SUFFICIENCY.md` residue **R-A** records that `tax_rule`'s shape is pinned by no
 * frozen document, and that `ctLine/vat`'s sufficiency therefore depends on a shape U-4 chooses.
 * This is that shape. Machine-read from `SAF-T.xsd` **v1.0.4** inside `tools/authority/saf-t.zip`
 * (lines 926-948), `ctLine/vat` is `minOccurs="0"` with six children:
 *
 *   | child        | XSD type                | Req | derived from `TaxRuleV1` by `deriveCtLineVat` |
 *   |--------------|-------------------------|-----|-----------------------------------------------|
 *   | `vatCode`    | `String20`              | O   | `vatCode`, omitted when absent                |
 *   | `vatPerc`    | `Decimal8` (8 tot, 3 fr)| O   | `rateBasisPoints` / 100, two fraction digits  |
 *   | `vatAmnt`    | `Amount2decimals`       | **M** | `lineAmntInMinor − lineAmntExMinor`         |
 *   | `vatAmntTp`  | `Debitcredittype`       | O   | the line's own `amntTp`                       |
 *   | `vatBasAmnt` | `Amount2decimals`       | O   | `lineAmntExMinor`                             |
 *   | `accID`      | `IdentificationString36`| O   | `accId`, omitted when absent                  |
 *
 * All six are derivable with `bigint` and string arithmetic only — no float appears at any step,
 * and the two-decimal rendering is `src/format/canonical.ts`'s `formatAmount`, reused rather than
 * reimplemented (CONTRACT: formatting to two decimals happens in exactly one place).
 *
 * ⚠️ The SAF-T XML writer itself is **item 16**, not this unit. What U-4a owes is that the data is
 * THERE and derivable; `deriveCtLineVat` is the proof, and `tests/core/tax.test.ts` executes it.
 * The CONTRACT addendum that publishes this shape to callers lands with **U-4b** (contract 1.4.0),
 * which owns `docs/CONTRACT.md`; U-4a owns no contract file and edits none.
 *
 * ---------------------------------------------------------------------------
 *  WHY `rateBasisPoints` IS A STRING AND NOT A NUMBER OR A bigint (O-10, O-19)
 * ---------------------------------------------------------------------------
 *
 * The rule is persisted to `jsonb` through `JSON.stringify`, so every value in it must be
 * JSON-plain. A `bigint` makes `JSON.stringify` THROW; a `number` would put a float type in the
 * middle of the one structure that decides how much VAT was charged. Base-10 integer text is
 * exact, JSON-plain, and round-trips through `jsonb` unchanged. Basis points (hundredths of a
 * percent) give 25 % = `'2500'` and 12.5 % = `'1250'` with no fractional representation anywhere.
 *
 * ---------------------------------------------------------------------------
 *  THE F-A PATH, AND WHY `assertJsonPlain` IS NOT DEFENSIVE PROGRAMMING (O-10)
 * ---------------------------------------------------------------------------
 *
 * `render.ts` groups VAT lines by a canonical key over the WHOLE rule, not just its display
 * fields. A key whose value is explicitly `undefined` is present in memory and absent after a
 * `jsonb` round trip, so the in-memory render and the re-derived render group DIFFERENTLY and the
 * receipt bytes stop matching — silently, five years later. Same for a `Date` (renders as a
 * string after the round trip), a `Map` (serialises as `{}`) and a class instance (loses its
 * prototype). That is V-7 finding **F-A**, found on real data, not a hypothetical. `buildTaxRule`
 * never emits an `undefined` key, and `assertTaxRuleV1` refuses one on the way back in.
 */
import type { AmountType, MinorUnits } from '../contract/types';
import { formatAmount } from '../format/canonical';
import { describeValue, vatOfAmountPair } from './money';

/** A refusal of a tax rule. Thrown at ingress (I-2), before any consecutive number is allocated. */
export class TaxRuleError extends Error {
  constructor(
    readonly field: string,
    readonly detail: string,
  ) {
    super(`${field} ${detail}`);
    this.name = 'TaxRuleError';
  }
}

/**
 * The version of the `tax_rule` jsonb shape, carried INSIDE the rule.
 *
 * A richer rule is a **version 2**, never an edit to version 1 — the rows are append-only and a
 * five-year-old line must keep meaning what it meant. `assertTaxRuleV1` therefore refuses unknown
 * keys rather than carrying them: a rule it cannot fully account for is a rule whose VAT grouping
 * it cannot promise to reproduce.
 */
export const TAX_RULE_SCHEMA_VERSION = 1;

/** `vatCode` is SAF-T `String20`; `accID` is `IdentificationString36` (XSD v1.0.4). */
const MAX_LENGTH = { label: 200, vatCode: 20, accId: 36 } as const;

/** Basis points as canonical base-10 text — hundredths of a percent. `'2500'` is 25 %. */
const BASIS_POINTS_TEXT = /^(?:0|[1-9][0-9]*)$/;

/** XSD v1.0.4 `Decimal8`: `totalDigits 8`. Counted on the rendered value, digits only. */
const DECIMAL8_TOTAL_DIGITS = 8;

/**
 * `transaction_line.tax_rule`, version 1 — the rule AS APPLIED, on the line.
 *
 * Deliberately small. Every key here participates in the renderer's VAT grouping key, so each one
 * is a way for two lines to stop sharing a VAT group; a key that earns nothing costs correctness.
 * There is no `rate` display string beside `label`, because two display fields can disagree and
 * `label` is the one the renderer prefers and O-6 makes mandatory.
 */
export interface TaxRuleV1 {
  readonly schemaVersion: typeof TAX_RULE_SCHEMA_VERSION;
  /**
   * **O-6.** What the receipt prints, e.g. `'Moms 25%'`. MANDATORY: without it the renderer falls
   * back to the canonical JSON of the rule and a customer's kassebon shows `{"rateBasisPoints":…}`.
   *
   * Caller text. It is already NFC by the time it reaches here — **D-85** normalises every
   * caller-supplied text field at finalisation ingress (I-1), which runs BEFORE this module (I-2)
   * and before numbering and signing. This module does not normalise and must not: normalising
   * twice in two places is how the two places drift.
   */
  readonly label: string;
  /** Hundredths of a percent, as canonical base-10 text. `'2500'` = 25 %. Derives `vatPerc`. */
  readonly rateBasisPoints: string;
  /** SAF-T `vatCode` (`String20`), when the café has one. Omitted entirely when it does not. */
  readonly vatCode?: string;
  /** SAF-T `accID` (`IdentificationString36`). Omitted entirely when absent — never `null`. */
  readonly accId?: string;
}

/** What `buildTaxRule` accepts. Optional keys may be absent OR `undefined`; neither is emitted. */
export interface TaxRuleInput {
  readonly label: string;
  /** `bigint` here, because this is code rather than wire, and 2500n cannot be a float. */
  readonly rateBasisPoints: bigint;
  readonly vatCode?: string;
  readonly accId?: string;
}

/** `ctLine/vat` as SAF-T v1.0.4 defines it. Every value is a string; item 16 writes the XML. */
export interface CtLineVat {
  readonly vatCode?: string;
  readonly vatPerc: string;
  readonly vatAmnt: string;
  readonly vatAmntTp: AmountType;
  readonly vatBasAmnt: string;
  readonly accID?: string;
}

function assertText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') {
    throw new TaxRuleError(field, `is ${describeValue(value)}, not a string.`);
  }
  if (value.length === 0) {
    throw new TaxRuleError(field, 'is empty.');
  }
  if (value.length > max) {
    throw new TaxRuleError(field, `is ${String(value.length)} characters; the limit is ${String(max)}.`);
  }
  return value;
}

/**
 * The ONE gate every `rateBasisPoints` passes through, whichever door it came in by —
 * `buildTaxRule` (code) or `assertTaxRuleV1` (a jsonb column, a payload, the wire).
 *
 * ---------------------------------------------------------------------------
 *  WHY THE DIGIT BOUND IS ENFORCED HERE AND NOT ONLY AT RENDER TIME
 * ---------------------------------------------------------------------------
 *
 * `vatPercFromBasisPoints` owns the XSD `Decimal8` `totalDigits 8` bound, and for a while it was
 * the only thing that checked it. That put the refusal in the wrong place on an APPEND-ONLY table:
 * a rate of `100000000` basis points would build, be written to `transaction_line.tax_rule`, and be
 * numbered and signed — and then item 16's SAF-T export would throw, every time, on a row that can
 * never be corrected. The module's docstring says refusals happen at ingress (I-2), before a
 * consecutive number is drawn. This is what makes that true of the rate as well.
 *
 * The bound is DERIVED, not restated: this function calls the renderer and discards the result,
 * so `vatPercFromBasisPoints` remains the single place the `Decimal8` limit is written down. A
 * second copy of `8` here is a second copy that agrees today and drifts later.
 */
function assertBasisPoints(value: unknown, field: string): string {
  if (typeof value !== 'string' || !BASIS_POINTS_TEXT.test(value)) {
    throw new TaxRuleError(
      field,
      `is ${describeValue(value)}; it must be canonical base-10 text, hundredths of a ` +
        "percent ('2500' is 25%).",
    );
  }
  // Throws if the rate could not be rendered as a schema-valid `vatPerc`. The value is what we
  // return; the rendering is only ever used as the test.
  vatPercFromBasisPoints(value, field);
  return value;
}

/**
 * **O-10.** Refuses anything `JSON.stringify` would change, drop or throw on.
 *
 * Not a taste check. Each refusal below corresponds to a way the same rule renders into two
 * different VAT groupings either side of a `jsonb` round trip:
 *
 *   * explicit `undefined`   — present in memory, gone after the round trip (F-A, the real one)
 *   * `Date`                 — an object in memory, an ISO string after
 *   * `Map` / `Set`          — serialise as `{}`, losing every entry silently
 *   * class instance         — loses its prototype, and `toJSON` can emit anything at all
 *   * `bigint`               — `JSON.stringify` THROWS, at finalisation, on a real sale
 *   * `NaN` / `±Infinity`    — serialise as `null`
 *   * function / symbol      — dropped from objects, `null` inside arrays
 *   * a cycle                — `JSON.stringify` throws
 */
export function assertJsonPlain(value: unknown, field: string, seen: Set<object> = new Set()): void {
  if (value === null) return;
  const kind = typeof value;
  if (kind === 'string' || kind === 'boolean') return;
  if (kind === 'number') {
    if (!Number.isFinite(value)) {
      throw new TaxRuleError(field, `is ${describeValue(value)}, which JSON.stringify writes as null.`);
    }
    return;
  }
  if (kind === 'undefined') {
    throw new TaxRuleError(
      field,
      'is explicitly undefined. It survives in memory and vanishes through jsonb, so the same ' +
        'rule groups VAT one way when rendered and another way when re-derived (V-7 finding F-A). ' +
        'Omit the key, or give it null.',
    );
  }
  if (kind === 'bigint') {
    throw new TaxRuleError(
      field,
      'is a bigint. JSON.stringify throws on one, so this would fail at finalisation on a real ' +
        'sale. Amounts and rates travel as base-10 integer TEXT inside a tax rule.',
    );
  }
  if (kind !== 'object') {
    throw new TaxRuleError(field, `is ${describeValue(value)}, which is not JSON-plain.`);
  }

  const object = value as object;
  if (seen.has(object)) {
    throw new TaxRuleError(field, 'is part of a cycle; JSON.stringify would throw.');
  }
  seen.add(object);

  if (Array.isArray(object)) {
    object.forEach((item, index) => assertJsonPlain(item, `${field}[${String(index)}]`, seen));
    seen.delete(object);
    return;
  }

  const prototype = Object.getPrototypeOf(object) as object | null;
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TaxRuleError(
      field,
      `is ${describeValue(value)}, not a plain object. A Date becomes a string, a Map becomes {}, ` +
        'and a class instance loses its prototype — each of which regroups the receipt on ' +
        're-derivation while looking correct in memory.',
    );
  }
  if (typeof (object as { toJSON?: unknown }).toJSON === 'function') {
    throw new TaxRuleError(field, 'carries a toJSON method, which can emit anything at all.');
  }

  for (const key of Object.keys(object)) {
    assertJsonPlain((object as Record<string, unknown>)[key], `${field}.${key}`, seen);
  }
  seen.delete(object);
}

/**
 * Builds a version-1 tax rule. **O-6**: a rule without a `label` cannot be built at all.
 *
 * Optional keys are assigned CONDITIONALLY rather than spread, which is the single line that makes
 * `tax-rule-builder-never-emits-undefined-keys` hold: `{ ...input }` from a partial would carry
 * `vatCode: undefined` into the object, `Object.keys` would list it, and `render.ts`'s canonical
 * key would include it — until the jsonb round trip removed it. The final `assertTaxRuleV1` is not
 * a formality; it is what stops this function ever returning something it cannot read back.
 */
export function buildTaxRule(input: TaxRuleInput, field = 'taxRule'): TaxRuleV1 {
  if (typeof input !== 'object' || input === null) {
    throw new TaxRuleError(field, `is ${describeValue(input)}, not an object.`);
  }
  const label = assertText(input.label, `${field}.label`, MAX_LENGTH.label);

  if (typeof input.rateBasisPoints !== 'bigint') {
    throw new TaxRuleError(
      `${field}.rateBasisPoints`,
      `is ${describeValue(input.rateBasisPoints)}, not a bigint. A rate in the middle of a money ` +
        'path is an integer or it is nothing (C7).',
    );
  }
  if (input.rateBasisPoints < 0n) {
    throw new TaxRuleError(
      `${field}.rateBasisPoints`,
      `is negative (${String(input.rateBasisPoints)}). XSD v1.0.4 dropped Decimal8's ` +
        'minInclusive="0", so a negative vatPerc is schema-VALID and nothing downstream refuses it.',
    );
  }

  const rule: Record<string, unknown> = {
    schemaVersion: TAX_RULE_SCHEMA_VERSION,
    label,
    // Entry point 1 of 2. The refusal names the builder's own field and happens before anything is
    // assembled, rather than surfacing later out of the read-back validator this function ends in.
    rateBasisPoints: assertBasisPoints(String(input.rateBasisPoints), `${field}.rateBasisPoints`),
  };
  if (input.vatCode !== undefined) {
    rule['vatCode'] = assertText(input.vatCode, `${field}.vatCode`, MAX_LENGTH.vatCode);
  }
  if (input.accId !== undefined) {
    rule['accId'] = assertText(input.accId, `${field}.accId`, MAX_LENGTH.accId);
  }

  return assertTaxRuleV1(rule, field);
}

/**
 * The read-back validator — the one that runs on a value that came out of `jsonb`, out of a
 * `sale.finalised` payload, or off the wire. **O-6** (a rule without `label` is refused) and
 * **O-10** (nothing that is not JSON-plain gets through).
 *
 * Unknown keys are REFUSED. A version-1 rule is closed, because the renderer's VAT grouping is a
 * function of the whole rule: a key this module cannot account for is a key it cannot promise to
 * reproduce identically in year four. A richer rule is version 2.
 */
export function assertTaxRuleV1(value: unknown, field = 'taxRule'): TaxRuleV1 {
  assertJsonPlain(value, field);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TaxRuleError(field, `is ${describeValue(value)}, not a tax-rule object.`);
  }
  const rule = value as Record<string, unknown>;

  if (rule['schemaVersion'] !== TAX_RULE_SCHEMA_VERSION) {
    throw new TaxRuleError(
      `${field}.schemaVersion`,
      `is ${describeValue(rule['schemaVersion'])}; this validator reads version ` +
        `${String(TAX_RULE_SCHEMA_VERSION)} only.`,
    );
  }
  const label = assertText(rule['label'], `${field}.label`, MAX_LENGTH.label);

  // Entry point 2 of 2, and the one that matters most: this is what a rule coming back out of a
  // jsonb column, a `sale.finalised` payload or the wire passes through. A rule written before this
  // bound existed is refused HERE rather than at SAF-T export time.
  const rateBasisPoints = assertBasisPoints(rule['rateBasisPoints'], `${field}.rateBasisPoints`);

  const known = new Set(['schemaVersion', 'label', 'rateBasisPoints', 'vatCode', 'accId']);
  for (const key of Object.keys(rule)) {
    if (!known.has(key)) {
      throw new TaxRuleError(
        `${field}.${key}`,
        'is not part of tax rule version 1. A richer rule is version 2, never an edit to ' +
          'version 1 — the lines carrying version 1 are append-only.',
      );
    }
    if (rule[key] === undefined) {
      throw new TaxRuleError(`${field}.${key}`, 'is explicitly undefined (see assertJsonPlain).');
    }
  }

  const out: Record<string, unknown> = { schemaVersion: TAX_RULE_SCHEMA_VERSION, label, rateBasisPoints };
  if (rule['vatCode'] !== undefined) {
    out['vatCode'] = assertText(rule['vatCode'], `${field}.vatCode`, MAX_LENGTH.vatCode);
  }
  if (rule['accId'] !== undefined) {
    out['accId'] = assertText(rule['accId'], `${field}.accId`, MAX_LENGTH.accId);
  }
  return out as unknown as TaxRuleV1;
}

/**
 * Renders basis points as SAF-T `vatPerc` — XSD v1.0.4 `Decimal8`, `totalDigits 8`,
 * `fractionDigits 3`. Integer division and a `padStart`; no float touches this.
 *
 * Two fraction digits are emitted, which is exactly what basis points can express and is within
 * the three the type allows. The `totalDigits` guard is checked on the RENDERED value rather than
 * on the input, because that is the string the schema validates.
 */
export function vatPercFromBasisPoints(rateBasisPoints: string, field = 'taxRule.rateBasisPoints'): string {
  if (typeof rateBasisPoints !== 'string' || !BASIS_POINTS_TEXT.test(rateBasisPoints)) {
    throw new TaxRuleError(field, `is ${describeValue(rateBasisPoints)}; expected canonical base-10 text.`);
  }
  const points = BigInt(rateBasisPoints);
  const whole = points / 100n;
  const fraction = points % 100n;
  const rendered = `${String(whole)}.${String(fraction).padStart(2, '0')}`;
  const digits = rendered.length - 1;
  if (digits > DECIMAL8_TOTAL_DIGITS) {
    throw new TaxRuleError(
      field,
      `renders vatPerc as ${rendered}, which has ${String(digits)} digits; XSD v1.0.4 Decimal8 ` +
        `allows ${String(DECIMAL8_TOTAL_DIGITS)}.`,
    );
  }
  return rendered;
}

/** A stored line, as much of it as `ctLine/vat` needs. Amounts are magnitudes in minor units. */
export interface TaxedLine {
  readonly lineAmntInMinor: MinorUnits;
  readonly lineAmntExMinor: MinorUnits;
  readonly amntTp: AmountType;
  readonly taxRule: unknown;
}

/**
 * **O-21.** Derives `ctLine/vat` from a stored line, using `bigint` and string arithmetic only.
 *
 * `vatAmnt = in − ex` and `vatBasAmnt = ex` are arithmetic over two magnitudes that were RECORDED
 * at finalisation, so they reproduce exactly however the rate has moved since. `vatPerc` comes off
 * the rule on the line, never off a rate table. `formatAmount` is `src/format/canonical.ts`'s —
 * the single two-decimal formatter in this repository, reused rather than reimplemented.
 */
export function deriveCtLineVat(line: TaxedLine, field = 'line'): CtLineVat {
  const rule = assertTaxRuleV1(line.taxRule, `${field}.taxRule`);
  const vat = vatOfAmountPair(line.lineAmntInMinor, line.lineAmntExMinor, field);
  if (line.amntTp !== 'C' && line.amntTp !== 'D') {
    throw new TaxRuleError(`${field}.amntTp`, `is ${describeValue(line.amntTp)}; expected 'C' or 'D'.`);
  }

  const out: Record<string, unknown> = {
    vatPerc: vatPercFromBasisPoints(rule.rateBasisPoints, `${field}.taxRule.rateBasisPoints`),
    vatAmnt: formatAmount(vat),
    vatAmntTp: line.amntTp,
    vatBasAmnt: formatAmount(line.lineAmntExMinor),
  };
  if (rule.vatCode !== undefined) out['vatCode'] = rule.vatCode;
  if (rule.accId !== undefined) out['accID'] = rule.accId;
  return out as unknown as CtLineVat;
}
