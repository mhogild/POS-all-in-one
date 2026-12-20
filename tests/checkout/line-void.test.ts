/**
 * U-T8a (item 6) — the manager's approval of a change to a colleague's line, service side (6-A = A, D-1128;
 * SECURITY-REVIEW-U-T8A conditions 1-14; SPEC AC-22 (gated clear), AC-25, AC-26).
 *
 * A change is gated iff it lowers a line's value (a removal, fewer items, a cheaper variant or option) AND the line is
 * FOREIGN: another adder, or rung before the order's latest park. A gated change writes exactly two events in one
 * transaction: the manager's `authority.approved` and the order's own event. Nothing else is gated.
 *
 * The cross-check of every gated change against its approval (AC-27) is `line-void-crosscheck.test.ts`.
 * Runs on both legs (PGlite, and Postgres 17 with `TEST_DATABASE_URL`). One database per test.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { setVariantPrice } from '../../src/catalogue/products';
import type { TillProduct } from '../../src/catalogue/types';
import { ApprovalRefusal, CheckoutError, type CheckoutErrorCode } from '../../src/checkout/errors';
import { OPEN_ORDER_EVENT_TYPE, PREFINAL_EVENT_TYPE } from '../../src/checkout/events';
import { uuidv7 } from '../../src/checkout/ids';
import { DA_AUTHORITY_REQUIRED } from '../../src/checkout/order-session';
import type { CheckoutService, OrderApproval } from '../../src/checkout/service';
import { AuthoritySpendError, matchAndSpend, type GrantExpectation } from '../../src/core/authority-spend';
import { AUTHORITY_CLOCK_SKEW_MS } from '../../src/core/authority-spend';
import type { Db, DbDriver } from '../../src/db/port';
import type { PepperPort } from '../../src/staff';
import { REGISTER_THROTTLE_FAILURES, reserveAttempt, resetRegisterThrottleForTests, settleAttempt, throttleKey } from '../../src/staff/register-throttle';
import { closeAll, deps, ID, LEG } from '../core/finalise-fixture';
import { grantFor } from '../support/authority';
import { TEST_PIN, type OperatorKit } from '../support/operator';
import { harness, refusal, type Harness } from './checkout-fixture';

const SECOND = { employeeId: '018f7b00-0004-7000-8000-0000000000b1', empId: '1003' } as const;
const MANAGER = { employeeId: '018f7b00-0004-7000-8000-0000000000c1', empId: '1004' } as const;
const REGISTER = { companyId: ID.company, cashRegisterId: ID.register };
const WRONG_PIN = '111222';

let h: Harness;
let skewMs = 0;                       // finalise.now = real now + skew: how the spend sees the grant's age
let pepperCalls = 0;
let transactionHooks: Array<{ nth: number; run: () => Promise<void> }> = [];
let transactions = 0;
let s: CheckoutService;
let userA: Awaited<ReturnType<OperatorKit['signInAs']>>;

beforeEach(async () => {
  resetRegisterThrottleForTests();
  skewMs = 0; pepperCalls = 0; transactionHooks = []; transactions = 0;
  h = await harness();
  await h.kit.addEmployee({ companyId: ID.company, ...SECOND });
  await h.kit.addEmployee({ companyId: ID.company, ...MANAGER, role: 'manager' });
  s = service();
  userA = h.op;
}, 120_000);
afterAll(closeAll);

/** The pepper the service verifies approving managers with: counts every use, so "no PIN attempt used" is a number. */
const countingPepper = (): PepperPort => ({
  current: () => { pepperCalls += 1; return h.kit.pepper.current(); },
  byVersion: (v) => { pepperCalls += 1; return h.kit.pepper.byVersion(v); },
});

/**
 * A database whose Nth `transaction` call (counted from the last `arm`) first runs `run`: transaction 1 is the PIN check
 * (`verifyEmployeePinAt`), transaction 2 is the approval's own, so `run` at 2 happens between the mint and the spend.
 */
function hookedDb(extra: { failInsertOf?: string; lostCommitAtNth?: number } = {}): DbDriver {
  const real = h.db;
  let failed = false;
  return {
    ...real,
    transaction: async <T>(fn: (tx: Db) => Promise<T>): Promise<T> => {
      transactions += 1;
      const hook = transactionHooks.find((x) => x.nth === transactions);
      if (hook !== undefined) await hook.run();
      const wrapped = extra.failInsertOf === undefined ? fn : (tx: Db): Promise<T> => fn({
        ...tx,
        query: (sql: string, params?: readonly unknown[]) => (
          !failed && sql.includes('INSERT INTO journal_event') && (params ?? []).includes(extra.failInsertOf)
            ? ((failed = true), Promise.reject(new Error('injected: the second append fails')))
            : tx.query(sql, params as unknown[] | undefined)),
      } as Db);
      const out = await real.transaction(wrapped);
      if (extra.lostCommitAtNth === transactions) throw new Error('injected: the commit was lost on the way back');
      return out;
    },
  };
}
const arm = (nth: number, run: () => Promise<void>): void => { transactions = 0; transactionHooks = [{ nth, run }]; };

function service(overrides: Parameters<Harness['raw']>[0] = {}): CheckoutService {
  return h.raw({ pepper: countingPepper(), finalise: deps({ now: () => new Date(Date.now() + skewMs) }), ...overrides });
}

const product = (name: string): TillProduct => h.view.categories.flatMap((c) => c.products).find((x) => x.name === name)!;
const variantIdOf = (name: string, variant: number): string => product(name).variants[variant]!.variantId;
const signInB = (): Promise<typeof userA> => h.kit.signInAs({ ...REGISTER, employeeId: SECOND.employeeId });
const signInA = (): Promise<typeof userA> => h.kit.signInAs({ ...REGISTER, employeeId: ID.employee });
const signInM = (): Promise<typeof userA> => h.kit.signInAs({ ...REGISTER, employeeId: MANAGER.employeeId });

const approval = (orderId: string, pin = TEST_PIN, employeeId: string = MANAGER.employeeId): OrderApproval => ({ orderId, approver: { employeeId, pin } });

const tally = async (): Promise<Record<string, number>> => Object.fromEntries(
  (await h.db.query<{ event_type: string; n: string }>('SELECT event_type, count(*)::text AS n FROM journal_event GROUP BY 1')).map((r) => [r.event_type, Number(r.n)]));
async function delta(before: Record<string, number>): Promise<Record<string, number>> {
  const after = await tally();
  const out: Record<string, number> = {};
  for (const t of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!t.startsWith('staff.') && (after[t] ?? 0) !== (before[t] ?? 0)) out[t] = (after[t] ?? 0) - (before[t] ?? 0);
  }
  return out;
}

interface Ev { event_id: string; event_type: string; employee_id: string; payload: Record<string, unknown> }
const eventsOfType = (type: string): Promise<Ev[]> => h.db.query<Ev>(
  'SELECT event_id, event_type, employee_id, payload FROM journal_event WHERE event_type = $1 ORDER BY occurred_at, event_id', [type]);
const approvals = (): Promise<Ev[]> => eventsOfType('authority.approved');

/** A adds one line (a large Americano by default) and B signs in: the line is now B's colleague's. */
async function foreignLine(opts: { name?: string; options?: string[]; quantity?: number; variant?: number } = {}): Promise<{ orderId: string; lineId: string; b: typeof userA }> {
  const order = await s.addLine(h.line(opts.name ?? 'Americano', opts.options ?? [], opts.quantity ?? 1, opts.variant ?? 1), userA);
  const b = await signInB();
  return { orderId: order.orderId, lineId: order.lines[0]!.orderLineId, b };
}

async function refused(p: Promise<unknown>, code: CheckoutErrorCode): Promise<CheckoutError> {
  const e = await refusal(p, code);
  expect(e.messageDa).toMatch(/\S/);
  expect(e.messageDa).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}|PIN [0-9]|\b\d{6}\b/);   // plain Danish: no ids, no PIN
  return e;
}

describe(`U-T8a · the grant paths: two events, one transaction [${LEG}]`, () => {
  it('a foreign line swapped to a cheaper variant: approval + line_changed, the right employees, bind and selfApproved', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const before = await tally();
    const out = await s.updateLine(lineId, { variantId: variantIdOf('Americano', 0) }, b, approval(orderId));
    expect(out.lines[0]!.variantId).toBe(variantIdOf('Americano', 0));
    expect(await delta(before)).toEqual({ 'authority.approved': 1, [OPEN_ORDER_EVENT_TYPE.lineChanged]: 1 });
    const [ap] = await approvals();
    const [ch] = (await eventsOfType(OPEN_ORDER_EVENT_TYPE.lineChanged));
    expect(ap!.employee_id).toBe(MANAGER.employeeId);
    expect(ch!.employee_id).toBe(SECOND.employeeId);
    expect(ap!.payload).toEqual({
      action: 'order.line_void', forEventId: ch!.event_id, requestedByEmployeeId: SECOND.employeeId, selfApproved: false,
      bind: { orderId, orderLineId: lineId },
    });
  });

  it('a foreign line with fewer items, then one swapped to a cheaper option (counted in the line amount): each is gated', async () => {
    const { orderId, lineId, b } = await foreignLine({ name: 'Cappuccino', options: ['Havre'], quantity: 2, variant: 0 });
    await refused(s.updateLine(lineId, { quantity: 1 }, b), 'AUTHORITY_REQUIRED');
    await s.updateLine(lineId, { quantity: 1 }, b, approval(orderId));
    const plain = [product('Cappuccino').modifierGroups.flatMap((g) => g.options).find((o) => o.name === 'Sødmælk')!.optionId];
    await refused(s.updateLine(lineId, { optionIds: plain }, b), 'AUTHORITY_REQUIRED');   // oat milk is 5,00 dearer: plain milk lowers the line
    const before = await tally();
    await s.updateLine(lineId, { optionIds: plain }, b, approval(orderId));
    expect(await delta(before)).toEqual({ 'authority.approved': 1, [OPEN_ORDER_EVENT_TYPE.lineChanged]: 1 });
    expect((await approvals())).toHaveLength(2);
  });

  it('a foreign line removed: approval + line_removed, bound to { orderId, orderLineId }', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const before = await tally();
    const out = await s.removeLine(lineId, b, approval(orderId));
    expect(out.lines).toHaveLength(0);
    expect(await delta(before)).toEqual({ 'authority.approved': 1, [OPEN_ORDER_EVENT_TYPE.lineRemoved]: 1 });
    const [ap] = await approvals();
    const [rm] = await eventsOfType(OPEN_ORDER_EVENT_TYPE.lineRemoved);
    expect(ap!.payload).toMatchObject({ forEventId: rm!.event_id, bind: { orderId, orderLineId: lineId }, requestedByEmployeeId: SECOND.employeeId });
  });

  it('a clear holding a foreign line: approval + discontinued, bound to { orderId }; a manager approving their own clear is selfApproved', async () => {
    const { orderId, b } = await foreignLine();
    const before = await tally();
    await s.clear(b, approval(orderId));
    expect(await delta(before)).toEqual({ 'authority.approved': 1, [PREFINAL_EVENT_TYPE.discontinued]: 1 });
    const [ap] = await approvals();
    const [dc] = await eventsOfType(PREFINAL_EVENT_TYPE.discontinued);
    expect(ap!.payload).toEqual({ action: 'order.line_void', forEventId: dc!.event_id, requestedByEmployeeId: SECOND.employeeId, selfApproved: false, bind: { orderId } });
    expect(s.current().lines).toHaveLength(0);

    // the manager signs in, the line is A's, and the manager approves their own removal
    const second = await s.addLine(h.line('Te'), await signInA());
    const m = await signInM();
    await s.removeLine(second.lines[0]!.orderLineId, m, approval(second.orderId));
    const mine = (await approvals()).at(-1)!;
    expect(mine.payload).toMatchObject({ selfApproved: true, requestedByEmployeeId: MANAGER.employeeId });
    expect(mine.employee_id).toBe(MANAGER.employeeId);
  });
});

describe(`U-T8a · no approval, no change [${LEG}]`, () => {
  it('a foreign change, removal and clear without an approval are AUTHORITY_REQUIRED and the journal is unchanged', async () => {
    const { lineId, b } = await foreignLine();
    const before = await h.snapshot();
    const e = await refused(s.updateLine(lineId, { variantId: variantIdOf('Americano', 0) }, b), 'AUTHORITY_REQUIRED');
    expect(e.messageDa).toBe(DA_AUTHORITY_REQUIRED);
    await refused(s.removeLine(lineId, b), 'AUTHORITY_REQUIRED');
    await refused(s.clear(b), 'AUTHORITY_REQUIRED');
    expect(await h.snapshot()).toBe(before);
    expect(s.current().lines).toHaveLength(1);
    expect(pepperCalls).toBe(0);
  });
});

describe(`U-T8a · whose line it is (condition 1: no watermark) [${LEG}]`, () => {
  it('own lines are free after B signs in and A returns, and after a rebuild; foreign after a park', async () => {
    const first = await s.addLine(h.line('Americano', [], 2, 1), userA);
    await signInB();
    const a2 = await signInA();
    const lowered = await s.updateLine(first.lines[0]!.orderLineId, { quantity: 1 }, a2);   // own again: no approval, no pepper
    expect(lowered.lines[0]!.quantity).toBe(1);
    expect(pepperCalls).toBe(0);
    expect(await approvals()).toHaveLength(0);

    // after a rebuild (a restart): still A's
    const again = service();
    await again.ready();
    const more = await again.addLine(h.line('Te'), a2);
    const gone = await again.removeLine(more.lines[1]!.orderLineId, a2);
    expect(gone.lines).toHaveLength(1);

    // after a park, resume: the line rung before the park is foreign, even to its adder; one rung after is not
    await again.park(a2);
    await again.resume(first.orderId, a2);
    const fresh = await again.addLine(h.line('Croissant'), a2);
    await refused(again.removeLine(first.lines[0]!.orderLineId, a2), 'AUTHORITY_REQUIRED');
    await refused(again.clear(a2), 'AUTHORITY_REQUIRED');
    expect((await again.removeLine(fresh.lines[1]!.orderLineId, a2)).lines).toHaveLength(1);
  });

  it('a foreign line is only gated when the change LOWERS its value: raises and equal-value swaps are never gated', async () => {
    const { lineId, b } = await foreignLine({ quantity: 1 });
    const before = await tally();
    await s.updateLine(lineId, { quantity: 3 }, b);                                        // a raise
    const lille = variantIdOf('Americano', 0);
    await setVariantPrice(h.db, ID.company, lille, product('Americano').variants[1]!.unitPriceInclMinor);
    h.view = await s.view();
    await s.updateLine(lineId, { variantId: lille }, b);                                    // same price, another variant
    await s.updateLine(lineId, { variantId: product('Americano').variants[1]!.variantId }, b);
    expect(await delta(before)).toEqual({ [OPEN_ORDER_EVENT_TYPE.lineChanged]: 3 });
    expect(pepperCalls).toBe(0);
  });

  it('an update that changes nothing returns the current state and writes no event; with or without an approval', async () => {
    const { orderId, lineId, b } = await foreignLine({ quantity: 2 });
    await s.updateLine(lineId, { quantity: 1 }, b, approval(orderId));
    const before = await h.snapshot();
    const calls = pepperCalls;
    const out = await s.updateLine(lineId, { quantity: 1 }, b);                            // the retry: no approval needed
    expect(out.lines[0]!.quantity).toBe(1);
    await s.updateLine(lineId, { quantity: 1 }, b, approval(orderId));
    expect(await h.snapshot()).toBe(before);
    expect(pepperCalls).toBe(calls);
    // a retried removal has no line any more, before any PIN
    await s.removeLine(lineId, b, approval(orderId));
    const used = pepperCalls;
    await refused(s.removeLine(lineId, b, approval(orderId)), 'UNKNOWN_ORDER_LINE');
    expect(pepperCalls).toBe(used);
  });
});

describe(`U-T8a · no PIN attempt is used before every other refusal (condition 4) [${LEG}]`, () => {
  it('refusals before the PIN cost no attempt: other order, unknown line, tender taken, session ended, order moved on', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const other = '018f7b00-0004-7000-8000-0000000000e1';
    await refused(s.removeLine(lineId, b, approval(other)), 'ORDER_CHANGED');
    await refused(s.removeLine('018f7b00-0004-7000-8000-0000000000e2', b, approval(orderId)), 'UNKNOWN_ORDER_LINE');
    await refused(s.clear(b, approval(other)), 'ORDER_CHANGED');
    await refused(s.updateLine(lineId, { quantity: 0 }, b, approval(orderId)), 'INVALID_QUANTITY');

    // another instance took a payment on this order: this one is stale, and says so, with nothing spent
    const stale = service();
    await stale.ready();
    const twin = service();
    await twin.ready();
    await twin.takeLeg({ legId: '018f7b00-0004-7000-8000-0000000000f1', target: { kind: 'order' }, amount: { kind: 'amount', minor: 1000n }, tender: { method: 'cash', givenMinor: 1000n } }, b);
    await refused(stale.removeLine(lineId, b, approval(orderId)), 'ORDER_CHANGED');
    expect(await approvals()).toHaveLength(0);
    expect(pepperCalls).toBe(0);

    // a session that has ended costs none either
    await signInA();
    await refused(s.removeLine(lineId, b, approval(orderId)), 'NOT_SIGNED_IN');
    expect(pepperCalls).toBe(0);
  });

  it('an approval that is not needed is ignored and never verified, even a wrong one', async () => {
    const own = await s.addLine(h.line('Americano', [], 2, 1), userA);
    const before = await tally();
    await s.updateLine(own.lines[0]!.orderLineId, { quantity: 1 }, userA, approval(own.orderId, WRONG_PIN));
    await s.removeLine(own.lines[0]!.orderLineId, userA, approval(own.orderId, WRONG_PIN));
    expect(await delta(before)).toEqual({ [OPEN_ORDER_EVENT_TYPE.lineChanged]: 1, [OPEN_ORDER_EVENT_TYPE.lineRemoved]: 1 });
    expect(pepperCalls).toBe(0);
  });
});

describe(`U-T8a · the manager's PIN (condition 13, 14) [${LEG}]`, () => {
  const counters = async (): Promise<number> => Number((await h.db.query<{ n: number }>(
    'SELECT failed_count AS n FROM employee_credential WHERE employee_id = $1', [MANAGER.employeeId]))[0]!.n);

  it('a wrong PIN is PIN_REJECTED: nothing is written, the failure counter moves, and the PIN is in no error', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const before = await tally();
    const e = await refused(s.removeLine(lineId, b, approval(orderId, WRONG_PIN)), 'PIN_REJECTED');
    expect(e).toBeInstanceOf(ApprovalRefusal);
    expect(JSON.stringify([e.message, e.messageDa, (e as ApprovalRefusal).extra, e.cause])).not.toContain(WRONG_PIN);
    expect(await delta(before)).toEqual({});
    expect(await counters()).toBe(1);
    expect(s.current().lines).toHaveLength(1);
  });

  it('five wrong PINs lock the manager: the fifth is EMPLOYEE_LOCKED with lockedUntil, and a lock event is written', async () => {
    const { orderId, lineId, b } = await foreignLine();
    for (let i = 0; i < 4; i += 1) await refused(s.removeLine(lineId, b, approval(orderId, WRONG_PIN)), 'PIN_REJECTED');
    const fifth = await refused(s.removeLine(lineId, b, approval(orderId, WRONG_PIN)), 'EMPLOYEE_LOCKED');
    expect((fifth as ApprovalRefusal).extra.lockedUntil).toBeInstanceOf(Date);
    expect((await tally())['staff.account_changed']).toBeGreaterThanOrEqual(1);   // the lock is journalled
    expect(await approvals()).toHaveLength(0);
    await refused(s.removeLine(lineId, b, approval(orderId)), 'EMPLOYEE_LOCKED');    // the right PIN does not open a lock
  });

  it('a staff member as approver is NOT_A_MANAGER; a register over its failure limit is REGISTER_THROTTLED with retryAfterMs', async () => {
    const { orderId, lineId, b } = await foreignLine();
    await refused(s.removeLine(lineId, b, approval(orderId, TEST_PIN, ID.employee)), 'NOT_A_MANAGER');
    for (let i = 0; i < REGISTER_THROTTLE_FAILURES; i += 1) {
      const r = reserveAttempt(throttleKey(ID.company, ID.register), new Date());
      if (r.ok) settleAttempt(r.ticket, 'failed', new Date());
    }
    const e = await refused(s.removeLine(lineId, b, approval(orderId)), 'REGISTER_THROTTLED');
    expect((e as ApprovalRefusal).extra.retryAfterMs).toBeGreaterThan(0);
    expect(await approvals()).toHaveLength(0);
  });

  it('input that is not an approver and a PIN is INVALID_APPROVAL, with no attempt used', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const bad = (a: unknown): OrderApproval => a as OrderApproval;
    await refused(s.removeLine(lineId, b, bad({ orderId, approver: { employeeId: 'not-a-uuid', pin: TEST_PIN } })), 'INVALID_APPROVAL');
    await refused(s.removeLine(lineId, b, bad({ orderId, approver: { employeeId: MANAGER.employeeId, pin: 830516 } })), 'INVALID_APPROVAL');
    await refused(s.removeLine(lineId, b, bad({ orderId, approver: { employeeId: MANAGER.employeeId, pin: 'x'.repeat(5000) } })), 'INVALID_APPROVAL');
    await refused(s.removeLine(lineId, b, bad({ orderId })), 'INVALID_APPROVAL');
    await refused(s.removeLine(lineId, b, bad({ approver: { employeeId: MANAGER.employeeId, pin: TEST_PIN } })), 'INVALID_APPROVAL');
    expect(pepperCalls).toBe(0);
    expect(await counters()).toBe(0);
  });
});

describe(`U-T8a · spending the grant (conditions 5-8, 11) [${LEG}]`, () => {
  it('expired and future-dated grants are APPROVAL_NOT_VALID with a reason; nothing is written', async () => {
    const { orderId, lineId, b } = await foreignLine();
    skewMs = 61_000;                                   // the grant lives 60 s
    const late = await refused(s.removeLine(lineId, b, approval(orderId)), 'APPROVAL_NOT_VALID');
    expect((late as ApprovalRefusal).extra.reason).toBe('expired');
    skewMs = -(AUTHORITY_CLOCK_SKEW_MS + 2_000);       // dated more than 5 s ahead of the server's clock
    const early = await refused(s.removeLine(lineId, b, approval(orderId)), 'APPROVAL_NOT_VALID');
    expect((early as ApprovalRefusal).extra.reason).toBe('future-dated');
    expect(await approvals()).toHaveLength(0);
    expect(s.current().lines).toHaveLength(1);
    skewMs = 0;
    await s.removeLine(lineId, b, approval(orderId));   // and the same request goes through when the clocks agree
  });

  it('a manager demoted between mint and spend is APPROVAL_NOT_VALID (revoked): nothing is written', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const guarded = service({ db: hookedDb() });
    await guarded.ready();
    arm(2, async () => { await h.db.query("UPDATE employee SET role = 'staff' WHERE id = $1", [MANAGER.employeeId]); });
    const e = await refused(guarded.removeLine(lineId, b, approval(orderId)), 'APPROVAL_NOT_VALID');
    expect((e as ApprovalRefusal).extra.reason).toBe('revoked');
    expect(await approvals()).toHaveLength(0);
    expect(await eventsOfType(OPEN_ORDER_EVENT_TYPE.lineRemoved)).toHaveLength(0);
  });

  it('matchAndSpend: a wrong action, bind, register, event, company or requester is refused; a spent grant cannot be spent again', async () => {
    const forEventId = '018f7b00-0004-7000-8000-0000000000a1';
    const bind = { orderId: '018f7b00-0004-7000-8000-0000000000d1', orderLineId: '018f7b00-0004-7000-8000-0000000000d2' };
    const now = new Date();
    const REQ = '018f7b00-0004-7000-8000-0000000000c9';   // an employee the fixture mints its own credential for
    await h.db.query(
      `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, created_at) VALUES ($1, $2, '1005', 'Test', 'Anmoder', 'staff', '2026-05-01T08:00:00Z')`,
      [REQ, ID.company]);
    const grant = await grantFor(h.db, { ...REGISTER, requesterEmployeeId: REQ, action: 'order.line_void', forEventId, bind, now });
    const right: GrantExpectation = { action: 'order.line_void', companyId: ID.company, cashRegisterId: ID.register, forEventId, bind, requestedByEmployeeId: REQ };
    const spend = (expected: GrantExpectation | undefined, raw: unknown = grant): Promise<unknown> =>
      h.db.transaction((tx) => matchAndSpend(tx, { now: () => now }, raw, expected as GrantExpectation, ID.location));
    const mustRefuse = async (expected: GrantExpectation | undefined, reason: string, raw?: unknown): Promise<void> => {
      const e: unknown = await spend(expected, raw).then(() => undefined, (x: unknown) => x);
      expect(e).toBeInstanceOf(AuthoritySpendError);
      expect((e as AuthoritySpendError).reason).toBe(reason);
    };
    const other = '018f7b00-0004-7000-8000-0000000000a9';
    await mustRefuse({ ...right, action: 'order.close_unpaid' }, 'mismatch');
    await mustRefuse({ ...right, bind: { orderId: bind.orderId } }, 'mismatch');
    await mustRefuse({ ...right, bind: { ...bind, orderLineId: other } }, 'mismatch');
    await mustRefuse({ ...right, bind: { ...bind, extra: other } }, 'mismatch');
    await mustRefuse({ ...right, cashRegisterId: other }, 'mismatch');
    await mustRefuse({ ...right, companyId: other }, 'mismatch');
    await mustRefuse({ ...right, forEventId: other }, 'mismatch');
    await mustRefuse({ ...right, requestedByEmployeeId: SECOND.employeeId }, 'mismatch');
    await mustRefuse({ ...right, requestedByEmployeeId: null }, 'mismatch');
    await mustRefuse(undefined, 'mismatch');
    await mustRefuse(right, 'not-issued', { ...grant });                                 // a look-alike object
    expect(await approvals()).toHaveLength(0);
    await spend(right);                                                                   // the one that is exactly right
    expect(await approvals()).toHaveLength(1);
    await mustRefuse(right, 'already-spent');
    expect(await approvals()).toHaveLength(1);
  });
});

describe(`U-T8a · the session during the PIN check (condition 6) [${LEG}]`, () => {
  it('a switch of operator during the PIN check is NOT_SIGNED_IN with nothing spent', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const watched = service({ db: hookedDb() });
    await watched.ready();
    arm(1, async () => { await signInA(); });
    await refused(watched.removeLine(lineId, b, approval(orderId)), 'NOT_SIGNED_IN');
    expect(await approvals()).toHaveLength(0);
    expect(await eventsOfType(OPEN_ORDER_EVENT_TYPE.lineRemoved)).toHaveLength(0);
  });

  it('an idle timeout during the PIN check is NOT_SIGNED_IN with nothing spent', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const watched = service({ db: hookedDb() });
    await watched.ready();
    arm(1, async () => { h.kit.advance(3_600); });
    await refused(watched.removeLine(lineId, b, approval(orderId)), 'NOT_SIGNED_IN');
    expect(await approvals()).toHaveLength(0);
  });
});

describe(`U-T8a · atomicity (conditions 7, 8, 10) [${LEG}]`, () => {
  it('a failed second append leaves no approval and no change; the till reads the journal again and a new approval works', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const failing = service({ db: hookedDb({ failInsertOf: OPEN_ORDER_EVENT_TYPE.lineRemoved }) });
    await failing.ready();
    await expect(failing.removeLine(lineId, b, approval(orderId))).rejects.toThrow(/injected/);
    expect(await approvals()).toHaveLength(0);
    expect(await eventsOfType(OPEN_ORDER_EVENT_TYPE.lineRemoved)).toHaveLength(0);
    expect(failing.openOrders().count).toBe(1);                 // rebuilt from the journal
    expect(failing.current().lines).toHaveLength(1);
    await failing.removeLine(lineId, b, approval(orderId));      // the retry needs its own approval, and has it
    expect(await approvals()).toHaveLength(1);
  });

  it('an order event that was not inserted (its id is taken) rolls the approval back', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const taken = (await eventsOfType(PREFINAL_EVENT_TYPE.lineAdded))[0]!.event_id;
    let forced = false;
    const clashing = service({ newId: () => (forced ? taken : uuidv7()) });
    await clashing.ready();
    forced = true;
    await expect(clashing.removeLine(lineId, b, approval(orderId))).rejects.toThrow(/was not inserted/);
    forced = false;
    expect(await approvals()).toHaveLength(0);
    expect(await eventsOfType(OPEN_ORDER_EVENT_TYPE.lineRemoved)).toHaveLength(0);
    expect(clashing.current().lines).toHaveLength(1);
  });

  it('the approval transaction: counter lock, another writer?, the manager row, the approval, the order event, in that order', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const perTransaction: string[][] = [];
    const stepOf = (sql: string, params: readonly unknown[]): string | undefined => {
      if (/consecutive_number_counter/.test(sql) && /FOR UPDATE/.test(sql)) return 'counter lock';
      if (/FROM employee\b/.test(sql) && /FOR SHARE/.test(sql)) return 'manager row';
      if (/INSERT INTO journal_event/.test(sql)) return params.includes('authority.approved') ? 'approval' : 'order event';
      return /FROM journal_event/.test(sql) ? 'another writer?' : undefined;
    };
    const recording = service({ db: {
      ...h.db,
      transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> => h.db.transaction((tx) => {
        const seen: string[] = [];
        perTransaction.push(seen);
        return fn({ ...tx, query: (sql: string, params?: readonly unknown[]) => {
          const step = stepOf(sql, params ?? []);
          if (step !== undefined && step !== seen.at(-1)) seen.push(step);
          return tx.query(sql, params as unknown[] | undefined);
        } } as Db);
      }),
    } });
    await recording.ready();
    await recording.removeLine(lineId, b, approval(orderId));
    expect(perTransaction.filter((t) => t.includes('approval'))).toEqual(
      [['counter lock', 'another writer?', 'manager row', 'approval', 'order event']]);
  });

  it('a lost commit leaves both events; the retry needs no second approval and no PIN', async () => {
    const { orderId, lineId, b } = await foreignLine({ quantity: 2 });
    const lossy = service({ db: hookedDb({ lostCommitAtNth: 2 }) });
    await lossy.ready();
    transactions = 0;
    await expect(lossy.updateLine(lineId, { quantity: 1 }, b, approval(orderId))).rejects.toThrow(/lost/);
    expect(await approvals()).toHaveLength(1);
    expect(await eventsOfType(OPEN_ORDER_EVENT_TYPE.lineChanged)).toHaveLength(1);
    const used = pepperCalls;
    const again = await lossy.updateLine(lineId, { quantity: 1 }, b, approval(orderId));   // no longer lowers: current state
    expect(again.lines[0]!.quantity).toBe(1);
    expect(pepperCalls).toBe(used);
    expect(await approvals()).toHaveLength(1);

    // a lost removal: the retry finds no line, before any PIN
    const lossy2 = service({ db: hookedDb({ lostCommitAtNth: 2 }) });
    await lossy2.ready();
    transactions = 0;
    await expect(lossy2.removeLine(lineId, b, approval(orderId))).rejects.toThrow(/lost/);
    expect(await approvals()).toHaveLength(2);
    await refused(lossy2.removeLine(lineId, b, approval(orderId)), 'UNKNOWN_ORDER_LINE');
    expect(pepperCalls).toBeGreaterThan(used);                       // only the first attempt used the PIN
    const afterFirst = pepperCalls;
    await refused(lossy2.removeLine(lineId, b, approval(orderId)), 'UNKNOWN_ORDER_LINE');
    expect(pepperCalls).toBe(afterFirst);
  });
});

describe(`U-T8a · a clear names its order (condition 2) [${LEG}]`, () => {
  it('a retry naming the old order never clears another one', async () => {
    const { orderId, b } = await foreignLine();
    const twin = service();
    await twin.ready();
    await twin.park(b);                                       // another instance parks the order
    const next = await twin.addLine(h.line('Te'), b);         // and B starts another one there
    await refused(s.clear(b, approval(orderId)), 'ORDER_CHANGED');   // this instance: moved on, nothing spent, it reads again
    expect(s.current().orderId).toBe(next.orderId);                 // the other order is now the active one here ...
    await refused(s.clear(b, approval(orderId)), 'ORDER_CHANGED');   // ... and a retry naming the old one does not clear it
    expect(s.current().lines).toHaveLength(1);
    expect(await eventsOfType(PREFINAL_EVENT_TYPE.discontinued)).toHaveLength(0);
    expect(await approvals()).toHaveLength(0);
    expect(pepperCalls).toBe(0);
  });
});

describe(`U-T8a · two instances (condition 9) [${LEG}]`, () => {
  it.each(['park', 'leg', 'discontinue'] as const)('a %s by the other instance is ORDER_CHANGED before the PIN, with nothing spent', async (how) => {
    const { orderId, lineId, b } = await foreignLine({ name: 'Te', variant: 0 });
    const stale = service();
    await stale.ready();
    const twin = service();
    await twin.ready();
    if (how === 'park') await twin.park(b);
    if (how === 'leg') {
      await twin.takeLeg({ legId: '018f7b00-0004-7000-8000-0000000000f2', target: { kind: 'order' }, amount: { kind: 'amount', minor: 500n }, tender: { method: 'cash', givenMinor: 500n } }, b);
    }
    let operator = b;
    if (how === 'discontinue') { await twin.clear(await signInA()); operator = await signInB(); }   // A's own order: free for A
    const calls = pepperCalls;
    await refused(stale.removeLine(lineId, operator, approval(orderId)), 'ORDER_CHANGED');
    expect(pepperCalls).toBe(calls);
    expect(await approvals()).toHaveLength(0);
    expect(await eventsOfType(OPEN_ORDER_EVENT_TYPE.lineRemoved)).toHaveLength(0);
    const known = stale.openOrders().orders.map((o) => o.orderId);            // it read the journal again
    expect(known.includes(orderId)).toBe(how !== 'discontinue');
  });

  it('another instance writing between the PIN and the spend: rolled back, ORDER_CHANGED, nothing spent, the PIN was used', async () => {
    const { orderId, lineId, b } = await foreignLine();
    const watched = service({ db: hookedDb() });
    await watched.ready();
    const twin = service();
    await twin.ready();
    arm(2, async () => { await twin.park(b); });
    const calls = pepperCalls;
    await refused(watched.removeLine(lineId, b, approval(orderId)), 'ORDER_CHANGED');
    expect(pepperCalls).toBeGreaterThan(calls);
    expect(await approvals()).toHaveLength(0);
    expect(await eventsOfType(OPEN_ORDER_EVENT_TYPE.lineRemoved)).toHaveLength(0);
    expect(watched.openOrders().orders.find((o) => o.orderId === orderId)!.parked).toBe(true);   // it read the journal again
  });
});

describe(`U-T8a · scans (no PIN in the journal, no grant in a signature, no route passing an approval) [${LEG}]`, () => {
  it('no PIN, right or wrong, is in any journal row after every kind of attempt', async () => {
    const { orderId, lineId, b } = await foreignLine();
    await refused(s.removeLine(lineId, b, approval(orderId, WRONG_PIN)), 'PIN_REJECTED');
    await s.removeLine(lineId, b, approval(orderId));
    const rows = JSON.stringify(await h.db.query('SELECT payload FROM journal_event'));
    expect(rows).not.toContain(TEST_PIN);
    expect(rows).not.toContain(WRONG_PIN);
  });

  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (f === 'node_modules' ? [] : files(p)) : /\.tsx?$/.test(f) ? [p] : [];
  });

  it('nothing under apps/till/server passes an approval, and no checkout method accepts or returns a grant', () => {
    const root = join(__dirname, '..', '..');
    for (const f of files(join(root, 'apps', 'till', 'server'))) {
      const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(code, f).not.toMatch(/OrderApproval|\b(updateLine|removeLine|clear)\s*\([^;]*\bapproval/i);
    }
    const service = readFileSync(join(root, 'src', 'checkout', 'service.ts'), 'utf8');
    expect(service).not.toMatch(/authoriseActionAt/);
    expect(service).not.toMatch(/AuthorityGrant\b/);
    const iface = service.slice(service.indexOf('export interface CheckoutService'), service.indexOf('const DA = {'));
    expect(iface).not.toMatch(/grant/i);
  });
});
