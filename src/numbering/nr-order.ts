/**
 * The `nr` ordering and range predicate — U-D2 (item 7, D-654, D-757), D-1124.
 *
 * These helpers lived in `src/journal/repository.ts` until D-1124 moved them here: the repository
 * module's pinned contract (PLAN §6 U-1, asserted by `tests/journal/append-only.test.ts`) is that
 * every exported FUNCTION is named `append*` or `read*`, and `nrRangeSql`/`compareNr` broke that pin
 * when U-D2 added them (row 49). `NrText` itself lives in `src/contract/types.ts`, whose comment names
 * these two as the only sanctioned comparators — never `<` or `::bigint`.
 *
 * The rule everywhere is the same: shorter first, then byte order under `COLLATE "C"`, which is
 * numeric order because every `nr` is CHECKed against `^[1-9][0-9]*$`. Never `nr::bigint`: a legal
 * 20–36 digit `nr` overflows it.
 */
import type { NrText } from '../contract/types';
import { compareNr as renderCompareNr } from '../receipt/render';

/**
 * "Highest `nr`" ordering, for `ORDER BY ${NR_DESC} LIMIT 1`. The same numeric rule as the reads'
 * `ORDER BY_NR`, descending.
 */
export const NR_DESC = 'char_length(nr) DESC, nr COLLATE "C" DESC';

const COLUMN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/;

/**
 * The SQL predicate for a period over `nr`: `fromExclusive < nr <= through`.
 *
 * `(char_length(col), col COLLATE "C") > / <= (char_length($n::text), $n::text COLLATE "C")`. Each
 * bound is a 1-based parameter index, cast `::text` (D-757); a `null` bound is omitted, and with both
 * null the result is `TRUE`. `column` is an identifier or `alias.identifier` and is refused
 * otherwise, so a caller cannot inject SQL through it. Proven on 19/20/36-digit values in S-R1 and
 * `tests/journal/nr-range.test.ts`.
 */
export function nrRangeSql(
  column: string,
  bounds: { fromExclusiveParam: number | null; throughParam: number | null },
): string {
  if (!COLUMN.test(column)) throw new Error(`nrRangeSql: ${JSON.stringify(column)} is not a column name`);
  const term = (op: '>' | '<=', param: number): string => {
    if (!Number.isInteger(param) || param < 1) throw new Error(`nrRangeSql: bad parameter index ${param}`);
    return `(char_length(${column}), ${column} COLLATE "C") ${op} (char_length($${param}::text), $${param}::text COLLATE "C")`;
  };
  const parts: string[] = [];
  if (bounds.fromExclusiveParam !== null) parts.push(term('>', bounds.fromExclusiveParam));
  if (bounds.throughParam !== null) parts.push(term('<=', bounds.throughParam));
  return parts.length === 0 ? 'TRUE' : parts.length === 1 ? parts[0]! : `(${parts.join(' AND ')})`;
}

/** TypeScript twin of the predicate: `src/receipt/render.ts`'s rule (shorter first, then code-point order). */
export function compareNr(a: NrText, b: NrText): -1 | 0 | 1 {
  return Math.sign(renderCompareNr(a, b)) as -1 | 0 | 1;
}
