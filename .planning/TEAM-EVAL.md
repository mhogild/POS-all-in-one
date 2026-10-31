# TEAM-EVAL — retro scores per episode

New entries on top. Full evidence lives in each episode's RETRO.md; this is the index `retro` reads
to find recurrences and UNAPPLIED graduations.

---

## 2026-10-31 · item 4, order entry & checkout (lane `checkout`, 10-10 → 10-31, `main` `5289ba9`)

Detail: `.planning/checkout/RETRO.md`. Decision D-620.

- **Scores:** outcome 2 · intent 3 · comms 2 · process/gates 4 · efficiency 3 (plus: four risks 2 ·
  faithfulness 4 · escalation 4).
- **Weakest link:** `origin/lane/checkout` (planning branch) was never merged in four integrations. `main` runs
  lane-D-440's FINALISE_REFUSED behaviour (`Till.tsx:119-127`) without its decision, and `main`'s D-438/D-439/D-440
  are different entries.
- **Went well (keep):** U-K4b NOT VERIFIED → fixed (D-432); S-1 filed during PLAN; "unproven, not passed"
  on every row.
- **Findings:** A record merge/id integrity `[RECURRING ≥2×]` → P1 `agents/integrator.md` (team-def) ·
  B never measured `[RECURRING ≥2×]` (3/3 items) → P2 `skills/checkpoint/SKILL.md` (team-def) + KR reader unit
  (driver) · C PGlite test memory `[RECURRING ≥2×]` → P3 B-4 unit (driver) · D artifact Write refused
  `[RECURRING ≥2×]` → RUN.md rule (driver) · E browser font environment `[RECURRING ≥2×]` → pin fonts (driver) ·
  F two drivers (one-off) · G gate scheduling via the human (pre-3.0, one-off).
- **Graduations sent:** P1, P2. Status: **awaiting the human's yes** (re-list as UNAPPLIED at the next retro
  if unanswered).
