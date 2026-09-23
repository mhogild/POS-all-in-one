/**
 * U-4a · money. Obligations **O-19** (no float in any money path) and **O-15, money half**
 * (a negative magnitude is refused at the boundary), plus §7 **R-8** (Σ tenders = header exactly).
 *
 * The type-level half of O-19 is `tests/core/money.typecheck.ts`, which is not a vitest file: it
 * is checked by `npm run typecheck`, the command CI actually runs. Neither half substitutes for
 * the other — the compiler cannot see a `JSON.parse`d `50`, and a runtime check cannot stop a
 * developer writing `50` in source.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  assertMinorUnits,
  assertTendersBalanceHeader,
  minorUnitsFromText,
  minorUnitsToText,
  MoneyError,
  sumMinorUnits,
  vatOfAmountPair,
} from '../../src/core/money';

const CORE_DIR = fileURLToPath(new URL('../../src/core/', import.meta.url));

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (entry.name.endsWith('.ts')) out.push(path);
  }
  return out;
}

describe('O-19 · no float in any money path', () => {
  it('money-boundary-refuses-number-at-runtime', () => {
    // THE REAL SHAPE OF THIS BUG. The amount does not arrive as a literal; it arrives out of a
    // JSON body, a jsonb column or a queued offline sale, where TypeScript has already stopped
    // looking. `50` is a whole number and looks perfectly safe, which is exactly the problem: the
    // next one is 50.1, and 50.1 is not 5010 minor units.
    const parsed = JSON.parse('{"transAmntInMinor": 50}') as { transAmntInMinor: unknown };
    expect(typeof parsed.transAmntInMinor).toBe('number');

    expect(() => assertMinorUnits(parsed.transAmntInMinor, 'transAmntInMinor')).toThrow(MoneyError);
    expect(() => assertMinorUnits(parsed.transAmntInMinor, 'transAmntInMinor')).toThrow(
      /is a number \(50\), not a bigint/,
    );

    // Nothing coerces. A float, a numeric string, null and undefined are all refused the same way,
    // and the refusal never silently produces a plausible value.
    for (const value of [50.5, -0, Number.NaN, '50', null, undefined, true, {}, [5000n]]) {
      expect(() => assertMinorUnits(value, 'amount')).toThrow(MoneyError);
    }

    // And the one thing that IS accepted is accepted unchanged.
    expect(assertMinorUnits(5000n, 'amount')).toBe(5000n);
    expect(assertMinorUnits(0n, 'amount')).toBe(0n);
  });

  it('src-core-has-no-float-money-operators', () => {
    // A source scan, because the runtime and type checks above both live at the BOUNDARY. This is
    // what catches a float sneaking into the middle of a calculation, where no boundary runs.
    //
    // `Number.isFinite` is deliberately not in this list and is deliberately not matched by
    // `\bNumber\s*\(`: it is a REFUSAL predicate in `tax.ts`'s JSON-plain guard (it rejects NaN and
    // ±Infinity), never a conversion. A conversion is what this test forbids.
    const banned = [
      /\bparseFloat\s*\(/,
      /\bparseInt\s*\(/,
      /\.toFixed\s*\(/,
      /\bNumber\s*\(/,
      /\bMath\.(round|floor|ceil|trunc|abs)\s*\(/,
      /\btoPrecision\s*\(/,
    ];

    const files = sourceFiles(CORE_DIR);
    expect(files.length).toBeGreaterThan(0);

    const hits: string[] = [];
    for (const file of files) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, index) => {
          // Comments explain the traps by name, so only executable text is scanned.
          const code = line.replace(/^\s*(\*|\/\/).*$/, '');
          for (const pattern of banned) {
            if (pattern.test(code)) hits.push(`${file}:${String(index + 1)}: ${line.trim()}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });
});

describe('O-15 (money half) · a negative magnitude is refused at the boundary', () => {
  it('negative-magnitude-refused-at-the-money-boundary', () => {
    // P-D7, confirmed by S-2: the authority applies abs() BEFORE applying amntTp, so -50.00 with
    // amntTp = C is read as +50.00 and the XSD's Amount2decimals has no minInclusive to catch it.
    // Nothing downstream ever complains, which is why the refusal has to be here.
    for (const field of ['lineAmntInMinor', 'lineAmntExMinor', 'amountMinor', 'transAmntInMinor']) {
      expect(() => assertMinorUnits(-1n, field)).toThrow(MoneyError);
      expect(() => assertMinorUnits(-1n, field)).toThrow(new RegExp(`^${field} is negative`));
    }
    expect(() => sumMinorUnits([100n, -1n], 'payments')).toThrow(/payments\[1\] is negative/);
  });

  it('refuses a line whose exclusive amount exceeds its inclusive amount', () => {
    // vatAmnt would be negative. Schema-VALID under XSD v1.0.4, which dropped Decimal8's
    // minInclusive="0" (SAFT-SUFFICIENCY §0.1 trap 1) — so, again, nothing downstream refuses it.
    expect(() => vatOfAmountPair(4000n, 5000n, 'line')).toThrow(/greater than in/);
    expect(vatOfAmountPair(5000n, 4000n, 'line')).toBe(1000n);
    expect(vatOfAmountPair(5000n, 5000n, 'line')).toBe(0n);
  });
});

describe('the payload wire form — base-10 integer text (§7 R-3)', () => {
  it('round-trips a magnitude through text without touching a float', () => {
    for (const value of [0n, 1n, 5000n, 99999999999999999999n]) {
      expect(minorUnitsFromText(minorUnitsToText(value, 'amount'), 'amount')).toBe(value);
    }
    // 2^53 + 1 — the first integer a double cannot represent. It survives here exactly, which is
    // the entire argument for text over JSON numbers.
    expect(minorUnitsFromText('9007199254740993', 'amount')).toBe(9007199254740993n);
  });

  it('refuses every near-miss spelling rather than guessing', () => {
    for (const text of ['-1', '1.5', '1e3', '01', '', ' 1', '1 ', '0x10', '+1', '1_000', 'NaN']) {
      expect(() => minorUnitsFromText(text, 'amount')).toThrow(MoneyError);
    }
    expect(() => minorUnitsFromText(50, 'amount')).toThrow(/not a string/);
    expect(minorUnitsFromText('0', 'amount')).toBe(0n);
  });
});

describe('§7 R-8 · Σ tenders equals the header exactly', () => {
  it('accepts an exact split across several tenders', () => {
    expect(assertTendersBalanceHeader([3000n, 2000n], 5000n)).toBe(5000n);
    expect(assertTendersBalanceHeader([5000n], 5000n)).toBe(5000n);
  });

  it('refuses a one-øre difference, with no tolerance of any kind', () => {
    // Danish cash rounding is routed out of 2b (§1.4) and lands on the TENDER when it arrives
    // (§7 R-8), never on a line — a line is the VAT base. This exact-equality rule is what forces
    // that: a rounding difference has to become its own tender and cannot be absorbed quietly.
    expect(() => assertTendersBalanceHeader([4999n], 5000n)).toThrow(MoneyError);
    expect(() => assertTendersBalanceHeader([5001n], 5000n)).toThrow(/must\s+equal the header amount exactly/);
    expect(() => assertTendersBalanceHeader([], 5000n)).toThrow(/sum to 0 minor units/);
  });

  it('refuses a negative tender before it can net out against another', () => {
    // 6000 + (-1000) = 5000 would BALANCE. The magnitude check has to run per element, not on the
    // sum, or a refund smuggled in as a negative tender passes the header check.
    expect(() => assertTendersBalanceHeader([6000n, -1000n], 5000n)).toThrow(/payments\[1\] is negative/);
  });
});
