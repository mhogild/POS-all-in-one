/**
 * The shop's own code for one variant (SKU), market-critic P1 item 5 (D-89). Pure.
 *
 * NFC-normalised, trimmed and upper-cased, so `ts-m-sort` and `TS-M-SORT` are one code. Letters
 * (Danish included), digits and `. _ / -`, starting with a letter or digit; no spaces, so a code
 * typed, scanned or pasted is the same code. The same set is a CHECK on `catalogue_variant.sku`.
 * Not the article id: `art_id` is system-assigned and immutable (AC-9).
 */
import { CatalogueError } from './errors';

export const SKU_MAX = 40;
const SKU = /^[0-9A-ZÆØÅ][0-9A-ZÆØÅ._/-]*$/;
const TYPED = /^[0-9A-Za-zÆØÅæøå._/-]*$/;

/** The stored form, or `null` for an empty field (no SKU). Refuses with `INVALID_SKU`. */
export function normaliseSku(text: string): string | null {
  const typed = text.normalize('NFC').trim();
  if (typed === '') return null;
  if (typed.length > SKU_MAX) {
    throw new CatalogueError('INVALID_SKU', `SKU må højst være ${SKU_MAX} tegn langt.`, `sku: ${typed.length} characters`);
  }
  const sku = typed.toUpperCase();
  // `TYPED` first: upper-casing can turn a letter outside the set into ones inside it (ß -> SS).
  if (!TYPED.test(typed) || !SKU.test(sku)) {
    throw new CatalogueError(
      'INVALID_SKU',
      'SKU må kun bestå af bogstaver, tal og tegnene . _ / - uden mellemrum, og skal starte med et bogstav eller tal.',
      'sku: character outside the allowed set',
    );
  }
  return sku;
}
