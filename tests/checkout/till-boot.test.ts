/**
 * U-K5a — the till's in-process dev boot (`apps/till/server/boot.ts`, `dev-key.ts`; PLAN §3, D-418, D-421).
 *
 * A boot plus one cash sale gives a stored receipt whose signature verifies against the dev certificate,
 * and each of the reviewer's "crosses the line → stop" conditions 1–9 is asserted here or in
 * `signer.test.ts` (5, 6, 8's type half). The boot is always in-memory PGlite, whatever `DATABASE_URL` says.
 */
import { X509Certificate } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import { bootTill, TILL_KEY_VERSION, type TillInstance } from '../../apps/till/server/boot';
import { DEV_CERT_MARKER, generateTillDevKey, isDevEnvironment } from '../../apps/till/server/dev-key';
import { isSeedableEnvironment } from '../../apps/till/server/dev-staff';
import { SEED_COMPANY } from '../../src/catalogue/seed';
import type { createPGliteDriver } from '../../src/db/pglite';
import { walkChain } from '../../src/signing/chain';
import { verifyAgainstCertificate } from '../../src/signing/dev-key-driver';
import type { OperatorContext } from '../../src/staff';
import { bootOpts, staffId, TEST_PINS } from './till-server/helpers';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const posix = (p: string): string => relative(ROOT, p).split('\\').join('/');
const SKIP = new Set(['node_modules', 'dist', '.git', 'test-results', 'playwright-report', 'coverage']);
const SOURCE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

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

/** The real sign-in (U-A7b): the tapped dev person + their test PIN -> the live operator behind the token. */
async function operatorFor(till: TillInstance, who: 'manager' | 'staff-1' | 'staff-2' = 'staff-1'): Promise<OperatorContext> {
  const outcome = await till.auth.startSession(staffId(till, who), TEST_PINS[who]);
  if (outcome.kind !== 'ok') throw new Error(`test sign-in refused: ${outcome.kind}`);
  const operator = till.auth.resolve(outcome.token);
  if (operator === undefined) throw new Error('test sign-in: the token did not resolve');
  return operator;
}

/** One cash sale of the first product that needs no modifier choice. */
async function oneCashSale(till: TillInstance, operator?: OperatorContext) {
  const op = operator ?? await operatorFor(till);
  // U-D12: the checkout drawer gate is ON in boot.ts (D-670/D-711), so the cash sale opens the drawer first.
  await till.drawer.openDrawer(op, { floatMinor: 100_000n });
  const view = await till.checkout.view();
  const product = view.categories.flatMap((c) => c.products).find((p) => p.available && p.modifierGroups.every((g) => !g.required))!;
  await till.checkout.addLine({ productId: product.productId, variantId: product.defaultVariantId, optionIds: [], quantity: 1 }, op);
  const outcome = await till.checkout.finalise({ method: 'cash' }, op);
  if (outcome.status !== 'finalised' || outcome.order.sale === null) throw new Error(`not finalised: ${outcome.status}`);
  return outcome.order.sale;
}

// ── Source scans (conditions 1, 3, 4, 7, 9) ─────────────────────────────────────────────────────────

const SCANNED = (): string[] => [
  join(ROOT, 'apps/till/server/boot.ts'), join(ROOT, 'apps/till/server/dev-key.ts'), join(ROOT, 'apps/till/server/dev-staff.ts'), ...walk(join(ROOT, 'src/checkout')),
];
const UK5A_FILES = ['src/checkout/signer.ts', 'apps/till/server/boot.ts', 'apps/till/server/dev-key.ts', 'apps/till/server/dev-staff.ts'];

const FORBIDDEN_IDENT = /^(?:createDb|dataDir|DATABASE_URL|envPrivateKeyProvider|privateKeyEnvVar|firstAvailable|readFile\w*|readdir\w*|createReadStream|openSync)$/;
const FORBIDDEN_SPEC = /^(?:(?:node:)?(?:fs|fs\/promises|http|https|http2|net|tls|dgram|process)|pg|pg\/.*)$|db\/postgres/;
const FORBIDDEN_LITERAL = /DATABASE_URL|dataDir|POS_SIGNING_KEY|\bv?oces3?\b|\.(?:pem|key|p12|pfx|crt|cer)$/i;
const LISTENER_IDENT = /^(?:listen|createServer|http|net)$/;
/** The files allowed exactly one `process.env['NODE_ENV']` read each (D-437 (1)). */
const NODE_ENV_READERS = new Set(['apps/till/server/boot.ts', 'apps/till/server/dev-key.ts', 'apps/till/server/dev-staff.ts']); // U-A7b adds dev-staff.ts

interface Finding { readonly file: string; readonly what: string }

function scanSource(file: string, source: string, listener: boolean): Finding[] {
  const out: Finding[] = [];
  const f = posix(file);
  let envReads = 0;
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined
      && ts.isStringLiteral(node.moduleSpecifier) && FORBIDDEN_SPEC.test(node.moduleSpecifier.text)) {
      out.push({ file: f, what: `imports ${node.moduleSpecifier.text}` });
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) out.push({ file: f, what: 'dynamic import' });
    if (ts.isIdentifier(node) && FORBIDDEN_IDENT.test(node.text)) out.push({ file: f, what: `names ${node.text}` });
    if (listener && ts.isIdentifier(node) && LISTENER_IDENT.test(node.text)) out.push({ file: f, what: `listener ${node.text}` });
    if (ts.isStringLiteralLike(node) && FORBIDDEN_LITERAL.test(node.text)) out.push({ file: f, what: `literal ${JSON.stringify(node.text)}` });
    // D-437 (4): ANY `process` identifier is a finding unless it is exactly `process.env['NODE_ENV']` in a
    // file allowed one such read. Covers `globalThis.process.env`, `const { env } = process`, `process['env']`.
    if (ts.isIdentifier(node) && node.text === 'process') {
      const access = node.parent;
      const read = access.parent;
      const isNodeEnvRead = ts.isPropertyAccessExpression(access) && access.expression === node && access.name.text === 'env'
        && read !== undefined && ts.isElementAccessExpression(read) && read.expression === access
        && ts.isStringLiteralLike(read.argumentExpression) && read.argumentExpression.text === 'NODE_ENV';
      if (isNodeEnvRead && NODE_ENV_READERS.has(f)) envReads += 1;
      else out.push({ file: f, what: `names process (${access.getText().slice(0, 40)})` });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
  if (NODE_ENV_READERS.has(f) && envReads !== 1) out.push({ file: f, what: `NODE_ENV read ${envReads} times, expected exactly once` });
  return out;
}

const scanAll = (): Finding[] => SCANNED().flatMap((file) =>
  scanSource(file, readFileSync(file, 'utf8'), UK5A_FILES.includes(posix(file))));

describe('U-K5a · source scans', () => {
  it('conditions 1, 3, 4, 7, 9: no env/file key, no persistent or remote DB, no listener, no OCES/VOCES path in boot, dev-key and src/checkout', () => {
    const files = SCANNED().map(posix);
    expect(files).toEqual(expect.arrayContaining(['src/checkout/signer.ts', 'src/checkout/service.ts', ...UK5A_FILES]));
    expect(scanAll()).toEqual([]);
  });

  it.each([
    ['a file read', `import { readFile } from 'node:fs/promises'; export const k = readFile('k.pem');`],
    ['the env provider', `import { envPrivateKeyProvider } from '../../../src/signing/key-store'; export const p = envPrivateKeyProvider();`],
    ['the env var name', `import { privateKeyEnvVar } from '../../../src/signing/key-store'; export const n = privateKeyEnvVar('a','b','c');`],
    ['a database URL', `export const u = process.env.DATABASE_URL;`],
    ['a second env read', `export const a = process.env['NODE_ENV']; export const b = process.env['NODE_ENV'];`],
    ['createDb', `import { createDb } from '../../../src/db/port'; export const d = createDb;`],
    ['a listener', `import { createServer } from 'node:http'; createServer().listen(0);`],
    ['an OCES file', `export const cert = 'C:/keys/voces3.p12';`],
    ['globalThis.process.env', `export const a = process.env['NODE_ENV']; export const b = globalThis.process.env['KEY'];`],
    ['destructured env', `export const a = process.env['NODE_ENV']; const { env } = process; export const b = env['KEY'];`],
    ['an element-access env', `export const a = process.env['NODE_ENV']; export const b = process['env']['KEY'];`],
    ['no NODE_ENV read at all', `export const a = 1;`],
  ])('planted in boot.ts: %s is RED', (_label, source) => {
    expect(scanSource(join(ROOT, 'apps/till/server/boot.ts'), source, true).length).toBeGreaterThan(0);
  });

  it('dev-key.ts is the only runtime importer of tests/ (the build-time gen-till-view script is pre-existing); src/** imports neither tests/ nor apps/', () => {
    const ALLOWED = new Set(['apps/till/server/dev-key.ts', 'apps/till/web/scripts/gen-till-view.ts']);
    const importers: string[] = [];
    const srcEscapes: string[] = [];
    for (const file of ['src', 'apps', 'db', 'tools'].flatMap((d) => walk(join(ROOT, d)))) {
      const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node): void => {
        const spec = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined
          && ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text
          : ts.isCallExpression(node) && node.arguments[0] !== undefined && ts.isStringLiteralLike(node.arguments[0])
            && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
            ? node.arguments[0].text : undefined;
        if (spec?.startsWith('.') === true) {
          const target = posix(resolve(dirname(file), spec));
          if (target.startsWith('tests/')) importers.push(`${posix(file)} -> ${target}`);
          if (posix(file).startsWith('src/') && (target.startsWith('tests/') || target.startsWith('apps/'))) srcEscapes.push(`${posix(file)} -> ${target}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    expect(srcEscapes).toEqual([]);
    expect(importers.filter((i) => !ALLOWED.has(i.split(' -> ')[0]!))).toEqual([]);
    expect(importers).toContain('apps/till/server/dev-key.ts -> tests/signing/helpers/dev-certificates');
  });

  it('condition 3 (structural): createPGliteDriver takes no arguments, so it cannot be given a dataDir', () => {
    expectTypeOf<Parameters<typeof createPGliteDriver>>().toEqualTypeOf<[]>();
  });
});

// ── Runtime ─────────────────────────────────────────────────────────────────────────────────────────

/** path -> size:mtime, for a directory tree (bounded; unreadable entries skipped). */
function listing(dir: string, depth: number, out = new Map<string, string>()): Map<string, string> {
  let names: string[];
  try { names = readdirSync(dir); } catch { return out; }
  for (const name of names) {
    if (SKIP.has(name) || out.size > 50_000) continue;
    const path = join(dir, name);
    try {
      const s = statSync(path);
      if (s.isDirectory()) { if (depth > 0) listing(path, depth - 1, out); } else out.set(path, `${s.size}:${s.mtimeMs}`);
    } catch { /* vanished or locked: not ours */ }
  }
  return out;
}

const serverHandles = (): number => process.getActiveResourcesInfo().filter((r) => /server|tcp|pipe|udp/i.test(r)).length;

describe('U-K5a · bootTill', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('boot + one cash sale: the stored receipt is served, its signature verifies against the dev certificate (conditions 2, 4, 9)', async () => {
    const dirs = [...new Set([ROOT, process.cwd(), tmpdir()])];
    const before = dirs.map((d) => listing(d, d === tmpdir() ? 2 : 12));
    const handlesBefore = serverHandles();

    const till = await bootTill(bootOpts());
    let certificatePem: string;
    try {
      // U-A7b (D-867): three synthetic dev people replace the D-438 `TEST-FIXTURE` employee.
      const emps = await till.db.query<{ emp_id: string; first_name: string; sur_name: string; role: string }>('SELECT emp_id, first_name, sur_name, role FROM employee ORDER BY emp_id');
      expect(emps).toEqual([
        { emp_id: 'DEV-MGR', first_name: 'Leder', sur_name: 'Dev', role: 'manager' },
        { emp_id: 'DEV-S1', first_name: 'Anna', sur_name: 'Dev', role: 'staff' },
        { emp_id: 'DEV-S2', first_name: 'Bo', sur_name: 'Dev', role: 'staff' },
      ]);
      const sale = await oneCashSale(till);
      expect(await till.checkout.receipt(sale.transactionId)).toBe(sale.receiptText);

      const [row] = await till.db.query<{ signature: string; signed_message: string; certificate_pem: string; key_version: string }>(
        `SELECT t.signature, t.signed_message, k.certificate_pem, k.key_version
           FROM journal_transaction t JOIN signing_key k ON k.id = t.signing_key_id WHERE t.id = $1`, [sale.transactionId]);
      expect(row?.key_version).toBe(TILL_KEY_VERSION);
      expect(row!.signed_message).toContain('DEV-S1');
      expect(verifyAgainstCertificate(row!.signed_message, row!.signature, row!.certificate_pem)).toBe(true);
      expect((await walkChain(till.db, till.ctx.companyId, till.ctx.cashRegisterId)).intact).toBe(true);
      // The one key row is the one this boot generated: no pre-existing row was used (condition 1).
      expect(await till.db.query('SELECT id FROM signing_key')).toHaveLength(1);
      certificatePem = row!.certificate_pem;
    } finally {
      await till.close();
    }

    // Condition 9: a dev certificate, marked, carrying the seed's fictitious CVR, self-signed, no OCES issuer.
    expect(SEED_COMPANY.cvr).toBe('12345678');
    const cert = new X509Certificate(certificatePem);
    const subject = cert.subject.replace(/\\u([0-9A-Fa-f]{4})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
    expect(subject).toContain(DEV_CERT_MARKER);
    expect(subject).toContain('12345678');
    expect(cert.issuer).toBe(cert.subject);
    expect(`${cert.subject}\n${cert.issuer}`).not.toMatch(/oces|voces|digitaliseringsstyrelsen|den danske stat|nets dan/i);

    // Condition 4: no listener was opened, and none remains.
    expect(serverHandles()).toBeLessThanOrEqual(handlesBefore);

    // Condition 2: no key material reached the disk.
    dirs.forEach((d, i) => {
      for (const [path, stamp] of listing(d, d === tmpdir() ? 2 : 12)) {
        if (before[i]!.get(path) === stamp) continue;
        expect(path, 'a key-like file appeared').not.toMatch(/\.(?:pem|key)$/i);
        let text = '';
        try { if (statSync(path).size < 4_000_000) text = readFileSync(path, 'latin1'); } catch { /* locked: not ours */ }
        expect(text, `${path} holds a private key`).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY/);
      }
    });
  });

  it('condition 3: bootTill ignores DATABASE_URL (set to an unreachable value) and still sells in memory', async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://nobody:nothing@unreachable.invalid:1/none');
    const till = await bootTill(bootOpts());
    try {
      const sale = await oneCashSale(till);
      expect(sale.nr).toBeDefined();
    } finally {
      await till.close();
    }
  });

  it('U-A7b: the sale is attributed to the operator who signed in through the real signIn; a call with no live operator is refused', async () => {
    const till = await bootTill(bootOpts());
    try {
      await oneCashSale(till);
      const [tx] = await till.db.query<{ emp_id: string }>('SELECT emp_id FROM journal_transaction');
      expect(tx?.emp_id).toBe('DEV-S1');
      const events = await till.db.query<{ event_type: string; employee_id: string }>(
        "SELECT event_type, employee_id FROM journal_event WHERE event_type = 'staff.signed_in'");
      expect(events).toEqual([{ event_type: 'staff.signed_in', employee_id: staffId(till, 'staff-1') }]);
      // A look-alike is not an operator: S-U2's "never default an employee" survives as NOT_SIGNED_IN.
      await expect(till.checkout.finalise({ method: 'cash' }, {} as never)).rejects.toMatchObject({ code: 'NOT_SIGNED_IN' });
    } finally {
      await till.close();
    }
  });

  it('U-A7b: the D-438/D-691 dev operator is gone — no TEST-FIXTURE, no DevOperatorService, no per-boot random dev PIN anywhere in src/ or apps/till/server', () => {
    const files = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'apps/till/server'))];
    const left = files.filter((f) => /TEST-FIXTURE|DevOperatorService|devOperatorService|DEV_EMPLOYEE_|devEmployee|randomInt/.test(readFileSync(f, 'utf8')));
    expect(left.map(posix)).toEqual([]);
  });

  it('SA-5 (7): refused environments boot and seed nothing, including UNSET (stricter than the dev key)', async () => {
    for (const value of ['production', undefined as unknown as string]) {
      if (value === undefined) vi.stubEnv('NODE_ENV', undefined as unknown as string); else vi.stubEnv('NODE_ENV', value);
      await expect(bootTill(bootOpts())).rejects.toThrow(/"development" or "test"/);
    }
    vi.unstubAllEnvs();
  });

  it.each(['production', 'Production', 'prod', ' production', 'staging', '', 'PRODUCTION '])(
    'NODE_ENV=%j is refused, by the boot and by the dev-key generator (allowlist, D-437 (2))', async (value) => {
      vi.stubEnv('NODE_ENV', value);
      await expect(bootTill(bootOpts())).rejects.toThrow(/"development" or "test"/);
      expect(() => generateTillDevKey(new Date())).toThrow(/development, test or unset/);
    });

  it('the allowlist: development, test (trimmed, any case) and unset are accepted; nothing else', () => {
    for (const ok of [undefined, 'development', 'test', ' Test ', 'DEVELOPMENT']) expect(isDevEnvironment(ok)).toBe(true);
    // U-A7b: the staff seeding and the boot take exactly "development" or "test" (SA-5 (7)): unset and padded spellings are refused.
    for (const ok of ['development', 'test']) expect(isSeedableEnvironment(ok)).toBe(true);
    for (const no of [undefined, '', ' test', 'Test', 'production', 'DEVELOPMENT']) expect(isSeedableEnvironment(no)).toBe(false);
    for (const no of ['production', 'Production', 'prod', ' production', 'dev', 'testing', '']) expect(isDevEnvironment(no)).toBe(false);
    vi.stubEnv('NODE_ENV', ' Development ');
    expect(generateTillDevKey(new Date()).privateKeyPem).toMatch(/PRIVATE KEY/);
  });

  it('condition 8: if the dev key cannot be generated, the boot fails (no fallback key)', async () => {
    vi.resetModules();
    vi.doMock('../../apps/till/server/dev-key', () => ({
      DEV_CERT_MARKER,
      isDevEnvironment,
      generateTillDevKey: () => { throw new Error('keygen failed (planted)'); },
    }));
    try {
      const fresh = await import('../../apps/till/server/boot');
      await expect(fresh.bootTill(bootOpts())).rejects.toThrow('keygen failed (planted)');
    } finally {
      vi.doUnmock('../../apps/till/server/dev-key');
      vi.resetModules();
    }
  });
});
