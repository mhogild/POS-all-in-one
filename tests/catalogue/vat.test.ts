/**
 * U-C1 · AC-10 — exactly two VAT classes, as a frozen code constant (D-162). No class table.
 */
import { describe, expect, it } from 'vitest';
import { assertTaxRuleV1 } from '../../src/core/tax';
import { CatalogueError } from '../../src/catalogue/errors';
import { DEFAULT_VAT_CODE, isVatClassCode, taxRuleFor, VAT_CLASSES } from '../../src/catalogue/vat';

describe('VAT_CLASSES', () => {
  it("holds exactly two classes, '1' and '0'", () => {
    expect(Object.keys(VAT_CLASSES).sort()).toEqual(['0', '1']);
  });

  it("'1' is standard 25 %, the default", () => {
    expect(VAT_CLASSES['1']).toEqual({
      vatCode: '1',
      standardVatCode: '1',
      rateBasisPoints: 2500n,
      label: 'Moms 25%',
      provisional: false,
    });
    expect(DEFAULT_VAT_CODE).toBe('1');
  });

  it("'0' is 0 % and provisional (D-158)", () => {
    expect(VAT_CLASSES['0']).toEqual({
      vatCode: '0',
      standardVatCode: '0',
      rateBasisPoints: 0n,
      label: 'Moms 0%',
      provisional: true,
    });
  });

  it('is deeply frozen: mutation throws in strict mode (ES modules are strict)', () => {
    expect(Object.isFrozen(VAT_CLASSES)).toBe(true);
    expect(Object.isFrozen(VAT_CLASSES['1'])).toBe(true);
    expect(Object.isFrozen(VAT_CLASSES['0'])).toBe(true);
    expect(() => {
      (VAT_CLASSES as Record<string, unknown>)['2'] = {};
    }).toThrow(TypeError);
    expect(() => {
      (VAT_CLASSES['1'] as { label: string }).label = 'Moms 12%';
    }).toThrow(TypeError);
    expect(() => {
      (VAT_CLASSES['1'] as { rateBasisPoints: bigint }).rateBasisPoints = 1200n;
    }).toThrow(TypeError);
    expect(VAT_CLASSES['1'].label).toBe('Moms 25%');
  });
});

describe('isVatClassCode', () => {
  it.each([['1'], ['0']])('accepts %j', (v) => expect(isVatClassCode(v)).toBe(true));
  it.each([['2'], [''], [1], [0], [null], [undefined], ['25'], [' 1'], ['toString'], ['__proto__']])(
    'refuses %j',
    (v) => expect(isVatClassCode(v)).toBe(false),
  );
});

describe('taxRuleFor', () => {
  it.each([['1' as const], ['0' as const]])('builds a TaxRuleV1 that passes assertTaxRuleV1, with vatCode set (%s)', (code) => {
    const rule = taxRuleFor(code);
    expect(assertTaxRuleV1(rule)).toEqual(rule);
    expect(rule.vatCode).toBe(code);
    expect(rule.label).toBe(VAT_CLASSES[code].label);
    expect(rule.rateBasisPoints).toBe(String(VAT_CLASSES[code].rateBasisPoints));
    expect(rule.schemaVersion).toBe(1);
  });

  it("'1' is exactly the rule the receipt groups 'Moms 25%' under", () => {
    expect(taxRuleFor('1')).toEqual({ schemaVersion: 1, label: 'Moms 25%', rateBasisPoints: '2500', vatCode: '1' });
  });

  it('refuses an unknown code at runtime with INVALID_VAT_CLASS', () => {
    let caught: unknown;
    try {
      taxRuleFor('2' as unknown as '1');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CatalogueError);
    expect((caught as CatalogueError).code).toBe('INVALID_VAT_CLASS');
  });

  it('returns an independent object per call, so a caller cannot poison the next rule', () => {
    const a = taxRuleFor('1') as { label: string };
    a.label = 'tampered';
    expect(taxRuleFor('1').label).toBe('Moms 25%');
  });
});
