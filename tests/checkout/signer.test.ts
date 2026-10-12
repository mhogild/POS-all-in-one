/**
 * U-K5a — the first shipped `FinalisationSigner` adapter (`src/checkout/signer.ts`, D-418, D-102, D-95).
 *
 *   * THE SNAPSHOT (D-102): the method of `handle-bound-byId-does-not-see-the-finalisation-snapshot`
 *     (`tests/core/finalise-signing-key.test.ts`), with THIS adapter as the signer. A `signing_key` row
 *     inserted INSIDE the finalisation transaction is visible only to that transaction, so only an adapter
 *     whose `byId` (and `resolve`/`sign`/`currentKeyId`) read through `tx` can record and verify it.
 *   * Condition 5: one `DbSigningKeyStore`, built from the factory's `tx` only (AST), and `src/signing/**`
 *     unedited.
 *   * Condition 6: a forced signing failure leaks no key material into a message, a cause, a log line or
 *     the `ApiErrorDto`.
 *   * Condition 8: no default provider (type + runtime).
 * Runs on whichever driver `DATABASE_URL` selects, like the rest of `tests/checkout`.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterAll, describe, expect, expectTypeOf, it, vi } from 'vitest';

import type { ApiErrorDto } from '../../apps/till/shared/api';
import { CheckoutError } from '../../src/checkout/errors';
import { finalisationSignerFor } from '../../src/checkout/signer';
import { finaliseSale, type FinalisationSigner } from '../../src/core/finalise';
import type { Db } from '../../src/db/port';
import { verifyAgainstCertificate } from '../../src/signing/dev-key-driver';
import { InMemoryPrivateKeyProvider, type PrivateKeyProvider } from '../../src/signing/key-store';
import { generateDevKeyPair, DN } from '../signing/helpers/dev-certificates';
import {
  aSale, closeAll, deps, devKey, FIXED_NOW, ID, installSigningKey, LEG, migratedDb, otherDevKey, privateKeys,
} from '../core/finalise-fixture';
import { count, harness } from './checkout-fixture';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Every `new DbSigningKeyStore(...)`, by name. */
function newStores(source: ts.SourceFile): ts.NewExpression[] {
  const stores: ts.NewExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'DbSigningKeyStore') stores.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return stores;
}

/** D-437 (3): no alias, no namespace import of key-store, and exactly one construction. */
function storeFindings(source: ts.SourceFile): string[] {
  const out: string[] = [];
  for (const st of source.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    const bindings = st.importClause?.namedBindings;
    if (bindings === undefined) continue;
    if (ts.isNamespaceImport(bindings) && /signing\/key-store$/.test(st.moduleSpecifier.text)) {
      out.push(`namespace import of ${st.moduleSpecifier.text}`);
    }
    if (ts.isNamedImports(bindings)) {
      for (const el of bindings.elements) {
        if (el.propertyName !== undefined && (el.propertyName.text === 'DbSigningKeyStore' || el.name.text === 'DbSigningKeyStore')) {
          out.push(`aliased import ${el.propertyName.text} as ${el.name.text}`);
        }
      }
    }
  }
  const count = newStores(source).length;
  if (count !== 1) out.push(`${count} constructions of DbSigningKeyStore, expected exactly 1`);
  return out;
}
const SIGNER = 'src/checkout/signer.ts';

afterAll(closeAll);

/** Fails instead of hanging: a handle-bound read on PGlite queues behind the open transaction forever. */
const within = <T,>(p: Promise<T>, ms = 10_000): Promise<T> =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms))]);

describe('U-K5a · finalisationSignerFor', () => {
  it('reads the key inside the finalisation transaction: a row inserted in tx is what byId sees, records and verifies (D-102)', async () => {
    const db = await migratedDb({ withoutSigningKey: true });
    // Committed and expired: the register is configured, but this key must NOT be the one recorded.
    await installSigningKey(db, {
      id: randomUUID(), cashRegisterId: ID.register, keyVersion: 'dev-committed', key: otherDevKey(),
      validFrom: '2020-01-01T00:00:00Z', validTo: '2021-01-01T00:00:00Z',
    });
    const inTxKeyId = randomUUID();
    const IN_TX_VERSION = 'dev-in-tx';
    const installsKeyInsideTheFinalisation = (inner: Db): Db => ({
      query: (sqlText: string, params?: unknown[]) => inner.query(sqlText, params),
      transaction: <T,>(fn: (tx: Db) => Promise<T>): Promise<T> =>
        inner.transaction<T>(async (tx) => {
          await installSigningKey(tx, {
            id: inTxKeyId, cashRegisterId: ID.register, keyVersion: IN_TX_VERSION, key: otherDevKey(),
            validFrom: '2024-01-01T00:00:00Z',
          });
          return fn(tx);
        }),
    });
    // THE SHIPPED ADAPTER, observed: which ids byId was asked for and which version it answered.
    const shipped = finalisationSignerFor(privateKeys, () => FIXED_NOW);
    const seen: Array<{ id: string; keyVersion: string }> = [];
    const observed = (tx: Db): FinalisationSigner => {
      const s = shipped(tx);
      return { ...s, byId: async (id) => { const r = await s.byId(id); seen.push({ id, keyVersion: r.keyVersion }); return r; } };
    };

    const result = await within(finaliseSale(installsKeyInsideTheFinalisation(db), deps({ signerFor: observed }), aSale()));

    expect(seen).toEqual([{ id: inTxKeyId, keyVersion: IN_TX_VERSION }]);
    expect(result.signingKeyId).toBe(inTxKeyId);
    const [row] = await db.query<{ signature: string; signed_message: string; signing_key_id: string; certificate_pem: string }>(
      `SELECT t.signature, t.signed_message, t.signing_key_id, k.certificate_pem
         FROM journal_transaction t JOIN signing_key k ON k.id = t.signing_key_id`);
    expect(row?.signing_key_id).toBe(inTxKeyId);
    expect(row?.certificate_pem).toBe(otherDevKey().certificatePem);
    expect(verifyAgainstCertificate(row!.signed_message, row!.signature, row!.certificate_pem)).toBe(true);
    console.log(`[U-K5a ${LEG}] the shipped adapter recorded the key installed inside the finalisation transaction`);
  });

  it('condition 5: exactly one DbSigningKeyStore, imported by its own name, constructed from the factory parameter tx only (AST)', () => {
    const source = ts.createSourceFile(SIGNER, readFileSync(`${ROOT}${SIGNER}`, 'utf8'), ts.ScriptTarget.Latest, true);
    expect(storeFindings(source)).toEqual([]);
    const store = newStores(source)[0]!;
    const first = store.arguments?.[0];
    expect(first !== undefined && ts.isIdentifier(first) && first.text === 'tx').toBe(true);
    // ...and that `tx` is the parameter of the arrow returned by the factory, not some outer binding.
    let fn: ts.Node | undefined = store.parent;
    while (fn !== undefined && !ts.isArrowFunction(fn) && !ts.isFunctionDeclaration(fn)) fn = fn.parent;
    expect(fn !== undefined && ts.isArrowFunction(fn) && fn.parameters.map((p) => p.name.getText())).toEqual(['tx']);
    // Condition 8 (no default): neither factory parameter has an initializer.
    const factory = source.statements.find(ts.isFunctionDeclaration);
    expect(factory?.name?.text).toBe('finalisationSignerFor');
    expect(factory!.parameters.map((p) => [p.name.getText(), p.initializer === undefined, p.questionToken === undefined]))
      .toEqual([['privateKeys', true, true], ['clock', true, true]]);
  });

  it.each([
    ['an aliased import', `import { DbSigningKeyStore as S } from '../signing/key-store'; export const f = (tx: Db) => new S(tx);`],
    ['a namespace import', `import * as ks from '../signing/key-store'; export const f = (tx: Db) => new ks.DbSigningKeyStore(tx);`],
    ['two stores', `import { DbSigningKeyStore } from '../signing/key-store'; export const f = (tx: Db) => [new DbSigningKeyStore(tx), new DbSigningKeyStore(tx)];`],
    ['no store', `import { DbSigningKeyStore } from '../signing/key-store'; export type T = DbSigningKeyStore;`],
  ])('condition 5 planted: %s is RED', (_label, code) => {
    expect(storeFindings(ts.createSourceFile('planted.ts', code, ts.ScriptTarget.Latest, true)).length).toBeGreaterThan(0);
  });

  it('condition 5: src/signing/** is unedited on this branch', () => {
    const git = (...args: string[]): string => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
    expect(git('status', '--porcelain', '--', 'src/signing')).toBe('');
    let base: string | undefined;
    try { base = git('merge-base', 'HEAD', 'origin/main'); } catch { base = undefined; }
    if (base === undefined) {
      console.log('[U-K5a] origin/main not available (shallow clone): only the working-tree half of the src/signing check ran');
      return;
    }
    expect(git('diff', '--name-only', base, 'HEAD', '--', 'src/signing')).toBe('');
  });

  it('condition 8: the provider is required, by type and at runtime; there is no default', () => {
    expectTypeOf<Parameters<typeof finalisationSignerFor>>().toEqualTypeOf<[PrivateKeyProvider, () => Date]>();
    // @ts-expect-error -- no default provider exists
    expect(() => finalisationSignerFor()).toThrow(TypeError);
    expect(() => finalisationSignerFor(undefined as unknown as PrivateKeyProvider, () => FIXED_NOW)).toThrow(/no default/);
    expect(() => finalisationSignerFor(new InMemoryPrivateKeyProvider(), undefined as unknown as () => Date)).toThrow(TypeError);
  });

  describe('condition 6: a forced signing failure leaks no key material', () => {
    // A private key the café's certificate does not match, so `assertKeyUsable` refuses it.
    const stranger = generateDevKeyPair({ subject: [[DN.commonName, 'U-K5a stranger']], serialNumber: 9 });
    const body = (pem: string): string => pem.split('\n').filter((l) => l !== '' && !l.startsWith('-----')).join('');
    const cases: Array<[string, () => string | undefined, string]> = [
      ['a key that does not match the certificate', () => stranger.privateKeyPem, stranger.privateKeyPem],
      ['an unreadable key PEM', () => '-----BEGIN PRIVATE KEY-----\nTUlTU0lORy1LRVk=\n-----END PRIVATE KEY-----\n', 'TUlTU0lORy1LRVk='],
      // The secret probed for is the REAL key: the one the harness installed and its certificate matches.
      ['no key at all', () => undefined, devKey().privateKeyPem],
    ];

    it.each(cases)('%s', async (_label, pem, secret) => {
      const h = await harness();
      const provider: PrivateKeyProvider = { privateKeyPem: () => pem() };
      const logged: string[] = [];
      const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((m) =>
        vi.spyOn(console, m).mockImplementation((...args: unknown[]) => { logged.push(args.map(String).join(' ')); }));
      try {
        const service = h.service({ finalise: { ...deps(), signerFor: finalisationSignerFor(provider, () => FIXED_NOW) } });
        await service.addLine(h.line(h.view.categories[0]!.products.find((p) => p.modifierGroups.every((g) => !g.required))!.name));
        const error: unknown = await service.finalise({ method: 'cash' }).then(() => undefined, (e: unknown) => e);
        // A signing error is not a FinaliseError, so the service rethrows it as is (src/checkout/service.ts):
        // U-K5b's edge must map anything that is not a CheckoutError to a generic DTO. Either way, nothing
        // the error carries may hold key material.
        expect(error).toBeInstanceOf(Error);
        const e = error as Error;
        expect(e.name).toMatch(/^SigningKey(Unusable|NotFound)Error$/);
        const dto: ApiErrorDto = e instanceof CheckoutError
          ? { code: e.code, messageDa: e.messageDa }
          : { code: e.name, messageDa: e.message };

        // Everything an error could carry outward: every message, stack and own property down the cause chain.
        const carried: string[] = [JSON.stringify(dto), ...logged];
        for (let c: unknown = e, depth = 0; c !== undefined && c !== null && depth < 10; depth += 1) {
          if (c instanceof Error) {
            carried.push(c.message, c.stack ?? '', JSON.stringify(Object.fromEntries(Object.entries(c))));
            c = c.cause;
          } else { carried.push(String(c)); c = undefined; }
        }
        for (const text of carried) {
          expect(text).not.toMatch(/PRIVATE KEY/);
          for (const probe of [body(secret), secret.slice(40, 120)].filter((s) => s.length >= 12)) {
            expect(text).not.toContain(probe);
          }
        }
        expect(await count(h.db, 'journal_transaction')).toBe(0);
      } finally {
        for (const s of spies) s.mockRestore();
      }
    });
  });
});
