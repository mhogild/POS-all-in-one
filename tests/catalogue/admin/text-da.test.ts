/**
 * U-C6 — AC-22: every owner-facing word comes from `apps/catalogue-admin/text-da.ts`.
 *
 * Two halves:
 *   1. the strings themselves: Danish terms and presets exactly as AC-22 / UA-1 / UA-6 name them;
 *   2. a source scan of `pages/*.ts`: parsed with the TypeScript compiler, every `html` template's
 *      STATIC text (outside tags) holds no letters at all, and no `placeholder`/`aria-label`/`title`/
 *      `alt` attribute carries a literal value. So a page cannot print a word that is not from
 *      `text-da.ts` (or from the owner's own data, which `html` escapes).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { T, isFlashKey, vatLabelDa } from '../../../apps/catalogue-admin/text-da';

const PAGES = fileURLToPath(new URL('../../../apps/catalogue-admin/pages/', import.meta.url));

describe('text-da.ts · the words', () => {
  it('uses AC-22\'s terms and UA-1\'s presets verbatim', () => {
    const all = JSON.stringify(T);
    for (const term of ['Kategori', 'Vare', 'Variant', 'Tilvalgsgruppe', 'Tilvalg', 'Pris', 'Moms']) expect(all, term).toContain(term);
    expect(T.presetOne).toBe('Vælg præcis én');
    expect(T.presetUpTo).toBe('Vælg op til N');
    expect(T.presetAny).toBe('Valgfri, så mange de vil');
    expect(T.presetRemoval).toBe('Fravalg (vises som "Uden …")');
    expect(T.advanced).toBe('Avanceret');
    expect(T.addVariantsHeading).toBe('Tilføj størrelser/varianter');
    expect(T.shortLabel).toBe('Kort navn (kassen)');
    expect(T.availableLabel).toBe('Kan sælges');
    expect(T.standard).toBe('Standard');
    expect(T.priceHint).toContain('Gælder fra næste salg');
    expect(T.pricesHint).toContain('Gælder fra næste salg');
    expect(T.optionDeltaHint).toContain('Gælder fra næste salg');
    expect(vatLabelDa('1')).toBe('Moms 25 %');
    expect(vatLabelDa('0')).toBe('Moms 0 %');
  });

  it('rule text reads the stored rule back as the preset words', () => {
    expect(T.ruleText(1, 1)).toBe('Vælg præcis én');
    expect(T.ruleText(0, 3)).toBe('Vælg op til 3');
    expect(T.ruleText(0, null)).toBe('Valgfri, så mange de vil');
    expect(T.ruleText(2, null)).toBe('Vælg mindst 2');
    expect(T.ruleText(2, 2)).toBe('Vælg præcis 2');
    expect(T.ruleText(1, 3)).toBe('Vælg 1 til 3');
  });

  it('every string is non-empty Danish text with no stray English UI words, and flash keys are a closed set', () => {
    const words: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') words.push(v);
      else if (typeof v === 'function') {
        const f = v as (...a: unknown[]) => unknown;
        for (const args of [['X', 1], [1, 2], [500n]]) {
          try {
            words.push(String(f(...args)));
            break;
          } catch {
            // wrong argument shape for this function: try the next
          }
        }
      }
      else if (v !== null && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(T);
    expect(words.length).toBeGreaterThan(100);
    for (const w of words) {
      expect(w.trim().length, JSON.stringify(w)).toBeGreaterThan(0);
      expect(w, w).not.toMatch(/\b(?:the|save|cancel|delete|error|price|product|category|submit|undefined|null|NaN)\b/i);
    }
    expect(isFlashKey('pris')).toBe(true);
    expect(isFlashKey('<script>')).toBe(false);
    expect(isFlashKey('toString')).toBe(false);
    expect(isFlashKey(null)).toBe(false);
  });
});

describe('pages/*.ts · no literal owner text outside text-da.ts (source scan)', () => {
  const files = readdirSync(PAGES).filter((f) => f.endsWith('.ts'));

  /** Each `html\`…\`` template in a file, as its static parts joined by a marker. */
  function templates(file: string): string[] {
    const source = ts.createSourceFile(file, readFileSync(join(PAGES, file), 'utf8'), ts.ScriptTarget.Latest, true);
    const out: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isTaggedTemplateExpression(node) && node.tag.getText(source) === 'html') {
        const t = node.template;
        if (ts.isNoSubstitutionTemplateLiteral(t)) out.push(t.text);
        else out.push([t.head.text, ...t.templateSpans.map((s) => s.literal.text)].join('\u0000'));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return out;
  }

  it('finds the pages and their templates', () => {
    expect(files.sort()).toEqual(['category.ts', 'common.ts', 'group-form.ts', 'groups.ts', 'overview.ts', 'preview.ts', 'product.ts', 'sign-in.ts']);
    expect(files.flatMap(templates).length).toBeGreaterThan(80);
  });

  it('static text between tags has no letters (every word is an interpolated T.… or owner data)', () => {
    const offenders: string[] = [];
    for (const file of files) {
      for (const tpl of templates(file)) {
        // An attribute fragment (` checked`, ` aria-invalid="true"`, ` maxlength="…"`) is not text.
        if (/^(?:\s+[a-z-]+(?:="[^"<>]*")?)+\s*$/.test(tpl)) continue;
        // Remove whole tags (a tag may span an interpolation; the marker is not '>').
        const text = tpl.replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;|&#\d+;/g, ' ');
        if (/\p{L}/u.test(text)) offenders.push(`${file}: ${JSON.stringify(text.replace(/\s+/g, ' ').trim())}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('no placeholder, aria-label, title or alt attribute has a literal value', () => {
    const offenders: string[] = [];
    for (const file of files) {
      for (const tpl of templates(file)) {
        for (const m of tpl.matchAll(/\b(placeholder|aria-label|title|alt)="([^"\u0000]*)/g)) {
          if (m[2] !== '') offenders.push(`${file}: ${m[0]}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('no page constructs a CatalogueError message from a literal (Danish errors come from text-da or the service)', () => {
    for (const file of files) {
      const source = readFileSync(join(PAGES, file), 'utf8');
      expect(source, file).not.toMatch(/new CatalogueError\('[A-Z_]+', '/);
    }
  });
});
