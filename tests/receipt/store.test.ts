/**
 * U-5's persistence gate — PLAN.md §6 U-5's second and fourth verifications:
 * "the stored document is retrievable and printable on demand" and
 * "the stored `receipt_digest` matches a fresh render".
 *
 * Runs against whichever driver `DATABASE_URL` selects (P-D2): PGlite locally, real Postgres 17 in
 * CI. `bytea` is the one column type whose JavaScript representation differs between the two —
 * `Buffer` on `pg`, `Uint8Array` on PGlite (CONTRACT §8.1) — so the round-trip assertions below are
 * doing real work on the Postgres leg that they cannot do locally.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/port';
import { receiptDigest, receiptText, render, RENDERER_VERSION } from '../../src/receipt/render';
import {
  appendRenderedReceipt,
  readReceiptDigest,
  readRenderedReceipt,
  readRenderedReceipts,
  verifyStoredReceipt,
} from '../../src/receipt/store';
import * as store from '../../src/receipt/store';
import { appendTransaction, closeDbs, migratedDb, seed, source } from './fixture';
import { asOwnerWithJournalTriggersDisabled } from '../support/journal-tamper';

afterEach(closeDbs);

const RECEIPT_ID = '018f5f6e-0005-7000-8000-00000000c001';

describe('rendered_receipt — retrievable and printable on demand (§ 22, § 64 nr. 10–11)', () => {
  it('stores the document at finalisation and reads back the identical bytes', async () => {
    const db = await migratedDb();
    await seed(db);

    // The D-14 ordering, in miniature: render FIRST (on a signed, unpersisted transaction), then
    // append the journal row WITH the digest, then append the document.
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: '1',
      digest: rendered.digest,
      source: src,
    });
    const { inserted } = await appendRenderedReceipt(db, {
      id: RECEIPT_ID,
      transactionId,
      rendered,
    });
    expect(inserted).toBe(true);

    const stored = await readRenderedReceipt(db, transactionId, RENDERER_VERSION);
    expect(stored).toBeDefined();
    // Byte-for-byte, not "looks similar". This is the claim the whole unit rests on.
    expect(stored?.bytes).toEqual(rendered.bytes);
    expect(stored?.contentType).toBe('text/plain; charset=utf-8');
    expect(stored?.rendererVersion).toBe(RENDERER_VERSION);
    // "Printable on demand" — the retrieved document is legible text, not an opaque blob.
    expect(receiptText(stored!.bytes)).toContain('Café Nordstjernen');
    expect(receiptText(stored!.bytes)).toContain('TOTAL inkl. moms');
  });

  it('normalises bytes to a plain Uint8Array on both drivers', async () => {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: '2',
      digest: rendered.digest,
      source: src,
    });
    await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered });

    const stored = await readRenderedReceipt(db, transactionId, RENDERER_VERSION);
    // `pg` hands back a Buffer and PGlite a Uint8Array. A Buffer IS a Uint8Array but is not
    // `toEqual`-comparable with one, so an un-normalised read would pass on one leg and fail on
    // the other — precisely the divergence P-D2 exists to catch.
    expect(stored?.bytes.constructor).toBe(Uint8Array);
    expect(Buffer.isBuffer(stored?.bytes)).toBe(false);
  });

  /**
   * D-78 — THE STANDING BYTE-EXACTNESS ASSERTION, and **the finding that D-78's premise was wrong.**
   *
   * D-78 asked for a permanent Postgres-conditional assertion proving `Buffer.from` in
   * `appendRenderedReceipt` is load-bearing. Its premise came from that function's own comment:
   * *"`pg` … does NOT recognise a bare `Uint8Array` — it would fall through to JSON and store the
   * wrong bytes, silently."*
   *
   * 🛑 **U-S1 RAN IT. THE PREMISE IS FALSE.** `Buffer.from` removed, pushed to a throwaway branch,
   * CI run **34270704542** (2026-09-08): **both legs GREEN, 603 passed** (the local tripwire below
   * skipped), with this very test executing on real Postgres 17 against the locked `pg` 8.23.0,
   * whose `prepareValue` wraps any `ArrayBuffer` view in a `Buffer` itself. The exact bytes landed.
   * **Against that driver version the mutant D-78 was written to kill is not a defect.**
   *
   * ⚠️ SO READ WHAT THIS TEST ACTUALLY CLAIMS. It is **not** a proof that `Buffer.from` is
   * load-bearing; on the pinned driver it is not. It is the assertion worth keeping either
   * way: **the bytes read back out of the database equal the bytes written**, measured server-side
   * as well as client-side, on whichever driver the leg selects. That is the guarantee a five-year
   * statutory record needs, it is driver-agnostic, and it would catch a real serialisation
   * regression in either driver.
   *
   * It still asserts on **bytes read back from the database**, never on the value passed in —
   * D-78's own instruction, and right for a different reason than D-78 gave.
   *
   * It PRINTS which leg it ran on, so a green local run is never mistaken for a Postgres result.
   */
  it('round-trips the exact bytes through the real bytea codec, measured server-side (D-78)', async () => {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: 'b1',
      digest: rendered.digest,
      source: src,
    });
    await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered });

    // Read the column back RAW — not through `readRenderedReceipt`, whose `Uint8Array.from` would
    // paper over a driver that had handed us a string or an object.
    // `octet_length` is `int4`, so it arrives as a plain `number` on both drivers — unlike the
    // `int8` columns, which `src/db/port.ts` pins to `bigint`.
    const [row] = await db.query<{ bytes: unknown; n: number }>(
      'SELECT bytes, octet_length(bytes) AS n FROM rendered_receipt WHERE id = $1',
      [RECEIPT_ID],
    );
    expect(row).toBeDefined();

    // The database's own opinion of the length, computed server-side. A `Uint8Array` that fell
    // through to JSON would be stored as the TEXT of `{"0":72,"1":101,…}` and be far longer than
    // the document — so this catches the failure even if the client-side view of it looked plausible.
    expect(row?.n).toBe(rendered.bytes.length);

    const readBack = row?.bytes;
    expect(ArrayBuffer.isView(readBack)).toBe(true);
    expect(Uint8Array.from(readBack as Uint8Array)).toEqual(rendered.bytes);
    // And the digest of what came out of the database equals the digest the journal recorded.
    expect(receiptDigest(Uint8Array.from(readBack as Uint8Array))).toBe(rendered.digest);

    const leg = process.env['DATABASE_URL'] ? 'Postgres 17' : 'PGlite';
    // eslint-disable-next-line no-console -- the leg must be visible in CI output; see D-10.
    console.log(
      `D-78 bytea round-trip: ${rendered.bytes.length} bytes written and read back identically ` +
        `on the ${leg} leg. This asserts BYTE EXACTNESS through the real codec. It does NOT ` +
        `prove Buffer.from is load-bearing — measured 2026-09-08, CI run 34270704542: removing ` +
        `Buffer.from leaves BOTH legs green, so that premise of D-78 is false.`,
    );
  });

  /**
   * Pins the `Buffer.from` conversion as a DELIBERATE choice — and nothing more than that.
   *
   * ⚠️ BE CLEAR ABOUT WHAT THIS IS WORTH, because the honest answer is "not much, and it is kept
   * anyway." It was written as a local tripwire for the mutant D-78 named, on the belief that `pg`
   * would store JSON for a bare `Uint8Array`. **That belief was measured and is false** (CI run
   * 34270704542): removing `Buffer.from` leaves both legs green, so there is no defect behind this
   * assertion.
   *
   * It is kept for one narrow reason: it makes REMOVING the conversion a deliberate, reviewed act
   * rather than a silent tidy-up. `pg`'s acceptance of an `ArrayBuffer` view is a property of the
   * pinned driver, not of the `bytea` protocol, and the conversion costs nothing.
   *
   * **The guarantee lives in the test above**, which reads the bytes back out of the database. If
   * these two ever disagree about which one matters, the round-trip one wins.
   */
  it('hands the driver a Buffer — a deliberate conversion, pinned (not a proof of anything)', async () => {
    const params: unknown[][] = [];
    const spy: Db = {
      async query<T>(_sql: string, p?: unknown[]): Promise<T[]> {
        params.push(p ?? []);
        return [];
      },
      async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
        return fn(spy);
      },
    };
    const rendered = render(source());
    await appendRenderedReceipt(spy, {
      id: RECEIPT_ID,
      transactionId: '018f5f6e-0005-7000-8000-0000000000b9',
      rendered,
    });

    const bytesParam = params[0]?.[2];
    expect(
      Buffer.isBuffer(bytesParam),
      'the conversion is deliberate; removing it is a reviewed change, not a tidy-up',
    ).toBe(true);
    // …and it is the right bytes, so "wrap it in a Buffer" cannot become "wrap something in a
    // Buffer".
    expect(Uint8Array.from(bytesParam as Buffer)).toEqual(rendered.bytes);
  });

  it('returns undefined for a transaction that has no receipt at that version', async () => {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: '3',
      digest: rendered.digest,
      source: src,
    });
    expect(await readRenderedReceipt(db, transactionId, RENDERER_VERSION)).toBeUndefined();
    expect(await readRenderedReceipts(db, transactionId)).toEqual([]);
  });

  it('keeps every renderer version side by side rather than replacing one with another', async () => {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: '4',
      digest: rendered.digest,
      source: src,
    });
    await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered });
    // A hypothetical future renderer. It stores ALONGSIDE — that is what makes "re-derives
    // exactly as issued" survive a renderer change at all.
    await appendRenderedReceipt(db, {
      id: '018f5f6e-0005-7000-8000-00000000c002',
      transactionId,
      rendered: { ...rendered, rendererVersion: 'text-40col-da-v9' },
    });

    const all = await readRenderedReceipts(db, transactionId);
    expect(all.map((r) => r.rendererVersion)).toEqual([RENDERER_VERSION, 'text-40col-da-v9']);
  });

  it('orders versions by BYTE order, and MEASURES whether that discriminates on this leg (F-7)', async () => {
    // ⚠️ THIS TEST DISCRIMINATES ON ONE LEG ONLY, AND SAYS SO RATHER THAN IMPLYING COVERAGE.
    //
    // `ORDER BY renderer_version` alone takes the database's DEFAULT collation. Review found that
    // dropping `COLLATE "C"` leaves this suite fully green locally, because PGlite's default
    // collation is ALREADY `C` — so a green on both legs would say nothing about whether the
    // unmutated code was doing any work. That is the D-51 bar in this item, and this is its own
    // instance of the pattern.
    //
    // So, following U-3's D-10: measure the collation, PRINT it so the CI log carries evidence
    // rather than a verdict, assert byte order unconditionally, and assert the RELATIONSHIP
    // between the two orderings conditioned on what was actually measured. If a future image
    // starts defaulting to `C` as well, the conditional branch flips and the log says so instead
    // of the claim silently going stale.
    //
    // The three version strings are chosen to discriminate: in byte order the uppercase `V`
    // (0x56) sorts BEFORE the lowercase `v` (0x76); a locale collation compares letters
    // case-insensitively at the primary level and gives v1, v10, V2.
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: 'a',
      digest: rendered.digest,
      source: src,
    });

    const versions = ['text-v1', 'text-V2', 'text-v10'];
    for (const [i, rendererVersion] of versions.entries()) {
      await appendRenderedReceipt(db, {
        id: `018f5f6e-0005-7000-8000-00000000e00${i}`,
        transactionId,
        rendered: { ...rendered, rendererVersion },
      });
    }

    const [database] = await db.query<{ datcollate: string }>(
      'SELECT datcollate FROM pg_database WHERE datname = current_database()',
    );
    const collation = database?.datcollate ?? 'unknown';
    const driver = process.env['DATABASE_URL'] ? 'postgres' : 'pglite';

    const defaultOrder = (
      await db.query<{ renderer_version: string }>(
        `SELECT renderer_version FROM rendered_receipt
          WHERE transaction_id = $1 ORDER BY renderer_version`,
        [transactionId],
      )
    ).map((r) => r.renderer_version);

    // What `readRenderedReceipts` actually returns — the thing under test.
    const byteOrder = (await readRenderedReceipts(db, transactionId)).map((r) => r.rendererVersion);

    console.log(
      `driver=${driver} datcollate=${collation} default=${JSON.stringify(defaultOrder)} ` +
        `collate-C=${JSON.stringify(byteOrder)}`,
    );

    // Holds on both legs, and is the guarantee callers depend on.
    expect(byteOrder).toEqual(['text-V2', 'text-v1', 'text-v10']);

    if (collation === 'C' || collation === 'POSIX' || collation.startsWith('C.')) {
      // NO DISCRIMINATION AVAILABLE ON THIS LEG. The database already sorts by byte order, so
      // removing `COLLATE "C"` would not change this result. Asserted deliberately rather than
      // skipped: if this leg ever stops defaulting to C, the line goes red and the coverage claim
      // gets revisited instead of quietly becoming false.
      expect(
        defaultOrder,
        `${driver} defaults to ${collation}: COLLATE "C" is a no-op on this leg`,
      ).toEqual(byteOrder);
    } else {
      // A locale collation. Here the explicit `COLLATE "C"` is doing real work, and this branch is
      // the only place in the suite that proves it.
      expect(
        defaultOrder,
        `${driver} defaults to ${collation}: COLLATE "C" must change the order`,
      ).not.toEqual(byteOrder);
    }
  });
});

describe('rendered_receipt — idempotent replay (AC-2, CONTRACT §3.4)', () => {
  it('no-ops on a second append of the same transaction and version, with a DIFFERENT row id', async () => {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: '5',
      digest: rendered.digest,
      source: src,
    });

    const first = await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered });
    // A replay that minted a fresh uuid — the obvious implementation, and the one that makes
    // `ON CONFLICT (id)` useless. The conflict target here is the BUSINESS key
    // `(transaction_id, renderer_version)`, so this still no-ops. That is the difference between
    // this table and `transaction_payment`, whose gap D-21 schedules a migration to close.
    const second = await appendRenderedReceipt(db, {
      id: '018f5f6e-0005-7000-8000-00000000c0ff',
      transactionId,
      rendered,
    });

    expect(first.inserted).toBe(true);
    expect(second.inserted).toBe(false);
    const all = await readRenderedReceipts(db, transactionId);
    expect(all).toHaveLength(1);
    expect(all[0]?.id).toBe(RECEIPT_ID);
  });
});

describe('receipt_digest — an APPEND-TIME input that matches a fresh render (D-14, P-D5)', () => {
  it('matches a render performed independently of the stored bytes', async () => {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const atFinalisation = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: '6',
      digest: atFinalisation.digest,
      source: src,
    });
    await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered: atFinalisation });

    // Re-render from the value object, years later, with no knowledge of what was stored.
    const fresh = render(source());
    const journal = await readReceiptDigest(db, transactionId);
    expect(journal?.digest).toBe(fresh.digest);
    // The digest now travels with the version it belongs to (D-76, migration `0002` §8).
    expect(journal?.rendererVersion).toBe(RENDERER_VERSION);

    // And the digest of the bytes actually on disk agrees with both.
    const stored = await readRenderedReceipt(db, transactionId, RENDERER_VERSION);
    expect(receiptDigest(stored!.bytes)).toBe(fresh.digest);
  });

  it('reports intact when journal and document agree', async () => {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: '7',
      digest: rendered.digest,
      source: src,
    });
    await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered });

    const integrity = await verifyStoredReceipt(db, transactionId, RENDERER_VERSION);
    expect(integrity).toEqual({
      status: 'intact',
      intact: true,
      journalDigest: rendered.digest,
      issuedRendererVersion: RENDERER_VERSION,
      checkedRendererVersion: RENDERER_VERSION,
      storedDigest: rendered.digest,
    });
  });

  it('reports NOT intact when the journal digest belongs to a different document', async () => {
    // The negative control. Without it, `intact: true` proves only that the function returns true.
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const other = render(source({ empId: '9999' }));
    expect(other.digest).not.toBe(rendered.digest);

    const { transactionId } = await appendTransaction(db, {
      suffix: '8',
      // The journal records a digest that does NOT describe the document appended below — the
      // shape a tampered or mis-wired finalisation would leave behind.
      digest: other.digest,
      source: src,
    });
    await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered });

    const integrity = await verifyStoredReceipt(db, transactionId, RENDERER_VERSION);
    expect(integrity.intact).toBe(false);
    // ⚠️ `'mismatch'`, and NOT `'not-the-issued-version'`. Both sides describe the SAME version
    // here — this is a genuine disagreement about the bytes, which is the one case that is an
    // alarm. Distinguishing it from the innocent case is the whole of D-79.
    expect(integrity.status).toBe('mismatch');
    expect(integrity.journalDigest).toBe(other.digest);
    expect(integrity.storedDigest).toBe(rendered.digest);
  });

  it('is refused by the database when it is not lowercase hex of the right length', async () => {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    await expect(
      appendTransaction(db, {
        suffix: '9',
        nr: '1',
        // Uppercase. The column's CHECK is `^[0-9a-f]{64}$`, and P-D5 says lowercase hex, so the
        // schema refuses the other spelling rather than storing two forms of the same digest.
        digest: rendered.digest.toUpperCase(),
        source: src,
      }),
    ).rejects.toThrow(/receipt_digest/);
  });
});

/**
 * D-76 / D-79 — a renderer-version bump must not turn every genuine historical receipt into a
 * tamper alarm.
 *
 * `rendered_receipt` is `UNIQUE (transaction_id, renderer_version)` and legitimately holds several
 * versions of one document side by side. Before migration `0002` §8, `journal_transaction` carried
 * ONE digest with no version attached, so `verifyStoredReceipt(db, tx, v2)` compared v2's bytes to
 * v1's digest and answered `intact: false` on a document nobody had touched.
 *
 * ⚠️ EVERY TEST BELOW IS PAIRED WITH ITS OPPOSITE. Asserting only that a foreign version returns
 * `'not-the-issued-version'` would pass against a function that returned that constant for
 * everything, which is exactly the class of vacuous flagship test D-51 exists about.
 */
describe('the digest is versioned, and a different rendering is not a tamper alarm (D-76, D-79)', () => {
  /** A second renderer version's bytes for the same transaction, stored alongside the first. */
  const OTHER_VERSION = 'text-40col-da-v9';
  const OTHER_RECEIPT_ID = '018f5f6e-0005-7000-8000-00000000c0f2';

  async function twoVersions(suffix: string): Promise<{
    db: Awaited<ReturnType<typeof migratedDb>>;
    transactionId: string;
    issued: ReturnType<typeof render>;
    otherBytes: Uint8Array;
  }> {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const issued = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix,
      digest: issued.digest,
      // The journal records that the digest above belongs to THIS version.
      rendererVersion: RENDERER_VERSION,
      source: src,
    });
    await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered: issued });

    // A v2 rendering of the same transaction: different bytes, perfectly genuine, stored alongside.
    const otherBytes = new TextEncoder().encode(`${receiptText(issued.bytes)}\n(v2 layout)\n`);
    await appendRenderedReceipt(db, {
      id: OTHER_RECEIPT_ID,
      transactionId,
      rendered: {
        ...issued,
        bytes: otherBytes,
        digest: receiptDigest(otherBytes),
        rendererVersion: OTHER_VERSION,
      },
    });
    return { db, transactionId, issued, otherBytes };
  }

  it('reports the ISSUED version intact even though a second version is stored beside it', async () => {
    const { db, transactionId, issued } = await twoVersions('a1');
    const integrity = await verifyStoredReceipt(db, transactionId, RENDERER_VERSION);
    expect(integrity.status).toBe('intact');
    expect(integrity.intact).toBe(true);
    expect(integrity.storedDigest).toBe(issued.digest);
  });

  it('reports a DIFFERENT version as not-the-issued-version, and NEVER as tampered', async () => {
    const { db, transactionId, otherBytes } = await twoVersions('a2');
    const integrity = await verifyStoredReceipt(db, transactionId, OTHER_VERSION);

    // The load-bearing assertion. Before `0002` this returned `intact: false` with a `storedDigest`
    // that disagreed with the journal's — indistinguishable from a real tamper alarm.
    expect(integrity.status).toBe('not-the-issued-version');
    expect(integrity.status).not.toBe('mismatch');
    // ⚠️ AND `intact` IS FALSE. A mutant deriving `intact` as `status !== 'mismatch'` survived
    // while this test checked only `status`, and that mutant answers `intact: true` for a document
    // it never compared — a FALSE PASS on a tamper-detector, the one direction that must not
    // happen. `intact` is true for `'intact'` and for nothing else.
    expect(integrity.intact).toBe(false);
    expect(integrity.issuedRendererVersion).toBe(RENDERER_VERSION);
    // The facts are still reported — the caller can see exactly why it got that answer, and can see
    // that the v2 bytes really are on disk and really do hash to something else.
    expect(integrity.storedDigest).toBe(receiptDigest(otherBytes));
    expect(integrity.storedDigest).not.toBe(integrity.journalDigest);
  });

  it('reports an explicitly named version with no stored document as not-the-issued-version', async () => {
    // Before D-86 this was `'nothing-to-compare'`. That status now means only "the journal holds no
    // digest". A version the caller named that is not the issued one is `'not-the-issued-version'`
    // whether or not bytes exist for it.
    const { db, transactionId } = await twoVersions('a3');
    const integrity = await verifyStoredReceipt(db, transactionId, 'text-40col-da-v99');
    expect(integrity.status).toBe('not-the-issued-version');
    expect(integrity.storedDigest).toBeUndefined();
    // Nothing was compared, so nothing is intact. Same false-pass mutant as above.
    expect(integrity.intact).toBe(false);
  });

  /**
   * ⚠️ THE ISSUED VERSION IS READ FROM THE ROW, NOT ASSUMED TO BE THE CURRENT ONE.
   *
   * A mutant that made `readReceiptDigest` return the module's own `RENDERER_VERSION` constant
   * instead of the stored column SURVIVED every test above, because every one of them stored a
   * receipt at the current version. That mutant is D-76 restored in full: the case the column
   * exists for is precisely a receipt issued under an OLD renderer and inspected under a new one.
   *
   * So this test writes a journal digest belonging to a version that is NOT `RENDERER_VERSION`,
   * and asks about `RENDERER_VERSION`.
   */
  it('reads the issued version off the row — a receipt issued under an OLD renderer', async () => {
    const HISTORIC = 'text-40col-da-v0-historic';
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const issued = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: 'a5',
      digest: issued.digest,
      rendererVersion: HISTORIC, // the journal says the digest belongs to the OLD renderer
      source: src,
    });
    // The bytes on disk are stored under today's version — a re-render, not the issued document.
    await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered: issued });

    const integrity = await verifyStoredReceipt(db, transactionId, RENDERER_VERSION);
    expect(integrity.issuedRendererVersion).toBe(HISTORIC);
    expect(integrity.status).toBe('not-the-issued-version');
    expect(integrity.intact).toBe(false);

    // And the control: the version that WAS issued has no bytes stored for it. The journal says a
    // document was issued at HISTORIC and it is not there, so that is an ALARM (D-86), whether the
    // caller names the version or takes the default.
    const atIssued = await verifyStoredReceipt(db, transactionId, HISTORIC);
    expect(atIssued.status).toBe('missing-issued-receipt');
    expect(atIssued.issuedRendererVersion).toBe(HISTORIC);
    const byDefault = await verifyStoredReceipt(db, transactionId);
    expect(byDefault.status).toBe('missing-issued-receipt');
    expect(byDefault.checkedRendererVersion).toBe(HISTORIC);
    expect(byDefault.intact).toBe(false);
  });

  // The schema-level pairing — `(receipt_digest IS NULL) = (receipt_renderer_version IS NULL)`,
  // without which `readReceiptDigest` could be handed a digest it cannot attribute to any version —
  // is proved by real insert in `tests/db/migration-0002.test.ts`, which has the row-building
  // helper for it.
});

/**
 * D-86 — the integrity check is STRICT BY DEFAULT, and a missing issued receipt is an alarm.
 *
 * One test per status, each reached through the call a caller is most likely to write:
 * `verifyStoredReceipt(db, tx)` with no version. `'not-the-issued-version'` is the exception, and
 * that is the point: it is reachable only by naming a version explicitly.
 */
describe('verifyStoredReceipt is strict by default (D-86)', () => {
  async function issued(suffix: string, withReceipt: boolean) {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix,
      digest: rendered.digest,
      source: src,
    });
    if (withReceipt) await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered });
    return { db, transactionId, rendered };
  }

  it('intact: the default call compares the issued bytes to the journal digest', async () => {
    const { db, transactionId, rendered } = await issued('d1', true);
    expect(await verifyStoredReceipt(db, transactionId)).toEqual({
      status: 'intact',
      intact: true,
      journalDigest: rendered.digest,
      issuedRendererVersion: RENDERER_VERSION,
      checkedRendererVersion: RENDERER_VERSION,
      storedDigest: rendered.digest,
    });
  });

  it('mismatch: ONE tampered byte at the issued version, found by the default call', async () => {
    const { db, transactionId, rendered } = await issued('d2', true);
    // Tamper the way someone with database access would — as the table owner, past the O-4
    // triggers: bypass the application and rewrite the stored document in place. This raw handle
    // is not wrapped in U-1's guard, and the helper disables the two O-4 triggers by name first,
    // which is exactly the threat the digest exists for. One bit of one byte, flipped.
    const tampered = Uint8Array.from(rendered.bytes);
    tampered[10] = (tampered[10] ?? 0) ^ 0x01;
    await asOwnerWithJournalTriggersDisabled(db, 'rendered_receipt', (owner) =>
      owner.query('UPDATE rendered_receipt SET bytes = $1 WHERE id = $2', [
        Buffer.from(tampered),
        RECEIPT_ID,
      ]),
    );

    const integrity = await verifyStoredReceipt(db, transactionId);
    expect(integrity.status).toBe('mismatch');
    expect(integrity.intact).toBe(false);
    expect(integrity.checkedRendererVersion).toBe(RENDERER_VERSION);
    expect(integrity.journalDigest).toBe(rendered.digest);
    expect(integrity.storedDigest).toBe(receiptDigest(tampered));
  });

  it('missing-issued-receipt: the journal has a digest and the document is not there', async () => {
    const { db, transactionId, rendered } = await issued('d3', false);
    const integrity = await verifyStoredReceipt(db, transactionId);
    expect(integrity.status).toBe('missing-issued-receipt');
    expect(integrity.intact).toBe(false);
    expect(integrity.journalDigest).toBe(rendered.digest);
    expect(integrity.storedDigest).toBeUndefined();
  });

  it('missing-issued-receipt: after a version bump, when only a re-render at the new version is stored', async () => {
    // The scenario D-86 was raised about. The issued document at the OLD version is absent and a
    // genuine re-render exists at the current one. The default call must not be distracted by it.
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: 'd4',
      digest: rendered.digest,
      rendererVersion: 'text-40col-da-v0-historic',
      source: src,
    });
    await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered });

    expect((await verifyStoredReceipt(db, transactionId)).status).toBe('missing-issued-receipt');
    // Naming the current version explicitly is still the innocent answer, and only then.
    const explicit = await verifyStoredReceipt(db, transactionId, RENDERER_VERSION);
    expect(explicit.status).toBe('not-the-issued-version');
    expect(explicit.intact).toBe(false);
  });

  it('not-the-issued-version: only when the caller explicitly names another version', async () => {
    const { db, transactionId } = await issued('d5', true);
    const other = await verifyStoredReceipt(db, transactionId, 'text-40col-da-v9');
    expect(other.status).toBe('not-the-issued-version');
    expect(other.checkedRendererVersion).toBe('text-40col-da-v9');
    // Control: the same transaction through the default call is compared, and is intact.
    expect((await verifyStoredReceipt(db, transactionId)).status).toBe('intact');
  });

  it('nothing-to-compare: only when the journal holds no digest', async () => {
    const db = await migratedDb();
    await seed(db);
    const src = source();
    const rendered = render(src);
    const { transactionId } = await appendTransaction(db, {
      suffix: 'd6',
      digest: null,
      source: src,
    });
    // Bytes exist, and still nothing can be compared: there is no digest on record.
    await appendRenderedReceipt(db, { id: RECEIPT_ID, transactionId, rendered });

    const byDefault = await verifyStoredReceipt(db, transactionId);
    expect(byDefault.status).toBe('nothing-to-compare');
    expect(byDefault.intact).toBe(false);
    expect(byDefault.journalDigest).toBeUndefined();
    expect(byDefault.checkedRendererVersion).toBeUndefined();
    const explicit = await verifyStoredReceipt(db, transactionId, RENDERER_VERSION);
    expect(explicit.status).toBe('nothing-to-compare');
    expect(explicit.storedDigest).toBe(rendered.digest);
  });

  it('the status union is exactly the five statuses tested above', () => {
    // Adding a sixth status without a test here breaks this object literal at typecheck.
    const exhaustive: Record<store.ReceiptIntegrityStatus, true> = {
      intact: true,
      mismatch: true,
      'missing-issued-receipt': true,
      'not-the-issued-version': true,
      'nothing-to-compare': true,
    };
    expect(Object.keys(exhaustive)).toHaveLength(5);
  });
});

describe('rendered_receipt is a PROTECTED journal table (D-15, CONTRACT §7.5)', () => {
  it('exposes only append and read verbs', () => {
    // U-1's guard and its lint would refuse a mutating statement at runtime, but neither is on
    // this branch yet and neither reads an export list. This is the module's own promise, asserted
    // by reflection so that adding `updateReceipt` turns a test red rather than passing review.
    for (const name of Object.keys(store)) {
      expect(name, `unexpected export: ${name}`).toMatch(/^(append|read|verify)[A-Z]/);
      expect(name).not.toMatch(/update|delete|drop|truncate|write|patch|repair|fix|set/i);
    }
  });

  it('contains no UPDATE, DELETE, TRUNCATE or DROP statement in its SQL', async () => {
    // ⚠️ A source grep, and therefore weak on its own — it cannot see SQL assembled elsewhere.
    // Its value is as a tripwire against the edit that reaches for an upsert to "make replay
    // idempotent", which is exactly the vector the U-1 review found three ways past.
    const { readFileSync } = await import('node:fs');
    const { dirname, join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const here = dirname(fileURLToPath(import.meta.url));
    const sql = readFileSync(join(here, '..', '..', 'src', 'receipt', 'store.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('//'))
      .join('\n');
    for (const verb of ['UPDATE', 'DELETE', 'TRUNCATE', 'DROP', 'ALTER', 'DO UPDATE']) {
      expect(sql, `store.ts must contain no ${verb}`).not.toContain(verb);
    }
    // And the clause that MUST be there, because without it a second replay aborts the whole
    // finalisation transaction instead of no-opping (CONTRACT §3.4).
    expect(sql).toContain('ON CONFLICT (transaction_id, renderer_version) DO NOTHING');
  });
});
