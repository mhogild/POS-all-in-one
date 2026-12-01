/**
 * Item 7, U-D14 (D-1128 YES, D-1132): drawer-state recovery — `drawer.state_corrected`, migration `0013`, contract 1.34.0 at merge.
 * One PGlite per file (PG leg when CI runs it; PG17-unproven locally, D-224/D-956).
 *
 * Pinned here: every D-827 wedge is recoverable by a MANAGER's `recoverState` — after it the state reads `{ open: false }`,
 * the corrective event is the only new row (append-only: row count +1, no existing row changed) and carries the manager's
 * `employee_id`; the next open continues above `maxSessionSeq` (never collides with a waived seq); `recoverState` on a
 * readable state is refused `not-inconsistent`; a staff operator is refused `not-a-manager`; input is strict
 * (`{ reasonCode }`, closed list); a post-correction contradiction is STILL `drawer-state-inconsistent`; a second recovery
 * after a successful one is `not-inconsistent`; `isDrawerSessionOpen` reads false after recovery.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asEventId } from '../../src/contract/types';
import type { Db } from '../../src/db/port';
import { DrawerError } from '../../src/drawer/errors';
import { createDrawerService, isDrawerSessionOpen, type DrawerService } from '../../src/drawer/service';
import { deriveDrawerState } from '../../src/drawer/state';
import type { DrawerClosedV1, DrawerStateCorrectedV1, OpenOrdersView } from '../../src/drawer/types';
import { appendDrawerClosed, appendDrawerOpened, appendDrawerStateCorrected } from '../../src/journal/day-end-events';
import {
  createDevTestPepperPort, encodePinCredential, hashNewPin, signIn, type OperatorContext, type OperatorSessionRegistry, type PepperPort,
} from '../../src/staff';
import { createOperatorSessionRegistryWithClock } from '../../src/staff/session';
import { closeTestHandles, freshTestDb, type TestHandles } from '../support/db-handles';

const ID = {
  company: '018f7c00-00d4-7000-8000-000000000001',
  location: '018f7c00-00d4-7000-8000-000000000003',
  register: '018f7c00-00d4-7000-8000-000000000005',
  anna: '018f7c00-00d4-7000-8000-000000000011',
  bo: '018f7c00-00d4-7000-8000-000000000012',
} as const;
const PIN = '830516';
const T0 = new Date('2026-11-01T08:00:00.000Z');
/** Planted POST-correction event ids: above any real-time uuidv7 the service mints. */
const POST_C = 'ffffffff-ffff-7fff-8fff-ffffffffffff';

let h: TestHandles;
let app: Db;
let pepper: PepperPort;
let registry: OperatorSessionRegistry;

const signedIn = async (employeeId: string): Promise<OperatorContext> => {
  const r = await signIn(app, registry, { companyId: ID.company, cashRegisterId: ID.register, employeeId, pin: PIN, pepper });
  if (!r.ok) throw new Error(`fixture sign-in refused: ${r.reason}`);
  return r.context;
};
const noOrders: OpenOrdersView = { count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: null, orders: [] };
const service = (): DrawerService =>
  createDrawerService({
    companyId: ID.company, cashRegisterId: ID.register, db: h.app, sessions: registry, locationId: ID.location,
    clock: () => T0, standardFloatMinor: null, openOrders: async () => noOrders,
  });

const journalCount = async (): Promise<number> => Number((await h.owner.query<{ n: string }>('SELECT count(*)::text AS n FROM journal_event'))[0]?.n);
const journalDump = async (): Promise<string> =>
  JSON.stringify(await h.owner.query('SELECT event_id, event_type, employee_id, payload FROM journal_event ORDER BY event_id'));
let evSeq = 0x900;
const nextId = (): string => `018f7c00-00d4-7000-8000-${String(evSeq++).padStart(12, '0')}`; // LOW ids: sort before the service's real-time uuidv7

const opened = (seq: number, sessionId = nextId(), eventId = nextId()) => ({
  eventId, payload: {
    schemaVersion: 1 as const, sessionId, sessionSeq: seq, periodZNumber: 1, cashRegisterId: ID.register, floatMinor: '0', denominations: null,
    openedAfterNr: null, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null,
  },
});
/** Plants one drawer.opened through the real appender (owner write outside the app = the O-4 bypass; test only). */
const put = async (seq: number, close = false, eventId = nextId()): Promise<void> => {
  const o = opened(seq, undefined, eventId);
  await app.transaction((tx) => appendDrawerOpened(tx, {
    eventId: asEventId(o.eventId), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.anna, occurredAt: T0,
  }, o.payload));
  if (close) {
    const attempt = { countedMinor: '0', denominations: null, expectedMinor: '0', varianceMinor: '0', throughNr: null, submittedBy: ID.anna };
    const payload: DrawerClosedV1 = {
      schemaVersion: 1, sessionId: o.payload.sessionId, cashRegisterId: ID.register, floatMinor: '0', countedMinor: '0', denominations: null,
      expectedMinor: '0', varianceMinor: '0', reasonCode: null, closedThroughNr: null, countAttempts: [attempt], heldCashLegs: [], xReportsInSession: [],
    };
    await app.transaction((tx) => appendDrawerClosed(tx, {
      eventId: asEventId(nextId()), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.anna, occurredAt: T0,
    }, payload));
  }
};
const wedged = async (): Promise<void> => {
  await expect(deriveDrawerState(app, { companyId: ID.company, cashRegisterId: ID.register })).rejects.toMatchObject({ code: 'drawer-state-inconsistent' });
};
const q = { companyId: ID.company, cashRegisterId: ID.register };

const credentials = new Map<string, string>();
beforeAll(async () => {
  pepper = createDevTestPepperPort({ keys: new Map([[1, Buffer.alloc(32, 0x3c)]]), currentVersion: 1, env: {} });
  for (const [employeeId, role] of [[ID.anna, 'staff'], [ID.bo, 'manager']] as const) {
    const made = await hashNewPin({ pin: PIN, confirmation: PIN, role, companyId: ID.company, employeeId }, pepper);
    if (!made.ok) throw new Error('fixture PIN refused by policy');
    credentials.set(employeeId, encodePinCredential(made.credential));
  }
});
beforeEach(async () => {
  h = await freshTestDb();
  app = h.app;
  registry = createOperatorSessionRegistryWithClock(() => T0);
  const o = h.owner;
  await o.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [ID.company, '15150044', 'TEST-ONLY U-D14 ApS']);
  await o.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [ID.location, ID.company, 'Test']);
  await o.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, 'R-1', 'SN-D14-1')`,
    [ID.register, ID.company, ID.location]);
  await o.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role) VALUES
       ($1, $2, '4401', 'Test', 'Anna', 'staff'), ($3, $2, '4402', 'Test', 'Bo', 'manager')`, [ID.anna, ID.company, ID.bo]);
  for (const employeeId of [ID.anna, ID.bo]) {
    await o.query(`INSERT INTO employee_credential (employee_id, company_id, pin_credential, set_at, must_set) VALUES ($1, $2, $3, '2026-10-01T08:00:00Z', false)`,
      [employeeId, ID.company, credentials.get(employeeId)]);
  }
});
afterEach(async () => { await closeTestHandles(); });

describe('U-D14 · recovery from every D-827 wedge', () => {
  const cases: [name: string, plant: () => Promise<void>, maxSeq: number][] = [
    ['a tie at the top (both closed)', async () => { await put(1, true); await put(2, true); await put(2, true); }, 2],
    ['a duplicate further down (all closed)', async () => { await put(1, true); await put(1, true); await put(2, true); }, 2],
    ['an unpaired older open while the latest is closed', async () => { await put(1); await put(2, true); }, 2],
    ['two unpaired opens', async () => { await put(1); await put(2); }, 2],
  ];
  for (const [name, plant, maxSeq] of cases) {
    it(name, async () => {
      await plant();
      await wedged();
      const bo = await signedIn(ID.bo); // manager
      const before = await journalDump();
      const beforeCount = await journalCount();
      const res = await service().recoverState(bo, { reasonCode: 'OTHER' });
      expect(await journalCount()).toBe(beforeCount + 1); // append-only: exactly one new row
      const after = await h.owner.query<{ event_id: string; event_type: string; employee_id: string; saft_event_type: string; schema_version: number; payload: DrawerStateCorrectedV1 }>(
        `SELECT event_id, event_type, employee_id, saft_event_type, schema_version, payload FROM journal_event WHERE event_type = 'drawer.state_corrected'`);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({
        event_id: res.eventId, event_type: 'drawer.state_corrected', employee_id: ID.bo, saft_event_type: 'drawer.state_corrected', schema_version: 1,
        payload: { schemaVersion: 1, cashRegisterId: ID.register, reasonCode: 'OTHER' },
      });
      // no existing row changed: the pre-recovery dump is a prefix-subset of the new one
      const afterDump = await journalDump();
      expect(afterDump.startsWith(before.slice(0, -1)), 'no existing row changed (append-only)').toBe(true);
      // the state reads again: closed, with the max sessionSeq as the baseline
      const st = await deriveDrawerState(app, q);
      expect(st.open).toBe(false);
      expect(st.latest).toBeNull();
      expect(st.maxSessionSeq).toBe(maxSeq);
      expect(await isDrawerSessionOpen(app, q)).toBe(false);
      // the next open continues above the waived seqs and journals normally
      const openedRes = await service().openDrawer(bo, { floatMinor: 50000n });
      const [row] = await h.owner.query<{ p: { sessionSeq: number } }>(
        `SELECT payload AS p FROM journal_event WHERE event_id = $1`, [openedRes.eventId]);
      expect(row?.p.sessionSeq).toBe(maxSeq + 1);
      expect((await deriveDrawerState(app, q)).open).toBe(true);
    });
  }

  it('a malformed sessionSeq (owner write) is waived the same way', async () => {
    await put(1, true);
    await h.owner.query(
      `INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
       VALUES ($1, $2, $3, $4, $5, 'drawer.opened', $6, $7, 1, 'drawer.opened')`,
      [nextId(), ID.company, ID.location, ID.register, ID.anna, T0,
        JSON.stringify({ schemaVersion: 1, sessionId: nextId(), sessionSeq: 'not-a-number', periodZNumber: 1, cashRegisterId: ID.register, floatMinor: '0', denominations: null, openedAfterNr: null, carriedInCashLegs: [], standardFloatMinor: null, floatDeviationMinor: null })]);
    await wedged();
    const bo = await signedIn(ID.bo);
    await service().recoverState(bo, { reasonCode: 'UNKNOWN' });
    const st = await deriveDrawerState(app, q);
    expect(st.open).toBe(false);
    expect(st.maxSessionSeq).toBe(1); // the malformed seq is not a baseline; the well-formed max is
  });
});

describe('U-D14 · reachable only from the inconsistent state, managers only', () => {
  it('recoverState on a readable register is refused not-inconsistent and appends nothing', async () => {
    await put(1, true); // consistent
    const bo = await signedIn(ID.bo);
    const before = await journalCount();
    await expect(service().recoverState(bo, { reasonCode: 'OTHER' })).rejects.toMatchObject({ code: 'not-inconsistent' });
    expect(await journalCount()).toBe(before);
    // a second recovery after a successful one is the same refusal (the state reads now)
    await put(1); // a duplicate sessionSeq 1: wedged again
    await wedged();
    await expect(service().recoverState(bo, { reasonCode: 'OTHER' })).resolves.toMatchObject({ payload: { reasonCode: 'OTHER' } });
    await expect(service().recoverState(bo, { reasonCode: 'OTHER' })).rejects.toMatchObject({ code: 'not-inconsistent' });
  });

  it('a staff operator is refused not-a-manager and appends nothing', async () => {
    await put(1); await put(2); // wedged
    const anna = await signedIn(ID.anna); // staff
    const before = await journalCount();
    await expect(service().recoverState(anna, { reasonCode: 'OTHER' })).rejects.toMatchObject({ code: 'not-a-manager' });
    expect(await journalCount()).toBe(before);
  });

  it('input is strict: exactly { reasonCode }, a closed-list code', async () => {
    await put(1); await put(2); // wedged
    const bo = await signedIn(ID.bo);
    const before = await journalCount();
    await expect(service().recoverState(bo, {} as never)).rejects.toMatchObject({ code: 'invalid-input' });
    await expect(service().recoverState(bo, { reasonCode: 'FREE TEXT' } as never)).rejects.toMatchObject({ code: 'invalid-input' });
    await expect(service().recoverState(bo, { reasonCode: 'OTHER', extra: 1 } as never)).rejects.toMatchObject({ code: 'invalid-input' });
    expect(await journalCount()).toBe(before);
  });

  it('a contradiction AFTER the correction is still drawer-state-inconsistent (never waived)', async () => {
    await put(1); await put(2); // wedged
    const bo = await signedIn(ID.bo);
    await service().recoverState(bo, { reasonCode: 'OTHER' });
    expect((await deriveDrawerState(app, q)).open).toBe(false);
    // plant a post-correction duplicate (event_id above the service-minted correction)
    await put(3, false, POST_C);
    await put(3, false, 'ffffffff-ffff-7fff-8fff-fffffffffffe');
    await wedged();
    // the state is inconsistent again, so a second recovery is reachable (each correction waives what precedes IT)
    await service().recoverState(bo, { reasonCode: 'OTHER' });
    const st = await deriveDrawerState(app, q);
    expect(st.open).toBe(false);
    expect(st.maxSessionSeq).toBe(3); // the post-C opens are now waived too, but still the baseline
    expect((await h.owner.query<{ n: string }>(`SELECT count(*)::text AS n FROM journal_event WHERE event_type = 'drawer.state_corrected'`))[0]?.n).toBe('2');
  });

  it('appendDrawerStateCorrected refuses a bad payload before any write', async () => {
    const before = await journalCount();
    await expect(app.transaction((tx) => appendDrawerStateCorrected(tx, {
      eventId: asEventId(nextId()), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.bo, occurredAt: T0,
    }, { schemaVersion: 1, cashRegisterId: ID.register, reasonCode: 'NOPE' } as never))).rejects.toMatchObject({ code: 'invalid-payload' });
    expect(await journalCount()).toBe(before);
  });
});
