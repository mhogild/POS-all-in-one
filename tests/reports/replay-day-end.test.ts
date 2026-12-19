/**
 * Item 7, U-D9: S-R2 promoted — `tests/reports/replay-day-end.test.ts` (AC-Z.42; PLAN §U-D9). A REAL fixture day
 * through the checkout harness (one cash sale, drawer open/close, X, Z via the real report service), then a
 * `replayCompany` into a fresh store: verifyZSequence findings, Z numbering, drawer state and every stored row
 * are identical before and after — and each Z's figures RECOMPUTED from the replayed journal deep-equal the
 * frozen payload (the criterion D-911 moved from S-R2 to U-D9, needs U-D7a1/U-D7a2/U-D7b). PGlite only:
 * it needs two stores at once (D-1292), so replay is PG17-unproven. Detection-only qualifiers of O-4 apply.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cashPort, toFinalisePayments, type TenderLeg } from '../../src/checkout/payment';
import { asTransId, type MinorUnits } from '../../src/contract/types';
import { readReplayStream, replayCompany, replayEvents } from '../../src/core/replay';
import { createReportService } from '../../src/day-end/report-service';
import { listOpenOrders } from '../../src/drawer/open-orders-interim';
import { createDrawerService } from '../../src/drawer/service';
import { deriveDrawerState } from '../../src/drawer/state';
import type { OpenOrdersView } from '../../src/drawer/types';
import { computeGrandTotals } from '../../src/reports/grand-totals';
import { assemblePeriod } from '../../src/reports/period-assembly';
import { buildZReportV1 } from '../../src/reports/report-events';
import type { ZReportV1 } from '../../src/reports/period-types';
import { deriveDayEndEvents, loadDayEndEvents, verifyZSequence } from '../../src/reports/verify-z';
import { harness, type Harness } from '../checkout/checkout-fixture';
import { sell } from '../core/correction-fixture';
import { aSale, closeAll, eventId, ID } from '../core/finalise-fixture';
import { ensureCredential } from '../support/authority';
import { IS_POSTGRES_LEG } from '../support/db-handles';
import { storeLike } from '../sync/verify-batch-fixtures';

afterAll(closeAll);

const REG = { companyId: ID.company, cashRegisterId: ID.register } as const;
const STAFF = ID.employee;
const T0 = new Date('2026-11-01T08:00:00.000Z');
const RQ = { employeeId: '018f7b00-0004-7000-8000-0000000000ab', empId: '9002' } as const;
const noOrders: OpenOrdersView = { count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: null, orders: [] };

let h: Harness;
let n = 0xb00;
let drawer: ReturnType<typeof createDrawerService>;
let rpt: ReturnType<typeof createReportService>;
const nextId = (): ReturnType<typeof eventId> => eventId((n++).toString(16));
const m = (x: bigint): MinorUnits => x as MinorUnits;
const signed = () => h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.register, employeeId: STAFF });

async function saleOf(due: bigint) {
  const ex = due - (due + 2n) / 5n;
  const id = nextId();
  const c = { dueInclMinor: m(due), currency: 'DKK', saleEventId: id } as const;
  const r = await cashPort().tender({ method: 'cash' }, c);
  if (r.status !== 'approved') throw new Error('declined');
  const legs: TenderLeg[] = [...r.legs];
  return sell(h.db, aSale({
    ...RQ, eventId: id, transId: asTransId(String(id)), transAmntInMinor: m(due), transAmntExMinor: m(ex),
    lines: [{ nr: '1', lineId: `L-${due}`, lineType: 'article', description: 'Kaffe', lineAmntInMinor: m(due), lineAmntExMinor: m(ex), qnt: '1.000000', artId: 'COFFEE', taxRule: aSale().lines[0]!.taxRule }],
    payments: toFinalisePayments(legs, '1002'),
  }));
}
const storedZ = async (): Promise<ZReportV1> => {
  const rows = await h.db.query<{ payload: unknown }>(
    `SELECT payload FROM journal_event WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'report.z_generated' ORDER BY payload->>'zNumber'`,
    [ID.company, ID.register]);
  return rows[rows.length - 1]!.payload as ZReportV1;
};
const dump = (db: typeof h.db): Promise<unknown[]> => db.query(
  `SELECT event_id, event_type, cash_register_id, employee_id, occurred_at, saft_event_type, payload::text AS payload_text
     FROM journal_event WHERE company_id = $1 ORDER BY event_id`, [ID.company]);

beforeAll(async () => {
  if (IS_POSTGRES_LEG) return;
  h = await harness();
  drawer = createDrawerService({ ...REG, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => T0, standardFloatMinor: null, openOrders: (db, q) => listOpenOrders(db, q) });
  rpt = createReportService({ ...REG, db: h.db, sessions: h.kit.registry, locationId: ID.location, clock: () => T0, openOrders: (db, q) => listOpenOrders(db, q) });
  await h.db.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, created_at) VALUES ($1, $2, $3, 'Test', 'Anmoder', 'staff', '2026-05-01T08:00:00Z')`,
    [RQ.employeeId, ID.company, RQ.empId]);
  await ensureCredential(h.db, ID.company, RQ.employeeId, 'staff');
}, 240_000);

// Two independent stores at once; the Postgres leg has ONE shared database, and `freshTestDb` resets it. PGlite leg only.
describe.skipIf(IS_POSTGRES_LEG)('U-D9 replay-day-end (AC-Z.42, S-R2 promoted)', () => {
  it('a real sale day: findings, state, numbering and rows identical after replay; recomputed figures deep-equal the frozen Z', async () => {
    // fixture day: open, cash sale 4500, X, close, Z
    await drawer.openDrawer(await signed(), { floatMinor: 10000n });
    await saleOf(4500n);
    await rpt.generateX(await signed());
    const probe = await drawer.submitCount(await signed(), { countedMinor: 0n });
    await drawer.submitCount(await signed(), { countedMinor: probe.expectedMinor });
    await drawer.confirmClose(await signed(), {});
    const zRes = await rpt.generateZ(await signed());

    const before = {
      findings: await verifyZSequence(h.db, REG),
      model: deriveDayEndEvents(await loadDayEndEvents(h.db, REG)),
      state: await deriveDrawerState(h.db, REG),
      rows: await dump(h.db),
      z: await storedZ(),
    };
    expect(before.findings).toEqual([]);
    expect(before.model.z.map((z) => z.zNumber)).toEqual([1]);
    expect(before.state.open).toBe(false);

    // replay the FULL stream: state, numbering, findings, rows identical before and after (AC-Z.42 first bullet, C2/C3)
    const target = await storeLike(h.db);
    const res = await replayCompany(h.db, target, ID.company);
    expect(res.eventsAppended).toBeGreaterThan(0);
    expect(await deriveDrawerState(target, REG)).toEqual(before.state);
    expect(await verifyZSequence(target, REG)).toEqual(before.findings);
    expect(deriveDayEndEvents(await loadDayEndEvents(target, REG))).toEqual(before.model);
    expect(await dump(target)).toEqual(before.rows);                    // payload bytes survive replay (C3)

    // recomputed figures from the REPLAYED journal deep-equal the frozen payload (D-911's criterion, U-D9's own):
    // replay only the PREFIX of the stream up to (excluding) the Z event: with no Z on the target,
    // assemblePeriod reproduces exactly the period the Z froze (previousZ null, throughNr = the sale's nr)
    const stream = await readReplayStream(h.db, ID.company);
    const zIdx = stream.findIndex((e) => e.event_type === 'report.z_generated');
    expect(zIdx).toBeGreaterThan(-1);
    const prefix = await storeLike(h.db);
    await replayEvents(prefix, ID.company, stream.slice(0, zIdx));
    const recomputed = await prefix.transaction(async (tx) => {
      const a = await assemblePeriod(tx, { companyId: ID.company, cashRegisterId: ID.register });
      return buildZReportV1(a, await computeGrandTotals(tx, a), noOrders);
    });
    const frozen = before.z;
    for (const k of ['periodZNumber', 'fromNrExclusive', 'throughNr', 'firstNr', 'lastNr', 'transDates', 'totals', 'tenders', 'vatRates',
      'training', 'voided', 'vatReconciliation', 'sellers', 'empPayments', 'artGroups', 'openingFloatMinor', 'drawerSessions', 'openCashBoxCount',
      'grandTotals', 'grandTotalCheck', 'zeroByAbsence', 'openOrders', 'cashOutsideSessionsMinor', 'zNumber'] as const) {
      expect(recomputed[k], `figure section ${k}`).toEqual(frozen[k]);
    }
    expect(recomputed.zNumber).toBe(1);
    expect(zRes.payload.zNumber).toBe(1);
    expect(await verifyZSequence(prefix, REG)).toEqual([]);

    // idempotent: replaying the full stream again appends nothing and changes no answer (O-31)
    const res2 = await replayCompany(h.db, target, ID.company);
    expect(res2.eventsAppended).toBe(0);
    expect(await verifyZSequence(target, REG)).toEqual(before.findings);
    expect(await dump(target)).toEqual(before.rows);
  }, 240_000);

  it('a tampered journal (Z #1 of two deleted as owner) is detected identically before and after replay', async () => {
    // day 2 on the same register: open, sale, close, Z2 — then delete Z1 (AC-Z.40 falsifier)
    await drawer.openDrawer(await signed(), { floatMinor: 0n });
    await saleOf(1000n);
    const probe2 = await drawer.submitCount(await signed(), { countedMinor: 0n });
    await drawer.submitCount(await signed(), { countedMinor: probe2.expectedMinor });
    await drawer.confirmClose(await signed(), {});
    await rpt.generateZ(await signed());

    const z1 = await h.db.query<{ event_id: string }>(
      `SELECT event_id FROM journal_event WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'report.z_generated' AND payload->>'zNumber' = '1'`,
      [ID.company, ID.register]);
    expect(z1).toHaveLength(1);
    const { asOwnerWithJournalTriggersDisabled } = await import('../support/journal-tamper');
    await asOwnerWithJournalTriggersDisabled(h.db, 'journal_event', (o) => o.query('DELETE FROM journal_event WHERE event_id = $1', [z1[0]!.event_id]));
    const tampered = await verifyZSequence(h.db, REG);
    expect(tampered.map((f) => f.code)).toEqual(expect.arrayContaining(['z-number-gap', 'z-period-gap']));
    expect(tampered.find((f) => f.code === 'z-number-gap')!.detail).toBe('expected 1, found 2');

    const target = await storeLike(h.db);
    await replayCompany(h.db, target, ID.company);
    expect(await verifyZSequence(target, REG)).toEqual(tampered);           // detection survives replay (AC-Z.42)
  }, 240_000);
});
