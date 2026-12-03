# Lane `saft2` — item 16 SAF-T writer gaps (second lane, D-1191 "build more vast")

**Read first, in order:** `CLAUDE.md`, `.planning/LANES.md` (R-1…R-10 binding), `.planning/lanes/_COMMON.md`, `.planning/lanes/saft/BRIEF.md` (the original item-16 lane brief — boundaries still apply), `.planning/saft-export/` (SPEC/RESEARCH/PLAN), `docs/SAFT-SUFFICIENCY.md`, then this brief.
**Lane branch:** `lane/saft2` — created 2026-12-01 from `main`. **Decision IDs:** **D-1280…D-1329** (append-only, on `lane/saft2` only).
**Live state:** `.planning/lanes/saft2/STATUS.md`.

## Mode: local-only (D-956)

No `git push` / `git fetch` / `gh`. Commit locally; driver integrates; `git merge main` when told. Gates R-4a; READY lines say **"local-only mode, PG17-unproven"**. Node: `export PATH=/home/claude/.cache/node-v24.22.1/bin:$PATH`; own `npm ci`. 9 GiB / 4 cores shared with lane item6: one test process at a time, `--no-file-parallelism`, `timeout 600`. **Standing delegation (D-1129):** new §1 triggers proceed on the team's documented recommendation, logged with the delegation source.

## Scope — the named writer gaps (O-20 & co.), one build unit per branch off latest `main`

1. **`basics` rows (D-413):** basicType 11 rows so `transType` passes Skattestyrelsen's value check — writer under `src/export/`, real values from config/journal only, never fabricated.
2. **Company/location address** (F-4/F-5): `taxRegistrationCountry`, address blocks from the company record.
3. **`periods` + `vatCodeDetails`**: derived from the journal's Z-report periods and the VAT config.
4. **Employee children**: depend on item 5 (staff) — already merged; read from the staff tables.
5. **XSD v1.0.4 validation harness** in tests: generate → validate against `tools/authority/saf-t.zip`; keep the Skattestyrelsen v1.0.9 pipeline check where runnable (as 2b's V-2 did).

Each unit: own branch `lane/saft2-*` off latest `main`, gates R-4a, independent review, READY TO MERGE line in STATUS.

## Boundaries (from the original saft lane — still binding)

- **Never use a real certificate or read a key file** (S-2). Only the dev certificate path 2b used. Real OCES3 VOCES path stays the human's.
- Legal-meaning questions are S-5: write the question in STATUS *BLOCKED — needs human*, keep building the rest.
- **Owned paths:** `src/export/**`, `tests/export/**`, `.planning/saft-export/**`, `.planning/lanes/saft2/**`, `.planning/DECISIONS.md` (your range). Do NOT touch `src/checkout/**`, `src/reports/**`, `src/drawer/**`, `apps/till/**` (item6's), driver-only files (R-3).
- No schema changes; the writer is schema-free until told otherwise.

## Gates & exit

R-4/R-4a per `_COMMON.md`. 3 failed gate rounds → park (R-8). **Exit:** the four gap units READY-or-merged, validation harness green locally, STATUS final with a *For the driver* note.
