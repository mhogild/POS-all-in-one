/**
 * `exportSaft` — the public entry of the SAF-T Cash Register writer (PLAN §4.4, build unit U-2d;
 * `docs/CONTRACT.md` names it).
 *
 * Contract (D-192): the result is XML **or** the full list of named gaps — never both, never a
 * default. Wrong data is a refusal: `assembleSaft` / `serializeSaft` throw `SaftExportError`, and
 * that propagates unchanged.
 *
 * How it composes the three units:
 *   1. `readSaftSnapshot` (U-2b) runs inside ONE `REPEATABLE READ`, `READ ONLY` transaction
 *      (J-2; PLAN §U-2d "Carried from U-2b" (a)). The reader issues many separate SELECTs; under
 *      the default READ COMMITTED each would see the journal as of its own start, so a sale
 *      committed mid-export could appear in `journal_event` but not in `journal_transaction` (a
 *      dangling `event/transID`). One snapshot for every read removes that. `READ ONLY` also makes
 *      the database refuse any write on this path, on top of `appendOnly`.
 *   2. `assembleSaft` (U-2c) — pure.
 *   3. `serializeSaft` (U-2e) into an in-memory string sink. It validates the whole document
 *      before the first chunk is written, so a refusal never yields half a document.
 *
 * Failure (PLAN §U-2d "Carried from U-2b" (b), J-1): anything the reader throws (a chain that does
 * not walk intact, a tenant mismatch, a malformed window) rejects this promise. Nothing is returned,
 * so there is no partial XML for a caller to write. The reader's error is wrapped once with the
 * company and window; its message is kept, and the original is the `cause`. A named refusal
 * `CHAIN_NOT_INTACT` would be a contract change and is deferred (PLAN §U-2d).
 *
 * **Pass a top-level handle, not a transaction.** A `tx` handle is refused with an `Error` (see
 * `refuseTransactionHandle`): joining the caller's transaction would change its mode.
 *
 * The returned `xml` is a JS string. The caller writes it as UTF-8 **without** a BOM (the
 * declaration says `encoding="UTF-8"`), under `fileName`, which follows v1.0.9's naming pattern.
 */
import type { Db } from '../db/port';
import { assembleSaft } from './assemble';
import { saftFileName } from './file-name';
import type { SaftCodeMapping } from './mapping-defaults';
import { readSaftSnapshot } from './read';
import type { SaftDocument, SaftExportRequest, SaftExportResult, SaftMasterData, SaftSourceSnapshot } from './types';
import { serializeSaft } from './xml';

/**
 * The first statement of the export's transaction. It must precede every read in that transaction
 * (Postgres takes the snapshot at the first statement that reads), which is why it is issued here
 * rather than by the reader. Both drivers run real PostgreSQL, so both honour it.
 */
export const SNAPSHOT_TRANSACTION_MODE = 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY';

const NESTING_PROBE = 'saft_export_nesting_probe';

/** SQLSTATE 25P01 `no_active_sql_transaction`: what `SAVEPOINT` raises outside a transaction block. */
const isNoActiveTransaction = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === '25P01';

/**
 * **Pass a top-level handle, not a transaction.** Both drivers make `tx.transaction(fn)` JOIN the
 * enclosing transaction (P-D6). Handed a `tx`, the export's `SET TRANSACTION` would then either fail
 * (the caller already ran a statement) or silently make the CALLER's transaction read-only. The `Db`
 * port carries no "am I a transaction" flag, so the database is asked: `SAVEPOINT` succeeds only inside
 * a transaction block and fails with 25P01 outside one. A probe that succeeds is released at once,
 * and the export refuses before touching the caller's transaction mode.
 */
async function refuseTransactionHandle(db: Db, req: SaftExportRequest): Promise<void> {
  try {
    await db.query(`SAVEPOINT ${NESTING_PROBE}`);
  } catch (e) {
    if (isNoActiveTransaction(e)) return; // a top-level handle: the expected case
    throw e;
  }
  await db.query(`RELEASE SAVEPOINT ${NESTING_PROBE}`);
  throw new Error(
    `exportSaft: no file produced for company ${req.companyId}: pass a top-level Db handle, not a transaction ` +
      'handle — the export opens its own REPEATABLE READ, READ ONLY transaction and must not join (and change the mode of) yours',
  );
}

async function readConsistentSnapshot(db: Db, req: SaftExportRequest): Promise<SaftSourceSnapshot> {
  await refuseTransactionHandle(db, req);
  try {
    return await db.transaction(async (tx) => {
      await tx.query(SNAPSHOT_TRANSACTION_MODE);
      return readSaftSnapshot(tx, req);
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `exportSaft: no file produced for company ${req.companyId}, ${req.fromDate}..${req.toDate}: ${message}`,
      { cause },
    );
  }
}

function countsOf(doc: SaftDocument): { transactions: number; events: number; registers: number } {
  let transactions = 0;
  let events = 0;
  let registers = 0;
  for (const location of doc.company.locations) {
    for (const register of location.cashregisters) {
      registers += 1;
      events += register.events.length;
      transactions += register.cashtransactions.length;
    }
  }
  return { transactions, events, registers };
}

// src/export/write.ts — the public entry (docs/CONTRACT.md mention, U-2d)
export async function exportSaft(
  db: Db, req: SaftExportRequest, master: SaftMasterData, mapping: SaftCodeMapping,
): Promise<SaftExportResult> {
  const snapshot = await readConsistentSnapshot(db, req);

  const assembled = assembleSaft(snapshot, master, mapping, req);
  if (assembled.kind === 'gaps') return { kind: 'gaps', gaps: assembled.gaps };

  const chunks: string[] = [];
  serializeSaft(assembled.doc, { write: (chunk) => chunks.push(chunk) });

  return {
    kind: 'xml',
    fileName: saftFileName(snapshot.company.cvr, req.createdAt),
    xml: chunks.join(''),
    counts: countsOf(assembled.doc),
  };
}
