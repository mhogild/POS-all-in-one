/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Loopback only, fixed ports, strictPort: refuse to start rather than move (as the prototype, AC-P2).
// Serving to a tablet on a LAN is a human decision outside this config.
export const DEV_PORT = 5175;
export const PREVIEW_PORT = 4175;
export const HOST = '127.0.0.1';

// F8: besides the web root, the dev server may serve EXACTLY the two src folders the fake bundles,
// plus (U-K4b, ESCALATED as an F8 widening) the two leaf FILES U-K2's payment.ts loads at runtime:
// src/contract/types.ts (asPaymentType) and src/core/money.ts (assertMinorUnits,
// assertTendersBalanceHeader). Both are pure and import nothing at runtime. Files, not folders.
// No wider parent, no repo root. tests/config.test.ts pins this list.
export const FS_ALLOW = ['.', '../../../src/checkout', '../../../src/catalogue', '../../../src/contract/types.ts', '../../../src/core/money.ts'];

// D-416: CSP `script-src 'self'`. Added to the BUILT page only: Vite's dev server injects inline
// scripts (React refresh), the production build has none. The browser smoke runs the build.
export const CSP = "default-src 'self'; script-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'";

function csp(): Plugin {
  return {
    name: 'till-csp',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  };
}

export default defineConfig({
  plugins: [react(), csp()],
  server: { host: HOST, port: DEV_PORT, strictPort: true, fs: { strict: true, allow: FS_ALLOW } },
  preview: { host: HOST, port: PREVIEW_PORT, strictPort: true },
  build: { sourcemap: false, manifest: true }, // U-K5b: the server's static allow-list is the manifest
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    globals: false,
    testTimeout: 30_000,
  },
});
