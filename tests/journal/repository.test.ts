/**
 * The journal repository — append and read, on both drivers (P-D2).
 *
 * What is being proven here is narrower than it looks. U-1 owns the *write path*, not finalisation
 * (U-4) and not the chain (U-2). So these tests assert three things and no more:
 *
 *   1. an append lands exactly the row it was given, with the contract's types intact across the
 *      driver boundary — `bigint` money, `trans_date`/`trans_time` as literal strings;
 *   2. a repeated append NO-OPS instead of raising, which is what `docs/CONTRACT.md` §3.4 says the
 *      `UNIQUE` constraint alone does *not* buy, and which AC-2 needs from every journal insert;
 *   3. an append inside a rolled-back transaction leaves nothing behind (P-D6).
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  append,
  appendTransaction,
  appendTransactionLine,
  appendTransactionPayment,
  readEventById,
  readEventsForReplay,
  readTransactionByEventId,
  readTransactionById,
  readTransactionLines,
  readTransactionPayments,
  readTransactionsByNr,
} from '../../src/journal/repository';
import { asConsecutiveNumber, asPaymentType, asTransId } from '../../src/contract/types';
import { aLine, aPayment, aTransaction, anEvent, closeAll, eventId, ID, migratedDb } from './helpers';

afterEach(closeAll);

describe('append(tx, event) — the write function of the U-1 contract', () => {
  it('lands the event and reads it back with its types intact', async () => {
    const db = await migratedDb();

    expect(await append(db, anEvent())).toEqual({ inserted: true });

    const row = await readEventById(db, eventId('a1'));
    expect(row?.event_id).toBe(eventId('a1'));
    expect(row?.event_type).toBe('sale.finalised');
    expect(row?.company_id).toBe(ID.company);
    expect(row?.payload).toEqual({ lines: 1 });
    expect(row?.schema_version).toBe(1);
    // `occurred_at` is a UTC instant and stays one across the driver boundary.
    expect(row?.occurred_at.toISOString()).toBe('2026-10-25T01:30:00.000Z');
    // `saft_predefined_basic_id` stays unpopulated (it POINTS at a `basics` row, O-20).
    // `saft_event_type` is NOT NULL since item 16 S-U-6 (F-9); `anEvent()` stores the event type
    // verbatim, as `finalise.ts` does.
    expect(row?.saft_predefined_basic_id).toBeNull();
    expect(row?.saft_event_type).toBe('sale.finalised');
  });

  it('refuses an event without saftEventType — a type error, and 23502 at the database (S-U-6, F-9)', async () => {
    const db = await migratedDb();
    const { saftEventType: _omitted, ...withoutIt } = anEvent({ eventId: eventId('a4') });
    const code = await append(
      db,
      // @ts-expect-error — S-U-6 / contract 1.11.0: `saftEventType` is required. If it ever becomes
      // optional again this directive is unused and `npm run typecheck` fails.
      withoutIt,
    ).then(
      () => undefined,
      (e: unknown) => String((e as { code?: unknown }).code),
    );
    expect(code).toBe('23502');
    expect(await readEventById(db, eventId('a4'))).toBeUndefined();
  });

  it('accepts a minimal event — the dimension columns beyond company are nullable', async () => {
    const db = await migratedDb();
    await append(db, {
      eventId: eventId('a2'),
      companyId: ID.company,
      eventType: 'system.clock_adjusted',
      occurredAt: new Date('2026-10-25T00:00:00.000Z'),
      payload: { offsetSeconds: -3600 },
      schemaVersion: 1,
      saftEventType: 'system.clock_adjusted',
    });

    const row = await readEventById(db, eventId('a2'));
    expect(row?.location_id).toBeNull();
    expect(row?.cash_register_id).toBeNull();
    expect(row?.employee_id).toBeNull();
  });

  it('carries the SAF-T columns as supplied', async () => {
    const db = await migratedDb();
    await append(
      db,
      anEvent({
        eventId: eventId('a3'),
        eventType: 'report.z_generated',
        saftPredefinedBasicId: '13009',
        saftEventType: 'DRAWOPEN',
      }),
    );

    const row = await readEventById(db, eventId('a3'));
    expect(row?.saft_predefined_basic_id).toBe('13009');
    expect(row?.saft_event_type).toBe('DRAWOPEN');
  });

  it('returns undefined rather than throwing for an event that is not there', async () => {
    const db = await migratedDb();
    expect(await readEventById(db, eventId('ff'))).toBeUndefined();
  });
});

describe('a repeated append no-ops instead of aborting the transaction (AC-2, §3.4)', () => {
  it('reports inserted:false on the second append and leaves one row', async () => {
    const db = await migratedDb();

    expect(await append(db, anEvent())).toEqual({ inserted: true });
    expect(await append(db, anEvent())).toEqual({ inserted: false });

    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    expect(rows[0]?.n).toBe(1n);
  });

  /**
   * Without `ON CONFLICT … DO NOTHING` this is what a second replay would do: raise a unique
   * violation and abort the whole enclosing transaction. `docs/CONTRACT.md` §3.4 calls the UNIQUE
   * constraint "necessary, not sufficient" for exactly this reason. Proven by replaying a whole
   * transaction inside one database transaction and asserting it commits.
   */
  it('lets a whole recorded transaction be replayed twice inside one Db transaction', async () => {
    const db = await migratedDb();

    const record = async (): Promise<void> => {
      await db.transaction(async (tx) => {
        await append(tx, anEvent());
        await appendTransaction(tx, aTransaction());
        await appendTransactionLine(tx, aLine());
        await appendTransactionPayment(tx, aPayment());
      });
    };

    await record();
    await expect(record()).resolves.toBeUndefined();

    for (const table of ['journal_event', 'journal_transaction', 'transaction_line', 'transaction_payment']) {
      const rows = await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${table}`);
      expect(rows[0]?.n, `${table} should hold exactly one row after two replays`).toBe(1n);
    }
  });

  it('keys the transaction conflict on event_id, which is what §3.4 makes the replay key', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());

    // A replay that minted a fresh row id must still collide — on the event, not on the id.
    const replayed = await appendTransaction(
      db,
      aTransaction({ id: eventId('d1'), nr: asConsecutiveNumber('2'), transId: asTransId(eventId('d1')) }),
    );
    expect(replayed).toEqual({ inserted: false });
  });

  it('keys the line conflict on (transaction_id, nr), the business key, not on the row id', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());
    await appendTransactionLine(db, aLine());

    expect(await appendTransactionLine(db, aLine({ id: eventId('b9') }))).toEqual({ inserted: false });
    expect(await readTransactionLines(db, eventId('a1'))).toHaveLength(1);
  });

  /**
   * ⚠️ ADDED AFTER A SURVIVING MUTANT (D-51). Replacing `line.description ?? null` in
   * `appendTransactionLine` with a bare `null` — the write path silently dropping R-03's statement
   * of the nature of the goods on the floor — **survived the entire suite**. Nothing round-tripped
   * the column through the repository: the AC-3 test writes its lines with raw SQL from
   * `tests/receipt/fixture.ts`, and every assertion here was about `nr` and idempotency.
   *
   * A column that J-02 and R-03 rest on, written by a function no test reads it back from, is
   * exactly the shape of gap this item keeps finding.
   */
  it('round-trips every column of a line through the repository, description included', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());
    await appendTransactionLine(db, aLine());

    const [row] = await readTransactionLines(db, eventId('a1'));
    expect(row).toBeDefined();
    // The nature of the goods, in words — not `art_id`, which is an opaque identifier.
    expect(row?.description).toBe('Kaffe, stor');
    expect(row?.art_id).toBe('COFFEE');
    expect(row?.nr).toBe('1');
    expect(row?.line_id).toBe('L1');
    expect(row?.line_type).toBe('article');
    expect(row?.line_amnt_in_minor).toBe(5000n);
    expect(row?.line_amnt_ex_minor).toBe(4000n);
    expect(row?.amnt_tp).toBe('C');
    expect(row?.qnt).toBe('1.000000');
    expect(row?.tax_rule).toEqual({ rate: 25, basis: 'standard' });
  });

  it('writes a NULL description when the caller supplies none, and does not invent one', async () => {
    // The negative control for the test above: without it, an implementation that hard-coded
    // "Kaffe, stor" would pass. It also pins `docs/CONTRACT.md` §3.6 — a NULL description means
    // `art_id` stands as R-03's summary, so the repository must not substitute anything.
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());
    await appendTransactionLine(db, aLine({ description: null }));

    const [row] = await readTransactionLines(db, eventId('a1'));
    expect(row?.description).toBeNull();
    expect(row?.art_id).toBe('COFFEE');
  });

  /**
   * The same gap, one table over: a payment appended through the repository must round-trip every
   * column it was given. `nr` in particular — it is the replay conflict key, and a write path that
   * silently dropped it would fail loudly on the NOT NULL, but one that wrote the WRONG value
   * would not.
   */
  it('round-trips every column of a payment through the repository', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());
    await appendTransactionPayment(
      db,
      aPayment({ nr: '2', curCode: 'EUR', exchRt: '7.460000', digitalPaymentRef: 'REF-9' }),
    );

    const [row] = await readTransactionPayments(db, eventId('a1'));
    expect(row?.nr).toBe('2');
    expect(row?.payment_type).toBe('101');
    expect(row?.saft_predefined_basic_id).toBe('12001');
    expect(row?.amount_minor).toBe(5000n);
    expect(row?.emp_id).toBe('1002');
    expect(row?.cur_code).toBe('EUR');
    expect(row?.exch_rt).toBe('7.460000');
    expect(row?.digital_payment_ref).toBe('REF-9');
  });

  /**
   * `journal_transaction`'s two new columns, for the same reason. `receipt_renderer_version` is the
   * one D-79 turns on: if the append dropped it the schema's pairing CHECK would catch a digest
   * with no version, but a transaction with NEITHER would sail through and `verifyStoredReceipt`
   * would answer `nothing-to-compare` for a document that has one.
   */
  it('round-trips the transaction columns migration 0002 added', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(
      db,
      aTransaction({
        trainingId: true,
        saftPredefinedBasicId: '11009',
        receiptDigest: 'b'.repeat(64),
        // ⚠️ DELIBERATELY NOT the current `RENDERER_VERSION`. A mutant that ignored this input and
        // wrote the module's own constant instead SURVIVED while this test used
        // `'text-40col-da-v1'` — and that mutant is the whole of D-76: a digest attributed to the
        // wrong version reports a genuine historical receipt as tampered.
        receiptRendererVersion: 'text-40col-da-v0-historic',
      }),
    );

    const row = await readTransactionById(db, eventId('a1'));
    expect(row?.training_id).toBe(true);
    expect(row?.saft_predefined_basic_id).toBe('11009');
    expect(row?.receipt_digest).toBe('b'.repeat(64));
    expect(row?.receipt_renderer_version).toBe('text-40col-da-v0-historic');
  });

  it('writes void_transaction as the caller stated it, true as well as false', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction({ voidTransaction: true }));
    expect((await readTransactionById(db, eventId('a1')))?.void_transaction).toBe(true);
  });

  /**
   * N-1 (review round 2, HIGH). `trainingId` used to be optional here and the write path did
   * `?? false`, so the journal claimed "not training" on the caller's behalf. The scenario: U-4
   * passes `trainingId: true` to `render` and omits it on append, and a training sale is journaled,
   * signed and exported as revenue with no alarm. `voidTransaction` had the identical shape — a void
   * journaled as a real sale — so it is held to the same rule.
   *
   * Both halves are asserted: the COMPILER refuses the omission (`@ts-expect-error` fails
   * `npm run typecheck` if the property ever becomes optional again), and the RUNTIME refuses it for
   * a caller that got past the compiler, writing nothing.
   */
  describe('the statutory Flags are required and never defaulted (N-1)', () => {
    const complete = aTransaction();
    const { trainingId: _training, ...withoutTraining } = complete;
    const { voidTransaction: _void, ...withoutVoid } = complete;

    it('refuses to compile an append that omits trainingId or voidTransaction', () => {
      // Type-level only; the calls are never executed.
      const typeCheck = (db: Parameters<typeof appendTransaction>[0]): unknown[] => [
        // @ts-expect-error — trainingId is required (N-1).
        appendTransaction(db, withoutTraining),
        // @ts-expect-error — voidTransaction is required (N-1).
        appendTransaction(db, withoutVoid),
      ];
      expect(typeof typeCheck).toBe('function');
    });

    it('THROWS at runtime when trainingId is omitted, and writes no row', async () => {
      const db = await migratedDb();
      await append(db, anEvent());
      await expect(appendTransaction(db, withoutTraining as never)).rejects.toThrow(
        /appendTransaction: trainingId must be a boolean, got undefined/,
      );
      expect(await readTransactionById(db, eventId('a1'))).toBeUndefined();
    });

    it('THROWS at runtime when voidTransaction is omitted, and writes no row', async () => {
      const db = await migratedDb();
      await append(db, anEvent());
      await expect(appendTransaction(db, withoutVoid as never)).rejects.toThrow(
        /appendTransaction: voidTransaction must be a boolean, got undefined/,
      );
      expect(await readTransactionById(db, eventId('a1'))).toBeUndefined();
    });

    it('THROWS on every non-boolean spelling rather than coercing it', async () => {
      const db = await migratedDb();
      await append(db, anEvent());
      for (const bad of [null, 'false', 'true', 0, 1, 'T-1']) {
        const shown = JSON.stringify(bad);
        await expect(
          appendTransaction(db, aTransaction({ trainingId: bad as never })),
          `trainingId ${shown}`,
        ).rejects.toThrow(/appendTransaction: trainingId must be a boolean/);
        await expect(
          appendTransaction(db, aTransaction({ voidTransaction: bad as never })),
          `voidTransaction ${shown}`,
        ).rejects.toThrow(/appendTransaction: voidTransaction must be a boolean/);
      }
      expect(await readTransactionById(db, eventId('a1'))).toBeUndefined();
    });
  });

  /**
   * ✅ THE TRIPWIRE FIRED, AND THIS IS ITS REPLACEMENT (D-21, migration `0002` §2).
   *
   * U-1 wrote a test here asserting the *hazard*: `transaction_payment` had no unique key other
   * than its primary key, so a replay minting a fresh `id` duplicated the tender and
   * `proj_tender_totals` reported 100.00 DKK cash against a 50.00 DKK sale. It was written to go
   * red the moment a business key landed, so that nobody could add one and leave the append keyed
   * on `id`. It went red; the append was tightened rather than the constraint relaxed.
   */
  it('keys the payment conflict on (transaction_id, nr), the business key, not on the row id', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());
    await appendTransactionPayment(db, aPayment());

    expect(await appendTransactionPayment(db, aPayment())).toEqual({ inserted: false });
    // The exact replay U-4 would perform: same tender, freshly minted uuid. It must NOT duplicate.
    expect(await appendTransactionPayment(db, aPayment({ id: eventId('c9') }))).toEqual({
      inserted: false,
    });
    expect(await readTransactionPayments(db, eventId('a1'))).toHaveLength(1);
  });

  /**
   * The other half of D-21, and the reason the key is `nr` rather than a content key: two
   * legitimate identical split tenders must stay TWO rows. A key of
   * `(transaction_id, payment_type, amount_minor)` would collapse 25.00 cash twice into one row and
   * UNDER-REPORT the takings — a SAF-T-exported J-21 figure, wrong in the other direction.
   */
  it('keeps two identical split tenders as two rows, because they differ only by nr', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());

    const half = { paymentType: asPaymentType('101'), amountMinor: 2500n } as const;
    expect(
      await appendTransactionPayment(db, aPayment({ id: eventId('c1'), nr: '1', ...half })),
    ).toEqual({ inserted: true });
    expect(
      await appendTransactionPayment(db, aPayment({ id: eventId('c2'), nr: '2', ...half })),
    ).toEqual({ inserted: true });

    const payments = await readTransactionPayments(db, eventId('a1'));
    expect(payments).toHaveLength(2);
    expect(payments.map((p) => p.amount_minor)).toEqual([2500n, 2500n]);
    expect(payments.map((p) => p.nr)).toEqual(['1', '2']);
  });

  /**
   * `readTransactionPayments` orders by `nr`, and this proves it is `nr` rather than `id` doing the
   * ordering: the tenders are appended with row ids whose ascending order is the REVERSE of their
   * `nr` order, so an `ORDER BY id` returns `['2', '1']` and only an `ORDER BY nr` returns
   * `['1', '2']`.
   */
  it('orders tenders by nr, and the row ids are arranged so ORDER BY id would disagree', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());

    await appendTransactionPayment(db, aPayment({ id: eventId('c9'), nr: '1' }));
    await appendTransactionPayment(db, aPayment({ id: eventId('c1'), nr: '2' }));

    const payments = await readTransactionPayments(db, eventId('a1'));
    expect(payments.map((p) => p.nr)).toEqual(['1', '2']);
    // The guard on the guard: if the ids were NOT in the opposite order, the test above would pass
    // against `ORDER BY id` too and would prove nothing.
    expect(payments.map((p) => p.id)).toEqual([eventId('c9'), eventId('c1')]);
    expect(eventId('c9') > eventId('c1')).toBe(true);
  });
});

describe('an append inside a rolled-back transaction leaves nothing behind (P-D6)', () => {
  it('rolls the event back with the caller transaction', async () => {
    const db = await migratedDb();

    await expect(
      db.transaction(async (tx) => {
        await append(tx, anEvent());
        throw new Error('finalisation failed');
      }),
    ).rejects.toThrow('finalisation failed');

    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    expect(rows[0]?.n).toBe(0n);
  });
});

describe('the contract types survive the driver boundary (C7, §3.3, §8.1)', () => {
  it('keeps money a bigint and the local rendering a literal string across the DST fallback', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());

    const row = await readTransactionByEventId(db, eventId('a1'));
    expect(typeof row?.trans_amnt_in_minor).toBe('bigint');
    expect(row?.trans_amnt_in_minor).toBe(5000n);
    expect(row?.trans_amnt_ex_minor).toBe(4000n);
    // 2026-10-25 02:30 Europe/Copenhagen is the ambiguous hour. It must come back verbatim, as a
    // string, on a UTC CI runner as well as locally.
    expect(row?.trans_date).toBe('2026-10-25');
    expect(row?.trans_time).toBe('02:30:00');
    expect(row?.previous_signature).toBe('0');
    expect(row?.void_transaction).toBe(false);
    expect(row?.receipt_digest).toBeNull();

    expect(await readTransactionById(db, eventId('a1'))).toEqual(row);
  });

  it('keeps qnt a string and tax_rule the rule as applied, on the line (AC-3, R-10)', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());
    await appendTransactionLine(db, aLine());

    const [line] = await readTransactionLines(db, eventId('a1'));
    expect(typeof line?.qnt).toBe('string');
    expect(line?.qnt).toBe('1.000000');
    expect(line?.tax_rule).toEqual({ rate: 25, basis: 'standard' });
    expect(typeof line?.line_amnt_in_minor).toBe('bigint');
  });

  it('keeps payment_type a pointer and exch_rt a string, per §4.2 and §4.3', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());
    await appendTransactionPayment(db, aPayment({ curCode: 'EUR', exchRt: '7.460000' }));

    const [payment] = await readTransactionPayments(db, eventId('a1'));
    // The supplier's own basicID. A 12001-12999 CHECK here would reject the authority's own file.
    expect(payment?.payment_type).toBe('101');
    expect(payment?.saft_predefined_basic_id).toBe('12001');
    expect(payment?.cur_code).toBe('EUR');
    expect(payment?.exch_rt).toBe('7.460000');
    expect(typeof payment?.amount_minor).toBe('bigint');
  });
});

describe('reads', () => {
  it('returns the event stream in a stable total order', async () => {
    const db = await migratedDb();
    // Deliberately appended out of order, and two share an instant so the tie-break is exercised.
    await append(db, anEvent({ eventId: eventId('a3'), occurredAt: new Date('2026-10-25T03:00:00Z') }));
    await append(db, anEvent({ eventId: eventId('a2'), occurredAt: new Date('2026-10-25T01:00:00Z') }));
    await append(db, anEvent({ eventId: eventId('a1'), occurredAt: new Date('2026-10-25T01:00:00Z') }));

    const stream = await readEventsForReplay(db, ID.company);
    expect(stream.map((row) => row.event_id)).toEqual([eventId('a1'), eventId('a2'), eventId('a3')]);

    // Deterministic: the same query twice gives byte-identical order, which is what AC-2 needs.
    expect((await readEventsForReplay(db, ID.company)).map((r) => r.event_id)).toEqual(
      stream.map((r) => r.event_id),
    );
  });

  it('scopes the stream to one company', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    expect(await readEventsForReplay(db, '018f6a00-0000-7000-8000-0000000000ff')).toEqual([]);
  });

  it('orders transactions by nr NUMERICALLY, whatever the insert order and the collation (D-91/D-92)', async () => {
    const db = await migratedDb();
    // Inserted out of order, and chosen so every plausible wrong sort disagrees: a text sort gives
    // 1, 10, 100, 11, 2, 9. The chain links follow insert order, which is irrelevant to this read.
    for (const [index, nr] of ['10', '2', '100', '1', '11', '9'].entries()) {
      const id = eventId(`e${index}`);
      await append(db, anEvent({ eventId: id }));
      await appendTransaction(
        db,
        aTransaction({
          id,
          eventId: id,
          nr: asConsecutiveNumber(nr),
          transId: asTransId(id),
          previousSignature: index === 0 ? '0' : `sig-${index - 1}`,
          signature: `sig-${index}`,
        }),
      );
    }

    expect((await readTransactionsByNr(db, ID.company)).map((row) => row.nr)).toEqual([
      '1', '2', '9', '10', '11', '100',
    ]);
  });

  /**
   * D-91. Line and payment order feeds the byte-deterministic receipt and replay (AC-2), and `nr` is
   * `text`, so `ORDER BY nr` put line 10 before line 2 — and could vary with the database collation.
   * 12 lines and 11 payments, so both sequences cross the one-digit/two-digit boundary more than
   * once, inserted in a fixed shuffle so the insert order cannot be what produces the right answer.
   */
  it('reads 12 lines and 11 payments back in numeric nr order, not text order (D-91)', async () => {
    const db = await migratedDb();
    await append(db, anEvent());
    await appendTransaction(db, aTransaction());

    const shuffledLines = ['7', '12', '1', '10', '3', '11', '2', '9', '5', '8', '4', '6'];
    const shuffledPayments = ['10', '3', '1', '11', '6', '2', '9', '4', '8', '5', '7'];
    for (const [i, nr] of shuffledLines.entries()) {
      await appendTransactionLine(db, aLine({ id: eventId(`b${i + 10}`), nr, lineId: `L${nr}` }));
    }
    for (const [i, nr] of shuffledPayments.entries()) {
      await appendTransactionPayment(db, aPayment({ id: eventId(`c${i + 10}`), nr }));
    }

    const numeric = (n: number): string[] => Array.from({ length: n }, (_, i) => String(i + 1));
    expect((await readTransactionLines(db, eventId('a1'))).map((r) => r.nr)).toEqual(numeric(12));
    expect((await readTransactionPayments(db, eventId('a1'))).map((r) => r.nr)).toEqual(numeric(11));
  });
});
