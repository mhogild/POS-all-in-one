/**
 * The counter-row `NumberAllocator` — PLAN.md P-D6, RESEARCH §2, `docs/CONTRACT.md` §7.6.
 * Build unit U-3. Discharges AC-5 · J-04 · X-02(a).
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS IS, AND THE THREE THINGS IT MAY NEVER BECOME
 * ---------------------------------------------------------------------------
 *
 * momsbekendtgørelsen § 64 nr. 2 litra b requires a consecutive number that is unique **per CVR**,
 * **gap-free**, and **spans registers**. The mechanism is a single counter row per company,
 * allocated with `SELECT … FOR UPDATE` / `UPDATE … RETURNING` **inside the caller's finalisation
 * transaction**.
 *
 *  1. *** NOT A `SEQUENCE` OR `IDENTITY`. *** Sequences are non-transactional by design: they roll
 *     FORWARD on rollback and leave a hole in the series. This is very likely the actual reason
 *     AC-5 says "without a global database sequence" (RESEARCH §2), and it is a correctness reason,
 *     not a stylistic one. A sequence would pass a happy-path test and fail an audit in year three.
 *
 *  2. *** NO ADVISORY LOCKS. *** P-D2 runs this same SQL on PGlite (local/test) and on real
 *     Postgres 17 (CI/production). Row-level locking behaves identically on both; advisory locks
 *     are precisely what breaks that portability, and `0001_event_core.sql` is written under the
 *     same rule.
 *
 *  3. *** NO TRANSACTION OF ITS OWN. *** `allocate` takes the caller's `tx`. Both drivers'
 *     `transaction()` JOIN an enclosing transaction rather than opening a second one
 *     (`src/db/pglite.ts`, `src/db/postgres.ts`), and that is what makes "a rolled-back
 *     finalisation consumes no number" true rather than aspirational.
 *
 * Plain, visible SQL in a narrow module (P-D9). No ORM, no query builder.
 *
 * ---------------------------------------------------------------------------
 * THE COST, STATED HONESTLY
 * ---------------------------------------------------------------------------
 *
 * Every finalisation under one CVR serialises on this one row — stricter than X-03's per-register
 * serialisation. Accepted at café volumes (a busy day is ~10³ transactions; RESEARCH §2). The port
 * is what lets Milestone 3 swap the strategy (U7 offline numbering, U19 open) without a migration.
 */
import type { Db, DbDriver } from '../db/port';
import type { NumberAllocator } from './port';
import { asConsecutiveNumber, type ConsecutiveNumber } from '../contract/types';

/**
 * Takes the row lock and reads the value that is about to be handed out.
 *
 * `FOR UPDATE` is the serialisation point. Under READ COMMITTED a second transaction reaching this
 * statement blocks here until the first commits or rolls back, and then re-reads the committed
 * value — which is why two concurrent finalisations cannot be handed the same number.
 */
const SELECT_FOR_UPDATE = `
  SELECT next_value
    FROM consecutive_number_counter
   WHERE company_id = $1
     FOR UPDATE`;

/**
 * Cold start: a company that has never finalised has no counter row yet. Nothing in the frozen
 * contract nominates an owner for that row (`0001_event_core.sql` gives it `DEFAULT 1` but inserts
 * nothing), so the allocator creates it lazily on first use.
 *
 * `ON CONFLICT DO NOTHING` rather than a bare INSERT: two first-ever finalisations for one company
 * can race here. The loser blocks on the winner's uncommitted tuple, then does nothing — and if the
 * winner rolls back instead, Postgres retries and the loser's own insert succeeds. Either way the
 * `SELECT … FOR UPDATE` that follows finds exactly one row.
 *
 * Creating it inside the caller's transaction is deliberate. If that transaction rolls back the row
 * vanishes with it, and the next finalisation recreates it at 1 — still no gap, still no number
 * consumed. `company_id` REFERENCES `company (id)`, so an unknown company is refused by the foreign
 * key rather than silently opening a series.
 */
const ENSURE_COUNTER_ROW = `
  INSERT INTO consecutive_number_counter (company_id, next_value)
       VALUES ($1, 1)
  ON CONFLICT (company_id) DO NOTHING`;

/**
 * Consumes the number. Runs while this transaction holds the row lock taken above, so
 * `next_value + 1` is computed from a value nobody else can be looking at.
 */
const BUMP_RETURNING = `
  UPDATE consecutive_number_counter
     SET next_value = next_value + 1
   WHERE company_id = $1
  RETURNING next_value`;

interface CounterRow {
  next_value: bigint;
}

/**
 * The concrete allocator. Identical to `NumberAllocator` except that it returns the BRANDED
 * `ConsecutiveNumber` rather than a bare `string`.
 *
 * This narrows the return type; it does not widen the frozen port. `src/numbering/port.ts` still
 * declares `Promise<string>` verbatim as PLAN.md §4.5 froze it, and this type is assignable to it.
 * The brand is here because RESEARCH §1 names collapsing `event_id` / `trans_id` / `nr` as the
 * single most likely coder error in the whole item, and U-4 is the unit that would make it.
 */
export interface CounterNumberAllocator extends NumberAllocator {
  allocate(tx: Db, companyId: string): Promise<ConsecutiveNumber>;
}

async function lockAndRead(tx: Db, companyId: string): Promise<bigint | undefined> {
  const rows = await tx.query<CounterRow>(SELECT_FOR_UPDATE, [companyId]);
  return rows[0]?.next_value;
}

/**
 * Build the counter-row allocator (P-D6).
 *
 * Stateless and holds no connection — the transaction arrives as an argument on every call, which
 * is the point of the port.
 */
export function createCounterAllocator(): CounterNumberAllocator {
  return {
    async allocate(tx: Db, companyId: string): Promise<ConsecutiveNumber> {
      let allocated = await lockAndRead(tx, companyId);

      if (allocated === undefined) {
        await tx.query(ENSURE_COUNTER_ROW, [companyId]);
        allocated = await lockAndRead(tx, companyId);
      }

      if (allocated === undefined) {
        // Unreachable: the insert above either created the row or found it, and the foreign key
        // would have refused an unknown company outright. Loud rather than silent, because the
        // silent alternative is a duplicated or skipped statutory number.
        throw new Error(`No consecutive_number_counter row for company ${companyId} after ensuring one`);
      }

      const bumped = await tx.query<CounterRow>(BUMP_RETURNING, [companyId]);
      const next = bumped[0]?.next_value;

      if (next !== allocated + 1n) {
        // We hold the row lock, so this cannot happen without someone having changed the SQL above
        // into something that is no longer an atomic increment of a locked row.
        throw new Error(
          `consecutive_number_counter for company ${companyId} moved from ${allocated} to ${String(next)}; ` +
            'expected exactly +1 under FOR UPDATE',
        );
      }

      // The one and only rendering to text (PLAN.md §4.1). Plain decimal: no padding, no separator,
      // no prefix — the signed string carries this verbatim, so anything decorative here would be
      // baked into every signature. A bigint is at most 19 digits, well inside
      // `IdentificationString36`.
      return asConsecutiveNumber(String(allocated));
    },
  };
}

/**
 * Thrown by `lockCompanyCounter` when it is handed a root driver instead of a transaction (D-757).
 * Outside a transaction `FOR UPDATE` is released the moment the statement ends, so the "lock" would
 * protect nothing and the caller would believe it did.
 */
export class LockOutsideTransactionError extends Error {
  constructor() {
    super(
      'lockCompanyCounter needs a transaction handle: a root DbDriver would release the row lock at once',
    );
    this.name = 'LockOutsideTransactionError';
  }
}

/**
 * Take the company's counter row `FOR UPDATE` in the caller's transaction and change nothing (D-650).
 *
 * Item 7's drawer open/close and X/Z take this before they read state, so no finalisation or
 * correction of the company can commit between the read and the append; they read `nr` AFTER the
 * lock, under READ COMMITTED, and see every committed sale. The SQL is `allocate`'s, minus the
 * increment: the same `SELECT … FOR UPDATE`, and the same lazy `INSERT … ON CONFLICT DO NOTHING`
 * for a company that has never finalised. No value is returned, `next_value` is untouched, no
 * transaction is opened (the lock lives and dies with the caller's), and no advisory lock is used.
 *
 * Refuses a root `DbDriver` (recognised by its `close`): see `LockOutsideTransactionError`.
 */
export async function lockCompanyCounter(tx: Db, companyId: string): Promise<void> {
  if (typeof (tx as Partial<DbDriver>).close === 'function') throw new LockOutsideTransactionError();
  let rows = await tx.query<CounterRow>(SELECT_FOR_UPDATE, [companyId]);
  if (rows.length === 0) {
    await tx.query(ENSURE_COUNTER_ROW, [companyId]);
    rows = await tx.query<CounterRow>(SELECT_FOR_UPDATE, [companyId]);
  }
  if (rows.length === 0) {
    throw new Error(`No consecutive_number_counter row for company ${companyId} after ensuring one`);
  }
}
