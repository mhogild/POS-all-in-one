# STATUS — lane `o4`

## Now
Phase: **build U-O4-1** (2026-10-01). PLAN was approved (D-181). The coder is working on `lane/o4-u1-triggers` in
`pos-worktrees/o4-u1`, off `main` `0a0da3f`. Next comes code review, then verifier smoke, then CI on both legs,
then READY TO MERGE.

## Done
- Research: `.planning/journal-immutability/RESEARCH.md` (`fd7b421`). Triggers were spiked on PGlite through a raw
  driver. Every UPDATE/DELETE/TRUNCATE/upsert/MERGE form was refused, but only with `ENABLE ALWAYS`; plain `ENABLE`
  was bypassed by `session_replication_role = replica`. The table owner can still disable the triggers.
- Plan: `.planning/journal-immutability/PLAN.md` (`a338880`), with decisions D-170…D-181. Unit 2 (role separation)
  is planned in PLAN §3 and is **not built**.
- D-182: unit branches are named `lane/o4-<unit>`.

## READY TO MERGE
(none yet)

## For the driver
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
- **Proposed after U-O4-1 merges and is green on PG17:** change CLAUDE.md's "O-4" bullet and ROADMAP from
  "application-layer only" to PLAN §2.6's wording. The new wording: DML is refused by DB triggers; an owner or
  superuser can still bypass them; today every connection is both. **O-4 stays open** until unit 2 is answered.

## BLOCKED — needs human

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
