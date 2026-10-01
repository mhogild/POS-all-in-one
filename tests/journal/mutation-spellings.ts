/**
 * The spelling matrix, shared by two test files. Not a test file itself — `vitest.config.ts`
 * collects `*.test.ts` only.
 *
 *   * `append-only.test.ts` runs every entry against the application GUARD (layers 2/3).
 *   * `db-immutability.test.ts` runs every EXECUTABLE entry against the database's O-4 triggers
 *     (migration `0003`) through a raw handle, and names a reason for each one it skips.
 *
 * Moved here verbatim from `append-only.test.ts` (U-O4-1) so the two files cannot drift apart.
 */
/**
 * *** THE SPELLING MATRIX. This is the load-bearing part of the file. ***
 *
 * The first version of this unit shipped green with three executed bypasses, and the reason was
 * here rather than in the guard: the matrix ran ONE spelling per verb, so nothing in it would have
 * caught a narrowing of the table pattern. Every entry below is a spelling a real tool or a real
 * person writes — `pg_dump` quotes both halves of `"public"."journal_event"`, and a comma list is
 * the natural way to truncate several tables at once, especially since CONTRACT §7.5 advertises
 * the projections as freely mutable.
 *
 * ⚠️ If `tableReference`, `OBJECT_LIST_PREFIX` or the upsert rule is narrowed, this matrix must go
 * red. Add spellings here BEFORE touching the patterns, never after.
 */
export const ATTEMPTS = [
  { rule: 'update', sql: (t: string) => `UPDATE ${t} SET company_id = company_id` },
  { rule: 'update', sql: (t: string) => `UPDATE "public"."${t}" SET schema_version = 99` },
  { rule: 'update', sql: (t: string) => `UPDATE public."${t}" SET schema_version = 99` },
  { rule: 'update', sql: (t: string) => `UPDATE "public" . ${t} SET schema_version = 99` },
  { rule: 'update', sql: (t: string) => `UPDATE ONLY "${t}" SET schema_version = 99` },
  { rule: 'delete', sql: (t: string) => `DELETE FROM ${t}` },
  { rule: 'delete', sql: (t: string) => `DELETE FROM "public"."${t}"` },
  { rule: 'delete', sql: (t: string) => `DELETE FROM "public".${t}` },
  { rule: 'delete', sql: (t: string) => `delete from ONLY public."${t}"` },
  { rule: 'truncate', sql: (t: string) => `TRUNCATE TABLE ${t}` },
  // The comma-list bypass: leading with a table the guard permits used to disarm it.
  { rule: 'truncate', sql: (t: string) => `TRUNCATE TABLE proj_tender_totals, ${t} CASCADE` },
  { rule: 'truncate', sql: (t: string) => `TRUNCATE public.company, public.${t}` },
  {
    rule: 'truncate',
    sql: (t: string) => `TRUNCATE company, location, "public"."${t}" RESTART IDENTITY`,
  },
  { rule: 'drop-table', sql: (t: string) => `DROP TABLE ${t}` },
  { rule: 'drop-table', sql: (t: string) => `DROP TABLE IF EXISTS proj_tender_totals, ${t} CASCADE` },
  { rule: 'drop-table', sql: (t: string) => `DROP TABLE IF EXISTS "public"."${t}"` },
  { rule: 'alter-table', sql: (t: string) => `ALTER TABLE ${t} ADD COLUMN x integer` },
  { rule: 'alter-table', sql: (t: string) => `ALTER TABLE "public"."${t}" DROP COLUMN x` },
  { rule: 'merge', sql: (t: string) => `MERGE INTO ${t} USING x ON true WHEN MATCHED THEN DELETE` },
  {
    rule: 'merge',
    sql: (t: string) => `MERGE INTO "public"."${t}" m USING s ON true WHEN MATCHED THEN DELETE`,
  },
  // Both escapes from the old `[^;]{0,4000}` upsert window get an entry each.
  {
    rule: 'upsert-do-update',
    sql: (t: string) =>
      `INSERT INTO ${t} (id) VALUES ('x') ON CONFLICT (id) DO UPDATE SET schema_version = 42`,
  },
  {
    rule: 'upsert-do-update',
    sql: (t: string) =>
      `INSERT INTO ${t} (id, payload) VALUES ('x', '{"note":"a;b"}'::jsonb) ` +
      `ON CONFLICT (id) DO UPDATE SET payload = '{"tampered":true}'::jsonb`,
  },
  {
    rule: 'upsert-do-update',
    sql: (t: string) =>
      `INSERT INTO ${t} (id, payload) VALUES ('x', '{"pad":"${'x'.repeat(5000)}"}'::jsonb) ` +
      `ON CONFLICT (id) DO UPDATE SET schema_version = 43`,
  },
  // Second review, N-1: a semicolon is legal inside a quoted identifier and split the statement.
  {
    rule: 'upsert-do-update',
    sql: (t: string) =>
      `INSERT INTO ${t} AS "a;b" (id) VALUES ('x') ` +
      `ON CONFLICT (id) DO UPDATE SET payload = '{"tampered":true}'::jsonb`,
  },
  // Second review, N-3: a dollar tag may contain digits; `$q1$` went unrecognised. The payload is
  // a BARE `a;b` — in the review's JSON spelling the `;` also sits inside `"…"`, so the quoted-
  // identifier branch would mask a regression in the tag pattern. Both spellings are covered: this
  // one discriminates, the JSON one is in the probe test because it is what was executed.
  {
    rule: 'upsert-do-update',
    sql: (t: string) =>
      `INSERT INTO ${t} (id, payload) VALUES ('x', $q1$a;b$q1$::text) ` +
      `ON CONFLICT (id) DO UPDATE SET schema_version = 99`,
  },
  // Second review, N-2: `ESCAPE'…'` and `LIKE'…'` are not E-strings. The blanker used to run past
  // the literal's end and hide everything downstream — including these mutations.
  {
    rule: 'delete',
    sql: (t: string) =>
      `SELECT 1 FROM ${t} WHERE id::text LIKE 'a\\_b' ESCAPE'\\'; DELETE FROM ${t}`,
  },
  {
    rule: 'update',
    sql: (t: string) => `SELECT 1 WHERE 'p' LIKE'a\\'; UPDATE ${t} SET schema_version = 55`,
  },
  // Third review, R3-1: `$` is legal INSIDE an unquoted identifier, so `a$b$c` is one identifier
  // and opens no dollar quote. Without the token-start check the scanner blanked to end of input
  // and lost everything after the terminator.
  {
    rule: 'delete',
    sql: (t: string) => `SELECT a$b$c FROM t$x$y; DELETE FROM ${t}`,
  },
] as const;
