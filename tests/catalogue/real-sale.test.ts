/**
 * U-C4 — AC-14 (amended, D-160, D-166): the till view feeds a REAL sale.
 *
 * Seed Café Prøve; script T1 (Chai latte 42,00 + the reusable Mælk group, 1/1) through the service;
 * read the till view; build sale lines the way item 4 will — one line per variant, then ONE LINE PER
 * SELECTED OPTION right after its parent, with `qnt` = the parent's, `lineAmntIn` = delta × qnt and
 * the VARIANT's `taxRule` — for Cappuccino + Sødmælk (Mælk is 1/1, so a choice is required, and
 * Sødmælk is the 0,00 line) and Chai latte + Havre. Every selection passes `validateModifierSelection`
 * first. Then the REAL `finaliseSale` (U-4b's path, `tests/core/finalise-fixture.ts`, read-only):
 * signed, numbered, journalled and rendered. Then edit a price and archive a product, and re-render
 * the STORED sale from its journal payload: byte-identical (C7). The receipt never re-reads the
 * catalogue.
 *
 * Runs on whichever driver `DATABASE_URL` selects. On the Postgres leg it runs as `pos_app`, and it is
 * the Postgres proof of R-1/R-6 (option lines, a zero-amount line) that PLAN §0 schedules here.
 * `lineType`, `lineId` and `nr` are item 4's to decide (D-155); the values below are this test's.
 *
 * U-C7 (RECONCILE-PROTO AC-30, D-381): the line helper builds an option line's description from
 * `option.receiptName`, the ONLY source item 4 may use; and a second case sells a removal option
 * ("Uden Løg"), renames it, and proves the stored receipt does not move.
 */
import { afterAll, describe, expect, it } from 'vitest';

import { listCategories } from '../../src/catalogue/categories';
import { attachModifierGroup, listModifierGroups, renameModifierOption } from '../../src/catalogue/modifiers';
import { addAxis, archiveProduct, createProduct, getProduct, setVariantPrice, setVariantSku } from '../../src/catalogue/products';
import { seedCafeProve } from '../../src/catalogue/seed';
import { validateModifierSelection } from '../../src/catalogue/selection';
import { getTillView } from '../../src/catalogue/till-view';
import type { TillOption, TillProduct, TillVariant, TillView } from '../../src/catalogue/types';
import { asTransId, type MinorUnits } from '../../src/contract/types';
import { assertTransactionPayload } from '../../src/core/events';
import { finaliseSale, type FinaliseLineInput } from '../../src/core/finalise';
import { receiptSourceFromPayload } from '../../src/core/receipt-source';
import { readRenderedReceipt, verifyStoredReceipt } from '../../src/receipt/store';
import { receiptText, render, RENDERER_VERSION } from '../../src/receipt/render';
import type { Db } from '../../src/db/port';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb } from '../core/finalise-fixture';

afterAll(closeAll);

const QNT = '1.000000';

function product(view: TillView, name: string): TillProduct {
  const p = view.categories.flatMap((c) => c.products).find((x) => x.name === name);
  if (p === undefined) throw new Error(`${name} is not in the till view`);
  return p;
}

/** Ex-VAT at line level from the inclusive amount (CONTRACT §7.11), 25 % only, exact for these prices. */
function exVat(inclMinor: MinorUnits, rateBasisPoints: string): MinorUnits {
  const r = BigInt(rateBasisPoints);
  const scaled = inclMinor * 10_000n;
  const divisor = 10_000n + r;
  return (scaled + divisor / 2n) / divisor;
}

/**
 * Everything the journal holds for one sale, as comparable text: every `transaction_line` column, the
 * `journal_transaction` row, and the `journal_event` payload (which carries the line descriptions;
 * `transaction_line` has no description column). bigint, Date and bytea become strings.
 */
async function journalSnapshot(db: Db, transactionId: string, eventId: string, lineCount = 4): Promise<string> {
  const lines = await db.query('SELECT * FROM transaction_line WHERE transaction_id = $1 ORDER BY nr::integer', [transactionId]);
  const header = await db.query('SELECT * FROM journal_transaction WHERE id = $1', [transactionId]);
  const event = await db.query('SELECT payload FROM journal_event WHERE event_id = $1', [eventId]);
  expect(lines).toHaveLength(lineCount);
  expect(header).toHaveLength(1);
  return JSON.stringify({ lines, header, event }, (_key, value: unknown) =>
    typeof value === 'bigint' ? `${value}n` : value instanceof Uint8Array ? Buffer.from(value).toString('hex') : value,
  );
}

interface Pick { readonly variant: TillVariant; readonly options: readonly TillOption[] }

/** D-160: the variant's line, then one line per chosen option, each with the variant's rule. */
function linesFor(picks: readonly Pick[]): FinaliseLineInput[] {
  const lines: FinaliseLineInput[] = [];
  for (const { variant, options } of picks) {
    const push = (artId: string, description: string, inclMinor: MinorUnits): void => {
      const n = String(lines.length + 1);
      lines.push({
        nr: n,
        lineId: `L${n}`,
        lineType: 'article',
        description,
        lineAmntInMinor: inclMinor,
        lineAmntExMinor: exVat(inclMinor, variant.taxRule.rateBasisPoints),
        qnt: QNT,
        artId,
        taxRule: variant.taxRule,
      });
    };
    push(variant.artId, variant.description, variant.unitPriceInclMinor * 1n);
    // receiptName is the only text item 4 may copy onto an option line (D-381): never name or shortLabel.
    for (const option of options) push(option.artId, option.receiptName, option.deltaInclMinor * 1n); // delta × qnt (1)
  }
  return lines;
}

/** Validates the chosen options against EVERY group attached to the product, as item 4 must. */
function choose(p: TillProduct, chosenNames: Readonly<Record<string, readonly string[]>>): Pick {
  const picked: TillOption[] = [];
  for (const group of p.modifierGroups) {
    const names = chosenNames[group.name] ?? [];
    const ids = names.map((name) => {
      const option = group.options.find((o) => o.name === name);
      if (option === undefined) throw new Error(`${name} is not an option of ${group.name}`);
      return option.optionId;
    });
    expect(validateModifierSelection(group, ids)).toEqual({ ok: true });
    picked.push(...group.options.filter((o) => ids.includes(o.optionId)));
  }
  expect(p.variants).toHaveLength(1);
  return { variant: p.variants[0]!, options: picked };
}

describe(`AC-14 · the till view feeds a real finaliseSale (${LEG})`, () => {
  it('Cappuccino + Sødmælk (0,00) and Chai latte + Havre finalise, render, and re-render byte-identically after a price edit and an archive', async () => {
    const db = await migratedDb();
    expect(await seedCafeProve(db, ID.company)).toEqual({ loaded: true });

    // T1 through the service: Chai latte 42,00 under Varme drikke with the reusable Mælk group.
    const hot = (await listCategories(db, ID.company)).find((c) => c.name === 'Varme drikke')!;
    const maelk = (await listModifierGroups(db, ID.company)).find((g) => g.name === 'Mælk')!;
    const chai = await createProduct(db, ID.company, { categoryId: hot.id, name: 'Chai latte', priceInclMinor: 4200n });
    await attachModifierGroup(db, ID.company, chai.productId, maelk.id);

    const view = await getTillView(db, ID.company);
    const cappuccino = product(view, 'Cappuccino');
    const chaiLatte = product(view, 'Chai latte');

    // Mælk is 1/1: no choice is refused before anything is built.
    const maelkGroup = cappuccino.modifierGroups.find((g) => g.name === 'Mælk')!;
    expect(validateModifierSelection(maelkGroup, [])).toMatchObject({ ok: false, code: 'BELOW_MIN' });

    const lines = linesFor([
      choose(cappuccino, { Mælk: ['Sødmælk'] }),
      choose(chaiLatte, { Mælk: ['Havre'] }),
    ]);
    expect(lines.map((l) => [l.description, l.lineAmntInMinor, l.lineAmntExMinor])).toEqual([
      ['Cappuccino', 3800n, 3040n],
      ['Sødmælk', 0n, 0n],
      ['Chai latte', 4200n, 3360n],
      ['Havre', 500n, 400n],
    ]);
    // Option lines carry the option's own artID and the SOLD VARIANT's rule (D-157).
    expect(lines[1]?.artId).toMatch(/^M[0-9a-f]{32}$/);
    expect(lines[1]?.taxRule).toEqual(cappuccino.variants[0]?.taxRule);
    expect(lines[3]?.taxRule).toEqual(chaiLatte.variants[0]?.taxRule);

    const totalIn = lines.reduce((sum, l) => sum + l.lineAmntInMinor, 0n);
    const totalEx = lines.reduce((sum, l) => sum + l.lineAmntExMinor, 0n);
    const base = aSale();
    const id = eventId('c4a14');
    const result = await finaliseSale(db, deps(), aSale({
      eventId: id,
      transId: asTransId(String(id)),
      transAmntInMinor: totalIn,
      transAmntExMinor: totalEx,
      lines,
      payments: [{ ...base.payments[0]!, amountMinor: totalIn }],
    }));
    expect(result.replayed).toBe(false);
    expect(result.receipt).toBeDefined();
    const issued = result.receipt!;
    const text = receiptText(issued.bytes);
    // The verifier reads this (PLAN §3 U-C4 smoke).
    console.log(`--- AC-14 receipt (${LEG}) ---\n${text}\n--- end receipt ---`);
    for (const expected of ['Cappuccino', 'Chai latte', 'Havre', '38,00', '42,00', '5,00', '85,00', 'Moms 25%']) {
      expect(text).toContain(expected);
    }
    // The 0,00 option line itself (D-160): item 2's own receipt block, whose one amount is 0,00.
    const rows = text.split('\n');
    const from = rows.indexOf('2. Sødmælk');
    expect(from).toBeGreaterThan(-1);
    const to = rows.findIndex((row, i) => i > from && /^\d+\. /.test(row));
    const block = rows.slice(from + 1, to === -1 ? undefined : to);
    const amounts = block.filter((row) => /\d+,\d{2}/.test(row));
    expect(amounts).toHaveLength(1);
    expect(amounts[0]).toMatch(/\s0,00$/);
    expect(result.payload.lines[1]).toMatchObject({ nr: '2', description: 'Sødmælk', lineAmntInMinor: '0', lineAmntExMinor: '0' });

    const journalBefore = await journalSnapshot(db, result.transactionId, result.eventId);

    // Edit the price and archive the product. The till view moves; the stored sale must not.
    await setVariantPrice(db, ID.company, cappuccino.variants[0]!.variantId, 4000n);
    await archiveProduct(db, ID.company, chai.productId);
    const after = await getTillView(db, ID.company);
    expect(product(after, 'Cappuccino').variants[0]?.unitPriceInclMinor).toBe(4000n);
    expect(after.categories.flatMap((c) => c.products).some((p) => p.name === 'Chai latte')).toBe(false);

    const [event] = await db.query<{ payload: unknown }>('SELECT payload FROM journal_event WHERE event_id = $1', [result.eventId]);
    const payload = assertTransactionPayload(event?.payload);
    const rerendered = render(receiptSourceFromPayload(payload));
    expect(Buffer.from(rerendered.bytes).equals(Buffer.from(issued.bytes))).toBe(true);
    expect(rerendered.digest).toBe(issued.digest);
    expect(receiptText(rerendered.bytes)).not.toContain('40,00');

    const stored = await readRenderedReceipt(db, result.transactionId, RENDERER_VERSION);
    expect(stored).toBeDefined();
    expect(Buffer.from(stored!.bytes).equals(Buffer.from(issued.bytes))).toBe(true);
    expect((await verifyStoredReceipt(db, result.transactionId)).status).toBe('intact');

    // The journal recorded the four lines as sold, 0,00 line included (R-1/R-6).
    const sold = await db.query<{ nr: string; art_id: string; line_amnt_in_minor: bigint }>(
      `SELECT nr, art_id, line_amnt_in_minor FROM transaction_line
        WHERE transaction_id = $1 ORDER BY nr::integer`,
      [result.transactionId],
    );
    expect(sold.map((l) => [l.nr, l.line_amnt_in_minor, l.art_id])).toEqual(
      lines.map((l) => [l.nr, l.lineAmntInMinor, l.artId]),
    );
    expect(payload.lines.map((l) => l.description)).toEqual(lines.map((l) => l.description));
    // F-3: the stored sale itself (every line column, the header, the payload) is untouched by the
    // price edit and the archive.
    expect(await journalSnapshot(db, result.transactionId, result.eventId)).toBe(journalBefore);
  });

  it('AC-30: Sandwich med kylling + Uden Løg finalises with "Uden Løg" on the receipt and in the payload; a rename moves the till view, not the stored receipt', async () => {
    const db = await migratedDb();
    expect(await seedCafeProve(db, ID.company)).toEqual({ loaded: true });

    const view = await getTillView(db, ID.company);
    const sandwich = product(view, 'Sandwich med kylling');
    const udenGroup = sandwich.modifierGroups.find((g) => g.name === 'Uden')!;
    expect(udenGroup.presentation).toBe('removal');
    const log = udenGroup.options.find((o) => o.name === 'Løg')!;
    expect(log.receiptName).toBe('Uden Løg');

    const lines = linesFor([choose(sandwich, { Uden: ['Løg'] })]);
    expect(lines.map((l) => [l.description, l.lineAmntInMinor])).toEqual([
      ['Sandwich med kylling', 8500n],
      ['Uden Løg', 0n],
    ]);
    expect(lines[1]?.artId).toBe(log.artId);

    const totalIn = lines.reduce((sum, l) => sum + l.lineAmntInMinor, 0n);
    const totalEx = lines.reduce((sum, l) => sum + l.lineAmntExMinor, 0n);
    const base = aSale();
    const id = eventId('c7a30');
    const result = await finaliseSale(db, deps(), aSale({
      eventId: id,
      transId: asTransId(String(id)),
      transAmntInMinor: totalIn,
      transAmntExMinor: totalEx,
      lines,
      payments: [{ ...base.payments[0]!, amountMinor: totalIn }],
    }));
    expect(result.replayed).toBe(false);
    const issued = result.receipt!;
    const text = receiptText(issued.bytes);
    console.log(`--- AC-30 receipt (${LEG}) ---
${text}
--- end receipt ---`);

    // BEFORE any change: the removal text is on the issued receipt and in the payload line.
    expect(text).toContain('Uden Løg');
    expect(result.payload.lines[1]).toMatchObject({ nr: '2', description: 'Uden Løg', lineAmntInMinor: '0' });
    const journalBefore = await journalSnapshot(db, result.transactionId, result.eventId, 2);

    // Rename Løg → Rødløg. The till view moves...
    await renameModifierOption(db, ID.company, log.optionId, 'Rødløg');
    const after = product(await getTillView(db, ID.company), 'Sandwich med kylling');
    expect(after.modifierGroups.find((g) => g.name === 'Uden')?.options.map((o) => o.receiptName)).toEqual(['Uden Rødløg', 'Uden Tomat']);

    // ...the stored sale does not: byte-identical re-render, intact stored receipt, unchanged journal.
    const [event] = await db.query<{ payload: unknown }>('SELECT payload FROM journal_event WHERE event_id = $1', [result.eventId]);
    const payload = assertTransactionPayload(event?.payload);
    expect(payload.lines[1]?.description).toBe('Uden Løg');
    const rerendered = render(receiptSourceFromPayload(payload));
    expect(Buffer.from(rerendered.bytes).equals(Buffer.from(issued.bytes))).toBe(true);
    expect(receiptText(rerendered.bytes)).not.toContain('Rødløg');
    const stored = await readRenderedReceipt(db, result.transactionId, RENDERER_VERSION);
    expect(Buffer.from(stored!.bytes).equals(Buffer.from(issued.bytes))).toBe(true);
    expect((await verifyStoredReceipt(db, result.transactionId)).status).toBe('intact');
    expect(await journalSnapshot(db, result.transactionId, result.eventId, 2)).toBe(journalBefore);
  });
});

describe(`size × colour retail grid: one combination is sold as itself (${LEG}, D-89)`, () => {
  it('a T-shirt in M, hvid sells with that variant\'s own article id, price and text; the SKU stays out of the journal', async () => {
    const db = await migratedDb();
    await seedCafeProve(db, ID.company);
    const category = (await listCategories(db, ID.company))[0]!;
    const tee = await createProduct(db, ID.company, { categoryId: category.id, name: 'T-shirt', priceInclMinor: 19900n });
    await addAxis(db, ID.company, tee.productId, { name: 'Størrelse', values: ['S', 'M', 'L'] });
    await addAxis(db, ID.company, tee.productId, { name: 'Farve', values: ['sort', 'hvid'] });

    const pick = (view: TillView): TillVariant => {
      const p = product(view, 'T-shirt');
      const ids = ['M', 'hvid'].map((name) => p.axes.flatMap((a) => a.values).find((v) => v.name === name)!.valueId);
      const match = p.variants.filter((v) => ids.every((id) => v.axisValueIds.includes(id)));
      expect(p.variants).toHaveLength(6);
      expect(match).toHaveLength(1);
      return match[0]!;
    };
    const chosen = pick(await getTillView(db, ID.company));
    await setVariantPrice(db, ID.company, chosen.variantId, 17900n);
    await setVariantSku(db, ID.company, chosen.variantId, 'TS-M-HVID');
    const variant = pick(await getTillView(db, ID.company));
    const row = (await getProduct(db, ID.company, tee.productId)).variants.find((v) => v.id === variant.variantId);
    expect(row).toMatchObject({ artId: variant.artId, sku: 'TS-M-HVID', priceInclMinor: 17900n });

    const lines = linesFor([{ variant, options: [] }]);
    const base = aSale();
    const id = eventId('c4a89');
    const result = await finaliseSale(db, deps(), aSale({
      eventId: id,
      transId: asTransId(String(id)),
      transAmntInMinor: lines[0]!.lineAmntInMinor,
      transAmntExMinor: lines[0]!.lineAmntExMinor,
      lines,
      payments: [{ ...base.payments[0]!, amountMinor: lines[0]!.lineAmntInMinor }],
    }));
    const text = receiptText(result.receipt!.bytes);
    expect(text).toContain('T-shirt, M, hvid');
    expect(text).toContain('179,00');
    const journal = await journalSnapshot(db, result.transactionId, result.eventId, 1);
    expect(journal).toContain(variant.artId);
    expect(journal).not.toContain('TS-M-HVID');
  });
});
