import { defineConfig, devices } from '@playwright/test';

// AC-12 (order-entry half), B against the in-browser fake. Runs the production build (so the CSP
// meta is live) served by `vite preview` on 127.0.0.1 only. Playwright starts the server for the run
// and stops it afterwards. Nothing is deployed; there is no API server and no sale write.
const PORT = Number(process.env.TILL_E2E_PORT ?? 4175);
export const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  use: { baseURL: BASE_URL, hasTouch: true, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 820 }, hasTouch: true } }],
  webServer: {
    // The e2e build carries the fixture seam (D-429) and goes to its own folder, never to dist/.
    command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port ${PORT}`,
    env: { VITE_TILL_TEST_SEAM: '1' },
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
  },
});
