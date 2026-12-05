/**
 * `assembleSaft` — PLAN §4.4, build unit U-2c. Pure: no I/O, no clock, no DB.
 *
 * Turns a `SaftSourceSnapshot` (rows as read, U-2b) plus master data and the S-5 mapping into a
 * typed `SaftDocument` for the serializer (U-2e), or into the full list of named gaps.
 *
 * The three outcomes (D-192):
 *   - **gap**: data the schema does not have yet (an address, a name, a description, a mapping
 *     row). ALL of them are collected before returning. None is filled with a default.
 *   - **refusal**: data that is present but wrong (a negative amount, a currency the XSD cannot
 *     carry, a `basicID` collision, a signed field that no longer reproduces `signed_message`, …).
 *     Thrown as `SaftExportError` whether or not gaps exist: every refusal check (including the
 *     structural `EMPTY_ELEMENT` and pointer-resolution checks) runs BEFORE the gap return, so corrupt
 *     data is never hidden behind incomplete data.
 *   - **document**: only when there is no gap.
 *
 * ⚠️ AC-16.7: this file names no Code-list value of the `1xxxx` shape. Every predefined code comes
 * from the injected `SaftCodeMapping` or from a stored row; the transID rule comes from
 * `TRANS_ID_REQUIRED_EVENT_CODES` in `mapping-defaults.ts`.
 *
 * Judgement calls made here (each in the U-2c report):
 *   - A location with no register is DROPPED (XSD `cashregister` is 1..U, D-208). No gap code
 *     describes it, and nothing about it is missing.
 *   - A line with no `artID` is gap CAT whatever its transType. v1.0.9 makes `artID` mandatory only
 *     for some predefined codes, but that list is a Code-list fact that would have to live in
 *     `mapping-defaults.ts` (a contract change). Both default sale codes require it, so today the
 *     conservative reading and the precise one agree.
 *   - A report event (gap ITEM-7) is recognised by its pointer value (`report.x_generated`/
 *     `report.z_generated`) AND by its mapped code (`EVENT_REPORT_REQUIRED_EVENT_CODES`, U-2d sweep), so a
 *     mapping that sends another pointer to a report code cannot emit an event without its eventReport.
 *   - A payment whose stored predefined code requires `paymentRefID` (`PAYMENT_REF_REQUIRED_CODES`) and
 *     has no `digital_payment_ref` is gap PAYMENT_REF (J-13).
 *   - v1.0.9's other mandatory-if-available rules (U-2d sweep, J-13): a NULL `qnt` under a code in
 *     `QNT_REQUIRED_TRANS_CODES` is gap QNT_MISSING; no payment under a code in `PAYMENT_REQUIRED_TRANS_CODES`
 *     is gap NO_PAYMENT; both waived for a void transaction, as v1.0.9 waives them. One `paymentRefID` on two
 *     PAYMENT_REF_REQUIRED_CODES payments is refusal DUPLICATE_PAYMENT_REF.
 *   - A 1..U list that nothing in the window populates (e.g. a window with no transactions, so no
 *     `header/curCode`) is refusal `EMPTY_ELEMENT`: no gap code describes it and no default may fill it.
 *     A list left empty only because its members are gapped (e.g. every line lacks `artID`) is the gap's.
 *   - `event/transID` must name a transaction emitted in the same file. One that does not (e.g. its
 *     sale was filtered out by `scope.includeTraining`/`includeVoided`) is refusal `DANGLING_POINTER`,
 *     as a dangling empID is. The event is never silently dropped. (A sale filtered from mid-file leaves an
 *     nr hole, which is refused `NR_NOT_CONTINUOUS` first — P3-1, J-40.)
 *   - Events keep the reader's order (event_id, lane decision J-5); they are never re-sorted by
 *     `occurredAt`, which a clock adjustment makes unreliable.
 *   - `company/taxRegIdent` is omitted. It is optional, and a Danish VAT registration number is not
 *     always the CVR, so emitting the CVR there would claim something the data does not hold.
 *   - Two stored predefined codes for one `paymentType` is `BASIC_ID_COLLISION`: one `basic` row
 *     cannot carry both.
 */
import { AUTHORITY_PINS } from '../contract/types';
import type { CanonicalTransactionFields, ConsecutiveNumber, TransId } from '../contract/types';
import { copenhagenRendering } from '../core/finalise';
import { deriveCtLineVat } from '../core/tax';
import { canonicalMessage, CanonicalFormatError, formatAmount } from '../format/canonical';
import {
  EVENT_REPORT_REQUIRED_EVENT_CODES,
  PAYMENT_REF_REQUIRED_CODES,
  PAYMENT_REQUIRED_TRANS_CODES,
  QNT_REQUIRED_TRANS_CODES,
  TRANS_ID_REQUIRED_EVENT_CODES,
} from './mapping-defaults';
import type { SaftCodeMapping } from './mapping-defaults';
import { SaftExportError } from './types';
import type {
  SaftAddress,
  SaftArticle,
  SaftBasicType,
  SaftCurrencyCode,
  SaftDocBasic,
  SaftDocCashRegister,
  SaftDocCashTransaction,
  SaftDocCtLine,
  SaftDocEvent,
  SaftDocHeader,
  SaftDocLocation,
  SaftDocPayment,
  SaftDocument,
  SaftDocVatCodeDetail,
  SaftEmployeeDetail,
  SaftExportRequest,
  SaftGap,
  SaftGapCode,
  SaftGapOwner,
  SaftMasterData,
  SaftNonEmpty,
  SaftPeriod,
  SaftRefusalRule,
  SaftSourceEvent,
  SaftSourceLine,
  SaftSourcePayment,
  SaftSourceSnapshot,
  SaftSourceTransaction,
} from './types';

type AssembleResult =
  | { readonly kind: 'document'; readonly doc: SaftDocument }
  | { readonly kind: 'gaps'; readonly gaps: readonly SaftGap[] };

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Constants: Code-list `basicType` values (§4.3) and element paths. No `1xxxx` value here.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The only `basicType` values the writer emits, typed by the closed union (U-1 verify F2). */
const BASIC_TYPE = {
  artGroup: '04',
  lineType: '05',
  transType: '11',
  paymentType: '12',
  eventType: '13',
} as const satisfies Record<string, SaftBasicType>;

const CURRENCIES: ReadonlySet<string> = new Set<SaftCurrencyCode>(['DKK', 'EUR']);

/** Pointer values whose event needs `eventReport`, which is item 7's (gap ITEM-7). */
const REPORT_EVENT_TYPES: ReadonlySet<string> = new Set(['report.x_generated', 'report.z_generated']);

/** `header/auditfileVersion`: the XSD annotation version, `v1.0.4` → `1.0.4` (RESEARCH §1). */
const AUDITFILE_VERSION = AUTHORITY_PINS.xsd.replace(/^v/, '');

const EL = {
  fiscalYear: 'auditfile/header/fiscalYear',
  softwareCompanyName: 'auditfile/header/softwareCompanyName',
  curCode: 'auditfile/header/curCode',
  companyStreetAddress: 'auditfile/company/streetAddress',
  taxRegistrationCountry: 'auditfile/company/taxRegistrationCountry',
  vatCodeDetail: 'auditfile/company/vatCodeDetails/vatCodeDetail',
  period: 'auditfile/company/periods/period',
  employee: 'auditfile/company/employees/employee',
  article: 'auditfile/company/articles/article',
  basic: 'auditfile/company/basics/basic',
  basicDesc: 'auditfile/company/basics/basic/basicDesc',
  predefinedBasicID: 'auditfile/company/basics/basic/predefinedBasicID',
  location: 'auditfile/company/location',
  locationStreetAddress: 'auditfile/company/location/streetAddress',
  cashregister: 'auditfile/company/location/cashregister',
  event: 'auditfile/company/location/cashregister/event',
  eventType: 'auditfile/company/location/cashregister/event/eventType',
  eventEmpID: 'auditfile/company/location/cashregister/event/empID',
  eventTransID: 'auditfile/company/location/cashregister/event/transID',
  eventReport: 'auditfile/company/location/cashregister/event/eventReport',
  paymentRefID: 'auditfile/company/location/cashregister/cashtransaction/payment/paymentRefID',
  payment: 'auditfile/company/location/cashregister/cashtransaction/payment',
  ctLineQnt: 'auditfile/company/location/cashregister/cashtransaction/ctLine/qnt',
  ctLineArtID: 'auditfile/company/location/cashregister/cashtransaction/ctLine/artID',
} as const;

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Small helpers
// ─────────────────────────────────────────────────────────────────────────────────────────────────

function refuse(rule: SaftRefusalRule, subject: string, message: string): never {
  throw new SaftExportError(rule, subject, `${rule}: ${subject}: ${message}`);
}

/** Own-property lookup, so a pointer value such as `constructor` never hits the prototype. */
function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** J-41 / A3: the schema's own `journal_transaction.nr` pattern (`0002` CHECK), so `"0"` is refused. */
const COUNTER_NR = /^[1-9][0-9]*$/;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * J-40/J-41 (PLAN §6.4, §6.4.6 A1/A3/A4/A9): v1.0.9 (validate_value_test.py:233-291) requires the distinct
 * `cashtransaction/nr` values of the whole file, sorted, to step by exactly 1. Stricter than v1.0.9: only the
 * schema's counter shape, no duplicate, nothing above 2^53-1 (v1.0.9 compares floats), no dash fallback.
 * Compared as BigInt. The first nr need not be 1 (J-43). Only `cashtransaction/nr` is checked (A9).
 */
function refuseNrHoles(txs: readonly SaftDocCashTransaction[]): void {
  const seen = new Set<string>();
  const nrs: bigint[] = [];
  for (const t of txs) {
    if (!COUNTER_NR.test(t.nr)) {
      refuse('NR_NOT_CONTINUOUS', `nr ${t.nr} is not a decimal counter value`, 'continuity is provable only for the counter\'s own shape');
    }
    const n = BigInt(t.nr);
    if (n > MAX_SAFE) {
      refuse('NR_NOT_CONTINUOUS', `nr ${t.nr} exceeds 2^53-1`, 'v1.0.9 compares nr as a float, so its continuity cannot be judged');
    }
    if (seen.has(t.nr)) refuse('NR_NOT_CONTINUOUS', `nr ${t.nr} appears more than once`, 'one counter value carries one transaction');
    seen.add(t.nr);
    nrs.push(n);
  }
  nrs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const first = nrs[0];
  const last = nrs[nrs.length - 1];
  for (let i = 1; i < nrs.length; i += 1) {
    const prev = nrs[i - 1]!;
    const cur = nrs[i]!;
    if (cur === prev + 1n) continue;
    const missing = last! - first! + 1n - BigInt(nrs.length);
    refuse(
      'NR_NOT_CONTINUOUS',
      `nr ${prev} → ${cur}`,
      `${missing} counter value(s) between nr ${first!} and nr ${last!} are missing from the file; ` +
        'v1.0.9 rejects it (NOT_CONTINOUS_NUMBERING)',
    );
  }
}

/** XSD `1..U`: refuses an empty list rather than emitting an invalid wrapper. */
function nonEmpty<T>(items: readonly T[], element: string): SaftNonEmpty<T> {
  const [first, ...rest] = items;
  if (first === undefined) {
    refuse('EMPTY_ELEMENT', element, 'is 1..U in XSD v1.0.4 and nothing in the window populates it');
  }
  return [first, ...rest];
}

/** D-199: the rule's own vatCode, or `VAT<rateBasisPoints>` when it has none. */
function resolveVatCode(explicit: string | null, rateBasisPoints: string): string {
  return explicit ?? `VAT${rateBasisPoints}`;
}

class GapCollector {
  private readonly byKey = new Map<string, SaftGap>();

  add(code: SaftGapCode, element: string, subject: string, owner: SaftGapOwner): void {
    const key = `${code}\u0000${element}\u0000${subject}`;
    if (!this.byKey.has(key)) this.byKey.set(key, { code, element, subject, owner });
  }

  get size(): number {
    return this.byKey.size;
  }

  /** ALL gaps, sorted (code, element, subject), PLAN §4.1. */
  sorted(): readonly SaftGap[] {
    return [...this.byKey.values()].sort(
      (a, b) => compare(a.code, b.code) || compare(a.element, b.element) || compare(a.subject, b.subject),
    );
  }
}

interface BasicDraft {
  readonly basicType: SaftBasicType;
  readonly basicID: string;
  readonly predefinedBasicID: string | undefined;
  readonly basicDesc: string | undefined;
}

/**
 * The `basics` block: one row per distinct pointer value per type, and `basicID` unique across
 * ALL types. v1.0.9 resolves a pointer by `basicID` alone and ignores `basicType` (RESEARCH §0.3).
 */
class BasicsRegistry {
  private readonly rows = new Map<string, BasicDraft>();

  register(draft: BasicDraft): void {
    const existing = this.rows.get(draft.basicID);
    if (existing === undefined) {
      this.rows.set(draft.basicID, draft);
      return;
    }
    if (existing.basicType !== draft.basicType) {
      refuse(
        'BASIC_ID_COLLISION',
        `basicID ${draft.basicID}`,
        `is used as basicType ${existing.basicType} and as basicType ${draft.basicType}; ` +
          'v1.0.9 resolves pointers by basicID alone, so one of them would resolve to the wrong row',
      );
    }
    if (
      existing.predefinedBasicID !== undefined &&
      draft.predefinedBasicID !== undefined &&
      existing.predefinedBasicID !== draft.predefinedBasicID
    ) {
      refuse(
        'BASIC_ID_COLLISION',
        `basicID ${draft.basicID}`,
        `basicType ${draft.basicType} carries two predefined codes (${existing.predefinedBasicID}, ` +
          `${draft.predefinedBasicID}); one basic row can carry only one`,
      );
    }
    if (existing.predefinedBasicID === undefined && draft.predefinedBasicID !== undefined) {
      this.rows.set(draft.basicID, { ...existing, predefinedBasicID: draft.predefinedBasicID });
    }
  }

  has(basicID: string): boolean {
    return this.rows.has(basicID);
  }

  get size(): number {
    return this.rows.size;
  }

  /** Called only when there are no gaps, so every draft has its description. */
  build(): readonly SaftDocBasic[] {
    const out: SaftDocBasic[] = [];
    for (const d of this.rows.values()) {
      if (d.basicDesc === undefined) continue; // unreachable without a recorded gap
      out.push(
        d.predefinedBasicID === undefined
          ? { basicType: d.basicType, basicID: d.basicID, basicDesc: d.basicDesc }
          : { basicType: d.basicType, basicID: d.basicID, predefinedBasicID: d.predefinedBasicID, basicDesc: d.basicDesc },
      );
    }
    return out.sort((a, b) => compare(a.basicType, b.basicType) || compare(a.basicID, b.basicID));
  }
}

interface VatUse {
  readonly rateBasisPoints: string;
  readonly standardVatCode: string;
}

/** An exported instant, for the PERIODS coverage check. */
interface DatedRow {
  readonly subject: string;
  readonly date: string;
  readonly time: string;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// The assembler
// ─────────────────────────────────────────────────────────────────────────────────────────────────

// src/export/assemble.ts — pure; no I/O
export function assembleSaft(
  snap: SaftSourceSnapshot, master: SaftMasterData, mapping: SaftCodeMapping, req: SaftExportRequest,
): { readonly kind: 'document'; readonly doc: SaftDocument } | { readonly kind: 'gaps'; readonly gaps: readonly SaftGap[] } {
  return new Assembly(snap, master, mapping, req).run();
}

class Assembly {
  private readonly gaps = new GapCollector();
  private readonly basics = new BasicsRegistry();
  private readonly vatCodes = new Map<string, VatUse>();
  private readonly currencies = new Set<string>();
  private readonly empIds = new Set<string>();
  private readonly artIds = new Set<string>();
  private readonly emittedTransIds = new Set<string>();
  /** paymentRefID → the payment that first carried it, among PAYMENT_REF_REQUIRED_CODES payments (O-7). */
  private readonly paymentRefs = new Map<string, string>();
  private lineWithoutArtId = false;
  private readonly dated: DatedRow[] = [];
  private readonly knownEmpIds: ReadonlySet<string>;
  private readonly companySubject: string;

  constructor(
    private readonly snap: SaftSourceSnapshot,
    private readonly master: SaftMasterData,
    private readonly mapping: SaftCodeMapping,
    private readonly req: SaftExportRequest,
  ) {
    this.knownEmpIds = new Set(snap.employees.map((e) => e.empId));
    this.companySubject = `company ${snap.company.cvr}`;
  }

  run(): AssembleResult {
    const { snap } = this;

    // Registers → locations. A register on a location the snapshot does not hold is dangling.
    const locationIds = new Set(snap.locations.map((l) => l.id));
    const registerIds = new Set(snap.registers.map((r) => r.id));
    for (const r of snap.registers) {
      if (!locationIds.has(r.locationId)) {
        refuse('DANGLING_POINTER', `register ${r.registerId} → location ${r.locationId}`, 'location is not in the snapshot');
      }
    }

    // Transactions, per register, in the chain order the snapshot carries.
    const transactionsByRegister = new Map<string, SaftDocCashTransaction[]>();
    for (const r of snap.registers) {
      const out: SaftDocCashTransaction[] = [];
      for (const t of r.transactions) {
        if (t.trainingId && !this.mapping.scope.includeTraining) continue;
        if (t.voidTransaction && !this.mapping.scope.includeVoided) continue;
        out.push(this.transaction(t, r.registerId));
        this.emittedTransIds.add(t.transId);
      }
      transactionsByRegister.set(r.id, out);
    }

    // J-40…J-42 / A1: nr continuity over exactly the transactions that will be serialised (after scope
    // filtering; the window cut is the reader's), across ALL registers. Immediately after the loop, so it
    // precedes the event loop's DANGLING_POINTER for a filtered sale, the structural refusals and the gap return.
    refuseNrHoles([...transactionsByRegister.values()].flat());

    // Events, placed only under their own register (D-201), in the reader's order (J-5: by event_id,
    // never by occurredAt).
    const eventsByRegister = new Map<string, SaftDocEvent[]>();
    for (const e of snap.events) {
      const placed = this.event(e);
      if (e.cashRegisterId === null) {
        this.gaps.add('NO_REGISTER', EL.event, `event ${e.eventId}`, 'advisor');
        continue;
      }
      if (!registerIds.has(e.cashRegisterId)) {
        refuse('DANGLING_POINTER', `event ${e.eventId} → register ${e.cashRegisterId}`, 'register is not in the snapshot');
      }
      if (placed === undefined) continue;
      const list = eventsByRegister.get(e.cashRegisterId) ?? [];
      list.push(placed);
      eventsByRegister.set(e.cashRegisterId, list);
    }

    if (this.currencies.size > 1) {
      refuse(
        'MIXED_CURRENCY',
        this.companySubject,
        `the window holds ${[...this.currencies].sort(compare).join(' and ')}; one header/curCode cannot represent both`,
      );
    }

    // Master data: each absence is a named gap.
    const header = this.header();
    const company = this.companyMaster();
    const periods = this.periods();
    const employees = this.employees();
    const articles = this.articles();
    const vatCodeDetails = this.vatCodeDetails();

    const draftLocations: Array<{ readonly name: string; readonly addresses: readonly SaftAddress[]; readonly registers: SaftDocCashRegister[] }> = [];
    for (const loc of snap.locations) {
      const registers = snap.registers.filter((r) => r.locationId === loc.id);
      if (registers.length === 0) continue; // dropped: XSD cashregister is 1..U (D-208)
      const addresses = this.master.locationAddresses?.get(loc.id) ?? [];
      if (addresses.length === 0) {
        this.gaps.add('F-5', EL.locationStreetAddress, `location ${loc.id}`, 'saft-schema');
      }
      draftLocations.push({
        name: loc.name,
        addresses,
        registers: registers.map((r) => ({
          registerID: r.registerId,
          events: eventsByRegister.get(r.id) ?? [],
          cashtransactions: transactionsByRegister.get(r.id) ?? [],
        })),
      });
    }

    // Every refusal runs before the gap return: corrupt is never hidden behind incomplete.
    this.refuseStructuralDefects(draftLocations.flatMap((d) => d.registers), draftLocations.length);

    if (this.gaps.size > 0) return { kind: 'gaps', gaps: this.gaps.sorted() };

    // No gaps from here on: header and company are complete by construction.
    const [curCode] = [...this.currencies];
    if (curCode === undefined || header === undefined || company === undefined) {
      throw new Error('assembleSaft: header/company/curCode incomplete without a gap or refusal (internal invariant)');
    }

    const locations: SaftDocLocation[] = draftLocations.map((d) => ({
      ...(d.name.length > 0 ? { name: d.name } : {}),
      streetAddresses: nonEmpty(d.addresses, EL.locationStreetAddress),
      cashregisters: nonEmpty(d.registers, EL.cashregister),
    }));

    const doc: SaftDocument = {
      header: { ...header, curCode: curCode as SaftCurrencyCode },
      company: {
        companyIdent: snap.company.cvr,
        companyName: snap.company.name,
        taxRegistrationCountry: company.taxRegistrationCountry,
        streetAddresses: company.streetAddresses,
        vatCodeDetails: nonEmpty(vatCodeDetails, EL.vatCodeDetail),
        periods: nonEmpty(periods, EL.period),
        employees: nonEmpty(employees, EL.employee),
        articles: nonEmpty(articles, EL.article),
        basics: nonEmpty(this.basics.build(), EL.basic),
        locations: nonEmpty(locations, EL.location),
      },
    };
    return { kind: 'document', doc };
  }

  /**
   * Refusals that do not depend on master data, run before the gap return:
   * a 1..U list the window cannot populate (`EMPTY_ELEMENT`), and AC-16.6 pointer resolution
   * (`DANGLING_POINTER`) over the emitted registers.
   */
  private refuseStructuralDefects(registers: readonly SaftDocCashRegister[], locationCount: number): void {
    const empty = (isEmpty: boolean, element: string, why: string): void => {
      if (isEmpty) refuse('EMPTY_ELEMENT', element, `is 1..U in XSD v1.0.4 and ${why}`);
    };
    empty(this.currencies.size === 0, EL.curCode, 'no transaction in the window carries a currency');
    empty(this.vatCodes.size === 0, EL.vatCodeDetail, 'no line in the window uses a VAT rule');
    empty(this.empIds.size === 0, EL.employee, 'nothing in the window references an employee');
    empty(this.artIds.size === 0 && !this.lineWithoutArtId, EL.article, 'no line in the window references an article');
    empty(this.basics.size === 0, EL.basic, 'nothing in the window points into basics');
    empty(locationCount === 0, EL.location, 'no location of the company has a register');

    const check = (ok: boolean, what: string): void => {
      if (!ok) refuse('DANGLING_POINTER', what, 'does not resolve in the document');
    };
    for (const reg of registers) {
      for (const e of reg.events) check(this.basics.has(e.eventType), `eventType ${e.eventType}`);
      for (const t of reg.cashtransactions) {
        check(this.basics.has(t.transType), `transType ${t.transType}`);
        for (const p of t.payments) check(this.basics.has(p.paymentType), `paymentType ${p.paymentType}`);
        for (const l of t.ctLines) {
          check(this.basics.has(l.lineType), `lineType ${l.lineType}`);
          if (l.artGroupID !== undefined) check(this.basics.has(l.artGroupID), `artGroupID ${l.artGroupID}`);
          if (l.vat !== undefined) check(this.vatCodes.has(l.vat.vatCode), `vatCode ${l.vat.vatCode}`);
        }
      }
    }
  }

  // ── header & company master data ──────────────────────────────────────────────────────────────

  private header(): Omit<SaftDocHeader, 'curCode'> | undefined {
    const { software, fiscalYear } = this.master;
    if (fiscalYear === undefined) this.gaps.add('FISCAL_YEAR', EL.fiscalYear, this.companySubject, 'saft-schema');
    if (software.softwareCompanyName === undefined) {
      this.gaps.add('SOFTWARE_COMPANY_NAME', EL.softwareCompanyName, this.companySubject, 'human');
    }
    if (fiscalYear === undefined || software.softwareCompanyName === undefined) return undefined;
    const created = copenhagenRendering(this.req.createdAt);
    return {
      fiscalYear: fiscalYear.fiscalYear,
      startDate: fiscalYear.startDate,
      endDate: fiscalYear.endDate,
      dateCreated: created.transDate,
      timeCreated: created.transTime,
      softwareDesc: software.softwareDesc,
      softwareVersion: software.softwareVersion,
      softwareCompanyName: software.softwareCompanyName,
      auditfileVersion: AUDITFILE_VERSION,
    };
  }

  private companyMaster():
    | { readonly taxRegistrationCountry: string; readonly streetAddresses: SaftNonEmpty<SaftAddress> }
    | undefined {
    // The country gap and the address gap fire independently (S-U-A, J-22 / D-303): a company with
    // addresses but no country is missing its country only, and vice versa. Absent `company` fires both.
    const c = this.master.company;
    const [first, ...rest] = c?.streetAddresses ?? [];
    if (first === undefined) {
      this.gaps.add('F-4', EL.companyStreetAddress, this.companySubject, 'saft-schema');
    }
    const country = c?.taxRegistrationCountry;
    if (country === undefined) {
      this.gaps.add('F-4', EL.taxRegistrationCountry, this.companySubject, 'saft-schema');
    }
    if (first === undefined || country === undefined) return undefined;
    return { taxRegistrationCountry: country, streetAddresses: [first, ...rest] };
  }

  /** Periods are company master data, never the request window (D-197); every exported instant must fall in one. */
  private periods(): readonly SaftPeriod[] {
    const periods = this.master.periods ?? [];
    if (periods.length === 0) {
      this.gaps.add('PERIODS', EL.period, this.companySubject, 'saft-schema');
      return [];
    }
    for (const row of this.dated) {
      const at = `${row.date}T${row.time}`;
      const covered = periods.some(
        (p) => `${p.startDatePeriod}T${p.startTimePeriod}` <= at && at <= `${p.endDatePeriod}T${p.endTimePeriod}`,
      );
      if (!covered) this.gaps.add('PERIODS', EL.period, row.subject, 'saft-schema');
    }
    return periods;
  }

  /** Only employees the file references (D-196). Names are never derived (D-201). */
  private employees(): readonly SaftEmployeeDetail[] {
    const out: SaftEmployeeDetail[] = [];
    for (const empId of [...this.empIds].sort(compare)) {
      const detail = this.master.employees?.get(empId);
      if (detail === undefined) {
        this.gaps.add('F-6', EL.employee, `empID ${empId}`, 'item-5');
        continue;
      }
      out.push(detail);
    }
    return out;
  }

  private articles(): readonly SaftArticle[] {
    const out: SaftArticle[] = [];
    for (const artId of [...this.artIds].sort(compare)) {
      const article = this.master.articles?.get(artId);
      if (article === undefined) {
        this.gaps.add('CAT', EL.article, `artID ${artId}`, 'catalogue');
        continue;
      }
      out.push(article);
    }
    return out;
  }

  /** One row per vatCode used in the window; `dateOfEntry` is first use over ALL history (D-199). */
  private vatCodeDetails(): readonly SaftDocVatCodeDetail[] {
    const out: SaftDocVatCodeDetail[] = [];
    for (const [vatCode, use] of [...this.vatCodes].sort(([a], [b]) => compare(a, b))) {
      const [dateOfEntry] = this.snap.vatFirstUse
        .filter((f) => f.rateBasisPoints === use.rateBasisPoints && resolveVatCode(f.vatCode, f.rateBasisPoints) === vatCode)
        .map((f) => f.firstUseDate)
        .sort(compare);
      if (dateOfEntry === undefined) {
        refuse('DANGLING_POINTER', `vatCode ${vatCode}`, 'is used in the window but has no first-use row in the snapshot');
      }
      const vatDesc = this.master.vatDesc?.get(vatCode);
      out.push({
        vatCode,
        dateOfEntry,
        ...(vatDesc !== undefined ? { vatDesc } : {}),
        standardVatCode: use.standardVatCode,
      });
    }
    return out;
  }

  // ── transactions ───────────────────────────────────────────────────────────────────────────────

  private transaction(t: SaftSourceTransaction, registerId: string): SaftDocCashTransaction {
    const subject = `transaction nr ${t.nr}`;

    if (!CURRENCIES.has(t.currency)) {
      refuse('CURRENCY_NOT_DKK_EUR', subject, `currency ${JSON.stringify(t.currency)} is not an XSD v1.0.4 Currencycode`);
    }
    this.currencies.add(t.currency);
    if (t.transAmntInMinor < 0n || t.transAmntExMinor < 0n) {
      refuse('NEGATIVE_AMOUNT', subject, 'amounts are magnitudes; the sign is carried by amntTp (P-D7)');
    }

    this.signedSelfCheck(t, registerId, subject);

    const mapped = own(this.mapping.transType, t.transType);
    // D-1281 / O-20: the stored journal code is the record and wins over the `pendingAdvisor` mapping
    // row; the mapping still supplies `basicDesc` and is the fallback while the column is NULL (every
    // write site today). A stored code with no mapping row has no description source — `saft_basic`
    // holds types 05/12 only (J-23) — so that fails closed as S5_MAPPING, never an invented desc.
    const stored = t.saftPredefinedBasicId ?? undefined;
    const predefined = stored ?? mapped?.predefinedBasicID;
    if (mapped === undefined) {
      this.gaps.add(
        'S5_MAPPING',
        stored === undefined ? EL.predefinedBasicID : EL.basicDesc,
        `transType ${t.transType}`,
        'advisor',
      );
    }
    this.basics.register({
      basicType: BASIC_TYPE.transType,
      basicID: t.transType,
      predefinedBasicID: predefined,
      basicDesc: mapped?.basicDesc,
    });

    this.referenceEmployee(t.empId, subject);
    this.dated.push({ subject, date: t.transDate, time: t.transTime });

    // v1.0.9 mandatory-if-available rules keyed on the transType code, waived for a void transaction
    // (variables_value_test.py:447-456, :467-471). Missing data, so gaps (J-13), never a default.
    // D-1281: the effective code is the stored one when present, else the mapping's.
    const code = predefined;
    if (code !== undefined && !t.voidTransaction) {
      if (QNT_REQUIRED_TRANS_CODES.has(code)) {
        for (const l of t.lines) {
          if (l.qnt === null) this.gaps.add('QNT_MISSING', EL.ctLineQnt, `${subject} line nr ${l.nr}`, 'catalogue');
        }
      }
      if (PAYMENT_REQUIRED_TRANS_CODES.has(code) && t.payments.length === 0) {
        this.gaps.add('NO_PAYMENT', EL.payment, subject, 'advisor');
      }
    }

    return {
      nr: t.nr,
      transID: t.transId,
      transType: t.transType,
      transAmntIn: formatAmount(t.transAmntInMinor),
      transAmntEx: formatAmount(t.transAmntExMinor),
      amntTp: t.amntTp,
      empID: t.empId,
      transDate: t.transDate,
      transTime: t.transTime,
      ctLines: t.lines.map((l) => this.line(l, subject)),
      payments: t.payments.map((p) => this.payment(p, subject)),
      signature: t.signature,
      keyVersion: t.keyVersion,
      certificateData: t.certificatePem,
      voidTransaction: t.voidTransaction ? 'true' : 'false',
      trainingID: t.trainingId ? 'true' : 'false',
    };
  }

  /** The 11 emitted signed fields must reproduce the stored `signed_message` byte for byte. */
  private signedSelfCheck(t: SaftSourceTransaction, registerId: string, subject: string): void {
    const fields: CanonicalTransactionFields = {
      previousSignature: t.previousSignature,
      nr: t.nr as ConsecutiveNumber,
      transId: t.transId as TransId,
      transType: t.transType,
      transDate: t.transDate,
      transTime: t.transTime,
      empId: t.empId,
      transAmntIn: t.transAmntInMinor,
      transAmntEx: t.transAmntExMinor,
      registerId,
      companyIdent: this.snap.company.cvr,
    };
    let message: string;
    try {
      message = canonicalMessage(fields);
    } catch (e) {
      if (e instanceof CanonicalFormatError) {
        refuse('SIGNED_MESSAGE_MISMATCH', subject, `the emitted signed fields cannot be canonicalised: ${e.message}`);
      }
      throw e;
    }
    if (message !== t.signedMessage) {
      refuse('SIGNED_MESSAGE_MISMATCH', subject, 'canonicalMessage over the emitted fields differs from the stored signed_message');
    }
  }

  private line(l: SaftSourceLine, txSubject: string): SaftDocCtLine {
    const subject = `${txSubject} line nr ${l.nr}`;
    if (l.lineAmntInMinor < 0n || l.lineAmntExMinor < 0n) {
      refuse('NEGATIVE_AMOUNT', subject, 'amounts are magnitudes; the sign is carried by amntTp (P-D7)');
    }
    if (l.lineAmntExMinor > l.lineAmntInMinor) {
      refuse('NEGATIVE_AMOUNT', subject, 'lineAmntEx exceeds lineAmntIn, so vatAmnt would be negative');
    }
    const bp = l.taxRule.rateBasisPoints;
    if (bp.trim().startsWith('-')) refuse('NEGATIVE_VAT_PERC', subject, `rateBasisPoints is ${bp}`);
    if (l.qnt !== null && l.qnt.trim().startsWith('-')) refuse('NEGATIVE_QNT', subject, `qnt is ${l.qnt}`);
    const ppu = l.ppu ?? null;
    const artGroupId = l.artGroupId ?? null;
    if (ppu !== null && ppu.trim().startsWith('-')) {
      refuse('NEGATIVE_AMOUNT', subject, `ppu is ${ppu}; a unit price is a magnitude (the sign is carried by amntTp)`);
    }

    if (l.artId === null) {
      this.gaps.add('CAT', EL.ctLineArtID, subject, 'catalogue');
      this.lineWithoutArtId = true;
    } else {
      this.artIds.add(l.artId);
    }

    // D-413: the operator-entered `saft_basic` row (0006 §5) wins when present; the S-5 mapping's
    // built-in vocabulary (lineType `article`) is the fallback, so a production export with an empty
    // `saft_basic` still emits the basics row with a description. Neither → gap, never a default.
    const desc = this.master.basicDesc?.lineType.get(l.lineType) ?? own(this.mapping.lineType, l.lineType)?.basicDesc;
    if (desc === undefined) this.gaps.add('BASIC_DESC', EL.basicDesc, `lineType ${l.lineType}`, 'saft-schema');
    this.basics.register({ basicType: BASIC_TYPE.lineType, basicID: l.lineType, predefinedBasicID: undefined, basicDesc: desc });

    // D-336: a line's art group is a POINTER to a basicType 04 row, one per distinct value, described by
    // the category name. No description known → gap BASIC_DESC (owner: catalogue); the pointer is never
    // dropped to hide it, because the line DID name a group.
    if (artGroupId !== null) {
      const groupDesc = this.master.basicDesc?.artGroup?.get(artGroupId);
      if (groupDesc === undefined) {
        this.gaps.add('BASIC_DESC', EL.basicDesc, `artGroupID ${artGroupId}`, 'catalogue');
      }
      this.basics.register({ basicType: BASIC_TYPE.artGroup, basicID: artGroupId, predefinedBasicID: undefined, basicDesc: groupDesc });
    }

    const vatCode = this.useVatCode(l.taxRule.vatCode ?? null, bp);
    const derived = deriveCtLineVat(l, subject); // O-21: bigint arithmetic, the one formatter

    return {
      nr: l.nr,
      lineID: l.lineId,
      lineType: l.lineType,
      ...(artGroupId !== null ? { artGroupID: artGroupId } : {}),
      ...(l.artId !== null ? { artID: l.artId } : {}),
      ...(l.qnt !== null ? { qnt: l.qnt } : {}),
      lineAmntIn: formatAmount(l.lineAmntInMinor),
      lineAmntEx: formatAmount(l.lineAmntExMinor),
      amntTp: l.amntTp,
      ...(ppu !== null ? { ppu } : {}),
      // J-44: verbatim, never a fallback to artDesc/artID/lineID; NULL omits the element.
      cashTransLineDescr: l.description ?? undefined,
      vat: {
        vatCode,
        vatPerc: derived.vatPerc,
        vatAmnt: derived.vatAmnt,
        vatAmntTp: derived.vatAmntTp,
        vatBasAmnt: derived.vatBasAmnt,
        ...(derived.accID !== undefined ? { accID: derived.accID } : {}),
      },
    };
  }

  /** Resolves or mints (D-199) the vatCode, maps its standard code, and refuses ambiguity. */
  private useVatCode(explicit: string | null, rateBasisPoints: string): string {
    const vatCode = resolveVatCode(explicit, rateBasisPoints);
    const seen = this.vatCodes.get(vatCode);
    if (seen !== undefined) {
      if (seen.rateBasisPoints !== rateBasisPoints) {
        refuse('VAT_CODE_AMBIGUOUS', `vatCode ${vatCode}`, `is used for ${seen.rateBasisPoints} bp and ${rateBasisPoints} bp`);
      }
      return vatCode;
    }
    const standardVatCode = own(this.mapping.standardVatCode, rateBasisPoints);
    if (standardVatCode === undefined) {
      refuse(
        'UNKNOWN_STANDARD_VAT_RATE',
        `rate ${rateBasisPoints} bp`,
        'has no Code list v1.3.0 §3 standardVatCode in the mapping (S5-6); a rate is never emitted in its place',
      );
    }
    this.vatCodes.set(vatCode, { rateBasisPoints, standardVatCode });
    return vatCode;
  }

  private payment(p: SaftSourcePayment, txSubject: string): SaftDocPayment {
    const subject = `${txSubject} payment nr ${p.nr}`;
    if (p.amountMinor < 0n) refuse('NEGATIVE_AMOUNT', subject, 'amounts are magnitudes; the sign is carried by amntTp (P-D7)');
    if (p.curCode !== null && !CURRENCIES.has(p.curCode)) {
      refuse('CURRENCY_NOT_DKK_EUR', subject, `curCode ${JSON.stringify(p.curCode)} is not an XSD v1.0.4 Currencycode`);
    }

    const predefined = p.saftPredefinedBasicId ?? undefined;
    if (predefined === undefined) {
      // Owner 'advisor' (S-U-A, J-24 / D-304): which predefined code a tender carries is an S5-1-family
      // reading that a payment writer records; no schema unit of this lane can close it.
      this.gaps.add('PAYMENT_PREDEFINED', EL.predefinedBasicID, `paymentType ${p.paymentType}`, 'advisor');
    }
    // v1.0.9 variables_value_test.py:252-257: paymentRefID is mandatory-if-available for these codes (J-13).
    if (predefined !== undefined && PAYMENT_REF_REQUIRED_CODES.has(predefined) && p.digitalPaymentRef === null) {
      this.gaps.add('PAYMENT_REF', EL.paymentRefID, subject, 'item-10');
    }
    // v1.0.9 validate_value_test.py:485-507: a paymentRefID may appear once among these payments (O-7). Wrong
    // data, so a refusal — thrown while mapping, i.e. before the gap return (F6 ordering).
    if (predefined !== undefined && PAYMENT_REF_REQUIRED_CODES.has(predefined) && p.digitalPaymentRef !== null) {
      const first = this.paymentRefs.get(p.digitalPaymentRef);
      if (first !== undefined) {
        refuse('DUPLICATE_PAYMENT_REF', subject, `paymentRefID ${JSON.stringify(p.digitalPaymentRef)} is already carried by ${first}`);
      }
      this.paymentRefs.set(p.digitalPaymentRef, subject);
    }
    // D-413: same precedence as lineType — the operator-entered `saft_basic` row first, the mapping's
    // built-in vocabulary (CASH / CARD_MANUAL / CASH_ROUNDING) as fallback. The predefined CODE is
    // not mapped here: it stays on the payment row (NULL in production → gap PAYMENT_PREDEFINED,
    // advisor-owned), never invented (B-saft-1).
    const desc = this.master.basicDesc?.paymentType.get(p.paymentType) ?? own(this.mapping.paymentType, p.paymentType)?.basicDesc;
    if (desc === undefined) this.gaps.add('BASIC_DESC', EL.basicDesc, `paymentType ${p.paymentType}`, 'saft-schema');
    this.basics.register({ basicType: BASIC_TYPE.paymentType, basicID: p.paymentType, predefinedBasicID: predefined, basicDesc: desc });

    this.referenceEmployee(p.empId, subject);

    return {
      paymentType: p.paymentType,
      paidAmnt: formatAmount(p.amountMinor),
      empID: p.empId,
      ...(p.curCode !== null ? { curCode: p.curCode as SaftCurrencyCode } : {}),
      ...(p.exchRt !== null ? { exchRt: p.exchRt } : {}),
      ...(p.digitalPaymentRef !== null ? { paymentRefID: p.digitalPaymentRef } : {}),
    };
  }

  // ── events ────────────────────────────────────────────────────────────────────────────────────

  /** Records the event's gaps; returns the element only when it is complete. */
  private event(e: SaftSourceEvent): SaftDocEvent | undefined {
    const subject = `event ${e.eventId}`;
    let complete = true;

    const pointer = e.saftEventType;
    // F-9: unreachable from a database migrated past S-U-6 (`journal_event.saft_event_type` is NOT
    // NULL); kept fail-closed because `SaftSourceEvent.saftEventType` is a frozen seam type and a
    // hand-built snapshot can still carry null (J-37).
    if (pointer === null) {
      this.gaps.add('S5_MAPPING', EL.eventType, subject, 'saft-schema'); // nothing to map
      complete = false;
    } else {
      const mapped = own(this.mapping.eventType, pointer);
      if (mapped === undefined) {
        this.gaps.add('S5_MAPPING', EL.predefinedBasicID, `eventType ${pointer}`, 'advisor');
        complete = false;
      } else {
        // By pointer name, and by code (v1.0.9 variables_value_test.py:174, :221-222): either way eventReport is item 7's.
        if (REPORT_EVENT_TYPES.has(pointer) || EVENT_REPORT_REQUIRED_EVENT_CODES.has(mapped.predefinedBasicID)) {
          this.gaps.add('ITEM-7', EL.eventReport, subject, 'item-7');
          complete = false;
        }
        if (TRANS_ID_REQUIRED_EVENT_CODES.has(mapped.predefinedBasicID) && e.transId === null) {
          this.gaps.add('TRANS_ID_REQUIRED', EL.eventTransID, subject, 'advisor');
          complete = false;
        }
      }
      this.basics.register({
        basicType: BASIC_TYPE.eventType,
        basicID: pointer,
        predefinedBasicID: mapped?.predefinedBasicID,
        basicDesc: mapped?.basicDesc,
      });
    }

    const empId = e.empId ?? this.mapping.systemEmpId;
    if (empId === undefined) {
      this.gaps.add('F-7', EL.eventEmpID, subject, 'advisor');
      complete = false;
    } else {
      this.referenceEmployee(empId, subject);
    }

    if (e.transId !== null && !this.emittedTransIds.has(e.transId)) {
      refuse(
        'DANGLING_POINTER',
        `${subject} → transID ${e.transId}`,
        'no transaction in this file carries it (filtered by scope, or outside the window)',
      );
    }

    const at = copenhagenRendering(e.occurredAt);
    this.dated.push({ subject, date: at.transDate, time: at.transTime });

    if (!complete || pointer === null || empId === undefined) return undefined;
    return {
      eventID: e.eventId,
      eventType: pointer,
      ...(e.transId !== null ? { transID: e.transId } : {}),
      empID: empId,
      eventDate: at.transDate,
      eventTime: at.transTime,
    };
  }

  private referenceEmployee(empId: string, subject: string): void {
    if (!this.knownEmpIds.has(empId)) {
      refuse('DANGLING_POINTER', `${subject} → empID ${empId}`, 'no employee row of the company carries this emp_id');
    }
    this.empIds.add(empId);
  }
}

