/**
 * U-T1 · F15: the six open-order types append on REPLAY and materialise nothing (they are not in
 * `TRANSACTION_BEARING_EVENT_TYPES`) — replay of a stream carrying them is byte-identical on
 * `journal_event` and produces no `journal_transaction`. PGlite leg, plus PG when DATABASE_URL is set
 * (PG17-unproven, D-224). Nothing under tests/core/ (RESEARCH §7 memory note).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EVENT_TYPES, type EventType } from '../../src/contract/types';
import { OPEN_ORDER_EVENT_TYPE } from '../../src/checkout/events';
import { migrate } from '../../db/migrate';
import { readReplayStream, replayEvents } from '../../src/core/replay';
import { append } from '../../src/journal/repository';
import { closeAll, eventId, ID, LEG, migratedDb } from '../core/finalise-fixture';
import { ownerFor } from '../support/db-handles';
import { resetPublicSchema } from '../support/reset-schema';

const MASTER_TABLES = ['company', 'location', 'cash_register', 'employee', 'signing_key', 'chain_segment'] as const;

type Rows = readonly Record<string, unknown>[];

describe(`U-T1 · the six open-order types replay byte-identically and materialise nothing (F15) [${LEG}]`, () => {
  let db: Awaited<ReturnType<typeof migratedDb>>;

  beforeAll(async () => {
    db = await migratedDb();
    // one event of each new type through the real append path (CHECK widened by 0014 on this branch)
    for (const [i, t] of Object.values(OPEN_ORDER_EVENT_TYPE).entries()) {
      await db.transaction((tx) => append(tx, {
        eventId: eventId(`c0${i}`), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register,
        employeeId: ID.employee, eventType: t as EventType, occurredAt: new Date('2026-06-01T09:00:00.000Z'),
        payload: { orderId: '018f7b00-00bb-7000-8000-0000000000a1', orderSeq: i + 1 }, schemaVersion: 1,
        saftEventType: t, saftPredefinedBasicId: null,
      }));
    }
  }, 120_000);

  afterAll(closeAll);

  it('replay into an empty store: the six rows are byte-identical; no transaction is materialised', async () => {
    const source = await db.query<Record<string, unknown>>(
      `SELECT event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_predefined_basic_id, saft_event_type
         FROM journal_event ORDER BY event_id`,
    );
    expect(source).toHaveLength(6);

    const stream = await readReplayStream(db, ID.company);
    expect(stream.map((e) => e.event_type).sort()).toEqual([...Object.values(OPEN_ORDER_EVENT_TYPE)].sort());

    // empty store: schema dropped, re-migrated, master data re-provisioned verbatim (§7 R-6)
    const master = new Map<string, Rows>();
    for (const table of MASTER_TABLES) master.set(table, await db.query<Record<string, unknown>>(`SELECT * FROM ${table}`));
    await resetPublicSchema(ownerFor(db));
    await migrate(ownerFor(db));
    for (const table of MASTER_TABLES) {
      for (const row of master.get(table) ?? []) {
        const keys = Object.keys(row);
        await db.query(
          `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${String(i + 1)}`).join(', ')})`,
          keys.map((k) => row[k]),
        );
      }
    }
    await replayEvents(db, ID.company, stream);

    const replayed = await db.query<Record<string, unknown>>(
      `SELECT event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_predefined_basic_id, saft_event_type
         FROM journal_event ORDER BY event_id`,
    );
    expect(replayed.map((r) => ({ ...r, recorded_at: undefined }))).toEqual(
      source.map((r) => ({ ...r, recorded_at: undefined })),
    );
    // F15: none of the six is transaction-bearing — replay materialises NO transaction
    const txs = await db.query<{ c: string }>('SELECT count(*)::text AS c FROM journal_transaction');
    expect(txs[0]?.c).toBe('0');
    expect(EVENT_TYPES).toHaveLength(24);   // + item 8 U-K1's kitchen.ticket_done (migration 0017)
  });
});
