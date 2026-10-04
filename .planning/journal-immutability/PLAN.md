# PLAN — DB-level journal immutability (SPEC O-4, lane `o4`)

**Phase:** plan · **Date:** 2026-10-01 · **Owner:** tech-lead · **Inputs:** `.planning/event-core-sale-contract/SPEC.md`
§2 J-14 + §5 O-4, D-108, `.planning/lanes/o4/BRIEF.md`, `.planning/journal-immutability/RESEARCH.md` (reviewed by the
lane lead). **Units:** U-O4-1 (build next) · U-O4-2 (plan only → ESCALATION S-1/S-2 stop).
Judgement calls are in §6 for the lane lead to log as D-170+.

## 0. Acceptance criteria (the spec-refs)

O-4 has no dedicated SPEC.md. Its intent is SPEC §5 O-4 plus the BRIEF. These criteria make it testable, and
every one of them can be falsified by a test that runs on **both** CI legs.

| AC | Statement | Unit |
|---|---|---|
| **AC-O4-1** | Through a **raw, unguarded** driver handle, every UPDATE/DELETE/TRUNCATE form in §2.3 against each of the five `JOURNAL_TABLES` is refused. The error has SQLSTATE `P0001` and a message that names the table and the operation. Afterwards the row count and the row content of every journal table are unchanged. **Amended (D-183):** a plain `TRUNCATE` (form 5, no CASCADE) of `journal_event` / `journal_transaction` is refused earlier by Postgres's own FK check with `0A000`; still refused, still unchanged. | 1 |
| **AC-O4-2** | The refusal holds under `SET session_replication_role = replica`, because every trigger is `ENABLE ALWAYS`. | 1 |
| **AC-O4-3** | Legitimate writes still work: INSERT, `ON CONFLICT DO NOTHING`, `SELECT … FOR UPDATE` on journal tables, plus UPDATE/DELETE on the projections, `consecutive_number_counter` and `chain_segment`. The full existing suite stays green on both legs. | 1 |
| **AC-O4-4** | The trigger inventory is derived from `JOURNAL_TABLES`: exactly two triggers per journal table (`<t>_append_only_row`, `<t>_append_only_stmt`), all with `tgenabled = 'A'`, and none on any other table. Adding a sixth journal table without triggers turns this test red. | 1 |
| **AC-O4-5** | **Limit pinned as a test:** the table owner can `DISABLE TRIGGER` and then UPDATE. The test asserts that the bypass works. This states the residue; it does not hide it. | 1 |
| **AC-O4-6** | Every document that describes the guarantee uses the D-108 wording in §2.6, and no file says "DB-protected" without that qualifier. Contract → 1.7.0. | 1 |
| **AC-O4-7** | The application connects as a role that is neither the owner nor a superuser and has no UPDATE/DELETE/TRUNCATE/TRIGGER on journal tables. DDL tampering is then refused for that role. | 2 (human-gated) |

## 1. Sequence

`U-O4-1` is **one unit** with no parallel split: one migration, one new test, and mechanical knock-on edits.
Splitting it would cost more in coordination than the unit is worth. No unit 0 is needed, because no parallel units
share a contract. The integration-risk spike is **done**: RESEARCH §6 ran the exact SQL on PGlite 0.5.8 against the
repo's migrations. PG17 parity is proven by U-O4-1's own CI run (§2.5), and the unit is not READY until that run is
green. `U-O4-2` is planned in §3 and **not built**. It waits on the human question in §3.7.

## 2. U-O4-1 — triggers (build next)

**spec-ref:** AC-O4-1…6. **Branch:** `lane/o4/u1-triggers` off the latest `origin/main`. Use its own worktree
`pos-worktrees/o4-u1`. **Schema-touching:** yes. This is the lane's one open schema branch (R-2).

### 2.1 Frozen contract: the migration

Create the new file `db/migrations/0003_journal_immutability.sql`. The number is provisional; the driver renumbers it
at merge (R-2), and every place that names `0003` moves with it.

```sql
-- 0003_journal_immutability — SPEC O-4 unit 1 (U-O4-1).
-- SUPERSEDES 0001_event_core.sql:13-15 ("no triggers, no rules and no functions"), which cannot be
-- edited (checksum). From here on, DML on the five journal tables is refused BY DATABASE TRIGGERS.
-- What this does NOT stop: the table owner or a superuser can ALTER TABLE … DISABLE TRIGGER, DROP
-- TRIGGER, CREATE OR REPLACE this function, or DROP the tables. Today every connection (PGlite at the
-- till, CI's `pos` user) is both. Closing that is O-4 unit 2 (roles), not this file.
-- A future migration that must BACKFILL a journal column needs an explicit, reviewed
-- DISABLE TRIGGER … / ENABLE ALWAYS TRIGGER … pair around the UPDATE (CONTRACT §7.5).
-- Idempotent: CREATE OR REPLACE throughout; ENABLE ALWAYS is idempotent.

CREATE OR REPLACE FUNCTION journal_refuse_mutation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog
AS $fn$
BEGIN
    RAISE EXCEPTION 'journal table % is append-only: % refused (O-4)', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'P0001';
END;
$fn$;

-- repeated verbatim for t in: journal_event, journal_transaction, transaction_line,
-- transaction_payment, rendered_receipt  (= JOURNAL_TABLES, same order)
CREATE OR REPLACE TRIGGER t_append_only_row
    BEFORE UPDATE OR DELETE ON t FOR EACH ROW EXECUTE FUNCTION journal_refuse_mutation();
CREATE OR REPLACE TRIGGER t_append_only_stmt
    BEFORE UPDATE OR DELETE OR TRUNCATE ON t FOR EACH STATEMENT EXECUTE FUNCTION journal_refuse_mutation();
ALTER TABLE t ENABLE ALWAYS TRIGGER t_append_only_row;
ALTER TABLE t ENABLE ALWAYS TRIGGER t_append_only_stmt;
```

Rules for the coder:
- Write out all **5 tables × 4 statements**: no `DO` block and no dynamic SQL. The parsers in §2.2 read the file
  as text.
- Keep the function body exactly this trivial. The `$fn$` body must contain no line that begins with `ALTER TABLE`,
  and its `'…'` literals must stay balanced, because the parsers do not model `$$`.
- The `ALTER … ENABLE ALWAYS` lines must come **after** the `CREATE OR REPLACE TRIGGER` lines, since a replace
  resets `tgenabled`. The runner wraps the file in one transaction, so there is no unprotected window.
- **Error contract (frozen):** SQLSTATE `P0001`. The message matches
  `/^journal table (journal_event|journal_transaction|transaction_line|transaction_payment|rendered_receipt) is append-only: (UPDATE|DELETE|TRUNCATE) refused \(O-4\)$/`.
  The statement trigger fires first (BEFORE STATEMENT precedes BEFORE ROW in Postgres), so it is the one that
  usually raises; the row trigger refuses on its own when the statement trigger is absent (tested). Both use the
  same message shape. *(Corrected per D-184; the first draft had the order backwards.)*

### 2.2 Files that change, and how

**New**
1. `db/migrations/0003_journal_immutability.sql`, as specified in §2.1.
2. `tests/journal/db-immutability.test.ts`. This test runs on both legs through `migratedDb()` from
   `tests/journal/helpers.ts`, and it **never** wraps the handle in `appendOnly()`. It contains:
   - **Seed:** one full graph (event, transaction, line, payment, receipt) built from the existing helpers. Model it
     on the spike's `seeded()`, which is in the session scratchpad and not in the repo, so rebuild it from
     `helpers.ts`.
   - **Refusal matrix** over `JOURNAL_TABLES` × the forms in §2.3. Each case asserts three things: (a) the call
     rejects with `code === 'P0001'` and the frozen message for *that* table and op; (b) `count(*)` is unchanged on
     all five tables; (c) a digest of `SELECT * FROM <t> ORDER BY id` (or the PK) is identical before and after, on
     all five tables.
   - **`ATTEMPTS` reuse.** Run every spelling from `tests/journal/append-only.test.ts`'s `ATTEMPTS` that is
     executable SQL against the seeded DB, and expect the DB refusal. If a spelling is not executable (a
     fragment-only case), skip it with a named reason; do not drop it silently.
   - **Controls (AC-O4-3):** a new INSERT succeeds; a duplicate with `ON CONFLICT DO NOTHING` returns 0 rows without
     error; `SELECT … FOR UPDATE` succeeds; `DELETE FROM proj_tender_totals`, `UPDATE consecutive_number_counter …`
     and `UPDATE chain_segment SET closed_at …` succeed.
   - **Inventory (AC-O4-4):** query `pg_trigger` joined to `pg_class` with `NOT tgisinternal` in schema `public`.
     The set of `(relname, tgname, tgenabled)` must equal exactly the set derived from `JOURNAL_TABLES`
     (`<t>_append_only_row`/`_stmt`, `'A'`). Also assert that `journal_refuse_mutation` exists in `pg_proc`.
   - **Replica (AC-O4-2):** inside `db.transaction`, run `SET LOCAL session_replication_role = replica`, then
     UPDATE `journal_event`, which must be refused. Use `SET LOCAL` in a transaction so the setting cannot leak to a
     pooled connection on PG. If the PGlite `transaction` path makes `SET LOCAL` awkward, use `SET`/`RESET` in a
     `finally` on a single client instead.
   - **Pinned limit (AC-O4-5):** use the helper in item 3 to run `UPDATE journal_event SET schema_version = …`, and
     assert that it **executes** (`RETURNING` 1 row). Then assert that the triggers are back at `'A'` and that the
     same UPDATE is refused again. Title: `"LIMIT (O-4 unit 2): the table owner can disable the triggers — and every connection today is the owner"`.
3. `tests/support/journal-tamper.ts` exports
   `asOwnerWithJournalTriggersDisabled<T>(db: Db, table: JournalTable, fn: () => Promise<T>): Promise<T>`. It
   asserts that `table` is in `JOURNAL_TABLES` (no interpolation of anything else), runs
   `ALTER TABLE <t> DISABLE TRIGGER <t>_append_only_row` and the same for `_stmt` by **name**, then runs `fn`, and in
   `finally` runs `ALTER TABLE <t> ENABLE ALWAYS TRIGGER …` for both. Its doc comment frames it as **the
   owner-tamper threat model**: what an owner or superuser can do today, which the signature chain and the receipt
   digest exist to *detect*. Each statement is a separate autocommitted `db.query`, which is safe on the PG pool.

**Edit: tests**

4. `tests/journal/append-only.test.ts:306-334` has the test *"would otherwise succeed — the database itself does not stop it (SPEC O-4 is still open)"*. **Flip it** and rename it to
   `"…and the database refuses it too (O-4 unit 1) — the error type says which layer stopped it"`:
   - On the raw handle, `UPDATE journal_transaction SET nr = '999'` rejects with `code === 'P0001'` and is **not** a
     `JournalMutationError`.
   - `DELETE FROM journal_transaction` behaves the same way.
   - The count is still `1n` and `nr` is unchanged.
   - On the guarded handle, the same UPDATE rejects with `JournalMutationError` (the guard runs before the driver).

   Rewrite the doc comment above the test so it no longer says the database does not stop the statement.
5. `tests/signing/chain.test.ts:247-250` (amount drift) and `:270-273` (forged signature): wrap each raw UPDATE in
   `asOwnerWithJournalTriggersDisabled(db, 'journal_transaction', …)`. Update the comment to say this is the owner
   tampering, which the chain detects. The assertions do not change.
6. `tests/receipt/store.test.ts:619-622` (one-bit tamper): same treatment with `'rendered_receipt'`. The existing
   comment ("someone with database access") already fits; add "as the table owner, past the O-4 triggers".
7. `tests/db/migrate.test.ts`:
   - `:207-210` and `:218-221`: add `{ version: '0003_journal_immutability', skipped: false|true }`.
   - `:224`: `2n` → `3n`.
   - `EXPECTED_TABLES` (`:46`): unchanged.
   - If a raw-SQL idempotency test exists for `0001`/`0002`, add the same for `0003` (apply the file twice by hand).
     RESEARCH §3 showed this passes.
8. `tests/compliance/field-contract.test.ts` `applyAlters` (`:212-246`) and the copy in
   `tests/compliance/saft-sufficiency.test.ts` (`:336-405`): add **one** accepted clause to both, before the final
   throw:
   `if (/^(?:ENABLE(?:\s+ALWAYS|\s+REPLICA)?|DISABLE)\s+TRIGGER\s+[a-z_][a-z0-9_]*$/i.test(rest)) continue;`
   Add one sentence to each doc comment: "Trigger enable/disable does not change the column model." D-69 keeps them
   as copies, so the clause goes in both. Do not change the column model. Confirm that the `CREATE OR REPLACE
   FUNCTION/TRIGGER` statements pass the parsers' other readers unharmed; RESEARCH predicts they do.
9. `tests/db/migration-0002.test.ts`: no planned change. **Confirm** it still passes; `0003` applies after its
   pre-`0002` seeding.

**Edit: source and contract**

10. `src/contract/types.ts:308`: `CONTRACT_VERSION = '1.7.0'`. The number is provisional, and the driver renumbers
    it at merge (R-2).
11. `src/journal/append-only.ts`. Change comments only; the `KNOWN_LIMITS` array strings stay **unchanged**,
    because they are still true of layers 2 and 3 and the lint prints them.
    - `:49-53`: replace "The database will happily execute every statement this module refuses…" with the §2.6
      wording. That is: there is now a fourth layer (DB triggers, `0003`); DML via an unguarded handle is refused by
      the database; DDL and owner/superuser bypass remain O-4 unit 2.
    - Limit #3 (`:68`): add "DML from these sources is now refused by the database triggers (O-4 unit 1); DDL and an
      owner or superuser are not."
    - Limit #5 (`:72-75`): "still O-4 residue: DDL, not stopped by triggers; unit 2 (roles)".
    - In "THE THREE LAYERS" (`:27-37`), add layer 4 (DATABASE, `0003` triggers, defence in depth, bypassable by the
      owner).

**Edit: docs.** Everything below follows the §2.6 wording, and no file may say "DB-protected" without it.

12. `docs/CONTRACT.md`:
    - Header: `**Version 1.7.0**`, plus a `**Changed in 1.7.0** (O-4 unit 1, migration 0003)` entry. Raw
      UPDATE/DELETE/TRUNCATE on the five journal tables now errors `P0001` (caller-visible). The function and 10
      triggers are listed, the backfill rule is stated, and the residue is stated.
    - §7.5 (`:683-709`): replace "The migration contains no triggers, no rules and no functions, so the required review
      pass over the data layer is a read" with the trigger description and the frozen error contract (§2.1). Add the
      **backfill rule** for other lanes (catalogue, saft): a migration that UPDATEs a journal table must wrap it in a
      reviewed `DISABLE TRIGGER`/`ENABLE ALWAYS TRIGGER` pair by name, and the inventory test proves that it was
      re-enabled. Supersede the D-108 box with a dated box that uses the §2.6 wording. Keep the old box's history
      sentence ("V-6 proved the application layer…").
13. `docs/ERD.md`:
    - §6 (`:378-382`): rewrite to the §2.6 wording. "No GRANTs, no role separation" stays true.
    - Name `db/migrations/0003_journal_immutability.sql`, which `field-contract.test.ts:579-588` requires.
    - Provenance (`:388-395`): "`db/migrations/` holds `0001`–`0003`; `0003` adds no table or column, only one
      function and 10 triggers".
14. `docs/COMPLIANCE-MAP.md` J-14 (`:50`) and its footer note (`:231`): rewrite to the §2.6 wording. J-14 **stays
    partial**: stk. 3 still reaches infrastructure, and that is unit 2 plus operations.
15. `docs/ARCHITECTURE.md:41`: the same rewrite. RESEARCH missed this one; it was found by a grep in the plan phase.

**Not changed (deliberate):** `tools/lint/no-journal-mutation.ts` keeps `db/migrations/*.sql` out of scope (§6 J-4).
`EXPECTED_TABLES`, `docs/SAFT-SUFFICIENCY.md` and the probes are unchanged, because there are no new columns.

### 2.3 Mutation forms (the matrix in item 2)

Run every form below on each of the five tables, unless a column marks it table-specific:
1. UPDATE that touches 1 row.
2. UPDATE `WHERE false`, which touches 0 rows and is caught by the statement trigger.
3. DELETE that touches 1 row.
4. DELETE `WHERE false`.
5. `TRUNCATE`.
6. `TRUNCATE … CASCADE`.
7. Writable CTE: `WITH g AS (DELETE … RETURNING 1) SELECT …`.
8. Writable CTE with UPDATE.
9. Upsert `ON CONFLICT … DO UPDATE` on a conflicting row.
10. The same upsert on a **non-conflicting** row (refused by the statement trigger).
11. `MERGE … WHEN MATCHED THEN UPDATE`.
12. `MERGE … WHEN MATCHED THEN DELETE`.
13. The `"public"."<t>"` spelling.
14. `UPDATE ONLY` / `DELETE FROM ONLY`.

Where a form needs a unique key (upsert, MERGE), use the table's PK. If a form cannot apply to a table, record it
as a named skip; never drop it silently.

### 2.4 Definition of Done (unit)

- **Locally, on PGlite:** `npm run check` (typecheck + full suite) and `npm run lint:append-only` are both green.
- **Review:** an independent `agent-team:code-reviewer` reviews the diff. Its §1 tripwire has to clear that the unit
  changes **no** roles, grants, credentials or connection strings. Trigger DDL run by the existing owner is in
  scope for unit 1 per the BRIEF.
- **CI:** the pushed head is green on **both** legs (PGlite + Postgres 17). This is the first time the triggers run
  on PG17, so until it passes, AC-O4-1/2 are **unproven on PG17**. Report the run id.
- **Verifier smoke:** a standalone throwaway script in the scratchpad, not the vitest suite, so that the suite is
  not grading itself.
  1. Run it via `tsx`. It calls `createDb()` and `migrate()`, giving a fresh PGlite database migrated through `0003`.
  2. Seed the graph and try each §2.3 form on each table through the **raw** `Db` handle. Print
     `REFUSED/EXECUTED code message` per attempt.
  3. Print the counts before and after.
  4. Under `replica`, try one UPDATE.
  5. Run the controls.

  **Pass condition:** 0 journal mutations EXECUTED, every refusal is `P0001` with the frozen message, the counts
  are identical, and the controls all EXECUTED. The verifier then reads the four docs and greps the repo for an
  unqualified "DB-protected".
- **Merge:** STATUS.md shows READY TO MERGE with the head sha, the CI run id for both legs, and the review and
  verify verdicts.

### 2.5 PG17 parity (the only residual integration risk)

Every feature used here is documented for PG17 (RESEARCH §6). The PGlite in this repo reports 18.3, so there is
version skew. If the PG leg diverges, the unit stays in build. Do not weaken the test to make it pass; fix the SQL.
The 3-round budget applies (R-8).

### 2.6 Wording (D-108 successor, used in every doc and comment)

> DML on the journal tables is refused by database triggers (`ENABLE ALWAYS`, migration `0003`). The table owner or a
> superuser can still bypass them: disable or drop the triggers, replace the function, or drop the tables. Today
> every connection (PGlite at the till, CI's `pos` user) is both. Closing that is O-4 unit 2.

Never use "DB-protected" without that qualifier. This wording becomes true only **after** the unit merges and is
green on PG17. Before then, docs on the branch describe the branch.

## 3. U-O4-2 — role separation (PLAN ONLY; stops at S-1 + S-2)

> **2026-10-01: answered YES (D-185) and superseded by the frozen build contract `PLAN-U2.md`.** Where
> the two differ (grant matrix, default privileges, ownership mechanism), `PLAN-U2.md` wins (D-187…D-189).

**spec-ref:** AC-O4-7. **Not built.** It changes database permissions (S-1) and how the application authenticates
(S-2). This section holds no secret values and designs nothing that handles real credentials.

1. **Roles.**
   - `pos_owner`: `NOLOGIN`, owns schema `public` and every table, function and trigger. Migrations run as it via
     `SET ROLE pos_owner` from a migration login that is a member of it. The migration login is used only by
     `npm run migrate`.
   - `pos_app`: `LOGIN`, `NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS`, **not** a member of `pos_owner`.
2. **Grants** (a new migration, numbered at merge). Run `REVOKE ALL ON ALL TABLES/SEQUENCES/FUNCTIONS IN SCHEMA
   public FROM PUBLIC`, `REVOKE CREATE ON SCHEMA public FROM PUBLIC`, and `GRANT USAGE ON SCHEMA public TO pos_app`.
   Then grant `pos_app` only:
   - **Journal tables:** `SELECT, INSERT` only. No `UPDATE/DELETE/TRUNCATE/TRIGGER/REFERENCES`.
   - **Projections, `consecutive_number_counter`, `chain_segment`:** `SELECT, INSERT, UPDATE, DELETE`, because
     §7.5/§7.6 require them mutable.
   - **Dimension and master tables** (company, location, cash_register, employee, signing_key, …): `SELECT,
     INSERT, UPDATE` with no DELETE, because FKs from the journal make deletes fail anyway. This needs a per-table
     audit at build.
   - `schema_migrations`: `SELECT` only.
   - Sequences: `USAGE`.
   - `ALTER DEFAULT PRIVILEGES FOR ROLE pos_owner` mirrors the grants, so future tables are not open by default.

   The migration must not assume the roles exist on PGlite. It has to be conditional (`IF EXISTS (SELECT FROM
   pg_roles …)`) or live in a separate, PG-only provisioning script. That choice is decided at unit-2 build.
3. **`src/db/postgres.ts` / `src/db/port.ts`.** No SQL changes. Two connection strings: `DATABASE_URL` (the app,
   connecting as `pos_app`) and `MIGRATION_DATABASE_URL` (the migration login). `db/migrate.ts` reads the latter
   and refuses to run as `pos_app`. At startup, the app driver optionally asserts that `current_user` is not the
   owner and `rolsuper = false`, and refuses to start otherwise. That makes "not connectable" checkable at runtime.
4. **CI.** The `postgres:17` service bootstrap user stays the superuser, used only for provisioning. A setup step
   creates `pos_owner`/`pos_app` with **CI-only throwaway passwords** in the workflow env, as today's `pos:pos`
   already is. Migrate then runs as the owner and `npm test` as `pos_app`. Tests that need owner powers (the tamper
   helper, `resetPublicSchema`'s `DROP SCHEMA`, the AC-O4-5 limit test) get a second, owner-connected handle. The
   PG-leg tests add: `pos_app` is refused (`42501`) on UPDATE/DELETE/TRUNCATE, `ALTER TABLE … DISABLE TRIGGER`,
   `DROP TABLE`, and `SET session_replication_role`.
5. **Optional event triggers.** An event trigger on `ddl_command_start`/`sql_drop` for DDL against journal tables
   has to be **created by a superuser**. It must exempt the test reset (`DROP SCHEMA public CASCADE`, for example
   by a `current_setting('pos.allow_reset', true)` flag only the owner sets) and reviewed migrations. A superuser
   can still bypass it with `event_triggers = off`, `replica`, or `DROP EVENT TRIGGER`. **Recommendation: do not
   adopt it.** Once `pos_app` is not the owner, non-ownership already blocks DDL for the app. The event trigger
   would only guard against the owner and superuser, who can switch it off, and it breaks `resetPublicSchema`.
6. **Why the offline till cannot get this.** In-process PGlite is a single-user `postgres` superuser with no
   network role boundary; any code in the process *is* the owner. On a PGlite till, **triggers are the ceiling**.
   Tampering past them is *detected* by the signature chain and the receipt digest, not prevented. For production
   till storage, closing stk. 3 means either a real Postgres with role separation behind the till, or accepting
   detection-not-prevention as a stated control. That is input for the offline-architecture item.
7. **Residual risk after unit 2:** a superuser or owner credential holder, backups and restores, and the host OS.
   These are operational controls under bogføringsloven § 15 nr. 1–2, outside any DB setting.
8. **The human decision (one §4 question for STATUS.md → BLOCKED):** *"O-4 unit 2 changes database permissions and
   splits the app's database credential into a migration credential and a non-owner app credential, both in CI and
   in any future deployment. May the team build it as planned in `.planning/journal-immutability/PLAN.md` §3, with
   CI-only throwaway passwords in the workflow? Production credentials stay out of scope until a deployment exists.
   Also, do you accept that on a PGlite offline till the database cannot stop its owner, so triggers plus signature
   detection are the ceiling there?"*

## 4. Definition of Ready: U-O4-1 (asserted by tech-lead)

| DoR item | Holds? | Evidence |
|---|---|---|
| Testable ACs | ✅ | §0, AC-O4-1…6. Each one is a named assertion in `db-immutability.test.ts` or a doc grep. There is no separate SPEC.md; the ACs derive from SPEC §5 O-4 + the BRIEF (§6 J-1). |
| Four risks | ✅ | **Value:** a statutory obligation (§ 64 stk. 3, M1 exit gate, D-108). **Usability:** n/a, no UI. **Feasibility:** spiked on PGlite (RESEARCH §6); PG17 proven by the unit's own CI before READY. **Viability:** no cost, no new dependency. |
| Out of scope stated | ✅ | Roles, grants, credentials, event triggers and lint scope over migrations (§2.2 "Not changed", §3). |
| RESEARCH reviewed | ✅ | Reviewed by the lane lead before this phase (task brief). |
| PLAN reviewed | ⏳ | Pending the lane lead's review of this file. Do not assign the unit before it. |
| Integration-risk spike | ✅ | RESEARCH §6 ran the exact SQL against repo migrations 0001+0002 through a raw driver. |
| Contract stub | ✅ | §2.1 freezes the SQL, the trigger names, the SQLSTATE and the message. There is a single unit, so no unit 0 is needed. |
| §1 check | ✅ | Unit 1 changes no role, grant, credential, connection or superuser setting. Trigger DDL by the existing owner is in scope per the BRIEF. |

**Assertion:** U-O4-1 is Ready once the lane lead has reviewed this PLAN.

## 5. For the driver

- **Files outside o4's owned paths that U-O4-1 touches** (R-2 allows this):
  - `db/migrations/0003_journal_immutability.sql`
  - `tests/signing/chain.test.ts`, `tests/receipt/store.test.ts`
  - `tests/db/migrate.test.ts`
  - `tests/compliance/field-contract.test.ts`, `tests/compliance/saft-sufficiency.test.ts`
  - `tests/support/journal-tamper.ts`
  - `src/contract/types.ts`
  - `docs/CONTRACT.md`, `docs/ERD.md`, `docs/COMPLIANCE-MAP.md`, `docs/ARCHITECTURE.md`
- **At merge,** renumber `0003` and `1.7.0`. Each one is named in the migration file name, `migrate.test.ts` (list
  and count), `ERD.md`, the CONTRACT header and changelog, and `types.ts`.
- **For other lanes (catalogue, saft):** after this merges, any migration that **UPDATEs or DELETEs a journal row**
  (a backfill) is refused. It needs a reviewed `DISABLE TRIGGER <t>_append_only_*` / `ENABLE ALWAYS TRIGGER` pair
  by name. The inventory test fails the build if it forgets to re-enable. `ADD COLUMN … DEFAULT`, `ALTER COLUMN TYPE`
  and `ADD CONSTRAINT` are unaffected. Each lane's migration also has to keep both `applyAlters` parsers happy.
- **Proposed edits after merge and a green PG17 run:** CLAUDE.md "O-4" bullet and ROADMAP. Change "application-layer
  only" to the §2.6 wording, and record that O-4 stays **open** until unit 2 is answered.

## 6. Judgement calls (for the lane lead to log as D-170+)

| # | Decision | Why | Alternative not taken | Reversal cost | Confidence |
|---|---|---|---|---|---|
| J-1 | The ACs are defined in this PLAN (§0) rather than a separate SPEC.md | O-4's intent is already ratified (SPEC §5, D-108, BRIEF); a spec phase would only restate it | Run `/agent-team:spec` first | cheap | high |
| J-2 | SQLSTATE **`P0001`** with a frozen message prefix | `42501 insufficient_privilege` would claim a privilege check that did not happen. It would make a trigger refusal look the same as unit 2's real `REVOKE` refusals, so tests and logs could no longer tell which layer stopped the statement. `P0001` is PL/pgSQL's sanctioned user-raise class and was proven in the spike | `42501`; a custom 5-char code (collision risk with future PG classes, unknown to clients) | cheap before other code matches on it; moderate after | high |
| J-3 | `SET search_path = pg_catalog` on the function | Standard hardening for trigger functions. The body references no objects, so it costs nothing | Leave the default search_path | trivial | high |
| J-4 | Keep `db/migrations/*.sql` out of the text lint; the **inventory test** guards the produced state | A text rule would flag `0002`'s 34 legitimate `ALTER TABLE`s and `0003` itself. Checking the end state catches drop, disable and forgotten re-enable regardless of spelling | Add a narrow text check for `DISABLE TRIGGER` / `session_replication_role` in migrations | cheap (add later) | medium-high |
| J-5 | Row **and** statement triggers, both `ENABLE ALWAYS`; no `RULE` | Row triggers cannot see TRUNCATE, 0-row statements or non-conflicting upserts. Without `ALWAYS`, `replica` skips them (spiked). A rule turns DML into a silent no-op, which lies to the caller | Row triggers only; `DO INSTEAD NOTHING` rules | cheap | high |
| J-6 | Owner-tamper tests use a by-**name** disable/re-enable helper; the "DB still allows X" test becomes an *owner-limit* test | Keeps the chain and receipt detection tests meaningful while modelling the real remaining threat (owner), and keeps the residue visible | Delete those tests; or `DISABLE TRIGGER USER` (too broad if other user triggers ever exist) | cheap | high |
| J-7 | `KNOWN_LIMITS` strings unchanged; only the comments are reworded | The strings describe layers 2 and 3, which have not changed, and the lint prints them. The DB layer is described in the comments and docs | Rewrite the array entries | trivial | high |
| J-8 | Contract **minor** bump (→1.7.0) | Raw DML now errors (caller-visible); §7.5's "no triggers/functions" sentence becomes false | No bump (doc-only) | cheap | high |
| J-9 | U-O4-1 is one unit with no unit 0 and no parallel split | It is small and single-coder. Splitting doc edits from the migration would put two branches on R-2's pinned files | Split migration / tests / docs | n/a | high |
| J-10 | Unit 2 recommends **against** event triggers | Non-ownership already blocks DDL for the app. Event triggers only guard against principals who can disable them, and they break `resetPublicSchema` | Adopt them with a reset exemption flag | cheap (planning-only) | medium |
| J-11 | Unit 2's grants keep DELETE off dimension tables | Journal FKs make such deletes fail anyway. Least privilege by default | Full DML on non-journal tables | cheap | medium (audit at build) |
