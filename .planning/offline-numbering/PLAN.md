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
