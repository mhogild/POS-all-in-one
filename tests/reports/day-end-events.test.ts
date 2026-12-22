/**
 * Item 7, U-D1: migration `0012` (CHECK-only) and the validate-and-append helpers (AC-Z.43).
 * Each `it` opens its own PGlite (or the PG leg's database) and closes it; they run one after another. Covers: `EVENT_TYPES` shape; the migration on a fresh DB and on a DB at `0011`
 * (rows kept, idempotent); the four helpers' rows; refusals with the journal count unchanged; no sale-chain row.
 */
import { copyFile, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import { asEventId, EVENT_TYPES } from '../../src/contract/types';
import { TRANSACTION_BEARING_EVENT_TYPES } from '../../src/core/replay';
import type { Db } from '../../src/db/port';
import { DRAWER_EVENT_TYPES, type DrawerClosedV1, type DrawerOpenedV1 } from '../../src/drawer/types';
import {
  appendDrawerClosed, appendDrawerOpened, appendXReport, appendZReport, DayEndEventError, type DayEndEventContext,
} from '../../src/journal/day-end-events';
import type { XReportV1, ZReportV1 } from '../../src/reports/period-types';
import { closeTestHandles, freshTestDb, openTestHandles } from '../support/db-handles';
import { resetPublicSchema } from '../support/reset-schema';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations/', import.meta.url));
const U = (n: number): string => `01930000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const COMPANY = '018f7d00-0001-7000-8000-000000000001';
const EMP = '018f7d00-0001-7000-8000-000000000011';
const LOC = '018f7d00-0001-7000-8000-000000000021';
const REG = '018f7d00-0001-7000-8000-000000000031';
const REG2 = 'reg-2';

afterEach(async () => { await closeTestHandles(); });

async function seed(db: Db): Promise<void> {
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [COMPANY, '15150031', 'TEST-ONLY U-D1 ApS']);
  await db.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, '3001', 'Test', 'Medarbejder-3001')`, [EMP, COMPANY]);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [LOC, COMPANY, 'TEST-ONLY U-D1']);
  await db.query(`INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, 'U-D1-REG', 'U-D1-SN')`, [REG, COMPANY, LOC]);
}
const ctx = (n: number): DayEndEventContext => ({
  eventId: asEventId(U(n)), companyId: COMPANY, locationId: LOC, cashRegisterId: REG, employeeId: EMP, occurredAt: new Date('2026-10-31T08:00:00Z'),
});
const opened = (): DrawerOpenedV1 => ({
  schemaVersion: 1, sessionId: U(1), sessionSeq: 1, periodZNumber: 1, cashRegisterId: REG, floatMinor: '80000',
  denominations: [{ denominationMinor: 10000, count: 8 }], openedAfterNr: null, carriedInCashLegs: [],
  standardFloatMinor: '100000', floatDeviationMinor: '-20000',
});
const attempt = { countedMinor: '104500', denominations: null, expectedMinor: '106500', varianceMinor: '-2000', throughNr: '12', submittedBy: 'emp-1' };
const closed = (): DrawerClosedV1 => ({
  schemaVersion: 1, sessionId: U(1), cashRegisterId: REG, floatMinor: '80000', countedMinor: '104500', denominations: null,
  expectedMinor: '106500', varianceMinor: '-2000', reasonCode: 'COUNT_ERROR', closedThroughNr: '12',
  countAttempts: [attempt], heldCashLegs: [], xReportsInSession: [U(9)],
});
const fig = { salesInclMinor: '106500', returnsInclMinor: '0', netInclMinor: '106500' };
const common = () => ({
  schemaVersion: 1 as const, contentVersion: 1 as const, provisional: true as const, cashRegisterId: REG, periodZNumber: 1,
  fromNrExclusive: null, throughNr: '12', firstNr: '1', lastNr: '12', transDates: ['2026-10-31'],
  totals: [{ currency: 'DKK', sales: { inclMinor: '106500', exclMinor: '85200', count: 3 },
    returns: { inclMinor: '0', exclMinor: '0', count: 0, byKind: [] }, net: { inclMinor: '106500', exclMinor: '85200' }, journalTransactionCount: 3 }],
  tenders: [], vatRates: [], training: [], voided: [],
  vatReconciliation: [{ currency: 'DKK', diffExclMinor: '0', diffInclMinor: '0' }],
  sellers: [{ empId: 'e1', currency: 'DKK', count: 3, netInclMinor: '106500' }],
  empPayments: [{ empId: 'e1', paymentType: 'CASH', currency: 'DKK', count: 3, netAmountMinor: '106500' }],
  artGroups: [{ artGroupId: null, currency: 'DKK', lineCount: 4, netInclMinor: '106500', quantity: '4.35', saleCount: 2 }],
  openingFloatMinor: '80000',
  drawerSessions: [{ sessionId: U(1), sessionSeq: 1, openEventId: U(2), closeEventId: null, openedBy: 'e1', closedBy: null, floatMinor: '80000',
    standardFloatMinor: null, floatDeviationMinor: null, countedMinor: null, expectedMinor: null, varianceMinor: null, reasonCode: null,
    countAttemptCount: 0, firstCountVarianceMinor: null, xReportsInSession: [] }],
  openCashBoxCount: 1, grandTotals: [{ currency: 'DKK', ...fig }], grandTotalCheck: [{ currency: 'DKK', ok: true, journal: fig, carried: fig }],
  zeroByAbsence: { receiptProformaCount: 0 as const, receiptProformaAmountMinor: '0' as const, discountCount: 0 as const, discountAmountMinor: '0' as const,
    receiptDeliveryCount: 0 as const, receiptDeliveryAmountMinor: '0' as const },
  openOrders: { count: 0, openValueMinor: '0', takenLegsMinor: '0' }, cashOutsideSessionsMinor: '0',
});
const zReport = (): ZReportV1 => ({ ...common(), zNumber: 1 });
const xReport = (): XReportV1 => ({ ...common(), xNumber: 1, drawerSessionId: U(1) });

const count = async (db: Db): Promise<number> => Number((await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event'))[0]?.n ?? 0n);
const checks = (db: Db) => db.query<{ conname: string; def: string }>(
  `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'journal_event'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%event_type%' AND pg_get_constraintdef(oid) NOT LIKE '%saft_event_type%'`,
);

describe('migration 0012 (CHECK-only)', () => {
  it('EVENT_TYPES is twenty-four: drawer names at 14..16, the six open-order types appended by U-T1 (0014), kitchen.ticket_done last (U-K1, 0017); none transaction-bearing', () => {
    expect(EVENT_TYPES).toHaveLength(24);   // U-T1 (0014) adds the six; U-K1 (0017) adds kitchen.ticket_done; drawer names still at 14..
    expect(EVENT_TYPES.slice(14, 17)).toEqual([...DRAWER_EVENT_TYPES]);
    expect(EVENT_TYPES.slice(17, 23)).toHaveLength(6);   // U-T1's six open-order types
    expect(EVENT_TYPES[23]).toBe('kitchen.ticket_done');   // U-K1 (0017)
    for (const t of DRAWER_EVENT_TYPES) expect(TRANSACTION_BEARING_EVENT_TYPES).not.toContain(t);
  });

  it('on a fresh database: one event-type CHECK lists all 24; unknown names are refused; no table was added', async () => {
    const { app, owner } = await freshTestDb();
    await seed(app);
    const found = await checks(owner);
    expect(found.map((c) => c.conname)).toEqual(['journal_event_event_type_chk']);
    for (const t of EVENT_TYPES) expect(found[0]?.def).toContain(`'${t}'`);
    for (const [i, bad] of ['drawer.reopened', 'drawer.opened ', 'report.y_generated'].entries()) {
      await expect(app.query(
        `INSERT INTO journal_event (event_id, company_id, event_type, occurred_at, payload, schema_version, saft_event_type)
         VALUES ($1, $2, $3, now(), '{}'::jsonb, 1, $3)`, [U(500 + i), COMPANY, bad])).rejects.toThrow(/journal_event_event_type_chk/);
    }
    expect(await count(app)).toBe(0);
  });

  it('on a database at 0011: applying 0012 keeps rows and widens the CHECK; re-applying is a no-op', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ud1-mig-'));
    // On the OWNER handle: migrations are refused to the app role on Postgres (O-4 unit 2).
    const { owner: db } = await openTestHandles();
    await resetPublicSchema(db);
    try {
      for (const f of (await readdir(MIGRATIONS_DIR)).filter((n) => n.endsWith('.sql') && n < '0012').sort()) {
        await copyFile(join(MIGRATIONS_DIR, f), join(dir, f));
      }
      await migrate(db, dir);
      await seed(db);
      await db.query(`INSERT INTO journal_event (event_id, company_id, event_type, occurred_at, payload, schema_version, saft_event_type)
                      VALUES ($1, $2, 'staff.signed_in', now(), '{}'::jsonb, 1, 'staff.signed_in')`, [U(600), COMPANY]);
      await expect(db.query(`INSERT INTO journal_event (event_id, company_id, event_type, occurred_at, payload, schema_version, saft_event_type)
                      VALUES ($1, $2, 'drawer.opened', now(), '{}'::jsonb, 1, 'drawer.opened')`, [U(601), COMPANY])).rejects.toThrow(/journal_event_event_type_chk/);
      const file = (await readdir(MIGRATIONS_DIR)).find((n) => n.endsWith('_drawer_event_types.sql')) as string;
      await copyFile(join(MIGRATIONS_DIR, file), join(dir, file));
      await migrate(db, dir);
      expect(await count(db)).toBe(1);
      const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
      await db.query(sql);
      await db.query(sql);
      expect((await checks(db)).map((c) => c.conname)).toEqual(['journal_event_event_type_chk']);
      await db.query(`INSERT INTO journal_event (event_id, company_id, event_type, occurred_at, payload, schema_version, saft_event_type)
                      VALUES ($1, $2, 'drawer.closed', now(), '{}'::jsonb, 1, 'drawer.closed')`, [U(602), COMPANY]);
      expect(await count(db)).toBe(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('day-end append helpers', () => {
  it('append all four events: rows carry the name as the pointer, NULL basic id, the operator and the register', async () => {
    const { app } = await freshTestDb();
    await seed(app);
    const c = async (n: number) => ctx(n);
    await app.transaction(async (tx) => {
      await appendDrawerOpened(tx, await c(1), opened());
      await appendDrawerClosed(tx, await c(2), closed());
      await appendXReport(tx, await c(3), xReport());
      await appendZReport(tx, await c(4), zReport());
    });
    const rows = await app.query<{ event_type: string; saft_event_type: string; saft_predefined_basic_id: string | null; employee_id: string; cash_register_id: string; schema_version: number }>(
      'SELECT event_type, saft_event_type, saft_predefined_basic_id, employee_id, cash_register_id, schema_version FROM journal_event ORDER BY event_id');
    expect(rows.map((r) => r.event_type)).toEqual(['drawer.opened', 'drawer.closed', 'report.x_generated', 'report.z_generated']);
    for (const r of rows) {
      expect(r.saft_event_type).toBe(r.event_type);
      expect(r.saft_predefined_basic_id).toBeNull();
      expect(r.employee_id).toBe(EMP);
      expect(r.cash_register_id).toBe(REG);
      expect(r.schema_version).toBe(1);
    }
    const stored = await app.query<{ payload: unknown }>(`SELECT payload FROM journal_event WHERE event_type = 'drawer.opened'`);
    expect(stored[0]?.payload).toEqual(opened());
  });

  it('they are not in the sale chain: no transaction row, no signature row, and the journal stays append-only', async () => {
    const { app, owner } = await freshTestDb();
    await seed(app);
    await appendDrawerOpened(app, ctx(1), opened());
    const t = await app.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction');
    expect(t[0]?.n).toBe(0n);
    await expect(owner.query(`UPDATE journal_event SET payload = '{}'::jsonb WHERE event_id = $1`, [U(1)])).rejects.toThrow();
    expect(await count(app)).toBe(1);
  });

  it('a payload failing the strict check is refused with nothing written (all four), and a register mismatch too', async () => {
    const { app } = await freshTestDb();
    await seed(app);
    const base = ctx(1);
    const bad = (o: object) => ({ ...o, extra: 1 }) as never;
    const cases: Array<[string, () => Promise<void>]> = [
      ['opened extra key', () => appendDrawerOpened(app, base, bad(opened()))],
      ['opened number for text', () => appendDrawerOpened(app, base, { ...opened(), floatMinor: 80000 } as never)],
      ['closed extra key', () => appendDrawerClosed(app, base, bad(closed()))],
      ['closed no attempts', () => appendDrawerClosed(app, base, { ...closed(), countAttempts: [] })],
      ['x extra key', () => appendXReport(app, base, bad(xReport()))],
      ['z extra key', () => appendZReport(app, base, bad(zReport()))],
      ['null', () => appendDrawerOpened(app, base, null as never)],
    ];
    for (const [name, run] of cases) {
      const err = await run().then(() => null, (e: unknown) => e);
      expect(err, name).toBeInstanceOf(DayEndEventError);
      expect((err as DayEndEventError).code, name).toBe('invalid-payload');
    }
    const notUuid = await appendDrawerOpened(app, { ...base, cashRegisterId: 'reg-1' }, { ...opened(), cashRegisterId: 'reg-1' }).then(() => null, (e: unknown) => e);
    expect((notUuid as DayEndEventError).code).toBe('invalid-payload');
    const mismatch = await appendDrawerOpened(app, base, { ...opened(), cashRegisterId: REG2 }).then(() => null, (e: unknown) => e);
    expect((mismatch as DayEndEventError).code).toBe('register-mismatch');
    expect(await count(app)).toBe(0);
  });

  it('a duplicate event id is refused, and in a rolled-back transaction nothing remains', async () => {
    const { app } = await freshTestDb();
    await seed(app);
    const base = ctx(1);
    await appendDrawerOpened(app, base, opened());
    const dup = await appendDrawerOpened(app, base, opened()).then(() => null, (e: unknown) => e);
    expect((dup as DayEndEventError).code).toBe('journal-not-written');
    expect(await count(app)).toBe(1);
    await app.transaction(async (tx) => {
      await appendDrawerClosed(tx, { ...base, eventId: asEventId(U(2)) }, closed());
      throw new Error('rollback');
    }).catch(() => undefined);
    expect(await count(app)).toBe(1);
  });
});
