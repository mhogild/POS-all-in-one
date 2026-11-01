# TEAM-EVAL — retro scores per episode

New entries on top. Full evidence lives in each episode's RETRO.md; this is the index `retro` reads
to find recurrences and UNAPPLIED graduations.

---

## 2026-11-01 · item 5, staff PIN & authority (lane `staff`, 10-10 → 11-01, checkpoint `0afa004` on `cf50bcb`)

Detail: `.planning/retro/2026-11-01-item5-staff.md`. No decision id taken (none allocated; the driver logs one).

- **Scores:** outcome 2 · intent 3 · comms 3 · process/gates 3 · efficiency 3 (plus: faithfulness 4 ·
  escalation 4).
- **Weakest link:** the item-4 memory fix (P3) was never adopted. The integrations therefore gated only the
  briefed files: `tests/export` ×8 stayed red on `main` from row 42 to row 53, `import-boundary` from row 46 to
  row 53, row 47 merged over red (D-795), and the one-vitest rule was broken 3× with one reviewer starved (D-900).
- **Went well (keep):** D-883 (U-A7b waited for U-A7c, so `main` stayed runnable); the DECISIONS rebuild is
  byte-identical every time and planning-branch ancestry is checked (item 4's weakest link did not recur); review
  caught absent controls (H-1) and the integrator's own overclaim; D-388 foreign-origin probes.
- **Findings:** a never measured 4/4 `[RECURRING ≥2×]` → P2 · b memory rule `[RECURRING ≥2×]` → flock slot + P3
  (driver) · c gate scope 2× in one item (held, not graduated) → `vitest related` (driver) · d merge over red
  `[RECURRING ≥2×]`, no change (logged §2) · e "Playwright cannot run": the browser launches with libraries from session scratch (`playwright test` never attempted); the libraries sit in session
  scratch; pessimistic environment default `[RECURRING ≥2×]` → P4 `skills/verify-changes/SKILL.md` · f PG17
  unproven `[RECURRING ≥2×]` → Waiting row + local PG option (driver) · g integrator hand fixes, all reviewed, no
  change · h limit cut-offs, handled · i merged with no review on record `[RECURRING ≥2×]` → P5
  `agents/integrator.md` step 1 · j id slips → P1 · k overclaims, review caught them · l second driver (same
  incident as D-553) one-off · m item-4 driver-adoptable fixes 0 of 4 adopted, one-off.
- **UNAPPLIED (re-listed):** P1, P2 (Telegram id 22, no answer). **Graduations to send:** P1, P2, P4, P5 in one
  message. **DRIVER-UNADOPTED:** P3 memory unit, KR reader + S-3 asks, refused-artifact rule, font pin.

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
