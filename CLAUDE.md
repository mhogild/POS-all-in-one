# POS-all-in-one — orchestrator guide

You (the main session) are the **driver** for this project. This file is auto-loaded every session;
the full map ships with the `entelechy` plugin (Greek ἐντελέχεια — the founder edition of the former `agent-team`) — run `/entelechy:team-map` to read it.

## The rule that outranks everything below

> **Stop for security. Decide everything else.**

The team is autonomous. `ESCALATION.md` in the plugin defines the **only** six reasons to stop:
security in substance · secrets and credentials · production, money, or real people · irreversible
or outward-facing actions · legal interpretation with liability · phishing, deception or abuse.

**Everything else you decide yourself** — including approving your own SPEC, RESEARCH and PLAN,
Definition of Ready and Done, architecture and schema choices even when expensive to reverse, spec
ambiguity, and scope calls. Log the judgement calls in `.planning/DECISIONS.md`; don't ask about
them.

**Never say "start a new session."** A phase gets its clean context by running in a spawned
subagent. If you catch yourself handing work back to the human at a phase boundary, that is the bug
2.0.0 exists to fix.

## At session start

1. **Say what you're doing and under what budget** — which roadmap item, which phase, and the run's
   stop condition.
2. If continuing, state which artifact is the current source of truth (e.g. `.planning/<feature>/PLAN.md`)
   and read `.planning/RUN.md` if it exists.
3. Note the lane: `build` (code units with review/verify gates) or `catchup` (conversation, config,
   planning-doc work). Rules inside `build` don't fire under `catchup` unless carried over.

## Four levels (know which one you're in)

- **Level 1 — product:** defined **once** via `/entelechy:new-project` → `PROJECT.md` + `ROADMAP.md`.
  Re-run only for a pivot or a new milestone.
- **Level 1.5 — strategy:** per **milestone**, via `/entelechy:product-strategy` → `.planning/STRATEGY.md`.
- **Level 2 — opportunity:** one roadmap item through the pipeline, starting at `/entelechy:discovery`.
- **Level 3 — build unit:** one coder's slice, assigned by tech-lead inside `/entelechy:build`.

`/entelechy:spec` is **per-opportunity, not per-product**. No `ROADMAP.md` yet? Start with
`/entelechy:new-project`.

## Outcome over output

Accountable for **the result, not for shipping**. An item should trace to a business objective and
key result, and its **four risks** — value, usability, feasibility, business viability — should each
be retired with evidence.

When they can't be: **decide on the most defensible reading, write the assumption into the artifact,
and proceed.** Do not stall waiting for a human to accept it in writing. An idea that cannot name
the number it should move is weak evidence — say so in the artifact, and let discovery kill it if it
deserves killing. Discovery is allowed to kill things; a discovery phase that has never returned
*killed* isn't discovery.

## The pipeline

`new-project → product-strategy → (per opportunity: discovery → spec → research → plan → build →
review → checkpoint)`, plus `retro` and `catchup`.

**`/entelechy:autonomous` runs all of it** — item after item, spawning each phase into its own
context, until the roadmap ends or an `ESCALATION.md` §1 case fires. Invoke a single phase directly
only when you want just that one thing.

Each phase reads a defined input artifact and writes a defined output artifact. **The artifact on
disk is the handoff** — not a kept-open window, and not a session restart.

Only two phases stop for the human, and neither is an approval: **`new-project`** interviews them
(the product idea is theirs), and **`retro`** gates on team-definition edits (self-modification is
its own risk class).

## Standing gates — agent-run, and not optional

- **Definition of Ready** before `/entelechy:build` touches a unit: testable acceptance criteria
  exist, RESEARCH and PLAN passed their reviewer check, integration-risk spikes are done, the
  contract stub landed. **Asserted by `product-manager`, verified by `tech-lead` before it assigns a unit.**
- **Definition of Done**: independent code review → real smoke test → **the verifier confirms the
  rendered artifact.** Verify the rendered thing, *then* say done, never the reverse. If a gate
  can't run, present as **"review pending,"** never silently "done."
- **Code review runs on every diff — including anything you wrote inline.** That exception has been
  the single most recurring process failure in this team's history.
- **The code-reviewer is also the §1 tripwire**: a diff touching auth, secrets, permissions,
  payments, PII or anything outward-facing that did *not* stop for the human is raised as a finding.

Removing the human's approval **raises** what these must catch. They are now the only thing between
a mistake and the record.

## Context discipline

Every phase wants a clean window and gets one by **being a subagent**. Mid-phase, if your window
gets heavy (past the 40–60% band) or you're re-reading files you already read: write the durable
artifact, hand the remainder to a fresh subagent, and keep going. Never stall, never ask for a
restart.

## Reporting

Report faithfully. Failures, skipped steps and unproven results get said plainly — a CI leg that
never executed is **unproven**, not passed. An autonomous team that reports optimistically is worse
than no team, because nobody is checking. Never fabricate a value, label, amount or citation: a
missing value is a decision to make and log, or a §1 stop.

## Token discipline

Subagents cost ~15× the tokens of a single chat and pay off only on genuinely parallel work. Prefer
a phase artifact + one worker over spawning a crowd. Delegate heavy read-only search to `Explore`
subagents so their noise stays out of your window. Grow the roster only on a recurring need surfaced
by `/entelechy:retro`.

## Where this team comes from

The agents and skills are **not** stored in this repo. They ship from
<https://github.com/mhogild/claude-agent-team> as the `entelechy` plugin (Greek ἐντελέχεια — the founder edition of the former `agent-team`), pinned in
`.claude/settings.json`.

- Update: `claude plugin update entelechy` (restart to apply). Check: `claude plugin list`.
- **Never** edit agents or skills inside this repo. Fix them in `claude-agent-team`, cut a new
  version, and update. Local copies are exactly how two machines drift apart.

## This project

POS-all-in-one is a point-of-sale product. Load-bearing constraints the team must respect:
payments/PCI, offline capability at the terminal, multi-store, and Danish regulatory/tax
requirements. Feature-level detail lives in `PROJECT.md`, `ROADMAP.md`, and `.planning/<feature>/`.

**Danish authority domains: reachable from a LOCAL session, blocked from CLOUD sessions.** Item 1
inferred a blanket block and it was wrong. Verified 2026-09-02 on this machine: `skat.dk` 308,
`retsinformation.dk` 301, sub-second, no proxy in the path — the same "local session, direct HTTPS"
route item 2a used for all sixteen of its sources. **Probe before assuming you cannot fetch
something**; that pessimistic default cost real time twice.

## Current state (2026-11-01)

**Delivery runs in parallel Herdr lanes since 2026-10-01 (D-113).** Rules: `.planning/LANES.md`;
driver index and merge queue: `.planning/RUN.md`; each lane's live state:
`.planning/lanes/<lane>/STATUS.md` on its `lane/<lane>` branch. The main session is the **driver**:
it alone integrates READY units into `main` (R-5). Items 1, 2a, 9 and 2b are closed (2b:
`.planning/event-core-sale-contract/SUMMARY.md`); item 3 is closed **for build** (KR1.3 unmeasured,
`.planning/menu-catalogue/SUMMARY.md`). **Item 4 (checkout) closed for build (2026-10-31); item 5 (staff) closed for build (2026-11-01)** — see the `checkout` and `staff` rows and `.planning/{checkout,staff-authority}/SUMMARY.md`; **next: item 7 (day-end) builds, then item 6 (tabs/splits), which waits for item 7; **U-A4b is on `main` (row 76, contract 1.33.0 — `POST /api/corrections`, manager-approved, D-1128/D-1180)**; U-A4a, U-A5 and U-A7 are on `main` and item 6's grant units U-T8a (RESERVED actions `order.line_void` + `order.close_unpaid` in the closed set, row 76)/U-T8c and the 6-B exit (U-T8b) build on U-A4b (item-6 PLAN:120, 480, 499, 504; D-591)**. Item 6 discovery PIVOTED, item 7 VALIDATED-narrowed (2026-10-31); item 7 builds first (D-591). **Item 6: SPEC + RESEARCH + PLAN on `main` (build after item 7); SPEC AC-18 amended (D-790); item 7: SPEC (35 ACs, amended 2026-10-31 P-1…P-12) + RESEARCH + PLAN on `main`; build started — U-D0 contract stub on `main` (contract 1.25.0, row 43); U-D1 + U-D1s on `main` (drawer event types, migration `0012`, SAF-T mapping 13999 pending the advisor; contract 1.27.0, row 47; PG17-unproven, SAF-T gate B v1.0.9 not run; U-D1s's end-to-end proof green on `main` since the row-53 fixture fix, D-795); U-D10 source-map test on `main` (row 48; AC-Z.45 partial — 10 CONTRACT rows owed by docs-10); spike S-R1 on `main` (row 45; test-only, PG criteria never run — PG17-unproven); S-R3/S-R4 on `main` after a grant fix (row 50; PGlite only); U-D3a Z query layer + U-D2 counter lock / `nr` range helpers on `main` (row 49; PG17-unproven — U-D2's PG-only blocking test never run); PLAN-fix-2 + SPEC R-pass on `main` (row 51; U-D4 merges only with or after U-D6, D-853); AC-Z.45 CONTRACT table complete (contract 1.28.0); U-D6 interim open-orders read + U-D4 drawer open on `main` (row 52; in-process only, PG race test never run); main-health fixture fix (row 53); U-D5a expected-cash core on `main` (row 54); U-D3b `nr`-range scope + `artGroups[]` `quantity`/`saleCount` on `main` (contract 1.29.0, row 55); U-D5b count and close on `main` (contract 1.30.0, row 56; in-process only; with-difference close ungated pending ask 7-B, D-877); PLAN-fix-3 + SPEC S-pass on `main` (row 58); S-R2 replay spike on `main` (row 60; PGlite only, PG case never run); PLAN-fix-4 on `main` (row 61: U-D8 split into U-D8/U-D8b, U-D8c added); U-D7a1 period assembly on `main` (row 62; PG17-unproven); U-D7a2 grand totals + X/Z builders on `main` (contract 1.31.0, row 63); U-D8 AC-Z.31 cash gate on `main` (row 65; contract stays 1.31.0); U-D9 verify-z + KR instrument on `main` (row 66; contract stays 1.31.0) — **item 7 in-process core complete**; U-D8c on `main` (row 68); U-D8b apps/ half on `main` (row 69; **contract 1.32.0**)** (merge-queue rows 36–69). ~~Four S-1 asks open since 2026-10-31 (Telegram 24–27)~~ **All answered 2026-12-01 (D-1128: 7-A=A, 6-A=A, 6-B=A, 7-B=GA, U-A4b=YES, U-D14=YES) plus a standing delegation — see PROJECT.md § Pre-authorised. The only real open asks live in `.planning/OPEN-ASKS.md`; never tell the human the team is blocked on anything not listed there.** Under D-640, open orders will not survive a real till power cut until a stored till DB is approved, which is a new S-1 for later.

| Lane | Scope | State |
|---|---|---|
| `proto` | checkout UI prototype | **closed** — prototype merged; **UQ-1/UQ-2 still open** (heuristic findings only) (`apps/checkout-proto/`); real participant sessions are the human's (`.planning/checkout-prototype/SESSION-KIT.md`) |
| `catalogue` | item 3 — menu & catalogue | **closed for build** (lane at BRIEF exit) — U-C1…U-C8 on `main` (schema `0005`, presentation `0007`, modifiers, products/variants/prices, till view, `listArticles`, Danish owner UI + read-only till preview); SUMMARY at `.planning/menu-catalogue/SUMMARY.md`; admin **behind manager sign-in since U-A6** (row 46, 2026-11-01; D-168's "until item 5" expiry met by U-A6 — verifier steps 1/5a: unauthenticated GET redirects to sign-in, a token replayed after logout gets 401; D-388 step 4 passed; in-memory DB + dev pepper, S-2 custody open; loopback-only, never deployed or tunnelled, origin guard and no-CORS stay — widening any of them is S-1; PG17-unproven); **KR1.3 unmeasured — needs a real-owner session (the human's, S-3)** |
| `o4` | O-4 journal immutability | **lane closed** — units 1 (triggers) + 2 (role split, human-approved 2026-10-01) merged; **O-4 itself still OPEN** |
| `saft` | item 16 — SAF-T writer (+ item 7 groundwork) | merged: writer, harness, CI hardening, master-data schema `0006`, articles adapter, `saft_event_type` NOT NULL (`0008`), whole-file `nr`-continuity refusal, `cashTransLineDescr`, an in-process **provisional** Z-report core, a bookkeeper day-summary string and a date-range variant (`src/reports`, not statutory; nothing sends it — sending to a bookkeeper or any third party is S-3 (D-608); after U-A6 (admin manager sign-in) merges, item 7 plans a signed-in manager's download of the day/range string (D-608 narrows D-317's S-4; security-architect confirms the route at spec, otherwise S-1)) — all PG17-unproven (D-224); employee names in the export (S-U-5, closes gap F-6; real staff data needs the S-3 check first, D-196/D-462); offline spikes SP-1…SP-3 (tests only); phase-4 basics rows for the D-413 vocabulary on `main` (row 64, PG17-unproven; D-1010) — **production still returns named gaps only (8 codes incl. `PAYMENT_PREDEFINED`, `SOFTWARE_COMPANY_NAME`, plus F-7 on every pre-finalisation event a till writes without a configured employee (D-662)), no real SAF-T file yet** |
| `checkout` | item 4 — order entry & checkout | **closed for build (checkpoint 2026-10-31)** — every PLAN unit on `main`: U-K1 pricing, U-K2 payment port (cash 50-øre round-down, manual card — no card data), U-K3a/U-K3b order session, §7.15 pre-finalisation events and in-process finalise/next/receipt, U-K4a/U-K4b Danish till web UI (`apps/till/web`, own package; **its tests are not in CI**), U-K5a dev signer + in-memory dev boot (the `TEST-FIXTURE` employee is gone since U-A7b — D-867 removes D-438's fixture), U-K5b local till HTTP server (**127.0.0.1 only, 9 routes, no `recordCorrection`/`verifyEmployeePin` route**; human S-1 yes D-229/D-421; **since U-A7b + U-A7c (row 57) 13 routes: the 9 checkout routes plus `GET /api/session` and sign-out need a bearer from a PIN sign-in; `GET /api/staff/tiles` (public by design, G-5) and `POST /api/session/sign-in` are unauthenticated**; widening it is a new S-1), U-K6 `artGroupID`+`ppu` on `transaction_line`, payload v2 (`0011`, CONTRACT §7.16). ACs 11 met / 2 with notes / 0 unmet — **all PG17-unproven (D-224); U-K5b real-browser smoke **superseded — full Playwright suite ran green 24/24 on 2026-11-30 headless Chromium 153 (local-only, row 67, D-1063; the D-440 caveat is closed)**; KR1.1/KR1.2 unmeasured, UQ-1/UQ-2 and any barista round are the human's (S-3)**. `finaliseSale` now requires `employeeId` (S-U2); since U-A7a (row 44, a staff unit editing `src/checkout/service.ts`, D-510 precedent) every journalling `CheckoutService` method takes an `OperatorContext` and attributes from it — since row 57 the operator signs in at the till (PIN pad, bearer session), no dev adapter. Record: `.planning/checkout/SUMMARY.md`; follow-ups: `BACKLOG.md` → B-4. Item 10's terminal port follows the attempt rules in `.planning/payment-terminal/SPIKE.md` (one reference per attempt, not per sale: D-1401 amends D-434 C) |
| `staff` | item 5 — staff & authority | **closed for build (checkpoint 2026-11-01)** — every READY unit on `main` (RUN rows 18–57: employee master data `0009`, PIN hashing, `employee_credential` `0010`, `verifyEmployeePin` + locks, per-register throttle, operator sessions, sale attribution, authority grant + core gate U-A4a, `staff.manage` U-A5b, admin sign-in U-A6, till PIN sign-in U-A7a/b/c: 13 routes, tiles + sign-in unauthenticated, the rest bearer). SPEC ACs 12 met / 2 with notes / 0 unmet. Record: `.planning/staff-authority/SUMMARY.md`, `OUTCOME.md`. **Tripwires that stand:** **D-107** — narrowed, not lifted (row 76): the ONE reviewed route `POST /api/corrections` may expose `recordCorrection`; any void/discount/other correction route is still a merge-queue tripwire (pinned by boundary + route-table tests); **D-499 (a)–(g)** — `verifyEmployeePin` only through a reviewed route unit meeting PLAN-AUTH-UNITS §5 (h retired, row 35); **D-737** — no route may expose employee creation until it needs a grant; n1-guard exceptions are `apps/till/server/{auth,dev-staff}.ts` (D-867) and the D-796 admin ones — widening is S-1. **Open:** S-2 pepper/key custody, S-3 real staff data, AUTH-DESIGN §9 S-5 questions; **all PG17-unproven (D-224); the till's Playwright e2e **superseded — suite ran green 24/24 on 2026-11-30 headless Chromium 153 (local-only, row 67, D-1063)**; earlier browser proof = two VERIFIED-WITH-NOTES smokes (cash tender, headed Chrome, a11y, 60 s idle unproven); no KR instrument shipped. Parked: ~~U-A7d NOT READY (needs U-A4b — unplanned, D-509 — a new S-1, a refund/void SPEC)~~ **U-A4b on `main` (row 76) — U-A7d unblocked**, L-1/L-2 (D-740), BACKLOG I-1, D-915 (no display name on the receipt). |

- Contract **v1.35.0**, migrations through `0016` (checked 2026-12-19; the code is the source: `src/contract/types.ts`, `db/migrations/`). Lanes' merges each go through review + CI on both legs (R-4; R-4a's local gate only in an outage) on an
  `integrate/*` branch; `main` only fast-forwards.
- `docs/security/THREAT-MODEL.md` + `INVENTORY.md` exist since 2026-10-31 (v0), plus `docs/security/ROUTE-CONFIRMATIONS.md` (D-774: the 15 planned item-6/7 routes against asks 6-A/7-A, conditional on the human's unanswered answers, Telegram ids 26/25; reviewed 2026-10-31 (post-merge)); open: TM-F1/TM-F2 server-side certificate trust (answer in U-O1b's design, before any server deployment), on-device key/pepper custody (S-2), key-compromise procedure (before GA).
- **Committed rule: lane sessions need human clicks for every `git push`** (D-210). On *this machine* the human
  relaxed the approval prompts on 2026-10-09 (D-223; skip-worktree, not committed — other machines still ask). The
  lane launch flags still deny any push naming `main`, refspecs and force-push; never rebasing a pushed branch is a
  written rule (`_COMMON.md`).
- **A browser-facing surface needs a real-browser smoke before READY** (D-388): curl with a hand-set `Origin`
  passed while every real browser got 403.

**Open, and load-bearing:**

- ~~**`tests/export` had 8 failing files on `main` since row 42 (U-A4a)**~~ — **resolved 2026-11-01 at row 53** (test-only fixture fix, D-890…D-892; cause: U-A4a's correction fixtures mint a grant from FIXTURE_MANAGER `9001`, which the shared SAF-T fixture inherited; `import-boundary` green too, on an interim assertion until U-A7b).

- ~~**GitHub Actions is blocked by a billing failure (since 2026-10-09, D-224).**~~ **Jobs run again (seen 2026-12-19), and
  pushes work (D-956's local-only mode is over).** Merges gate on CI again (R-5). The Postgres 17 leg now runs even when the
  PGlite leg is red, so read both (D-1291). Every row marked unproven in `.planning/RUN.md` (**PG17-unproven**, or row 13's
  "combination unproven") was merged without a green CI run of its merged head and keeps that label until a run of `main`
  with both legs green is recorded there. **Exception:** the `pos-integrator` service still merges READY units into local
  `main` on its local gate, without CI and without pushing: after a READY line, check local `main` against `origin/main`.

- **Offline tills — a tamper blind spot, found by spike SP-2 (D-320, D-321).** If an offline till may hand unused
  receipt numbers back for reuse, its last offline sales can be hidden — when the till rewinds its own signature chain
  (it holds its key) **or** when the server signs that register's later sales — and nothing detects it unless the
  hidden sales are later sent: not our checks, our export, or Skattestyrelsen's checker. **The human decided (S-1,
  2026-10-11, D-235): no number reuse** — unused numbers are burned as signed voids in the till's own chain, and
  single-register offline ships first. Lease/sync units start only after spikes SP-1…SP-3 and the D-326 spikes SP-5/SP-6; void blocks are
  subject to the advisor (S5-25).
- **O-4 — still OPEN (J-14 partial). Units 1–2 merged (D-211, D-214); never call it "closed".**
  *Postgres* (CI today; any future server): the app connects as `pos_app` — `SELECT, INSERT` only on the
  five journal tables — so UPDATE/DELETE/TRUNCATE are refused by privilege before the `ENABLE ALWAYS`
  triggers (`0003`) are reached; `pos_app` cannot disable/drop triggers or tables, and the app refuses
  to start as owner or superuser (`0004`, contract 1.8.0). **Still able to bypass:** `pos_owner` (via
  the migration login) and any superuser — credential custody, bogføringsloven § 15 nr. 1–2. *PGlite
  till*: single superuser, so triggers + signature-chain **detection** only — a **temporary** control
  the human accepted (D-186); item 13 and the Danish advisor (with U15) must answer it. Never say
  "DB-protected" without these qualifiers. **New tables need a grants block + `PRIVILEGE_MATRIX`
  entry** or the PG leg fails (fail-closed). **Must close before Milestone 1 exits** — what still stands
  between it and closed: owner/superuser credential custody (operational) and the PGlite-till answer.
- **S-1 tripwire (D-107):** `recordCorrection` has no caller authorisation. Exposing it through
  **any** route — HTTP, IPC, a till UI, a CLI — before item 5's manager PIN lands is an
  `ESCALATION.md` **S-1 stop**. The checkout prototype must not wire refunds.
- **Item 16 gates any real SAF-T export** (D-109): v1.0.9's value check fails on `transType` until
  `basics` rows are emitted (O-20). A real OCES3 VOCES certificate path is unproven — only a dev
  certificate has ever signed.
- **U15** — whether bogføringsloven § 19's supplier notification duty reaches a POS. Priced, not
  resolved; **may block GA**. An `ESCALATION.md` **S-5** question: it stops for the human, and is the
  top question for a Danish advisor. The v2.0 re-pin waits on the same kind of answer (D-112).

**Standing facts — still true:**

- **No system Postgres, Docker or `psql` on this machine.** Since 2026-12-19 a throwaway Postgres 17.12
  (npm `@embedded-postgres/linux-x64`, no root) sits in `~/.cache/pos-pg17`: start it as D-1292 says, then
  `source ~/.cache/pos-pg17/env.sh && npx vitest run <files>`. It is a fast check, not the gate. Without it
  local green is PGlite-only; CI is the only place
  a PGlite-vs-Postgres divergence surfaces, so a unit is not proven until its push is green. (CI on
  real Postgres 17 has been proven since 2026-09-03, run `33795038506` — a closed risk, not an open
  one.)
- **Node is 24 LTS**, not the 22 the plan first pinned (amended 2026-09-02; 22 is in maintenance).
  Do not "correct" it back.
- **Wherever a plan names a SAF-T `1xxxx` code, check whether the element holds it or points at a
  `basics` row.** It almost always points; plans got this wrong three times. Every code reference
  (trans/line/payment/event/raise type) must point at a `basics` row, and `basicID` is unique across
  types. **Fourth trap:** `ctLine/vat/vatCode` points at a `vatCodeDetail` row; `standardVatCode` holds
  the code (25 % → `1`, 0 % → `0`) — Skattestyrelsen's own sample writes `25`; never copy the sample.
- **The auto-commit hook was removed 2026-09-03 (D-1)** — a `Stop` hook that ran `git add -A`,
  committed `wip: auto-save` and **pushed**. No such commit has appeared since. If one does, the hook
  is back (check `~/.claude/settings.json`): remove it before running parallel worktrees.
- Every subagent works in its **own worktree** outside the repo directory; never check out a branch in
  the main worktree. Read `git push` output; never `-q`.
