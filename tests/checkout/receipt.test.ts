/**
 * U-K3b — the receipt: snapshot immunity (AC-2), the receipt-obligation fields the renderer prints (AC-9),
 * and the reprint from the journal (`receipt()` reads the stored bytes, never re-renders).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { renameModifierOption, setOptionDelta } from '../../src/catalogue/modifiers';
import { setVariantPrice, setVariantVatOverride, updateProduct } from '../../src/catalogue/products';
import { getTillView } from '../../src/catalogue/till-view';
import { createCheckoutService } from '../../src/checkout/service';
import { assertTransactionPayload } from '../../src/core/events';
import { receiptSourceFromPayload } from '../../src/core/receipt-source';
import { receiptDigest, receiptText, render, RENDERER_VERSION } from '../../src/receipt/render';
import { readRenderedReceipt, verifyStoredReceipt } from '../../src/receipt/store';
import { closeAll, CVR, ID, LEG, SELLER_NAME } from '../core/finalise-fixture';
import { CTX, harness, OPERATOR_EMP_ID, type Harness } from './checkout-fixture';

let h: Harness;

beforeAll(async () => { h = await harness(); }, 120_000);
afterAll(closeAll);

describe(`U-K3b · receipt [${LEG}]`, () => {
  it('AC-9: a 3-line, 2-modifier sale prints date, seller name, CVR, each line with quantity, total, VAT block, tenders; no TRÆNING', async () => {
    const s = h.service();
    await s.addLine(h.line('Cappuccino', ['Havre']));
    await s.addLine(h.line('Flat white', ['Soja']));
    await s.addLine(h.line('Croissant', [], 2));
    const out = await s.finalise({ method: 'cash', givenMinor: 20_000n });
    const text = out.order.sale!.receiptText;
    const rows = text.split('\n');
    expect(rows).toContain('Dato        2026-06-01');                          // R-01
    expect(text).toContain(SELLER_NAME);                                       // R-02 (no address, D-420)
    expect(text).toContain(`CVR ${CVR}`);
    const items = ['Cappuccino', 'Havre', 'Flat white', 'Soja', 'Croissant'];  // R-03: description + quantity
    const qty = ['1', '1', '1', '1', '2'];
    items.forEach((d, i) => {
      const at = rows.indexOf(`${String(i + 1)}. ${d}`);
      expect(at).toBeGreaterThan(-1);
      expect(rows[at + 1]).toMatch(new RegExp(`^\\s+${qty[i]!} stk\\s`));
    });
    expect(text).toMatch(/TOTAL inkl\. moms \(DKK\)\s+146,00/);            // R-04
    expect(text).toMatch(/MOMS\nMoms 25%\n {2}Grundlag\s+116,80\n {2}Moms\s+29,20/); // R-05
    expect(text).toMatch(/BETALING\nKontant \(CASH\)\s+146,00/);          // the tender (renderer prints label + pointer)
    expect(text).not.toContain('TRÆNING');
    expect(rows).toContain(`Ekspedient  ${OPERATOR_EMP_ID}`);                       // the finalising operator's emp_id (U-A7a)
  });

  it('AC-2: after rename, price and VAT-class changes, the re-rendered bytes and digest equal the issued ones', async () => {
    const s = h.service();
    await s.addLine(h.line('Cappuccino', ['Havre'], 2));
    const out = await s.finalise({ method: 'card-manual', confirmation: 'approved' });
    const sale = out.order.sale!;
    const issued = (await readRenderedReceipt(h.db, sale.transactionId, RENDERER_VERSION))!;
    expect(receiptDigest(issued.bytes)).toBe(sale.receiptDigest);

    const line = out.order.lines[0]!;
    const optionId = line.options[0]!.optionId;
    await updateProduct(h.db, ID.company, line.productId, { name: 'Omdøbt kaffe', vatCode: '0' });
    await setVariantVatOverride(h.db, ID.company, line.variantId, '0');
    await setVariantPrice(h.db, ID.company, line.variantId, 9900n);
    await renameModifierOption(h.db, ID.company, optionId, 'Omdøbt mælk');
    await setOptionDelta(h.db, ID.company, optionId, 700n);
    const moved = (await getTillView(h.db, ID.company)).categories.flatMap((c) => c.products)
      .find((p) => p.productId === line.productId)!;
    expect(moved.variants[0]!.unitPriceInclMinor).toBe(9900n);
    expect(moved.variants[0]!.description).not.toBe('Cappuccino');

    const [event] = await h.db.query<{ payload: unknown }>('SELECT payload FROM journal_event WHERE event_id = $1', [sale.eventId]);
    const rerendered = render(receiptSourceFromPayload(assertTransactionPayload(event!.payload)));
    expect(Buffer.from(rerendered.bytes).equals(Buffer.from(issued.bytes))).toBe(true);
    expect(rerendered.digest).toBe(sale.receiptDigest);
    expect((await verifyStoredReceipt(h.db, sale.transactionId)).status).toBe('intact');
    // The reprint is the stored document, byte for byte, and deterministic.
    expect(await s.receipt(sale.transactionId)).toBe(receiptText(issued.bytes));
    expect(await h.service().receipt(sale.transactionId)).toBe(sale.receiptText);
    expect(sale.receiptText).toContain('Cappuccino');
    expect(sale.receiptText).not.toContain('Omdøbt');
  });

  it('receipt() answers undefined for an unknown transaction, and for one not of this company', async () => {
    const s = h.service();
    expect(await s.receipt('018f7b00-0004-7000-8000-0000000000ff')).toBeUndefined();
    const other = '018f7b00-0004-7000-8000-0000000000aa';
    await h.db.query("INSERT INTO company (id, cvr, name) VALUES ($1, '87654321', 'Andet firma')", [other]);
    const [some] = await h.db.query<{ id: string }>('SELECT id FROM journal_transaction LIMIT 1');
    const foreign = createCheckoutService(
      { db: h.db, finalise: undefined as never, clock: () => new Date(), payments: undefined as never, sessions: h.kit.registry, pepper: h.kit.pepper }, { ...CTX, companyId: other });
    expect(await foreign.receipt(some!.id)).toBeUndefined();
  });
});
