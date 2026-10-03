/**
 * Owner-entered names — item 3, build unit U-C1. Pure. Signature FROZEN (PLAN §2.4).
 *
 * NFC-normalise, refuse any character a receipt may not carry, collapse whitespace runs to one
 * space, trim, then bound the length. Every catalogue name goes through this before insert
 * (PLAN §2.1 "rules the DB cannot hold"). A till description is built from these names and printed
 * on the kassebon, so a name the receipt renderer would refuse must be refused HERE, at the admin,
 * not later at the till in the middle of a sale. And the admin must show what the receipt will
 * print, which is why whitespace runs collapse exactly as the renderer collapses them (U-C1 review).
 *
 * Length is counted in code points, which is what Postgres `char_length` counts; JavaScript's
 * `.length` counts UTF-16 units and would refuse a name the DB accepts. The bounds are the callers':
 * 80 for category/product/group/option, 40 for axis and axis value (D-165).
 */
import { CatalogueError } from './errors';

/**
 * A COPY of `FORBIDDEN_CHARACTER` in `src/receipt/render.ts` (the receipt renderer's D-58 rule:
 * control, format, private-use, surrogate, line/paragraph separators, plus a list of invisibles).
 * Copied, not imported, because `src/catalogue/**` may not import `src/receipt/**` (AC-17
 * allow-list). `tests/catalogue/names.test.ts` holds the two in parity by driving the real
 * renderer: every code point it refuses must be refused here. If you change one, change both.
 */
const FORBIDDEN_ON_RECEIPT =
  /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u034F\u115F\u1160\u180B-\u180F\u2800\u3164\uFE00-\uFE0F\uFFA0\u{E0100}-\u{E01EF}]/u;

/** A copy of `WHITESPACE_RUN` in `src/receipt/render.ts`: runs of any whitespace become one space. */
const WHITESPACE_RUN = /\s+/gu;

export function normaliseName(text: string, maxLen: number): string {
  if (typeof text !== 'string') {
    throw new CatalogueError('INVALID_NAME', 'Navnet mangler.', `normaliseName: not a string (${typeof text})`);
  }
  const normalised = text.normalize('NFC');
  const forbidden = FORBIDDEN_ON_RECEIPT.exec(normalised);
  if (forbidden !== null) {
    const point = forbidden[0].codePointAt(0) ?? 0;
    throw new CatalogueError(
      'INVALID_NAME',
      'Navnet indeholder et tegn, der ikke kan stå på en bon.',
      `normaliseName: U+${point.toString(16).toUpperCase().padStart(4, '0')} at index ${forbidden.index} may not appear on a receipt`,
    );
  }
  const name = normalised.replace(WHITESPACE_RUN, ' ').trim();
  const length = [...name].length;
  if (length === 0) {
    throw new CatalogueError('INVALID_NAME', 'Navnet må ikke være tomt.', 'normaliseName: empty after trim');
  }
  if (length > maxLen) {
    throw new CatalogueError(
      'INVALID_NAME',
      `Navnet må højst være ${maxLen} tegn langt.`,
      `normaliseName: ${length} characters, limit ${maxLen}`,
    );
  }
  return name;
}
