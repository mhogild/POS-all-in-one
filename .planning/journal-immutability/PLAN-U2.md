# PLAN-U2 — O-4 unit 2: role separation (lane `o4`, U-O4-2)

**Phase:** plan · **Date:** 2026-10-01 · **Owner:** tech-lead · **Status:** FROZEN, build-ready.
**Inputs:** `PLAN.md` §0 AC-O4-7 and §3 (the design the human approved), D-185 (YES, plus the hard constraint),
D-186 (PGlite-till limit), U-O4-1 as merged on `origin/main` (`8e8771b`, migration `0003`, contract 1.7.0),
and the PGlite spike in §1.2 below.
**Supersedes `PLAN.md` §3 wherever the two differ.** The differences are listed in §10 (D-187…D-189).

> **Hard constraint (D-185, the human's):** no non-throwaway credential anywhere: not in code, docs, tests,
> defaults, examples or logs. The only passwords this unit introduces are **CI-only throwaway values** for the
> disposable `postgres:17` service container, spelled `ci-throwaway-*` so nobody can mistake them for real
> ones. That is the same status as today's `pos:pos`. Production credentials stay out of scope.

---

## 0. What this unit proves (spec-ref: AC-O4-7, split so each part can be falsified)

| AC | Statement | Legs |
|---|---|---|
| **7a** | The app connects as `pos_app`, which is not a superuser, not the owner, and not a member of the owner. It holds **exactly** the privilege matrix in §2, and nothing more. | PG: real login. PGlite: `SET ROLE` simulation (§6.2). |
| **7b** | As `pos_app`, UPDATE/DELETE/TRUNCATE (plain and CASCADE), upsert `DO UPDATE`, `SELECT … FOR UPDATE` and `LOCK TABLE` on each journal table are refused with `42501`, and the journal is unchanged afterwards. | both |
| **7c** | As `pos_app`, DDL tampering is refused with `42501`: `ALTER TABLE … DISABLE TRIGGER`, `DROP TRIGGER`, `DROP TABLE`, `CREATE RULE`, `CREATE OR REPLACE FUNCTION journal_refuse_mutation`, `CREATE TABLE`. So are `SET session_replication_role` and `SET event_triggers`. | both |
| **7d** | Every legitimate application write still succeeds as `pos_app`, and the **whole existing suite runs as `pos_app`** on the PG leg. | both (the suite: PG) |
| **7e** | The startup check refuses an owner-member or superuser connection. `migrate` refuses any connection whose `current_user` is not `pos_owner`. | PG only (named skip on PGlite) |
| **7f** | `SET ROLE pos_owner` and `SET SESSION AUTHORIZATION` are refused for the `pos_app` login. | PG only (named skip) |
| **7g** | The docs carry the §8 wording, which keeps Postgres deployments and PGlite tills separate (D-186). Nothing says "DB-protected" without the qualifier. | grep |

## 1. Sequence, spikes, branch

**Branch:** `lane/o4-u2-roles` off the latest `origin/main`, which already contains U-O4-1 (R-7, D-182 naming).
**Worktree:** `pos-worktrees/o4-u2`. **One unit, one coder.** No unit 0: no parallel unit shares the contract,
and §2–§5 freeze it.

### 1.1 Commit order (gated)

1. **Step 1 is the PG spike, pushed alone.** It contains `db/provision.ts`, the `package.json` script,
   `db/migrations/0004_role_grants.sql`, `src/db/role-check.ts` (only `assertMigrationConnection` + constants), the
   `db/migrate.ts` **CLI** changes (§4.3; *not* the `migrate()` call yet), and the workflow's provision and migrate
   steps (§5.1).
   - The **test step keeps `DATABASE_URL: postgres://pos:pos@…`** for this push only. The suite then runs as the
     bootstrap superuser, which resets and migrates through 0004 (whose block runs, because the roles exist), and
     stays green.
   - **Pass condition:** CI green on both legs, **and** the migrate step's log prints
     `migrate: current_user=pos_owner session_user=pos_migrator`. This retires the one thing PGlite cannot show:
     that `ALTER ROLE pos_migrator SET role = 'pos_owner'` takes effect at login on PG17.
   - **If that line does not appear, use fallback B:** drop the `ALTER ROLE … SET role` line and append
     `?options=-c%20role%3Dpos_owner` to every migrator URL in the workflow.
   - **If B fails too, STOP and escalate to tech-lead.** Do not invent a third mechanism.
   - Report the run id before step 2 starts.
2. **Step 2:** the app check, `createDb` options, the test-handle support, every test conversion, the new tests,
   and the workflow's test-step env flip to `pos_app` (§5.2).
3. **Step 3:** docs, comments, and the contract bump (§8).

### 1.2 Spike already run (PGlite 0.5.8, this phase, `SET ROLE` simulation over migrations 0001–0003 + §2.1)

```
roles + ALTER SCHEMA public OWNER TO pos_owner; SET ROLE pos_owner; migrate 0001-0003 + grants -> all EXECUTED;
  every relation owner = pos_owner (no ALTER … OWNER TO needed)
as pos_app: INSERT/UPDATE company EXECUTED; DELETE company 42501; counter INSERT, FOR UPDATE, UPDATE, upsert EXECUTED
  journal SELECT…FOR UPDATE 42501 ("permission denied for table journal_event")  <- FOR UPDATE needs UPDATE priv
  journal UPDATE / DELETE / TRUNCATE / upsert DO UPDATE 42501;  LOCK TABLE journal_event 42501
  ALTER TABLE … DISABLE TRIGGER 42501 "must be owner";  DROP TABLE / DROP TRIGGER / CREATE RULE 42501 "must be owner"
  CREATE OR REPLACE FUNCTION journal_refuse_mutation / CREATE FUNCTION / CREATE TABLE 42501 "permission denied for schema public"
  SET session_replication_role 42501;  SET event_triggers 42501 ("permission denied to set parameter")
  GRANT UPDATE ON journal_event TO pos_app -> no error (a WARNING) but has_table_privilege stays false; UPDATE still 42501
  UPDATE chain_segment SET seed_signature 42501; SET closed_at EXECUTED (column grant)
  UPDATE signing_key SET certificate_pem 42501;  UPDATE schema_migrations 42501;  TRUNCATE proj_* 42501; DELETE proj_* EXECUTED
  trigger with journal_refuse_mutation on a table pos_app may UPDATE, EXECUTE revoked from PUBLIC -> P0001 (the trigger FIRES)
  CREATE TEMP TABLE journal_event (shadow, own session only) EXECUTED  <- residual, §9
as pos_owner: DROP SCHEMA public CASCADE; CREATE SCHEMA public -> 42501 "permission denied for database" until
  GRANT CREATE ON DATABASE … TO pos_owner; then EXECUTED, new schema owned by pos_owner, no PUBLIC ACL
ALTER DEFAULT PRIVILEGES FOR ROLE pos_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC -> new fn proacl {pos_owner=X/pos_owner}
PGlite artifact: session_user stays the superuser `postgres`, so `SET ROLE pos_owner` FROM pos_app SUCCEEDS on PGlite.
  Anything that depends on the login (7e, 7f) is therefore PG-only.
```

**Answer to "does `pos_app` need EXECUTE on `journal_refuse_mutation`?" — No.** PostgreSQL checks EXECUTE on a
trigger function when the trigger is **created** (by the owner), not when it fires. That was spiked: the trigger
still fires and refuses with `P0001` for a role without EXECUTE. EXECUTE stays revoked from PUBLIC.

## 2. Grants

### 2.1 Frozen migration `db/migrations/0004_role_grants.sql`

The number is provisional; the driver renumbers at merge (R-2).

```sql
-- 0004_role_grants — SPEC O-4 unit 2 (U-O4-2), plan .planning/journal-immutability/PLAN-U2.md §2.
-- The application role pos_app gets exactly the privilege matrix below and nothing else. Every object
-- here is OWNED by pos_owner, because migrations run as pos_owner (PLAN-U2 §3), so pos_app cannot
-- ALTER, DISABLE TRIGGER, DROP or replace anything.
-- CONDITIONAL ON THE ROLES EXISTING. Roles are cluster-level and are created by `npm run provision`
-- (db/provision.ts), never by a migration. On PGlite, a single-user superuser with no pos_owner,
-- this file is a recorded no-op: role separation cannot apply there (D-186).
-- FAIL-CLOSED FOR NEW TABLES: no default table privileges are granted. A later migration that adds a
-- table must add its own GRANT block in this shape, plus an entry in PRIVILEGE_MATRIX
-- (tests/db/role-separation.test.ts), or the PG leg goes red.
-- No ALTER TABLE statement appears in this file (the applyAlters parsers stay untouched).
DO $grants$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN
        RAISE NOTICE '0004_role_grants: role pos_owner absent (PGlite single-user, D-186): no grants applied';
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN
        RAISE EXCEPTION '0004_role_grants: pos_owner exists but pos_app does not: run npm run provision first'
            USING ERRCODE = 'P0001';
    END IF;

    REVOKE ALL ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO pos_app;

    REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM PUBLIC;
    REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM pos_app;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

    GRANT SELECT, INSERT ON journal_event, journal_transaction, transaction_line,
                            transaction_payment, rendered_receipt TO pos_app;
    GRANT SELECT, INSERT, UPDATE ON company, location, cash_register, employee TO pos_app;
    GRANT SELECT, INSERT ON signing_key TO pos_app;
    GRANT UPDATE (valid_to) ON signing_key TO pos_app;
    GRANT SELECT, INSERT ON chain_segment TO pos_app;
    GRANT UPDATE (closed_at) ON chain_segment TO pos_app;
    GRANT SELECT, INSERT ON consecutive_number_counter TO pos_app;
    GRANT UPDATE (next_value) ON consecutive_number_counter TO pos_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON proj_register_day_totals, proj_tender_totals,
                                            proj_seller_totals TO pos_app;
    GRANT SELECT ON schema_migrations TO pos_app;

    ALTER DEFAULT PRIVILEGES FOR ROLE pos_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
END
$grants$;
```

Rules for the coder:
- Keep this file **exactly** as written, apart from the header comment's wording. Write no table-level default
  privileges and no `GRANT … ON ALL TABLES`.
- `schema_migrations` exists when 0004 runs, because `migrate()` creates it first.

### 2.2 The audit behind the matrix (`git grep` over `src/` and `db/` at `origin/main`)

| Table | `src/` code path(s) | `pos_app` gets | Withheld, and why |
|---|---|---|---|
| `journal_event` | INSERT `repository.ts:110` (ON CONFLICT DO NOTHING); SELECT `repository.ts:138,201`, `finalise.ts:1579` | SELECT, INSERT | UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN: append-only (§7.5). No `src` path locks journal rows (`FOR UPDATE` needs UPDATE, spiked) |
| `journal_transaction` | INSERT `repository.ts:382`; SELECT `repository.ts:434,446,482`, `correction.ts:429`, `project.ts:170,194,227`, `receipt/store.ts:220`, `signing/chain.ts:239,312` | SELECT, INSERT | same |
| `transaction_line` | INSERT `repository.ts:554`; SELECT `:584`, `correction.ts:430` | SELECT, INSERT | same |
| `transaction_payment` | INSERT `repository.ts:664`; SELECT `:702`, `project.ts:226` | SELECT, INSERT | same |
| `rendered_receipt` | INSERT `receipt/store.ts:110`; SELECT `:155,181` | SELECT, INSERT | same |
| `company`, `location`, `cash_register` | SELECT `finalise.ts:1298-1300`, `signing/chain.ts:241-242` | SELECT, INSERT, UPDATE | DELETE (D-180: journal FKs; least privilege). INSERT and UPDATE: master data is contract-mutable (§7.5 D-15 box) and test fixtures seed it as the app |
| `employee` | none in `src` (fixtures only) | SELECT, INSERT, UPDATE | DELETE, same reason |
| `signing_key` | SELECT `key-store.ts:182,213`, `chain.ts:243` | SELECT, INSERT, UPDATE **(valid_to) only** | DELETE; UPDATE of `certificate_pem`/`key_version`/`valid_from`. Rewriting a stored certificate would defeat AC-11 verification of old signatures |
| `chain_segment` | INSERT `finalise.ts:1757`; SELECT `finalise.ts:1348`, `chain.ts:240,319` | SELECT, INSERT, UPDATE **(closed_at) only** | DELETE (journal FK); UPDATE of `seed_signature`, which is a chain-tamper vector. `closed_at` is required by AC-11 (§7.5 D-15) |
| `consecutive_number_counter` | INSERT `counter-allocator.ts:72`, upsert `replay.ts:527`; SELECT … FOR UPDATE `:52`; UPDATE `:81` | SELECT, INSERT, UPDATE **(next_value) only** | DELETE: deleting the row would let the upsert restart numbering at 1, giving duplicate statutory numbers |
| `proj_register_day_totals`, `proj_tender_totals`, `proj_seller_totals` | upsert `project.ts:165,189,220`; SELECT `dump.ts:104,126,150` | SELECT, INSERT, UPDATE, DELETE | TRUNCATE (no caller). DELETE is kept: they are derived, disposable (§7.12), and a rebuild is DELETE + replay |
| `schema_migrations` | `db/migrate.ts` only, as owner | SELECT | everything else |
| sequences | **none exist** (0001 uses no SERIAL/IDENTITY; the counter is a table, by design) | none | the matrix test fails if one appears |
| functions | `journal_refuse_mutation()` (0003) | **no EXECUTE** | not needed at fire time (spiked §1.2) |
| schema `public` | n/a | USAGE | CREATE |

`ALTER DEFAULT PRIVILEGES FOR ROLE pos_owner` grants **no** table defaults (fail-closed). It only revokes the
PUBLIC EXECUTE that future functions would otherwise get. This entry is global, not `IN SCHEMA`, so it survives
the test reset's `DROP SCHEMA`.

## 3. Roles, provisioning, ownership

### 3.1 Roles (frozen)

| Role | Attributes | Purpose |
|---|---|---|
| `pos_owner` | `NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`; owns schema `public` and every object in it; `CREATE` on the database | owner of record; never logs in |
| `pos_migrator` | `LOGIN … INHERIT`, member of `pos_owner` `WITH INHERIT TRUE, SET TRUE`, and `ALTER ROLE pos_migrator SET role = 'pos_owner'` | the migration login. Its sessions start **as** `pos_owner`, so everything it creates is owned by `pos_owner`. It owns nothing itself |
| `pos_app` | `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`, no memberships | the application |

### 3.2 `db/provision.ts`, PG-only and frozen

CLI: `npm run provision` (`"provision": "tsx db/provision.ts"`). It reads `PROVISION_DATABASE_URL` (a superuser),
`POS_MIGRATOR_PASSWORD` and `POS_APP_PASSWORD`.

- **No defaults.** If any of the three is unset or empty, it exits 1 naming the variable, never its value.
- It uses a `pg.Client` directly (PG-only tooling; it does not go through `createDb`).
- **It refuses** if `SELECT rolsuper FROM pg_roles WHERE rolname = current_user` is false.
- **It refuses** if any relation in `public` is owned by a role other than `pos_owner`, listing the relation and
  owner names. Ownership transfer of an existing database is out of scope: no deployment exists (D-185).
- It then runs `PROVISION_ROLES_SQL`, which is exported for the PGlite simulation test.
- Passwords are set by `ALTER ROLE pos_migrator PASSWORD ${client.escapeLiteral(pw)}` (and the same for `pos_app`).
  They are never logged, and are never interpolated into an error message.
- It prints `provision: pos_owner, pos_migrator, pos_app ready on <current_database()>`.
- It is idempotent: running it twice is green.

```sql
-- PROVISION_ROLES_SQL (no passwords; idempotent; superuser)
DO $provision$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN CREATE ROLE pos_owner; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_migrator') THEN CREATE ROLE pos_migrator; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN CREATE ROLE pos_app; END IF;
END
$provision$;
ALTER ROLE pos_owner    NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
ALTER ROLE pos_migrator LOGIN   NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
ALTER ROLE pos_app      LOGIN   NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
GRANT pos_owner TO pos_migrator WITH INHERIT TRUE, SET TRUE;
ALTER ROLE pos_migrator SET role = 'pos_owner';
ALTER SCHEMA public OWNER TO pos_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO pos_app;
DO $db$
BEGIN
    EXECUTE pg_catalog.format('GRANT CREATE ON DATABASE %I TO pos_owner', pg_catalog.current_database());
END
$db$;
```

### 3.3 Ownership and the runner

- **No `ALTER TABLE … OWNER TO` anywhere.** Objects are owned by `pos_owner` because every migration session runs
  as `pos_owner`, through the login default in §3.1 (or fallback B, §1.1). The spike confirmed it: all 16
  relations and the function were owned by `pos_owner`.
- `schema_migrations` is created by `migrate()`'s bootstrap `CREATE TABLE IF NOT EXISTS`, inside the same
  `pos_owner` session, so `pos_owner` owns it and `pos_app` gets `SELECT` from 0004.
- **The test reset** (`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`) runs on the owner handle. `pos_owner`
  owns the schema and needs `CREATE` on the database (spiked). The recreated schema is owned by `pos_owner` with no
  PUBLIC ACL, and 0004 restores `pos_app`'s `USAGE`.
- The `GRANT CREATE ON DATABASE` exists for that reset. It is kept in the one provisioning script, so that what CI
  proves is what a deployment would run. The app never receives it.

## 4. Connection config and checks (frozen)

### 4.1 Environment variables

| Variable | Read by | CI value (throwaway) |
|---|---|---|
| `DATABASE_URL` | `createDb()` default: **the app** | `postgres://pos_app:ci-throwaway-app@localhost:5432/pos_test` |
| `MIGRATION_DATABASE_URL` | `db/migrate.ts` CLI only | `postgres://pos_migrator:ci-throwaway-migrator@localhost:5432/pos_test` |
| `PROVISION_DATABASE_URL`, `POS_MIGRATOR_PASSWORD`, `POS_APP_PASSWORD` | `db/provision.ts` only | `postgres://pos:pos@…/pos_test`, `ci-throwaway-migrator`, `ci-throwaway-app` |
| `OWNER_DATABASE_URL` | **tests only** (`tests/support/db-handles.ts`) | the migrator URL |
| `ADMIN_DATABASE_URL` | **tests only** (superuser: R-3's `CREATE DATABASE`, AC-O4-2's `replica`, the 7e superuser refusal) | `postgres://pos:pos@…/pos_test` |

A test in §6.2 asserts that `src/` and `db/` never mention `OWNER_DATABASE_URL` or `ADMIN_DATABASE_URL`.

### 4.2 `src/db/role-check.ts` (new) and `src/db/port.ts`

```ts
export const OWNER_ROLE = 'pos_owner'; export const MIGRATOR_LOGIN = 'pos_migrator'; export const APP_ROLE = 'pos_app';
export const PGLITE_VERSION_PATTERN = /\(PGlite \d/;
export interface AppConnectionFacts { currentUser: string; sessionUser: string; currentIsSuperuser: boolean;
  sessionIsSuperuser: boolean; currentOwnsSchema: boolean; sessionOwnsSchema: boolean; journalWritable: boolean }
export type AppConnectionVerdict = { ok: true } | { ok: false; rule: 'superuser' | 'schema-owner' | 'journal-writable' | 'no-public-schema'; detail: string };
export function appConnectionVerdict(facts: AppConnectionFacts | undefined): AppConnectionVerdict; // pure
export class AppConnectionRefusedError extends Error { readonly rule: string }        // message names users + rule, never a URL
export async function assertAppConnection(db: Db): Promise<void>;
export class MigrationConnectionRefusedError extends Error {}
export async function assertMigrationConnection(db: Db): Promise<{ currentUser: string; sessionUser: string; pglite: boolean }>;
```

**The app check, frozen SQL.** `$1` is `[...JOURNAL_TABLES]`, imported from `src/journal/append-only.ts`.

```sql
SELECT current_user::text AS current_user_name, session_user::text AS session_user_name,
       (SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = current_user) AS current_is_superuser,
       (SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = session_user) AS session_is_superuser,
       pg_catalog.pg_has_role(current_user, n.nspowner, 'MEMBER') AS current_owns_schema,
       pg_catalog.pg_has_role(session_user, n.nspowner, 'MEMBER') AS session_owns_schema,
       EXISTS (SELECT 1 FROM pg_catalog.pg_class c
                WHERE c.relnamespace = n.oid AND c.relname = ANY($1::text[])
                  AND (pg_catalog.pg_has_role(session_user, c.relowner, 'MEMBER')
                       OR pg_catalog.has_table_privilege(current_user, c.oid, 'UPDATE, DELETE, TRUNCATE, TRIGGER')
                       OR pg_catalog.has_any_column_privilege(current_user, c.oid, 'UPDATE'))) AS journal_writable
  FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public'
```

**Refusal rules,** applied in this order:
1. No row → `no-public-schema`.
2. `current_is_superuser OR session_is_superuser` → `superuser`.
3. `current_owns_schema OR session_owns_schema` → `schema-owner`. This means "is, or is a member of, the owner of
   `public`" (`pg_owner` after provisioning). It works on an unmigrated database too.
4. `journal_writable` → `journal-writable`. This catches owning a journal table, or holding a mis-granted
   privilege on one.

The check is a misconfiguration rail; the grants are the boundary. Say so in the doc comment.

**`createDb` signature (additive; the `Db`/`DbDriver` interfaces are NOT widened):**

```ts
export interface CreateDbOptions { readonly purpose?: 'app' | 'admin' }
export async function createDb(url: string | undefined = process.env['DATABASE_URL'], options: CreateDbOptions = {}): Promise<DbDriver>
```

- **Postgres branch:** build the driver. If `purpose` is not `'admin'` (the default is `'app'`), dynamically import
  `./role-check` and `await assertAppConnection(driver)`. On refusal, `await driver.close()`, then rethrow.
- **PGlite branch:** **no check, by construction.** The PGlite driver is in-process and single-user, and that user
  is a superuser, so the check could only ever refuse. This is the stated temporary control of D-186, not an
  oversight. The decision is made by the **driver branch**, not by an environment read and not by `version()`.
- `'admin'` is for `db/migrate.ts`, `tests/support/db-handles.ts`'s owner and admin handles, and nothing in `src/`.
- `src/db/postgres.ts` gets a doc-comment change only.

### 4.3 `db/migrate.ts`

- **CLI.**
  - `const url = process.env['MIGRATION_DATABASE_URL']`.
  - If `url` is empty and `DATABASE_URL` is set, exit 1:
    `migrate reads MIGRATION_DATABASE_URL; DATABASE_URL is the application's (pos_app) and cannot migrate`.
  - Otherwise `createDb(url ?? '', { purpose: 'admin' })`. An empty string selects PGlite; do **not** pass
    `undefined`, which would fall back to `DATABASE_URL`.
  - Print `migrate: current_user=<x> session_user=<y>` (or `migrate: PGlite (single-user)`) before applying.
  - Update the header comment's CLI lines.
- **`migrate(db, dir)`** first calls `assertMigrationConnection(db)` (step 2). That runs
  `SELECT pg_catalog.version() AS version, current_user::text AS cu, session_user::text AS su`:
  - If `version` matches `PGLITE_VERSION_PATTERN`, allow it (single-user, D-186).
  - Otherwise require `cu === 'pos_owner'`, or throw
    `MigrationConnectionRefusedError("migrations run as pos_owner (log in as pos_migrator); this connection is current_user=<cu>")`.
  - This refuses `pos_app`, a superuser, an unprovisioned server, and a migrator whose login default failed.
  - `version()` is safe here: a server cannot be a PGlite build. The schema-qualification rule (N-3) still applies.

## 5. CI (`.github/workflows/ci.yml`)

### 5.1 The Leg 2 block after this unit (replaces the current two Leg 2 steps)

```yaml
      # Leg 2 — real Postgres 17 with O-4 unit 2's role split (PLAN-U2 §3-§5). Every password below is a
      # CI-ONLY THROWAWAY for this disposable service container, exactly like `pos:pos` (D-185). None of
      # them is, or may ever become, a real credential. The bootstrap superuser `pos` provisions only.
      - name: Provision roles on Postgres 17
        run: npm run provision
        env:
          PROVISION_DATABASE_URL: postgres://pos:pos@localhost:5432/pos_test
          POS_MIGRATOR_PASSWORD: ci-throwaway-migrator
          POS_APP_PASSWORD: ci-throwaway-app

      - name: Migrate on Postgres 17 (as pos_migrator -> pos_owner)
        run: npm run migrate
        env:
          MIGRATION_DATABASE_URL: postgres://pos_migrator:ci-throwaway-migrator@localhost:5432/pos_test

      - name: Test on Postgres 17 (as pos_app)
        run: npm test
        env:
          DATABASE_URL: postgres://pos_app:ci-throwaway-app@localhost:5432/pos_test
          OWNER_DATABASE_URL: postgres://pos_migrator:ci-throwaway-migrator@localhost:5432/pos_test
          ADMIN_DATABASE_URL: postgres://pos:pos@localhost:5432/pos_test
```

The `services.postgres` block and Leg 1 (PGlite, no env) are **unchanged**. The header comment gains one line
naming PLAN-U2.

### 5.2 Step 1 vs step 2

In step 1 the test step's env is just `DATABASE_URL: postgres://pos:pos@localhost:5432/pos_test`, as today. Step 2
replaces it with the block above.

## 6. Tests

### 6.1 Test handles: `tests/support/db-handles.ts` (new, frozen API)

```ts
export const IS_POSTGRES_LEG: boolean;                 // (process.env.DATABASE_URL ?? '') !== ''
export interface TestHandles { readonly app: DbDriver; readonly owner: DbDriver; readonly admin: DbDriver }
export async function openTestHandles(): Promise<TestHandles>;
export async function freshTestDb(): Promise<TestHandles>;   // owner+admin, resetPublicSchema(owner), migrate(owner), THEN app
export function ownerFor(db: Db): Db;
export function adminFor(db: Db): Db;
export async function closeTestHandles(): Promise<void>;     // closes every handle it opened; idempotent
```

- **PGlite leg.** `openTestHandles` makes **one** PGlite driver, and `app === owner === admin`. That is the
  single-user limit (D-186), stated in the doc comment.
- **PG leg.**
  - `app = createDb(DATABASE_URL)`, so the 7e check runs on every app handle.
  - `owner = createDb(OWNER_DATABASE_URL, { purpose: 'admin' })` and
    `admin = createDb(ADMIN_DATABASE_URL, { purpose: 'admin' })`.
  - If `OWNER_DATABASE_URL` or `ADMIN_DATABASE_URL` is unset, **throw** with the variable's name. Never fall back
    to the app URL (see §4.3 on `undefined`).
- **Registry.** A `WeakMap` keyed by the app driver.
  - `ownerFor`/`adminFor` on an unregistered handle return the handle itself on PGlite and **throw** on PG.
  - Transaction (`tx`) handles are never registered: tamper and reset code takes the top-level handle.
- **Mechanical rules for every test file.** After the change, `git grep -n "createDb(" tests` matches only
  `tests/support/db-handles.ts`, `tests/support/reset-schema.test.ts` and `tests/db/role-separation.test.ts`.
  - Each `resetPublicSchema(x)` / `migrate(x)` takes the owner handle.
  - Each `createDb()` + reset + migrate becomes `freshTestDb()`, using `.app`.

### 6.2 New `tests/db/role-separation.test.ts` (AC-O4-7)

**Setup per leg:**
- **PG leg.** `migratedDb()` gives the seeded `pos_app` handle, and `ownerFor` / `adminFor` give the others.
- **PGlite leg, the "SET ROLE simulation".**
  1. Open a fresh `createDb()`.
  2. Run `PROVISION_ROLES_SQL` **twice** (this proves idempotence).
  3. `SET ROLE pos_owner`, then `migrate(db)` (0004's block runs), then `SET ROLE pos_app`.
  4. `seed(db)` as `pos_app`.

  The describe title states that `session_user` stays the superuser.

**Both legs:**
- **Exact privilege matrix (7a).**
  - A `PRIVILEGE_MATRIX` constant transcribes §2.2: table-level privileges, plus `updateColumns` for
    `signing_key` (`valid_to`), `chain_segment` (`closed_at`) and `consecutive_number_counter` (`next_value`).
  - For every `public` relation with relkind `r,p,v,m,S,f`, assert that the set of `has_table_privilege('pos_app',
    oid, p)` over `SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN` equals the matrix.
  - Assert that the set of columns with `has_column_privilege(…,'UPDATE')` equals `updateColumns`, or all columns
    when the table has table-level UPDATE.
  - Assert that the set of relations equals the matrix keys. A new table without a decision goes red.
  - Assert `has_function_privilege('pos_app', oid, 'EXECUTE') = false` for every function in `public`, and
    `has_schema_privilege('pos_app','public','CREATE') = false`.
  - Assert the role attributes in §3.1 and `pg_has_role('pos_app','pos_owner','MEMBER') = false`.
- **7b.** For each `JOURNAL_TABLES` entry, try:
  - UPDATE 1-row, DELETE 1-row, `TRUNCATE`, `TRUNCATE … CASCADE`, and upsert `DO UPDATE` on the PK, each expecting
    `42501`;
  - `SELECT pk FROM t FOR UPDATE` and `LOCK TABLE t IN ACCESS EXCLUSIVE MODE` inside `app.transaction`, each
    expecting `42501`.

  After every case, the counts and a content digest of all five tables are unchanged. Read them as the app; it
  has SELECT.
- **7c.** Expect `42501` for each of these:
  - `ALTER TABLE journal_event DISABLE TRIGGER journal_event_append_only_row`
  - `DROP TRIGGER journal_event_append_only_stmt ON journal_event`
  - `DROP TABLE rendered_receipt`
  - `CREATE RULE r AS ON DELETE TO journal_event DO INSTEAD NOTHING`
  - `CREATE OR REPLACE FUNCTION journal_refuse_mutation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NULL; END$$`
  - `CREATE TABLE x (i int)`
  - `SET session_replication_role = replica`, and `SET event_triggers = off`
  - `DELETE FROM company`
  - `UPDATE chain_segment SET seed_signature = 'x'`
  - `UPDATE signing_key SET certificate_pem = 'x'`
  - `UPDATE schema_migrations SET checksum = 'x'`
  - `TRUNCATE proj_tender_totals`
  - `DELETE FROM consecutive_number_counter`

  **And:** `GRANT UPDATE ON journal_event TO pos_app` does not throw, but `has_table_privilege` stays false and the
  UPDATE is still `42501`. This pins the WARNING-not-error behaviour seen in the spike.

  Afterwards, the trigger inventory still matches AC-O4-4 (reuse the query from `db-immutability.test.ts`).
- **7d.** All of these succeed as `pos_app`:
  - the full graph insert (event, transaction, line, payment, receipt);
  - a duplicate with `ON CONFLICT DO NOTHING` (0 rows);
  - counter INSERT, then `SELECT … FOR UPDATE`, then `UPDATE … RETURNING`, then the `replay.ts` upsert;
  - `UPDATE chain_segment SET closed_at`;
  - `UPDATE signing_key SET valid_to`;
  - `UPDATE company SET name`;
  - a projection upsert, then `DELETE FROM proj_tender_totals`;
  - `SELECT count(*) FROM schema_migrations`.
- **Pure.** `appConnectionVerdict` with one fixture per rule, plus `ok`.
- **Guard.** No file under `src/` or `db/` contains `OWNER_DATABASE_URL` or `ADMIN_DATABASE_URL`.

**PG leg only.** Use `describe.skipIf(!IS_POSTGRES_LEG)` with the reason
`"needs a real login; PGlite has one superuser session (D-186)"`:
- **7e.**
  - `createDb(OWNER_DATABASE_URL)` rejects `AppConnectionRefusedError` with rule `schema-owner`.
  - `createDb(ADMIN_DATABASE_URL)` rejects with rule `superuser`.
  - `createDb(DATABASE_URL)` resolves. `current_user` and `session_user` are both `pos_app`.
  - `migrate(app)` rejects `MigrationConnectionRefusedError`, and `schema_migrations` is unchanged (read as owner).
  - On the owner handle, `current_user = pos_owner` and `session_user = pos_migrator`.
- **7f.** For the app, `SET ROLE pos_owner` and `SET SESSION AUTHORIZATION pos` both give `42501`.
- Print one line, as R-3 does:
  `AC-O4-7 (Postgres 17): pos_app refused <n>/<n>, legitimate <m>/<m>, startup check refused owner+superuser`.

**PGlite leg only:** one test titled
`"PGlite is single-user: createDb() applies no role check and the connection is a superuser (D-186 temporary control)"`.
It asserts that `createDb()` resolves and that `rolsuper` is true. It states the limit; it does not hide it.

### 6.3 Changes to existing tests

| File | Change |
|---|---|
| `tests/journal/helpers.ts` | `migratedDb()` → `const { app } = await freshTestDb(); await seed(app); return app;`. `closeAll()` → `closeTestHandles()`. Seeding as the app is covered by the matrix |
| `tests/support/journal-tamper.ts` | Signature becomes `asOwnerWithJournalTriggersDisabled<T>(db: Db, table: JournalTable, fn: (owner: Db) => Promise<T>)`. It resolves `ownerFor(db)` and runs the ALTERs **and** passes that handle to `fn`. Doc: the owner is `pos_owner` on PG and the single superuser on PGlite |
| `tests/journal/db-immutability.test.ts` | **Trigger matrix + `ATTEMPTS` reuse:** run on `ownerFor(db)`, since the triggers are the layer that stops a principal holding the privilege; still `P0001`. **AC-O4-3 controls:** INSERT / `DO NOTHING` / non-journal writes on the app; `SELECT … FOR UPDATE` on journal tables on `ownerFor(db)` (the app's `42501` is pinned in 7b). **AC-O4-2:** on `adminFor(db)`, because `replica` needs a superuser, and on PG the owner is not one. **Row-trigger-alone + AC-O4-5:** on the owner. The AC-O4-5 title becomes `"LIMIT: the table owner (pos_owner, via the migration login) can disable the triggers — the app role cannot (AC-O4-7); on PGlite every connection is the owner (D-186)"`. **Inventory:** unchanged |
| `tests/journal/append-only.test.ts` (flipped test, `:230`) | The raw app handle expects `code === (IS_POSTGRES_LEG ? '42501' : 'P0001')`, and it is not a `JournalMutationError`. Add the same UPDATE on `ownerFor(raw)`, expecting `P0001` on both legs. Rename to `"…and the database refuses it too — privilege (42501) for the app role, trigger (P0001) for the owner"` |
| `tests/signing/chain.test.ts:247,270`, `tests/receipt/store.test.ts:619` | The callback uses the passed `owner` handle |
| `tests/db/migrate.test.ts` | `openTestHandles()`, with every query, reset and migrate on `owner`. The version lists gain `{ version: '0004_role_grants', … }`, and the count goes 3n → 4n |
| `tests/db/migration-0002.test.ts` | All on `owner` (it migrates in pieces, so seeds before 0004 grants exist) |
| `tests/support/reset-schema.test.ts` | "identifies the leg" stays on `createDb()` (the app). **N-3** moves to the owner handle, because `CREATE FUNCTION public.version()` needs CREATE. **R-3** uses `ADMIN_DATABASE_URL` for `admin` and derives `prodDb`'s URL from it |
| `tests/acceptance/authority-script.test.ts`, `replay.test.ts` (`:987,1427,1442,1791`), `tests/core/correction-replay.test.ts`, `finalise-fixture.ts`, `spike-sign-in-transaction.test.ts`, `tests/numbering/counter-allocator.test.ts`, `tests/receipt/fixture.ts`, `tests/signing/chain.test.ts`, `signing-port.test.ts` | The mechanical rules in §6.1 |
| `tests/support/reset-schema.ts` | Doc comment only: the reset runs on the owner handle, and the "GRANTs are O-4's residue" sentence is replaced by the §8 wording |
| `vitest.config.ts` | Comment: the three test env vars |

The compliance parsers (`field-contract`, `saft-sufficiency`) need **no** change, because 0004 has no
`ALTER TABLE` and no `CREATE TABLE`. `field-contract.test.ts:584` requires `docs/ERD.md` to name
`db/migrations/0004_role_grants.sql` (§8).

## 7. Source edits in-lane

`src/journal/append-only.ts` changes **comments only**; the `KNOWN_LIMITS` strings stay unchanged (J-7
precedent).
- At `:44`, `:56-66` and `:92`, the "unit 2" sentences become the §8 wording: closed for the app role on Postgres
  by U-O4-2, and still open on PGlite (D-186).
- Layer 4 in "THE THREE LAYERS" gains "plus, on Postgres, the role split (0004)".

## 8. Docs and contract

**Contract → 1.8.0** (provisional; the driver renumbers at merge). Three things are caller-visible:
- `createDb(url)` now **throws** `AppConnectionRefusedError` for an owner or superuser URL on Postgres.
- `migrate()` throws `MigrationConnectionRefusedError` unless `current_user = pos_owner` on Postgres.
- The env contract splits into `DATABASE_URL` / `MIGRATION_DATABASE_URL` / provisioning.

`Db`/`DbDriver` are unchanged.

**The wording after U-O4-2 (D-186).** Use it in every doc and comment, and never say "DB-protected" without it:

> **Postgres (CI today; any future server deployment):** the application connects as `pos_app`, which holds only
> `SELECT, INSERT` on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by privilege (`42501`) before
> the `ENABLE ALWAYS` triggers (migration `0003`, `P0001`) are reached. Those triggers refuse every principal that
> does hold the privilege. `pos_app` is neither owner nor superuser, so it cannot disable or drop the triggers,
> replace the function, drop the tables or set `session_replication_role`, and the app refuses to start as the
> owner or a superuser. **Still able to bypass:** the owner role `pos_owner` (through the migration login) and any
> superuser. That is credential custody and operations (bogføringsloven § 15 nr. 1–2), not a database setting.
> **PGlite offline tills:** the database is single-user and that user is a superuser, so role separation cannot
> apply. The control there is the O-4 triggers plus **detection** by the signature chain and receipt digest. That
> is a stated temporary control (D-186), not prevention. O-4 on the till is "partially closed by a temporary
> control", never "closed", until item 13 and the Danish-advisor question (with U15) answer it.

| File | Edit |
|---|---|
| `docs/CONTRACT.md` | Header `**Version 1.8.0**`, plus a `**Changed in 1.8.0** (O-4 unit 2, migration 0004)` entry listing the three caller-visible changes, the roles, the matrix (link §2.2) and the residue. **§7.5:** replace the "Superseded … unit 1" box with a dated box in the wording above, and keep both history sentences. Add the **new-table rule** (a GRANT block in 0004's shape plus a `PRIVILEGE_MATRIX` entry, fail-closed) beside the backfill rule. Note that a backfill migration still runs as `pos_owner`, so the by-name trigger pair is unchanged. **Two-driver section (`:1353`):** the env table from §4.1 |
| `src/contract/types.ts:308` | `CONTRACT_VERSION = '1.8.0'` |
| `docs/ERD.md` §6 (`:378-383`) | The wording above. Drop "no GRANTs and no role separation" for Postgres and keep it for PGlite. Provenance: "`db/migrations/` holds `0001`–`0004`; `0004` adds no table or column, only grants". Name `db/migrations/0004_role_grants.sql` |
| `docs/COMPLIANCE-MAP.md` J-14 (`:50`) and the footer (`:233-234`) | The wording above. J-14 **stays partial**: owner/superuser custody is operational, and the till is a temporary control (D-186) |
| `docs/ARCHITECTURE.md` (`:42`, `:150`) | The wording above, plus a short "Database roles" paragraph covering the three roles, the env vars, and provision → migrate → app |
| `README.md` (`:21`, `:103`) | Line 21 gets the O-4 status in the wording above. Line 103 gets the Postgres run recipe with the three steps; its example URL keeps the `user:pass` **placeholders** and holds no real-looking secret |

## 9. Residual risk (stated, not fixed here)

- A holder of the `pos_owner` (migrator) credential or a superuser credential can bypass everything. That is
  operational.
- On PGlite tills the triggers are the ceiling (D-186).
- `pos_app` can create **TEMP** tables (PUBLIC's default `TEMPORARY` on the database). A temp `journal_event`
  shadows the real one **for that session only** (spiked). It cannot touch the record, so this is a self-inflicted
  read confusion, not tamper. It is left as is, because revoking it is a deployment-hardening call.
- `CONNECT` stays granted to PUBLIC.
- Backups, restores and the host OS are out of scope.

## 10. Definition of Ready (tech-lead verifies before assigning)

| Item | Holds? | Evidence |
|---|---|---|
| Testable ACs | ✅ | §0 7a–7g. Each is a named assertion in §6.2 or a doc grep |
| Four risks | ✅ | **Value:** § 64 stk. 3 / M1 exit (D-108). **Usability:** n/a. **Feasibility:** PGlite spike §1.2; the PG17 login mechanics are retired by step 1's CI push *before* step 2 is written. **Viability:** no dependency, no cost |
| Out of scope stated | ✅ | Production credentials and deployment provisioning (D-185), ownership transfer of an existing database (§3.2 refuses it), event triggers (D-179), TEMP/CONNECT hardening (§9) |
| RESEARCH + PLAN reviewed | ✅ | RESEARCH reviewed (D-181); this file reviewed and approved by the lane lead 2026-10-01 (D-187…D-189) |
| Integration-risk spike | ✅ / ⏳ | Privilege semantics: spiked (§1.2). `ALTER ROLE … SET role` at PG17 login: **scheduled as step 1**, gating step 2, with fallback B frozen |
| Contract stub | ✅ | §2.1 SQL, §3.2 SQL, §4.2 API + SQL, §6.1 API, §5.1 YAML are all frozen. Single unit |
| §1 tripwire | ✅ | Permissions and auth config are in scope **by the human's answer** (D-185). No non-throwaway credential exists in any frozen text above |

**Assertion:** U-O4-2 is Ready once the lane lead has reviewed this file.

## 11. Definition of Done

- **Locally (PGlite):** `npm run check` and `npm run lint:append-only` are green. The PGlite simulation in §6.2
  passes.
- **CI:** both legs green, with step 1's run id (the spike) and the final head's run id reported. The PG leg's log
  shows the `migrate: current_user=pos_owner session_user=pos_migrator` line and the `AC-O4-7 (Postgres 17): …`
  line.
- **Review:** an independent `agent-team:code-reviewer` reviews the diff, with its §1 tripwire explicitly checking
  that:
  - every password literal matches `ci-throwaway-*` or the existing `pos:pos`, and appears in the workflow only;
  - no password reaches a log line or an error message;
  - `provision.ts` has no defaults;
  - nothing in `src/` reads a test-only variable;
  - 0004 matches §2.1 byte-for-byte below its header.
- **Verifier smoke**, independent of the suite:
  1. A scratchpad `tsx` script runs the §6.2 PGlite simulation by hand and prints `REFUSED code` /
     `EXECUTED` per attempt (7b, 7c, 7d).
  2. Then `gh run view <id> --log` for the PG-leg lines above.
  3. Then the four docs plus the README are read, and the repo is grepped for an unqualified "DB-protected".

  **Pass:** 0 forbidden statements executed, every legitimate one executed, and both CI lines present.
- **Merge:** STATUS.md shows READY TO MERGE with the head sha, both run ids, and the review and verify verdicts.
- *(Superseded 2026-10-04 by the driver: O-4 stays OPEN, J-14 partial, never "closed".)* **Then (driver):** the CLAUDE.md O-4 bullet and ROADMAP take the §8 wording. O-4 is **closed for Postgres
  deployments and partially closed by a temporary control on PGlite tills**, never simply "closed".

## 12. Files

**New:**
- `db/provision.ts`
- `db/migrations/0004_role_grants.sql`
- `src/db/role-check.ts`
- `tests/support/db-handles.ts`
- `tests/db/role-separation.test.ts`

**Edited, in-lane:**
- `src/journal/append-only.ts` (comments only)
- `tests/journal/helpers.ts`, `tests/journal/db-immutability.test.ts`, `tests/journal/append-only.test.ts`
- `.planning/journal-immutability/**`

**Outside o4's owned paths (for the driver, R-2):**
- `db/migrate.ts`, `db/provision.ts`, `db/migrations/0004_role_grants.sql`
- `src/db/port.ts`, `src/db/postgres.ts` (comment), `src/db/role-check.ts`, `src/contract/types.ts`
- `package.json` (one script; no dependency change, so `package-lock.json` is untouched)
- `.github/workflows/ci.yml`, `vitest.config.ts`
- `tests/support/db-handles.ts`, `tests/support/journal-tamper.ts`, `tests/support/reset-schema.ts`,
  `tests/support/reset-schema.test.ts`
- `tests/db/migrate.test.ts`, `tests/db/migration-0002.test.ts`, `tests/db/role-separation.test.ts`
- `tests/acceptance/authority-script.test.ts`, `tests/acceptance/replay.test.ts`
- `tests/core/correction-replay.test.ts`, `tests/core/finalise-fixture.ts`,
  `tests/core/spike-sign-in-transaction.test.ts`
- `tests/numbering/counter-allocator.test.ts`
- `tests/receipt/fixture.ts`, `tests/receipt/store.test.ts`
- `tests/signing/chain.test.ts`, `tests/signing/signing-port.test.ts`
- `docs/CONTRACT.md`, `docs/ERD.md`, `docs/COMPLIANCE-MAP.md`, `docs/ARCHITECTURE.md`, `README.md`

**At merge:** renumber `0004` and `1.8.0`. Each is named in the migration filename, `migrate.test.ts` (list and
count), `ERD.md`, the CONTRACT header and changelog, and `types.ts`.

**Other lanes (catalogue, saft):** after this merges, **every new table** needs, in its own migration, a
`DO $grants$ … IF NOT EXISTS pos_owner THEN RETURN …` block granting `pos_app` its privileges, plus a
`PRIVILEGE_MATRIX` entry. Without both, the PG leg goes red, which is fail-closed by design. Their migrations run
as `pos_owner`, so the 0003 backfill rule is unchanged.

## 13. Judgement calls (lane lead: log as D-187…D-189; the range ends at D-189)

| # | Decision | Why | Alternative not taken | Reversal cost | Confidence |
|---|---|---|---|---|---|
| **D-187** | **Provisioning, ownership and migration identity.** Roles are created by a PG-only, idempotent `db/provision.ts` run by a superuser. Passwords come from env, with no defaults and no logging. Grants live in the numbered migration `0004`, conditional on `pos_owner` existing: a no-op on PGlite, and it raises if `pos_owner` exists without `pos_app`. Ownership comes from a `pos_migrator` login whose sessions start as `pos_owner` (`ALTER ROLE … SET role`), not from `ALTER … OWNER TO`. `pos_owner` gets `CREATE` on the database for the test reset. Provisioning refuses a database with foreign-owned relations. **Spike gate:** step 1's CI push, with fallback B (`options=-c role=pos_owner`), then a stop | Roles are cluster-level and need a superuser, which a migration must never require. Grants must follow `DROP SCHEMA` resets and future tables, so they belong in the versioned schema history. A login default keeps the runner free of role-specific SQL and makes every tool that logs in as the migrator create correctly owned objects | Roles inside a migration (needs CREATEROLE at migrate time); grants in a PG-only script (lost on every test reset); `ALTER TABLE … OWNER TO` after the fact (drift-prone); `SET LOCAL ROLE` in the runner (PG-specific code in a runner shared with PGlite, and the reset's schema would be owned by the login) | moderate (CI provisioning plus one migration) | high on semantics (spiked); medium-high on the PG17 login default until step 1 is green |
| **D-188** | **The privilege matrix is code-audited, with column-scoped UPDATEs and fail-closed defaults.** As §2.2. This **amends PLAN §3.2** in four places: (1) no DELETE on the counter or `chain_segment`; (2) UPDATE only on `signing_key(valid_to)`, `chain_segment(closed_at)` and `consecutive_number_counter(next_value)`; (3) `ALTER DEFAULT PRIVILEGES` grants **no** table defaults (PLAN §3.2 said it would "mirror the grants", which would open future journal tables), and it only revokes PUBLIC EXECUTE on functions; (4) no EXECUTE on the trigger function (spiked as unnecessary). Consequence: the app cannot `SELECT … FOR UPDATE` journal rows. No `src` path does, so AC-O4-3's journal `FOR UPDATE` control moves to the owner handle and the app's `42501` is pinned | Least privilege, where each withheld privilege names a concrete tamper vector: counter reset leads to duplicate numbers, seed or certificate rewrite defeats the chain or AC-11. An exact-matrix test makes every future grant a reviewed diff | PLAN §3.2 as written; table-wide UPDATE on the three; default grants for convenience | cheap (one migration plus the matrix constant) | high |
| **D-189** | **Connection checks, test identities and the contract bump.** `createDb(url, { purpose })`, where `'app'` (the default) runs the startup check **on the Postgres driver only**. PGlite is exempt by driver branch, as the stated D-186 control. The check refuses superuser (current or session), membership in the `public` owner (current or session), and any journal-writable privilege. `migrate()` refuses unless `current_user = pos_owner` (PGlite allowed). The env split is `DATABASE_URL` / `MIGRATION_DATABASE_URL`, plus the test-only `OWNER_DATABASE_URL` and `ADMIN_DATABASE_URL`; the superuser handle is needed for R-3's `CREATE DATABASE`, AC-O4-2's `replica` and the 7e refusal. The whole suite runs as `pos_app` on PG. AC-O4-7's matrix also runs on PGlite through a `SET ROLE` simulation, and login-only checks are named skips. **Contract 1.8.0** (provisional) | The check catches misconfiguration at the earliest point. Deciding by driver branch avoids the R-3 env-guess trap. Running the full suite as the app is the strongest 7d evidence. The simulation gives local, pre-CI coverage of the grant semantics. `createDb` and `migrate` behaviour change for callers, so the bump is a minor one | A check in `postgres.ts` (it could not tell app from tooling); a version-string PGlite exemption; one shared owner/superuser test URL (the owner is not a superuser on PG); no bump | cheap | high |

## 14. Build amendments (recorded by the lane lead, 2026-10-01; o4's D-range is exhausted, per D-189)

These are the coder's deviations at `a2dde5b`. None of them changes a frozen piece. The code-reviewer judged all six defensible.

| # | Amendment | Why | Judgement call? |
|---|---|---|---|
| A-1 | Step 1 already added `0004` to the version lists in `migrate.test.ts` / `migration-0002.test.ts` and named it in the ERD provenance | The suite is red the moment the file exists | no (mechanical) |
| A-2 | The `migrate` CLI calls `assertMigrationConnection` in step 1 to print its identity line. Both CLIs print errors only after redacting URLs and passwords | Step 1's spike needed the line; redaction serves D-185 | no |
| A-3 | `append-only.test.ts` "allows … FOR UPDATE" and the AC-O4-3 `FOR UPDATE` control in `db-immutability.test.ts` now run on `ownerFor(raw)`. The app's `42501` on journal `FOR UPDATE` is pinned in 7b | Consequence of D-188: `FOR UPDATE` needs UPDATE privilege, and no `src` path locks journal rows. **Reversal:** grant row-locking some other way if a future path needs it (cheap) | **yes**, confidence high |
| A-4 | The COMPLIANCE-MAP J-14 cell uses a variant of the §8 wording: role names unquoted, and the item-13/U15 clause reworded. The full §8 wording stays in the J-14 footer and in every other doc | `field-contract.test.ts` treats every backticked name in that cell as a schema object | **yes**, confidence high; the fix round repairs the garbled punctuation |
| A-5 | CONTRACT §8.1's env table names the logins, not the CI values | D-185: no password literals outside `ci.yml` | no |
| A-6 | The PGlite simulation seeds the full graph as `pos_app` in setup, and 7d asserts it landed | Exercises the app's INSERT grants on the seed itself | no |
| A-7 | **Fix round (review finding 2):** `role-separation.test.ts` also asserts `pos_app` has **no role memberships at all** (`pg_auth_members`) and no `CREATE` on the database. The guard test rejects `purpose: 'admin'` under `src/` | A stray grant to NOINHERIT `pos_app` would be invisible to `has_table_privilege` and the startup check. Database `CREATE` would allow schema shadowing. The frozen startup-check SQL is unchanged | **yes**, confidence high |
