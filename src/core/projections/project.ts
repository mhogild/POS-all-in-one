/**
 * The three projections — item 2b, sub-unit **U-4c**. `U4-BRIEF.md` §7 **R-7**, §2.1 step **7**,
 * obligations **O-13** (projection half) and **O-31**.
 *
 * ===========================================================================
 *  ONE FUNCTION, CALLED FROM BOTH SIDES, AND IDEMPOTENT BY CONSTRUCTION
 * ===========================================================================
 *
 * §7 R-7 decides the semantics and this module implements exactly that, so there is nothing here to
 * choose at a call site:
 *
 *  * **Recompute, never accumulate.** Each affected projection key is recomputed **from the journal
 *    rows** — `INSERT … SELECT … GROUP BY … ON CONFLICT (pk) DO UPDATE SET` the recomputed values.
 *    The recomputation reads the same five protected tables an auditor would, inside the same
 *    transaction that has just appended to them.
 *  * **So incremental and replay share ONE function.** `src/core/finalise.ts` step 7 and
 *    `src/core/replay.ts` call this, with the same arguments derived from the same payload. AC-2's
 *    "byte-identical" is therefore a property of the code and not a coincidence two code paths
 *    maintain in parallel.
 *  * **And idempotency is STRUCTURAL.** Running this twice against unchanged journal rows writes the
 *    same values a second time. There is no `+= delta` anywhere, so there is no `inserted` gate to
 *    forget — which is the mutant **O-31** names (`replay-twice-…`, mutant M-P3 below).
 *
 * ---------------------------------------------------------------------------
 *  THE RULES, EACH FROM §7 R-7, EACH WITH THE ONE PLACE IT IS SPELLED
 * ---------------------------------------------------------------------------
 *
 *  * **`business_date` = `trans_date`.** Not a re-derivation from `occurred_at`: `trans_date` is the
 *    Europe/Copenhagen rendering that was **signed** (§7 R-4), produced once at finalisation, and
 *    CONTRACT §3.3 forbids ordering or grouping by a timestamp. `src/db/port.ts` forces `date`
 *    columns to be read as raw `YYYY-MM-DD` strings on both drivers, so the value never becomes a
 *    `Date` in a runner's local zone.
 *  * **Amounts are NET: `C` adds, `D` subtracts.** The amounts themselves are unsigned magnitudes
 *    (P-D7, §7.1) and the direction lives on `amnt_tp`, so the sign is applied here, in SQL, once.
 *  * **`training_id = true` and `void_transaction = true` rows are EXCLUDED from all three.**
 *    J-17: a training registration is not a sale, and a voided transaction is not takings. The
 *    filter is in the recomputation rather than at the call site, deliberately — see the note on
 *    {@link projectTransaction}.
 *
 * ---------------------------------------------------------------------------
 *  WHY AN UPSERT HERE IS NOT A JOURNAL MUTATION
 * ---------------------------------------------------------------------------
 *
 * `proj_register_day_totals`, `proj_tender_totals` and `proj_seller_totals` are **derived only** and
 * CONTRACT §7.5 names them as mutable. They are deliberately absent from
 * `JOURNAL_TABLES` in `src/journal/append-only.ts` — the five protected tables are the ones that
 * carry the record. So `DO UPDATE` is legal here and nowhere near a `journal_*` table, and
 * `projection-upserts-do-not-trip-the-append-only-guard` asserts the guard does not false-positive
 * on these statements rather than trusting this paragraph.
 *
 * **Nothing here reads a key, and nothing here signs** (ESCALATION §1).
 */
import type { Db } from '../../db/port';

/**
 * One `(payment_type, currency)` tender key a transaction touched.
 *
 * `currency` is the tender's OWN currency: `transaction_payment.cur_code` when it has one, and the
 * transaction's currency when it does not (`cur_code` NULL means "the transaction's own currency",
 * `TransactionPaymentInput.curCode` in `src/journal/repository.ts`). `amount_minor` is denominated
 * in that currency, so keying on anything else
 * would add kroner to euros inside one `total_minor`.
 */
export interface TenderKey {
  readonly paymentType: string;
  readonly currency: string;
}

/**
 * Every projection key one transaction affects — the argument both callers derive from payload v1.
 *
 * Derived from the **payload**, never from a second read of the row, so finalisation and replay
 * cannot disagree about which keys were touched. {@link projectionSubjectFromPayload} is the one
 * derivation.
 */
export interface ProjectionSubject {
  readonly companyId: string;
  readonly cashRegisterId: string;
  /** `trans_date` verbatim. `business_date` IS `trans_date` (§7 R-7). */
  readonly businessDate: string;
  /** The transaction's currency — the key of `proj_register_day_totals` and `proj_seller_totals`. */
  readonly currency: string;
  /** The transaction's `emp_id`: the SELLER. Not a tender's `emp_id` — see the note below. */
  readonly empId: string;
  /** Distinct, in first-seen order. Empty when the transaction has no tenders. */
  readonly tenders: readonly TenderKey[];
}

/** What {@link projectionSubjectFromPayload} needs beyond the payload: the two uuid columns. */
export interface ProjectionOwner {
  readonly companyId: string;
  readonly cashRegisterId: string;
}

/** The payload fields this module reads. A structural subset of `TransactionPayload` (either version). */
export interface ProjectionPayloadView {
  readonly transDate: string;
  readonly currency: string;
  readonly empId: string;
  readonly payments: readonly { readonly paymentType: string; readonly curCode?: string }[];
}

/**
 * The projection keys a payload touches.
 *
 * ⚠️ **`empId` is the TRANSACTION's, not the tender's**, and the two are different fields: the XSD
 * requires an `empID` on every `payment` (see `TransactionPaymentInput.empId` in
 * `src/journal/repository.ts`, and CONTRACT §4.3), and a sale rung up by one server can
 * legitimately be tendered by another. `proj_seller_totals` answers "what did this seller sell",
 * which is the transaction's `emp_id`. A split sale would otherwise be counted once per tendering
 * employee and the day's seller totals would not add up to the day's takings.
 */
export function projectionSubjectFromPayload(
  payload: ProjectionPayloadView,
  owner: ProjectionOwner,
): ProjectionSubject {
  const tenders: TenderKey[] = [];
  const seen = new Set<string>();
  for (const payment of payload.payments) {
    const currency = payment.curCode ?? payload.currency;
    // ⚠️ `JSON.stringify` of the PAIR, not a string with a separator inside it.
    // `payment_type` is free text (§4.2), so no printable separator is provably safe — and the
    // first version of this line used a LITERAL NUL byte, which made the whole file a BINARY BLOB
    // to git and therefore unreviewable in a diff. A JSON array is injective, needs no separator
    // argument at all, and keeps this file pure ASCII.
    const key = JSON.stringify([payment.paymentType, currency]);
    if (seen.has(key)) continue;
    seen.add(key);
    tenders.push({ paymentType: payment.paymentType, currency });
  }
  return {
    companyId: owner.companyId,
    cashRegisterId: owner.cashRegisterId,
    businessDate: payload.transDate,
    currency: payload.currency,
    empId: payload.empId,
    tenders,
  };
}

// ---------------------------------------------------------------------------
// The three recomputations
// ---------------------------------------------------------------------------

/**
 * The exclusion, written **once** and interpolated into all three statements.
 *
 * A constant rather than three copies: the day item 7's Z report revisits whether a void belongs in
 * a projection (§7 R-7 rates that Medium), the three tables must move together or a Z report and an
 * X report disagree about the same day.
 */
const INCLUDED = `t.training_id = false AND t.void_transaction = false`;

/** `C` adds, `D` subtracts (§7 R-7). The magnitude is unsigned in the column (P-D7). */
const signed = (column: string): string =>
  `SUM(CASE t.amnt_tp WHEN 'C' THEN ${column} ELSE -${column} END)`;

/**
 * `proj_register_day_totals` — one register's takings for one business date and currency.
 *
 * `COUNT(*)` counts the INCLUDED transactions, so a day of nothing but training rings shows no row
 * at all rather than a row saying zero. That is the honest answer: there were no sales.
 */
const REGISTER_DAY = `
INSERT INTO proj_register_day_totals
     (company_id, cash_register_id, business_date, currency,
      total_in_minor, total_ex_minor, transaction_count)
SELECT t.company_id, t.cash_register_id, t.trans_date, t.currency,
       ${signed('t.trans_amnt_in_minor')}, ${signed('t.trans_amnt_ex_minor')}, COUNT(*)
  FROM journal_transaction t
 WHERE t.company_id = $1
   AND t.cash_register_id = $2
   AND t.trans_date = $3::date
   AND t.currency = $4
   AND ${INCLUDED}
 GROUP BY t.company_id, t.cash_register_id, t.trans_date, t.currency
ON CONFLICT (company_id, cash_register_id, business_date, currency) DO UPDATE
   SET total_in_minor    = EXCLUDED.total_in_minor,
       total_ex_minor    = EXCLUDED.total_ex_minor,
       transaction_count = EXCLUDED.transaction_count`;

/**
 * `proj_seller_totals` — the same totals, keyed by the transaction's `emp_id`.
 *
 * Keyed on `t.emp_id`, the SAF-T `empID` of the eleven signed fields, and not on `employee.id`: the
 * signed value is what an audit reconciles against, and `journal_event.employee_id` is nullable.
 */
const SELLER = `
INSERT INTO proj_seller_totals
     (company_id, cash_register_id, business_date, emp_id, currency,
      total_in_minor, total_ex_minor, transaction_count)
SELECT t.company_id, t.cash_register_id, t.trans_date, t.emp_id, t.currency,
       ${signed('t.trans_amnt_in_minor')}, ${signed('t.trans_amnt_ex_minor')}, COUNT(*)
  FROM journal_transaction t
 WHERE t.company_id = $1
   AND t.cash_register_id = $2
   AND t.trans_date = $3::date
   AND t.emp_id = $4
   AND t.currency = $5
   AND ${INCLUDED}
 GROUP BY t.company_id, t.cash_register_id, t.trans_date, t.emp_id, t.currency
ON CONFLICT (company_id, cash_register_id, business_date, emp_id, currency) DO UPDATE
   SET total_in_minor    = EXCLUDED.total_in_minor,
       total_ex_minor    = EXCLUDED.total_ex_minor,
       transaction_count = EXCLUDED.transaction_count`;

/**
 * `proj_tender_totals` — what was taken in each tender, for one business date.
 *
 * ⚠️ `payment_count` counts TENDER ROWS, not transactions. Two legitimate identical split tenders
 * (25,00 cash twice against one 50,00 sale) are two rows and must count as two — that is exactly
 * what `UNIQUE (transaction_id, nr)` exists to keep distinct (D-21, §3.4), and collapsing them here
 * would under-report the takings the same way the pre-`0002` conflict key over-reported them.
 *
 * ⚠️ The sign comes from the TRANSACTION's `amnt_tp`, not from the tender. A tender has no
 * direction: a refund's tender is a positive magnitude paid OUT, and what makes it a decrease is the
 * `D` on the transaction it belongs to.
 */
const TENDER = `
INSERT INTO proj_tender_totals
     (company_id, cash_register_id, business_date, payment_type, currency,
      total_minor, payment_count)
SELECT t.company_id, t.cash_register_id, t.trans_date, p.payment_type,
       COALESCE(p.cur_code, t.currency),
       ${signed('p.amount_minor')}, COUNT(*)
  FROM transaction_payment p
  JOIN journal_transaction t ON t.id = p.transaction_id
 WHERE t.company_id = $1
   AND t.cash_register_id = $2
   AND t.trans_date = $3::date
   AND p.payment_type = $4
   AND COALESCE(p.cur_code, t.currency) = $5
   AND ${INCLUDED}
 GROUP BY t.company_id, t.cash_register_id, t.trans_date, p.payment_type,
          COALESCE(p.cur_code, t.currency)
ON CONFLICT (company_id, cash_register_id, business_date, payment_type, currency) DO UPDATE
   SET total_minor   = EXCLUDED.total_minor,
       payment_count = EXCLUDED.payment_count`;

/** The statements, in a fixed order, so the SQL a spy records is the same on every run. */
export const PROJECTION_STATEMENTS = { REGISTER_DAY, SELLER, TENDER } as const;

/**
 * **Step 7.** Recompute every projection key this transaction affected, inside `tx`.
 *
 * Called by `finaliseSale` after step 6 and by `replayEvents` after each transaction is
 * materialised. It reads the journal rows, so it must run **after** the appends — which is why it is
 * step 7 and not step 0.
 *
 * ⚠️ **It is called for EXCLUDED transactions too, and that is deliberate.** A training or voided
 * transaction still names keys, and recomputing those keys over the included rows is what proves the
 * exclusion: if the filter were dropped, the recomputation would pick the excluded row up and the
 * totals would move. Skipping the call instead would make `training-transactions-excluded-from-…`
 * pass for the wrong reason — it would be asserting that nothing ran, not that nothing counted.
 *
 * Returns the number of statements issued, so a caller can report work done without a second read.
 */
export async function projectTransaction(tx: Db, subject: ProjectionSubject): Promise<number> {
  await tx.query(REGISTER_DAY, [
    subject.companyId,
    subject.cashRegisterId,
    subject.businessDate,
    subject.currency,
  ]);
  await tx.query(SELLER, [
    subject.companyId,
    subject.cashRegisterId,
    subject.businessDate,
    subject.empId,
    subject.currency,
  ]);
  for (const tender of subject.tenders) {
    await tx.query(TENDER, [
      subject.companyId,
      subject.cashRegisterId,
      subject.businessDate,
      tender.paymentType,
      tender.currency,
    ]);
  }
  return 2 + subject.tenders.length;
}
