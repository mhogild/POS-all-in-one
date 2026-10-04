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

async function readConsistentSnapshot(db: Db, req: SaftExportRequest): Promise<SaftSourceSnapshot> {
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
