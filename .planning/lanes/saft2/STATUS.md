# Lane `saft2` — live state

**Lane branch:** `lane/saft2` · **Unit branches:** `lane/saft2-*` off latest local `main` · **Decision IDs:** D-1280…D-1329 (append-only, on `lane/saft2` only, R-9) · **Brief:** `.planning/lanes/saft2/BRIEF.md` (boundaries of the original `saft` lane still binding).
**Mode:** local-only (D-956) — no `git push` / `git fetch` / `gh`; commits on local branches only; every READY line says **local-only mode, PG17-unproven**.
**Started:** 2026-12-01 ~22:40Z (D-1191 "build more vast"; driver START LANE referencing D-1191/D-1193). `main` merged into the lane branch at `1114479` (main was `9ec4d46`, contract 1.35.0, rows 79–81).

## Now

**Lane at exit (D-1286).** All five gap units have been MERGED into `lane/saft2` (D-1206…D-1210); the validation harness is green locally with gate B executing (`/tmp/v109venv`). Nothing is in progress; the lane stops here per the brief's exit. When the driver says `main` moved, no open unit branches remain to merge it into.

## Done

- Environment: Node `v24.22.1` (`/home/claude/.cache/node-v24.22.1/bin`), `npm ci` exit 0 (esbuild postinstall blocked by allowScripts — typecheck/vitest unaffected).
- **v1.0.9 gate B made runnable locally** (D-1280): `/tmp/v109venv` = CPython 3.12.13 (uv), installed from `tests/export/support/v109-requirements.lock` with `--require-hashes --no-deps --only-binary=:all:`, `pip check` clean. The lock's wheels are cp312-only; system python is 3.14, hence uv's 3.12. Run tests with `PYTHON_V109=/tmp/v109venv/bin/python`.
- Baseline on the merged tree, `env -u CI` (the sandbox exports `CI=true`, which turns gate-B's loud skip into a failure — always unset CI locally):
  - `npx tsc --noEmit` ✅
  - `timeout 600 npx vitest run tests/export --no-file-parallelism` ✅ **19/19 files, 530 passed / 13 skipped** (skips = gate-B availability without `PYTHON_V109`)
  - with `PYTHON_V109` set: `tests/export/end-to-end.test.ts` ✅ **19/19 incl. gate B EXECUTED** on the generated file — value check clean, zero findings outside the frozen D-199 certificate allow-list, `networkAttempts=[]`, signatures verified (D-202 tripwire intact).
- `main` merged into `lane/saft2` @ `1114479` (kept the lane's committed BRIEF.md over the driver's shorter stub on main; main's rows 79–81 added only the six item-6 event rows to `mapping-defaults.ts`, all 13999 pendingAdvisor). D-1280 appended to DECISIONS.md (unit plan + local gate-B fact).

## Plan — the five gap units (one branch each off `main`, gates R-4a, independent review before READY)

| # | Branch | Scope (named gap) | Notes |
|---|---|---|---|
| 1 | `lane/saft2-basics` | `basics` rows — `basicType` 11 from the journal's own `saft_predefined_basic_id` (O-20, D-413) so `transType` passes the v1.0.9 value check | ✅ READY @ `df72c11`; stored code wins over mapping, NULL → mapping fallback, never fabricated |
| 2 | `lane/saft2-address` | company/location address + `taxRegistrationCountry` (F-4/F-5) from the company record | ✅ READY @ `8042ba7`; `taxRegIdent` stays omitted (`assemble.ts:46` — a Danish VAT reg. no. is not always the CVR) |
| 3 | `lane/saft2-periods-vat` | `periods` + `vatCodeDetails` | ✅ READY @ `9acffcf`; periods stay `accounting_period` master data (D-197 — never derived from the request/journal); `vatCodeDetails` from the lines' tax rules (D-199, `VAT<bp>` minting) |
| 4 | `lane/saft2-employees` | employee children from the staff tables (F-6 closed by S-U-5; verify + fail-closed gap path) | ✅ READY @ `5beb9be`; item 5 merged; `employees.ts` reads exactly 4 columns, never `name` |
| 5 | `lane/saft2-harness` | XSD v1.0.4 generate→validate harness in `tests/export` | ✅ READY @ `e3954bc`; gate A (xmllint-wasm vs `tools/authority/saf-t.zip`) + gate B v1.0.9 kept and now reproducibly runnable locally via `tests/export/support/build-v109-venv.sh` |

Gates per unit (R-4a, serial, one test process at a time — lane item6 shares this 9 GiB box): `npx tsc --noEmit` · `npm run lint:append-only` · `env -u CI PYTHON_V109=/tmp/v109venv/bin/python timeout 600 npx vitest run tests/export --no-file-parallelism` (targeted files while iterating) · independent code review of the diff · READY TO MERGE line here with branch + head sha + verdicts. 3 failed gate rounds → park the unit, take the next (R-8).

## MERGED INTO lane/saft2

- **Unit 1 — `lane/saft2-basics` @ `df72c11`** MERGED via D-1207: Basics rows (D-413/O-20): stored `journal_transaction.saft_predefined_basic_id` wins over the `pendingAdvisor` mapping on the `basicType` 11 row; NULL → mapping fallback (production unchanged); fail-closed `S5_MAPPING` on `basicDesc` when no mapping row; `BASIC_ID_COLLISION` on two stored codes for one `transType`.
- **Unit 2 — `lane/saft2-address` @ `8042ba7`** MERGED via D-1206: F-4/F-5 production residual-gap proof with the till's real vocabulary (CASH/CARD_MANUAL + real catalogue ids): no `0006` rows → exactly F-4 ×2, F-5 ×2, FISCAL_YEAR, PERIODS, PAYMENT_PREDEFINED ×2 (advisor), SOFTWARE_COMPANY_NAME, no BASIC_DESC/CAT; addresses+country seeded → F-4/F-5 leave, residual = human/advisor/unseeded set; never XML when facts are missing.
- **Unit 3 — `lane/saft2-periods-vat` @ `9acffcf`** MERGED via D-1208: periods + vatCodeDetails from real records under both gates: full DB seed + real catalogue + pre-window sale → `kind: 'xml'`, gate A valid, gate B (local v1.0.9 venv) zero violations/offline; `periods/period` = DB `accounting_period` row exactly; `vatCodeDetail` = `VAT2500`/`1`/`dateOfEntry` 2026-05-20 (first use over all history, D-199); without periods seeded → exactly one `PERIODS` gap (D-197).
- **Unit 4 — `lane/saft2-employees` @ `5beb9be`** MERGED via D-1209: Employee children from the staff tables in the XML (referenced empIDs 1002/9001 verbatim, Copenhagen entry instant, XSD order) under gate A + gate B (local venv, zero violations/offline); operator-less in-window event → exactly one F-7 gap (advisor), no XML, no pseudo-employee (D-662/S5-3).
- **Unit 5 — `lane/saft2-harness` @ `e3954bc`** MERGED via D-1210: Harness: gate A unchanged (runs everywhere); gate B made reproducibly runnable outside CI by the committed script (cp312 via uv/python3.12, hash-pinned lock, `--require-hashes --no-deps --only-binary=:all:`, `pip check`), proven on a fresh dir and by `harness.test.ts` 19/19 with the resulting `PYTHON_V109`; AC-7 availability rule unchanged.

## For the driver

- `lane/saft2` merged `main` @ `9ec4d46` (rows 79–81) at start — `1114479`; unit branches go off `main` directly per the brief, the lane branch carries brief/STATUS/DECISIONS for the R-5 merge.
- Main's shorter `saft2/BRIEF.md` stub conflicted with the lane's committed brief on merge; kept the lane's (the driver's START LANE names it as the brief). Main's stub adds two facts now carried here: next free migration is **0015** (item6's U-T1 took 0014), contract after 1.35.0 — this lane plans **no schema changes** (brief boundary), so no numbering needed unless a unit discovers it must.
- Local gate note for RUN.md: the sandbox exports `CI=true`; gate-B availability tests then expect a run and fail without `PYTHON_V109` (6 red) — run local suites with `env -u CI` (same artifact as row 64).
- Gate B is runnable locally now via `/tmp/v109venv` (D-1280), and reproducibly via the committed `tests/export/support/build-v109-venv.sh` (unit 5) — v1.0.9 verdicts on generated files are real, offline (D-202 tripwire), not skipped. Suggest RUN.md note: with the venv present, local runs of `tests/export` execute gate B; without `PYTHON_V109` they skip loudly (CI still fails when unset).
- **Merge order suggestion (R-5, batching D-213):** All five units have been MERGED into `lane/saft2` via D-1206…D-1210. Units 2–5 are test/docs-only and pairwise disjoint from unit 1's `src/export/*` — they were merged in order: unit 2 (address), unit 1 (basics), unit 3 (periods-vat), unit 4 (employees), unit 5 (harness). All five base on `main` @ `9ec4d46`, so no renumbering was needed (no migration, no contract bump in any unit).
- **Lane exit (D-1286):** All five units have been MERGED into `lane/saft2` via D-1206…D-1210. Harness is green locally with gate B executing. Production residual proven = exactly {FISCAL_YEAR, PERIODS, PAYMENT_PREDEFINED (advisor), SOFTWARE_COMPANY_NAME (human)} once addresses/country are seeded (unit 2), plus F-4/F-5 while unseeded; F-7 fail-closed for operator-less events (unit 4); nothing fabricated anywhere (D-192). Decision log D-1280…D-1286, D-1206…D-1210 appended on `lane/saft2`.

## BLOCKED — needs human

(none new — standing items only, do not re-ask per D-1190)

- `SOFTWARE_COMPANY_NAME` — the supplier's legal name is the human's fact (B-saft-2, D-195); gap stays, never invented.
- `PAYMENT_PREDEFINED` — which 12xxx a tender carries is S-5, advisor-owned (B-saft-1, J-24/D-304); the S5 questions sit with the Danish advisor (U15).
- Real OCES3 VOCES certificate path — S-2, the human's; this lane uses the dev certificate only, never a real key file.
- S-3 check before real staff/customer data flows into the export (D-196/D-462, J-76).
