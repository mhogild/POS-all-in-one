/**
 * S-PT1 · THE invariant. Compares the SIMULATOR's ledger (ground truth) to the JOURNAL. Reads nothing from the
 * prototype: no counters, no gateway state. Per sale: what the provider says was charged equals the card payments
 * the journal holds (by provider reference AND amount), OR the journal shows an unresolved attempt for the sale. Never two
 * charges for one sale; never a recorded card payment the provider did not charge.
 */
import type { Db } from '../../src/db/port';
import type { Sim } from './provider-sim';
import { ATTEMPT_EVENT, RESOLVED_EVENT, saleOfRef } from './gateway-prototype';

export async function ledgerViolations(db: Db, sim: Sim): Promise<string[]> {
  const bad: string[] = [];
  const charged = new Map<string, string[]>();
  for (const c of sim.approved()) charged.set(saleOfRef(c.reference), [...(charged.get(saleOfRef(c.reference)) ?? []), `${c.providerRef}:${c.amountMinor}`]);
  const attempted = await db.query<{ sid: string }>(`SELECT DISTINCT payload->>'saleEventId' AS sid FROM journal_event WHERE event_type = $1`, [ATTEMPT_EVENT]);
  // scope: sales this simulator saw (the journal is shared across cases, each case has its own simulator)
  const seen = new Set([...sim.requests.map((r) => saleOfRef(r.ref)), ...charged.keys()]);
  const sales = new Set(attempted.map((r) => r.sid).filter((s) => seen.has(s)).concat([...seen]));
  for (const sale of sales) {
    const ch = charged.get(sale) ?? [];
    const paid = (await db.query<{ ref: string }>(
      `SELECT p.digital_payment_ref || ':' || p.amount_minor::text AS ref FROM transaction_payment p JOIN journal_transaction t ON t.id = p.transaction_id
        WHERE t.event_id = $1 AND p.digital_payment_ref IS NOT NULL`, [sale])).map((r) => r.ref);
    const open = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM journal_event a WHERE a.event_type = $1 AND a.payload->>'saleEventId' = $2 AND NOT EXISTS
         (SELECT 1 FROM journal_event r WHERE r.event_type = $3 AND r.payload->>'attemptRef' = a.payload->>'attemptRef')`,
      [ATTEMPT_EVENT, sale, RESOLVED_EVENT]);
    const unresolved = Number(open[0]!.n) > 0;
    if (ch.length > 1) bad.push(`${sale}: ${ch.length} charges for one sale`);
    for (const p of paid) if (!ch.includes(p)) bad.push(`${sale}: journal holds card payment ${p} the provider never charged`);
    const same = ch.length === paid.length && ch.every((c) => paid.includes(c));
    if (!same && !unresolved) bad.push(`${sale}: provider charged [${ch}] but journal holds [${paid}] and no attempt is unresolved`);
  }
  return bad;
}
