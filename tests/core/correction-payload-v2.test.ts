/**
 * **B-K6 pin · a real `recordCorrection` writes payload version 2 with NULL `art_group_id`/`ppu`.**
 *
 * CONTRACT §7.16 says a correction line carries no `artGroupId` and no `ppu` (D-430 (8)). That held
 * "by construction" but nothing pinned it: `tests/core/payload-v2.test.ts` finalises sales only.
 * Here the ORIGINAL sale carries both on its lines, so a correction that copied its source would
 * show up as a non-NULL column or a payload key. Both correction kinds are covered. Through the
 * public API only (`finaliseSale`, `recordCorrection`), as `correction-fixture.ts` requires.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { EventId } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import type { FinaliseSaleInput } from '../../src/core/finalise';
import { readTransactionLines } from '../../src/journal/repository';

import { STANDARD_RATE, aSale } from './finalise-fixture';
import {
  aFullCancellation,
  aPartialRefund,
  closeAll,
  correct,
  eventId,
  migratedDb,
  sell,
} from './correction-fixture';

let db: DbDriver;

beforeEach(async () => {
  db = await migratedDb();
});

afterAll(async () => {
  await closeAll();
});

const GROUP = `G${'0123456789abcdef'.repeat(2)}`;

/** 2 x 50,00 kr (variant line, with group + ppu) and 2 x 12,50 kr (option line, ppu only) = 125,00 kr. */
function aV2Sale(id: EventId): FinaliseSaleInput {
  return aSale({
    eventId: id,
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
        artGroupId: null,
        ppu: '12.500000',
      },
    ],
  });
}

async function storedVersion(id: EventId): Promise<number | undefined> {
  const rows = await db.query<{ schema_version: number }>(
    'SELECT schema_version FROM journal_event WHERE event_id = $1',
    [String(id)],
  );
  return rows[0]?.schema_version;
}

function lineKeys(payload: { readonly lines: readonly unknown[] }): string[] {
  return payload.lines.flatMap((line) => Object.keys(line as Record<string, unknown>));
}

describe('B-K6 · a correction writes schema_version 2 and carries no artGroupId/ppu', () => {
  it('the-control-sale-itself-carries-both-columns', async () => {
    const sale = await sell(db, aV2Sale(eventId('c1')));
    const lines = await readTransactionLines(db, sale.transactionId);
    expect(lines.map((l) => [l.nr, l.art_group_id, l.ppu])).toEqual([
      ['1', GROUP, '50.000000'],
      ['2', null, '12.500000'],
    ]);
  });

  it('a-full-cancellation-writes-version-2-with-null-columns-and-no-payload-keys', async () => {
    const sale = await sell(db, aV2Sale(eventId('c2')));
    const id = eventId('c3');
    const result = await correct(db, aFullCancellation(sale, id));

    expect(await storedVersion(id)).toBe(2);
    expect(result.payload.schemaVersion).toBe(2);
    const lines = await readTransactionLines(db, result.transactionId);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.art_group_id, `line ${line.nr} art_group_id`).toBeNull();
      expect(line.ppu, `line ${line.nr} ppu`).toBeNull();
    }
    expect(lineKeys(result.payload)).not.toContain('artGroupId');
    expect(lineKeys(result.payload)).not.toContain('ppu');
  });

  it('a-partial-refund-writes-version-2-with-null-columns-and-no-payload-keys', async () => {
    const sale = await sell(db, aV2Sale(eventId('c4')));
    const id = eventId('c5');
    const result = await correct(
      db,
      aPartialRefund(sale, id, [{ lineId: 'L1', inMinor: 5_000n, exMinor: 4_000n, qnt: '1.000000' }]),
    );

    expect(await storedVersion(id)).toBe(2);
    const lines = await readTransactionLines(db, result.transactionId);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.art_group_id).toBeNull();
    expect(lines[0]?.ppu).toBeNull();
    expect(lineKeys(result.payload)).not.toContain('artGroupId');
    expect(lineKeys(result.payload)).not.toContain('ppu');
  });
});
