/**
 * U-D5, pure: the D-731 formula and AC-Z.33's D-747 exclusion over synthetic legs. No database.
 * SPEC AC-Z.46-V2 falsifiers (3)(4)(5), AC-Z.33 falsifier "3000, not 8000".
 */
import { describe, expect, it } from 'vitest';

import { bankedSubset, cashOutsideSessionsMinor, expectedWithLegs } from '../../src/drawer/expected-cash';
import { DrawerError } from '../../src/drawer/errors';
import type { CashLegRef } from '../../src/drawer/types';

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const leg = (n: number, amt: string, sale = n + 100): CashLegRef => ({ legEventId: id(n), saleEventId: id(sale), amountMinor: amt });
const F = 20000n;
const L = leg(1, '5000');

describe('expectedWithLegs (D-731)', () => {
  it('no legs: base unchanged', () => {
    expect(expectedWithLegs({ base: F, carriedIn: [], prevHeld: [], held: [], finalisedInSession: [] }).expectedMinor).toBe(F);
  });
  it('(3) session 1 holds L: F+50,00; session 2 (C*={L}, finalised, base has the 80,00 row): F+80,00-50,00', () => {
    expect(expectedWithLegs({ base: F, carriedIn: [], prevHeld: [], held: [L], finalisedInSession: [] }).expectedMinor).toBe(F + 5000n);
    const t = expectedWithLegs({ base: F + 8000n, carriedIn: [L], prevHeld: [L], held: [], finalisedInSession: [L.legEventId] });
    expect(t.expectedMinor).toBe(F + 3000n);
    expect(t.bankedFinalisedMinor).toBe(5000n);
  });
  it('(4) leg taken with no drawer open, no previous close: C* empty, nothing subtracted: F+80,00', () => {
    expect(expectedWithLegs({ base: F + 8000n, carriedIn: [L], prevHeld: [], held: [], finalisedInSession: [L.legEventId] }).expectedMinor).toBe(F + 8000n);
  });
  it('(5) carried in and still open at close A: +50,00 once; session B subtracts it: F+80,00-50,00', () => {
    expect(expectedWithLegs({ base: F, carriedIn: [L], prevHeld: [], held: [L], finalisedInSession: [] }).expectedMinor).toBe(F + 5000n);
    expect(expectedWithLegs({ base: F + 8000n, carriedIn: [L], prevHeld: [L], held: [], finalisedInSession: [L.legEventId] }).expectedMinor).toBe(F + 3000n);
  });
  it('a banked leg still open at the next close: held AND banked contributes 0 (not double, not lost vs close 1)', () => {
    expect(expectedWithLegs({ base: F, carriedIn: [L], prevHeld: [L], held: [L], finalisedInSession: [] }).expectedMinor).toBe(F);
  });
  it('bankedSubset is the intersection by legEventId', () => {
    const M = leg(2, '700');
    expect(bankedSubset([L, M], [M]).map((l) => l.legEventId)).toEqual([M.legEventId]);
    expect(bankedSubset([L], [])).toEqual([]);
  });
  it('refuses a leg that is both held and finalised, repeated ids, bad amounts and disagreeing amounts', () => {
    const code = (f: () => unknown): string | undefined => { try { f(); } catch (e) { return (e as DrawerError).code; } return undefined; };
    expect(code(() => expectedWithLegs({ base: F, carriedIn: [], prevHeld: [], held: [L], finalisedInSession: [L.legEventId] }))).toBe('drawer-state-inconsistent');
    expect(code(() => expectedWithLegs({ base: F, carriedIn: [], prevHeld: [], held: [L, L], finalisedInSession: [] }))).toBe('drawer-state-inconsistent');
    expect(code(() => expectedWithLegs({ base: F, carriedIn: [], prevHeld: [], held: [leg(1, '-5')], finalisedInSession: [] }))).toBe('drawer-state-inconsistent');
    expect(code(() => bankedSubset([L], [leg(1, '4000')]))).toBe('drawer-state-inconsistent');
  });
});

describe('cashOutsideSessionsMinor (AC-Z.33, D-747)', () => {
  it('legacy day, no sessions, no legs: the raw cash sum', () => {
    expect(cashOutsideSessionsMinor(12345n, [])).toBe(12345n);
    expect(cashOutsideSessionsMinor(0n, [])).toBe(0n);
  });
  it('50,00 leg held at close 1, order finalised between sessions with 30,00 more: 3000, NOT 8000', () => {
    expect(cashOutsideSessionsMinor(8000n, [L])).toBe(3000n);
  });
  it('a leg held at two closes is excluded once (distinct by legEventId)', () => {
    expect(cashOutsideSessionsMinor(8000n, [L, { ...L }])).toBe(3000n);
  });
  it('refuses two copies of a leg that disagree on amount', () => {
    expect(() => cashOutsideSessionsMinor(8000n, [L, { ...L, amountMinor: '4000' }])).toThrow(/two different amounts/);
  });
  it('signed: a refund outside a session stays negative', () => {
    expect(cashOutsideSessionsMinor(-1200n, [])).toBe(-1200n);
  });
});
