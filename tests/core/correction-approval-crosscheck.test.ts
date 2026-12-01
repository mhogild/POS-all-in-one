/**
 * U-A4b — the correction-has-approval cross-check (AUTH-DESIGN §5, D-509): every recorded correction
 * (`FULL_CANCELLATION` / `PARTIAL_REFUND` row) has exactly one `authority.approved` journal event whose
 * `payload->>'forEventId'` is the correction's id, and that event's `employee_id` is the approving manager —
 * never the recording operator (D-1180's attribution reading; the operator is on the correction itself).
 *
 * On a PGlite till this is DETECTION only (O-4 qualifiers: a superuser can delete the approval event with no
 * chain detection; item 13 owns the till's answer). The positive half runs over real streams produced through
 * the public API (`sell`/`correct`, genuine grants); the negative half proves a REFUSED correction leaves no
 * approval row behind (step A-1 rolls the approval back with the correction).
 *
 * Runs alone on a quiet machine with the other `tests/core/authority-*` files (D-435, B-4). One PGlite per file.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { asPaymentType, type MinorUnits } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';

import {
  aFullCancellation,
  aPartialRefund,
  aTwoLineSale,
  closeAll,
  correct,
  eventId,
  ID,
  migratedDb,
  sell,
} from './correction-fixture';

let db: DbDriver;
beforeEach(async () => { db = await migratedDb(); });
afterAll(async () => { await closeAll(); });

/** Corrections with no matching approval — the cross-check query (detection only, O-4 qualifiers). */
const ORPHANS = `
  SELECT t.id::text AS id, t.trans_type AS trans_type
  FROM journal_transaction t
  WHERE t.trans_type IN ('FULL_CANCELLATION', 'PARTIAL_REFUND')
    AND NOT EXISTS (
      SELECT 1 FROM journal_event e
      WHERE e.event_type = 'authority.approved' AND e.payload->>'forEventId' = t.id::text
    )`;

const approvalsFor = (correctionId: string): Promise<{ employee_id: string; action: string; selfApproved: boolean }[]> =>
  db.query<{ employee_id: string; action: string; selfApproved: boolean }>(
    `SELECT employee_id, payload->>'action' AS action, (payload->>'selfApproved')::boolean AS "selfApproved"
     FROM journal_event WHERE event_type = 'authority.approved' AND payload->>'forEventId' = $1`,
    [correctionId],
  );

describe('U-A4b · correction-has-approval cross-check', () => {
  it('every recorded correction has exactly one authority.approved, by the approving manager, for its event id', async () => {
    const saleA = await sell(db, aTwoLineSale({ eventId: eventId('a1') }));
    const saleB = await sell(db, aTwoLineSale({ eventId: eventId('a2') }));

    const cancellation = await correct(db, aFullCancellation(saleA, eventId('b1')));
    const refund = await correct(db, aPartialRefund(saleB, eventId('b2'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]));

    expect(await db.query(ORPHANS)).toEqual([]);

    for (const [c, action] of [[cancellation, 'correction.full_cancellation'], [refund, 'correction.partial_refund']] as const) {
      const approvals = await approvalsFor(c.transactionId);
      expect(approvals).toHaveLength(1);
      expect(approvals[0]?.action).toBe(action);
      expect(approvals[0]?.selfApproved).toBe(false);
      // the approver is the fixture manager, not the recording employee (D-1180)
      expect(approvals[0]?.employee_id).not.toBe(ID.employee);
      const [mgr] = await db.query<{ id: string }>("SELECT id FROM employee WHERE role = 'manager' LIMIT 1");
      expect(approvals[0]?.employee_id).toBe(mgr!.id);
    }

    // a replay of the same correction adds no second approval and no second transaction row
    const replay = await correct(db, aFullCancellation(saleA, eventId('b1')));
    expect(replay.replayed).toBe(true);
    expect(await approvalsFor(cancellation.transactionId)).toHaveLength(1);
    expect(await db.query(ORPHANS)).toEqual([]);
  });

  it('a refused correction leaves NO approval row (step A-1 rolls the approval back with the correction)', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a3') }));
    const count = async (sql: string): Promise<number> => Number((await db.query<{ n: bigint }>(sql))[0]!.n);
    const approvalsBefore = await count("SELECT count(*) AS n FROM journal_event WHERE event_type = 'authority.approved'");
    const transactionsBefore = await count('SELECT count(*) AS n FROM journal_transaction');

    // Σ payments ≠ the requested lines: core refuses AFTER the grant was minted — the approval must roll back
    const refused = aPartialRefund(sale, eventId('c1'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }], {
      payments: [{ nr: '1', paymentType: asPaymentType('CASH'), amountMinor: 100n as MinorUnits, empId: '1002', label: 'x' }],
    });
    await expect(correct(db, refused)).rejects.toThrow(/payments sum/);   // §7 R-8, raised at ingress

    // the approval rolled back with the refused correction: no approval event, no correction event, no row
    expect(await count("SELECT count(*) AS n FROM journal_event WHERE event_type = 'authority.approved'")).toBe(approvalsBefore);
    expect(await count("SELECT count(*) AS n FROM journal_event WHERE event_type = 'correction.recorded'")).toBe(0);
    expect(await count('SELECT count(*) AS n FROM journal_transaction')).toBe(transactionsBefore);
    expect(await db.query(ORPHANS)).toEqual([]);
  });
});
