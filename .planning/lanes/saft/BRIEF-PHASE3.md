# Lane `saft` — phase 3: continuity refusal, then Z-report core

**Read first:** `.planning/lanes/_COMMON.md` (especially **Build bias**). **Decision IDs:** continue in
D-313…D-349.

## Units, in order (build — your PLAN already covers 1–2)
1. **`nr`-continuity refusal (J-15).** v1.0.9 checks `nr` continuity across the whole file (the CVR,
   `variables_value_test.py:233-291`). Refuse, with a named refusal, any export whose `nr` set has a hole
   — so non-default scopes and item 13 can never emit a file the authority rejects. Must land before
   item 13 or any non-default scope.
2. **`ctLine/cashTransLineDescr`** from `transaction_line.description` where present (J-15 note).
3. **Item 7 groundwork — Z-report core, in-process only** (`src/reports/**`, `tests/reports/**`, artifacts
   in `.planning/z-report/`): takings by tender and by VAT rate, transaction counts, from 2b's projections.
   Decide D-110 (does a correction count in `transaction_count`?) and log it. If a Danish rule dictates what
   the Z-report counts, that reading is S-5: put it on the advisor list and build on the as-built +1. No UI, no shift/cash-drawer
   attribution (needs item 5), no bookkeeper file format yet. Short SPEC/PLAN, one review each.
4. **S-U-5 employees** once lane `staff`'s employee schema is on `main` (the driver will tell you).

## Boundaries (unchanged)
Never a real certificate; `exportSaft` returns a string — writing or sending a file is S-4; S-5 readings go
to the advisor list.
