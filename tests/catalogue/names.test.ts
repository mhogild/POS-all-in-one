/**
 * U-C1 — the name normaliser every catalogue write goes through (PLAN §2.1 "rules the DB cannot hold"):
 * NFC, refuse what a receipt may not carry, collapse whitespace runs, trim, then a length check in
 * CHARACTERS (code points), which is what Postgres `char_length` counts — not UTF-16 units, which is
 * what `String.prototype.length` counts.
 *
 * The receipt parity test drives the REAL renderer (`src/receipt/render.ts` does not export its
 * `FORBIDDEN_CHARACTER`, and `src/catalogue` may not import `src/receipt`, AC-17), so the copy in
 * `names.ts` cannot drift from the class the kassebon actually refuses.
 */
import { describe, expect, it } from 'vitest';
import { CatalogueError } from '../../src/catalogue/errors';
import { normaliseName } from '../../src/catalogue/names';
import { render } from '../../src/receipt/render';
import { line, source } from '../receipt/fixture';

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
    expect(normaliseName('   Cappuccino  ', 80)).toBe('Cappuccino');
  });

  it('collapses inner whitespace runs to one space, as the receipt prints them (render.ts WHITESPACE_RUN)', () => {
    expect(normaliseName('Chai  latte', 80)).toBe('Chai latte');
    expect(normaliseName('Chai \u00a0\u202f\u3000 latte', 80)).toBe('Chai latte'); // NBSP, narrow NBSP, ideographic: Zs, allowed
    expect(normaliseName(`a${' '.repeat(100)}b`, 3)).toBe('a b'); // length is measured after collapsing
  });

  it('NFC-normalises (a decomposed "Café Prøve" becomes the composed form)', () => {
    const decomposed = 'Cafe\u0301 Pr\u00f8ve';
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
    const decomposed = 'e\u0301'.repeat(80);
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

describe('normaliseName refuses what a receipt may not carry (render.ts FORBIDDEN_CHARACTER)', () => {
  const RECEIPT_MESSAGE = 'Navnet indeholder et tegn, der ikke kan stå på en bon.';

  it.each([
    ['\\n', '\n'],
    ['\\t', '\t'],
    ['\\u0000', '\u0000'],
    ['ZWJ U+200D', '\u200D'],
    ['RLO U+202E', '\u202E'],
    ['lone high surrogate U+D800', '\uD800'],
    ['line separator U+2028', '\u2028'],
    ['private use U+E000', '\uE000'],
    ['braille blank U+2800', '\u2800'],
    ['variation selector U+FE0F', '\uFE0F'],
    ['supplementary variation selector U+E0100', '\u{E0100}'],
  ])('refuses %s with INVALID_NAME and the Danish receipt message', (_label, ch) => {
    for (const text of [`Latte${ch}`, `${ch}Latte`, `La${ch}tte`]) {
      let caught: unknown;
      try {
        normaliseName(text, 80);
      } catch (error) {
        caught = error;
      }
      expect(caught, `accepted ${JSON.stringify(text)}`).toBeInstanceOf(CatalogueError);
      expect((caught as CatalogueError).code).toBe('INVALID_NAME');
      expect((caught as CatalogueError).messageDa).toBe(RECEIPT_MESSAGE);
    }
  });

  /** Does the real receipt renderer refuse this character inside a line description? */
  function receiptRefuses(ch: string): boolean {
    try {
      render(source({ lines: [line({ description: `Latte${ch}x` })] }));
      return false;
    } catch (error) {
      if (/may not appear on a receipt/.test(String(error))) return true;
      throw error; // any other failure means the probe is broken, not that the character is refused
    }
  }

  function nameRefuses(ch: string): boolean {
    try {
      normaliseName(`Latte${ch}x`, 80);
      return false;
    } catch (error) {
      if (error instanceof CatalogueError && error.messageDa === RECEIPT_MESSAGE) return true;
      throw error;
    }
  }

  it('parity over the whole BMP: every code point the receipt refuses, normaliseName refuses, and vice versa', () => {
    const missed: string[] = [];
    const extra: string[] = [];
    let refusedByReceipt = 0;
    for (let cp = 0; cp <= 0xffff; cp += 1) {
      const ch = String.fromCharCode(cp);
      const receipt = receiptRefuses(ch);
      const name = nameRefuses(ch);
      if (receipt) refusedByReceipt += 1;
      const hex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
      if (receipt && !name) missed.push(hex);
      if (name && !receipt) extra.push(hex);
    }
    expect(missed).toEqual([]);
    expect(extra).toEqual([]);
    // Guard against a vacuous pass: Co in the BMP is 6 400 code points and Cs 2 048 on their own.
    expect(refusedByReceipt).toBeGreaterThan(8500);
  }, 120_000);

  it('parity at the supplementary-plane ranges the class names', () => {
    const points = [0x1f375, 0x1d400, 0xe0001, 0xe007f, 0xe0100, 0xe01ef, 0xe01f0, 0xf0000, 0xffffd, 0x100000, 0x10fffd];
    for (const cp of points) {
      const ch = String.fromCodePoint(cp);
      expect(nameRefuses(ch), `U+${cp.toString(16).toUpperCase()}`).toBe(receiptRefuses(ch));
    }
  });
});
