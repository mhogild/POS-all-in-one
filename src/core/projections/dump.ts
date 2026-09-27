/**
 * The canonical projection dump — item 2b, sub-unit **U-4c**. `U4-BRIEF.md` §4 **AC-2**.
 *
 * ===========================================================================
 *  WHAT "BYTE-IDENTICAL" IS MEASURED ON
 * ===========================================================================
 *
 * AC-2 says replay into an empty store gives projections **byte-identical** to the incremental ones.
 * A comparison needs something to compare, and comparing two arrays of driver row objects is not it:
 * a `bigint` and its `string` spelling, a `Date` and a `YYYY-MM-DD`, and two different key orders all
 * compare "equal enough" in a loose matcher and none of them is byte equality.
 *
 * So this function renders the three projection tables to **one deterministic string** and AC-2
 * compares the strings. §4 fixes the rules and this is them:
 *
 *  * each `proj_*` table, **`ORDER BY` its primary key**, one JSON object per line;
 *  * every `bigint` rendered as base-10 **text** (`JSON.stringify` throws on a `bigint`, and a JSON
 *    number is an IEEE-754 double — §3.2 / C7 forbid one at every layer);
 *  * every key emitted in a **fixed order**, written out per table rather than taken from the
 *    driver's row object, whose key order is a driver detail.
 *
 * ⚠️ **`ORDER BY … COLLATE "C"` on every TEXT key.** The text keys are `payment_type`, `emp_id` and
 * `currency`, and a database's default collation decides how those sort. Two stores on the same leg
 * would agree, so an AC-2 comparison would pass either way — but the dump is also the value a
 * verifier reads and a future unit will diff across legs, and a value whose order depends on the
 * server's `lc_collate` is not canonical. Byte order, on both drivers, the same rule
 * `src/journal/repository.ts` uses for `nr`.
 *
 * `cash_register_id` and `business_date` carry **no** `COLLATE`, and not as an oversight: `uuid` and
 * `date` have no collation, and asking for one is an error rather than a no-op — *"collations are not
 * supported by type uuid"*, measured on PGlite the first time this ran. Both types already order
 * identically on every server, so there is nothing to pin.
 *
 * ---------------------------------------------------------------------------
 *  THIS IS NOT THE ASSERTION, IT IS THE SERIALISER
 * ---------------------------------------------------------------------------
 *
 * Three tests in this run compared a value to its own producer (D-97 M9, D-100 M27, D-101). A shared
 * serialiser is **not** that mistake — the two sides of AC-2's comparison are two different
 * databases, and one function rendering both is exactly what makes the comparison meaningful. But it
 * would BECOME that mistake if the dump were the only assertion: a serialiser that returned `''`
 * for every store would make AC-2 pass. So `tests/acceptance/replay.test.ts` also asserts the
 * incremental dump against totals **computed by hand in the test**, and asserts the dump is
 * non-empty, before it compares the two sides.
 */
import type { Db } from '../../db/port';

/** A projection row as it lands in the dump: a table name and its fields, in a fixed order. */
export interface ProjectionDumpRow {
  readonly table: string;
  readonly fields: Readonly<Record<string, string>>;
}

interface RegisterDayRow {
  readonly cash_register_id: string;
  readonly business_date: string;
  readonly currency: string;
  readonly total_in_minor: bigint;
  readonly total_ex_minor: bigint;
  readonly transaction_count: bigint;
}

interface SellerRow extends RegisterDayRow {
  readonly emp_id: string;
}

interface TenderRow {
  readonly cash_register_id: string;
  readonly business_date: string;
  readonly payment_type: string;
  readonly currency: string;
  readonly total_minor: bigint;
  readonly payment_count: bigint;
}

/**
 * A `bigint` as base-10 text.
 *
 * `src/db/port.ts` forces OID 20 to `bigint` on BOTH drivers, so these columns arrive as `bigint`
 * whichever leg is running — that override is the reason this function can be this short, and the
 * reason a `number` never appears in a money path. A negative total is legitimate: `D` subtracts
 * (§7 R-7), so a day of nothing but refunds nets below zero.
 */
function text(value: bigint): string {
  return String(value);
}

/**
 * Every projection row for one company, as one canonical string.
 *
 * Scoped by `company_id` because a multi-store product's stores share a database (C-02) and AC-2's
 * claim is per company: the CVR is the unit the consecutive series and the projections both live in.
 * `company_id` is therefore not part of the emitted fields — it is the same value on every line.
 */
export async function projectionDumpRows(
  db: Db,
  companyId: string,
): Promise<readonly ProjectionDumpRow[]> {
  const out: ProjectionDumpRow[] = [];

  const registerDay = await db.query<RegisterDayRow>(
    `SELECT cash_register_id, business_date, currency,
            total_in_minor, total_ex_minor, transaction_count
       FROM proj_register_day_totals
      WHERE company_id = $1
      ORDER BY cash_register_id ASC, business_date ASC, currency COLLATE "C" ASC`,
    [companyId],
  );
  for (const row of registerDay) {
    out.push({
      table: 'proj_register_day_totals',
      fields: {
        cashRegisterId: row.cash_register_id,
        businessDate: row.business_date,
        currency: row.currency,
        totalInMinor: text(row.total_in_minor),
        totalExMinor: text(row.total_ex_minor),
        transactionCount: text(row.transaction_count),
      },
    });
  }

  const seller = await db.query<SellerRow>(
    `SELECT cash_register_id, business_date, emp_id, currency,
            total_in_minor, total_ex_minor, transaction_count
       FROM proj_seller_totals
      WHERE company_id = $1
      ORDER BY cash_register_id ASC, business_date ASC,
               emp_id COLLATE "C" ASC, currency COLLATE "C" ASC`,
    [companyId],
  );
  for (const row of seller) {
    out.push({
      table: 'proj_seller_totals',
      fields: {
        cashRegisterId: row.cash_register_id,
        businessDate: row.business_date,
        empId: row.emp_id,
        currency: row.currency,
        totalInMinor: text(row.total_in_minor),
        totalExMinor: text(row.total_ex_minor),
        transactionCount: text(row.transaction_count),
      },
    });
  }

  const tender = await db.query<TenderRow>(
    `SELECT cash_register_id, business_date, payment_type, currency,
            total_minor, payment_count
       FROM proj_tender_totals
      WHERE company_id = $1
      ORDER BY cash_register_id ASC, business_date ASC,
               payment_type COLLATE "C" ASC, currency COLLATE "C" ASC`,
    [companyId],
  );
  for (const row of tender) {
    out.push({
      table: 'proj_tender_totals',
      fields: {
        cashRegisterId: row.cash_register_id,
        businessDate: row.business_date,
        paymentType: row.payment_type,
        currency: row.currency,
        totalMinor: text(row.total_minor),
        paymentCount: text(row.payment_count),
      },
    });
  }

  return out;
}

/**
 * The same rows as one newline-terminated string — the value AC-2 compares.
 *
 * One line per row, `<table>\t<json>`, so a failing diff names the table and the key that moved
 * instead of printing two 4 kB blobs. The trailing newline makes an empty dump `''` and a one-row
 * dump unambiguously one line.
 */
export async function projectionDump(db: Db, companyId: string): Promise<string> {
  const rows = await projectionDumpRows(db, companyId);
  return rows.map((row) => `${row.table}\t${JSON.stringify(row.fields)}\n`).join('');
}
