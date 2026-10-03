/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// AC-P2: dev and preview bind to the loopback interface only, on a fixed port, and refuse to start
// rather than silently moving to another port. Serving to a tablet on a LAN is a human decision
// (BRIEF.md, S-4) made outside this config — see README.md.
export const DEV_PORT = 5174;
export const PREVIEW_PORT = 4174;
export const HOST = '127.0.0.1';

function appVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
  try {
    const sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return sha ? `${pkg.version}+${sha}` : pkg.version;
  } catch {
    return pkg.version;
  }
}

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  server: { host: HOST, port: DEV_PORT, strictPort: true },
  preview: { host: HOST, port: PREVIEW_PORT, strictPort: true },
  build: { sourcemap: false },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    globals: false,
    testTimeout: 60_000,
  },
});
