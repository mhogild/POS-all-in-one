/**
 * `assembleSaft` — PLAN §4.4. **U-2a stub: signature only.** Implemented by U-2c.
 *
 * Contract: pure, no I/O. Collects ALL gaps before returning; data present but wrong throws
 * `SaftExportError` (D-192, AC-16.5).
 */
import type { SaftCodeMapping } from './mapping-defaults';
import type { SaftDocument, SaftExportRequest, SaftGap, SaftMasterData, SaftSourceSnapshot } from './types';

// src/export/assemble.ts — pure; no I/O
export function assembleSaft(
  snap: SaftSourceSnapshot, master: SaftMasterData, mapping: SaftCodeMapping, req: SaftExportRequest,
): { readonly kind: 'document'; readonly doc: SaftDocument } | { readonly kind: 'gaps'; readonly gaps: readonly SaftGap[] } {
  void snap;
  void master;
  void mapping;
  void req;
  throw new Error('assembleSaft: not implemented (U-2c)');
}
