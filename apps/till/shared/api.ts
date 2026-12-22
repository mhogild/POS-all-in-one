/**
 * The till's API contract — item 4, build unit U-K4a. FROZEN (PLAN §3, U-K4a).
 *
 * JSON-safe: money is base-10 øre TEXT (`Ore`), never a JS number and never a bigint. The web UI talks
 * to this through either the in-browser fake (U-K4a/b) or HTTP (U-K5b). D-107 as narrowed by U-A4b (D-1128):
 * exactly ONE correction method exists (below, U-T15) — no void, no discount, no second correction path.
 * Since U-A7b (PLAN-AUTH-UNITS §4.2, SA-5) the session
 * DTOs at the bottom exist; no order DTO carries an employee id (attribution comes from the bearer token).
 *
 * The UI imports this file type-only, so it is erased and never bundled.
 */
export type Ore = string;

/** `TillView` (src/catalogue/types.ts) field-for-field: MinorUnits -> Ore, taxRule -> { label } only. */
export interface TillViewDto {
  companyId: string;
  currency: 'DKK';
  categories: TillCategoryDto[];
}
export interface TillCategoryDto {
  categoryId: string;
  artGroupId: string;
  name: string;
  products: TillProductDto[];
  shortLabel: string | null;
}
export interface TillProductDto {
  productId: string;
  categoryId: string;
  name: string;
  variants: TillVariantDto[];
  modifierGroups: TillModifierGroupDto[];
  shortLabel: string | null;
  available: boolean;
  axes: TillAxisDto[];
  defaultVariantId: string;
  basePriceInclMinor: Ore;
}
export interface TillAxisDto {
  kind: 'variant';
  axisId: string;
  name: string;
  position: 1 | 2 | 3;
  values: TillAxisValueDto[];
}
export interface TillAxisValueDto { valueId: string; name: string; shortLabel: string | null; isDefault: boolean }
export interface TillVariantDto {
  variantId: string;
  productId: string;
  categoryId: string;
  artGroupId: string;
  artId: string;
  description: string;
  axisValues: string[];
  unitPriceInclMinor: Ore;
  vatCode: '1' | '0';
  taxRule: { label: string };
  axisValueIds: string[];
}
export interface TillModifierGroupDto {
  groupId: string;
  name: string;
  min: number;
  max: number | null;
  options: TillOptionDto[];
  kind: 'modifier';
  presentation: 'standard' | 'removal';
  select: 'single' | 'multi';
  required: boolean;
  defaultOptionIds: string[];
}
export interface TillOptionDto {
  optionId: string;
  groupId: string;
  artId: string;
  name: string;
  deltaInclMinor: Ore;
  shortLabel: string | null;
  available: boolean;
  receiptName: string;
}

// unitPriceIncl: the VARIANT's unit price only, options excluded.
// lineTotalIncl: the WHOLE order line, its options included, × quantity (Σ lineTotalIncl = OrderDto.totalIncl);
// options[].lineTotalIncl: that option's delta × quantity. Comment only; the shape is the frozen one.
export interface OrderLineDto { orderLineId: string; productId: string; variantId: string; optionIds: string[];
  quantity: number; description: string; unitPriceIncl: Ore; lineTotalIncl: Ore;
  options: { optionId: string; description: string; lineTotalIncl: Ore }[] }
export interface SaleDto { nr: string; transactionId: string; totalIncl: Ore; cashRounding: Ore | null;
  change: Ore | null; receiptText: string; replayed: boolean }
export interface OrderDto { orderId: string; status: 'open' | 'finalised'; lines: OrderLineDto[]; totalIncl: Ore;
  sale: SaleDto | null;
  noticeDa?: string }   // U-T4c: money offered when the order was already sold; shown until "Næste ordre". 'open' with a notice = sold, but not showable
export type TenderDto = { method: 'cash'; given?: Ore } | { method: 'card-manual'; confirmation: 'approved' | 'declined' };
/** `POST /api/order/finalise` body, strict. */
export interface FinaliseRequestDto { orderId: string; tender: TenderDto }
export type FinaliseDto = { status: 'finalised'; order: OrderDto } | { status: 'declined'; reasonDa: string; order: OrderDto };
export interface ApiErrorDto { code: string; messageDa: string }   // CheckoutErrorCode (U-D8b: incl. DRAWER_NOT_OPEN, AC-Z.31) or a non-checkout edge code; never a stack or SQL
// ── U-T13: reprint receipts (market-critic PLAN P1 item 6, REVIEW S1). Read-only: the list is this register's own sales. ──
export interface ReceiptSummaryDto { transactionId: string; nr: string; date: string; time: string; totalIncl: Ore }
export interface ReceiptsDto { receipts: ReceiptSummaryDto[] }
/** `GET /api/receipts/:transactionId` — the stored receipt text at the issued renderer version. */
export interface ReceiptDto { transactionId: string; receiptText: string }
// ── U-T16: the original sale's lines, for the partial-refund picker (PLAN P1 item 6 residual, D-1449 follow-up).
// Read-only; the server scopes to this register's own non-void sales, 404 otherwise. `qnt` is Amount6decimals text. ──
export interface ReceiptLineDto { lineId: string; nr: string; description: string | null; lineAmntInMinor: Ore; lineAmntExMinor: Ore; qnt: string | null }
/** `GET /api/receipts/:transactionId/lines` — the original sale's lines (`correctsLineId` source for a partial refund). */
export interface ReceiptLinesDto { transactionId: string; lines: ReceiptLineDto[] }

// ── U-T14: 86-item (market-critic PLAN P1 item 6, REVIEW S1). Catalogue master data, NOT a journal write:
// no post-sale action, no approval, D-107 untouched. Any signed-in staff member may mark a product
// sold out ("86") or back in stock; the tile greys and addLine refuses with PRODUCT_UNAVAILABLE. ──
/** `POST /api/products/:productId/availability` body, strict: exactly `{ available }`. */
export interface ProductAvailabilityRequestDto { available: boolean }
export interface ProductAvailabilityDto { productId: string; available: boolean }

// ── U-T15: the correction UI (market-critic PLAN P1 item 6, "refund/void UI"; calls the ONE approved route
// `POST /api/corrections` from U-A4b, D-1128 — SPEC §4.8 AC-35…AC-39). D-107 stays narrowed: no void, no
// discount, no second correction path; the wire carries a tender METHOD enum, never a payment-type string
// (D-787). The client mints `eventId` (UUID v7) as the dedup key (AC-38). ──
export interface CorrectionLineDto { correctsLineId: string; lineAmntInMinor: Ore; lineAmntExMinor: Ore; qnt?: string }
export interface CorrectionPaymentDto { type: 'cash' | 'card-manual'; amountMinor: Ore }
/** `POST /api/corrections` body, strict (the route allows exactly these keys). */
export interface CorrectionRequestDto {
  eventId: string;
  correctsTransactionId: string;
  kind: 'full_cancellation' | 'partial_refund';
  lines?: CorrectionLineDto[];   // partial_refund only; full_cancellation carries none (the original's lines are used)
  payments: CorrectionPaymentDto[];
  approver: { employeeId: string; pin: string };
}
export interface CorrectionResponseDto { status: 'recorded' | 'replayed'; transactionId: string; nr: string; receiptText: string }
export interface TillApi {
  view(): Promise<TillViewDto>;
  order(): Promise<OrderDto>;
  addLine(req: { productId: string; variantId: string; optionIds: string[]; quantity: number }): Promise<OrderDto>;
  updateLine(orderLineId: string, change: { quantity?: number; variantId?: string; optionIds?: string[] }): Promise<OrderDto>;
  removeLine(orderLineId: string): Promise<OrderDto>;
  // U-T9 (D-1420): `orderId` is the order the screen shows; if another is active the server refuses with ORDER_CHANGED.
  clear(orderId: string): Promise<OrderDto>;
  finalise(orderId: string, tender: TenderDto): Promise<FinaliseDto>;
  next(): Promise<OrderDto>;
  // U-D12 (PLAN §U-D12): the day-end calls — drawer state/open/count/close, X, Z and a stored report read.
  // The DTOs are the U-D11 block appended at the end of this file. The till never sends an employee id,
  // an expected figure, a period bound or a register: the server derives all of them (AC-Z.50). No DTO here
  // carries either machine-only host option (AC-Z.54 type half); `drawerState()` answers `{ open }` only.
  drawerState(): Promise<DrawerStateDto>;
  openDrawer(req: DrawerOpenRequestDto): Promise<DrawerOpenResponseDto>;
  submitCount(req: DrawerCountRequestDto): Promise<DrawerCountResponseDto>;
  confirmClose(req: DrawerCloseRequestDto): Promise<DrawerCloseResponseDto>;
  generateX(): Promise<ReportGeneratedResponseDto>;
  generateZ(): Promise<ReportGeneratedResponseDto>;
  report(eventId: string): Promise<StoredReportDto>;
  // U-T13: today's sales on this register, newest first, and one stored receipt (reprint).
  receipts(): Promise<ReceiptsDto>;
  receipt(transactionId: string): Promise<ReceiptDto>;
  // U-T16: one sale's lines for the partial-refund picker (read-only; 404 unless this register's own non-void sale).
  receiptLines(transactionId: string): Promise<ReceiptLinesDto>;
  // U-T14: mark a product sold out / back in stock (86-item). Returns the stored flag.
  setProductAvailable(productId: string, available: boolean): Promise<ProductAvailabilityDto>;
  // U-T15: the one correction route (U-A4b, D-1128). POST carries its own Idempotency-Key (http.ts).
  correct(req: CorrectionRequestDto): Promise<CorrectionResponseDto>;
  // U-K4 (item 8): the KDS overlay's two calls. The poll GET is validate-only on the server (D-1466) —
  // it does not refresh the session's idle clock; the done tap is an ordinary bearer POST.
  kitchenTickets(): Promise<KitchenTicketsDto>;
  kitchenDone(req: KitchenTicketDoneRequestDto): Promise<KitchenTicketDoneDto>;
  // U-H1 (item 12): catalogue lookup by code (AC-D.1, AC-D.2).
  lookup(code: string): Promise<LookupDto>;
}   // a rejected promise carries ApiErrorDto

// ── U-A7b: till sessions (PLAN-AUTH-UNITS §4.2, SA-2, SA-5; AUTH-DESIGN §3). Frozen. ─────────────────────────
/** `GET /api/staff/tiles`. SA-5 (4): NO `role`, no `empId`, no "has a PIN" flag. `displayName` = first name + surname initial. */
export interface StaffTileDto { employeeId: string; displayName: string }
export interface StaffTilesDto { tiles: StaffTileDto[] }
/** `POST /api/session/sign-in` body: EXACTLY these two keys. `pin` must be `^[0-9]{4,6}$` (SA-2). No register field exists. */
export interface SignInRequestDto { employeeId: string; pin: string }
export interface OperatorDto { employeeId: string; displayName: string; role: 'staff' | 'manager' }
/** `GET /api/session` (and the sign-in answer, plus `token`). `idleSeconds` is the server's idle rule for this company. */
export interface SessionDto { operator: OperatorDto; idleSeconds: number }
/** The only response that carries the bearer token (43-char base64url). The page keeps it in memory only. */
export interface SignInResponseDto extends SessionDto { token: string }
/** 423 `EMPLOYEE_LOCKED`: `lockedUntil` is an ISO instant. */
export interface EmployeeLockedDto extends ApiErrorDto { lockedUntil: string }
/** 429 `REGISTER_THROTTLED`: `retryAfterMs` is an integer in [1, 2000]; the `Retry-After` header is the same in whole seconds. */
export interface RegisterThrottledDto extends ApiErrorDto { retryAfterMs: number }

// ── Item 7, U-D11: day-end wire DTOs (7-A = A, D-1128; PLAN §U-D11 frozen route set). ─────────────────────
// The server derives the employee, register, expected figure and period from its own state, never from the
// request (AC-Z.50); every body below is parsed STRICTLY — an extra key (employeeId, expectedMinor, throughNr,
// cashRegisterId, grant, …) is a 400 before any service call. Amounts are canonical base-10 minor-unit strings.
export interface DrawerStateDto { open: boolean }   // AC-Z.54 / D-755: the ONLY key this route returns
export interface DenominationCountDto { denominationMinor: number; count: number }
export interface DrawerOpenRequestDto { floatMinor: string; denominations?: DenominationCountDto[] }
export interface DrawerOpenResponseDto { eventId: string }
export interface DrawerCountRequestDto { countedMinor: string; denominations?: DenominationCountDto[] }
/** The ONLY pre-confirm response that carries figures (7-A condition 3, D-769/P-12): after the count, with its variance. */
export interface DrawerCountResponseDto { expectedMinor: string; varianceMinor: string; attempt: number }
export interface DrawerCloseRequestDto { reasonCode?: string }   // 7-B = GA: no `grant` key exists (D-877)
export interface DrawerCloseResponseDto { eventId: string; expectedMinor: string; countedMinor: string; varianceMinor: string; reasonCode: string | null }
export interface ReportGeneratedResponseDto { eventId: string }
/** A stored X/Z event of THIS register, read back (7-A condition 3 allows stored reports' figures). */
export interface StoredReportDto { eventId: string; eventType: string; payload: unknown }

// ── Item 8, U-K3: the kitchen screen (PLAN `.planning/kitchen-cut-line/PLAN.md`). ─────────────────────────
/** One unsettled order line on the kitchen screen. No price, no payment and no employee id. */
export interface KitchenTicketDto {
  orderId: string;
  orderLineId: string;
  label: string | null;
  artId: string;
  description: string;
  quantity: number;
  options: string[];            // modifier descriptions
  addedByName: string | null;   // the name on the tile of whoever added the line
  addedSeq: number;             // the line's place within its own order
  addedAt: string;              // ISO 8601, the journal's time
  registerId: string;
}
export interface KitchenTicketsDto { tickets: KitchenTicketDto[] }
export interface KitchenTicketDoneRequestDto { orderId: string; orderLineId: string }
export interface KitchenTicketDoneDto { eventId: string }

// ── U-H1 (item 12): the read-only catalogue lookup route (PLAN .planning/desktop-shell/PLAN.md; SPEC AC-D.1, AC-D.2). --
// The scanner reads the variant's SKU; a hit returns the sellable variant + product fields + open modifier groups.
export interface LookupOptionGroupDto {
  groupId: string;
  name: string;
  min: number;
  max: number | null;
  presentation: 'standard' | 'removal';
  options: LookupOptionDto[];
}
export interface LookupOptionDto {
  optionId: string;
  name: string;
  artId: string;
  deltaInclMinor: string;
  shortLabel: string | null;
  available: boolean;
  isDefault: boolean;
}
/** 200 response: the matched variant and its product's modifier groups (active, non-archived). */
export interface LookupDto {
  variantId: string;
  productId: string;
  description: string;
  priceMinor: string;
  vatCode: string;
  available: boolean;
  optionGroups: LookupOptionGroupDto[];
}
