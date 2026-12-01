# Lane `backlog` — live state

**Branch:** `lane/backlog` (local-only mode, D-956: no push/fetch/gh) · **Decisions:** D-1117…D-1166 (used: D-1118…D-1120) · **Brief:** `BRIEF.md`

## Now

**Lane at exit (D-1121).** Independent review round complete: `backlog-reviewer` returned **PASS on all nine unit diffs, no findings, §1 tripwire confirmed clean**. All units are READY below; the driver integrates per R-5.

## Done

- `git merge main` — no-op (`main` already @ `ef13a7d`); read CLAUDE.md, LANES.md, _COMMON.md, BRIEF.md, D-1117, D-435, BACKLOG B-4. `npm ci` + `tsc --noEmit` green in this worktree.
- **P3 root-caused and fixed** (`lane/backlog-p3` @ `c84e5d6`, D-1118): `tests/support/db-handles.ts` held every PGlite WASM instance until `afterAll`; now a `beforeEach` marks a boundary and an `afterEach` closes per-test handles (PGlite leg only; beforeAll fixture handles survive). Measured one process at a time: finalise-signing-key 2.81→1.16 GB, finalise 20/20 1.16 GB, finalise-ingress 21/21 1.21 GB, correction 10/10 1.22 GB. **Full suite run one directory at a time on the branch: every directory's peak RSS ≤ 1.81 GB** (offline max, holds ~9 coexisting stores by design). All failures in that run were re-run on clean `main` @ `ef13a7d` and fail identically there (pre-existing, unrelated to P3): authority-script AC-7 ×5, import-boundary ×2, correction-refusals D-105 ×1, finalise-attribution S-U2 ×2, append-only export-names ×1, journal/lint ×1, verify-batch ×2, replay-interleaved + void-closure (suite-level `authority-required` in the spikes' raw `recordCorrection` calls). P3 adds zero regressions.
- **Nit units** (each its own branch off `lane/backlog`, typecheck+lint+targeted local PGlite runs green; D-1119/D-1120):
  - `lane/backlog-d2` @ `3b71a47` — B-U-D2 N-1/N-2 (NrText → contract/types; `/foreign key/` assertion): tests/numbering 4+1skip, tests/journal/repository 29/29.
  - `lane/backlog-d4` @ `b256f1d` — B-U-D4 R-N1 (loop to 11): drawer-open 37+1skip green.
  - `lane/backlog-d5b` @ `9037545` — B-U-D5b R-N1 (confirm right after refund is `count-stale`, uses the live `op` context): drawer-count-close 21/21 green (first version re-signed mid-test and ended the session — fixed, re-verified).
  - `lane/backlog-fixexport` @ `ae370e4` — B-fix-export L-1: export/contract 28/28, core/correction 10/10.
  - `lane/backlog-batch10` @ `85ba837` — shared `AMOUNT6_MAX_INTEGER_DIGITS`: events 8/8, payload-v2 11/11.
  - `lane/backlog-wording` @ `123beb3` — D-662/D-725 stale wording: spike-prefinal-events 5/5.
  - `lane/backlog-d516` @ `e84d7a4` — D-516 F-1 fallback removed after redundancy check: tests/checkout 236/236 (17 files, fallback file gone), staff/manage 42/42.
  - `lane/backlog-tmf5` @ `5d3be34` — TM-F5 wording: field-contract 75/75.
- **U-D15 (D-907): SKIPPED** — no fourth copy of the payment-type list or the `nr` predicate appeared (export `paymentType` map is guard-pinned by tests/export/contract.test.ts:113/134 and predates D-907). Saying so per BRIEF item 9.
- Decisions D-1118…D-1120 appended to `.planning/DECISIONS.md` on `lane/backlog` @ `e056f46`.

## READY TO MERGE

Local-only mode (D-956), so gates are R-4a: review round (in flight, `backlog-reviewer`) + local PGlite runs above; **all PG17-unproven**. No rendered artifact exists for these units (test-support/code/docs nits), so the verifier gate is the targeted vitest runs named above.

| Unit branch | Head | Local PGlite gate | Notes |
|---|---|---|---|
| `lane/backlog-p3` | `c84e5d6` | full suite per directory, all peaks ≤1.81 GB; failures all pre-existing on `main` | D-1118 |
| `lane/backlog-d2` | `3b71a47` | numbering + journal/repository green | |
| `lane/backlog-d4` | `b256f1d` | drawer-open green | |
| `lane/backlog-d5b` | `9037545` | drawer-count-close 21/21 | |
| `lane/backlog-fixexport` | `ae370e4` | export/contract + core/correction green | |
| `lane/backlog-batch10` | `85ba837` | events + payload-v2 green | |
| `lane/backlog-wording` | `123beb3` | spike-prefinal-events green | |
| `lane/backlog-d516` | `e84d7a4` | tests/checkout 236/236 + staff/manage 42/42 | D-1120 |
| `lane/backlog-tmf5` | `5d3be34` | field-contract 75/75 (docs-only change) | |

Lane planning branch: `lane/backlog` @ `8cc3d4b` (STATUS + D-1118…D-1120). Merge with each unit branch per R-5 (unit + lane branch together; union-merge check on DECISIONS.md).

## For the driver

- Pre-existing failures on `main` worth a BACKLOG line (all reproduced on `ef13a7d`, none caused by this lane): the SP-3/sync spikes call `recordCorrection` without an authority grant (`authority-required` — replay-interleaved, void-closure, verify-batch ×2); finalise-attribution S-U2 ×2; correction-refusals D-105 advertised-refusals; append-only export-names; journal/lint real-tree; import-boundary ×2; authority-script AC-7 ×5. BACKLOG.md is driver-only, so proposed here.
- `src/checkout/service.ts` no longer contains the stale "null until lane staff" sentence (U-A7b reworded it); only the spike test file still had it — fixed in `lane/backlog-wording`.
- P3 unblocks reliable full-suite runs: with `lane/backlog-p3` merged, a single full `vitest run` stays ~1.2–1.8 GB instead of OOM-ing past 4 GB.

## BLOCKED — needs human

(none)
