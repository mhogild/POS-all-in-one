/**
 * The canonical form — PLAN.md §4.4, AC-8. Build unit U-2.
 *
 * ONE FORMATTER, shared by the signer and the future SAF-T writer (RESEARCH §4.5). Not two
 * implementations that agree today. Everything else imports it; nothing else re-derives it.
 *
 *   previous_signature;nr;transID;transType;transDate;transTime;empID;transAmntIn;transAmntEx;registerID;companyIdent
 *
 * Eleven fields, TEN `;` separators, UTF-8. The separator count is not decoration: the authority's
 * krypterings-verifikationsscript parses its input with
 * `if len([x for x in string if x == ";"]) == 10` and splits on `;`. A `;` inside any field value
 * therefore does not merely look wrong — it changes which field the authority reads each value as.
 * That is why `assertFieldSafe` rejects it rather than escaping it: there is no published escape.
 *
 * The construction that consumes this string is in `src/signing/dev-key-driver.ts`, and it is NOT
 * what "SHA-512(SHA-512(message))" literally says. See `SIGNATURE_ALGORITHM` in
 * `src/contract/types.ts` before touching either file.
 *
 * ⚠️ Two errata in the authority's own materials, both recorded in RESEARCH §3 and both worth
 * having in front of you here:
 *   * The C sample (signature guideline §2.4.8) is ERRONEOUS — it omits the `;` between the
 *     previous signature and the rest, yielding ten fields and nine separators. The Python sample
 *     and the §4.2 format string agree with each other and GOVERN. This file follows those.
 *   * Padding is PKCS#1 v1.5 ("has proven to work more consistently"); PSS is accepted but is not
 *     what we emit.
 */
import type { CanonicalTransactionFields, MinorUnits } from '../contract/types';
import { CANONICAL_SEPARATOR } from '../contract/types';

/**
 * Raised when a field cannot be rendered into the canonical form without changing what the
 * authority would read back. Every one of these is a silent-corruption class, not a style rule:
 * the signature over a subtly wrong string is a perfectly valid signature over the wrong thing.
 */
export class CanonicalFormatError extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(`canonical form: ${field}: ${message}`);
    this.name = 'CanonicalFormatError';
  }
}

/** The number of `;` separators in a well-formed canonical message. Eleven fields, ten separators. */
export const CANONICAL_SEPARATOR_COUNT = 10;

/**
 * `signature` and `previous_signature` are String999 in XSD v1.0.4, and the database CHECKs the
 * same bound. Enforced here too so a malformed chain fails with a named error at the formatting
 * boundary rather than as a constraint violation three layers down.
 */
const MAX_SIGNATURE_LENGTH = 999;

const TRANS_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TRANS_TIME_PATTERN = /^\d{2}:\d{2}:\d{2}$/;
/** The café's CVR: exactly 8 digits, no surrounding spaces (PLAN.md §4.4). */
const COMPANY_IDENT_PATTERN = /^\d{8}$/;

/**
 * Rejects the three ways a field value silently corrupts the signed string.
 *
 *   * EMPTY — signature guideline v1.5.2 §4.2: a value "cannot be left empty or excluded".
 *     ⚠️ NOTE WHAT THIS IS *NOT*, because the first version of this comment got it wrong (F-2,
 *     corrected 2026-09-03): an empty VALUE does not shift any field. `a;;b` still carries two
 *     separators, the count stays 10, the authority's
 *     `len([x for x in string if x == ";"]) == 10` gate still passes, and `full_message` reads an
 *     empty value in its own correct slot. It is field OMISSION — a field dropped from the join
 *     entirely — that shifts every later position, and that is a different bug, guarded by the
 *     separator count at the end of `canonicalMessage`. The rule here rests on the guideline
 *     saying so, not on a mechanism.
 *   * `;`   — re-partitions the message. There is no published escape (see the header note).
 *   * CR/LF — the krypterings script reads one line per value via `input()`; an embedded newline
 *     truncates the field there and feeds the remainder in as the NEXT prompt's answer.
 *
 * Leading and trailing whitespace is rejected for the same reason `companyIdent` may not carry it:
 * it cannot be intentional, it is invisible in every log and report, and it changes the signature.
 *
 * ⚠️ HONEST PROVENANCE OF THE WHITESPACE AND EMPTY RULES, for the eight non-amount fields: NO
 * governing document states them. PLAN §4.4, SPEC AC-8, SPIKE.md and `docs/CONTRACT.md` §6 are all
 * silent — §4.4's "never empty" sits inside the AMOUNTS clause, and its "no surrounding spaces"
 * applies to `companyIdent` alone. These are a driver-level judgement that a five-year statutory
 * record should not carry invisible, unreproducible whitespace. Confirmed and ratified at review
 * (2026-09-03); `docs/CONTRACT.md` §6 records them as a driver amendment. Stated here rather than
 * implied, so nobody later cites an authority document that does not say this.
 */
function assertFieldSafe(field: string, value: string): void {
  if (value.length === 0) {
    throw new CanonicalFormatError(
      field,
      'is empty; signature guideline v1.5.2 §4.2 — a value "cannot be left empty or excluded"',
    );
  }
  if (value.includes(CANONICAL_SEPARATOR)) {
    throw new CanonicalFormatError(
      field,
      `contains the field separator ${JSON.stringify(CANONICAL_SEPARATOR)}, which would re-partition the message`,
    );
  }
  if (/[\r\n]/.test(value)) {
    throw new CanonicalFormatError(field, 'contains a line break');
  }
  if (value !== value.trim()) {
    throw new CanonicalFormatError(field, 'has leading or trailing whitespace');
  }
}

function assertMatches(field: string, value: string, pattern: RegExp, shape: string): void {
  if (!pattern.test(value)) {
    throw new CanonicalFormatError(field, `must be ${shape}, got ${JSON.stringify(value)}`);
  }
}

/**
 * Renders an amount in MINOR UNITS to the canonical two-decimal form: `.` separator, no thousand
 * separators, `"0.00"` where there is no amount, never empty.
 *
 * *** THIS IS THE ONLY PLACE IN THE SYSTEM WHERE MONEY BECOMES TEXT. *** Amounts are `bigint`
 * minor units everywhere else (C7); there is no float at any layer, and this function does not
 * introduce one — the split is integer division, not `Number`.
 *
 * ⚠️ NEGATIVE IS REJECTED, and the rejection is load-bearing rather than defensive (P-D7, confirmed
 * by S-2). Amounts are MAGNITUDES; the sign is carried by `amntTp`, which is NOT one of the 11
 * signed fields. The authority applies `abs()` to the published amount before applying that sign
 * (v1.0.9 `modules/conventions/variables_value_test.py`, at both `cashtransaction` and `ctLine`
 * level), so a leading `-` is SILENTLY SWALLOWED: `-50.00` with `amntTp = C` is read as `+50.00`.
 * The XSD does not save us either — `Amount2decimals` has no `minInclusive`, so a negative amount
 * is schema-valid and passes structure checks. Nothing downstream will ever complain. So it is
 * refused here.
 */
export function formatAmount(minor: MinorUnits): string {
  if (minor < 0n) {
    throw new CanonicalFormatError(
      'amount',
      `is negative (${minor}); amounts are magnitudes and the sign is carried by amntTp (P-D7). ` +
        'The authority applies abs() before applying that sign, so a leading "-" would be silently swallowed.',
    );
  }
  const major = minor / 100n;
  const fraction = minor % 100n;
  return `${major}.${fraction.toString().padStart(2, '0')}`;
}

/**
 * Builds the 11-field, `;`-separated, UTF-8 signed string of PLAN.md §4.4 / AC-8.
 *
 * The field ORDER here is the contract and is transcribed from
 * `signature-guideline-v152.pdf` §4.2 verbatim. It is independently reproduced by the authority's
 * own `Signature.full_message` property in BOTH vendored scripts, and
 * `tests/acceptance/authority-script.test.ts` asserts our output against theirs rather than against
 * a copy of the format string kept in our own fixture.
 */
export function canonicalMessage(fields: CanonicalTransactionFields): string {
  const previousSignature = fields.previousSignature;
  assertFieldSafe('previousSignature', previousSignature);
  if (previousSignature.length > MAX_SIGNATURE_LENGTH) {
    throw new CanonicalFormatError(
      'previousSignature',
      `is ${previousSignature.length} characters; the bound is String999`,
    );
  }

  assertFieldSafe('nr', fields.nr);
  assertFieldSafe('transId', fields.transId);
  assertFieldSafe('transType', fields.transType);
  assertFieldSafe('transDate', fields.transDate);
  assertFieldSafe('transTime', fields.transTime);
  assertFieldSafe('empId', fields.empId);
  assertFieldSafe('registerId', fields.registerId);
  assertFieldSafe('companyIdent', fields.companyIdent);

  assertMatches('transDate', fields.transDate, TRANS_DATE_PATTERN, 'YYYY-MM-DD');
  // hh:mm:ss exactly. A fractional second round-trips intact through an unqualified Postgres
  // `time` column, so the signed string would stop re-deriving from the row it came from. The
  // migration CHECKs the column; this CHECKs the value that actually gets signed.
  assertMatches('transTime', fields.transTime, TRANS_TIME_PATTERN, 'hh:mm:ss');
  // The CAFÉ's CVR — not the identity in our certificate. Two values, two meanings (AC-10).
  assertMatches('companyIdent', fields.companyIdent, COMPANY_IDENT_PATTERN, 'exactly 8 digits');

  const message = [
    previousSignature,
    fields.nr,
    fields.transId,
    fields.transType,
    fields.transDate,
    fields.transTime,
    fields.empId,
    formatAmount(fields.transAmntIn),
    formatAmount(fields.transAmntEx),
    fields.registerId,
    fields.companyIdent,
  ].join(CANONICAL_SEPARATOR);

  // Belt and braces, and cheap: the authority's own parser gates on this exact count before it
  // will look at the message at all. If a future edit adds or drops a field, this is the line that
  // says so, at the boundary, instead of a signature that verifies against nothing.
  const separators = message.split(CANONICAL_SEPARATOR).length - 1;
  /* c8 ignore next 6 -- unreachable while the field list above is 11 long; it is the guard that
     makes that statement checkable rather than assumed. */
  if (separators !== CANONICAL_SEPARATOR_COUNT) {
    throw new CanonicalFormatError(
      'message',
      `has ${separators} separators, expected ${CANONICAL_SEPARATOR_COUNT}`,
    );
  }

  return message;
}
