# STATUS — lane `catalogue`

## Now
2026-10-09 — **Item 3 exit MET.** Re-checkpoint after U-C6 merged. **Start at
`.planning/menu-catalogue/SUMMARY.md`.**
- **Build:** complete, and **all of it is on `main`**: U-C1…U-C5 and U-C7 by `765d6b3`, U-C6 as
  `5de7743` (D-223), integration CI `37981098564` green on both legs.
- **BRIEF exit:** ACs met ✓ (35/35: 26 met, 9 met-with-notes, 0 not met, 0 unverified) · merged via
  the driver ✓ · SUMMARY ✓.
- **`main` no longer carries the D-388 browser-POST defect** (U-C6 brought `Referrer-Policy:
  same-origin`).
- **KR1.3:** **UNMEASURED**. It needs the human's S-3 session (`OUTCOME.md`). Item 3 is closed for
  build, not for outcome.
- **V-8 real-browser admin smoke on `main`:** **PASS** (2026-10-09, real Chrome via Playwright, `main` 5de7743): `Referrer-Policy: same-origin`, CSP unchanged; T2 price save, product create and group attach each 303 with `Origin: http://127.0.0.1:<port>` (never `null`); a whitespace name → 400 with the Danish field error; preview read-only (0 forms); no CSP violations. CI for that SHA: integration run `37981098564` green both legs (the `main` push run `37982942975` never started — billing block, not a code failure).
- **In progress (optional for exit):** U-C8 admin polish (D-389/D-390) on `lane/catalogue-u-c8`,
  built `8366141`, in review (security review + CI + real-browser check).
- **Lane's remaining work:** (1) U-C8 through its gates to READY; (2) record the V-8 result in
  SUMMARY §2/§6; (3) re-checkpoint if U-C8 lands. Then the lane is done; item 4 owns the till.
- **Docs:** `docs/ARCHITECTURE.md` now has "As built — the catalogue (item 3)" on this branch
  (insert-only, R-2); it reaches `main` with the lane merge.

Stop condition: BRIEF exit (item 3 ACs met + merged + SUMMARY.md), an S-trigger with nothing else to
move, or 3 failed gate rounds on one unit (R-8).

## Done
- Discovery — `.planning/menu-catalogue/DISCOVERY.md`, verdict **RESHAPED** (D-140…D-153).
  Model: category → product with 0–3 option axes (variants = combinations, own price + immutable
  `artID`) + reusable modifier groups (min/max). VAT-inclusive integer øre, archive-never-delete,
  append-only price history, `company_id` on every row. Admin = localhost-only Danish web admin at
  `apps/catalogue-admin/` (test instrument + M1 surface), no sale/refund/correction route.
  Catalogue is upstream-only: core/journal/receipt must never import it (snapshot rule, D-143).
  `proto` FINDINGS.md not on `main` yet → shape is a logged assumption (D-148), revisited at PLAN.
- Spec — `.planning/menu-catalogue/SPEC.md`, 26 testable ACs (D-154…D-159). Till-view contract:
  variant = sellable unit; item 4 owns line numbering/qty/ex-VAT (D-155).
- Research — `.planning/menu-catalogue/RESEARCH.md` (`4343a3c`, D-160…D-163). Priced/free modifier =
  own sale line; item 3 changes no journal table and does not bump the contract; first schema unit =
  one migration (provisional `0003_catalogue.sql`, 10 new tables, no existing table touched).

- Plan — `.planning/menu-catalogue/PLAN.md` (`352e476`, D-164…D-166); units U-C1…U-C6. Reviewer
  check of RESEARCH+PLAN: **PASS-WITH-FIXES**, 9 fixes applied `1744632`/`409e6d4` (D-167). DoR met
  for U-C1.

- **S-1-A resolved — human YES (2026-10-01), logged D-168:** admin may ship unauthenticated on
  127.0.0.1 only, never deployed/tunnelled, with AC-20 checks, until item 5 adds auth. U-C5/U-C6
  merge gate lifted.
- Branch naming: unit branches are `lane/catalogue-<unit>` (R-1 as amended, D-212).

- **U-C1 built** — `lane/catalogue-u-c1` head `06b0f75` (schema `0003_catalogue.sql`, 10 tables;
  contract stub; pure helpers). Local PGlite: typecheck + lint clean, 955 pass / 7 skip. Review in
  progress. Postgres 17 **unproven** until CI.
- **Human decision 2026-10-01 (renumber):** the coder's rename `0003_catalogue.sql → 0004` was denied
  by the permission classifier; the **driver** chose "leave it for the driver" (2026-10-01; earlier mis-attributed here to the human). U-C1 is NOT merged with
  main 5b6f44b; it goes READY on its pre-merge head and the driver renumbers at integration (R-5).
  Driver confirmed (deliberate, R-2/R-5): CI on the driver's `integrate/` branch proves it against
  current main. Do not re-attempt the rename.
- U-C2 (`lane/catalogue-u-c2`) and U-C3 (`lane/catalogue-u-c3`) started off U-C1's head.

- **U-C3** — head `64eabb0`: review **APPROVE** (after nit fixes); CI run `36920582675` **green both legs**
  (PGlite + Postgres 17; catalogue modifiers/option-history/tenant-c3 ran on PG). Verify
  **PASS-WITH-NOTES** — but at `64eabb0` option names still accepted tab/ZWJ (built on U-C1's older
  head). U-C1 merged into U-C3 → `cad41fe`; CI on `cad41fe` pending, then READY.
- **U-C1** — now READY at `d2e15af` (above). History: was READY at `d2e5667`, **withdrawn** on the driver's heads-up: after U-O4-2 (migration 0004,
  contract 1.8.0) table privileges are fail-closed, so U-C1 needs a `DO $grants$` block (DC-13) —
  in progress — and, once main has U-O4-2, `PRIVILEGE_MATRIX` entries. Our migration → `0005` at
  integration (driver renumbers). Re-review + CI, then READY again.
- **U-C2** — head `4fb2da2` (contains U-C1 `d2e15af`): review **APPROVE** (after two REQUEST-CHANGES rounds; DC-9, DC-11, DC-12, DC-14); CI `37196640543` green both legs as pos_app (deterministic race tests ran on PG). **Verify pending — blocked by the stale lane test lock.** Main 6aeb772 merged → `e11a13a`, CI pending.

- **U-C4** (till view, listArticles, Café Prøve seed, barrel, import-boundary/journal-isolation, AC-14
  real sale) — head `27651d7` (= U-C2 + U-C3 + main 6aeb772): review **APPROVE** at round 3 of 3
  (R-8; rounds 1–2 CHANGES REQUESTED on the AC-17 boundary — DC-17→DC-18→DC-19/20); CI `37206008400`
  green both legs, every U-C4 file ran unskipped on Postgres 17 as pos_app (real-sale = the PG proof of
  RESEARCH R-1/R-6). **Verify pending — blocked by the stale lane test lock.** Residual N-1 (journal
  write built from the imported `JOURNAL_TABLES` constant evades the coarse belt) carried into U-C5.
- **U-C5** → READY (below).
- **Proto reconciliation** — `.planning/menu-catalogue/RECONCILE-PROTO.md` (`cc36bb2`, fixes `b89fa75`;
  D-373…D-381). Verdict: our variant model works for the till (axes project as required single
  "variant" groups; base price derived) — no restructure, no contract bump. Adopt now: short labels,
  default value/option (+ fallback), removal presentation (set-at-create, min 0, deltas 0), `available`
  (*Kan sælges*), ≤ 12-per-category warning. Defer: per-item overrides, colourToken, size-dependent
  modifier price, `inlineVariantGroupId` (UQ-1). Plan check **PASS-WITH-FIXES**, all 10 fixes applied.
- **U-C7** → MERGED (765d6b3). History — `a9e30e2`:
  review **PASS-WITH-NOTES** (no §1 finding, D-383), CI `37221271201` green both legs (lead-verified from
  the log), verify **PASS-WITH-NOTES** (143/144 real-service checks; the 1 was the verifier's script).
  Now absorbing main 29caa5b (saft `0006`) and renumbering to **`0007`** (D-384), then CI → READY.
- **U-C6** (Danish owner UI + read-only preview) — head `a380a4a`: dedicated security review **APPROVE** (rounds: REQUEST-CHANGES → APPROVE-WITH-NITS → APPROVE; never an S-1 finding; D-385…D-387); CI `37229876229` green both legs. AC-25 round 1 FAILED (browser POSTs 403, D-388 — gate round 2 of 3, R-8) → fixed `b3c3872`; **AC-25 re-verify in real Chrome PASS-WITH-NOTES** (T1–T4 meet DISCOVERY §8 keys; every browser POST 303 with the real Origin; D-387 rollback, AC-33 warning, AC-35, error flows, 768/390 px all verified). Security re-review + CI on `b3c3872` pending → READY. Usability notes → **U-C8** polish before the KR1.3 session (D-389).

## READY TO MERGE
Nothing. U-C6 below **merged as `5de7743`** (CI `37981098564`, both legs green); entry kept for the
record. U-C8 will land here when it passes its gates.

### ~~U-C6 · Danish owner UI + read-only till preview (+ D-388 admin fix)~~ MERGED `5de7743`
- **Unit branch:** `lane/catalogue-u-c6` · **head `b3c3872`** (contains main `765d6b3`; diff vs main is U-C6 +
  the D-388 header fix in `apps/catalogue-admin/headers.ts`).
- **Lane planning head:** `lane/catalogue` @ the commit adding this entry (D-385…D-389; PLAN AC-20 amendment rides on the unit branch, not the lane, to avoid a line conflict).
- **Fixes a defect on main:** since U-C5 every real-browser form POST to the admin is 403
  (`Referrer-Policy: no-referrer` → browsers send `Origin: null`). This head sends `same-origin`; the
  guard is unchanged and still refuses `null` (D-388).
- **CI:** run `37978023162` on `b3c3872` — success both legs (PGlite; Postgres 17 as pos_app).
- **Review:** dedicated **security** review (§1 tripwire) — REQUEST-CHANGES (misleading partial-save
  summary) → APPROVE-WITH-NITS → APPROVE (nits) → **APPROVE** (D-388 fix). **Never an S-1 finding.**
  D-168's conditions hold: 127.0.0.1 bind, loopback Host, same-origin Origin on writes, no CORS.
- **Verify (AC-25):** round 1 at `a380a4a` **FAIL** (browser POSTs 403 — found D-388); re-verify at
  `b3c3872` in real Chrome **PASS-WITH-NOTES**: T1–T4 meet the DISCOVERY §8 success keys (T1 both ways,
  T2 40,00, T3 preview, T4 6 variants with 6 distinct varenumre); every browser POST 303 with the real
  Origin; AC-23 (preview read-only), AC-33 (13th product warns, not refused), AC-35 (short label,
  Standard on value/option, Fravalg "Uden" chips with server-forced 0 prices, Kan sælges greyed
  "UDSOLGT"), error flows incl. D-387 rollback, 768/390 px no overflow, no CSP violations. **Proves the
  tasks are completable — KR1.3 (owners unaided) is unmeasured; it is the human's S-3 session.**
- **R-8:** U-C6 used 2 of 3 failed gate rounds (review round 1, AC-25 round 1).
- **Follow-up:** U-C8 admin polish before the first KR1.3 session (D-389).

## For the driver
- **KR1.3 session kit note (D-390):** with U-C8, T1's "create Mælk" step meets a duplicate-name warning
  (Café Prøve already has Mælk) → "Brug den eksisterende". Whoever runs the S-3 session should expect it.
- **U-C8** (admin polish before the KR1.3 session, D-389/D-390) — built `8366141` on U-C6; security
  review + CI + real-browser check running.
- **Checkpoint — FINAL proposed edits on `main` (re-checkpoint 2026-10-09, after `5de7743`).** Not
  made here: the lane is planning-docs-only and these files are the driver's.
  - **ROADMAP.md** → "▶ You are here": **item 3 closed (build)** — all units on `main` (`5de7743`),
    35/35 ACs met (26 met, 9 with notes), see `.planning/menu-catalogue/SUMMARY.md`; **KR1.3
    unmeasured** (human's S-3 session, DISCOVERY §8); U-C8 polish optional, before that session.
    Move the diagram's ▶ off the checkout prototype / item 3: **next = item 4 can open** (its
    hand-off is RECONCILE-PROTO §9 + SUMMARY §6).
  - **RUN.md:** row 11 (U-C7) → merged `765d6b3`, integration CI `37972330630` ✅. Add a U-C6 row →
    `integrate/catalogue-5`, CI `37981098564` ✅ both legs, merged `5de7743`. Lane `catalogue` →
    "item 3 closed (build); SUMMARY written; KR1.3 unmeasured; U-C8 optional polish in review".
  - **CLAUDE.md "Current state":** date it 2026-10-09; **items 1, 2a, 9, 2b and 3 done**; item 3 →
    "closed (build), U-C1…U-C7 on `main`, SUMMARY at `.planning/menu-catalogue/SUMMARY.md`; **KR1.3
    unmeasured (S-3)**; admin is localhost-only and unauthenticated until item 5 (D-168) — widening
    it is S-1"; **next = item 4 can open**. Migrations: **through `0007`** (`origin/main`
    `db/migrations/` checked 2026-10-09: `0001`…`0007`, no `0008`; write `0008` only after saft
    S-U-6 merges). Add the D-388 lesson: a real-browser smoke is a required gate for a
    browser-facing surface.
  - **README.md:** "Next" still says "prototype, then item 3" → item 3 closed (build), next item 4;
    mention `apps/catalogue-admin` (`npm run admin`, 127.0.0.1 only, in-memory data).
  - **docs/ARCHITECTURE.md:** the catalogue component is **done on `lane/catalogue`** (new section
    "As built — the catalogue (item 3, 2026-10-09)", inserted before "Component view"; insert-only).
    Still the driver's on `main`: the header **Status** line ("the event core is built") and the
    **Stack** paragraph and closing ERD note (they say migrations `0001`, `0002`) are stale — say
    "through `0007`".
  - **V-8 admin smoke on `main`:** PASS on 5de7743 (recorded in SUMMARY).
- ~~**Defect on main (U-C5, D-388)**~~ **RESOLVED by `5de7743`** (U-C6 merged). History: the merged catalogue admin cannot save from any real browser — every
  POST is 403 because `Referrer-Policy: no-referrer` makes the browser send `Origin: null`. Read-only
  pages work. The fix lands with U-C6 (`headers.ts` → `same-origin`; guard unchanged). No data or
  security exposure — it fails closed. Process lesson logged in D-388.
- **CLAUDE.md** migrations line → "through `0007`" (superseded by the final checkpoint edits above).
- **R-9/R-10 checked:** no catalogue worktree has a `node_modules` junction; no unit branch carries
  DECISIONS edits since D-169 (U-C1, already merged).
- **Admin process left running on 127.0.0.1:4317** since 2026-10-04 21:54, started from the **main repo**
  (`POS-all-in-one
ode_modules\.bin	sx … apps/catalogue-admin/main.ts`, PIDs 15824/14964) — not a
  catalogue-lane process (lane verifiers run from `pos-worktrees/catalogue-verify-*`). Likely the driver's
  U-C5 integration verify. Resource rule: please stop it if it's yours. The lane did not touch it.
- *(Historical, superseded: item 3 is now complete.)* **Item 3 is NOT complete with U-C5 merged.** Remaining: **U-C7** (additive migration
  `0006_catalogue_presentation` + setters + till-view fields — proto FINDINGS reconciliation,
  RECONCILE-PROTO.md, D-373…D-381) and **U-C6** (Danish owner UI + preview, KR1.3 T1–T4 verifier run =
  AC-22/AC-25, item 3's actual goal). `saft`'s `0006` is on main; U-C7 renames to **`0007`** on
  its branch (D-384) — no contract bump from U-C7. Item 4 can consume today's till view; U-C7 adds fields additively.
- **Integration order (suggested):** U-C1 and U-C3 are on main (e089b40). Next: **U-C4 `a067293`**, which
  contains U-C2 — U-C2's own READY entry needs no separate merge if U-C4 goes in. U-C5 (admin shell) is next and is
  built on U-C4. **Item 4 can open once U-C4 merges** (LANES §5: "when catalogue's first build unit
  merges" — the till view is the contract item 4 consumes).
- **main 6aeb772 merged** into `lane/catalogue` (`d32cbdc`, clean) and `lane/catalogue-u-c2` (`e11a13a`,
  CI pending). **Not** merged into READY heads U-C1 `d2e15af` / U-C3 `6a88cce` — moving them would
  invalidate their READY entries; main adds no migration, so integration CI covers it. Say if you want
  them re-headed anyway. U-C4 absorbs main at its next safe point (coder mid-unit).
- **o4 test gap (from U-C1 review, belongs upstream in o4's test):** `role-separation.test.ts` 7a uses
  `has_table_privilege`, which can't see a sequence's USAGE — `{table: []}` for sequences proves
  nothing. Suggest: for `relkind='S'` also assert `has_sequence_privilege('pos_app', …, 'USAGE') = false`.
- **Verification blocked (U-C2, U-C4; and a fresh U-C1 verify):** needs the stale lock removed.
- **Stale lock:** `pos-worktrees/.catalogue-test.lock` (from 2026-10-04 01:19) still present; hung PIDs
  are gone. Removing it was part of an action denied to the lane — please `rmdir` it. Until then the
  lane runs no local tests; CI is its only proof.
- **main 7a7f948 (batch-2) merged into `lane/catalogue`** (`ee32d23`, clean). **Not** merged into the
  unit branches `lane/catalogue-u-c1/-u-c2/-u-c3`: they carry `0003_catalogue.sql` and main already
  has `0003_journal_immutability.sql` (and soon `0004_role_grants`) — merging would create a
  same-number pair and conflict in the pinned migration lists, i.e. the renumber the driver
  assigned to integration (2026-10-01). Integration CI on `integrate/*` proves them against main.
  If you'd rather the lane absorb main into unit branches, say so and name the provisional number.
- **U-C3 merged with U-C1** (`cad41fe`): CI `37160671132` green both legs (PG 1054 pass; names 22,
  modifiers 46 on PG). Held from READY only because it carries U-C1's migration, which needs DC-13's
  grant block first.
- **U-C1 integration notes (from its review; `git merge-tree` read-only trial):** expected conflicts in
  `docs/ERD.md`, `tests/db/migrate.test.ts`, `tests/db/migration-0002.test.ts`.
  - `migration-0002.test.ts`: main kept exact lists + appended `0003_journal_immutability`; U-C1 made
    them prefix checks (D-167). Recommend keeping U-C1's prefix checks and dropping main's appended
    lines/comment — one convention, no hybrid.
  - `migrate.test.ts`: both applied lists → `…0003_journal_immutability, 0004_catalogue`, count `4n`;
    raw-SQL test comment → "0002 and 0003 add no table". o4's 10-trigger test unaffected.
  - `docs/ERD.md`: keep main's §6 trigger paragraph; change **all three** `0003_catalogue.sql`
    mentions (header, §7, provenance) — `field-contract.test.ts` only checks one — plus the migration
    file's own header.
  - Safe: o4's triggers are per-table on the 5 journal tables only; no dependency between the two.
- **Decision IDs:** new range D-350…D-399 received; DC-1…DC-23 re-recorded as D-350…D-372. Next: D-373.
- **Migration number clash:** `o4` is also building a `0003`. Our `0003_catalogue.sql` is provisional;
  renumber whichever merges second (R-2).
- **saft lane / item 16 — SAF-T mapping finding (research, D-161 context):** technical description
  v1.5.3 §6.2 and the authority sample put the *transaction* number in `ctLine/nr` and the line number
  in `lineID`; `docs/SAFT-SUFFICIENCY.md` §3 maps `nr` ← `transaction_line.nr` and `lineID` ← `line_id`.
  Writer should emit `journal_transaction.nr` → `ctLine/nr`, `transaction_line.nr` → `lineID`.
  Also: the authority's 2023 sample uses `standardVatCode 25`; pinned code list says `1` — use pinned.
- **Item 4 inherits:** add `artGroupID` (→ `basics` type 04) and `ppu` to `transaction_line`
  (mandatory for Z-report `reportArtGroup`, before items 6/7); settle whether `ppu` is VAT-inclusive;
  mint distinct `lineId`s per sale; journal has no link from a modifier line to its drink line.
- KR1.3 usability protocol is in DISCOVERY.md §8 — running it (contacting real owners) is the
  human's (S-3). Not a build precondition.

## BLOCKED — needs human
**S-3 · GitHub Actions is blocked by billing — no CI runs anywhere in the repo (since 2026-10-09 ~19:50Z)**
- *What happened:* every CI run since ~19:50Z (main, lane/saft, lane/saft-su6, lane/catalogue,
  lane/catalogue-u-c8) fails in 2 s without starting. GitHub's annotation: "The job was not started
  because recent account payments have failed or your spending limit needs to be increased. Please check
  the 'Billing & plans' section in your settings." (run `37982907638`, lane/catalogue-u-c8 @ 8366141).
- *Why it matters:* CI is the only Postgres 17 leg on this program (no local Postgres) and a required
  gate (R-4). Nothing can be marked READY, and the driver can't integrate (R-5 step 5), until it runs.
- *What we are NOT doing:* touching billing, spending limits or payment methods (money — S-3), or
  marking anything READY on local PGlite results.
- *If left:* every lane stalls at its next READY gate; local work and reviews continue.
- *Recommendation:* the account owner fixes the payment / raises the Actions spending limit in GitHub
  → Settings → Billing & plans; then re-run failed workflows (`gh run rerun <id>` or re-push).
- *Interim rule (driver, D-224):* gate = review + verifier + a locked LOCAL PGlite run of the affected
  files; READY says "CI: blocked by billing — local PGlite green on <head>; last real CI green on <run>";
  Postgres-specific behaviour (pos_app grants, PG migrations) stays **unproven**, never "passed".
- *On fix:* the lane re-runs CI for U-C8 and continues. *Meanwhile:* U-C8 review fixes, the item-3
  re-checkpoint and the V-8 real-browser smoke on main continue — none need CI.

Nothing in the lane is halted. Three **S-5** questions for the Danish advisor (same contact as U15).
Until answered the lane builds with the already-recorded VAT classes and the assumptions below.

**Q-S5-1 · Which goods may a café/shop record at 0 % VAT, and how is the line labelled?**
- *What we're doing:* the catalogue lets an owner pick any already-recorded VAT class, including 0 %
  (SAF-T code `0`), with no guidance on which goods qualify.
- *Not doing:* deciding which goods qualify, or choosing between "Moms 0 %" and "momsfri".
- *If wrong:* an owner could mis-tax goods, and receipts would carry the wrong label (tax/receipt
  compliance).
- *Alternative:* hide 0 % until an advisor answers. Rejected because the class is already recorded
  and choosing it is the owner's data entry.
- *Recommendation:* keep it selectable, with a neutral label taken from the recorded interpretation.
- *Yes →* add the answered guidance to the admin as help text. *No / restrict →* filter the class
  list (small change).

**Q-S5-2 · Must a catalogue price change — or a product/option description change — be journalled as a SAF-T event / kept as master-data history?**
- *What we're doing:* price changes go to an append-only price-history table, not to the fiscal
  journal.
- *If wrong:* the SAF-T export would lack required price-change events.
- *Alternative:* add an 11th `journal_event` type now. That costs a migration, a contract bump and
  wider integration.
- *Also:* names are edited in place with no history (renames are allowed: the sold line keeps its own
  description, D-162). If Danish rules require a master-data change log, renames are unrecoverable.
  Cheap to reverse now: nothing real is stored (in-memory admin, no production sales).
- *Recommendation:* defer. The history table holds all the data, so a journal event can be emitted
  later without loss.
- *Yes →* a follow-up unit adds the event type. *No →* nothing.

**Q-S5-3 · May a priced modifier take a different VAT class from its parent product?**
- *What we're doing:* the modifier inherits the product's class.
- *If wrong:* mixed-rate add-ons get the wrong VAT.
- *Recommendation:* inherit for now. *Yes, may differ →* add an optional per-option class (one
  column).
