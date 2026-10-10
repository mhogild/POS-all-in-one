# PLAN: item 4, order entry & checkout (research + plan, compressed under D-227)

**Lane:** `checkout` · **Author:** tech-lead, 2026-10-10 · **Decision drafts:** D-410…D-419 (§7)
**Inputs:** lane BRIEF (binding), `.planning/checkout/SPEC.md` (AC-1…AC-13, D-400…D-409), CONTRACT v1.11.0,
`src/core`, `src/catalogue`, `src/journal`, `src/receipt`, COMPLIANCE-MAP, FIELD-CONTRACT §B, RECONCILE-PROTO §9,
menu-catalogue SUMMARY §6, `apps/checkout-proto/`, `apps/catalogue-admin/`, technical description v1.5.3.
**Status:** draft for the one reviewer check. No unit is assigned until that check passes (DoR, §6).

---

## 1. Facts the plan rests on

### 1.1 What the event core already does for a sale (most of it)
- **`finaliseSale(db, deps, input)`** (`src/core/finalise.ts:1401`) runs the whole frozen order (`:1-26`): idempotency
  pre-check on `eventId`, `nr` allocation, canonical message, signing, **receipt rendering**, appending the event,
  journal row, lines, tenders and `rendered_receipt`, then projections. It returns `FinalisationResult`
  (`:758-794`), which holds `nr`, `signature`, the payload and `receipt: RenderedReceipt` (bytes plus digest).
  On a retry it returns `replayed: true` and burns no number (`:1395-1399`).
- **Input** is `FinaliseSaleInput` (`:626-669`). The caller states `eventId`, `transId`, `empId`, `occurredAt`, the
  header totals, `trainingId` and `voidTransaction`, plus `startedAt` (J-05, caller-supplied, `:650-662`) and the
  `lines` and `payments`. A line is `FinaliseLineInput` (`:589-609`), with `taxRule` = the rule as applied (AC-3).
  A payment is `FinalisePaymentInput` (`:612-624`): `paymentType` is a **pointer** (a supplier `basicID`), never a
  `12xxx` code (CONTRACT §4.2, `docs/CONTRACT.md:511-542`).
- **Ingress rules the caller must meet:** Σ lines = header **exactly**, and Σ tenders = header **exactly**
  (`src/core/money.ts:203-219`, §7 R-8). Line amounts are derived **at line level, multiply first and round once**,
  with an absolute VAT tolerance (CONTRACT §7.11, `docs/CONTRACT.md:1093-1147`; the worked example is 50 × 9,99
  → ex 39 960). Every sale line is `'C'` (`finalise.ts:598-603`).
- **Cash rounding is item 4's.** A round-down works as its own tender, and a round-up does not (a negative tender is
  refused). See D-102 (`.planning/DECISIONS.md:2390-2395`) and `docs/CONTRACT.md:990-1003`.
- **Receipt:** `render` (`src/receipt/render.ts:1300`), `RENDERER_VERSION = 'text-40col-da-v2'` (`:289`), UTF-8 text.
  `readRenderedReceipt(db, transactionId, version)` (`src/receipt/store.ts:148`) does on-demand reprint (J-24).
  `receiptText(bytes)` (`render.ts:1397`). Re-render from the journal: `receiptSourceFromPayload`
  (`src/core/receipt-source.ts:95`).
- **Generic journal append** for non-transaction events: `append(tx, JournalEventInput)` (`src/journal/repository.ts:112`).
  `saftEventType` has been required since 1.11.0 (`:79-83`). `readTransactionByEventId` is at `:446`.
- **Missing:**
  - (a) No shipped `FinalisationSigner` adapter. Only `tests/core/finalise-fixture.ts:105-120` composes one, and
    `finalise.ts:715` says so. `byId` must sit behind the **same** `DbSigningKeyStore(tx)` as the signer, or the S-3
    defect comes back silently on Postgres (D-95, D-102).
  - (b) No UUID v7 minting in `src/`.
  - (c) No order or draft model.
  - (d) No pre-finalisation events written by anything.
  - (e) No `paymentType` pointer values chosen.
  - (f) No HTTP surface that reaches the core.

### 1.2 Snapshotting price and tax rule onto a line (already proven)
- `getTillView(db, companyId)` (`src/catalogue/till-view.ts:127`) gives `TillVariant` (`src/catalogue/types.ts:76-88`):
  `artId`, `artGroupId`, `description` ("Caffè latte, Stor"), `unitPriceInclMinor`, and a **built `TaxRuleV1`**
  with `vatCode` set (`:86`). `TillOption` (`:101-110`) gives `artId`, `deltaInclMinor` and `receiptName`, the only
  text allowed on an option line (`:109`, D-381).
- `validateModifierSelection(group, optionIds)` (`src/catalogue/selection.ts:40`) is pure. It returns `BELOW_MIN`
  for a required 1/1 group with nothing chosen (hand-off e).
- **`tests/catalogue/real-sale.test.ts:51-96` already builds lines exactly the way item 4 must** and finalises them
  for real: one line per variant, then one per chosen option (D-160, zero-delta included), each with the variant's
  `taxRule` (D-157), half-up ex-VAT at line level (`:51-56`), `lineId` `L<n>`, `lineType 'article'`. The receipt
  re-renders byte-identically after a price edit and an archive. U-K1 promotes that helper into `src/checkout/`.
- Sparse tuples (hand-off d): the request names a `variantId`. A tuple with no emitted variant has no id, so it is
  refused as `UNKNOWN_VARIANT`.
- `artGroupID`/`ppu` are **not** on `transaction_line` (`repository.ts:498-526`; `docs/SAFT-SUFFICIENCY.md:187`
  row 10 is a GAP). The technical description v1.5.3 p.93 defines `ppu` only as "Price per unit.",
  `Amount6decimals`, optional. p.92 says `lineType` points at a `basics` row of type 05.

### 1.3 What the receipt must contain, and what exists
- FIELD-CONTRACT §B (`.planning/danish-compliance-research/FIELD-CONTRACT.md:104-113`):
  - R-01 date
  - R-02 name **and** address and CVR (a kassebon may show name **or** CVR)
  - R-03 quantity and nature
  - R-04/R-05 total and VAT
  - R-06 no consecutive number needed on a kassebon
  - R-09 training label
  - R-10 re-derivable
- The renderer already prints seller name and CVR (`render.ts:108-120`; no address column, SPEC Q3), lines with
  quantity (`:1211`), the VAT block, tenders with `label` (`:201-206`) and the R-09 label (`:315`). **Item 4 needs no
  renderer change**, and `RENDERER_VERSION` must not move.

### 1.4 DB and migrations
- **The sellable path needs NO migration.** Pre-finalisation events are `journal_event` rows whose types are
  already admitted (`sale.started`, `sale.line_added`, `sale.discontinued`: `src/contract/types.ts:133-146`;
  COMPLIANCE-MAP J-01 `:37`). SAF-T mapping already maps them to 13999 (`src/export/mapping-defaults.ts:44-46`).
- **One schema unit, last and alone:** `artGroupID` and `ppu` on `transaction_line`, payload v2, contract bump
  (SPEC AC-13, D-161, D-407). This is U-K6.

### 1.5 The approved S-1-A pattern (catalogue admin, D-168)
- `LISTEN_HOST = '127.0.0.1'` is a literal (`apps/catalogue-admin/server.ts:47`). `listen` asserts the bound address
  (`:220-230`).
- `guard()` (`apps/catalogue-admin/guard.ts:28`) requires a loopback `Host`, and a same-origin `Origin` on every
  non-GET request.
- `SECURITY_HEADERS` (`apps/catalogue-admin/headers.ts:18`) sets the CSP, no CORS, and `Referrer-Policy: same-origin`
  (D-388).
- Data lives in an in-memory PGlite only, and no `DATABASE_URL` is read (`apps/catalogue-admin/boot.ts:1-11, 41-49`).

---

## 2. Architecture in one paragraph

`src/checkout/` is the lane's in-process layer, with four parts:
- **pricing** (pure): till view + request → snapshotted `OrderLine`, then → `FinaliseLineInput[]`;
- **payment** (pure): `PaymentPort`, with cash and manual card;
- **service** (DB): one open order per register, held in memory; pre-finalisation events through `append`; finalise
  through `finaliseSale`; receipt read;
- **signer**: the first shipped `FinalisationSigner` adapter.

`apps/till/` is the till itself:
- `shared/api.ts` is the JSON-safe `TillApi` contract.
- `web/` is a React + Vite package with its own `package.json`, copied from the prototype's toolchain (D-408, D-416).
  It talks to `TillApi` through either an **in-browser fake** (U-K4) or HTTP (U-K5b).
- `server/` is a Node `http` server on `127.0.0.1` that serves the built `web/dist` and `/api/*`, and calls the
  service. **Only `server/` makes sale writes reachable over HTTP. That is U-K5b, the S-1 gate.**

---

## 3. Units (in order; ≈ one day each, one concern, ≤ ~600 changed lines)

Ownership: `src/checkout/**`, `tests/checkout/**` and `apps/till/**` belong to this lane. **Shared** (R-2): `src/core/**`,
`src/journal/**`, `src/contract/types.ts`, `docs/CONTRACT.md`, `docs/ERD.md`, `docs/SAFT-SUFFICIENCY.md`,
`db/migrations/**`, root `package.json`, root `tsconfig.json`, `.github/workflows/*`.

Pipelining:
- **U-K1, U-K2 and U-K4a can start in parallel immediately.** All three are pure, or run against the fake.
- U-K3a follows U-K1 and U-K2, and its first commit is spike S-K1. U-K3b follows U-K3a.
- U-K4b follows U-K4a.
- U-K5a follows U-K3b.
- U-K5b follows U-K5a and U-K4b, and is **gated on the S-1 answer**.
- U-K6 comes last.

### U-K1: pricing and the line snapshot (pure). *Startable now; this section is its contract stub.*
- **Concern:** turn a till view plus an add request into a snapshotted `OrderLine`, then turn lines into exact
  `FinaliseLineInput[]` and totals. No DB, no clock, no `node:` imports.
- **Files:**
  - `src/checkout/types.ts` (frozen stub below, landed verbatim as the first commit)
  - `src/checkout/errors.ts`
  - `src/checkout/pricing.ts`
  - `src/checkout/ids.ts` (UUID v7)
  - `tests/checkout/pricing.test.ts`
  - `tests/checkout/ids.test.ts`
- **Contract (frozen; a change stops and escalates to tech-lead):**

```ts
// src/checkout/types.ts
import type { ConsecutiveNumber, EventId, MinorUnits, TransId } from '../contract/types';
import type { TaxRuleV1 } from '../core/tax';

export const QUANTITY_MAX = 99;          // per order line
export const ORDER_LINES_MAX = 60;       // order lines; journal lines = Σ (1 + options) ≤ 999

export interface AddLineRequest {
  readonly productId: string;
  readonly variantId: string;                 // a sparse tuple has no id -> UNKNOWN_VARIANT (hand-off d)
  readonly optionIds: readonly string[];      // across ALL the product's groups; each group validated (hand-off e)
  readonly quantity: number;                  // integer 1..QUANTITY_MAX
}

export interface LineChange {                 // at least one key; a variant/option change re-snapshots the line
  readonly quantity?: number;
  readonly variantId?: string;
  readonly optionIds?: readonly string[];
}

export interface SnapshotOption {
  readonly optionId: string;
  readonly groupId: string;
  readonly artId: string;
  readonly description: string;               // TillOption.receiptName and NOTHING else (D-381)
  readonly deltaInclMinor: MinorUnits;        // per unit
}

export interface OrderLine {
  readonly orderLineId: string;               // uuid v7; stable across edits; not journalled on the line
  readonly productId: string;
  readonly variantId: string;
  readonly artId: string;
  readonly artGroupId: string;                // snapshotted now; reaches transaction_line in U-K6
  readonly description: string;               // TillVariant.description
  readonly unitPriceInclMinor: MinorUnits;
  readonly taxRule: TaxRuleV1;                // the variant's; every option line reuses it (D-157)
  readonly options: readonly SnapshotOption[];// group link order, then option order (sorted, never indexed)
  readonly quantity: number;
}

export interface OrderTotals { readonly inclMinor: MinorUnits; readonly exMinor: MinorUnits }

export interface SaleResult {
  readonly transactionId: string;
  readonly eventId: EventId;
  readonly transId: TransId;
  readonly nr: ConsecutiveNumber;
  readonly totalInclMinor: MinorUnits;
  readonly cashRoundingMinor: MinorUnits | null;   // the rounding tender, when there is one (D-402)
  readonly changeMinor: MinorUnits | null;         // cash only; display only, NEVER persisted (D-403)
  readonly receiptText: string;
  readonly receiptDigest: string;
  readonly replayed: boolean;
}

export interface OrderState {
  readonly orderId: string;
  readonly status: 'open' | 'finalised';
  readonly lines: readonly OrderLine[];
  readonly totals: OrderTotals;
  readonly startedAt: Date | null;            // the sale.started instant; null until the first line
  readonly sale: SaleResult | null;           // set when status === 'finalised'
}

// src/checkout/errors.ts
export type CheckoutErrorCode =
  | 'UNKNOWN_PRODUCT' | 'PRODUCT_UNAVAILABLE' | 'UNKNOWN_VARIANT'
  | 'UNKNOWN_OPTION' | 'OPTION_UNAVAILABLE' | 'INVALID_SELECTION'
  | 'INVALID_QUANTITY' | 'TOO_MANY_LINES' | 'UNKNOWN_ORDER_LINE'
  | 'EMPTY_ORDER' | 'ORDER_LOCKED' | 'ORDER_NOT_FINALISED'
  | 'INVALID_TENDER' | 'CASH_GIVEN_TOO_LITTLE'
  | 'TENANT_MISMATCH' | 'RECEIPT_MISSING' | 'FINALISE_REFUSED';
export class CheckoutError extends Error {
  constructor(readonly code: CheckoutErrorCode, readonly messageDa: string, detail: string, options?: { cause?: unknown }) {
    super(`${code}: ${detail}`, options);   // F2: Error's message is the English detail; messageDa is for the UI
    this.name = 'CheckoutError';
  }
}

// src/checkout/pricing.ts  (imports: types only from ../core and ../catalogue, plus selection.ts; no node:)
export function snapshotLine(view: TillView, req: AddLineRequest, orderLineId: string): OrderLine;
export function applyChange(view: TillView, line: OrderLine, change: LineChange): OrderLine;
export function exclusiveAtLineLevel(inclMinor: MinorUnits, rule: TaxRuleV1): MinorUnits; // half-up, once
export function toFinaliseLines(lines: readonly OrderLine[]): FinaliseLineInput[];
export function orderTotals(lines: readonly OrderLine[]): OrderTotals; // Σ of toFinaliseLines, exactly

// src/checkout/ids.ts
export function uuidv7(now?: () => number): string;
```

- **Line mechanics (D-419):**
  - Journal lines are the variant line, then one line per option, in order.
  - `nr` runs `'1'…'n'` across the sale, and `lineId = 'L' + nr`, so lineIds are distinct (D-107 #1).
  - `lineType = 'article'`.
  - `qnt = \`${quantity}.000000\``.
  - Variant `in = unitPrice × q`. Option `in = delta × q`.
  - `ex = exclusiveAtLineLevel(in, rule)`.
- **Acceptance tests:**
  - **AC-3:** 50 × 9,99 kr at 25 % gives ex 39 960 (CONTRACT §7.11's worked example), and an option line's
    description equals `receiptName` (a removal option gives "Uden Løg").
  - **AC-4:** a sparse tuple is `UNKNOWN_VARIANT`. A required 1/1 group with `defaultOptionIds: []` and nothing
    chosen is `INVALID_SELECTION`.
  - Unknown, unavailable or foreign option ids are refused, as are quantity 0, 100 and 1.5.
  - Σ of `toFinaliseLines` equals `orderTotals`.
  - A change of `variantId` re-snapshots price, rule and artId.
  - `pricing.ts` and `types.ts` import nothing from `node:` (a source-scan test, so the web fake can bundle them).
  - `uuidv7` sets the version and variant bits, and is monotone within one millisecond.
- **Plan-review fixes, binding (recorded 2026-10-10; U-K1 was already coding to them):**
  - **F1, the selection is exact.** `optionIds` is the complete selection. The server **never injects
    `defaultOptionIds`**: defaults are a UI pre-fill only. A required group left empty is refused even when it has
    a default.
  - **Error mapping.**
    - `validateModifierSelection` codes `BELOW_MIN`, `ABOVE_MAX` and `DUPLICATE_OPTION` map to
      `INVALID_SELECTION`.
    - An option id that is in none of the product's groups maps to `UNKNOWN_OPTION`.
    - An option with `available: false` maps to `OPTION_UNAVAILABLE`. A product with `available: false` maps to
      `PRODUCT_UNAVAILABLE`.
    - `validateModifierSelection`'s own `UNKNOWN_OPTION` also maps to `UNKNOWN_OPTION`. Every
      `INVALID_SELECTION` carries the validator's `messageDa` as its `messageDa`, unchanged.
    - An unknown product maps to `UNKNOWN_PRODUCT`. A variant not emitted for the product, including a sparse
      tuple, maps to `UNKNOWN_VARIANT`.
  - **Non-negative money.** `unitPriceInclMinor` and every `deltaInclMinor` must be ≥ 0. Otherwise refuse with
    `INVALID_SELECTION`, as a belt to the catalogue.
  - **F2.** The `CheckoutError` constructor body is as above.
  - **The journal-line cap is explicit.** An order is refused with `TOO_MANY_LINES` when it has more than
    `ORDER_LINES_MAX` (60) order lines, **or** when Σ (1 + options) over the order exceeds 999 journal lines.
    Both limits are checked at `snapshotLine`, `applyChange` and `toFinaliseLines`.
  - **R-9, the scan covers the transitive closure.** The source-scan test follows the whole runtime import
    closure of `pricing.ts` (and of `payment.ts` in U-K2). Type-only imports are excluded. Any `node:` specifier,
    or any import of `src/db`, `src/journal` or `src/core/finalise` as a runtime value, fails the test.
- **Depends on:** nothing. **Browser smoke:** no. **Shared files:** none.

### U-K2: `PaymentPort`, cash (with round-down) and manual card (pure)
- **Concern:** the tender seam that item 10 plugs into. Cash and manual card are its two implementations.
- **Files:**
  - `src/checkout/payment.ts`
  - `tests/checkout/payment.test.ts`
  - `tests/checkout/payment.typecheck.ts`
- **Contract (frozen):**

```ts
// src/checkout/payment.ts  (pure; no node:, no DB)
export type CashTender = { readonly method: 'cash'; readonly givenMinor?: MinorUnits }; // omitted = exact
export type ManualCardTender = { readonly method: 'card-manual'; readonly confirmation: 'approved' | 'declined' };
export type TenderRequest = CashTender | ManualCardTender;   // item 10 adds a member; existing ones never change
// NO card-data field exists on any member: no PAN, expiry, CVV, name or free-text reference (D-404).

export interface TenderContext {
  readonly dueInclMinor: MinorUnits;          // the order total, the signed header
  readonly currency: 'DKK';
  readonly saleEventId: EventId;              // item 10's idempotency key at the terminal
}
export interface TenderLeg {
  readonly paymentType: PaymentType;          // a pointer; see PAYMENT_TYPE
  readonly label: string;                     // printed on the receipt
  readonly amountMinor: MinorUnits;
  readonly digitalPaymentRef: string | null;  // always null in item 4
}
export type TenderResult =
  | { readonly status: 'approved'; readonly legs: readonly TenderLeg[]; readonly changeMinor: MinorUnits | null }
  | { readonly status: 'declined'; readonly reasonDa: string };

export interface PaymentPort<R extends TenderRequest = TenderRequest> {
  readonly method: R['method'];
  tender(request: R, context: TenderContext): Promise<TenderResult>;
}

export const PAYMENT_TYPE = {                  // D-413
  cash:         { paymentType: 'CASH',          label: 'Kontant' },
  cardManual:   { paymentType: 'CARD_MANUAL',   label: 'Kort (ekstern terminal)' },
  cashRounding: { paymentType: 'CASH_ROUNDING', label: 'Afrunding' },
} as const;

export function roundCashDueDown(dueMinor: MinorUnits): { payableMinor: MinorUnits; roundingMinor: MinorUnits }; // to 50 øre
export function cashPort(): PaymentPort<CashTender>;
export function manualCardPort(): PaymentPort<ManualCardTender>;
export function parseTenderRequest(value: unknown): TenderRequest;  // strict: unknown keys refused, INVALID_TENDER
export function toFinalisePayments(legs: readonly TenderLeg[], empId: string): FinalisePaymentInput[];
// nr '1'..'n'; saftPredefinedBasicId null (item 16 maps pointer -> 12xxx, D-413); curCode/exchRt null.
```

- **Acceptance tests:**
  - **AC-5:** given ≥ payable is approved, with change = given − payable. Given < payable throws
    `CASH_GIVEN_TOO_LITTLE`. A due of 47,25 gives legs `CASH 47,00` + `CASH_ROUNDING 0,25`, and Σ legs = due.
    A due that is a whole 50 øre multiple gives no rounding leg.
  - **AC-6:** `approved` gives one `CARD_MANUAL` leg = due. `declined` gives `status: 'declined'`, with no legs.
  - The type test (`@ts-expect-error`) proves no tender member accepts `pan`, `cardNumber`, `expiry`, `cvv` or
    `reference`. At runtime, `parseTenderRequest` refuses any extra key.
  - Card is never rounded.
- **Depends on:** nothing (it uses `FinalisePaymentInput` as a type only). **Browser smoke:** no. **Shared:** none.

### Spike S-K1: pre-finalisation events through replay and the SAF-T read path. *U-K3a's first commit; gates its event code.*
- **What:** on PGlite, `append` one each of `sale.started`, `sale.line_added` and `sale.discontinued`, carrying
  the U-K3a payloads, beside one finalised sale. Then run `replayCompany` and the production SAF-T read/assemble
  path (`src/export/read.ts`, `assemble.ts`).
- **Pass:** replay is byte-identical, and export emits three 13999 events with no new gap and no refusal.
- **Why:** these are the first production writers of those event types. The saft lane's code has only ever seen
  test rows. A failure is a cross-lane contract problem, and it has to be found **before** the service writes the
  events.
- **Who:** the U-K3a coder (`tests/checkout/spike-prefinal-events.test.ts`). It stays as a regression test, and
  the result goes in STATUS. On failure: stop and escalate to tech-lead. Do not work around it.

**U-K3 is pre-split (F7)** into U-K3a and U-K3b. Both implement the one frozen contract below, which U-K3a lands
whole: U-K3b's methods throw `not implemented` until U-K3b fills them.

```ts
// src/checkout/service.ts
export interface TillContext {
  readonly companyId: string;
  readonly locationId: string;
  readonly cashRegisterId: string;
  readonly empId: string;            // signed field 7; from process config (D-405), never from a UI
  readonly employeeId: string | null;// journal_event.employee_id; null until lane staff's parameter lands
}
export interface CheckoutDeps {
  readonly db: DbDriver;             // in-memory PGlite at the till
  readonly finalise: FinaliseDeps;   // allocator + signerFor(tx) + now   (src/core/finalise.ts:741)
  readonly clock: () => Date;        // occurredAt of every event and of the sale
  readonly payments: { readonly cash: PaymentPort<CashTender>; readonly 'card-manual': PaymentPort<ManualCardTender> };
  readonly newId?: () => string;     // default uuidv7
}
export type FinaliseOutcome =
  | { readonly status: 'finalised'; readonly order: OrderState }   // order.sale.replayed tells a replay apart
  | { readonly status: 'declined'; readonly reasonDa: string; readonly order: OrderState };

export interface CheckoutService {
  view(): Promise<TillView>;
  current(): OrderState;                                    // the register's one order
  addLine(req: AddLineRequest): Promise<OrderState>;        // sale.started (first line) + sale.line_added
  updateLine(orderLineId: string, change: LineChange): Promise<OrderState>; // not journalled (D-406)
  removeLine(orderLineId: string): Promise<OrderState>;     // not journalled (D-406)
  clear(): Promise<OrderState>;                             // sale.discontinued if lines existed; new order
  finalise(tender: TenderRequest): Promise<FinaliseOutcome>;
  next(): Promise<OrderState>;                              // leaves 'finalised' (D-a12); new empty order
  receipt(transactionId: string): Promise<string | undefined>; // stored bytes at RENDERER_VERSION, reprint
}
export function createCheckoutService(deps: CheckoutDeps, ctx: TillContext): CheckoutService;

// src/checkout/events.ts: journal_event.payload, schemaVersion 1, saftEventType = eventType verbatim,
// saftPredefinedBasicId null (item 16 maps -> 13999). Amounts are base-10 TEXT, never numbers.
// sale.line_added carries the FULL line snapshot (F10): events are permanent, so the journal is a superset (J-02).
export interface SaleStartedV1     { readonly orderId: string }
export interface SaleLineAddedV1 {
  readonly orderId: string; readonly orderLineId: string;
  readonly productId: string; readonly variantId: string;
  readonly artId: string; readonly description: string; readonly qnt: string;
  readonly unitPriceInclMinor: string; readonly lineAmntInMinor: string; readonly lineAmntExMinor: string;
  readonly taxRule: TaxRuleV1;                 // verbatim, the rule the line will be finalised with
  readonly options: readonly {
    readonly optionId: string; readonly artId: string; readonly description: string;
    readonly deltaInclMinor: string; readonly lineAmntInMinor: string; readonly lineAmntExMinor: string;
  }[];                                          // option lines reuse taxRule (D-157)
}
export interface SaleDiscontinuedV1 { readonly orderId: string; readonly orderLineCount: number; readonly totalInclMinor: string }
export function assertSaleLineAddedV1(value: unknown): SaleLineAddedV1; // and one assert per type; strict keys
```

**Normative behaviour (both halves):**
- Every call runs through one promise chain per service, so a double tap cannot interleave.
- Each event is appended in its own `db.transaction`.
- An order mints `orderId` and the sale's `eventId` and `transId` (all UUID v7) when it is created. Every
  `finalise` attempt for that order reuses them (D-412).
- **The locked state (F3, replaces "every mutator throws").** After the sale is finalised:
  - `addLine`, `updateLine`, `removeLine` and `clear` throw `ORDER_LOCKED`.
  - `finalise` does **not** throw. It returns the stored outcome, `{ status: 'finalised', order }`, with
    `order.sale.replayed = true`. It writes nothing and calls no payment port.
  - **A second `finalise` that names a different tender gets the stored outcome unchanged.** The tender argument is
    ignored, nothing is re-tendered or re-rounded, and there is never a second sale. Only `next` leaves the state.
  - `view`, `current` and `receipt` work as normal.
- Prices are snapshotted at `addLine` (SPEC §3.2). `finalise` never reads the catalogue.

### U-K3a: order session and pre-finalisation journalling (after S-K1)
- **Concern:** the order lifecycle up to tender: `addLine`, `updateLine`, `removeLine` and `clear`, plus the three
  events.
- **Files:**
  - the spike test
  - `src/checkout/events.ts`
  - `src/checkout/service.ts` (the contract, plus the session half)
  - `src/checkout/index.ts`
  - `tests/checkout/session.test.ts`
- **Shared (F9):** `docs/CONTRACT.md` gets a new § "Pre-finalisation event payloads v1", **numbered at merge**
  (R-2). That makes this unit's merge a contract-doc touch, and the contract version moves only if the driver
  rules the payloads to be contract surface.
- **COMPLIANCE-MAP J-01** (`docs/COMPLIANCE-MAP.md:37`) already names these three event types, so its text stays
  true and no row change is required. Optionally, U-K3a may append "written by `src/checkout/events.ts`
  (item 4)". That is a shared doc, numbered with the § above.
- **Acceptance:**
  - S-K1 passes.
  - **AC-8:** the first add writes `sale.started` and each add writes `sale.line_added`, whose payload passes
    `assertSaleLineAddedV1` and equals the snapshot. `clear` with lines writes `sale.discontinued` and no
    transaction. `clear` on an empty order writes nothing. Update and remove write nothing (D-406).
  - Strict asserts: an unknown key, or a number where text is required, is refused.
  - **TENANT_MISMATCH:** a view of another company is refused.
  - All mutators are serialised: two concurrent `addLine` calls give `nr`-ordered lines and one `sale.started`.
- **Depends on:** U-K1, U-K2, S-K1. **Browser smoke:** no.

### U-K3b: finalise, receipt and the boundary scan
- **Concern:** tender → `finaliseSale` → receipt. Idempotency and the locked state.
- **Files:**
  - `src/checkout/service.ts` (the finalise half)
  - `tests/checkout/finalise.test.ts`
  - `tests/checkout/receipt.test.ts`
  - `tests/checkout/boundary.test.ts`
- Tests reuse `tests/core/finalise-fixture.ts` and `seedCafeProve` read-only.
- **`finalise` runs these steps in order:**
  1. If the order is finalised, return the stored outcome (F3).
  2. Refuse when there are no lines (`EMPTY_ORDER`).
  3. Call `payments[method].tender(req, {due, …})`.
  4. If the tender is `declined`, return `declined` and write nothing.
  5. Call `finaliseSale` with:
     - `startedAt` = the `sale.started` instant;
     - `trainingId: false`, `voidTransaction: false` (D-405);
     - `currency 'DKK'`;
     - `occurredAt` = `clock()`.
  6. A `FinaliseError` or `MoneyError` is wrapped as `FINALISE_REFUSED` with its `cause`, and the order stays open
     with the same ids.
  7. `receipt === undefined` is `RECEIPT_MISSING`.
- **Acceptance:**
  - **AC-1:** one `journal_transaction` `SALE`, with lines = variants + options and Σ tenders = header.
  - **AC-2:** rename the variant and option, change the price and the VAT class, then re-render from the payload.
    The bytes and digest must be identical, with `verifyStoredReceipt` = ok.
  - **AC-3** end to end: a 50 × 9,99 line passes finalise ingress.
  - **AC-5:** 47,25 in cash gives two `transaction_payment` rows, and no journal column or payload contains the
    given amount or the change.
  - **AC-6:** a declined card gives no new rows in the five journal tables, and the counter row is unchanged.
  - **AC-7:**
    - Two calls in a row give one sale and one `nr`, and the second result equals the first apart from
      `replayed: true`.
    - Two **concurrent** calls (`Promise.all`) give one sale.
    - Cash first, then card: the stored cash outcome comes back and the payment ports are called once in total.
    - After a forced `FINALISE_REFUSED`, a retry reuses the `eventId`.
  - **Locked state:** `addLine`, `updateLine`, `removeLine` and `clear` throw `ORDER_LOCKED` until `next`.
  - **AC-9:** on a 3-line, 2-modifier sale, the receipt text contains the date, seller name, CVR, each description
    with its quantity, the total, the VAT block, the tender labels, and no "TRÆNING".
  - **AC-10 (part):** an AST scan of `src/checkout/**` and `apps/till/**` finds no import of
    `src/core/correction` and no use of `recordTransaction`, `claimCorrectionKindIssuer`, or any binding named
    `recordCorrection`. It is modelled on `tests/catalogue/import-boundary.test.ts:140-150`.
- **Depends on:** U-K3a. **Browser smoke:** no. **Shared:** none.

### U-K4a: till web UI, order entry, against the in-browser fake
- **Concern:** the tablet order-entry screen in Variant A (D-401), plus the `TillApi` contract and its fake. **No
  server and no sale writes**, so there is no S-1.
- **Files:**
  - `apps/till/shared/api.ts` (frozen below)
  - `apps/till/web/` (`package.json` + lockfile copied from the proto's toolchain: React 19, Vite 7, Vitest + jsdom,
    Playwright; `vite.config.ts` binds `127.0.0.1`, `strictPort`)
  - **F8:** besides the web root itself (Vite needs it once `allow` is set), `server.fs.allow` is **exactly** the
    two `src` folders the fake bundles: `src/checkout` and `src/catalogue`. Written relative to `apps/till/web`,
    that is `['.', '../../../src/checkout', '../../../src/catalogue']`; the review's `../../src/…` names the same
    folders as seen from `apps/till`. There is no wider parent and no repo root.
    - `apps/till/shared/api.ts` is imported type-only, so it is erased and needs no runtime allow entry.
    - The web `tsconfig.json` `include` is `src`, `../shared` and the same two `src` folders.
    - A test reads `vite.config.ts` and asserts that list, so a widening shows up in review.
  - The runtime import closure of anything bundled from `src/` must stay inside those two folders (plus type-only
    imports). U-K1's R-9 scan enforces that.
  - `web/src/api/fake.ts`, which imports `src/checkout/pricing.ts` once U-K1 lands (a stub price function until then)
  - a till-view fixture JSON
  - grid, Variant A sheet, basket, line edit/remove, "Ryd ordre"
  - the FINDINGS must-fixes for order entry: no mid-word tile breaks at 1024 × 768, and visible feedback for a
    tap blocked while the sheet is open
  - Danish copy
- Layout and CSS are copied from `apps/checkout-proto/src/ui/*` and `styles.css`. Facilitator, logger, scoring and
  the void mock are **not** carried (D-408).
- **Contract (frozen):**

```ts
// apps/till/shared/api.ts: JSON-safe; money is base-10 øre TEXT (`Ore`), never a JS number
export type Ore = string;
export interface TillViewDto { /* TillView field-for-field, MinorUnits -> Ore, taxRule -> { label } only */ }
export interface OrderLineDto { orderLineId: string; productId: string; variantId: string; optionIds: string[];
  quantity: number; description: string; unitPriceIncl: Ore; lineTotalIncl: Ore;
  options: { optionId: string; description: string; lineTotalIncl: Ore }[] }
export interface SaleDto { nr: string; transactionId: string; totalIncl: Ore; cashRounding: Ore | null;
  change: Ore | null; receiptText: string; replayed: boolean }
export interface OrderDto { orderId: string; status: 'open' | 'finalised'; lines: OrderLineDto[]; totalIncl: Ore;
  sale: SaleDto | null }
export type TenderDto = { method: 'cash'; given?: Ore } | { method: 'card-manual'; confirmation: 'approved' | 'declined' };
export type FinaliseDto = { status: 'finalised'; order: OrderDto } | { status: 'declined'; reasonDa: string; order: OrderDto };
export interface ApiErrorDto { code: string; messageDa: string }   // CheckoutErrorCode; never a stack or SQL
export interface TillApi {
  view(): Promise<TillViewDto>;
  order(): Promise<OrderDto>;
  addLine(req: { productId: string; variantId: string; optionIds: string[]; quantity: number }): Promise<OrderDto>;
  updateLine(orderLineId: string, change: { quantity?: number; variantId?: string; optionIds?: string[] }): Promise<OrderDto>;
  removeLine(orderLineId: string): Promise<OrderDto>;
  clear(): Promise<OrderDto>;
  finalise(tender: TenderDto): Promise<FinaliseDto>;
  next(): Promise<OrderDto>;
}   // a rejected promise carries ApiErrorDto
```

- **Acceptance:**
  - Vitest (jsdom) in `apps/till/web`: the sheet disables sparse tuples, and a required group with no default
    forces a tap.
  - **AC-12 (order-entry half), B against the fake** at 1180 × 820 and 1024 × 768: no mid-word label breaks, and a
    blocked tap gives visible feedback.
  - axe: zero critical or serious findings. Targets ≥ 44 px.
- **Depends on:** nothing to start. It swaps in real pricing when U-K1 lands.
- **Browser smoke:** yes, the verifier, against the fake (Vite on 127.0.0.1, with no sale writes and no server).
- **Shared:** none. `apps/till/web` has its own `package.json`, so the root one is untouched. **Its tests are not in
  CI** (CI runs only the root suite). That is stated as unproven-in-CI, the same as the proto.

### U-K4b: till web UI, tender, the locked state and the receipt, against the fake
- **Concern:** the tender panel, finalise, the locked state, and the on-screen receipt.
- **Files:** `apps/till/web/src/ui/*` (tender, locked, receipt), plus tests.
- **Behaviour:**
  - No tender is preselected (D-a11), and "Afslut salg" stays disabled until one is chosen.
  - Cash has an "Præcist" option and a numeric "Modtaget" field. The UI shows the rounding and the change.
  - Card shows an **in-panel** control "Terminalen har godkendt betalingen". It is not a modal (D-a10). "Afslut salg"
    stays disabled until it is checked. "Kort afvist" sends `confirmation: 'declined'` and leaves the order open.
  - The locked state (D-a12) holds until "Næste ordre". A tap on a line or tile shows the locked message and
    changes nothing.
  - The receipt is `receiptText` in `<pre>`. **No void, refund or discount control exists**, not even disabled.
  - On a `FINALISE_REFUSED` after a card confirmation, the copy reads: "Salget er ikke gennemført. Tilbagefør
    betalingen på terminalen, eller prøv igen." The order stays open (R-6).
- **Acceptance:**
  - **AC-12 (tender and locked half)**, B against the fake.
  - jsdom tests of the above.
  - A DOM scan finds no element whose text or label matches `/annull|refus|retur|rabat|void/i`.
  - **F4, the UI half of AC-6.** In jsdom, and again in the browser smoke, the card tender panel contains **no
    `input[type=text]`, no `textarea`**, no `[contenteditable]` and no input of any type other than the one
    confirmation checkbox. There is nowhere a card number could be typed.
- **Depends on:** U-K4a. **Browser smoke:** yes, against the fake. **Shared:** none.

### U-K5a: signer adapter and dev boot (in-process, no HTTP)
- **Concern:** everything the server needs except the network.
- **Files:**
  - `src/checkout/signer.ts`
  - `apps/till/server/boot.ts`
  - `apps/till/server/dev-key.ts`
  - `tests/checkout/signer.test.ts`
  - `tests/checkout/till-boot.test.ts`
  - root `tsconfig.json` `include` gains `apps/till/server/**/*.ts` and `apps/till/shared/**/*.ts`
    (**shared, one line**)
- **Contract (frozen):**

```ts
// src/checkout/signer.ts: the FIRST shipped FinalisationSigner (finalise.ts:695-732, D-102)
export function finalisationSignerFor(privateKeys: PrivateKeyProvider, clock: () => Date): (tx: Db) => FinalisationSigner;
// ONE DbSigningKeyStore(tx, clock) behind resolve, sign, currentKeyId AND byId. Never a handle-bound store.

// apps/till/server/boot.ts
export interface TillInstance { readonly service: CheckoutService; readonly db: DbDriver; readonly ctx: TillContext; close(): Promise<void> }
export async function bootTill(): Promise<TillInstance>;
// in-memory PGlite (createPGliteDriver) -> migrate -> company SEED_COMPANY + location + cash_register
// + seedCafeProve -> ephemeral dev key pair + certificate in memory (dev-key.ts) -> signing_key row
// -> InMemoryPrivateKeyProvider -> createCheckoutService(..., { empId: '1', employeeId: null }).
// Reads NO database URL and NO key env var; refuses to start if NODE_ENV === 'production'.
```

- **F6, where the dev key helper lives (decided, D-418).** `apps/till/server/dev-key.ts` **imports
  `generateDevKeyPair` from `tests/signing/helpers/dev-certificates.ts`**. It does not move the helper into
  `src/signing` and it does not copy it. The reasons:
  - Moving the helper would edit U-2's shared signing module and its test imports, for a dev-only need.
  - Putting a certificate *issuer* into `src/` is the "real dependency decision" the helper's own header reserves.
  - A copy would drift.
  `dev-key.ts` is the **only** file outside `tests/` allowed to import from `tests/`, and a scan test enforces
  that. `src/**` must never reach it.
- **The DB is in-memory, structurally (review nit).** This goes beyond the `NODE_ENV` denylist:
  - Boot calls `createPGliteDriver()`. That function takes no arguments, so it cannot be given a `dataDir`. A
    type test pins `Parameters<typeof createPGliteDriver>` to `[]`.
  - A source scan refuses `createDb`, `src/db/postgres`, `pg`, `dataDir`, `DATABASE_URL` and `process.env`
    in `apps/till/server/{boot,dev-key}.ts` and `src/checkout/**` (U-K5b's `static.ts` may read only the dist manifest's files, and `main.ts` may read only `TILL_PORT`; U-K5b's review re-checks this). The one exception is `NODE_ENV`, read once in `boot.ts`.
- **Acceptance:**
  - The signer test copies `handle-bound-byId-does-not-see-the-finalisation-snapshot`'s method: a key row
    inserted inside `tx` is visible to the adapter's `byId`, and the recorded `signing_key_id` verifies.
  - Boot test: a boot plus one cash sale gives a stored receipt whose signature verifies against the dev
    certificate.
  - `bootTill` ignores `DATABASE_URL`.
  - **The reviewer's "crosses the line → stop and escalate (S-2/S-1)" conditions.** Each is an acceptance
    test that must hold:
    1. **No key from outside the process.** No key or certificate is read from an env var, a file or a pre-existing
       row. A scan forbids `envPrivateKeyProvider`, `readFile*` and `fs`
       in `apps/till/server/{boot,dev-key}.ts` and `src/checkout/**` (U-K5b's `static.ts` may read only the dist manifest's files, and `main.ts` may read only `TILL_PORT`; U-K5b's review re-checks this).
    2. **No key material on disk.** Compare the file listings of the temp dir, the cwd and the repo before and
       after a boot plus a sale. No `.pem` or `.key` appears, and no file contains `BEGIN … PRIVATE KEY`.
    3. **No persistent or remote DB.** The structural checks above, plus a runtime check that `bootTill` succeeds
       with `DATABASE_URL` set to an unreachable value.
    4. **No listener in U-K5a.** No `http`, `net` or `listen` in U-K5a's files. A test runs a boot plus a sale and
       asserts that no server handle remains open afterwards.
    5. **The signer is bound to the factory's `tx` only.** The adapter constructs exactly one
       `DbSigningKeyStore`, and only from its `tx` argument (AST check). `src/signing/**` and
       `DevKeySigningDriver` are unedited (`git diff` names no `src/signing` file).
    6. No key material leaves the process: a test that forces a signing failure asserts that no thrown message,
       error cause, log line or `ApiErrorDto` contains "PRIVATE KEY" or the generated PEM.
    7. The scan also forbids `privateKeyEnvVar`.
    8. No fallback: `finalisationSignerFor` has no default `PrivateKeyProvider` (a type test makes the parameter
       required), and if `bootTill` fails to generate a key the boot fails. There is no "real key missing, so use
       the dev key" branch anywhere.
    9. Not a real certificate: no OCES3/VOCES path, file or issuer name. The dev certificate subject contains a
       literal "DEV – not for production" marker and SEED_COMPANY's fictitious CVR 12345678 (asserted).
       Breaking any of 1–9 is an S-1/S-2 stop, not a review finding.
- **Depends on:** U-K3b. **Browser smoke:** no. **Review:** a dedicated security review (signing adapter), per
  D-102 and D-418.

### U-K5b: HTTP wiring. ⛔ **S-1 GATE: sale writes over HTTP** (question text in §4)
- **Concern:** expose `TillApi` over `127.0.0.1` and serve the built web app. This is the first unit where sale
  writes are reachable over HTTP.
- **Files:**
  - `apps/till/server/{main,server,routes,static,headers}.ts`
  - `apps/till/web/src/api/http.ts`
  - `tests/checkout/till-server/*.test.ts`
- **The pattern:**
  - **`guard` is imported from `apps/catalogue-admin/guard.ts`** (D-417).
  - `LISTEN_HOST = '127.0.0.1'` is a literal, and the bound address is asserted. `TILL_PORT` defaults to 4318.
  - CSP: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'`.
    Plus `nosniff`, `Referrer-Policy: same-origin` (D-388), and no CORS header ever.
  - Writes are `POST` with `Content-Type: application/json` (415 otherwise) and a body of 16 KiB or less.
    The schema is strict: an unknown key is a 400, and **request bodies are never logged**.
  - The static allow-list comes from the `dist` manifest.
- **The route table is exactly:**
  - `GET /`, `GET /assets/*`
  - `GET /api/view`, `GET /api/order`
  - `POST /api/order/lines`, `POST /api/order/lines/:id/update`, `POST /api/order/lines/:id/remove`
  - `POST /api/order/clear`, `POST /api/order/finalise`, `POST /api/order/next`
  - `GET /api/receipts/:transactionId`
- **Acceptance:**
  - **AC-10 (route half):** the table equals the list above, and no path matches `correct|void|refund|discount`.
  - GET never writes (the journal row count is unchanged after every GET).
  - Guard matrix: a foreign `Origin`, `Origin: null`, a non-loopback `Host`, or a missing `Content-Type` → 403/415.
  - A card body with a `pan` key → 400, and the value appears in no log line.
  - A double POST of finalise → one `nr`.
  - **AC-11, B in a real browser** (Chromium) at 1180 × 820 and 1024 × 768: ring SESSION-KIT O2 (cash) and O8
    (card). See the locked state and the receipt. The receipt text equals `rendered_receipt` for that
    transaction. **AC-12** is re-run against the real server.
- **Depends on:** U-K5a, U-K4b, and **the human's S-1 answer**. It may be **coded and tested in process before the
  answer** (tests bind port 0 inside the test process). It may **not** be run as a standing server, browser-smoked,
  marked READY or merged until the answer is a yes.
- **Size: borderline.** If the diff passes about 600 lines, split it at the seam:
  - **U-K5b-1:** server, guard wiring, headers, static and the route table, with the test matrix;
  - **U-K5b-2:** `HttpTillApi` and the end-to-end browser smoke.
  Both stay under the same S-1 gate.
- **Browser smoke:** yes, after the answer.

### U-K6: `artGroupID` and `ppu` on `transaction_line`, payload v2. **SHARED, schema, integrates alone**
- **Concern:** the SAF-T hand-off (D-161, D-407, SPEC AC-13).
- **Files (shared, R-2):**
  - `db/migrations/0009_transaction_line_art_group_ppu.sql` (numbered at merge): `art_group_id text NULL`,
    `ppu numeric(24,6) NULL`, plus CHECKs mirroring `catalogue_category.art_group_id`'s pattern
  - `src/journal/repository.ts`
  - `src/core/{events,finalise,replay,receipt-source}.ts`
  - `src/contract/types.ts` (`CONTRACT_VERSION` minor bump at merge)
  - `docs/CONTRACT.md` (a new § numbered at merge)
  - `docs/ERD.md`, `docs/SAFT-SUFFICIENCY.md` rows 4 and 10
  - `tests/db/migrate.test.ts` (applied list, count, version), `tests/compliance/*` probes
  - `src/checkout/pricing.ts` sets the two fields
- **Contract delta:**
  - `FinaliseLineInput` gains `artGroupId?: string | null` and `ppu?: string | null` (Amount6decimals text).
  - Payload **v2** = v1 plus those two keys per line. v1 events still validate and replay unchanged.
  - **`ppu` is the VAT-inclusive unit price as sold** (D-414). An option line gets `ppu = delta` and
    `artGroupId = null`.
  - `RENDERER_VERSION` is **unchanged**. The test asserts that v1 and v2 sales render the same bytes for the same
    input.
- **Acceptance:**
  - **AC-13:** a v2 sale writes both columns, and a v1 fixture replays byte-identically.
  - `role-separation` keeps passing (the columns sit on an existing table; the grants are table-level). The
    `PRIVILEGE_MATRIX` entry is unchanged, and the test proves it.
  - The export mapping of the two columns is **not** in this unit. It goes to lane `saft` through *For the driver*.
- **Depends on:** U-K3b merged (it touches `pricing.ts`). Only one open schema branch per lane. If it exceeds about
  600 lines, split it into U-K6a (migration + repository + ERD) and U-K6b (payload v2 + core + contract).
- **Browser smoke:** no. **Review:** full review, with D-107/J-14 tripwire attention (journal tables).

---

## 4. Boundaries, per unit, and the S-1 question

| Boundary | Enforced by |
|---|---|
| No route to `recordCorrection`, voids, refunds or discounts (D-107) | Import scan, including `claimCorrectionKindIssuer` (U-K3b). DOM scan (U-K4b). Route table (U-K5b). The service has no method for any of them |
| No card data | `TenderRequest` has no such field: type test (U-K2). Strict parse (U-K2, U-K5b). No logging of bodies (U-K5b) |
| No employee selection UI (item 5) | `empId` comes from `TillContext` only (U-K3a), and boot fixes it at `'1'` (U-K5a). `TillApi` has no employee field (U-K4a). Nothing labels it as a signed-in user |
| No sale writes over HTTP before S-1 | Only U-K5b creates a listener that reaches the service. U-K4a/b run against the fake |
| Never deploy or tunnel; in-memory data only | U-K5a/b: literal `127.0.0.1`, no `DATABASE_URL`, refuses `NODE_ENV=production` |
| No new Danish rule reading (S-5) | Cash rounds **down** only (D-402). `ppu` is a format choice, logged (D-414). Address, rounding symmetry and edit journalling stay SPEC Q2–Q4 |

**Ready-to-paste S-1 question** (STATUS → BLOCKED; file it now, so it is answered by the time U-K5b is ready):

```markdown
## APPROVAL NEEDED — Let the till's browser screen record real sales through a local-only connection

**Trigger:** S-1, network exposure of an unauthenticated write path. The till screen runs in a browser and
needs to send "add this item" and "finish this sale (cash/card)" to the part of the program that numbers,
signs and permanently records sales. Even on the same computer, that is a network connection, and nobody
logs in until item 5 exists.

**What we want to do.** Run the till exactly like the catalogue admin you approved on 2026-10-01 (S-1-A):
a small local server that only listens on this computer's own address (127.0.0.1, hard-coded, not
configurable), serves the till screen, and accepts sale actions only from that same screen (other web
pages are refused by an origin check, strict browser security headers, no cross-site access). The sales
it records live in an in-memory database that is wiped when the program stops, and they are signed with a
throwaway development key generated in memory at start-up, never written to disk and never a real
certificate.

**Why we want to do it.** Item 4's goal is that a staff member rings up an order, takes cash or a
manually-confirmed card payment, and gets a compliant receipt, and the proof (a real-browser test) needs
the screen to reach the sale recorder. The same pattern is already approved and working for the admin;
reusing its exact checks means no new security design.

**What we are NOT doing.** No deployment, tunnel, LAN or tablet access, and no public URL. No login, PIN or
employee choice (item 5 will add those, and that design comes to you separately). No refunds, voids,
corrections or discounts reachable from the screen or the server; the server's list of addresses is
fixed and tested to exclude them. No card numbers or card data are ever entered: "card" means staff tick
"the separate terminal approved it". No real money, customers, terminal or payment provider. Nothing
persists after the program stops.

**If this is wrong.** A program running on this same computer, or a web page that slipped past the
origin check, could add items to the open order, clear it, finish a sale, or read the receipts of this
run. In this development till, the worst outcome is a numbered, signed fake sale in a journal that lives
only in memory and is gone when the program stops. It is signed with a throwaway key, not a real
certificate. No other machine, no real money, no real customer and no lasting record can be reached. The
lasting cost of a wrong yes is the pattern itself: the same unauthenticated design must not carry over
into a till that keeps its data. It is replaced when item 5 adds login, and widening it (another
address, LAN access or a stored database) would come back to you as a new question.

**The alternative.** Wait for item 5 (PIN/authority) or item 12 (desktop app shell) before wiring the
screen at all. Item 4 would then end with the checkout proven only in automated tests and a screen that
runs on fake data, and the first real-browser test of a sale moves to after item 5.

**Our recommendation:** Yes, with the same conditions as S-1-A (127.0.0.1 only, origin guard, security
headers, no correction routes, no deploy/tunnel), until item 5 adds authentication. Moderately strong:
the residual risk is local-only and lands in data that is wiped on restart.

**What happens next if you say yes, and if you say no.** Yes: unit U-K5b is reviewed (including a
dedicated security review), smoke-tested in a real browser, and merged. Item 4 can then meet its last
acceptance criterion and close. No: U-K5b stays unmerged, and everything else is merged on its own (the
checkout service, payment, the screen against its fake, and the signing adapter). Item 4 does **not**
close: the real-browser sale test (AC-11) is recorded as not met, and that test waits for item 5's login,
to be re-asked then.

**Meanwhile:** the checkout service, the payment step (cash and manual card), the full till screen
against a built-in fake, and the signing adapter are all being built and reviewed. The server code is
also being written and tested now, but only on temporary listeners that the automated tests open on
127.0.0.1 with a random port and close again at once. Nothing stays running, and no browser is pointed
at it until you answer. Only connecting the screen to the real sale recorder waits for this.
```

---

## 5. Risks and spikes

| # | Risk | Likelihood / impact | Mitigation | Spike? |
|---|---|---|---|---|
| R-1 | **S-1 unanswered when U-K5b is ready.** AC-11 cannot pass, and item 4 cannot exit | med / high | File the question now (§4). Everything else proceeds. The "no" path is stated in the question | — |
| R-2 | **The first shipped `FinalisationSigner` binds `byId` outside `tx`**: S-3 comes back silently on Postgres (D-95, D-102) | low / high | One store per `tx` (contract). A copy of the snapshot test. Dedicated security review. PG17 leg is unproven while billing is blocked (D-224); the dev till is PGlite-only | no (pattern proven by U-4b) |
| R-3 | Pre-finalisation events break replay or the SAF-T read path. First production writer of those types | low / med | **Spike S-K1**, U-K3a's first commit, before its event code | **yes, S-K1** |
| R-4 | The second npm package (`apps/till/web`) costs memory and disk, and **its tests are not in CI** | high / low | Install once in the lane worktree. One test process at a time. Verifier browser smoke. Propose a CI step to the driver later (shared workflow) | — |
| R-5 | Card approved at the external terminal, then finalise fails: money taken, no sale | low / med | Order stays open. Retry is idempotent (same `eventId`). The copy tells staff to reverse on the terminal. Item 10 owns reversal | — |
| R-6 | An in-memory order is lost on restart and leaves a `sale.started` with no outcome (J-05) | med / low | Accepted for the dev till (its DB is in-memory too). Item 13 (offline/persistence) owns durable drafts. Note it in SUMMARY | — |
| R-7 | U-K6 touches the shared core and collides with lane `saft` (export read) or `staff` (attribution) | med / med | Last unit, integrates alone, may split. Export mapping handed to `saft` | — |
| R-8 | Pointer values (`CASH`, `CARD_MANUAL`, `CASH_ROUNDING`, `lineType 'article'`) need `basics` rows (types 12 and 05) that item 16 does not emit yet | high / low (export only) | *For the driver* → lane `saft`: map the pointers to 12xxx/05 rows. The till never infers codes (O-20) | — |
| R-9 | Pricing imported into the browser bundle drags in `node:` | low / low | U-K1's source-scan test. Imports in `pricing.ts` are type-only, except `selection.ts`, which is pure | — |

There are no external-integration risks (terminal, provider, certificate) in item 4. They are item 10 and S-3.

---

## 6. Definition of Ready: the tech-lead's verification of SPEC §6

- **Objective and KR:** holds. KR1.1/KR1.2 are named, and "built, unmeasured" is stated.
- **Four risks:** holds as **logged acceptances** (D-400), not as evidence. Usability is heuristic only, and that is
  said plainly.
- **Testable ACs:** holds. Each AC above maps to a named test or smoke.
  - Clarified, not changed: AC-6's "draws no number" is checked as an unchanged counter row.
  - AC-10's "D-107 scan … extended" is met by a new `tests/checkout/boundary.test.ts`. The catalogue's scan is
    left unedited.
- **Out of scope stated:** holds (SPEC §3 Out).
- **Integration spikes:** S-K1 is the only one, and it gates U-K3a's event code.
- **Contract stub:** U-K1's first commit lands `src/checkout/types.ts` + `errors.ts` from §3, verbatim.
  U-K4a's first commit lands `apps/till/shared/api.ts`.
- **PLAN reviewer check:** **PASS with fixes** (2026-10-10). The fixes are applied in this revision:
  - F1 and F2, the cap, and R-9 (U-K1);
  - F3 (the locked-state finalise);
  - F4 (card-panel DOM);
  - F5 (§4);
  - F6 (where the dev key helper lives);
  - F7 (U-K3a/U-K3b, U-K5b borderline);
  - F8 (`fs.allow`);
  - F9 (CONTRACT §, J-01);
  - F10 (the line snapshot);
  - the nits.
  U-K1 is already coding to them.
- **Verdict:**
  - U-K1, U-K2 and U-K4a are READY to assign. U-K1 is assigned.
  - U-K3a is ready when U-K1 and U-K2 are on the lane branch. Its event code waits for S-K1 to pass.
  - U-K3b is ready after U-K3a.
  - U-K5b is ready to code (port-0 test listeners only), and blocked for a standing server, the browser smoke,
    READY and merge until the S-1 answer.
  - U-K6 is ready after U-K3b.

## 7. AC mapping (SPEC AC-1…AC-13)

| AC | Unit(s) | Proof |
|---|---|---|
| AC-1 | U-K3b (lines from U-K1) | T `finalise.test.ts` |
| AC-2 | U-K3b | T `receipt.test.ts` |
| AC-3 | U-K1 (arithmetic, `receiptName`), U-K3b (passes ingress) | T |
| AC-4 | U-K1 (service), U-K4a (UI disables) | T |
| AC-5 | U-K2 (arithmetic, rounding legs), U-K3b (journal, given/change not persisted) | T |
| AC-6 | U-K2 (type shape, declined), U-K3b (nothing written, counter unchanged), U-K4b (card panel has no text input or textarea, F4) | T; the UI half is jsdom + B |
| AC-7 | U-K3b (sequential, concurrent, different-tender second call → stored outcome), U-K5b (double POST) | T |
| AC-8 | U-K3a (after S-K1) | T |
| AC-9 | U-K3b | T |
| AC-10 | U-K3b (import scan, including `claimCorrectionKindIssuer`), U-K4b (DOM scan), U-K5b (route table) | T |
| AC-11 | U-K5b | **B, S-1 gated** |
| AC-12 | U-K4a + U-K4b (B against fake), re-run in U-K5b | B |
| AC-13 | U-K6 | T |

## 8. For the driver (to copy into STATUS)

- **Shared touches:**
  - U-K3a: `docs/CONTRACT.md`, a new § "Pre-finalisation event payloads v1" (numbered at merge). It may also add
    an optional pointer to the J-01 row in `docs/COMPLIANCE-MAP.md`, but J-01's text is already true and needs no
    change.
  - U-K5a: root `tsconfig.json` include (one line).
  - U-K6: migration `0009` (numbered at merge), contract minor bump, a new CONTRACT §, ERD, SAFT-SUFFICIENCY,
    `migrate.test.ts`, `src/core/**`. U-K6 integrates alone.
  - No root `package.json` change is planned. The till runs with `npx tsx apps/till/server/main.ts`.
- **Lane `saft`:**
  - Emit `basics` rows for the pointers `CASH`, `CARD_MANUAL`, `CASH_ROUNDING` (type 12) and `article`
    (type 05).
  - Map `transaction_line.art_group_id`/`ppu` once U-K6 lands.
  - `CARD_MANUAL` has no `paymentRefID`. If it maps to a code in `PAYMENT_REF_REQUIRED_CODES`, the export reports
    gap `PAYMENT_REF`, which is expected for a manual card.
- **Lane `staff`:** `TillContext.empId`/`employeeId` is the attribution seam. When item 5 lands, U-K5a's boot
  fixture is replaced, and no other checkout file changes.
- **Later CI step:** `apps/till/web` typecheck + vitest. This touches a shared workflow file. Propose it once
  billing returns.

## 9. Decisions to log (drafts for D-410…D-419; the lane lead appends them)

| ID | Title | Decision | Why | Alternative not taken | Reversal cost | Confidence |
|---|---|---|---|---|---|---|
| D-410 | Item 4 unit split | Units in this order: U-K1 pricing (pure) ∥ U-K2 payment port (pure) ∥ U-K4a UI on fake → U-K3a session + events (first commit: S-K1) → U-K3b finalise + receipt → U-K4b → U-K5a signer + boot → U-K5b HTTP (S-1; split into b-1 and b-2 if over ~600 lines) → U-K6 schema | Three units can start at once. U-K3 is pre-split so each half fits the size rule (review F7). The S-1 surface is isolated in one unit. The schema change is last and alone | The BRIEF's four units (U-K1 would exceed 600 lines and mix pure logic with DB code) | Low | High |
| D-411 | Order state lives server-side in the service, one open order per register, in memory | The service holds the draft and snapshots the price at `addLine`. The UI holds no prices it could submit | Snapshotting at add (SPEC §3.2) and writing `sale.line_added` need the order where the journal is. A client-held order would let a request set its own prices | A stateless re-price at finalise with a client-sent expected total | Medium: service internals and the API | Medium-high |
| D-412 | Sale `eventId`/`transId` are minted at order creation and reused by every finalise attempt | A retry or double tap replays through 2b's idempotency. A declined tender writes nothing, so the ids stay free. Once the order is finalised, `finalise` returns the stored outcome (`replayed: true`) and ignores any tender it is given. Even a different tender never makes a second sale (review F3). Mutators throw `ORDER_LOCKED` until `next` | AC-7. O-27 says no burnt numbers | Minting per attempt (a retry after a lost response would number a second sale) | Low | High |
| D-413 | `paymentType` pointers `CASH`, `CARD_MANUAL`, `CASH_ROUNDING`; `lineType` `article`; `saftPredefinedBasicId` NULL | Stable ASCII `basicID`s, with Danish labels on the receipt. Item 16 maps pointers to 12xxx/05 | CONTRACT §4.2: the pointer is ours, the code lives on the `basics` row. O-20: no code is inferred at the till | Writing `12001` at the till as the fixtures do (a debit-or-credit choice for a manual card would be a guess) | Low before GA (no real sales) | Medium |
| D-414 | `ppu` is the VAT-inclusive unit price as sold (decides D-161's open point) | `ppu` = `TillVariant.unitPriceInclMinor` (option: delta), as `Amount6decimals` text | v1.5.3 p.93 says only "Price per unit." With an inclusive `ppu`, `lineAmntIn = ppu × qnt` holds exactly. `lineAmntEx` is rounded at line level, so an exclusive `ppu` would not multiply back. The catalogue stores inclusive prices (AC-7) | Exclusive `ppu`, or omitting `ppu` (it is optional) | Medium: payload v2 rows are permanent once real sales exist | Medium-low. Re-check if the advisor or authority says otherwise |
| D-415 | Pre-finalisation event payloads v1 | `SaleStartedV1`, `SaleLineAddedV1` and `SaleDiscontinuedV1` as in §3 (U-K3a). `line_added` carries `productId`, `variantId`, `artId`, `description`, `qnt`, the unit price, the in and ex amounts, the verbatim `taxRule`, and each option's id, artId, description, delta and in/ex amounts (review F10). `saftEventType` = the type. Amounts as text. Pinned in `src/checkout/events.ts`, with a CONTRACT § added at merge | SPEC D-406 asks PLAN to pin them. Events are permanent, so `line_added` carries the full snapshot, and the journal stays a superset (J-02) | No payload (an action with no content is weak evidence for § 64 nr. 1) | Medium: the events are permanent | Medium |
| D-416 | Till UI = React + Vite in its own package `apps/till/web`, with a Node server in `apps/till/server` | Copy the prototype's toolchain and UI. JSON API. CSP `script-src 'self'` | AC-12 needs client state (blocked-tap feedback, locked state, tablet latency). The prototype's React code is copyable (D-408). An own package keeps the root `package.json` untouched | Server-rendered, no-JS pages like the admin (strongest CSP, in CI), rejected for the UX of a page reload per tap | Medium: UI only | Medium |
| D-417 | Import the admin's `guard()` instead of copying it | One implementation of the human-approved S-1-A check | A copy could drift from what the human approved | A copy in `apps/till`, or extracting a shared module (edits a merged app) | Low | High |
| D-418 | The first shipped `FinalisationSigner` adapter lives in `src/checkout/signer.ts`. The dev boot generates an ephemeral in-memory key | One `DbSigningKeyStore(tx)` behind all four methods. The dev key and certificate come from `apps/till/server/dev-key.ts`, which **imports** `generateDevKeyPair` from `tests/signing/helpers/dev-certificates.ts`: no move into `src/signing`, no copy (review F6). That is D-56's approved "generated in memory" mechanism. `dev-key.ts` is the only non-test importer of `tests/`, enforced by a scan. The key and certificate never touch disk, never come from env, and are refused under `NODE_ENV=production`. Dedicated security review | The till must sign. D-102 wanted the adapter proven by execution. Keeping it in the lane's folder avoids editing U-2's files | Moving the helper into `src/signing` (that edits U-2's shared module and puts a certificate issuer in `src/`, which the helper's header reserves for a real dependency decision), a copy (it would drift), widening `DevKeySigningDriver`, or an env-injected key (that edges toward D-56's production-key S-2 question) | Low | Medium-high |
| D-419 | Line mechanics | `optionIds` is the exact, complete selection. The server never injects defaults (review F1). Unit price and deltas must be ≥ 0. There are at most 60 order lines and at most 999 journal lines. `nr` `'1'…'n'`, `lineId` `L<nr>`, `qnt` `<q>.000000`, ex = half-up once per journal line from the inclusive amount, options in group-link order then option order, a zero-delta option is its own line (D-160) | Matches `real-sale.test.ts`, which is already proven against `finaliseSale`. Distinct `lineId`s (D-107 #1) | Per-unit rounding (refused by §7.11) | Low | High |
