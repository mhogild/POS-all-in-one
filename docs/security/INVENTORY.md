# INVENTORY — identities, secrets, grants, exposure (v0)

**Date:** 2026-10-31 · **Scope:** `main` at `d800c61` · **Names and locations only — never a value.**
Re-read against the code and the grants at every checkpoint; a drifted or missing row is a finding.
"Unknown — to confirm" means it was not established from the repository; nothing live was inspected.

## 1. Database identities (Postgres; provisioned by `db/provision.ts`, granted by migrations)

| Identity | Can reach | Abuse | Worst case | Protections | Blast radius | Owner | Expiry |
|---|---|---|---|---|---|---|---|
| `pos_app` (LOGIN; `DATABASE_URL`) | `SELECT, INSERT` on journal tables (`0004_role_grants.sql:31-32`); `SELECT, INSERT, UPDATE` on `company`, `location`, `cash_register` (`0004:33`); `employee`: `SELECT, INSERT` kept (`0004:33`), UPDATE narrowed to `first_name, sur_name, role, deactivated_at` (`0009:94-95`); **`SELECT, INSERT` on `signing_key` + `UPDATE (valid_to)`** (`0004:34-35`); `SELECT, INSERT` on `chain_segment` + `UPDATE (closed_at)` (`0004:36-37`); counter `UPDATE (next_value)` (`0004:39`); projections full CRUD (`0004:40-41`); catalogue per `0005:211-222`, `0007:55-59`; `SELECT` on SAF-T master data (`0006:165`); `employee_credential` `SELECT, INSERT, DELETE` + column UPDATE (`0010:142-143`) | forge new signed rows under a self-made certificate (TM-F1); rewrite names/roles; read PIN verifiers | invented journal rows that our own walk calls intact (TM-F2); role escalation if an ungated setter were exposed | cannot UPDATE/DELETE/TRUNCATE journal tables or disable triggers; app refuses to run as superuser/owner (`assertAppConnection`, `src/db/role-check.ts:95`; described at `src/db/port.ts:63`) | one database (all tenants in it) | driver / unassigned for production | none |
| `pos_migrator` (LOGIN; `MIGRATION_DATABASE_URL`) | sessions run as `pos_owner` | everything `pos_owner` can | silent journal edit | used only by `npm run migrate`; no defaults for its password (`db/provision.ts:122-125`, D-185) | whole DB | production custody **unknown — to confirm** (O-4) | none |
| `pos_owner` (NOLOGIN) | owns schema `public` | disable triggers, edit journal | bypass of immutability (O-4 open) | NOLOGIN; reachable only via `pos_migrator` | whole DB | — | — |
| bootstrap superuser (`PROVISION_DATABASE_URL`) | everything | everything | everything | used once by `npm run provision`; CI uses throwaway `pos:pos` (D-185) | cluster | production custody **unknown — to confirm** | — |
| PGlite single user (till, tests, dev apps) | everything | everything | journal edit on a till | detection only (D-186); dev apps in-memory | one till | — | D-186 temporary |

## 2. Product identities and roles

| Identity | Where | Can do | Protections | Notes |
|---|---|---|---|---|
| Employee role `staff` | `employee.role` (`0009:44-45`) | sell under own name; signs in at the till through `POST /api/session/sign-in` (U-A7b, loopback dev server only) | PIN 4–6 digits, locks (D-471), per-register throttle (U-A2c) | `verifyEmployeePin` is reached only through `apps/till/server/auth.ts` (n1-guard file exception, D-867); the admin has its own (D-796) |
| Employee role `manager` | same | `AuthorityAction`s incl. corrections, voids, `staff.manage` (AUTH-DESIGN §4.1) — **only once U-A4/U-A5 land**; today grants nothing | 6-digit PIN; self-approval allowed and flagged (D-474) | no "owner" role exists in item 5 |
| Dev people "Leder D." (manager, `DEV-MGR`), "Anna D." (`DEV-S1`), "Bo D." (`DEV-S2`) | `apps/till/server/dev-staff.ts`, seeded by `bootTill` (U-A7b, D-867; replace the D-438 `TEST-FIXTURE` employee) | sign in at the dev till and sell under their own name | in-memory; `NODE_ENV` exactly `development` or `test` (unset is refused); PINs typed at the TTY (`main.ts`) or fixed test PINs (`e2e-main.ts`) | synthetic; never a person |
| Well-known test PINs: `830516` (manager "Leder – dev", catalogue admin) and, since U-A7b, `830516` / `4827` / `7391` for the till's three dev people (manager, "Anna D.", "Bo D.") | Entries: `apps/catalogue-admin/e2e-main.ts` and `apps/till/server/e2e-main.ts`. Test helpers: `tests/catalogue/admin/*` (D-686) and `tests/checkout/till-server/helpers.ts` (`TEST_PINS`). The real `main.ts` of each app reads PINs from the TTY | signs in a throwaway in-memory DB (admin or till dev server); protects nothing real | public in the repo; each `e2e-main.ts` refuses unless `NODE_ENV=test`; no production entry imports either (source-scan tests) | synthetic; never a person |
| Operator session token | `src/staff/session.ts` (256-bit, SHA-256-keyed registry, 60 s idle, register-bound) | act as the signed-in operator | server: memory only, digest-keyed. Till: returned once by `POST /api/session/sign-in`, sent as `Authorization: Bearer` (never a cookie, query, body or log; the till server reads no `Cookie`); the page keeps it in memory (U-A7c). Loopback dev server only | a process on the same machine that can read the page's memory or sniff loopback could use it (D-168 local-process boundary) |
| Authority grant / approval token | AUTH-DESIGN §4.2–4.2a | one action, 60 s, single use | **not on `main`** (U-A4) | — |
| Server host OS user | AUTH-DESIGN §6.3 | bootstrap / recover a manager PIN (`src/staff/bootstrap.ts` + `host-create.ts`, not in the barrel; importers are the host CLI `cli.ts` and, since U-A6, the catalogue admin's dev boot `apps/catalogue-admin/boot.ts` only, D-796) | root of trust by design | journalled |

**Note 2026-11-01 (U-A7b review N-2):** `GET /api/staff/tiles` shows the display names (first name + surname initial, no role, `empId` or PIN flag) of all active employees to any caller that can reach the loopback port, without sign-in. Accepted: G-5 / D-583 (only synthetic test data exists until S-3), narrowed by SA-5 (4); the Host/Origin guard blocks DNS-rebinding reads.

**Note 2026-12-20 (U-T9):** `GET /api/orders` shows the display name (first name + surname initial, no id) of whoever parked each open order on this register, also after that employee is deactivated. Signed-in operators only. The S-3 check for real staff data must cover it.

## 3. Secrets, keys and certificates

| Secret | Location (never value) | Can reach | Worst case | Protections | Custody owner | Expiry / rotation | Open question |
|---|---|---|---|---|---|---|---|
| Till dev signing key (RSA-3072) + self-signed cert | generated per boot in memory (`apps/till/server/dev-key.ts`); private half in `InMemoryPrivateKeyProvider`; certificate in `signing_key` row | signs dev-till sales | none real: throwaway, marked `DEV – not for production`, fictitious CVR | NODE_ENV allowlist; never on disk; repo tests assert no `PRIVATE KEY` block (`tests/checkout/till-boot.test.ts:227`) | n/a | 24 h `notAfter`, **not checked** (`boot.ts:78`) | — |
| Test / spike certificates | `tests/signing/helpers/dev-certificates.ts` (generator); `tests/fixtures/authority-vectors.json` (**public certificate only**, file says so) | tests | none | `.gitignore` covers `*.pem`, `*.key`, `.env*`, `secrets/` | n/a | — | — |
| Production OCES3 VOCES (supplier-held, per-tenant modelled) | **does not exist**; item 9 FINDINGS §3.2: resolved per `(company, cash register)` | signs every real sale | fleet-wide compromise → notify CA, rectify or withdraw (V-10 §3.5) | none yet; FINDINGS §4 points at KMS/HSM signing without export | (owner 2026-12-20, D-1431: nothing real is stored yet) **unknown — S-2 open** (D-229) | 3-year certificates; chain continuity U16 open | custody; written risk assessment (V-10 §3.1); compromise runbook (TM-F6) |
| Offline till signing key | **not designed**; B-saft-5 decides the trust model | signs one register's offline sales | forged or rewritten offline record (AC-2, AC-3) | — | **unknown — S-2** | — | B-saft-5; on-device custody (TM-F6); S5-23 |
| PIN pepper (256-bit master, HKDF per company) | injected `PepperPort` (`src/staff/pepper.ts`); dev/test only today | makes PIN verifiers crackable if leaked with the DB | all PINs brute-forced (AUTH-DESIGN §1) | never in DB/backup/repo (AUTH-DESIGN §1.2); dev port refuses `NODE_ENV=production` (denylist, TM-F3) | (owner 2026-12-20, D-1431: nothing real is stored yet) **unknown — S-2 open** (D-229) | versioned (`pepper_version`) | production location; offline copy on a till (AUTH-DESIGN §2.4) |
| scrypt parameters | `src/staff/pin.ts:75` (`N=2^15, r=8, p=1`, 32 bytes) | — (public by design) | — | self-describing per credential; bounded (`pin.ts:84-91`) | — | rehash on verify (D-499 f) | — |
| DB passwords (`POS_APP_PASSWORD`, `POS_MIGRATOR_PASSWORD`, superuser) | environment only (`db/provision.ts:127-129`); no defaults (`db/provision.ts:122-125`, D-185) | see §1 | see §1 | never logged (`redact()`) | production: **unknown — to confirm** | — | O-4 custody |
| CI throwaway DB passwords | `.github/workflows/ci.yml:48-50, 136-151` | disposable service container | none | labelled CI-only (D-185) | — | — | — |
| `GITHUB_TOKEN` | Actions runtime | repo per default workflow permissions | push/tag if write-scoped | no `permissions:` block (TM-F4) | human (repo settings) | per job | scope — unknown — to confirm |

## 4. Network exposure

| Surface | Bind | Auth | Approved by | Widening is |
|---|---|---|---|---|
| Till server (`apps/till/server/server.ts`) | `127.0.0.1` literal; port via `TILL_PORT` (default 4318) | Host/Origin guard; since U-A7b every `/api/*` route but tiles and sign-in needs `Authorization: Bearer` (PIN sign-in, `Retry-After` throttle). Since U-T9 this includes the five open-order routes: `GET /api/orders`, `POST /api/orders/new`, `POST /api/orders/park`, `POST /api/orders/:orderId/resume`, `POST /api/order/legs` (ROUTE-CONFIRMATIONS §6). Since U-K3 also the kitchen screen's `GET /api/kitchen/tickets` and `POST /api/kitchen/tickets/done` (§7.2) | D-421, D-229 (human); open-order routes: 6-A = A (D-1128); kitchen routes: PROJECT.md § Pre-authorised (1), D-1462 | new S-1 |
| Catalogue admin (`apps/catalogue-admin/server.ts`) | `127.0.0.1` literal; `ADMIN_PORT` | manager PIN sign-in, cookie session (since U-A6, D-685…D-689; was "none"); Host/Origin guard | D-168 (human) | new S-1 |
| Sync endpoint | does not exist | — | — | S-1 (transport) + B-saft-5 (trust) |
| Export to authority | does not exist | — | — | S-4 |

## 5. Third-party trust

| Dependency | Trust placed in it | Notes |
|---|---|---|
| Node 24 `node:crypto` | all signing, scrypt, HKDF, randomness | — |
| `pg`, `@electric-sql/pglite` | DB drivers | — |
| Vendored Skattestyrelsen scripts (v1.0.9, krypterings) | CI validation only; OCSP module never imported | accept 12 constructions; byte-equality vectors are the real check (`dev-key-driver.ts` header) |
| Full dependency list | `package.json`, `apps/*/package.json` lockfiles | not reviewed in v0 — to do at the next checkpoint |

## 6. Planned rows (B-saft-5, if answered A)

| Identity / record | Can reach | Write path | Worst case | Owner |
|---|---|---|---|---|
| Per-register trusted-certificate pin | decides which offline uploads are accepted for one register | manager-approved (`AuthorityAction` to be added), journalled registration; **never** the sync path, never a plain `pos_app` INSERT reachable from sync | a dishonest manager pins a key they control (journalled, owner-visible) | U-O1b design (tech-lead + security-architect) |

## 7. PROPOSED rows — items 6 and 7 (pending the human's S-1 answers; sent 2026-10-31 as Telegram ids 24 = 7-B, 25 = 7-A, 26 = 6-A, 27 = 6-B)

Nothing here is built. Each row becomes real only on the answer named, and moves into §2/§4 then. Asks:
`.planning/open-tabs-split-bills/S1-ASK.md` (6-A, 6-B), `.planning/day-end-reporting/S1-ASKS.md` (7-B, 7-A).

### 7.1 Authority actions (extensions of `AUTHORITY_ACTIONS`, `lane/staff-ua5b:src/core/authority.ts`)

| Action (working name) | Can reach | Bind / `forEventId` | Abuse | Worst case | Protections | Pending |
|---|---|---|---|---|---|---|
| `order.line_void` | one value-lowering change, or one clear, on one open order | `{ orderId, orderLineId }` or `{ orderId }`; the change/discontinue event id | shoulder-surfed manager PIN; lone self-approval | a colleague's served line removed under a stolen approval | shape 1 only (no token); 60 s, single use, approval + change in one transaction (RESEARCH A5); `verifyEmployeePin` + U-A2c throttle; AC-27 cross-check | 6-A (A/B/C); none on D |
| `order.close_unpaid` | finish one part-paid order with the remainder recorded unpaid; no money out | `{ orderId }`; the finalising sale's event id | phantom walk-out (AC-19) | an unrecorded payment written off with approval | shape 1; unpaid totals per seller/approver on every Z; never in expected cash | 6-B (A); booking mechanism also waits on S-5 |
| `cash.variance_accept`, `report.z_generate` | a non-zero close; a Z | session id / register; the close or Z event id | as above | — | shape 1 | **only if** 7-B = B (or C, with a per-café limit) |

### 7.2 Till server routes (`apps/till/server`, D-421 envelope, behind U-A7b's bearer)

| Surface | Auth | Must never | Pending |
|---|---|---|---|
| open-order sale routes (list, new, park, resume, take leg) | bearer | accept an employee id, a register or an amount override; act on another order than the `orderId` the request names (`legs`, `finalise`, `clear`) | **built (U-T9)**, 6-A = A (D-1128); split by item refused until U-T5 |
| kitchen screen: ticket feed, done tap | bearer, any operator | accept an employee id or a register; carry a price, a payment or an employee id; mark a line of another register, or a paid or removed one | **built (U-K3)**, D-1462; whether closing the screen needs a PIN is open (PLAN U-K3 (b)) |
| line change / clear with manager approval | bearer + manager tile + PIN in the same body | issue an approval token; skip the throttle | 6-A |
| drawer open, submit count, confirm close, X, Z | bearer (+ manager PIN if 7-B = B/C) | return expected cash before a count; accept `employeeId`/`expectedMinor`/`throughNr` | 7-A |
| drawer state read, stored X/Z read | bearer | carry expected cash for an open session | 7-A |
| day/range summary download (`pos-z-day-summary/1`) | bearer + role `manager` (server-side) | send anything anywhere (AC-Z.52); be served without `attachment` / `no-store` | 7-A (A only) |

### 7.3 Host-side settings (till-server configuration; no route, no UI)

| Setting | Effect | Abuse if routed | Owner |
|---|---|---|---|
| `requireDrawerSession` (per register) | refuses cash tenders with no open drawer (AC-Z.31, D-670) | a cashier turns it off and takes cash outside sessions | host OS user (AUTH-DESIGN §6.3 root of trust) |
| standard float (per register, proposed D-667) | baseline for `floatDeviationMinor` | a cashier sets it to their under-declared float | host OS user |
