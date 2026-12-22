// The till's HTTP client (U-K5b): TillApi over the local server on 127.0.0.1, same origin only.
// Every mutating call carries ONE Idempotency-Key; when the response is lost (fetch rejects: the
// request may or may not have reached the server) the call is re-sent with the SAME key, so the server
// answers the retry from its cache and never journals a second sale.line_added (U-K3a review nit 6).
// A rejected promise always carries an ApiErrorDto: the server's own { code, messageDa }, or a generic
// Danish one. Nothing here can name an employee, a card number, or a post-sale action beyond the ONE
// approved correction route (U-T15 → U-A4b, D-107 as narrowed by D-1128).
import type {
  ApiErrorDto, CorrectionRequestDto, CorrectionResponseDto, DrawerCloseRequestDto, DrawerCloseResponseDto,
  DrawerCountRequestDto, DrawerCountResponseDto, DrawerOpenRequestDto, DrawerOpenResponseDto, DrawerStateDto,
  FinaliseDto, KitchenTicketDoneDto, KitchenTicketDoneRequestDto, KitchenTicketsDto, LookupDto, OrderDto, ProductAvailabilityDto,
  ReceiptDto, ReceiptLinesDto, ReceiptsDto, ReportGeneratedResponseDto,
  StoredReportDto, TenderDto, TillApi, TillViewDto,
} from '../../../shared/api';
import type { LegOutcomeDto, OpenOrderDto, OpenOrdersApi, OpenOrdersDto, TakeLegDto } from '../../../shared/open-orders-api';
import { COPY } from '../copy';
import { bearerHeaders, signedOutByServer } from './session';

const RETRIES = 2;
const NETWORK: ApiErrorDto = { code: 'NETWORK', messageDa: COPY.genericError };

function key(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

const isApiError = (v: unknown): v is ApiErrorDto =>
  typeof v === 'object' && v !== null && typeof (v as ApiErrorDto).code === 'string' && typeof (v as ApiErrorDto).messageDa === 'string';

export function createHttpTillApi(fetchImpl: typeof fetch = (...a) => fetch(...a)): TillApi & OpenOrdersApi {
  async function send<T>(path: string, init: RequestInit): Promise<T> {
    let res: Response | undefined;
    for (let attempt = 0; res === undefined; attempt++) {
      try {
        // U-A7c: the bearer is read per attempt from session.ts and attached to same-origin /api/ paths only.
        res = await fetchImpl(path, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), ...bearerHeaders(path) }, credentials: 'same-origin', cache: 'no-store' });
      } catch {
        if (attempt >= RETRIES) throw NETWORK; // the same key went out each time
      }
    }
    const body: unknown = await res.json().catch(() => undefined);
    if (res.ok) return body as T;
    if (res.status === 401 && isApiError(body) && body.code === 'NOT_SIGNED_IN') {
      signedOutByServer(); // drop the token, show the tile screen; the open order is untouched on the server
      throw { code: body.code, messageDa: body.messageDa };
    }
    throw isApiError(body) ? { code: body.code, messageDa: body.messageDa } : NETWORK;
  }
  const get = <T,>(path: string) => send<T>(path, { method: 'GET' });
  const post = <T,>(path: string, body: unknown = {}) =>
    send<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key() }, body: JSON.stringify(body) });
  const line = (id: string) => `/api/order/lines/${encodeURIComponent(id)}`;

  return {
    view: () => get<TillViewDto>('/api/view'),
    order: () => get<OrderDto>('/api/order'),
    addLine: (req) => post<OrderDto>('/api/order/lines', req),
    updateLine: (id, change) => post<OrderDto>(`${line(id)}/update`, change),
    removeLine: (id) => post<OrderDto>(`${line(id)}/remove`),
    clear: (orderId) => post<OrderDto>('/api/order/clear', { orderId }),
    finalise: (orderId, tender: TenderDto) => post<FinaliseDto>('/api/order/finalise', { orderId, tender }),
    next: () => post<OrderDto>('/api/order/next'),
    // U-T9: open orders and payment legs. A leg that was paid and not recorded answers 202, with the outcome to show (D-744).
    openOrders: () => get<OpenOrdersDto>('/api/orders'),
    newOrder: () => post<OpenOrderDto>('/api/orders/new'),
    park: (label) => post<OpenOrderDto>('/api/orders/park', label === undefined ? {} : { label }),
    resume: (orderId) => post<OpenOrderDto>(`/api/orders/${encodeURIComponent(orderId)}/resume`),
    takeLeg: (req: TakeLegDto) => post<LegOutcomeDto>('/api/order/legs', req),
    // U-T8c: change a foreign line with manager approval
    changeLineWithApproval: (req: any) => post<any>(`/api/order/lines/${encodeURIComponent(req.orderLineId)}/change-with-approval`, req),
    // U-T8c: clear with approval (variant)
    clearWithApproval: (req: any) => post<any>('/api/order/clear-with-approval', req),
    // U-T8b: close an order with unpaid remainder
    closeUnpaid: (orderId: string, req: any) => post<any>(`/api/orders/${encodeURIComponent(orderId)}/close-unpaid`, req),
    // U-D12 (PLAN §U-D12): the day-end routes of U-D11 — same send() pattern, bearer attached per attempt,
    // one Idempotency-Key per POST (re-sent unchanged on a retry after a lost response).
    drawerState: () => get<DrawerStateDto>('/api/drawer'),
    openDrawer: (req: DrawerOpenRequestDto) => post<DrawerOpenResponseDto>('/api/drawer/open', req),
    submitCount: (req: DrawerCountRequestDto) => post<DrawerCountResponseDto>('/api/drawer/count', req),
    confirmClose: (req: DrawerCloseRequestDto) => post<DrawerCloseResponseDto>('/api/drawer/close', req),
    generateX: () => post<ReportGeneratedResponseDto>('/api/reports/x', {}),
    generateZ: () => post<ReportGeneratedResponseDto>('/api/reports/z', {}),
    report: (eventId: string) => get<StoredReportDto>(`/api/reports/${encodeURIComponent(eventId)}`),
    // U-T13: the reprint pair — read-only GETs, no Idempotency-Key needed.
    receipts: () => get<ReceiptsDto>('/api/receipts'),
    receipt: (transactionId: string) => get<ReceiptDto>(`/api/receipts/${encodeURIComponent(transactionId)}`),
    // U-T16: the sale's lines for the partial-refund picker — read-only GET, no Idempotency-Key.
    receiptLines: (transactionId: string) => get<ReceiptLinesDto>(`/api/receipts/${encodeURIComponent(transactionId)}/lines`),
    // U-T14: the 86-item toggle — a POST with its own Idempotency-Key (re-sent unchanged on a lost response).
    setProductAvailable: (productId: string, available: boolean) =>
      post<ProductAvailabilityDto>(`/api/products/${encodeURIComponent(productId)}/availability`, { available }),
    // U-T15: the one correction route (U-A4b, D-1128) — a POST with its own Idempotency-Key; the body's
    // eventId (client-minted UUID v7) is the dedup key the service replays on (AC-38).
    correct: (req: CorrectionRequestDto) => post<CorrectionResponseDto>('/api/corrections', req),
    // U-K4 (item 8): the KDS overlay. The poll is a read-only GET — the server resolves its bearer
    // validate-only (D-1466); the done tap is a POST with its own Idempotency-Key.
    kitchenTickets: () => get<KitchenTicketsDto>('/api/kitchen/tickets'),
    kitchenDone: (req: KitchenTicketDoneRequestDto) => post<KitchenTicketDoneDto>('/api/kitchen/tickets/done', req),
    // U-H1 (item 12): catalogue lookup for the scanner.
    lookup: (code: string) => get<LookupDto>(`/api/catalogue/lookup?code=${encodeURIComponent(code)}`),
  };
}
