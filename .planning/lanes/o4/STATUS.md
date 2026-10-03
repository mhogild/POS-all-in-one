# STATUS — lane `o4`

## Now
**U-O4-2 is READY TO MERGE** (2026-10-03).

The o4 BRIEF's exit is reached:
- unit 1 is merged;
- unit 2's question was answered (D-185), and unit 2 is built and gated.

**The lane stops here.** o4 resumes only to merge `main` into `lane/o4-u2-roles` / `lane/o4` when the driver says
`main` moved, or to take an integration bounce-back (R-5).

## Done
- **U-O4-2 built and gated** on `lane/o4-u2-roles`:
  - Commits: `d3ad0bc` (step 1: PG17 login spike, CI `36917058803`, `migrate: current_user=pos_owner session_user=pos_migrator`); `a2dde5b` (code, tests, docs, contract 1.8.0, CI `36920420257`); `49e573e` (review fix round 1, PLAN-U2 A-7).
  - Review: APPROVE WITH NITS. Re-review of the fix: APPROVE WITH NITS. No §1 finding: credentials are CI throwaways in `ci.yml` only.
  - Verifier: PASS. In a PGlite `SET ROLE` simulation, 0 of 48 forbidden statements executed as `pos_app` (all `42501`), 17 of 17 legitimate writes executed, and the journal was unchanged.
  - Real PG17 logins were proven in CI only: `AC-O4-7 (Postgres 17): pos_app refused 52/52, legitimate 17/17, startup check refused owner+superuser`.
  - Build deviations are recorded as PLAN-U2 §14 A-1…A-7, since the D-range is exhausted.
  - Deferred nits (non-blocking):
    - The `purpose:'admin'` guard regex misses a quoted key or a constant. It is a convenience check; the grants are the boundary.
    - The comment-strip edge case in that guard.
    - A duplicate `schema_create` assertion.
    - The J-14 cell names item 13/U15 indirectly, via CONTRACT §7.5. `field-contract.test.ts` forbids naming them in a J-row.
- **U-O4-1 MERGED** to `main` by the driver (`integrate/o4-1` → `5b6f44b`, D-211). `main` was merged into `lane/o4`.
- Research: `.planning/journal-immutability/RESEARCH.md` (`fd7b421`). Triggers were spiked on PGlite through a raw
  driver. Every UPDATE/DELETE/TRUNCATE/upsert/MERGE form was refused, but only with `ENABLE ALWAYS`; plain `ENABLE`
  was bypassed by `session_replication_role = replica`. The table owner can still disable the triggers.
- Plan: `.planning/journal-immutability/PLAN.md` (`a338880`), with decisions D-170…D-181. Unit 2 (role separation)
  is planned in PLAN §3 and is **not built**.
- D-182: unit branches are named `lane/o4-<unit>`.
- **U-O4-1 built** on `lane/o4-u1-triggers`: `7ed3094` (migration 0003 and tests) and `9e0c3d4` (docs and contract
  1.7.0).
  - Review: **APPROVE WITH NITS**. Its two conditions were met by logging D-183 and D-184; no code change was
    needed.
  - Verifier: **PASS**. A standalone raw-driver script made 85 mutation attempts and none executed: 83 were refused
    with `P0001` and the frozen message, and 2 with `0A000` (D-183). Contents were unchanged, the replica session was
    still refused, 9 of 9 controls executed, and the owner-disable bypass was confirmed.
  - CI `36909591243`, both legs green on `9e0c3d4`: PGlite 1038 passed / 32 skipped; Postgres 17 1045 passed / 25
    skipped, `0003` applied.
  - Review nits deferred (non-blocking): an executed `DROP TABLE` residue test in place of 25 `it.skip`s; the
    `finally` in `journal-tamper.ts` can leave `_stmt` disabled if the first re-enable throws (test-only); "whatever
    handle" → "whatever unprivileged handle" in CONTRACT once unit 2 lands.

## READY TO MERGE
- **U-O4-2 (role separation: app role cannot UPDATE/DELETE/TRUNCATE/DDL the journal on Postgres)**
  - unit branch `lane/o4-u2-roles`, head **`49e573e`**, off `main` `5b6f44b` (current `main`)
  - planning head: `lane/o4` at the commit carrying this STATUS (PLAN-U2 incl. §14, D-185…D-189), per D-212
  - CI run **`37144134955`**: green on both legs. PGlite 1111 passed / 38 skipped; PG17 as `pos_app` 1123 passed / 26 skipped.
  - review: APPROVE WITH NITS (plus the fix re-review, APPROVE WITH NITS)
  - verify: PASS
  - **Renumber at merge (R-2):** migration `0004_role_grants` and contract `1.8.0`. Both appear in the migration
    filename, `migrate.test.ts` and `migration-0002.test.ts` version lists, `ERD.md`, the CONTRACT header and
    changelog, and `types.ts`.
  - **CI change (R-2: shared file):** `.github/workflows/ci.yml` Leg 2 now runs provision → migrate as
    `pos_migrator` → tests as `pos_app`, with throwaway passwords (D-185).
  - **New root script:** `package.json` `"provision"`. No dependency change.

## For the driver
- **After U-O4-2 merges, tell catalogue and saft (fail-closed by design).** Every **new table** needs, in its own
  migration:
  - a `DO $grants$ … IF NOT EXISTS (… pos_owner) THEN RETURN …` block granting `pos_app` its privileges, in
    0004's shape;
  - a `PRIVILEGE_MATRIX` entry in `tests/db/role-separation.test.ts`.

  Without both, the PG leg goes red. Their migrations run as `pos_owner`, so the 0003 backfill rule is unchanged.
  If app code ever needs `SELECT … FOR UPDATE` on a journal table, that needs a grant decision (A-3).
- **CLAUDE.md O-4 bullet and ROADMAP after U-O4-2 merges** (PLAN-U2 §8 wording). O-4 is **closed for Postgres
  deployments**: the app role is refused journal DML and DDL; the owner/superuser credential holder can still
  bypass. It is **partially closed by a temporary control (D-186) on PGlite tills**: triggers plus signature
  detection. Never simply "closed". Item 13 and the Danish-advisor question (with U15) remain the follow-ups.
- **R-1 naming is impossible as written (D-182).** Git cannot create `lane/o4/u1-triggers` while `lane/o4` exists,
  because `refs/heads/lane/o4` is a file and so cannot also be a directory. o4 uses `lane/o4-u1-triggers`. Every
  lane will hit this. Proposal: amend R-1 to `lane/<lane>-<unit>`.
- **U-O4-1 touches files outside o4's owned paths** (R-2 allows this):
  - `db/migrations/0003_journal_immutability.sql`
  - `tests/signing/chain.test.ts`, `tests/receipt/store.test.ts`
  - `tests/db/migrate.test.ts`
  - `tests/compliance/field-contract.test.ts`, `tests/compliance/saft-sufficiency.test.ts`
  - `tests/support/journal-tamper.ts`
  - `src/contract/types.ts`
  - `docs/CONTRACT.md`, `docs/ERD.md`, `docs/COMPLIANCE-MAP.md`, `docs/ARCHITECTURE.md`

  At merge, renumber `0003` and contract `1.7.0`. Both appear in the migration filename, `migrate.test.ts` (list and
  count), `ERD.md`, the CONTRACT header and changelog, and `types.ts`.
- **Tell catalogue and saft once U-O4-1 merges:** a migration that UPDATEs or DELETEs a journal row (a backfill) is
  refused. It needs a reviewed `ALTER TABLE <t> DISABLE TRIGGER <t>_append_only_row/_stmt` …
  `ENABLE ALWAYS TRIGGER` pair, by name; the inventory test fails if the re-enable is forgotten. A new migration
  that uses `ALTER TABLE … ENABLE/DISABLE TRIGGER` must keep both `applyAlters` parsers happy (U-O4-1 extends them).
- **From D-186, for ROADMAP:** item 13 must revisit whether tills need a real Postgres with role separation. Add to
  the Danish-advisor question list, next to U15: does detection (signature chain + receipt digest) suffice under
  § 64 stk. 3 on a PGlite till?
- **Stale wording to update at the checkpoint after the merge.** `CLAUDE.md:143-145`, `ROADMAP.md:128` and
  `.planning/event-core-sale-contract/SUMMARY.md:69` still say "application-layer only … no triggers". The unit
  correctly does not touch them, because they are driver files.
- **Proposed after U-O4-1 merges and is green on PG17:** change CLAUDE.md's "O-4" bullet and ROADMAP from
  "application-layer only" to PLAN §2.6's wording. The new wording: DML is refused by DB triggers; an owner or
  superuser can still bypass them; today every connection is both. **O-4 stays open** until unit 2 is answered.

## BLOCKED — needs human
(none. Q-O4-1 was answered 2026-10-01: YES, D-185. The PGlite-till limit was accepted as a temporary control,
D-186.)

## Answered
### Q-O4-1 · role separation + credential split: **YES** (the human, 2026-10-01)
- Recorded as D-185 (build U-O4-2) and D-186 (PGlite-till limit = temporary control).
- Follow-ups for the driver to carry:
  - **Item 13** must revisit real Postgres on tills.
  - **Danish-advisor question, next to U15:** does detection suffice under § 64 stk. 3?

The original question, kept for the record:

### Q-O4-1 · May the team separate database roles and split the app's database credential? (ESCALATION S-1 permissions + S-2 credentials)

**What I want to do.** Stop the app's database connection from being able to edit or delete journal rows
(sales, payments, receipts). Today the app connects as the database owner, so it could do so. After this change it
would connect as a restricted user. That user can read and add journal rows, but cannot change or delete them,
cannot switch the protection off, and cannot drop tables. Schema changes (migrations) would use a separate
credential. Nothing changes for the person at the till.

**Why.** Bogføringsloven § 15 and the bookkeeping order § 64 stk. 3 require that recorded transactions cannot be
altered. Unit 1 makes the database refuse such edits, but the owner can switch that refusal off, and today every
connection is the owner. O-4 must close before Milestone 1 exits.

**What I am NOT doing.**
- No production credentials or deployment. None exists yet.
- No real passwords. CI would use throwaway CI-only passwords in the workflow file, exactly like today's `pos:pos`.
- No event triggers (D-179).

**What happens concretely if this is wrong.** A mistaken grant could make the app fail on a legitimate write, for
example a projection or the receipt counter. CI would show that before merge. The opposite mistake, a grant that is
too broad, would leave the journal editable by the app, which is today's state.

**The real alternative.** Stay with unit 1 only: the database refuses edits, but the owner can bypass that, and
tampering is *detected* by the signature chain rather than *prevented*. I did not pick it because O-4's statutory
reading wants prevention where the platform allows it.

**A limit you should accept either way.** On an offline till running the embedded database (PGlite), there is only
one all-powerful user, so role separation is impossible there. Triggers plus signature detection are the ceiling
on the till. Closing that gap would need a real Postgres behind the till; that is input for the offline-architecture
work.

**My recommendation.** Yes. Build PLAN §3 as written: the roles, the grants, the two connection settings
(`DATABASE_URL` for the app, `MIGRATION_DATABASE_URL` for migrations), CI provisioning with throwaway passwords, and
a startup check that refuses to run the app as owner or superuser. Also accept the PGlite-till limit as a stated
control.

**On yes.** o4 builds U-O4-2 on its own branch through the same review → verify → CI gates. It then goes to the
driver as READY TO MERGE.

**On no.** U-O4-2 stays unbuilt. O-4 remains partially closed (triggers only), and the M1-exit gate needs a human
call on whether detection-not-prevention is enough.

**What kept moving meanwhile.** U-O4-1 (the triggers) goes through build, review, verify, CI and merge independently
of this question.

Full plan: `.planning/journal-immutability/PLAN.md` §3.
