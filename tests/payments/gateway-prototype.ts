/**
 * S-PT1 · PROTOTYPE of item 10's attempt logic. TEST-ONLY; not the product design, only the rules under test:
 *  - attemptRef = f(saleEventId, n); the same attempt always sends the same reference; n+1 only after n is KNOWN
 *    declined/cancelled; `unknown` is never a decline;
 *  - the attempt is journalled in its OWN transaction BEFORE the terminal is called (candidate event names below,
 *    the test DB's CHECK is widened, as S-T2 does);
 *  - recovery = lookup; approved -> record; pending -> wait/cancel; not found -> send the SAME reference while
 *    the customer is there and the order is unchanged, otherwise cancel it; never move on;
 *  - the sale goes through the real `finaliseSale`, the provider's reference in `digitalPaymentRef`.
 */
import { createHash } from 'node:crypto';

import { asEventId, asPaymentType, type EventId, type EventType } from '../../src/contract/types';
import { toFinalisePayments } from '../../src/checkout/payment';
import { finaliseSale, type FinaliseSaleInput } from '../../src/core/finalise';
import type { Db, DbDriver } from '../../src/db/port';
import { append } from '../../src/journal/repository';
import { deps, FIXED_NOW, ID } from '../core/finalise-fixture';

export const ATTEMPT_EVENT = 'payment.attempt_started';   // candidate names; not in EVENT_TYPES
export const RESOLVED_EVENT = 'payment.attempt_resolved';

export const attemptRef = (saleEventId: string, n: number): string => `${saleEventId}-a${n}`;   // 36 + 2 + digits <= 64
export const saleOfRef = (ref: string): string => ref.replace(/-a\d+$/, '');

/** A deterministic event id per (kind, ref): re-writing the same fact is a no-op (ON CONFLICT DO NOTHING). */
const evId = (kind: string, ref: string): EventId => {
  const h = createHash('sha256').update(`${kind}|${ref}`).digest('hex');
  return asEventId(`${h.slice(0, 8)}-${h.slice(8, 12)}-7${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`);
};

type Outcome =
  | { kind: 'approved'; providerRef: string; chargedMinor: number }
  | { kind: 'declined' | 'cancelled' | 'unknown' | 'pending' };
export type TenderResult =
  | { status: 'recorded'; nr: string; replayed: boolean }
  | { status: 'declined' | 'cancelled' | 'unknown' | 'pending' | 'refused-mismatch' | 'paid-twice' };
interface Attempt { ref: string; n: number; amountMinor: number; resolved: boolean; outcome: string | null }

export class Gateway {
  constructor(private readonly db: DbDriver, private readonly url: string,
    private readonly o: { timeoutMs?: number; writeAttempt?: boolean; crashAfterSend?: boolean; resendOnNotFound?: boolean } = {}) {}

  private async call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ code: number; json: any } | 'net-error'> {
    try {
      const r = await fetch(this.url + path, {
        method, signal: AbortSignal.timeout(this.o.timeoutMs ?? 2000),
        ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      });
      return { code: r.status, json: await r.json() };
    } catch { return 'net-error'; }
  }

  private async put(tx: Db, type: string, ref: string, payload: Record<string, unknown>): Promise<void> {
    await append(tx, {
      eventId: evId(type, ref), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register,
      employeeId: ID.employee, eventType: type as EventType, occurredAt: FIXED_NOW, payload, schemaVersion: 1,
      saftEventType: type, saftPredefinedBasicId: null,
    });
  }

  async attempts(saleEventId: string): Promise<Attempt[]> {
    const rows = await this.db.query<{ ref: string; n: string; amt: string; outcome: string | null }>(
      `SELECT a.payload->>'attemptRef' AS ref, a.payload->>'n' AS n, a.payload->>'amountMinor' AS amt,
              (SELECT r.payload->>'outcome' FROM journal_event r WHERE r.event_type = $1 AND r.payload->>'attemptRef' = a.payload->>'attemptRef') AS outcome
         FROM journal_event a WHERE a.event_type = $2 AND a.payload->>'saleEventId' = $3 ORDER BY (a.payload->>'n')::int`,
      [RESOLVED_EVENT, ATTEMPT_EVENT, saleEventId]);
    return rows.map((r) => ({ ref: r.ref, n: Number(r.n), amountMinor: Number(r.amt), resolved: r.outcome !== null, outcome: r.outcome }));
  }

  /** Refuses any other tender while an attempt is unresolved (PT-6). */
  async assertCanTakeOtherTender(saleEventId: string): Promise<void> {
    const open = (await this.attempts(saleEventId)).find((a) => !a.resolved);
    if (open !== undefined) throw new Error(`unresolved card attempt ${open.ref}: cancel or resolve it first`);
  }

  private interpret(r: { code: number; json: any } | 'net-error'): Outcome {
    if (r === 'net-error' || r.code >= 500 || r.code === 409 && r.json.status === undefined) return { kind: 'unknown' };
    const s = r.json.status as string;
    if (s === 'approved') return { kind: 'approved', providerRef: r.json.providerRef, chargedMinor: r.json.amountMinor };
    return s === 'declined' || s === 'cancelled' || s === 'pending' ? { kind: s } : { kind: 'unknown' };
  }

  /**
   * Lookup. Not found -> the SAME reference again, but only when `resend` (customer present, order unchanged: PT-3,
   * PT-11); otherwise cancel it, so a late request cannot charge either (PT-15, PT-16). Never a new reference.
   */
  private async recover(a: Attempt, resend: boolean): Promise<Outcome> {
    const found = await this.call('GET', `/charges/${a.ref}`);
    if (found !== 'net-error' && found.code === 404) {
      if (this.o.resendOnNotFound === false) return { kind: 'unknown' };   // CONTROL ONLY: the naive till gives up
      if (!resend) return this.interpret(await this.call('POST', `/charges/${a.ref}/cancel`));
      return this.interpret(await this.call('POST', '/charges', { reference: a.ref, amountMinor: a.amountMinor }));
    }
    return this.interpret(found);
  }

  async tender(sale: FinaliseSaleInput, customerPresent = true): Promise<TenderResult> {
    const id = String(sale.eventId);
    // Attempts FIRST, then the sale. They commit together on approval, so an approved attempt read here means the sale
    // read below exists; the other order lets a request overtaken between the two reads start attempt n+1 (PT-18).
    const all = await this.attempts(id);
    const last = all[all.length - 1];
    const open = last !== undefined && !last.resolved;
    const done = await this.db.query<{ nr: string }>('SELECT nr FROM journal_transaction WHERE event_id = $1', [id]);
    // D-434 (C): before any terminal call. A recorded sale with an OPEN attempt is not finished (PT-17)
    if (done[0] !== undefined && !open) return { status: 'recorded', nr: done[0].nr, replayed: true };
    if (last?.outcome === 'approved') throw new Error(`attempt ${last.ref} is approved but its sale is missing`);
    if (!open && !customerPresent) return { status: last?.outcome === 'declined' ? 'declined' : 'cancelled' };   // never START one (PT-19)
    let a: Attempt;
    let outcome: Outcome;
    if (last !== undefined && open) {
      a = last;
      outcome = await this.recover(a, customerPresent && done[0] === undefined && BigInt(a.amountMinor) === sale.transAmntInMinor);
    } else {
      a = { ref: attemptRef(id, (last?.n ?? 0) + 1), n: (last?.n ?? 0) + 1, amountMinor: Number(sale.transAmntInMinor), resolved: false, outcome: null };
      if (this.o.writeAttempt !== false) {
        await this.db.transaction((tx) => this.put(tx, ATTEMPT_EVENT, a.ref, { attemptRef: a.ref, saleEventId: id, n: a.n, amountMinor: a.amountMinor, registerId: ID.register }));
      }
      const sent = await this.call('POST', '/charges', { reference: a.ref, amountMinor: a.amountMinor });
      if (this.o.crashAfterSend === true) throw new Error('crash: process died after the request was sent');
      outcome = sent === 'net-error' ? await this.recover(a, true) : this.interpret(sent);
    }
    return this.settle(sale, a, outcome);
  }

  /** The cashier presses cancel on a pending attempt. A 409 "approved" means the approval won (PT-5). */
  async cancel(sale: FinaliseSaleInput): Promise<TenderResult> {
    const a = (await this.attempts(String(sale.eventId))).find((x) => !x.resolved);
    if (a === undefined) throw new Error('no open attempt');
    return this.settle(sale, a, this.interpret(await this.call('POST', `/charges/${a.ref}/cancel`)));
  }

  private async settle(sale: FinaliseSaleInput, a: Attempt, o: Outcome): Promise<TenderResult> {
    if (o.kind === 'declined' || o.kind === 'cancelled') {
      await this.db.transaction((tx) => this.put(tx, RESOLVED_EVENT, a.ref, { attemptRef: a.ref, outcome: o.kind }));
      return { status: o.kind };
    }
    if (o.kind !== 'approved') return { status: o.kind };
    // left unresolved: the provider charged another amount (PT-10), or the order changed since the attempt (PT-13)
    if (o.chargedMinor !== a.amountMinor || BigInt(a.amountMinor) !== sale.transAmntInMinor) return { status: 'refused-mismatch' };
    const recorded = { ...sale, payments: toFinalisePayments([{
      paymentType: asPaymentType('CARD_MANUAL'), label: 'Kort', amountMinor: sale.transAmntInMinor, digitalPaymentRef: o.providerRef,
    }], sale.empId) };
    // the resolution and the sale commit together: a sale without a resolved attempt cannot exist
    const paidTwice = new Error('the sale is already recorded without this charge');
    const r = await this.db.transaction(async (tx) => {
      await this.put(tx, RESOLVED_EVENT, a.ref, { attemptRef: a.ref, outcome: 'approved', providerRef: o.providerRef });
      const done = await finaliseSale(tx, deps(), recorded);
      // a replay does not compare payments: check that the recorded sale holds THIS charge, else roll back (PT-17)
      if (done.replayed && (await tx.query(
        `SELECT 1 FROM transaction_payment p JOIN journal_transaction t ON t.id = p.transaction_id
          WHERE t.event_id = $1 AND p.digital_payment_ref = $2`, [String(sale.eventId), o.providerRef])).length === 0) throw paidTwice;
      return done;
    }).catch((e: unknown) => { if (e === paidTwice) return undefined; throw e; });
    if (r === undefined) return { status: 'paid-twice' };   // left unresolved: it needs a refund
    return { status: 'recorded', nr: String(r.nr), replayed: r.replayed };
  }

  /** CONTROL ONLY (PT-11): the naive till treats an unknown attempt as dead and moves on to another tender. */
  async naiveAbandon(saleEventId: string): Promise<void> {
    for (const a of (await this.attempts(saleEventId)).filter((x) => !x.resolved)) {
      await this.db.transaction((tx) => this.put(tx, RESOLVED_EVENT, a.ref, { attemptRef: a.ref, outcome: 'abandoned' }));
    }
  }

  /** Restart recovery from the journal alone: every unresolved attempt is looked up and resolved. */
  async recoverAll(saleFor: (saleEventId: string) => FinaliseSaleInput | undefined | Promise<FinaliseSaleInput | undefined>): Promise<TenderResult[]> {
    const rows = await this.db.query<{ sid: string }>(
      `SELECT DISTINCT a.payload->>'saleEventId' AS sid FROM journal_event a WHERE a.event_type = $1 AND NOT EXISTS
         (SELECT 1 FROM journal_event r WHERE r.event_type = $2 AND r.payload->>'attemptRef' = a.payload->>'attemptRef')`,
      [ATTEMPT_EVENT, RESOLVED_EVENT]);
    const out: TenderResult[] = [];
    for (const r of rows) {
      const sale = await saleFor(r.sid);   // an order that cannot be rebuilt stays unresolved, and so visible
      if (sale !== undefined) out.push(await this.tender(sale, false));   // nobody is at the terminal
    }
    return out;
  }
}
