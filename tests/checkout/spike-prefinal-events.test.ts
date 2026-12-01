/**
 * Spike S-K1 (item 4, PLAN §3): the first production writers of `sale.started`, `sale.line_added` and
 * `sale.discontinued`, through the REAL journal append path, then through replay and the SAF-T read path.
 *
 * Kept as a regression test. Pass (PLAN §3 S-K1):
 *   1. Replay into an EMPTY store (schema dropped, master data re-provisioned verbatim, §7 R-6) gives
 *      byte-identical `journal_event` rows (the three new types included), and the sale's rows match
 *      apart from the columns replay.ts documents it does not reproduce (`NOT_REPRODUCED`).
 *   2. `readSaftSnapshot` + `assembleSaft` emit the three events as 13999 basics, with no new gap and no
 *      refusal against the same export without them.
 *
 * The payloads are written here as literals in the frozen PLAN §3 shapes, independent of
 * `src/checkout/events.ts`, so this test pins the shape the export and replay have accepted.
 *
 * Operator: `journal_event.employee_id` is set here. The till writes `TillContext.employeeId`
 * (CONTRACT §7.15 as corrected by the D-662 erratum), and the export reports an operator-less event
 * as the pre-existing gap F-7 (mapping S5-3; NULL is still admitted); the last test pins that, so a
 * NULL hand-off is visible rather than assumed.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migrate } from '../../db/migrate';
import type { EventId, EventType } from '../../src/contract/types';
import { finaliseSale } from '../../src/core/finalise';
import { readReplayStream, replayCompany, replayEvents } from '../../src/core/replay';
import type { Db, DbDriver } from '../../src/db/port';
import { assembleSaft } from '../../src/export/assemble';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { readSaftSnapshot } from '../../src/export/read';
import type { SaftDocEvent, SaftExportRequest, SaftGap } from '../../src/export/types';
import { append } from '../../src/journal/repository';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb, STANDARD_RATE } from '../core/finalise-fixture';
import { buildTestOnlyMasterData } from '../export/fixtures/TEST-ONLY-master-data';
import { ownerFor } from '../support/db-handles';
import { resetPublicSchema } from '../support/reset-schema';

const REQUEST: SaftExportRequest = {
  companyId: ID.company,
  fromDate: '2026-06-01',
  toDate: '2026-06-30',
  createdAt: new Date('2026-07-01T10:00:00.000Z'),
};
const MASTER = buildTestOnlyMasterData({
  locationIds: [ID.location],
  empIds: ['1002'],
  artIds: ['COFFEE'],
  lineTypes: ['article'],
  paymentTypes: ['101'],
  vatCodes: ['VAT2500'],
});

const ORDER_ID = '018f7b00-0004-7000-8000-0000000000c1';
const PREFINAL: readonly { id: EventId; type: EventType; at: string; payload: unknown }[] = [
  { id: eventId('c1'), type: 'sale.started', at: '2026-06-01T09:00:00.000Z', payload: { orderId: ORDER_ID, saleEventId: String(eventId('a1')) } },
  {
    id: eventId('c2'),
    type: 'sale.line_added',
    at: '2026-06-01T09:00:01.000Z',
    payload: {
      orderId: ORDER_ID,
      orderLineId: '018f7b00-0004-7000-8000-0000000000c2',
      productId: 'P-TEST',
      variantId: 'V-TEST',
      artId: 'COFFEE',
      description: 'Kaffe, stor',
      qnt: '2.000000',
      unitPriceInclMinor: '3500',
      lineAmntInMinor: '7000',
      lineAmntExMinor: '5600',
      taxRule: STANDARD_RATE,
      options: [{
        optionId: 'O-TEST', artId: 'M-TEST', description: 'Havremælk',
        deltaInclMinor: '500', lineAmntInMinor: '1000', lineAmntExMinor: '800',
      }],
    },
  },
  {
    id: eventId('c3'),
    type: 'sale.discontinued',
    at: '2026-06-01T09:00:02.000Z',
    payload: { orderId: ORDER_ID, orderLineCount: 1, totalInclMinor: '8000' },
  },
];

const MASTER_TABLES = ['company', 'location', 'cash_register', 'employee', 'signing_key', 'chain_segment'] as const;
/**
 * Columns replay does not reproduce BY DESIGN (`src/core/replay.ts` header, "the three stamps payload v1
 * does not carry", plus the child rows' surrogate `randomUUID()` keys). None is on `journal_event`, so
 * the pre-finalisation events are compared whole, `recorded_at` (the target's receipt stamp) aside.
 */
const NOT_REPRODUCED: Readonly<Record<string, readonly string[]>> = {
  journal_event: ['recorded_at'],
  journal_transaction: ['finalised_at'],
  transaction_line: ['id'],
  transaction_payment: ['id'],
  rendered_receipt: ['id', 'rendered_at'],
};

async function dump(db: Db): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const [table, skip] of Object.entries(NOT_REPRODUCED)) {
    const strip = skip.map((c) => ` - '${c}'`).join('');
    const rows = await db.query<{ r: string }>(`SELECT (to_jsonb(t)${strip})::text AS r FROM ${table} t ORDER BY 1`);
    out[table] = rows.map((row) => row.r);
  }
  return out;
}

type Rows = readonly Record<string, unknown>[];

async function exportOf(db: Db): Promise<ReturnType<typeof assembleSaft>> {
  return assembleSaft(await readSaftSnapshot(db, REQUEST), MASTER, PENDING_ADVISOR_MAPPING, REQUEST);
}

const eventsIn = (r: ReturnType<typeof assembleSaft>): SaftDocEvent[] =>
  r.kind === 'document' ? r.doc.company.locations.flatMap((l) => l.cashregisters.flatMap((c) => [...c.events])) : [];
const gapsIn = (r: ReturnType<typeof assembleSaft>): readonly SaftGap[] => (r.kind === 'gaps' ? r.gaps : []);

let db: DbDriver;
let baseline: ReturnType<typeof assembleSaft>;
let source: Record<string, string[]>;
let replayed: Record<string, string[]>;
let exported: ReturnType<typeof assembleSaft>;

async function appendPrefinal(target: Db, employeeId: string | null): Promise<void> {
  for (const e of PREFINAL) {
    await target.transaction((tx) => append(tx, {
      eventId: e.id,
      companyId: ID.company,
      locationId: ID.location,
      cashRegisterId: ID.register,
      employeeId,
      eventType: e.type,
      occurredAt: new Date(e.at),
      payload: e.payload,
      schemaVersion: 1,
      saftEventType: e.type,
      saftPredefinedBasicId: null,
    }));
  }
}

beforeAll(async () => {
  db = await migratedDb();
  await finaliseSale(db, deps(), aSale());
  baseline = await exportOf(db);

  await appendPrefinal(db, ID.employee);
  source = await dump(db);
  const stream = await readReplayStream(db, ID.company);
  const master = new Map<string, Rows>();
  for (const table of MASTER_TABLES) master.set(table, await db.query<Record<string, unknown>>(`SELECT * FROM ${table}`));

  // The empty store: schema dropped, re-migrated, master data re-provisioned verbatim (§7 R-6).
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
  expect(stream.map((e) => e.event_type).sort()).toEqual(['sale.discontinued', 'sale.finalised', 'sale.line_added', 'sale.started']);
  // The source store is gone (one schema per leg), so the recorded stream is replayed: AC-2's call.
  await replayEvents(db, ID.company, stream);
  replayed = await dump(db);
  exported = await exportOf(db);
}, 120_000);

afterAll(closeAll);

describe(`S-K1 · pre-finalisation events through replay and the SAF-T read path [${LEG}]`, () => {
  it('the baseline (one finalised sale, no pre-finalisation event) exports as a document', () => {
    expect(gapsIn(baseline)).toEqual([]);
    expect(baseline.kind).toBe('document');
  });

  it('replay into an empty store: journal_event byte-identical; the sale identical but for NOT_REPRODUCED', () => {
    expect(source['journal_event']).toHaveLength(4);
    expect(replayed).toEqual(source);
  });

  it('a second replay of the same store changes nothing (O-31)', async () => {
    await replayCompany(db, db, ID.company);
    expect(await dump(db)).toEqual(replayed);
  });

  it('export emits the three events, each a 13999 basic, with no gap and no refusal', () => {
    expect(gapsIn(exported)).toEqual([]);
    if (exported.kind !== 'document') throw new Error('expected a document');
    const ours = eventsIn(exported).filter((e) => e.eventType.startsWith('sale.') && e.eventType !== 'sale.finalised');
    expect(ours.map((e) => [e.eventID, e.eventType, e.empID, e.transID])).toEqual([
      [String(eventId('c1')), 'sale.started', '1002', undefined],
      [String(eventId('c2')), 'sale.line_added', '1002', undefined],
      [String(eventId('c3')), 'sale.discontinued', '1002', undefined],
    ]);
    const basics = new Map(exported.doc.company.basics.map((b) => [b.basicID, b.predefinedBasicID]));
    for (const type of ['sale.started', 'sale.line_added', 'sale.discontinued']) expect(basics.get(type), type).toBe('13999');
    expect(eventsIn(exported)).toHaveLength(eventsIn(baseline).length + 3);
  });

  it('hand-off: with employee_id NULL (still admitted, gap F-7) each event is gap F-7, nothing else', async () => {
    const fresh = await migratedDb();
    await finaliseSale(fresh, deps(), aSale());
    await appendPrefinal(fresh, null);
    const gaps = gapsIn(await exportOf(fresh));
    expect(gaps.map((g) => [g.code, g.subject])).toEqual(
      PREFINAL.map((e) => ['F-7', `event ${String(e.id)}`]),
    );
  });
});
