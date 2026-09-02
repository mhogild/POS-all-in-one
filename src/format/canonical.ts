/**
 * The canonical form — PLAN.md §4.4.
 *
 * *** LANDED EMPTY BY U-0, ON PURPOSE. IMPLEMENTED BY U-2, WHICH OWNS THIS FILE. ***
 *
 * PLAN.md §6 U-0 lands "§4.4's module *location* (empty file with the exported signature)" so that
 * the module has one home before three units start in parallel; PLAN.md §6 U-2 owns the file and
 * fills it in. If you are U-2, replace the body — the signature and the location are the frozen
 * part, not the throw.
 *
 * ONE FORMATTER, shared by the signer and the future SAF-T writer (RESEARCH §4.5). Not two
 * implementations that agree today. Everything else imports it; nothing else re-derives it.
 *
 * The construction, the two silent traps, and the authority's erroneous C sample are documented on
 * `SIGNATURE_ALGORITHM` in `src/contract/types.ts`. Read that before writing a line here.
 */
import type { CanonicalTransactionFields } from '../contract/types';

/**
 * Builds the 11-field, `;`-separated, UTF-8 signed string of PLAN.md §4.4 / AC-8.
 *
 * Amount formatting (exactly two decimals, `.`, no thousand separators, `"0.00"` where there is no
 * amount, never empty) happens HERE and nowhere else in the system.
 */
export function canonicalMessage(_fields: CanonicalTransactionFields): string {
  throw new Error(
    'src/format/canonical.ts is a U-0 contract stub. U-2 owns the implementation (PLAN.md §6).',
  );
}
