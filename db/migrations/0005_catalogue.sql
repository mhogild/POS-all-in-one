-- ============================================================================
-- 0005_catalogue.sql — item 3 (menu & catalogue), build unit U-C1.
--
-- Frozen contract: `.planning/menu-catalogue/PLAN.md` §2.1, transcribed here.
--
-- NUMBERED `0005` AT MERGE (LANES R-2, D-164, D-167). Drafted as `0003`; lane `o4` merged first
-- with `0003_journal_immutability` and `0004_role_grants`, so this file was renumbered to sort AFTER
-- 0004 (whose `REVOKE ALL ON ALL TABLES ... FROM pos_app` would otherwise wipe the grants below).
-- Any further renumber touches EVERY one of these sites, and nothing else:
--   1. this file's name and line 2 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists (`skipped: false` and
--      `skipped: true`) and the `schema_migrations` count (`toBe(<n>n)`);
--   3. `tests/db/migration-0002.test.ts`: its applied-list checks are prefix checks, so only a
--      migration numbered BEFORE `0002` would move them — re-check, do not assume;
--   4. `docs/ERD.md`, all three places that name this file: the header's "checked against" line,
--      §7's opening sentence, and the Provenance paragraph;
--   5. `tests/db/role-separation.test.ts`: the comment above the catalogue PRIVILEGE_MATRIX entries
--      (names this file) and 7d's `schema_migrations` count (`toBe(<n>n)`).
--   Re-grep for every pin of the old number and of the migration count; do not trust this list alone.
--   (The GRANT block at the end of this file is deliberately number-free: its NOTICE/EXCEPTION
--   texts say "catalogue grants", so a renumber does not touch it.)
-- The catalogue tests find this file by its `_catalogue.sql` suffix, never by number.
--
--  * PLAIN SQL, IDEMPOTENT (`IF NOT EXISTS` throughout; GRANT is idempotent). DDL plus ONE
--    privilege block, and no row is ever inserted, updated or deleted. No existing table is altered.
--    The same file applies byte-for-byte to PGlite and Postgres 17.
--  * PRIVILEGES (lane `o4`'s U-O4-2, `db/migrations/0004_role_grants.sql`):
--    the final DO block (dollar-quoted, tag `grants`) grants `pos_app` exactly what the catalogue
--    needs, in o4's shape. It must apply AFTER 0004, which is why this file is numbered 0005.
--    Fail-closed: o4 grants no default table privileges, so a table without a grant here is
--    unreachable for `pos_app`. A no-op (NOTICE) where `pos_owner` does not exist, which is PGlite
--    (D-186). It does NOT repeat o4's schema-wide REVOKEs or default privileges; those are o4's.
--    `tests/db/role-separation.test.ts` pins these grants in its PRIVILEGE_MATRIX.
--  * TENANT KEY EVERYWHERE (AC-11). Every table carries `company_id`; every child reaches its parent
--    through a composite (company_id, parent_id) FK, so the DB itself refuses a cross-tenant attach.
--  * ARCHIVE, NEVER DELETE (AC-6). Rows end with `archived_at`, never with a DELETE.
--  * PRICES ARE VAT-INCLUSIVE bigint ØRE (AC-7). There is no ex-VAT column and no float. The current
--    price is the highest-`seq` history row; there is no current-price column to drift (AC-8).
--  * APPEND-ONLY PRICE HISTORY. `pos_app` is granted SELECT and INSERT on the two *_price tables and
--    NO UPDATE or DELETE (DC-13), so under role separation the database refuses the application a
--    history edit. That is all it does: there is no trigger, the owner role and a superuser can still
--    UPDATE or DELETE, and on PGlite (single superuser, no roles) nothing stops either. Never call the
--    history "DB-protected" without those qualifiers.
--  * NO LOCATION COLUMN (AC-12). Per-store prices are a new table in item 14.
--  * Name bounds keep `product + ", " + up to three axis values` within transaction_line.description's
--    255 (0002 §3): 80 + 3 × (2 + 40) = 206.
-- ============================================================================

CREATE TABLE IF NOT EXISTS catalogue_category (
    id            uuid        PRIMARY KEY,
    company_id    uuid        NOT NULL REFERENCES company (id),
    art_group_id  text        NOT NULL CHECK (art_group_id ~ '^G[0-9a-f]{32}$'),
    name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    sort_order    integer     NOT NULL CHECK (sort_order >= 0),
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    UNIQUE (company_id, art_group_id)
);
CREATE INDEX IF NOT EXISTS catalogue_category_company_idx ON catalogue_category (company_id, sort_order);

CREATE TABLE IF NOT EXISTS catalogue_product (
    id            uuid        PRIMARY KEY,
    company_id    uuid        NOT NULL REFERENCES company (id),
    category_id   uuid        NOT NULL,
    name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    vat_code      text        NOT NULL DEFAULT '1' CHECK (vat_code IN ('1', '0')),
    sort_order    integer     NOT NULL CHECK (sort_order >= 0),
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    FOREIGN KEY (company_id, category_id) REFERENCES catalogue_category (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_product_category_idx ON catalogue_product (company_id, category_id, sort_order);

CREATE TABLE IF NOT EXISTS catalogue_option_axis (
    id             uuid        PRIMARY KEY,
    company_id     uuid        NOT NULL REFERENCES company (id),
    product_id     uuid        NOT NULL,
    name           text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    axis_position  smallint    NOT NULL CHECK (axis_position BETWEEN 1 AND 3),
    created_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    UNIQUE (product_id, axis_position),
    FOREIGN KEY (company_id, product_id) REFERENCES catalogue_product (company_id, id)
);

CREATE TABLE IF NOT EXISTS catalogue_axis_value (
    id            uuid        PRIMARY KEY,
    company_id    uuid        NOT NULL REFERENCES company (id),
    axis_id       uuid        NOT NULL,
    name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    sort_order    integer     NOT NULL CHECK (sort_order >= 0),
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    FOREIGN KEY (company_id, axis_id) REFERENCES catalogue_option_axis (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_axis_value_axis_idx ON catalogue_axis_value (company_id, axis_id, sort_order);

CREATE TABLE IF NOT EXISTS catalogue_variant (
    id               uuid        PRIMARY KEY,
    company_id       uuid        NOT NULL REFERENCES company (id),
    product_id       uuid        NOT NULL,
    art_id           text        NOT NULL CHECK (art_id ~ '^V[0-9a-f]{32}$'),
    axis_value_1_id  uuid,
    axis_value_2_id  uuid,
    axis_value_3_id  uuid,
    vat_code         text        CHECK (vat_code IN ('1', '0')),
    sort_order       integer     NOT NULL CHECK (sort_order >= 0),
    archived_at      timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    UNIQUE (company_id, art_id),
    UNIQUE NULLS NOT DISTINCT (product_id, axis_value_1_id, axis_value_2_id, axis_value_3_id),
    CHECK ((axis_value_2_id IS NULL OR axis_value_1_id IS NOT NULL)
       AND (axis_value_3_id IS NULL OR axis_value_2_id IS NOT NULL)),
    FOREIGN KEY (company_id, product_id) REFERENCES catalogue_product (company_id, id),
    FOREIGN KEY (company_id, axis_value_1_id) REFERENCES catalogue_axis_value (company_id, id),
    FOREIGN KEY (company_id, axis_value_2_id) REFERENCES catalogue_axis_value (company_id, id),
    FOREIGN KEY (company_id, axis_value_3_id) REFERENCES catalogue_axis_value (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_variant_product_idx ON catalogue_variant (company_id, product_id, sort_order);

CREATE TABLE IF NOT EXISTS catalogue_variant_price (
    seq                bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id         uuid        NOT NULL REFERENCES company (id),
    variant_id         uuid        NOT NULL,
    amount_incl_minor  bigint      NOT NULL CHECK (amount_incl_minor >= 0),
    currency           text        NOT NULL DEFAULT 'DKK' CHECK (currency = 'DKK'),
    recorded_at        timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (company_id, variant_id) REFERENCES catalogue_variant (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_variant_price_current_idx ON catalogue_variant_price (variant_id, seq DESC);

CREATE TABLE IF NOT EXISTS catalogue_modifier_group (
    id            uuid        PRIMARY KEY,
    company_id    uuid        NOT NULL REFERENCES company (id),
    name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    min_select    integer     NOT NULL DEFAULT 0 CHECK (min_select >= 0),
    max_select    integer,
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    CHECK (max_select IS NULL OR max_select >= GREATEST(min_select, 1))
);
CREATE INDEX IF NOT EXISTS catalogue_modifier_group_company_idx ON catalogue_modifier_group (company_id);

CREATE TABLE IF NOT EXISTS catalogue_modifier_option (
    id            uuid        PRIMARY KEY,
    company_id    uuid        NOT NULL REFERENCES company (id),
    group_id      uuid        NOT NULL,
    art_id        text        NOT NULL CHECK (art_id ~ '^M[0-9a-f]{32}$'),
    name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    sort_order    integer     NOT NULL CHECK (sort_order >= 0),
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    UNIQUE (company_id, art_id),
    FOREIGN KEY (company_id, group_id) REFERENCES catalogue_modifier_group (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_modifier_option_group_idx ON catalogue_modifier_option (company_id, group_id, sort_order);

CREATE TABLE IF NOT EXISTS catalogue_option_price (
    seq                bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id         uuid        NOT NULL REFERENCES company (id),
    option_id          uuid        NOT NULL,
    amount_incl_minor  bigint      NOT NULL CHECK (amount_incl_minor >= 0),
    currency           text        NOT NULL DEFAULT 'DKK' CHECK (currency = 'DKK'),
    recorded_at        timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (company_id, option_id) REFERENCES catalogue_modifier_option (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_option_price_current_idx ON catalogue_option_price (option_id, seq DESC);

CREATE TABLE IF NOT EXISTS catalogue_product_modifier_group (
    company_id    uuid        NOT NULL REFERENCES company (id),
    product_id    uuid        NOT NULL,
    group_id      uuid        NOT NULL,
    sort_order    integer     NOT NULL CHECK (sort_order >= 0),
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (product_id, group_id),
    FOREIGN KEY (company_id, product_id) REFERENCES catalogue_product (company_id, id),
    FOREIGN KEY (company_id, group_id) REFERENCES catalogue_modifier_group (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_product_modifier_group_group_idx ON catalogue_product_modifier_group (company_id, group_id);

-- ----------------------------------------------------------------------------------------------
-- Privileges for `pos_app`, in the shape of o4's `0004_role_grants.sql`. Conditional on the roles
-- existing (roles are created by `npm run provision`, never by a migration). No DELETE anywhere:
-- the catalogue archives, it never deletes (AC-6). Price history gets no UPDATE (DC-13).
-- UPDATE is COLUMN-LEVEL (DC-16): only the columns the catalogue services change (names,
-- sort_order, archived_at, vat_code, min/max_select, a product's category_id). Never an id,
-- company_id, art_id, art_group_id, created_at or a parent foreign key. Every table the services
-- lock `FOR UPDATE` / `FOR SHARE` keeps at least one UPDATE column, which those locks require.
-- The identity `seq` columns need no sequence USAGE: an identity default is evaluated through
-- `nextval_internal(seqid, false)`, which skips the sequence privilege check (PG 17 source,
-- execExprInterp.c ExecEvalNextValueExpr; sequence.c nextval_internal). INSERT on the table suffices.
-- ----------------------------------------------------------------------------------------------
DO $grants$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN
        RAISE NOTICE 'catalogue grants: role pos_owner absent (PGlite single-user, D-186): no grants applied';
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN
        RAISE EXCEPTION 'catalogue grants: pos_owner exists but pos_app does not: run npm run provision first'
            USING ERRCODE = 'P0001';
    END IF;

    GRANT SELECT, INSERT ON catalogue_category, catalogue_product, catalogue_option_axis,
                            catalogue_axis_value, catalogue_variant, catalogue_modifier_group,
                            catalogue_modifier_option, catalogue_product_modifier_group TO pos_app;
    GRANT UPDATE (name, sort_order, archived_at) ON catalogue_category TO pos_app;
    GRANT UPDATE (category_id, name, vat_code, sort_order, archived_at) ON catalogue_product TO pos_app;
    GRANT UPDATE (name) ON catalogue_option_axis TO pos_app;
    GRANT UPDATE (name, sort_order, archived_at) ON catalogue_axis_value TO pos_app;
    GRANT UPDATE (vat_code, sort_order, archived_at) ON catalogue_variant TO pos_app;
    GRANT UPDATE (name, min_select, max_select, archived_at) ON catalogue_modifier_group TO pos_app;
    GRANT UPDATE (name, sort_order, archived_at) ON catalogue_modifier_option TO pos_app;
    GRANT UPDATE (sort_order, archived_at) ON catalogue_product_modifier_group TO pos_app;
    GRANT SELECT, INSERT ON catalogue_variant_price, catalogue_option_price TO pos_app;
END
$grants$;
