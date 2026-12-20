# THREAT-MODEL — POS-all-in-one, v0

**Version:** v0 · **Date:** 2026-10-31 · **Author:** security-architect · **Scope:** `main` at `d800c61`, plus
what open question B-saft-5 needs (offline till → sync server signature trust). Branches not on `main`
(`integrate/saft-uo1a`, `lane/staff-ua5b`, `lane/saft-next`) are named as such where they matter.
**Companion:** `docs/security/INVENTORY.md` (identities, secrets, grants, exposure; names and locations only).
**Rule for this file:** no secret value appears here. Where a fact is not known, it says "unknown — to confirm".

---

## 1. System context (what exists on `main` today)

| Component | Where | Runs as / stores | Status |
|---|---|---|---|
| Core: journal, finalise, corrections, replay | `src/core/`, `src/journal/` | Postgres (`pos_app`) or PGlite | built; `recordCorrection` has **no caller authorisation** (D-107) |
| Signing (dev-key driver, chain walk) | `src/signing/` | RSA-3072, PKCS#1 v1.5 over SHA-512(SHA-512) | built; only dev / throwaway certificates have ever signed (D-109) |
| Checkout service + signer adapter | `src/checkout/` (`signer.ts`) | needs an injected `PrivateKeyProvider`; no default | built |
| Till local server (dev) | `apps/till/server/` | `127.0.0.1` literal, in-memory PGlite, in-memory dev key | built, dev-only; approved under S-1-A (D-421, D-229) |
| Till web UI | `apps/till/web/` | browser, same origin as the till server | built |
| Catalogue owner admin (dev) | `apps/catalogue-admin/` | `127.0.0.1` literal, **unauthenticated** | built; approved until item 5 (D-168) |
| Staff: PIN hashing, credentials, attempts, sessions, bootstrap | `src/staff/` | `employee`, `employee_credential` | built **in-process only**; no route/IPC/UI/CLI (D-499 h, D-478) |
| SAF-T writer, provisional Z-report, bookkeeper summary | `src/export/`, `src/reports/` | reads the journal | built; nothing writes a file to disk for an authority or sends one (S-4 when it does) |
| Sync ingest (structural, U-O1a) | `src/sync/verify-batch.ts` | — | **not on `main`** (`integrate/saft-uo1a`, not fast-forwarded) |
| Sync signature trust (U-O1b) | — | — | **not built**; blocked on B-saft-5 |
| Production server, production till, production keys | — | — | **do not exist** |

## 2. Trust boundaries

| # | Boundary | Who authenticates, how | What crosses | What must not cross | State |
|---|---|---|---|---|---|
| TB-1 | Till web UI ↔ local till server (loopback HTTP) | **Nobody.** `guard()` (`apps/catalogue-admin/guard.ts`) checks a loopback `Host` (anti-DNS-rebinding) and a same-origin `Origin` on writes (anti-CSRF). No user, no token. Operator sign-in exists in-process (`src/staff/session.ts`) but is not wired. | sale writes: add/update/remove line, clear, finalise, next; receipt read (`apps/till/server/routes.ts:84-107`) | corrections, voids, refunds, discounts (D-107); PINs (D-499 h); errors with key or body content (`server.ts` `toErrorReply`) | accepted until item 5 (D-421). **Any local OS process** on the machine can drive sales — residual R-5 |
| TB-2 | Owner browser ↔ catalogue admin (loopback HTTP) | Same `guard()`; no auth | catalogue writes (products, prices, modifiers) | journal writes (D-107) | accepted until item 5 (D-168, expiry: U-A6) |
| TB-3 | Till ↔ future sync server | **Not designed.** Network transport, device identity and TLS are an open S-1 (AUTH-DESIGN §7). Batch authenticity = signatures; which certificate the server trusts is **B-saft-5** | offline journal events + signed transactions; today the till's `signing_key` / `chain_segment` rows are copied as master data (`src/core/replay.ts:17`, `tests/offline/*.test.ts` `MASTER_TABLES`) | a certificate the till chose being treated as trusted (RA-15) | U-O1a (structure) built off-`main`; U-O1b (trust) blocked |
| TB-4 | Application ↔ Postgres | Password login per role (`DATABASE_URL`, `src/db/port.ts:91`). App refuses to start as superuser, schema owner, or a role able to write a journal table (`assertAppConnection`, `src/db/role-check.ts:95`; described at `src/db/port.ts:63`) | SQL as `pos_app` | UPDATE/DELETE/TRUNCATE on journal tables (refused by grant, `db/migrations/0004_role_grants.sql:31-32`, then `ENABLE ALWAYS` triggers `0003`) | proven on PG17 before 2026-10-09; later migrations **PG17-unproven** (D-224) |
| TB-5 | Migration tooling ↔ Postgres | `pos_migrator` login, session role `pos_owner` (`db/provision.ts`) | DDL, grants | — | owner and superuser can bypass immutability (O-4 open) |
| TB-6 | Till ↔ its own storage (PGlite) | none — single superuser | everything | — | detection only (D-186); today in-memory only, so nothing persists |
| TB-7 | Product → Skattestyrelsen (SAF-T export, on request) | the export carries per-transaction `signature` + `certificateData`; whether the file itself must be signed: **unknown — to confirm** | journal content incl. employee names (S-U-5) | — | no real export exists; a real OCES3 VOCES path is unproven (D-109); sending is S-4 |
| TB-8 | CI (GitHub Actions) ↔ repo | `GITHUB_TOKEN`; `.github/workflows/ci.yml` declares **no `permissions:` block**, so scope is the repo default — **unknown — to confirm** | code, throwaway DB passwords (`ci.yml:136-151`, D-185) | any real credential | Actions blocked by billing since 2026-10-09 (D-224) |
| TB-9 | Card payment | none — **no card data enters the product**: `manualCardPort` records a tender only (`src/checkout/payment.ts`) | amount, tender kind | PAN, track, CVV | by design (CLAUDE.md, item 4) |

## 3. Assets and data classes

| Data class | Lives in | Why it matters | Classification |
|---|---|---|---|
| Signed journal (`journal_event`, `journal_transaction`, `transaction_line`, `transaction_payment`, `rendered_receipt`) | Postgres / PGlite | the legal record (bogføringsloven § 15, momsbekendtgørelsen § 64); must be append-only and complete | integrity-critical |
| Number series (`consecutive_number_counter`) | same | gap-free `nr` per CVR (§ 64 nr. 2 litra b) | integrity-critical |
| Signature chain (`chain_segment`, `signing_key.certificate_pem`, per-row `signature`/`previous_signature`/`signed_message`) | same | tamper detection; verifiable for 5 years | integrity-critical |
| Signing private keys | today: process memory only (`InMemoryPrivateKeyProvider`, `apps/till/server/boot.ts`) | forging the record | secret |
| PIN verifiers (`employee_credential`) | Postgres / PGlite | sign-in and manager approval | secret-derived (useless without the pepper, AUTH-DESIGN §1) |
| PIN pepper | injected `PepperPort` (`src/staff/pepper.ts`); production location undecided (S-2) | the control that makes a stolen DB useless | secret |
| Employee names, role, entry date (`employee`) | Postgres / PGlite; SAF-T export | **personal data** (GDPR); real data needs an S-3 check (D-196, D-462) | PII |
| Receipts (rendered text, digest) | `rendered_receipt` | customer-facing; no customer identity is collected | integrity |
| Catalogue, prices | catalogue tables | wrong prices are a money error, not a confidentiality one | integrity |

## 4. Attacker profiles

- **A1 Dishonest operator / staff member** at the till (the actor the Danish cash-register rules exist for): skims cash, hides or edits sales, guesses a manager PIN.
- **A2 Dishonest owner or lone manager**: controls the till hardware and its key; may approve themselves (D-474).
- **A3 Tampered or stolen till**: an attacker with the device, its storage and anything in it (key, pepper copy, verifiers).
- **A4 Network attacker** between till and server (no such path exists today).
- **A5 Local process / hostile web page** on the till machine: drives loopback HTTP; DNS rebinding.
- **A6 Holder of a DB credential** (`pos_app`, `pos_migrator`) or a server superuser.
- **A7 Supply-chain / CI**: a dependency or workflow change.

## 5. Abuse cases

| # | Case | Actor | Control today | Gap / status |
|---|---|---|---|---|
| AC-1 | **Hidden offline tail via number reuse** — till hides its last offline sales and reports the numbers unused; they are reissued (SP-2) | A1, A3 | **Closed by decision**: no reuse; unused numbers burned as signed voids (D-235, D-326); proven by spike SP-5 (D-328) | depends on advisor S5-25 and S5-5 (D-327); multi-register leases not built |
| AC-2 | **Till rewrites its own unsynced chain** (e.g. signs a void where a sale was) | A2, A3 | detection only: the void block is visible in export and Z-report while voided transactions are exported (D-326, D-327) | **residual accepted** (D-326, D-186); no technical control while the till holds its key |
| AC-3 | **Forged sync chain** — till signs invented sales with a key it generated and uploads them | A3 | U-O1a checks order, `nr`, tip (not on `main`); our chain walk verifies against the certificate stored on the row (`src/signing/chain.ts:169`), which the till supplies | **GAP — B-saft-5** (RA-15). Recommended control: per-register certificate pinning, written only by a manager-approved, journalled registration |
| AC-4 | **Forged rows on the server via a new signing key** — holder of `pos_app` inserts a `signing_key` row with a self-made certificate, opens a `chain_segment`, inserts signed transactions | A6 | `pos_app` cannot UPDATE/DELETE journal rows (0004); Skattestyrelsen's v1.0.9 checker has an OCSP module, so it may reject a non-OCES3 certificate — unproven: our harness never imports that module (`ci.yml` header) | **GAP — finding TM-F1/TM-F2**: `pos_app` has `INSERT` on `signing_key` and `chain_segment` (`0004_role_grants.sql:34,36`), and nothing in our own verification checks a certificate's issuer, validity or that it was ever trusted (`dev-key-driver.ts:128-139`; `boot.ts:78` "NOTHING checks its notAfter"). No decision covers who may add a signing certificate on a server |
| AC-5 | **Mid-chain deletion or edit** | A1, A6 | Postgres: privilege + triggers (O-4 units 1-2); chain walk finds orphans; gate B finds `SIGNATURE_NOT_VERIFIED` (D-320) | `pos_owner`/superuser can still bypass (O-4 open); PGlite till: detection only (D-186) |
| AC-6 | **PIN brute force at the till** | A1 | escalating time locks every 5 failures, 1/5/15/30 min, journalled (D-471); counters under row lock; equal-cost dummy verify (D-499 a) | the per-register throttle (AUTH-DESIGN §2.2) is **not built**, so **no route, IPC, UI or CLI may expose `verifyEmployeePin`/`signIn`** (D-499 h; `src/staff/index.ts:72`). Residual ≈100 guesses/employee/night (D-471) |
| AC-7 | **Offline PIN cracking from a stolen till** | A3 | none designed — offline verification is not built | **open**: offline verify needs the pepper on the device (AUTH-DESIGN §2.4); item 13 must decide; S-2 |
| AC-8 | **Self-approval of a refund/void** | A2 | allowed and flagged `selfApproved: true` for the owner's report (AUTH-DESIGN §4.4, D-474, human-approved) | residual accepted; the same lone manager could register a till key under B-saft-5 option A |
| AC-9 | **Self-promotion staff → manager** | A1 | `setRole`/`deactivate` ungated in-process until U-A5; nothing exposes them; U-A4 must not merge before U-A5 (D-478) | holds while unexposed |
| AC-10 | **Unauthorised correction/refund** via `recordCorrection` | A1, A5 | no route anywhere calls it (`apps/till/server/routes.ts:5`, `apps/catalogue-admin/routes.ts:9`) | **S-1 tripwire (D-107)**: exposing it before U-A4's `AuthorityGrant` is an S-1 stop |
| AC-11 | **Hostile page / local process drives the till or admin** | A5 | loopback bind literal, Host + Origin guard, CSP, no CORS (D-168, D-421); browser smoke D-388/D-440 | any local OS user/process can still send forged Host/Origin with curl: accepted until item 5 |
| AC-12 | **Dev key or dev pepper in production** | A7 / operator error | till dev key: NODE_ENV **allowlist** (`apps/till/server/dev-key.ts:23-27`); dev pepper: NODE_ENV **denylist**, only the exact string `production` (`src/staff/pepper.ts:86`) | **finding TM-F3** (low): `NODE_ENV=prod` or `Production` passes the pepper guard. No production pepper port exists yet |
| AC-13 | **Key compromise of a production signing key** | A3, A6 | none yet: Skattestyrelsen's guideline requires a documented key risk assessment (V-10 §3.1) and, on compromise, CA notification and "rectify or withdraw from market" (V-10 §3.5; item 9 FINDINGS §4) | **open**, no owner or decision; needed before GA |
| AC-14 | **Card data capture** | A1, A7 | no card data in the product (TB-9) | holds by design |
| AC-15 | **PII exposure (employee names) via export or logs** | A6 | names only in `employee`; credentials in a separate table; errors/logs carry ids only (`server.ts` D-436) | real staff data needs S-3 first (D-196); retention/erasure is S-5 (D-462) |

**Note 2026-11-01 (U-A7b review N-3):** anyone who can reach the till's loopback port can lock any listed employee by sending 5 wrong PINs for their tile (the tiles are public, G-5). By design: a lock costs the target a 1–30 min wait (locks expire after 1/5/15/30 min) or a manager's clear, never grants access. Mitigations: per-employee escalating locks (U-A2b) and the 20-failures-per-10-min per-register throttle (U-A2c, 429) bound how fast and how widely it can be done; reach is limited to local processes (D-168/D-421 boundary).

## 6. Residual risks the owner has accepted

| ID | Risk | Accepted by | Until |
|---|---|---|---|
| R-1 | PGlite till: one superuser; immutability is detection only (triggers + chain) | D-186 (human) | item 13 + Danish advisor (S5-24); O-4 must close before Milestone 1 exits |
| R-2 | Merges since 2026-10-09 proven on PGlite only; grants and PG-only behaviour unproven | D-224 (driver; billing fix is the human's, S-3) | first green CI run on `main` |
| R-3 | U-K5b merged with 5 browser e2e cases unproven (fonts); security review PASS | D-440 (driver) | fonts fixed |
| R-4 | A till holding its own key can rewrite its unsynced chain; visible only as a void block while voided transactions are exported | the human's (b)+(c) answer, D-326 (driver record D-235); qualified by D-327 | advisor S5-25 / S5-5 |
| R-5 | Till server and catalogue admin are unauthenticated on loopback | D-421, D-168 (human, S-1-A) | item 5 sign-in (U-A6 for the admin) |
| R-6 | Self-approval allowed | D-474 / D-467 (human) | a per-company setting, later (AUTH-DESIGN §4.4) |
| R-7 | Residual PIN guessing ≈100/employee/night; lockout DoS up to 30 min | D-471 / D-467 (human) | — |
| R-8 | `pos_owner` and any superuser can bypass journal immutability on Postgres | O-4 open (D-211, D-214) — **not accepted**, open | credential custody (operational) before Milestone 1 exit |

## 7. Findings from this pass (not covered by any decision)

- **TM-F1 (high, latent — no server deployment exists):** `pos_app` may `INSERT` into `signing_key` and `chain_segment` and `UPDATE signing_key.valid_to` (`db/migrations/0004_role_grants.sql:34-37`). Any code path or credential holder at `pos_app` can introduce a signing certificate for any register. Must be answered in U-O1b's design and before any server deployment.
- **TM-F2 (high, latent):** our own verification (`verifyAgainstCertificate`, `src/signing/dev-key-driver.ts:128-139`; `walkSegment`, `src/signing/chain.ts:169`) checks only that a signature matches the certificate stored with the row: no issuer, validity, revocation or trust-list check. "Chain intact" from our tools therefore means "self-consistent", not "signed by a trusted key". This is the server-side twin of B-saft-5.
- **TM-F3 (low):** dev pepper guard is a denylist (`src/staff/pepper.ts:86`) where the till dev key uses an allowlist. Fix in the production `PepperPort` unit.
- **TM-F4 (low):** `.github/workflows/ci.yml` has no `permissions:` block; the token's scope is the repository default — unknown — to confirm.
- **TM-F5 (documentation, resolved 2026-12-01):** code cites D-437 (`apps/till/server/dev-key.ts`, `boot.ts`, `server.ts`) and `.planning/DECISIONS.md` now carries it — appended on `main` at merge-queue row 32, which closed the record gap noted in D-440/D-561 (the lane-local `D-438` is D-554). The dev-key allowlist rationale has its decision record; nothing open here.
- **TM-F6 (open, no owner):** on-device custody of a till's private signing key (V-10 §3.3: never plaintext at rest, ideally a secure module) and the key-compromise runbook (V-10 §3.5) have no decision. Both are S-2 when built.

## 8. Open S-1 / S-2 questions

| Question | Class | State |
|---|---|---|
| B-saft-5 — which certificate the sync server trusts per register | S-1/S-2 | prepared 2026-10-31 (`docs/security/S1-B-saft-5.md`); recommendation **A** |
| Production pepper and signing-key custody | S-2 | open (D-229: asked before any real deployment) |
| Till ↔ server network exposure (TLS, device identity) | S-1 | open (AUTH-DESIGN §7; checkout) |
| Exposing `recordCorrection` | S-1 | tripwire until U-A4 (D-107) |
| Widening till server / admin beyond loopback | S-1 | tripwire (D-421, D-168) |
| Real employee data | S-3 | open (D-196) |

---

## 9. PROPOSED — items 6 and 7 (2026-10-31, security-architect; D-665…D-669)

**Status of everything in this section: proposed, pending the human's S-1 answers; asks sent 2026-10-31 ~19:52 CET (18:52Z) over Telegram as ids 24 (7-B), 25 (7-A), 26 (6-A), 27 (6-B).** The asks are
prepared in `.planning/open-tabs-split-bills/S1-ASK.md` (messages 6-A, 6-B) and
`.planning/day-end-reporting/S1-ASKS.md` (7-B, 7-A). Nothing above §9 is changed. No residual accepted in §6 is
rewritten. When an answer arrives, the row moves into §5/§6 with its `D-<n>`, and the "pending" marker goes.
Sources: `spec/open-tabs` @ `1b81d24`, `research/open-tabs` @ `83e4d47`, `spec/day-end` @ `5ff1590`. None of this
code is built.

### 9.1 Trust boundary changes (proposed)

| # | Change | Pending |
|---|---|---|
| TB-1 | **Crossings grow** once U-A7b's bearer is on `main`. Open-order sale actions: park, resume, switch, split, take leg, plus a line change/clear that carries a **manager tile + PIN** in the same request (shape 1). Day-end: drawer open, count, confirm close, X, Z, drawer-state read, stored-report read, and a **manager-role** download of `pos-z-day-summary/1`. Still must not cross: corrections/refunds/voids (D-107), expected cash before a count, the `requireDrawerSession` / standard-float settings, any employee id, register, period bound or expected figure from the client | 6-A = A (D-1128): the open-order routes are built in U-T9, and the line change/clear with a manager PIN waits for U-T8c. 7-A = A (D-1128): day-end routes and download. 7-B = GA (D-1128): no manager PIN on close/Z |
| TB-2 | **Unchanged.** The day-summary download does **not** go on the catalogue admin: its database is separate and in-memory (`apps/catalogue-admin/boot.ts:4,42`), and pointing it at the till's journal is a new S-1 (D-168, SA-4) | — (team decision, D-668) |

### 9.2 Abuse cases (proposed; numbering continues §5)

| # | Case | Actor | Proposed control | Gap / residual | Pending |
|---|---|---|---|---|---|
| AC-16 | **Lowering or removing a colleague's or parked line** on an open order, keeping the guest's cash | A1 | `order.line_void` grant when the change lowers `lineAmntIn` and the line is foreign (other adder, or rung before the last `sale.parked`); "Ryd ordre" gated when the order holds a foreign line; AC-27 approval cross-check | shoulder-surfed manager PIN (AUTH-DESIGN §0) | 6-A |
| AC-17 | **Own-line removal before park**: ring, take cash, remove own lines or clear | A1 | detection only: AC-24 removals list, re-ring signature R1/R2 | **R-9** (proposed) | 6-A |
| AC-18 | **Parked-forever order** hides a sale as a tab | A1 | clearing needs a grant (foreign by park); listed on every Z (count, value and money taken; no age) since U-T12 (D-1425) | owner must read the open-orders block; it does not show how old an order is | 6-A |
| AC-19 | **Stuck part-paid order exit abused**: phantom walk-out write-off, or a cash-leg reversal whose payer is gone (variance 0) | A1, A2 | recommended: manager-gated close with the rest unpaid, no money out, unpaid totals per seller/approver on the Z; reversal not built | **R-11** (proposed) | 6-B |
| AC-20 | **Pre-finalisation events are unsigned**: `sale.line_*`, `sale.parked/resumed`, `sale.part_declared`, `sale.tender_taken`, `authority.approved`, `drawer.*`, `report.*`. On a PGlite till, A2/A3 can delete them; only a Z deletion (AC-Z.40) and a removal-without-approval (AC-27) are detected. A cash leg on an unfinished order has **no signed record** until the sale finishes | A2, A3 | qualifier, not a new control: the journal is a control against **A1** (screen-only), detection-only or nothing against A2/A3. Finishing a stuck order (6-B A) moves its legs into signed rows | inherits R-1 (D-186); widens its practical scope | none (stated fact); item 13 + advisor |
| AC-21 | **Blind-count bypass**: an X before close (X carries cash tenders + float, AC-Z.37) or a throwaway first count reveals expected cash; the closer then pockets an overage with variance 0 | A1 | `countAttempts[]` (D-671); proposed `drawer.closed.xReportsInSession[]` | detection only under every grant option | 7-B |
| AC-22 | **Float under-declaration**: opener declares less float than is in the drawer, takes the surplus before counting (variance 0) | A1 | proposed per-register standard float + `floatDeviationMinor` on the open and the Z | detection only; not caught by any grant option | 7-B |
| AC-23 | **Shortage explained away** with a plausible reason code | A1, A2 | recommended (GA): closer named, closed reason list, every attempt journalled, owner review. GB would add a manager at the time | **R-10** (proposed) | 7-B |
| AC-24 | **Cash outside drawer sessions**: `requireDrawerSession` off | A1, operator error | setting is host configuration only, no route; `cashOutsideSessionsMinor` on X/Z (AC-Z.33) | — | 7-A |
| AC-25 | **Local process with a live operator token** writes day-end events or open-order changes in that operator's name; staff who learned a manager PIN download the day summary | A5, A1 | D-421 envelope + bearer (U-A7b, SA-5 order); strict bodies (AC-Z.50); manager role checked server-side for the download; no CORS, `no-store`, attachment | R-5 widened in scope, not kind | 7-A, 6-A |
| AC-26 | **Late request after a switch of orders** charges, finishes or clears another customer's order | operator error, A5 | since U-T9 `legs`, `finalise` and `clear` name the order on screen; a mismatch is refused before any payment or write (`ORDER_CHANGED`, or `LEG_ID_REUSED` for a leg id already used) (D-1420) | `lines`, `park` and `new` carry no order id: a late first arrival can add to or park the open order, never charge or clear it | none (inside 6-A = A) |

### 9.3 Residual risks (proposed — **not accepted** until the human answers)

| ID | Risk | Would be accepted by | Until |
|---|---|---|---|
| R-9 | A barista can remove their own unparked lines (or clear an all-own order) without approval; detection only | 6-A answer A (ask id 26) | B or a per-company "gate own lines" setting |
| R-10 | A closer's variance reason is not confirmed by a second person at the time; skims leaving variance 0 are detection-only under every option | 7-B answer A (ask id 24) | a later per-company setting (B/C), or an owner report |
| R-11 | A manager (incl. a lone self-approving one) can turn an unrecorded payment into an approved "unpaid" remainder; detection via the Z's unpaid totals | 6-B answer A (ask id 27) | — |

### 9.4 Findings from this pass (SPEC vs threat model)

- **TM-F7 (medium, item 6 SPEC):** AC-24/AC-26 gate "reducing or removing" and list only *quantity*-reducing
  `sale.line_changed`. A cheaper option or variant swap on a colleague's line is ungated **and** off the removals list.
  Proposed fix: the predicate is any decrease of `lineAmntIn` (D-669; product-manager amends at PLAN).
- **TM-F8 (medium, item 7 SPEC):** AC-Z.24 promises that no API exposes expected cash before a count, but AC-Z.39 lets
  any operator run an X at any time, and the X payload carries the cash tender total and the session's float. Both
  together are expected cash. Proposed: record X ids in `drawer.closed` (detection). Hiding cash on an X may conflict
  with § 64's X content, which is an S-5 question, so the team does not do that (D-667).
- **TM-F9 (medium, item 7 SPEC):** nothing detects float under-declaration (AC-22 above). Proposed standard-float
  deviation (D-667).
- **TM-F10 (process, item 7 SPEC):** AC-Z.51 assumed the catalogue admin can see the till's figures. It has its own
  in-memory DB (SA-4). Re-homed to the till server (D-668).
- **TM-F11 (low, item 7 SPEC):** `requireDrawerSession` storage was left to research. Any route or UI that writes it
  would be a new permission. Pinned as host configuration only (7-A condition 4).
- **TM-F12 (medium, item 7 PLAN-fix-2 review F-7, D-852; added 2026-11-01 by the docs-10 integrator):** an owner or superuser
  write through the O-4 bypass (§5 AC-5, §6 R-1) — e.g. an inserted contradictory `drawer.*` event, which is unsigned
  (§9.2 AC-20) — can leave a register's drawer journal contradictory, so the register can
  permanently no longer take cash or close (`drawer-state-inconsistent`). No recovery path exists; the only exit is a
  restart of the in-memory till DB (D-421). The recovery unit (item 7 U-D14) is NOT READY: before a stored till DB ships
  (item 13), security-architect prepares its S-1 (BACKLOG, D-852).

### 9.5 Open S-1 questions added (proposed)

| Question | Class | State |
|---|---|---|
| 7-B — grant for a close with a difference / for the Z | S-1 | prepared 2026-10-31; recommendation **A** (no grant + two detection records) |
| 7-A — day-end routes + manager download on the till server | S-1 | prepared 2026-10-31; recommendation **A** |
| 6-A — open-order grant table (value-lowering change to a foreign line; "Ryd ordre"; resume/finalise ungated) + routes | S-1 | **answered 2026-12-01: A** (D-1128) |
| 6-B — exit for a part-paid order whose payer has gone | S-1 | prepared 2026-10-31; recommendation **A** (manager-gated, rest unpaid, no money out) |
| Stored till database (D-640) | S-1 | **future**, not prepared; with item 13 or when a PLAN needs persistence |
