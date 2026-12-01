/**
 * The correction service — build unit **U-A4b** (D-509's "service layer"; the route's exposure approved by the
 * human 2026-12-01, D-1128 U-A4b = YES; plan `.planning/staff-authority/PLAN-U-A4B.md`, SPEC §4.8 AC-35…AC-39).
 *
 * This is the ONLY module under `src/checkout/` or `apps/till/` that may import `src/core/correction`
 * (tests/checkout/boundary.test.ts allows exactly this file, D-107 lifted for the one reviewed route). The
 * route file `apps/till/server/routes/correction.ts` talks to this service and never to core directly.
 *
 * Shape (AUTH-DESIGN §4.2 shape 1, the default for corrections): the approving manager's tile + PIN arrive in
 * the SAME request; `authoriseAction` mints the grant on the stack and `recordCorrection` spends it in core
 * (U-A4a's ingress + step A-1 journal `authority.approved` with `event_id = grantId` in the same transaction).
 * **No approval token is minted** — shape 2 exists only where approval must precede a later write, which no
 * flow here has (D-1180). The grant never leaves this process.
 *
 * Attribution (D-1180's reading of D-1128's "correction attributed to the approving manager + journalled"):
 * core ingress requires `grant.requestedByEmployeeId === input.employeeId`, and `authoriseAction` mints
 * `requestedBy` from the live operator context — so the correction's `journal_event.employee_id` and signed
 * `empId` are the RECORDING operator's, and the approving manager is the `authority.approved` event journalled
 * with the correction (AUTH-DESIGN §5). The cross-check test (tests/core/correction-approval-crosscheck) ties
 * every correction to its approval.
 *
 * Replay (D-1128 "idempotency key replay-safe"): `eventId` is the dedup key. `findRecordedTransaction` runs
 * BEFORE any PIN check, so a retry — including after a service restart over the same database — gets the
 * recorded result without a grant and without a pepper call (AUTH-DESIGN §4.3 S6, D-509).
 *
 * Money back (D-787 binding): the request carries a tender METHOD enum, mapped here through `PAYMENT_TYPE` to
 * `CASH`/`CARD_MANUAL`. The wire never carries a payment-type string, so a supplier code like `'101'` can never
 * reach a refund row. A refund is money out: `CASH_ROUNDING` is not offered.
 *
 * No PIN, token or request value is logged or thrown; refusals are `CorrectionRefusal` with a stable code, and
 * the server logs class names only (D-436 (3)).
 */
import { asEventId, asPaymentType, asTransId, type CurrencyCode, type MinorUnits } from '../contract/types';
import { CorrectionError, recordCorrection, type CorrectionLineInput, type RecordCorrectionInput } from '../core/correction';
import { FinaliseError, type FinaliseDeps } from '../core/finalise';
import { minorUnitsFromText, MoneyError } from '../core/money';
import type { Db, DbDriver } from '../db/port';
import type { SerialRunner } from '../drawer/types';
import { receiptText } from '../receipt/render';
import { readRenderedReceipt } from '../receipt/store';
import {
  attributionFrom,
  authoriseAction,
  OperatorSessionError,
  type OperatorContext,
  type OperatorSessionRegistry,
  type PepperPort,
  StaffAuthError,
} from '../staff';
import { PAYMENT_TYPE } from './payment';
import type { TillContext } from './service';

/**
 * The wire's amount form: canonical base-10 øre text (`§7 R-3`). Re-exported so the route file never imports
 * `src/core` (the till-server scan pins that); a malformed amount is a 400 `BAD_REQUEST`.
 */
export function oreFromText(value: unknown, field: string): MinorUnits {
  try {
    return minorUnitsFromText(value, field);
  } catch {
    throw new CorrectionRefusal(400, 'BAD_REQUEST');
  }
}

/** A refusal the route maps to one status+body. `code` is stable; `extra` carries only non-sensitive fields. */
export class CorrectionRefusal extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 423 | 429,
    readonly code: string,
    readonly extra: Readonly<Record<string, unknown>> = {},
  ) {
    super(code);
    this.name = 'CorrectionRefusal';
  }
}

/** One row of `journal_transaction` as this service reads it. */
export interface RecordedTransaction {
  readonly id: string;
  readonly eventId: string;
  readonly nr: string;
  readonly transType: string;
  readonly currency: CurrencyCode;
  readonly trainingId: boolean;
  readonly voidTransaction: boolean;
  readonly cashRegisterId: string;
  readonly empId: string;
}

/**
 * Read-only lookup of a recorded transaction by its id (= the `eventId` dedup key) within one company.
 * The U-A4b replay path (D-509): called before any PIN check, so a retry of a recorded correction never asks
 * for a manager PIN again. Writes nothing.
 */
export async function findRecordedTransaction(db: Db, companyId: string, eventId: string): Promise<RecordedTransaction | undefined> {
  const rows = await db.query<{
    id: string; event_id: string; nr: string; trans_type: string; currency: string;
    training_id: boolean; void_transaction: boolean; cash_register_id: string; emp_id: string;
  }>(
    `SELECT id::text, event_id::text, nr, trans_type, currency, training_id, void_transaction, cash_register_id::text, emp_id
     FROM journal_transaction WHERE id::text = $1 AND company_id::text = $2`,
    [eventId.toLowerCase(), companyId.toLowerCase()],
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  return {
    id: row.id,
    eventId: row.event_id,
    nr: row.nr,
    transType: row.trans_type,
    currency: row.currency as CurrencyCode,
    trainingId: row.training_id,
    voidTransaction: row.void_transaction,
    cashRegisterId: row.cash_register_id,
    empId: row.emp_id,
  };
}

export type CorrectionKind = 'full_cancellation' | 'partial_refund';

export interface CorrectionLineRequest {
  readonly correctsLineId: string;
  readonly lineAmntInMinor: MinorUnits;
  readonly lineAmntExMinor: MinorUnits;
  readonly qnt: string | null;
}
export interface CorrectionPaymentRequest {
  /** Mapped through `PAYMENT_TYPE` — never a caller payment-type string (D-787). */
  readonly type: 'cash' | 'card-manual';
  readonly amountMinor: MinorUnits;
}
export interface CorrectionRequest {
  /** Client-minted UUID v7; THE dedup key. */
  readonly eventId: string;
  /** `journal_transaction.id` of the original sale. */
  readonly correctsTransactionId: string;
  readonly kind: CorrectionKind;
  /** Required for `partial_refund`, forbidden for `full_cancellation`. */
  readonly lines: readonly CorrectionLineRequest[];
  readonly payments: readonly CorrectionPaymentRequest[];
  /** The tapped manager tile + PIN, in the same request (AUTH-DESIGN §4.2 shape 1). */
  readonly approver: { readonly employeeId: string; readonly pin: string };
}

export type CorrectionOutcome = {
  readonly status: 'recorded' | 'replayed';
  readonly transactionId: string;
  readonly nr: string;
  readonly receiptText: string;
};

export interface CorrectionDeps {
  readonly db: DbDriver;             // root driver: recordCorrection owns its transaction (F-6)
  readonly finalise: FinaliseDeps;   // the same allocator/signerFor/now the checkout service uses
  readonly clock: () => Date;
  readonly sessions: OperatorSessionRegistry;
  readonly pepper: PepperPort;
  /** D-699: the same shared runner as checkout, so a correction cannot interleave a finalise. */
  readonly serial?: SerialRunner;
}

export interface CorrectionService {
  correct(req: CorrectionRequest, operator: OperatorContext): Promise<CorrectionOutcome>;
}

/** The stored receipt of a recorded transaction, at the renderer version it was issued with (as `storedReceipt`). */
async function storedReceiptText(db: Db, companyId: string, transactionId: string): Promise<string> {
  const owners = await db.query<{ company_id: string; receipt_renderer_version: string | null }>(
    'SELECT company_id::text, receipt_renderer_version FROM journal_transaction WHERE id::text = $1',
    [transactionId.toLowerCase()],
  );
  const owner = owners[0];
  if (owner === undefined || owner.company_id !== companyId.toLowerCase() || owner.receipt_renderer_version === null) return '';
  const stored = await readRenderedReceipt(db, transactionId, owner.receipt_renderer_version);
  return stored === undefined ? '' : receiptText(stored.bytes);
}

export function createCorrectionService(deps: CorrectionDeps, ctx: TillContext): CorrectionService {
  let chain: Promise<unknown> = Promise.resolve();
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const shared = deps.serial;
    const run = chain.then(shared === undefined ? fn : () => shared(fn));
    chain = run.catch(() => undefined);
    return run;
  }

  async function assertTenancy(): Promise<void> {
    const registers = await deps.db.query<{ company_id: string }>(
      'SELECT company_id::text FROM cash_register WHERE id::text = $1',
      [ctx.cashRegisterId],
    );
    const register = registers[0];
    if (register === undefined || register.company_id !== ctx.companyId) {
      throw new CorrectionRefusal(409, 'TENANT_MISMATCH');
    }
  }

  async function correct(req: CorrectionRequest, operator: OperatorContext): Promise<CorrectionOutcome> {
    await assertTenancy();
    let attribution: { readonly employeeId: string; readonly empId: string };
    try {
      attribution = attributionFrom(deps.sessions, operator, { companyId: ctx.companyId, cashRegisterId: ctx.cashRegisterId });
    } catch (e) {
      if (e instanceof OperatorSessionError) throw new CorrectionRefusal(401, 'NOT_SIGNED_IN');
      throw e;
    }
    const { employeeId, empId } = attribution;

    // 1. Replay first, before any PIN (D-509 / AUTH-DESIGN §4.3 S6): a recorded eventId needs no grant.
    const already = await findRecordedTransaction(deps.db, ctx.companyId, req.eventId);
    if (already !== undefined) {
      return {
        status: 'replayed',
        transactionId: already.id,
        nr: already.nr,
        receiptText: await storedReceiptText(deps.db, ctx.companyId, already.id),
      };
    }

    // 2. The target must be a recorded, correctable sale of THIS company.
    const original = await findRecordedTransaction(deps.db, ctx.companyId, req.correctsTransactionId);
    if (original === undefined) throw new CorrectionRefusal(404, 'NOT_FOUND');
    if (original.transType !== 'SALE' || original.voidTransaction) {
      throw new CorrectionRefusal(409, 'CORRECTION_REFUSED', { reason: 'not-a-sale' });
    }

    // 3. The manager's PIN, in this same call (shape 1). The grant lives only on the stack.
    let grant;
    try {
      grant = await authoriseAction(deps.db, { pepper: deps.pepper, sessions: deps.sessions }, {
        companyId: ctx.companyId,
        cashRegisterId: ctx.cashRegisterId,
        approverEmployeeId: req.approver.employeeId,
        pin: req.approver.pin,
        action: req.kind === 'full_cancellation' ? 'correction.full_cancellation' : 'correction.partial_refund',
        forEventId: req.eventId,
        requestedBy: operator,
        bind: { correctsTransactionId: req.correctsTransactionId },
      });
    } catch (e) {
      if (e instanceof StaffAuthError && e.code === 'invalid-input') throw new CorrectionRefusal(400, 'BAD_REQUEST');
      throw e;
    }
    if (!grant.ok) {
      if (grant.reason === 'rejected') throw new CorrectionRefusal(401, 'PIN_REJECTED');
      if (grant.reason === 'not-a-manager') throw new CorrectionRefusal(403, 'NOT_A_MANAGER');
      if (grant.reason === 'locked') throw new CorrectionRefusal(423, 'EMPLOYEE_LOCKED', { lockedUntil: grant.lockedUntil.toISOString() });
      throw new CorrectionRefusal(429, 'REGISTER_THROTTLED', { retryAfterMs: grant.retryAfterMs });
    }

    // 4. The correction input. The register and clock are the server's; the header of a partial refund is
    //    computed here as Σ of the requested lines — the request carries no header fields.
    const lines: readonly CorrectionLineInput[] | undefined = req.kind === 'partial_refund'
      ? req.lines.map((l, i) => ({
          nr: String(i + 1),
          correctsLineId: l.correctsLineId,
          lineAmntInMinor: l.lineAmntInMinor,
          lineAmntExMinor: l.lineAmntExMinor,
          qnt: l.qnt,
        }))
      : undefined;
    const transAmntInMinor = req.kind === 'partial_refund'
      ? req.lines.reduce((sum, l) => sum + l.lineAmntInMinor, 0n)
      : undefined;
    const transAmntExMinor = req.kind === 'partial_refund'
      ? req.lines.reduce((sum, l) => sum + l.lineAmntExMinor, 0n)
      : undefined;
    const payments = req.payments.map((p, i) => {
      const entry = p.type === 'cash' ? PAYMENT_TYPE.cash : PAYMENT_TYPE.cardManual;
      return {
        nr: String(i + 1),
        paymentType: asPaymentType(entry.paymentType),
        saftPredefinedBasicId: null,
        amountMinor: p.amountMinor,
        empId,
        curCode: null,
        exchRt: null,
        digitalPaymentRef: null,
        label: entry.label,
      };
    });
    const input: RecordCorrectionInput = {
      eventId: asEventId(req.eventId),
      transId: asTransId(req.eventId),   // the correction-fixture precedent: a canonical UUID is a valid transID
      companyId: ctx.companyId,
      cashRegisterId: ctx.cashRegisterId,
      employeeId,
      empId,
      occurredAt: deps.clock(),
      currency: original.currency,
      correctsTransactionId: req.correctsTransactionId,
      correctionKind: req.kind,
      trainingId: original.trainingId,   // must match the original's (core enforces)
      voidTransaction: false,
      startedAt: null,
      ...(lines !== undefined ? { lines } : {}),
      ...(transAmntInMinor !== undefined ? { transAmntInMinor } : {}),
      ...(transAmntExMinor !== undefined ? { transAmntExMinor } : {}),
      payments,
      authority: grant.grant,
    };

    // 5. Core: ingress + step A-1 spend the grant in the same transaction as the correction; a refused
    //    correction rolls the approval back with it (nothing is left behind).
    let result;
    try {
      result = await recordCorrection(deps.db, deps.finalise, input);
    } catch (e) {
      if (e instanceof CorrectionError || e instanceof FinaliseError || e instanceof MoneyError) {
        const reason = e instanceof MoneyError ? 'invalid-amount' : e.code;
        throw new CorrectionRefusal(409, 'CORRECTION_REFUSED', { reason });
      }
      throw e;
    }
    if (result.receipt === undefined) throw new CorrectionRefusal(409, 'RECEIPT_MISSING');
    return {
      status: result.replayed ? 'replayed' : 'recorded',
      transactionId: result.transactionId,
      nr: result.nr,
      receiptText: receiptText(result.receipt.bytes),
    };
  }

  return { correct: (req, operator) => serial(() => correct(req, operator)) };
}
