-- ============================================================================
-- 0006_saft_master_data.sql — item 16 (SAF-T writer), build unit S-U-A.
--
-- Frozen spec: `.planning/saft-export/PLAN.md` §6.1.2 (decisions J-16…J-27 = D-301…D-307),
-- transcribed here. The DDL below is the PLAN's verbatim; only comments are added.
--
-- NUMBERED `0006` AT MERGE (LANES R-2): the next free number on the `main` this unit branched from
-- (catalogue's `0005` is merged). The driver renumbers it at integration if another migration lands
-- first. Any renumber touches EVERY one of these sites, and nothing else:
--   1. this file's name and line 2 of this header;
--   2. `tests/db/migrate.test.ts`: the version in BOTH applied lists (`skipped: false` and
--      `skipped: true`) and the `schema_migrations` count (`toBe(<n>n)`);
--   3. `tests/db/role-separation.test.ts`: the comment above the S-U-A PRIVILEGE_MATRIX entries
--      (names this file) and 7d's `schema_migrations` count (`toBe(<n>n)`);
--   4. `docs/ERD.md`, every place that names this file: the header's "checked against" line, the
--      SAF-T master-data section's opening sentence, and the Provenance paragraph;
--   5. `docs/CONTRACT.md`: the "In code" list, the §3 `company` row and the 1.10.0 paragraph;
--   6. `docs/SAFT-SUFFICIENCY.md`: the `saft-resolved` table's `0006 §2` (F-5) cite.
--   Re-grep for every pin of the old number and of the migration count; do not trust this list alone.
--   (The GRANT block at the end of this file is deliberately number-free: its NOTICE/EXCEPTION
--   texts say "saft master-data grants", so a renumber does not touch it.)
-- The S-U-A tests find this file by its `_saft_master_data.sql` suffix, never by number.
--
--  * PLAIN SQL, IDEMPOTENT (`IF NOT EXISTS` throughout; GRANT is idempotent). DDL plus ONE
--    privilege block, and no row is ever inserted, updated or deleted. The only change to an
--    existing table is `ADD COLUMN IF NOT EXISTS` on `company` (nullable, NO DEFAULT) and one new
--    unique index on `location`. The same file applies byte-for-byte to PGlite and Postgres 17.
--  * NO DEFAULT FACTS (D-192, J-22). `company.tax_registration_country` has no default: a 'DK'
--    default would be a fabricated fact. An absent value is a named export gap (F-4), never a guess.
--  * TENANT KEY EVERYWHERE. Every table carries `company_id`; `location_address` reaches `location`
--    through a composite (company_id, location_id) FK, backed by the new unique index, so the DB
--    refuses a cross-tenant attach (`23503`).
--  * ARCHIVE, NEVER DELETE. Addresses end with `archived_at`; the export emits unarchived rows only
--    (J-21). `saft_basic` has no `archived_at`: a pointer in a 5-year record keeps its description.
--  * XSD FACETS AS CHECKs. Optional text columns are NULL or 1..n characters, so `''` is unstorable
--    (O-2). `country` is shape-checked only (`^[A-Z]{2}$`); the Countrycode ENUMERATION authority
--    stays `SAFT_COUNTRY_CODES` in `src/export/xml.ts`, enforced at serialisation (J-21).
--  * NO `1xxxx` CODE IS STORED HERE. `saft_basic.basic_id` is a pointer target and is CHECKed never to
--    look like a predefined code (AC-16.6 at rest); the 12xxx code lives per payment on
--    `transaction_payment.saft_predefined_basic_id` (J-23, J-24).
--  * PRIVILEGES (o4's `0004_role_grants.sql` shape): the final DO block grants `pos_app` SELECT only
--    on the five new tables (J-25). Fail-closed: a table without a grant is unreachable for
--    `pos_app`. A no-op (NOTICE) where `pos_owner` does not exist, which is PGlite (D-186). It does NOT
--    repeat o4's schema-wide REVOKEs or default privileges; those are o4's.
--    `tests/db/role-separation.test.ts` pins these grants in its PRIVILEGE_MATRIX.
-- ============================================================================

-- §1 company: the tax registration country (F-4). Nullable, NO DEFAULT (J-22).
ALTER TABLE company
    ADD COLUMN IF NOT EXISTS tax_registration_country text CHECK (tax_registration_country ~ '^[A-Z]{2}$');

-- §2 addresses (F-4 streetAddress, F-5). XSD v1.0.4 :97-107 (company), :323-334 (location).
CREATE UNIQUE INDEX IF NOT EXISTS location_company_id_id_key ON location (company_id, id);

CREATE TABLE IF NOT EXISTS company_address (
    id                          uuid        PRIMARY KEY,
    company_id                  uuid        NOT NULL REFERENCES company (id),
    streetname                  text        NOT NULL CHECK (char_length(streetname) BETWEEN 1 AND 100),
    number                      text        NOT NULL CHECK (char_length(number) BETWEEN 1 AND 20),
    building                    text        CHECK (char_length(building) BETWEEN 1 AND 20),
    additional_address_details  text        CHECK (char_length(additional_address_details) BETWEEN 1 AND 100),
    city                        text        NOT NULL CHECK (char_length(city) BETWEEN 1 AND 50),
    postal_code                 text        NOT NULL CHECK (char_length(postal_code) BETWEEN 1 AND 20),
    region                      text        CHECK (char_length(region) BETWEEN 1 AND 50),
    country                     text        NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
    sort_order                  integer     NOT NULL CHECK (sort_order >= 0),
    archived_at                 timestamptz,
    created_at                  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id)
);
CREATE INDEX IF NOT EXISTS company_address_company_idx ON company_address (company_id, sort_order);

CREATE TABLE IF NOT EXISTS location_address (
    id                          uuid        PRIMARY KEY,
    company_id                  uuid        NOT NULL REFERENCES company (id),
    location_id                 uuid        NOT NULL,
    streetname                  text        NOT NULL CHECK (char_length(streetname) BETWEEN 1 AND 100),
    number                      text        NOT NULL CHECK (char_length(number) BETWEEN 1 AND 20),
    building                    text        CHECK (char_length(building) BETWEEN 1 AND 20),
    additional_address_details  text        CHECK (char_length(additional_address_details) BETWEEN 1 AND 100),
    city                        text        NOT NULL CHECK (char_length(city) BETWEEN 1 AND 50),
    postal_code                 text        NOT NULL CHECK (char_length(postal_code) BETWEEN 1 AND 20),
    region                      text        CHECK (char_length(region) BETWEEN 1 AND 50),
    country                     text        NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
    sort_order                  integer     NOT NULL CHECK (sort_order >= 0),
    archived_at                 timestamptz,
    created_at                  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    FOREIGN KEY (company_id, location_id) REFERENCES location (company_id, id)
);
CREATE INDEX IF NOT EXISTS location_address_location_idx ON location_address (company_id, location_id, sort_order);

-- §3 fiscal year (FISCAL_YEAR). XSD :35-37. J-19.
-- Declared years, never computed: the export uses the ONE row containing the whole request window.
CREATE TABLE IF NOT EXISTS fiscal_year (
    id           uuid        PRIMARY KEY,
    company_id   uuid        NOT NULL REFERENCES company (id),
    -- TD v1.5.3 l.466-467: 'YYYY' or 'YYYY-YYYY'; fits String9 (XSD :35) by construction (review fix 3).
    fiscal_year  text        NOT NULL CHECK (fiscal_year ~ '^[0-9]{4}(-[0-9]{4})?$'),
    -- PG accepts 'infinity' and BC dates; v1.0.9 _check_date flags BC (review fix 1).
    start_date   date        NOT NULL CHECK (isfinite(start_date) AND start_date >= '0001-01-01'),
    end_date     date        NOT NULL CHECK (isfinite(end_date) AND end_date >= '0001-01-01'),
    created_at   timestamptz NOT NULL DEFAULT now(),
    CHECK (end_date >= start_date),
    UNIQUE (company_id, id),
    UNIQUE (company_id, fiscal_year),
    UNIQUE (company_id, start_date)
);

-- §4 accounting periods (PERIODS). XSD :227-240. J-20.
-- Independent of `fiscal_year` (no FK), so the FISCAL_YEAR and PERIODS gaps never mask each other.
CREATE TABLE IF NOT EXISTS accounting_period (
    id             uuid        PRIMARY KEY,
    company_id     uuid        NOT NULL REFERENCES company (id),
    period_number  smallint    CHECK (period_number BETWEEN 0 AND 999),          -- Nonnegativeinteger3
    period_desc    text        CHECK (char_length(period_desc) BETWEEN 1 AND 50), -- String50
    start_date     date        NOT NULL CHECK (isfinite(start_date) AND start_date >= '0001-01-01'),
    -- PG time accepts '24:00:00'; Python's time (v1.0.9) rejects hour 24 (review fix 1).
    start_time     time        NOT NULL CHECK (extract(second from start_time) = floor(extract(second from start_time))
                                               AND start_time < '24:00:00'),
    end_date       date        NOT NULL CHECK (isfinite(end_date) AND end_date >= '0001-01-01'),
    end_time       time        NOT NULL CHECK (extract(second from end_time) = floor(extract(second from end_time))
                                               AND end_time < '24:00:00'),
    created_at     timestamptz NOT NULL DEFAULT now(),
    CHECK ((end_date, end_time) >= (start_date, start_time)),
    UNIQUE (company_id, id),
    UNIQUE (company_id, start_date, start_time)
);

-- §5 basicDesc for basic types 05 and 12 (BASIC_DESC). XSD :294-313. J-23.
-- Operator-entered descriptions, looked up by journal pointers only; a row never creates a `basic`.
-- No predefined column: the 12xxx code lives per payment on transaction_payment (J-23, J-24).
CREATE TABLE IF NOT EXISTS saft_basic (
    id          uuid        PRIMARY KEY,
    company_id  uuid        NOT NULL REFERENCES company (id),
    basic_type  text        NOT NULL CHECK (basic_type IN ('05', '12')),
    basic_id    text        NOT NULL CHECK (char_length(basic_id) BETWEEN 1 AND 36
                                            AND basic_id !~ '^1[0-4][0-9]{3}$'),
    basic_desc  text        NOT NULL CHECK (char_length(basic_desc) BETWEEN 1 AND 999),
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    UNIQUE (company_id, basic_id)          -- ACROSS types (v1.0.9 looks up by basicID alone)
);

-- ----------------------------------------------------------------------------------------------
-- §6 Privileges for `pos_app`, in the shape of o4's `0004_role_grants.sql` (J-25). Conditional on
-- the roles existing (roles are created by `npm run provision`, never by a migration). SELECT ONLY:
-- nothing in the application writes this master data yet; the export only reads it. Rows are entered
-- through the owner/migration login (operational). A later admin unit widens grants in its own
-- migration: INSERT + column-level UPDATE, never DELETE. `company.tax_registration_country` inherits
-- `pos_app`'s existing table-level UPDATE on `company` (0004) — accepted, J-25.
-- No REVOKEs and no default privileges here; those are 0004's.
-- ----------------------------------------------------------------------------------------------
DO $grants$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN
        RAISE NOTICE 'saft master-data grants: role pos_owner absent (PGlite single-user, D-186): no grants applied';
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN
        RAISE EXCEPTION 'saft master-data grants: pos_owner exists but pos_app does not: run npm run provision first'
            USING ERRCODE = 'P0001';
    END IF;

    GRANT SELECT ON company_address, location_address, fiscal_year, accounting_period, saft_basic TO pos_app;
END
$grants$;
