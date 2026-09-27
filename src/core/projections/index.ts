/**
 * `src/core/projections` — item 2b, sub-unit **U-4c**.
 *
 * Two modules, one door:
 *
 *  * {@link projectTransaction} — step 7 of the frozen finalisation order (§7 R-7). Recomputes each
 *    affected projection key from the journal rows, inside the caller's transaction. Shared, without
 *    a variant, by `src/core/finalise.ts` and `src/core/replay.ts`.
 *  * {@link projectionDump} — the canonical serialisation AC-2's byte-for-byte comparison is made on.
 *
 * Nothing else in the tree imports `./project` or `./dump` directly, so there is one place to look
 * for what the projections expose.
 */
export {
  projectTransaction,
  projectionSubjectFromPayload,
  PROJECTION_STATEMENTS,
  type ProjectionOwner,
  type ProjectionPayloadView,
  type ProjectionSubject,
  type TenderKey,
} from './project';
export { projectionDump, projectionDumpRows, type ProjectionDumpRow } from './dump';
