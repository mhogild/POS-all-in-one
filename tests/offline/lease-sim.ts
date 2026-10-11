/**
 * SP-1 (item 13 groundwork, PLAN `.planning/offline-numbering/PLAN.md` §2 SP-1, J-65/J-69, RA-5/RA-6/RA-8).
 * TEST-ONLY. A PURE simulator of leased `nr` blocks under one CVR. Not a test file.
 *
 * ⚠️ *** THIS IS A SIMULATOR, NOT A LEASE OR SYNC PROTOCOL. *** It models design D1 (RESEARCH §4) so the
 * spikes can measure it: N registers toggle online/offline; a lease server grants blocks of B numbers,
 * takes back the unused tail on sync, and (with `fillBeforeAdvance`) hands returned numbers out before
 * advancing the top. Whether returned numbers may be reissued at all is the open S-1 question (D-318,
 * RESEARCH §6): nothing here is product behaviour, and nothing under `src/` uses it.
 *
 * Pure (AC-SP1.1): no I/O, no clock, no DB, no `Math.random`. Same seed → byte-identical output.
 *
 * Model, deliberately small:
 *   - An ONLINE register syncs each sale at once, and takes a lease on demand.
 *   - Going OFFLINE first takes a lease if it holds none; offline sales draw from it and stay unsynced.
 *     An offline register with an empty lease cannot sell (`blocked`).
 *   - Going ONLINE (and `return`) syncs the unsynced sales and returns the unused lease tail.
 *   - With `fillBeforeAdvance` returned numbers go to a pool that the next grant takes first (lowest
 *     first), and a pool run that ends at the top lowers the top instead. Without it (D1′), returned
 *     numbers are dropped and stay holes — the falsifier.
 *   - `die` (J-69): the register is brought online and synced, takes a lease, sells one, and dies. Its
 *     unused lease is recorded ABANDONED and never reissued.
 *   - LWM: the largest L such that every nr ≤ L has been synced. Recomputed at every sync instant.
 *   - Quiescence (`quiesce`): every live register syncs and returns, then the first live register sells
 *     from the pool until it is empty (fill-before-advance only).
 */

export interface SimOptions {
  readonly registers: number;
  readonly leaseSize: number;
  readonly fillBeforeAdvance: boolean;
  /** FAULT INJECTION, falsifier only: the first sync with LWM > 0 puts the LWM back in the pool (a refill below the LWM). */
  readonly faultRefillBelowLwm?: boolean;
}

export type Op =
  | { readonly kind: 'sell'; readonly reg: number }
  | { readonly kind: 'offline'; readonly reg: number }
  | { readonly kind: 'online'; readonly reg: number }
  | { readonly kind: 'die'; readonly reg: number }
  | { readonly kind: 'day' };

/** One finalisation, in global finalisation order. `day`/`seq` give the test its `occurredAt`. */
export interface Fin {
  readonly reg: number;
  readonly nr: number;
  readonly day: number;
  readonly seq: number;
  /** Finalised while the register was offline (unsynced until it reconnects). */
  readonly offline: boolean;
}

/** State at one sync instant (AC-SP1.4). */
export interface SyncPoint {
  readonly lwm: number;
  /** How many synced numbers are ≤ lwm. Equal to `lwm` iff the synced numbers ≤ lwm are exactly 1..lwm. */
  readonly syncedAtOrBelowLwm: number;
  /** The smallest number held in any lease or the pool (Infinity if none): nothing ≤ lwm may still be outstanding. */
  readonly minOutstanding: number;
}

export interface SimResult {
  readonly finalisations: readonly Fin[];
  /** Per register, its nr sequence in chain (finalisation) order. */
  readonly chains: readonly (readonly number[])[];
  readonly syncPoints: readonly SyncPoint[];
  /** Numbers finalised more than once (AC-SP1.2: must be empty). */
  readonly duplicates: readonly number[];
  /** Grants that handed out a number another live lease or the pool still held (must be 0). */
  readonly leaseOverlaps: number;
  readonly abandoned: readonly number[];
  /** [1, top) minus every finalised number, after quiescence. */
  readonly holes: readonly number[];
  readonly lwm: number;
  readonly top: number;
  readonly blocked: number;
}

interface Reg {
  online: boolean;
  dead: boolean;
  lease: number[];
  unsynced: number[];
  chain: number[];
}

const asc = (a: number, b: number): number => a - b;

/** mulberry32 — a tiny seeded PRNG, so a seed fully determines a run. */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded op stream: sells (70 %), offline/online toggles (15 % each), a day boundary every 40 ops. */
export function randomOps(seed: number, registers: number, steps: number, die?: { reg: number; atStep: number }): Op[] {
  const rnd = prng(seed);
  const ops: Op[] = [];
  for (let i = 0; i < steps; i += 1) {
    if (i > 0 && i % 40 === 0) ops.push({ kind: 'day' });
    if (die !== undefined && i === die.atStep) ops.push({ kind: 'die', reg: die.reg });
    const reg = Math.floor(rnd() * registers);
    const r = rnd();
    ops.push(r < 0.7 ? { kind: 'sell', reg } : r < 0.85 ? { kind: 'offline', reg } : { kind: 'online', reg });
  }
  return ops;
}

export function simulate(opts: SimOptions, ops: readonly Op[]): SimResult {
  const regs: Reg[] = Array.from({ length: opts.registers }, () => ({ online: true, dead: false, lease: [], unsynced: [], chain: [] }));
  const finalisations: Fin[] = [];
  const syncPoints: SyncPoint[] = [];
  const used = new Map<number, number>();
  const synced = new Set<number>();
  const abandoned: number[] = [];
  let pool: number[] = [];
  let top = 1;
  let lwm = 0;
  let leaseOverlaps = 0;
  let blocked = 0;
  let faulted = false;
  let day = 0;
  let seq = 0;

  const syncPoint = (): void => {
    while (synced.has(lwm + 1)) lwm += 1;
    let below = 0;
    for (const n of synced) if (n <= lwm) below += 1;
    const outstanding = [...pool, ...regs.flatMap((r) => (r.dead ? [] : r.lease))];
    syncPoints.push({ lwm, syncedAtOrBelowLwm: below, minOutstanding: outstanding.length === 0 ? Infinity : Math.min(...outstanding) });
  };

  const grant = (r: Reg): void => {
    let block: number[];
    if (opts.fillBeforeAdvance && pool.length > 0) {
      block = pool.slice(0, opts.leaseSize);
      pool = pool.slice(block.length);
    } else {
      block = Array.from({ length: opts.leaseSize }, (_, k) => top + k);
      top += opts.leaseSize;
    }
    const held = new Set([...pool, ...regs.flatMap((x) => (x.dead ? [] : x.lease))]);
    if (block.some((n) => held.has(n) || used.has(n))) leaseOverlaps += 1;
    r.lease = block;
  };

  const giveBack = (nums: readonly number[]): void => {
    if (!opts.fillBeforeAdvance) return; // D1′: the unused tail is simply lost.
    pool = [...pool, ...nums].sort(asc);
    while (pool.length > 0 && pool[pool.length - 1] === top - 1) {
      pool.pop();
      top -= 1;
    }
  };

  const sync = (r: Reg, returnLease: boolean): void => {
    for (const n of r.unsynced) synced.add(n);
    r.unsynced = [];
    if (opts.faultRefillBelowLwm === true && !faulted && lwm > 0) {
      faulted = true;
      pool = [lwm, ...pool].sort(asc);
    }
    if (returnLease) {
      giveBack(r.lease);
      r.lease = [];
    }
    syncPoint();
  };

  const sell = (i: number): void => {
    const r = regs[i]!;
    if (r.lease.length === 0) {
      if (!r.online) {
        blocked += 1;
        return;
      }
      grant(r);
    }
    const nr = r.lease.shift()!;
    used.set(nr, (used.get(nr) ?? 0) + 1);
    r.chain.push(nr);
    finalisations.push({ reg: i, nr, day, seq: seq++, offline: !r.online });
    if (r.online) {
      synced.add(nr);
      syncPoint();
    } else {
      r.unsynced.push(nr);
    }
  };

  for (const op of ops) {
    if (op.kind === 'day') {
      day += 1;
      seq = 0;
      continue;
    }
    const r = regs[op.reg]!;
    if (r.dead) continue;
    if (op.kind === 'sell') sell(op.reg);
    else if (op.kind === 'offline') {
      if (r.online) {
        if (r.lease.length === 0) grant(r);
        r.online = false;
      }
    } else if (op.kind === 'online') {
      if (!r.online) {
        r.online = true;
        sync(r, true);
      }
    } else {
      r.online = true;
      sync(r, true);
      sell(op.reg);
      abandoned.push(...r.lease);
      r.lease = [];
      r.dead = true;
    }
  }

  // Quiescence: everyone live syncs and returns; then the pool is drained by the first live register.
  for (const r of regs) {
    if (r.dead) continue;
    r.online = true;
    sync(r, true);
  }
  const drainer = regs.findIndex((r) => !r.dead);
  while (pool.length > 0 && drainer >= 0) {
    sell(drainer);
    sync(regs[drainer]!, true);
  }

  const holes: number[] = [];
  for (let n = 1; n < top; n += 1) if (!used.has(n)) holes.push(n);
  return {
    finalisations,
    chains: regs.map((r) => r.chain),
    syncPoints,
    duplicates: [...used].filter(([, c]) => c > 1).map(([n]) => n).sort(asc),
    leaseOverlaps,
    abandoned: abandoned.sort(asc),
    holes,
    lwm,
    top,
    blocked,
  };
}

/** AC-SP1.3's property: the finalised set is exactly {1..max}. */
export function usedIsOneToMax(result: SimResult): boolean {
  const nrs = result.finalisations.map((f) => f.nr).sort(asc);
  return nrs.every((n, i) => n === i + 1);
}
