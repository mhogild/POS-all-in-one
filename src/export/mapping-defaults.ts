/**
 * The S-5 mapping — `.planning/saft-export/PLAN.md` §4.3 (D-194, D-200).
 *
 * ⚠️ THE ONLY FILE UNDER `src/export/` ALLOWED TO NAME A CODE-LIST VALUE OF THE `1xxxx` SHAPE
 * (AC-16.7, enforced by `tests/export/contract.test.ts`).
 *
 * Every row here is a LEGAL READING WITH LIABILITY (ESCALATION S-5) and is `pendingAdvisor`: these
 * are the plan's most defensible readings, not answers. The questions are on the lane's STATUS
 * under BLOCKED, bundled with U15 for the Danish advisor. The writer takes the table as an input,
 * so an answer changes this table and nothing else.
 *
 * Each `predefinedBasicID` is emitted on a `basic` row only. The pointer elements
 * (`transType`, `eventType`, …) hold our own values — the record keys below — never these codes.
 */

export interface SaftCodeMapping {
  readonly status: 'pendingAdvisor' | 'advisorConfirmed';
  readonly source: string;                                    // 'D-194' today
  readonly transType: Readonly<Record<string, { readonly predefinedBasicID: string; readonly basicDesc: string }>>;
  readonly eventType: Readonly<Record<string, { readonly predefinedBasicID: string; readonly basicDesc: string }>>;
  // D-413: the till's OWN pointer vocabulary for basic types 05 and 12 (basicDesc only). A
  // `predefinedBasicID` here would be a `1xxxx` code, and which 12xxx a tender carries is S-5
  // (B-saft-1): it stays with the advisor, recorded per payment row — so these rows deliberately
  // carry NO code and production keeps gap PAYMENT_PREDEFINED until the advisor answers.
  readonly lineType: Readonly<Record<string, { readonly basicDesc: string }>>;
  readonly paymentType: Readonly<Record<string, { readonly basicDesc: string }>>;
  readonly standardVatCode: Readonly<Record<string /* rateBasisPoints */, string /* Code list §3 */>>;
  readonly systemEmpId?: string;                              // S5-3; undefined → event without operator = gap F-7
  readonly scope: { readonly includeTraining: boolean; readonly includeVoided: boolean };   // S5-5
}

/**
 * Defaults, each `pendingAdvisor` (D-194). `source` stays `'D-194'`; the `void.recorded` row is
 * D-200's, which supersedes D-194's 13028 for that one row.
 *
 * `basicDesc` describes OUR pointer value (the `basicID`), in our own words — it is not a
 * Code-list name and claims nothing about one.
 */
export const PENDING_ADVISOR_MAPPING: SaftCodeMapping = Object.freeze({
  status: 'pendingAdvisor',
  source: 'D-194',
  // S5-1. Keys are `TRANS_TYPE` (src/core/finalise.ts) — the signed pointer values.
  transType: Object.freeze({
    SALE: Object.freeze({ predefinedBasicID: '11001', basicDesc: 'Sale' }),
    FULL_CANCELLATION: Object.freeze({ predefinedBasicID: '11009', basicDesc: 'Full cancellation of a sale' }),
    PARTIAL_REFUND: Object.freeze({ predefinedBasicID: '11009', basicDesc: 'Partial refund of a sale' }),
  }),
  // S5-2. Keys are `journal_event.saft_event_type` values (= `EVENT_TYPES`, F-9).
  eventType: Object.freeze({
    'sale.started': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Sale started' }),
    'sale.line_added': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Line added to a sale' }),
    'sale.discontinued': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Sale discontinued' }),
    'sale.finalised': Object.freeze({ predefinedBasicID: '13012', basicDesc: 'Sale finalised' }),
    'correction.recorded': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Correction recorded' }),
    // D-200: 13999, not 13028 — 13028 makes event/transID mandatory-if-available and a void carries
    // no transaction (src/core/replay.ts:207-217). Revisit when item 7 defines a void.
    'void.recorded': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Void recorded' }),
    // Landed constants, but a report event is gap ITEM-7: eventReport is item 7's.
    'report.x_generated': Object.freeze({ predefinedBasicID: '13008', basicDesc: 'X report generated' }),
    'report.z_generated': Object.freeze({ predefinedBasicID: '13009', basicDesc: 'Z report generated' }),
    'system.clock_adjusted': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'System clock adjusted' }),
    // One pointer value carries one code; 13023/13024 would need distinct event types.
    'training.registration': Object.freeze({ predefinedBasicID: '13017', basicDesc: 'Training registration' }),
    // Item 5, lane staff U-A2a (AUTH-DESIGN §5, D-475, D-494): the four audit event types. Each key is
    // its own `basics` row, so the two 13999 types get two DISTINCT rows (basicID is unique across types).
    'staff.signed_in': Object.freeze({ predefinedBasicID: '13003', basicDesc: 'Employee signed in' }),
    'staff.signed_out': Object.freeze({ predefinedBasicID: '13004', basicDesc: 'Employee signed out' }),
    'authority.approved': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Manager approval' }),
    'staff.account_changed': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Staff account changed' }),
    // Item 7, U-D1s (D-630, D-840): a drawer SESSION open (float declared) and close (count taken). 13999, not
    // 13005/13006: a session is not a physical drawer kick we can observe (S5-38). Own `basics` row each (basicID
    // is unique across types), no transID, no eventReport — neither code is in the sets below.
    'drawer.opened': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Cash drawer session opened' }),
    'drawer.closed': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Cash drawer session closed' }),
    // Item 7, U-D14 (D-1132): the manager-attributed corrective event. Same 13999 pointer as the other drawer
    // events (own `basics` row; the advisor answer is pending as for U-D1s), no transID, no eventReport.
    'drawer.state_corrected': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Cash drawer state corrected (manager recovery)' }),
    // Item 6, U-T1s (D-677): the six open-order types, each on its OWN `basics` row (basicID is unique across
    // types), all 13999 pending the advisor — the item-6 coder writes no 1xxxx value and infers none
    // (no 13010/13011 until S5-31). No transID, no eventReport for any of them.
    'sale.line_changed': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Order line changed' }),
    'sale.line_removed': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Order line removed' }),
    'sale.parked': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Order parked (open tab)' }),
    'sale.resumed': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Order resumed' }),
    'sale.part_declared': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Split part declared' }),
    'sale.tender_taken': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Payment leg taken' }),
    // Item 8, U-K1 (D-1333, migration 0017): the kitchen done-ack. Own `basics` row, 13999 pending the
    // advisor (S5-34) like the other system-action events, no transID, no eventReport. Same commit as the
    // EVENT_TYPES change — tests/export/contract.test.ts hard-requires the row.
    'kitchen.ticket_done': Object.freeze({ predefinedBasicID: '13999', basicDesc: 'Kitchen ticket marked done' }),
  }),
  // D-413: the payment pointers the till writes (src/checkout/payment.ts `PAYMENT_TYPE`). Keys are
  // the pointer values = the `basicID`s of the basicType 12 rows. `basicDesc` describes OUR pointer
  // in our own words; NO `predefinedBasicID` — the 12xxx reading is S-5 and stays with the advisor
  // (B-saft-1), so a production payment row (NULL `saft_predefined_basic_id`) keeps gap
  // PAYMENT_PREDEFINED while its `basics` row still resolves for v1.0.9's basicID lookup (O-20).
  paymentType: Object.freeze({
    CASH: Object.freeze({ basicDesc: 'Cash payment' }),
    CARD_MANUAL: Object.freeze({ basicDesc: 'Manual card payment (external terminal)' }),
    CASH_ROUNDING: Object.freeze({ basicDesc: 'Cash rounding' }),
  }),
  // D-413: src/checkout/pricing.ts `LINE_TYPE`. basicType 05 is resolve-only in v1.0.9 (no
  // predefined domain, RESEARCH §4), so this row needs no code either.
  lineType: Object.freeze({
    article: Object.freeze({ basicDesc: 'Article line' }),
  }),
  // S5-6. Code list v1.3.0 §3: 25 % → '1', 0 % → '0'. Any other rate → UNKNOWN_STANDARD_VAT_RATE.
  standardVatCode: Object.freeze({ '2500': '1', '0': '0' }),
  // S5-3: systemEmpId deliberately absent — no pseudo-employee; operator-less events are gap F-7.
  // S5-5: whole CVR, all locations/registers, contiguous window; training and voided included (v2.0 O-6).
  scope: Object.freeze({ includeTraining: true, includeVoided: true }),
});

// Authority rule, not an advisor reading (v1.0.9 variables_value_test.py:172-173; TD v1.5.3 l.1186-1188):
// event codes whose `event/transID` is mandatory. Lives here because AC-16.7 fences every 1xxxx literal
// into this file; `assemble.ts` imports it for gap TRANS_ID_REQUIRED (re-check NEW-1).
export const TRANS_ID_REQUIRED_EVENT_CODES: ReadonlySet<string> = new Set([
  '13010', '13011', '13012', '13013', '13014', '13015', '13016', '13019', '13028',
]);   // 13010–13016, 13019, 13028

// Authority rule, not an advisor reading (v1.0.9 variables_value_test.py:252, `Payment.predefined_basic_payment_ref`;
// checked by `mandatory_if_available_payment_ref_id`, :256-257): payment codes whose `payment/paymentRefID` is
// mandatory-if-available. A payment so coded with no reference is gap PAYMENT_REF (J-13). The same set scopes
// v1.0.9's DUPLICATE_PAYMENT_REF_IDS check (validate_value_test.py:485-507).
export const PAYMENT_REF_REQUIRED_CODES: ReadonlySet<string> = new Set(['12002', '12003', '12011']);

// Authority rule (v1.0.9 variables_value_test.py:174, `Event.__predefined_basic_event_report_list`; checked at
// :221-222): event codes whose `event/eventReport` is mandatory-if-available. eventReport is item 7's, so an
// event mapped to one of these is gap ITEM-7 — by CODE, whatever its pointer is called (U-2d sweep).
export const EVENT_REPORT_REQUIRED_EVENT_CODES: ReadonlySet<string> = new Set(['13008', '13009']);

// Authority rule (v1.0.9 variables_value_test.py:266-267 `CTLine.__predefined_basic_qnt`, = :337-338
// `CashTrans.__predefined_basic_ctline`; checked at :447-456): transType codes under which every ctLine must
// carry `qnt` (and `artID`, :458-466 — gap CAT covers that), unless the transaction is void (:449-450). A line
// with NULL qnt under one of these is gap QNT_MISSING (J-13). The same set makes ctLine itself mandatory
// (:441-445); our finaliser refuses a sale or partial refund with no lines, and a full cancellation inherits
// the original's, so that rule needs no gap.
export const QNT_REQUIRED_TRANS_CODES: ReadonlySet<string> = new Set([
  '11001', '11002', '11003', '11004', '11006', '11008', '11009', '11012', '11013',
  '11014', '11015', '11016', '11017', '11999',
]);

// Authority rule (v1.0.9 variables_value_test.py:339-340 `CashTrans.__predefined_basic_payment`; checked at
// :467-471): transType codes under which a transaction must carry at least one `payment`, unless void
// (:469-470). A transaction with none is gap NO_PAYMENT (J-13) — a zero-total sale is real data, and a 0.00
// tender would be invented.
export const PAYMENT_REQUIRED_TRANS_CODES: ReadonlySet<string> = new Set([
  '11001', '11002', '11003', '11004', '11005', '11006', '11008', '11009', '11012',
  '11015', '11016', '11017', '11999',
]);
