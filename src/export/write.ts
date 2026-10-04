/**
 * `exportSaft` — the public entry (PLAN §4.4; `docs/CONTRACT.md` mention lands with U-2d).
 * **U-2a stub: signature only.** Implemented by U-2d.
 *
 * Contract: returns XML or named gaps, never both, never a default (D-192).
 */
import type { Db } from '../db/port';
import type { SaftCodeMapping } from './mapping-defaults';
import type { SaftExportRequest, SaftExportResult, SaftMasterData } from './types';

// src/export/write.ts — the public entry (docs/CONTRACT.md mention, U-2d)
export function exportSaft(
  db: Db, req: SaftExportRequest, master: SaftMasterData, mapping: SaftCodeMapping,
): Promise<SaftExportResult> {
  void db;
  void req;
  void master;
  void mapping;
  throw new Error('exportSaft: not implemented (U-2d)');
}
