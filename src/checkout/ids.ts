/**
 * UUID v7 minting — item 4, build unit U-K1 (PLAN §1.1 missing (b)). Pure apart from randomness:
 * global `crypto.getRandomValues` (Node 24 and every browser), never `node:crypto`, so the till's
 * in-browser fake bundles it (R-9).
 *
 * Layout (RFC 9562 §5.7): 48-bit Unix milliseconds, version `7`, 12-bit `rand_a`, variant `10`,
 * 62-bit `rand_b`. MONOTONE within this process (RFC 9562 §6.2 method 1): `rand_a` is a counter,
 * seeded with 11 random bits on each new millisecond so it has at least 2048 steps of headroom.
 * Within the same millisecond, or when the clock steps back, the previous millisecond is kept and the
 * counter increments; when it overflows, the timestamp advances by one. Each id therefore sorts after
 * the one before it, as text and as bytes.
 */

const RAND_A_MAX = 0xfff;
const TIMESTAMP_MAX = 2 ** 48 - 1;

let lastMs = -1;
let counter = 0;

function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

/**
 * NOTE: an injected `now` advances the PROCESS-WIDE state. A future `now` makes every later id, from
 * every caller, carry that timestamp (or a later one) until the real clock catches up.
 */
export function uuidv7(now: () => number = Date.now): string {
  const ms = now();
  if (!Number.isInteger(ms) || ms < 0 || ms > TIMESTAMP_MAX) {
    throw new RangeError(`uuidv7: clock value ${String(ms)} is not a 48-bit millisecond timestamp`);
  }
  if (ms > lastMs) {
    lastMs = ms;
    const seed = randomBytes(2);
    counter = ((seed[0]! << 8) | seed[1]!) & 0x7ff;
  } else if (counter < RAND_A_MAX) {
    counter += 1;
  } else {
    lastMs += 1;
    counter = 0;
  }

  const rand = randomBytes(8);
  rand[0] = (rand[0]! & 0x3f) | 0x80;  // variant 10
  const randB = Array.from(rand, (b) => hex(b, 2)).join('');
  const time = hex(lastMs, 12);
  return `${time.slice(0, 8)}-${time.slice(8)}-7${hex(counter, 3)}-${randB.slice(0, 4)}-${randB.slice(4)}`;
}

/** The lowest UUID whose v7 timestamp is `marginMs` before `id`'s: a lower bound for ids minted around or after it. */
export function uuidv7Floor(id: string, marginMs: number): string {
  const ms = Number.parseInt(id.slice(0, 8) + id.slice(9, 13), 16);
  const time = hex(Math.max(0, ms - marginMs), 12);
  return `${time.slice(0, 8)}-${time.slice(8)}-0000-0000-000000000000`;
}
