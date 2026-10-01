# BUILD-DECISIONS — item 3 build-phase judgement calls awaiting decision IDs

The lane's reserved range D-140…D-169 is exhausted (D-169 used by U-C1). Until the driver grants an
extension block, build-phase judgement calls are recorded here as **DC-n** with the same fields as
`DECISIONS.md`. When IDs arrive, each DC is appended to `DECISIONS.md` as a new D-entry citing its DC
number; this file is then kept as the provenance trail, not edited.

## DC-1 · U-C3 lifecycle rules PLAN left silent (attach/detach/restore/list)
- **Decision:** attaching an archived group, attaching to an archived product, and adding an option
  to an archived group → `PARENT_ARCHIVED`; detaching a non-active link → `NOT_FOUND`; the active set
  for `reorderProductModifierGroups` = link active AND group active; restored options go last;
  archive/restore are idempotent no-ops; `listModifierGroups` returns groups in creation order (no
  `sort_order` column), each with all options (active in order, then archived), `includeArchived`
  applies to groups only.
- **Why:** by analogy with AC-2 (`PARENT_ARCHIVED` into an archived category) and D-165 (re-attach at
  the end). **Alternative:** silently allow and filter at till view — hides owner mistakes.
- **Reversal cost:** low (service logic only, no schema). **Confidence:** high.

## DC-2 · U-C3 input validation: delta ceiling, non-uuid ids, int4 rules, validator order
- **Decision:** option deltas > 999 999 999 øre → `INVALID_PRICE` (same 7-integer-digit ceiling as
  `parseDanishPrice`); non-uuid ids → `NOT_FOUND` / `REORDER_MISMATCH` before reaching the DB (so
  Postgres' uuid cast error cannot distinguish them — no existence leak); rule min/max must be int4
  integers else `INVALID_RULE`; `validateModifierSelection` reports the first failure in the order
  unknown → duplicate → below-min → above-max.
- **Why:** matches the existing parser ceiling and the D-167 no-leak rule. **Alternative:** let the DB
  error surface — leaks and is engine-dependent. **To align at U-C4:** U-C2's variant-price ceiling.
- **Reversal cost:** low. **Confidence:** high.

## DC-3 · U-C3 lock order
- **Decision:** `setOptionDelta` locks the option row `FOR UPDATE` (PLAN); option add/archive/restore/
  reorder lock the **group** row first (group → option); product-group attach/detach/reorder lock the
  product row, and attach also locks the group row (closing the archive-vs-attach race found at
  hand-back).
- **Why:** concurrent archives must not both pass the min check; consistent order avoids deadlock.
- **Reversal cost:** low. **Confidence:** medium-high — concurrency is real only on the Postgres CI leg.
