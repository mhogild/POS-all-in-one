/**
 * Owner-entered names — item 3, build unit U-C1. Pure. Signature FROZEN (PLAN §2.4).
 *
 * Trim, NFC-normalise, then bound the length. Every catalogue name goes through this before insert
 * (PLAN §2.1 "rules the DB cannot hold"): `finaliseSale` NFCs line text, so a till description built
 * from these names must already be NFC to reproduce exactly.
 *
 * Length is counted in code points, which is what Postgres `char_length` counts; JavaScript's
 * `.length` counts UTF-16 units and would refuse a name the DB accepts. The bounds are the callers':
 * 80 for category/product/group/option, 40 for axis and axis value (D-165).
 */
import { CatalogueError } from './errors';

export function normaliseName(text: string, maxLen: number): string {
  if (typeof text !== 'string') {
    throw new CatalogueError('INVALID_NAME', 'Navnet mangler.', `normaliseName: not a string (${typeof text})`);
  }
  const name = text.normalize('NFC').trim();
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
