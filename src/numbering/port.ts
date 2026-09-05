/**
 * The `NumberAllocator` port — PLAN.md §4.5, build unit U-3.
 *
 * FROZEN, and transcribed VERBATIM from PLAN.md §4.5:
 *
 *     interface NumberAllocator { allocate(tx: Db, companyId: string): Promise<string>; }
 *
 * A unit may IMPLEMENT this interface. No unit may WIDEN it without coming back to
 * `.planning/event-core-sale-contract/PLAN.md`. If you need something this port does not give you,
 * that is an escalation, not an edit.
 *
 * *** `allocate` TAKES the caller's transaction and NEVER OPENS ITS OWN. *** (P-D6,
 * `docs/CONTRACT.md` §7.6.) That is not a stylistic preference — it is the entire reason the series
 * is gap-free. The allocation rolls back with the finalisation that rolled back, so a finalisation
 * that fails consumes no number. An implementation that opened its own transaction would
 * reintroduce exactly the gaps a Postgres `SEQUENCE` produces, and would still pass a happy-path
 * test.
 *
 * The port exists so Milestone 3 can replace the *strategy* (U7, offline finalisation — see
 * RESEARCH §2's closing paragraph and §7 U19) without touching the schema or the callers.
 */
import type { Db } from '../db/port';

export interface NumberAllocator {
  /**
   * Allocate the next consecutive number for a company (per CVR, spanning registers — AC-5).
   *
   * @param tx        The CALLER'S open transaction. Allocation happens inside it. Passing the
   *                  driver handle instead of a transaction is a bug: the allocation would commit
   *                  on its own and a later rollback of the finalisation would leave a gap.
   * @param companyId The `company.id` whose series to draw from. Scope is per CVR, never per
   *                  register — that is the correction item 2a exists for.
   * @returns The number rendered as text, once, here. SAF-T `nr` is an `IdentificationString36`
   *          and the signed string carries it verbatim, so the counter's `bigint` becomes a string
   *          at allocation and never again (`src/contract/types.ts`, `ConsecutiveNumber`).
   */
  allocate(tx: Db, companyId: string): Promise<string>;
}
