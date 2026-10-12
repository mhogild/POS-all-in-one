/**
 * The ONE source of person names for `tests/staff` (PLAN §3.2, SPEC AC-14). Every value is synthetic and
 * begins with `Test`; `employees.test.ts`'s fixture-name check asserts both that, and that no test file
 * under `tests/staff` writes a `firstName:`/`surName:` string literal of its own.
 *
 * Not a test file; vitest collects `*.test.ts` only.
 */
export const SYNTHETIC = {
  first: 'Testa',
  first2: 'Testbo',
  first3: 'Testcarl',
  sur: 'Testesen',
  sur2: 'Testrup',
  /** `Test` + `e` + U+0301 COMBINING ACUTE: NFD. Stored as the NFC form below. */
  decomposed: 'Testé',
  /** The NFC form of `decomposed`: `Test` + U+00E9. */
  composed: 'Testé',
} as const;

/** A synthetic name of exactly `n` code points: `Test` padded with U+1D538 (astral, 2 UTF-16 units). */
export function syntheticOfLength(n: number): string {
  return 'Test' + '\u{1D538}'.repeat(n - 4);
}
