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
      rendered: { ...rendered, rendererVersion: 'text-40col-da-v2' },
    });

    const all = await readRenderedReceipts(db, transactionId);
    expect(all.map((r) => r.rendererVersion)).toEqual(['text-40col-da-v1', 'text-40col-da-v2']);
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
    expect(await readReceiptDigest(db, transactionId)).toBe(fresh.digest);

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
      intact: true,
      journalDigest: rendered.digest,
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
