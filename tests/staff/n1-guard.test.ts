/**
 * U-A5b — the N-1 guard and the D-516 gate, as static checks (AUTH-DESIGN §7; D-499 h, D-512, D-516, D-524).
 *
 *   1. Nothing under `apps/` or `tools/` imports `signIn`, `verifyEmployeePin`, `resolveOperator`, `signOut`,
 *      `bootstrap*`/`recoverManagerPin`, or the `staff.manage` lifecycle's PIN-guessing entry (`changeOwnPin`) — by
 *      name, by namespace, by `export *`, by dynamic `import()`, or by `require`. A namespace, star or dynamic import of
 *      anything in `src/staff` is itself a violation: it cannot be shown not to reach them. These are the functions
 *      that guess, mint or set a PIN; no route, IPC, UI or CLI under those trees may reach them until a reviewed
 *      route unit meets PLAN-AUTH-UNITS §5 and carves out a file-specific exception (D-499 (h) is retired, D-582). The
 *      reviewed exceptions are `ALLOWED_IN_FILE` below (U-A6 D-796: the catalogue admin; U-A7b D-867: the till server's
 *      `auth.ts` and `dev-staff.ts`, which replace the D-691 `boot.ts` adapter exception).
 *   2. The bootstrap/recover import boundary stays: the ONLY importers of `src/staff/bootstrap` are `cli.ts` and tests;
 *      nothing under `apps/` and not the barrel imports it (the S-U1b boundary test pins the same from the other side).
 *   3. `recordCorrection` is not importable from `apps/` or `tools/` either (D-107 stands until a route's exposure is approved).
 *   4. D-516: `deactivateEmployeeAt` and `changeEmployeeRoleAt` each call `endSessionsForEmployee` — the gate that lets
 *      U-A5 merge. (The behavioural proof is `manage.test.ts`; this is the tripwire against deleting the call.)
 *
 * Specifiers and call expressions are read from the TypeScript AST, so comments and strings cannot fool the check.
 * Each rule is shown RED on a planted source. Stated limit: a computed specifier (`import(name)`) is visible only as
 * "dynamic import of something unresolvable"; code review covers the rest.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCE_EXT = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;

/** Functions that guess, mint or set a PIN, or open a session, or write a correction. */
const BANNED_NAMES = new Set([
  'signIn',
  'verifyEmployeePin',
  'resolveOperator',
  'signOut',
  'bootstrap',
  'bootstrapManagerPin',
  'recoverManagerPin',
  'recover',
  'changeOwnPin',
  'setOwnPin',
  'startPinReset',
  'clearEmployeeLock',
  'changeEmployeeRole',
  'deactivateEmployee',
  'createManagerOnHost',
  'authoriseAction',
  'recordCorrection',
  // D-739 (review H-1): the test-clock `…At` variants and the grant-free internals are as dangerous as their gated twins.
  'verifyEmployeePinAt',
  'authoriseActionAt',
  'changeEmployeeRoleAt',
  'deactivateEmployeeAt',
  'startPinResetAt',
  'setOwnPinAt',
  'changeOwnPinAt',
  'clearEmployeeLockAt',
  'bootstrapManagerPinAt',
  'recoverManagerPinAt',
  'insertEmployee',
  'lockCredentialRow',
  'appendAccountChanged',
]);

const rel = (abs: string): string => relative(REPO_ROOT, abs).split('\\').join('/');

/**
 * In an excepted file, the excepted names may appear only as the import specifier and as the callee of a direct call —
 * never exported, re-exported, assigned, stored in an object or passed as a value — so the file cannot hand them on to
 * another `apps/` module (which the import scan would not see through a local `./boot` specifier).
 */
function nonCallUses(file: string, source: string, names: ReadonlySet<string>): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportSpecifier(node) && node.propertyName !== undefined && names.has(node.propertyName.text) && node.name.text !== node.propertyName.text) {
      out.push(`${rel(file)}: ${node.propertyName.text} imported under another name (${node.name.text})`);
    }
    if (ts.isIdentifier(node) && names.has(node.text)) {
      const p = node.parent;
      const isImportSpecifier = ts.isImportSpecifier(p);
      const isDirectCallee = ts.isCallExpression(p) && p.expression === node;
      if (!isImportSpecifier && !isDirectCallee) {
        out.push(`${rel(file)}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}: ${node.text} used other than as a direct call`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function filesUnder(dir: string): string[] {
  const abs = join(REPO_ROOT, dir);
  if (!existsSync(abs)) return [];
  const out: string[] = [];
  for (const name of readdirSync(abs)) {
    if (name === 'node_modules') continue;
    const path = join(abs, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(rel(path)));
    else if (SOURCE_EXT.test(name)) out.push(path);
  }
  return out;
}

function resolveSpec(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec);
  const stripped = base.replace(/\.(?:js|mjs|cjs)$/, '');
  for (const candidate of [base, `${stripped}.ts`, `${stripped}.tsx`, `${stripped}.mts`, join(base, 'index.ts')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return base;
}

const intoStaffOrCorrection = (target: string | null): boolean =>
  target !== null && (rel(target).startsWith('src/staff') || /^src\/core\/correction(?:\.ts)?$/.test(rel(target)) || /^src\/core\/index(?:\.ts)?$/.test(rel(target)) || rel(target) === 'src/core');

/**
 * File-specific exceptions (D-796, U-A6; D-867, U-A7b — the reviewed route units rule 1 anticipates). EXACT file, EXACT names,
 * nothing else: the admin's sign-in route verifies a manager PIN, and its host-side boot creates the dev manager and sets its PIN
 * from the TTY (PLAN-AUTH-UNITS §3.1, D-578); the till's `auth.ts` signs in, resolves a bearer token and signs out, and
 * `dev-staff.ts` seeds the till's dev people (§4.2). A different file, or any other banned name in these files, still fails.
 */
const ALLOWED_IN_FILE: Readonly<Record<string, ReadonlySet<string>>> = {
  'apps/catalogue-admin/server.ts': new Set(['verifyEmployeePin']),
  'apps/catalogue-admin/boot.ts': new Set(['bootstrapManagerPin', 'createManagerOnHost']),
  // U-A7b (D-867, PLAN-AUTH-UNITS §4.2/§5): the till's one door to sign-in/sign-out/bearer resolve, and its dev-staff seeding
  // (the till's analogue of the admin's boot). Each is used ONLY as a direct call (`nonCallUses`, below). They replace the
  // D-691 `boot.ts` exception, which U-A7b deletes together with the dev-operator adapter.
  'apps/till/server/auth.ts': new Set(['signIn', 'resolveOperator', 'signOut']),
  'apps/till/server/dev-staff.ts': new Set(['bootstrapManagerPin', 'createManagerOnHost']),
};

/**
 * MG-1 (review of cee3425): an exception must not be launderable. A file holding one may export NONE of its allowed
 * names, under any alias or form, and may not `export *`; otherwise another `apps/`/`tools/` file could import the
 * name from it and pass the guard. Returns the offending exports. Stated limit: a name smuggled through a wrapper
 * function or object is a behaviour, not an export form; code review covers it.
 */
function launderingExports(allowed: ReadonlySet<string>, source: string): string[] {
  const sf = ts.createSourceFile('exception.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const local = new Set(allowed); // the allowed names plus every local alias of them
  for (const st of sf.statements) {
    const bindings = ts.isImportDeclaration(st) ? st.importClause?.namedBindings : undefined;
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const el of bindings.elements) if (allowed.has((el.propertyName ?? el.name).text)) local.add(el.name.text);
    }
  }
  const out: string[] = [];
  const exported = (text: string): boolean => local.has(text);
  for (const st of sf.statements) {
    if (ts.isExportDeclaration(st) && !st.isTypeOnly) {
      if (st.exportClause === undefined || ts.isNamespaceExport(st.exportClause)) out.push('export *');
      else for (const el of st.exportClause.elements) if (exported((el.propertyName ?? el.name).text) || exported(el.name.text)) out.push(`export of ${el.name.text}`);
    } else if (ts.isExportAssignment(st) && ts.isIdentifier(st.expression) && exported(st.expression.text)) {
      out.push(`export default ${st.expression.text}`);
    } else if (ts.canHaveModifiers(st) && ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) === true) {
      if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          if ((ts.isIdentifier(d.name) && exported(d.name.text)) || (d.initializer !== undefined && ts.isIdentifier(d.initializer) && exported(d.initializer.text))) out.push(`export const ${d.name.getText(sf)}`);
        }
      } else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name !== undefined && exported(st.name.text)) {
        out.push(`export ${st.name.text}`);
      }
    }
  }
  return out;
}

/** Violations of rule 1 + 3 in one source. */
function bannedImports(file: string, source: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: string[] = [];
  const flag = (what: string, spec: string): void => void out.push(`${rel(file)}: ${what} from '${spec}'`);
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      if (intoStaffOrCorrection(resolveSpec(file, spec))) {
        const clause = node.importClause;
        const bindings = clause?.namedBindings;
        if (clause?.name !== undefined) flag('default import', spec);
        if (bindings !== undefined && ts.isNamespaceImport(bindings)) flag('namespace import', spec);
        if (bindings !== undefined && ts.isNamedImports(bindings)) {
          for (const el of bindings.elements) {
            const imported = (el.propertyName ?? el.name).text;
            if (BANNED_NAMES.has(imported) && ALLOWED_IN_FILE[rel(file)]?.has(imported) !== true) flag(`import of ${imported}`, spec);
          }
        }
        if (clause === undefined) flag('side-effect import', spec);
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      if (intoStaffOrCorrection(resolveSpec(file, spec))) {
        if (node.exportClause === undefined || ts.isNamespaceExport(node.exportClause)) flag('export *', spec);
        else for (const el of node.exportClause.elements) if (BANNED_NAMES.has((el.propertyName ?? el.name).text)) flag(`re-export of ${(el.propertyName ?? el.name).text}`, spec);
      }
    } else if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      if (isImport || isRequire) {
        if (first !== undefined && ts.isStringLiteralLike(first)) {
          if (intoStaffOrCorrection(resolveSpec(file, first.text))) flag(isImport ? 'dynamic import' : 'require', first.text);
        } else {
          flag(isImport ? 'dynamic import of a computed specifier' : 'require of a computed specifier', '<computed>');
        }
      }
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      const spec = node.moduleReference.expression.text;
      if (intoStaffOrCorrection(resolveSpec(file, spec))) flag('import =', spec);
    } else if (ts.isImportTypeNode(node)) {
      // type-only: erased at runtime, harmless
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** Every file that imports `src/staff/bootstrap` (the cores), by resolved path. */
const HOST_ONLY = /^src\/staff\/(?:bootstrap|host-create)(?:\.ts)?$/;
function importersOfBootstrap(file: string, source: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    const spec =
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)
        ? node.moduleSpecifier.text
        : undefined;
    if (spec !== undefined) {
      const target = resolveSpec(file, spec);
      if (target !== null && HOST_ONLY.test(rel(target))) out.push(rel(file));
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/**
 * The files holding an exception (ALLOWED_IN_FILE) are not a relay: only files in their own app
 * directory may import them (U-A6 review nit, added at integration, merge-queue row 46). Any `apps/`/`tools/` file
 * elsewhere that imports one — statically, by re-export, dynamically or by `require` — fails. That closes cross-app
 * relays; a wrapper exported to a file in the SAME directory (e.g. `bootAdmin`, `DevOperatorService`) remains code
 * review's (stated limit).
 */
const EXCEPTION_FILE_HOME: Readonly<Record<string, string>> = {
  'apps/catalogue-admin/server.ts': 'apps/catalogue-admin/',
  'apps/catalogue-admin/boot.ts': 'apps/catalogue-admin/',
  'apps/till/server/auth.ts': 'apps/till/server/',
  'apps/till/server/dev-staff.ts': 'apps/till/server/',
};
function importsOfExceptionFiles(file: string, source: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: string[] = [];
  const check = (spec: string): void => {
    const target = resolveSpec(file, spec);
    if (target === null) return;
    const home = EXCEPTION_FILE_HOME[rel(target)];
    if (home !== undefined && !rel(file).startsWith(home)) out.push(`${rel(file)}: imports ${rel(target)}`);
  };
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      check(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node)) {
      const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      const [first] = node.arguments;
      if ((isImport || isRequire) && first !== undefined && ts.isStringLiteralLike(first)) check(first.text);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      check(node.moduleReference.expression.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

describe('N-1: nothing under apps/ or tools/ reaches the PIN/session/correction entry points', () => {
  const trees = ['apps', 'tools'];

  it('scans real files in both trees', () => {
    for (const tree of trees) expect(filesUnder(tree).length, tree).toBeGreaterThan(0);
  });

  it('no file under apps/ or tools/ imports a banned name from src/staff or src/core/correction', () => {
    const violations = trees.flatMap((tree) => filesUnder(tree).flatMap((f) => bannedImports(f, readFileSync(f, 'utf8'))));
    expect(violations).toEqual([]);
  });

  it('every ALLOWED_IN_FILE entry is still needed (a stale name fails, so it is removed with the code it excuses)', () => {
    for (const [file, names] of Object.entries(ALLOWED_IN_FILE)) {
      const sf = ts.createSourceFile(file, readFileSync(join(REPO_ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const imported = new Set<string>();
      for (const st of sf.statements) {
        const bindings = ts.isImportDeclaration(st) ? st.importClause?.namedBindings : undefined;
        if (bindings !== undefined && ts.isNamedImports(bindings)) for (const el of bindings.elements) imported.add((el.propertyName ?? el.name).text);
      }
      for (const name of names) expect(imported.has(name), `${file} ${name}`).toBe(true);
    }
  });

  it('D-691 is retired: apps/till/server/boot.ts imports NO banned name (the dev-operator adapter, its dev PIN and its exception are gone)', () => {
    const boot = join(REPO_ROOT, 'apps/till/server/boot.ts');
    expect(bannedImports(boot, readFileSync(boot, 'utf8'))).toEqual([]);
    expect(bannedImports(boot, "import { signIn, resolveOperator } from '../../../src/staff';")).toHaveLength(2);
  });

  it('the till exceptions are file-specific: the same imports in another apps/till file are still RED', () => {
    const other = join(REPO_ROOT, 'apps/till/server/routes.ts');
    expect(bannedImports(other, "import { signIn, resolveOperator, signOut } from '../../../src/staff';")).toHaveLength(3);
    expect(bannedImports(join(REPO_ROOT, 'apps/till/server/server.ts'), "import { bootstrapManagerPin } from '../../../src/staff/bootstrap';")).toHaveLength(1);
  });

  it.each([
    ["import { verifyEmployeePin } from '../../../src/staff';", 'another banned name'],
    ["import * as s from '../../../src/staff';", 'a namespace import'],
    ["import { authoriseAction } from '../../../src/staff';", 'a grant'],
    ["import { clearEmployeeLock } from '../../../src/staff';", 'a lock clear'],
    ["import { bootstrapManagerPin } from '../../../src/staff/bootstrap';", 'a bootstrap core (auth.ts is not dev-staff.ts)'],
  ])('apps/till/server/auth.ts is name-exact: %s (%s) stays RED', (source) => {
    expect(bannedImports(join(REPO_ROOT, 'apps/till/server/auth.ts'), source).length).toBeGreaterThan(0);
  });

  it.each([
    ["import { signIn } from '../../../src/staff';", 'a session function (dev-staff.ts is not auth.ts)'],
    ["import { recoverManagerPin } from '../../../src/staff/bootstrap';", 'recover'],
    ["import { verifyEmployeePin } from '../../../src/staff';", 'a PIN check'],
  ])('apps/till/server/dev-staff.ts is name-exact: %s (%s) stays RED', (source) => {
    expect(bannedImports(join(REPO_ROOT, 'apps/till/server/dev-staff.ts'), source).length).toBeGreaterThan(0);
  });

  it('no apps/ or tools/ file outside an exception file\'s own app directory imports that file (exception files are not a relay)', () => {
    for (const f of Object.keys(EXCEPTION_FILE_HOME)) expect(existsSync(join(REPO_ROOT, f)), f).toBe(true);
    const offenders = trees.flatMap((tree) => filesUnder(tree).flatMap((f) => importsOfExceptionFiles(f, readFileSync(f, 'utf8'))));
    expect(offenders).toEqual([]);
    const planted = join(REPO_ROOT, 'apps/till/server/planted.ts');
    expect(importsOfExceptionFiles(planted, "import { createAdminServer } from '../../catalogue-admin/server';")).toHaveLength(1);
    expect(importsOfExceptionFiles(join(REPO_ROOT, 'tools/planted.ts'), "export * from '../apps/till/server/auth';")).toHaveLength(1);
    expect(importsOfExceptionFiles(join(REPO_ROOT, 'apps/catalogue-admin/planted.ts'), "const m = await import('../till/server/dev-staff');")).toHaveLength(1);
    expect(importsOfExceptionFiles(join(REPO_ROOT, 'tools/planted.ts'), "const b = require('../apps/catalogue-admin/boot');")).toHaveLength(1);
    expect(importsOfExceptionFiles(join(REPO_ROOT, 'tools/planted.ts'), "import b = require('../apps/catalogue-admin/server');")).toHaveLength(1);
    expect(importsOfExceptionFiles(join(REPO_ROOT, 'apps/catalogue-admin/planted.ts'), "import { bootAdmin } from './boot';")).toEqual([]);
    // U-A7b: the till's own directory may import its exception files; the admin and tools may not
    expect(importsOfExceptionFiles(join(REPO_ROOT, 'apps/till/server/planted.ts'), "import { createTillAuth } from './auth';")).toEqual([]);
    expect(importsOfExceptionFiles(join(REPO_ROOT, 'apps/catalogue-admin/planted.ts'), "import { createTillAuth } from '../till/server/auth';")).toHaveLength(1);
  });

  it('the till exception files use their excepted names only as direct calls (they cannot hand them on to another apps/ module)', () => {
    for (const file of ['apps/till/server/auth.ts', 'apps/till/server/dev-staff.ts']) {
      const abs = join(REPO_ROOT, file);
      expect(nonCallUses(abs, readFileSync(abs, 'utf8'), ALLOWED_IN_FILE[file]!), file).toEqual([]);
    }
    const boot = join(REPO_ROOT, 'apps/till/server/auth.ts');
    const BOOT_EXCEPTED_NAMES = ALLOWED_IN_FILE['apps/till/server/auth.ts']!;
    for (const planted of [
      "import { signIn } from '../../../src/staff'; export { signIn };",
      "import { signIn } from '../../../src/staff'; export const x = signIn;",
      "import { signIn } from '../../../src/staff'; export default signIn;",
      "import { resolveOperator } from '../../../src/staff'; export function f() { return { resolveOperator }; }",
      "import { signIn as x } from '../../../src/staff'; export { x };",
    ]) expect(nonCallUses(boot, planted, BOOT_EXCEPTED_NAMES), planted).toHaveLength(1);
  });

  describe('each rule goes RED on a planted source', () => {
    const planted = join(REPO_ROOT, 'apps/till/server/planted.ts');
    it.each([
      ["import { signIn } from '../../../src/staff';", 'import of signIn'],
      ["import { verifyEmployeePin as v } from '../../../src/staff/pin-attempts';", 'import of verifyEmployeePin'],
      ["import { resolveOperator, signOut } from '../../../src/staff/session';", 'import of resolveOperator'],
      ["import { bootstrapManagerPin } from '../../../src/staff/bootstrap';", 'import of bootstrapManagerPin'],
      ["import { recoverManagerPin } from '../../../src/staff/bootstrap';", 'import of recoverManagerPin'],
      ["import { setOwnPin } from '../../../src/staff';", 'import of setOwnPin'],
      ["import { startPinReset } from '../../../src/staff/manage';", 'import of startPinReset'],
      ["import { clearEmployeeLock } from '../../../src/staff/manage';", 'import of clearEmployeeLock'],
      ["import { changeEmployeeRole } from '../../../src/staff';", 'import of changeEmployeeRole'],
      ["import { deactivateEmployee } from '../../../src/staff';", 'import of deactivateEmployee'],
      ["import { createManagerOnHost } from '../../../src/staff/host-create';", 'import of createManagerOnHost'],
      ["import { changeOwnPin } from '../../../src/staff/manage';", 'import of changeOwnPin'],
      ["import { recordCorrection } from '../../../src/core/correction';", 'import of recordCorrection'],
      ["import { verifyEmployeePinAt } from '../../../src/staff/pin-attempts';", 'import of verifyEmployeePinAt'],
      ["import { authoriseActionAt } from '../../../src/staff/authority';", 'import of authoriseActionAt'],
      ["import { changeEmployeeRoleAt } from '../../../src/staff/manage';", 'import of changeEmployeeRoleAt'],
      ["import { deactivateEmployeeAt } from '../../../src/staff/manage';", 'import of deactivateEmployeeAt'],
      ["import { startPinResetAt } from '../../../src/staff/manage';", 'import of startPinResetAt'],
      ["import { setOwnPinAt } from '../../../src/staff/manage';", 'import of setOwnPinAt'],
      ["import { changeOwnPinAt } from '../../../src/staff/manage';", 'import of changeOwnPinAt'],
      ["import { clearEmployeeLockAt } from '../../../src/staff/manage';", 'import of clearEmployeeLockAt'],
      ["import { bootstrapManagerPinAt } from '../../../src/staff/bootstrap';", 'import of bootstrapManagerPinAt'],
      ["import { recoverManagerPinAt } from '../../../src/staff/bootstrap';", 'import of recoverManagerPinAt'],
      ["import { insertEmployee } from '../../../src/staff/employees';", 'import of insertEmployee'],
      ["import { lockCredentialRow } from '../../../src/staff/pin-attempts';", 'import of lockCredentialRow'],
      ["import { appendAccountChanged } from '../../../src/staff/pin-attempts';", 'import of appendAccountChanged'],
      ["import * as staff from '../../../src/staff';", 'namespace import'],
      ["import staff from '../../../src/staff/session';", 'default import'],
      ["export * from '../../../src/staff';", 'export *'],
      ["export { signIn } from '../../../src/staff';", 're-export of signIn'],
      ["const s = await import('../../../src/staff');", 'dynamic import'],
      ["const s = require('../../../src/staff');", 'require'],
      ["const s = await import(name);", 'computed specifier'],
      ["import '../../../src/staff/session';", 'side-effect import'],
    ])('%s', (source, needle) => {
      const v = bannedImports(planted, source);
      expect(v.length).toBeGreaterThan(0);
      expect(v.join('\n')).toContain(needle);
    });

    it('the U-A6 exceptions are exact: right file + right name passes; any other name, or the same name elsewhere, fails', () => {
      const server = join(REPO_ROOT, 'apps/catalogue-admin/server.ts');
      const boot = join(REPO_ROOT, 'apps/catalogue-admin/boot.ts');
      expect(bannedImports(server, "import { verifyEmployeePin } from '../../src/staff/index';")).toEqual([]);
      expect(bannedImports(boot, "import { bootstrapManagerPin } from '../../src/staff/bootstrap';")).toEqual([]);
      expect(bannedImports(boot, "import { createManagerOnHost } from '../../src/staff/host-create';")).toEqual([]);
      expect(bannedImports(server, "import { bootstrapManagerPin } from '../../src/staff/bootstrap';")).toHaveLength(1);
      expect(bannedImports(boot, "import { verifyEmployeePin } from '../../src/staff/index';")).toHaveLength(1);
      expect(bannedImports(boot, "import { recoverManagerPin, clearEmployeeLock } from '../../src/staff/bootstrap';")).toHaveLength(2);
      expect(bannedImports(join(REPO_ROOT, 'apps/catalogue-admin/main.ts'), "import { verifyEmployeePin } from '../../src/staff/index';")).toHaveLength(1);
      expect(bannedImports(join(REPO_ROOT, 'apps/till/server/boot.ts'), "import { verifyEmployeePin } from '../../../src/staff/index';")).toHaveLength(1);
    });

    it('MG-1 · the files holding an exception export none of their allowed names (any form), and every laundering form goes RED', () => {
      for (const [file, allowed] of Object.entries(ALLOWED_IN_FILE)) {
        expect(launderingExports(allowed, readFileSync(join(REPO_ROOT, file), 'utf8')), file).toEqual([]);
      }
      const allowed = new Set(['verifyEmployeePin']);
      const head = "import { verifyEmployeePin as v } from '../../src/staff/index';\n";
      for (const body of [
        'export { verifyEmployeePin };',
        'export { v };',
        'export { v as check };',
        "export { verifyEmployeePin } from '../../src/staff/index';",
        "export * from '../../src/staff/index';",
        'export default v;',
        'export const check = v;',
        'export const verifyEmployeePin = 1;',
        'export function verifyEmployeePin() {}',
      ]) {
        expect(launderingExports(allowed, head + body), body).not.toEqual([]);
      }
      expect(launderingExports(allowed, head + 'export const unrelated = 1;\nexport function other() { return v; }')).toEqual([]);
    });

    it('allows an import of a harmless name, and a comment that mentions a banned one', () => {
      expect(bannedImports(planted, "import { listEmployees } from '../../../src/staff';")).toEqual([]);
      expect(bannedImports(planted, "// import { signIn } from '../../../src/staff';")).toEqual([]);
    });
  });
});

describe('the bootstrap/recover import boundary (D-512) stays', () => {
  it('the only importers of src/staff/bootstrap and src/staff/host-create under src/, apps/, tools/ and db/ are cli.ts, the catalogue admin\'s host-side boot (D-796) and the till\'s dev-staff.ts (D-867)', () => {
    const files = [...filesUnder('src'), ...filesUnder('apps'), ...filesUnder('tools'), ...filesUnder('db')];
    const importers = files.flatMap((f) => importersOfBootstrap(f, readFileSync(f, 'utf8')));
    expect([...new Set(importers)].sort()).toEqual(['apps/catalogue-admin/boot.ts', 'apps/till/server/dev-staff.ts', 'src/staff/cli.ts']);
  });

  it('cli-main.ts is the only importer of cli.ts, and the barrel exports neither', () => {
    const importersOfCli = filesUnder('src').filter((f) => /from '\.\/cli'/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(importersOfCli).toEqual(['src/staff/cli-main.ts']);
    const barrel = readFileSync(join(REPO_ROOT, 'src/staff/index.ts'), 'utf8');
    expect(barrel).not.toMatch(/from '\.\/(?:bootstrap|host-create|cli|cli-main)'/);
  });

  it('is RED on a planted importer', () => {
    expect(importersOfBootstrap(join(REPO_ROOT, 'tools/staff/planted.ts'), "import { bootstrapManagerPin } from '../../src/staff/bootstrap';")).toHaveLength(1);
    expect(importersOfBootstrap(join(REPO_ROOT, 'apps/till/server/planted.ts'), "import { createManagerOnHost } from '../../../src/staff/host-create';")).toHaveLength(1);
    expect(importersOfBootstrap(join(REPO_ROOT, 'src/staff/index.ts'), "export * from './host-create';")).toHaveLength(1);
    expect(importersOfBootstrap(join(REPO_ROOT, 'src/staff/index.ts'), "export * from './bootstrap';")).toHaveLength(1);
  });
});

describe('D-516: every deactivation and role change ends the employee\'s sessions', () => {
  const manage = join(REPO_ROOT, 'src/staff/manage.ts');
  const sf = ts.createSourceFile(manage, readFileSync(manage, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

  /** Reason literals passed to endSessionsForEmployee inside the named function. */
  function endSessionReasons(fnName: string): string[] {
    const reasons: string[] = [];
    let found = false;
    const visitFn = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'endSessionsAfterCommit') {
        const arg = node.arguments[3];
        if (arg !== undefined && ts.isStringLiteralLike(arg)) reasons.push(arg.text);
      }
      ts.forEachChild(node, visitFn);
    };
    const find = (node: ts.Node): void => {
      if (ts.isFunctionDeclaration(node) && node.name?.text === fnName) {
        found = true;
        visitFn(node);
      }
      ts.forEachChild(node, find);
    };
    find(sf);
    expect(found, fnName).toBe(true);
    return reasons;
  }

  it('the helper they call really calls endSessionsForEmployee, with the reason it was given', () => {
    const text = readFileSync(manage, 'utf8');
    const start = text.indexOf('async function endSessionsAfterCommit(');
    expect(start).toBeGreaterThan(0);
    expect(text.slice(start, text.indexOf('\n}\n', start))).toMatch(/endSessionsForEmployee\(db, sessions, \{ employeeId, reason \}\)/);
  });

  it('deactivateEmployeeAt ends sessions with reason deactivated; changeEmployeeRoleAt with role_changed', () => {
    expect(endSessionReasons('deactivateEmployeeAt')).toEqual(['deactivated']);
    expect(endSessionReasons('changeEmployeeRoleAt')).toEqual(['role_changed']);
  });

  it('no other function in src/staff writes employee.role or employee.deactivated_at (the two setters are the only writers)', () => {
    const writers = filesUnder('src')
      .filter((f) => rel(f).startsWith('src/'))
      .flatMap((f) => {
        const text = readFileSync(f, 'utf8');
        const hits: string[] = [];
        if (/UPDATE\s+employee\s+SET[^`'"]*\b(?:role|deactivated_at)\b/i.test(text)) hits.push(rel(f));
        return hits;
      });
    expect(writers).toEqual(['src/staff/manage.ts']);
  });
});

describe('lock order (D-531): employee row first, credential row second — pinned as source order (PGlite cannot deadlock)', () => {
  const body = (file: string, fn: string): string => {
    const text = readFileSync(join(REPO_ROOT, file), 'utf8');
    const start = text.indexOf(`async function ${fn}(`);
    expect(start, `${file} ${fn}`).toBeGreaterThanOrEqual(0);
    const next = text.indexOf('\nexport ', start + 10);
    return text.slice(start, next === -1 ? undefined : next);
  };

  it('attemptInTransaction (inside verifyEmployeePinAt) locks the employee (FOR NO KEY UPDATE) before the credential', () => {
    const fn = body('src/staff/pin-attempts.ts', 'attemptInTransaction');
    const employee = fn.indexOf('readEmployeeLocked(');
    const credential = fn.indexOf('lockCredentialRow(');
    expect(employee).toBeGreaterThan(0);
    expect(credential).toBeGreaterThan(employee);
    expect(readFileSync(join(REPO_ROOT, 'src/staff/pin-attempts.ts'), 'utf8')).toMatch(/FROM employee WHERE id = \$1 AND company_id = \$2 FOR NO KEY UPDATE/);
  });

  it.each(['changeOwnPinAt', 'setOwnPinAt', 'clearEmployeeLockAt', 'startPinResetAt', 'changeEmployeeRoleAt', 'deactivateEmployeeAt'])(
    '%s takes lockSubject / the manager locks before any credential lock',
    (fn) => {
      const text = body('src/staff/manage.ts', fn);
      const txStart = text.indexOf('transaction(');
      const inTx = text.slice(txStart);
      const subject = Math.min(...['lockSubject(', 'lockActiveManagers('].map((m) => (inTx.indexOf(m) === -1 ? Infinity : inTx.indexOf(m))));
      const credential = Math.min(...['lockCredentialRow(', 'writeOwedPin(', 'FROM employee_credential'].map((m) => (inTx.indexOf(m) === -1 ? Infinity : inTx.indexOf(m))));
      expect(subject).toBeLessThan(Infinity);
      if (credential !== Infinity) expect(subject).toBeLessThan(credential);
    },
  );
});

/**
 * D-508 / D-739. The `…At` test-clock variants and the grant-free internals are confined to the modules that define or
 * wrap them. Identifier nodes only (comments and strings do not count); `tests/` are exempt.
 */
describe('the …At clock variants and grant-free internals stay inside their modules (D-508)', () => {
  const ALLOWED: Record<string, readonly string[]> = {
    verifyEmployeePinAt: ['pin-attempts', 'manage', 'authority'],
    authoriseActionAt: ['authority'],
    changeEmployeeRoleAt: ['manage'],
    deactivateEmployeeAt: ['manage'],
    startPinResetAt: ['manage'],
    setOwnPinAt: ['manage'],
    changeOwnPinAt: ['manage'],
    clearEmployeeLockAt: ['manage'],
    bootstrapManagerPinAt: ['bootstrap'],
    recoverManagerPinAt: ['bootstrap'],
    insertEmployee: ['employees', 'host-create'],
    lockCredentialRow: ['pin-attempts', 'manage'],
    appendAccountChanged: ['pin-attempts', 'manage'],
  };

  const identifiersIn = (file: string, source: string): Set<string> => {
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const found = new Set<string>();
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) found.add(node.text);
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return found;
  };

  /** Where each name appears as an identifier, by path relative to the repo. */
  const usage = (names: readonly string[], files: string[]): Map<string, string[]> => {
    const out = new Map<string, string[]>(names.map((n) => [n, []]));
    for (const f of files) {
      const ids = identifiersIn(f, readFileSync(f, 'utf8'));
      for (const n of names) if (ids.has(n)) out.get(n)!.push(rel(f));
    }
    return out;
  };

  it.each(Object.keys(ALLOWED))('%s appears only in %s', (name) => {
    const files = [...filesUnder('src'), ...filesUnder('apps'), ...filesUnder('tools'), ...filesUnder('db')];
    const where = usage([name], files).get(name)!;
    const expected = ALLOWED[name]!.map((m) => `src/staff/${m}.ts`);
    expect(where.filter((f) => !expected.includes(f))).toEqual([]);
    expect(where.length, `${name} is defined somewhere`).toBeGreaterThan(0);
  });

  it('goes RED on a planted use outside its modules', () => {
    const planted = join(REPO_ROOT, 'src/staff/planted.ts');
    const ids = identifiersIn(planted, "import { authoriseActionAt } from './authority'; authoriseActionAt;");
    expect(ids.has('authoriseActionAt')).toBe(true);
    expect(ALLOWED.authoriseActionAt!.map((m) => `src/staff/${m}.ts`)).not.toContain(rel(planted));
  });
});
