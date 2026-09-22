/**
 * D-91 / D-92 — the SQL read and the renderer order lines and tenders THE SAME WAY.
 *
 * Two orderings exist for the same data: `ORDER BY char_length(nr), nr COLLATE "C"` in
 * `src/journal/repository.ts`, and `compareNr` in `src/receipt/render.ts`. If they ever disagree,
 * a receipt re-derived from the journal lists its lines or tenders in a different order from the
 * rows a replay reads — and a byte-deterministic receipt (AC-2) cannot survive that.
 *
 * So this writes one shuffled 12-line / 11-tender transaction through the real schema, reads it
 * back through the REAL repository reads, renders the same value object, and asserts both orders
 * are the numeric order. Runs on both legs: PGlite locally, Postgres 17 in CI, where the default
 * collation is not `C` — which is where a collation-dependent read would diverge.
 *
 * The content is chosen so a content sort and a text sort each give a DIFFERENT wrong answer: every
 * tender has the same `paymentType` and an amount that falls as `nr` rises, so content order is
 * 11..1; text order is 1, 10, 11, 2, ….
 */
import { afterEach, describe, expect, it } from 'vitest';
import { readTransactionLines, readTransactionPayments } from '../../src/journal/repository';
import { receiptText, render, type ReceiptSource } from '../../src/receipt/render';
import {
  appendLines,
  appendPayments,
  appendTransaction,
  closeDbs,
  line,
  migratedDb,
  payment,
  seed,
  source,
} from './fixture';

afterEach(closeDbs);

const LINE_SHUFFLE = ['7', '12', '1', '10', '3', '11', '2', '9', '5', '8', '4', '6'];
const TENDER_SHUFFLE = ['10', '3', '1', '11', '6', '2', '9', '4', '8', '5', '7'];

/** Distinct marker text per `nr`. The trailing `x` stops `Vare-1-x` being a substring of `Vare-10-x`. */
const lineMark = (nr: string): string => `Vare-${nr}-x`;
const tenderMark = (nr: string): string => `Tender-${nr}-x`;

/** The `nr`s of `marks`, in the order their marker first appears in the rendered text. */
function renderedOrder(text: string, nrs: readonly string[], mark: (nr: string) => string): string[] {
  const at = (nr: string): number => {
    const index = text.indexOf(mark(nr));
    expect(index, `${mark(nr)} must be printed`).toBeGreaterThanOrEqual(0);
    return index;
  };
  return [...nrs].sort((a, b) => at(a) - at(b));
}

describe('D-91/D-92 — SQL read order and render order agree, and both are numeric', () => {
  it('a shuffled 12-line / 11-tender transaction reads back and renders in the same numeric order', async () => {
    const db = await migratedDb();
    await seed(db);

    const issued: ReceiptSource = source({
      lines: LINE_SHUFFLE.map((nr) =>
        line({ nr, lineId: `L${nr}`, description: lineMark(nr), lineAmntInMinor: 100n, lineAmntExMinor: 80n }),
      ),
      payments: TENDER_SHUFFLE.map((nr) =>
        payment({ nr, label: tenderMark(nr), amountMinor: BigInt(100 * (20 - Number(nr))) }),
      ),
    });
    const rendered = render(issued);
    const { transactionId } = await appendTransaction(db, {
      suffix: '91',
      digest: rendered.digest,
      source: issued,
    });
    await appendLines(db, transactionId, issued.lines);
    await appendPayments(db, transactionId, issued.payments);

    const numeric = (n: number): string[] => Array.from({ length: n }, (_, i) => String(i + 1));

    const sqlLines = (await readTransactionLines(db, transactionId)).map((r) => r.nr);
    const sqlTenders = (await readTransactionPayments(db, transactionId)).map((r) => r.nr);
    const text = receiptText(rendered.bytes);
    const renderLines = renderedOrder(text, LINE_SHUFFLE, lineMark);
    const renderTenders = renderedOrder(text, TENDER_SHUFFLE, tenderMark);

    // The agreement itself — the claim this file exists for.
    expect(renderLines, 'render and SQL disagree on line order').toEqual(sqlLines);
    expect(renderTenders, 'render and SQL disagree on tender order').toEqual(sqlTenders);
    // …and the order they agree on is the right one, so two identical wrong orders cannot pass.
    expect(sqlLines).toEqual(numeric(12));
    expect(sqlTenders).toEqual(numeric(11));
  });
});
