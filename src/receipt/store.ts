/**
 * Persistence for the rendered receipt — PLAN.md §6 U-5, SPEC AC-15, D3, T-05,
 * bogføringsloven § 22.
 *
 * ===========================================================================
 * `rendered_receipt` IS A PROTECTED JOURNAL TABLE (D-15, CONTRACT §7.5)
 * ===========================================================================
 *
 * Five tables are protected — `journal_event`, `journal_transaction`, `transaction_line`,
 * `transaction_payment` and `rendered_receipt` — and *** NO APPLICATION CODE PATH MAY `UPDATE` OR
 * `DELETE` ANY OF THEM, AT ANY VISIBILITY. *** This module therefore contains exactly two verbs:
 * `INSERT` and `SELECT`. Every export is named `append*` or `read*`, and
 * `tests/receipt/store.test.ts` asserts that by reflection rather than by comment, so a future
 * `updateReceipt` cannot be added without a test going red.
 *
 * U-1's runtime guard and its lint will both refuse a mutating statement here. That is the
 * intended relationship: this module is written so neither ever has anything to say about it.
 *
 * ===========================================================================
 * WHERE THIS SITS IN FINALISATION (D-14, CONTRACT §7.4)
 * ===========================================================================
 *
 *   allocate `nr` -> format -> sign -> render -> append -> project
 *
 * `render` happens BEFORE the journal row exists; `appendRenderedReceipt` happens AFTER it, in the
 * same transaction, because `rendered_receipt.transaction_id` is a foreign key to
 * `journal_transaction (id)`. The digest of the same bytes goes in as
 * `journal_transaction.receipt_digest` at INSERT time — an append-time input, never a later
 * `UPDATE`.
 *
 * *** The digest is NOT covered by the OCES3 signature *** (P-D5, CONTRACT §7.2). It is protected
 * by the append-only journal, which is a different and weaker claim, and this file says so rather
 * than letting the reader assume otherwise.
 *
 * PLAIN, VISIBLE SQL (P-D9). No ORM, no query builder: AC-1's review pass over the data layer is
 * only cheap if every statement in the system can be read.
 */
import type { Db } from '../db/port';
import { receiptDigest, type RenderedReceipt } from './render';

/** One row of `rendered_receipt`, as read back. */
export interface StoredReceipt {
  readonly id: string;
  readonly transactionId: string;
  /**
   * The document. Normalised to a plain `Uint8Array` on both drivers — `pg` hands back a `Buffer`
   * and PGlite a `Uint8Array` (CONTRACT §8.1). A `Buffer` IS a `Uint8Array`, but it is not
   * `toEqual`-comparable with one, and driver-shaped values leaking into assertions is exactly the
   * PGlite-versus-Postgres divergence P-D2 exists to catch.
   */
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly rendererVersion: string;
  readonly renderedAt: Date;
}

interface RawRow {
  id: string;
  transaction_id: string;
  bytes: Uint8Array;
  content_type: string;
  renderer_version: string;
  rendered_at: Date;
}

function toStored(row: RawRow): StoredReceipt {
  return {
    id: row.id,
    transactionId: row.transaction_id,
    bytes: Uint8Array.from(row.bytes),
    contentType: row.content_type,
    rendererVersion: row.renderer_version,
    renderedAt: row.rendered_at,
  };
}

export interface AppendReceiptInput {
  /**
   * The row's primary key. Caller-minted, because the column has no `DEFAULT`.
   *
   * It does NOT have to be deterministic: the conflict target below is the BUSINESS key
   * `(transaction_id, renderer_version)`, so a replay that mints a fresh uuid still no-ops. That
   * is the difference between this table and `transaction_payment`, whose only unique key is its
   * own `id` — the gap D-21 schedules a migration to close.
   */
  readonly id: string;
  readonly transactionId: string;
  readonly rendered: RenderedReceipt;
}

/**
 * Appends one rendered document. Idempotent on `(transaction_id, renderer_version)`.
 *
 * `ON CONFLICT ... DO NOTHING` is required, not decorative (CONTRACT §3.4): without it a second
 * replay does not quietly no-op, it raises a unique violation and aborts the whole finalisation
 * transaction. AC-2 requires replaying the same stream twice to produce no duplicate rows.
 *
 * ⚠️ `DO NOTHING`, never `DO UPDATE`. An upsert here would be an `UPDATE` of a protected journal
 * table — the exact vector the U-1 review found three ways past — and a re-render that disagreed
 * with the stored bytes must be *visible*, not overwritten. `verifyStoredReceipt` is how you look.
 *
 * Takes a `Db` because the caller passes its own finalisation transaction (`tx`); this function
 * never opens one of its own.
 */
export async function appendRenderedReceipt(
  tx: Db,
  input: AppendReceiptInput,
): Promise<{ inserted: boolean }> {
  const rows = await tx.query<{ id: string }>(
    `INSERT INTO rendered_receipt (id, transaction_id, bytes, content_type, renderer_version)
          VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (transaction_id, renderer_version) DO NOTHING
       RETURNING id`,
    [
      input.id,
      input.transactionId,
      // ⚠️ THIS COMMENT USED TO SAY SOMETHING MEASUREMENT REFUTES, and the correction matters more
      // than the line of code. It read: *"`pg` serialises a `Buffer` to bytea and does NOT
      // recognise a bare `Uint8Array` — it would fall through to JSON and store the wrong bytes,
      // silently."* D-78 was raised on that premise and scheduled a standing assertion to prove the
      // conversion load-bearing.
      //
      // **U-S1 ran the experiment on real Postgres 17 (CI run 34270704542, 2026-09-08):
      // `Buffer.from` removed, both legs GREEN, 603 passed with only the local Buffer tripwire
      // skipped.** The byte round-trip test ran on the Postgres leg and passed, so against the
      // locked `pg` 8.23.0 a bare `Uint8Array` reached `bytea` with the exact bytes. The driver's
      // source agrees: `prepareValue` in `pg/lib/utils.js` wraps any `ArrayBuffer.isView` value in
      // a `Buffer` itself. That is one run on one driver version, not a claim about every `pg`.
      //
      // The conversion is KEPT because it is explicit, free, and correct for any driver that does
      // not accept a view. It is NOT load-bearing today, and no comment here may say it is again.
      // The guarantee that matters — bytes written equal bytes read back — is asserted against the
      // real database on every push by `tests/receipt/store.test.ts`.
      Buffer.from(input.rendered.bytes),
      input.rendered.contentType,
      input.rendered.rendererVersion,
    ],
  );
  return { inserted: rows.length > 0 };
}

/**
 * Reads one stored document — "retrievable and printable on demand" (§ 64 nr. 10–11, § 22).
 *
 * Returns `undefined` rather than throwing: "this transaction has no receipt at this version" is
 * an answer, and on a five-year record it is one a caller has to be able to handle.
 */
export async function readRenderedReceipt(
  db: Db,
  transactionId: string,
  rendererVersion: string,
): Promise<StoredReceipt | undefined> {
  const rows = await db.query<RawRow>(
    `SELECT id, transaction_id, bytes, content_type, renderer_version, rendered_at
       FROM rendered_receipt
      WHERE transaction_id = $1 AND renderer_version = $2`,
    [transactionId, rendererVersion],
  );
  const row = rows[0];
  return row === undefined ? undefined : toStored(row);
}

/**
 * Every stored version of one transaction's receipt, oldest renderer version first.
 *
 * There can legitimately be more than one: a new `RENDERER_VERSION` renders and stores ALONGSIDE
 * the old document rather than replacing it, which is what lets "re-derives exactly as issued"
 * survive a renderer change at all.
 *
 * `ORDER BY renderer_version COLLATE "C"` — a byte-order sort. Without the explicit collation the
 * order is the database's default, which differs between PGlite and Postgres 17: the exact
 * PGlite-versus-Postgres divergence class P-D2 exists to catch, hidden in an ORDER BY. Deliberately NOT `ORDER BY rendered_at`: CONTRACT §3.3 is emphatic that nothing in this
 * system orders by a timestamp, and two rows written in one transaction share `now()` exactly.
 */
export async function readRenderedReceipts(
  db: Db,
  transactionId: string,
): Promise<StoredReceipt[]> {
  const rows = await db.query<RawRow>(
    `SELECT id, transaction_id, bytes, content_type, renderer_version, rendered_at
       FROM rendered_receipt
      WHERE transaction_id = $1
      ORDER BY renderer_version COLLATE "C"`,
    [transactionId],
  );
  return rows.map(toStored);
}

/** The digest the journal recorded, together with the renderer version it belongs to. */
export interface JournalReceiptDigest {
  readonly digest: string;
  /**
   * The `RENDERER_VERSION` that produced the bytes `digest` was taken over — THE ISSUED VERSION.
   * `NOT NULL` alongside the digest by schema (`0002` §8 CHECKs the two are null together), so a
   * digest without a version is not a state this can be handed.
   */
  readonly rendererVersion: string;
}

/**
 * Reads back the digest the journal recorded for a transaction, and the version it belongs to
 * (P-D5, D-76).
 *
 * Separate from the receipt itself on purpose: the digest lives on the protected
 * `journal_transaction` row, the bytes live in `rendered_receipt`, and the whole tamper-evidence
 * argument is that the two are compared rather than trusted.
 *
 * ⚠️ RETURNS THE VERSION TOO, and that is the half that matters (D-79). Before migration `0002`
 * this returned a bare digest, so a caller comparing a v2 rendering had no way to know the digest
 * described v1 — and reported a genuine document as tampered.
 */
export async function readReceiptDigest(
  db: Db,
  transactionId: string,
): Promise<JournalReceiptDigest | undefined> {
  const rows = await db.query<{
    receipt_digest: string | null;
    receipt_renderer_version: string | null;
  }>(
    'SELECT receipt_digest, receipt_renderer_version FROM journal_transaction WHERE id = $1',
    [transactionId],
  );
  const row = rows[0];
  if (row === undefined || row.receipt_digest === null || row.receipt_renderer_version === null) {
    return undefined;
  }
  return { digest: row.receipt_digest, rendererVersion: row.receipt_renderer_version };
}

/**
 * What a tamper-evidence check found. Every field is a fact, not a verdict, except `status`.
 *
 * ⚠️ `status` IS FIVE-VALUED, NOT A BOOLEAN. `rendered_receipt` is
 * `UNIQUE (transaction_id, renderer_version)` and legitimately holds several versions side by side,
 * so "you asked about a rendering that is not the one this transaction issued" is a real and
 * innocent answer (D-79). But the statuses are split so that **every state that should worry an
 * auditor is an alarm of its own** (D-86): a disagreement, and a missing issued document. The quiet
 * statuses are the ones where nothing was on record to check.
 */
export type ReceiptIntegrityStatus =
  /** The stored bytes at the issued version hash to the digest the journal recorded. */
  | 'intact'
  /** ALARM. Both sides are present for the issued version and they DISAGREE. */
  | 'mismatch'
  /**
   * ALARM. The journal recorded a digest and the version it belongs to, and there is NO stored
   * document at that version. A statutory receipt the journal says was issued is missing (D-86).
   */
  | 'missing-issued-receipt'
  /**
   * Not an alarm, and reachable ONLY when the caller explicitly names a version other than the
   * issued one. No digest is on record for that version, so nothing was compared.
   */
  | 'not-the-issued-version'
  /** Not an alarm. The journal holds no digest for this transaction, so nothing was compared. */
  | 'nothing-to-compare';

export interface ReceiptIntegrity {
  readonly status: ReceiptIntegrityStatus;
  /**
   * `true` only for `status === 'intact'`.
   *
   * ⚠️ `false` does NOT by itself mean "tampered with". Read `status` before drawing a conclusion.
   * Derived from `status` so the two cannot drift apart.
   */
  readonly intact: boolean;
  /** The digest recorded on the journal row at append time, if any. */
  readonly journalDigest: string | undefined;
  /** The version that digest belongs to — the ISSUED version — if the journal recorded one. */
  readonly issuedRendererVersion: string | undefined;
  /**
   * The version whose stored bytes were examined: the caller's `rendererVersion` when given,
   * otherwise the issued version. `undefined` only when neither exists.
   */
  readonly checkedRendererVersion: string | undefined;
  /** The digest of the bytes actually stored at `checkedRendererVersion`, if that row exists. */
  readonly storedDigest: string | undefined;
}

/**
 * Compares the stored document against the digest the journal recorded for it (P-D5, AC-15).
 *
 * This is the whole of what the digest buys, and stating it precisely matters: it proves the bytes
 * in `rendered_receipt` are the bytes that were rendered at finalisation, because the digest sits
 * on an append-only journal row that no application path can rewrite.
 *
 * *** It does NOT prove the bytes are covered by the OCES3 signature. They are not. *** AC-8 fixes
 * the signed string at eleven fields (CONTRACT §7.2). Anyone reading this function as a signature
 * check is reading it wrong, which is why the sentence is here and not only in the plan.
 *
 * Read-only. No `UPDATE`, no repair, no "self-healing": a disagreement is evidence and must
 * survive being found.
 *
 * ===========================================================================
 * STRICT BY DEFAULT (D-86)
 * ===========================================================================
 *
 * **Omit `rendererVersion` and the check runs against the journal's ISSUED version**, so the default
 * call always compares bytes to digest whenever the journal has one. It answers `'intact'`,
 * `'mismatch'`, `'missing-issued-receipt'` or, with no digest on record, `'nothing-to-compare'`.
 *
 * Before D-86 the version was required, and a caller passing the CURRENT `RENDERER_VERSION` after a
 * version bump got the non-alarm `'not-the-issued-version'` for every historical receipt, tampered
 * or not. Passing a version is now an explicit request to look at one particular rendering.
 *
 * ===========================================================================
 * THE VERSION IS THREADED INTO **BOTH** LOOKUPS (D-79)
 * ===========================================================================
 *
 * The journal's digest is read WITH the version it belongs to. An explicit `rendererVersion` that is
 * not that version returns `'not-the-issued-version'`, never `'mismatch'`: the bytes for that
 * version may be perfectly genuine, and there is no digest on record to compare them against.
 */
export async function verifyStoredReceipt(
  db: Db,
  transactionId: string,
  rendererVersion?: string,
): Promise<ReceiptIntegrity> {
  const journal = await readReceiptDigest(db, transactionId);
  const checkedRendererVersion = rendererVersion ?? journal?.rendererVersion;
  const stored =
    checkedRendererVersion === undefined
      ? undefined
      : await readRenderedReceipt(db, transactionId, checkedRendererVersion);
  const storedDigest = stored === undefined ? undefined : receiptDigest(stored.bytes);

  const facts = {
    journalDigest: journal?.digest,
    issuedRendererVersion: journal?.rendererVersion,
    checkedRendererVersion,
    storedDigest,
  } as const;

  const status = ((): ReceiptIntegrityStatus => {
    if (journal === undefined) return 'nothing-to-compare';
    // Checked BEFORE looking at the bytes. The other order would report `'mismatch'` or
    // `'missing-issued-receipt'` for a different-but-genuine rendering, the conflation D-79 forbids.
    if (checkedRendererVersion !== journal.rendererVersion) return 'not-the-issued-version';
    if (storedDigest === undefined) return 'missing-issued-receipt';
    return storedDigest === journal.digest ? 'intact' : 'mismatch';
  })();

  return { status, intact: status === 'intact', ...facts };
}
