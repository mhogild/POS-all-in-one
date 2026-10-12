// @vitest-environment node
// F8: the dev server may serve the web root and EXACTLY the two src folders the fake bundles. A
// widening has to change this test, so it shows up in review.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CSP, FS_ALLOW, HOST } from '../vite.config';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('vite config (F8, D-416)', () => {
  it("server.fs.allow is exactly the web root, src/checkout, src/catalogue and payment.ts's two leaf files", () => {
    expect(FS_ALLOW).toEqual(['.', '../../../src/checkout', '../../../src/catalogue', '../../../src/contract/types.ts', '../../../src/core/money.ts']);
    expect(read('vite.config.ts')).toMatch(/fs: \{ strict: true, allow: FS_ALLOW \}/);
  });

  it('the web tsconfig includes the same two src folders and no wider parent', () => {
    const include = (JSON.parse(read('tsconfig.json')) as { include: string[] }).include;
    const outside = include.filter((p) => p.startsWith('..'));
    expect(outside).toEqual(['../shared', '../../../src/checkout', '../../../src/catalogue']);
  });

  it('binds loopback only, and the built page carries script-src self', () => {
    expect(HOST).toBe('127.0.0.1');
    expect(read('vite.config.ts').match(/strictPort: true/g)).toHaveLength(2);
    expect(CSP).toMatch(/(^|; )script-src 'self'(;|$)/);
  });
});
