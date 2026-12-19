/**
 * S-PT1 (market-critic P1 #4): can a card terminal be taken without a double charge, an unpaid sale or a lost charge?
 * TEST-ONLY spike (PLAN .planning/payment-terminal/PLAN.md). Real `finaliseSale`, a loopback provider SIMULATOR with its
 * own ledger, a prototype attempt gateway. Both legs; the CHECK is widened as OWNER (as S-T2). "Restart" = a new
 * Gateway over the same driver. Nothing here shows a real provider works.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { asPaymentType, EVENT_TYPES } from '../../src/contract/types';
import { toFinalisePayments } from '../../src/checkout/payment';
import type { FinaliseSaleInput } from '../../src/core/finalise';
import { finaliseSale } from '../../src/core/finalise';
import type { Db, DbDriver } from '../../src/db/port';
import { aSale, closeAll, deps, eventId, ID, migratedDb } from '../core/finalise-fixture';
import { ownerFor } from '../support/db-handles';
import { ATTEMPT_EVENT, attemptRef, Gateway, RESOLVED_EVENT } from './gateway-prototype';
import { ledgerViolations } from './ledger-invariant';
import { startSim, type Sim } from './provider-sim';

let db: DbDriver;
let sim: Sim;
const mine: string[] = [];
let control = false;   // a control case expects the invariant to FAIL; it asserts that itself

beforeAll(async () => {
  db = await migratedDb();
  const names = [...EVENT_TYPES, ATTEMPT_EVENT, RESOLVED_EVENT];
  await ownerFor(db).query('ALTER TABLE journal_event DROP CONSTRAINT IF EXISTS journal_event_event_type_chk');
  await ownerFor(db).query(`ALTER TABLE journal_event ADD CONSTRAINT journal_event_event_type_chk CHECK (event_type IN (${names.map((n) => `'${n}'`).join(',')}))`);
}, 120_000);
afterAll(async () => { await closeAll(); });
beforeEach(async () => { sim = await startSim(); control = false; mine.length = 0; });
afterEach(async () => {
  const bad = await violations();
  await sim.close();
  if (!control) expect(bad, 'invariant: simulator ledger vs journal').toEqual([]);
});

const AMOUNT = 12_500n;
/** A sale of this case; the gateway builds the card payment. Its id is registered, so the invariant checks it even if the provider never heard of it. */
const cardSale = (suffix: string): FinaliseSaleInput => { const s = aSale({ eventId: eventId(suffix) }); mine.push(String(s.eventId)); return s; };
const violations = (): Promise<string[]> => ledgerViolations(db, sim, mine);
/** The same order with a balanced new total, so only the attempt rules can refuse it. */
const edited = (s: FinaliseSaleInput): FinaliseSaleInput => ({
  ...s, transAmntInMinor: 13_500n, transAmntExMinor: 10_800n,
  lines: [{ ...s.lines[0]!, lineAmntInMinor: 13_500n, lineAmntExMinor: 10_800n }],
});
const gw = (o: ConstructorParameters<typeof Gateway>[2] = {}): Gateway => new Gateway(db, sim.url, o);
const counter = async (): Promise<string> =>
  (await db.query<{ v: string }>('SELECT next_value::text AS v FROM consecutive_number_counter WHERE company_id = $1', [ID.company]))[0]!.v;
const sales = async (id: string): Promise<number> =>
  Number((await db.query<{ c: string }>('SELECT count(*)::text AS c FROM journal_transaction WHERE event_id = $1', [id]))[0]!.c);
const posts = (): number => sim.requests.filter((r) => r.on === 'charge').length;

/** Journal-side faults on the real finalise: refuse the INSERT (before commit), or lose the answer after commit. */
function faultyDb(): { driver: DbDriver; st: { failInsert: boolean; loseAnswer: boolean } } {
  const st = { failInsert: false, loseAnswer: false };
  const driver = {
    query: <R>(sql: string, p?: unknown[]) => db.query<R>(sql, p),
    transaction: async <T>(fn: (tx: Db) => Promise<T>): Promise<T> => {
      let inserted = false;
      const out = await db.transaction((real) => {
        const wrap: Db = {
          query: <R>(sql: string, p?: unknown[]) => {
            if (/INSERT INTO journal_transaction/.test(sql)) {
              if (st.failInsert) throw new Error('injected: finalise fails before commit');
              inserted = true;
            }
            return real.query<R>(sql, p);
          },
          transaction: <T2>(f: (t: Db) => Promise<T2>) => f(wrap),
        };
        return fn(wrap);
      });
      if (st.loseAnswer && inserted) throw new Error('injected: answer lost after commit');
      return out;
    },
    close: () => Promise.resolve(),
  };
  return { driver: driver as unknown as DbDriver, st };
}

describe('S-PT1 · card terminal attempts against a provider simulator', () => {
  it('PT-1 approved: one charge, one sale, the provider reference stored on the payment', async () => {
    const s = cardSale('b01');
    const r = await gw().tender(s);
    expect(r).toMatchObject({ status: 'recorded', replayed: false });
    expect(sim.approved()).toHaveLength(1);
    const stored = await db.query<{ ref: string; pt: string }>(
      `SELECT p.digital_payment_ref AS ref, p.payment_type AS pt FROM transaction_payment p JOIN journal_transaction t ON t.id = p.transaction_id WHERE t.event_id = $1`, [String(s.eventId)]);
    expect(stored).toEqual([{ ref: sim.approved()[0]!.providerRef, pt: 'CARD_MANUAL' }]);
  });

  it('PT-2 charged, answer lost: lookup finds it; one charge, one sale', async () => {
    sim.inject({ on: 'charge', kind: 'drop-response' });
    const s = cardSale('b02');
    expect(await gw().tender(s)).toMatchObject({ status: 'recorded' });
    expect(sim.requests.map((x) => x.on)).toEqual(['charge', 'lookup']);
    expect(sim.approved()).toHaveLength(1);
    expect(await sales(String(s.eventId))).toBe(1);
  });

  it('PT-3 request never arrived: lookup says not found; the SAME reference is sent again; one charge', async () => {
    sim.inject({ on: 'charge', kind: 'drop-request' });
    const s = cardSale('b03');
    expect(await gw().tender(s)).toMatchObject({ status: 'recorded' });
    expect(sim.requests.map((x) => x.on)).toEqual(['charge', 'lookup', 'charge']);
    expect(new Set(sim.requests.filter((x) => x.on === 'charge').map((x) => x.ref)).size).toBe(1);
    expect(sim.approved()).toHaveLength(1);
  });

  it('PT-4 declined, then tried again: a NEW attempt number; one charge', async () => {
    sim.inject({ on: 'charge', kind: 'decline' });
    const s = cardSale('b04'); const id = String(s.eventId);
    expect(await gw().tender(s)).toEqual({ status: 'declined' });
    expect(await sales(id)).toBe(0);
    expect(await gw().tender(s)).toMatchObject({ status: 'recorded' });
    expect(sim.ledger().map((c) => [c.reference, c.status])).toEqual([[attemptRef(id, 1), 'declined'], [attemptRef(id, 2), 'approved']]);
  });

  it('PT-5 cancel while the customer\'s card is approved: the approval wins and the sale is recorded', async () => {
    sim.inject({ on: 'charge', kind: 'pending' });
    sim.inject({ on: 'cancel', kind: 'approve-first' });
    const s = cardSale('b05');
    const g = gw();
    expect(await g.tender(s)).toEqual({ status: 'pending' });
    expect(await g.cancel(s)).toMatchObject({ status: 'recorded' });
    expect(sim.approved()).toHaveLength(1);
    expect(await sales(String(s.eventId))).toBe(1);
  });

  it('PT-6 answer lost and lookup down: unknown, no sale, no new attempt, no other tender; resolves when lookup returns', async () => {
    sim.inject({ on: 'charge', kind: 'drop-response' });
    sim.inject({ on: 'lookup', kind: 'down', times: 2 });
    const s = cardSale('b06'); const id = String(s.eventId);
    const g = gw();
    expect(await g.tender(s)).toEqual({ status: 'unknown' });
    expect(await g.tender(s)).toEqual({ status: 'unknown' });          // still down: same attempt, not a new one
    expect(await sales(id)).toBe(0);
    expect((await g.attempts(id)).map((a) => a.n)).toEqual([1]);
    expect(posts()).toBe(1);
    await expect(g.assertCanTakeOtherTender(id)).rejects.toThrow(/unresolved/);
    expect(await violations()).toEqual([]);              // charged + unresolved attempt is allowed ...
    expect(await g.tender(s)).toMatchObject({ status: 'recorded' });  // ... and resolves once lookup returns
    expect(sim.approved()).toHaveLength(1);
  });

  it('PT-7 approved, finaliseSale fails before commit: retry records the sale, no second charge, no nr gap', async () => {
    const { driver, st } = faultyDb();
    const s = cardSale('b07'); const id = String(s.eventId);
    const before = await counter();
    st.failInsert = true;
    await expect(new Gateway(driver, sim.url).tender(s)).rejects.toThrow(/before commit/);
    expect(await sales(id)).toBe(0);
    expect(await counter()).toBe(before);                              // the allocation rolled back with the sale
    expect(await violations()).toEqual([]);              // charge exists, attempt unresolved
    st.failInsert = false;
    const r = await new Gateway(driver, sim.url).tender(s);
    expect(r).toMatchObject({ status: 'recorded', nr: before });
    expect(sim.approved()).toHaveLength(1);
    expect(posts()).toBe(1);
  });

  it('PT-8 finaliseSale commits, answer lost (D-434 C): retry reports the sale and the terminal is not called', async () => {
    const { driver, st } = faultyDb();
    const s = cardSale('b08'); const id = String(s.eventId);
    st.loseAnswer = true;
    await expect(new Gateway(driver, sim.url).tender(s)).rejects.toThrow(/answer lost/);
    const seen = sim.requests.length;
    const nrBefore = await counter();
    const r = await new Gateway(driver, sim.url).tender(s);
    expect(r).toMatchObject({ status: 'recorded', replayed: true });
    expect(sim.requests.length).toBe(seen);                            // not even a lookup
    expect(await counter()).toBe(nrBefore);
    // and the real core agrees: calling finaliseSale again replays, burning no number
    const again = await finaliseSale(db, deps(), { ...s, payments: s.payments });
    expect(again.replayed).toBe(true);
    expect(await sales(id)).toBe(1);
  });

  it('PT-9 restart between charge and sale: found from the journal alone and resolved; without the attempt record the charge is invisible', async () => {
    const s = cardSale('b09'); const id = String(s.eventId);
    await expect(gw({ crashAfterSend: true }).tender(s)).rejects.toThrow(/crash/);
    expect(await sales(id)).toBe(0);
    expect(sim.approved()).toHaveLength(1);
    const restarted = gw();                                           // no memory of the crashed instance
    expect(await restarted.recoverAll((sid) => sid === id ? s : undefined)).toEqual([expect.objectContaining({ status: 'recorded' })]);
    expect(sim.approved()).toHaveLength(1);
    expect(await sales(id)).toBe(1);
  });

  it('PT-9 control: with no attempt record the same crash leaves a charge nothing can find', async () => {
    control = true;
    const s = cardSale('c09');
    await expect(gw({ crashAfterSend: true, writeAttempt: false }).tender(s)).rejects.toThrow(/crash/);
    expect(await gw().recoverAll(() => s)).toEqual([]);              // nothing to recover from
    expect(sim.approved()).toHaveLength(1);
    expect(await violations()).toEqual([expect.stringMatching(/provider charged .* no attempt is unresolved/)]);
  });

  it('PT-10 approved amount differs from the requested amount: no sale, refused, left unresolved', async () => {
    sim.inject({ on: 'charge', kind: 'amount', amount: 12_000 });
    const s = cardSale('b10'); const id = String(s.eventId);
    const g = gw();
    expect(await g.tender(s)).toEqual({ status: 'refused-mismatch' });
    expect(await sales(id)).toBe(0);
    expect((await g.attempts(id))[0]!.resolved).toBe(false);
    await expect(g.assertCanTakeOtherTender(id)).rejects.toThrow(/unresolved/);
  });

  it('PT-11 lookup says not found, then the delayed first request arrives: no second charge', async () => {
    sim.inject({ on: 'charge', kind: 'hold' });
    const s = cardSale('b11'); const id = String(s.eventId);
    expect(await gw({ timeoutMs: 150 }).tender(s)).toMatchObject({ status: 'recorded' });   // timeout -> lookup 404 -> same reference -> approved
    sim.release();                                                         // the delayed first request lands now
    await new Promise((ok) => setTimeout(ok, 50));
    expect(sim.requests.filter((r) => r.on === 'charge').map((r) => r.ref)).toEqual([attemptRef(id, 1), attemptRef(id, 1)]);
    expect(sim.approved()).toHaveLength(1);
  });

  it('PT-11 control: a till that goes to cash without cancelling leaves a stray charge, and the invariant sees it', async () => {
    control = true;
    sim.inject({ on: 'charge', kind: 'hold' });
    const s = cardSale('c11'); const id = String(s.eventId);
    const g = gw({ resendOnNotFound: false, timeoutMs: 150 });
    expect(await g.tender(s)).toEqual({ status: 'unknown' });              // timeout, then lookup says not found
    await g.naiveAbandon(id);                                              // naive: "not found" = dead, so take cash
    await finaliseSale(db, deps(), s);                                     // the default aSale is a cash sale
    sim.release();                                                         // ... then the delayed request charges the card
    await new Promise((ok) => setTimeout(ok, 50));
    expect(sim.approved()).toHaveLength(1);
    expect(await violations()).toEqual([expect.stringMatching(/provider charged .* no attempt is unresolved/)]);
  });

  it('invariant control: a card payment recorded for another amount than was charged is flagged', async () => {
    control = true;
    const s = cardSale('c10');
    expect(await gw().tender(s)).toMatchObject({ status: 'recorded' });
    sim.approved()[0]!.amountMinor = 99_900;                            // the provider's ledger says otherwise
    expect(await violations()).toContainEqual(expect.stringMatching(/provider charged .*99900/));
  });

  it('PT-12 same reference, different amount: the provider refuses; nothing more is charged', async () => {
    control = true;   // provider-level case: no till involved, so the journal rightly knows nothing of this charge
    const ref = attemptRef(String(eventId('b12')), 1);
    const post = (amountMinor: number) => fetch(`${sim.url}/charges`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reference: ref, amountMinor }) });
    expect((await post(12_500)).status).toBe(200);
    expect((await post(12_501)).status).toBe(409);
    expect((await post(12_500)).status).toBe(200);                      // the same request again is the same charge
    expect(sim.approved().map((c) => c.amountMinor)).toEqual([12_500]);
  });

  it('PT-13 the order changes while an attempt is unresolved: the old charge is never recorded against the new amount', async () => {
    sim.inject({ on: 'charge', kind: 'drop-response' });
    sim.inject({ on: 'lookup', kind: 'down' });
    const s = cardSale('b13'); const id = String(s.eventId);
    const g = gw();
    expect(await g.tender(s)).toEqual({ status: 'unknown' });
    expect(await g.tender(edited(s))).toEqual({ status: 'refused-mismatch' });
    expect(await sales(id)).toBe(0);
    expect(await g.tender(s)).toMatchObject({ status: 'recorded' });     // the order as it was charged still resolves
    expect(sim.approved()).toHaveLength(1);
  });

  it('PT-14 two pay requests at once for one sale: one attempt, one charge, one sale', async () => {
    const s = cardSale('b14'); const id = String(s.eventId);
    const both = await Promise.all([gw().tender(s), gw().tender(s)]);
    expect(both.map((r) => r.status)).toEqual(['recorded', 'recorded']);
    expect((await gw().attempts(id)).map((a) => a.n)).toEqual([1]);
    expect(sim.approved()).toHaveLength(1);
    expect(await sales(id)).toBe(1);
  });

  it('PT-15 restart when the request never arrived: recovery cancels it and never starts a charge with no customer there', async () => {
    sim.inject({ on: 'charge', kind: 'drop-request' });
    const s = cardSale('b15'); const id = String(s.eventId);
    await expect(gw({ crashAfterSend: true }).tender(s)).rejects.toThrow(/crash/);
    await gw().recoverAll((sid) => sid === id ? s : undefined);
    expect(sim.approved()).toEqual([]);
    expect(posts()).toBe(1);                                             // the crashed one only
    expect((await gw().attempts(id)).map((a) => a.resolved)).toEqual([true]);
    expect(await gw().tender(s)).toMatchObject({ status: 'recorded' });  // the customer is back: a new attempt
    expect(sim.approved().map((c) => c.reference)).toEqual([attemptRef(id, 2)]);
  });

  it('PT-16 the request never arrived and the order changed: the old amount is cancelled, not charged', async () => {
    sim.inject({ on: 'charge', kind: 'drop-request' });
    sim.inject({ on: 'lookup', kind: 'down' });
    const s = cardSale('b16'); const id = String(s.eventId);
    expect(await gw().tender(s)).toEqual({ status: 'unknown' });
    expect(await gw().tender(edited(s))).toEqual({ status: 'cancelled' });
    expect(sim.approved()).toEqual([]);
    expect(await gw().tender(edited(s))).toMatchObject({ status: 'recorded' });
    expect(sim.approved().map((c) => [c.reference, c.amountMinor])).toEqual([[attemptRef(id, 2), 13_500]]);
  });

  it.each([['cancel', 'b17'], ['restart recovery', 'b18']])(
    'PT-17 the sale was recorded as cash and the card is approved as well: %s reports it and leaves it unresolved', async (how, suffix) => {
      sim.inject({ on: 'charge', kind: 'pending' });
      const s = cardSale(suffix); const id = String(s.eventId);
      const g = gw();
      expect(await g.tender(s)).toEqual({ status: 'pending' });
      await finaliseSale(db, deps(), s);                                 // something got past the guard: a cash sale
      sim.ledger()[0]!.status = 'approved';                              // and the customer's card goes through
      const out = how === 'cancel' ? [await g.cancel(s)]
        : await gw().recoverAll((sid) => sid === id ? s : undefined);
      expect(out).toEqual([{ status: 'paid-twice' }]);
      expect((await g.attempts(id))[0]!.resolved).toBe(false);           // visible until someone refunds it
      // the attempt stays open on purpose; close it so later cases' restart recovery starts clean
      control = true;
      expect(await violations()).toEqual([]);
      await g.naiveAbandon(id);
    });

  it('PT-17 the sale was recorded as cash and the card request never arrived: paying again cancels it and charges nothing', async () => {
    sim.inject({ on: 'charge', kind: 'drop-request' });
    sim.inject({ on: 'lookup', kind: 'down' });
    const s = cardSale('b19');
    expect(await gw().tender(s)).toEqual({ status: 'unknown' });
    await finaliseSale(db, deps(), s);
    expect(await gw().tender(s)).toEqual({ status: 'cancelled' });
    expect(await gw().tender(s)).toMatchObject({ status: 'recorded', replayed: true });
    expect(sim.approved()).toEqual([]);
  });

  it.each([[1, 'b21'], [2, 'b22']])(
    'PT-18 a second pay request overtaken by the first after its read no. %i: one attempt, one charge', async (reads, suffix) => {
      const s = cardSale(suffix); const id = String(s.eventId);
      let n = 0;
      const slow = {
        query: async <R>(sql: string, p?: unknown[]) => {
          const out = await db.query<R>(sql, p);
          if (++n === reads) expect(await gw().tender(s)).toMatchObject({ status: 'recorded', replayed: false });   // the first request, start to end
          return out;
        },
        transaction: <T>(fn: (tx: Db) => Promise<T>) => db.transaction(fn),
      } as unknown as DbDriver;
      expect(await new Gateway(slow, sim.url).tender(s)).toMatchObject({ status: 'recorded', replayed: true });
      expect(n).toBeGreaterThanOrEqual(reads);
      expect(sim.approved().map((c) => c.reference)).toEqual([attemptRef(id, 1)]);
      expect((await gw().attempts(id)).map((a) => a.n)).toEqual([1]);
    });

  it('PT-19 the cashier cancels while restart recovery is about to run: recovery never starts a new attempt', async () => {
    sim.inject({ on: 'charge', kind: 'pending' });
    const s = cardSale('b23'); const id = String(s.eventId);
    expect(await gw().tender(s)).toEqual({ status: 'pending' });
    const out = await gw().recoverAll(async (sid) => {                   // recovery has listed the attempt; now the cancel lands
      if (sid !== id) return undefined;
      expect(await gw().cancel(s)).toEqual({ status: 'cancelled' });
      return s;
    });
    expect(out).toEqual([{ status: 'cancelled' }]);
    expect(posts()).toBe(1);
    expect(sim.approved()).toEqual([]);
  });

  it.each([['a reference the provider never issued', 'ch-999', 'c21'], ['no reference at all', null, 'c22']])(
    'invariant control: a recorded card payment with %s is flagged, though the provider was never called', async (_what, ref, suffix) => {
      control = true;
      const s = cardSale(suffix);
      await finaliseSale(db, deps(), { ...s, payments: toFinalisePayments([{
        paymentType: asPaymentType('CARD_MANUAL'), label: 'Kort', amountMinor: s.transAmntInMinor, digitalPaymentRef: ref }], s.empId) });
      expect(await violations()).toContainEqual(expect.stringMatching(/the provider never charged/));
    });
});
