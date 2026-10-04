// Guards for the lane's hard boundaries (BRIEF.md; DISCOVERY.md AC-P2, AC-P9, AC-P18, AC-P20).
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import config, { HOST } from '../vite.config';

const APP = process.cwd();
const pkg = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
const deps = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]);

function walk(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, exts));
    else if (exts.includes(extname(p))) out.push(p);
  }
  return out;
}

const CODE_DIRS = ['src', 'scripts', 'tests', 'e2e'];
// This file is excluded from its own scan: it has to spell out the forbidden pattern to test the scanner.
const codeFiles = CODE_DIRS.flatMap((d) => walk(join(APP, d), ['.ts', '.tsx', '.js', '.mjs'])).filter((f) => !f.endsWith('boundaries.test.ts'));
const rootFiles = ['vite.config.ts', 'playwright.config.ts'].map((f) => join(APP, f));
const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

function specifiers(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(SPEC)].map((m) => m[1] as string);
}

describe('AC-P2 the dev and preview servers bind to 127.0.0.1 only, on a fixed port', () => {
  it('server and preview: host 127.0.0.1, strictPort true', () => {
    expect(HOST).toBe('127.0.0.1');
    expect(config.server).toMatchObject({ host: '127.0.0.1', strictPort: true });
    expect(config.preview).toMatchObject({ host: '127.0.0.1', strictPort: true });
    expect(typeof config.server?.port).toBe('number');
    expect(typeof config.preview?.port).toBe('number');
  });
});

describe('AC-P9 no import from outside apps/checkout-proto, nothing matching "correction"', () => {
  it('every relative import resolves inside the app; every bare import is a declared dependency', () => {
    const problems: string[] = [];
    for (const file of [...codeFiles, ...rootFiles]) {
      if (file.endsWith('.json') || file.endsWith('.css')) continue;
      for (const s of specifiers(file)) {
        if (/correction/i.test(s)) problems.push(`${relative(APP, file)}: "${s}" matches correction`);
        if (/(^|\/)src\/core/.test(s)) problems.push(`${relative(APP, file)}: "${s}" reaches src/core`);
        if (s.startsWith('.')) {
          const target = resolve(dirname(file), s);
          if (!(target + sep).startsWith(APP + sep)) problems.push(`${relative(APP, file)}: "${s}" leaves the app`);
        } else if (!s.startsWith('node:')) {
          const name = s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : (s.split('/')[0] as string);
          if (!deps.has(name)) problems.push(`${relative(APP, file)}: "${s}" is not a declared dependency`);
        } else if (file.includes(`${sep}src${sep}`)) {
          problems.push(`${relative(APP, file)}: app code imports Node built-in "${s}"`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('the scanner itself catches a forbidden import', () => {
    const sample = `import { recordCorrection } from '../../../../src/core/correction';\nimport x from "react";`;
    expect([...sample.matchAll(SPEC)].map((m) => m[1])).toEqual(['../../../../src/core/correction', 'react']);
  });

  describe('the production bundle', () => {
    const out = mkdtempSync(join(tmpdir(), 'checkout-proto-build-'));
    afterAll(() => rmSync(out, { recursive: true, force: true }));

    it('contains no ../../src, no src/core and no "correction"', async () => {
      await build({ root: APP, logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
      const files = walk(out, ['.js', '.css', '.html']);
      expect(files.length).toBeGreaterThan(0);
      for (const f of files) {
        const text = readFileSync(f, 'utf8');
        expect(text, f).not.toContain('../../src');
        expect(text, f).not.toContain('src/core');
        expect(text, f).not.toContain('correction');
      }
    }, 120_000);
  });
});

describe('AC-P18 no network APIs, CDN fonts or analytics in app code', () => {
  const appCode = walk(join(APP, 'src'), ['.ts', '.tsx', '.css']).filter((f) => !/\.test\.tsx?$/.test(f));
  it.each(appCode.map((f) => [relative(APP, f), f]))('%s', (_name, file) => {
    const text = readFileSync(file as string, 'utf8');
    for (const banned of [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /https?:\/\//, /@import/, /fonts\.googleapis/, /userAgent/]) {
      expect(text, `${file as string} matches ${String(banned)}`).not.toMatch(banned);
    }
  });

  it('index.html loads nothing from another origin', () => {
    const html = readFileSync(join(APP, 'index.html'), 'utf8');
    expect(html).not.toMatch(/https?:\/\//);
  });
});

describe('AC-P20 no animation or transition longer than 150 ms', () => {
  it('every duration in the stylesheet is <= 150 ms', () => {
    const css = readFileSync(join(APP, 'src', 'styles.css'), 'utf8');
    const ms = [...css.matchAll(/(\d+(?:\.\d+)?)ms\b/g)].map((m) => Number(m[1]));
    const seconds = [...css.matchAll(/(?<![\w-])(\d+(?:\.\d+)?)s\b/g)].map((m) => Number(m[1]) * 1000);
    expect(ms.length).toBeGreaterThan(0);
    for (const d of [...ms, ...seconds]) expect(d).toBeLessThanOrEqual(150);
    expect(css).not.toMatch(/spinner|@keyframes\s+spin/);
  });
});
