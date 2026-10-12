# Offline numbering and signing: PLAN (item 13 groundwork, lane `saft`, D-232)

Input: `RESEARCH.md`. The plan follows the build bias (`_COMMON.md`): decide a direction, then **prove
it with in-process spikes before any schema change, route or real till.** All IDs below are J-ids for
the lane lead to log (D-318…D-349).

## 1. Direction (J-63…J-70)

| J | Decision | Why | Alternative not taken | Conf. | Reversal |
|---|---|---|---|---|---|
| **J-63** | Keep **one per-CVR, plain-digit series**. Do not change the format, the CHECK or the canonical form. | It is the only scheme that rests on no reading beyond J-04/D-04 (A) for normal operation, and v1.0.9's V1 accepts it natively. | D2/D2′ dash prefix: needs a migration and rests on S5-20 against D-04's recorded reading. | medium | low (nothing built) |
| **J-64** | **First increment: single-register CVRs (D5).** The till owns the counter outright, and the server never allocates for that CVR. | It retires the whole problem for one-till cafés with no S-5 dependency beyond D-186 (S5-24). It is the smallest real offline capability. | Solving multi-register first: every option there rests on S5-17…S5-20. | medium | low |
| **J-65** | **Multi-register direction: D1**, leased blocks with return and fill-before-advance, and **corrections always allocate from the top** (never from a lease or a refill) and **only online**. | It keeps the per-CVR series contiguous at quiescence (V1). Correction-from-top keeps replay's `correction-precedes-its-original` invariant (`replay.ts:476`) true. Offline corrections are blocked anyway by S-1 (D-107). | D1′ without refill (permanent holes, so V1 rejects); D4 (excluded, J-04). | low–medium (rests on S5-17, S5-19) | medium: the lease tables come in a later unit |
| **J-66** | **Sign at finalisation on the till**, onto its own per-register chain. The canonical form is unchanged. A register has exactly **one writer** at a time. | X-02 and V6: the chain is per register and verified per register; J-10 (A/B) requires signing at finalisation. RSA PKCS#1 v1.5 is deterministic, so where a signature is computed does not change its bytes. | D3, deferred numbering and signing at sync: excluded by J-10 and F4. | high | low |
| **J-67** | **Export and period close move to `nr` bounds** (the low-water mark, LWM). A date-window request maps to the largest contiguous `nr` range inside it, and our `NR_NOT_CONTINUOUS` refusal stays the backstop. | This is D-313's own "real fix", and D1 cannot pass date windows otherwise. | Keeping date windows: under D1 they are routinely refused. | low (S5-19) | low: the export request shape only |
| **J-68** | **Server-side verification on sync.** `walkSegment` plus `verifyAgainstCertificate` run over every synced row before it is accepted, and a fork or bad signature refuses the whole batch. | It strengthens D-186's detection with no new legal reading. | Trusting the till's chain. | high | low |
| **J-69** | **A dead till's unused lease is never reissued.** It is recorded as abandoned and the export refuses past it until S5-18 is answered. | Reissuing risks a duplicate signed `nr` if the till reappears, which would be a lost sale. A refusal is honest. | Reissue after a timeout. | high | low |
| **J-70** | **Spikes simulate behind the frozen port.** A TEST-ONLY scripted `CounterNumberAllocator` feeds `finaliseSale` the simulator's numbers, and `NumberAllocator` is not widened. Widening the port to carry `registerId` is decided in the first build unit, not here. | It needs no migration or route, and tests the real finalise → sign → export path. | Widening the port now: an escalation to a frozen contract for a spike. | high | none |

**Stops before build (not before spikes):** (a) **S-1 in substance:** refill hides tail truncation (`RESEARCH.md` §6), so the human decides before any lease or refill unit; (b) **S-2:** a signing key on a till (item 9); (c) **S-5:** S5-17…S5-24 go to the advisor list. The spikes below touch none of these.

## 2. Spike units (in-process, tests-only, about a day each)

Location: `tests/offline/**` (new) plus TEST-ONLY fixtures. **No `src/` change, no migration, no route, no real certificate, nothing outward-facing.** At most one test process per lane. Gate B needs `PYTHON_V109`: without it the gate-B AC is **unproven**, not passed.

### S-1: lease simulator, and v1.0.9 accepting the `nr` set (needs no migration, schema change or route)

A pure, seeded simulator (`tests/offline/lease-sim.ts`) of N registers toggling online and offline. It models a lease server (grant, return, fill-before-advance, LWM, dead till) and produces the finalisations `{register, nr, occurredAt}` in each register's chain order.

- **AC-S1.1** The simulator is pure: no I/O, no clock, no DB; the same seed gives byte-identical output.
- **AC-S1.2** Over 200 seeds, with N ∈ {2, 3, 5} and lease size B ∈ {5, 50}, **no `nr` is issued twice**.
- **AC-S1.3** At quiescence (every register synced, every lease used or returned), the used set is exactly `{1..max}`.
- **AC-S1.4** At every sync instant, the used numbers ≤ LWM are contiguous, and the LWM never decreases.
- **AC-S1.5** Dead-till scenario: the hole set equals exactly that till's unused lease tail, and nothing else.
- **AC-S1.6** One scripted scenario (3 registers, 2 offline windows, one refill given to an online register after it has already used higher numbers, so `nr` order ≠ chain order inside that register) is finalised through the real `finaliseSale` with a TEST-ONLY scripted `CounterNumberAllocator`, on in-memory PGlite (existing migrations, dev key), and exported for the full period through `exportSaft` → `serializeSaft`. The resulting file passes **gate B** (`runV109`): Value/Structure/Signature checks OK, certificate findings only from the D-199 allow-list.
- **AC-S1.7** The same scenario with a **date window** cutting an offline period: `exportSaft` refuses `NR_NOT_CONTINUOUS`. This characterises J-67. An `nr`-bounded window at the LWM (built by filtering the assembled document in the test) passes gate B.
- **Falsifier.** Turn off fill-before-advance (a simulator flag). AC-S1.3 must go red, and the AC-S1.6 file, written past our own refusal the way `tests/export/nr-continuity.test.ts` does, must make gate B report `NOT_CONTINOUS_NUMBERING`. If either stays green, the spike proves nothing.

### S-2: the signature chain across an offline period

Two PGlite instances, "till" and "server", both on existing migrations. Register A finalises K sales on the till while "offline", and the stream goes to the server through `replay`. A then finalises online on the server, chaining onto the synced tip.
- **AC-S2.1** `walkSegment` on the server reports A's segment intact, and every signature verifies (`verifyAgainstCertificate`).
- **AC-S2.2** The full export passes gate B's Signature check for A.
- **Falsifier.** The server finalises one sale for A while the till is "offline" (two writers). The merge must be refused by the fork constraints or reported as `fork` by `walkSegment`, never silently accepted.

### S-3: replay over interleaved synced data (AC-2)

A stream that interleaves online sales (high `nr`) with leased offline sales (lower `nr`, later in `occurredAt` order), plus one correction allocated from the top (J-65).
- **AC-S3.1** Replay into an empty DB reproduces byte-identical projections and receipt digests to the source DB (the AC-2 harness), and the counter ends at `max(nr)+1`.
- **AC-S3.2** A correction given a refilled number below its original is refused `correction-precedes-its-original`. This characterises the break J-65 avoids.
- **Falsifier.** Shuffle the stream order. The output must be unchanged, because pass 2 sorts by `nr`.

### S-4 (optional, only if S5-20 is answered favourably): the D2′ dash/daily-reset simulator against gate B, with our own per-series hole check.

## 3. Verifier smoke for S-1

In a fresh worktree off the spike head:
1. `npx vitest run tests/offline` → all green.
2. With `PYTHON_V109` set to the lane's v1.0.9 venv, re-run, and confirm the gate-B legs **ran** (no "SKIPS LOUDLY" line).
3. Open the AC-S1.6 XML written to the temp dir and check by eye that it has three `cashregister` blocks, one register whose `nr` sequence is non-monotonic in document order, and a sorted `nr` set of `1..max`.
4. Flip the falsifier flag locally, and see AC-S1.3 and gate B go red with `NOT_CONTINOUS_NUMBERING`. Revert.
5. `git diff --stat origin/main` touches only `tests/offline/**` and TEST-ONLY fixtures.

The verdict is PASS only if steps 2–4 ran. Without the venv the verdict is "gate B unproven".

## 4. Definition of Ready (for S-1)

- [x] RESEARCH exists, with facts cited and v1.0.9 read from source; unknowns are tagged S-5 (S5-17…S5-24).
- [x] The ACs are falsifiable, and each spike names its falsifier.
- [x] No integration risk needs a prior spike: the spike **is** the risk retirement, and it is in-process.
- [x] Contract stub: none needed. The spike implements the frozen `CounterNumberAllocator` port in tests only (J-70).
- [x] No §1 trigger in the spike: no key beyond the dev key, no route, no schema, nothing sent.
- [ ] One plan-check reviewer pass on this RESEARCH+PLAN (`_COMMON.md` build bias).
- [ ] The lane lead logs J-63…J-70 in D-318…D-349.

## 5. Pointer-vs-code self-check

| Plan claim | Verified at |
|---|---|
| `finaliseSale` takes its allocator from `deps`, and `allocate` is called once | `finalise.ts:741-742, 1619` |
| A scripted allocator fits without widening the port | `counter-allocator.ts` `CounterNumberAllocator`; `asConsecutiveNumber` in `contract/types` |
| The export writes per register in chain order, so `nr` ≠ chain order is allowed | `assemble.ts:368` |
| v1.0.9 verifies signatures per register in document order | `validate_signature.py:53-101` |
| `NR_NOT_CONTINUOUS` exists and refuses holes | `assemble.ts:165-189`; D-313 |
| Gate B helper and its loud skip | `tests/export/support/v109-gate.ts` (`gateBMode`, `runV109`) |
| Writing a holed file past our refusal has a precedent | `tests/export/nr-continuity.test.ts:13` |
| Replay's correction-order refusal | `replay.ts:476-487` |
| Chain walk and certificate verify | `signing/chain.ts` `walkSegment`; `signing/dev-key-driver.ts:128` |

Not verified, and the spike will show: whether `read.ts`'s snapshot chain order holds when a register's `nr` is non-monotonic (AC-S1.6 exercises it), and whether `replay` accepts a stream finalised on another PGlite (S-2).

## Review amendments (2026-10-10, independent tech-lead check: READY-WITH-AMENDMENTS — binding; they override anything above)
- **RA-1 (RESEARCH V6, §6): how v1.0.9 checks signatures.** v1.0.9 groups transactions per register in file order (`main.py:638-652`). It **never verifies the first signature of each register in the file**: it takes it as the starting point (`validate_signature.py:54,63,99-101`). The retry with "0" only changes which error is reported (`:87-91`). So v1.0.9 detects a deletion from the middle of a chain. It does **not** detect a truncated tail, or a window that starts mid-chain.
- **RA-2 (V4, D2): the dash fallback.** The fallback passes whenever the suffix ranges join into one unbroken run. Example: registers 1–100 and 50–60 pass, and holes in the second are masked. A fixed-width prefix avoids collisions only if it has no leading zero: `001-12` and `011-2` both become 112 (`variables_value_test.py:430-432`). `nr_previous_check` (`:389-395`) is reset per register (`main.py:641`), but it is used only by the uncalled V5.
- **RA-3 (§6, stop (a)): mitigations for number reuse.** Listed for the human's decision:
  - J-68's ingest chain check catches only a middle deletion (RA-1).
  - **A till-signed return statement** binds the returned range to the till's chain-tip signature and sale count.
  - Returned numbers are reissued only from the **server's own lease record**.
  - Cross-check against Z-report totals.
  - **Alternative:** the till consumes its unused tail as **signed void transactions** in its own chain, so no reuse is needed. That raises new **S5-25**: is a block of signed voids an acceptable way to close a lease?
- **RA-4 (D1): the trilemma, narrowed.** A date window fails only when a lease is outstanding across a window boundary. If leases are returned or consumed at day close, whole-day windows pass. The residual case is a till offline across midnight. This is added as a D1 variant, and the word "routinely" is dropped.
- **RA-5: spike names.** The spikes are renamed **SP-1…SP-4** so they don't collide with the stop codes S-1, S-2 and S-5.
- **RA-6 (J-70): the port, confirmed.** The port is `NumberAllocator` (`src/numbering/port.ts:42-56`), injected as `FinaliseDeps.allocator` (`finalise.ts:742`) via `deps(overrides)` (`tests/core/finalise-fixture.ts:123`). Values are branded with `asConsecutiveNumber` (`types.ts:55`). No `src/` change is needed. `allocate` gets no event id, so the scripted allocator is a **queue**. **New AC-SP1.8:** after each scenario the queue is empty, no finalisation threw, and the row count equals the allocated count. AC-SP1.6 seeds a third register and the TEST-ONLY master data and mapping, as `tests/export/nr-continuity.test.ts` does, because production `exportSaft` returns only gaps.
- **RA-7: S-5 discipline.**
  - J-64 also rests on S-2 (a signing key on the till) and S5-23.
  - J-67 is limited to **export** bounds and is **conditional on S5-19**. Period close is not decided here, because Z-reports are per register per day.
- **RA-8: gate B and size.** Gate B needs `PYTHON_V109=<venv>/Scripts/python.exe`, the interpreter, not the folder. If SP-1 grows past ~600 lines, split it into **SP-1a** (AC-SP1.1–5, the pure simulator) and **SP-1b** (AC-SP1.6–8, the real `finaliseSale` → export path).

## 7. Addendum after B-saft-4 (2026-10-11, D-326): spikes and the first unit for (b) + (c)

The human chose **(b) + (c)**: no number reuse, a till voids its unused numbers in its own chain at sync, and single-register offline ships first. J-65's return/refill part is superseded (D-326); its corrections-from-top part stands. Under (c) there is no lease, so nothing needs voiding; (b) matters once multi-register leases come. The order below proves (b) cheaply now, then builds what (c) needs on the server.

### SP-5 (spike, tests only): closing a range with signed voids
Under (b), a register that holds unused numbers `k..m` finalises one void transaction per number, in order, on its own chain. Location `tests/offline/void-closure.test.ts`; same rules as §2 (no `src/` change, TEST-ONLY scripted allocator per J-70/RA-6).
- **AC-SP5.1** Two registers; register B holds 6–10 and uses 6–7. B then finalises voids 8, 9 and 10 through the real `finaliseSale` with `voidTransaction = true`. The spike records **the minimum content a void needs** (lines, amounts, tender) to pass finalise. If finalise refuses an empty void, the spike says so and records the smallest accepted shape. It does not change `src/`.
- **AC-SP5.2** The export of the whole span is gate-A valid and gate-B (v1.0.9) clean: no `NOT_CONTINOUS_NUMBERING` and no signature finding. Without `PYTHON_V109`, gate B is **unproven**.
- **AC-SP5.3** `walkSegment` over B's segment shows one unbroken chain 6→10 with `nr` increasing (D-319).
- **AC-SP5.4** The Z-report core for B's day counts 8–10 as voided, separately from sales, with zero takings; the bookkeeper summary shows the same.
- **AC-SP5.5 (falsifier)** Leave 10 unvoided: the export refuses `NR_NOT_CONTINUOUS`, and gate B reports the hole.
- **AC-SP5.6 (residual, D-326)** A till that rewinds and voids 6–7 where it sold is **not** detected. The test pins this as a characterisation, not as a pass.

### SP-6 (spike, tests only): single-register offline across a day boundary
One register owns its CVR's counter (J-64). The till is a second in-process PGlite. It finalises offline from 23:30 on day D until 00:30 on D+1 (Copenhagen), then syncs to the server with `replayEvents`.
- **AC-SP6.1** After sync, the server's export of D and of D+1 is gate-A/B clean, and `nr` is contiguous across the boundary.
- **AC-SP6.2** A Z-report core computed on the server for D **before** the sync differs from the one computed **after** it. The spike records the difference. This is the evidence that a till-owned CVR's day must not be closed on the server before the till has synced; the rule itself is decided in U-O2, not here.
- **AC-SP6.3** The server finalising for that register while the till is offline is refused at sync (D-322's segment constraint). This repeats SP-2 on a single register.

### U-O1 (build unit, `src/`): sync ingest verification (J-68)
`verifySyncBatch(db, batch)`: an in-process function, with no route, no caller and no contract change beyond its export. It runs on a batch **before** `replayEvents` and refuses the whole batch if any of these hold:
- the chain fails `walkSegment` (fork, orphan) or a signature fails `verifyAgainstCertificate`;
- `nr` is not strictly increasing along a register's chain (D-319);
- a correction's `nr` is below the CVR's high-water mark at ingest (J-65, D-323/D-324: refuse at ingest what a rebuild refuses).

The refusal has a code per rule and no personal data in the message. ACs and the design come from tech-lead at the unit's start. The unit needs the SP-5 and SP-6 findings first. It is S-1-relevant (it hardens a fraud control), so the reviewer is told to treat it as a §1 surface. Exposing it through any route stays out of scope.

### Later, not planned here
- **U-O2:** till-owned CVR mode (a flag; the server refuses to allocate for that CVR; the day-close rule from AC-SP6.2). Needs a migration and a contract bump.
- **Multi-register leases with void closure:** the D-325 ledger, plus J-69.
- **S-2:** the signing key on a real till (item 9).

### Review amendments to §7 (2026-10-11, independent tech-lead check: READY-WITH-AMENDMENTS — binding; D-327)
- **RA-9 (AC-SP5.1).** `finaliseSale` refuses an empty line list (`no-lines`, `finalise.ts:1181`) and has no void kind (SALE / FULL_CANCELLATION / PARTIAL_REFUND, `:161`). A closing void in the spike is a voided SALE with one placeholder line, amount 0 tried first, labelled **TEST-ONLY placeholder**. The real void-closure shape needs its own transaction kind in a later unit, and its content is part of S5-25.
- **RA-10 (AC-SP5.2/5.5).** The export drops voided transactions unless `scope.includeVoided` (`assemble.ts:374`); the default is true but tagged **S5-5** (`mapping-defaults.ts:23,63`). The spike sets it explicitly. **(b) depends on S5-5 as well as S5-25**: if S5-5 is answered "exclude voided", void closure leaves holes.
- **RA-11 (S5-25).** Gates A/B passing shows a valid file, not that the advisor accepts a void block. S5-25 stays open; a rejection returns to the human (D-326).
- **RA-12 (AC-SP5.4).** The Z-report keeps voids out of totals and counts them in a separate `voided` group with its own net (`z-report.ts:226-234`). Assert unchanged totals and `voided.count = 3`; record `voided.net` as observed.
- **RA-13 (U-O1, replaces the high-water-mark rule).** Ingest must refuse exactly what a rebuild refuses: a correction whose `nr` is **at or below its original's** (`replay.ts:476-487`). A rule against the server's high-water mark would refuse honest late batches (D-323).
- **RA-14 (U-O1, orphans).** Replay accepts a later transaction before the one it chains onto (D-323). U-O1 decides and logs one of two rules: sync in order per register, chaining onto the server's current tip, or orphans tolerated until they resolve. "Refuse on any orphan" is not acceptable as written.
- **RA-15 (U-O1, certificate trust — a stop).** `verifyAgainstCertificate` checks against the certificate on the row itself (`dev-key-driver.ts:122-133`), so a till could sign a forged chain with its own self-made certificate. U-O1 must bind each register to a trusted certificate. **Where that trust comes from is S-2/S-1**: it is escalated to the human when U-O1 starts, not decided by the unit.

### §7 update after SP-5/SP-6 (D-328…D-330)
U-O1 is split. **U-O1a** covers the structural ingest rules (1)–(4) of D-330: in-order chaining onto the server tip, `nr` strictly increasing per chain, correction `nr` > original `nr`, and no `nr` already held on the server. It does no signature verification. **U-O1b** covers signature trust and waits on B-saft-5. **U-O2**, till-owned CVR mode, is now required before (c) ships (D-329): the server refuses to allocate for that register, and a till-owned day is not closed on the server before the till has synced past it.

### U-O1a acceptance criteria (D-330)
`src/sync/verify-batch.ts` (new) exports `verifySyncBatch(db, batch)`. It is read-only against the server DB, and it runs **before** `replayEvents`. On a valid batch it returns `ok`. Otherwise it throws or returns one typed refusal with a code and a non-PII subject (register id and `nr` only).
- **AC-O1a.1** An honest in-order batch, such as SP-6's offline 4–9 chaining onto the server tip at 3, is accepted. `replayEvents` then applies it unchanged.
- **AC-O1a.2 `SYNC_NOT_ON_TIP`** The batch's first transaction for a register does not chain onto the server's current tip or seed. This covers an orphan, a split upload sent out of order, and a rewind onto an older signature.
- **AC-O1a.3 `SYNC_CHAIN_BROKEN`** Within the batch, a transaction does not chain onto the one before it.
- **AC-O1a.4 `SYNC_NR_NOT_INCREASING`** `nr` does not strictly increase along a register's chain (D-319).
- **AC-O1a.5 `SYNC_CORRECTION_BELOW_ORIGINAL`** A correction's `nr` is at or below its original's. This is the rule replay applies (RA-13): a correction above its original but below the server high-water mark is **accepted**.
- **AC-O1a.6 `SYNC_NR_TAKEN`** An `nr` in the batch is already held on the server. This is SP-6's two-writer case with the real counter, refused before insert.
- **AC-O1a.7** Refusal is whole-batch, and the server DB is byte-for-byte unchanged (row counts and counter).
- **AC-O1a.8** No signature is verified. The doc comment says so and names U-O1b and B-saft-5.
- **AC-O1a.9** Agreement with rebuild: for every refused fixture that `replayCompany` would also refuse, the two refuse. Every accepted fixture rebuilds to the same projections (J-68).
No route, no caller, no migration. Tests at `tests/sync/verify-batch.test.ts`, with PGlite, plus the Postgres leg where the suite runs it.

## 8. U-O2 plan (D-334)

Till-owned CVR mode for (c), single-register first (D-326, D-329, D-330). Builds on U-O1a (`lane/saft-uo1a` `840349c`; it amends `src/sync/verify-batch.ts`), so it starts after U-O1a merges or branches from its head. In-process only: **no route, no caller, no CLI, no UI.**

### 8.1 Design calls (the lead logs these as D-334)
1. **Ownership is per CVR, not per register.** The counter is per company (AC-5, `counter-allocator.ts`), so a server sale on *any* register of the CVR collides with the till's offline numbers. The row names the one owning register; the server refuses to allocate for the whole CVR. Not a `cash_register` column: 0004 gives `pos_app` table-level UPDATE on `cash_register`, so a column there would be writable by every app path.
2. **Table `cvr_till_ownership`**, migration `0010_cvr_till_ownership.sql` (**provisional; renumbered to the next free number at merge**; lane `staff` may take 0010). Columns: `company_id`, `cash_register_id`, `owned_from timestamptz NOT NULL`, `released_at timestamptz NULL CHECK (released_at > owned_from)`. PK `(company_id, owned_from)`; composite FK `(cash_register_id, company_id)` → `cash_register (id, company_id)` (the migration adds that UNIQUE); partial unique index `(company_id) WHERE released_at IS NULL` (at most one active owner). An `ENABLE ALWAYS` trigger refuses DELETE and any UPDATE except `released_at` NULL → value, once. History is kept, never deleted.
3. **Grants:** `pos_app` gets **SELECT only** (a 0009-shaped conditional block: notice when `pos_owner` is absent, exception when `pos_owner` exists without `pos_app`). `PRIVILEGE_MATRIX` gains `cvr_till_ownership: { table: ['SELECT'] }`. On Postgres the app role therefore cannot set or clear ownership at all; only the owner login can. On the PGlite till there is a single superuser and only the trigger protects the table (the D-186 caveat, as for O-4).
4. **Setting or clearing ownership is an authority act, so it is an S-1 tripwire (flagged).** `src/numbering/till-ownership.ts` exports `claimTillOwnership(db, {companyId, cashRegisterId})`, `releaseTillOwnership(db, {companyId, cashRegisterId, finalNr})` and the reader `activeTillOwner(tx, companyId)`. **No caller.** Both writers take a root driver, open their own transaction and take the counter row lock (`ENSURE` + `FOR UPDATE`, the allocator's SQL), so they serialise with allocation. They throw `TillOwnershipError` with one of three codes: `OWNERSHIP_ALREADY_HELD` (claim while an owner is active), `OWNERSHIP_NOT_HELD` (release by a non-owner) and `OWNERSHIP_TILL_NOT_SYNCED` (release unless the register's highest server `nr` = `finalNr` and `next_value` = `finalNr + 1`). On Postgres they need the owner handle (pos_app lacks INSERT/UPDATE), so today only credential custody can run them. **Exposing either one through any route, IPC, CLI or UI before item 5's authority model lands is an ESCALATION S-1 stop (D-107-style, logged in D-334).** Release cannot prove the till has *stopped* selling; that residual is part of the same S-1 question.
5. **Allocation refusal.** The authoritative check is in `createCounterAllocator().allocate`, **after** it holds the counter lock. An active `cvr_till_ownership` row for `companyId` throws `AllocationRefusedError { code: 'cvr-till-owned' }` (new, in `src/numbering`). The port is **not widened**: `allocate(tx, companyId)` already has what it needs, which resolves J-70. `finaliseSale` rethrows it as `FinaliseError('cvr-till-owned', 'companyId', …)`. The transaction rolls back, so no number is consumed. This covers `recordCorrection` too (one finalisation path): **while a CVR is till-owned, no correction can be made on the server**, and offline corrections stay blocked by D-107. This is accepted for (c) and stated in the contract.
6. **Server state only.** The row lives on the server. A till's own store never holds one for itself; if it did, the till's own allocator would refuse, which fails closed.
7. **"Synced past day D" is derived from the journal, with no new state.** Day D of the owning register is covered when either of these holds:
   - the server holds a transaction of that register with `trans_date > D`;
   - the ownership period was released on a later Copenhagen date than D (release requires a full sync, call 4).

   `trans_date` is the signed Copenhagen business date (`0001`:433), so no timezone maths is needed. To make coverage final, `verifySyncBatch` gains **`SYNC_DATE_BEFORE_TIP`**: `trans_date` must not decrease along a register's chain (the server tip, then the batch). An honest till whose clock steps back over midnight is refused. That is a fail-closed residual, and it is logged.
8. **The Z rule binds the Z core.** `computeZReportCore` reads the ownership periods that overlap D, inside its REPEATABLE READ snapshot. If the queried register was the till owner on D and D is not covered, it throws `ZReportError('day-not-synced')`, a new member of `ZReportErrorCode`. `computeZReportRange` and the day summary inherit the rule. Consequence: an owned register's Z for D is unavailable until its first synced sale of a later day, so a closed Sunday delays Saturday's Z. The real fix, a day-close produced by the till, belongs to item 7's statutory Z.
9. **Sync only for the owner.** `verifySyncBatch` gains **`SYNC_NOT_TILL_OWNER`**, checked first: every transaction's register must be its CVR's active till owner. Today that means sync is refused for any CVR not in (c). The lease ledger (D-325) replaces this rule for multi-register.
10. **Rebuild.** Ownership is server state outside the journal (D-325, the "ledger" option). Coverage (call 7) and the ingest rules are derived from the journal, so they rebuild. Before replaying, `replayCompany(source, target)` compares the active `cvr_till_ownership` row of `companyId` in both stores, and throws `ReplayError` with code `till-ownership-mismatch` when they differ. It never copies the row, because copying would be a write path (call 4). After a rebuild the counter is `max(nr) + 1`, which is correct under (c) because no lease exists.
11. **Contract delta, numbered at merge (1.17.0+):**
    - the table and its grants;
    - `src/numbering/till-ownership.ts`: the functions, `TillOwnershipError` and its 3 codes, marked NO CALLER / S-1;
    - `AllocationRefusedError`;
    - `FinaliseError` code `cvr-till-owned`;
    - `ZReportErrorCode` `day-not-synced`;
    - `SyncRefusalCode` `SYNC_NOT_TILL_OWNER` and `SYNC_DATE_BEFORE_TIP`, plus the new check order;
    - `ReplayError` code `till-ownership-mismatch`.

### 8.2 Acceptance criteria
Tests: `tests/numbering/till-ownership.test.ts`, plus extensions to `tests/sync/verify-batch.test.ts`, `tests/reports/z-report.test.ts` and `tests/db/role-separation.test.ts`. They run on PGlite, plus the PG leg where the suite runs it.
- **AC-O2.1** With an active owner, `finaliseSale` on **any** register of that CVR throws `cvr-till-owned`, and the counter and row counts are unchanged. *Falsifier:* drop the allocator check. SP-6's verifier probe (a server sale takes nr 11) must reappear and the test go red.
- **AC-O2.2** A claim racing a finalisation: either the sale commits first and the claim then holds, or the claim commits first and the sale is refused. A sale is never numbered after the claim committed. *Falsifier:* remove the lock from claim; a two-connection test interleaves them. This runs on the PG leg only (PGlite has one connection), so the AC is **PG17-unproven** while CI is blocked.
- **AC-O2.3** Claim twice → `OWNERSHIP_ALREADY_HELD`. Release by another register → `OWNERSHIP_NOT_HELD`. Release with `finalNr` ≠ the server's highest `nr` → `OWNERSHIP_TILL_NOT_SYNCED`. After a valid release, `finaliseSale` allocates `finalNr + 1`. *Falsifier:* one fixture reaches each code; skipping the sync precondition lets a fixture release early.
- **AC-O2.4** Immutability on PGlite: the trigger refuses an UPDATE of any column but `released_at`, a second `released_at` update, and a DELETE. *Falsifier:* disable the trigger in the test; all three succeed.
- **AC-O2.5** Grants (PG leg): `pos_app` can SELECT `cvr_till_ownership` but cannot INSERT, UPDATE or DELETE it, and the matrix test lists the table. *Falsifier:* omit the matrix entry; `role-separation` goes red (the fail-closed rule).
- **AC-O2.6** The Z rule, on SP-6's fixture (an owned register, offline from 23:30 on D to 00:30 on D+1). Before the sync, `computeZReportCore(D)` throws `day-not-synced`. After it, Z(D) equals the till's Z (D-329). A register of a CVR that is not till-owned is unaffected. *Falsifier:* remove the rule; the pre-sync call returns SP-6's 3 sales / 375,00.
- **AC-O2.7** Coverage is final: once a D+1 transaction is on the server, a batch carrying a D transaction is refused `SYNC_DATE_BEFORE_TIP`, and Z(D) is unchanged. *Falsifier:* drop the ingest rule; `replayEvents` accepts the D row and Z(D) changes.
- **AC-O2.8** `verifySyncBatch` refuses `SYNC_NOT_TILL_OWNER` for a batch on a CVR that is not till-owned, or from a register that is not the owner. SP-6's honest batch from the owner is accepted, and AC-O1a.1 stays green. *Falsifier:* each U-O1a fixture fails on this code unless it is re-seeded with an owner.
- **AC-O2.9** Rebuild: `replayCompany` into an empty store with the same ownership row reproduces the projections (AC-2), and the target still refuses `cvr-till-owned`. Into a store without the row, it throws `till-ownership-mismatch` and writes nothing. *Falsifier:* remove the comparison; the rebuilt server allocates (the D-325 hazard).
- **AC-O2.10** No caller: `grep` finds no import of `till-ownership` outside `src/numbering` and tests, and no route, IPC or CLI file changes. The reviewer treats the diff as a §1 surface.

### 8.3 Stops this unit touches
- **S-1 (fires, flagged):**
  - any write path for ownership beyond the no-caller functions;
  - release's "the till has stopped" residual;
  - no corrections while a CVR is owned (the D-107 interplay).

  The unit is built as a migration plus no-caller functions, and the tripwire goes into CLAUDE.md and the contract.
- **S-2:** the till's signing key (item 9) and U-O1b's certificate trust (B-saft-5) still gate shipping (c). This unit does not touch them.
- **S-3, S-4, S-6:** none. No real data is used, and nothing is sent.
- **S-5:** a new advisor question, **S5-27**: is it acceptable that a Z waits for the next day's sync, and that a batch whose clock went backwards is refused? S5-23/S5-24 (the single-register basis, D-186) are unchanged. No reading of Danish law is made here.

### Review amendments to §8 (2026-10-12, independent review: READY-WITH-AMENDMENTS — binding; D-334)
- **RA-16:** a `BEFORE TRUNCATE` statement trigger on `cvr_till_ownership`. AC-O2.4 gains TRUNCATE and a falsifier for it.
- **RA-17 (§8.1.5):** the ownership read is its own statement, issued **after** the counter's `FOR UPDATE` returns. It is never joined into the lock statement, whose snapshot predates the lock wait.
- **RA-18:** `SYNC_DATE_BEFORE_TIP` compares against the register's **highest server `trans_date` across all segments**, not the segment tip, so a key rotation cannot reset it.
- **RA-19 (the clock-back wedge, lead's call):** non-decreasing `trans_date` is enforced **at the source**. On a till-owned CVR, `finaliseSale` refuses `trans-date-before-register-tip` when the new `trans_date` is earlier than the register's latest. The till then stops at the sale, visibly, instead of signing links that can never sync.
  - The sync rule stays as a backstop.
  - A till clock set **forward** closes D early. That is logged as a residual, with a characterisation test.
- **RA-20:** the ownership overlap with D is computed in **Copenhagen dates**. The single-day `computeZReportCore` throws `day-not-synced`. `computeZReportRange` does **not** throw for the whole range: it marks each uncovered day `not-synced` and reports the covered days, so a range that includes today stays usable.
- **RA-21 (§8.1.10):** the rebuild precondition compares the **whole ownership history**, not only the active row.
- **RA-22:** `SYNC_NOT_TILL_OWNER` is checked **after** `SYNC_ALREADY_APPLIED`, so a retry after release is still acknowledged. The verify→replay gap across a release is an exposure condition (S-1). Today only `UNIQUE (company_id, nr)` closes it.
- **RA-23:** references fixed:
  - `trans_date` is at `0001_event_core.sql:223`;
  - the Z tests are in `tests/reports/z-report-core.test.ts`;
  - release compares against the CVR's highest `nr`.
- **Stops before exposure (not before build):**
  - **S-1:** who may claim or release; release cannot prove the till stopped selling; no corrections while a CVR is owned; the verify→replay gap.
  - **S-2:** claim/release on Postgres needs the owner login.
  - **S-5:** S5-27.
