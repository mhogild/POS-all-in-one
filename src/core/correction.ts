/**
 * Corrections — item 2b, sub-unit **U-4d**, and the last build unit of item 2b. `U4-BRIEF.md` §3
 * obligations **O-17** and **O-30**, the AC-13 rows of §4, and risks **R-9, R-10, R-11**.
 *
 * ===========================================================================
 *  AC-13, IN ONE SENTENCE
 * ===========================================================================
 *
 * **A correction is a FURTHER RECORDED TRANSACTION — signed, chained, consecutively numbered — and
 * the original stays in the journal and in the chain.** Nothing is updated, nothing is deleted,
 * nothing is hidden. That is why this module contains no writer of its own: it computes *what* a
 * correction reverses and hands the result to `recordTransaction` in `src/core/finalise.ts`, which is
 * the one implementation of the frozen order (§7.4, §7.8). A second finalisation path would be two
 * things to keep in step across a five-year statutory retention window.
 *
 * ---------------------------------------------------------------------------
 *  C-05 — THE REFERENCE IS A PRODUCT DECISION
 * ---------------------------------------------------------------------------
 *
 * `journal_transaction.corrects_transaction_id` and `journal_transaction.correction_kind` exist
 * because C-04's full-versus-partial distinction and J-24's positive/negative rule must both be
 * derivable from the record itself, and because adding the columns after the freeze would be a
 * migration.
 *
 * **In the words of SPEC §2: this is a product decision and it must be documented as one.** `refID`
 * is not a correction pointer at any published SAF-T version through v1.5.3. `docs/CONTRACT.md` §7.3
 * carries the full statement of what this reference may and may not be called; this module holds to
 * it and claims no authority for the two columns beyond our own choice to have them.
 *
 * ---------------------------------------------------------------------------
 *  THE POLICY, DECIDED IN §7 R-11 AND IMPLEMENTED HERE
 * ---------------------------------------------------------------------------
 *
 *  1. **A correction of a correction is refused.** A chain of reversals of reversals has no
 *     determinable net, and nothing in 2b would compute one.
 *  2. **A full cancellation is allowed only when the original carries no prior correction.** Once
 *     part of a sale has been refunded, "cancel the whole thing" no longer names an amount.
 *  3. **Partial refunds are CUMULATIVE and capped at the original, PER LINE.** Three refunds of
 *     10,00 against a line of 25,00 are lawful; the fourth is refused.
 *  4. **Refund tenders are FREE.** A card sale may be refunded in cash. What is not free is the
 *     total: Σ tenders must still equal the header exactly (§7 R-8).
 *  5. **Every line of a correction is `'D'`** and every line of a sale is `'C'` (§7 R-9). A mixed net
 *     is refused in 2b; exchanges are a later item.
 *  6. **`transType`** is `FULL_CANCELLATION` or `PARTIAL_REFUND` (§7.9, D-98 #1). Field 4 of the
 *     eleven, so **signed forever**. `saft_predefined_basic_id` stays NULL: `transType` POINTS at a
 *     `basics` row and item 16 emits those (O-20, F-9, D-74).
 *
 * ---------------------------------------------------------------------------
 *  WHY THE LINES ARE READ FROM THE JOURNAL AND NOT TAKEN FROM THE CALLER
 * ---------------------------------------------------------------------------
 *
 * **O-30: a correction line inherits the ORIGINAL line's `tax_rule` verbatim, never today's rate.**
 * A café that moves from 25 % to some other rate and then refunds last month's coffee must refund
 * last month's VAT — the rate that was charged is on the line it was charged on (AC-3). A caller
 * restating the rule is a caller that can restate it wrongly, on an append-only row, so the caller
 * does not get to state it: it names which original line it reverses and how much, and `lineType`,
 * `description`, `artId` and **`taxRule`** come off the original row.
 *
 * ⚠️ **The join key is the ORIGINAL LINE's `lineId`**, and that is a decision with a reason. It
 * cannot be the original's `nr`: payload v1 requires a transaction's line `nr` values to be
 * `'1'…'n'` with no hole (§7.7, `assertMintedOneToN`), so a refund of only line 3 has to carry
 * `nr = '1'`. It cannot be a new column either — `0002` is merged and the schema is frozen — nor a
 * new payload key, because payload version 1 is CLOSED (§7.7). `transaction_line.line_id` is the one
 * existing per-line identity, so a refund line carries the `lineId` of the line it reverses. It has
 * no UNIQUE, so a sale whose lines do not carry distinct `lineId`s cannot be refunded BY LINE and
 * says so by name — a full cancellation of it is still available, because that needs no join key.
 *
 * ---------------------------------------------------------------------------
 *  ESCALATION §1 — WHAT THIS FILE DOES NOT CONTAIN
 * ---------------------------------------------------------------------------
 *
 * No key material, no key lookup, no signing. The signer arrives as `deps.signerFor(tx)` and is used
 * only by `recordTransaction` (D-95, D-103). `src/format/canonical.ts` is untouched: a correction is
 * signed over the same eleven fields as a sale, with `transType` as the only difference the signature
 * sees — `amntTp` is deliberately NOT one of the eleven (§6.3), so the signature does not distinguish
 * a return from an equivalent sale, and `docs/CONTRACT.md` §6.3 already says so.
 *
 * **Every statement this module issues is a `SELECT`.** It appends nothing and updates nothing; the
 * appends all happen in `recordTransaction`, through `src/journal/repository.ts` (P-D9, D-20).
 */
import type {
  AmountType,
  CorrectionKind,
  CurrencyCode,
  EventId,
  MinorUnits,
  TransId,
} from '../contract/types';
import type { Db, DbDriver } from '../db/port';
import type { AuthorityGrant } from './authority';
import { readTransactionById, readTransactionLines } from '../journal/repository';
import {
  acceptRecordedLine,
  amount6Micros,
  assertUuid,
  claimCorrectionKindIssuer,
  QUANTITY_TEXT,
  recordTransaction,
  TRANS_TYPE,
  type AcceptedLine,
  type FinalisationResult,
  type FinaliseDeps,
  type FinalisePaymentInput,
  type ResolveBodyContext,
  type ResolvedBody,
  type TransactionKind,
} from './finalise';
import { assertMinorUnits, describeValue } from './money';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * A refusal from the correction path.
 *
 * A separate class from `FinaliseError` on purpose: these are refusals about **what a correction may
 * be**, and a till showing them needs to distinguish "this input is malformed" (fix the message)
 * from "this sale cannot be corrected that way" (tell the operator why). `code` is stable and `field`
 * names the offending input, so neither has to be recognised by parsing prose.
 */
export class CorrectionError extends Error {
  constructor(
    readonly code: string,
    readonly field: string,
    detail: string,
  ) {
    super(`correction: ${field}: ${detail} [${code}]`);
    this.name = 'CorrectionError';
  }
}

/**
 * **U-4d review F-2.** The one issuer of non-`SALE` kinds, claimed at module load so no other module
 * can claim it afterwards. `recordTransaction` refuses any kind it did not issue
 * (`transaction-kind-not-issued`), so every correction is forced through {@link recordCorrection} —
 * and therefore through §7 R-11 and the tenant check in {@link resolveCorrectionBody}.
 */
const issueKind = claimCorrectionKindIssuer();

/** SAF-T `eventType`, verbatim, and NOT a `13xxx` code (§4.1, O-20). */
const CORRECTION_RECORDED = 'correction.recorded';

/** Every line of a correction. §7 R-9, and `render` prints `-x,xx RETUR` off it. */
const CORRECTION_LINE: AmountType = 'D';

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

/**
 * One line of a **partial refund**: which original line it reverses, and by how much.
 *
 * ⚠️ There is no `taxRule`, no `lineType`, no `description` and no `artId` here, and their absence is
 * the point (O-30). They are read off the original line, so the rule on a refund line is the rule
 * **as applied** to the sale it reverses.
 */
export interface CorrectionLineInput {
  /** This CORRECTION's own line number: `'1'…'n'`, canonical, no hole (§7.7, D-92). */
  readonly nr: string;
  /** The **original line's** `lineId` — the join key. See the module note on why it is not `nr`. */
  readonly correctsLineId: string;
  /** The inclusive magnitude to reverse. UNSIGNED (§7.1); `amntTp = 'D'` carries the direction. */
  readonly lineAmntInMinor: MinorUnits;
  readonly lineAmntExMinor: MinorUnits;
  /** How many were returned — not necessarily how many were sold. `Amount6decimals` as TEXT (C7). */
  readonly qnt?: string | null;
}

export interface RecordCorrectionInput {
  /** Client-minted UUID, THE DEDUP KEY, and `journal_transaction.id` (§7.8). */
  readonly eventId: EventId;
  readonly transId: TransId;
  readonly companyId: string;
  /**
   * The register recording the correction.
   *
   * ⚠️ **Need NOT be the register that made the sale**, and that is decided rather than overlooked:
   * the consecutive series is per CVR spanning registers (§7.6), the chain is per register and this
   * correction chains on its OWN register, and a café refunding at a different till is ordinary. The
   * original must belong to the same **company**; that much is required, and refused by name.
   */
  readonly cashRegisterId: string;
  /**
   * `employee.id`. **Required since S-U2** and checked exactly as for a sale (`employee-required`,
   * `employee-not-found`, `employee-deactivated`, `emp-id-mismatch`). Caller-asserted, not
   * authenticated (step 3).
   */
  readonly employeeId: string;
  /** SAF-T `empID` — field 7 of the eleven. The employee recording the correction. */
  readonly empId: string;
  readonly occurredAt: Date;
  readonly currency: CurrencyCode;
  /** `journal_transaction.id` of the transaction being corrected. C-05 — a product decision. */
  readonly correctsTransactionId: string;
  readonly correctionKind: CorrectionKind;
  /**
   * SAF-T `trainingID`. **Must match the original's** — see
   * {@link resolveCorrectionBody}: a real refund of a training sale would take real money out
   * against takings that never went in.
   */
  readonly trainingId: boolean;
  readonly voidTransaction: boolean;
  readonly startedAt?: Date | null;
  /**
   * **PARTIAL REFUND ONLY, and required there.** A full cancellation reverses every line of the
   * original whole, so its lines are the original's and stating them could only agree or be wrong.
   */
  readonly lines?: readonly CorrectionLineInput[];
  /** **PARTIAL REFUND ONLY.** A full cancellation's header IS the original's, to the øre. */
  readonly transAmntInMinor?: MinorUnits;
  readonly transAmntExMinor?: MinorUnits;
  /** The refund tenders. FREE in kind (§7 R-11), exact in total (§7 R-8). */
  readonly payments: readonly FinalisePaymentInput[];
  /**
   * **Required (U-A4a, AUTH-DESIGN §4.3, D-473).** A manager's grant for `correction.<correctionKind>`,
   * bound to `{ correctsTransactionId }`, this `eventId`, company, register and `employeeId`.
   */
  readonly authority?: AuthorityGrant;
}

// ---------------------------------------------------------------------------
// Ingress — everything refusable without the database
// ---------------------------------------------------------------------------

/** What survived ingress: the kind, the target, and the requested per-line reversals. */
interface CorrectionPlan {
  readonly kind: CorrectionKind;
  readonly correctsTransactionId: string;
  /** Empty for a full cancellation. */
  readonly lines: readonly RequestedLine[];
}

interface RequestedLine {
  readonly nr: string;
  readonly correctsLineId: string;
  readonly lineAmntInMinor: MinorUnits;
  readonly lineAmntExMinor: MinorUnits;
  readonly qnt: string | null;
}

function acceptCorrection(input: RecordCorrectionInput): CorrectionPlan {
  if (typeof input !== 'object' || input === null) {
    throw new CorrectionError('not-an-object', 'input', `is ${describeValue(input)}.`);
  }
  const kind = input.correctionKind;
  if (kind !== 'full_cancellation' && kind !== 'partial_refund') {
    throw new CorrectionError(
      'correction-kind-unknown',
      'correctionKind',
      `is ${describeValue(kind)}; 0001 bounds correction_kind to 'full_cancellation' or ` +
        "'partial_refund', and C-04 needs the distinction to tell a cancelled sale from a part " +
        'refunded one.',
    );
  }

  const correctsTransactionId = assertUuid(input.correctsTransactionId, 'correctsTransactionId');
  const eventId = assertUuid(input.eventId, 'eventId');
  // ⚠️ *** §7.13's PROVISIONAL BLOCK, CONFIRMED BY U-4d. ***
  //
  // `journal_transaction.id` IS the event id (§7.8), so a correction naming its own event id would
  // reference itself: a row that is its own original. U-4c refused that at replay level and marked
  // the refusal PROVISIONAL in CONTRACT §7.13 because "a transaction cannot correct itself" is a
  // claim about what a correction IS — §7 R-11's question, and U-4d's to answer.
  //
  // **Answered: it is refused, and the rule belongs HERE as well as there.** A correction reverses a
  // transaction that already exists; its own row does not exist when this runs, so a self-reference
  // is not a thing a caller can mean. Refusing it at ingress also makes the refusal free — it costs
  // no connection and no consecutive number, where replay's equivalent unwinds a whole stream.
  // §7.13's block is now settled rather than provisional, and the replay-level assertion stays: a
  // stream from elsewhere never passed through this function.
  if (correctsTransactionId === eventId) {
    throw new CorrectionError(
      'correction-corrects-itself',
      'correctsTransactionId',
      'is this correction\'s own event id, and `journal_transaction.id` IS the event id (§7.8), so ' +
        'the row would reference itself. A correction reverses a transaction that already exists.',
    );
  }

  if (kind === 'full_cancellation') {
    if (input.lines !== undefined) {
      throw new CorrectionError(
        'full-cancellation-states-no-lines',
        'lines',
        'must be absent for a full cancellation: it reverses every line of the original whole, so ' +
          'its lines are the original\'s and a stated line could only agree or be wrong.',
      );
    }
    if (input.transAmntInMinor !== undefined || input.transAmntExMinor !== undefined) {
      throw new CorrectionError(
        'full-cancellation-states-no-header',
        'transAmntInMinor',
        'must be absent for a full cancellation: the header IS the original\'s, to the øre.',
      );
    }
    return { kind, correctsTransactionId, lines: [] };
  }

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new CorrectionError(
      'partial-refund-needs-lines',
      'lines',
      'is empty. A partial refund names which lines it reverses and by how much; a refund of ' +
        'nothing in particular is a full cancellation, which is its own kind (C-04).',
    );
  }

  const lines: RequestedLine[] = [];
  const seenNr = new Set<string>();
  const seenLineId = new Set<string>();
  for (const [index, line] of input.lines.entries()) {
    const at = `lines[${String(index)}]`;
    if (typeof line !== 'object' || line === null) {
      throw new CorrectionError('not-an-object', at, `is ${describeValue(line)}.`);
    }
    const nr = canonicalNr(line.nr, `${at}.nr`);
    if (seenNr.has(nr)) {
      throw new CorrectionError(
        'duplicate-nr',
        `${at}.nr`,
        `is ${JSON.stringify(nr)}, already used by an earlier line; UNIQUE (transaction_id, nr) ` +
          'would refuse it and a tie has no order.',
      );
    }
    seenNr.add(nr);

    const correctsLineId = boundedText(line.correctsLineId, `${at}.correctsLineId`, 36);
    if (seenLineId.has(correctsLineId)) {
      // Two refund lines against ONE original line in ONE correction would each need their own
      // slice of that line's remaining cap, and nothing says how to divide it. Refused rather than
      // guessed; two separate corrections express the same thing unambiguously.
      throw new CorrectionError(
        'duplicate-corrects-line-id',
        `${at}.correctsLineId`,
        `is ${JSON.stringify(correctsLineId)}, already reversed by an earlier line of this same ` +
          'correction. One correction reverses each original line at most once.',
      );
    }
    seenLineId.add(correctsLineId);

    lines.push({
      nr,
      correctsLineId,
      lineAmntInMinor: assertMinorUnits(line.lineAmntInMinor, `${at}.lineAmntInMinor`),
      lineAmntExMinor: assertMinorUnits(line.lineAmntExMinor, `${at}.lineAmntExMinor`),
      qnt: line.qnt ?? null,
    });
  }

  // `'1'…'n'` with no hole, matching the sequence rule payload v1 enforces on every transaction
  // (§7.7). Named here so a refusal says `lines`, rather than surfacing later out of the payload
  // validator — which stays the backstop.
  for (let expected = 1; expected <= lines.length; expected += 1) {
    if (!seenNr.has(String(expected))) {
      throw new CorrectionError(
        'nr-sequence-hole',
        'lines',
        `has ${String(lines.length)} lines but no nr '${String(expected)}'; they are minted ` +
          "'1'…'n' with no hole (§7.7).",
      );
    }
  }

  const total = lines.reduce((sum, line) => sum + line.lineAmntInMinor, 0n);
  if (total === 0n) {
    throw new CorrectionError(
      'correction-reverses-nothing',
      'lines',
      'reverse 0 minor units in total. A correction is a further recorded transaction against the ' +
        'series and the chain; one that reverses nothing is a consecutive number and a signature ' +
        'spent on no statement about the world.',
    );
  }

  return { kind, correctsTransactionId, lines };
}

const CANONICAL_NR = /^[1-9][0-9]*$/;

function canonicalNr(value: unknown, field: string): string {
  if (typeof value !== 'string' || !CANONICAL_NR.test(value)) {
    throw new CorrectionError(
      'non-canonical-nr',
      field,
      `is ${describeValue(value)}; 0002 §9 requires a positive decimal with no leading zero ` +
        "(D-92) — '01', '0' and '1a' are all refused.",
    );
  }
  return value;
}

function boundedText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') {
    throw new CorrectionError('not-a-string', field, `is ${describeValue(value)}, not a string.`);
  }
  // NFC before comparison: `line_id` is compared against a stored value that was normalised at the
  // original's ingress (§7.10, D-85), so a decomposed spelling of the same identifier must match.
  const text = value.normalize('NFC');
  const length = [...text].length;
  if (length < 1 || length > max) {
    throw new CorrectionError(
      'length',
      field,
      `is ${String(length)} characters; the column allows 1..${String(max)}.`,
    );
  }
  return text;
}

// ---------------------------------------------------------------------------
// §7 R-11, inside the transaction and under the counter lock
// ---------------------------------------------------------------------------

/** One prior correction's per-line consumption of the original's amounts. */
interface PriorRow {
  readonly correction_id: string;
  readonly correction_kind: CorrectionKind;
  readonly line_id: string;
  readonly line_amnt_in_minor: bigint;
  readonly line_amnt_ex_minor: bigint;
  /** `numeric(24,6)` as TEXT, or NULL when the prior refund stated no quantity. */
  readonly qnt: string | null;
}

/**
 * Every correction already recorded against this original, with its lines.
 *
 * A `SELECT`. Nothing in this module writes.
 *
 * ⚠️ **A prior correction marked `void_transaction` still consumes cap, and that is the deliberately
 * conservative reading.** §7 R-11 routes the operational meaning of a void to **item 7** and 2b does
 * not answer it, so this refuses to treat a voided refund as never having happened: counting it can
 * only under-refund (recoverable, by a further correction), while not counting it could over-refund
 * an original permanently. Recorded as open rather than decided here.
 */
async function readPriorCorrections(tx: Db, originalId: string): Promise<PriorRow[]> {
  return tx.query<PriorRow>(
    `SELECT c.id AS correction_id, c.correction_kind, l.line_id,
            l.line_amnt_in_minor, l.line_amnt_ex_minor, l.qnt
       FROM journal_transaction c
       JOIN transaction_line l ON l.transaction_id = c.id
      WHERE c.corrects_transaction_id = $1
      ORDER BY char_length(c.nr), c.nr COLLATE "C", char_length(l.nr), l.nr COLLATE "C"`,
    [originalId],
  );
}

/**
 * **§7 R-11, in full.** Runs inside the finalisation transaction, **after `allocate`**.
 *
 * ⚠️ **After `allocate` is load-bearing.** `allocate` takes the per-CVR counter row lock, and under
 * READ COMMITTED that lock is the only thing serialising two finalisations under one CVR. The
 * cumulative cap read before it would let two concurrent partial refunds of one sale each observe an
 * empty correction history and both pass, over-refunding the original permanently on append-only
 * rows. Read after it, the second waits for the first to commit and then re-reads it — exactly the
 * argument D-98 #2 made for the chain segment's placement. A refusal from here rolls the whole
 * transaction back with the counter row inside it, so the number is returned and the series stays
 * gap-free (P-D6).
 */
async function resolveCorrectionBody(
  tx: Db,
  plan: CorrectionPlan,
  ctx: ResolveBodyContext,
): Promise<ResolvedBody> {
  const original = await readTransactionById(tx, plan.correctsTransactionId);
  if (original === undefined) {
    throw new CorrectionError(
      'corrects-transaction-not-found',
      'correctsTransactionId',
      `${plan.correctsTransactionId} is not in the journal. corrects_transaction_id is a foreign ` +
        'key, so without this the refusal would arrive as a raw constraint violation from inside ' +
        'the driver, naming no field.',
    );
  }
  // ⚠️ TENANT ISOLATION, and D-99's finding 1 is why it is stated rather than assumed.
  // `readTransactionById` carries no company predicate — `journal_transaction.id` is a global
  // primary key — so a till naming an id that belongs to another café would otherwise have its
  // correction chained onto that café's sale, and the refusal would come (if at all) from a
  // constraint. The original must be the SAME COMPANY. The register may differ (see the input note).
  if (original.company_id !== ctx.companyId) {
    throw new CorrectionError(
      'corrects-transaction-of-another-company',
      'correctsTransactionId',
      `${plan.correctsTransactionId} belongs to a different company. Nothing about the existing ` +
        'record is returned.',
    );
  }
  // §7 R-11 (1). Both spellings: the reference column, and the direction. A `'D'` transaction with
  // no reference cannot be produced by this module, but the journal is append-only and five years
  // long, so the guard names the state rather than trusting how it was written.
  if (original.corrects_transaction_id !== null || original.amnt_tp !== 'C') {
    throw new CorrectionError(
      'correction-corrects-a-correction',
      'correctsTransactionId',
      `${plan.correctsTransactionId} is itself a correction (kind ` +
        `${JSON.stringify(original.correction_kind)}, amntTp ${JSON.stringify(original.amnt_tp)}). ` +
        'A reversal of a reversal has no net this product computes, so it is refused rather than ' +
        'recorded ambiguously (§7 R-11).',
    );
  }
  if (original.void_transaction) {
    // A voided transaction is excluded from all three projections (§7.12), so its takings were never
    // counted. Reversing it would subtract money that was never added and leave the day's totals
    // negative against reality. Whether a void should behave that way at all is **item 7's** question
    // (§7 R-11), which is why this refuses instead of quietly netting.
    throw new CorrectionError(
      'corrects-a-void-transaction',
      'correctsTransactionId',
      `${plan.correctsTransactionId} carries voidTransaction = true and is therefore excluded from ` +
        'every projection (§7.12), so reversing it would subtract takings that were never added. ' +
        'What a void means operationally is item 7\'s question, so this refuses rather than nets.',
    );
  }
  if (original.training_id !== ctx.trainingId) {
    // The sharper direction: a REAL refund of a TRAINING sale hands real money to a customer
    // against takings that were never recorded (J-17 keeps training rings out of the projections).
    // The mirror — a training refund of a real sale — leaves the real sale's takings standing while
    // the operator believes they were reversed. Both are wrong and neither is detectable downstream.
    throw new CorrectionError(
      'correction-training-flag-differs',
      'trainingId',
      `is ${String(ctx.trainingId)} but the transaction being corrected has trainingId ` +
        `${String(original.training_id)}. A training registration is not a sale (J-17) and is ` +
        'excluded from every projection, so a correction must be on the same side of that line as ' +
        'the thing it corrects.',
    );
  }
  if (original.currency !== ctx.currency) {
    throw new CorrectionError(
      'correction-currency-differs',
      'currency',
      `is ${JSON.stringify(ctx.currency)} but the transaction being corrected is in ` +
        `${JSON.stringify(original.currency)}. All three projections key on currency (§7.12), so ` +
        'a cross-currency correction would subtract from a total it never contributed to, and 2b ' +
        'has no rate at which to convert one.',
    );
  }

  const priors = await readPriorCorrections(tx, plan.correctsTransactionId);
  const priorIds = new Set(priors.map((row) => row.correction_id));
  for (const row of priors) {
    if (row.correction_kind === 'full_cancellation') {
      throw new CorrectionError(
        'original-already-fully-cancelled',
        'correctsTransactionId',
        `${plan.correctsTransactionId} was already fully cancelled by ${row.correction_id}. There ` +
          'is nothing left of it to reverse; both transactions stay in the journal and in the chain.',
      );
    }
  }
  // §7 R-11 (2). Once part of a sale has been refunded, "cancel the whole thing" no longer names an
  // amount: cancelling the original in full would double-count the part already given back, and
  // cancelling only the remainder is a partial refund wearing the wrong label (C-04's distinction).
  if (plan.kind === 'full_cancellation' && priorIds.size > 0) {
    throw new CorrectionError(
      'full-cancellation-after-prior-correction',
      'correctionKind',
      `cannot be full_cancellation: ${plan.correctsTransactionId} already carries ` +
        `${String(priorIds.size)} correction(s). Reversing it whole would give back the part that ` +
        'has already been refunded a second time. Refund the remainder as a partial refund instead.',
    );
  }

  const originalLines = await readTransactionLines(tx, plan.correctsTransactionId);
  if (originalLines.length === 0) {
    throw new CorrectionError(
      'corrects-transaction-has-no-lines',
      'correctsTransactionId',
      `${plan.correctsTransactionId} has no transaction_line rows, so there is nothing to reverse. ` +
        'Finalisation refuses a sale with no lines (R-03), so this guards a row from elsewhere.',
    );
  }

  const correctsTransactionNr = original.nr;

  if (plan.kind === 'full_cancellation') {
    // Every line, whole, with the rule AS APPLIED (O-30) and the original's own `nr` values — which
    // are `'1'…'n'` with no hole, so the correction's are too.
    const lines = originalLines.map((row) =>
      inheritLine(row, {
        nr: row.nr,
        lineAmntInMinor: row.line_amnt_in_minor as MinorUnits,
        lineAmntExMinor: row.line_amnt_ex_minor as MinorUnits,
        qnt: row.qnt,
      }),
    );
    return {
      lines,
      // The header IS the original's, to the øre. `recordTransaction` then holds Σ lines to it
      // exactly and Σ refund tenders to its inclusive half — so a full cancellation that does not
      // refund the whole amount is refused by the same rule that governs a sale.
      transAmntInMinor: original.trans_amnt_in_minor as MinorUnits,
      transAmntExMinor: original.trans_amnt_ex_minor as MinorUnits,
      correctsTransactionNr,
    };
  }

  // -- Partial refund: resolve each requested line against the original, and cap it. -------------
  const byLineId = new Map<string, (typeof originalLines)[number]>();
  const ambiguous = new Set<string>();
  for (const row of originalLines) {
    if (byLineId.has(row.line_id)) ambiguous.add(row.line_id);
    byLineId.set(row.line_id, row);
  }

  const refundedIn = new Map<string, bigint>();
  const refundedEx = new Map<string, bigint>();
  const refundedQnt = new Map<string, bigint>();
  for (const row of priors) {
    refundedIn.set(row.line_id, (refundedIn.get(row.line_id) ?? 0n) + row.line_amnt_in_minor);
    refundedEx.set(row.line_id, (refundedEx.get(row.line_id) ?? 0n) + row.line_amnt_ex_minor);
    // A prior refund that stated no quantity consumed none — the money cap still governs it.
    if (row.qnt !== null) {
      refundedQnt.set(row.line_id, (refundedQnt.get(row.line_id) ?? 0n) + quantityMicros(row.qnt));
    }
  }

  const lines = plan.lines.map((requested) => {
    const at = `lines[nr=${requested.nr}]`;
    if (ambiguous.has(requested.correctsLineId)) {
      throw new CorrectionError(
        'original-line-ids-not-distinct',
        `${at}.correctsLineId`,
        `${JSON.stringify(requested.correctsLineId)} names more than one line of ` +
          `${plan.correctsTransactionId}. transaction_line.line_id has no UNIQUE, so which line is ` +
          'meant is not a question this module may answer — and a cumulative cap has to be per ' +
          'line. A full cancellation of this transaction needs no join key and is still available.',
      );
    }
    const originalLine = byLineId.get(requested.correctsLineId);
    if (originalLine === undefined) {
      throw new CorrectionError(
        'corrects-line-not-found',
        `${at}.correctsLineId`,
        `${JSON.stringify(requested.correctsLineId)} is not a lineId of ` +
          `${plan.correctsTransactionId}. A refund line names the original line it reverses, by ` +
          `that line's lineId; the transaction has ` +
          `${JSON.stringify([...byLineId.keys()].sort())}.`,
      );
    }
    // §7 R-11 (3). CUMULATIVE, per line, per side. `alreadyIn + requested > original` and not
    // `requested > original`: three refunds of 10,00 against a line of 25,00 are lawful and the
    // fourth is not, and only the running total can tell them apart.
    assertWithinCap(
      refundedIn.get(requested.correctsLineId) ?? 0n,
      requested.lineAmntInMinor,
      originalLine.line_amnt_in_minor,
      `${at}.lineAmntInMinor`,
      'inclusive',
      requested.correctsLineId,
    );
    assertWithinCap(
      refundedEx.get(requested.correctsLineId) ?? 0n,
      requested.lineAmntExMinor,
      originalLine.line_amnt_ex_minor,
      `${at}.lineAmntExMinor`,
      'exclusive',
      requested.correctsLineId,
    );
    // After `inheritLine`, so the requested `qnt` has passed I-2's Amount6decimals shape check
    // before it is parsed.
    const line = inheritLine(originalLine, requested);
    assertQuantityWithinCap(
      refundedQnt.get(requested.correctsLineId) ?? 0n,
      line.qnt,
      originalLine.qnt,
      `${at}.qnt`,
      requested.correctsLineId,
    );
    return line;
  });

  return {
    lines,
    // The caller's, validated at ingress and reconciled against Σ lines by `recordTransaction`.
    transAmntInMinor: required(ctx.transAmntInMinor, 'transAmntInMinor'),
    transAmntExMinor: required(ctx.transAmntExMinor, 'transAmntExMinor'),
    correctsTransactionNr,
  };
}

function assertWithinCap(
  already: bigint,
  requested: MinorUnits,
  cap: bigint,
  field: string,
  side: 'inclusive' | 'exclusive',
  lineId: string,
): void {
  if (already + requested <= cap) return;
  throw new CorrectionError(
    'cumulative-refund-exceeds-original',
    field,
    `would reverse ${String(requested)} minor units ${side} of line ` +
      `${JSON.stringify(lineId)}, on top of ${String(already)} already reversed by earlier ` +
      `corrections — ${String(already + requested)} against an original of ${String(cap)}. ` +
      'A refund never exceeds what remains of the line it reverses (O-30, §7 R-11).',
  );
}

/**
 * **U-4d review F-5.** `qnt` is capped the way the amounts are: CUMULATIVELY, per original line.
 *
 * Without it a refund of 1,00 kr. could state "10 returned" against a sale of one coffee, and the
 * journal — and later the SAF-T export — would carry a return of ten items that were never sold.
 * The money cap cannot catch it, because a quantity is not an amount.
 *
 * An original line that stated no quantity gives nothing to cap against, so a refund of it may not
 * state one either: it would be the only record of a quantity the sale never claimed.
 */
function assertQuantityWithinCap(
  already: bigint,
  requested: string | undefined,
  original: string | null,
  field: string,
  lineId: string,
): void {
  if (requested === undefined) return;
  if (original === null) {
    throw new CorrectionError(
      'cumulative-qnt-exceeds-original',
      field,
      `is ${JSON.stringify(requested)}, but line ${JSON.stringify(lineId)} of the original states no ` +
        'quantity, so there is nothing to cap a returned quantity against. Omit qnt on this line.',
    );
  }
  const wanted = quantityMicros(requested);
  const cap = quantityMicros(original);
  if (already + wanted <= cap) return;
  throw new CorrectionError(
    'cumulative-qnt-exceeds-original',
    field,
    `would return ${requested} of line ${JSON.stringify(lineId)}, on top of ` +
      `${formatMicros(already)} already returned by earlier corrections — ` +
      `${formatMicros(already + wanted)} against ${formatMicros(cap)} sold. A refund never returns ` +
      'more than was sold on the line it reverses (§7 R-11).',
  );
}

/**
 * `Amount6decimals` TEXT (I-2's shape, or `numeric(24,6)` read back) → an exact integer count of
 * millionths. Never a float (C7).
 */
function quantityMicros(text: string): bigint {
  // I-2's own shape (U-4d round-2 F-7: this used to carry its own copy, with an unescaped `.`).
  if (!QUANTITY_TEXT.test(text)) {
    throw new CorrectionError(
      'quantity-shape',
      'qnt',
      `is ${JSON.stringify(text)}; expected Amount6decimals.`,
    );
  }
  return amount6Micros(text);
}

function formatMicros(micros: bigint): string {
  const whole = micros / 1_000_000n;
  const fraction = (micros % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction === '' ? String(whole) : `${String(whole)}.${fraction}`;
}

/**
 * A correction line: the original's identity and **its `tax_rule`, verbatim** (O-30), with the
 * amounts being reversed and `amntTp = 'D'`.
 *
 * ⚠️ `taxRule` is passed through `acceptRecordedLine` and therefore re-validated by
 * `src/core/tax.ts` and re-checked against the amounts by §7.11's cross-check. That is not
 * ceremony: the rule came out of a `jsonb` column, and the line it is being applied to is a
 * DIFFERENT (smaller, or equal) pair of amounts than the one it was written for, so "25 % of this
 * refund" has to hold for the refund and not merely for the sale.
 */
function inheritLine(
  original: {
    readonly line_id: string;
    readonly line_type: string;
    readonly description: string | null;
    readonly art_id: string | null;
    readonly tax_rule: unknown;
  },
  requested: {
    readonly nr: string;
    readonly lineAmntInMinor: MinorUnits;
    readonly lineAmntExMinor: MinorUnits;
    readonly qnt: string | null;
  },
): AcceptedLine {
  return acceptRecordedLine(
    {
      nr: requested.nr,
      // ⚠️ THE JOIN KEY, carried onto the correction line. It is what a later refund of the same
      // line reads to compute the remaining cap, so it is the original's `lineId` and not a new one.
      lineId: original.line_id,
      lineType: original.line_type,
      description: original.description,
      amntTp: CORRECTION_LINE,
      lineAmntInMinor: requested.lineAmntInMinor,
      lineAmntExMinor: requested.lineAmntExMinor,
      qnt: requested.qnt,
      artId: original.art_id,
      taxRule: original.tax_rule,
    },
    `correction.lines[${requested.nr}]`,
    CORRECTION_LINE,
  );
}

function required<T>(value: T | undefined, field: string): T {
  if (value === undefined) {
    throw new CorrectionError(
      'missing',
      field,
      'is required for a partial refund: it is the SIGNED header, and Σ of the refund lines is ' +
        'held to it exactly (§7.8).',
    );
  }
  return value;
}

// ---------------------------------------------------------------------------
// The entry point
// ---------------------------------------------------------------------------

/**
 * Records a correction: **one further signed, chained, consecutively numbered transaction**, with the
 * original left exactly as it was — in the journal, in the chain, and in the series (AC-13, C-01…C-03).
 *
 * Idempotent on `eventId`, like any finalisation (O-27): a till that retries after a lost response
 * gets the existing correction back and burns no consecutive number. Everything else — the frozen
 * order, the key binding, the receipt, the projection call — is `recordTransaction`'s, unchanged.
 *
 * The receipt distinguishes the two kinds without a reader having to know the schema: `render` prints
 * `** FULD ANNULLERING **` or `** DELVIS RETURNERING **`, the `** RETUR **` direction banner off
 * `amntTp = 'D'`, `Retter bon-nr. <n>` from `correctsTransactionNr`, and each line with a leading `-`
 * and the word `RETUR` (J-24, `src/receipt/render.ts`).
 */
export async function recordCorrection(
  /**
   * A ROOT driver, never a transaction handle (F-6): a correction must own its transaction so that
   * a replay after a lost race rolls its consecutive number back. See `recordTransaction`.
   */
  db: DbDriver,
  deps: FinaliseDeps,
  input: RecordCorrectionInput,
): Promise<FinalisationResult> {
  const plan = acceptCorrection(input);
  // U-A4a: repeated here only for a clearer error; `recordTransaction` refuses the same before a connection.
  if (input.authority === undefined) {
    throw new CorrectionError(
      'authority-required',
      'authority',
      "a correction needs a manager's AuthorityGrant (AUTH-DESIGN §4.3). Exposing a " +
        'correction through any route needs its own S-1 approval (U-A7d).',
    );
  }
  const kind: TransactionKind = issueKind({
    transType:
      plan.kind === 'full_cancellation' ? TRANS_TYPE.fullCancellation : TRANS_TYPE.partialRefund,
    eventType: CORRECTION_RECORDED,
    amntTp: CORRECTION_LINE,
    lineAmntTp: CORRECTION_LINE,
    headerFromCaller: plan.kind === 'partial_refund',
    linesFromCaller: false,
    correction: {
      correctsTransactionId: plan.correctsTransactionId,
      correctionKind: plan.kind,
    },
    resolveBody: (tx, ctx) => resolveCorrectionBody(tx, plan, ctx),
  });

  return recordTransaction(
    db,
    deps,
    {
      eventId: input.eventId,
      transId: input.transId,
      companyId: input.companyId,
      cashRegisterId: input.cashRegisterId,
      employeeId: input.employeeId,
      empId: input.empId,
      occurredAt: input.occurredAt,
      currency: input.currency,
      trainingId: input.trainingId,
      voidTransaction: input.voidTransaction,
      startedAt: input.startedAt,
      payments: input.payments,
      authority: input.authority,
      // Absent keys, not `undefined` values: `accept` refuses a stated header on a full
      // cancellation, and `exactOptionalPropertyTypes` would make an explicit `undefined` a
      // different thing from an absent key.
      ...(plan.kind === 'partial_refund'
        ? {
            transAmntInMinor: input.transAmntInMinor,
            transAmntExMinor: input.transAmntExMinor,
          }
        : {}),
    },
    kind,
  );
}
