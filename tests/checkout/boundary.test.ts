/**
 * U-K3b — AC-10 (part), D-107: the checkout cannot reach a correction, a void or a refund. Modelled on
 * `tests/catalogue/import-boundary.test.ts` (the D-107 scan; R-1 parse with the TypeScript AST).
 *
 * For every source file under `src/checkout/` and `apps/till/` (node_modules and build output excluded):
 *   1. No module specifier (static, dynamic, `require`, `export … from`, `import(…)` types) names
 *      `src/core/correction*`.
 *   2. No identifier, and no string-keyed element access, is `recordCorrection`, `recordTransaction`
 *      (the kind-taking entry corrections use) or `claimCorrectionKindIssuer`. That holds even through a
 *      namespace import of `src/core/finalise`, which the service legitimately loads for `finaliseSale`.
 *   3. Transitively: following relative imports from those files never loads `src/core/correction*`, and
 *      rule 2's name check holds in every file so reached (re-exports included, D-431 (4)) — except
 *      `src/core/finalise.ts`, which defines `recordTransaction`.
 * The DOM scan (U-K4b) and the route table (U-K5b) are the other two legs of AC-10.
 *
 * **U-A4b (D-1128, exact allow-list, D-107 lifted for the one reviewed route):** exactly ONE file,
 * `src/checkout/correction.ts` (the correction service, PLAN-U-A4B), may import `src/core/correction` and
 * name `recordCorrection`; its whole import subtree is exempt. Every other file under the scopes — including
 * `apps/till/server/routes/correction.ts`, which must reach core only THROUGH the allowed service — stays
 * fully scanned. The allow-list is asserted by its own test below.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCOPES = ['src/checkout', 'apps/till'] as const;
const SOURCE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SKIP = new Set(['node_modules', 'dist', '.git', 'test-results', 'playwright-report']);
const FORBIDDEN_NAMES = new Set(['recordCorrection', 'recordTransaction', 'claimCorrectionKindIssuer']);
const isCorrectionModule = (path: string): boolean => /(?:^|\/)src\/core\/correction[^/]*$/.test(path);
const DEFINES_THE_NAMES = 'src/core/finalise.ts';
/** U-A4b (D-1128): the single file allowed to import `src/core/correction` and name `recordCorrection`. */
const ALLOWED_CORRECTION_FILES = new Set(['src/checkout/correction.ts']);

const posix = (path: string): string => relative(ROOT, path).split('\\').join('/');

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (SOURCE.test(name) && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

function parse(file: string, source: string): ts.SourceFile {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : /\.(?:js|mjs|cjs)$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
}

/** Module specifiers and forbidden names in one file, from the AST (comments and strings are not code). */
function scan(file: string, source: string): { specs: string[]; names: string[] } {
  const specs: string[] = [];
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined
      && ts.isStringLiteral(node.moduleSpecifier)) specs.push(node.moduleSpecifier.text);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
      && ts.isStringLiteral(node.moduleReference.expression)) specs.push(node.moduleReference.expression.text);
    else if (ts.isCallExpression(node) && node.arguments[0] !== undefined && ts.isStringLiteralLike(node.arguments[0])
      && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      specs.push(node.arguments[0].text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      specs.push(node.argument.literal.text);
    }
    if (ts.isIdentifier(node) && FORBIDDEN_NAMES.has(node.text)) names.push(node.text);
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
      && FORBIDDEN_NAMES.has(node.argumentExpression.text)) names.push(node.argumentExpression.text);
    ts.forEachChild(node, visit);
  };
  visit(parse(file, source));
  return { specs, names };
}

/** A relative specifier to a file on disk (TS resolution: `.js` -> `.ts`, extensionless, `index`). */
function resolveRelative(from: string, spec: string, exists: (p: string) => boolean): string | undefined {
  if (!spec.startsWith('.')) return undefined;
  const base = resolve(dirname(from), spec);
  const stem = base.replace(/\.(?:js|jsx|mjs|cjs)$/, '');
  for (const c of [base, `${stem}.ts`, `${stem}.tsx`, `${stem}.mts`, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (exists(c)) return c;
  }
  return undefined;
}

const isFile = (p: string): boolean => existsSync(p) && statSync(p).isFile();

interface Violation { readonly file: string; readonly why: string }

function violations(entries: readonly string[], read: (p: string) => string, exists: (p: string) => boolean): Violation[] {
  const out: Violation[] = [];
  // U-A4b: an allowed file (and everything reached THROUGH it) is exempt from rules 1-3.
  const allowedEntry = (file: string): boolean => ALLOWED_CORRECTION_FILES.has(posix(file));
  for (const file of entries) {
    if (allowedEntry(file)) continue;
    const { specs, names } = scan(file, read(file));
    for (const spec of specs) {
      const target = resolveRelative(file, spec, exists);
      if ((target !== undefined && isCorrectionModule(posix(target))) || /core\/correction/.test(spec)) {
        out.push({ file: posix(file), why: `imports ${spec}` });
      }
    }
    for (const name of names) out.push({ file: posix(file), why: `names ${name}` });
  }
  // Rule 3: the transitive closure over relative imports, with rule 2's name check on every file reached.
  const seen = new Map<string, { why: string; allowed: boolean }>(entries.map((e) => [e, { why: posix(e), allowed: allowedEntry(e) }]));
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.shift()!;
    const via = seen.get(file)!;
    for (const spec of scan(file, read(file)).specs) {
      const target = resolveRelative(file, spec, exists);
      if (target === undefined || seen.has(target)) continue;
      // Strict: the exemption covers the allowed file itself and ONLY the correction module reached from it —
      // not the allowed file's whole subtree (a hop sideways from it to core/correction stays RED).
      const targetAllowed = ALLOWED_CORRECTION_FILES.has(posix(target)) || (via.allowed && isCorrectionModule(posix(target)));
      seen.set(target, { why: `${via.why} -> ${posix(target)}`, allowed: targetAllowed });
      if (isCorrectionModule(posix(target))) {
        if (!targetAllowed) out.push({ file: posix(target), why: `reached via ${seen.get(target)!.why}` });
        continue;
      }
      queue.push(target);
      if (targetAllowed || posix(target) === DEFINES_THE_NAMES) continue;
      for (const name of scan(target, read(target)).names) {
        out.push({ file: posix(target), why: `names ${name}, reached via ${seen.get(target)!.why}` });
      }
    }
  }
  return out;
}

const realEntries = (): string[] => SCOPES.flatMap((s) => walk(join(ROOT, s)));
const disk = (p: string): string => readFileSync(p, 'utf8');

/** A virtual tree on top of the real one: planted files win. */
function planted(files: Record<string, string>, entries: readonly string[] = Object.keys(files)): Violation[] {
  const virtual = new Map(Object.entries(files).map(([k, v]) => [join(ROOT, k), v]));
  const read = (p: string): string => virtual.get(p) ?? disk(p);
  const exists = (p: string): boolean => virtual.has(p) || isFile(p);
  return violations(entries.map((e) => join(ROOT, e)), read, exists);
}

describe('U-K3b · AC-10 D-107 boundary: src/checkout and apps/till', () => {
  it('the real tree has no violation', () => {
    expect(violations(realEntries(), disk, isFile)).toEqual([]);
  });

  it('the scan sees the tree: the service is in scope, and it does reach src/core/finalise', () => {
    const files = realEntries().map(posix);
    expect(files).toContain('src/checkout/service.ts');
    expect(files.some((f) => f.startsWith('apps/till/'))).toBe(true);
    expect(scan('service.ts', disk(join(ROOT, 'src/checkout/service.ts'))).specs).toContain('../core/finalise');
    // ...and src/core/correction.ts exists, so the rule is not vacuously true.
    expect(isFile(join(ROOT, 'src/core/correction.ts'))).toBe(true);
  });

  it.each([
    ['a direct import', `import { recordCorrection } from '../core/correction';`],
    ['a type-only import', `import type { CorrectionInput } from '../core/correction';`],
    ['a dynamic import', `export const c = () => import('../core/correction');`],
    ['a re-export', `export * from '../core/correction';`],
    ['claimCorrectionKindIssuer from finalise', `import { claimCorrectionKindIssuer } from '../core/finalise';`],
    ['recordTransaction through a namespace', `import * as f from '../core/finalise'; export const r = f.recordTransaction;`],
    ['a string-keyed access', `import * as f from '../core/finalise'; export const r = f['recordTransaction'];`],
    ['a renamed binding', `import { recordCorrection as fix } from '../core/correction'; export { fix };`],
  ])('planted in src/checkout: %s is RED', (_label, source) => {
    expect(planted({ 'src/checkout/planted.ts': source }).length).toBeGreaterThan(0);
  });

  it('planted in apps/till: a hop through an innocent file outside the scope to src/core/correction is RED (transitive)', () => {
    const found = planted({
      'apps/till/shared/planted.ts': `import { helper } from '../../../src/format/planted-hop';\nexport const x = helper;`,
      'src/format/planted-hop.ts': `export * from '../core/correction';\nexport const helper = 1;`,
    }, ['apps/till/shared/planted.ts']);
    expect(found).toEqual([{
      file: 'src/core/correction.ts',
      why: 'reached via apps/till/shared/planted.ts -> src/format/planted-hop.ts -> src/core/correction.ts',
    }]);
  });

  it('planted: a re-export renaming recordTransaction in a file outside the scope, used as rt from src/checkout, is RED', () => {
    const found = planted({
      'src/checkout/planted.ts': `import { rt } from '../format/hop';
export const x = rt;`,
      'src/format/hop.ts': `export { recordTransaction as rt } from '../core/finalise';`,
    }, ['src/checkout/planted.ts']);
    expect(found).toEqual([{
      file: 'src/format/hop.ts',
      why: 'names recordTransaction, reached via src/checkout/planted.ts -> src/format/hop.ts',
    }]);
  });

  it('comments and strings are not code: naming it in prose stays green', () => {
    expect(planted({ 'src/checkout/planted.ts': `// recordCorrection is unreachable (D-107)\nexport const s = 'recordCorrection';` })).toEqual([]);
  });

  it('U-A4b (D-1128): the allow-list is exactly src/checkout/correction.ts, and it is the only exemption', () => {
    expect([...ALLOWED_CORRECTION_FILES]).toEqual(['src/checkout/correction.ts']);
    // the real service file exists and is the one allowed file
    const files = realEntries().map(posix);
    expect(files).toContain('src/checkout/correction.ts');
    // a SECOND src/checkout file importing core/correction is RED...
    expect(planted({ 'src/checkout/planted2.ts': `import { recordCorrection } from '../core/correction';\nexport const x = recordCorrection;` }).length).toBeGreaterThan(0);
    // ...and the till route file importing core/correction DIRECTLY (instead of through the service) is RED
    expect(planted({ 'apps/till/server/routes/correction.ts': `import { recordCorrection } from '../../../../src/core/correction';\nexport const x = recordCorrection;` }).length).toBeGreaterThan(0);
    // a hop from an apps/till file through the ALLOWED service file is green (that is the reviewed path)
    expect(planted({
      'apps/till/server/routes/correction.ts': `import { createCorrectionService } from '../../../../src/checkout/correction';\nexport const x = createCorrectionService;`,
    }, ['apps/till/server/routes/correction.ts'])).toEqual([]);
  });
});

describe('U-T3a (D-647/D-742) · no grant path at the till yet: src/checkout never reaches PIN verification', () => {
  const PIN_NAMES = new Set(['verifyEmployeePin', 'verifyEmployeePinAt', 'verifyPin']);
  const pinScan = (file: string, source: string): string[] => {
    const names: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) && PIN_NAMES.has(node.text)) names.push(node.text);
      ts.forEachChild(node, visit);
    };
    visit(parse(file, source));
    return names;
  };

  it('the real src/checkout tree names no PIN-verification entry point', () => {
    const offenders = realEntries().map(posix).filter((f) => f.startsWith('src/checkout/'))
      .filter((f) => pinScan(f, disk(join(ROOT, f))).length > 0);
    expect(offenders).toEqual([]);
  });

  it.each([
    ['a direct import', `import { verifyEmployeePin } from '../staff/pin-attempts';\nexport const v = verifyEmployeePin;`],
    ['a namespace call', `import * as p from '../staff/pin';\nexport const v = p.verifyPin;`],
  ])('planted in src/checkout: %s is RED (the grant path is U-T8a/U-T8c, not here)', (_label, source) => {
    const virtual = new Map([[join(ROOT, 'src/checkout/planted-pin.ts'), source]]);
    const f = 'src/checkout/planted-pin.ts';
    expect(pinScan(f, virtual.get(join(ROOT, f))!)).not.toEqual([]);
  });
});

describe('SECURITY-REVIEW-U-T8A · no till route hands the checkout service a manager approval (D-745: except the three approved U-T8c/U-T8b routes)', () => {
  /** The argument that is the `approval`, by method (`CheckoutService`). */
  const APPROVAL_AT: Readonly<Record<string, number>> = { updateLine: 3, removeLine: 2, clear: 1, closeUnpaid: 2 };
  const approvals = (file: string, source: string): string[] => {
    const found: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const at = Object.hasOwn(APPROVAL_AT, node.expression.name.text) ? APPROVAL_AT[node.expression.name.text]! : undefined;
        const arg = at === undefined ? undefined : node.arguments[at];
        if (arg !== undefined && !(ts.isIdentifier(arg) && arg.text === 'undefined')) found.push(node.getText());
        if (at !== undefined && node.arguments.some(ts.isSpreadElement)) found.push(node.getText());
      }
      ts.forEachChild(node, visit);
    };
    visit(parse(file, source));
    return found;
  };

  it('the real till server passes none beyond the three approved routes, and the scan sees its calls', () => {
    const files = realEntries().map(posix).filter((f) => f.startsWith('apps/till/server/'));
    expect(files).toContain('apps/till/server/routes.ts');
    const found = files.flatMap((f) => approvals(f, disk(join(ROOT, f))));
    // D-745 (6-A/6-B = A, D-1128): exactly the three approved routes pass the manager's tile + PIN inline
    // (combined-request shape 1) — change-with-approval (remove and update arms), clear-with-approval, close-unpaid.
    // Anything else — an approval token, a spread, any other route — stays RED.
    const APPROVED_SHAPE = 'approver: { employeeId: managerEmployeeId, pin: managerPin }';
    expect(found.length).toBe(4);   // removeLine + updateLine arms of change-with-approval, clear-with-approval, close-unpaid
    for (const call of found) expect(call).toContain(APPROVED_SHAPE);
    expect(found.filter((c) => c.startsWith('checkout.closeUnpaid(')).length).toBe(1);
    expect(disk(join(ROOT, 'apps/till/server/routes.ts'))).toContain('checkout.clear(operator, undefined, ');
  });

  it.each(['c.clear(op, body.approval, id)', 'c.removeLine(id, op, { orderId })', 'c.updateLine(id, change, op, approval)', 'c.clear(...args)'])(
    'planted: %s is RED', (call) => { expect(approvals('apps/till/server/planted.ts', call)).not.toEqual([]); });
});
