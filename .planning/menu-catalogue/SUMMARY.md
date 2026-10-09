# SUMMARY: item 3 · Menu & catalogue admin

**Phase 6 artifact (checkpoint).** Written 2026-10-09 by solution-lead, lane `catalogue`, branch
`lane/catalogue`. **Re-checkpointed 2026-10-09** after U-C6 merged to `main` (`5de7743`): every
item-3 build unit is now on `main`, and item 3's exit holds. It covers ROADMAP item 3: *the owner creates categories, products,
modifiers/variants, prices and a VAT class per item, unaided.* It traces to **KR1.3** in
`.planning/STRATEGY.md`. Decision IDs: D-140…D-169 and D-350…D-389 (lane), plus driver D-217…D-223.

## Item-3 exit (BRIEF: "ACs met, merged via the driver, SUMMARY.md written")

| Exit condition | Holds? |
|---|---|
| Item 3's ACs met | **Yes.** 35/35 are met: 26 met, 9 met-with-notes, 0 not met, 0 unverified (§2). All 35 are now on `main`. |
| Merged via the driver | **Yes.** U-C1…U-C5 and U-C7 merged by `765d6b3`; **U-C6 merged as `5de7743`** (`integrate/catalogue-5`, D-223), integration CI `37981098564` **green on both legs** (PGlite; Postgres 17 as `pos_app`). |
| SUMMARY.md written | **Yes** (this file, re-checkpointed after U-C6 landed). |

**Item 3 is closed for build.** It has **not** moved KR1.3: that needs the human's S-3 session (§1,
`OUTCOME.md`).

**`main` no longer carries the browser-POST defect (D-388).** From U-C5's merge (`c3b3a2c`) until
`5de7743`, every real-browser form POST to the admin on `main` was 403. U-C6 brought
`Referrer-Policy: same-origin`, so `main` now matches the head that AC-25 verified in real Chrome.

**V-8 admin smoke on `main` (real browser, after `5de7743`): **PASS** (2026-10-09, real Chrome via Playwright, `main` 5de7743): `Referrer-Policy: same-origin`, CSP unchanged; T2 price save, product create and group attach each 303 with `Origin: http://127.0.0.1:<port>` (never `null`); a whitespace name → 400 with the Danish field error; preview read-only (0 forms); no CSP violations. CI for that SHA: integration run `37981098564` green both legs (the `main` push run `37982942975` never started — billing block, not a code failure).**
This is the check that `main` behaves like the verified branch (§2 "Not done"). Until its result is
recorded here, AC-25's real-browser evidence is from `b3c3872`, not from `main` itself.

---

## 1. Outcome against the brief and KR1.3

- **Build: complete.** Seven units have been built and gated, and all seven are on `main` (U-C6 as
  `5de7743`).
- **The tasks are *completable*.** AC-25 ran T1–T4 from DISCOVERY §8 in **real Chrome** against Café
  Prøve at `b3c3872`, and every task met its success key. Verdict: PASS-WITH-NOTES.
- **KR1.3 is UNMEASURED.** The target is ≥ 4 of 5 owners unaided, with a median ≤ 5 min. A verifier
  completing the tasks says nothing about whether owners can. Measuring it needs the **human-run
  usability session** in DISCOVERY §8. That session contacts real people, so it is S-3 and the
  human's. **Item 3 has not moved KR1.3, and nothing here claims it has.** Verdict: *never
  instrumented yet* (`OUTCOME.md`).
- **Planned before that session:** U-C8, admin polish (D-389). The verifier's browser notes point
  to friction that could cost the ≥ 4/5 bar.

## 2. Acceptance matrix

Sources:
- AC-1…AC-26 come from PLAN.md §1, as amended.
- AC-24 (amended) and AC-27…AC-35 come from RECONCILE-PROTO.md §5.

Status values are **met**, **met-with-notes**, **not met** and **unverified**. "CI" means both legs
passed: PGlite, and Postgres 17 tested as `pos_app`.

**Evidence key:**

| Unit | Unit CI (head) | Verifier | Integration → `main` |
|---|---|---|---|
| U-C1 | `37196559153` (`d2e15af`); earlier `36920574895` (`d2e5667`) | PASS-WITH-NOTES on `d2e5667`; driver verifier on the integrated head, PASS-WITH-NOTES 61/61 (D-217) | CI `37208194597` → `e089b40` |
| U-C3 | `37196955239` (`6a88cce`) | PASS-WITH-NOTES on `64eabb0` | with U-C1 → `e089b40` |
| U-C2 | `37198027426` (`e11a13a`), `37209640734` (`9999676`) | PASS | inside U-C4 → `e8ab8ab` |
| U-C4 | `37206008400` (`27651d7`), `37209712462` (`a067293`) | PASS-WITH-NOTES | CI `37213907088` → `e8ab8ab` (D-218) |
| U-C5 | `37210597553` (`9cc8018`), `37219612741` (`601f9cb`) | PASS-WITH-NOTES, live; security review APPROVE (round 3) | CI `37219862980` → `c3b3a2c` (D-219) |
| U-C7 | `37226832570` (`d46982e`), `37229974232` (`a304efc`) | PASS-WITH-NOTES on `a9e30e2` (143/144; the one miss was the verifier's own script) | CI `37972330630` → `765d6b3` (D-222) |
| U-C6 | `37229876229` (`a380a4a`), `37978023162` (`b3c3872`) | AC-25 round 1 **FAIL** on `a380a4a` (D-388); re-verify **PASS-WITH-NOTES** on `b3c3872` in real Chrome; security review APPROVE | CI `37981098564` (both legs green) → `5de7743` (D-223) |

Test files live under `tests/catalogue/` (and `tests/catalogue/admin/` for the admin).

| AC | Unit | Evidence | Status | On main |
|---|---|---|---|---|
| AC-1 categories CRUD, order, archive hides products | C2 (C4) | `categories.test.ts`, `till-view.test.ts`; U-C2 verify | met | yes |
| AC-2 product create/edit/archive; `PARENT_ARCHIVED` | C2 | `products.test.ts`; U-C2 verify | met | yes |
| AC-3 0..3 axes, variants, restore rules, T4 = 6 artIDs | C2 | `variants.test.ts` (28/28 on PG); verify showed the 4th axis refused by service and DB | met | yes |
| AC-4 reusable groups, min/max, detach archives | C3 | `modifiers.test.ts`; U-C3 verify | met | yes |
| AC-5 option delta ≥ 0, own artID, no VAT field | C3 | `modifiers.test.ts`, `option-history.test.ts` | met | yes |
| AC-6 no `DELETE` (scan, planted failure) | C2, C4 | `no-delete.test.ts` (covers `src/catalogue/**` and `apps/catalogue-admin/**`) | met | yes |
| AC-7 VAT-incl. øre, Danish price parser | C1, C2 | `price.test.ts`, `schema.test.ts`; U-C1 verify | met | yes |
| AC-8 append-only price history (application-layer only) | C2, C3 | `price-history.test.ts`, `option-history.test.ts`; PG `42501` refusals for `pos_app` (D-365) | met | yes |
| AC-9 artID system-assigned, immutable | C1, C2 | `artid.test.ts`, scans; verify: 22 artIDs never changed | met | yes |
| AC-10 two VAT classes, `vatCode` on every taxRule | C1, C2 | `vat.test.ts`, `schema.test.ts` | met-with-notes: `Moms 0%` is **provisional** pending Q-S5-1 (D-158) | yes |
| AC-11 tenant key, `NOT_FOUND` / `REORDER_MISMATCH` | C1–C3 | `tenant-c2/-c3.test.ts`, composite-FK tests; verify: 22 cross-tenant calls all `NOT_FOUND` | met | yes |
| AC-12 no location column; item 14 is additive | C1 | review; `schema.test.ts` column check | met | yes |
| AC-13 till view (order, exclusions, built `TaxRuleV1`) | C4 | `till-view.test.ts`; U-C4 verify | met-with-notes: empty categories stay in the view (D-366); item 4 must read AC-13/D-157, not D-155's older wording | yes |
| AC-14 real `finaliseSale` from the till view; byte-identical re-render | C4 | `real-sale.test.ts` on PG (CI `37206008400`); verify: 85,00 incl. 17,00 moms, 1716-byte receipt identical | met-with-notes: the line values are test placeholders for item 4 (D-366); dev certificate, not OCES3 | yes |
| AC-15 `validateModifierSelection` | C3 | `selection.test.ts` | met | yes |
| AC-16 `listArticles` incl. archived | C4 | `articles.test.ts`; consumed by saft A-U-1 (D-309) | met | yes |
| AC-17 import boundary (planted failures) | C4 | `import-boundary.test.ts`; review needed 3 rounds | met-with-notes: rule 3 was narrowed to journal **write paths** (D-366/D-367), and the static scan's limits are stated (D-368) | yes |
| AC-18 T1–T4 leave journal counts unchanged | C4 | `journal-isolation.test.ts` | met | yes |
| AC-19 `LISTEN_HOST` literal 127.0.0.1; LAN refused | C5 | `server.test.ts`; U-C5 live verify: LAN IP and `[::1]` refused | met | yes |
| AC-20 guard, CSP, headers, escaping, static allow-list | C5 (C6) | `guard/escape/server.test.ts`; security reviews | met-with-notes: CSP amended (D-371); Node's own no-Host 400 has no headers (D-372); **Referrer-Policy is `same-origin` (D-388)**, on `main` since `5de7743`; before that, `main` sent `no-referrer` and browser saves were 403 | yes (referrer half since `5de7743`) |
| AC-21 route table: no sale/refund/correction; GET = read | C5 (C6) | `routes.test.ts` (covers U-C6's 31 POST / 7 GET routes) | met | yes (C5) |
| AC-22 Danish owner UI, presets, reset banner | C6 | `pages.test.ts`, `text-da.test.ts`; AC-25 browser run | met-with-notes: the owner sees "Moms 25 %" while the receipt label stays "Moms 25%" (D-385(12)); U-C8 polish items (D-389) | yes |
| AC-23 read-only preview | C6 | `preview.test.ts`; browser run | met | yes |
| AC-24 *(amended)* Café Prøve seed + presentation seed | C4, C7 | `seed.test.ts` (36 active variants; idempotent) | met | yes |
| AC-25 verifier T1–T4 in a real browser | C6 | re-verify on `b3c3872`: T1 both ways, T2 40,00, T3 preview, T4 6 variants / 6 varenumre; every POST 303 | met-with-notes: round 1 FAILED (D-388); this proves the tasks are *completable*, **not usable** (KR1.3 unmeasured). Browser evidence is from `b3c3872`; the V-8 smoke on `main` is pending | yes |
| AC-26 every unit head green on both legs | all | CI ids above; every leg executed | met | — |
| AC-27 short labels; never change descriptions | C7 | `presentation*.test.ts`, `schema-catalogue-presentation.test.ts` | met | yes |
| AC-28 axis default, partial unique index | C7 | `presentation-db.test.ts`, `till-view-projection.test.ts` | met | yes |
| AC-29 modifier default (1/1 only), 3-step fallback | C7 | same | met | yes |
| AC-30 removal presentation, set at create; "Uden Løg" snapshot | C7 | `real-sale.test.ts` (AC-30 on PG); verify: receipt byte-identical after rename | met | yes |
| AC-31 `available` greys, never removes | C7 | `presentation-db.test.ts` | met | yes |
| AC-32 variant-group projection, `defaultVariantId`, base price | C7 | `till-view-projection.test.ts` (seed + sparse/3-axis fixtures) | met-with-notes: the fallback works per **tuple** (D-383 N-5); sparse tuples are item 4's to disable | yes |
| AC-33 ≤ 12 tiles: warning only | C7, C6 | helper test; browser run: the 13th product warns and is not refused | met | yes |
| AC-34 additive schema unit + grants, no `presentation` grant | C7 | landed as **`0007`**, not `0006` (D-384/D-222); 42501 test; role-separation 108 tests | met | yes |
| AC-35 owner UI for the additions | C6 | browser run: short label, Standard, Fravalg "Uden" chips at forced 0,00, Kan sælges greyed | met-with-notes: the live counter became `maxlength` + a "Højst N tegn" hint, because CSP has `script-src 'none'` (D-385(2)) | yes |

**Tally:** 26 met · 9 met-with-notes · **0 not met** · 0 unverified.

**Not done:**
- PLAN §6's consolidated phase verification (V-1…V-9) was never run as one pass on the finished
  item. Its checks are covered piecemeal, by:
  - the unit verifiers;
  - the driver's integration verifier (D-217);
  - integration CI;
  - V-6 in U-C4's READY entry.
- **V-8 smoke of the admin on `main`** (after U-C6 merged), since the browser-POST defect showed
  that `main` can differ from a verified branch: **closed by V-8 PASS on 5de7743.**

## 3. What was built

**Schema (all on `main`):**
- **`0005_catalogue`** (U-C1): 10 tables (`catalogue_category`, `_product`, axes, axis values,
  `_variant`, `_variant_price`, modifier group, option, `_option_price`, product↔group link).
  - `company_id` on every row, with composite tenant FKs.
  - VAT-inclusive `bigint` øre.
  - Append-only price history, ordered by an identity `seq` (D-169).
  - **No** location column.
- **`0007_catalogue_presentation`** (U-C7): 9 additive columns on 5 tables (short labels, default
  flags, `presentation`, `available`) and two partial unique indexes.
- **`pos_app` grants** (D-362/D-365):
  - table-level `SELECT, INSERT` on all 10 tables;
  - **column-level** `UPDATE` only on mutable entity/link columns;
  - no UPDATE on history tables, `art_id`, `company_id` or `presentation`.
  - Proven on Postgres 17 as `pos_app`. Owner, superuser and PGlite can still write, the same
    qualifier as D-108.
- **Not touched:** any journal table, `docs/CONTRACT.md`, `CONTRACT_VERSION`. Item 3 bumps no
  contract (D-161, D-373).

**Services (`src/catalogue/`, public through the `index.ts` barrel):**
- `categories`, `products` (axes, variants, prices), `modifiers`, `selection`
  (`validateModifierSelection`), `presentation` (U-C7's eight setters), `seed` (Café Prøve).
- Pure helpers: `price`, `artid`, `names`, `vat`, `errors`.
- **`getTillView` (`till-view.ts`, types in `types.ts`) is the contract item 4 consumes.** Its
  hand-off rules are in RECONCILE-PROTO **§9** ("Item 4 opens"). Use that, not PLAN §2.2 alone.
- **`listArticles`** is the SAF-T `articles` source: every artID ever assigned, archived ones
  included. saft's A-U-1 already reads it (D-309). A removal option exports as "Uden <name>" (D-312).

**Admin (`apps/catalogue-admin/`):** Danish owner UI plus a read-only till preview, on `node:http`
over an in-memory PGlite (it resets on restart, and a banner says so).
- U-C5 (the shell) and U-C6 (pages, preview, the D-388 header fix) are both on `main`.
- **D-168 conditions (the human's S-1-A yes):**
  - unauthenticated;
  - bound to the literal `127.0.0.1`;
  - never deployed or tunnelled;
  - loopback-`Host` guard;
  - strict same-origin `Origin` on every write;
  - no CORS;
  - no route reaches sale, refund, correction, finalise or journal (D-107).
- **Expiry:** these conditions end when item 5 adds auth. Widening any of them reopens S-1.

## 4. Key decisions

| ID | Call |
|---|---|
| D-141 | Model: category → product with 0..3 option axes. A variant is one combination with an absolute price and its own artID. Modifier groups are reusable and carry min/max. |
| D-143 | Snapshot rule: the catalogue is upstream only. Core, journal and receipt never import it, and sold lines carry their own snapshot. |
| D-168 | **The human's S-1-A yes:** the admin may ship unauthenticated on 127.0.0.1 until item 5. |
| D-364 / D-384 | Migration renumbers `0003`→`0005` and `0006`→`0007`, after o4's and saft's schemas merged first. |
| D-365 / D-371 | Column-level `pos_app` UPDATE grants (D-365). Admin security-review hardening: CSP, `Connection: close`, `clientError` (D-371). |
| D-373 | Proto reconciliation: **no restructure**. Proto's variant groups are a till-view projection, and there is no contract bump. |
| D-381 | Removal presentation is **set at create only** (no setter, no grant), plus nine more plan-check fixes. |
| D-388 | Browser-POST defect: `Referrer-Policy: no-referrer` → `same-origin`. The guard is unchanged. |
| D-389 | Browser usability notes go to **U-C8 polish** before the KR1.3 session, not a 4th U-C6 gate round. |

**Low-confidence or expensive to reverse:**
- **D-141** model: medium confidence, medium reversal cost. There is no owner evidence yet; KR1.3
  and UQ-1 will test it.
- **D-373** no restructure: medium reversal cost (schema + services), if round-1 evidence shows the
  till can't work from the projection.
- **D-158** `Moms 0%` is provisional: Q-S5-1.
- **D-146** price changes are not journalled: Q-S5-2. Renames have no history, so they would be
  unrecoverable if the answer is "yes".
- **D-385(10)/(13)** and **D-389**: usability bets (form shape, no reordering of values/options).
  Medium confidence; KR1.3 measures them.
- **D-309** (saft) `artDesc` = current name: medium confidence (S5-10).

## 5. Defects found late, and process lessons

- **D-388: synthetic header tests can't stand in for a real browser.**
  - Every admin form POST from Chrome was 403 since U-C5 merged (`c3b3a2c`). The cause:
    `no-referrer` made the browser send `Origin: null`, which the guard rightly refused.
  - Unit tests, CI, the security review and U-C5's curl-based live verify all used explicit
    `Origin` headers, so none of them caught it.
  - It was found only by AC-25's real-browser run.
  - **Lesson:** for a browser-facing surface, a real-browser smoke is a required gate.
- **D-367/D-368: the AC-17 boundary took 3 review rounds.** It reached the R-8 limit.
  - DC-17's hand-written "write path" list missed `appendRenderedReceipt`, the counter allocator
    and the signing store.
  - The regex import scanner misread type-only imports.
  - Fixed by deriving write paths mechanically (TS compiler API) and stating the scan's limits
    honestly. The scan is one of three D-107 backstops, with the route-table test and review.
- **The lane lead's own inline fix regressed** (`c45d7c0`, U-C1 re-review nit, a case-insensitive
  grants parser).
  - Review BLOCKED it.
  - It failed CI `37195888017` as review predicted.
  - `d2e15af` fixed it.
  - It is the team's most recurring failure (inline work skipping its own gate), and here the gate
    caught it.
- **Stalled agents and the stale test lock.**
  - Hung vitest processes left `pos-worktrees/.catalogue-test.lock` behind. The lane's permission to
    remove it was denied.
  - The lane ran no local tests for about 1.5 days, and verifies for U-C1/U-C2/U-C4 were blocked
    (RUN.md 2026-10-03).
  - The driver removed the lock twice and re-verified U-C1 on the integrated head (D-217).
  - **Lessons:** a lock needs an owner PID and a staleness rule; a blocked verify is reported as
    "pending", never folded into "done".
- **Minor:** the decision range ran out mid-build. DC-1…DC-23 were re-recorded as D-350…D-372 (D-218).
  D-222 called U-C7 and A-U-1 "disjoint"; they are behaviourally coupled through "Uden …" in SAF-T
  `artDesc` (D-223, D-312).

## 6. Open items

| Item | Owner | Blocks |
|---|---|---|
| **V-8 real-browser smoke of the admin on `main`** (after `5de7743`) — pending, lane lead will fill in | lane lead | confidence that `main` = the verified head; KR1.3 session |
| **KR1.3 usability session** (DISCOVERY §8; 5 café owners + ≥ 1 shop owner) | **human (S-3)** | KR1.3 verdict |
| **U-C8 admin polish — optional for item-3 exit** (D-389/D-390), in review on `lane/catalogue-u-c8`: duplicate group names; the 2nd axis is hidden; the tile-price cue; no confirmation after creating a category; 390 px scroll cue; T2 field pre-filled. Also the D-383 nits N-3/N-4. With U-C8, T1's "create Mælk" meets a duplicate-name warning (D-390) | lane catalogue | nothing in item 3; **should precede the KR1.3 session** |
| **Q-S5-1** 0 % goods and their label · **Q-S5-2** journalling price/name changes · **Q-S5-3** modifier VAT ≠ parent (STATUS → BLOCKED) | **human / Danish advisor (S-5)** | compliance of 0 % lines, SAF-T master-data history, mixed-rate add-ons |
| **Item 4 hand-offs:** (a) land `artGroupID` (→ `basics` 04) and `ppu` on `transaction_line`, and settle whether `ppu` is VAT-inclusive (D-161); (b) **one `taxRule` per variant**, which option lines reuse (D-166/D-157); (c) an option line's description = **`receiptName`** only, never `name`/`shortLabel` (D-381); (d) **disable sparse tuples**; the default fallback is per tuple (D-383 N-5); (e) a 1/1 group with `defaultOptionIds: []` forces a tap; (f) **the journal has no link from a modifier line to its drink line**; (g) link `sort_order` is not dense, so sort rather than index; (h) mint distinct `lineId`s | item 4 | item 4 checkout |
| **Deferred (D-376…D-380):** per-item group overrides (D-376), category `colourToken` (item 4), `inlineVariantGroupId` (after UQ-1), size-dependent modifier price, soft-hyphen hints | item 4 / after UQ-1 | — |
| **Not built in item 3 (D-385(13)):** admin reordering of axis values, options and a product's groups; archiving a single variant | backlog | — |
| **saft mapping finding:** `ctLine/nr` ← `journal_transaction.nr`, `lineID` ← `transaction_line.nr` (v1.5.3 §6.2; SAFT-SUFFICIENCY §3 has it the other way). The 2023 sample's `standardVatCode 25` vs the pinned `1`: use the pinned value | saft / item 16 | a correct SAF-T file |
| **saft D-312:** docs + a removal-option export test, folded into S-U-6 (`0008`, not on `main` yet) | saft | — |
| **O-4: still OPEN.** The catalogue's history tables, like the journal, are application-layer only, except for `pos_app` privileges on Postgres. **Never call the journal (or catalogue history) "DB-protected" without the qualifier.** | driver / O-4 | Milestone 1 exit |
| **S-1 tripwire (D-107/D-168):** no admin route may reach `recordCorrection`. Any bind, deploy or tunnel change is S-1 | everyone | — |
| ~~`docs/ARCHITECTURE.md` has no catalogue component~~ **Fixed on `lane/catalogue`** (re-checkpoint): new section "As built — the catalogue (item 3)"; reaches `main` when the driver merges the lane. README "Next" and ARCHITECTURE's header status line / stack paragraph (they still say migrations `0001`, `0002`) are the driver's | driver (on `main`) | checkpoint standard |
| o4 test gap: `role-separation` 7a can't see sequence USAGE | o4 owner / driver | — |
| Admin process left running on 127.0.0.1:4317 from the main repo (PIDs 15824/14964) | driver | — |

## 7. How to resume (read in order)

1. This file.
2. `.planning/lanes/catalogue/STATUS.md`: live state, READY entry, *For the driver*, BLOCKED.
3. `.planning/menu-catalogue/RECONCILE-PROTO.md` §0, §5 and **§9** (the item-4 hand-off).
4. `.planning/menu-catalogue/PLAN.md` §1 (AC-1…AC-26) and §2.2 (till-view types).
5. `.planning/menu-catalogue/DISCOVERY.md` §8 (the KR1.3 protocol, the human's).
6. `.planning/DECISIONS.md` D-140…D-169 and D-350…D-389; driver D-217…D-223.
7. Code: `src/catalogue/index.ts`, `till-view.ts`, `types.ts`; `apps/catalogue-admin/routes.ts`,
   `guard.ts`; `docs/ERD.md` (the catalogue section).
