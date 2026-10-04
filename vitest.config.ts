import { defineConfig } from 'vitest/config';

// U-0 (item 2b). Vitest is the ONLY test framework in this repo (PLAN.md P-D1).
//
// Driver selection is by environment, not by config (PLAN.md P-D2):
//   DATABASE_URL unset  -> PGlite, in-process, a fresh empty database per `createDb()` call.
//   DATABASE_URL set    -> real Postgres 17. CI runs the suite BOTH ways, same migrations.
//
// On the Postgres leg the suite reads THREE variables (O-4 unit 2, PLAN-U2 §4.1, §6.1):
//   DATABASE_URL         the app login `pos_app` — every ordinary test runs as it.
//   OWNER_DATABASE_URL   the migration login (`pos_migrator`, sessions start as `pos_owner`): resets,
//                        migrations, and the trigger matrix. Test-only.
//   ADMIN_DATABASE_URL   a superuser: CREATE DATABASE (R-3), session_replication_role (AC-O4-2), and
//                        the AC-O4-7e refusal. Test-only.
// See `tests/support/db-handles.ts`. On PGlite none is set and one handle plays all three (D-186).
//
// `fileParallelism` is off so the Postgres leg does not have several test files racing on one
// shared database. The PGlite leg is per-instance isolated and would not need it, but the two legs
// must run the same suite the same way or the divergence P-D2 is guarding against hides here.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: false,
    fileParallelism: false,
    // RSA-3072 keygen (U-2) is 1-2 s and PGlite boots a WASM Postgres; 30 s is not generous.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
