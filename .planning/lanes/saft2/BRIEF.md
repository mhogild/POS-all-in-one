# Lane brief — saft2 (item 16, SAF-T Cash Register writer — the GA blocker)

Opened by the driver 2026-12-01 ~17:40Z after the human asked to "build more vast" (D-1191). Lane budget 2/2 now: item6 (wF) + saft2 (wG).

**Scope:** roadmap item 16 — make a generated SAF-T export validate against XSD v1.0.4 (`tools/authority/saf-t.zip`) and emit every mandatory element in `docs/SAFT-SUFFICIENCY.md` from real data. Known buildable gaps (ROADMAP "Where we are" + BACKLOG):
- `basics` rows: `basicType` 11 for `CASH`, `CARD_MANUAL`, `CASH_ROUNDING` and `lineType` `article` (D-413) — unblocks Skattestyrelsen v1.0.9 value check (`NO_RELATION_TO_BASICS_FOUND` / `WRONG_PREDEFINED_BASIC_USED`, O-20).
- `company`/`location` address + `taxRegistrationCountry`; `periods`; `vatCodeDetails`.
- `employee` mandatory children (`dateOfEntry`, `timeOfEntry`, `firstName`, `surName`) — item 5 data is on main now.

**Blocked on the human (do NOT ask repeatedly — D-1190; mark BLOCKED in STATUS, proceed around):**
- supplier/software legal name (`softwareCompanyName`) — S-5/advisor; OCES3 VOCES certificate path — S-2. Only a dev certificate has signed.

**Rules:** local-only, no push/fetch/gh (D-956). Branch `lane/saft2`, unit branches `lane/saft2-*`. Decision ids **D-1280…D-1329**. DECISIONS.md append-only, unique `## D-` headings. Gates serial, one process, `timeout 600 npx vitest run <dir> --no-file-parallelism`; typecheck + `lint:append-only`; worktree `node_modules` must resolve tsx (symlink to `/home/claude/projects/POS-all-in-one/.claude/worktrees/integrate-dayend-ud7a2/node_modules` if spawn-based tests fail MODULE_NOT_FOUND). SAF-T validation: `tools/authority/saf-t.zip` XSD; SAF-T gate B v1.0.9 needs `PYTHON_V109` (skip if unset, say so). Contract: adding event types = migration + CONTRACT bump (next free version after 1.34.0; next migration after 0014 is 0015 — item6's U-T1 took 0014 on its lane branch, coordinate via STATUS, renumber at integration per R-2). Report in `.planning/lanes/saft2/STATUS.md`; commit locally, never push.
