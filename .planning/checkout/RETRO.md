# RETRO: item 4, order entry & checkout (lane `checkout`)

**Written** 2026-10-31 by retro, on `main` `5289ba9` (checkpoint merged, RUN row 32). **Proposes only.** Nothing
under the plugin and no `permissions` setting was touched (ESCALATION §5). Decision: D-620.

**Episode.** Lane `checkout` opened 2026-10-10 (D-227). U-K1…U-K6 built 10-10 → 10-12 on a Windows/Herdr machine.
`main` then had **no commits at all from 10-13 to 10-24**, and RUN.md has no log line for that gap. The units
were integrated on this VM 10-25 → 10-28 (RUN rows 16, 19, 21, 22, 25, 26, 27, 29). The checkpoint landed 10-31
(row 32).

**Evidence located.** Local transcripts cover 2026-10-25T17:59Z → 10-31 only: `5fd1f2e6` (10-25 → 10-28),
`b9641d2f` (the peer driver, 10-28 → 10-31), `051fe59b` and `205ed0ac` (10-31). They overlap the integration
and checkpoint commits. **No transcript covers the lane's build days (10-10 → 10-12)**, because those ran on
another machine. That part is scored from git, `origin/lane/checkout` and `lane/checkout-next` STATUS, and
DECISIONS. No earlier `TEAM-EVAL.md` or RETRO exists in this repo. The plugin's changelog lists no POS
graduations, so there is **nothing UNAPPLIED to re-list**.

---

## 1. Outcome before process

| Measure | This episode | Across items 2b, 3, 4 |
|---|---|---|
| KR moved as predicted | 0 | 0 of 3 |
| Never instrumented / not measured | KR1.1, KR1.2: the instrument (the journal, D-409) exists. **The script that reads it does not** (OUTCOME.md). | 3 of 3: 2b KR2.1 "too early"; item 3 KR1.3 "never instrumented"; item 4 "never instrumented in practice" |
| Discovery killed / pivoted | D-400 "validated with assumptions" (value and usability *accepted*, not retired) | kills **0**; pivots 2 (item 3 RESHAPED; item 6 PIVOTED on 10-31, after this episode) |

This is the delivery-factory shape the skill warns about. It is not caused by laziness: the measuring round
needs real baristas (S-3). It is caused by **nobody asking for that round**. S-3 Q5 lives in the lane
STATUS under "BLOCKED — needs human" as "yours". It is **not in RUN.md "Waiting on the human"** and was never
sent over the channel. Item 3's KR1.3 owner session is in the same state.

## 2. Scores (1–5)

| Dimension | Score | Evidence |
|---|---|---|
| **Outcome** | **2** | All 9 PLAN units are on `main`. KRs are unmeasured, PG17 is proven for nothing (D-224), AC-12 is partly unproven (D-440), and no person has used the till. SUMMARY says "closed for build, not done" — honest, but it is the third such close in a row. |
| **Four risks** | **2** | Value: accepted, not retired (UQ-1 unrun). Usability: heuristic and agent-only (prototype FINDINGS, headless Chromium). Feasibility: retired on PGlite; PG17 unproven. Viability: S-5 Q2–Q4 open with written interims (D-402, D-420, D-406). That is defensible, and correctly logged as expensive or low-confidence in SUMMARY §5. |
| **Intent / AC fidelity** | **3** | 11 ACs met. **AC-11:** SPEC §4 asks for O2 **and O8**; the e2e rang O2 plus a card sale, and O8 was never run. **AC-12:** its own first clause ("every category" @1024, no mid-word breaks) failed at row 27 and on the base fake. It is recorded as "met with notes" (D-560). By the skill's standard this is **unproven**, and the D-440 text itself says so. Strong on what the SPEC protects: no `recordCorrection`/`verifyEmployeePin` route (AC-10 scan, row 29 check), and D-440-lane chose the safer cashier copy. |
| **Comms under parallel work** | **2** | The lane's planning branch `origin/lane/checkout` (16 commits to `a1e370c`, 10-12) was **never merged to `main`**. Rows 25/26/27/29 merged unit branches and `lane/checkout-next` only. Results: D-437 was missing until row 32. The lane's D-438, **D-439 and D-440** clash with different `main` entries of the same ids. `main`'s `apps/till/web/src/ui/Till.tsx:119-127` implements lane-D-440 (FINALISE_REFUSED stays "not completed"), whose text is not on `main`, while `main`'s D-434 (B) says the opposite. The checkpoint read the 10-11 STATUS on `lane/checkout-next` (`ced07b9`); the 10-12 STATUS on `origin/lane/checkout` already knew the `0011` target. Two drivers were live at run start (D-553). |
| **Process / gate adherence** | **4** | Every unit had an independent review. U-K5a and U-K5b had dedicated security reviews (D-437; D-440 cites a PASS). The verifier ran on U-K3b, U-K4b (round 1 **NOT VERIFIED**, a real double-tap defect caught and fixed via D-432), U-K6 and U-K5a; U-K5b was partial. Integrator edits were reviewed at rows 25 (B-K6 nits), 26 (PASS), 27 (B-K5b nits incl. D-439), 29 and 32. The driver's own batch-9 fix was reviewed. **Misses:** integrator step 2 / LANES R-5 step 1 (merge the planning branch) was skipped 4×. U-K5b went to `main` without a READY line, by driver override (D-440, disclosed). `apps/till/web` vitest was not run at row 27. |
| **Faithfulness of reporting** | **4** | "PG17-unproven" appears on every row. Unproven heavy files were named on the READY line (D-435). D-562 reports both "unproven" and "green". "Not marked READY" was said plainly at row 27. **Deductions:** AC-12 "met with notes" (above). SUMMARY §5 and B-4 call the D-437/D-438 record gap "closed" while lane D-439/D-440 are still missing. SUMMARY §5 describes D-434 (B) as shipped, but the code follows lane-D-440. SUMMARY points readers at a gate record a day older than the lane's latest. |
| **Efficiency / context hygiene** | **3** | Building was fast: 9 units in 3 days. Every integration and review ran in a fresh subagent. **Waste:** a 12-day hole with no record (10-13 → 10-24). The ~13 h D-433 memory-gate stall (D-554). ~35 min of three coders waiting on a mis-scoped "any vitest?" check (STATUS). Batch-7's gate was killed by low memory and rerun only "on the human's word" (row 22). Approval-prompt stalls on 10-10/10-11 (D-231). The SUMMARY was written **four times**: lane `5928bf2` 10-12, refused 10-28 10:24Z, refused 10-28 16:28Z, placed by the driver 10-31. **Tokens:** ~2.47 M output tokens across the 10-25 → 10-31 sessions (26 subagents, all scopes, not attributable to item 4 alone). There is no token record for the lane days. |
| **Escalation discipline** | **4** | S-1 Q1 (D-421) was in §4 shape in PLAN §4, filed before U-K5b existed, and answered the same day. Conditions 1–9 became proving tests. D-229 (PIN design) was well-formed. No §1 case was missed: D-438 uses synthetic data only; the D-439 test skip on an S-1-A surface was seen by review (B-K5b); D-428's `fs.allow` widening was reviewed. S-5 Q2–Q4 were filed with interims and nothing waited on them. **Gap:** the one ask that would unlock the outcome (S-3 Q5, the barista round) was never sent. Under 2.0 rules, gate scheduling twice went through the human (row 22 rerun; lane D-439 "human direction"); under 3.0 that would be a stall. |

**Weakest link.** The lane planning branch `origin/lane/checkout` was left unmerged through four integrations.
`main` now carries code (`Till.tsx:119-127`) whose decision (lane D-440) is absent, contradicted by the
`main` record (D-434 (B)), and whose id (D-440) is used on `main` by a different entry. Integrator step 2 and
D-212 already forbid this; nothing checks it mechanically.

**What went well (do not tune away).**
- The verifier's NOT VERIFIED on U-K4b round 1 caught a double-tap that skipped the locked state, which unit
  tests had passed. The 16/16 and 24-case sweeps afterwards are the model.
- The S-1 question was filed **early**, during PLAN, so U-K5b never waited.
- "Unproven, not passed" discipline: D-435, D-440, D-562 and "PG17-unproven" on every merge row.
- STATUS "For the driver" carried real cross-item risk forward: D-434 (C), the double-charge risk for item 10.
- Integrations found real defects: the verify-batch v1 validator (D-523) and the K5a × S-U2 null employee (D-438).

## 3. Record defects this retro found (fix now; driver/integrator; not team-definition edits)

1. **Merge `origin/lane/checkout` @ `a1e370c`** through the integrator. Lane D-439 and D-440 need new ids from
   the driver range, appended verbatim like D-554. Keep `main`'s SUMMARY over the lane's 10-12 `5928bf2` draft.
2. **SUMMARY §5 / B-4:** the record gap is not closed (lane D-439, D-440). D-434 (B)'s FINALISE_REFUSED
   reading is superseded in code by lane-D-440.
3. Optional, the driver's call (not re-litigated here): AC-12's first clause reads "unproven" by the gate
   standard (D-560 chose "met with notes").

## 4. Patterns, with occurrences

| # | Pattern | Occurrences (evidence) | Count | Tag |
|---|---|---|---|---|
| A | **Lane records not merged → `main` missing decisions, ids clash, STATUS stale.** Two forms: a planning branch left out of the merge, and ids allocated outside one's range. | Planning branch left out: D-212 (o4-1, 10-01, review MEDIUM); rows 25/26/27/29 (10-28, `origin/lane/checkout` never merged: D-437, lane D-438/D-439/D-440, 10-12 STATUS, lane SUMMARY). Ids from the wrong range: driver D-438, integrator D-439, driver D-440 (10-28, all in checkout's D-400…D-449 range, per D-550); D-515…D-517 (driver); D-517 three-way (10-31: agent-team v3 catchup on `main`, saft U-O1a integrator, staff U-A5b) → D-550/D-523. Identical-copy union duplicates D-160…D-168 and D-300…D-307 (10-04) were already fixed by R-9. Stale downstream record: CLAUDE.md at 1.17.0/`0010` until checkpoint (D-563). | ≥ 2 episodes each form | `[RECURRING ≥2×]` |
| B | **Shipped, never measured; the S-3 round never asked** | 2b KR2.1, item 3 KR1.3, item 4 KR1.1/KR1.2 (OUTCOME.md ×3). The checkpoint skill already flags this. | 3 | `[RECURRING ≥2×]` |
| C | **Heavy tests unproven / runs killed / stalls on memory** (PGlite instances growing per file) | 10-01 low-memory event; 10-03 catalogue stalled ~1.5 days; 10-10 S-U1a suite killed; 10-11 batch-7 killed (row 22), U-K6 `tests/core` 3.5 GB incident; D-433/D-435 five files unproven at READY; D-554 13 h stall; D-551 sizes the run to 2 lanes because `finalise.test.ts` > 4 GB | ≥ 7 | `[RECURRING ≥2×]` |
| D | **Subagent Write of a phase artifact refused as a "report file"** | 10-28 10:24Z checkout lane worker (`a824dc03`); 10-28 16:28Z checkpoint writer (`acb08736`); 10-31 ~18:55Z solution-lead (RUN log). The first two returned the text and nobody placed it, so the SUMMARY slipped 3 days. The retro's own brief carries the same harness rule. | 3 | `[RECURRING ≥2×]` |
| E | **Browser-only defects** | D-388 (admin 403; no browser ever ran) and D-440 (5 e2e fail in headless Chromium with fallback fonts; U-K4b's 10-11 pass on the same fake is not comparable). Both times the browser gate *worked*. What recurs is an unpinned browser/font environment. | 2 | `[RECURRING ≥2×]`, low cost |
| F | **Second live session/driver** | D-553 (peer driver live 3 days); an idle human session in the same cwd on the same day (RUN.md) | 1 (+1 latent) | one-off |
| G | **Gate scheduling routed through the human** | row 22 "rerun on the human's word"; lane D-439 "human direction" (both 2.0 era) | 2, pre-3.0 | one-off under 3.0 rules; watch |

## 5. Proposals, ranked (at most three)

### P1 · team-definition (needs the human's yes) · `agents/integrator.md` § "The queue", step 4 — pattern A

Step 2 already says to merge the planning branch; it was skipped 4× because nothing checks it. This makes it a
check, and closes the id-range hole in the same sentence.

```diff
 4. **DECISIONS.md check on the integration branch itself**: `git diff origin/main -- .planning/DECISIONS.md`
    shows no removed lines; every `## D-<n>` heading is unique. Identical duplicates (union merge
    kept the same entry twice) → delete the later copy and log it; two *different* entries with one
    ID → back to the lane.
+   Also: every lane planning branch whose units are in this merge is an ancestor of the head
+   (`git merge-base --is-ancestor origin/lane/<lane> HEAD`, else merge it now); every `D-<n>` the merged
+   diff cites resolves to exactly one heading; and an id you allocate comes from the driver's reserved
+   range, above the highest `## D-<n>` on `main` and every `origin/*` branch.
```
**Prune in the same pass:** delete the last bullet under "Rules" ("`ESCALATION.md` §1 applies to you like
anyone else; pushing `integrate/*` and `main` … is routine, not S-4"). It restates ESCALATION §1's S-4 "is
not" column, and ESCALATION outranks this file anyway.
**Would have caught:** D-437 (cited by D-439 and commit `2d5881b`), lane D-438/D-439/D-440, both D-517
clashes, and D-212.

### P2 · team-definition (needs the human's yes) · `skills/checkpoint/SKILL.md` § "Close the outcome loop first" — pattern B

```diff
 never instrumented*. A missed prediction is the most informative thing the team produces; flag it
-for `retro`. "Never instrumented" twice is a `[RECURRING ≥2×]` retro candidate, not a third log line.
+for `retro`. An instrument counts as shipped only when the script that reads the KR from it is committed
+and has produced a number on a synthetic run; a measurement that needs real people (S-3) is sent as one
+§4 ask over the supervisor channel and listed in `RUN.md` "Waiting on the human" — never left as "the
+human's" in a STATUS file.
```
**Prune:** the replaced sentence (it pointed at exactly this graduation). The file gets one line longer net.
**Driver may adopt now, without waiting for the yes:** a small unit that writes the KR1.1/KR1.2 reader over
the journal (D-409) and runs it on a synthetic SESSION-KIT round. Then send one S-3 ask for the barista round
(item 4), and a separate one for the owner session (item 3 KR1.3), since §4 says never bundle.

### P3 · driver may adopt (no human needed) · `BACKLOG.md` B-4 → a scheduled unit in `RUN.md` "Queue" — pattern C

Promote B-4's "heavy core test files leak PGlite memory" from a backlog line to the **next unit before any
further unit touching `src/core`**, owned by tech-lead. Acceptance: `tests/core/finalise.test.ts` run alone
peaks below 1.5 GB (today it is > 4 GB, D-435), and the five D-435 files run in one directory pass on this VM.
This is a code fix, not a rule, so no team-definition edit is needed. It retires the D-433/D-554 gates, the
2-lane cap's main input (D-551), and every "unproven: memory" line.

### Below the line: logged, not proposed this round

- **D (Write refused, 3×):** this is a harness rule, not a plugin rule. **Driver may adopt** a RUN.md "Standing
  run rules" line: *a phase artifact a subagent could not write is written by the driver from the
  subagent's returned text, verbatim, in the same turn, and committed*. If it recurs after that, graduate it to
  `skills/checkpoint/SKILL.md` step 8.
- **E (browser environment):** **driver may adopt.** Pin the e2e fonts (ship the design and monospace faces in
  `apps/till/web`'s test config). Each verify line records the browser build and the font set. B-K5b's re-run
  then has something to compare against.
- **F (two drivers):** one-off. If it recurs, the candidate is an `autonomous` run-start check for other live
  sessions with this cwd.
- **Lane STATUS behind the integrator's renumbering** (0010→0011, 1.17.0→1.19.0): folded into A. The 10-12
  STATUS on `origin/lane/checkout` was current; the stale one was on the wrong branch. For CLAUDE.md, **driver may
  adopt**: every integrator brief names CLAUDE.md's contract/migration line (row 32 did this).
