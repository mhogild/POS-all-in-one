/**
 * Per-register PIN throttle — AUTH-DESIGN §2.2; build unit U-A2c (PLAN-AUTH-UNITS §2 and §8 SA-1; D-535).
 *
 * MODULE-PRIVATE, PROCESS-WIDE, IN-MEMORY: not journalled, gone on restart. A caller cannot forget to
 * pass a throttle, so none can bypass it. Only `pin-attempts.ts` calls `reserveAttempt`/`settleAttempt`.
 *
 * THE STATE MACHINE (SA-1, exactly):
 *   `reserveAttempt` is SYNCHRONOUS — no `await` anywhere inside, so N parallel attempts cannot all pass
 *   the check before any is reserved. A key is "gated" when `now < throttledUntil` or
 *   `failures + inFlight >= REGISTER_THROTTLE_FAILURES`. A gated key admits at most one attempt per
 *   `REGISTER_THROTTLE_DELAY_MS`: a refusal carries an integer `retryAfterMs` in 1…DELAY and moves nothing.
 *   Admitting adds one to `inFlight`; if that leaves the key gated, `nextAllowedAt = now + DELAY`.
 *   `settleAttempt` is idempotent per ticket (a second settle, or a ticket this module did not issue, is a
 *   no-op): 'failed' records the failure and, at >= FAILURES in the window, sets `throttledUntil`;
 *   'succeeded' and 'faulted' just release the reservation. Throttled refusals and thrown attempts never
 *   count (a server fault must not throttle a register).
 *
 * The caller (`verifyEmployeePinAt`) validates the register against `cash_register` BEFORE reserving, so
 * the map holds real registers plus one back-office bucket per company (bounded memory).
 */

export const REGISTER_THROTTLE_FAILURES = 20;
export const REGISTER_THROTTLE_WINDOW_MS = 600_000;
export const REGISTER_THROTTLE_DELAY_MS = 2_000;
export const REGISTER_THROTTLE_DURATION_MS = 600_000;

interface Entry {
  failures: number[];
  inFlight: number;
  throttledUntil: number;
  nextAllowedAt: number;
}

interface Ticket {
  readonly key: string;
  settled: boolean;
}

const entries = new Map<string, Entry>();
/** Tickets this module issued; anything else passed to `settleAttempt` is ignored. */
const tickets = new WeakSet<object>();

/** `companyId:(registerId ?? 'back-office')`, lower-cased. */
export function throttleKey(companyId: string, registerId: string | null): string {
  return `${companyId}:${registerId ?? 'back-office'}`.toLowerCase();
}

/** @internal used only by pin-attempts.ts */
export function reserveAttempt(
  key: string,
  now: Date,
): { readonly ok: true; readonly ticket: object } | { readonly ok: false; readonly retryAfterMs: number } {
  const t = now.getTime();
  let entry = entries.get(key);
  if (entry === undefined) {
    entry = { failures: [], inFlight: 0, throttledUntil: 0, nextAllowedAt: 0 };
    entries.set(key, entry);
  }
  entry.failures = entry.failures.filter((f) => f >= t - REGISTER_THROTTLE_WINDOW_MS);

  const gated = (): boolean => t < entry.throttledUntil || entry.failures.length + entry.inFlight >= REGISTER_THROTTLE_FAILURES;
  if (gated() && t < entry.nextAllowedAt) {
    const retryAfterMs = Math.min(REGISTER_THROTTLE_DELAY_MS, Math.max(1, Math.ceil(entry.nextAllowedAt - t)));
    return { ok: false, retryAfterMs };
  }
  entry.inFlight += 1;
  if (gated()) entry.nextAllowedAt = t + REGISTER_THROTTLE_DELAY_MS;
  const ticket: Ticket = { key, settled: false };
  tickets.add(ticket);
  return { ok: true, ticket };
}

/** @internal 'failed' counts; 'succeeded' and 'faulted' only release the reservation. */
export function settleAttempt(ticket: object, outcome: 'failed' | 'succeeded' | 'faulted', now: Date): void {
  if (!tickets.has(ticket)) return;
  const own = ticket as Ticket;
  if (own.settled) return;
  own.settled = true;
  const entry = entries.get(own.key);
  if (entry === undefined) return;
  const t = now.getTime();
  entry.inFlight = Math.max(0, entry.inFlight - 1);
  if (outcome === 'failed') {
    entry.failures.push(t);
    if (entry.failures.length >= REGISTER_THROTTLE_FAILURES) entry.throttledUntil = t + REGISTER_THROTTLE_DURATION_MS;
  }
  if (entry.failures.length === 0 && entry.inFlight === 0 && t >= entry.throttledUntil) entries.delete(own.key);
}

/** @internal TESTS ONLY — never imported under `src/` or `apps/` (source-scan test). */
export function resetRegisterThrottleForTests(): void {
  entries.clear();
}

/** @internal TESTS ONLY — number of keys held; proves an unknown register creates no entry. */
export function registerThrottleSizeForTests(): number {
  return entries.size;
}
