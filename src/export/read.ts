/**
 * `readSaftSnapshot` — PLAN §4.4. **U-2a stub: signature only.** Implemented by U-2b.
 *
 * Contract: SELECT-only, via `appendOnly(db)`; passes `lint:append-only`. Never SELECTs
 * `employee.name` (D-196, D-201).
 */
import type { Db } from '../db/port';
import type { SaftExportRequest, SaftSourceSnapshot } from './types';

// src/export/read.ts — SELECT-only, via appendOnly(db); passes lint:append-only
export function readSaftSnapshot(db: Db, req: SaftExportRequest): Promise<SaftSourceSnapshot> {
  void db;
  void req;
  throw new Error('readSaftSnapshot: not implemented (U-2b)');
}
