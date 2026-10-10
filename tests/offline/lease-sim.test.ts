/**
 * SP-1a (PLAN `.planning/offline-numbering/PLAN.md` §2 SP-1, RA-5, RA-8): the PURE leased-block simulator,
 * AC-SP1.1…AC-SP1.5 and the simulator half of the falsifier. TEST-ONLY; nothing here is product behaviour
 * (D-318: number reuse is an open S-1 question for the human).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { randomOps, simulate, usedIsOneToMax, type SimOptions, type SimResult } from './lease-sim';

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
const MATRIX = [2, 3, 5].flatMap((registers) => [5, 50].map((leaseSize) => ({ registers, leaseSize })));
const STEPS = 240;

const run = (seed: number, m: { registers: number; leaseSize: number }, fillBeforeAdvance = true): SimResult =>
  simulate({ ...m, fillBeforeAdvance } satisfies SimOptions, randomOps(seed, m.registers, STEPS));

/** The 1200 runs per flag value, computed once and shared by every AC below. */
const memo = new Map<boolean, { r: SimResult; label: string }[]>();
const each = (fn: (r: SimResult, label: string) => void, fill = true): void => {
  let runs = memo.get(fill);
  if (runs === undefined) {
    runs = MATRIX.flatMap((m) => SEEDS.map((seed) => ({ r: run(seed, m, fill), label: `N=${m.registers} B=${m.leaseSize} seed=${seed}` })));
    memo.set(fill, runs);
  }
  for (const { r, label } of runs) fn(r, label);
};

describe('SP-1a — leased nr-block simulator (pure)', () => {
  it('AC-SP1.1: pure — no I/O, clock, DB or Math.random in the source; the same seed is byte-identical', () => {
    const src = readFileSync(fileURLToPath(new URL('./lease-sim.ts', import.meta.url)), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/\bimport\b|\brequire\(|Math\.random|\bDate\b|performance|process\.|setTimeout/);
    for (const m of MATRIX) {
      for (const seed of [1, 77, 200]) expect(JSON.stringify(run(seed, m))).toBe(JSON.stringify(run(seed, m)));
    }
    expect(JSON.stringify(run(1, MATRIX[0]!))).not.toBe(JSON.stringify(run(2, MATRIX[0]!)));
  });

  it('the matrix exercises the hard case: offline sales, blocked tills, and nr order ≠ chain order', () => {
    let offlineSales = 0;
    let nonMonotonic = 0;
    each((r) => {
      if (r.chains.some((c) => c.some((n, i) => i > 0 && n < c[i - 1]!))) nonMonotonic += 1;
      if (r.finalisations.some((f) => f.offline)) offlineSales += 1;
    });
    expect(nonMonotonic).toBeGreaterThan(SEEDS.length);
    expect(offlineSales).toBeGreaterThan(SEEDS.length);
  });

  it('AC-SP1.2: over 200 seeds × N ∈ {2,3,5} × B ∈ {5,50}, no nr is finalised twice and no grant overlaps a held number', () => {
    let runs = 0;
    each((r, label) => {
      runs += 1;
      expect(r.duplicates, label).toEqual([]);
      expect(r.leaseOverlaps, label).toBe(0);
    });
    expect(runs).toBe(1200);
  });

  it('AC-SP1.3: at quiescence the finalised set is exactly {1..max}', () => {
    each((r, label) => {
      expect(r.holes, label).toEqual([]);
      expect(usedIsOneToMax(r), label).toBe(true);
      expect(r.lwm, label).toBe(r.finalisations.length);
    });
  });

  it('AC-SP1.4: at every sync instant the synced nrs ≤ LWM are exactly 1..LWM, none is outstanding, and LWM never decreases', () => {
    each((r, label) => {
      let prev = 0;
      for (const p of r.syncPoints) {
        expect(p.syncedAtOrBelowLwm, label).toBe(p.lwm);
        expect(p.minOutstanding > p.lwm, label).toBe(true);
        expect(p.lwm >= prev, label).toBe(true);
        prev = p.lwm;
      }
    });
  });

  it('AC-SP1.4 falsifier: a refill below the LWM turns the minOutstanding > lwm check red', () => {
    let red = 0;
    for (const m of MATRIX) {
      for (const seed of SEEDS.slice(0, 20)) {
        const r = simulate({ ...m, fillBeforeAdvance: true, faultRefillBelowLwm: true }, randomOps(seed, m.registers, STEPS));
        if (r.syncPoints.some((p) => !(p.minOutstanding > p.lwm))) red += 1;
      }
    }
    expect(red).toBeGreaterThan(0);
  });

  it('AC-SP1.5: a dead till leaves exactly its unused lease tail as holes, never reissued, and the LWM stops below it', () => {
    let cases = 0;
    for (const m of MATRIX) {
      for (const seed of SEEDS.slice(0, 50)) {
        const r = simulate({ ...m, fillBeforeAdvance: true }, randomOps(seed, m.registers, STEPS, { reg: 0, atStep: 60 }));
        const label = `N=${m.registers} B=${m.leaseSize} seed=${seed}`;
        expect(r.holes, label).toEqual(r.abandoned);
        expect(r.duplicates, label).toEqual([]);
        // A refill block from the pool can be shorter than B, so a dead till may abandon nothing.
        if (r.abandoned.length === 0) continue;
        expect(r.lwm, label).toBe(r.abandoned[0]! - 1);
        expect(r.finalisations.some((f) => r.abandoned.includes(f.nr)), label).toBe(false);
        cases += 1;
      }
    }
    expect(cases).toBeGreaterThan(250);
  });

  it('falsifier (simulator half): without fill-before-advance AC-SP1.3 goes red', () => {
    let red = 0;
    each((r) => {
      if (!usedIsOneToMax(r) || r.holes.length > 0) red += 1;
    }, false);
    expect(red).toBeGreaterThan(0);
    // And no duplicate appears either way: dropping returns trades contiguity, not uniqueness.
    each((r, label) => expect(r.duplicates, label).toEqual([]), false);
  });
});
