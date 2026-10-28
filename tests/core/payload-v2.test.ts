/**
 * **Item 4, build unit U-K6 — payload v2: `artGroupId` and `ppu` on the line** (SPEC AC-13; D-161,
 * D-414; migration `0011`).
 *
 * What this file proves, and how:
 *
 *  * `v2-sale-writes-both-columns` — a sale whose lines state `artGroupId`/`ppu` writes payload
 *    version 2 (`journal_event.schema_version = 2`) and lands both values in `transaction_line`.
 *  * `ingress-refuses-…` — a malformed value is refused at I-2, BEFORE a number is drawn, rather than
 *    by `0011`'s CHECKs after the receipt was rendered.
 *  * `the-validator-…` — version 1 is CLOSED (it refuses the two new keys); version 2 admits exactly
 *    those two; absence keeps its one spelling (no `null`, no `''`).
 *  * `v1-and-v2-render-the-same-bytes` — the receipt does not read the new keys, so the same sale as
 *    v1 and as v2 renders byte-identically and `RENDERER_VERSION` does not move.
 *  * `a-v1-and-a-v2-sale-replay-byte-identically` — AC-13's replay half, over a mixed stream.
 *
 * ⚠️ **Where the v1 event comes from.** Finalisation writes v2 since U-K6, and the journal is
 * append-only, so a v1 event cannot be produced by the public API any more. The test takes a sale
 * whose lines state NEITHER new key and rewrites its event IN MEMORY to `schemaVersion: 1` before
 * replaying it. That is exactly the event the pre-U-K6 writer produced: v2 differs from v1 only in the
 * two optional line keys (absent here) and the version number, and the version is neither signed
 * (CONTRACT §6.3's eleven fields) nor rendered. `assertTransactionPayloadV1` accepting the rewritten
 * payload is the check that it IS the closed v1 shape. A second, independently hand-built v1 event —
 * the partial refund in `tests/acceptance/replay.test.ts` — replays inside AC-2's own stream.
 */
import { afterAll, describe, expect, it } from 'vitest';

import {
  assertTransactionPayload,
  assertTransactionPayloadV1,
  PayloadError,
  TRANSACTION_PAYLOAD_SCHEMA_VERSION,
  TRANSACTION_PAYLOAD_SCHEMA_VERSIONS,
} from '../../src/core/events';
import { FinaliseError, finaliseSale, type FinaliseSaleInput } from '../../src/core/finalise';
import { projectionDump } from '../../src/core/projections';
import { receiptSourceFromPayload } from '../../src/core/receipt-source';
import { readReplayStream, ReplayError, replayEvents } from '../../src/core/replay';
import type { Db, DbDriver } from '../../src/db/port';
import { readTransactionLines, type JournalEventRow } from '../../src/journal/repository';
import { RENDERER_VERSION, render } from '../../src/receipt/render';
import { closeTestHandles, freshTestDb } from '../support/db-handles';
import { asOwnerWithJournalTriggersDisabled } from '../support/journal-tamper';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb, STANDARD_RATE } from './finalise-fixture';

afterAll(async () => {
  await closeTestHandles();
  await closeAll();
});

const GROUP = `G${'0123456789abcdef'.repeat(2)}`;

/** 2 × 50,00 kr latte (variant line) + 2 × 12,50 kr extra shot (option line) = 125,00 kr, 25 % VAT. */
function aV2Sale(overrides: Partial<FinaliseSaleInput> = {}): FinaliseSaleInput {
  return aSale({
    lines: [
      {
        nr: '1',
        lineId: 'L1',
        lineType: 'article',
        description: 'Latte, Stor',
        lineAmntInMinor: 10_000n,
        lineAmntExMinor: 8_000n,
        qnt: '2.000000',
        artId: `V${'a'.repeat(32)}`,
        taxRule: STANDARD_RATE,
        artGroupId: GROUP,
        ppu: '50.000000',
      },
      {
        nr: '2',
        lineId: 'L2',
        lineType: 'article',
        description: 'Ekstra shot',
        lineAmntInMinor: 2_500n,
        lineAmntExMinor: 2_000n,
        qnt: '2.000000',
        artId: `M${'b'.repeat(32)}`,
        taxRule: STANDARD_RATE,
        // An option line: `ppu` = the delta, and no group (PLAN §3 U-K6).
        artGroupId: null,
        ppu: '12.500000',
      },
    ],
    ...overrides,
  });
}

async function lineColumns(db: Db, transactionId: string): Promise<unknown[]> {
  return (await readTransactionLines(db, transactionId)).map((l) => [l.nr, l.art_group_id, l.ppu]);
}

describe(`U-K6 · payload v2 (${LEG})`, () => {
  it('writes version 2, and reads both versions', () => {
    expect(TRANSACTION_PAYLOAD_SCHEMA_VERSION).toBe(2);
    expect(TRANSACTION_PAYLOAD_SCHEMA_VERSIONS).toEqual([1, 2]);
  });

  it('v2-sale-writes-both-columns', async () => {
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aV2Sale());

    expect(result.payload.schemaVersion).toBe(2);
    expect(result.payload.lines).toEqual([
      expect.objectContaining({ nr: '1', artGroupId: GROUP, ppu: '50.000000' }),
      expect.objectContaining({ nr: '2', ppu: '12.500000' }),
    ]);
    // One spelling of absence (§7.7): the option line has NO `artGroupId` key, never `null`.
    expect('artGroupId' in result.payload.lines[1]!).toBe(false);

    const events = await db.query<{ schema_version: number; payload: unknown }>(
      'SELECT schema_version, payload FROM journal_event WHERE event_id = $1',
      [result.eventId],
    );
    expect(events[0]?.schema_version).toBe(2);
    expect(assertTransactionPayload(events[0]?.payload)).toEqual(result.payload);

    // The columns, read back from `numeric(24,6)` as TEXT — the payload's text exactly.
    expect(await lineColumns(db, result.transactionId)).toEqual([
      ['1', GROUP, '50.000000'],
      ['2', null, '12.500000'],
    ]);
  });

  it('a v2 sale whose lines state neither key writes NULL, and a payload with no such keys', async () => {
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());
    expect(result.payload.schemaVersion).toBe(2);
    expect(Object.keys(result.payload.lines[0]!)).not.toContain('artGroupId');
    expect(Object.keys(result.payload.lines[0]!)).not.toContain('ppu');
    expect(await lineColumns(db, result.transactionId)).toEqual([['1', null, null]]);
  });

  it('ingress-refuses-a-malformed-artGroupId-or-ppu-before-a-number-is-drawn', async () => {
    const db = await migratedDb();
    const base = aV2Sale();
    const withLine0 = (patch: Record<string, unknown>): FinaliseSaleInput => ({
      ...base,
      lines: [{ ...base.lines[0]!, ...patch }, base.lines[1]!],
    });

    for (const bad of ['G123', `g${'0'.repeat(32)}`, `G${'A'.repeat(32)}`, `V${'a'.repeat(32)}`]) {
      await expect(finaliseSale(db, deps(), withLine0({ artGroupId: bad })), bad).rejects.toMatchObject({
        name: 'FinaliseError',
        code: 'art-group-id-shape',
      });
    }
    for (const bad of ['-50.000000', '50,00', '5e1', '50.0000001', '']) {
      await expect(finaliseSale(db, deps(), withLine0({ ppu: bad })), bad).rejects.toBeInstanceOf(
        FinaliseError,
      );
    }
    // Nothing was journalled, and no number was burnt.
    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    expect(rows[0]?.n).toBe(0n);
    expect((await finaliseSale(db, deps(), base)).nr).toBe('1');
  });

  it('ppu-times-qnt-is-held-exactly-in-core (D-430)', async () => {
    const db = await migratedDb();
    const base = aV2Sale();
    const withLine0 = (patch: Record<string, unknown>): FinaliseSaleInput => ({
      ...base,
      lines: [{ ...base.lines[0]!, ...patch }, base.lines[1]!],
    });

    // One øre off: 50,005 kr × 2 = 100,01 kr against a line of 100,00 kr.
    await expect(finaliseSale(db, deps(), withLine0({ ppu: '50.005000' }))).rejects.toMatchObject({
      name: 'FinaliseError',
      code: 'ppu-mismatch',
    });
    // A whole-øre ppu one øre off, the other way: 49,99 kr × 2 = 99,98 kr.
    await expect(finaliseSale(db, deps(), withLine0({ ppu: '49.990000' }))).rejects.toMatchObject({
      code: 'ppu-mismatch',
    });
    // A stated ppu with no qnt has nothing to multiply.
    await expect(finaliseSale(db, deps(), withLine0({ qnt: null }))).rejects.toMatchObject({
      code: 'ppu-mismatch',
    });
    // Nothing was journalled, and no number was burnt.
    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    expect(rows[0]?.n).toBe(0n);

    // The constant: 200 kr × 0,5 = 100,00 kr = 10 000 øre (major × 10^12 micros² = minor × 10^10).
    const half = await finaliseSale(db, deps(), withLine0({ qnt: '0.5', ppu: '200' }));
    expect(half.nr).toBe('1');
    // ppu without the six-decimal padding is the same number, and the shared parser says so.
    expect(await lineColumns(db, half.transactionId)).toEqual([
      ['1', GROUP, '200.000000'],
      ['2', null, '12.500000'],
    ]);
  });

  it('ingress-caps-qnt-and-ppu-at-18-integer-digits (numeric(24,6))', async () => {
    const db = await migratedDb();
    const base = aV2Sale();
    const withLine0 = (patch: Record<string, unknown>): FinaliseSaleInput => ({
      ...base,
      lines: [{ ...base.lines[0]!, ...patch }, base.lines[1]!],
    });
    const nineteen = '1'.repeat(19);
    for (const patch of [{ qnt: nineteen }, { ppu: nineteen }, { ppu: `${nineteen}.5` }]) {
      await expect(finaliseSale(db, deps(), withLine0(patch)), JSON.stringify(patch)).rejects.toMatchObject({
        name: 'FinaliseError',
        code: 'quantity-shape',
      });
    }
    // Eighteen digits is the column's own limit, so it passes the shape check (and then fails the
    // arithmetic, which is the next gate) — the cap is not tighter than the column.
    await expect(finaliseSale(db, deps(), withLine0({ qnt: '1'.repeat(18) }))).rejects.toMatchObject({
      code: 'ppu-mismatch',
    });
    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    expect(rows[0]?.n).toBe(0n);
    expect((await finaliseSale(db, deps(), base)).nr).toBe('1');
  });

  it('the I-4 read-back refuses a row whose schema_version is not its payload’s (D-430)', async () => {
    const db = await migratedDb();
    const sale = aV2Sale();
    const first = await finaliseSale(db, deps(), sale);
    // A retry before the tamper is the recorded one…
    expect((await finaliseSale(db, deps(), sale)).replayed).toBe(true);

    await asOwnerWithJournalTriggersDisabled(db, 'journal_event', (owner) =>
      owner.query('UPDATE journal_event SET schema_version = 1 WHERE event_id = $1', [first.eventId]),
    );
    // …and after it, the disagreement is refused rather than handed back as `replayed: true`.
    await expect(finaliseSale(db, deps(), sale)).rejects.toMatchObject({
      name: 'FinaliseError',
      code: 'schema-version-mismatch',
    });
  });

  it('replay refuses a row whose schema_version is not its payload’s (D-430)', async () => {
    const db = await migratedDb();
    await finaliseSale(db, deps(), aV2Sale());
    const recorded = await readReplayStream(db, ID.company);
    // A v2 payload under a row labelled 1 — the relabelling the AC-13 test below does, done halfway.
    const stream = recorded.map((event) => ({ ...event, schema_version: 1 }));

    const { app: target } = await freshTestDb();
    const refused = replayEvents(target, ID.company, stream);
    await expect(refused).rejects.toBeInstanceOf(ReplayError);
    await expect(refused).rejects.toMatchObject({ code: 'schema-version-mismatch' });
    const rows = await target.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    expect(rows[0]?.n).toBe(0n);
  });

  it('the-validator-closes-v1-and-admits-exactly-two-keys-in-v2', async () => {
    const db = await migratedDb();
    const v2 = (await finaliseSale(db, deps(), aV2Sale())).payload;
    const line = v2.lines[0]!;

    // Version 1 is CLOSED: the new keys are refused under it, by name.
    expect(() => assertTransactionPayloadV1({ ...v2, schemaVersion: 1 })).toThrow(
      /lines\[0\]\.artGroupId.*not part of transaction payload version 1/s,
    );
    // The `…V1` validator reads version 1 only; the unversioned one reads both.
    expect(() => assertTransactionPayloadV1(v2)).toThrow(/schemaVersion.*version 1 only/s);
    expect(assertTransactionPayload(v2)).toEqual(v2);
    expect(() => assertTransactionPayload({ ...v2, schemaVersion: 3 })).toThrow(
      /schemaVersion.*version 1 or 2 only/s,
    );
    // Version 2 admits exactly two new keys — nothing else rides along.
    expect(() =>
      assertTransactionPayload({ ...v2, lines: [{ ...line, costPrice: '1.00' }, v2.lines[1]] }),
    ).toThrow(/costPrice.*not part of transaction payload version 2/s);
    // Absence keeps its one spelling, and each value is held to its column's CHECK.
    for (const [key, bad] of [
      ['artGroupId', null],
      ['artGroupId', ''],
      ['artGroupId', 'G1'],
      ['ppu', null],
      ['ppu', 50],
      ['ppu', '-1'],
    ] as const) {
      expect(
        () => assertTransactionPayload({ ...v2, lines: [{ ...line, [key]: bad }, v2.lines[1]] }),
        `${key}=${JSON.stringify(bad)}`,
      ).toThrow(PayloadError);
    }
    // B-K6 (D-441): the payload validator holds `ppu` to the column's 18 integer digits too, so a
    // hand-built event is refused on read rather than only at INSERT. 18 digits is the last accepted.
    const withPpu = (ppu: string): unknown => ({ ...v2, lines: [{ ...line, ppu }, v2.lines[1]] });
    const eighteen = '9'.repeat(18);
    expect(() => assertTransactionPayload(withPpu(eighteen))).not.toThrow();
    expect(() => assertTransactionPayload(withPpu(`${eighteen}.999999`))).not.toThrow();
    for (const bad of [`1${eighteen}`, `1${eighteen}.5`, '1'.repeat(19)]) {
      expect(() => assertTransactionPayload(withPpu(bad)), bad).toThrow(/at most 18 digits/);
    }
  });

  it('v1-and-v2-render-the-same-bytes', async () => {
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aV2Sale());
    const v2 = result.payload;
    const v1 = {
      ...v2,
      schemaVersion: 1 as const,
      lines: (v2.lines as unknown as readonly Record<string, unknown>[]).map(
        ({ artGroupId: _g, ppu: _p, ...rest }) => rest,
      ),
    };

    const fromV2 = render(receiptSourceFromPayload(v2));
    const fromV1 = render(receiptSourceFromPayload(assertTransactionPayloadV1(v1)));
    expect(Buffer.from(fromV1.bytes)).toEqual(Buffer.from(fromV2.bytes));
    expect(fromV1.digest).toBe(fromV2.digest);
    expect(fromV2.digest).toBe(v2.receiptDigest);
    expect(Buffer.from(fromV2.bytes)).toEqual(Buffer.from(result.receipt!.bytes));
    // The renderer did not move: U-K6 is not a receipt change (PLAN §3 U-K6).
    expect(RENDERER_VERSION).toBe('text-40col-da-v2');
    expect(v2.receiptRendererVersion).toBe(RENDERER_VERSION);
  });

  it('a-v1-and-a-v2-sale-replay-byte-identically (AC-13)', async () => {
    const db: DbDriver = await migratedDb();
    const v1Sale = await finaliseSale(db, deps(), aSale({ eventId: eventId('c1') }));
    const v2Sale = await finaliseSale(
      db,
      deps(),
      aV2Sale({ eventId: eventId('c2'), occurredAt: new Date('2026-06-01T10:20:00.000Z') }),
    );

    // Capture everything from the source BEFORE the target store exists.
    const recorded = await readReplayStream(db, ID.company);
    expect(recorded).toHaveLength(2);
    const stream: JournalEventRow[] = recorded.map((event) => {
      if (event.event_id !== v1Sale.eventId) return event;
      const payload = { ...(event.payload as Record<string, unknown>), schemaVersion: 1 };
      // The closed v1 shape, exactly — the check that this IS a v1 event and not a relabelled v2.
      expect(assertTransactionPayloadV1(payload).schemaVersion).toBe(1);
      return { ...event, schema_version: 1, payload };
    });
    const sourceDump = await projectionDump(db, ID.company);
    const sourceLines = {
      v1: await lineColumns(db, v1Sale.transactionId),
      v2: await lineColumns(db, v2Sale.transactionId),
    };
    const sourceReceipts = await db.query<{ transaction_id: string; bytes: Uint8Array }>(
      'SELECT transaction_id, bytes FROM rendered_receipt ORDER BY transaction_id',
    );
    const master = await captureMaster(db);

    // A genuinely empty store — dropped and re-migrated — with the master data provisioned (§7 R-6).
    const { app: target } = await freshTestDb();
    await provisionMaster(target, master);

    // `replayEvents` re-renders every transaction and THROWS on a digest that differs from the
    // payload's (§7 R-5), so returning at all is the receipt half of "byte-identical".
    const result = await replayEvents(target, ID.company, stream);
    expect(result.transactions).toHaveLength(2);

    expect(await projectionDump(target, ID.company)).toBe(sourceDump);
    expect(await lineColumns(target, v1Sale.transactionId)).toEqual([['1', null, null]]);
    expect(await lineColumns(target, v2Sale.transactionId)).toEqual([
      ['1', GROUP, '50.000000'],
      ['2', null, '12.500000'],
    ]);
    expect(sourceLines).toEqual({
      v1: [['1', null, null]],
      v2: [['1', GROUP, '50.000000'], ['2', null, '12.500000']],
    });
    const replayedReceipts = await target.query<{ transaction_id: string; bytes: Uint8Array }>(
      'SELECT transaction_id, bytes FROM rendered_receipt ORDER BY transaction_id',
    );
    expect(replayedReceipts.map((r) => [r.transaction_id, Buffer.from(r.bytes).toString('hex')])).toEqual(
      sourceReceipts.map((r) => [r.transaction_id, Buffer.from(r.bytes).toString('hex')]),
    );
    // The v1 event went back in VERBATIM, version and all.
    const versions = await target.query<{ event_id: string; schema_version: number }>(
      'SELECT event_id, schema_version FROM journal_event ORDER BY event_id',
    );
    expect(versions.map((v) => [v.event_id, v.schema_version])).toEqual([
      [v1Sale.eventId, 1],
      [v2Sale.eventId, 2],
    ]);
  });
});

// ── §7 R-6's "provisioned identically", as `tests/core/correction-replay.test.ts` does it ──────────

const MASTER_TABLES = [
  'company',
  'location',
  'cash_register',
  'employee',
  'signing_key',
  'chain_segment',
] as const;

type Rows = readonly Record<string, unknown>[];

async function captureMaster(db: Db): Promise<Map<string, Rows>> {
  const out = new Map<string, Rows>();
  for (const table of MASTER_TABLES) {
    out.set(table, await db.query<Record<string, unknown>>(`SELECT * FROM ${table}`));
  }
  return out;
}

async function provisionMaster(db: Db, master: Map<string, Rows>): Promise<void> {
  for (const table of MASTER_TABLES) {
    for (const row of master.get(table) ?? []) {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys
          .map((_, index) => `$${String(index + 1)}`)
          .join(', ')})`,
        keys.map((key) => row[key]),
      );
    }
  }
}
