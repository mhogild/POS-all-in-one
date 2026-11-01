/**
 * Pure leg arithmetic and the leg lookup, split out of `expected-cash.ts` (item 7, U-D7a1, D-893) so that `src/reports` may import
 * them WITHOUT importing the expected-cash figure (AC-Z.24: only `src/drawer/service.ts` imports `expected-cash`).
 * No expected-cash figure is computed here. The one query ({@link legsFinalisedInWindow}) answers "which legs' sales are included
 * transactions of this register inside an `nr` window"; it returns ids, never money.
 */
import type { Db } from '../db/port';
import { DrawerError } from './errors';
import { cashLegsProblem } from './payload-checks';
import type { CashLegRef, NrText } from './types';

/** The session's `nr` window `(afterNr, throughNr]`. `afterNr` null = no lower bound (first session of a register);
 *  `throughNr` null = nothing visible yet (an EMPTY window). NOTE the difference from U-D2's `nrRangeSql`, where a null
 *  bound means UNBOUNDED: swapping this module onto it would silently change a null `throughNr` from "nothing" to
 *  "everything". `afterNr` set with `throughNr` null is a caller bug and is refused. */
export interface NrWindow { readonly afterNr: NrText | null; readonly throughNr: NrText | null }


const NR_AFTER = `(char_length(t.nr), t.nr COLLATE "C") > (char_length($2::text), $2::text COLLATE "C")`;
const NR_THROUGH = `(char_length(t.nr), t.nr COLLATE "C") <= (char_length($3::text), $3::text COLLATE "C")`;

/** Window predicate over alias `t`; $2 = afterNr, $3 = throughNr (always bound, so the parameter list is fixed). */
export const WINDOW_SQL = `($2::text IS NULL OR ${NR_AFTER}) AND $3::text IS NOT NULL AND ${NR_THROUGH}`;
/** Included transactions: not training, not void (the Z core's exclusions). */
export const INCLUDED_SQL = `t.cash_register_id = $1 AND t.training_id = false AND t.void_transaction = false AND ${WINDOW_SQL}`;


// ---- pure ----

export const bad = (detail: string): DrawerError => new DrawerError('drawer-state-inconsistent', detail);

/** Validates through U-D0's strict `cashLegsProblem` (UUID ids, canonical amount, no repeated `legEventId`), then sums. */
export function legSum(legs: readonly CashLegRef[], what: string): bigint {
  const problem = cashLegsProblem(legs, what);
  if (problem !== null) throw bad(problem);
  return legs.reduce((sum, l) => sum + BigInt(l.amountMinor), 0n);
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

// ---- journal ----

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

