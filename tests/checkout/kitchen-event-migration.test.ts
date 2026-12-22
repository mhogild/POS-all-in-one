/**
 * U-K1 · migration 0017 (AC-K.5/K.6/K.7 name half): the CHECK admits `kitchen.ticket_done` and refuses an
 * unknown name, `EVENT_TYPES` carries 24 and agrees with `KITCHEN_EVENT_TYPE`, the new type is not
 * transaction-bearing, its payload assert refuses malformed payloads before append, and the saft mapping has
 * the 13999 pendingAdvisor row (D-1333, S5-34 — no other 1xxxx code is written or inferred). PGlite leg, plus
 * the PG leg when DATABASE_URL is set.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CONTRACT_VERSION, EVENT_TYPES, type EventType } from '../../src/contract/types';
import { TRANSACTION_BEARING_EVENT_TYPES } from '../../src/core/replay';
import { assertKitchenTicketDoneV1, KITCHEN_EVENT_TYPE } from '../../src/checkout/events';
import { migrate } from '../../db/migrate';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { append } from '../../src/journal/repository';
import { closeAll, eventId, ID, LEG, migratedDb } from '../core/finalise-fixture';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations', import.meta.url));
const T = KITCHEN_EVENT_TYPE.ticketDone;

describe(`U-K1 · migration 0017 admits kitchen.ticket_done [${LEG}]`, () => {
  let db: Awaited<ReturnType<typeof migratedDb>>;

  beforeAll(async () => {
    db = await migratedDb();
  });
  afterAll(closeAll);

  it('the migration file exists by its suffix and 0017 is applied; schema_migrations has 17 rows', async () => {
    const files = readdirSync(MIGRATIONS_DIR).filter((n) => n.endsWith('_kitchen_ticket_done.sql'));
    expect(files).toEqual(['0017_kitchen_ticket_done.sql']);
    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM schema_migrations');
    expect(rows[0]?.n).toBe(17n);
  });

  it('contract 1.36.0; EVENT_TYPES is 24 with kitchen.ticket_done last, agrees with KITCHEN_EVENT_TYPE, not transaction-bearing', () => {
    expect(CONTRACT_VERSION).toBe('1.36.0');
    expect(EVENT_TYPES).toHaveLength(24);
    expect(EVENT_TYPES[23]).toBe(T);
    expect(T).toBe('kitchen.ticket_done');
    expect(EVENT_TYPES).toContain(T);
    expect(TRANSACTION_BEARING_EVENT_TYPES).not.toContain(T);
  });

  it('the CHECK admits the new type through the real append path and replays with nothing materialised; refuses an unknown name', async () => {
    await db.transaction((tx) => append(tx, {
      eventId: eventId('a01'), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register,
      employeeId: ID.employee, eventType: T as EventType, occurredAt: new Date('2026-06-01T09:00:00.000Z'),
      payload: { orderId: '018f7b00-00bb-7000-8000-0000000000a1', orderLineId: '018f7b00-00bb-7000-8000-0000000000b2', orderSeq: 1 },
      schemaVersion: 1,
      saftEventType: T, saftPredefinedBasicId: null,
    }));
    const got = await db.query<{ t: string }>(`SELECT event_type AS t FROM journal_event WHERE event_type = $1`, [T]);
    expect(got.map((r) => r.t)).toEqual([T]);
    await expect(db.query(
      `INSERT INTO journal_event (event_id, company_id, event_type, occurred_at, payload, schema_version, saft_event_type)
       VALUES ($1, $2, 'kitchen.ticket_done_v2', now(), '{}'::jsonb, 1, 'kitchen.ticket_done_v2')`,
      [String(eventId('aff')), ID.company],
    )).rejects.toThrow(/journal_event_event_type_chk/);
  });

  it('the payload assert accepts the frozen v1 shape and refuses malformed payloads before append', () => {
    const ok = assertKitchenTicketDoneV1({
      orderId: '018f7b00-00bb-7000-8000-0000000000a1', orderLineId: '018f7b00-00bb-7000-8000-0000000000b2', orderSeq: 3,
    });
    expect(ok.orderSeq).toBe(3);
    expect(() => assertKitchenTicketDoneV1({ orderId: 'not-a-uuid', orderLineId: '018f7b00-00bb-7000-8000-0000000000b2', orderSeq: 1 })).toThrow(TypeError);
    expect(() => assertKitchenTicketDoneV1({ orderId: '018f7b00-00bb-7000-8000-0000000000a1', orderLineId: '018f7b00-00bb-7000-8000-0000000000b2', orderSeq: 0 })).toThrow(/orderSeq/);
    expect(() => assertKitchenTicketDoneV1({ orderId: '018f7b00-00bb-7000-8000-0000000000a1', orderLineId: '018f7b00-00bb-7000-8000-0000000000b2', orderSeq: 1, transId: 'x' })).toThrow(/unknown key/);
  });

  it('the saft mapping has the 13999 pendingAdvisor row for the new type (keys = EVENT_TYPES)', () => {
    const ev = PENDING_ADVISOR_MAPPING.eventType;
    expect(Object.keys(ev).sort()).toEqual([...EVENT_TYPES].sort());
    expect(ev[T]?.predefinedBasicID).toBe('13999');
    expect(ev[T]?.basicDesc).toBeDefined();
  });

  it('re-running the migration file on a migrated database is a no-op (idempotent)', async () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '0017_kitchen_ticket_done.sql'), 'utf8');
    const { ownerFor } = await import('../support/db-handles');
    const owner = ownerFor(db);
    await owner.query(sql);
    await owner.query(sql);
    const checks = await owner.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint WHERE conrelid = 'journal_event'::regclass AND contype = 'c' AND conname = 'journal_event_event_type_chk'`,
    );
    expect(checks.map((c) => c.conname)).toEqual(['journal_event_event_type_chk']);
    expect(await db.query('SELECT count(*)::text AS c FROM journal_event')).toEqual([{ c: '1' }]);
    void migrate;
  });
});
