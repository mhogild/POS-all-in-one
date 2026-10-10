# AUTH-DESIGN — staff PIN & manager authority (item 5, step 3)

**Lane:** `staff` · **Written:** 2026-10-10 by tech-lead · **Status:** design only, **no code**. This is
an `ESCALATION.md` **S-1** item (authentication, credential cryptography, and lifting the D-107
tripwire). Nothing in §8 gets built until the human answers §0.
**Merges RESEARCH + PLAN** (D-227 build bias). **Inputs read:** `PROJECT.md` C3/C5/C6, `ROADMAP.md`
items 5–7, `STRATEGY.md` I4 and the persona, D-107 / D-168 / D-186 / D-196, `src/core/correction.ts`,
`src/core/finalise.ts` (`TransactionKind`, `recordOn`'s order, `resolveBody`),
`db/migrations/0001` (the ten event types), `0002` §5 (13999 admitted), `0004` (grants),
`docs/SAFT-SUFFICIENCY.md` §6.4 and F-6/F-7, `tools/authority/README.md` (the 13xxx table),
`docs/ARCHITECTURE.md` (target topology), the `checkout` lane BRIEF. **Measured on this machine**
(Node v24.19.0): `crypto.scrypt` N=2^15 r=8 p=1 ≈ 81 ms; N=2^17 r=8 p=1 ≈ 550 ms;
`crypto.argon2Sync('argon2id', m=19 MiB, t=2)` ≈ 57 ms — present in 24.19, absent before 24.7.

---

## §0 · Decision for the human

## APPROVAL NEEDED — how staff prove who they are at the till, and how a manager authorises refunds, voids and discounts

**Trigger:** S-1 — this is authentication and credential cryptography, and it is what lifts the D-107
tripwire (today the refund function will record a refund for anyone who can call it).

**What we want to do.**
1. **Tap your name, then type your PIN.** The till shows a tile per employee; you tap yours and type a
   4–6 digit PIN (managers: exactly 6). PINs do **not** have to be unique, because the PIN is never used
   to *find* you — only to confirm you.
2. **The PIN is never stored.** We store a one-way fingerprint made with a slow hash (scrypt, built
   into Node) **plus a secret key kept outside the database** (a "pepper"). Someone who copies the
   database alone cannot work out any PIN. Someone who steals the whole server (database *and* the key
   file) can — a 4–6 digit PIN cannot be protected against that, by any hash, and we say so rather than
   pretend. (On a future offline till, item 13, the key would sit on the same tablet as the database, so
   there a stolen tablet means recoverable PINs.)
3. **Wrong guesses are slowed, never permanently blocked.** Every 5 wrong PINs in a row make that
   employee wait longer: 1 minute, then 5, then 15, then 30 minutes (the maximum). A manager can clear
   the wait at any time. Counted on the server, so all tills in the store share the count. There is no
   permanent lock, because otherwise any staff member could lock every manager out by mis-typing on
   purpose.
4. **The till remembers who is serving for a short time.** After you sign in, sales are yours until
   60 seconds of no touches, until a colleague taps their own tile, or until you press "lock". Every sale
   is signed with that person's id (the one in the legally signed fields).
5. **A manager approves money-out actions on the spot.** Refunds, cancellations, voided receipts and
   (when they exist) discounts need a manager to tap their tile and type their PIN **for that one
   action**. Normally the manager's PIN travels in the same request as the refund itself, so no approval
   ever exists separately. The refund function refuses to run without a valid approval. A manager may
   approve their own action, but must retype the PIN, and the record shows it was self-approved.
   Making someone a manager, demoting them, or deactivating an employee needs a manager approval too.
6. **Everything lands in the journal.** Sign-in, sign-out, every manager approval (who
   approved what, for whom), every PIN set/reset/lock/unlock, and every role change — as journal events, mapped to the
   Danish SAF-T event codes (13003 "employee log in", 13004 "log out", 13999 "other"). No PIN, and no
   PIN fingerprint, ever goes into the journal or a log.
7. **The first manager is created at the machine itself** with a command-line tool that only works
   while no manager exists (or in an explicit recovery mode). After that, managers create staff and
   start PIN resets; each person types their own PIN — a manager never learns anyone's PIN.

**Why we want to do it.** The product brief says "one tablet, many staff, no logout ritual; authority
is per action" (C6) and the persona's pain is "a spinner between tap and response; a mistake that needs
a manager to undo". Tap-name-then-PIN is one extra tap but removes a real hole: if the PIN alone
identified you, setting a new PIN that collides would reveal a colleague's PIN, a typo could log you in
as someone else, and guessing limits could not be counted per person. We checked what Node 24 offers
without extra native software: scrypt is built in and stable; Argon2id exists only in newer 24.x builds,
so we keep the stored format upgradeable and can switch later without anyone re-entering a PIN. The
honest maths: a 6-digit PIN has a million possibilities, so the real protection is the server-held key
plus guess limits plus the audit trail — not the hash.

**What we are NOT doing.** No network exposure is approved by this: whether the till page may talk to
the server over HTTP is the `checkout` lane's separate S-1 question, and the catalogue admin stays
127.0.0.1-only (D-168). No offline-till PIN checking (that is item 13's, with constraints written down in
§2.4). No passwords, cards, biometrics, or customer accounts. No real employees — test data only until
the S-3 personal-data check. No production key custody: where the pepper lives in a real shop is an S-2
question asked before any real deployment, together with the signing certificate. No legal reading of
employee-monitoring or retention rules (listed as S-5 in §9).

**If this is wrong.**
- **The most likely real abuse is a shoulder-surfed manager PIN.** A colleague who watches a manager
  type it can approve refunds to themselves "as the manager". The design does not stop that. It makes it
  visible: every approval names the manager, the till and the time, and the owner can review them.
  Later mitigations: an owner report listing approvals and self-approvals (item 7), and approval on the
  manager's own phone instead of the shared tablet (a later item).
- **When the till cannot reach the server, nobody can sign in, so the till stops.** That is already
  true without PINs: in milestone 1 every sale needs the server anyway (C3, online-only), so PINs add no
  new outage. Offline sign-in is item 13's, at the cost described in §2.4.
- **Deliberate lock-outs still hurt.** A staff member can type wrong PINs on a manager's tile and make
  that manager wait up to 30 minutes at a time (another manager can clear it at once; a lone manager
  waits or uses the server-side recovery tool). Each lock is journalled with its till and time. Without
  a permanent lock, someone with all night at the till gets about 100 guesses per employee **per night**: about a 1 %
  chance per night of finding a 4-digit staff PIN (which only lets them sell under that name) and about
  0.01 % per night for a 6-digit manager PIN. It adds up over many nights, so the journalled locks are
  what detect it (item 7's owner report lists them).
- If the server is stolen whole, every PIN can be recovered in minutes to hours. Consequence: someone
  could approve refunds as a manager *on that stolen copy* — but they would also already hold the
  database and signing key. Mitigation is operational (disk encryption, key outside backups).
- If the 60-second "sticky operator" is too long, a colleague can ring a sale under the previous
  person's name; the sale is still journalled and signed, just mis-attributed. If too short, staff retype
  PINs constantly and the till is slower (KR1.1). The timeout is a per-company setting (15–300 s).
- If self-approval is not acceptable to owners, a lone manager on shift could refund to themselves;
  it is flagged in the journal, not prevented. Turning it off is a setting, not a redesign.
- If the guess limits are too strict, a staff member who mistypes 5 times waits a minute mid-rush,
  unless a manager clears it.

**The alternative.** *PIN-only login* (type a unique PIN, the system works out who you are) — one tap
faster, and common in cheap tills. Rejected: PINs must be unique, so the "PIN already taken" message
leaks a colleague's PIN; guess limits cannot be per-person; a typo can sign in the wrong person.
*Per-action PIN for every sale* (no sticky operator) — strongest attribution, but a PIN per sale fails
the speed goal. *A permanent lock after 10 wrong PINs* — fewer guesses, but it hands any staff
member a way to lock every manager out until someone reaches the server. *A heavier hash without a pepper* — does not protect a 6-digit PIN at any setting a till
server can afford (1M guesses × 0.5 s ≈ 6 CPU-days, trivially parallel).

**Our recommendation:** approve this design as a whole — strongly on name-then-PIN, the pepper and the
one-use manager approval; moderately on the 60 s sticky operator and allowing self-approval (both are
settings, cheap to change).

**What happens next if you say yes:** seven build units (§8, about a day each), starting with the PIN
store and the guess limits; the refund function gets its gate in unit U-A4, which is what closes the
D-107 tripwire. U-A4 merges only together with or after U-A5, which puts manager role changes behind
the same approval, so nobody can make themselves a manager first. Each unit goes through code review (security-focused) and a verifier before merge.
**If you say no:** nothing in §8 is built; refunds, voids and discounts stay unreachable from any till,
and we revise whichever part you reject (tell us which) and ask again.

**Meanwhile:** the lane keeps building steps 1–2 — employee master data (needed by the SAF-T export)
and recording which employee made each sale as a plain internal parameter, never shown as
authenticated.

---

## §1 · PIN storage

**Threat model, honestly.** The secret is 4–6 digits: 10⁴–10⁶ candidates. Against an attacker holding
the verifier *and* every input to it, no KDF helps (10⁶ × 81 ms ≈ 22 CPU-hours for one 6-digit PIN,
embarrassingly parallel; 4 digits ≈ 13 CPU-minutes). So the controls, in order of weight:
1. **Online guess limits** (§2) — the only control for the person standing at the till.
2. **A pepper held outside the database** — turns a stolen DB file, backup or sync payload into
   unattackable material (256-bit key), as long as the key did not leave with it.
3. **Audit** (§5) — every approval and lockout is journalled and owner-reviewable.
4. **Slow, salted KDF** — only matters in the pepper-leaked case, and there only buys hours per PIN.

| Option | Node 24 built-in? | Verdict |
|---|---|---|
| **scrypt** (`crypto.scrypt`, async) | yes, stable since Node 10 | **chosen** |
| Argon2id (`crypto.argon2`) | only ≥ 24.7; `engines` allows 24.0 | later, by lazy upgrade (§1.3) |
| PBKDF2-SHA256 | yes | not memory-hard; no reason to prefer |
| `argon2`/`bcrypt` npm | native deps | rejected (build fragility on Windows/tablets) |

### 1.1 Construction
```
k_company = HKDF-SHA256(ikm = pepper[v], salt = "pos/pin/v1", info = companyId, 32 bytes)
pre       = HMAC-SHA256(k_company, employeeId ‖ 0x00 ‖ pin)          // binds PIN to employee + tenant
verifier  = scrypt(pre, salt = 16 random bytes, N=2^15, r=8, p=1, 32 bytes)
compare   = crypto.timingSafeEqual
```
- **Pre-hash pepper (HMAC before KDF)**, not encrypt-after: rotation is lazy (on the next successful
  PIN under the old version, re-enrol under the new); no stored value is decryptable.
- **Parameters are below OWASP's scrypt floor (N=2^17) on purpose**: at 550 ms it would add delay to
  every operator switch and still not protect a 6-digit PIN once the pepper leaks. 81 ms keeps the
  till responsive. Parameters are stored per row, so raising them is a lazy upgrade, not a migration.
- Async `crypto.scrypt` only (threadpool) — the sync form would stall every till on the server.
  **`maxmem` set explicitly to 64 MiB**: N=2^15, r=8 needs 128·N·r = exactly 32 MiB, which is Node's
  default ceiling, so a later parameter bump would otherwise fail at runtime rather than at review.
- **Per-attempt cost:** ≈ 81 ms CPU and 32 MiB per check, on libuv's 4-thread pool. A flood of
  attempts could queue sign-ins and other crypto behind it. Bounded by §2: an attempt during a wait
  period, or past the per-register throttle, is refused **before** scrypt runs.
- An unknown employee or one with no PIN still runs one scrypt against a dummy verifier (uniform
  timing; identity is not secret, but the "has a PIN" bit should not leak).
- PIN handled as a `Buffer`, `fill(0)` after use (best effort; JS strings are immutable). The PIN never
  enters an `Error` message, a log line, an event payload, or a returned object.

### 1.2 Pepper — the `PepperPort`
- Interface `{ current(): {version, key}; byVersion(v): key }`, injected like `FinaliseDeps.signerFor`;
  `src/` constructs no key-loading path (the D-56 pattern). One install-level master per version; per-
  company keys via HKDF, so one secret to custody and tenants still isolated.
- **Dev/test:** a generated 32-byte key in a gitignored file / env var; tests use a fixed test key.
- **Production custody is S-2** and is asked with the signing-certificate custody question before any
  real deployment. Never in the DB, never in a backup of the DB, never in the repo.

### 1.3 Table `employee_credential` (mutable state, **not** a journal table)
`company_id uuid, employee_id uuid PK → employee(id), verifier bytea, salt bytea, kdf text
('scrypt'), kdf_params jsonb, pepper_version int, failed_count int, locked_until timestamptz,
set_at timestamptz, must_set boolean, setup_expires_at timestamptz`. (No permanent-lock flag, §2.1.)
Separate from `employee` so SAF-T/employee reads never select credential material. Grants block:
`pos_app` SELECT, INSERT, UPDATE, DELETE + a `PRIVILEGE_MATRIX` entry (fail-closed PG leg). PIN
length is **not** stored (it would tell an attacker the search space).

### 1.4 PIN rules
- Digits only. Staff 4–6; **managers exactly 6** (they authorise money out).
- Refused: all-same (`1111`), straight runs up/down (`1234`, `987654`), and a short blocklist
  (`1212`, `2580`, `0000`…). Set twice to confirm. No expiry (forced rotation makes PINs worse).
- **Not unique per company** — uniqueness is only needed for PIN-identifies-employee, which §0 rejects.

---

## §2 · Attempt limits and lockout

### 2.1 Rule
Per employee, consecutive failures (reset on success). **Time-based only, escalating, never permanent**
(review B1: a permanent lock let any staff member lock out every manager, with recovery only at the
server host):
- Every 5th consecutive failure sets `locked_until` = now + **1 min, 5 min, 15 min, then 30 min** for
  each further block (capped at 30 min). A PIN typed while locked is refused *without* being checked
  (no scrypt, §1.1) and does not count.
- A manager (`staff.manage` grant) can clear any lock at once, including another manager's. The
  lock and the clear are both journalled.
- **Residual guessing, stated:** a determined person at the till all night (8 h) gets ≈ 20 + 16×5 ≈
  100 guesses per employee — ≈ 1 % for a 4-digit staff PIN (it only lets them sell under that name),
  ≈ 0.01 % for a 6-digit manager PIN. Every lock is journalled with
  register and time, and item 7's owner report should list them.
- **Residual DoS, stated:** anyone can make a given employee wait up to 30 minutes at a time. A second
  manager clears it at once; a lone locked manager waits or uses `--recover` (§6.3). Also in §0.

### 2.2 Per-till throttle
Additionally, a register with ≥ 20 failures in 10 minutes (any employees) adds a 2 s delay per further
attempt for 10 minutes. In-memory on the server; not journalled (it resets on restart, by design).

### 2.3 Where counters live (M1, online-only — C3)
In `employee_credential` on the server DB, updated in the same DB transaction as the verify
(`SELECT … FOR UPDATE` on the row, so two tills cannot each get "attempt 5" and skip a lock). Every till in the store
talks to that server, so the count is shared automatically. Lock and unlock are journalled (§5).

### 2.4 Offline (item 13 — **not built**, constraints recorded)
An offline till must verify locally, so it needs a verifier copy **and the pepper on the device** —
then a stolen tablet is a stolen pepper, and every PIN on it falls to brute force. Item 13 must decide:
(a) which employees' verifiers replicate to which till; (b) per-till counters while offline, merged on
reconnect by **sum** (the longest lock anywhere propagates; never by max of counts); (c) whether manager approval is
available offline at all. The formats here (self-describing KDF, pepper version, failure counts as
integers) are chosen so item 13 does not need a re-enrolment.

---

## §3 · Operator session on a shared tablet

- **Sign-in:** tap tile + PIN → server mints an `OperatorContext` (branded, minted only by the auth
  module, same WeakSet pattern as F-2's kind issuer) and an opaque 256-bit session token returned to the
  page and **held in page memory only** (no localStorage/cookie on the till page). Server-side session
  registry, in memory: `{token → companyId, cashRegisterId, employeeId, empId, role, lastActivityAt}`.
- **Bound to one register.** A token presented with another `cashRegisterId` is refused.
- **Ends on** 60 s idle (company setting 15–300 s), another employee signing in on that register,
  "lock" pressed, deactivation or role change of the employee, or server restart.
- **Mid-sale switch:** an open, un-finalised sale stays with its sale record; the next operator who
  finalises it is the `empId` that is signed. (Tabs across staff are item 6's; each line event there
  carries its own operator.)
- **Attribution:** the till-facing services (checkout's) take an `OperatorContext` and derive
  `employeeId`/`empId` from it — the till cannot send an employee id as a string. `src/core`'s
  `finaliseSale` keeps its plain `employeeId`/`empId` (replay and tests need it); the authenticated
  boundary is the service layer, not the core. Until U-A3 merges, step 2's attribution stays
  tests/fixtures-only (BRIEF).
- **The signed `empId` is bound to the authenticated employee (review S1).** Step 2's S-U2
  (`PLAN.md` §4) makes `employeeId` required and refuses `emp-id-mismatch` unless
  `empId === employee.emp_id` for that `employeeId` in the company, inside the transaction. So the
  service derives only `employeeId` from the `OperatorContext`; S-U2's check then pins the signed
  `empId` to it. For corrections and voids, U-A4 additionally requires
  `grant.requestedByEmployeeId === input.employeeId` (§4.3), so the signed `empId` is the operator the
  manager approved for, never a free string.
- Training mode (`trainingId`) uses the same sign-in; no separate identity.

---

## §4 · Manager authorisation — the `AuthorityGrant`

### 4.1 Gated actions (closed enum, `AuthorityAction`)
`correction.full_cancellation` · `correction.partial_refund` · `sale.void` (a sale finalised with
`voidTransaction: true`) · `sale.discount` (reserved: the enum value exists; the check lands when a
discount concept exists in item 4/6) · `staff.manage` — create an employee, **change a role**
(staff ↔ manager), **deactivate/reactivate**, start a PIN reset, clear a lock (review B2).
Items 6 and 7 add actions by extending the enum (e.g. drawer open without sale).

**Role escalation (B2).** Step 1's S-U1a grants `pos_app` `UPDATE (first_name, sur_name, role,
deactivated_at)` on `employee`, and S-U1b ships an in-process role/deactivate setter. **Until U-A5
lands, that setter is ungated** — stated, and acceptable only because no authority exists yet to
escalate to: role `manager` grants nothing until U-A4 introduces grants. **U-A5 changes S-U1b's
`setRole` / `deactivate` (and reactivate) to require a `staff.manage` grant** and to journal
`staff.account_changed` (§5); U-A4 must not merge without U-A5 merged or landing in the same
integration, or a staff member could promote themselves and then approve refunds. A manager may not
demote or deactivate the last active manager with a PIN (refused `last-manager`).

### 4.2 Minting
`authoriseAction(db, deps, { companyId, cashRegisterId, approverEmployeeId, pin, action,
forEventId, requestedBy: OperatorContext, bind })` → verifies the PIN through §2's counters, checks
the approver is active with role `manager`, and returns a branded `AuthorityGrant`:
`{ grantId (UUID v7), companyId, cashRegisterId, action, forEventId, bind
(e.g. { correctsTransactionId } or { subjectEmployeeId, newRole }), approverEmployeeId,
requestedByEmployeeId, selfApproved, issuedAt, expiresAt = issuedAt + 60 s }`. Frozen object,
registered in a module-private WeakSet; a hand-built lookalike is refused `authority-grant-not-issued`.
*(Stated limit, as in D-107 #8: this guards against a second well-meaning caller, not against hostile
code in the same process.)*

`forEventId` is the client-minted `eventId` of the correction/sale the grant authorises — so a grant
cannot be spent on a different refund, and the approval links to it without touching the frozen
correction payload (payload v1 stays closed).

### 4.2a How a grant reaches the write (review S2)
**The grant object never leaves the server process, and `grantId` is never a bearer credential**
(a UUID v7 is time-ordered and partly guessable). Two shapes, in order of preference:
1. **Combined request (default, used for corrections, voids and every `staff.manage` action):** the
   till sends the refund *and* the approving manager's tile + PIN in one request. The service calls
   `authoriseAction` and then `recordCorrection` in the same call; the grant lives only on the stack.
2. **Approval token (only where approval must precede a later write, e.g. a discount applied while
   the order is still being built):** the server returns an opaque token of **256 bits from
   `crypto.randomBytes`** (base64url). A server-side in-memory registry maps token → grant, single-use
   (deleted on first resolve), expires with the grant (60 s), bound to the register and the operator
   session that requested it. The token is held in page memory only.

### 4.3 Verifying — one new step in the frozen order
`recordCorrection` and `finaliseSale` gain `authority?: AuthorityGrant`. Checked in three places:
- **Fail closed at `recordTransaction`'s entry (review S4, `src/core/finalise.ts`, where the F-2
  issued-kind check already sits):** any kind other than `SALE` without an `authority` → refused
  `authority-required` before a connection is taken — so a future non-SALE kind cannot forget the gate.
  `finaliseSale` refuses `voidTransaction: true` without one in the same way. `recordCorrection`'s
  ingress repeats the check only for a clearer error.
- **Ingress (no DB):** grant genuine (WeakSet); `action` matches (correction kind, or
  `voidTransaction`); `companyId`, `cashRegisterId`, `forEventId === input.eventId`, `bind` and
  `requestedByEmployeeId === input.employeeId` match. Expiry is **not** checked here (see below).
- **New step A-1 in `recordOn`, after the I-4 idempotency pre-check and after `allocate`:** not
  expired (`deps.now()`), approver still active + manager (re-read under the transaction — revocation
  between approve and use wins), and **not already used**: the approval is appended as a journal event
  whose `event_id = grantId`; an existing row with that id → `authority-grant-already-used`. Rolled
  back with everything else if the correction is refused, so a refused refund leaves no approval behind
  and the series stays gap-free.
- **Idempotent retries (review S6).** Within the server's lifetime, a retry after a lost response
  carries the same (possibly expired) grant: ingress passes, I-4 finds the recorded correction and
  returns `replayed: true` before A-1 checks expiry, so nothing is burned or refused. **Limit, stated:**
  after a server restart no genuine grant can exist, and the core still requires one (fail-closed
  wins). The service layer therefore **looks the `eventId` up first** — U-A4 adds a read-only
  `findRecordedTransaction(db, companyId, eventId)` — and returns the recorded result for a retry
  without a grant; only an unrecorded `eventId` asks for a manager PIN again. A retry never needs a
  second approval for a refund that already happened.
- One implementation for both kinds (no copy in `correction.ts`); a `SALE` without a grant runs exactly
  as today (A-1 is a no-op). CONTRACT minor bump; the D-107 tripwire text is replaced by "requires an
  `AuthorityGrant`".

### 4.4 Self-approval
Allowed (a lone manager on shift is normal in the target café), PIN retyped for the action,
`selfApproved: true` in the approval payload so the owner's reports can list them. A per-company
setting can forbid it later.

---

## §5 · Audit events and SAF-T

**One migration** replaces `journal_event`'s event-type CHECK (ten → fourteen; "adding one is a
migration, on purpose"), adds them to `EVENT_TYPES` and the `13xxx` map, and teaches replay that they
materialise nothing.

| New `event_type` | `employee_id` (→ SAF-T `event/empID`) | `predefinedBasicID` | Payload v1 (no PIN material, ever) |
|---|---|---|---|
| `staff.signed_in` | the operator | **13003** Employee log in | `{ cashRegisterId }` |
| `staff.signed_out` | the operator | **13004** Employee log out | `{ reason: 'idle' \| 'switched' \| 'locked' \| 'deactivated' }` |
| `authority.approved` | the **approving manager** | **13999** Øvrige | `{ action, forEventId, requestedByEmployeeId, selfApproved, bind }` |
| `staff.account_changed` | the actor (manager; the subject itself for PIN set/lock) | **13999** Øvrige | `{ change: 'created' \| 'pin_set' \| 'pin_reset_started' \| 'locked' \| 'unlocked' \| 'role_changed' \| 'deactivated' \| 'reactivated', subjectEmployeeId, fromRole?, toRole?, lockMinutes?, bootstrap?, recover? }` |

- The requesting operator is already in the correction's **signed** `empId` and `journal_event.employee_id`;
  the approver is the approval event's `employee_id`. SAF-T `event` has one `empID`, so a separate
  event is the only way both people reach the export — no new column on `journal_transaction`, no change
  to the signed fields.
- `transID` on the approval event (export): derivable via `forEventId → journal_transaction.event_id`.
- These events satisfy F-7 (every one has an employee).
- **SAF-T mapping is a merge dependency of U-A2, not a follow-up (review S5).** `saft_event_type` is
  `NOT NULL` since `0008`, so no event of a new type can be written without its `saftEventType`. U-A2
  must ship, in the same unit, the four types' entries in `src/export/mapping-defaults.ts` (eventType
  pointer + `predefinedBasicID`) and the `basics` rows they point at. **The two types sharing 13999
  need two distinct `basics` rows** (`basicID` is unique across types; each row's
  `predefinedBasicID` is 13999). The pointer is never the code itself (the CLAUDE.md trap). Coordinated
  with lane `saft` via the driver, since it owns the writer.
- Failed-PIN attempts are **not** journalled one by one (noise, and a guessing log is not a
  statutory event); the lock they cause is.
- **Integrity, stated (nit):** journal events are **not signed or chained** — only transactions are.
  On Postgres these four types are protected like every journal table (`pos_app` has `SELECT, INSERT`
  only; owner/superuser can still bypass — O-4). **On a PGlite till** a superuser can delete an
  approval event **with no detection at all**: the chain covers the correction it authorised, not the
  approval. A missing approval for a recorded correction is detectable only by a cross-check (every
  correction must have an `authority.approved` with `forEventId` = its event) — U-A4 adds that check
  to the journal-verification tests; item 13 owns the till's answer.
- `employee_credential` changes are mutable state; the journal is the history.

---

## §6 · PIN lifecycle

### 6.1 Normal
- **Create employee** (step-1 API) → `must_set = true`, no verifier. Requires a `staff.manage` grant.
- **Reset** (manager, `staff.manage` grant): clears the verifier and lock, sets a 10-minute
  `setup_expires_at`; journalled `pin_reset_started`. The employee then taps their tile, types the new PIN
  twice → `pin_set`. **The manager never sees or types the employee's PIN.** An expired window needs a new
  reset.
- **Change own PIN:** current PIN + new PIN twice.
- **Clear a lock** (manager, `staff.manage`): resets counter and `locked_until`; journalled `unlocked`.
- **Change role** (manager, `staff.manage`, B2): staff ↔ manager; sessions of the subject end;
  promotion to manager forces a new 6-digit PIN (`must_set`); journalled `role_changed` with from/to.
- **Deactivate** (employee leaves, `staff.manage`): verifier deleted, sessions ended, employee row kept
  (it is referenced by signed transactions and the SAF-T export); journalled `deactivated`.
  Reactivation is the same gate. Retention of the row is S-5 (§9).

### 6.2 Who may
Role `manager` only, for every staff action, including on other managers. Step 1's schema must carry
`role ∈ {staff, manager}` and an active/deactivated status — **a requirement on the step-1 SPEC.**

### 6.3 Bootstrap and recovery — the root of trust is the server host
`npm run staff:bootstrap` (local CLI, TTY, no echo): refuses unless the company has **no active manager
with a PIN**; creates (or picks) a manager, reads the PIN twice, writes the verifier, journals
`account_changed { change: 'pin_set', bootstrap: true }`. `--recover <employee>` (all managers
waiting out a lock, forgotten PINs, or gone) does the same for an existing manager and is journalled likewise. Whoever has OS access to the
server already holds the DB and pepper, so this adds no trust that did not exist — and it is recorded.

---

## §7 · What stays out

- **No network exposure** decided here. PIN entry over HTTP rides on `checkout`'s S-1 transport answer;
  any LAN/tablet deployment needs TLS and is a later S-1/S-4 question.
- **The catalogue admin** stays 127.0.0.1-only; U-A6 puts it behind manager sign-in (D-168 expiry). Any
  change to its bind, deployment or tunnelling reopens S-1.
- No offline PIN verification (item 13), no passwords/SSO/biometrics, no customer identity.
- No real employee data (S-3); no production pepper (S-2).
- `recordCorrection` stays unreachable from every route until U-A4 merges **and** a route's own
  exposure is approved.

---

## §8 · Build units (after a "yes"), each ≈ one day, ≤ ~600 changed lines

Order is the dependency order; U-A1/U-A2 can start the day the answer arrives. Every unit: code review
with the security rubric (§1 tripwire), verifier smoke, local PGlite + PG17-unproven under R-4a.

| Unit | Concern | Done when |
|---|---|---|
| **U-A1** | `employee_credential` migration + grants + `PRIVILEGE_MATRIX`; `PepperPort`; `src/staff/pin.ts` (policy, HKDF, HMAC→scrypt, timingSafeEqual, dummy verify, params per row). **Spike inside:** measure scrypt on the target till-server class. | Set/verify round-trips; wrong PIN fails; DB copy without pepper cannot verify; a test greps every thrown error / log for the PIN and fails on a hit. |
| **U-A2** | Event-type migration (14 types) + contract + replay **+ SAF-T mapping for the four types in `mapping-defaults.ts` and their `basics` rows (two distinct 13999 rows) — a merge dependency, coordinated with `saft` (S5)**; `verifyPin` with §2's escalating locks under row lock; lock/unlock events. | 1/5/15/30-min locks on both drivers; a locked attempt runs no scrypt; concurrent attempts cannot skip a lock; every new event exports with a valid eventType pointer; events carry no PIN material. |
| **U-A3** | Operator session registry, `OperatorContext`, idle/switch/lock, sign-in/out events; the service-layer hook checkout consumes. | Idle timeout and register binding enforced; attribution comes only from a context. |
| **U-A4** | `AuthorityGrant` minting + fail-closed check at `recordTransaction` entry for every non-SALE kind (S4) + ingress checks + step A-1 in `recordOn`; `recordCorrection` requires a grant, `finaliseSale` requires one for `voidTransaction`; combined-request path and the 256-bit approval-token registry (S2); `findRecordedTransaction` for retries after restart (S6); correction-has-approval cross-check. CONTRACT bump. **Closes the D-107 tripwire — merges only with or after U-A5 (B2).** | No grant / forged / expired / reused / wrong event / wrong company / wrong operator / demoted approver → named refusal; a hand-issued non-SALE kind without a grant is refused before a connection; replay after expiry and after restart returns the recorded result; refused refund leaves no approval event. Full re-review (security). |
| **U-A5** | Lifecycle under `staff.manage`: create, PIN reset + self-set window, own change, clear lock, **role change and deactivate/reactivate — gating S-U1b's existing setters (B2)**, `last-manager` refusal; bootstrap + recover CLI. | Manager never handles another's PIN; role change/deactivation without a grant is refused and every one is journalled; CLI refuses when a manager exists. |
| **U-A6** | Catalogue admin behind manager sign-in (in-memory session, HttpOnly SameSite=Strict cookie, 15 min idle), still 127.0.0.1. Real-browser smoke (D-388). | Unauthenticated write → 401; D-168 conditions retired. |
| **U-A7** | Till PIN pad + employee tiles + manager-approval dialog in `apps/till`. **Waits on checkout's S-1 transport answer.** | Real-browser smoke of sign-in, switch, timeout, refund approval. |

Discount gating lands in whichever unit introduces a discount (item 4/6), using `sale.discount`.

---

## §9 · S-5 (legal) questions — for the Danish advisor, not answered here

1. **Employee monitoring.** Journalling every sign-in/out and approval is personal data about staff
   behaviour. Does databeskyttelsesloven / GDPR art. 88 and Danish employment practice require a notice
   to employees (or anything else) before a café enables it?
2. **Retention of former employees.** How long must a deactivated employee's name and entry date be
   kept (bogføringsloven 5-year retention vs GDPR minimisation), given signed transactions reference
   them? (Already S-5 per BRIEF; restated because deactivation keeps the row.)
3. **Is any of this mandatory?** Do the SAF-T Cash Register rules or BEK 1435/2023 require recording
   employee log-in/log-out (13003/13004) or approval of voids/refunds? We record them regardless; the
   answer affects only whether a company may switch them off.

---

## Decisions to log (for the lane lead, D-450…D-499; not written to DECISIONS.md by this design)

| # | What | Why | Alternative not taken | Reversal cost | Confidence |
|---|---|---|---|---|---|
| 1 | Select-employee-then-PIN; PINs not unique | No collision oracle, per-person limits, no typo cross-login | PIN identifies employee | Low (UI + lookup) | High |
| 2 | HMAC(HKDF(pepper, company)) → scrypt N=2^15 r=8 p=1, params per row | Pepper is the real control; 81 ms keeps till responsive; built-in, no native deps | Argon2id now (engines floor 24.0); OWASP N=2^17 (550 ms, no real gain for 6 digits); PBKDF2 | Low — lazy upgrade on next PIN | High on pepper, medium on params |
| 3 | Staff 4–6 digits, managers 6, trivial-pattern blocklist, no expiry | Speed vs money-out risk | Uniform 4; uniform 6 | Low | Medium |
| 4 | Escalating time locks every 5 failures (1/5/15/30 min, capped), manager can clear; no permanent lock; per-register throttle; counters server-side under row lock | A permanent lock let any staff member lock out every manager (review B1); ≈100 guesses/night residual stated | Permanent lock after 10 (DoS); fixed 60 s only (≈ unbounded guessing) | Low | Medium (numbers) |
| 5 | Sticky operator, 60 s idle default (15–300 s setting), register-bound, token in page memory | KR1.1 speed vs C6 attribution | PIN per sale; long sessions | Low (setting) | Medium |
| 6 | One-use, 60 s, event-bound `AuthorityGrant`, never a bearer (combined request by default; 256-bit CSPRNG token only when approval precedes the write); fail-closed at `recordTransaction` for non-SALE kinds; consumed by new step A-1 after I-4 and `allocate`, approval journalled with `event_id = grantId`; service looks up recorded `eventId` before asking again | Atomic with the refund; idempotent retries incl. after restart; durable single-use; no payload v2 | Grant in a separate tx; `grantId` as the token; approver column on `journal_transaction` | Medium (frozen order + contract) | High |
| 7 | Self-approval allowed, flagged | Lone-manager cafés | Forbid (blocks lone shifts) | Low (setting) | Medium |
| 8 | Four new event types (13003/13004/13999×2, two distinct `basics` rows), one migration, SAF-T mapping shipped in the same unit; failed attempts not journalled; role changes and deactivation journalled | SAF-T has one `empID` per event; `saft_event_type` NOT NULL; locks and role changes matter, guesses are noise | Columns on existing events; mapping as a follow-up (cannot write the events) | Medium (journal schema is append-only history) | High |
| 9 | Bootstrap/recover via local CLI only; host access is the root of trust | No unauthenticated network path to the first credential | Set first PIN in the localhost admin (it is unauthenticated, D-168) | Low | High |
| 10 | Auth boundary is the service layer (`OperatorContext`); `src/core` keeps plain `employeeId`, enforces only the grant | Replay/tests need plain ids; money-out is the S-1 surface | Core requires an operator context everywhere | Medium | Medium |
| 11 | Role change / deactivation gated by `staff.manage`; S-U1b's setter ungated only until U-A5, and U-A4 never merges before U-A5 | Otherwise a staff member promotes themselves, then approves refunds | Gate in S-U1b now (no grant exists yet) | Low | High |
