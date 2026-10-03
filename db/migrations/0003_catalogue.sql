-- ============================================================================
-- 0003_catalogue.sql — item 3 (menu & catalogue), build unit U-C1.
--
-- Frozen contract: `.planning/menu-catalogue/PLAN.md` §2.1, transcribed here.
--
-- THE NUMBER `0003` IS PROVISIONAL (LANES R-2, D-164, D-167). Lane `o4` also claims `0003`; the
-- driver renumbers whichever migration merges second, at merge time. A renumber touches EVERY one
-- of these sites, and nothing else:
--   1. this file's name and line 2 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists (`skipped: false` and
--      `skipped: true`) and the `schema_migrations` count (`toBe(<n>n)`);
--   3. `tests/db/migration-0002.test.ts`: its applied-list checks are prefix checks, so only a
--      migration numbered BEFORE `0002` would move them — re-check, do not assume;
--   4. `docs/ERD.md`, all three places that name this file: the header's "checked against" line,
--      §7's opening sentence, and the Provenance paragraph.
-- The catalogue tests find this file by its `_catalogue.sql` suffix, never by number.
--
--  * PLAIN SQL ONLY, IDEMPOTENT (`IF NOT EXISTS` throughout), DDL ONLY. No existing table is
--    altered. The same file applies byte-for-byte to PGlite and Postgres 17.
--  * TENANT KEY EVERYWHERE (AC-11). Every table carries `company_id`; every child reaches its parent
--    through a composite (company_id, parent_id) FK, so the DB itself refuses a cross-tenant attach.
--  * ARCHIVE, NEVER DELETE (AC-6). Rows end with `archived_at`, never with a DELETE.
--  * PRICES ARE VAT-INCLUSIVE bigint ØRE (AC-7). There is no ex-VAT column and no float. The current
--    price is the highest-`seq` history row; there is no current-price column to drift (AC-8).
--  * APPEND-ONLY PRICE HISTORY IS APPLICATION-LAYER ONLY. Nothing in this file stops an UPDATE or
--    DELETE on the *_price tables. Do not describe them as DB-protected.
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
