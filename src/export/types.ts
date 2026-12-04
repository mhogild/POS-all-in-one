/**
 * SAF-T Cash Register export — the frozen contract (item 16, E-10).
 *
 * Landed by build unit U-2a from `.planning/saft-export/PLAN.md` §4. **FROZEN**: no later unit
 * widens or narrows anything here without coming back through tech-lead and the PLAN. A change to
 * `SaftSourceSnapshot` or `SaftDocument` re-opens U-2b, U-2c and U-2e (PLAN §5, seam sign-off).
 *
 * Conventions (PLAN §4, RESEARCH §8): every XML value in `SaftDocument` is a `string` already in
 * its XSD lexical form; optional XSD children are `?:` and are never `''` (an empty element is
 * schema-invalid, `minLength 1`, v2.0 O-2). Amounts in `SaftSourceSnapshot` stay `bigint` minor
 * units as read.
 *
 * ⚠️ AC-16.7: this file must never name a Code-list value of the `1xxxx` shape. Those live in
 * `mapping-defaults.ts` only, and `tests/export/contract.test.ts` greps for them.
 */
import type { AmountType } from '../contract/types';
import type { TaxRuleV1 } from '../core/tax';

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// §4.1 Request, result, gaps, refusals — verbatim
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface SaftExportRequest {
  readonly companyId: string;        // company.id — the whole CVR is exported (S5-5 default, D-194)
  readonly fromDate: string;         // 'YYYY-MM-DD', inclusive, Copenhagen calendar date of trans_date / occurred_at
  readonly toDate: string;           // 'YYYY-MM-DD', inclusive
  readonly createdAt: Date;          // injected clock → header dateCreated/timeCreated via copenhagenRendering
}

export type SaftGapCode =
  | 'F-4'                    // company/streetAddress, company/taxRegistrationCountry
  | 'F-5'                    // location/streetAddress
  | 'F-6'                    // employee firstName/surName/dateOfEntry/timeOfEntry
  | 'F-7'                    // event without an operator (journal_event.employee_id NULL)
  | 'CAT'                    // article/* for a referenced artID; artID absent where predefined requires it
  | 'FISCAL_YEAR'            // header fiscalYear/startDate/endDate
  | 'PERIODS'                // periods/period, or an exported date no period covers
  | 'SOFTWARE_COMPANY_NAME'  // header softwareCompanyName — the human's fact, never invented
  | 'BASIC_DESC'             // basicDesc for basicType 04 (artGroupID) / 05 (lineType) / 12 (paymentType)
  | 'PAYMENT_PREDEFINED'     // transaction_payment.saft_predefined_basic_id NULL
  | 'PAYMENT_REF'            // a payment whose predefined code is in PAYMENT_REF_REQUIRED_CODES (§4.3) carries no paymentRefID (digital_payment_ref NULL); owner 'item-10' (J-13)
  | 'QNT_MISSING'            // a ctLine with NULL qnt under a transType code in QNT_REQUIRED_TRANS_CODES (§4.3), not a void transaction; owner 'catalogue' (J-13)
  | 'NO_PAYMENT'             // a transaction with no payment under a code in PAYMENT_REQUIRED_TRANS_CODES (§4.3), not a void transaction; owner 'advisor' (J-13, S-5)
  | 'S5_MAPPING'             // mapping table has no row for a transType / eventType / VAT rate
  | 'NO_REGISTER'            // journal_event.cash_register_id NULL: XSD:343 places event only under cashregister (D-201); owner 'advisor' (where such events belong is S5-5)
  | 'TRANS_ID_REQUIRED'      // event's predefined code is in TRANS_ID_REQUIRED_EVENT_CODES (§4.3) and no transaction joins (D-201); owner 'advisor' (S5-2)
  | 'ITEM-7';                // report.x/z event: eventReport is item 7's

export type SaftGapOwner = 'saft-schema' | 'item-5' | 'catalogue' | 'item-7' | 'item-10' | 'human' | 'advisor';

export interface SaftGap {
  readonly code: SaftGapCode;
  readonly element: string;  // XSD path, e.g. 'auditfile/company/streetAddress'
  readonly subject: string;  // the row/id it concerns, e.g. 'company 12345678', 'empID E1'
  readonly owner: SaftGapOwner;
}

export type SaftRefusalRule =
  | 'NEGATIVE_AMOUNT' | 'NEGATIVE_VAT_PERC' | 'NEGATIVE_QNT'
  | 'CURRENCY_NOT_DKK_EUR' | 'MIXED_CURRENCY' | 'BASIC_ID_COLLISION' | 'VAT_CODE_AMBIGUOUS'
  | 'DANGLING_POINTER' | 'EMPTY_ELEMENT' | 'LENGTH_EXCEEDED'
  | 'SIGNED_MESSAGE_MISMATCH' | 'UNKNOWN_STANDARD_VAT_RATE'
  | 'DUPLICATE_PAYMENT_REF'    // one paymentRefID on two payments coded in PAYMENT_REF_REQUIRED_CODES (O-7, J-13)
  | 'NR_NOT_CONTINUOUS';       // the file's cashtransaction nr values have a hole, a duplicate or a non-counter value (J-40, J-41)

export class SaftExportError extends Error {
  constructor(readonly rule: SaftRefusalRule, readonly subject: string, message: string) {
    super(message);
    this.name = 'SaftExportError';
  }
}

export type SaftExportResult =
  | { readonly kind: 'xml'; readonly fileName: string; readonly xml: string;
      readonly counts: { transactions: number; events: number; registers: number } }
  | { readonly kind: 'gaps'; readonly gaps: readonly SaftGap[] };   // ALL gaps, sorted (code, element, subject)

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// §4.2 Master data — the only thing the TEST-ONLY fixture may supply — verbatim
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface SaftAddress {
  readonly streetname: string; readonly number: string; readonly city: string;
  readonly postalCode: string; readonly country: string;   // XSD Countrycode
  readonly building?: string; readonly additionalAddressDetails?: string; readonly region?: string;
}
export interface SaftPeriod {
  readonly startDatePeriod: string; readonly startTimePeriod: string;
  readonly endDatePeriod: string;   readonly endTimePeriod: string;
  readonly periodNumber?: string;   readonly periodDesc?: string;
}
export interface SaftEmployeeDetail {
  readonly empID: string; readonly firstName: string; readonly surName: string;
  readonly dateOfEntry: string; readonly timeOfEntry: string;   // real first-entry, never 0001-01-01 (O-1)
  readonly employeeRoles?: readonly SaftEmployeeRole[];        // XSD:257-266, 0..U
}
export interface SaftEmployeeRole {
  readonly roleType: string;          // String50
  readonly roleTypeDesc?: string;     // optional; absent → omitted
}
export interface SaftArticle {
  readonly artID: string; readonly dateOfEntry: string; readonly artDesc: string; readonly artGroupID?: string;
}
export interface SaftSoftwareIdentity {
  readonly softwareDesc: string;              // product constant
  readonly softwareVersion: string;           // package.json version, injected by the caller
  readonly softwareCompanyName?: string;      // the human's fact; absent → gap SOFTWARE_COMPANY_NAME
}
export interface SaftMasterData {
  readonly software: SaftSoftwareIdentity;
  readonly fiscalYear?: { readonly fiscalYear: string; readonly startDate: string; readonly endDate: string };
  readonly periods?: readonly SaftPeriod[];
  // AMENDED by S-U-A (PLAN §6.1 J-22 / D-303, contract 1.10.0): `taxRegistrationCountry` is optional,
  // so a company with addresses but no country reports only the country gap (and vice versa).
  // `productionMasterData(db, req, software)` fills it from `company.tax_registration_country` and
  // `company_address` (0006); absent when the column is NULL — never defaulted.
  readonly company?: { readonly taxRegistrationCountry?: string; readonly streetAddresses: readonly SaftAddress[] };
  readonly locationAddresses?: ReadonlyMap<string /* location.id */, readonly SaftAddress[]>;
  // S-U-5 (PLAN §6.5 J-71…J-77): `productionMasterData` fills it from `employee` (`0009`): emp_id,
  // first_name, sur_name verbatim; dateOfEntry/timeOfEntry = Copenhagen rendering of created_at (D-450).
  // Never `employeeRoles` (J-74). Absent when the company has no employee; a referenced empID missing → F-6.
  readonly employees?: ReadonlyMap<string /* empID */, SaftEmployeeDetail>;
  readonly articles?: ReadonlyMap<string /* artID */, SaftArticle>;
  readonly basicDesc?: {
    readonly lineType: ReadonlyMap<string /* line_type */, string>;
    readonly paymentType: ReadonlyMap<string /* payment_type */, string>;
    /**
     * basicType 04 rows (D-336): a category's `art_group_id` → its name, for EVERY
     * category of the company (archived included, like articles). Optional: absent means no description
     * known, and a line that names an art group then reports gap BASIC_DESC.
     */
    readonly artGroup?: ReadonlyMap<string /* art_group_id */, string>;
  };
  readonly vatDesc?: ReadonlyMap<string /* vatCode */, string>;   // optional element; absent → omitted
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// SaftSourceSnapshot — defined by U-2a (PLAN §4.4), produced by U-2b `readSaftSnapshot`,
// consumed by U-2c `assembleSaft`. Rows AS READ: no gap is decided, no value is minted, no code is
// mapped, nothing is re-rendered. Every decision is the assembler's.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** `company` row. The whole CVR is exported (S5-5 default). */
export interface SaftSourceCompany {
  readonly id: string;          // company.id (uuid)
  readonly cvr: string;         // company.cvr — companyIdent, and a signed field
  readonly name: string;        // company.name — companyName
}

/** `location` row. */
export interface SaftSourceLocation {
  readonly id: string;          // location.id (uuid) — the key of SaftMasterData.locationAddresses
  readonly name: string;        // location.name — optional location/name
}

/**
 * `employee` row in the SNAPSHOT — **`emp_id` ONLY** (D-196, D-201): the snapshot resolves pointers;
 * it carries no names. `employee.name` (`0001_event_core.sql:71`, deprecated D-454) is never SELECTed,
 * carried or split. U-2b's test asserts this record has exactly the key set `{ empId }`. The SAF-T
 * names and entry instant (`first_name`, `sur_name`, `created_at`, `0009`) are master data:
 * `SaftMasterData.employees`, read by `productionMasterData` (S-U-5, PLAN §6.5 J-71).
 */
export interface SaftSourceEmployee {
  readonly empId: string;       // employee.emp_id
}

/** `transaction_line` row, `tax_rule` validated to `TaxRuleV1` by the reader (`assertTaxRuleV1`). */
export interface SaftSourceLine {
  readonly nr: string;                      // transaction_line.nr
  readonly lineId: string;                  // line_id
  readonly lineType: string;                // line_type — the basicType 05 pointer, as stored
  readonly artId: string | null;            // art_id
  readonly qnt: string | null;              // qnt, numeric as text, as the driver returns it
  readonly lineAmntInMinor: bigint;         // line_amnt_in_minor
  readonly lineAmntExMinor: bigint;         // line_amnt_ex_minor
  readonly amntTp: AmountType;              // amnt_tp
  readonly taxRule: TaxRuleV1;              // tax_rule (jsonb NOT NULL), the rule as applied
  readonly description: string | null;      // description — the name sold, verbatim (J-44); NULL → no cashTransLineDescr
  /**
   * art_group_id (`0011`) — a POINTER to a basicType 04 row (D-161); NULL/absent → no `artGroupID`.
   * Optional so a hand-built line that predates the field still type-checks; the reader always sets it.
   */
  readonly artGroupId?: string | null;
  /** ppu (`0011`, D-414) — `numeric(24,6)` as text, the VAT-inclusive unit price as sold; NULL/absent → no `ppu`. */
  readonly ppu?: string | null;
}

/** `transaction_payment` row. */
export interface SaftSourcePayment {
  readonly nr: string;                          // transaction_payment.nr
  readonly paymentType: string;                 // payment_type — the basicType 12 pointer, as stored
  readonly saftPredefinedBasicId: string | null; // saft_predefined_basic_id — NULL → gap PAYMENT_PREDEFINED
  readonly amountMinor: bigint;                 // amount_minor
  readonly empId: string;                       // emp_id
  readonly curCode: string | null;              // cur_code — NULL means the transaction's currency
  readonly exchRt: string | null;               // exch_rt
  readonly digitalPaymentRef: string | null;    // digital_payment_ref → paymentRefID
}

/**
 * `journal_transaction` row with its lines, payments and signing material.
 * `transDate` / `transTime` are the STORED renderings (signed bytes), passed through unchanged.
 */
export interface SaftSourceTransaction {
  readonly id: string;                          // journal_transaction.id
  readonly eventId: string;                     // event_id — the reverse join for event/transID
  readonly nr: string;
  readonly transId: string;
  readonly transType: string;                   // trans_type — the basicType 11 pointer, as signed
  /**
   * `saft_predefined_basic_id` (`0002` §4, a CHECK bounds it to the basicType 11 code domain) — the
   * transaction's OWN companion for the `transType` pointer. NULL at every write site today (O-20);
   * when a reviewed writer records it, the stored value wins over the `pendingAdvisor` mapping row
   * (D-1281). Optional so a hand-built transaction that predates the field still type-checks; the
   * reader always sets it. (No `1xxxx` literal here: AC-16.7's grep covers comments too.)
   */
  readonly saftPredefinedBasicId?: string | null;
  readonly transDate: string;                   // stored, 'YYYY-MM-DD'
  readonly transTime: string;                   // stored, 'hh:mm:ss'
  readonly empId: string;
  readonly transAmntInMinor: bigint;
  readonly transAmntExMinor: bigint;
  readonly currency: string;                    // as stored (looser than XSD Currencycode, R-D)
  readonly amntTp: AmountType;
  readonly voidTransaction: boolean;
  readonly trainingId: boolean;
  readonly signature: string;
  readonly previousSignature: string;
  readonly signedMessage: string;               // signed_message — the self-check target
  readonly keyVersion: string;                  // signing_key.key_version via signing_key_id
  readonly certificatePem: string;              // signing_key.certificate_pem via signing_key_id
  readonly lines: readonly SaftSourceLine[];    // ordered by nr
  readonly payments: readonly SaftSourcePayment[]; // ordered by nr
}

/** `cash_register` row, with its transactions in the window **in chain order** (`walkChain`). */
export interface SaftSourceRegister {
  readonly id: string;                          // cash_register.id (uuid)
  readonly locationId: string;                  // location_id
  readonly registerId: string;                  // register_id — registerID, and a signed field
  readonly transactions: readonly SaftSourceTransaction[];
}

/** `journal_event` row in the window, with the joins the assembler needs. */
export interface SaftSourceEvent {
  readonly eventId: string;                     // event_id
  readonly eventType: string;                   // event_type (the journal's own type)
  readonly saftEventType: string | null;        // saft_event_type — the eventType pointer (F-9 nullable)
  readonly cashRegisterId: string | null;       // cash_register_id — NULL carried as-is → gap NO_REGISTER
  readonly empId: string | null;                // employee.emp_id via employee_id — NULL → F-7
  readonly occurredAt: Date;                    // occurred_at — rendered to eventDate/eventTime by the assembler
  readonly transId: string | null;              // reverse join journal_transaction.event_id → trans_id
}

/**
 * First use of one VAT key over the company's **whole** history, not the window (D-199,
 * v1.5.3 §3.11). The key is the raw pair from `tax_rule`; minting `VAT<bp>` is the assembler's.
 */
export interface SaftSourceVatFirstUse {
  readonly rateBasisPoints: string;             // TaxRuleV1.rateBasisPoints
  readonly vatCode: string | null;              // TaxRuleV1.vatCode, NULL when the rule has none
  readonly firstUseDate: string;                // MIN(trans_date), 'YYYY-MM-DD'
}

/**
 * Which rows the snapshot holds (lane-lead decision, U-2a review F-1):
 * - `locations`: every `location` of the requested company.
 * - `registers`: every `cash_register` of the company, INCLUDING registers with zero transactions
 *   in the window (e.g. a register whose only in-window activity is events).
 * - `employees`: every `employee.emp_id` of the company, emp_id only.
 * - `events`: all in-window events of the company, each with its nullable `cashRegisterId`.
 * A location without a register is the assembler's (U-2c) to drop or gap: XSD `cashregister` is 1..U.
 */
export interface SaftSourceSnapshot {
  readonly company: SaftSourceCompany;
  readonly locations: readonly SaftSourceLocation[];      // every location of the company
  readonly registers: readonly SaftSourceRegister[];      // every cash_register of the company, even with no in-window transactions
  readonly employees: readonly SaftSourceEmployee[];      // every employee.emp_id of the company
  readonly events: readonly SaftSourceEvent[];            // all in-window events, nullable cashRegisterId
  readonly vatFirstUse: readonly SaftSourceVatFirstUse[];
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// SaftDocument — defined by U-2a (PLAN §4.4), produced by U-2c, serialized by U-2e.
//
// A typed tree mirroring XSD v1.0.4. ⚠️ TS PROPERTY ORDER IS NOT XSD ORDER. The reused §4.2 types
// in particular differ (`SaftAddress`, `SaftPeriod`, `SaftEmployeeDetail`, `SaftArticle`), and
// object key order guarantees nothing. U-2e MUST serialize from an explicit element-order table
// read from the XSD, never from property order. `SaftNonEmpty` encodes an XSD `1..U`. Every value
// is a string in its XSD lexical form.
//
// XSD optional elements DELIBERATELY NOT MODELLED (no source today; adding one is a contract
// change through tech-lead): header headerComment, userID, auditfileSender (O-8); company
// postalAddress, customersSuppliers, generalLedger; cashregister regDesc; event eventText,
// eventReport (item 7 — a report event is gap ITEM-7 instead); cashtransaction custSupID,
// periodNumber, bookDate, bookTime, invoiceID, refID, desc, vat, savings, discount, raise,
// rounding, receiptNum, receiptCopyNum, receiptProformaNum, receiptDeliveryNum; ctLine
// costPrice, costID, costObjID, projID, empID, lineAmntInAccID,
// cashTransLineDescr, lineDate, lineTime, savings, discount, raise; payment accID; the root's
// ds:Signature and Id attribute.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** XSD `1..U`: at least one. */
export type SaftNonEmpty<T> = readonly [T, ...T[]];

/** XSD `Flag` (`xsd:boolean`) in the lexical form we emit. */
export type SaftFlag = 'true' | 'false';

/** XSD `Currencycode` — v1.0.4 enumerates exactly these two (R-D). */
export type SaftCurrencyCode = 'DKK' | 'EUR';

/** `basicType` values the writer emits (PLAN §4.3). Code-list values, not pointers. */
export type SaftBasicType = '04' | '05' | '11' | '12' | '13';

/** auditfile/header — XSD:32-89. */
export interface SaftDocHeader {
  readonly fiscalYear: string;              // String9, 'YYYY' or 'YYYY-YYYY'
  readonly startDate: string;               // date — the financial year (D-197)
  readonly endDate: string;                 // date
  readonly curCode: SaftCurrencyCode;
  readonly dateCreated: string;             // date, Copenhagen
  readonly timeCreated: string;             // time, Copenhagen, DST-adjusted
  readonly softwareDesc: string;            // String100
  readonly softwareVersion: string;         // String20
  readonly softwareCompanyName: string;     // String100 — never invented (D-195)
  readonly auditfileVersion: string;        // IdentificationString36 — '1.0.4'
}

/** company/vatCodeDetails/vatCodeDetail — XSD:208-223. */
export interface SaftDocVatCodeDetail {
  readonly vatCode: string;                 // String20 — explicit or minted VAT<bp> (D-199)
  readonly dateOfEntry: string;             // date — first use over all history
  readonly vatDesc?: string;                // String100
  readonly standardVatCode: string;         // String9 — Code list §3 value, never a rate (R6)
}

/** company/basics/basic — XSD:294-315. `basicID` unique across ALL types (RESEARCH §0.3). */
export interface SaftDocBasic {
  readonly basicType: SaftBasicType;        // String9
  readonly basicID: string;                 // IdentificationString36 — the pointer value
  readonly predefinedBasicID?: string;      // String9 — (M) for 11/12/13; absent for 05
  readonly basicDesc: string;               // String999
}

/** cashregister/event — XSD:343-839 (eventText and eventReport not modelled). */
export interface SaftDocEvent {
  readonly eventID: string;                 // IdentificationString36
  readonly eventType: string;               // IdentificationString36 — pointer into basics
  readonly transID?: string;                // IdentificationString36 — (M) per TRANS_ID_REQUIRED_EVENT_CODES
  readonly empID: string;                   // IdentificationString36
  readonly eventDate: string;               // date
  readonly eventTime: string;               // time
}

/** ctLine/vat — XSD:926-948. `vatCode` is always emitted: it is the AC-16.6 pointer. */
export interface SaftDocCtLineVat {
  readonly vatCode: string;                 // String20 — pointer → vatCodeDetail/vatCode
  readonly vatPerc?: string;                // Decimal8
  readonly vatAmnt: string;                 // Amount2decimals
  readonly vatAmntTp?: AmountType;          // Debitcredittype
  readonly vatBasAmnt?: string;             // Amount2decimals
  readonly accID?: string;                  // IdentificationString36
}

/** cashtransaction/ctLine — XSD:872-1002 (modelled children only). */
export interface SaftDocCtLine {
  readonly nr: string;                      // IdentificationString36
  readonly lineID: string;                  // IdentificationString36
  readonly lineType: string;                // IdentificationString36 — pointer into basics (05)
  readonly artGroupID?: string;             // IdentificationString36, 0..1 — pointer into basics (04); XSD puts it BEFORE artID
  readonly artID?: string;                  // IdentificationString36 — (M) for the transType codes v1.0.9 lists (RESEARCH §2)
  readonly qnt?: string;                    // Amount6decimals — (M) likewise
  readonly lineAmntIn: string;              // Amount2decimals
  readonly lineAmntEx: string;              // Amount2decimals
  readonly amntTp: AmountType;              // Debitcredittype
  readonly ppu?: string;                    // Amount6decimals, 0..1 — XSD puts it AFTER amntTp; VAT-inclusive (D-414)
  /**
   * String9999, 0..1 — `transaction_line.description` verbatim (J-44); `undefined` omits it. Required
   * so every hand-built line states it (A8); `undefined`, not `null`, because a null leaf is refused.
   */
  readonly cashTransLineDescr: string | undefined;
  readonly vat?: SaftDocCtLineVat;          // 0..1
}

/** cashtransaction/payment — XSD:1089-1114 (accID not modelled). */
export interface SaftDocPayment {
  readonly paymentType: string;             // IdentificationString36 — pointer into basics (12)
  readonly paidAmnt: string;                // Amount2decimals
  readonly empID: string;                   // IdentificationString36
  readonly curCode?: SaftCurrencyCode;
  readonly exchRt?: string;                 // Amount6decimals
  readonly paymentRefID?: string;           // String999
}

/** cashregister/cashtransaction — XSD:840-1130 (modelled children only). */
export interface SaftDocCashTransaction {
  readonly nr: string;                      // IdentificationString36 — signed
  readonly transID: string;                 // IdentificationString36 — signed
  readonly transType: string;               // IdentificationString36 — signed; pointer into basics (11)
  readonly transAmntIn: string;             // Amount2decimals — signed
  readonly transAmntEx: string;             // Amount2decimals — signed
  readonly amntTp: AmountType;              // Debitcredittype
  readonly empID: string;                   // IdentificationString36 — signed
  readonly transDate: string;               // date — signed, stored bytes
  readonly transTime: string;               // time — signed, stored bytes
  readonly ctLines: readonly SaftDocCtLine[];       // ctLine 0..U, (M) by predefined code
  readonly payments: readonly SaftDocPayment[];     // payment 0..U, (M) by predefined code
  readonly signature: string;               // String999
  readonly keyVersion: string;              // String50
  readonly certificateData: string;         // xsd:string — PEM as stored
  readonly voidTransaction: SaftFlag;
  readonly trainingID: SaftFlag;
}

/** location/cashregister — XSD:338-1133. XSD order: registerID, (regDesc), event*, cashtransaction*. */
export interface SaftDocCashRegister {
  readonly registerID: string;              // String100 — signed
  readonly events: readonly SaftDocEvent[];                     // 0..U
  readonly cashtransactions: readonly SaftDocCashTransaction[]; // 0..U
}

/** company/location — XSD:319-1136. */
export interface SaftDocLocation {
  readonly name?: string;                   // String100
  readonly streetAddresses: SaftNonEmpty<SaftAddress>;
  readonly cashregisters: SaftNonEmpty<SaftDocCashRegister>;
}

/**
 * auditfile/company — XSD:90-1140. Each wrapper (`vatCodeDetails`, `periods`, `employees`,
 * `articles`, `basics`) is emitted exactly once, holding the non-empty list.
 */
export interface SaftDocCompany {
  readonly companyIdent: string;            // IdentificationString36 — company.cvr, signed
  readonly companyName: string;             // String100
  readonly taxRegistrationCountry: string;  // Countrycode
  readonly taxRegIdent?: string;            // String50 — the CVR when the country is DK
  readonly streetAddresses: SaftNonEmpty<SaftAddress>;
  readonly vatCodeDetails: SaftNonEmpty<SaftDocVatCodeDetail>;
  readonly periods: SaftNonEmpty<SaftPeriod>;
  readonly employees: SaftNonEmpty<SaftEmployeeDetail>;   // only referenced employees (D-196)
  readonly articles: SaftNonEmpty<SaftArticle>;
  readonly basics: SaftNonEmpty<SaftDocBasic>;
  readonly locations: SaftNonEmpty<SaftDocLocation>;
}

/** auditfile — the root, in namespace `urn:StandardAuditFile-Taxation-CashRegister:DK`. */
export interface SaftDocument {
  readonly header: SaftDocHeader;
  readonly company: SaftDocCompany;
}
