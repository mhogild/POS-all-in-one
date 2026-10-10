/** U-K1 — `uuidv7` (PLAN §3): version and variant bits, the timestamp, and monotonicity within a millisecond. */
import { describe, expect, it, vi } from 'vitest';

import { uuidv7 } from '../../src/checkout/ids';

const SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uuidv7', () => {
  it('sets version 7 and variant 10, and carries the millisecond timestamp in the first 48 bits', () => {
    const ms = Date.UTC(2026, 9, 10, 12, 0, 0, 123);
    const id = uuidv7(() => ms + 10_000_000); // ahead of any earlier call in this process
    expect(id).toMatch(SHAPE);
    expect(parseInt(id.replace(/-/g, '').slice(0, 12), 16)).toBe(ms + 10_000_000);
  });

  it('is strictly increasing within one millisecond, past the counter\'s overflow, and when the clock steps back', () => {
    const t = Date.UTC(2027, 0, 1);
    const ids = [
      ...Array.from({ length: 5000 }, () => uuidv7(() => t)), // > 4096: the counter overflows at least once
      uuidv7(() => t - 5),
      uuidv7(() => t + 1),
    ];
    for (const id of ids) expect(id).toMatch(SHAPE);
    for (let i = 1; i < ids.length; i += 1) expect(ids[i]! > ids[i - 1]!).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('defaults to Date.now (fresh module state) and refuses a clock value that is not a 48-bit millisecond count', async () => {
    // The tests above pin the process-wide state to 2027; a fresh module copy isolates this one from them.
    vi.resetModules();
    const fresh = (await import('../../src/checkout/ids')).uuidv7;
    const ms = parseInt(fresh().replace(/-/g, '').slice(0, 12), 16);
    expect(Math.abs(ms - Date.now())).toBeLessThanOrEqual(1000);
    for (const bad of [-1, 1.5, Number.NaN, 2 ** 48]) expect(() => fresh(() => bad)).toThrow(RangeError);
  });
});
