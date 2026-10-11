/**
 * U-K2 · `PaymentPort`, cash with round-down, manual card. SPEC AC-5, AC-6; D-402, D-403, D-404, D-413.
 *
 * The type-level half of AC-6 (no tender member can hold card data) is `payment.typecheck.ts`, checked by
 * `npm run typecheck`. This file is the runtime half, plus the arithmetic and the R-9 purity scan.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { asEventId } from '../../src/contract/types';
import { assertTendersBalanceHeader } from '../../src/core/money';
import { CheckoutError } from '../../src/checkout/errors';
import {
  cashPort,
  manualCardPort,
  parseTenderRequest,
  PAYMENT_TYPE,
  roundCashDueDown,
  toFinalisePayments,
  type TenderContext,
  type TenderLeg,
} from '../../src/checkout/payment';

const ctx = (dueInclMinor: bigint): TenderContext => ({
  dueInclMinor,
  currency: 'DKK',
  saleEventId: asEventId('0192a3b4-c5d6-7e8f-9a0b-1c2d3e4f5a6b'),
});

const summary = (legs: readonly TenderLeg[]) => legs.map((l) => [String(l.paymentType), l.amountMinor]);

describe('roundCashDueDown (D-402: down only, to 50 øre)', () => {
  it.each([
    [4725n, 4700n, 25n],
    [4750n, 4750n, 0n],
    [4799n, 4750n, 49n],
    [4700n, 4700n, 0n],
    [49n, 0n, 49n],
    [0n, 0n, 0n],
  ])('%s → payable %s, rounding %s', (due, payable, rounding) => {
    expect(roundCashDueDown(due)).toEqual({ payableMinor: payable, roundingMinor: rounding });
  });

  it('refuses a number and a negative amount', () => {
    expect(() => roundCashDueDown(4725 as unknown as bigint)).toThrow();
    expect(() => roundCashDueDown(-50n)).toThrow();
  });
});

describe('AC-5 · cash', () => {
  it('47,25 due gives CASH 47,00 + CASH_ROUNDING 0,25, Σ legs = due', async () => {
    const result = await cashPort().tender({ method: 'cash', givenMinor: 5000n }, ctx(4725n));
    expect(result.status).toBe('approved');
    if (result.status !== 'approved') throw new Error('unreachable');
    expect(summary(result.legs)).toEqual([['CASH', 4700n], ['CASH_ROUNDING', 25n]]);
    expect(result.legs.map((l) => l.label)).toEqual([PAYMENT_TYPE.cash.label, PAYMENT_TYPE.cashRounding.label]);
    expect(result.changeMinor).toBe(300n);
    expect(assertTendersBalanceHeader(result.legs.map((l) => l.amountMinor), 4725n)).toBe(4725n);
  });

  it('a whole 50 øre multiple gives no rounding leg', async () => {
    const result = await cashPort().tender({ method: 'cash', givenMinor: 10000n }, ctx(4750n));
    if (result.status !== 'approved') throw new Error('expected approved');
    expect(summary(result.legs)).toEqual([['CASH', 4750n]]);
    expect(result.changeMinor).toBe(5250n);
  });

  it('D-424: a due under 50 øre is one CASH_ROUNDING leg, with no CASH 0 leg', async () => {
    const result = await cashPort().tender({ method: 'cash' }, ctx(49n));
    if (result.status !== 'approved') throw new Error('expected approved');
    expect(summary(result.legs)).toEqual([['CASH_ROUNDING', 49n]]);
    expect(result.changeMinor).toBe(0n);
  });

  it('a due of 0 keeps a single CASH 0 leg and no rounding leg', async () => {
    const result = await cashPort().tender({ method: 'cash' }, ctx(0n));
    if (result.status !== 'approved') throw new Error('expected approved');
    expect(summary(result.legs)).toEqual([['CASH', 0n]]);
  });

  it('a refused amount is not echoed and carries no cause', async () => {
    const err = await cashPort().tender({ method: 'cash', givenMinor: 987654 as unknown as bigint }, ctx(100n))
      .then(() => undefined, (e: unknown) => e);
    if (!(err instanceof CheckoutError)) throw new Error('expected a CheckoutError');
    expect(err.message).not.toContain('987654');
    expect(err.cause).toBeUndefined();
  });

  it('given exactly the payable (not the due) is approved with change 0', async () => {
    const result = await cashPort().tender({ method: 'cash', givenMinor: 4700n }, ctx(4725n));
    if (result.status !== 'approved') throw new Error('expected approved');
    expect(result.changeMinor).toBe(0n);
  });

  it('given omitted means exact: change 0', async () => {
    const result = await cashPort().tender({ method: 'cash' }, ctx(4725n));
    if (result.status !== 'approved') throw new Error('expected approved');
    expect(summary(result.legs)).toEqual([['CASH', 4700n], ['CASH_ROUNDING', 25n]]);
    expect(result.changeMinor).toBe(0n);
  });

  it('given < payable is refused with CASH_GIVEN_TOO_LITTLE', async () => {
    const attempt = cashPort().tender({ method: 'cash', givenMinor: 4699n }, ctx(4725n));
    await expect(attempt).rejects.toBeInstanceOf(CheckoutError);
    await expect(cashPort().tender({ method: 'cash', givenMinor: 4699n }, ctx(4725n)))
      .rejects.toMatchObject({ code: 'CASH_GIVEN_TOO_LITTLE' });
  });

  it('D-403: given and change never reach a leg or a finalise payment', async () => {
    const result = await cashPort().tender({ method: 'cash', givenMinor: 20000n }, ctx(4725n));
    if (result.status !== 'approved') throw new Error('expected approved');
    const payments = toFinalisePayments(result.legs, 'E1');
    const text = JSON.stringify(payments, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
    expect(text).not.toContain('20000');
    expect(text).not.toContain('15300');
    for (const p of payments) expect(Object.keys(p)).not.toEqual(expect.arrayContaining(['givenMinor']));
  });

  it('refuses a non-DKK context and a number amount given', async () => {
    const bad = { ...ctx(4725n), currency: 'EUR' } as unknown as TenderContext;
    await expect(cashPort().tender({ method: 'cash' }, bad)).rejects.toMatchObject({ code: 'INVALID_TENDER' });
    await expect(cashPort().tender({ method: 'cash', givenMinor: 5000 as unknown as bigint }, ctx(4725n)))
      .rejects.toMatchObject({ code: 'INVALID_TENDER' });
  });
});

describe('AC-6 · manual card', () => {
  it('approved gives one CARD_MANUAL leg = due, never rounded, no reference, no change', async () => {
    const result = await manualCardPort().tender({ method: 'card-manual', confirmation: 'approved' }, ctx(4725n));
    if (result.status !== 'approved') throw new Error('expected approved');
    expect(summary(result.legs)).toEqual([['CARD_MANUAL', 4725n]]);
    expect(result.legs[0]?.digitalPaymentRef).toBeNull();
    expect(result.legs[0]?.label).toBe('Kort (ekstern terminal)');
    expect(result.changeMinor).toBeNull();
  });

  it('declined gives status declined and no legs', async () => {
    const result = await manualCardPort().tender({ method: 'card-manual', confirmation: 'declined' }, ctx(4725n));
    expect(result.status).toBe('declined');
    expect(result).not.toHaveProperty('legs');
    if (result.status === 'declined') expect(result.reasonDa.length).toBeGreaterThan(0);
  });

  it('refuses a missing or unknown confirmation at the port too', async () => {
    const port = manualCardPort();
    await expect(port.tender({ method: 'card-manual' } as never, ctx(100n))).rejects.toMatchObject({ code: 'INVALID_TENDER' });
    await expect(port.tender({ method: 'card-manual', confirmation: 'yes' } as never, ctx(100n)))
      .rejects.toMatchObject({ code: 'INVALID_TENDER' });
  });

  it('a card-data key smuggled past the type system never reaches a leg', async () => {
    const smuggled = { method: 'card-manual', confirmation: 'approved', pan: '4111111111111111', reference: 'x' } as never;
    await expect(manualCardPort().tender(smuggled, ctx(100n))).rejects.toMatchObject({ code: 'INVALID_TENDER' });
  });

  it('the ports name their method', () => {
    expect(cashPort().method).toBe('cash');
    expect(manualCardPort().method).toBe('card-manual');
  });
});

describe('parseTenderRequest (strict)', () => {
  it('accepts the three legal shapes and returns a fresh object', () => {
    const input = { method: 'cash', givenMinor: 5000n };
    const parsed = parseTenderRequest(input);
    expect(parsed).toEqual(input);
    expect(parsed).not.toBe(input);
    expect(parseTenderRequest({ method: 'cash' })).toEqual({ method: 'cash' });
    expect(parseTenderRequest({ method: 'card-manual', confirmation: 'declined' }))
      .toEqual({ method: 'card-manual', confirmation: 'declined' });
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['a string', 'cash'],
    ['a class instance', new (class Tender { method = 'cash'; })()],
    ['a null-prototype object', Object.assign(Object.create(null) as object, { method: 'cash' })],
    ['an inherited givenMinor', Object.assign(Object.create({ givenMinor: 1n }) as object, { method: 'cash' })],
    // Reaches the Object.hasOwn branch: a plain object whose OWN givenMinor is undefined is not "omitted".
    ['an own givenMinor: undefined', { method: 'cash', givenMinor: undefined }],
    ['an unknown method', { method: 'card' }],
    ['pan on card', { method: 'card-manual', confirmation: 'approved', pan: '4111111111111111' }],
    ['cardNumber on card', { method: 'card-manual', confirmation: 'approved', cardNumber: '4111' }],
    ['expiry on card', { method: 'card-manual', confirmation: 'approved', expiry: '12/30' }],
    ['cvv on card', { method: 'card-manual', confirmation: 'approved', cvv: '123' }],
    ['reference on card', { method: 'card-manual', confirmation: 'approved', reference: 'abc' }],
    ['digitalPaymentRef on card', { method: 'card-manual', confirmation: 'approved', digitalPaymentRef: 'abc' }],
    ['an extra key on cash', { method: 'cash', note: 'x' }],
    ['no confirmation', { method: 'card-manual' }],
    ['a free-text confirmation', { method: 'card-manual', confirmation: 'ok' }],
    ['a number given', { method: 'cash', givenMinor: 5000 }],
    ['a string given', { method: 'cash', givenMinor: '5000' }],
    ['a negative given', { method: 'cash', givenMinor: -1n }],
  ])('refuses %s with INVALID_TENDER', (_name, value) => {
    expect(() => parseTenderRequest(value)).toThrow(CheckoutError);
    try { parseTenderRequest(value); } catch (e) { expect((e as CheckoutError).code).toBe('INVALID_TENDER'); }
  });
});

describe('toFinalisePayments', () => {
  it('numbers legs 1..n and leaves codes, currency and reference null', async () => {
    const result = await cashPort().tender({ method: 'cash' }, ctx(4725n));
    if (result.status !== 'approved') throw new Error('expected approved');
    expect(toFinalisePayments(result.legs, 'E7')).toEqual([
      { nr: '1', paymentType: 'CASH', saftPredefinedBasicId: null, amountMinor: 4700n, empId: 'E7',
        curCode: null, exchRt: null, digitalPaymentRef: null, label: 'Kontant' },
      { nr: '2', paymentType: 'CASH_ROUNDING', saftPredefinedBasicId: null, amountMinor: 25n, empId: 'E7',
        curCode: null, exchRt: null, digitalPaymentRef: null, label: 'Afrunding' },
    ]);
  });

  it('refuses an empty tender list', () => {
    expect(() => toFinalisePayments([], 'E1')).toThrow(CheckoutError);
    expect(() => toFinalisePayments([], 'E1')).toThrow(expect.objectContaining({ code: 'INVALID_TENDER' }));
  });
});

// ---- R-9: payment.ts's runtime closure is bundleable (no node:, no package, no DB/journal/finalise) ----

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ROOT = resolve(REPO_ROOT, 'src/checkout/payment.ts');

interface Edge { readonly specifier: string; readonly typeOnly: boolean }

function edges(file: string): Edge[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const out: Edge[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const c = node.importClause;
      const typeOnly = c !== undefined && (c.isTypeOnly || (c.name === undefined && c.namedBindings !== undefined
        && ts.isNamedImports(c.namedBindings) && c.namedBindings.elements.length > 0
        && c.namedBindings.elements.every((e) => e.isTypeOnly)));
      out.push({ specifier: node.moduleSpecifier.text, typeOnly });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push({ specifier: node.moduleSpecifier.text, typeOnly: node.isTypeOnly });
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      out.push({ specifier: '<dynamic>', typeOnly: false });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

function resolveLocal(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier);
  for (const c of [`${base}.ts`, `${base}/index.ts`]) if (existsSync(c)) return c;
  throw new Error(`cannot resolve ${specifier} from ${from}`);
}

describe('R-9 · payment.ts is pure', () => {
  it('its runtime import closure loads no node:, no package, no db/journal/finalise and nothing dynamic', () => {
    const seen = new Set<string>();
    const offenders: string[] = [];
    const queue = [ROOT];
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const rel = file.slice(REPO_ROOT.length).replace(/\\/g, '/');
      if (/^src\/(db|journal)\//.test(rel) || rel === 'src/core/finalise.ts') offenders.push(rel);
      for (const e of edges(file)) {
        if (e.typeOnly) continue;
        if (!e.specifier.startsWith('.')) offenders.push(`${rel} -> ${e.specifier}`);
        else queue.push(resolveLocal(file, e.specifier));
      }
    }
    expect(offenders).toEqual([]);
    expect(seen.size).toBeGreaterThan(1);
  });

  it('D-107: names no correction, void, refund or discount', () => {
    expect(readFileSync(ROOT, 'utf8')).not.toMatch(/recordCorrection|correction|refund|\bvoid\b|discount/i);
  });
});
