/**
 * U-C1 — the name normaliser every catalogue write goes through (PLAN §2.1 "rules the DB cannot hold"):
 * trim, NFC, then a length check in CHARACTERS (code points), which is what Postgres `char_length`
 * counts — not UTF-16 units, which is what `String.prototype.length` counts.
 */
import { describe, expect, it } from 'vitest';
import { CatalogueError } from '../../src/catalogue/errors';
import { normaliseName } from '../../src/catalogue/names';

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    return error instanceof CatalogueError ? error.code : `not a CatalogueError: ${String(error)}`;
  }
  return undefined;
}

describe('normaliseName', () => {
  it('trims surrounding whitespace', () => {
    expect(normaliseName('  Cappuccino \t\n', 80)).toBe('Cappuccino');
  });

  it('keeps inner whitespace as written', () => {
    expect(normaliseName('Chai  latte', 80)).toBe('Chai  latte');
  });

  it('NFC-normalises (a decomposed "Café Prøve" becomes the composed form)', () => {
    const decomposed = 'Café Prøve';
    const out = normaliseName(decomposed, 80);
    expect(out).toBe('Café Prøve'.normalize('NFC'));
    expect(out).toBe(out.normalize('NFC'));
    expect(out.length).toBe(10);
  });

  it('refuses empty and whitespace-only names with INVALID_NAME', () => {
    expect(codeOf(() => normaliseName('', 80))).toBe('INVALID_NAME');
    expect(codeOf(() => normaliseName('   ', 80))).toBe('INVALID_NAME');
  });

  it('accepts exactly maxLen characters and refuses maxLen + 1', () => {
    expect(normaliseName('x'.repeat(80), 80)).toBe('x'.repeat(80));
    expect(codeOf(() => normaliseName('x'.repeat(81), 80))).toBe('INVALID_NAME');
    expect(normaliseName('y'.repeat(40), 40)).toBe('y'.repeat(40));
    expect(codeOf(() => normaliseName('y'.repeat(41), 40))).toBe('INVALID_NAME');
  });

  it('measures length after trimming and NFC', () => {
    // 80 composed characters written decomposed are 160 UTF-16 units before NFC.
    const decomposed = 'é'.repeat(80);
    expect([...normaliseName(`  ${decomposed}  `, 80)].length).toBe(80);
  });

  it('counts code points, as Postgres char_length does, not UTF-16 units', () => {
    const emoji = '\u{1F375}'; // one character, two UTF-16 units
    expect(normaliseName(emoji.repeat(40), 40)).toBe(emoji.repeat(40));
    expect(codeOf(() => normaliseName(emoji.repeat(41), 40))).toBe('INVALID_NAME');
  });

  it('carries a Danish owner-facing message', () => {
    try {
      normaliseName('', 80);
      expect.unreachable();
    } catch (error) {
      expect((error as CatalogueError).messageDa).toMatch(/navn/i);
    }
  });

  it('refuses a non-string at runtime', () => {
    expect(codeOf(() => normaliseName(undefined as unknown as string, 80))).toBe('INVALID_NAME');
  });
});
