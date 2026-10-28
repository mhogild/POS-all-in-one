// @vitest-environment node
// D-429 / U-K5b: the fixture seam (window.__TILL_FIXTURE__) and the in-browser fake are deleted from the
// production path. The build talks to the local server over HTTP and carries a manifest for its allow-list.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
}

async function builtFiles(): Promise<{ text: string; dir: string }> {
  const outDir = mkdtempSync(join(tmpdir(), 'till-build-'));
  dirs.push(outDir);
  await build({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), logLevel: 'silent', build: { outDir, emptyOutDir: true } });
  return { text: files(outDir).map((f) => readFileSync(f, 'utf8')).join('\n'), dir: outDir };
}

describe('build (D-429, U-K5b)', () => {
  it('the production build carries neither the fixture seam nor the in-browser fake; it talks HTTP; it has a manifest', async () => {
    const { text, dir } = await builtFiles();
    expect(text).not.toContain('__TILL_FIXTURE__');
    expect(text).not.toContain('VITE_TILL_TEST_SEAM');
    expect(text).not.toContain('testkasse - ikke signeret'); // the fake receipt's marker (receipt.ts)
    expect(text).not.toContain('TEST-FIXTURE');
    expect(text).toContain('/api/order/finalise');
    expect(text).toContain('Idempotency-Key');
    expect(files(dir).some((f) => f.endsWith(join('.vite', 'manifest.json')))).toBe(true);
  }, 120_000);
});
