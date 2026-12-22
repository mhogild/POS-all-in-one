/**
 * U-T1 · migration 0014 (AC-29): the CHECK admits the six open-order types and refuses an unknown name,
 * `EVENT_TYPES` carries 23 and agrees with U-T0's `OPEN_ORDER_EVENT_TYPE`, none of the six is
 * transaction-bearing, and the saft mapping has a 13999 row per type (U-T1s, D-677 — no 1xxxx code is
 * written or inferred). PGlite leg, plus the PG leg when DATABASE_URL is set (PG17-unproven while
 * billing is down, D-224). Nothing goes under tests/core/ (RESEARCH §7 memory note).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EVENT_TYPES, type EventType } from '../../src/contract/types';
import { TRANSACTION_BEARING_EVENT_TYPES } from '../../src/core/replay';
import { OPEN_ORDER_EVENT_TYPE } from '../../src/checkout/events';
import { migrate } from '../../db/migrate';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { append } from '../../src/journal/repository';
import { closeAll, eventId, ID, LEG, migratedDb } from '../core/finalise-fixture';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations', import.meta.url));

describe(`U-T1 · migration 0014 admits the six open-order types [${LEG}]`, () => {
  let db: Awaited<ReturnType<typeof migratedDb>>;

  beforeAll(async () => {
    db = await migratedDb();
  });
  afterAll(closeAll);

  it('the migration file exists by its suffix and 0014 is applied; schema_migrations has 17 rows (0015 is the D-1203 open-orders index, 0016 the variant SKU, 0017 item 8 U-K1)', async () => {
    const files = readdirSync(MIGRATIONS_DIR).filter((n) => n.endsWith('_open_order_event_types.sql'));
    expect(files).toEqual(['0014_open_order_event_types.sql']);
    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM schema_migrations');
    expect(rows[0]?.n).toBe(17n);
  });

  it('EVENT_TYPES is 24, contains the six, and agrees with OPEN_ORDER_EVENT_TYPE; none is transaction-bearing', () => {
    expect(EVENT_TYPES).toHaveLength(24);
    const six = Object.values(OPEN_ORDER_EVENT_TYPE);
    for (const t of six) {
      expect(EVENT_TYPES).toContain(t);
      expect(TRANSACTION_BEARING_EVENT_TYPES).not.toContain(t);
    }
    expect([...EVENT_TYPES].slice(17, 23).sort()).toEqual([...six].sort());
    // U-K1 (item 8): the 24th is the kitchen done-ack — see kitchen-event-migration.test.ts for its full pin.
    expect(EVENT_TYPES[23]).toBe('kitchen.ticket_done');
  });

  it('the CHECK admits each of the six through the real append path, and refuses an unknown name', async () => {
    for (const [i, t] of Object.values(OPEN_ORDER_EVENT_TYPE).entries()) {
      await db.transaction((tx) => append(tx, {
        eventId: eventId(`b0${i}`), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register,
        employeeId: ID.employee, eventType: t as EventType, occurredAt: new Date('2026-06-01T09:00:00.000Z'),
        payload: { orderId: '018f7b00-00bb-7000-8000-0000000000a1', orderSeq: i + 1 }, schemaVersion: 1,
        saftEventType: t, saftPredefinedBasicId: null,
      }));
    }
    const got = await db.query<{ t: string }>('SELECT DISTINCT event_type AS t FROM journal_event ORDER BY 1');
    expect(got.map((r) => r.t).sort()).toEqual([...Object.values(OPEN_ORDER_EVENT_TYPE)].sort());
    await expect(db.query(
      `INSERT INTO journal_event (event_id, company_id, event_type, occurred_at, payload, schema_version, saft_event_type)
       VALUES ($1, $2, 'sale.line_added_v2', now(), '{}'::jsonb, 1, 'sale.line_added_v2')`,
      [String(eventId('bff')), ID.company],
    )).rejects.toThrow(/journal_event_event_type_chk/);
  });

  it('U-T1s: the saft mapping has one 13999 row per new type (keys = EVENT_TYPES), distinct descriptions, no 1xxxx code chosen', () => {
    const ev = PENDING_ADVISOR_MAPPING.eventType;
    expect(Object.keys(ev).sort()).toEqual([...EVENT_TYPES].sort());
    const descs = new Set<string>();
    for (const t of Object.values(OPEN_ORDER_EVENT_TYPE)) {
      expect(ev[t]?.predefinedBasicID, t).toBe('13999');
      expect(ev[t]?.basicDesc, t).toBeDefined();
      descs.add(ev[t]!.basicDesc);
    }
    expect(descs.size).toBe(6);   // each on its own basics row
  });

  it('re-running the migration file on a migrated database is a no-op (idempotent)', async () => {
    const sql = readdirSync(MIGRATIONS_DIR).includes('0014_open_order_event_types.sql')
      ? readFileSync(join(MIGRATIONS_DIR, '0014_open_order_event_types.sql'), 'utf8')
      : '';
    const { ownerFor } = await import('../support/db-handles');
    const owner = ownerFor(db);
    await owner.query(sql);
    await owner.query(sql);
    const checks = await owner.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint WHERE conrelid = 'journal_event'::regclass AND contype = 'c' AND conname = 'journal_event_event_type_chk'`,
    );
    expect(checks.map((c) => c.conname)).toEqual(['journal_event_event_type_chk']);
    expect(await db.query('SELECT count(*)::text AS c FROM journal_event')).toEqual([{ c: '6' }]);
    void migrate;
  });
});
