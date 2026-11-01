/**
 * Expected cash of one drawer session — item 7, build unit U-D5a (the pure expected-cash core; count/close are U-D5b) (AC-Z.24…26, AC-Z.33, `f47919b` D-731, D-746/D-747).
 *
 * Read-only. Two parts:
 *  - `expectedWithLegs`: the PURE D-731 formula over bigint figures and leg references;
 *  - `computeExpectedCash`: the journal read (signed CASH sum over the session's `nr` range, S-R3) composed with it.
 *
 * LOCKING: nothing here takes a lock and nothing writes. The CALLER (U-D5's `submitCount`/`confirmClose`, via U-D2's
 * helper) holds the company counter-row lock inside its transaction and passes that transaction as `db`; only then is
 * the `throughNr` it also passes a stable snapshot.
 *
 * `nr` is text and is compared only through the `(char_length(nr), nr COLLATE "C")` tuple (S-R1): no `<`, no `::bigint`.
 * Cash legs (item 6) do not exist in the database yet, so the leg terms are INPUTS (`CashLegRef[]`), as U-D4/U-D5's
 * service will read them from `drawer.opened.carriedInCashLegs`, the previous `drawer.closed.heldCashLegs` and the
 * open-orders read.
 *
 * Exports ONLY a figure for a caller that has a count to compare against; the blind rule (AC-Z.24: no function returns
 * expected cash for an open session before a count) is the service's, which must not re-export this to a route.
 */
import type { Db } from '../db/port';
import { DrawerError } from './errors';
import { cashLegsProblem } from './payload-checks';
import type { CashLegRef, MinorText, NrText, SignedMinorText } from './types';

/** Payment types the drawer arithmetic knows. Anything else in range is refused (D-787 backstop). Kept in step with
 *  `PAYMENT_TYPE` in `src/checkout/payment.ts` by `tests/reports/expected-cash.test.ts`. */
export const DRAWER_PAYMENT_TYPES = ['CASH', 'CARD_MANUAL', 'CASH_ROUNDING'] as const;
const CASH = DRAWER_PAYMENT_TYPES[0];

/** The session's `nr` window `(afterNr, throughNr]`. `afterNr` null = no lower bound (first session of a register);
 *  `throughNr` null = nothing visible yet (an EMPTY window). NOTE the difference from U-D2's `nrRangeSql`, where a null
 *  bound means UNBOUNDED: swapping this module onto it would silently change a null `throughNr` from "nothing" to
 *  "everything". `afterNr` set with `throughNr` null is a caller bug and is refused. */
export interface NrWindow { readonly afterNr: NrText | null; readonly throughNr: NrText | null }

export interface ExpectedCashInput extends NrWindow {
  readonly cashRegisterId: string;
  readonly floatMinor: bigint;
  /** This open's `drawer.opened.carriedInCashLegs`. */
  readonly carriedIn: readonly CashLegRef[];
  /** The register's previous `drawer.closed.heldCashLegs` (`sessionSeq - 1`); `[]` if there is no previous close. */
  readonly prevHeld: readonly CashLegRef[];
  /** Cash legs held now (open orders with a taken cash leg): the close's `heldCashLegs`. */
  readonly held: readonly CashLegRef[];
}

export interface ExpectedCashBreakdown {
  readonly floatMinor: MinorText;
  readonly cashSalesMinor: MinorText;        // Σ CASH rows of transactions with amnt_tp 'C'
  readonly cashRefundsMinor: MinorText;      // Σ CASH rows of transactions with amnt_tp 'D' (paid out)
  readonly heldLegsInMinor: MinorText;       // + Σ held legs not in C*
  readonly bankedLegsOutMinor: MinorText;    // − Σ C* legs finalised in the window
  readonly expectedMinor: SignedMinorText;
}

// ---- SQL ----------------------------------------------------------------------------------------------------------

const sqlList = (xs: readonly string[]): string => xs.map((x) => `'${x}'`).join(', ');
const NR_AFTER = `(char_length(t.nr), t.nr COLLATE "C") > (char_length($2::text), $2::text COLLATE "C")`;
const NR_THROUGH = `(char_length(t.nr), t.nr COLLATE "C") <= (char_length($3::text), $3::text COLLATE "C")`;

/** Window predicate over alias `t`; $2 = afterNr, $3 = throughNr (always bound, so the parameter list is fixed). */
const WINDOW_SQL = `($2::text IS NULL OR ${NR_AFTER}) AND $3::text IS NOT NULL AND ${NR_THROUGH}`;
/** Included transactions: not training, not void (the Z core's exclusions). */
const INCLUDED_SQL = `t.cash_register_id = $1 AND t.training_id = false AND t.void_transaction = false AND ${WINDOW_SQL}`;

/** S-R3, as shipped: CASH only, signed by the transaction's `amnt_tp` (applied amounts, D-403); CASH_ROUNDING never. */
export const CASH_SUM_SQL = `
SELECT COALESCE(SUM(CASE WHEN t.amnt_tp = 'C' THEN p.amount_minor ELSE 0 END), 0)::text AS cash_in,
       COALESCE(SUM(CASE WHEN t.amnt_tp = 'D' THEN p.amount_minor ELSE 0 END), 0)::text AS cash_out,
       COUNT(*) FILTER (WHERE t.amnt_tp NOT IN ('C', 'D'))::text AS bad_sign
  FROM transaction_payment p JOIN journal_transaction t ON t.id = p.transaction_id
 WHERE p.payment_type = '${CASH}' AND ${INCLUDED_SQL}`;

/** D-787 backstop: any included payment row whose type the arithmetic does not know. */
export const UNKNOWN_TYPE_SQL = `
SELECT p.payment_type AS payment_type
  FROM transaction_payment p JOIN journal_transaction t ON t.id = p.transaction_id
 WHERE p.payment_type NOT IN (${sqlList(DRAWER_PAYMENT_TYPES)}) AND ${INCLUDED_SQL}
 GROUP BY p.payment_type ORDER BY p.payment_type LIMIT 5`;

// ---- pure ---------------------------------------------------------------------------------------------------------

const bad = (detail: string): DrawerError => new DrawerError('drawer-state-inconsistent', detail);

/** Validates through U-D0's strict `cashLegsProblem` (UUID ids, canonical amount, no repeated `legEventId`), then sums. */
function legSum(legs: readonly CashLegRef[], what: string): bigint {
  const problem = cashLegsProblem(legs, what);
  if (problem !== null) throw bad(problem);
  return legs.reduce((sum, l) => sum + BigInt(l.amountMinor), 0n);
}

/** C* = `carriedIn` ∩ `prevHeld` by `legEventId` (D-731). The leg's amount must agree in both snapshots. */
export function bankedSubset(carriedIn: readonly CashLegRef[], prevHeld: readonly CashLegRef[]): CashLegRef[] {
  legSum(carriedIn, 'carriedInCashLegs'); legSum(prevHeld, 'previous heldCashLegs');
  const prev = new Map(prevHeld.map((l) => [l.legEventId, l] as const));
  const out: CashLegRef[] = [];
  for (const l of carriedIn) {
    const p = prev.get(l.legEventId);
    if (p === undefined) continue;
    if (p.amountMinor !== l.amountMinor) throw bad(`leg ${l.legEventId} has different amounts in the open and the previous close`);
    out.push(l);
  }
  return out;
}

export interface LegTerms { readonly heldNotBankedMinor: bigint; readonly bankedFinalisedMinor: bigint; readonly expectedMinor: bigint }

/**
 * D-731: expected = base + Σ held ∉ C* − Σ (C* ∩ finalised in the session's window).
 * `base` = float + the AC-Z.25 cash sum. `finalisedInSession` = `legEventId`s whose sale was finalised in the window.
 * A leg in `held` cannot also be finalised (it would not be open): refused as inconsistent rather than netted.
 */
export function expectedWithLegs(i: {
  readonly base: bigint; readonly carriedIn: readonly CashLegRef[]; readonly prevHeld: readonly CashLegRef[];
  readonly held: readonly CashLegRef[]; readonly finalisedInSession: readonly string[];
}): LegTerms {
  const cStar = bankedSubset(i.carriedIn, i.prevHeld);
  const cStarIds = new Set(cStar.map((l) => l.legEventId));
  legSum(i.held, 'held legs');
  const fin = new Set(i.finalisedInSession);
  for (const l of i.held) if (fin.has(l.legEventId)) throw bad(`leg ${l.legEventId} is both held and finalised`);
  const heldNotBanked = legSum(i.held.filter((l) => !cStarIds.has(l.legEventId)), 'held legs');
  const bankedFinalised = legSum(cStar.filter((l) => fin.has(l.legEventId)), 'banked legs');
  return { heldNotBankedMinor: heldNotBanked, bankedFinalisedMinor: bankedFinalised, expectedMinor: i.base + heldNotBanked - bankedFinalised };
}

/**
 * AC-Z.33 with D-747: `rawOutsideMinor` (signed AC-Z.25 cash sum over included rows in no session's range) minus
 * Σ amountMinor over the DISTINCT (by `legEventId`) held legs whose sale lies in the period outside every session.
 * U-D7a1 selects the legs and the raw sum; this is only the arithmetic, so the falsifier (3000, not 8000) is pinned here.
 */
export function cashOutsideSessionsMinor(rawOutsideMinor: bigint, heldLegsFinalisedOutside: readonly CashLegRef[]): bigint {
  const distinct = new Map<string, CashLegRef>();
  for (const l of heldLegsFinalisedOutside) {
    const seen = distinct.get(l.legEventId);
    if (seen !== undefined && seen.amountMinor !== l.amountMinor) throw bad(`leg ${l.legEventId} is listed with two different amounts`);
    distinct.set(l.legEventId, l);
  }
  return rawOutsideMinor - legSum([...distinct.values()], 'held legs finalised outside sessions');
}

// ---- journal ------------------------------------------------------------------------------------------------------

/** Of the legs, the `legEventId`s whose sale (`journal_transaction.event_id`) is an included transaction of the register
 *  inside the window. Legs whose sale is not finalised (no row) are simply absent. */
export async function legsFinalisedInWindow(db: Db, cashRegisterId: string, w: NrWindow, legs: readonly CashLegRef[]): Promise<string[]> {
  const saleIds = [...new Set(legs.map((l) => l.saleEventId))];
  if (saleIds.length === 0) return [];
  const marks = saleIds.map((_, k) => `$${k + 4}::uuid`).join(', ');
  const rows = await db.query<{ event_id: string }>(
    `SELECT t.event_id::text AS event_id FROM journal_transaction t WHERE ${INCLUDED_SQL} AND t.event_id IN (${marks})`,
    [cashRegisterId, w.afterNr, w.throughNr, ...saleIds]);
  const done = new Set(rows.map((r) => r.event_id.toLowerCase()));
  return legs.filter((l) => done.has(l.saleEventId.toLowerCase())).map((l) => l.legEventId);
}

/**
 * Expected cash for the window, including the D-731 leg terms. Run inside the caller's transaction, under the lock.
 * Refuses `drawer-state-inconsistent` on a payment type outside {@link DRAWER_PAYMENT_TYPES} in the window (never
 * counts it as 0) and on malformed leg input.
 */
export async function computeExpectedCash(db: Db, i: ExpectedCashInput): Promise<ExpectedCashBreakdown> {
  if (i.floatMinor < 0n) throw bad('negative float');
  if (i.afterNr !== null && i.throughNr === null) throw bad('afterNr is set but throughNr is null');
  const params = [i.cashRegisterId, i.afterNr, i.throughNr];
  const unknown = await db.query<{ payment_type: string }>(UNKNOWN_TYPE_SQL, params);
  if (unknown.length > 0) throw bad(`unknown payment type in the session window: ${unknown.map((u) => u.payment_type).join(', ')}`);
  const [s] = await db.query<{ cash_in: string; cash_out: string; bad_sign: string }>(CASH_SUM_SQL, params);
  if (s === undefined || s.bad_sign !== '0') throw bad('a transaction in the window has an amnt_tp other than C or D');
  const cashIn = BigInt(s.cash_in); const cashOut = BigInt(s.cash_out);
  const cStar = bankedSubset(i.carriedIn, i.prevHeld);
  const finalised = await legsFinalisedInWindow(db, i.cashRegisterId, i, cStar);
  const t = expectedWithLegs({ base: i.floatMinor + cashIn - cashOut, carriedIn: i.carriedIn, prevHeld: i.prevHeld, held: i.held, finalisedInSession: finalised });
  return {
    floatMinor: i.floatMinor.toString(), cashSalesMinor: cashIn.toString(), cashRefundsMinor: cashOut.toString(),
    heldLegsInMinor: t.heldNotBankedMinor.toString(), bankedLegsOutMinor: t.bankedFinalisedMinor.toString(),
    expectedMinor: t.expectedMinor.toString(),
  };
}
