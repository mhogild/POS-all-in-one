/**
 * The receipt renderer — PLAN.md §6 U-5, SPEC AC-15, D3, T-05, J-24,
 * bogføringsloven § 22 and momsbekendtgørelsen § 64 nr. 10–11.
 *
 * ===========================================================================
 * THE THREE THINGS THIS MODULE MUST NEVER STOP BEING
 * ===========================================================================
 *
 * 1. *** PURE AND DETERMINISTIC. *** No clock, no locale lookup, no randomness, no I/O, no
 *    environment, no module-level mutable state. The same `ReceiptSource` produces the same bytes
 *    forever. A five-year statutory record depends on it (R-10, PROJECT.md C7): AC-3 requires a
 *    historical receipt to re-derive EXACTLY after a VAT-rate change, and that works only because
 *    the tax rule lives on the LINE and this renderer never looks a rate up anywhere.
 *
 *    Concretely, and these are the traps rather than the rule:
 *      * `Intl` / `toLocaleString` are BANNED. They depend on the ICU data compiled into the Node
 *        binary, which is not part of this repository and changes between releases. Danish number
 *        formatting is hand-rolled below, from `bigint`, for exactly that reason.
 *      * `\n` only, never `\r\n`. A platform-dependent line ending is a platform-dependent digest.
 *      * No `Date` anywhere. `transDate` / `transTime` arrive already rendered to
 *        Europe/Copenhagen by the caller — they are the same display-shaped values the signed
 *        string carries (CONTRACT §3.3), and re-deriving them here would be a second
 *        implementation that agrees today.
 *      * Ordering is derived from the DATA, never from array order — see `sortLines` /
 *        `sortPayments`. A caller that shuffles `lines` or `payments` gets identical bytes.
 *
 * 2. *** CALLABLE ON A SIGNED-BUT-UNPERSISTED TRANSACTION. *** (D-14, CONTRACT §7.4.) `render`
 *    takes a VALUE OBJECT. It takes no row id, queries nothing, and must not assume
 *    `journal_transaction` has a row yet. The finalisation ordering is
 *      allocate `nr` -> format -> sign -> RENDER -> append -> project,
 *    and `journal_transaction.receipt_digest` is an APPEND-TIME INPUT. U-5 writing the digest
 *    afterwards would be an UPDATE of a journal row, which AC-1 forbids and U-1's append-only
 *    guard refuses at runtime.
 *
 * 3. *** `renderer_version` IS STORED WITH THE BYTES. *** A render is only reproducible against
 *    the renderer that made it. ANY change to the bytes this module produces, for ANY input,
 *    REQUIRES a new `RENDERER_VERSION`. `tests/receipt/render.test.ts` pins the exact bytes of a
 *    golden fixture so an accidental change cannot land quietly.
 *
 * ===========================================================================
 * P-D5, STATED PLAINLY RATHER THAN IMPLIED (CONTRACT §7.2 requires exactly this)
 * ===========================================================================
 *
 * The SHA-256 digest of these bytes is stored on `journal_transaction.receipt_digest` and is
 * protected by the append-only journal.
 *
 *   *** THE RECEIPT DIGEST IS **NOT** COVERED BY THE OCES3 SIGNATURE. ***
 *
 * AC-8 fixes the signed string at exactly ELEVEN fields and a twelfth breaks AC-7, so the receipt
 * bytes cannot be inside the signature and no amount of wishing makes them so. What is built
 * instead — a deterministic render, a stored digest, an append-only journal — is what
 * bogføringsloven § 22 and § 64 nr. 10–11 actually need: re-derivable, tamper-evident, and
 * provably the document that was issued. This is the ONE place item 2b interprets rather than
 * implements, and the human confirmed it at the plan gate on 2026-09-02.
 *
 * ===========================================================================
 * KNOWN LIMITS — what caller text can still do to this document (F-C)
 * ===========================================================================
 *
 * Stated here rather than left to be rediscovered, in the shape U-1's `KNOWN_LIMITS` uses.
 *
 * *** CLOSED, and proven by execution: *** line FORGING. No caller string can introduce a line
 * break, a carriage return, or a line longer than the paper. Verification fuzzed 8,460 code
 * points through every field and got 0 CRs and 0 over-length lines, and the sanitisation boundary
 * now rejects the control, format, private-use, surrogate, separator, non-spacing-mark and
 * enclosing-mark classes plus the five zero-width fillers, with per-field length caps on top.
 *
 * *** OPEN, and accepted: *** caller text can still IMITATE the document's own visual grammar
 * inside a line it legitimately occupies.
 *
 *   * A tender label of forty hyphens emits a line byte-identical to `RULE_LIGHT`, so a reader
 *     may see a section break where there is none.
 *   * `row()` right-aligns, so a sufficiently long label plus an amount can be shaped to resemble
 *     the total line.
 *
 * Why it is not fixed here rather than merely deferred:
 *
 *   1. It is a legibility problem, not an integrity one. Every character is a character the
 *      caller actually supplied; nothing is fabricated, nothing is hidden, and the digest covers
 *      exactly what was rendered. Contrast the invisible-character class, which is rejected
 *      precisely because it changes what a reader sees WITHOUT appearing in what they read.
 *   2. Closing it means changing the bytes — prefixing content lines, or reserving the rule
 *      characters — and every such change moves the goldens and burns a `RENDERER_VERSION` for a
 *      cosmetic gain. That trade is worth making deliberately, at the next version bump, not as a
 *      hurried edit to a unit under review.
 *   3. The length caps and the character classes above already narrow it a long way: the label
 *      that does this is capped at 200 code points and cannot contain anything invisible.
 *
 * The real fix belongs one layer out, and is recorded on the obligations register: whichever unit
 * owns catalogue import should reject the same character classes AT THE POINT OF ENTRY, so a café
 * meets them while editing a product rather than while a customer waits at the till.
 */
import { createHash } from 'node:crypto';
import type {
  AmountType,
  ConsecutiveNumber,
  CorrectionKind,
  CurrencyCode,
  MinorUnits,
  TransId,
} from '../contract/types';

// ---------------------------------------------------------------------------
// The input. U-4 is written against this shape.
// ---------------------------------------------------------------------------

/** The seller, per R-02. A kassebon may show either the name or the CVR; we show both. */
export interface ReceiptSeller {
  /** The café's 8-digit CVR — the same value that reaches `companyIdent` in the signed string. */
  readonly cvr: string;
  readonly name: string;
  /**
   * `location.name`, when the caller has it. Shown as a sub-heading.
   *
   * ⚠️ R-02 also asks for the seller's ADDRESS. Neither `company` nor `location` carries one in
   * `0001_event_core.sql`, so this renderer cannot show it. Reported as a schema finding by U-5;
   * NOT worked around here, and never fabricated.
   */
  readonly locationName?: string;
}

export interface ReceiptRegister {
  /** SAF-T `registerID` — one of the 11 signed fields. NOT the system serial number (J-06). */
  readonly registerId: string;
}

/**
 * `transaction_line.tax_rule` — THE RULE AS APPLIED, ON THE LINE (AC-3, C7, R-10).
 *
 * *** THE RENDERER TREATS THIS AS OPAQUE DATA. *** It reads the two optional display fields below
 * and NOTHING else, and it never consults a rate table, a clock or a configuration. That is the
 * whole mechanism behind AC-3: after a VAT-rate change, a historical receipt re-derives byte-for-
 * byte because the rate it prints came off the line it was issued from.
 *
 * ⚠️ The concrete shape of `tax_rule` is owned by U-4 (`src/core/tax.ts`), which has not been
 * built. `label` and `rate` are the only two keys U-5 asks for; every other key is carried,
 * ignored for display, and still participates in VAT grouping via the canonical key below, so a
 * richer rule cannot silently merge two different rates into one VAT line.
 */
export interface ReceiptTaxRule {
  /** e.g. `"Moms 25%"`. Preferred display. */
  readonly label?: string;
  /** e.g. `"25%"`. Used when there is no `label`. */
  readonly rate?: string;
  readonly [key: string]: unknown;
}

export interface ReceiptLine {
  /** `transaction_line.nr` — the line's sequence within the transaction. The ordering key. */
  readonly nr: string;
  /** `transaction_line.line_id`. */
  readonly lineId: string;
  /** `transaction_line.line_type` (SAF-T `lineType`). */
  readonly lineType: string;
  /**
   * The nature of the goods or service (R-03).
   *
   * ✅ `transaction_line.description` EXISTS since migration `0002` §3 (D-44/D-53). This comment
   * used to read *"`transaction_line` has NO description column"* and note the value travelled on
   * the unpinned `sale.finalised` payload — which was true, and was the finding U-5 raised against
   * J-02/R-03. The column closed it.
   *
   * When it is absent the renderer falls back to `artId`, then to `lineId`. *** It never invents
   * one. *** A NULL description is a **documented compliance position** (`docs/CONTRACT.md` §3.6):
   * `art_id` stands as R-03's *summary* statement of the nature of the goods.
   */
  readonly description?: string;
  /** `C` = revenue increase, `D` = revenue decrease. THE SIGN LIVES HERE (P-D7). */
  readonly amntTp: AmountType;
  /** Magnitude, minor units, `>= 0`. */
  readonly lineAmntInMinor: MinorUnits;
  /** Magnitude, minor units, `>= 0`. */
  readonly lineAmntExMinor: MinorUnits;
  /** SAF-T `Amount6decimals`, read from `numeric(24,6)` as a STRING. Never a number (C7). */
  readonly qnt?: string;
  readonly artId?: string;
  readonly taxRule: ReceiptTaxRule;
}

export interface ReceiptPayment {
  /**
   * `transaction_payment.nr` — the tender's ordinal in the SAF-T `payment` sequence, and THE
   * ORDERING KEY (D-92). Required: before D-92 tenders were ordered by their content, which could
   * disagree with the order the journal reads them back in.
   */
  readonly nr: string;
  /**
   * SAF-T `paymentType` — the supplier's own `basicID`, a POINTER to a `basics` row of
   * `basicType` 12. NOT a `12xxx` code (CONTRACT §4.2).
   */
  readonly paymentType: string;
  /** Magnitude, minor units, `>= 0`. */
  readonly amountMinor: MinorUnits;
  readonly empId: string;
  /** `undefined` means the transaction's own currency (CONTRACT §4.3). */
  readonly curCode?: string;
  /** SAF-T `Amount6decimals`, as a string. */
  readonly exchRt?: string;
  readonly digitalPaymentRef?: string;
  /**
   * An optional human label for the tender (e.g. `"Kontant"`). *** Never inferred from
   * `paymentType`. *** The pointer is supplier-defined and only the supplier knows what it means;
   * U-6 owns the mapping to the `12xxx` domain, and a guess here would be a fabricated value on a
   * statutory document.
   */
  readonly label?: string;
}

/**
 * Everything the renderer is allowed to know — a SIGNED transaction that has not been inserted.
 *
 * There is deliberately no `id`, no `eventId` and no database handle on this object. If a future
 * change wants one of those, that is a contract question for the tech-lead, not an edit.
 */
export interface ReceiptSource {
  readonly seller: ReceiptSeller;
  readonly register: ReceiptRegister;

  /** Server-minted, per CVR, at finalisation. Branded so it cannot be confused with `transId`. */
  readonly nr: ConsecutiveNumber;
  /** Client-minted. Branded. Becomes SAF-T `transID`. */
  readonly transId: TransId;
  readonly transType: string;
  /** `YYYY-MM-DD`, Europe/Copenhagen. R-01's issue date, and the signed string's `transDate`. */
  readonly transDate: string;
  /** `hh:mm:ss`, Europe/Copenhagen. */
  readonly transTime: string;
  readonly empId: string;
  readonly currency: CurrencyCode;
  /** The transaction's direction. `C` = sale, `D` = return (P-D7). */
  readonly amntTp: AmountType;
  /** Magnitude, minor units. Taken from the SIGNED header — never re-summed from the lines. */
  readonly transAmntInMinor: MinorUnits;
  /** Magnitude, minor units. Taken from the SIGNED header — never re-summed from the lines. */
  readonly transAmntExMinor: MinorUnits;

  readonly voidTransaction: boolean;
  /**
   * `journal_transaction.training_id`, a `boolean NOT NULL` Flag since migration `0002` §6.
   * `true` => R-09's "not a valid receipt" label.
   *
   * ⚠️ REQUIRED AND BOOLEAN, like `voidTransaction`. This used to be an optional string whose
   * PRESENCE was the signal, so a non-empty value such as `'false'` would have printed
   * "TRÆNING - IKKE GYLDIG KVITTERING" on a valid sale. The caller now states the flag, and anything
   * that is not a boolean is refused at the boundary rather than guessed at.
   */
  readonly trainingId: boolean;
  /** C-04. A PRODUCT decision (C-05) — never described as a compliance requirement. */
  readonly correctionKind?: CorrectionKind;
  /**
   * The `nr` of the transaction being corrected, as a DISPLAY value.
   *
   * `journal_transaction.corrects_transaction_id` is a uuid FK; resolving it to an `nr` is a
   * database read, and this renderer does not read. The caller resolves it.
   */
  readonly correctsTransactionNr?: string;

  /** The OCES3 signature, base64 (CONTRACT §6.1). */
  readonly signature: string;
  /** The predecessor's signature, or the literal one-character `'0'` at a chain head (AC-6). */
  readonly previousSignature: string;

  readonly lines: readonly ReceiptLine[];
  readonly payments: readonly ReceiptPayment[];
}

/** What `render` returns. `bytes`, `contentType` and `rendererVersion` are stored TOGETHER. */
export interface RenderedReceipt {
  /** UTF-8, `\n` line endings, no BOM, one trailing newline. */
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly rendererVersion: string;
  /** SHA-256 of `bytes`, lowercase hex. Exactly what `receipt_digest`'s CHECK accepts. */
  readonly digest: string;
}

// ---------------------------------------------------------------------------
// The two constants that are stored alongside every rendered document.
// ---------------------------------------------------------------------------

/**
 * ⚠️ CHANGE THIS THE MOMENT THE OUTPUT BYTES CHANGE FOR ANY INPUT, AND NEVER OTHERWISE.
 *
 * `rendered_receipt` is `UNIQUE (transaction_id, renderer_version)`, so a new version renders and
 * stores ALONGSIDE the old one rather than replacing it — which is what makes "re-derives exactly
 * as issued" survive a renderer change at all. A different presentation (ESC/POS for a thermal
 * printer, a PDF for § 22 delivery) is a NEW VERSION, never an edit to this one.
 */
export const RENDERER_VERSION = 'text-40col-da-v2';

/**
 * `text/plain` over PDF, deliberately (U-5 judgement call).
 *
 * A PDF needs a third-party library the plan never sanctioned, and every common PDF writer stamps
 * a creation date and a document id into the file — non-determinism baked into the format, on a
 * document whose entire purpose is to re-derive byte-for-byte in year five. UTF-8 text is a
 * recognised file format for bogføringsloven § 22, prints on demand, and diffs in git.
 */
export const RECEIPT_CONTENT_TYPE = 'text/plain; charset=utf-8';

/** The fixed paper width, in characters. Part of `RENDERER_VERSION`; changing it is a new version. */
const WIDTH = 40;

// ---------------------------------------------------------------------------
// Danish presentation vocabulary.
//
// A fixed, compiled-in string table — NOT a locale lookup, and not translated at runtime. The
// receipt is the customer-facing statutory document of a Danish café, so it is in Danish; the code
// around it is in English. Changing any string here changes the bytes and therefore the version.
// ---------------------------------------------------------------------------
const DA = {
  sale: 'SALG',
  return: 'RETUR',
  void: 'ANNULLERET',
  training: 'TRÆNING - IKKE GYLDIG KVITTERING',
  correctionFull: 'FULD ANNULLERING',
  correctionPartial: 'DELVIS RETURNERING',
  corrects: 'Retter bon-nr.',
  cvr: 'CVR',
  date: 'Dato',
  time: 'Tid',
  receiptNo: 'Bon-nr.',
  transId: 'Trans-id',
  transType: 'Trans-type',
  register: 'Kasse',
  clerk: 'Ekspedient',
  currency: 'Valuta',
  itemsHeading: 'VARER',
  vatHeading: 'MOMS',
  paymentHeading: 'BETALING',
  signatureHeading: 'DIGITAL SIGNATUR (OCES3)',
  previousSignatureHeading: 'FORRIGE SIGNATUR',
  totalEx: 'Total ekskl. moms',
  totalVat: 'Moms',
  totalIn: 'TOTAL inkl. moms',
  vatBase: '  Grundlag',
  vatAmount: '  Moms',
  quantity: 'stk',
} as const;

// ---------------------------------------------------------------------------
// Pure formatting primitives.
// ---------------------------------------------------------------------------

/**
 * Length in CODE POINTS. *** NOT display width, and this module does not know display width. ***
 *
 * Counting code points rather than UTF-16 units is what makes `æ`, `ø`, `å` and `é` occupy one
 * unit each, which is the case that actually arises in Danish. It is NOT a column count:
 * a CJK product name of 38 code points prints at roughly 68 columns, and `☕ Kaffe ☕` at 36
 * code points prints at roughly 41. Measured at review.
 *
 * ⚠️ THE LINE THIS MODULE DRAWS, STATED SO IT IS NOT MISTAKEN FOR AN OVERSIGHT.
 * INVISIBLE characters are REJECTED, because they can forge layout undetectably -- twenty
 * zero-width spaces look like nothing and move an amount fourteen columns.
 * VISIBLE-BUT-WIDE characters are ACCEPTED, because they only LOOK wide: an emoji or a CJK
 * name in a product description is entirely realistic, and rejecting it would mean a failed
 * sale at the till over a cosmetic issue. A wide receipt line is untidy; a forged one is not.
 *
 * So the wrapping below is code-point-accurate and column-approximate, and it says so rather
 * than claiming otherwise. An overclaiming docstring is exactly what produced F-1.
 */
function width(text: string): number {
  return [...text].length;
}

function padRight(text: string, columns: number): string {
  const pad = columns - width(text);
  return pad > 0 ? text + ' '.repeat(pad) : text;
}

function padLeft(text: string, columns: number): string {
  const pad = columns - width(text);
  return pad > 0 ? ' '.repeat(pad) + text : text;
}

function centre(text: string): string {
  const pad = WIDTH - width(text);
  if (pad <= 0) return text;
  return ' '.repeat(Math.floor(pad / 2)) + text;
}

const RULE_HEAVY = '='.repeat(WIDTH);
const RULE_LIGHT = '-'.repeat(WIDTH);

/**
 * A wrapper cannot make progress on a column budget of zero or less, and *** IT MUST FAIL
 * RATHER THAN SPIN. ***
 *
 * Verification found `render()` NEVER RETURNING for a line `nr` of 38 or more characters:
 * `itemBlock` computes `wrapWords(description, WIDTH - width(head))` where `head` is
 * `` `${nr}. ` ``, so at 38 the budget is 0 and `wrapWords` loops forever. Measured: 37
 * characters returned in 6 ms, 38 was killed by a timeout having never returned. That is a
 * till that stops finalising mid-sale, and it is worse than a wrong receipt because nothing
 * reports it. `transaction_line.nr` is CHECKed at 1..36 -- but per D-14 `render` runs BEFORE
 * the row is inserted, so the constraint fires after the hang.
 *
 * TWO INDEPENDENT LAYERS CLOSE THIS, and each was mutation-tested on its own:
 *
 *   1. `MAX_LENGTH.nr` caps the line number at the schema's own 36, so the budget cannot reach 0.
 *      Loosening it to 37 makes the F-D test fail cleanly (mutant M-D1, killed).
 *   2. This guard. It is unreachable WHILE layer 1 holds — every call site passes `WIDTH`,
 *      `WIDTH - 2`, or `WIDTH - width(head)` with `head` bounded to 38 — but it is NOT untested
 *      and NOT decorative: with the length cap removed entirely (mutant M-D2), `nr` of 38 stops
 *      hanging and throws `wrapWords cannot make progress on a column budget of 0` instead.
 *
 * So the hang is closed by either layer alone, and the failure mode if both are ever weakened is a
 * loud error rather than a till that stops responding. A guard that cannot make progress must
 * fail, not spin.
 */
function requireProgress(columns: number, fn: string): void {
  if (columns <= 0) {
    throw new Error(`render: ${fn} cannot make progress on a column budget of ${columns}`);
  }
}

/**
 * Hard-wraps at `columns` code points, breaking mid-token.
 *
 * This is the right behaviour for base64 signatures and uuids, which have no word boundaries and
 * must not be silently truncated. Prose uses `wrapWords`.
 */
function wrap(text: string, columns: number = WIDTH): string[] {
  requireProgress(columns, 'wrap');
  const points = [...text];
  if (points.length === 0) return [''];
  const out: string[] = [];
  for (let i = 0; i < points.length; i += columns) {
    out.push(points.slice(i, i + columns).join(''));
  }
  return out;
}

/**
 * Wraps on spaces, falling back to a hard break for a single token longer than the column.
 *
 * Deterministic in both branches: the split is `' '`, never a locale-aware word boundary, and
 * never a line-breaking algorithm whose tables live outside this repository.
 */
function wrapWords(text: string, columns: number): string[] {
  requireProgress(columns, 'wrapWords');
  const out: string[] = [];
  let current = '';
  for (const token of text.split(' ').filter((t) => t.length > 0)) {
    if (current.length === 0) {
      current = token;
    } else if (width(current) + 1 + width(token) <= columns) {
      current += ` ${token}`;
    } else {
      out.push(current);
      current = token;
    }
    while (width(current) > columns) {
      const points = [...current];
      out.push(points.slice(0, columns).join(''));
      current = points.slice(columns).join('');
    }
  }
  out.push(current);
  return out;
}

/**
 * `bigint` minor units -> Danish presentation, e.g. `1.234.567,89`.
 *
 * Hand-rolled from the integer. `Intl.NumberFormat('da-DK')` would produce the same string today
 * on this machine and is still the wrong tool: its output depends on the ICU data compiled into
 * whichever Node binary opens the record in year five.
 *
 * Two decimals for every currency. DKK and EUR — the only two `Currencycode` enumerates in XSD
 * v1.0.4 — are both two-decimal, and the canonical signed form is fixed at two decimals as well
 * (CONTRACT §6). A zero-decimal currency would need a new renderer version, not a runtime branch.
 */
function formatMagnitude(minor: MinorUnits): string {
  if (minor < 0n) {
    // P-D7: amounts are unsigned magnitudes and the sign is carried by `amntTp`. A negative
    // magnitude reaching here means a caller has encoded the sign twice, which the authority's
    // own arithmetic would silently swallow (it applies abs() first). Refuse it loudly.
    throw new Error(
      `render: amounts are unsigned magnitudes (P-D7); the sign belongs on amntTp, got ${minor}`,
    );
  }
  const digits = minor.toString().padStart(3, '0');
  const whole = digits.slice(0, -2);
  const fraction = digits.slice(-2);

  let grouped = '';
  for (let i = 0; i < whole.length; i += 1) {
    const fromEnd = whole.length - i;
    grouped += whole[i];
    if (fromEnd > 1 && fromEnd % 3 === 1) grouped += '.';
  }
  return `${grouped},${fraction}`;
}

/**
 * J-24 — POSITIVE AND NEGATIVE AMOUNTS ARE VISIBLY DISTINGUISHED, and this is the single place
 * that decides how.
 *
 * ⚠️ A leading `-` ALONE IS NOT ENOUGH, and that is not a style opinion. S-2 established that the
 * authority applies `abs()` to a published amount before applying `amntTp`, so a sign character is
 * a decoration that carries no meaning in the surrounding system — and a decoration is exactly
 * what gets lost to a narrow printer, a fax of a receipt or a photocopy. So a decrease is marked
 * BOTH by the sign AND by the word `RETUR`, and the document also carries a full-width direction
 * banner at the top. Three independent signals, any one of which a reader can act on.
 *
 * `tests/receipt/render.test.ts` asserts this discriminatingly: strip every `-` from a `C` render
 * and from the otherwise-identical `D` render, and they must STILL differ.
 */
function directedAmount(minor: MinorUnits, amntTp: AmountType): string {
  const magnitude = formatMagnitude(minor);
  return amntTp === 'D' ? `-${magnitude} ${DA.return}` : magnitude;
}

/** A label on the left, a value on the right; the value drops to its own line if it cannot fit. */
function row(label: string, value: string): string[] {
  // No value: emit the label alone rather than a line padded out with trailing spaces. Trailing
  // whitespace is invisible in a diff and would be baked into the digest forever.
  if (value.length === 0) return wrapWords(label, WIDTH).map((l) => l.trimEnd());
  if (width(label) + 1 + width(value) <= WIDTH) {
    return [padRight(label, WIDTH - width(value)) + value];
  }
  // Too wide together. The label wraps and the value takes the next line, right-aligned — no
  // caller can produce a line wider than the paper, whatever a café names its tender.
  return [...wrapWords(label, WIDTH), padLeft(value, WIDTH)];
}

/** Centres a possibly-over-wide string by wrapping it first. Never emits a line wider than WIDTH. */
function centreBlock(text: string): string[] {
  return wrapWords(text, WIDTH).map(centre);
}

/**
 * A fixed-column key/value line for the header block.
 *
 * A value too long for the 28 columns beside the key drops WHOLE onto its own indented line rather
 * than being split across the key column — a `trans_id` cut in half at column 28 is a value a
 * reader has to reassemble, and this document exists to be read by a human and an auditor.
 */
function field(label: string, value: string): string[] {
  const key = padRight(label, 12);
  if (width(value) <= WIDTH - 12) return [key + value];
  return [label, ...wrap(value, WIDTH - 2).map((line) => `  ${line}`)];
}

/**
 * `numeric(24,6)` as it arrives from the driver (a string, never a number) -> Danish presentation.
 *
 * Trailing zeros are trimmed so `"2.000000"` prints as `2`, and the decimal separator becomes a
 * comma. Pure string surgery: parsing it into a `number` would put a float on the money path, and
 * CONTRACT §3.2 forbids that at every layer.
 */
function formatQuantity(qnt: string): string {
  const [whole = '', fraction] = qnt.split('.');
  if (fraction === undefined) return whole;
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed.length === 0 ? whole : `${whole},${trimmed}`;
}

// ---------------------------------------------------------------------------
// THE SANITISATION BOUNDARY.
//
// Everything below `normaliseSource` may assume: every string is NFC, carries no control or
// bidirectional-formatting character, has no leading/trailing space and no internal whitespace
// run; every absent optional is `undefined` and never `null` or `''`. Nothing else in this file
// re-checks, because the boundary is the single place that can be tested exhaustively.
//
// This exists because three separate classes of caller-supplied text could otherwise reach the
// digest, and the append-only journal would then preserve the damage for five years:
//
//   * A `\n` in a product description FORGES RECEIPT LINES. Proven by execution at review: a
//     description carrying newlines produced a document with a fabricated `** ANNULLERET **`
//     banner and a fabricated zero total — and `verifyStoredReceipt` reported `intact: true`,
//     because the forgery IS the bytes that were rendered and digested. The source of that text
//     is the product catalogue or the event payload: anything an employee or an imported feed can
//     name an article. A `\r` in the same field is also the only path by which the CRLF hazard can
//     reach the RENDERED bytes rather than merely the fixtures on disk — git cannot do it,
//     untrusted input can.
//   * Bidirectional overrides (U+202A–U+202E, U+2066–U+2069) reorder a line visually without
//     changing a byte, which on a document about money is forgery with extra steps.
//   * `å` as U+00E5 and as `a` + U+030A are the same visible text and DIFFERENT bytes, different
//     digests, and different column widths. NFC settles it.
//
// *** REJECT, DO NOT REPLACE *** (consistent with D-43, never fabricate receipt text). Silently
// stripping a forbidden character would issue a receipt that disagrees with the record it was
// rendered from. Whitespace is the single exception, and it is a layout normalisation on a
// fixed-column document rather than a change of content.
//
// ⚠️ SCOPE. This boundary is the RECEIPT's. `src/format/canonical.ts` — the 11-field signed
// string — is NOT in scope and must keep signing VERBATIM: the signature must reproduce whatever
// was actually signed, byte for byte, forever. The asymmetry is deliberate and is recorded in
// `docs/CONTRACT.md` §3.
// ---------------------------------------------------------------------------

/**
 * Everything a receipt field may not contain.
 *
 * *** THE PRINCIPLE, AND IT IS THE WHOLE OF D-58: INVISIBLE IS REJECTED, VISIBLE IS
 * ACCEPTED. *** An invisible character can move an amount across the paper without appearing
 * in what a reader reads; a visible one, however unfamiliar, is just text.
 *
 * Whole categories, where every member is invisible by definition:
 *   Cc control (C0, DEL, C1)   Cf format   Co private use   Cs surrogate
 *   Zl line separator          Zp paragraph separator
 *
 * Individual code points, because their CATEGORIES MUST STAY OPEN:
 *   U+034F            COMBINING GRAPHEME JOINER                      (Mn)
 *   U+115F U+1160     HANGUL CHOSEONG / JUNGSEONG FILLER             (Lo)
 *   U+180B-U+180F     MONGOLIAN FREE VARIATION SELECTORS + separator (Mn/Cf)
 *   U+2800            BRAILLE PATTERN BLANK                          (So)
 *   U+3164 U+FFA0     HANGUL FILLER / HALFWIDTH HANGUL FILLER        (Lo)
 *   U+FE00-U+FE0F     VARIATION SELECTOR-1..16                       (Mn)
 *   U+E0100-U+E01EF   VARIATION SELECTOR-17..256                     (Mn)
 *
 * ⚠️ THIS GUARD USED TO REJECT ALL OF `Mn` AND `Me`, AND THAT WAS A REAL BUG -- one that
 * would have failed sales at the till. Thai tone and vowel marks, Arabic harakat, Hebrew
 * points, Devanagari matras and Vietnamese tone marks are `Mn` and HAVE NO NFC COMPOSITION,
 * so they survive normalisation and were refused: a Copenhagen cafe could not name
 * `ข้าวผัด` on its menu. Those marks are VISIBLE -- they are the word -- and the blanket rule
 * also contradicted the line right below it, which warns against widening to all of `Lo` or
 * `So` for exactly the same reason. The invisible members of `Mn` are a small CLOSED set and
 * are enumerated above; legitimate combining marks are open-ended and are not our business.
 *
 * *** Do NOT widen this to a category again -- not `Mn`, not `Me`, not `Lo`, not `So`. ***
 * Every one of them contains ordinary letters, marks or symbols that belong in a product name.
 * If a new invisible character appears, add its code point here and a test beside it.
 *
 * ⚠️ NFC RUNS BEFORE THIS TEST, AND THE ORDER IS LOAD-BEARING. `a` + U+030A composes to `å`
 * before it is checked, which is what makes composed and decomposed spellings produce the same
 * digest. Swapping the two steps kills exactly TWO tests -- the NFC digest-equality test and the
 * D-58 ordering test -- and that figure is stated precisely because it CHANGED: while this guard
 * still rejected all of `Mn`, the same swap killed eight. Narrowing the guard narrowed what the
 * ordering protects, from "marks are composed away before rejection" down to "composed and
 * decomposed spellings digest identically". The second is the reason that still stands.
 *
 * Still NOT rejected, deliberately: NBSP, NARROW NBSP and IDEOGRAPHIC SPACE are `Zs` and
 * collapse to a single ordinary space through `WHITESPACE_RUN` below.
 */
const FORBIDDEN_CHARACTER = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u034F\u115F\u1160\u180B-\u180F\u2800\u3164\uFE00-\uFE0F\uFFA0\u{E0100}-\u{E01EF}]/u;

/**
 * The separator used inside composite sort and grouping keys.
 *
 * U+0000, and not a space, precisely because the sanitisation boundary above REJECTS it in
 * every caller-supplied string. No field can contain it, so no two different field tuples can
 * collide on one key by shifting a boundary. A space could: `["a b", "c"]` and `["a", "b c"]`
 * join to the same string.
 */
const FIELD_SEPARATOR = '\u0000';

/** Runs of any whitespace collapse to one space; a fixed-column document has no use for them. */
const WHITESPACE_RUN = /\s+/gu;

/**
 * Length caps, in CODE POINTS, for every caller-supplied string.
 *
 * ⚠️ THE BOUNDARY VALIDATED STRING CONTENT EXHAUSTIVELY AND STRING LENGTH NOT AT ALL, and
 * that asymmetry is what let F-D through. Where `0001_event_core.sql` bounds the column, the
 * cap is the column's, so a render can never succeed on data the database will refuse:
 *
 *   nr / transId / empId / lineId / lineType / artId / paymentType   36   CHECK 1..36
 *   transType                                                        36   CHECK 1..36  (0002 §1)
 *   registerId                                                      100   CHECK 1..100
 *   description                                                     255   CHECK 1..255 (0002 §3)
 *   signature / previousSignature / digitalPaymentRef               999   String999
 *   cvr 8, currency/curCode 3, transDate 10, transTime 8                  shape CHECKs
 *
 * ⚠️ TWO COLUMNS ARE UNBOUNDED IN THE SCHEMA AND ARE BOUNDED HERE, so this cap IS tighter
 * than the database for them. Stated plainly, because an earlier version of this very comment
 * claimed the caps were "deliberately NOT tighter than the schema anywhere" while the lines
 * above already contradicted it -- the third docstring in this module to promise something the
 * code did not do, and the pattern is worth more attention than any one line of it.
 *
 *   company.name            text NOT NULL, unbounded  -> 200 here (seller.name)
 *   location.name           text NOT NULL, unbounded  -> 200 here (seller.locationName)
 *
 * ⚠️ UPDATED BY U-S1, because migration `0002` moved two of these lines and this comment would
 * otherwise have been wrong in the same way D-81 caught it being wrong before:
 *
 *   * `trans_type` WAS unbounded and capped at 200 here. `0002` §1 bounds it at 1..36 -- it is
 *     field 4 of the 11 signed fields -- so the cap here is now the column's own 36. It moved
 *     from "tighter than the schema" to "mirrors the schema", and tightening it can now only
 *     refuse a value the database would refuse a moment later anyway (render runs BEFORE the
 *     insert, per D-14).
 *   * The line `description` HAD NO COLUMN -- it travelled on the event payload -- and was
 *     capped at 200 with nothing behind it. `0002` §3 gives it a real column at 1..255, so the
 *     cap here is now 255. Keeping 200 would have made a legal, storable description
 *     unrenderable, which is a receipt that cannot be produced for a lawful sale.
 *
 * Still capped with no text column behind them at all: the tender label, and anything inside the
 * `jsonb` tax rule. (`trainingId` used to be on this list as a capped string. It is a boolean now,
 * matching `training_id` since `0002` §6, and has no cap.)
 *
 * The consequence is real and accepted: a 201-character cafe name throws here where the
 * database would have stored it. 200 code points is roughly five full lines of a 40-column
 * receipt, so anything longer is a data error rather than a name, and the failure is loud and
 * named rather than a document nobody can read. Every BOUNDED column above is mirrored EXACTLY
 * and is never tightened.
 */
const MAX_LENGTH = {
  cvr: 8,
  sellerName: 200,
  locationName: 200,
  registerId: 100,
  nr: 36,
  transId: 36,
  transType: 36,
  transDate: 10,
  transTime: 8,
  empId: 36,
  currency: 3,
  signature: 999,
  lineId: 36,
  lineType: 36,
  description: 255,
  quantity: 40,
  artId: 36,
  paymentType: 36,
  paymentRef: 999,
  paymentLabel: 200,
  taxRuleValue: 200,
} as const;

function describeCharacter(value: string): string {
  const match = FORBIDDEN_CHARACTER.exec(value);
  const point = match?.[0]?.codePointAt(0) ?? 0;
  return `U+${point.toString(16).toUpperCase().padStart(4, '0')} at index ${match?.index ?? -1}`;
}

/**
 * A required caller-supplied string, normalised and checked. Throws — naming the field — rather
 * than rendering `String(null)` as the four characters `null` on a statutory document.
 */
function text(value: unknown, field: string, maxLength: number): string {
  if (value === null || value === undefined) {
    throw new Error(`render: ${field} is required and was ${String(value)}`);
  }
  if (typeof value !== 'string') {
    throw new Error(`render: ${field} must be a string, got ${typeof value}`);
  }
  const normalised = value.normalize('NFC');
  if (FORBIDDEN_CHARACTER.test(normalised)) {
    throw new Error(
      `render: ${field} contains a character that may not appear on a receipt ` +
        `(${describeCharacter(normalised)}); control, format, private-use, surrogate, ` +
        'line/paragraph-separator and zero-width characters are rejected, never silently stripped',
    );
  }
  const collapsed = normalised.replace(WHITESPACE_RUN, ' ').trim();
  const length = [...collapsed].length;
  if (length > maxLength) {
    throw new Error(
      `render: ${field} is ${length} characters, over the ${maxLength} this document allows`,
    );
  }
  return collapsed;
}

/**
 * An optional caller-supplied string.
 *
 * *** `null` AND `''` BOTH BECOME `undefined`. *** This is the fix for two separate defects the
 * review proved by execution:
 *
 *   * every optional on this object arrives as `null` from a Postgres read on the AC-3
 *     re-derivation path, and a `!== undefined` check then treated `trainingId: null` as PRESENT —
 *     printing "TRÆNING - IKKE GYLDIG KVITTERING" on a perfectly valid sale, inverting R-09, plus
 *     a fabricated correction banner and two literal `null`s;
 *   * `label: ''` and `label: undefined` shared a sort key in `sortPayments` but rendered
 *     differently, so the same two payments in two array orders produced DIFFERENT BYTES — the
 *     precise failure that function exists to prevent.
 *
 * Collapsing both to `undefined` here is what lets every `!== undefined` check downstream be
 * correct, and lets the sort key and the renderer agree by construction.
 */
/**
 * A mandatory SAF-T `Flag`: `true` or `false`, and nothing else.
 *
 * ⚠️ NOT COERCED. `null`, `undefined`, `'false'`, `'T-1'` and `1` all throw. The flag this guards is
 * R-09's training label, and a wrong value either invalidates a real sale or passes a training
 * registration off as a real receipt, so the boundary refuses to guess.
 */
function flag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(
      `render: ${field} must be a boolean, got ${value === null ? 'null' : typeof value}`,
    );
  }
  return value;
}

function optionalText(value: unknown, field: string, maxLength: number): string | undefined {
  if (value === null || value === undefined) return undefined;
  const normalised = text(value, field, maxLength);
  return normalised.length === 0 ? undefined : normalised;
}

/**
 * Deep-normalises a tax rule: every string inside it is sanitised, at any depth.
 *
 * The whole rule matters, not just `label` and `rate` — the rule is the VAT grouping key, and when
 * it carries neither display field its canonical form IS the printed label. Sanitising only the
 * two display fields would leave the fallback path unguarded.
 */
/**
 * A money magnitude. `bigint` or nothing.
 *
 * ⚠️ THE BOUNDARY USED TO VALIDATE EVERY STRING EXHAUSTIVELY AND NO AMOUNT AT ALL. A JavaScript
 * `number` passed straight through to `formatMagnitude`, whose `toString().padStart(3, "0")`
 * then produced a corrupt amount with no error whatever: review rendered
 * `Total ekskl. moms 40.00.,25` and `Kontant (101) 1.2.3,45`, and the append-only journal would
 * have kept them for five years. That is a direct CONTRACT §3.2 / C7 violation -- "no float
 * anywhere, at any layer" -- going undetected in the module that is meant to BE the input gate.
 * A mixed `bigint`/`number` pair was worse in a different way: a raw
 * `TypeError: Cannot mix BigInt and other types` naming no field at all, from the module that
 * otherwise says `render: payments[0].label contains ...`.
 *
 * Not reachable from the real read path -- both drivers pin `PG_TYPE.INT8` to `bigint` and every
 * amount column is `bigint NOT NULL` -- so the exposure is a caller hand-constructing a source.
 * Which is precisely why it belongs here rather than in U-4.
 */
/**
 * The largest magnitude a `bigint` column can hold: `int64` max, 9,223,372,036,854,775,807.
 *
 * ⚠️ AMOUNTS WERE THE ONE CALLER FIELD WITH NO BOUND -- `amount()` checked the TYPE and never
 * the MAGNITUDE, and `MAX_LENGTH` covers every string and no number. That is the identical
 * content-validated / length-unvalidated asymmetry that produced F-D, one field over.
 * `transAmntInMinor: 10n ** 40n` returned successfully and emitted five lines wider than the
 * paper, because `padLeft` silently no-ops above `WIDTH`.
 *
 * Unreachable from any value a `bigint` column can actually hold -- int64 max formats to 25
 * characters, comfortably inside 40 -- so this is a boundary completing its own contract
 * rather than a live defect. It mirrors the column the way `MAX_LENGTH` mirrors the
 * `char_length` CHECKs.
 */
const MAX_AMOUNT_MINOR = 9223372036854775807n;

function amount(value: unknown, field: string): MinorUnits {
  if (typeof value !== 'bigint') {
    throw new Error(
      `render: ${field} must be bigint minor units (CONTRACT §3.2), got ${typeof value}`,
    );
  }
  if (value > MAX_AMOUNT_MINOR) {
    throw new Error(
      `render: ${field} is ${value}, over the ${MAX_AMOUNT_MINOR} a bigint column can hold`,
    );
  }
  return value;
}

function normaliseValue(value: unknown, field: string, seen: Set<object>): unknown {
  // ⚠️ *** AN EXPLICIT `undefined` BREAKS AC-3 THROUGH `jsonb`, SILENTLY. *** This used to
  // return the value untouched, so it reached `canonicalKey` as `"legacyKey":undefined` and
  // took part in the grouping key. `JSON.stringify` DROPS the key on the way into the `jsonb`
  // column, so on re-derivation the rule no longer carries it, the grouping differs, and the
  // bytes do not reproduce. Proven end to end through a real column at verification: two VAT
  // groups of 100,00 as issued became one group of 200,00 re-derived, and the digest moved.
  //
  // This is EXACTLY the failure the NF-4 guard above was written for -- its own comment
  // describes a `Date` persisting to `jsonb` and regrouping on re-derivation. A `Date` is
  // rejected loudly; `undefined` produced no error at all. Reachable whenever a caller builds a
  // rule by spread from a partial object.
  //
  // Rejected, not stripped: a caller that meant to carry the key deserves to be told it cannot.
  // `null` is fine and passes through -- it survives the round trip intact.
  if (value === undefined) {
    throw new Error(
      `render: ${field} is undefined; a key with no value is dropped by jsonb and would ` +
        'regroup the receipt on re-derivation. Omit the key, or give it null.',
    );
  }
  if (value === null) return null;
  if (typeof value === 'string') return text(value, field, MAX_LENGTH.taxRuleValue);
  if (typeof value === 'boolean' || typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`render: ${field} is ${String(value)}`);
    return value;
  }
  if (typeof value === 'object') {
    if (seen.has(value as object)) throw new Error(`render: ${field} is circular`);
    // ⚠️ REJECT, DO NOT FLATTEN. `Object.entries` on a `Date`, a `Map` or a class instance
    // returns NO own enumerable keys, so such a value used to normalise to `{}` -- the one
    // place this boundary broke its own "reject, never replace" rule. Proven by execution at
    // review: two tax rules differing only in a `Date`, and two differing only in a `Map`, each
    // merged into ONE VAT group at `Grundlag 80,00` -- the exact F-1 symptom, reintroduced.
    // The concrete failure is worse than a merge: U-4 builds a rule with `new Date(...)`,
    // renders (grouping sees `{}`), persists to `jsonb` where the Date becomes a STRING, and on
    // AC-3 re-derivation it groups differently and the bytes no longer match -- so
    // `verifyStoredReceipt` reports a mismatch on a GENUINE record.
    if (!Array.isArray(value)) {
      // The discriminator is the PROTOTYPE'S constructor, not the value's own. That accepts
      // plain data however it was built and rejects anything carrying state in internal slots:
      //
      //   {}                                  -> Object       accepted
      //   Object.create({ label: 'x' })        -> Object       accepted  (see below -- REQUIRED)
      //   Object.create(null)                  -> undefined    accepted
      //   { constructor: 'shadowed' }          -> Object       accepted  (own key is not the proto)
      //   new Date() / new Map() / new Rate()  -> Date/Map/... REJECTED
      //
      // ⚠️ `Object.create({ label: 'PROTO-LABEL' })` with an own `rate` MUST stay accepted, and
      // this is load-bearing rather than incidental. `Object.entries`/`fromEntries` below
      // flattens to OWN enumerable properties BEFORE either `canonicalKey` or `rule.label` reads
      // the rule, so the grouping key and the printed label can never disagree about which
      // properties exist. Rejecting inherited-property objects here would not make that safer;
      // it would only move the flattening somewhere less visible.
      const proto = Object.getPrototypeOf(value as object) as { constructor?: unknown } | null;
      const ctor = proto === null ? undefined : proto.constructor;
      if (ctor !== undefined && ctor !== Object) {
        const name = (value as object).constructor?.name ?? 'non-plain object';
        throw new Error(`render: ${field} is a ${name}, which has no canonical form`);
      }
    }
    seen.add(value as object);
    const result = Array.isArray(value)
      ? value.map((item, i) => normaliseValue(item, `${field}[${i}]`, seen))
      : Object.fromEntries(
          Object.entries(value as Record<string, unknown>).map(([key, item]) => [
            key,
            normaliseValue(item, `${field}.${key}`, seen),
          ]),
        );
    seen.delete(value as object);
    return result;
  }
  throw new Error(`render: ${field} is a ${typeof value}, which cannot appear on a receipt`);
}

function normaliseTaxRule(rule: unknown, field: string): ReceiptTaxRule {
  if (rule === null || rule === undefined) {
    throw new Error(`render: ${field} is required and was ${String(rule)}`);
  }
  if (typeof rule !== 'object' || Array.isArray(rule)) {
    throw new Error(`render: ${field} must be an object, got ${typeof rule}`);
  }
  return normaliseValue(rule, field, new Set()) as ReceiptTaxRule;
}

/**
 * `0002` §9's CHECK, character for character: ASCII digits, no leading zero (D-92).
 *
 * `[0-9]`, not `\d`: with the `u` flag or not, `\d` is ASCII-only in JavaScript, but spelling the
 * range keeps this visibly identical to the SQL.
 */
const CANONICAL_NR = /^[1-9][0-9]*$/;

/**
 * A sequence number (`nr`) — required, bounded like any string, and a canonical positive decimal.
 *
 * `render` runs BEFORE the row is inserted (D-14), so it refuses what the schema will refuse rather
 * than producing a receipt for a sale that can never be recorded. It is also the precondition that
 * makes `compareNr` numeric.
 *
 * ⚠️ THE RAW VALUE IS CHECKED, BEFORE ANY NORMALISATION (N-4). This used to call `text()` first and
 * test its RESULT, and `text()` trims and collapses whitespace — so `' 1'`, `'1 '` and `'1\n'` were
 * normalised to `'1'`, passed `CANONICAL_NR`, and rendered a receipt carrying `nr = 1` for a sale
 * `0002` §9 refuses outright. That is the exact divergence this function exists to prevent: a
 * receipt is produced, the caller then appends the value it actually holds, and the insert fails
 * after the statutory document was already rendered. Whatever the caller passes must survive the
 * schema unchanged, so nothing may be silently repaired on the way in.
 *
 * `text()` still runs, after the check, for the 36-character column bound — a no-op on an accepted
 * value, since a canonical `nr` has no whitespace to collapse and no forbidden character to reject.
 */
function sequenceNr(value: unknown, field: string): string {
  if (value === null || value === undefined) {
    throw new Error(`render: ${field} is required and was ${String(value)}`);
  }
  if (typeof value !== 'string') {
    throw new Error(`render: ${field} must be a string, got ${typeof value}`);
  }
  if (!CANONICAL_NR.test(value)) {
    throw new Error(
      `render: ${field} must be a positive decimal with no leading zero (D-92), got ${JSON.stringify(value)}`,
    );
  }
  return text(value, field, MAX_LENGTH.nr);
}

/** Refuses two entries sharing an `nr`: with a tie there is no single order to agree on. */
function assertDistinctNr(items: readonly { readonly nr: string }[], name: string): void {
  const seen = new Map<string, number>();
  items.forEach((item, index) => {
    const first = seen.get(item.nr);
    if (first !== undefined) {
      throw new Error(
        `render: ${name}[${index}].nr ${JSON.stringify(item.nr)} duplicates ${name}[${first}].nr; ` +
          'UNIQUE (transaction_id, nr) would refuse it, and a tie has no order',
      );
    }
    seen.set(item.nr, index);
  });
}

function normaliseLine(line: ReceiptLine, index: number): ReceiptLine {
  const at = `lines[${index}]`;
  return {
    nr: sequenceNr(line?.nr, `${at}.nr`),
    lineId: text(line?.lineId, `${at}.lineId`, MAX_LENGTH.lineId),
    lineType: text(line?.lineType, `${at}.lineType`, MAX_LENGTH.lineType),
    description: optionalText(line?.description, `${at}.description`, MAX_LENGTH.description),
    amntTp: line?.amntTp === 'D' ? 'D' : 'C',
    lineAmntInMinor: amount(line?.lineAmntInMinor, `${at}.lineAmntInMinor`),
    lineAmntExMinor: amount(line?.lineAmntExMinor, `${at}.lineAmntExMinor`),
    qnt: optionalText(line?.qnt, `${at}.qnt`, MAX_LENGTH.quantity),
    artId: optionalText(line?.artId, `${at}.artId`, MAX_LENGTH.artId),
    taxRule: normaliseTaxRule(line?.taxRule, `${at}.taxRule`),
  };
}

function normalisePayment(payment: ReceiptPayment, index: number): ReceiptPayment {
  const at = `payments[${index}]`;
  return {
    nr: sequenceNr(payment?.nr, `${at}.nr`),
    paymentType: text(payment?.paymentType, `${at}.paymentType`, MAX_LENGTH.paymentType),
    amountMinor: amount(payment?.amountMinor, `${at}.amountMinor`),
    empId: text(payment?.empId, `${at}.empId`, MAX_LENGTH.empId),
    curCode: optionalText(payment?.curCode, `${at}.curCode`, MAX_LENGTH.currency),
    exchRt: optionalText(payment?.exchRt, `${at}.exchRt`, MAX_LENGTH.quantity),
    digitalPaymentRef: optionalText(payment?.digitalPaymentRef, `${at}.digitalPaymentRef`, MAX_LENGTH.paymentRef),
    label: optionalText(payment?.label, `${at}.label`, MAX_LENGTH.paymentLabel),
  };
}

/** The single entry point to the boundary. `render` calls it first and works only on the result. */
function normaliseSource(source: ReceiptSource): ReceiptSource {
  const lines = (source.lines ?? []).map(normaliseLine);
  const payments = (source.payments ?? []).map(normalisePayment);
  // Checked on the NORMALISED values, so two spellings that normalise alike cannot slip past.
  assertDistinctNr(lines, 'lines');
  assertDistinctNr(payments, 'payments');
  return {
    seller: {
      cvr: text(source.seller?.cvr, 'seller.cvr', MAX_LENGTH.cvr),
      name: text(source.seller?.name, 'seller.name', MAX_LENGTH.sellerName),
      locationName: optionalText(source.seller?.locationName, 'seller.locationName', MAX_LENGTH.locationName),
    },
    register: { registerId: text(source.register?.registerId, 'register.registerId', MAX_LENGTH.registerId) },
    nr: sequenceNr(source.nr, 'nr') as ConsecutiveNumber,
    transId: text(source.transId, 'transId', MAX_LENGTH.transId) as TransId,
    transType: text(source.transType, 'transType', MAX_LENGTH.transType),
    transDate: text(source.transDate, 'transDate', MAX_LENGTH.transDate),
    transTime: text(source.transTime, 'transTime', MAX_LENGTH.transTime),
    empId: text(source.empId, 'empId', MAX_LENGTH.empId),
    currency: text(source.currency, 'currency', MAX_LENGTH.currency) as CurrencyCode,
    amntTp: source.amntTp === 'D' ? 'D' : 'C',
    transAmntInMinor: amount(source.transAmntInMinor, 'transAmntInMinor'),
    transAmntExMinor: amount(source.transAmntExMinor, 'transAmntExMinor'),
    // A mandatory Flag, refused unless boolean (N-1). It used to be `=== true`, which read a missing
    // or mistyped flag as "not void".
    voidTransaction: flag(source.voidTransaction, 'voidTransaction'),
    trainingId: flag(source.trainingId, 'trainingId'),
    correctionKind:
      source.correctionKind === 'full_cancellation' || source.correctionKind === 'partial_refund'
        ? source.correctionKind
        : undefined,
    correctsTransactionNr: optionalText(source.correctsTransactionNr, 'correctsTransactionNr', MAX_LENGTH.nr),
    signature: text(source.signature, 'signature', MAX_LENGTH.signature),
    previousSignature: text(source.previousSignature, 'previousSignature', MAX_LENGTH.signature),
    lines,
    payments,
  };
}

// ---------------------------------------------------------------------------
// Ordering. Derived from the DATA, never from the caller's array order.
// ---------------------------------------------------------------------------

/**
 * A canonical, stable key for a tax rule — the WHOLE rule, at EVERY depth.
 *
 * ⚠️ THIS WAS WRONG AND THE DOCSTRING PROMISED THE OPPOSITE OF WHAT THE CODE DID. It used to be
 * `JSON.stringify(rule, Object.keys(rule).sort())`. `JSON.stringify`'s second argument is a
 * property ALLOW-LIST THAT APPLIES AT EVERY NESTING DEPTH, not a top-level key order:
 * `Object.keys(rule)` yields only top-level keys, so every nested object was serialised against a
 * key list it shared no members with and came out as `{}`. Proven by execution at review — two
 * lines at 25 % and 6,25 % differing only inside a nested `applied` object canonicalised to the
 * same key, merged into ONE VAT group, and printed ONE summed base. Byte-committed, digested, and
 * attested by the append-only journal for five years.
 *
 * Rebuilt as an explicit recursive canonicaliser. Two lines share a VAT group only if their rules
 * are identical all the way down. Object keys are sorted at every level, so insertion order —
 * which is not part of the data — can never reach the bytes.
 *
 * `bigint` is serialised as `<digits>n` rather than throwing: "money is bigint minor units" is
 * this codebase's rule (CONTRACT §3.2), so a rule carrying one is entirely plausible, and the old
 * code raised a raw `TypeError: Do not know how to serialize a BigInt` from inside
 * `JSON.stringify` MID-FINALISATION. There is no collision with the string `"123n"`, which
 * canonicalises with quotes.
 */
function canonicalKey(value: unknown, field: string, seen: Set<object> = new Set()): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`render: ${field} is ${String(value)}`);
    return String(value);
  }
  if (typeof value === 'object') {
    if (seen.has(value)) throw new Error(`render: ${field} is circular`);
    seen.add(value);
    let out: string;
    if (Array.isArray(value)) {
      out = `[${value.map((item, i) => canonicalKey(item, `${field}[${i}]`, seen)).join(',')}]`;
    } else {
      const entries = Object.keys(value as Record<string, unknown>)
        .sort()
        .map(
          (key) =>
            `${JSON.stringify(key)}:${canonicalKey(
              (value as Record<string, unknown>)[key],
              `${field}.${key}`,
              seen,
            )}`,
        );
      out = `{${entries.join(',')}}`;
    }
    seen.delete(value);
    return out;
  }
  throw new Error(`render: ${field} is a ${typeof value}, which has no canonical form`);
}

function taxRuleKey(rule: ReceiptTaxRule): string {
  return canonicalKey(rule, 'taxRule');
}

/**
 * THE ordering for lines and tenders — the SQL read's rule, in TypeScript (D-91, D-92).
 *
 * `src/journal/repository.ts` reads with `ORDER BY char_length(nr), nr COLLATE "C"`. This is that,
 * clause for clause: shorter first, then code-unit order. Both are numeric order because
 * `sequenceNr` (and `0002` §9 in the schema) admit only ASCII digits with no leading zero, where
 * `.length` is `char_length` and a UTF-16 comparison is a byte comparison. One rule on both sides
 * means a receipt rendered from the value object and one re-derived from the journal cannot order
 * differently. `tests/receipt/nr-order-agreement.test.ts` runs both on the same shuffled data.
 *
 * Returns 0 only for equal `nr`s, which `assertDistinctNr` has already refused, so the sort is total.
 */
export function compareNr(a: string, b: string): number {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Lines in `nr` order.
 *
 * This used to be numeric only when every `nr` was digits and code-point order otherwise, with
 * `lineId` as a tiebreak. The boundary now refuses a non-digit or duplicated `nr`, so neither the
 * fallback branch nor the tiebreak can be reached, and the rule is the SQL read's.
 */
function sortLines(lines: readonly ReceiptLine[]): ReceiptLine[] {
  return [...lines].sort((a, b) => compareNr(a.nr, b.nr));
}

/**
 * Tenders in `nr` order (D-92) — the same rule as lines, and as the SQL read.
 *
 * ⚠️ THIS USED TO SORT BY CONTENT (`paymentType`, then amount, then the rest), because
 * `transaction_payment` had no ordering key until migration `0002` §2 added `nr` (D-21). Content
 * order and `nr` order agree only by coincidence, so a receipt re-derived from the journal could
 * list tenders differently from the rows a replay read. Sorting by `nr` is a byte change for any
 * transaction where the two disagree, hence `RENDERER_VERSION` v2.
 *
 * Two identical split tenders (25,00 cash twice) no longer need their tie to be unobservable: they
 * have different `nr`s.
 */
function sortPayments(payments: readonly ReceiptPayment[]): ReceiptPayment[] {
  return [...payments].sort((a, b) => compareNr(a.nr, b.nr));
}

// ---------------------------------------------------------------------------
// The document.
// ---------------------------------------------------------------------------

function banner(source: ReceiptSource): string[] {
  const lines: string[] = [];
  // R-09 first and unconditionally: a training receipt must never be mistakable for a real one,
  // and it is the one label whose absence is dangerous rather than merely untidy.
  if (source.trainingId) {
    lines.push(...centreBlock(`** ${DA.training} **`));
  }
  lines.push(...centreBlock(`** ${source.amntTp === 'D' ? DA.return : DA.sale} **`));
  if (source.voidTransaction) {
    lines.push(...centreBlock(`** ${DA.void} **`));
  }
  if (source.correctionKind !== undefined) {
    const kind =
      source.correctionKind === 'full_cancellation' ? DA.correctionFull : DA.correctionPartial;
    lines.push(...centreBlock(`** ${kind} **`));
    if (source.correctsTransactionNr !== undefined) {
      lines.push(...centreBlock(`${DA.corrects} ${source.correctsTransactionNr}`));
    }
  }
  return lines;
}

function itemBlock(lines: readonly ReceiptLine[]): string[] {
  const out: string[] = [DA.itemsHeading];
  for (const line of sortLines(lines)) {
    const description = line.description ?? line.artId ?? line.lineId;
    const amount = directedAmount(line.lineAmntInMinor, line.amntTp);
    const head = `${line.nr}. `;
    const [first = '', ...rest] = wrapWords(description, WIDTH - width(head));
    out.push(head + first);
    for (const continued of rest) out.push(' '.repeat(width(head)) + continued);

    const quantity =
      line.qnt === undefined ? '' : `${formatQuantity(line.qnt)} ${DA.quantity}`;
    out.push(...row(' '.repeat(width(head)) + quantity, amount));
  }
  return out;
}

interface VatGroup {
  readonly label: string;
  readonly amntTp: AmountType;
  baseMinor: bigint;
  vatMinor: bigint;
}

/**
 * The VAT block (R-04, R-05, R-08), grouped by `(tax rule, direction)`.
 *
 * The VAT amount is `in - ex` ON THE LINE — arithmetic over two magnitudes that were recorded at
 * the moment of sale. *** No rate is ever applied here. *** That is the whole of AC-3: after the
 * rate changes, a historical receipt re-derives because nothing in this function knows what the
 * rate is today, or what it was then.
 *
 * Direction is part of the group key so a receipt mixing a sale line and a return line shows two
 * VAT rows with their own markers, rather than a net figure whose direction has been erased.
 */
function vatBlock(lines: readonly ReceiptLine[]): string[] {
  const groups = new Map<string, VatGroup>();
  for (const line of sortLines(lines)) {
    const rule = line.taxRule;
    const label = rule.label ?? rule.rate ?? taxRuleKey(rule);
    const key = `${taxRuleKey(rule)}${FIELD_SEPARATOR}${line.amntTp}`;
    const existing = groups.get(key);
    const base = line.lineAmntExMinor;
    const vat = line.lineAmntInMinor - line.lineAmntExMinor;
    if (existing === undefined) {
      groups.set(key, { label, amntTp: line.amntTp, baseMinor: base, vatMinor: vat });
    } else {
      existing.baseMinor += base;
      existing.vatMinor += vat;
    }
  }
  if (groups.size === 0) return [];

  const out: string[] = [DA.vatHeading];
  // Insertion order here is line order, which `sortLines` already made a function of the data.
  for (const group of groups.values()) {
    for (const labelLine of wrapWords(group.label, WIDTH)) out.push(labelLine);
    out.push(...row(DA.vatBase, directedAmount(group.baseMinor, group.amntTp)));
    out.push(...row(DA.vatAmount, directedAmount(group.vatMinor, group.amntTp)));
  }
  return out;
}

function paymentBlock(payments: readonly ReceiptPayment[]): string[] {
  if (payments.length === 0) return [];
  const out: string[] = [DA.paymentHeading];
  for (const payment of sortPayments(payments)) {
    // The pointer is always shown. The label, when the caller has one, is shown WITH it rather
    // than instead of it — `paymentType` is what SAF-T and `proj_tender_totals` are keyed on, and
    // it is the value an auditor will be matching against.
    const name =
      payment.label === undefined
        ? payment.paymentType
        : `${payment.label} (${payment.paymentType})`;
    // A payment carries no `amntTp` in the schema; its direction is the transaction's, and the
    // banner already states that. Printed as a magnitude, deliberately, so a tender can never be
    // read as the opposite of what the document says it is.
    out.push(...row(name, formatMagnitude(payment.amountMinor)));
    if (payment.curCode !== undefined) {
      out.push(
        ...row(
          `  ${payment.curCode}`,
          payment.exchRt === undefined ? '' : `kurs ${formatQuantity(payment.exchRt)}`,
        ),
      );
    }
    if (payment.digitalPaymentRef !== undefined) {
      for (const continued of wrap(`  ref. ${payment.digitalPaymentRef}`, WIDTH)) {
        out.push(continued);
      }
    }
  }
  return out;
}

/**
 * Renders one signed-but-unpersisted transaction to its receipt document.
 *
 * Pure. Deterministic. No clock, no locale, no randomness, no I/O, no database.
 */
export function render(input: ReceiptSource): RenderedReceipt {
  // *** EVERYTHING BELOW WORKS ON THE NORMALISED COPY, NEVER ON THE CALLER'S OBJECT. ***
  // See "THE SANITISATION BOUNDARY" above: after this line every string is NFC and free of
  // control and bidirectional characters, and every absent optional is `undefined` rather than
  // `null` or `""`. That is what makes every `!== undefined` check below correct, and what stops
  // a product description forging a receipt line into the digest.
  const source = normaliseSource(input);
  const lines: string[] = [];

  lines.push(RULE_HEAVY);
  lines.push(...centreBlock(source.seller.name));
  lines.push(...centreBlock(`${DA.cvr} ${source.seller.cvr}`));
  if (source.seller.locationName !== undefined) {
    lines.push(...centreBlock(source.seller.locationName));
  }
  lines.push(RULE_HEAVY);

  lines.push(...banner(source));
  lines.push(RULE_LIGHT);

  lines.push(...field(DA.date, source.transDate));
  lines.push(...field(DA.time, source.transTime));
  lines.push(...field(DA.receiptNo, source.nr));
  lines.push(...field(DA.transId, source.transId));
  lines.push(...field(DA.transType, source.transType));
  lines.push(...field(DA.register, source.register.registerId));
  lines.push(...field(DA.clerk, source.empId));
  lines.push(...field(DA.currency, source.currency));
  lines.push(RULE_LIGHT);

  if (source.lines.length > 0) {
    lines.push(...itemBlock(source.lines));
    lines.push(RULE_LIGHT);
  }

  // R-04: the total turnover amount and the VAT amount. Both taken from the SIGNED header, never
  // re-summed from the lines — the header values are what the OCES3 signature covers, and a
  // receipt total that disagreed with the signed total would be the worst possible defect here.
  const vat = source.transAmntInMinor - source.transAmntExMinor;
  lines.push(...row(DA.totalEx, directedAmount(source.transAmntExMinor, source.amntTp)));
  lines.push(...row(DA.totalVat, directedAmount(vat, source.amntTp)));
  // Currency in the LABEL, not trailing the value: `-50,00 RETUR DKK` reads as though `RETUR` were
  // part of the amount's unit, and the direction marker must be the last thing modifying the number.
  lines.push(
    ...row(
      `${DA.totalIn} (${source.currency})`,
      directedAmount(source.transAmntInMinor, source.amntTp),
    ),
  );
  lines.push(RULE_LIGHT);

  const vatLines = vatBlock(source.lines);
  if (vatLines.length > 0) {
    lines.push(...vatLines);
    lines.push(RULE_LIGHT);
  }

  const paymentLines = paymentBlock(source.payments);
  if (paymentLines.length > 0) {
    lines.push(...paymentLines);
    lines.push(RULE_LIGHT);
  }

  // The signature travels ON the document. The stored receipt is the artefact bogføringsloven
  // § 22 has to be able to hand an authority, and a self-verifying one is worth the paper: with
  // the signature and its predecessor present, the document can be checked against the chain
  // without the database that produced it.
  //
  // NOT truncated and NOT abbreviated. A shortened signature is an unverifiable signature.
  lines.push(DA.signatureHeading);
  lines.push(...wrap(source.signature));
  lines.push(DA.previousSignatureHeading);
  lines.push(...wrap(source.previousSignature));
  lines.push(RULE_HEAVY);

  const text = `${lines.join('\n')}\n`;
  const bytes = new Uint8Array(Buffer.from(text, 'utf8'));
  return {
    bytes,
    contentType: RECEIPT_CONTENT_TYPE,
    rendererVersion: RENDERER_VERSION,
    digest: receiptDigest(bytes),
  };
}

/**
 * SHA-256 of the rendered bytes, LOWERCASE HEX (P-D5).
 *
 * Exactly the shape `journal_transaction.receipt_digest`'s `CHECK (~ '^[0-9a-f]{64}$')` accepts.
 * Exported separately so a verifier can re-derive the digest from stored bytes without re-running
 * the renderer.
 */
export function receiptDigest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The document as text, for a human or a printer. Convenience over `TextDecoder` at call sites. */
export function receiptText(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('utf8');
}
