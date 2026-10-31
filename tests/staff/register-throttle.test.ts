/**
 * U-A2c — the per-register throttle state machine (PLAN-AUTH-UNITS §2, §8 SA-1; D-535). No database:
 * the DB-backed acceptance criteria (ordering, burst, null register, unknown register) are in
 * `pin-attempts.test.ts`. Every value is synthetic.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import * as barrel from '../../src/staff';
import {
  REGISTER_THROTTLE_DELAY_MS,
  REGISTER_THROTTLE_DURATION_MS,
  REGISTER_THROTTLE_FAILURES,
  REGISTER_THROTTLE_WINDOW_MS,
  registerThrottleSizeForTests,
  reserveAttempt,
  resetRegisterThrottleForTests,
  settleAttempt,
  throttleKey,
} from '../../src/staff/register-throttle';

const T0 = 1_800_000_000_000;
const at = (ms: number): Date => new Date(T0 + ms);
const KEY = 'c:r';

function reserve(ms: number, key = KEY) {
  return reserveAttempt(key, at(ms));
}
/** Reserve then settle as failed; asserts it was admitted. */
function fail(ms: number, key = KEY): void {
  const r = reserve(ms, key);
  if (!r.ok) throw new Error(`refused at +${ms} ms`);
  settleAttempt(r.ticket, 'failed', at(ms));
}

beforeEach(() => resetRegisterThrottleForTests());

describe('constants and key', () => {
  it('match AUTH-DESIGN §2.2, and are in the barrel while the functions are not', () => {
    expect([REGISTER_THROTTLE_FAILURES, REGISTER_THROTTLE_WINDOW_MS, REGISTER_THROTTLE_DELAY_MS, REGISTER_THROTTLE_DURATION_MS]).toEqual([20, 600_000, 2_000, 600_000]);
    expect(barrel.REGISTER_THROTTLE_FAILURES).toBe(20);
    expect(barrel.REGISTER_THROTTLE_DELAY_MS).toBe(2_000);
    for (const name of ['reserveAttempt', 'settleAttempt', 'resetRegisterThrottleForTests', 'throttleKey']) {
      expect(name in barrel, name).toBe(false);
    }
  });

  it('key is companyId:(registerId ?? back-office), lower-cased', () => {
    expect(throttleKey('AB-1', 'CD-2')).toBe('ab-1:cd-2');
    expect(throttleKey('AB-1', null)).toBe('ab-1:back-office');
  });
});

describe('the SA-1 state machine', () => {

  it('AC1/AC2: after the 20th failure the 21st is throttled with an integer retryAfterMs in 1..2000, then checked at >= 2 s', () => {
    for (let i = 0; i < 19; i++) fail(i);
    const twentieth = reserve(19);
    expect(twentieth.ok).toBe(true);
    if (twentieth.ok) settleAttempt(twentieth.ticket, 'failed', at(19));
    const refused = reserve(20);
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(Number.isInteger(refused.retryAfterMs)).toBe(true);
      expect(refused.retryAfterMs).toBeGreaterThanOrEqual(1);
      expect(refused.retryAfterMs).toBeLessThanOrEqual(REGISTER_THROTTLE_DELAY_MS);
    }
    expect(reserve(19 + REGISTER_THROTTLE_DELAY_MS - 1).ok).toBe(false);
    expect(reserve(19 + REGISTER_THROTTLE_DELAY_MS).ok).toBe(true);
  });

  it('refusals do not move nextAllowedAt (a spammer cannot push a real user out)', () => {
    for (let i = 0; i < 20; i++) fail(i);
    expect(reserve(100).ok).toBe(false);
    expect(reserve(1_000).ok).toBe(false);
    expect(reserve(1_999).ok).toBe(false);
    expect(reserve(19 + 2_000).ok).toBe(true);
  });

  it('AC5 (reservation proof): 40 reservations without any settle admit exactly 20', () => {
    const admitted = Array.from({ length: 40 }, () => reserveAttempt(KEY, at(0))).filter((r) => r.ok);
    expect(admitted).toHaveLength(20);
  });

  it('AC6: faulted and succeeded attempts never count', () => {
    for (let i = 0; i < 50; i++) {
      const r = reserve(i * 3_000);
      if (!r.ok) throw new Error('refused');
      settleAttempt(r.ticket, i % 2 === 0 ? 'faulted' : 'succeeded', at(i * 3_000));
    }
    expect(registerThrottleSizeForTests()).toBe(0);
    expect(reserve(200_000).ok).toBe(true);
  });

  it('AC7: the throttle ends 10 min after the last qualifying failure; old failures leave the window', () => {
    for (let i = 0; i < 20; i++) fail(i);
    expect(reserve(1_000).ok).toBe(false);
    // inside the throttle, one attempt per 2 s is checked (and does not extend it when it does not fail)
    const slot = reserve(2_500);
    expect(slot.ok).toBe(true);
    if (slot.ok) settleAttempt(slot.ticket, 'faulted', at(2_500));
    const end = 19 + REGISTER_THROTTLE_DURATION_MS + 1; // every failure is now older than the window
    const fresh = Array.from({ length: 21 }, () => reserve(end)).filter((r) => r.ok);
    expect(fresh).toHaveLength(20); // a clean key: 20 reservations, then the 21st is gated
  });

  it('AC7: another key is unaffected', () => {
    for (let i = 0; i < 20; i++) fail(i);
    expect(reserve(21).ok).toBe(false);
    expect(reserve(21, 'c:other').ok).toBe(true);
    expect(reserve(21, 'c:back-office').ok).toBe(true);
    expect(reserve(21, 'd:r').ok).toBe(true);
  });

  it('AC13: a second settle of one ticket counts once; a hand-made ticket changes nothing', () => {
    const r = reserve(0);
    if (!r.ok) throw new Error('refused');
    settleAttempt(r.ticket, 'failed', at(0));
    settleAttempt(r.ticket, 'failed', at(1));
    settleAttempt(r.ticket, 'faulted', at(2));
    settleAttempt({}, 'failed', at(3));
    settleAttempt({ key: KEY, settled: false }, 'failed', at(4));
    // 1 failure only: 18 more failures leave it 19 (not gated); the 20th reservation is still admitted
    for (let i = 0; i < 18; i++) fail(10 + i);
    expect(reserve(100).ok).toBe(true);
    // and the entry is not gated until the 20th failure lands
    const again = reserve(101);
    expect(again.ok).toBe(false); // 19 failures + 1 in flight = 20 -> gated, nextAllowedAt set by the previous admit
  });

  it('prunes: an entry with no failures, nothing in flight and no throttle is deleted', () => {
    fail(0);
    expect(registerThrottleSizeForTests()).toBe(1);
    const r = reserve(REGISTER_THROTTLE_WINDOW_MS + 5);
    if (!r.ok) throw new Error('refused');
    settleAttempt(r.ticket, 'succeeded', at(REGISTER_THROTTLE_WINDOW_MS + 5));
    expect(registerThrottleSizeForTests()).toBe(0);
  });
});

describe('AC10: resetRegisterThrottleForTests is imported by nothing under src/ or apps/', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  function walk(dir: string, out: string[]): string[] {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (/\.(?:ts|tsx|mts|js|mjs|cjs)$/.test(name)) out.push(p);
    }
    return out;
  }
  const files = [...walk(join(root, 'src'), []), ...walk(join(root, 'apps'), [])];

  it('no source file outside register-throttle.ts mentions the test-only functions', () => {
    const hits = files.filter(
      (f) => !f.endsWith('src/staff/register-throttle.ts') && /resetRegisterThrottleForTests|registerThrottleSizeForTests/.test(readFileSync(f, 'utf8')),
    );
    expect(hits).toEqual([]);
  });

  it('only pin-attempts.ts imports register-throttle from src/ or apps/ (barrel re-exports constants only)', () => {
    const importers = files.filter((f) => /from\s+['"][^'"]*register-throttle['"]/.test(readFileSync(f, 'utf8')) && !f.endsWith('register-throttle.ts'));
    expect(importers.map((f) => f.slice(root.length)).sort()).toEqual(['src/staff/index.ts', 'src/staff/pin-attempts.ts']);
    const index = readFileSync(join(root, 'src/staff/index.ts'), 'utf8');
    const block = index.slice(index.indexOf('REGISTER_THROTTLE_DELAY_MS') - 40, index.indexOf("from './register-throttle'"));
    expect(block).not.toMatch(/reserveAttempt|settleAttempt|reset/);
  });

  it('the scan is not vacuous: it sees the file that defines the function', () => {
    expect(files.some((f) => f.endsWith('src/staff/register-throttle.ts'))).toBe(true);
  });
});
