/**
 * `readSaftSnapshot` — PLAN §4.4, build unit U-2b.
 *
 * Reads the rows a SAF-T Cash Register file is built from, AS READ (`SaftSourceSnapshot`, frozen by
 * U-2a; population rule D-208). No gap is decided, no value minted, no code mapped and nothing
 * re-rendered here — every one of those is the assembler's (U-2c).
 *
 * Rules this file is held to:
 *   - SELECT-only, through `appendOnly(db)`; passes `lint:append-only`. Migration 0003's triggers
 *     refuse journal DML anyway; the guard makes a mistake here fail before it reaches them.
 *   - **Never SELECTs `employee.name`** (PII, `0001_event_core.sql:71`; D-196, D-201). Employees are
 *     `emp_id` only here. `tests/export/read.test.ts` asserts the key set and reads every statement.
 *     The names (`first_name`/`sur_name`) and entry instant are master data, read separately by
 *     `productionMasterData` through `./employees.ts` (S-U-5, PLAN §6.5 J-71, SA-3).
 *   - `trans_date` / `trans_time` are read as stored text (`::text`) — they are signed bytes and are
 *     never round-tripped through a JS `Date`.
 *   - Amounts stay `bigint` minor units.
 *   - Transactions come in CHAIN order per register, from `walkChain` — never sorted by time or nr.
 *
 * The window (`fromDate` … `toDate`, inclusive) is the Copenhagen calendar date: `trans_date` for a
 * transaction (it already IS the Copenhagen rendering), and `occurred_at` rendered in
 * Europe/Copenhagen for an event. The VAT first-use dates ignore the window (D-199): they are the
 * minimum over the company's whole history.
 */
import type { AmountType } from '../contract/types';
import { assertTaxRuleV1 } from '../core/tax';
import type { Db } from '../db/port';
import { appendOnly } from '../journal/append-only';
import { readTransactionLines, readTransactionPayments } from '../journal/repository';
import { walkChain, type ChainLink } from '../signing/chain';
import type {
  SaftExportRequest,
  SaftSourceCompany,
  SaftSourceEmployee,
  SaftSourceEvent,
  SaftSourceLine,
  SaftSourceLocation,
  SaftSourcePayment,
  SaftSourceRegister,
  SaftSourceSnapshot,
  SaftSourceTransaction,
  SaftSourceVatFirstUse,
} from './types';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Columns of `journal_transaction` (and its signing key) that `walkChain` does not carry. */
interface TransactionExtraRow {
  readonly id: string;
  readonly event_id: string;
  readonly saft_predefined_basic_id: string | null;
  readonly trans_date: string;
  readonly trans_time: string;
  readonly currency: string;
  readonly amnt_tp: AmountType;
  readonly void_transaction: boolean;
  readonly training_id: boolean;
  readonly key_version: string;
  readonly company_id: string;
  readonly key_company_id: string;
}

interface EventRow {
  readonly event_id: string;
  readonly event_type: string;
  readonly saft_event_type: string | null;
  readonly cash_register_id: string | null;
  readonly emp_id: string | null;
  readonly occurred_at: Date;
  readonly trans_id: string | null;
  readonly company_id: string;
  readonly emp_company_id: string | null;
  readonly trans_company_id: string | null;
}

interface VatFirstUseRow {
  readonly rate_basis_points: string | null;
  readonly vat_code: string | null;
  readonly first_use_date: string;
}

function assertWindow(req: SaftExportRequest): void {
  for (const field of ['fromDate', 'toDate'] as const) {
    const value = req[field];
    if (!ISO_DATE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
      throw new Error(`readSaftSnapshot: ${field} ${JSON.stringify(value)} is not a YYYY-MM-DD date`);
    }
  }
  if (req.fromDate > req.toDate) {
    throw new Error(`readSaftSnapshot: fromDate ${req.fromDate} is after toDate ${req.toDate}`);
  }
}

// src/export/read.ts — SELECT-only, via appendOnly(db); passes lint:append-only
export async function readSaftSnapshot(db: Db, req: SaftExportRequest): Promise<SaftSourceSnapshot> {
  assertWindow(req);
  const q = appendOnly(db);

  const company = await readCompany(q, req.companyId);

  const locations = (
    await q.query<{ id: string; name: string }>(
      `SELECT id, name FROM location WHERE company_id = $1 ORDER BY id`,
      [req.companyId],
    )
  ).map((row): SaftSourceLocation => ({ id: row.id, name: row.name }));

  const registerRows = await q.query<{ id: string; location_id: string; register_id: string }>(
    `SELECT id, location_id, register_id
       FROM cash_register
      WHERE company_id = $1
      ORDER BY register_id COLLATE "C"`,
    [req.companyId],
  );
  const registers: SaftSourceRegister[] = [];
  for (const row of registerRows) {
    registers.push({
      id: row.id,
      locationId: row.location_id,
      registerId: row.register_id,
      transactions: await readRegisterTransactions(q, req, row.id),
    });
  }

  // emp_id ONLY. Adding a column to this statement is a D-201 breach, not a refactor.
  const employees = (
    await q.query<{ emp_id: string }>(
      `SELECT emp_id FROM employee WHERE company_id = $1 ORDER BY emp_id COLLATE "C"`,
      [req.companyId],
    )
  ).map((row): SaftSourceEmployee => ({ empId: row.emp_id }));

  const events = await readEvents(q, req);
  const vatFirstUse = await readVatFirstUse(q, req.companyId);

  return { company, locations, registers, employees, events, vatFirstUse };
}

async function readCompany(q: Db, companyId: string): Promise<SaftSourceCompany> {
  const rows = await q.query<{ id: string; cvr: string; name: string }>(
    `SELECT id, cvr, name FROM company WHERE id = $1`,
    [companyId],
  );
  const row = rows[0];
  if (row === undefined) throw new Error(`readSaftSnapshot: no company ${companyId}`);
  return { id: row.id, cvr: row.cvr, name: row.name };
}

/**
 * One register's in-window transactions, in chain order.
 *
 * `walkChain` reads the register's whole history and orders it by following signatures; the window
 * is applied to that ordered list, never by re-sorting. A chain that does not walk intact has no
 * defined order (a fork or an orphan would silently drop a transaction from the file), so it is
 * refused rather than exported partially.
 */
async function readRegisterTransactions(
  q: Db,
  req: SaftExportRequest,
  cashRegisterId: string,
): Promise<SaftSourceTransaction[]> {
  const extras = await q.query<TransactionExtraRow>(
    `SELECT t.id,
            t.event_id,
            t.saft_predefined_basic_id,
            t.trans_date::text AS trans_date,
            t.trans_time::text AS trans_time,
            t.currency,
            t.amnt_tp,
            t.void_transaction,
            t.training_id,
            k.key_version,
            t.company_id,
            k.company_id AS key_company_id
       FROM journal_transaction t
       JOIN signing_key k ON k.id = t.signing_key_id
      WHERE t.company_id = $1
        AND t.cash_register_id = $2
        AND t.trans_date BETWEEN $3::date AND $4::date`,
    [req.companyId, cashRegisterId, req.fromDate, req.toDate],
  );
  if (extras.length === 0) return [];
  // `journal_transaction.signing_key_id` is a single-column FK: nothing in the schema stops it
  // naming another tenant's key. Refused by name rather than filtered out of the join.
  for (const row of extras) {
    if (row.key_company_id !== row.company_id) {
      throw new Error(
        `readSaftSnapshot: transaction ${row.id} of company ${row.company_id} is signed with a key ` +
          `of company ${row.key_company_id}`,
      );
    }
  }
  const extraById = new Map(extras.map((row) => [row.id, row]));

  const walk = await walkChain(q, req.companyId, cashRegisterId);
  if (!walk.intact) {
    const defects = walk.segments.flatMap((s) => s.defects.map((d) => d.kind));
    throw new Error(
      `readSaftSnapshot: the chain of cash_register ${cashRegisterId} does not walk intact ` +
        `(${defects.join(', ')}); refusing to export it in an undefined order`,
    );
  }

  const ordered: ChainLink[] = walk.segments
    .flatMap((s) => s.links)
    .filter((link) => extraById.has(link.transactionId));
  if (ordered.length !== extras.length) {
    throw new Error(
      `readSaftSnapshot: cash_register ${cashRegisterId} has ${extras.length} in-window transactions ` +
        `but the chain walk placed ${ordered.length}`,
    );
  }

  const out: SaftSourceTransaction[] = [];
  for (const link of ordered) {
    const extra = extraById.get(link.transactionId);
    if (extra === undefined) throw new Error(`readSaftSnapshot: lost transaction ${link.transactionId}`);
    // Two readings of the same stored bytes must agree; if they do not, one of them re-rendered.
    if (extra.trans_date !== link.transDate || extra.trans_time !== link.transTime) {
      throw new Error(
        `readSaftSnapshot: transaction ${link.transactionId} reads ${extra.trans_date} ${extra.trans_time} ` +
          `as text but ${link.transDate} ${link.transTime} through the chain walk`,
      );
    }
    out.push({
      id: link.transactionId,
      eventId: extra.event_id,
      nr: link.nr,
      transId: link.transId,
      transType: link.transType,
      saftPredefinedBasicId: extra.saft_predefined_basic_id,
      transDate: extra.trans_date,
      transTime: extra.trans_time,
      empId: link.empId,
      transAmntInMinor: BigInt(link.transAmntInMinor),
      transAmntExMinor: BigInt(link.transAmntExMinor),
      currency: extra.currency,
      amntTp: extra.amnt_tp,
      voidTransaction: extra.void_transaction,
      trainingId: extra.training_id,
      signature: link.signature,
      previousSignature: link.previousSignature,
      signedMessage: link.signedMessage,
      keyVersion: extra.key_version,
      certificatePem: link.certificatePem,
      lines: await readLines(q, link.transactionId),
      payments: await readPayments(q, link.transactionId),
    });
  }
  return out;
}

async function readLines(q: Db, transactionId: string): Promise<SaftSourceLine[]> {
  return (await readTransactionLines(q, transactionId)).map((row) => ({
    nr: row.nr,
    lineId: row.line_id,
    lineType: row.line_type,
    artId: row.art_id,
    qnt: row.qnt,
    lineAmntInMinor: BigInt(row.line_amnt_in_minor),
    lineAmntExMinor: BigInt(row.line_amnt_ex_minor),
    amntTp: row.amnt_tp,
    taxRule: assertTaxRuleV1(row.tax_rule, `transaction_line ${row.id}.tax_rule`),
    description: row.description,
    artGroupId: row.art_group_id,
    ppu: row.ppu,
  }));
}

async function readPayments(q: Db, transactionId: string): Promise<SaftSourcePayment[]> {
  return (await readTransactionPayments(q, transactionId)).map((row) => ({
    nr: row.nr,
    paymentType: row.payment_type,
    saftPredefinedBasicId: row.saft_predefined_basic_id,
    amountMinor: BigInt(row.amount_minor),
    empId: row.emp_id,
    curCode: row.cur_code,
    exchRt: row.exch_rt,
    digitalPaymentRef: row.digital_payment_ref,
  }));
}

/**
 * In-window events, each with its nullable register, its operator's `emp_id` and the `trans_id` of
 * the transaction it produced, if any. Ordered by `event_id` (a client-minted UUID v7) for a stable
 * result — never by `occurred_at` (the DST rule).
 */
async function readEvents(q: Db, req: SaftExportRequest): Promise<SaftSourceEvent[]> {
  const rows = await q.query<EventRow>(
    `SELECT e.event_id,
            e.event_type,
            e.saft_event_type,
            e.cash_register_id,
            emp.emp_id,
            e.occurred_at,
            t.trans_id,
            e.company_id,
            emp.company_id AS emp_company_id,
            t.company_id   AS trans_company_id
       FROM journal_event e
       LEFT JOIN employee emp          ON emp.id = e.employee_id
       LEFT JOIN journal_transaction t ON t.event_id = e.event_id
      WHERE e.company_id = $1
        AND (e.occurred_at AT TIME ZONE 'Europe/Copenhagen')::date BETWEEN $2::date AND $3::date
      ORDER BY e.event_id`,
    [req.companyId, req.fromDate, req.toDate],
  );
  // `journal_event.employee_id` is a single-column FK (0001:145), so an event can name another
  // tenant's employee. Filtering that in the join would turn the foreign employee into a NULL,
  // which the assembler reads as gap F-7 (no operator) — a silent misreport. Refused instead.
  for (const row of rows) {
    if (row.emp_company_id !== null && row.emp_company_id !== row.company_id) {
      throw new Error(
        `readSaftSnapshot: event ${row.event_id} of company ${row.company_id} names an employee ` +
          `of company ${row.emp_company_id}`,
      );
    }
    if (row.trans_company_id !== null && row.trans_company_id !== row.company_id) {
      throw new Error(
        `readSaftSnapshot: event ${row.event_id} of company ${row.company_id} joins a transaction ` +
          `of company ${row.trans_company_id}`,
      );
    }
  }
  return rows.map((row) => ({
    eventId: row.event_id,
    eventType: row.event_type,
    saftEventType: row.saft_event_type,
    cashRegisterId: row.cash_register_id,
    empId: row.emp_id,
    occurredAt: row.occurred_at,
    transId: row.trans_id,
  }));
}

/** First use of each VAT key over the company's WHOLE history (D-199), the key as stored. */
async function readVatFirstUse(q: Db, companyId: string): Promise<SaftSourceVatFirstUse[]> {
  const rows = await q.query<VatFirstUseRow>(
    `SELECT u.rate_basis_points,
            u.vat_code,
            MIN(u.trans_date)::text AS first_use_date
       FROM (SELECT l.tax_rule->>'rateBasisPoints' AS rate_basis_points,
                    l.tax_rule->>'vatCode'         AS vat_code,
                    t.trans_date
               FROM transaction_line l
               JOIN journal_transaction t ON t.id = l.transaction_id
              WHERE t.company_id = $1) u
      GROUP BY u.rate_basis_points, u.vat_code
      ORDER BY u.rate_basis_points COLLATE "C", u.vat_code COLLATE "C"`,
    [companyId],
  );
  return rows.map((row) => {
    if (row.rate_basis_points === null) {
      throw new Error(`readSaftSnapshot: a transaction_line of company ${companyId} has no tax_rule.rateBasisPoints`);
    }
    return { rateBasisPoints: row.rate_basis_points, vatCode: row.vat_code, firstUseDate: row.first_use_date };
  });
}
