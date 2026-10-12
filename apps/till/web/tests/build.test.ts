// @vitest-environment node
// D-429: the fixture seam (window.__TILL_FIXTURE__) exists only in a build made with
// VITE_TILL_TEST_SEAM=1. The default build must carry no trace of it; the seam build proves the probe works.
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

async function builtText(seam: boolean): Promise<string> {
  const outDir = mkdtempSync(join(tmpdir(), 'till-build-'));
  dirs.push(outDir);
  const saved = process.env['VITE_TILL_TEST_SEAM'];
  if (seam) process.env['VITE_TILL_TEST_SEAM'] = '1';
  else delete process.env['VITE_TILL_TEST_SEAM'];
  try {
    await build({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), logLevel: 'silent', build: { outDir, emptyOutDir: true } });
  } finally {
    if (saved === undefined) delete process.env['VITE_TILL_TEST_SEAM'];
    else process.env['VITE_TILL_TEST_SEAM'] = saved;
  }
  return files(outDir).map((f) => readFileSync(f, 'utf8')).join('\n');
}

describe('build (D-429)', () => {
  it('the default build does not contain the fixture seam', async () => {
    expect(await builtText(false)).not.toContain('__TILL_FIXTURE__');
  }, 120_000);

  it('the e2e build does (so the probe above can see it)', async () => {
    expect(await builtText(true)).toContain('__TILL_FIXTURE__');
  }, 120_000);
});
