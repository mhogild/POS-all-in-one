/**
 * Danish price text <-> integer øre — item 3, build unit U-C1. Pure. Signatures FROZEN (PLAN §2.4).
 *
 * AC-7: prices are VAT-inclusive integer øre (`bigint`). No float touches this path: the parser
 * matches the digit text and builds the `bigint` from the digits, never through `Number`.
 *
 * Accepted input, after trimming surrounding whitespace: 1–7 ASCII integer digits, optionally a
 * comma and 1–2 decimal digits. `42` → 4200, `42,00` → 4200, `42,5` → 4250, `0` and `0,00` → 0.
 * Everything else is `INVALID_PRICE`: a sign (`-1`, `+42`), a full stop in any role (`42.50` is
 * ambiguous with a thousands separator, `1.000` is one), a third decimal (`42,005`), a dangling
 * comma, a unit (`kr`), an exponent, non-ASCII digits, or more than 7 integer digits (9.999.999,99 kr
 * is far beyond any café price and well inside `bigint`). Price 0 is accepted (D-160).
 */
import { assertMinorUnits, type MinorUnits } from '../core/money';
import { CatalogueError } from './errors';

const PRICE_TEXT = /^([0-9]{1,7})(?:,([0-9]{1,2}))?$/;

const INVALID_PRICE_DA = 'Prisen skal være et beløb i kroner, fx 42 eller 42,50.';

export function parseDanishPrice(text: string): MinorUnits {
  if (typeof text !== 'string') {
    throw new CatalogueError('INVALID_PRICE', INVALID_PRICE_DA, `parseDanishPrice: not a string (${typeof text})`);
  }
  const match = PRICE_TEXT.exec(text.trim());
  if (match === null) {
    throw new CatalogueError('INVALID_PRICE', INVALID_PRICE_DA, `parseDanishPrice: ${JSON.stringify(text)} is not a Danish price`);
  }
  const kroner = match[1] ?? '0';
  const oere = (match[2] ?? '').padEnd(2, '0');
  return BigInt(kroner) * 100n + BigInt(oere);
}

/** `4250n` → `'42,50 kr'`; `123456n` → `'1.234,56 kr'`. Refuses a negative or a non-bigint. */
export function formatDanishPrice(amount: MinorUnits): string {
  const value = assertMinorUnits(amount, 'formatDanishPrice.amount');
  const kroner = (value / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const oere = (value % 100n).toString().padStart(2, '0');
  return `${kroner},${oere} kr`;
}
