/**
 * `productionMasterData` — PLAN §4.4. **U-2a stub: signature only.** Implemented by U-2d.
 *
 * Contract: supplies only what today's schema can; everything else is ABSENT, so the writer
 * reports it as a named gap. No defaults. Never reads `employee.name` (D-196, D-201).
 */
import type { Db } from '../db/port';
import type { SaftMasterData, SaftSoftwareIdentity } from './types';

// src/export/production-master-data.ts — what today's schema can supply; everything else absent
export function productionMasterData(db: Db, companyId: string, software: SaftSoftwareIdentity): Promise<SaftMasterData> {
  void db;
  void companyId;
  void software;
  throw new Error('productionMasterData: not implemented (U-2d)');
}
