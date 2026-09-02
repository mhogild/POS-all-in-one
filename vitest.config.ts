import { defineConfig } from 'vitest/config';

// U-0 (item 2b). Vitest is the ONLY test framework in this repo (PLAN.md P-D1).
//
// Driver selection is by environment, not by config (PLAN.md P-D2):
//   DATABASE_URL unset  -> PGlite, in-process, a fresh empty database per `createDb()` call.
//   DATABASE_URL set    -> real Postgres 17. CI runs the suite BOTH ways, same migrations.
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
