/**
 * The signature chain — AC-6, AC-11, J-09, X-02(b). Build unit U-2.
 *
 * SPEC AC-6: each transaction's signature covers the previous transaction's signature *** FOR THE
 * SAME COMPANY IN THE SAME REGISTER ***, and the first transaction in a chain seeds with the
 * literal one-character string `0`. Not `"00"`, not `""`, not NULL.
 *
 * *** THE WALK FOLLOWS THE SIGNATURE LINKS. IT DOES NOT ORDER BY TIMESTAMP, AND IT MUST NOT. ***
 * PLAN.md §4.2 and RESEARCH §4.1: during the Europe/Copenhagen October DST fallback, two
 * transactions an hour apart render the same local `trans_date`/`trans_time`. The chain and `nr`
 * are the only orderings this system has. Sorting by time here would not merely be untidy — on one
 * night a year it would report a sound chain as broken, or a broken one as sound. Following the
 * links also makes the walk a PROOF rather than an assumption: it derives the order from the
 * cryptography instead of trusting a column.
 *
 * U16 — whether a chain CONTINUES or RE-SEEDS across certificate rotation — is explicitly OPEN and
 * is not 2b's to resolve (SPEC AC-11, O-1). Everything here is therefore U16-AGNOSTIC: each
 * `chain_segment` is walked from its OWN `seed_signature`, whatever that seed happens to be. Under
 * "re-seed" every segment seeds `0`; under "continue" a later segment seeds with the previous
 * segment's last signature. Both walk correctly here, and neither is baked in.
 */
import type { Db } from '../db/port';
import { CHAIN_HEAD_SEED, asConsecutiveNumber, asTransId } from '../contract/types';
import { canonicalMessage } from '../format/canonical';
import { verifyAgainstCertificate } from './dev-key-driver';

/** One link, as the journal holds it. */
export interface ChainLink {
  readonly transactionId: string;
  readonly chainSegmentId: string;
  readonly nr: string;
  readonly transId: string;
  readonly transType: string;
  readonly transDate: string;
  readonly transTime: string;
  readonly empId: string;
  readonly transAmntInMinor: bigint;
  readonly transAmntExMinor: bigint;
  readonly registerId: string;
  readonly companyIdent: string;
  readonly signature: string;
  readonly previousSignature: string;
  readonly signedMessage: string;
  readonly signingKeyId: string;
  readonly certificatePem: string;
}

/** Why a segment's chain is not sound. Each is a distinct failure, deliberately not collapsed. */
export type ChainDefect =
  | { readonly kind: 'head_missing'; readonly seedSignature: string }
  | { readonly kind: 'fork'; readonly previousSignature: string; readonly transactionIds: readonly string[] }
  | { readonly kind: 'orphan'; readonly transactionId: string; readonly previousSignature: string }
  | { readonly kind: 'signature_invalid'; readonly transactionId: string; readonly nr: string }
  | {
      readonly kind: 'message_not_rederivable';
      readonly transactionId: string;
      readonly stored: string;
      readonly rederived: string;
    };

export interface SegmentWalk {
  readonly chainSegmentId: string;
  readonly seedSignature: string;
  /** Links in CHAIN ORDER — derived by following signatures, never by sorting. */
  readonly links: readonly ChainLink[];
  readonly defects: readonly ChainDefect[];
  readonly intact: boolean;
}

export interface ChainWalk {
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly segments: readonly SegmentWalk[];
  readonly intact: boolean;
  readonly transactionCount: number;
}

/**
 * Walks one segment's links, in memory.
 *
 * Separated from the query so it can be exercised over a hand-built stream, and so the ordering
 * logic — the part AC-6 is actually about — has no database in front of it.
 *
 * Four things are checked, and each is checked because it is a way a chain can be wrong:
 *   1. a link exists whose `previous_signature` is the segment's seed  (the head exists);
 *   2. no two links in the segment claim the SAME predecessor           (no fork);
 *   3. every link is reached by the walk                                (no orphan/detached run);
 *   4. every link's signature verifies over its OWN stored message, under the certificate stored
 *      with it — and that stored message RE-DERIVES from the row's own fields (P-D8).
 *
 * Check 4's second half is what stops `signed_message` and the columns it was built from drifting
 * apart. P-D8 stores the message verbatim precisely so a verifier in year four does not need our
 * formatter; that guarantee is worth nothing if the two were allowed to disagree on the way in.
 */
export function walkSegment(
  chainSegmentId: string,
  seedSignature: string,
  links: readonly ChainLink[],
): SegmentWalk {
  const defects: ChainDefect[] = [];

  const byPredecessor = new Map<string, ChainLink[]>();
  for (const link of links) {
    const bucket = byPredecessor.get(link.previousSignature);
    if (bucket === undefined) byPredecessor.set(link.previousSignature, [link]);
    else bucket.push(link);
  }

  for (const [previousSignature, bucket] of byPredecessor) {
    if (bucket.length > 1) {
      defects.push({
        kind: 'fork',
        previousSignature,
        transactionIds: bucket.map((l) => l.transactionId),
      });
    }
  }

  const ordered: ChainLink[] = [];
  const seen = new Set<string>();
  let cursor = seedSignature;
  for (;;) {
    const bucket = byPredecessor.get(cursor);
    const next = bucket?.[0];
    if (next === undefined) break;
    if (seen.has(next.transactionId)) break; // a cycle; the fork check above already named it
    ordered.push(next);
    seen.add(next.transactionId);
    cursor = next.signature;
  }

  if (links.length > 0 && ordered.length === 0) {
    defects.push({ kind: 'head_missing', seedSignature });
  }

  for (const link of links) {
    if (!seen.has(link.transactionId)) {
      defects.push({
        kind: 'orphan',
        transactionId: link.transactionId,
        previousSignature: link.previousSignature,
      });
    }
  }

  for (const link of ordered) {
    const rederived = canonicalMessage({
      previousSignature: link.previousSignature,
      nr: asConsecutiveNumber(link.nr),
      transId: asTransId(link.transId),
      transType: link.transType,
      transDate: link.transDate,
      transTime: link.transTime,
      empId: link.empId,
      transAmntIn: link.transAmntInMinor,
      transAmntEx: link.transAmntExMinor,
      registerId: link.registerId,
      companyIdent: link.companyIdent,
    });
    if (rederived !== link.signedMessage) {
      defects.push({
        kind: 'message_not_rederivable',
        transactionId: link.transactionId,
        stored: link.signedMessage,
        rederived,
      });
      continue;
    }
    if (!verifyAgainstCertificate(link.signedMessage, link.signature, link.certificatePem)) {
      defects.push({ kind: 'signature_invalid', transactionId: link.transactionId, nr: link.nr });
    }
  }

  return {
    chainSegmentId,
    seedSignature,
    links: ordered,
    defects,
    intact: defects.length === 0,
  };
}

interface ChainRow {
  readonly transaction_id: string;
  readonly chain_segment_id: string;
  readonly seed_signature: string;
  readonly segment_opened_at: Date;
  readonly nr: string;
  readonly trans_id: string;
  readonly trans_type: string;
  readonly trans_date: string;
  readonly trans_time: string;
  readonly emp_id: string;
  readonly trans_amnt_in_minor: bigint;
  readonly trans_amnt_ex_minor: bigint;
  readonly register_id: string;
  readonly company_ident: string;
  readonly signature: string;
  readonly previous_signature: string;
  readonly signed_message: string;
  readonly signing_key_id: string;
  readonly certificate_pem: string;
}

/**
 * Reads every transaction for one `(company, cash register)` and walks each of its segments.
 *
 * This is the AC-6 verification path and the shape V-3 runs. It joins `certificate_pem` through
 * `journal_transaction.signing_key_id` — NOT through "the current key for this register" — so a
 * transaction signed before a rotation is still verified against the certificate that actually
 * signed it (AC-11). Verifying old transactions against today's certificate is precisely the bug
 * `signing_key_id` exists to prevent.
 */
export async function walkChain(
  db: Db,
  companyId: string,
  cashRegisterId: string,
): Promise<ChainWalk> {
  const rows = await db.query<ChainRow>(
    `SELECT t.id                  AS transaction_id,
            t.chain_segment_id,
            s.seed_signature,
            s.opened_at           AS segment_opened_at,
            t.nr,
            t.trans_id,
            t.trans_type,
            to_char(t.trans_date, 'YYYY-MM-DD')  AS trans_date,
            to_char(t.trans_time, 'HH24:MI:SS')  AS trans_time,
            t.emp_id,
            t.trans_amnt_in_minor,
            t.trans_amnt_ex_minor,
            r.register_id,
            c.cvr                 AS company_ident,
            t.signature,
            t.previous_signature,
            t.signed_message,
            t.signing_key_id,
            k.certificate_pem
       FROM journal_transaction t
       JOIN chain_segment  s ON s.id = t.chain_segment_id
       JOIN cash_register  r ON r.id = t.cash_register_id
       JOIN company        c ON c.id = t.company_id
       JOIN signing_key    k ON k.id = t.signing_key_id
      WHERE t.company_id = $1
        AND t.cash_register_id = $2`,
    [companyId, cashRegisterId],
  );

  const bySegment = new Map<string, { seed: string; openedAt: Date; links: ChainLink[] }>();
  for (const row of rows) {
    let segment = bySegment.get(row.chain_segment_id);
    if (segment === undefined) {
      segment = { seed: row.seed_signature, openedAt: row.segment_opened_at, links: [] };
      bySegment.set(row.chain_segment_id, segment);
    }
    segment.links.push({
      transactionId: row.transaction_id,
      chainSegmentId: row.chain_segment_id,
      nr: row.nr,
      transId: row.trans_id,
      transType: row.trans_type,
      transDate: row.trans_date,
      transTime: row.trans_time,
      empId: row.emp_id,
      transAmntInMinor: BigInt(row.trans_amnt_in_minor),
      transAmntExMinor: BigInt(row.trans_amnt_ex_minor),
      registerId: row.register_id,
      companyIdent: row.company_ident,
      signature: row.signature,
      previousSignature: row.previous_signature,
      signedMessage: row.signed_message,
      signingKeyId: row.signing_key_id,
      certificatePem: row.certificate_pem,
    });
  }

  // Segments are ordered by when they were OPENED — a property of a certificate's lifecycle, not
  // of the journal. The "nothing orders by timestamp" rule governs ordering TRANSACTIONS, which is
  // where the DST collision bites; within each segment the walk below still follows signatures.
  const segments = [...bySegment.entries()]
    .sort((a, b) => a[1].openedAt.getTime() - b[1].openedAt.getTime())
    .map(([id, segment]) => walkSegment(id, segment.seed, segment.links));

  return {
    companyId,
    cashRegisterId,
    segments,
    intact: segments.every((s) => s.intact),
    transactionCount: rows.length,
  };
}

/**
 * The signature the NEXT transaction in a segment must chain onto: the last link's signature, or
 * the segment's own seed if the segment is still empty.
 *
 * U-4 calls this inside the finalisation transaction, which is what makes it safe: P-D6 already
 * serialises finalisation per CVR, and `journal_transaction`'s `UNIQUE (chain_segment_id,
 * previous_signature)` plus `journal_transaction_chain_fork_idx` reject a fork at the database if
 * two writers ever raced past that.
 *
 * ⚠️ It walks the segment rather than taking `max(nr)` or the newest row. `nr` is per-CVR and
 * therefore gappy within one register, and "newest" is a timestamp. Neither identifies the chain
 * tip. The tip is the link nothing else points at.
 */
export async function chainTipSignature(
  tx: Db,
  chainSegmentId: string,
): Promise<string> {
  const rows = await tx.query<{ signature: string; previous_signature: string }>(
    `SELECT t.signature, t.previous_signature
       FROM journal_transaction t
      WHERE t.chain_segment_id = $1`,
    [chainSegmentId],
  );

  if (rows.length === 0) {
    const seed = await tx.query<{ seed_signature: string }>(
      `SELECT seed_signature FROM chain_segment WHERE id = $1`,
      [chainSegmentId],
    );
    const seedSignature = seed[0]?.seed_signature;
    if (seedSignature === undefined) {
      throw new Error(`chain segment ${chainSegmentId} does not exist`);
    }
    return seedSignature;
  }

  const claimed = new Set(rows.map((r) => r.previous_signature));
  const tips = rows.filter((r) => !claimed.has(r.signature));
  if (tips.length !== 1) {
    throw new Error(
      `chain segment ${chainSegmentId} has ${tips.length} tips; the chain is forked or cyclic`,
    );
  }
  return tips[0]!.signature;
}

/** Re-exported so callers get the seed from one place rather than typing `'0'`. */
export { CHAIN_HEAD_SEED };
