/**
 * U-C1 · AC-7 — the Danish price parser and formatter. Pure; no database.
 *
 * Prices are VAT-inclusive integer øre (`bigint`). No float touches the path: the parser works on
 * the digit text and builds a `bigint` from it.
 */
import { describe, expect, it } from 'vitest';
import { CatalogueError } from '../../src/catalogue/errors';
import { formatDanishPrice, parseDanishPrice } from '../../src/catalogue/price';

describe('parseDanishPrice', () => {
  it.each([
    ['42', 4200n],
    ['42,00', 4200n],
    ['42,5', 4250n],
    ['42,50', 4250n],
    ['0', 0n],
    ['0,00', 0n],
    ['  38,00  ', 3800n],
    ['\t5\n', 500n],
    ['1234567', 123456700n],
    ['1234567,99', 123456799n],
  ])('accepts %j as %s øre', (text, expected) => {
    const parsed = parseDanishPrice(text);
    expect(typeof parsed).toBe('bigint');
    expect(parsed).toBe(expected);
  });

  it.each([
    ['42,005'],
    ['-1'],
    ['abc'],
    [''],
    ['   '],
    ['42.50'],
    ['1.000'],
    ['12345678'],
    ['42,'],
    [',50'],
    ['+42'],
    ['4 2'],
    ['42,5 kr'],
    ['1e3'],
    ['４２'],
  ])('refuses %j with INVALID_PRICE', (text) => {
    let caught: unknown;
    try {
      parseDanishPrice(text);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CatalogueError);
    expect((caught as CatalogueError).code).toBe('INVALID_PRICE');
    expect((caught as CatalogueError).messageDa).toMatch(/pris/i);
  });

  it('refuses a non-string at runtime with INVALID_PRICE, never coercing a number', () => {
    expect(() => parseDanishPrice(42 as unknown as string)).toThrow(CatalogueError);
  });
});

describe('formatDanishPrice', () => {
  it.each([
    [0n, '0,00 kr'],
    [5n, '0,05 kr'],
    [4250n, '42,50 kr'],
    [4200n, '42,00 kr'],
    [100000n, '1.000,00 kr'],
    [123456n, '1.234,56 kr'],
    [123456799n, '1.234.567,99 kr'],
  ])('formats %s as %j', (amount, expected) => {
    expect(formatDanishPrice(amount)).toBe(expected);
  });

  it('refuses a negative amount and a number', () => {
    expect(() => formatDanishPrice(-1n)).toThrow();
    expect(() => formatDanishPrice(42 as unknown as bigint)).toThrow();
  });

  it('round-trips with the parser for every accepted shape', () => {
    for (const amount of [0n, 1n, 99n, 4250n, 123456799n]) {
      const text = formatDanishPrice(amount).replace(/ kr$/, '').replace(/\./g, '');
      expect(parseDanishPrice(text)).toBe(amount);
    }
  });
});
