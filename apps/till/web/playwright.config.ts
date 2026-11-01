import { defineConfig, devices } from '@playwright/test';

// U-K5b: AC-11/AC-12 against the REAL till server (D-421 under S-1-A, D-388). Playwright builds the web
// app, then starts apps/till/server/e2e-main.ts (U-A7b: fixed synthetic dev PINs, NODE_ENV=test, idle 15 s) (in-memory dev boot, throwaway key) on 127.0.0.1 only, and
// stops it after the run. Nothing is deployed or tunnelled; nothing persists after the server stops.
// The fake and its fixture seam are gone (D-429): every test here goes through HTTP to the journal.
const PORT = Number(process.env.TILL_E2E_PORT ?? 4319);
export const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 90_000,
  use: { baseURL: BASE_URL, hasTouch: true, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 820 }, hasTouch: true } }],
  webServer: {
    cwd: '../../..',
    command: 'npm --prefix apps/till/web run build && npx tsx apps/till/server/e2e-main.ts',
    env: { TILL_PORT: String(PORT), NODE_ENV: 'test' },
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'pipe',
  },
});
