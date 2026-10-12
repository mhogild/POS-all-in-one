/**
 * U-K3b review fix (D-431 (4)) — a reprint reads the receipt at the renderer version the sale was ISSUED
 * with (`journal_transaction.receipt_renderer_version`), not at the current `RENDERER_VERSION`, so a
 * renderer bump orphans no issued receipt. Its own file because it mocks `render` for every sale in it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const OLDER = 'text-40col-da-v1';

// Core stores `rendered.rendererVersion`; the bytes are the real renderer's. Only the label is older.
vi.mock('../../src/receipt/render', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/receipt/render')>();
  return {
    ...actual,
    render: (input: Parameters<typeof actual.render>[0]) => ({ ...actual.render(input), rendererVersion: OLDER }),
  };
});

import { RENDERER_VERSION } from '../../src/receipt/render';
import { readRenderedReceipt } from '../../src/receipt/store';
import { closeAll, LEG } from '../core/finalise-fixture';
import { harness, type Harness } from './checkout-fixture';

let h: Harness;

beforeAll(async () => { h = await harness(); }, 120_000);
afterAll(closeAll);

describe(`U-K3b · reprint at the issued renderer version [${LEG}]`, () => {
  it('a receipt stored at an older version string still reprints, byte for byte', async () => {
    expect(RENDERER_VERSION).not.toBe(OLDER);
    const s = h.service();
    await s.addLine(h.line('Croissant'));
    const sale = (await s.finalise({ method: 'card-manual', confirmation: 'approved' })).order.sale!;

    const [row] = await h.db.query<{ receipt_renderer_version: string }>(
      'SELECT receipt_renderer_version FROM journal_transaction WHERE id = $1', [sale.transactionId]);
    expect(row!.receipt_renderer_version).toBe(OLDER);
    expect(await readRenderedReceipt(h.db, sale.transactionId, RENDERER_VERSION)).toBeUndefined();

    expect(await s.receipt(sale.transactionId)).toBe(sale.receiptText);
    expect(await h.service().receipt(sale.transactionId)).toBe(sale.receiptText);
    expect(sale.receiptText).toContain('Croissant');
  });
});
