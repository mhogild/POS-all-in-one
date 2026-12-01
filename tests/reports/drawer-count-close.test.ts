/**
 * Item 7, U-D5b: the blind count, variance, reason and close (AC-Z.24, 26, 27, 28, 29; AC-Z.47-GA; P-1, P-11; D-748, D-851, D-874, D-875).
 * ONE PGlite per file (the checkout harness: the café catalogue, the real `signIn`, real finalise/correction through the public API).
 * Fixture day (AC-Z.25): float 100000 + cash 4500 + 3200 - refund 1200 = 106500; card, rounding, training and void contribute nothing.
 * Operators are signed in by the real `signIn` (synthetic PIN, TEST ONLY) and re-signed before each drawer call: a sign-in on the register
 * ends whoever was signed in there. Held legs (item 6) do not exist in the database, so the open-orders reader is injected where a test
 * needs a leg, and otherwise the real interim `listOpenOrders` runs. The wedged-register cases (D-851, D-874) run LAST: they leave a session open.
 * Nothing here runs on Postgres (PG17-unproven, D-224).
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { cashPort, manualCardPort, PAYMENT_TYPE, toFinalisePayments, type TenderLeg } from '../../src/checkout/payment';
import { asPaymentType, asTransId, type MinorUnits } from '../../src/contract/types';
import { DrawerError } from '../../src/drawer/errors';
import { DRAWER_PAYMENT_TYPES } from '../../src/drawer/expected-cash';
import { listOpenOrders } from '../../src/drawer/open-orders-interim';
import { isDrawerClosedV1 } from '../../src/drawer/payload-checks';
import { createDrawerService, isDrawerSessionOpen } from '../../src/drawer/service';
import type { CashLegRef, DrawerClosedV1, OpenOrdersView, VarianceReasonCode } from '../../src/drawer/types';
import { bindOperator, harness, type Harness } from '../checkout/checkout-fixture';
import { aFullCancellation, aPartialRefund, correct, sell } from '../core/correction-fixture';
import { aSale, closeAll, eventId, ID } from '../core/finalise-fixture';
import { ensureCredential } from '../support/authority';

afterAll(closeAll);

const REG = { companyId: ID.company, cashRegisterId: ID.register } as const;
const STAFF = ID.employee;                                        // 1002, role staff
const MGR = '018f7b00-0004-7000-8000-0000000000b1';
const MGR_EMP = '7001';
/** Requester of every correction: the harness enrols 1002 with its own pepper, so the authority fixture cannot sign it in (as U-D5a). */
const RQ = { employeeId: '018f7b00-0004-7000-8000-0000000000ab', empId: '9002' } as const;
const T0 = new Date('2026-11-01T08:00:00.000Z');

let h: Harness;
let n = 0x300;
let legsNow: { legEventId: string; saleEventId: string; paymentType: string; amountMinor: bigint }[] = [];
let wedged = false;
const nextId = (): ReturnType<typeof eventId> => eventId((n++).toString(16));
const m = (x: bigint): MinorUnits => x as MinorUnits;

const reader = async (db: Parameters<typeof listOpenOrders>[0], q: Parameters<typeof listOpenOrders>[1]): Promise<OpenOrdersView> =>
  legsNow.length === 0 ? listOpenOrders(db, q)
    : { count: 1, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: 'o', orders: [{ orderId: 'o', active: true, legs: legsNow }] };

const drawer = () => createDrawerService({
  ...REG, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => T0, standardFloatMinor: null, openOrders: reader,
});
let svc: ReturnType<typeof drawer>;

const signed = (employeeId: string) => h.kit.signInAs({ ...REG, employeeId });
const open = async (emp: string, floatMinor: bigint) => svc.openDrawer(await signed(emp), { floatMinor });
const count = async (emp: string, countedMinor: bigint) => svc.submitCount(await signed(emp), { countedMinor });
const close = async (emp: string, input: { reasonCode?: VarianceReasonCode } = {}) => svc.confirmClose(await signed(emp), input);
const isOpen = (): Promise<boolean> => isDrawerSessionOpen(h.db, REG);

type Row = { event_id: string; employee_id: string; event_type: string; payload: DrawerClosedV1 & Record<string, unknown> };
const closedRows = (): Promise<Row[]> =>
  h.db.query(`SELECT event_id, employee_id, event_type, payload FROM journal_event WHERE event_type = 'drawer.closed' ORDER BY recorded_at, event_id`);
const journalCount = async (): Promise<number> => Number((await h.db.query<{ n: string }>(`SELECT count(*)::text AS n FROM journal_event WHERE event_type NOT LIKE 'staff.signed_%'`))[0]?.n);
const maxNr = async (): Promise<string | null> =>
  (await h.db.query<{ nr: string }>(`SELECT nr FROM journal_transaction ORDER BY char_length(nr) DESC, nr COLLATE "C" DESC LIMIT 1`))[0]?.nr ?? null;
const nrOf = async (txId: string): Promise<string> => (await h.db.query<{ nr: string }>(`SELECT nr FROM journal_transaction WHERE id = $1`, [txId]))[0]!.nr;
const lineOf = async (txId: string): Promise<string> =>
  (await h.db.query<{ line_id: string }>(`SELECT line_id FROM transaction_line WHERE transaction_id = $1 ORDER BY nr`, [txId]))[0]!.line_id;

async function legs(parts: readonly ['cash' | 'card', bigint][]): Promise<TenderLeg[]> {
  const out: TenderLeg[] = [];
  for (const [kind, due] of parts) {
    const ctx = { dueInclMinor: m(due), currency: 'DKK', saleEventId: nextId() } as const;
    const r = kind === 'cash' ? await cashPort().tender({ method: 'cash' }, ctx) : await manualCardPort().tender({ method: 'card-manual', confirmation: 'approved' }, ctx);
    if (r.status !== 'approved') throw new Error('declined');
    out.push(...r.legs);
  }
  return out;
}
async function direct(due: bigint, parts: readonly ['cash' | 'card', bigint][], flags: { training?: boolean; void?: boolean; id?: ReturnType<typeof eventId> } = {}) {
  const ex = due - (due + 2n) / 5n;
  const id = flags.id ?? nextId();
  return sell(h.db, aSale({
    ...RQ, eventId: id, transId: asTransId(String(id)), transAmntInMinor: m(due), transAmntExMinor: m(ex),
    trainingId: flags.training ?? false, voidTransaction: flags.void ?? false,
    lines: [{ nr: '1', lineId: `L-${due}`, lineType: 'article', description: 'Kaffe', lineAmntInMinor: m(due),
      lineAmntExMinor: m(ex), qnt: '1.000000', artId: 'COFFEE', taxRule: aSale().lines[0]!.taxRule }],
    payments: toFinalisePayments(await legs(parts), '1002'),
  }));
}
/** A sale through the real checkout service (`h.op` is ended by drawer sign-ins, so sign 1002 in afresh). */
async function sellInService(names: string[], method: 'cash' | 'card-manual'): Promise<string> {
  const s = bindOperator(h.raw(), await signed(STAFF));
  for (const name of names) await s.addLine(h.line(name));
  const out = await s.finalise(method === 'cash' ? { method } : { method, confirmation: 'approved' });
  if (out.status !== 'finalised' || out.order.sale === null) throw new Error('not finalised');
  const id = out.order.sale.transactionId;
  await s.next();
  return id;
}
const cashRefund = (amt: bigint) => [{ nr: '1', paymentType: asPaymentType('CASH'), amountMinor: m(amt), empId: '1002', label: 'Kontant retur' }];
const original = (id: string) => ({ transactionId: id }) as never;
const refused = async (p: Promise<unknown>): Promise<DrawerError> => {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(DrawerError);
  return e as DrawerError;
};
/** Count 0 to learn the figure, count it, confirm: closes whatever is open with variance 0. */
async function closeClean(emp: string = STAFF): Promise<void> {
  const probe = await count(emp, 0n);
  await count(emp, probe.expectedMinor);
  await close(emp);
}
const leg = (sale: string, amt = 5000n): { legEventId: string; saleEventId: string; paymentType: string; amountMinor: bigint } =>
  ({ legEventId: randomUUID(), saleEventId: sale, paymentType: 'CASH', amountMinor: amt });
const asRef = (l: (typeof legsNow)[number]): CashLegRef => ({ legEventId: l.legEventId, saleEventId: l.saleEventId, amountMinor: l.amountMinor.toString() });

beforeAll(async () => {
  h = await harness();
  svc = drawer();
  await h.db.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, created_at) VALUES ($1, $2, $3, 'Test', 'Anmoder', 'staff', '2026-05-01T08:00:00Z')`,
    [RQ.employeeId, ID.company, RQ.empId]);
  await ensureCredential(h.db, ID.company, RQ.employeeId, 'staff');
  await h.kit.addEmployee({ companyId: ID.company, employeeId: MGR, empId: MGR_EMP, role: 'manager' });
}, 240_000);

afterEach(async () => {
  legsNow = [];
  if (!wedged && await isOpen()) await closeClean();
});

describe('the fixture day end to end (AC-Z.24…28)', () => {
  it('count 104500 -> variance -2000; recount 106500 -> 0; a manager confirms what a staff operator counted; one strict drawer.closed', async () => {
    await open(STAFF, 100000n);
    const sale1 = await sellInService(['Chokoladekage'], 'cash');                        // 4500
    await direct(3249n, [['cash', 3249n]]);                                              // 3200 CASH + 49 CASH_ROUNDING
    const cardSale = await sellInService(['Hindbærsnitte', 'Danskvand'], 'card-manual'); // card only
    await correct(h.db, aPartialRefund(original(sale1), nextId(), [{ lineId: await lineOf(sale1), inMinor: 1200n, exMinor: 960n }], { payments: cashRefund(1200n), ...RQ }));
    await direct(2000n, [['cash', 2000n]], { training: true });
    await direct(1500n, [['cash', 1500n]], { void: true });
    expect(cardSale).toBeTruthy();

    // AC-Z.24: nothing readable before a count carries an expected figure
    const view = await svc.state(await signed(STAFF));
    expect(JSON.stringify(view, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))).not.toMatch(/expected|106500/);
    const before = await journalCount();
    const first = await count(STAFF, 104500n);
    expect(first).toEqual({ expectedMinor: 106500n, varianceMinor: -2000n, attempt: 1 });
    expect(await journalCount()).toBe(before);                                          // a count writes nothing
    const second = await count(MGR, 106500n);
    expect(second).toEqual({ expectedMinor: 106500n, varianceMinor: 0n, attempt: 2 });
    expect(await journalCount()).toBe(before);
    expect(await closedRows()).toEqual([]);

    const res = await close(MGR);                                                       // closer differs from counter 1 and from the opener
    expect(await journalCount()).toBe(before + 1);
    const rows = await closedRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event_id: res.eventId, employee_id: MGR, event_type: 'drawer.closed' });
    const p = rows[0]!.payload;
    expect(isDrawerClosedV1(p)).toBe(true);
    expect(res.payload).toEqual(p);
    expect(p).toMatchObject({ schemaVersion: 1, cashRegisterId: ID.register, floatMinor: '100000', countedMinor: '106500', expectedMinor: '106500',
      varianceMinor: '0', reasonCode: null, denominations: null, heldCashLegs: [], xReportsInSession: [], closedThroughNr: await maxNr() });
    expect(p.countAttempts.map((a) => [a.countedMinor, a.expectedMinor, a.varianceMinor, a.submittedBy])).toEqual([
      ['104500', '106500', '-2000', STAFF], ['106500', '106500', '0', MGR]]);          // the throwaway attempt stays, both operators named
    expect(Object.keys(p).sort()).toEqual(['cashRegisterId', 'closedThroughNr', 'countAttempts', 'countedMinor', 'denominations', 'expectedMinor',
      'floatMinor', 'heldCashLegs', 'reasonCode', 'schemaVersion', 'sessionId', 'varianceMinor', 'xReportsInSession']);
    expect(await isOpen()).toBe(false);                                                // AC-Z.22 after the close
    await refused(count(STAFF, 0n));                                                    // no open session: both calls refuse (AC-Z.29)
  });

  it('a reopen is sessionSeq 2, opened after the register\'s highest nr', async () => {
    const res = await open(STAFF, 50000n);
    expect(res.payload.sessionSeq).toBe(2);
    expect(res.payload.openedAfterNr).toBe(await maxNr());
  });

  it('the confirmed variance: a wrong count needs a reason; a staff-role operator may close with a difference (GA); nothing is written on a refusal', async () => {
    await open(STAFF, 20000n);
    await direct(700n, [['cash', 700n]]);                                               // expected 20000 + 700 = 20700 (rounded down to 700)
    expect((await count(STAFF, 20000n)).varianceMinor).toBe(-700n);
    const before = await journalCount();
    expect((await refused(close(STAFF))).code).toBe('reason-required');
    expect((await refused(close(STAFF, { reasonCode: 'NO_SUCH' as never }))).code).toBe('invalid-input');
    expect((await refused(svc.confirmClose(await signed(STAFF), { reasonCode: 'OTHER', grant: {} } as never))).code).toBe('invalid-input'); // no grant key: 7-B unanswered
    expect(await journalCount()).toBe(before);
    expect(await isOpen()).toBe(true);
    const res = await close(STAFF, { reasonCode: 'CHANGE_GIVEN' });
    expect(res.payload).toMatchObject({ countedMinor: '20000', expectedMinor: '20700', varianceMinor: '-700', reasonCode: 'CHANGE_GIVEN' });
    expect(isDrawerClosedV1((await closedRows()).at(-1)!.payload)).toBe(true);
    expect((await closedRows()).at(-1)!.employee_id).toBe(STAFF);
  });

  it('a zero variance with a reason is refused reason-not-applicable; a close without a count is count-required', async () => {
    await open(STAFF, 10000n);
    expect((await refused(close(STAFF))).code).toBe('count-required');
    await count(STAFF, 10000n);
    const before = await journalCount();
    expect((await refused(close(STAFF, { reasonCode: 'OTHER' }))).code).toBe('reason-not-applicable');
    expect(await journalCount()).toBe(before);
  });

  it('count input is validated: 50-øre multiples, denominations that sum, strict keys; wrong or absent session', async () => {
    expect((await refused(open(STAFF, 1000n).then(() => count(STAFF, 12345n)))).code).toBe('not-a-cash-amount');
    expect((await refused(svc.submitCount(await signed(STAFF), { countedMinor: 1000n, denominations: [{ denominationMinor: 500, count: 1 }] }))).code).toBe('denomination-sum-mismatch');
    expect((await refused(svc.submitCount(await signed(STAFF), { countedMinor: 1000n, employeeId: 'x' } as never))).code).toBe('invalid-input');
    const ok = await svc.submitCount(await signed(STAFF), { countedMinor: 1000n, denominations: [{ denominationMinor: 500, count: 2 }] });
    expect(ok.attempt).toBe(1);
    const res = await close(STAFF);
    expect(res.payload.denominations).toEqual([{ denominationMinor: 500, count: 2 }]);
    expect(res.payload.countAttempts[0]?.denominations).toEqual([{ denominationMinor: 500, count: 2 }]);
    expect((await refused(count(STAFF, 0n))).code).toBe('drawer-not-open');
    expect((await refused(close(STAFF))).code).toBe('drawer-not-open');
  });
});

describe('the register is the service\'s own (D-749) and the service holds the attempts (D-750, P-11)', () => {
  it('an operator context minted for another register, and an ended one, are refused by every call', async () => {
    await open(STAFF, 10000n);
    const other = createDrawerService({ ...REG, cashRegisterId: randomUUID(), db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => T0, standardFloatMinor: null });
    const op = await signed(STAFF);
    for (const call of [() => other.submitCount(op, { countedMinor: 0n }), () => other.confirmClose(op, {}), () => other.openDrawer(op, { floatMinor: 0n })]) {
      await expect(call()).rejects.toMatchObject({ code: 'context-mismatch' });
    }
    await signed(MGR);                                                                  // ends op
    await expect(svc.submitCount(op, { countedMinor: 0n })).rejects.toMatchObject({ code: 'session-ended' });
    await expect(svc.confirmClose(op, {})).rejects.toMatchObject({ code: 'session-ended' });
  });

  it('attempts are lost with the service instance: a fresh instance over the same journal asks for a new count (stated residual)', async () => {
    await open(STAFF, 10000n);
    await count(STAFF, 10000n);
    const fresh = drawer();
    expect((await refused(fresh.confirmClose(await signed(STAFF), {}))).code).toBe('count-required');
    await close(STAFF);                                                                 // the original instance still closes
  });

  it('open orders do not block the CLOSE (AC-Z.46-V1 refuses the Z, P-6): the order stays, nothing about it is journalled, heldCashLegs is []', async () => {
    await open(STAFF, 10000n);
    const s = bindOperator(h.raw(), await signed(STAFF));
    await s.addLine(h.line('Chokoladekage'));
    expect((await listOpenOrders(h.db, REG)).count).toBe(1);
    await count(STAFF, 10000n);
    const res = await close(STAFF);
    expect(res.payload.heldCashLegs).toEqual([]);
    expect((await listOpenOrders(h.db, REG)).count).toBe(1);
    await bindOperator(h.raw(), await signed(STAFF)).clear();
  });

  it('xReportsInSession lists this session\'s Xs by xNumber (10 after 2), not other sessions\' and not this register\'s unattached Xs', async () => {
    const opened = await open(STAFF, 10000n);
    const sid = opened.payload.sessionId;
    const ins = async (xNumber: number, drawerSessionId: string | null): Promise<string> => {
      const id = randomUUID();
      await h.db.query(
        `INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
         VALUES ($1, $2, $3, $4, $5, 'report.x_generated', $6, $7::jsonb, 1, 'report.x_generated')`,
        [id, ID.company, ID.location, ID.register, STAFF, T0, JSON.stringify({ xNumber, drawerSessionId })]);
      return id;
    };
    const x10 = await ins(10, sid); const x2 = await ins(2, sid);
    await ins(1, null); await ins(3, randomUUID());
    await count(STAFF, 10000n);
    const res = await close(STAFF);
    expect(res.payload.xReportsInSession).toEqual([x2, x10]);
  });
});

describe('D-748 stale count and P-1 attempts', () => {
  it('a cash sale after the count makes the confirm count-stale; a recount shows the new figure and closes', async () => {
    await open(STAFF, 30000n);
    await count(STAFF, 30000n);
    await direct(1000n, [['cash', 1000n]]);
    const before = await journalCount();
    expect((await refused(close(STAFF))).code).toBe('count-stale');
    expect(await journalCount()).toBe(before);
    expect(await isOpen()).toBe(true);
    expect(await count(STAFF, 31000n)).toEqual({ expectedMinor: 31000n, varianceMinor: 0n, attempt: 2 });
    expect((await close(STAFF)).payload.countAttempts).toHaveLength(2);
  });

  it('a cash REFUND also makes it stale; a card sale, a training sale and a void sale do not', async () => {
    const earlier = await direct(500n, [['cash', 500n]]);                               // before the session: outside the window
    await open(STAFF, 30000n);
    await count(STAFF, 30000n);
    await direct(4000n, [['card', 4000n]]);
    await direct(900n, [['cash', 900n]], { training: true });
    await direct(900n, [['cash', 900n]], { void: true });
    const res = await close(STAFF);                                                     // not stale: closes on the first count
    expect(res.payload.countAttempts).toHaveLength(1);
    expect(res.payload.closedThroughNr).toBe(await maxNr());
    expect(res.payload.countAttempts[0]!.throughNr).not.toBe(res.payload.closedThroughNr);   // taken at the confirm, not at the count
    await open(STAFF, 30000n);
    await count(STAFF, 30000n);
    await correct(h.db, aFullCancellation(earlier, nextId(), { payments: cashRefund(500n), ...RQ }));
    expect((await refused(close(STAFF))).code).toBe('count-stale');
    await count(STAFF, 29500n);
    await close(STAFF);
  });

  it('20 attempts then a 21st with no change since: refused; the close still works on the 20th', async () => {
    await open(STAFF, 10000n);
    const op = await signed(STAFF);
    for (let k = 1; k <= 20; k += 1) expect((await svc.submitCount(op, { countedMinor: 10000n })).attempt).toBe(k);
    expect((await refused(svc.submitCount(op, { countedMinor: 10000n }))).code).toBe('count-attempts-exhausted');
    expect((await close(STAFF)).payload.countAttempts).toHaveLength(20);
  });

  it('20 attempts, a cash sale, a 21st count, a confirm: the close succeeds with 21 attempts (a stale last attempt always allows one more)', async () => {
    await open(STAFF, 10000n);
    const op = await signed(STAFF);
    for (let k = 1; k <= 20; k += 1) await svc.submitCount(op, { countedMinor: 10000n });
    await direct(1000n, [['cash', 1000n]]);
    expect((await refused(close(STAFF))).code).toBe('count-stale');
    expect((await svc.submitCount(await signed(STAFF), { countedMinor: 11000n })).attempt).toBe(21);
    const res = await close(STAFF);
    expect(res.payload.countAttempts).toHaveLength(21);
    expect(isDrawerClosedV1((await closedRows()).at(-1)!.payload)).toBe(true);
  });

  it('L-1: after the 21st count a cash REFUND makes that attempt stale, so a 22nd is accepted; with no further change a 23rd is refused', async () => {
    await open(STAFF, 10000n);
    const op = await signed(STAFF);
    for (let k = 1; k <= 20; k += 1) await svc.submitCount(op, { countedMinor: 10000n });
    const sale = await direct(1000n, [['cash', 1000n]]);
    expect((await svc.submitCount(op, { countedMinor: 11000n })).attempt).toBe(21);
    await correct(h.db, aFullCancellation(sale, nextId(), { payments: cashRefund(1000n), ...RQ }));
    // B-U-D5b R-N1: the stale exit is not proven only through the accepted 22nd count — a confirm
    // attempted right after the refund is already refused count-stale, and writes nothing. Uses the
    // existing `op`: `close(STAFF)` would re-sign in and end that session (a sign-in ends whoever was
    // signed in on the register), breaking the rest of this test.
    const beforeStale = await journalCount();
    expect((await refused(svc.confirmClose(op, {}))).code).toBe('count-stale');
    expect(await journalCount()).toBe(beforeStale);
    expect(await svc.submitCount(op, { countedMinor: 10000n })).toEqual({ expectedMinor: 10000n, varianceMinor: 0n, attempt: 22 });
    expect((await refused(svc.submitCount(op, { countedMinor: 10000n }))).code).toBe('count-attempts-exhausted');
    const res = await close(STAFF);
    expect(res.payload.countAttempts).toHaveLength(22);
    expect(isDrawerClosedV1((await closedRows()).at(-1)!.payload)).toBe(true);
  });
});

describe('F-2: a negative expected figure is carried as a signed figure (D-879)', () => {
  it('refunds above float + sales: expected -500, variance +500, the close writes and verifies', async () => {
    const earlier = await direct(500n, [['cash', 500n]]);                               // taken before the session opens
    await open(STAFF, 0n);
    await correct(h.db, aFullCancellation(earlier, nextId(), { payments: cashRefund(500n), ...RQ }));
    expect(await count(STAFF, 0n)).toEqual({ expectedMinor: -500n, varianceMinor: 500n, attempt: 1 });
    expect((await refused(close(STAFF))).code).toBe('reason-required');
    const res = await close(STAFF, { reasonCode: 'UNKNOWN' });
    expect(res.payload).toMatchObject({ expectedMinor: '-500', varianceMinor: '500', countedMinor: '0', reasonCode: 'UNKNOWN' });
    expect(res.payload.countAttempts[0]).toMatchObject({ expectedMinor: '-500', varianceMinor: '500' });
    expect(isDrawerClosedV1((await closedRows()).at(-1)!.payload)).toBe(true);
  });
});

describe('legs (D-731, D-874, D-875)', () => {
  it('a held leg is in expected cash and in heldCashLegs; the next open carries it in (control: finalised in the session -> -50,00 +80,00)', async () => {
    const saleId = String(nextId());
    const L = leg(saleId);
    await open(STAFF, 20000n);
    legsNow = [L];
    expect(await count(STAFF, 25000n)).toMatchObject({ expectedMinor: 25000n, varianceMinor: 0n });
    const res = await close(STAFF);
    expect(res.payload.heldCashLegs).toEqual([asRef(L)]);
    await open(STAFF, 20000n);                                                          // reader still returns L: carried in, and in C*
    expect((await closedRows()).length).toBeGreaterThan(0);
    await direct(8000n, [['cash', 8000n]], { id: saleId as never });                   // the order is finalised in this session
    legsNow = [];
    expect(await count(STAFF, 23000n)).toMatchObject({ expectedMinor: 23000n, varianceMinor: 0n });   // 20000 + 8000 - 5000
    await close(STAFF);
  });

  it('D-875: a banked leg whose sale is finalised as VOID (or training) in the session is neither added nor subtracted', async () => {
    for (const flag of ['void', 'training'] as const) {
      const saleId = String(nextId());
      const L = leg(saleId);
      await open(STAFF, 20000n);
      legsNow = [L];
      await count(STAFF, 25000n);
      await close(STAFF);
      await open(STAFF, 20000n);
      await direct(8000n, [['cash', 8000n]], { id: saleId as never, [flag]: true });
      legsNow = [];
      expect(await count(STAFF, 20000n), flag).toMatchObject({ expectedMinor: 20000n, varianceMinor: 0n });
      await close(STAFF);
    }
  });
});

describe('tripwires', () => {
  it('DRAWER_PAYMENT_TYPES is exactly the checkout ports\' payment types (a new tender breaks this before it reaches a till)', () => {
    expect([...DRAWER_PAYMENT_TYPES].sort()).toEqual(Object.values(PAYMENT_TYPE).map((p) => p.paymentType).sort());
  });

  it('AC-Z.24: only src/drawer/service.ts imports expected-cash (a route or report cannot reach the figure without a count)', () => {
    const ROOT = fileURLToPath(new URL('../../', import.meta.url));
    const importsExpectedCash = (source: string): boolean => /(?:from\s*|import\s*\(\s*|require\s*\(\s*|import\s+)['"][^'"]*\/expected-cash['"]/.test(source);
    expect(importsExpectedCash(`import { x } from './expected-cash';`)).toBe(true);                // the checker is shown RED on planted sources
    expect(importsExpectedCash(`export * from "../drawer/expected-cash"`)).toBe(true);
    expect(importsExpectedCash(`const m = await import('../drawer/expected-cash');`)).toBe(true);
    expect(importsExpectedCash(`import { x } from './payload-checks';`)).toBe(false);
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'dist') continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full); else if (/\.(ts|tsx|js|mjs)$/.test(name)) files.push(full);
      }
    };
    for (const top of ['src', 'apps']) walk(join(ROOT, top));
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter((f) => importsExpectedCash(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f)).sort();
    expect(offenders).toEqual(['src/drawer/service.ts']);
  });
});

// WEDGED REGISTER CASES — keep last: each leaves a session open that cannot be closed (D-851, D-874).
describe('refuse, never flag (D-851, D-874): the register cannot count or close; nothing is journalled', () => {
  const DRAWER_STATE_DA = 'Kassens tilstand kan ikke læses. Kontakt support.';

  it('an unknown payment type in the window -> drawer-state-inconsistent from the count AND the close; fixed once the type is known', async () => {
    await open(STAFF, 10000n);
    const tx = await direct(400n, [['cash', 400n]]);
    await count(STAFF, 10400n);
    await h.db.query('ALTER TABLE transaction_payment DISABLE TRIGGER ALL');
    await h.db.query(`UPDATE transaction_payment SET payment_type = 'MOBILEPAY' WHERE transaction_id = $1`, [tx.transactionId]);
    await h.db.query('ALTER TABLE transaction_payment ENABLE TRIGGER ALL');
    const before = await journalCount();
    for (const call of [() => count(STAFF, 10400n), () => close(STAFF)]) {
      const e = await refused(call());
      expect(e.code).toBe('drawer-state-inconsistent');
      expect(e.messageDa).toBe(DRAWER_STATE_DA);
      expect(e.message).toContain('MOBILEPAY');
    }
    expect(await journalCount()).toBe(before);
    expect(await isOpen()).toBe(true);                                                  // the till keeps selling (the gate reads drawer events only)
    await h.db.query('ALTER TABLE transaction_payment DISABLE TRIGGER ALL');
    await h.db.query(`UPDATE transaction_payment SET payment_type = 'CASH' WHERE transaction_id = $1`, [tx.transactionId]);
    await h.db.query('ALTER TABLE transaction_payment ENABLE TRIGGER ALL');
    await count(STAFF, 10400n);
    await close(STAFF);                                                                 // nothing was lost
    expect(await isOpen()).toBe(false);
  });

  it('D-874: a banked leg with different amounts in the open and the previous close -> refused, nothing written', async () => {
    wedged = true;
    const L = leg(String(nextId()), 5000n);
    await open(STAFF, 20000n);
    legsNow = [L];
    await count(STAFF, 25000n);
    await close(STAFF);                                                                 // held [L: 5000]
    legsNow = [{ ...L, amountMinor: 4000n }];                                           // the next open reads the SAME leg with another amount
    await open(STAFF, 20000n);
    const before = await journalCount();
    const e = await refused(count(STAFF, 24000n));                                      // no attempt can exist, so a close is count-required (D-878 order)
    expect(e.code).toBe('drawer-state-inconsistent');
    expect(e.messageDa).toBe(DRAWER_STATE_DA);
    expect((await refused(close(STAFF))).code).toBe('count-required');
    legsNow = [];
    expect((await refused(count(STAFF, 20000n))).code).toBe('drawer-state-inconsistent');   // not averaged, not flagged: it stays refused
    expect(await journalCount()).toBe(before);
    expect(await isOpen()).toBe(true);
  });
});
