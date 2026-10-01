import { defineConfig, devices } from '@playwright/test';

// Browser ACs (P12, P16–P20, P22-equivalent). Runs against the production build served by
// `vite preview` on 127.0.0.1 only (AC-P2). Nothing is deployed anywhere.
// PROTO_E2E_PORT lets the suite run while another worktree holds 4174; still 127.0.0.1 + strictPort.
const PORT = Number(process.env.PROTO_E2E_PORT ?? 4174);
export const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  use: {
    baseURL: BASE_URL,
    acceptDownloads: true,
    hasTouch: true,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 820 }, hasTouch: true } }],
  webServer: {
    command: `npx vite build && npx vite preview --port ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
  },
});
