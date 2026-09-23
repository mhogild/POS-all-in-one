/**
 * U-4a · tax. Obligations **O-6 (builder half)**, **O-10** and **O-21**.
 *
 * The jsonb round trip that O-10 names — through a real `transaction_line.tax_rule` column, on both
 * legs — is `tests/core/tax-jsonb.test.ts`, because it needs a migrated database. Everything here
 * is pure and needs none.
 */
import { describe, expect, it } from 'vitest';

import {
  assertJsonPlain,
  assertTaxRuleV1,
  buildTaxRule,
  deriveCtLineVat,
  TAX_RULE_SCHEMA_VERSION,
  TaxRuleError,
  vatPercFromBasisPoints,
} from '../../src/core/tax';

const STANDARD = { label: 'Moms 25%', rateBasisPoints: 2500n } as const;

describe('O-6 (builder half) · every tax rule carries a label', () => {
  it('every-tax-rule-has-a-label', () => {
    // Without a label the renderer falls back to the canonical JSON of the rule, and a customer's
    // kassebon prints `{"rateBasisPoints":"2500",...}`. So the rule cannot be BUILT without one,
    // and cannot be READ BACK without one either — the second half matters because a rule can
    // reach us out of a jsonb column that was written before this rule existed.
    expect(buildTaxRule(STANDARD).label).toBe('Moms 25%');

    // @ts-expect-error the omission is the point of the test
    expect(() => buildTaxRule({ rateBasisPoints: 2500n })).toThrow(TaxRuleError);
    // @ts-expect-error same
    expect(() => buildTaxRule({ rateBasisPoints: 2500n })).toThrow(/taxRule\.label is undefined/);

    expect(() => buildTaxRule({ ...STANDARD, label: '' })).toThrow(/taxRule\.label is empty/);
    // @ts-expect-error a non-string label
    expect(() => buildTaxRule({ ...STANDARD, label: 25 })).toThrow(/not a string/);

    expect(() =>
      assertTaxRuleV1({ schemaVersion: 1, rateBasisPoints: '2500' }),
    ).toThrow(/taxRule\.label is undefined/);
  });
});

describe('O-10 · a tax rule is JSON-plain, and the builder never emits an undefined key', () => {
  it('tax-rule-builder-never-emits-undefined-keys', () => {
    // The F-A path, as a property over every way a caller can spread a partial input. A key whose
    // value is explicitly `undefined` is PRESENT in memory and ABSENT after a jsonb round trip, so
    // `render.ts`'s canonical VAT-grouping key differs between the receipt as issued and the
    // receipt as re-derived. Byte-committed and digested, five years apart.
    const optionals = ['vatCode', 'accId'] as const;
    const values: Record<string, string> = { vatCode: 'S25', accId: '4010' };

    // 3^2 = 9 combinations: key absent, key present as undefined, key present with a value.
    const states = ['absent', 'undefined', 'value'] as const;
    let built = 0;
    for (const a of states) {
      for (const b of states) {
        const input: Record<string, unknown> = { ...STANDARD };
        [a, b].forEach((state, index) => {
          const key = optionals[index] as string;
          if (state === 'undefined') input[key] = undefined;
          if (state === 'value') input[key] = values[key];
        });

        const rule = buildTaxRule(input as never) as unknown as Record<string, unknown>;
        built += 1;

        for (const key of Object.keys(rule)) {
          expect(rule[key], `${key} in ${JSON.stringify([a, b])}`).not.toBeUndefined();
        }
        // The load-bearing assertion: the object and its jsonb image have the SAME key set.
        expect(Object.keys(rule).sort()).toEqual(
          Object.keys(JSON.parse(JSON.stringify(rule)) as object).sort(),
        );
        expect(JSON.parse(JSON.stringify(rule))).toEqual(rule);
      }
    }
    expect(built).toBe(9);
  });

  it('refuses every value jsonb would change, drop or throw on', () => {
    const cases: ReadonlyArray<readonly [string, unknown]> = [
      ['explicit undefined', { schemaVersion: 1, label: 'x', rateBasisPoints: '2500', accId: undefined }],
      ['a Date', { schemaVersion: 1, label: 'x', rateBasisPoints: '2500', when: new Date(0) }],
      ['a Map', { schemaVersion: 1, label: 'x', rateBasisPoints: '2500', m: new Map() }],
      ['a Set', { schemaVersion: 1, label: 'x', rateBasisPoints: '2500', s: new Set() }],
      ['a bigint', { schemaVersion: 1, label: 'x', rateBasisPoints: 2500n }],
      ['NaN', { schemaVersion: 1, label: 'x', rateBasisPoints: '2500', n: Number.NaN }],
      ['Infinity', { schemaVersion: 1, label: 'x', rateBasisPoints: '2500', n: Number.POSITIVE_INFINITY }],
      ['a function', { schemaVersion: 1, label: 'x', rateBasisPoints: '2500', f: () => 1 }],
      ['a class instance', { schemaVersion: 1, label: 'x', rateBasisPoints: '2500', e: new TaxRuleError('a', 'b') }],
    ];
    for (const [name, value] of cases) {
      expect(() => assertTaxRuleV1(value), name).toThrow(TaxRuleError);
    }

    // A cycle: JSON.stringify throws, so this has to be refused before the INSERT rather than
    // during it, where it would abort a finalisation that has already drawn a number.
    const cyclic: Record<string, unknown> = { schemaVersion: 1, label: 'x', rateBasisPoints: '2500' };
    cyclic['self'] = cyclic;
    expect(() => assertJsonPlain(cyclic, 'taxRule')).toThrow(/cycle/);
  });

  it('refuses a key it does not know, because version 1 is closed', () => {
    // The renderer groups VAT by a canonical key over the WHOLE rule. A key this module cannot
    // account for is a key it cannot promise to reproduce in year four. A richer rule is version 2.
    expect(() =>
      assertTaxRuleV1({ schemaVersion: 1, label: 'x', rateBasisPoints: '2500', legacyKey: 'y' }),
    ).toThrow(/not part of tax rule version 1/);
    expect(() =>
      assertTaxRuleV1({ schemaVersion: 2, label: 'x', rateBasisPoints: '2500' }),
    ).toThrow(/this validator reads version 1 only/);
    expect(assertTaxRuleV1({ ...buildTaxRule(STANDARD) }).schemaVersion).toBe(TAX_RULE_SCHEMA_VERSION);
  });

  it('refuses a rate that is not exact integer text', () => {
    for (const bad of ['25', '2500.0', '-2500', '2.5e3', '02500', 2500, 25.0]) {
      const rule = { schemaVersion: 1, label: 'x', rateBasisPoints: bad };
      if (bad === '25') {
        // '25' IS canonical text — 0.25 %. Wrong for a 25 % rate, but not malformed, and a
        // validator that guessed here would be inventing a rate on a statutory document.
        expect(assertTaxRuleV1(rule).rateBasisPoints).toBe('25');
      } else {
        expect(() => assertTaxRuleV1(rule), String(bad)).toThrow(TaxRuleError);
      }
    }
    // @ts-expect-error the builder takes a bigint, so a float cannot be spelled at all
    expect(() => buildTaxRule({ label: 'x', rateBasisPoints: 25.5 })).toThrow(/not a bigint/);
    expect(() => buildTaxRule({ label: 'x', rateBasisPoints: -2500n })).toThrow(/is negative/);
  });

  it('refuses-a-rate-that-cannot-render-as-a-schema-valid-vatPerc', () => {
    // ⚠️ THE APPEND-ONLY ARGUMENT, and the reason this refusal is at the boundary rather than at
    // render time. `transaction_line` cannot be corrected. A rate the XSD cannot express would
    // otherwise build, be written to `tax_rule`, and be NUMBERED AND SIGNED — and then item 16's
    // SAF-T export would throw on that row, every time, forever. The bound belongs where the
    // module's docstring says all its refusals are: at ingress (I-2), before a number is drawn.
    //
    // Both doors are tested, because a rule reaches `tax_rule` through either: `buildTaxRule` from
    // code, and `assertTaxRuleV1` from a jsonb column, a payload or the wire. The read-back door is
    // the one that also catches a row written before this bound existed.
    const TOO_MANY_DIGITS = 100_000_000n; // vatPerc would render '1000000.00' — 9 digits, Decimal8 allows 8

    // Door 1 — the builder.
    expect(() => buildTaxRule({ label: 'x', rateBasisPoints: TOO_MANY_DIGITS })).toThrow(TaxRuleError);
    expect(() => buildTaxRule({ label: 'x', rateBasisPoints: TOO_MANY_DIGITS })).toThrow(
      /taxRule\.rateBasisPoints renders vatPerc as 1000000\.00, which has 9 digits; XSD v1\.0\.4 Decimal8 allows 8/,
    );

    // Door 2 — read-back. Written as raw text, which is what actually comes out of a column.
    expect(() =>
      assertTaxRuleV1({ schemaVersion: 1, label: 'x', rateBasisPoints: '100000000' }),
    ).toThrow(TaxRuleError);
    expect(() =>
      assertTaxRuleV1({ schemaVersion: 1, label: 'x', rateBasisPoints: '100000000' }),
    ).toThrow(/Decimal8 allows 8/);

    // The boundary itself is ACCEPTED through both doors — an off-by-one here would refuse a legal
    // rate on a statutory document, which is its own defect.
    expect(buildTaxRule({ label: 'x', rateBasisPoints: 99_999_999n }).rateBasisPoints).toBe('99999999');
    expect(
      assertTaxRuleV1({ schemaVersion: 1, label: 'x', rateBasisPoints: '99999999' }).rateBasisPoints,
    ).toBe('99999999');

    // And a rule that passed the builder always survives its own read-back. The two doors cannot
    // disagree, because they are the same gate.
    expect(assertTaxRuleV1(buildTaxRule({ ...STANDARD })).rateBasisPoints).toBe('2500');
  });
});

describe('O-21 / R-A · the pinned shape derives ctLine/vat', () => {
  it('tax-rule-v1-derives-ctline-vat', () => {
    // SAF-T.xsd v1.0.4, lines 926-948: vatCode (String20, O) · vatPerc (Decimal8, O) ·
    // vatAmnt (Amount2decimals, M) · vatAmntTp (Debitcredittype, O) · vatBasAmnt (Amount2decimals,
    // O) · accID (IdentificationString36, O). Every one derivable with bigint/string arithmetic.
    const rule = buildTaxRule({ ...STANDARD, vatCode: 'S25', accId: '4010' });
    const vat = deriveCtLineVat({
      lineAmntInMinor: 12_500n,
      lineAmntExMinor: 10_000n,
      amntTp: 'C',
      taxRule: rule,
    });

    expect(vat).toEqual({
      vatCode: 'S25',
      vatPerc: '25.00',
      vatAmnt: '25.00', // in − ex = 2500 minor units
      vatAmntTp: 'C',
      vatBasAmnt: '100.00', // = ex
      accID: '4010',
    });

    // The mandatory child is the one that must never be missing.
    expect(vat.vatAmnt).toBeDefined();

    // A return derives the same magnitudes with the direction on `vatAmntTp` — the sign is never
    // on the amount (P-D7).
    expect(deriveCtLineVat({ ...{ lineAmntInMinor: 12_500n, lineAmntExMinor: 10_000n }, amntTp: 'D', taxRule: rule }))
      .toMatchObject({ vatAmnt: '25.00', vatAmntTp: 'D' });

    // The optional children are OMITTED, not emitted as null — jsonb and the XSD treat the two
    // differently, and `minOccurs="0"` means absent.
    const bare = deriveCtLineVat({
      lineAmntInMinor: 12_500n,
      lineAmntExMinor: 10_000n,
      amntTp: 'C',
      taxRule: buildTaxRule(STANDARD),
    });
    expect(Object.keys(bare).sort()).toEqual(['vatAmnt', 'vatAmntTp', 'vatBasAmnt', 'vatPerc']);
  });

  it('renders vatPerc inside Decimal8, from basis points, with no float anywhere', () => {
    expect(vatPercFromBasisPoints('2500')).toBe('25.00');
    expect(vatPercFromBasisPoints('1250')).toBe('12.50');
    expect(vatPercFromBasisPoints('0')).toBe('0.00');
    expect(vatPercFromBasisPoints('1')).toBe('0.01');
    // Decimal8 is totalDigits 8. Six integer digits plus our two fraction digits is the limit.
    expect(vatPercFromBasisPoints('99999999')).toBe('999999.99');
    expect(() => vatPercFromBasisPoints('100000000')).toThrow(/Decimal8 allows 8/);
  });

  it('refuses a line whose rule is anything other than a readable version-1 rule', () => {
    const line = { lineAmntInMinor: 12_500n, lineAmntExMinor: 10_000n, amntTp: 'C' } as const;
    expect(() => deriveCtLineVat({ ...line, taxRule: { rate: 25, basis: 'standard' } })).toThrow(TaxRuleError);
    expect(() => deriveCtLineVat({ ...line, taxRule: null })).toThrow(TaxRuleError);
    expect(() => deriveCtLineVat({ ...line, taxRule: '25%' })).toThrow(TaxRuleError);
  });
});

describe('AC-3 · the rate on the line, and nothing else, decides the VAT', () => {
  it('re-derives the same ctLine/vat after the standard rate has moved', () => {
    // The mechanism, at its smallest. A line issued at 25 % keeps deriving 25 % after the café's
    // configuration moves to 20 %, because `deriveCtLineVat` reads the rule off the LINE and there
    // is no rate table for it to consult. The full AC-3 test — finalise, change the rate, re-derive
    // the stored receipt, compare digests — belongs to U-4b, which owns the finalise path.
    const issued = {
      lineAmntInMinor: 12_500n,
      lineAmntExMinor: 10_000n,
      amntTp: 'C' as const,
      taxRule: buildTaxRule(STANDARD),
    };
    const before = deriveCtLineVat(issued);

    // "The rate changes" — a new rule, for new sales. The issued line is untouched, because the
    // journal is append-only and the rule travels on the row.
    const newRule = buildTaxRule({ label: 'Moms 20%', rateBasisPoints: 2000n });
    expect(deriveCtLineVat({ lineAmntInMinor: 12_000n, lineAmntExMinor: 10_000n, amntTp: 'C', taxRule: newRule }))
      .toMatchObject({ vatPerc: '20.00', vatAmnt: '20.00' });

    expect(deriveCtLineVat(issued)).toEqual(before);
    expect(before.vatPerc).toBe('25.00');
  });
});
