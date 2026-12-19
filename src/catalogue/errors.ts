/**
 * The catalogue's one error type — item 3, build unit U-C1. FROZEN (PLAN §2.3).
 *
 * `messageDa` is what the owner sees: Danish, plain, never a stack trace and never SQL (AC-4, AC-22).
 * `detail` is for the developer and goes into `Error.message` only; it is never shown to the owner.
 *
 * Id error codes (D-167): a missing or foreign TARGET id is `NOT_FOUND`; any bad id inside a
 * `reorder*` list is `REORDER_MISMATCH`, one code for missing, unknown, archived and foreign alike,
 * so a foreign id cannot be told from an unknown one.
 *
 * `DEFAULT_NOT_ALLOWED` and `REMOVAL_PRICED` were added by U-C7 under the explicit authorisation of
 * `.planning/menu-catalogue/RECONCILE-PROTO.md` §6.2 (D-380, D-381).
 */

export type CatalogueErrorCode =
  | 'NOT_FOUND' | 'INVALID_NAME' | 'INVALID_PRICE' | 'INVALID_VAT_CLASS' | 'AXIS_LIMIT'
  | 'AXIS_VALUES_REQUIRED' | 'INVALID_RULE' | 'RULE_EXCEEDS_OPTIONS' | 'ARCHIVE_BREAKS_MIN'
  | 'REORDER_MISMATCH' | 'PARENT_ARCHIVED' | 'ALREADY_ATTACHED' | 'VARIANT_SUPERSEDED'    // D-167
  | 'DEFAULT_NOT_ALLOWED' | 'REMOVAL_PRICED'                                              // RECONCILE-PROTO §6.2
  | 'INVALID_SKU' | 'SKU_TAKEN';                                                          // D-1410

export class CatalogueError extends Error {
  readonly code: CatalogueErrorCode;
  readonly messageDa: string;   // owner-facing Danish; never a stack trace or SQL

  constructor(code: CatalogueErrorCode, messageDa: string, detail?: string) {
    super(detail === undefined ? `${code}: ${messageDa}` : `${code}: ${detail}`);
    this.name = 'CatalogueError';
    this.code = code;
    this.messageDa = messageDa;
  }
}
