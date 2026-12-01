# Lane `backlog` — BACKLOG proof/nit units (P3 memory leak first), no feature work

**Read first, in order:** `CLAUDE.md`, `.planning/LANES.md` (R-1…R-10 binding), `.planning/lanes/_COMMON.md`, then this brief.
**Lane branch:** `lane/backlog` — created 2026-11-30 from `main`. **Decision IDs:** **D-1117…D-1166** (append-only, on `lane/backlog` only, R-9; driver has taken through D-1116).
**Your live state file:** `.planning/lanes/backlog/STATUS.md` (commit at every phase boundary).

## Mode: local-only (D-956)

GitHub credential invalid → **no `git push` / `git fetch` / `gh`**. Commit locally; the driver integrates and moves local `main`. When told "`main` moved", `git merge main`. Gates are R-4a; READY lines say **"local-only mode, PG17-unproven"**. Node: `export PATH=/home/claude/.cache/node-v24.22.1/bin:$PATH`; each worktree its own `npm ci`. 9 GiB / 4 cores: one test process at a time, `--no-file-parallelism`, targeted files while iterating.

## Why this lane

Items 4/5/7 closed for build but everything is **PG17-unproven** (CI billing outage D-224 + no push D-956), and BACKLOG.md carries queued proof/nit work that needs no human answer. This lane burns that down. Feature units (U-D11…U-D14, U-A4b, item 6) are human-gated — do NOT touch them.

## Tasks, in priority order (each its own small unit branch off latest main: `lane/backlog-<unit>`)

1. **P3 — PGlite test-memory growth (D-435, BACKLOG B-4 "Heavy core test files"):** `finalise`, `finalise-ingress`, `finalise-signing-key`, `correction`, `offline/replay-interleaved` leak PGlite memory; find the unclosed instance(s), fix, then run the full suite **one directory at a time** to prove it. This unblocks reliable full-suite runs for everyone.
2. **B-U-D2 N-1/N-2:** move `NrText` from `src/drawer/types` to `src/contract/types` (journal imports a drawer type today — layering); `tests/numbering/lock-company-counter.test.ts` unknown-company case asserts the FK error (`/foreign key/`).
3. **B-U-D4 R-N1:** `tests/reports/drawer-open.test.ts` "ten sessions order numerically" — loop to 11 (or leave session 10 open and assert `sessionSeq === 10`) so "10 > 9" is actually exercised.
4. **B-U-D5b R-N1:** `tests/reports/drawer-count-close.test.ts` — assert a confirm right after the refund is refused `count-stale` (not only via the accepted 22nd count).
5. **B-fix-export L-1:** `tests/support/authority.ts` `ensureManager`/`ensureCredential` — key fixtures on (company, id) or throw on conflict, not `ON CONFLICT … DO NOTHING` on id alone.
6. **B-batch-10:** share one constant for the 18-integer-digit bound between `src/core/events.ts` (`PPU_MAX_INTEGER_DIGITS`) and `src/core/finalise.ts` (`AMOUNT6_MAX_INTEGER_DIGITS`); `qnt` deliberately not capped (D-441).
7. **Stale wording (D-662 erratum, D-725):** `src/checkout/service.ts:65` comment and `tests/checkout/spike-prefinal-events.test.ts:204` test name — reword to match CONTRACT §7.15 as corrected (till writes `TillContext.employeeId`; NULL still admitted as gap F-7).
8. **D-516 F-1 fallback removal** (ROADMAP item-5 not-done line): remove the `refuseIfDeactivated` fallback in `src/checkout/service.ts` + `tests/checkout/operator-fallback.test.ts` (U-A7b's call, U-A7b is merged since row 57) — verify the fallback is truly redundant per D-516 first; if not redundant, report instead of removing.
9. **U-D15 (D-907)** — only if a fourth copy of the payment-type list or the `nr` predicate actually appears; otherwise skip and say so.
10. **THREAT-MODEL TM-F5 stale wording** (BACKLOG B-4 line): `docs/security/THREAT-MODEL.md` still says `main` has no D-437 — update at this pass.

## Owned paths

`src/**`, `tests/**`, `tools/lint/**`, `docs/**` (incl. `docs/security/THREAT-MODEL.md` wording), `.planning/lanes/backlog/**`, `.planning/DECISIONS.md` (your range only). Do NOT touch `apps/**` (no active lane, but keep it clean for U-D11/U-D12 when asks land), driver-only files (R-3), and avoid `src/reports/**`/`src/day-end/**` behaviour changes (dayend lane's area; reopening coordination via STATUS).

## Gates & exit

R-4/R-4a per `_COMMON.md`: one review round norm, verifier where a real artifact exists, local PGlite gate on each READY head, READY TO MERGE lines in STATUS.md with branch + sha + verdicts. 3 failed gate rounds → park (R-8). **Exit:** P3 root-caused and fixed (or honestly reported blocked) + all queued nits landed or explicitly deferred with reasons in STATUS.
