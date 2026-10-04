# RESEARCH — DB-level journal immutability (SPEC O-4, lane `o4`)

**Phase:** research · **Date:** 2026-10-01 · **Input:** `.planning/event-core-sale-contract/SPEC.md` §5 O-4,
D-108, `.planning/lanes/o4/BRIEF.md` · **Output feeds:** `.planning/journal-immutability/PLAN.md`.
**Evidence legend:** **[spike]** = executed on PGlite 0.5.8 in this phase (output in §6) ·
**[PG17 docs]** = postgresql.org/docs/17, *to be proven in CI* (no Postgres on this machine) ·
**[repo]** = file:line read.

## 0. Bottom line

- Plain triggers **do** enforce immutability at the database on PGlite, and per the docs the same
  SQL will on PG17: row-level `BEFORE UPDATE OR DELETE` + statement-level
  `BEFORE UPDATE OR DELETE OR TRUNCATE`, both `ENABLE ALWAYS`, on the five `JOURNAL_TABLES`. Every
  DML form tried through a raw, unguarded driver was refused: UPDATE, DELETE, TRUNCATE, a writable
  CTE, upsert-`DO UPDATE`, `MERGE` UPDATE and DELETE, and 0-row statements. INSERT,
  `ON CONFLICT DO NOTHING`, `SELECT … FOR UPDATE` and the projections still work **[spike]**.
- **What still gets past (the table owner or a superuser):** `ALTER TABLE … DISABLE TRIGGER`,
  `DROP TRIGGER`, `CREATE OR REPLACE FUNCTION` with a no-op body, `DROP TABLE` and
  `DROP SCHEMA … CASCADE` **[spike]**. Every test, both CI legs and (today) the application connect as
  a **superuser who owns the tables**. So unit 1 stops raw **DML**. It does not stop DDL, and it does
  not stop the owner. Say exactly that: "DML-protected at the database; owner and superuser can still
  bypass". Do not say "DB-protected" with no qualifier.
- `ENABLE ALWAYS` matters. Under the default `ENABLE` (origin), `SET session_replication_role = replica`
  silently skipped the triggers, and the UPDATE went through. With `ENABLE ALWAYS`, the same UPDATE
  was refused **[spike]**.
- **Event triggers work on PGlite 0.5.8.** `CREATE EVENT TRIGGER … ON ddl_command_start` fired and
  blocked both `DROP TABLE` and `ALTER TABLE … DISABLE TRIGGER` **[spike]**. They can be switched off
  by `session_replication_role = replica` or by `SET event_triggers = off` **[spike]**. On PG17 only
  superusers can create them **[PG17 docs]**, so they belong to unit 2.

## 1. Mechanisms

| Mechanism | Blocks | PGlite 0.5.8 | PG17 | Bypassed by |
|---|---|---|---|---|
| Row `BEFORE UPDATE OR DELETE … FOR EACH ROW` raising | UPDATE/DELETE of ≥1 row, incl. CTE, upsert `DO UPDATE` (conflicting row), `MERGE` actions performed | ✅ [spike] | per docs (`trigger-definition`: "INSERT … ON CONFLICT DO UPDATE … BEFORE INSERT and then BEFORE UPDATE triggers"; "No separate triggers are defined for MERGE … UPDATE, DELETE, and INSERT triggers are fired") | owner: `DISABLE TRIGGER`, `DROP TRIGGER`, replace the function; superuser: + `session_replication_role=replica` **unless** `ENABLE ALWAYS` |
| Statement `BEFORE UPDATE OR DELETE OR TRUNCATE … FOR EACH STATEMENT` | **TRUNCATE** (row triggers can't: "Triggers on TRUNCATE may only be defined at statement level"); **0-row** statements ("a statement that affects zero rows will still result in the execution of any applicable per-statement triggers"); upsert `DO UPDATE` **even with no conflict** ("statement-level UPDATE triggers are executed when ON CONFLICT DO UPDATE is specified, regardless…"); `MERGE` by *specified* action | ✅ [spike], incl. no-conflict upsert refused | per docs, same quotes | same as above |
| `ALTER TABLE … ENABLE ALWAYS TRIGGER` | makes both of the above fire under `session_replication_role = replica` ("ENABLE ALWAYS will fire regardless of the current replication role", `sql-altertable`) | ✅ [spike]: origin triggers **skipped** under replica, ALWAYS **refused** | per docs | owner can re-`ALTER` it |
| `CREATE RULE … DO INSTEAD NOTHING` | Turns the DELETE into a **silent no-op**: it "succeeded", returned `[]`, the row stayed (count 1), and the triggers never fired because the statement was rewritten away **[spike]** | ✅ | ✅ | owner (`must be the owner of a table to create or change rules`). **Rejected**: a silent no-op lies to the caller and to tests. The rule system also lets an owner rewrite statements, which is attack surface, not defence |
| Event trigger `ddl_command_start` (`WHEN TAG IN ('DROP TABLE','ALTER TABLE','DROP TRIGGER',…)`) | DDL against the protected tables: drop, disable/drop trigger | ✅ **fires** [spike] (despite PG docs saying event triggers are disabled in single-user mode) | "Only superusers can create event triggers" (`sql-createeventtrigger`) | superuser: `SET event_triggers = off`, `session_replication_role = replica`, `DROP EVENT TRIGGER` (all three [spike]) |
| `REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES` + an app role that is **not** the owner | DML, *and* DDL/trigger tampering (non-owner can't `ALTER TABLE`) | moot: PGlite is single-user `postgres`, a superuser [spike] | effective only if the app connects as a non-owner and non-superuser | the owner role / superuser; deployment credentials (S-2) |

**FK cascades.** No foreign key into a journal table uses `ON DELETE/UPDATE CASCADE` or `SET NULL`. All
are default `NO ACTION` [repo: `0001_event_core.sql:202,283,339,379,418`; `0002` adds no FK]. So no RI
action ever writes a journal row. Deleting a referenced dimension row fails on the FK
(`23503 … violates foreign key constraint`) before any journal trigger is involved [spike]. Nothing
breaks and nothing is bypassed. The DDL docs list one superuser-only lever, disabling *internal*
constraint triggers; `DISABLE TRIGGER USER` leaves them alone.

**DDL that still works with the triggers in place** [spike]: `ADD COLUMN … NOT NULL DEFAULT`,
`ALTER COLUMN … TYPE … USING` (a table rewrite fires no row triggers; this matters because
`0002:321-325` is that shape), and `ADD CONSTRAINT CHECK`. **A backfill `UPDATE` is refused.** A future
migration that has to backfill a journal column can't. It would need an explicit, reviewed
`DISABLE`/`ENABLE ALWAYS` pair inside that migration. Name this in the PLAN, and in CONTRACT §7.5
for other lanes (catalogue, saft).

## 2. Legitimate writes the triggers will break

The test suite builds its databases like this. PGlite gives every `createDb()` call a fresh
in-memory database [repo: `src/db/port.ts:65-72`, `src/db/pglite.ts:57-65`]. On Postgres one
`pos_test` database is shared, and each fixture runs the guarded
`resetPublicSchema` = `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`
[repo: `tests/support/reset-schema.ts:179-187`, used by `tests/journal/helpers.ts:53` and 11 other test
fixtures]. `fileParallelism: false` [repo: `vitest.config.ts:17`]. The schema drop also removes the
triggers and the trigger function, provided the function lives in `public` [spike: 0 rows left in
`pg_proc`]. **The reset keeps working under unit 1.** An event trigger on `DROP SCHEMA` or `DROP TABLE`
(unit 2) **would break it**.

Mutations of journal tables found in `src/`, `tests/`, `db/` and `tools/`. The text forms were found by
grep; the dynamic `${t}` forms were checked separately:

| Where | What | Under unit 1 | Needs |
|---|---|---|---|
| `tests/signing/chain.test.ts:247-250` | raw `UPDATE journal_transaction SET trans_amnt_in_minor` (drift detection) | **breaks** (P0001) | a test helper that disables the triggers *as owner*, then re-applies `ENABLE ALWAYS`. Frame it as the threat (an owner tampering) that the chain detects |
| `tests/signing/chain.test.ts:270-273` | raw `UPDATE journal_transaction SET signature` (forged signature) | **breaks** | same helper |
| `tests/receipt/store.test.ts:619-622` | raw `UPDATE rendered_receipt SET bytes` (one-bit tamper) | **breaks** | same helper |
| `tests/journal/append-only.test.ts:310-334` | *"would otherwise succeed — the database itself does not stop it (SPEC O-4 is still open)"*: raw UPDATE then DELETE succeed | **breaks, and must flip** | raw handle → rejects with the trigger error. Guarded handle → `JournalMutationError` **before** the DB (the error type tells the two layers apart) |
| `tests/journal/append-only.test.ts:282-302, 140-case matrix` | guarded handle; refused before a driver is reached | unaffected | — |
| `tests/journal/append-only.test.ts:358`, `finalise-order.test.ts:245` | projections / counter mutation | unaffected (not protected) | — |
| `tests/db/migrate.test.ts:239` | `UPDATE schema_migrations` | unaffected | — |
| `tests/db/migration-0002.test.ts` | seeds rows *before* `0002`, then applies `0002` | unaffected: `0002` has no UPDATE/DELETE [repo `0002:22,298`]. `0003` runs only afterwards | confirm in build |
| `db/migrations/0001`, `0002` | no DML on journal tables; `0002` = `ALTER TABLE` only | unaffected | — |
| `src/**` | none. Repository and receipt store are `append*`/`read*` only; `appendOnly()` guards | unaffected | — |

## 3. Migration mechanics and what `0003_journal_immutability.sql` drags along

- **Runner** [repo `db/migrate.ts:31-69`]: files in `db/migrations/*.sql` in filename order, each in its
  own transaction. Each applied file's SHA-256 goes into `schema_migrations`, and an edited applied
  file is a hard error. The idempotency convention is "every statement `IF NOT EXISTS`"
  (`migrate.ts:10`). Triggers satisfy it with `CREATE OR REPLACE FUNCTION` and
  `CREATE OR REPLACE TRIGGER` (PG14+), and `ENABLE ALWAYS` is idempotent: the raw file applied twice
  was **OK** [spike]. CI also runs `npm run migrate` before the PG suite [repo `ci.yml:94-97`].
- **Pinned by tests (LANES R-2):**
  - `tests/db/migrate.test.ts:207-210` and `:218-221`: the applied/skipped lists gain `0003`.
  - `:224`: `count` goes from `2n` to `3n`.
  - `EXPECTED_TABLES` (`:46`) is unchanged, because there are no new tables.
  - `:641`: `CONTRACT_VERSION` must equal the CONTRACT header.
  - `tests/compliance/field-contract.test.ts:579-588`: `docs/ERD.md` must contain `db/migrations/0003_…sql`.
- **Hidden trap (both migration parsers):** `applyAlters` **throws on any `ALTER TABLE` clause it does
  not model** [repo: `field-contract.test.ts:204-246`, copy in `saft-sufficiency.test.ts:336-405`].
  `ALTER TABLE x ENABLE ALWAYS TRIGGER y` would turn both suites red. Unit 1 either adds one accepted
  clause, `/^(ENABLE( ALWAYS| REPLICA)?|DISABLE) TRIGGER [a-z_][a-z0-9_]*$/i`, to **both** copies
  (D-69 keeps them as copies), or avoids `ALTER TABLE` by never using that form. That isn't possible:
  `CREATE TRIGGER` has no ALWAYS option. **Extend both parsers.** Also, `splitStatements` and
  `stripSqlComments` don't model `$$` bodies. That is harmless as long as no line inside the function
  body starts with `ALTER TABLE`, and the body must keep its `'…'` literals balanced. Keep the
  function body trivial.
- Nothing enumerates triggers or functions, and no test compares a schema dump [grep: no
  `pg_trigger`, `pg_proc` or `information_schema.triggers` under `tests/` or `src/`].
- **Stale sentences that `0003` makes false.** `0001_event_core.sql:13-15` says "no triggers, no rules
  and no functions". It can't be edited (checksum), so `0003`'s header must supersede it. CONTRACT §7.5
  repeats the claim (below).
- PGlite here reports **`PostgreSQL 18.3 (PGlite 0.5.8)`** while CI is **17** [spike]. Every feature
  used (`CREATE OR REPLACE TRIGGER`, `MERGE`, `ENABLE ALWAYS`, statement triggers) exists in 17, but
  that is a version skew to keep in mind.

## 4. What CI runs as

`.github/workflows/ci.yml:40-44`: service `postgres:17` with `POSTGRES_USER: pos`, `POSTGRES_DB: pos_test`.
The official image creates `POSTGRES_USER` **as a superuser** (Docker Hub `postgres` image docs). That
user runs `migrate`, so it **owns** every table, and the suite connects with the same URL (`:96-102`).
PGlite runs as `postgres`, `rolsuper = true` [spike]. **Both legs are owner + superuser.** So on both,
every bypass in §1's last column is available to the test process, and to any production deployment
that copies this setup.
Consequence: unit 1 can be *proven* on both legs (the triggers refuse even a superuser's DML under
`replica`). The **residue it cannot close** is "whoever holds the owner/superuser credential". That is
unit 2.

## 5. The model harness (V-6)

V-6's "250 mutation attempts, 0 executed" [`.planning/event-core-sale-contract/SUMMARY.md:59`, D-108,
D-68] was a **verifier-run harness that was never committed**. No branch or file holds it (`git log
--all`, grep for `250`). The committed analogue is `tests/journal/append-only.test.ts`'s `ATTEMPTS`
matrix (28 spellings × 5 tables = 140 cases), but it runs against the **guard only, with no DB**
(`:170-185`).
**The raw-driver test for unit 1** should be a new `tests/journal/db-immutability.test.ts` that runs on
both legs via `migratedDb()` and **never wraps with `appendOnly()`**. Per table:
- Seed a full graph: event, transaction, line, payment and receipt (the spike's `seeded()`).
- For every DML form, assert three things: (a) a rejection whose message names the table and op;
  (b) the row count is unchanged; (c) the row content is unchanged, by comparing a digest of
  `SELECT … ORDER BY` from before and after. The forms: UPDATE of 1 row and of 0 rows, DELETE,
  TRUNCATE, `TRUNCATE … CASCADE`, a writable-CTE DELETE, upsert `DO UPDATE` (conflicting and
  non-conflicting), `MERGE` UPDATE and DELETE, the `"public"."t"` spelling, and `UPDATE ONLY`.
- Reuse the 28 `ATTEMPTS` spellings where they are executable.
- **Controls:** INSERT and `ON CONFLICT DO NOTHING` succeed; `SELECT … FOR UPDATE` succeeds; the
  projections, `consecutive_number_counter` and `chain_segment` stay mutable.
- **Catalogue check:** exactly the 10 named triggers exist, with `tgenabled = 'A'`, on exactly the
  `JOURNAL_TABLES`. Derive the list from `JOURNAL_TABLES`, so a sixth table can't be added unprotected.
- **`replica` check:** `SET session_replication_role = replica` and the UPDATE is *still* refused.
  Legal on both legs because both are superuser.
- **Pinned limit (honesty test):** as owner, `DISABLE TRIGGER USER` lets the UPDATE through. This is
  the D-108 style "the DB still allows X" test, moved down one layer.

## 6. Spike (PGlite 0.5.8, raw driver, repo migrations 0001+0002 via `migratedDb()`)

The throwaway vitest file was run, then deleted from the repo (a copy is kept in the session scratchpad). Proposed `0003` body:

```sql
CREATE OR REPLACE FUNCTION journal_refuse_mutation() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
    RAISE EXCEPTION 'journal table % is append-only: % refused (O-4)', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'P0001';
END;
$fn$;
-- per t in JOURNAL_TABLES:
CREATE OR REPLACE TRIGGER t_append_only_row  BEFORE UPDATE OR DELETE ON t FOR EACH ROW EXECUTE FUNCTION journal_refuse_mutation();
CREATE OR REPLACE TRIGGER t_append_only_stmt BEFORE UPDATE OR DELETE OR TRUNCATE ON t FOR EACH STATEMENT EXECUTE FUNCTION journal_refuse_mutation();
ALTER TABLE t ENABLE ALWAYS TRIGGER t_append_only_row;
ALTER TABLE t ENABLE ALWAYS TRIGGER t_append_only_stmt;
```

Output (abridged; the same result held for all five tables):

```
IDENTITY PostgreSQL 18.3 (PGlite 0.5.8) … current_user=postgres rolsuper=true srr=origin event_triggers=on
0003 applied twice OK ; TRIGGERS …_append_only_row=A, …_append_only_stmt=A (x5 tables)
REFUSED UPDATE <t> (1 row)          -> [P0001] journal table <t> is append-only: UPDATE refused (O-4)   (all 5)
REFUSED UPDATE <t> WHERE false      -> [P0001] … UPDATE refused   (all 5 — statement trigger)
REFUSED DELETE / TRUNCATE CASCADE / WITH g AS (DELETE …) -> [P0001] … DELETE|TRUNCATE refused   (all 5)
REFUSED upsert DO UPDATE journal_event (conflicting)         -> [P0001] … UPDATE refused
REFUSED upsert DO UPDATE rendered_receipt (no conflict)      -> [P0001] … UPDATE refused
REFUSED MERGE … WHEN MATCHED THEN UPDATE journal_transaction -> [P0001] … UPDATE refused
REFUSED MERGE … WHEN MATCHED THEN DELETE transaction_line    -> [P0001] … DELETE refused
REFUSED DELETE FROM company -> [23503] … violates foreign key constraint "location_company_id_fkey"
append new event {"inserted":true}; duplicate (ON CONFLICT DO NOTHING) {"inserted":false}
EXECUTED SELECT … FOR UPDATE journal_event; DELETE FROM proj_tender_totals; UPDATE chain_segment
-- bypasses
SET session_replication_role=replica; UPDATE journal_event          -> REFUSED (ENABLE ALWAYS)
ALTER TABLE journal_event DISABLE TRIGGER USER; UPDATE … RETURNING  -> EXECUTED [schema_version 8]
re-ENABLE ALWAYS; UPDATE                                            -> REFUSED
triggers set back to plain ENABLE (origin); replica; UPDATE journal_transaction -> EXECUTED  ← why ALWAYS
CREATE OR REPLACE FUNCTION journal_refuse_mutation() (no-op body); UPDATE transaction_line -> EXECUTED
DROP TRIGGER transaction_payment_*; DELETE transaction_payment      -> EXECUTED
DROP TABLE rendered_receipt                                         -> EXECUTED (triggers don't stop DDL)
-- rules
CREATE RULE … ON DELETE TO journal_event DO INSTEAD NOTHING; DELETE -> EXECUTED [] ; count still 1 (silent)
-- event triggers
CREATE EVENT TRIGGER o4_block ON ddl_command_start WHEN TAG IN ('DROP TABLE','ALTER TABLE','DROP TRIGGER') -> OK, evtenabled=O
DROP TABLE transaction_line CASCADE                -> REFUSED [P0001] ddl DROP TABLE refused by event trigger
ALTER TABLE journal_event DISABLE TRIGGER USER     -> REFUSED [P0001] ddl ALTER TABLE refused by event trigger
under replica: DROP TABLE transaction_line         -> EXECUTED ; SET event_triggers=off: ALTER … DISABLE -> EXECUTED
-- DDL compatibility
ADD COLUMN x int NOT NULL DEFAULT 1 -> OK ; ADD COLUMN y; UPDATE … SET y=1 -> REFUSED (backfill) ;
ALTER COLUMN x TYPE bigint (rewrite) -> OK ; ADD CONSTRAINT CHECK -> OK ;
DROP SCHEMA public CASCADE; CREATE SCHEMA public -> OK, journal_refuse_mutation gone
```

**PG17 (to be proven in CI by unit 1's test):** each line above is expected to repeat on PG17. The
backing for each, from `postgresql.org/docs/17` (fetched 2026-10-01, HTTP 200):
- `trigger-definition.html`: the ON CONFLICT and MERGE quotes in §1, plus "zero rows … per-statement
  triggers" and "TRUNCATE … statement level".
- `sql-altertable.html`: "ENABLE ALWAYS will fire regardless of the current replication role"; "You
  must own the table to use ALTER TABLE"; "Disabling … internally generated constraint triggers
  requires superuser".
- `runtime-config-client.html`: `session_replication_role` and `event_triggers` may be changed only by
  "superusers and users with the appropriate SET privilege".
- `sql-createeventtrigger.html`: "Only superusers can create event triggers".
- `sql-createtrigger.html`: `CREATE OR REPLACE TRIGGER` exists; creating a trigger needs the
  `TRIGGER` privilege.

## 7. Recommendation

**Unit 1 (build now; no roles, credentials or superuser changes):**
1. **Migration.** `db/migrations/0003_journal_immutability.sql` is the SQL in §6 for the five
   `JOURNAL_TABLES`: one function, 10 triggers, all `ENABLE ALWAYS`. Its header supersedes `0001:13-15`
   and names the owner bypasses.
   - Hardening option for the PLAN: `SET search_path = pg_catalog` on the function.
   - Error code is a PLAN decision. The options are `P0001` plus a stable message prefix, or
     `42501 insufficient_privilege`, so it reads like unit 2's future REVOKE error.
2. **Test.** `tests/journal/db-immutability.test.ts` as in §5, on both legs.
3. **Flip and rewire the four breaking tests** in §2. Add a test-support helper
   `asOwnerWithJournalTriggersDisabled(db, table, fn)`, which does DISABLE, then fn, then re-applies
   `ENABLE ALWAYS` by name. Name and comment it as the owner-tamper threat.
4. **Pinned files.** Update `tests/db/migrate.test.ts` (lists and count) and both `applyAlters`
   parsers (accept `ENABLE ALWAYS TRIGGER`). Name `0003` in `docs/ERD.md`.
5. **Stale comments.** Fix the comment in `src/journal/append-only.ts:51-53`: *"The database will
   happily execute every statement this module refuses"* is now false for DML. Re-word `KNOWN_LIMITS`
   #3/#5 as "DDL and owner/superuser", not "raw SQL".
6. **Lint.** **Keep `db/migrations/*.sql` out of the text lint.** The reason it was excluded still
   holds [repo `tools/lint/no-journal-mutation.ts:19-21`]: a reviewed `ALTER TABLE journal_* ADD COLUMN`
   is legitimate. The `alter-table` rule would also flag `0003`'s own `ENABLE ALWAYS` lines and
   `0002`'s 34 `ALTER TABLE` statements. Put the new protection in the **catalogue test** instead (§5: 10
   triggers, `tgenabled='A'`). It checks the state the migrations *produce*, which beats a text scan.
   Optionally add a narrow text check that no migration contains `DISABLE TRIGGER`, `DROP TRIGGER …
   append_only` or `session_replication_role`, except through an explicit, reviewed allowlist entry.
7. **Contract bump: yes, minor (1.6.0 → 1.7.0, numbered at merge time per R-2).** Raw DML on the
   five tables now errors, which is caller-visible, and §7.5's sentence *"The migration contains no
   triggers, no rules and no functions"* becomes false. Follow the "Changed in 1.x.0" header
   convention [repo `docs/CONTRACT.md:3-50`]. Also update `src/contract/types.ts:308`
   `CONTRACT_VERSION`; `migrate.test.ts:641` pins it.
8. **Wording after merge *and* green CI on PG17:** "journal rows are refused UPDATE/DELETE/TRUNCATE
   by database triggers (`ENABLE ALWAYS`) on both legs. **A table owner or superuser can still disable
   or drop them, or drop the tables, and today every connection is one** (O-4 unit 2)." Never write
   "DB-protected" with no qualifier.

**Unit 2 (plan only, then the S-1/S-2 stop):**
- Roles: a `NOLOGIN` owner role owns the schema and runs migrations. A login app role gets `SELECT,
  INSERT` on the five tables and the master/projection grants it needs. It gets **no** `UPDATE`,
  `DELETE`, `TRUNCATE`, `TRIGGER` or `REFERENCES`, and is not the owner, so `ALTER TABLE`,
  `DISABLE TRIGGER` and `DROP` are closed to it.
- `REVOKE ALL … FROM PUBLIC`.
- Separate migration and app credentials (S-2), and CI service users to match.
- Optionally, superuser-created event triggers (`ddl_command_start`/`sql_drop`) against DDL on the
  journal tables. These must exempt test `DROP SCHEMA` resets and reviewed migrations, and they are
  still bypassable by a superuser.
- **Residue that no DB control closes:** a superuser, backups, and access management under § 15
  nr. 1–2. These are operational. Detection still comes from the signature chain and the receipt
  digest.

**Docs to change (current text):**
- `docs/CONTRACT.md` §7.5 (`:683-709`) currently says: *"No application code path may `UPDATE` or
  `DELETE` a journal row. The migration contains no triggers, no rules and no functions, so the
  required review pass over the data layer is a read."* It also has the D-108 box: *"this protection
  is APPLICATION-LAYER ONLY … There are no triggers, no `REVOKE` and no role separation, so a raw
  driver connection can `UPDATE` or `DELETE` a journal row … **Never describe the journal as
  "DB-protected"** until O-4 closes."*
- `docs/ERD.md` §6 (`:378-382`) currently says: *"No database-level GRANTs and no backup posture —
  SPEC O-4's named residue … there are **no triggers, no `REVOKE` and no role separation**, so the five
  protected tables are protected at the **application layer only** — a raw driver connection can
  `UPDATE` or `DELETE` them (D-108). Never read this diagram as "DB-protected"."* Also update its
  Provenance (`:388-394`, "still holds exactly `0001` and `0002`") and name `0003`.
- `docs/COMPLIANCE-MAP.md` J-14 (`:50`) currently says: *"… ⚠️ **This protection is application-layer
  only.** There are no database triggers, no `REVOKE`, and no role separation: a raw driver connection
  can still `UPDATE` or `DELETE` a journal row … Never describe the journal as "DB-protected". **stk. 3
  reaches infrastructure** …"*
- Each must be rewritten to the §7 point-8 wording. J-14 stays partial until unit 2 lands.

## 8. Open questions and integration risks

1. **PG17 parity is unproven** until unit 1's push is green on the Postgres leg. Expected risk: low.
   Every feature used is documented for 17.
2. **Lane path boundary.** Unit 1 must edit files outside lane `o4`'s owned paths (LANES.md:55):
   - `db/migrations/`
   - `tests/signing/chain.test.ts`, `tests/receipt/store.test.ts`
   - `tests/db/migrate.test.ts`
   - `tests/compliance/{field-contract,saft-sufficiency}.test.ts`
   - `tests/support/`
   - `docs/*`, `src/contract/types.ts`

   R-2 allows this. Tell the driver in STATUS.md. Other lanes' future backfill migrations now need
   the explicit trigger dance (§1).
3. **Offline till on PGlite.** In-process PGlite is always superuser and owner. If the terminal ever
   runs PGlite against persistent production data, role separation (unit 2) cannot apply there.
   Triggers would be the ceiling, plus the signature chain for detection. Flag this for unit 2's
   question and for the offline-architecture item.
4. **Error-code choice** (`P0001` vs `42501`): a PLAN decision.
