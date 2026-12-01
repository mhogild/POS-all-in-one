/**
 * Finalisation — item 2b, sub-unit **U-4b**. `U4-BRIEF.md` §2 (the frozen order), §6, and
 * obligations **O-1…O-4, O-6, O-8, O-9, O-11…O-16, O-20, O-22…O-27, O-32**.
 *
 * ===========================================================================
 *  THE ORDER IS FROZEN, AND EVERY STEP OF IT IS LOAD-BEARING
 * ===========================================================================
 *
 * `docs/CONTRACT.md` §7.4, D-14, D-85:
 *
 *   I-1 NFC-normalise caller text
 *   I-2 validate and compute          ← every refusal happens here, before any number is drawn
 *   I-3 open ONE transaction          ← everything below runs inside it
 *   I-4 idempotency pre-check         ← a client retry must not burn a number (O-27)
 *   I-5 resolve company / register / chain segment
 *    1  allocate `nr`                 ← EXACTLY ONCE (O-4); takes the per-CVR counter row lock
 *    2  format the canonical message
 *    3  sign, and bind the key
 *    4  render the receipt
 *   5a  append the `sale.finalised` event
 *   5b  append the journal row — **carrying the digest and the renderer version** (D-14, D-76)
 *   5c  append the lines and the tenders
 *    6  append `rendered_receipt`     ← after 5b, because of the foreign key
 *    7  project                       ← U-4c; recomputed from the journal rows, so it runs last
 *
 * ⚠️ **The digest is an APPEND-TIME INPUT.** Writing it afterwards would be an `UPDATE` of a journal
 * row, which AC-1 forbids and U-1's runtime guard refuses. That is why `render` sits between `sign`
 * and `append` rather than after them.
 *
 * ---------------------------------------------------------------------------
 *  THE TWO PLACEMENTS THIS FILE DECIDES, INSIDE THE FROZEN ORDER
 * ---------------------------------------------------------------------------
 *
 * Neither reorders a numbered step; both fill a gap the brief leaves open, and both are recorded
 * here rather than left to be discovered.
 *
 *  1. **The chain segment and its tip are read AFTER `allocate`, not in I-5.** `allocate` is what
 *     takes `SELECT … FOR UPDATE` on the per-CVR counter row, and under READ COMMITTED that lock is
 *     the only thing serialising two concurrent finalisations. Reading either before it is a race,
 *     and both halves bite:
 *       * **the tip** — two finalisations on one register observe the SAME predecessor, then
 *         serialise at `allocate`, and the second inserts a row whose `previous_signature` is
 *         stale. Caught by `UNIQUE (chain_segment_id, previous_signature)`, but as a failed sale at
 *         the till rather than as a correct one.
 *       * **the segment** — on a register's very first day, several concurrent sales all see "no
 *         segments" and each opens its own. `journal_transaction_chain_fork_idx` then refuses all
 *         but one of them, so a café's opening minutes fail. Under the lock, the second
 *         finalisation sees the first's committed segment (READ COMMITTED re-reads per statement).
 *     `allocate` is still step 1 and `canonicalMessage` is still step 2. What stays in I-5, before
 *     the lock, is everything that can REFUSE — the register lookup and the signed-field checks on
 *     `registerId` and `companyIdent` — so O-26's "refused before allocation" still holds. The
 *     chain-segment refusals of O-1/O-25 fire after it, and cost nothing: the whole transaction
 *     rolls back, counter row included.
 *  2. **A register's FIRST chain segment is opened after step 3, not in I-5.** Opening it needs a
 *     `signing_key_id`, and the id U-4b records is the one `currentKeyId` resolves at step 3. Doing
 *     it in I-5 would mean resolving the key twice, widening exactly the window O-22 exists to
 *     close. The row lands before 5b, which is all the foreign key requires, and `previousSignature`
 *     for a brand-new segment is `CHAIN_HEAD_SEED` by definition rather than by a read (O-1).
 *
 * ---------------------------------------------------------------------------
 *  ESCALATION §1 — WHAT THIS FILE DOES NOT CONTAIN
 * ---------------------------------------------------------------------------
 *
 * *** `src/core` loads, stores and selects NO key material. *** The signer arrives as
 * `deps.signerFor(tx)` — a FACTORY over the finalisation transaction, never a signer built once
 * over the driver handle. Spike **S-3** (D-95) measured why: on PGlite a handle-bound signer HANGS,
 * and on real Postgres it **signs silently with the previously committed key version**, which is the
 * worse of the two because nothing fails. There is no key-loading path here, and adding one is
 * D-56's production-key-storage question, which stops for the human.
 *
 * `src/format/canonical.ts` is untouched and still signs VERBATIM. NFC runs at I-1, *before* the
 * canonical form, never inside it (D-52/D-85).
 */
import { randomUUID } from 'node:crypto';

import {
  asConsecutiveNumber,
  CHAIN_HEAD_SEED,
  type AmountType,
  type ConsecutiveNumber,
  type CorrectionKind,
  type CurrencyCode,
  type EventId,
  type EventType,
  type MinorUnits,
  type PaymentType,
  type TransId,
} from '../contract/types';
import type { Db, DbDriver } from '../db/port';
import { snapshotOf, type AuthorityGrant, type AuthorityGrantSnapshot } from './authority';
import { canonicalMessage } from '../format/canonical';
import { appendOnly } from '../journal/append-only';
import {
  append,
  appendTransaction,
  appendTransactionLine,
  appendTransactionPayment,
  readTransactionByEventId,
  type JournalTransactionRow,
} from '../journal/repository';
import type { CounterNumberAllocator } from '../numbering/counter-allocator';
import { RENDERER_VERSION, render, type RenderedReceipt } from '../receipt/render';
import { appendRenderedReceipt, readRenderedReceipt } from '../receipt/store';
import { chainTipSignature } from '../signing/chain';
import { verifyAgainstCertificate } from '../signing/dev-key-driver';
import type { SigningPort } from '../signing/port';
import {
  AMOUNT6_MAX_INTEGER_DIGITS,
  assertTransactionPayload,
  assertTransactionPayloadCore,
  TRANSACTION_PAYLOAD_SCHEMA_VERSION,
  type FinalisedLineV2,
  type FinalisedPaymentV1,
  type TransactionPayload,
  type TransactionPayloadCore,
} from './events';
import {
  assertMinorUnits,
  assertTendersBalanceHeader,
  describeValue,
  minorUnitsToText,
  sumMinorUnits,
  vatOfAmountPair,
} from './money';
import { projectionSubjectFromPayload, projectTransaction } from './projections';
import { receiptSourceFromPayload } from './receipt-source';
import { assertTaxRuleV1, type TaxRuleV1 } from './tax';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * A refusal from the finalisation path. `code` is stable and `field` names the offending input, so
 * a till can tell "fix this line" from "this register is misconfigured" without parsing prose.
 */
export class FinaliseError extends Error {
  constructor(
    readonly code: string,
    readonly field: string,
    detail: string,
  ) {
    super(`finalise: ${field}: ${detail} [${code}]`);
    this.name = 'FinaliseError';
  }
}

// ---------------------------------------------------------------------------
// §7 R-10 — the `transType` vocabulary
// ---------------------------------------------------------------------------

/**
 * `transType` is field 4 of the eleven, so **these strings are signed forever** and changing one
 * changes every signature made after it.
 *
 * ⚠️ It is a **POINTER** to a supplier `basicID` on a `basics` row of `basicType` 11, not a code —
 * the rule `PLAN.md` was bitten by three times (§4.1, §4.2, D-74). `saft_predefined_basic_id` is the
 * column that will one day carry the 11xxx domain value, and U-4b leaves it **NULL** (O-20): item 16
 * emits the `basics` rows, and no code may be inferred.
 *
 * ASCII, ≤ 36 characters (`0002` §1). U-4b writes `SALE`; U-4d owns the other two.
 */
export const TRANS_TYPE = {
  sale: 'SALE',
  fullCancellation: 'FULL_CANCELLATION',
  partialRefund: 'PARTIAL_REFUND',
} as const;

/** SAF-T `eventType` — a free `IdentificationString36`, and NOT a 13xxx code (§4.1, F-9, O-20). */
const SALE_FINALISED = 'sale.finalised' satisfies EventType;

// ---------------------------------------------------------------------------
// U-4d — ONE finalisation path, parameterised by the kind of transaction
// ---------------------------------------------------------------------------

/**
 * **Added by U-4d.** What distinguishes a `SALE` from a correction, and nothing else.
 *
 * ===========================================================================
 *  WHY THIS SEAM EXISTS, AND WHY IT IS NOT A SECOND FINALISATION PATH
 * ===========================================================================
 *
 * AC-13: *a correction is a further recorded transaction — signed, chained, numbered*. So it needs
 * every one of the steps above: the same allocation, the same canonical form, the same key binding,
 * the same append order, the same digest, the same projection call. A second copy of that order
 * would be two things to keep in step across five years of statutory records, and the two placements
 * this module decided (the chain segment after `allocate`, the first segment after `sign`) would have
 * to be rediscovered in the copy.
 *
 * So the ORDER lives here, once, and a kind contributes only:
 *
 *  * the three signed/recorded discriminators — `transType` (field 4 of the eleven, §7.9),
 *    `eventType` (SAF-T `eventType`, verbatim) and the transaction's `amntTp`;
 *  * `lineAmntTp`, the single direction every one of its lines must carry (§7 R-9: a sale is all
 *    `'C'`, a correction is all `'D'`, and a mixed net is refused in 2b);
 *  * the C-05 correction reference, when it has one;
 *  * `resolveBody`, for a kind whose lines or header come from the JOURNAL rather than from the
 *    caller — which is the whole of what a correction adds.
 *
 * Everything else — `finaliseSale`'s validation, ordering, signing and appends — is shared code with
 * no branch on the kind beyond those fields.
 */
export interface TransactionKind {
  /** Field 4 of the eleven. **Signed forever** (§7.9). One of {@link TRANS_TYPE}'s three. */
  readonly transType: string;
  /** `journal_event.event_type`, and `saft_event_type` verbatim (O-20). One of the ten (§4). */
  readonly eventType: EventType;
  /** The transaction's direction: `'C'` increases revenue, `'D'` decreases it (§7.1). */
  readonly amntTp: AmountType;
  /** The direction EVERY line must carry. §7 R-9 refuses a mixed net in 2b. */
  readonly lineAmntTp: AmountType;
  /** `true` when the caller states `transAmntInMinor`/`transAmntExMinor`; `false` when derived. */
  readonly headerFromCaller: boolean;
  /** `true` when the caller states `lines`; `false` when they are resolved from the journal. */
  readonly linesFromCaller: boolean;
  /** C-05 — a PRODUCT decision (§7.3), never a compliance requirement. */
  readonly correction?: {
    readonly correctsTransactionId: string;
    readonly correctionKind: CorrectionKind;
  };
  /**
   * Resolves whatever the caller did not state, **inside `tx` and after `allocate`**.
   *
   * ⚠️ **After `allocate` deliberately, and it is the same argument the chain segment's placement
   * rests on** (see the module note, D-98 #2). `allocate` takes the per-CVR counter row lock, and
   * under READ COMMITTED that lock is the only thing serialising two finalisations under one CVR. A
   * cumulative refund cap read BEFORE it would let two concurrent partial refunds of one sale each
   * observe "nothing refunded yet" and both pass — over-refunding the original, permanently, on
   * append-only rows. Read after it, the second waits for the first to commit and then re-reads it.
   *
   * A refusal from here costs nothing: the whole transaction rolls back with the counter row inside
   * it, so the number is returned and the series stays gap-free (P-D6), exactly as O-1/O-25's
   * chain-segment refusals do.
   */
  readonly resolveBody?: (tx: Db, ctx: ResolveBodyContext) => Promise<ResolvedBody>;
}

/** What {@link TransactionKind.resolveBody} is given. Everything already accepted at ingress. */
export interface ResolveBodyContext {
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly currency: CurrencyCode;
  readonly trainingId: boolean;
  readonly voidTransaction: boolean;
  readonly payments: readonly AcceptedPayment[];
  /** Present iff {@link TransactionKind.headerFromCaller}. */
  readonly transAmntInMinor: MinorUnits | undefined;
  readonly transAmntExMinor: MinorUnits | undefined;
}

/** The body a kind resolves: the lines, the header they must sum to, and the display reference. */
export interface ResolvedBody {
  readonly lines: readonly AcceptedLine[];
  readonly transAmntInMinor: MinorUnits;
  readonly transAmntExMinor: MinorUnits;
  /** The corrected transaction's `nr`, for the receipt banner. A DISPLAY value (§7.7). */
  readonly correctsTransactionNr?: string;
}

/** U-4b's kind, unchanged in every observable way. */
const SALE: TransactionKind = {
  transType: TRANS_TYPE.sale,
  eventType: SALE_FINALISED,
  amntTp: 'C',
  lineAmntTp: 'C',
  headerFromCaller: true,
  linesFromCaller: true,
};

/**
 * **U-4d review F-2.** The kinds `recordTransaction` will accept besides {@link SALE}.
 *
 * `recordTransaction` has to be exported so `src/core/correction.ts` can reuse the frozen order
 * rather than copy it — but a `TransactionKind` is a plain object, and a hand-built one carrying
 * `correction` and no `resolveBody` (or a `resolveBody` that checks nothing) would skip every §7 R-11
 * refusal and the tenant check, and record a signed, chained, permanent reversal of anything.
 *
 * So a non-`SALE` kind must be ISSUED: added to this module-private set by the issuer function that
 * {@link claimCorrectionKindIssuer} hands out, which `src/core/correction.ts` claims once, at module
 * load. The set is not exported and cannot be enumerated; a kind that is not in it is refused by
 * name (`transaction-kind-not-issued`) before a connection is taken.
 */
const issuedKinds = new WeakSet<TransactionKind>();
let issuerClaimed = false;

/**
 * Hands out the ONE function that may issue non-`SALE` kinds, **exactly once per process**.
 *
 * `src/core/correction.ts` calls this at module load, so by the time any caller can reach
 * `recordCorrection` the issuer is claimed and a second claim — from anywhere — throws. A source scan
 * in `tests/core/correction-kind-brand.test.ts` also holds that `correction.ts` is its only caller in
 * `src/`. Not a security boundary against code running in this process (nothing in TypeScript is);
 * a boundary against a well-meaning second caller wiring its own kind past §7 R-11.
 */
export function claimCorrectionKindIssuer(): (kind: TransactionKind) => TransactionKind {
  if (issuerClaimed) {
    throw new FinaliseError(
      'kind-issuer-already-claimed',
      'kind',
      'the correction-kind issuer has already been claimed by src/core/correction.ts. A new kind ' +
        'of transaction is added there, never by issuing a second one.',
    );
  }
  issuerClaimed = true;
  return (kind) => {
    const frozen = Object.freeze(kind);
    issuedKinds.add(frozen);
    return frozen;
  };
}

// ---------------------------------------------------------------------------
// I-1 — NFC (D-85)
// ---------------------------------------------------------------------------

/**
 * **I-1, D-85.** Normalises caller text to NFC **before** numbering and before signing.
 *
 * `å` is U+00E5 composed and `a` + U+030A decomposed: the same visible text, different bytes,
 * different digests. Under D-52 alone the receipt rendered a normalised view while the journal and
 * the signature held whatever arrived, so two visually identical sales carried different signed
 * bytes and a stored description could differ from its own receipt.
 *
 * ⚠️ **This is the ONLY place it happens.** `src/format/canonical.ts` still signs verbatim — that is
 * what keeps §4.4 and the S-2 validation against Skattestyrelsen's own scripts true — and
 * `render`'s own `normalize('NFC')` is a now-idempotent backstop. Normalising in a third place would
 * be a third place to drift.
 */
function nfc(value: string): string {
  return value.normalize('NFC');
}

/** Optional caller text: normalised when present, left alone when absent. `null` becomes absent. */
function nfcOptional(value: string | null | undefined): string | undefined {
  return value === null || value === undefined ? undefined : nfc(value);
}

/**
 * NFC over a whole JSON-plain value — the tax rule, whose `label` is caller text and reaches both
 * the receipt and the renderer's VAT grouping key.
 *
 * Anything that is not a string, array or plain object is returned untouched; `assertTaxRuleV1`
 * refuses it a moment later, and refusing it here would put a second, weaker opinion about JSON
 * shape in a file that does not own one.
 */
function nfcDeep(value: unknown): unknown {
  if (typeof value === 'string') return nfc(value);
  if (Array.isArray(value)) return value.map(nfcDeep);
  if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, nfcDeep(item)]),
    );
  }
  return value;
}

// ---------------------------------------------------------------------------
// I-2 — the signed fields (O-26, D-24, D-65)
// ---------------------------------------------------------------------------

/**
 * **O-26.** The four rules `src/format/canonical.ts` `assertFieldSafe` applies to the eleven signed
 * fields, applied HERE instead — at ingress, **before a consecutive number is drawn**.
 *
 * ⚠️ Deliberate redundancy on a five-year statutory record, and the redundancy is the point rather
 * than a smell: the formatter's own check runs at step 2, *after* `allocate`, so a register
 * provisioned as `'REG-01 '` would fail every sale having already consumed a number. `0002` §7 adds
 * the same guard at the schema for `register_id` and `emp_id`; this is the third layer, and it is
 * the one that catches a value the caller supplies rather than one that was provisioned.
 *
 * The rules are not re-derived — they are transcribed, and `finalise-refuses-what-canonical-refuses`
 * asserts the two agree on the same values rather than trusting this comment.
 */
function assertSignedFieldSafe(field: string, value: string): string {
  if (value.length === 0) {
    throw new FinaliseError(
      'signed-field-empty',
      field,
      'is empty; signature guideline v1.5.2 §4.2 — a value "cannot be left empty or excluded".',
    );
  }
  if (value.includes(';')) {
    throw new FinaliseError(
      'signed-field-separator',
      field,
      'contains the field separator ";", which re-partitions the signed message. There is no ' +
        "published escape, and the authority's parser gates on the separator count.",
    );
  }
  if (/[\r\n]/.test(value)) {
    throw new FinaliseError(
      'signed-field-line-break',
      field,
      "contains a line break; the authority's krypterings script reads one line per value via " +
        'input(), so the field would be truncated there.',
    );
  }
  if (value !== value.trim()) {
    throw new FinaliseError(
      'signed-field-whitespace',
      field,
      'has leading or trailing whitespace; it cannot be intentional, it is invisible in every log, ' +
        'and it changes the signature.',
    );
  }
  return value;
}

/** `transType` is `1..36` at the schema since `0002` §1 (D-65, F-8), and signed (O-26). */
function assertTransType(value: string): string {
  assertSignedFieldSafe('transType', value);
  const length = [...value].length;
  if (length < 1 || length > 36) {
    throw new FinaliseError(
      'trans-type-length',
      'transType',
      `is ${String(length)} characters; 0002 §1 bounds trans_type at 1..36.`,
    );
  }
  return value;
}

// ---------------------------------------------------------------------------
// §7 R-4 / O-3 — the Europe/Copenhagen rendering, produced ONCE
// ---------------------------------------------------------------------------

/**
 * The date part of the signed string. `en-CA` because its numeric pattern is `YYYY-MM-DD`, but the
 * parts are reassembled by hand below so the locale's separators never reach the output.
 */
const COPENHAGEN_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Copenhagen',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** `hourCycle: 'h23'` — 00…23. `h24` would render midnight as `24`, and `h12` needs a marker. */
const COPENHAGEN_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Copenhagen',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function partsOf(formatter: Intl.DateTimeFormat, at: Date): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of formatter.formatToParts(at)) {
    if (part.type !== 'literal') out[part.type] = part.value;
  }
  return out;
}

/**
 * **§7 R-4, O-3.** The Europe/Copenhagen rendering of the event's `occurredAt`, produced **once**,
 * here, and never re-rendered on replay or re-derivation.
 *
 * `occurredAt` is the UTC instant and is the truth (§3.3); `transDate`/`transTime` are a
 * *rendering* that must reproduce byte-for-byte in year four, so they are stored and signed rather
 * than recomputed. That is what makes the ICU dependency D-34 banned for the receipt acceptable
 * here: ICU is consulted once, at finalisation, and its answer becomes data.
 *
 * ⚠️ **Nothing orders by this value.** During the October fallback two instants an hour apart render
 * the SAME local string (`2026-10-25T00:30Z` and `2026-10-25T01:30Z` are both `02:30:00`). `nr` and
 * the signature chain are the only orderings, which is what S-08 §2.2 requires anyway.
 *
 * ⚠️ **Independent of `process.env.TZ`**, because the time zone is passed explicitly. `O-3`'s test
 * runs the same instants under `TZ=UTC` and `TZ=Pacific/Kiritimati` and requires identical output.
 */
export function copenhagenRendering(occurredAt: Date): { transDate: string; transTime: string } {
  if (!(occurredAt instanceof Date) || Number.isNaN(occurredAt.getTime())) {
    throw new FinaliseError(
      'invalid-instant',
      'occurredAt',
      `is ${describeValue(occurredAt)}; it must be a valid Date (a UTC instant, §3.3).`,
    );
  }
  const date = partsOf(COPENHAGEN_DATE, occurredAt);
  const time = partsOf(COPENHAGEN_TIME, occurredAt);
  const transDate = `${date['year'] ?? ''}-${date['month'] ?? ''}-${date['day'] ?? ''}`;
  const transTime = `${time['hour'] ?? ''}:${time['minute'] ?? ''}:${time['second'] ?? ''}`;
  // A guard against an ICU build that answers in an unexpected shape rather than against our own
  // arithmetic: the value below is SIGNED, so an off-pattern rendering must fail loudly here and
  // not three layers down as a constraint violation on a row nobody can correct.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(transDate) || !/^\d{2}:\d{2}:\d{2}$/.test(transTime)) {
    throw new FinaliseError(
      'copenhagen-rendering',
      'occurredAt',
      `rendered as ${JSON.stringify(transDate)} / ${JSON.stringify(transTime)}, which is not ` +
        'YYYY-MM-DD / hh:mm:ss.',
    );
  }
  return { transDate, transTime };
}

// ---------------------------------------------------------------------------
// D-96 finding 3 — the VAT cross-check, with a TOLERANCE
// ---------------------------------------------------------------------------

/** Basis points per 100 %. `'2500'` is 25 %, so `ex × 2500 / 10000` is the VAT on `ex`. */
const BASIS_POINTS_PER_UNIT = 10_000n;

/**
 * **D-96 finding 3, routed to U-4b.** Ties a line's `rateBasisPoints` to the amounts recorded
 * beside it.
 *
 * ===========================================================================
 *  THE DEFECT
 * ===========================================================================
 *
 * Nothing connected the two. `deriveCtLineVat({ in: 12500n, ex: 12000n, rule: 25 % })` emits
 * `vatPerc '25.00'` over `vatBasAmnt '120.00'` and `vatAmnt '5.00'` — internally consistent, XSD
 * valid, and **silently wrong**: 25 % of 120.00 is 30.00. The row is append-only, so the error is
 * permanent, and the first reader is an auditor.
 *
 * ===========================================================================
 *  WHY IT IS A TOLERANCE AND NOT AN EQUALITY
 * ===========================================================================
 *
 * An exact invariant would be **incorrect**, not merely strict, because both legitimate ways a till
 * derives the pair round to whole minor units:
 *
 *  **(a) from the exclusive amount.** `vat = round(ex × r / 10000)`. Any rounding mode puts the
 *      result inside `[floor(ex·r/10000), ceil(ex·r/10000)]` — the interval `[lo, hi]` below. No
 *      slack needed.
 *  **(b) from the inclusive amount** — the Danish shelf-price case, and the common one.
 *      `ex = round(in × 10000 / (10000 + r))`, `vat = in − ex`. Writing the exact quotient as `E`
 *      and `ex = E + δ` with `|δ| < 1`, the recorded VAT differs from `ex·r/10000` by exactly
 *      `δ · (1 + r/10000)`. So the miss grows with the RATE and with nothing else — not with the
 *      amount.
 *
 * ===========================================================================
 *  THE RULE
 * ===========================================================================
 *
 * With `ex = lineAmntExMinor`, `vat = lineAmntInMinor − lineAmntExMinor` and `r = rateBasisPoints`:
 *
 *     lo    = floor(ex × r / 10000)
 *     hi    = ceil (ex × r / 10000)
 *     slack = 1 + ceil(r / 10000)          // 2 at every Danish rate (r ≤ 10000)
 *     accept  lo − slack ≤ vat ≤ hi + slack
 *
 * **`slack` is DERIVED from the rate, not chosen.** `1 + r/10000` is the bound proved in (b); the
 * ceiling makes it an integer and the extra unit absorbs `[lo, hi]`'s own width. It is therefore
 * still correct for a rate above 100 %, where a fixed constant would start refusing lawful lines.
 *
 * **It does not scale with the amount, deliberately.** A percentage tolerance would open a window of
 * kroner on a large line and hide exactly the defect this exists to catch. Two minor units is
 * ±0,02 kr on any line, at any price.
 *
 * What it catches: a rate that does not describe the amounts (the D-96 example misses by 25,00 kr),
 * a rate pasted from the wrong article, a zero-rated rule on a line that charged VAT, and a 25 %
 * rule on a 12,5 % line. What it deliberately does not catch: a rounding choice, in either
 * direction, from either derivation. Those are lawful.
 *
 * Runs at I-2, **before** `allocate`, so a refused line consumes no number (O-15's property).
 */
export function assertVatMatchesRate(
  line: { readonly lineAmntInMinor: MinorUnits; readonly lineAmntExMinor: MinorUnits },
  rateBasisPoints: string,
  field: string,
): void {
  const vat = vatOfAmountPair(line.lineAmntInMinor, line.lineAmntExMinor, field);
  const rate = BigInt(rateBasisPoints);
  const product = line.lineAmntExMinor * rate;
  const lo = product / BASIS_POINTS_PER_UNIT;
  const hi = product % BASIS_POINTS_PER_UNIT === 0n ? lo : lo + 1n;
  const slack =
    1n +
    rate / BASIS_POINTS_PER_UNIT +
    (rate % BASIS_POINTS_PER_UNIT === 0n ? 0n : 1n);

  if (vat + slack < lo || vat > hi + slack) {
    throw new FinaliseError(
      'vat-does-not-match-rate',
      field,
      `records ${String(vat)} minor units of VAT on an exclusive amount of ` +
        `${String(line.lineAmntExMinor)}, but its tax rule says ${rateBasisPoints} basis points, ` +
        `which is ${String(lo)}…${String(hi)} (±${String(slack)} for rounding). A rule that does ` +
        'not describe its own amounts is XSD-valid and silently wrong, on an append-only row.',
    );
  }
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

/** One line of the sale, as the caller supplies it. Amounts are `bigint` MAGNITUDES (P-D7, C7). */
export interface FinaliseLineInput {
  /** `'1'…'n'`, canonical (D-92). Refused at I-2 if it is `'01'`, `'0'`, `'1a'` or a duplicate. */
  readonly nr: string;
  readonly lineId: string;
  readonly lineType: string;
  /** R-03's statement of the nature of the goods, in words. `null` is a documented position (§3.6). */
  readonly description?: string | null;
  /**
   * **§7 R-9 — a sale line is `'C'`, and 2b refuses anything else.** Mixed `C`/`D` in one sale can
   * make the header's exclusive amount exceed its inclusive one at mixed rates, and `render` throws
   * on that. Exchanges belong to a later item; correction lines (all `'D'`) belong to U-4d.
   */
  readonly amntTp?: AmountType;
  readonly lineAmntInMinor: MinorUnits;
  readonly lineAmntExMinor: MinorUnits;
  /** SAF-T `Amount6decimals`, as a STRING. Never a number (C7). */
  readonly qnt?: string | null;
  readonly artId?: string | null;
  /** THE RULE AS APPLIED (AC-3). Validated by `src/core/tax.ts`; must carry a `label` (O-6). */
  readonly taxRule: unknown;
  /**
   * SAF-T `ctLine/artGroupID` (payload v2, contract 1.19.0, D-161): a POINTER to a `basics` row of
   * `basicType` 04 — `'G'` + 32 lowercase hex, the category's `art_group_id`. Optional; `null` and
   * absent both mean "none", and the payload then carries no key.
   */
  readonly artGroupId?: string | null;
  /**
   * SAF-T `ctLine/ppu`, `Amount6decimals` as a STRING (payload v2, D-414): the VAT-INCLUSIVE unit price
   * as sold. Never a number (C7). Optional, like `artGroupId`.
   */
  readonly ppu?: string | null;
}

/** One tender. Σ of these must equal the header's inclusive magnitude EXACTLY (§7 R-8). */
export interface FinalisePaymentInput {
  readonly nr: string;
  /** SAF-T `paymentType` — a POINTER to a `basics` row of `basicType` 12. NOT a 12xxx code. */
  readonly paymentType: PaymentType;
  readonly saftPredefinedBasicId?: string | null;
  readonly amountMinor: MinorUnits;
  readonly empId: string;
  readonly curCode?: string | null;
  readonly exchRt?: string | null;
  readonly digitalPaymentRef?: string | null;
  /** A human label for the tender. Never inferred from `paymentType` (U-6 owns that mapping). */
  readonly label?: string | null;
}

export interface FinaliseSaleInput {
  /** Client-minted UUID v7, and THE DEDUP KEY (§2). Also `journal_transaction.id` — see below. */
  readonly eventId: EventId;
  /** Client-minted. Becomes SAF-T `transID`. Never interchangeable with `eventId` or `nr` (O-16). */
  readonly transId: TransId;
  readonly companyId: string;
  readonly cashRegisterId: string;
  /**
   * `employee.id`, for `journal_event.employee_id`. Distinct from the signed `empId`. **Required
   * since S-U2** (D-458): a missing or null value is refused at ingress as `employee-required`.
   *
   * At I-5 the row must exist in `companyId` (`employee-not-found`), be active at commit time
   * (`employee-deactivated`, D-465) and carry `emp_id === empId` (`emp-id-mismatch`).
   *
   * ⚠️ **CALLER-ASSERTED, NOT AUTHENTICATED.** Nothing here proves the named employee is the person
   * at the till; that is the step-3 PIN design's job. Never present this value as a logged-in user.
   */
  readonly employeeId: string;
  /** SAF-T `empID` — field 7 of the eleven signed fields. */
  readonly empId: string;
  /** The UTC instant, and the truth (§3.3). `transDate`/`transTime` are rendered from it, once. */
  readonly occurredAt: Date;
  readonly currency: CurrencyCode;
  readonly transAmntInMinor: MinorUnits;
  readonly transAmntExMinor: MinorUnits;
  /**
   * SAF-T `trainingID`, a mandatory Flag. **Stated, never defaulted** (N-1, D-91 #12, O-13): the
   * claim "this was not a training transaction" is the caller's to make, and a non-boolean throws.
   */
  readonly trainingId: boolean;
  /** SAF-T `voidTransaction`, a mandatory Flag. Stated, never defaulted (N-1). */
  readonly voidTransaction: boolean;
  /**
   * J-05 — when the till recorded a `sale.started` for this sale, the instant it did.
   *
   * ⚠️ **Caller-supplied, and this is a scope statement rather than a shortcut.** `U4-BRIEF.md` §2.1
   * step 5b says *"`startedAt` from `sale.started` when one exists"*, and **no column links a
   * `sale.started` event to the sale it began** — `journal_event` carries no `trans_id`, and
   * `sale.started`'s own payload is not pinned by any frozen document. Finalisation therefore
   * cannot resolve it from the stream, and inventing a link would be a schema change U-4b does not
   * own. The till knows its own `sale.started`; it passes the instant. Reported as a finding.
   */
  readonly startedAt?: Date | null;
  readonly lines: readonly FinaliseLineInput[];
  readonly payments: readonly FinalisePaymentInput[];
  /**
   * **U-A4a (AUTH-DESIGN §4.3, D-473).** A manager's `AuthorityGrant` from `src/staff`'s `authoriseAction`.
   * Required for every non-`SALE` kind and for a `SALE` with `voidTransaction: true`; refused on a plain
   * `SALE`. Spent at step A-1 (`spendAuthority`). A server-process object, never a client value.
   */
  readonly authority?: AuthorityGrant;
}

/**
 * {@link FinaliseSaleInput} with the two parts a kind may derive instead of receiving.
 *
 * ⚠️ **`finaliseSale` still takes `FinaliseSaleInput`, where both are required.** This wider type is
 * what {@link recordTransaction} accepts, and `accept` refuses a value that the kind says is not the
 * caller's — so "optional" here never means "defaultable": for every kind, each field is either
 * required or forbidden, and stating one where it is forbidden is a named refusal.
 */
export interface RecordTransactionInput
  extends Omit<FinaliseSaleInput, 'lines' | 'transAmntInMinor' | 'transAmntExMinor'> {
  readonly lines?: readonly FinaliseLineInput[];
  readonly transAmntInMinor?: MinorUnits;
  readonly transAmntExMinor?: MinorUnits;
}

/**
 * What finalisation needs from a signer, and nothing more.
 *
 * `SigningPort` (frozen, U-2) plus the two lookups `journal_transaction.signing_key_id` requires
 * and the port deliberately does not carry. **Both are reads of PUBLIC material** — a key id and a
 * certificate. Nothing here can sign, and `src/core` constructs none of it: the caller supplies the
 * whole thing, so no key-loading path exists in this module (ESCALATION §1, D-56).
 *
 * ===========================================================================
 *  ⚠️ IF YOU ARE WRITING AN ADAPTER FOR THIS INTERFACE, READ THIS FIRST
 * ===========================================================================
 *
 * *** BIND ALL FOUR METHODS TO ONE KEY STORE, CONSTRUCTED OVER THE `tx` THE FACTORY WAS HANDED.
 *     Build a single `DbSigningKeyStore(tx)` and put `resolve`, `sign`, `currentKeyId` AND `byId`
 *     behind it. ***
 *
 * An imperative, not a preference, and it is written here because **`src/` cannot check it**. This
 * is a structural type: an adapter satisfying it with `byId` bound to the driver handle — or to a
 * second store, or to a cache — compiles, typechecks, passes the lint, and is wrong.
 *
 * **What goes wrong, precisely.** `byId` is the whole of what binds the RECORDED key to the key
 * that SIGNED (D-99, review finding 3). A `byId` reading outside the finalisation snapshot answers
 * about a DIFFERENT state from the one that produced the signature, so the binding silently stops
 * binding anything. That is **the defect spike S-3 measured (D-95), one method over**:
 *
 *   * **PGlite** — one connection, already inside the transaction, so a handle-bound read **HANGS**.
 *     Loud, local, unmissable.
 *   * **Real Postgres** — `pg.Pool` hands out a DIFFERENT connection, so it **succeeds against
 *     committed state and nothing fails**. A key row this transaction wrote is invisible to it, and
 *     the version check passes on stale data.
 *
 * The Postgres case is the dangerous one, exactly as it was for S-3: green CI, wrong signatures.
 * `handle-bound-byId-does-not-see-the-finalisation-snapshot` in
 * `tests/core/finalise-signing-key.test.ts` **proves it by execution on both legs**, in the S-3
 * style and under the same guarded timeout, rather than leaving it asserted here.
 *
 * ⚠️ **There is no shipped adapter yet.** `DevKeySigningDriver` is U-2's file and exposes no
 * `byId`, so the only composition satisfying this interface today lives in
 * `tests/core/finalise-fixture.ts`. The first real adapter is where this comment has to be read.
 */
export interface FinalisationSigner extends SigningPort {
  /** The `signing_key.id` a signature should be recorded against (`dev-key-driver.ts:249-256`). */
  currentKeyId(companyId: string, cashRegisterId: string): Promise<string>;
  /**
   * The key a given `signing_key.id` names — **by id, with no validity filter**.
   *
   * ⚠️ This is what binds the RECORDED key to the key that SIGNED, and it replaces an argument
   * that did not hold. The previous version took `resolve` before `currentKeyId` and required its
   * key version to equal the one that signed, reasoning that a bracketing pair implies the call
   * between them saw the same key. **That assumes selection is monotone in the clock, and it is
   * not.** `resolveAt` (`key-store.ts:180`) orders `valid_from DESC` over windows the schema lets
   * OVERLAP, so when a newer bounded key expires the selection moves BACK to an older unbounded
   * one — and `resolve → B, currentKeyId → A, sign → B` is reachable under a strictly increasing
   * clock. Both ends agree, the check passes, and the row names A while B signed.
   *
   * One read by id closes it outright: the version is compared to the one that signed, and the
   * signature is verified against **that key's** certificate rather than a separately resolved one.
   * No window, and no argument.
   */
  byId(signingKeyId: string): Promise<{ readonly keyVersion: string; readonly certificatePem: string }>;
}

export interface FinaliseDeps {
  readonly allocator: CounterNumberAllocator;
  /**
   * A **FACTORY over `tx`** (§2.0, §7 R-2, spike S-3 / D-95), typically
   * `(tx) => { const keys = new DbSigningKeyStore(tx); … }`.
   *
   * ⚠️ *** NOT a signer built once over the driver handle. *** `DbSigningKeyStore` reads through
   * whichever `Db` it was constructed with. On PGlite a handle-bound store HANGS inside an open
   * transaction (one connection); on real Postgres `pg.Pool` hands it a different connection and it
   * reads `signing_key` OUTSIDE the finalisation snapshot — **signing silently with the previously
   * committed key version, with nothing failing.** That was measured, on both legs, in S-3.
   */
  readonly signerFor: (tx: Db) => FinalisationSigner;
  /** `finalised_at` and `chain_segment.opened_at` only. It is NOT the transaction's own time. */
  readonly now: () => Date;
}

export interface FinalisationResult {
  /** `journal_transaction.id`. U-4b uses the event id — see the note on step 5b. */
  readonly transactionId: string;
  readonly eventId: EventId;
  readonly transId: TransId;
  readonly nr: ConsecutiveNumber;
  readonly transType: string;
  readonly transDate: string;
  readonly transTime: string;
  readonly signature: string;
  readonly previousSignature: string;
  readonly signedMessage: string;
  readonly signingKeyId: string;
  readonly chainSegmentId: string;
  /**
   * The payload as written to `journal_event.payload`, already validated (§7 R-3). Version 2 when
   * this call wrote it; on the retry path (I-4) it is whatever version the journal holds.
   */
  readonly payload: TransactionPayload;
  /**
   * The rendered document.
   *
   * `undefined` only on the retry path (I-4) when the journal holds the transaction but no
   * `rendered_receipt` row at the issued version — which is `verifyStoredReceipt`'s
   * `'missing-issued-receipt'` alarm (D-86). Reported as absence rather than re-rendered: a
   * re-render would be a NEW document standing in for one the journal says was issued.
   */
  readonly receipt: RenderedReceipt | undefined;
  /** `true` when I-4 short-circuited on an existing row — a client retry. **No number was burnt.** */
  readonly replayed: boolean;
}

// ---------------------------------------------------------------------------
// I-2 — the validated, normalised shape everything below works on
// ---------------------------------------------------------------------------

/**
 * A line that has passed I-2 — exported since U-4d, because `src/core/correction.ts` builds
 * correction lines by INHERITING the original's `lineType`, `description`, `artId` and **`taxRule`
 * verbatim** (O-30) and then validating them through the same {@link acceptRecordedLine}.
 */
export interface AcceptedLine {
  readonly nr: string;
  readonly lineId: string;
  readonly lineType: string;
  readonly description: string | undefined;
  readonly amntTp: AmountType;
  readonly lineAmntInMinor: MinorUnits;
  readonly lineAmntExMinor: MinorUnits;
  readonly qnt: string | undefined;
  readonly artId: string | undefined;
  readonly taxRule: TaxRuleV1;
  /** Payload v2 (U-K6). `undefined` on a line that carries none, e.g. every correction line today. */
  readonly artGroupId: string | undefined;
  /** Payload v2 (U-K6). `Amount6decimals` text. `undefined` when the caller stated none. */
  readonly ppu: string | undefined;
}

/** A tender that has passed I-2. Exported since U-4d for {@link ResolveBodyContext}. */
export interface AcceptedPayment {
  readonly nr: string;
  readonly paymentType: string;
  readonly saftPredefinedBasicId: string | undefined;
  readonly amountMinor: MinorUnits;
  readonly empId: string;
  readonly curCode: string | undefined;
  readonly exchRt: string | undefined;
  readonly digitalPaymentRef: string | undefined;
  readonly label: string | undefined;
}

interface AcceptedTransaction {
  readonly eventId: EventId;
  readonly transId: TransId;
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly employeeId: string;
  readonly empId: string;
  readonly occurredAt: Date;
  readonly transDate: string;
  readonly transTime: string;
  readonly currency: CurrencyCode;
  /** `undefined` only when the kind derives the header from the journal (a full cancellation). */
  readonly transAmntInMinor: MinorUnits | undefined;
  readonly transAmntExMinor: MinorUnits | undefined;
  readonly trainingId: boolean;
  readonly voidTransaction: boolean;
  readonly startedAt: Date | null;
  /** `undefined` only when the kind resolves the lines from the journal (either correction). */
  readonly lines: readonly AcceptedLine[] | undefined;
  readonly payments: readonly AcceptedPayment[];
}

function requiredText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') {
    throw new FinaliseError('not-a-string', field, `is ${describeValue(value)}, not a string.`);
  }
  const normalised = nfc(value);
  const length = [...normalised].length;
  if (length < 1 || length > max) {
    throw new FinaliseError(
      'length',
      field,
      `is ${String(length)} characters; the column allows 1..${String(max)}.`,
    );
  }
  return normalised;
}

function optionalBoundedText(
  value: string | null | undefined,
  field: string,
  max: number,
): string | undefined {
  const normalised = nfcOptional(value);
  if (normalised === undefined) return undefined;
  return requiredText(normalised, field, max);
}

function requiredFlag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new FinaliseError(
      'not-a-flag',
      field,
      `is ${describeValue(value)}, not a boolean. SAF-T Flags are mandatory 1..1 and are STATED by ` +
        'the caller, never defaulted on its behalf (N-1).',
    );
  }
  return value;
}

/**
 * The four inputs whose columns are `uuid`, checked HERE rather than by the column.
 *
 * ⚠️ These used to be length-bounded only, so a non-uuid — `'not-a-uuid'` is 10 characters and
 * passed 1..36 — travelled all the way to the `INSERT` at 5a and failed there as
 * `invalid input syntax for type uuid`, **after `allocate` had drawn a number**. The number came
 * back with the rollback, so nothing was corrupted, but the refusal came from the driver rather
 * than from the boundary, named no field a caller would recognise, and was one gap-shaped bug away
 * from mattering. Every other ingress rule in this module is stated at I-2; these now are too.
 *
 * ⚠️ **SCOPE, stated.** The review named `eventId`. `companyId` and `cashRegisterId` have the same
 * defect one layer further on (they reach `readRegisterContext`, still before `allocate`) and
 * `employeeId` has it in exactly the same place as `eventId`, at 5a. They are fixed together
 * because they are one class, not four bugs, and leaving three of them would leave the same
 * failure shape behind. Reported as a scope call.
 *
 * Canonical 8-4-4-4-12 hex, case-insensitive: what `randomUUID()` emits and what Postgres accepts.
 * Deliberately NOT a v7-only check — `journal_event.event_id` is a `uuid` column and §2 asks for v7
 * as a MINTING rule, so refusing a v4 here would refuse a value the schema accepts and the contract
 * never forbade.
 */
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Exported since U-4d, so `src/core/correction.ts` applies the SAME rule to
 * `correctsTransactionId` rather than a second copy of it — and, critically, the same LOWERCASING:
 * that value is compared against `journal_transaction.id` as Postgres stores it, which is the
 * canonical lowercase form. D-100 #1's lesson, one field further on.
 */
export function assertUuid(value: unknown, field: string): string {
  const text = requiredText(value, field, 36);
  if (!UUID.test(text)) {
    throw new FinaliseError(
      'not-a-uuid',
      field,
      `is ${JSON.stringify(text)}; the column is \`uuid\`, so anything else is refused by the ` +
        'driver at INSERT time — after a consecutive number has been drawn.',
    );
  }
  // ⚠️ *** LOWERCASED, AND THE REASON IS THE IDEMPOTENT RETRY PATH. ***
  //
  // The pattern above accepts `A-F`, because a uuid is case-insensitive and both drivers cast either
  // spelling happily. But Postgres STORES the canonical lowercase form, while every comparison this
  // module makes afterwards is a case-sensitive JavaScript `!==`. So a till minting uppercase uuids
  // finalises perfectly — and then its RETRY reads `existing.company_id` back in lowercase, fails
  // the ownership comparison at I-4, and gets a hard `event-id-belongs-to-another-transaction`
  // instead of replaying. **A retry is the one path that must never fail** (C3, O-27), and it would
  // fail looking like a security refusal rather than a letter-case bug.
  //
  // The same mismatch would put an uppercase `transactionId` and `eventId` into the `jsonb` payload
  // beside lowercase columns, so the payload and the row would disagree about the transaction's own
  // identity — which U-4c's replay would meet before anything else did.
  //
  // Normalising HERE, once, at the single door every uuid comes through, is what makes every
  // downstream comparison and every payload value canonical. The alternative — a `.toLowerCase()`
  // at each comparison — is a rule that has to be remembered at every new call site.
  return text.toLowerCase();
}

/** `0002` §9's CHECK, applied at ingress so a bad `nr` costs no number (O-12). */
const CANONICAL_NR = /^[1-9][0-9]*$/;

function canonicalNr(value: unknown, field: string): string {
  if (typeof value !== 'string' || !CANONICAL_NR.test(value)) {
    throw new FinaliseError(
      'non-canonical-nr',
      field,
      `is ${describeValue(value)}; 0002 §9 requires a positive decimal with no leading zero ` +
        "(D-92) — '01', '0' and '1a' are all refused.",
    );
  }
  return value;
}

/**
 * **O-12.** `nr` values on lines and tenders are `'1'…'n'` — canonical, distinct, and with no hole.
 *
 * Uniqueness is the schema's (`UNIQUE (transaction_id, nr)`); the contiguity is U-4b's own choice
 * and `docs/CONTRACT.md` §7.7 states it as one. See `assertMintedOneToN` in `src/core/events.ts`.
 */
function assertSequence(items: readonly { readonly nr: string }[], field: string): void {
  const seen = new Set<string>();
  for (const [index, item] of items.entries()) {
    if (seen.has(item.nr)) {
      throw new FinaliseError(
        'duplicate-nr',
        `${field}[${String(index)}].nr`,
        `is ${JSON.stringify(item.nr)}, already used by an earlier entry; a tie has no order and ` +
          'UNIQUE (transaction_id, nr) would refuse it.',
      );
    }
    seen.add(item.nr);
  }
  for (let expected = 1; expected <= items.length; expected += 1) {
    if (!seen.has(String(expected))) {
      throw new FinaliseError(
        'nr-sequence-hole',
        field,
        `has ${String(items.length)} entries but no nr '${String(expected)}'; they are minted ` +
          "'1'…'n' with no hole (O-12).",
      );
    }
  }
}

/** SAF-T `Amount6decimals` as `numeric(24,6)` renders it — text, never a number (C7). */
export const QUANTITY_TEXT = /^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,6})?$/;

/**
 * `numeric(24,6)` holds at most 18 digits before the point. A longer integer part matches
 * `QUANTITY_TEXT` but would be refused by Postgres only AFTER a number was drawn and the receipt
 * rendered, so I-2 refuses it first (U-K6 review nit; `qnt` and `ppu`). The bound itself is the one
 * shared constant `AMOUNT6_MAX_INTEGER_DIGITS` in `./events` (B-batch-10).
 */

/**
 * `Amount6decimals` TEXT → an exact integer count of millionths. Never a float (C7).
 *
 * Shared by I-2's `ppu × qnt` check and `correction.ts`'s cumulative quantity cap. The caller has
 * already held `text` to `QUANTITY_TEXT` and refused it under its own code; a text that does not
 * match here is a programming error, not an input error.
 */
export function amount6Micros(text: string): bigint {
  if (!QUANTITY_TEXT.test(text)) {
    throw new TypeError(`amount6Micros: ${JSON.stringify(text)} is not Amount6decimals text`);
  }
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole!) * 1_000_000n + BigInt(fraction.padEnd(6, '0'));
}

/**
 * Minor units per major unit, times the 10^6 of each `Amount6decimals` factor, over the 10^6 a
 * product carries twice: `ppu` (major, ×10^6) × `qnt` (×10^6) = major × 10^12 = minor × 10^10.
 * DKK only (minor unit 1/100), the assumption `ppuText` in `src/checkout/pricing.ts` states.
 */
const PPU_QNT_MICROS_PER_MINOR = 10_000_000_000n;

/** I-2 for an optional `Amount6decimals` line field: `QUANTITY_TEXT`, then the column's 18 digits. */
function optionalAmount6(value: string | null | undefined, field: string, why: string): string | undefined {
  const text = optionalBoundedText(value, field, 40);
  if (text === undefined) return undefined;
  if (!QUANTITY_TEXT.test(text)) {
    throw new FinaliseError('quantity-shape', field, `is ${JSON.stringify(text)}; ${why}`);
  }
  if (text.split('.')[0]!.length > AMOUNT6_MAX_INTEGER_DIGITS) {
    throw new FinaliseError(
      'quantity-shape',
      field,
      `is ${JSON.stringify(text)}; numeric(24,6) holds at most ${String(AMOUNT6_MAX_INTEGER_DIGITS)} ` +
        'digits before the point.',
    );
  }
  return text;
}

/** `0011`'s CHECK on `transaction_line.art_group_id`, mirroring `0005`'s on the category (D-161). */
const ART_GROUP_ID_TEXT = /^G[0-9a-f]{32}$/;

/**
 * **I-2 for one line, in one direction.** Exported since U-4d.
 *
 * ⚠️ `expected` is the kind's `lineAmntTp` and there is exactly one per transaction: §7 R-9 refuses a
 * mixed net in 2b, because at mixed rates a mixed sale can make the header's exclusive amount exceed
 * its inclusive one and `render` throws on that. A sale is all `'C'`; a correction is all `'D'`.
 *
 * `at` names the line in every refusal — `lines[0]` at ingress, and the original line's `nr` when
 * `src/core/correction.ts` builds a refund line, so a refusal says which line of which sale.
 */
export function acceptRecordedLine(
  input: FinaliseLineInput,
  at: string,
  expected: AmountType,
): AcceptedLine {
  const amntTp = input.amntTp ?? expected;
  if (amntTp !== expected) {
    // ⚠️ TWO codes, not one renamed. `FinaliseError.code` is documented as STABLE, and
    // `mixed-direction-sale` is the code U-4b published for a sale line that is not `'C'`. U-4d adds
    // the mirror rather than widening the wording of a code a caller may already branch on.
    throw new FinaliseError(
      expected === 'C' ? 'mixed-direction-sale' : 'mixed-direction-correction',
      `${at}.amntTp`,
      `is ${JSON.stringify(amntTp)}; every line of this transaction is ` +
        `${JSON.stringify(expected)} (§7 R-9). A mixed net can make the header exclusive amount ` +
        'exceed its inclusive one at mixed rates, and exchanges are a later item.',
    );
  }
  // Both amounts, then the VAT they imply, then the rule — in that order, so the failure names the
  // amount rather than surfacing as an arithmetic error out of the tax module.
  const lineAmntInMinor = assertMinorUnits(input.lineAmntInMinor, `${at}.lineAmntInMinor`);
  const lineAmntExMinor = assertMinorUnits(input.lineAmntExMinor, `${at}.lineAmntExMinor`);
  const taxRule = assertTaxRuleV1(nfcDeep(input.taxRule), `${at}.taxRule`);
  // D-96 finding 3.
  assertVatMatchesRate({ lineAmntInMinor, lineAmntExMinor }, taxRule.rateBasisPoints, at);

  const qnt = optionalAmount6(
    input.qnt,
    `${at}.qnt`,
    'SAF-T Amount6decimals arrives as TEXT from numeric(24,6) and must never become a float.',
  );

  // Payload v2 (U-K6). Refused HERE, before a number is drawn, rather than by `0011`'s CHECKs after
  // the receipt was rendered. Both mirror the column; neither is tightened beyond it.
  const artGroupId = optionalBoundedText(input.artGroupId, `${at}.artGroupId`, 36);
  if (artGroupId !== undefined && !ART_GROUP_ID_TEXT.test(artGroupId)) {
    throw new FinaliseError(
      'art-group-id-shape',
      `${at}.artGroupId`,
      `is ${JSON.stringify(artGroupId)}; expected 'G' + 32 lowercase hex, a pointer to a basics row ` +
        'of basicType 04 (D-161).',
    );
  }
  const ppu = optionalAmount6(
    input.ppu,
    `${at}.ppu`,
    'SAF-T Amount6decimals arrives as TEXT and must never become a float.',
  );
  // D-430 (5): `ppu` is unsigned but permanent, so its arithmetic is held in core like every other
  // line amount — not left to the caller's pricing. Exact, in bigint micros (C7); DKK only (D-414).
  if (ppu !== undefined) {
    if (qnt === undefined) {
      throw new FinaliseError(
        'ppu-mismatch',
        `${at}.qnt`,
        `is absent, but ppu is ${JSON.stringify(ppu)}; lineAmntIn = ppu × qnt (D-414) needs a stated ` +
          'quantity to hold.',
      );
    }
    if (amount6Micros(ppu) * amount6Micros(qnt) !== lineAmntInMinor * PPU_QNT_MICROS_PER_MINOR) {
      throw new FinaliseError(
        'ppu-mismatch',
        `${at}.ppu`,
        `is ${JSON.stringify(ppu)} × qnt ${JSON.stringify(qnt)}, which is not lineAmntInMinor ` +
          `${String(lineAmntInMinor)} øre exactly; ppu is the VAT-inclusive unit price as sold (D-414).`,
      );
    }
  }

  return {
    nr: canonicalNr(input.nr, `${at}.nr`),
    lineId: requiredText(input.lineId, `${at}.lineId`, 36),
    lineType: requiredText(input.lineType, `${at}.lineType`, 36),
    description: optionalBoundedText(input.description, `${at}.description`, 255),
    amntTp,
    lineAmntInMinor,
    lineAmntExMinor,
    qnt,
    artId: optionalBoundedText(input.artId, `${at}.artId`, 36),
    taxRule,
    artGroupId,
    ppu,
  };
}

function acceptPayment(input: FinalisePaymentInput, index: number): AcceptedPayment {
  const at = `payments[${String(index)}]`;
  const curCode = optionalBoundedText(input.curCode, `${at}.curCode`, 3);
  if (curCode !== undefined && !/^[A-Z]{3}$/.test(curCode)) {
    throw new FinaliseError('currency-shape', `${at}.curCode`, `is ${JSON.stringify(curCode)}; expected ISO 4217.`);
  }
  const exchRt = optionalBoundedText(input.exchRt, `${at}.exchRt`, 40);
  if (exchRt !== undefined && !QUANTITY_TEXT.test(exchRt)) {
    throw new FinaliseError('quantity-shape', `${at}.exchRt`, `is ${JSON.stringify(exchRt)}; expected Amount6decimals as TEXT.`);
  }
  return {
    nr: canonicalNr(input.nr, `${at}.nr`),
    paymentType: requiredText(input.paymentType, `${at}.paymentType`, 36),
    saftPredefinedBasicId: optionalBoundedText(input.saftPredefinedBasicId, `${at}.saftPredefinedBasicId`, 9),
    amountMinor: assertMinorUnits(input.amountMinor, `${at}.amountMinor`),
    empId: requiredText(input.empId, `${at}.empId`, 36),
    curCode,
    exchRt,
    digitalPaymentRef: optionalBoundedText(input.digitalPaymentRef, `${at}.digitalPaymentRef`, 999),
    label: optionalBoundedText(input.label, `${at}.label`, 200),
  };
}

/**
 * Σ of one side of the lines against the same side of the header. Exact, both ways.
 *
 * `sumMinorUnits` re-validates each element on the way in, so the failure names the offending line
 * rather than the sum — and `assertMinorUnits` has already refused a negative, so no line can
 * cancel another out to reach a total it does not belong to.
 */
function assertSumMatchesHeader(
  lineAmounts: readonly MinorUnits[],
  header: MinorUnits,
  side: 'inclusive' | 'exclusive',
): void {
  const total = sumMinorUnits(lineAmounts, `lines.${side}`);
  if (total !== header) {
    throw new FinaliseError(
      'lines-do-not-sum-to-header',
      `lines.${side}`,
      `sum to ${String(total)} minor units but the header's ${side} amount is ${String(header)}. ` +
        'The receipt prints the SIGNED header and never re-sums the lines, so this would be ' +
        'signed, appended and printed with a VAT block that contradicts its own total — on a row ' +
        'that can never be corrected.',
    );
  }
}

/**
 * The three exact reconciliations, in one place so both callers run the same rule.
 *
 * Σ line inclusive = the header's inclusive amount · Σ line exclusive = the header's exclusive
 * amount · Σ tenders = the header's inclusive amount. All exact (§7.8, §7 R-8): the receipt prints
 * the SIGNED header and never re-sums the lines, so a header that disagrees with its own lines is
 * not rounding — it is a different transaction.
 *
 * `lines` is `undefined` only at ingress for a kind whose lines come from the journal; the
 * inside-the-transaction call always has them.
 */
function assertBodyReconciles(
  lines: readonly AcceptedLine[] | undefined,
  payments: readonly AcceptedPayment[],
  transAmntInMinor: MinorUnits,
  transAmntExMinor: MinorUnits,
): void {
  if (lines !== undefined) {
    assertSumMatchesHeader(
      lines.map((line) => line.lineAmntInMinor),
      transAmntInMinor,
      'inclusive',
    );
    assertSumMatchesHeader(
      lines.map((line) => line.lineAmntExMinor),
      transAmntExMinor,
      'exclusive',
    );
  }
  // §7 R-8: EXACTLY, not within a tolerance. Rounding DOWN arrives as its own tender; rounding UP
  // cannot (a tender is an unsigned magnitude) and arrives as a line — `docs/CONTRACT.md` §7.8.
  //
  // ⚠️ For a correction this is what makes the refund tenders FREE but not arbitrary (§7 R-11): the
  // customer may be refunded to any tender, and the total refunded must still be the total reversed.
  assertTendersBalanceHeader(
    payments.map((payment) => payment.amountMinor),
    transAmntInMinor,
  );
}

/**
 * **S-U2 (AC-10, D-466).** A missing or null `employeeId` is its OWN refusal, raised before
 * `assertUuid` would answer with the generic `not-a-string`. Every sale is attributed (item 5).
 */
function requiredEmployeeId(value: unknown): string {
  if (value === null || value === undefined) {
    throw new FinaliseError(
      'employee-required',
      'employeeId',
      'is missing; every recorded transaction names the employee (`employee.id`) the caller asserts rang it up.',
    );
  }
  return assertUuid(value, 'employeeId');
}

/**
 * **I-1 and I-2 together.** Everything that can be refused without touching the database is refused
 * here, so a refusal costs no consecutive number and writes no row.
 */
function accept(input: RecordTransactionInput, kind: TransactionKind): AcceptedTransaction {
  if (typeof input !== 'object' || input === null) {
    throw new FinaliseError('not-an-object', 'input', `is ${describeValue(input)}.`);
  }

  const empId = assertSignedFieldSafe('empId', requiredText(input.empId, 'empId', 36));
  // ⚠️ `transId` is deliberately NOT uuid-checked. §4.1: it is CLIENT-minted and *may* equal the
  // event id, but it is a free SAF-T `IdentificationString36` and `trans_id` is a `text` column.
  // Requiring a uuid here would refuse a lawful value.
  const transId = assertSignedFieldSafe('transId', requiredText(input.transId, 'transId', 36));
  const eventId = assertUuid(input.eventId, 'eventId');
  const currency = requiredText(input.currency, 'currency', 3);
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new FinaliseError('currency-shape', 'currency', `is ${JSON.stringify(currency)}; expected ISO 4217.`);
  }

  const { transDate, transTime } = copenhagenRendering(input.occurredAt);

  // The header is the caller's for a SALE and for a PARTIAL_REFUND — it is what gets SIGNED, and
  // U-4b's rule that the caller owns the signed values is not weakened by U-4d. A FULL_CANCELLATION
  // derives it from the original, because any value a caller could state there could only agree with
  // the original or be wrong. See `src/core/correction.ts`.
  let transAmntInMinor: MinorUnits | undefined;
  let transAmntExMinor: MinorUnits | undefined;
  if (kind.headerFromCaller) {
    transAmntInMinor = assertMinorUnits(input.transAmntInMinor, 'transAmntInMinor');
    transAmntExMinor = assertMinorUnits(input.transAmntExMinor, 'transAmntExMinor');
    vatOfAmountPair(transAmntInMinor, transAmntExMinor, 'header');
  } else if (input.transAmntInMinor !== undefined || input.transAmntExMinor !== undefined) {
    throw new FinaliseError(
      'header-is-not-the-callers',
      'transAmntInMinor',
      `must be absent for a ${kind.transType}: the header is derived from the transaction being ` +
        'corrected, so a stated value could only agree with it or be wrong.',
    );
  }

  let lines: readonly AcceptedLine[] | undefined;
  if (kind.linesFromCaller) {
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new FinaliseError(
        'no-lines',
        'lines',
        'is empty. R-03 requires the nature of the goods on the record, and a sale with a total ' +
          'and nothing sold cannot state it.',
      );
    }
    lines = input.lines.map((line, index) =>
      acceptRecordedLine(line, `lines[${String(index)}]`, kind.lineAmntTp),
    );
    assertSequence(lines, 'lines');
  } else if (input.lines !== undefined) {
    throw new FinaliseError(
      'lines-are-not-the-callers',
      'lines',
      `must be absent for a ${kind.transType}: each line is built from the original line it ` +
        'reverses, so that its tax rule is the rule AS APPLIED and not one restated later (O-30).',
    );
  }

  if (!Array.isArray(input.payments)) {
    throw new FinaliseError('not-an-array', 'payments', `is ${describeValue(input.payments)}.`);
  }
  const payments = input.payments.map(acceptPayment);
  assertSequence(payments, 'payments');

  // *** Σ LINES MUST RECONCILE WITH THE SIGNED HEADER, EXACTLY. ***
  //
  // `render` takes the totals from the SIGNED HEADER and never re-sums the lines — deliberately,
  // because the header is what the OCES3 signature covers and a receipt total disagreeing with the
  // signed total would be the worst defect available (`render.ts:1335-1348`). Nothing tied the two
  // together, so a one-line sale of 100,00 under a header of 125,00 was signed, appended and
  // printed with a VAT block whose base contradicts the TOTAL two rows below it — permanently, on
  // an append-only row, and XSD-valid.
  //
  // EXACT on both, not a tolerance. This is not the per-line rounding question §7.11 answers: those
  // are the amounts as RECORDED, and a sum of recorded integers either equals the recorded header
  // or the document does not add up.
  //
  // ⚠️ Danish cash rounding DOES reach here, in one direction, and `docs/CONTRACT.md` §7.8 now says
  // which: rounding DOWN is a rounding TENDER, rounding UP is a rounding LINE. A tender is an
  // unsigned magnitude (P-D7), so rounding up would need a negative tender and cannot be one — it
  // raises the header, and both equalities then hold exactly. Cash rounding itself belongs to the
  // tender item (§1.4); what is settled here is only which encoding these two rules admit.
  //
  // ⚠️ The caller obligation this implies is stated in `docs/CONTRACT.md` §7.11: line amounts are
  // derived AT LINE LEVEL, never as a per-unit amount multiplied by a quantity.
  //
  // ⚠️ **Run HERE whenever the values exist, and AGAIN inside the transaction once a derived body
  // has been resolved.** Here is where a refusal costs no number; inside the transaction is the run
  // that cannot be skipped, because a correction's lines are not known until the journal is read.
  // `assertBodyReconciles` is the one implementation, called from both.
  if (transAmntInMinor !== undefined && transAmntExMinor !== undefined) {
    assertBodyReconciles(lines, payments, transAmntInMinor, transAmntExMinor);
  }

  if (input.startedAt !== null && input.startedAt !== undefined && Number.isNaN(input.startedAt.getTime())) {
    throw new FinaliseError('invalid-instant', 'startedAt', 'is an invalid Date.');
  }

  return {
    eventId: eventId as EventId,
    transId: transId as TransId,
    companyId: assertUuid(input.companyId, 'companyId'),
    cashRegisterId: assertUuid(input.cashRegisterId, 'cashRegisterId'),
    employeeId: requiredEmployeeId(input.employeeId),
    empId,
    occurredAt: input.occurredAt,
    transDate,
    transTime,
    currency: currency as CurrencyCode,
    transAmntInMinor,
    transAmntExMinor,
    trainingId: requiredFlag(input.trainingId, 'trainingId'),
    voidTransaction: requiredFlag(input.voidTransaction, 'voidTransaction'),
    startedAt: input.startedAt ?? null,
    lines,
    payments,
  };
}

// ---------------------------------------------------------------------------
// I-5 — company, register and chain segment
// ---------------------------------------------------------------------------

interface RegisterContext {
  readonly cvr: string;
  readonly sellerName: string;
  readonly locationName: string | undefined;
  readonly locationId: string;
  readonly registerId: string;
}

interface SegmentRow {
  readonly id: string;
  readonly signing_key_id: string;
  readonly seed_signature: string;
  readonly closed_at: Date | null;
}

async function readRegisterContext(
  tx: Db,
  companyId: string,
  cashRegisterId: string,
): Promise<RegisterContext> {
  const rows = await tx.query<{
    cvr: string;
    seller_name: string;
    register_id: string;
    location_id: string;
    location_name: string | null;
  }>(
    `SELECT c.cvr, c.name AS seller_name, r.register_id, r.location_id, l.name AS location_name
       FROM cash_register r
       JOIN company c ON c.id = r.company_id
       LEFT JOIN location l ON l.id = r.location_id
      WHERE r.id = $1 AND r.company_id = $2`,
    [cashRegisterId, companyId],
  );
  const row = rows[0];
  if (row === undefined) {
    throw new FinaliseError(
      'register-not-found',
      'cashRegisterId',
      `${cashRegisterId} is not a cash register of company ${companyId}.`,
    );
  }
  // ⚠️ AC-10, and the whole of O-2. `companyIdent` is `company.cvr`, read HERE, inside the
  // finalisation transaction — never a value derived from the certificate. The certificate
  // identifies US, the leverandør; `companyIdent` is the CAFÉ. Two values, two meanings, one
  // signature, and `COMPANY_IDENT_PATTERN` cannot tell them apart because both are 8 digits.
  assertSignedFieldSafe('companyIdent', row.cvr);
  assertSignedFieldSafe('registerId', row.register_id);
  return {
    cvr: row.cvr,
    sellerName: row.seller_name,
    locationName: row.location_name ?? undefined,
    locationId: row.location_id,
    registerId: row.register_id,
  };
}

/**
 * **S-U2 (AC-11, D-458, D-461, D-465).** The attributed employee, checked inside the transaction.
 *
 * * Scoped by `company_id` in the WHERE clause, so another company's employee is answered exactly
 *   like a non-existent one: `employee-not-found`, with no hint that the id exists elsewhere.
 * * Active is judged at COMMIT time (D-465): a non-NULL `deactivated_at` refuses, whatever
 *   `occurredAt` says — a client-supplied instant must not let a deactivated employee back-date.
 * * `emp_id` must equal the signed `empId`. The message names neither value.
 * * No row lock (D-461): `FOR SHARE` would need UPDATE privilege, and a sale racing a deactivation
 *   is benign.
 *
 * ⚠️ Plain SQL on purpose: `src/core` does not import `src/staff`. Attribution is caller-asserted,
 * not authenticated, until the step-3 PIN design lands.
 */
async function assertEmployeeAttribution(
  tx: Db,
  companyId: string,
  employeeId: string,
  empId: string,
): Promise<void> {
  const rows = await tx.query<{ emp_id: string; deactivated_at: Date | null }>(
    'SELECT emp_id, deactivated_at FROM employee WHERE id = $1 AND company_id = $2',
    [employeeId, companyId],
  );
  const row = rows[0];
  if (row === undefined) {
    throw new FinaliseError(
      'employee-not-found',
      'employeeId',
      `${employeeId} is not an employee of company ${companyId}.`,
    );
  }
  if (row.deactivated_at !== null) {
    throw new FinaliseError(
      'employee-deactivated',
      'employeeId',
      `${employeeId} is deactivated; a deactivated employee cannot record a new transaction.`,
    );
  }
  if (row.emp_id !== empId) {
    throw new FinaliseError(
      'emp-id-mismatch',
      'empId',
      "does not equal the attributed employee's emp_id.",
    );
  }
}

/**
 * **O-1, O-25.** The register's chain segments, and the one open segment a finalisation may extend.
 *
 * Returns `undefined` when the register has none at all — the cold-start case, where step 3.5 opens
 * the first one seeded with the literal `'0'` (AC-6).
 *
 * ⚠️ **U16 is not ours to resolve.** Whether a certificate rotation continues the chain or re-seeds
 * it is open, so this function refuses every state that would require an answer: more than one open
 * segment, and segments that exist but are all closed. Neither is reseeded, neither is guessed.
 *
 * ⚠️ **The literal-`0` head is enforced by the WRITER** (O-1, D-55 (1)). `walkChain` accepts a
 * non-`0` seed — it has to, because a continuation segment legitimately seeds with its predecessor's
 * last signature — so U-2 cannot enforce AC-6 and this is the only place that can.
 */
async function resolveOpenSegment(
  tx: Db,
  companyId: string,
  cashRegisterId: string,
): Promise<SegmentRow | undefined> {
  const segments = await tx.query<SegmentRow>(
    `SELECT id, signing_key_id, seed_signature, closed_at
       FROM chain_segment
      WHERE company_id = $1 AND cash_register_id = $2
      ORDER BY opened_at ASC, id ASC`,
    [companyId, cashRegisterId],
  );
  if (segments.length === 0) return undefined;

  const first = segments[0]!;
  if (first.seed_signature !== CHAIN_HEAD_SEED) {
    throw new FinaliseError(
      'first-segment-not-seeded-zero',
      'chainSegment',
      `the register's first chain segment ${first.id} is seeded ` +
        `${JSON.stringify(first.seed_signature)}, not the literal ${JSON.stringify(CHAIN_HEAD_SEED)} ` +
        'AC-6 requires. walkChain accepts any seed, so nothing downstream would report it.',
    );
  }

  const open = segments.filter((segment) => segment.closed_at === null);
  if (open.length === 0) {
    throw new FinaliseError(
      'no-open-chain-segment',
      'chainSegment',
      `the register has ${String(segments.length)} chain segment(s) and every one is closed. ` +
        'Re-seeding a register that has already chained is U16 (certificate rotation), which 2b ' +
        'does not resolve, so this refuses rather than opening a second head.',
    );
  }
  if (open.length > 1) {
    throw new FinaliseError(
      'many-open-chain-segments',
      'chainSegment',
      `the register has ${String(open.length)} OPEN chain segments (${open.map((s) => s.id).join(', ')}); ` +
        'exactly one may be open, and which of two is the real chain is not a question ' +
        'finalisation may answer.',
    );
  }
  return open[0];
}

// ---------------------------------------------------------------------------
// The entry point
// ---------------------------------------------------------------------------

/**
 * Records a complete sale: one event, one signed and chained journal row, its lines, its tenders and
 * its rendered receipt, in **one** transaction, in the frozen order.
 *
 * Idempotent on `eventId` (AC-2, C3). A client that retries after a lost response gets the existing
 * transaction back and **burns no consecutive number** (O-27) — the pre-check at I-4 runs before
 * `allocate`, and every append below carries `ON CONFLICT … DO NOTHING` because it goes through
 * `src/journal/repository.ts` (P-D9, D-20).
 */
export async function finaliseSale(
  db: Db,
  deps: FinaliseDeps,
  input: FinaliseSaleInput,
): Promise<FinalisationResult> {
  // `db: Db`, unchanged since U-4b: a SALE never takes F-4's rollback-and-replay path (it has no
  // `resolveBody`), so it does not need to own its transaction and may join a caller's.
  return recordOn(db, deps, input, SALE);
}

/**
 * **The guarded entry to the frozen order** for U-4d's two corrections. It checks that the kind was
 * issued (F-2) and that `db` is a root driver (F-6), then runs the shared body `recordOn` — the one
 * implementation of the order. `finaliseSale` calls `recordOn` directly with {@link TransactionKind}
 * `SALE` and skips both checks, neither of which applies to a `SALE`.
 *
 * ⚠️ **Not a public entry point, and not in CONTRACT's export list.** Callers use `finaliseSale` or
 * `src/core/correction.ts`'s `recordCorrection`; this is exported because those two live in
 * different modules and the order must not be copied into the second one. A new kind is a
 * {@link TransactionKind}, never a second implementation of the steps below — and any kind other
 * than `SALE` must have been issued by `src/core/correction.ts` (F-2), or it is refused here before
 * a connection is taken.
 *
 * ⚠️ **`db` is a `DbDriver` — a ROOT driver, never a transaction handle** (U-4d round-2 review F-6).
 * F-4's under-the-lock replay rolls the counter bump back by THROWING out of `db.transaction`. That
 * only rolls anything back if this call OWNS the transaction. Both drivers' `transaction()` on a
 * transaction handle JOINS the enclosing one (`src/db/postgres.ts`, `src/db/pglite.ts`, P-D6), so via
 * a joined handle the throw would be caught here, `replayed: true` returned, and the caller's outer
 * COMMIT would keep `allocate`'s bump with no row behind it — a gap in the consecutive series
 * (momsbekendtgørelsen § 64). A transaction handle has no `close`, so it does not type-check here;
 * the runtime check below is the belt for a caller that builds or casts past the compiler.
 */
export async function recordTransaction(
  db: DbDriver,
  deps: FinaliseDeps,
  input: RecordTransactionInput,
  kind: TransactionKind,
): Promise<FinalisationResult> {
  if (kind !== SALE && !issuedKinds.has(kind)) {
    throw new FinaliseError(
      'transaction-kind-not-issued',
      'kind',
      `${describeValue((kind as { transType?: unknown } | null)?.transType)} is not a kind this ` +
        'module recognises. A correction is recorded through recordCorrection, which enforces §7 ' +
        'R-11 and tenant isolation; a hand-built kind would skip both.',
    );
  }
  // U-A4a (§4.3, review S4): FAIL CLOSED for EVERY kind passed to `recordTransaction` (it is the entry for
  // non-SALE kinds only; `finaliseSale` does not come through here), before a connection is taken — so a future kind
  // cannot forget the gate. SALE passed here can never succeed: `authorityAtIngress` then refuses a grant on a plain
  // SALE. Genuineness and binding are checked in `recordOn`.
  if ((input as Partial<RecordTransactionInput> | null)?.authority === undefined) {
    throw new FinaliseError(
      'authority-required',
      'authority',
      `a ${describeValue(kind.transType)} needs a manager's AuthorityGrant (AUTH-DESIGN §4.3).`,
    );
  }
  if (typeof (db as Partial<DbDriver> | null)?.close !== 'function') {
    throw new FinaliseError(
      'record-needs-a-root-driver',
      'db',
      'is not a root DbDriver. A correction must own its transaction: on a joined transaction ' +
        'handle a replay after a lost race could not roll back its consecutive number, and the ' +
        "caller's commit would leave a gap in the series (F-6).",
    );
  }
  return recordOn(db, deps, input, kind);
}

/** The body shared by `finaliseSale` (any `Db`) and `recordTransaction` (a root `DbDriver`). */
async function recordOn(
  db: Db,
  deps: FinaliseDeps,
  input: RecordTransactionInput,
  kind: TransactionKind,
): Promise<FinalisationResult> {
  // I-1 + I-2. Outside the transaction on purpose: a refusal here costs no connection, no lock and
  // no number.
  const sale = accept(input, kind);
  const transType = assertTransType(kind.transType);
  // U-A4a ingress: genuine, and bound to exactly this write. No DB, no expiry (that is A-1's).
  const grant = authorityAtIngress(input.authority, sale, kind);

  try {
    return await finaliseInTransaction(db, deps, sale, kind, transType, grant);
  } catch (error) {
    // F-4: a concurrent submission of the SAME event won the counter lock first. The work done
    // under the lock is rolled back — so no number is burnt — and the recorded transaction is
    // returned exactly as a sequential retry would have received it. **Only because `db` is a root
    // driver here** (F-6): the sentinel is thrown only for a kind with `resolveBody`, and those
    // arrive only through `recordTransaction`, which refuses anything but a `DbDriver`.
    if (error instanceof RecordedByConcurrentSubmission) return error.result;
    throw error;
  }
}

/**
 * **F-4.** Thrown from inside the finalisation transaction when the post-`allocate` re-read finds
 * that a concurrent submission of the same `eventId` committed first. Throwing (rather than
 * returning) is what rolls back the counter bump, so the series stays gap-free (P-D6).
 */
class RecordedByConcurrentSubmission extends Error {
  constructor(readonly result: FinalisationResult) {
    super('recorded by a concurrent submission of the same event');
  }
}

/**
 * **I-4's answer when the event is already recorded** — shared by the pre-check (before `allocate`)
 * and, for a kind with `resolveBody`, the re-read under the lock (F-4).
 *
 * Refuses, rather than replays, when the stored row is not the transaction this call describes:
 * another tenant's (below), or — F-4 — a different KIND or a different CORRECTED TRANSACTION under the
 * same event id. Without that second refusal a till retrying "refund sale 7" with an event id already
 * spent on "cancel sale 5" would be told `replayed: true` for a refund that never happened.
 */
async function replayRecorded(
  tx: Db,
  existing: JournalTransactionRow,
  sale: AcceptedTransaction,
  kind: TransactionKind,
): Promise<FinalisationResult> {
  // ⚠️ *** THE LOOKUP IS NOT TENANT-SCOPED, AND THAT IS WHY THIS CHECK EXISTS. ***
  // `readTransactionByEventId` is `WHERE event_id = $1` with no company predicate
  // (`repository.ts:412`) — correctly, because `journal_transaction.event_id` is UNIQUE
  // **globally**, not per company. So a caller asking about an event id that belongs to
  // somebody else gets somebody else's row, and without this the function would hand back
  // their `signed_message`, their signature, their `nr`, their printable receipt bytes and the
  // `receiptContext` snapshot naming their CVR, their company and their location — with
  // `replayed: true` and no error at all.
  //
  // Not hypothetical on a fleet of tills: a cloned device configuration, a restored dump, a
  // seeded fixture, or any client id generator that is not genuinely random collides across
  // tenants. One café's statutory record would be readable, and printable, from another's.
  //
  // *** REFUSED, NOT FALLEN THROUGH. *** Continuing to a fresh finalisation would be worse:
  // the event id is genuinely taken, so the append would fail at 5a having already drawn a
  // number. The refusal names neither the owner nor anything else about the row.
  if (
    existing.company_id !== sale.companyId ||
    existing.cash_register_id !== sale.cashRegisterId
  ) {
    throw new FinaliseError(
      'event-id-belongs-to-another-transaction',
      'eventId',
      `${sale.eventId} is already recorded against a different company or cash register. The ` +
        'event id is a GLOBAL dedup key, so this is not a retry of the submitted sale, and ' +
        'nothing about the existing record is returned.',
    );
  }
  // F-4. Same tenant, but not the same transaction: a different kind, or a correction of a
  // different original. The event id is spent; replaying would report success for something that
  // was never recorded.
  if (
    existing.trans_type !== kind.transType ||
    existing.corrects_transaction_id !== (kind.correction?.correctsTransactionId ?? null)
  ) {
    throw new FinaliseError(
      'event-id-reused-for-a-different-transaction',
      'eventId',
      `${sale.eventId} is already recorded as a ${existing.trans_type}` +
        (existing.corrects_transaction_id === null
          ? ''
          : ` correcting ${existing.corrects_transaction_id}`) +
        `, but this call describes a ${kind.transType}` +
        (kind.correction === undefined
          ? ''
          : ` correcting ${kind.correction.correctsTransactionId}`) +
        '. It is not a retry of the recorded transaction, so it is refused rather than replayed.',
    );
  }
  const stored =
    existing.receipt_renderer_version === null
      ? undefined
      : await readRenderedReceipt(tx, existing.id, existing.receipt_renderer_version);
  const recorded = (
    await tx.query<{ payload: unknown; schema_version: number }>(
      'SELECT payload, schema_version FROM journal_event WHERE event_id = $1',
      [sale.eventId],
    )
  )[0];
  const payload = assertTransactionPayload(recorded?.payload, 'payload');
  if (payload.schemaVersion !== recorded?.schema_version) {
    // D-430 (6): the same check replay's `prepare` makes — the row and its payload must agree on
    // the version, or the retry would hand back a record the store cannot vouch for.
    throw new FinaliseError(
      'schema-version-mismatch',
      'eventId',
      `${sale.eventId} is recorded with journal_event.schema_version ` +
        `${String(recorded?.schema_version)} but its payload says schemaVersion ` +
        `${String(payload.schemaVersion)}.`,
    );
  }
  return {
    transactionId: existing.id,
    eventId: sale.eventId,
    transId: existing.trans_id as TransId,
    nr: asConsecutiveNumber(existing.nr),
    transType: existing.trans_type,
    transDate: existing.trans_date,
    transTime: existing.trans_time,
    signature: existing.signature,
    previousSignature: existing.previous_signature,
    signedMessage: existing.signed_message,
    signingKeyId: existing.signing_key_id,
    chainSegmentId: existing.chain_segment_id,
    payload,
    receipt:
      stored === undefined || existing.receipt_digest === null
        ? undefined
        : {
            bytes: stored.bytes,
            contentType: stored.contentType,
            rendererVersion: stored.rendererVersion,
            digest: existing.receipt_digest,
          },
    replayed: true,
  } satisfies FinalisationResult;
}

async function finaliseInTransaction(
  db: Db,
  deps: FinaliseDeps,
  sale: AcceptedTransaction,
  kind: TransactionKind,
  transType: string,
  grant: AuthorityGrantSnapshot | undefined,
): Promise<FinalisationResult> {
  return db.transaction(async (raw) => {
    // Every statement this function issues itself is checked by the same runtime guard that
    // protects the repository (U-1). The repository re-wraps what it is handed, so this is belt and
    // braces — and it is what makes `no-update-statement-issued-during-finalisation` a property of
    // the code rather than of a test's spy.
    const tx = appendOnly(raw);

    // -- I-4. Idempotency. NO ALLOCATION, NO SIGNING. ----------------------------------------
    const existing = await readTransactionByEventId(tx, sale.eventId);
    if (existing !== undefined) return replayRecorded(tx, existing, sale, kind);

    // -- I-5. Company and register. Everything that can REFUSE still precedes allocation. -----
    const context = await readRegisterContext(tx, sale.companyId, sale.cashRegisterId);
    // S-U2 (AC-11). One read, still before `allocate`, so a refusal burns no number. I-4 above
    // already answered a retry of a recorded sale, so history is never re-judged (AC-12).
    await assertEmployeeAttribution(tx, sale.companyId, sale.employeeId, sale.empId);

    // -- 1. Allocate. EXACTLY ONCE (O-4). Takes the per-CVR counter row lock. -----------------
    const nr = await deps.allocator.allocate(tx, sale.companyId);

    // -- 1.4 (U-4d review F-4). Re-read the event UNDER THE LOCK, for a kind that reads history. --
    //
    // I-4 ran before the lock, so two concurrent submissions of the SAME correction both pass it;
    // the loser then waits here for the winner to commit. Without this re-read it would go on to
    // `resolveBody`, see the winner as a prior correction, and be REFUSED
    // (`original-already-fully-cancelled`, or the cumulative cap) — a till told its refund failed
    // when it succeeded. Under READ COMMITTED this statement sees the winner's committed row. The
    // throw rolls the counter bump back, so no number is burnt, and `recordTransaction` returns the
    // recorded correction with `replayed: true`.
    //
    // A `SALE` has no `resolveBody` and keeps U-4b's behaviour exactly: the loser of a same-event
    // race fails at 5a with `duplicate-append`, and `finalise-order-is-fixed`'s SQL is unchanged.
    if (kind.resolveBody !== undefined) {
      const raced = await readTransactionByEventId(tx, sale.eventId);
      if (raced !== undefined) {
        throw new RecordedByConcurrentSubmission(await replayRecorded(tx, raced, sale, kind));
      }
    }

    // -- 1.5 (U-4d). Resolve whatever the kind derives from the journal, UNDER THE LOCK. ------
    //
    // For a `SALE` this is a no-op and issues no statement, so `finalise-order-is-fixed`'s recorded
    // SQL is unchanged. For a correction it is where the whole of §7 R-11 is enforced and where the
    // original's lines — and their tax rules, verbatim (O-30) — are read.
    //
    // ⚠️ **Under the lock, and that is load-bearing rather than convenient.** See the note on
    // `TransactionKind.resolveBody`: a cumulative refund cap read before `allocate` lets two
    // concurrent partial refunds of one sale each see an empty history and both pass.
    const body: ResolvedBody =
      kind.resolveBody === undefined
        ? {
            // `linesFromCaller`/`headerFromCaller` are both true whenever `resolveBody` is absent —
            // asserted rather than assumed, because a kind that got this wrong would otherwise
            // finalise a transaction with no lines and a zero header.
            lines: required(sale.lines, 'lines', kind),
            transAmntInMinor: required(sale.transAmntInMinor, 'transAmntInMinor', kind),
            transAmntExMinor: required(sale.transAmntExMinor, 'transAmntExMinor', kind),
          }
        : await kind.resolveBody(tx, {
            companyId: sale.companyId,
            cashRegisterId: sale.cashRegisterId,
            currency: sale.currency,
            trainingId: sale.trainingId,
            voidTransaction: sale.voidTransaction,
            payments: sale.payments,
            transAmntInMinor: sale.transAmntInMinor,
            transAmntExMinor: sale.transAmntExMinor,
          });

    // The run that cannot be skipped. At ingress the same three equalities were checked for every
    // value the caller supplied; this is the one that sees a derived body.
    assertBodyReconciles(body.lines, sale.payments, body.transAmntInMinor, body.transAmntExMinor);
    vatOfAmountPair(body.transAmntInMinor, body.transAmntExMinor, 'header');

    // -- A-1 (U-A4a, AUTH-DESIGN §4.3). Spend the grant: after I-4 (a retry replays before a grant is
    // checked or burnt, review S6), after `allocate` (serialised), after the policy reads (a refused
    // correction issues no INSERT). The approval event rolls back with everything else on any later
    // refusal, so a refused refund leaves no approval and no number gap. No-op for a plain SALE.
    if (grant !== undefined) await spendAuthority(tx, deps, grant, context.locationId);

    // The chain segment and its tip, read AFTER the lock — see the module note. For a register's
    // first segment the predecessor is the literal '0' by definition, so there is nothing to read
    // (O-1): the head is what the WRITER puts there, not what a walk reports.
    const segment = await resolveOpenSegment(tx, sale.companyId, sale.cashRegisterId);
    const previousSignature =
      segment === undefined ? CHAIN_HEAD_SEED : await chainTipSignature(tx, segment.id);

    // -- 2. Format. `canonical.ts` is untouched and signs this string verbatim. ---------------
    const signedMessage = canonicalMessage({
      previousSignature,
      nr,
      transId: sale.transId,
      transType,
      transDate: sale.transDate,
      transTime: sale.transTime,
      empId: sale.empId,
      transAmntIn: body.transAmntInMinor,
      transAmntEx: body.transAmntExMinor,
      registerId: context.registerId,
      companyIdent: context.cvr,
    });

    // -- 3. Sign, and BIND THE KEY (O-22). ---------------------------------------------------
    const signer = deps.signerFor(tx);
    // ⚠️ **O-22, AND THE WHOLE OF IT IS THE `byId` READ.** `currentKeyId` and `sign` each call
    // `resolveCurrent` SEPARATELY (`dev-key-driver.ts:249-256`), so a rotation landing between them
    // records one key against a signature made by another — and the row is append-only, so that
    // signature is unverifiable forever.
    //
    // The binding is made by reading back the key the ROW WILL NAME, by id, and holding the
    // signature to it. There is no window to reason about: the version must be the one that signed,
    // and the certificate the signature is verified against is that key's own. See the note on
    // `FinalisationSigner.byId` for the bracketing argument this replaced and why it did not hold.
    const signingKeyId = await signer.currentKeyId(sale.companyId, sale.cashRegisterId);
    const issued = await signer.sign(sale.companyId, sale.cashRegisterId, signedMessage);
    const recorded = await signer.byId(signingKeyId);
    if (recorded.keyVersion !== issued.keyVersion) {
      throw new FinaliseError(
        'rotation-during-finalisation',
        'signingKey',
        `the key this transaction would record (${signingKeyId}) is version ` +
          `${JSON.stringify(recorded.keyVersion)}, but the signature was made with ` +
          `${JSON.stringify(issued.keyVersion)}. A rotation landed mid-finalisation; recording the ` +
          'wrong key id against a signature makes it unverifiable forever, in an append-only ' +
          'journal. Retry the whole transaction.',
      );
    }
    // Runs BEFORE append (§2.1 step 3), so an unverifiable signature can never be persisted (O-22).
    // Verified against the certificate of the key the ROW NAMES — the exact re-verification an
    // auditor performs in year four — rather than against a separately resolved one, which is what
    // makes "the recorded key is the key that signed" a checked fact instead of an inference.
    if (!verifyAgainstCertificate(signedMessage, issued.signature, recorded.certificatePem)) {
      throw new FinaliseError(
        'unverifiable-signature',
        'signature',
        `does not verify against the certificate of signing key ${signingKeyId}, which is the key ` +
          'this row would name. It would be unverifiable forever: the row is append-only and ' +
          'cannot be re-signed.',
      );
    }

    // -- 3.5. Open the register's FIRST chain segment, seeded with the literal '0' (O-1). -----
    let chainSegmentId: string;
    if (segment === undefined) {
      chainSegmentId = randomUUID();
      // ⚠️ `ON CONFLICT DO NOTHING` **and the `inserted` check**, for the same reason every append
      // in `src/journal/repository.ts` carries both (CONTRACT §3.4, D-20). This is the one raw
      // `INSERT` in `src/core` — `chain_segment` is master data, not a protected journal table, so
      // the repository does not own it — and until now it had neither.
      //
      // It is safe *today* only because `allocate` has already taken the per-CVR counter row lock,
      // which serialises every finalisation under one CVR, so two writers cannot reach this line
      // for the same register at once. That is a real guarantee, but it is a guarantee held
      // somewhere else, by a line of code that exists for a different reason. If the numbering
      // strategy is ever swapped behind its port (U7, offline finalisation, Milestone 3), the lock
      // goes and this becomes a bare racing INSERT with a duplicate-key error at the till.
      //
      // The conflict target is the PRIMARY KEY, which is a freshly minted uuid, so `DO NOTHING`
      // cannot silently swallow a real second segment — a collision here would mean the uuid
      // repeated, and `inserted: false` turns that into a named refusal rather than a row that
      // quietly is not there. Costs one clause and one branch.
      const segmentAppend = await tx.query<{ id: string }>(
        `INSERT INTO chain_segment
             (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [
          chainSegmentId,
          sale.companyId,
          sale.cashRegisterId,
          signingKeyId,
          CHAIN_HEAD_SEED,
          deps.now().toISOString(),
        ],
      );
      assertInserted({ inserted: segmentAppend.length > 0 }, 'chain_segment', chainSegmentId);
    } else {
      chainSegmentId = segment.id;
      if (segment.signing_key_id !== signingKeyId) {
        // AC-11: the segment names the key its links are signed with. A finalisation resolving a
        // different key is a rotation, and whether that continues the chain or opens a new segment
        // is U16 — which 2b does not answer, so it refuses rather than chaining under the wrong key.
        throw new FinaliseError(
          'signing-key-not-on-segment',
          'signingKey',
          `the open chain segment ${segment.id} names key ${segment.signing_key_id}, but this ` +
            `finalisation resolved ${signingKeyId}. Certificate rotation is U16 and is not 2b's ` +
            'to resolve.',
        );
      }
    }

    // -- 4. Render. Signed data that has NOT been inserted (D-14, D-46). ---------------------
    const core: TransactionPayloadCore = assertTransactionPayloadCore({
      schemaVersion: TRANSACTION_PAYLOAD_SCHEMA_VERSION,
      // `journal_transaction.id` IS the event id. Deterministic, so a replay writes the same key;
      // `journal_transaction.event_id` is UNIQUE anyway, and a random id here would be a
      // server-generated value AC-2 forbids being load-bearing.
      transactionId: sale.eventId,
      eventId: sale.eventId,
      transId: sale.transId,
      nr,
      transType,
      transDate: sale.transDate,
      transTime: sale.transTime,
      occurredAt: sale.occurredAt.toISOString(),
      empId: sale.empId,
      currency: sale.currency,
      amntTp: kind.amntTp,
      transAmntInMinor: minorUnitsToText(body.transAmntInMinor, 'transAmntInMinor'),
      transAmntExMinor: minorUnitsToText(body.transAmntExMinor, 'transAmntExMinor'),
      voidTransaction: sale.voidTransaction,
      trainingId: sale.trainingId,
      // C-05 — a PRODUCT decision (§7.3), and the three keys are absent on a sale rather than null:
      // payload v1 admits exactly one spelling of absence (§7.7).
      ...(kind.correction === undefined
        ? {}
        : {
            correctionKind: kind.correction.correctionKind,
            correctsTransactionId: kind.correction.correctsTransactionId,
            ...(body.correctsTransactionNr === undefined
              ? {}
              : { correctsTransactionNr: body.correctsTransactionNr }),
          }),
      signature: issued.signature,
      previousSignature,
      signedMessage,
      signingKeyId,
      chainSegmentId,
      // O-32: a SNAPSHOT, so a later rename cannot change a re-derived receipt.
      receiptContext: {
        cvr: context.cvr,
        sellerName: context.sellerName,
        ...(context.locationName === undefined ? {} : { locationName: context.locationName }),
        registerId: context.registerId,
      },
      lines: body.lines.map(
        (line): FinalisedLineV2 => ({
          nr: line.nr,
          lineId: line.lineId,
          lineType: line.lineType,
          ...(line.description === undefined ? {} : { description: line.description }),
          amntTp: line.amntTp,
          lineAmntInMinor: minorUnitsToText(line.lineAmntInMinor, `lines[${line.nr}].lineAmntInMinor`),
          lineAmntExMinor: minorUnitsToText(line.lineAmntExMinor, `lines[${line.nr}].lineAmntExMinor`),
          ...(line.qnt === undefined ? {} : { qnt: line.qnt }),
          ...(line.artId === undefined ? {} : { artId: line.artId }),
          taxRule: line.taxRule,
          // Payload v2 (U-K6): present only when stated — one spelling of absence (§7.7).
          ...(line.artGroupId === undefined ? {} : { artGroupId: line.artGroupId }),
          ...(line.ppu === undefined ? {} : { ppu: line.ppu }),
        }),
      ),
      payments: sale.payments.map(
        (payment): FinalisedPaymentV1 => ({
          nr: payment.nr,
          paymentType: payment.paymentType,
          ...(payment.saftPredefinedBasicId === undefined
            ? {}
            : { saftPredefinedBasicId: payment.saftPredefinedBasicId }),
          amountMinor: minorUnitsToText(payment.amountMinor, `payments[${payment.nr}].amountMinor`),
          empId: payment.empId,
          ...(payment.curCode === undefined ? {} : { curCode: payment.curCode }),
          ...(payment.exchRt === undefined ? {} : { exchRt: payment.exchRt }),
          ...(payment.digitalPaymentRef === undefined
            ? {}
            : { digitalPaymentRef: payment.digitalPaymentRef }),
          ...(payment.label === undefined ? {} : { label: payment.label }),
        }),
      ),
    });

    const rendered = render(receiptSourceFromPayload(core));

    const payload = assertTransactionPayload({
      ...core,
      receiptDigest: rendered.digest,
      receiptRendererVersion: rendered.rendererVersion,
    });

    // -- 5a. The event. FIRST, because `journal_transaction.event_id` is a foreign key. -------
    const eventAppend = await append(tx, {
      eventId: sale.eventId,
      companyId: sale.companyId,
      locationId: context.locationId,
      cashRegisterId: sale.cashRegisterId,
      employeeId: sale.employeeId,
      eventType: kind.eventType,
      occurredAt: sale.occurredAt,
      payload,
      schemaVersion: TRANSACTION_PAYLOAD_SCHEMA_VERSION,
      // F-9 / O-20: `saft_event_type` is mandatory in SAF-T and U-4 is the unit that writes events,
      // so U-4 populates it — with the event type verbatim, which is what a free
      // `IdentificationString36` holds. `saft_predefined_basic_id` stays NULL: the 13xxx domain is
      // U-6's and D-74's `13xxx` proposal is NOT landed. No code may be inferred.
      saftEventType: kind.eventType,
      saftPredefinedBasicId: null,
    });
    assertInserted(eventAppend, 'journal_event', sale.eventId);

    // -- 5b. The journal row, CARRYING the digest and the renderer version (D-14, D-76). ------
    const transactionAppend = await appendTransaction(tx, {
      id: payload.transactionId,
      eventId: sale.eventId,
      companyId: sale.companyId,
      cashRegisterId: sale.cashRegisterId,
      nr,
      transId: sale.transId,
      transType,
      transDate: sale.transDate,
      transTime: sale.transTime,
      empId: sale.empId,
      transAmntInMinor: body.transAmntInMinor,
      transAmntExMinor: body.transAmntExMinor,
      currency: sale.currency,
      amntTp: kind.amntTp,
      signature: issued.signature,
      previousSignature,
      signedMessage,
      signingKeyId,
      chainSegmentId,
      finalisedAt: deps.now(),
      voidTransaction: sale.voidTransaction,
      trainingId: sale.trainingId,
      // O-20: NOT a value U-4 may invent. Item 16 emits the `basics` rows the pointer resolves to.
      saftPredefinedBasicId: null,
      receiptDigest: rendered.digest,
      receiptRendererVersion: rendered.rendererVersion,
      startedAt: sale.startedAt,
      // C-05, a PRODUCT decision (§7.3). `0001`'s CHECK pairs the two columns, so they go in
      // together or not at all — which is exactly what `TransactionKind.correction` carries.
      correctsTransactionId: kind.correction?.correctsTransactionId ?? null,
      correctionKind: kind.correction?.correctionKind ?? null,
    });
    assertInserted(transactionAppend, 'journal_transaction', payload.transactionId);

    // -- 5c. Lines and tenders. -------------------------------------------------------------
    for (const line of payload.lines) {
      const result = await appendTransactionLine(tx, {
        // Caller-minted, and NOT required to be deterministic: the conflict target is the business
        // key `(transaction_id, nr)` since `0002` §2 / D-21, so a replay minting a fresh uuid
        // no-ops rather than duplicating the line.
        id: randomUUID(),
        transactionId: payload.transactionId,
        nr: line.nr,
        lineId: line.lineId,
        lineType: line.lineType,
        lineAmntInMinor: BigInt(line.lineAmntInMinor),
        lineAmntExMinor: BigInt(line.lineAmntExMinor),
        amntTp: line.amntTp,
        artId: line.artId ?? null,
        description: line.description ?? null,
        qnt: line.qnt ?? null,
        taxRule: line.taxRule,
        // `0011` (U-K6). Read off the VALIDATED payload, like every other column here, so the
        // columns and the payload cannot disagree. A v1 line has neither key and writes NULL.
        artGroupId: ('artGroupId' in line ? line.artGroupId : undefined) ?? null,
        ppu: ('ppu' in line ? line.ppu : undefined) ?? null,
      });
      assertInserted(result, 'transaction_line', `${payload.transactionId}/${line.nr}`);
    }

    for (const tender of payload.payments) {
      const result = await appendTransactionPayment(tx, {
        id: randomUUID(),
        transactionId: payload.transactionId,
        nr: tender.nr,
        paymentType: tender.paymentType as PaymentType,
        saftPredefinedBasicId: tender.saftPredefinedBasicId ?? null,
        amountMinor: BigInt(tender.amountMinor),
        empId: tender.empId,
        curCode: tender.curCode ?? null,
        exchRt: tender.exchRt ?? null,
        digitalPaymentRef: tender.digitalPaymentRef ?? null,
      });
      assertInserted(result, 'transaction_payment', `${payload.transactionId}/${tender.nr}`);
    }

    // -- 6. The rendered document. AFTER 5b, because of the foreign key (§7.4). --------------
    const receiptAppend = await appendRenderedReceipt(tx, {
      id: randomUUID(),
      transactionId: payload.transactionId,
      rendered,
    });
    assertInserted(receiptAppend, 'rendered_receipt', payload.transactionId);

    // -- 7. Project. **U-4c**, and it belongs HERE, inside this transaction (§7 R-7, P-D4). ---
    //
    // ⚠️ THE SAME FUNCTION `src/core/replay.ts` CALLS, with the same argument derived from the same
    // payload. That is what makes AC-2's "byte-identical" a property of the code rather than of two
    // code paths staying in step — and it is why `projectionSubjectFromPayload` takes the payload
    // and not the `AcceptedSale` this function happens to have in scope.
    //
    // It runs LAST because it recomputes each affected key from the journal rows (§7 R-7), which
    // means the rows must already be there. Inside this transaction, so a rolled-back finalisation
    // leaves no projection movement behind either.
    //
    // ⚠️ Called for a TRAINING or VOIDED sale too. Those rows are excluded by the recomputation, not
    // by skipping the call — see the note on `projectTransaction`.
    await projectTransaction(
      tx,
      projectionSubjectFromPayload(payload, {
        companyId: sale.companyId,
        cashRegisterId: sale.cashRegisterId,
      }),
    );

    return {
      transactionId: payload.transactionId,
      eventId: sale.eventId,
      transId: sale.transId,
      nr,
      transType,
      transDate: sale.transDate,
      transTime: sale.transTime,
      signature: issued.signature,
      previousSignature,
      signedMessage,
      signingKeyId,
      chainSegmentId,
      payload,
      receipt: rendered,
      replayed: false,
    } satisfies FinalisationResult;
  });
}

// ---------------------------------------------------------------------------
// U-A4a — the authority gate (AUTH-DESIGN §4.3, D-473)
// ---------------------------------------------------------------------------

const AUTHORITY_APPROVED = 'authority.approved' satisfies EventType;

/**
 * **Ingress (no DB).** Required for every non-SALE kind and for a void; refused on a plain SALE (nothing
 * there consumes a grant, and ignoring one would hide a wiring error). Genuine (issued in this process),
 * the action of this kind, the same company, register, event, bind and requester. Expiry is NOT checked
 * here: an idempotent retry with an expired grant must still reach I-4's replay (review S6). Refusals name
 * codes, fields and ids only; a grant carries no PIN, so none can be echoed.
 */
function authorityAtIngress(
  raw: AuthorityGrant | undefined,
  sale: AcceptedTransaction,
  kind: TransactionKind,
): AuthorityGrantSnapshot | undefined {
  if (raw === undefined) {
    if (kind === SALE && !sale.voidTransaction) return undefined;
    throw new FinaliseError(
      'authority-required',
      'authority',
      `a ${kind.transType}${sale.voidTransaction ? ' void' : ''} needs a manager's AuthorityGrant.`,
    );
  }
  const grant = snapshotOf(raw);
  if (grant === undefined) {
    throw new FinaliseError('authority-grant-not-issued', 'authority', 'is not a grant issued by authoriseAction in this process.');
  }
  const expected: { readonly action: string; readonly bind: Readonly<Record<string, string>> } | undefined =
    kind.correction !== undefined
      ? {
          action: `correction.${kind.correction.correctionKind}`,
          bind: { correctsTransactionId: kind.correction.correctsTransactionId.toLowerCase() },
        }
      : kind === SALE && sale.voidTransaction
        ? { action: 'sale.void', bind: {} }
        : undefined;
  const mismatch = (field: string): FinaliseError =>
    new FinaliseError('authority-mismatch', `authority.${field}`, 'the grant does not authorise this write.');
  if (expected === undefined || grant.action !== expected.action) throw mismatch('action');
  if (grant.companyId !== sale.companyId) throw mismatch('companyId');
  if (grant.cashRegisterId !== sale.cashRegisterId) throw mismatch('cashRegisterId');
  if (grant.forEventId !== sale.eventId) throw mismatch('forEventId');
  const keys = Object.keys(grant.bind);
  if (keys.length !== Object.keys(expected.bind).length || keys.some((key) => grant.bind[key] !== expected.bind[key])) {
    throw mismatch('bind');
  }
  if (sale.employeeId === null || grant.requestedByEmployeeId !== sale.employeeId) throw mismatch('requestedByEmployeeId');
  return grant;
}

/**
 * **A-1, inside the transaction.** Not expired on the server clock (`deps.now()`); the approver re-read
 * `FOR SHARE` and still an active manager (revocation between approve and use wins, and a concurrent
 * demotion waits for this commit); then single use — the approval is appended with `event_id = grantId`,
 * and an existing row means the grant was spent. Payload v1 per AUTH-DESIGN §5; `employee_id` = approver.
 */
/** A grant `issuedAt` more than this ahead of the server clock is refused (D-507, D-736). */
const AUTHORITY_CLOCK_SKEW_MS = 5_000;

async function spendAuthority(
  tx: Db,
  deps: FinaliseDeps,
  grant: AuthorityGrantSnapshot,
  locationId: string | null,
): Promise<void> {
  const now = deps.now().getTime();
  if (!Number.isFinite(now) || now >= grant.expiresAtMs) {
    throw new FinaliseError('authority-grant-expired', 'authority', 'the grant has expired; the manager must approve again.');
  }
  // D-507 / D-736: a grant dated more than 5 s ahead of this server's clock was not issued by it.
  if (grant.issuedAtMs > now + AUTHORITY_CLOCK_SKEW_MS) {
    throw new FinaliseError('authority-grant-not-issued', 'authority', 'the grant is dated in the future; the manager must approve again.');
  }
  const [approver] = await tx.query<{ role: string; deactivated_at: unknown }>(
    'SELECT role, deactivated_at FROM employee WHERE id = $1 AND company_id = $2 FOR SHARE',
    [grant.approverEmployeeId, grant.companyId],
  );
  if (approver === undefined || approver.deactivated_at !== null || approver.role !== 'manager') {
    throw new FinaliseError(
      'authority-approver-revoked',
      'authority',
      `approver ${grant.approverEmployeeId} is no longer an active manager.`,
    );
  }
  const approval = await append(tx, {
    eventId: grant.grantId as EventId,
    companyId: grant.companyId,
    locationId,
    cashRegisterId: grant.cashRegisterId,
    employeeId: grant.approverEmployeeId,
    eventType: AUTHORITY_APPROVED,
    occurredAt: new Date(grant.issuedAtMs),
    payload: {
      action: grant.action,
      forEventId: grant.forEventId,
      requestedByEmployeeId: grant.requestedByEmployeeId,
      selfApproved: grant.selfApproved,
      bind: grant.bind,
    },
    schemaVersion: 1,
    // The pointer (the type name), never the 13999 code — that lives on its `basics` row (D-498).
    saftEventType: AUTHORITY_APPROVED,
    saftPredefinedBasicId: null,
  });
  if (!approval.inserted) {
    throw new FinaliseError('authority-grant-already-used', 'authority', `grant ${grant.grantId} has already been spent.`);
  }
}

/**
 * **O-27.** `inserted: false` means the row was already there under the same conflict key.
 *
 * Inside a fresh finalisation that is not a replay — I-4 already established the transaction does
 * not exist — so it means two writers raced past that check on the same `event_id`. Throwing rolls
 * the whole transaction back, **which returns the consecutive number** (P-D6): the loser of the race
 * burns nothing, and the series stays gap-free.
 */
/**
 * A kind with no `resolveBody` must take both its lines and its header from the caller, so `accept`
 * has already produced them. Checked rather than asserted with `!`: a kind declaring
 * `linesFromCaller: false` and supplying no `resolveBody` would otherwise finalise a transaction with
 * no lines and a zero header, signed, on an append-only row.
 */
function required<T>(value: T | undefined, field: string, kind: TransactionKind): T {
  if (value === undefined) {
    throw new FinaliseError(
      'kind-resolves-nothing',
      field,
      `is not supplied by the caller for ${kind.transType} and the kind has no resolveBody. That ` +
        'is a wiring defect in the kind, not a caller error.',
    );
  }
  return value;
}

function assertInserted(result: { readonly inserted: boolean }, table: string, key: string): void {
  if (!result.inserted) {
    throw new FinaliseError(
      'duplicate-append',
      table,
      `already holds ${key}; a concurrent finalisation of the same event won the race. Rolling ` +
        'back returns the consecutive number, so no gap appears in the series.',
    );
  }
}
