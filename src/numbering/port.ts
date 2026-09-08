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
 * *** AND CALL IT EXACTLY ONCE PER FINALISATION. *** (U-3 review finding E, written down by U-S1.)
 *
 * This docstring warned at length about the WRONG TRANSACTION and said nothing at all about the
 * other way to break the same guarantee, which is the one a caller is more likely to reach by
 * accident: **calling `allocate` twice inside one finalisation.** Every call consumes a number.
 * A finalisation that allocates, then re-allocates on a retry path, then commits, has burned a
 * number that appears on no transaction — **a permanent gap in a statutory series**, and
 * § 64 nr. 2 litra b requires it to be gap-free.
 *
 * ⚠️ **Nothing catches it.** There is no constraint that could: the counter cannot tell a number
 * that was consumed and used from one that was consumed and dropped. It does not roll back, because
 * the transaction commits. It is invisible until an audit counts the series.
 * `tests/numbering/counter-allocator.test.ts` pins the hazard with a test that *demonstrates* the
 * gap, so a future guard has something to turn red.
 *
 * **U-4 is the consumer that could make this mistake**, and it is the unit that owns finalisation.
 * If a retry is needed, retry the whole transaction — do not re-allocate inside one.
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
