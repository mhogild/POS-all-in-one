/**
 * Item 7, U-D8c: the drawer-state derivation answers D-827's three questions in SQL, so a duplicate `sessionSeq` buried under later
 * sessions, an older unpaired open and a malformed latest open are all still refused, with many sessions behind them (D-932: reading
 * only the top two opens would miss the first two). Also the 365-closed-sessions cost: PRINTED to stderr, never asserted (D-910).
 * Synthetic data only. One database per test.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { asEventId } from '../../src/contract/types';
import type { Db } from '../../src/db/port';
import { deriveDrawerState } from '../../src/drawer/state';
import { isDrawerSessionOpen } from '../../src/drawer/service';
import type { DrawerClosedV1, DrawerOpenedV1 } from '../../src/drawer/types';
import { appendDrawerClosed, appendDrawerOpened } from '../../src/journal/day-end-events';
import { closeTestHandles, freshTestDb, IS_POSTGRES_LEG, type TestHandles } from '../support/db-handles';

const LEG = IS_POSTGRES_LEG ? 'postgres' : 'pglite';
const ID = {
  company: '018f7c00-00d8-7000-8000-000000000001', location: '018f7c00-00d8-7000-8000-000000000003',
  register: '018f7c00-00d8-7000-8000-000000000005', anna: '018f7c00-00d8-7000-8000-000000000011',
} as const;
const T0 = new Date('2026-11-01T08:00:00.000Z');
const Q = { companyId: ID.company, cashRegisterId: ID.register };

let h: TestHandles;
let app: Db;
let evSeq = 0xc00;
const nextId = (): string => `018f7c00-00d8-7000-8000-${String(evSeq++).padStart(12, '0')}`;
const ctx = () => ({ eventId: asEventId(nextId()), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.anna, occurredAt: T0 });
const opened = (seq: number): DrawerOpenedV1 => ({
  schemaVersion: 1, sessionId: nextId(), sessionSeq: seq, periodZNumber: 1, cashRegisterId: ID.register, floatMinor: '80000', denominations: null,
  openedAfterNr: null, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null,
});
const closed = (sessionId: string): DrawerClosedV1 => ({
  schemaVersion: 1, sessionId, cashRegisterId: ID.register, floatMinor: '80000', countedMinor: '80000', denominations: null, expectedMinor: '80000',
  varianceMinor: '0', reasonCode: null, closedThroughNr: null,
  countAttempts: [{ countedMinor: '80000', denominations: null, expectedMinor: '80000', varianceMinor: '0', submittedBy: ID.anna, throughNr: null }],
  heldCashLegs: [], xReportsInSession: [],
});
/** One session: an open, and (if `close`) its close; returns the session id. */
async function put(seq: number, close: boolean): Promise<string> {
  const op = opened(seq);
  await app.transaction(async (tx) => {
    await appendDrawerOpened(tx, ctx(), op);
    if (close) await appendDrawerClosed(tx, ctx(), closed(op.sessionId));
  });
  return op.sessionId;
}
const putMany = async (from: number, to: number): Promise<void> => { for (let i = from; i <= to; i++) await put(i, true); };
const refused = (): Promise<void> => expect(isDrawerSessionOpen(app, Q)).rejects.toMatchObject({ code: 'drawer-state-inconsistent' }) as unknown as Promise<void>;

beforeEach(async () => {
  h = await freshTestDb();
  app = h.app;
  const o = h.owner;
  await o.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [ID.company, '15150044', 'TEST-ONLY U-D8c ApS']);
  await o.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [ID.location, ID.company, 'Test']);
  await o.query(`INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, 'R-1', 'SN-D8C-1')`, [ID.register, ID.company, ID.location]);
  await o.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role) VALUES ($1, $2, '4801', 'Test', 'Anna', 'staff')`, [ID.anna, ID.company]);
});
afterEach(async () => { await closeTestHandles(); });

describe(`U-D8c · D-827 refusals with a long history behind them [${LEG}]`, () => {
  it('a duplicate sessionSeq at the bottom, buried under 50 later closed sessions, is refused', async () => {
    await put(1, true); await put(1, true); await putMany(2, 51);
    await refused();
    await expect(deriveDrawerState(app, Q)).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
  }, 240_000);
  it('an older unpaired open with 50 later paired sessions is refused', async () => {
    await put(1, false); await putMany(2, 51);
    await refused();
  }, 240_000);
  it('a latest open whose payload is malformed (a v1 check failure) is refused; the older history is fine', async () => {
    await putMany(1, 50);
    await h.owner.query(`INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
                         VALUES ($1, $2, $3, $4, $5, 'drawer.opened', $6, '{"schemaVersion":1,"sessionSeq":51,"sessionId":"x"}'::jsonb, 1, 'drawer.opened')`,
      [nextId(), ID.company, ID.location, ID.register, ID.anna, T0]);
    await refused();
  }, 240_000);
  it('two unpaired opens (the older one far below) are refused; one unpaired latest open is open', async () => {
    await put(1, false); await putMany(2, 20); await put(22, false);
    await refused();
  }, 240_000);
});

describe(`U-D8c · state on 365 sessions [${LEG}] (timing printed, never asserted: D-854, D-910)`, () => {
  it('false when all 365 are closed, true when the 366th is planted open; prints the cost', async () => {
    await putMany(1, 365);
    expect(await isDrawerSessionOpen(app, Q)).toBe(false);   // warm-up, and the answer
    const runs: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = performance.now();
      await isDrawerSessionOpen(app, Q);
      runs.push(performance.now() - t);
    }
    runs.sort((a, b) => a - b);
    process.stderr.write(`U-D8c isDrawerSessionOpen on 365 closed sessions: median ${runs[10]!.toFixed(2)} ms, min ${runs[0]!.toFixed(2)} ms, max ${runs[19]!.toFixed(2)} ms (20 runs, ${LEG})\n`);
    await put(366, false);
    expect(await isDrawerSessionOpen(app, Q)).toBe(true);
    const state = await deriveDrawerState(app, Q);
    expect(state.latest?.opened.sessionSeq).toBe(366);
  }, 300_000);
});
