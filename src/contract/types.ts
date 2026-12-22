/**
 * The frozen contract, in TypeScript — PLAN.md §4.1–§4.4, build unit U-0.
 *
 * FROZEN. This file is types and interop constants. It contains NO behaviour by design: U-0's
 * whole job is to be "empty but structurally real" so that U-1, U-2 and U-3 can be built in
 * parallel against something that cannot move under them.
 *
 * No later unit may change anything here without coming back to
 * `.planning/event-core-sale-contract/PLAN.md`. `docs/CONTRACT.md` is the same contract in prose,
 * with what changing each pinned authority document costs.
 */

// ---------------------------------------------------------------------------
// §4.1 — the three identifiers, which are NEVER collapsed.
//
// RESEARCH §1 names collapsing these as the single most likely coder error in the whole item.
// They are branded so the compiler catches it: `EventId` is not assignable to `TransId`, and
// neither is assignable to `ConsecutiveNumber`, even though all three are strings at runtime.
// ---------------------------------------------------------------------------

declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

/**
 * Minted by the CLIENT, at the user action, as a UUID v7.
 *
 * THE DEDUP KEY. It is what makes replay idempotent (AC-2) and offline capture possible (C3).
 * Never server-generated; no server-side autoincrement is load-bearing in business logic.
 */
export type EventId = Brand<string, 'EventId'>;

/**
 * Minted by the CLIENT. May equal the event id — a canonical UUID string is exactly 36
 * characters, so it fits SAF-T's `IdentificationString36` without truncation, and that is a
 * deliberate choice rather than a coincidence. Becomes SAF-T `transID`. Replayed as data.
 */
export type TransId = Brand<string, 'TransId'>;

/**
 * Minted by the SERVER, per CVR (spanning registers), at finalisation immediately before signing.
 * momsbekendtgørelsen § 64 nr. 2 litra b.
 *
 * *** ON REPLAY THIS IS READ FROM THE EVENT AND NEVER RE-ALLOCATED. *** It is not business logic;
 * it is a statutory attribute recorded onto the event at finalisation and immutable thereafter.
 * A replay that re-derives it fails AC-2 the moment two registers interleave.
 *
 * A string, not a number: SAF-T `nr` is an `IdentificationString36` and the signed string carries
 * it verbatim. The counter behind it is a `bigint`; the rendering to text happens once, at
 * allocation, and never again.
 */
export type ConsecutiveNumber = Brand<string, 'ConsecutiveNumber'>;

/**
 * The `nr` as TEXT (a `ConsecutiveNumber` rendered): `^[1-9][0-9]*$`. Compared ONLY via `nrRangeSql` /
 * `compareNr` (U-D2), never `<` or `::bigint` — text order is not numeric order at 10 vs 9. Lives here,
 * not in `src/drawer/types`, because the journal reads it too (B-U-D2 N-1).
 */
export type NrText = string;

export const asEventId = (value: string): EventId => value as EventId;
export const asTransId = (value: string): TransId => value as TransId;
export const asConsecutiveNumber = (value: string): ConsecutiveNumber => value as ConsecutiveNumber;

// ---------------------------------------------------------------------------
// §4.2 — money, time, and the two identifiers a cash register carries.
// ---------------------------------------------------------------------------

/**
 * An amount in MINOR UNITS (øre for DKK), always a `bigint`, always a MAGNITUDE.
 *
 * There is no float anywhere, at any layer (C7). Formatting to two decimals happens exactly once,
 * at the canonical-form boundary in `src/format/canonical.ts`.
 *
 * The sign is NOT carried here — it is carried by `AmountType` (P-D7, confirmed by S-2 from
 * technical description v1.5.3 §6.2 and the authority's own v1.0.9 arithmetic).
 */
export type MinorUnits = bigint;

/** ISO 4217, explicit on every amount-bearing transaction. Never inferred. */
export type CurrencyCode = Brand<string, 'CurrencyCode'>;

/**
 * SAF-T `Debitcredittype`. `C` = revenue increase (a sale), `D` = revenue decrease (a return).
 *
 * ⚠️ THE TRAP U-4 MUST ENFORCE AT THE BOUNDARY. The authority applies `abs()` to the published
 * amount before applying this sign (v1.0.9 `modules/conventions/variables_value_test.py`, at both
 * `cashtransaction` and `ctLine` level). A leading `-` is therefore SILENTLY SWALLOWED: `-50.00`
 * with `amntTp = C` is read as `+50.00`. The XSD does not save us — `Amount2decimals` is
 * `xsd:decimal` with `totalDigits 20`, `fractionDigits 2` and NO `minInclusive`, so a negative
 * amount is schema-valid and passes structure checks. Reject a negative magnitude in code.
 *
 * ⚠️ `amntTp` is NOT one of the 11 signed fields. A return and an equivalent sale therefore differ
 * in the signed string only by `nr`/`transID`/date/time. That follows from AC-8's frozen field
 * list and is not fixable here; it is stated so nothing implies the signature encodes direction.
 */
export type AmountType = 'C' | 'D';

/**
 * A cash register's TWO DISTINCT identifiers (J-06 (a) and (b)). Never collapsed.
 *
 * `registerId` is SAF-T `registerID` and is one of the 11 SIGNED fields. `systemSerialNumber` is
 * the statutory serial number of the system itself and is never signed. Different values,
 * different obligations, different lifetimes.
 */
export interface CashRegisterIdentity {
  readonly registerId: string;
  readonly systemSerialNumber: string;
}

/**
 * Time, as the contract fixes it (PLAN.md §4.2).
 *
 * `occurredAt` is a UTC instant and IS THE TRUTH. `transDate`/`transTime` are the
 * Europe/Copenhagen RENDERING used to build the signed string — display-shaped values that must
 * reproduce byte-for-byte in year four.
 *
 * *** NOTHING ORDERS BY TIMESTAMP. *** During the October DST fallback two transactions an hour
 * apart render the same local string. The signature chain and `nr` are the only orderings, which
 * is what S-08 §2.2 requires anyway.
 */
export interface EventTime {
  /** UTC instant. The truth. */
  readonly occurredAt: Date;
  /** Europe/Copenhagen rendering, `YYYY-MM-DD`. Read from the database as a string, never a Date. */
  readonly transDate: string;
  /** Europe/Copenhagen rendering, `hh:mm:ss`. */
  readonly transTime: string;
}

// ---------------------------------------------------------------------------
// §4.3 — the event types (twenty-four since 1.36.0, item 8 U-K1 / migration 0017), and the two SAF-T fields PLAN.md §4.3 conflated.
// ---------------------------------------------------------------------------

/**
 * The event types (twenty-four since 1.36.0, item 8 U-K1 / migration `0017`). `sale.discontinued` is the one RESEARCH §6 names as most likely to be
 * missed (J-01 + J-05) — it is here because an abandoned sale is itself a recordable event.
 *
 * `report.z_generated` is logged BEFORE the counter reset (J-19), not after.
 *
 * The last four are item 5's audit events (AUTH-DESIGN §5, D-475; contract 1.17.0, migration
 * `…_employee_credential_and_auth_events`). They carry no transaction and replay materialises
 * nothing from them (they are not in `TRANSACTION_BEARING_EVENT_TYPES`). Their payloads never
 * carry PIN material. Nothing writes them yet: the writers are U-A2b (lock/unlock), U-A3
 * (sign-in/out), U-A4 (approval) and U-A5 (account changes).
 *
 * The last two are item 7's drawer events (day-end PLAN U-D1, AC-Z.43; migration `…_drawer_event_types`): fourteen to
 * sixteen. Not transaction-bearing, no `transId`, `saft_event_type` = the name. Payloads: `src/drawer/types.ts`.
 *
 * The last six are item 6's open-order events (U-T1, migration `0014`): seventeen to twenty-three.
 * Not transaction-bearing, no `transId`. Payloads: `src/checkout/events.ts` (U-T0's shapes, U-T3a's writers).
 *
 * The twenty-fourth is item 8's kitchen done-ack (U-K1, migration `0017`, contract 1.36.0): twenty-fourth,
 * not transaction-bearing, no `transId`. Payload: `src/checkout/events.ts` (`KITCHEN_EVENT_TYPE`,
 * `assertKitchenTicketDoneV1`).
 */
export const EVENT_TYPES = [
  'sale.started',
  'sale.line_added',
  'sale.discontinued',
  'sale.finalised',
  'correction.recorded',
  'void.recorded',
  'report.x_generated',
  'report.z_generated',
  'system.clock_adjusted',
  'training.registration',
  'staff.signed_in',
  'staff.signed_out',
  'authority.approved',
  'staff.account_changed',
  'drawer.opened',
  'drawer.closed',
  'drawer.state_corrected',   // U-D14 (1.34.0 at merge, migration 0013; main took 1.33.0 at row 76): manager-attributed recovery from drawer-state-inconsistent
  // Item 6 U-T1 (migration 0014, numbered 1.35.0 at integration, R-2): the open-order candidate names (U-T0's
  // OPEN_ORDER_EVENT_TYPE in src/checkout/events.ts must agree — tests/checkout/open-order-events-migration.test.ts pins it).
  // None is transaction-bearing; `sale.line_added` stays v1 in payload until U-T3a's writer.
  'sale.line_changed',
  'sale.line_removed',
  'sale.parked',
  'sale.resumed',
  'sale.part_declared',
  'sale.tender_taken',
  // Item 8 U-K1 (migration 0017, 1.36.0): the kitchen done-ack. KITCHEN_EVENT_TYPE in
  // src/checkout/events.ts must agree — tests/checkout/kitchen-event-migration.test.ts pins it.
  // Not transaction-bearing; `sale.line_added` stays the transaction-bearing line event.
  'kitchen.ticket_done',
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

/**
 * SAF-T `predefinedBasicID` values on a `basics` row of `basicType` 13.
 *
 * *** THESE ARE NOT `eventType` VALUES. *** PLAN.md §4.3 conflated the two fields and S-2 caught
 * it. `eventType` is a free `IdentificationString36` — v1.5.3's own example is the string
 * `DRAWOPEN` and the vendored sample export uses `104`. The two are separate columns on
 * `journal_event` (`saft_predefined_basic_id` and `saft_event_type`) for exactly this reason.
 *
 * U10 is CLOSED (2026-09-02). Source: Code list **v1.3.0**, §2.5, extracted with `pdftotext -raw`.
 * ⚠️ NOT `-layout` — that mode is not merely lossy, it is WRONG here: it reports 13008 as "Open
 * cash drawer" when 13008 is the X report. Cross-checked against technical description v1.5.3
 * §5.2 ("predefinedBasicID 13008 or 13009" for X/Z reports). Full table:
 * `tools/authority/README.md` §Correction 5.
 *
 * Only the event types the authority's table actually names are mapped. The rest are U-6's to map
 * with the same evidence standard, and no code may be inferred.
 *
 * STRINGS, not numbers: XSD v1.0.4 line 305 types `predefinedBasicID` as **String9**. The matching
 * database columns (`journal_event.saft_predefined_basic_id`,
 * `transaction_payment.saft_predefined_basic_id`) are `text` for the same reason.
 */
export const SAFT_PREDEFINED_BASIC_ID: Readonly<Partial<Record<EventType, readonly string[]>>> = {
  'report.x_generated': ['13008'],
  'report.z_generated': ['13009'],
  // 13017 training receipt · 13023 training mode on · 13024 training mode off. Which one applies
  // depends on what the registration records, so all three are the legitimate range (J-17).
  'training.registration': ['13017', '13023', '13024'],
  // Item 5's four audit event types (AUTH-DESIGN §5) are deliberately NOT added to this U10-ratified
  // table: their codes (13003, 13004, 13999 ×2) live in `src/export/mapping-defaults.ts`, the S-5
  // mapping the export reads, `pendingAdvisor` like every other row there (U-A2a).
};

/**
 * SAF-T `paymentType` is a POINTER, not a code (XSD v1.0.4 lines 1089-1113).
 *
 * 🛑 PLAN.md §4.2's "`payment_code` (12001–12999)" is WRONG — the same conflation S-2 corrected for
 * event codes. The authority's own sample export proves it:
 *
 *   <payment><paymentType>101</paymentType><paidAmnt>50.00</paidAmnt><empID>1002</empID></payment>
 *   <basic><basicType>12</basicType><basicID>101</basicID>
 *          <predefinedBasicID>12001</predefinedBasicID><basicDesc>Kontantbetaling</basicDesc></basic>
 *
 * `paymentType` carries the supplier's own `basicID` (`101` here), which resolves to a `basics` row
 * of `basicType` 12. The 12xxx value lives on THAT row, as `predefinedBasicID`. A CHECK of
 * 12001–12999 on `paymentType` would have rejected the authority's own file.
 *
 * So `transaction_payment` carries `payment_type` (the pointer) and `saft_predefined_basic_id`
 * (the domain value), exactly as `journal_event` carries `saft_event_type` and
 * `saft_predefined_basic_id`. U-4 writes the pointer; U-6 owns the mapping to the 12xxx domain.
 */
export type PaymentType = Brand<string, 'PaymentType'>;

export const asPaymentType = (value: string): PaymentType => value as PaymentType;

/**
 * C-05, ratified in SPEC §2 as a *** PRODUCT DECISION ***.
 *
 * SAF-T requires a correction-to-original reference at NO published version through v1.5.3
 * (`refID` is not a correction pointer). We carry it because C-04's full-versus-partial VAT
 * distinction and J-24's positive/negative rule must both be derivable, and because adding it
 * after the freeze would be a migration.
 *
 * *** It may never be described as a compliance requirement, nor its absence as a gap. ***
 */
export type CorrectionKind = 'full_cancellation' | 'partial_refund';

// ---------------------------------------------------------------------------
// §4.4 — the canonical form. The formatter itself is `src/format/canonical.ts`, owned by U-2.
// ---------------------------------------------------------------------------

/**
 * The 11 published fields of the signed string, in published order (AC-8, PLAN.md §4.4):
 *
 *   previous_signature;nr;transID;transType;transDate;transTime;empID;transAmntIn;transAmntEx;registerID;companyIdent
 *
 * Eleven fields, ten `;` separators. UTF-8. Adding a twelfth field breaks AC-7 — this is why the
 * receipt digest is not inside the signature (P-D5).
 *
 * Amounts arrive here as `MinorUnits` — raw `bigint`, UNFORMATTED. Rendering them to exactly two
 * decimals with `.`, no thousand separators, `"0.00"` where there is no amount and never empty, is
 * the canonical formatter's job and happens there and nowhere else.
 */
export interface CanonicalTransactionFields {
  /** The previous transaction's signature for the SAME (company, register). Literal `0` at a chain head. */
  readonly previousSignature: string;
  readonly nr: ConsecutiveNumber;
  readonly transId: TransId;
  readonly transType: string;
  /** `YYYY-MM-DD`, Europe/Copenhagen. */
  readonly transDate: string;
  /** `hh:mm:ss`, Europe/Copenhagen. */
  readonly transTime: string;
  readonly empId: string;
  readonly transAmntIn: MinorUnits;
  readonly transAmntEx: MinorUnits;
  /** SAF-T `registerID` — NOT the system serial number. */
  readonly registerId: string;
  /** The CAFÉ's 8-digit CVR, no surrounding spaces. NOT the identity in our certificate (AC-10). */
  readonly companyIdent: string;
}

/**
 * The literal one-character string a register's first chain seeds with (AC-6). Not `"00"`, not `""`.
 *
 * ⚠️ This value is also hard-coded in `db/migrations/0001_event_core.sql`, in the `WHERE` clause of
 * `journal_transaction_chain_fork_idx` — plain SQL cannot reference a TypeScript constant. A test
 * asserts the two agree, so they cannot drift apart silently.
 */
export const CHAIN_HEAD_SEED = '0';

/** The field separator. Ten of them; the authority's C sample omits the first and is erroneous. */
export const CANONICAL_SEPARATOR = ';';

/**
 * The signing construction, stated unambiguously.
 *
 * ⚠️ PLAN.md §4.4 also carries the phrase "SHA-512(SHA-512(message))". *** That phrase is
 * ambiguous and the wrong reading is silent. *** It has already caught two people, including the
 * orchestrator at review. What is actually meant:
 *
 *   inner SHA-512 over the UTF-8 message  ->  its RAW 64 BYTES are passed to an ordinary
 *   RSA-PKCS1v15-SHA512 sign, which applies the outer SHA-512 itself.
 *
 * In Node, exactly:
 *   crypto.sign('sha512', crypto.createHash('sha512').update(msg).digest(), key)
 *   crypto.verify('sha512', crypto.createHash('sha512').update(msg).digest(), pub, sig)
 *
 * Hashing twice and raw-signing the result is a DIFFERENT signature and nothing warns you.
 * Passing the inner digest as a 128-character hex STRING instead of raw bytes is the other trap,
 * and it is also silent. Both are asserted as tests in U-2, not left as comments.
 * Reference vectors: `tests/fixtures/authority-vectors.json` -> `canonical_form.construction`.
 *
 * ⚠️ And what U-2 must NOT assume: both authority scripts try a LIST of padding × message-form
 * combinations and therefore ACCEPT the single-hash variant too (as `type was: encoded`). The
 * single-hash assertion must stay "produces a different signature", never "the script rejects it".
 */
export const SIGNATURE_ALGORITHM = {
  key: 'RSA-3072',
  padding: 'PKCS#1 v1.5',
  /** Applied to the UTF-8 message; its raw 64 bytes are the input to the sign call. */
  innerHash: 'sha512',
  /** Applied by the sign call itself. Do not apply it yourself. */
  outerHash: 'sha512',
  signatureEncoding: 'base64',
} as const;

// ---------------------------------------------------------------------------
// The four pinned authority documents (PLAN.md §6 U-0, tools/authority/README.md §Correction 4).
// `docs/CONTRACT.md` states what changing each one costs.
// ---------------------------------------------------------------------------

export const AUTHORITY_PINS = {
  technicalDescription: 'v1.5.3',
  signatureGuideline: 'v1.5.2',
  codeList: 'v1.3.0',
  /** ⚠️ From `saf-t.zip`. The v1.0.3 in `xsd-schema-definition-v103.zip` is provenance only. */
  xsd: 'v1.0.4',
} as const;

/**
 * The version of `docs/CONTRACT.md` this file corresponds to. Both move together or neither does,
 * and `tests/db/migrate.test.ts` asserts that mechanically rather than trusting the sentence.
 */
export const CONTRACT_VERSION = '1.36.0';
