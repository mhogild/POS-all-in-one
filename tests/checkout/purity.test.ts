/**
 * U-K1 — R-9 purity: the till's in-browser fake bundles `src/checkout/` pricing, so nothing it loads may
 * need Node.
 *
 *   1. The U-K1 files themselves import nothing from `node:` and no package — type-only imports included.
 *   2. Their RUNTIME closure (value edges, followed transitively wherever they lead) is the same: no
 *      `node:` specifier and no package in any file a bundler would pull in. Type-only edges are erased
 *      (`verbatimModuleSyntax`) and load nothing, which is why `pricing.ts` may name `FinaliseLineInput`.
 *   3. D-107: the closure contains no correction module, and no U-K1 file names `recordCorrection`.
 *
 * Parsed with the TypeScript compiler's own parser, as `tests/catalogue/import-boundary.test.ts` does.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ROOTS = ['types.ts', 'errors.ts', 'pricing.ts', 'ids.ts'].map((f) => resolve(REPO_ROOT, 'src/checkout', f));

interface Edge { readonly specifier: string; readonly typeOnly: boolean }

function parseEdges(name: string, text: string): Edge[] {
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  const out: Edge[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      // Only `import type …` is erased. `import { type X }` still loads the module under verbatimModuleSyntax.
      const typeOnly = clause?.isTypeOnly === true;
      out.push({ specifier: node.moduleSpecifier.text, typeOnly });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const ref = node.moduleReference.expression;
      out.push({ specifier: ts.isStringLiteral(ref) ? ref.text : '<computed>', typeOnly: node.isTypeOnly });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push({ specifier: node.moduleSpecifier.text, typeOnly: node.isTypeOnly });
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const arg = node.arguments[0];
      out.push({ specifier: arg !== undefined && ts.isStringLiteralLike(arg) ? arg.text : '<computed>', typeOnly: false });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

const edges = (file: string): Edge[] => parseEdges(file, readFileSync(file, 'utf8'));

function resolveLocal(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier);
  for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) if (existsSync(candidate) && candidate.endsWith('.ts')) return candidate;
  throw new Error(`cannot resolve ${specifier} from ${from}`);
}

const isLocal = (specifier: string): boolean => specifier.startsWith('.');

function runtimeClosure(roots: readonly string[] = ROOTS): Map<string, Edge[]> {
  const seen = new Map<string, Edge[]>();
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    const fileEdges = edges(file);
    seen.set(file, fileEdges);
    for (const edge of fileEdges) if (!edge.typeOnly && isLocal(edge.specifier)) queue.push(resolveLocal(file, edge.specifier));
  }
  return seen;
}

describe('R-9: U-K1 is bundleable for the browser', () => {
  it('the U-K1 files import nothing from node: and no package, type-only imports included', () => {
    for (const file of ROOTS) {
      const bad = edges(file).filter((e) => !isLocal(e.specifier)).map((e) => e.specifier);
      expect(bad, relative(REPO_ROOT, file)).toEqual([]);
    }
  });

  it('their runtime closure loads no node: module, no package and nothing computed', () => {
    const closure = runtimeClosure();
    const offenders = [...closure].flatMap(([file, fileEdges]) => fileEdges
      .filter((e) => !e.typeOnly && !isLocal(e.specifier))
      .map((e) => `${relative(REPO_ROOT, file)} -> ${e.specifier}`));
    expect(offenders).toEqual([]);
    // The closure is what we think it is: pricing reaches selection.ts at runtime, and nothing in core.
    const files = [...closure.keys()].map((f) => relative(REPO_ROOT, f).replace(/\\/g, '/')).sort();
    expect(files).toEqual([
      'src/catalogue/selection.ts', 'src/checkout/errors.ts', 'src/checkout/ids.ts', 'src/checkout/pricing.ts', 'src/checkout/types.ts',
    ]);
  });

  it('U-T4a: the split arithmetic (tendering.ts) is bundleable too: no node: module, no package, no DB', () => {
    const closure = runtimeClosure([resolve(REPO_ROOT, 'src/checkout/tendering.ts')]);
    expect([...closure.values()].flat().filter((e) => !e.typeOnly && !isLocal(e.specifier))).toEqual([]);
    expect([...closure.keys()].filter((f) => /src\/(db|journal|numbering)\//.test(f))).toEqual([]);
  });

  it('D-107: no correction module in the closure, and no U-K1 file names recordCorrection', () => {
    for (const file of runtimeClosure().keys()) expect(file).not.toMatch(/correction/i);
    for (const file of ROOTS) expect(readFileSync(file, 'utf8')).not.toMatch(/recordCorrection/);
  });

  it('the parser sees planted imports of every kind (the scan can fail)', () => {
    const planted = parseEdges('x.ts', [
      "import type { Stats } from 'node:fs';",
      "import { randomUUID } from 'node:crypto';",
      "import { type X } from 'node:fs';",
      "import y = require('node:path');",
      "export { a } from 'pg';",
      "const m = await import('node:os');",
      'const n = await import(name);',
      "import { b } from './local';",
    ].join('\n'));
    expect(planted.filter((e) => !isLocal(e.specifier)).map((e) => [e.specifier, e.typeOnly])).toEqual([
      ['node:fs', true], ['node:crypto', false], ['node:fs', false], ['node:path', false], ['pg', false], ['node:os', false], ['<computed>', false],
    ]);
  });
});
