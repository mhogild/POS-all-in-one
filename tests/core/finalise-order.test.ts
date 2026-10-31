/**
 * U-4b — the finalisation ORDER, and what it is never allowed to issue.
 *
 * Obligations proved here: **O-4** (allocate exactly once per finalisation) · **O-8** (the order is
 * fixed; the journal row carries the digest and the renderer version; no `UPDATE` is issued) ·
 * **O-14** (no raw journal insert in `src/core`, and the append-only lint is clean over it) ·
 * **O-23**'s first half (the isolation level is never set).
 *
 * ⚠️ `canonicalMessage` and `render` leave no SQL behind, so they are observed by wrapping the two
 * modules rather than by inferring their position from the statements around them. Every other step
 * is recorded from the statement that actually crossed the driver.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

const spy = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock('../../src/format/canonical', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/format/canonical')>();
  return {
    ...actual,
    canonicalMessage: (fields: Parameters<typeof actual.canonicalMessage>[0]) => {
      spy.calls.push('canonicalMessage');
      return actual.canonicalMessage(fields);
    },
  };
});

vi.mock('../../src/receipt/render', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/receipt/render')>();
  return {
    ...actual,
    render: (input: Parameters<typeof actual.render>[0]) => {
      spy.calls.push('render');
      return actual.render(input);
    },
  };
});

const { finaliseSale } = await import('../../src/core/finalise');
const { findJournalMutations } = await import('../../src/journal/append-only');
const { readTransactionByEventId } = await import('../../src/journal/repository');
const { RENDERER_VERSION } = await import('../../src/receipt/render');
const fixture = await import('./finalise-fixture');
const { aSale, closeAll, deps, eventId, ID, LEG, migratedDb, signerFor } = fixture;
const { saleVoidGrant } = await import('./correction-fixture');

type Db = import('../../src/db/port').Db;

afterAll(closeAll);

// ---------------------------------------------------------------------------
// The recorder
// ---------------------------------------------------------------------------

interface Statement {
  readonly sql: string;
  readonly step: string;
}

/** One SQL statement → the step of §2.1 that issued it. `other` is a statement nothing expects. */
function classify(sql: string): string {
  const text = sql.replace(/\s+/g, ' ').trim();
  if (/^SELECT .* FROM journal_transaction WHERE event_id/i.test(text)) return 'idempotency-precheck';
  if (/^SELECT .* FROM cash_register r/i.test(text)) return 'resolve-context';
  // S-U2 (AC-11): the attribution read, folded into I-5. A READ only — no write moved.
  if (/^SELECT emp_id, deactivated_at FROM employee WHERE id = \$1 AND company_id = \$2$/i.test(text)) {
    return 'resolve-employee';
  }
  if (/^SELECT .* FROM chain_segment WHERE company_id/i.test(text)) return 'resolve-segment';
  if (/^SELECT next_value FROM consecutive_number_counter/i.test(text)) return 'allocate-lock';
  if (/^INSERT INTO consecutive_number_counter/i.test(text)) return 'allocate-ensure-row';
  if (/^UPDATE consecutive_number_counter/i.test(text)) return 'allocate-bump';
  if (/^SELECT t.signature, t.previous_signature FROM journal_transaction/i.test(text)) return 'chain-tip';
  if (/^SELECT seed_signature FROM chain_segment/i.test(text)) return 'chain-tip-seed';
  if (/FROM signing_key/i.test(text)) return 'signing-key-read';
  if (/^INSERT INTO chain_segment/i.test(text)) return 'open-first-segment';
  // U-A4a step A-1 (a void or a correction only): the approver re-read under the transaction.
  if (/^SELECT role, deactivated_at FROM employee WHERE id = \$1 AND company_id = \$2 FOR SHARE/i.test(text)) return 'A-1(approver)';
  if (/^INSERT INTO journal_event/i.test(text)) return 'append(event)';
  if (/^INSERT INTO journal_transaction/i.test(text)) return 'appendTransaction';
  if (/^INSERT INTO transaction_line/i.test(text)) return 'appendTransactionLine';
  if (/^INSERT INTO transaction_payment/i.test(text)) return 'appendTransactionPayment';
  if (/^INSERT INTO rendered_receipt/i.test(text)) return 'appendRenderedReceipt';
  // Step 7, landed by U-4c. Three statements, one per projection table, all recomputed from the
  // journal rows — which is why they can only run after the appends above.
  if (/^INSERT INTO proj_register_day_totals/i.test(text)) return 'project(register-day)';
  if (/^INSERT INTO proj_seller_totals/i.test(text)) return 'project(seller)';
  if (/^INSERT INTO proj_tender_totals/i.test(text)) return 'project(tender)';
  return `other: ${text.slice(0, 60)}`;
}

function recordingDb(db: Db, onStatement: (statement: Statement) => void): Db {
  return {
    query: async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
      onStatement({ sql, step: classify(sql) });
      return db.query<T>(sql, params);
    },
    transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> =>
      db.transaction<T>((tx) => fn(recordingDb(tx, onStatement))),
  };
}

/** Wraps `deps` so the three injected calls appear in the same log as the SQL. */
function recordingDeps(log: string[], overrides: Partial<import('../../src/core/finalise').FinaliseDeps> = {}) {
  const base = deps(overrides);
  return {
    ...base,
    allocator: {
      allocate: async (tx: Db, companyId: string) => {
        log.push('allocate');
        return base.allocator.allocate(tx, companyId);
      },
    },
    signerFor: (tx: Db) => {
      const signer = base.signerFor(tx);
      return {
        resolve: async (companyId: string, registerId: string) => {
          log.push('resolve');
          return signer.resolve(companyId, registerId);
        },
        sign: async (companyId: string, registerId: string, message: string) => {
          log.push('sign');
          return signer.sign(companyId, registerId, message);
        },
        currentKeyId: async (companyId: string, registerId: string) => {
          log.push('currentKeyId');
          return signer.currentKeyId(companyId, registerId);
        },
        byId: async (signingKeyId: string) => {
          log.push('byId');
          return signer.byId(signingKeyId);
        },
      };
    },
  };
}

/** The steps §3 O-8 names, in the order it names them. Everything else is noise for that assertion. */
const HEADLINE = new Set([
  'allocate',
  'A-1(approver)',
  'canonicalMessage',
  'currentKeyId',
  'sign',
  'render',
  'append(event)',
  'appendTransaction',
  'appendTransactionLine',
  'appendTransactionPayment',
  'appendRenderedReceipt',
  // Step 7 (U-4c). All three are in the headline set: the order test's job is to prove the WHOLE
  // frozen order, and "project" is now a real step rather than a documented absence.
  'project(register-day)',
  'project(seller)',
  'project(tender)',
]);

describe(`U-4b · the frozen order (${LEG})`, () => {
  it('finalise-order-is-fixed', async () => {
    spy.calls.length = 0;
    const db = await migratedDb();

    // ONE timeline, not two lists stitched together afterwards: the SQL recorder, the module
    // wrappers and the injected deps all push into `spy.calls`, in the order they actually ran.
    const timed = recordingDb(db, (statement) => spy.calls.push(statement.step));

    await finaliseSale(timed, recordingDeps(spy.calls), aSale());

    expect(spy.calls.filter((call) => HEADLINE.has(call))).toEqual([
      'allocate',
      'canonicalMessage',
      'currentKeyId',
      'sign',
      'render',
      'append(event)',
      'appendTransaction',
      'appendTransactionLine',
      'appendTransactionPayment',
      'appendRenderedReceipt',
      'project(register-day)',
      'project(seller)',
      'project(tender)',
    ]);

    // ⚠️ **Step 7 landed with U-4c, and this assertion was inverted with it** (D-98 (10) asked for
    // exactly that: the seam in `src/core/finalise.ts` and this test move together). It used to read
    // `expect(spy.calls).not.toContain('project')` because `src/core/projections/*.ts` did not
    // exist. It does now, so the claim is the positive one — and it is stated over POSITION, not
    // presence: a projection that ran before the appends would recompute from rows that are not
    // there yet and write a total missing this very sale, silently and permanently.
    expect(spy.calls).toContain('project(register-day)');

    // The two orderings the brief is most emphatic about, asserted directly so a future edit that
    // kept the list green by renaming a step could not also move these:
    //   * the digest exists before the row that carries it (D-14)
    //   * the event exists before the transaction that references it (foreign key)
    //   * `rendered_receipt` comes after the transaction (foreign key, §7.4)
    const at = (call: string): number => spy.calls.indexOf(call);
    expect(at('render')).toBeLessThan(at('appendTransaction'));
    expect(at('sign')).toBeLessThan(at('render'));
    expect(at('append(event)')).toBeLessThan(at('appendTransaction'));
    expect(at('appendTransaction')).toBeLessThan(at('appendRenderedReceipt'));
    // Step 7 is LAST, and after every append it recomputes from (§7 R-7).
    expect(at('appendRenderedReceipt')).toBeLessThan(at('project(register-day)'));
    expect(at('appendTransactionLine')).toBeLessThan(at('project(register-day)'));
    expect(at('appendTransactionPayment')).toBeLessThan(at('project(tender)'));
    // The idempotency pre-check runs BEFORE any number is drawn (O-27).
    expect(at('idempotency-precheck')).toBeLessThan(at('allocate'));
    // S-U2 (AC-11, CONTRACT §7.4): the employee read is part of I-5 — after I-4, after the register
    // context, and before `allocate` takes the counter lock, so a refusal burns no number. Checked
    // with `>= 0` first: a `-1` would pass every `<` below while asserting nothing.
    expect(at('resolve-employee')).toBeGreaterThanOrEqual(0);
    expect(spy.calls.filter((call) => call === 'resolve-employee')).toHaveLength(1);
    expect(at('idempotency-precheck')).toBeLessThan(at('resolve-employee'));
    expect(at('resolve-context')).toBeLessThan(at('resolve-employee'));
    expect(at('resolve-employee')).toBeLessThan(at('allocate-lock'));
    expect(at('resolve-employee')).toBeLessThan(at('allocate'));
    // A register's FIRST segment reads no tip at all — `CHAIN_HEAD_SEED` is the predecessor by
    // definition (O-1) — so the placement of `chainTipSignature` is asserted in its own test below,
    // on the SECOND sale, where it actually runs.
    expect(spy.calls).not.toContain('chain-tip');
  });

  it('a-void-sale-spends-its-grant-at-A-1-after-allocate-and-before-format', async () => {
    // U-A4a: the ONE new step. A plain sale (above) issues no A-1 statement at all; a void runs it after
    // `allocate` and before `canonicalMessage`, and its approval event is the first append.
    spy.calls.length = 0;
    const db = await migratedDb();
    const input = aSale({ eventId: eventId('f1'), voidTransaction: true });
    const authority = await saleVoidGrant(db, input);
    spy.calls.length = 0;
    const timed = recordingDb(db, (statement) => spy.calls.push(statement.step));
    await finaliseSale(timed, recordingDeps(spy.calls), { ...input, authority });
    expect(spy.calls.filter((call) => HEADLINE.has(call)).slice(0, 7)).toEqual([
      'allocate',
      'A-1(approver)',
      'append(event)', // A-1's approval, event_id = grantId
      'canonicalMessage',
      'currentKeyId',
      'sign',
      'render',
    ]);
    expect(spy.calls.filter((call) => call === 'append(event)')).toHaveLength(2);
    expect(spy.calls.filter((call) => call.startsWith('other'))).toEqual([]);
  });

  it('reads-the-chain-tip-after-the-counter-lock-not-before', async () => {
    // The first of the two placements this unit decided inside the frozen order (see the module
    // head of `src/core/finalise.ts`). `allocate` is what takes `SELECT … FOR UPDATE` on the
    // per-CVR counter row, and under READ COMMITTED that lock is the only thing serialising two
    // concurrent finalisations. A tip read BEFORE it lets two finalisations on one register observe
    // the same predecessor — a failed sale at the till, caught by
    // `UNIQUE (chain_segment_id, previous_signature)` rather than by design.
    const db = await migratedDb();
    await finaliseSale(db, deps(), aSale({ eventId: eventId('a1') }));

    spy.calls.length = 0;
    const timed = recordingDb(db, (statement) => spy.calls.push(statement.step));
    await finaliseSale(timed, recordingDeps(spy.calls), aSale({ eventId: eventId('a2') }));

    const at = (call: string): number => spy.calls.indexOf(call);
    expect(at('chain-tip')).toBeGreaterThan(-1);
    expect(at('allocate-lock')).toBeGreaterThan(-1);
    expect(at('allocate-lock')).toBeLessThan(at('chain-tip'));
    expect(at('allocate-bump')).toBeLessThan(at('chain-tip'));
    // …and still before the formatter, which is what needs the predecessor.
    expect(at('chain-tip')).toBeLessThan(at('canonicalMessage'));
  });

  it('no-update-statement-issued-during-finalisation', async () => {
    // O-8. Checked with U-1's OWN scanner rather than a regex written here, so the two cannot
    // disagree about what "a mutating statement against a journal table" means.
    const sql: Statement[] = [];
    const db = await migratedDb();
    await finaliseSale(recordingDb(db, (statement) => sql.push(statement)), deps(), aSale());
    expect(sql.length).toBeGreaterThan(8);

    for (const statement of sql) {
      expect(findJournalMutations(statement.sql), statement.step).toEqual([]);
    }

    // And no statement mutates anything at all except the counter row, which §7.6 REQUIRES be
    // mutated (`UPDATE … RETURNING` under `FOR UPDATE`) and §7.5 explicitly leaves mutable.
    const mutating = sql.filter((statement) => /^\s*(UPDATE|DELETE|TRUNCATE|DROP|ALTER)\b/i.test(statement.sql));
    expect(mutating.map((statement) => statement.step)).toEqual(['allocate-bump']);

    // No statement is one this test does not recognise: an unclassified statement would mean a step
    // appeared that nothing above is asserting about.
    expect(sql.filter((statement) => statement.step.startsWith('other:'))).toEqual([]);
  });

  it('the-one-raw-insert-in-src-core-carries-ON-CONFLICT-and-is-checked', async () => {
    // *** REVIEW FINDING 6. *** `chain_segment` is master data, not a protected journal table, so
    // the repository does not own it and this is the single raw INSERT in `src/core`. It had
    // neither an `ON CONFLICT` clause nor an `inserted` check, and was safe only because `allocate`
    // has already taken the per-CVR counter lock — a guarantee held somewhere else, by a line that
    // exists for a different reason, and one that goes away if the numbering strategy is ever
    // swapped behind its port (U7, Milestone 3).
    const sql: Statement[] = [];
    const db = await migratedDb();
    await finaliseSale(recordingDb(db, (statement) => sql.push(statement)), deps(), aSale());

    const insert = sql.filter((statement) => statement.step === 'open-first-segment');
    expect(insert).toHaveLength(1);
    expect(insert[0]!.sql).toMatch(/ON CONFLICT \(id\) DO NOTHING/);
    // `RETURNING id` is what makes the result observable at all — without it `DO NOTHING` is
    // indistinguishable from a successful insert.
    expect(insert[0]!.sql).toMatch(/RETURNING id/);
  });

  it('a-chain-segment-insert-that-does-nothing-aborts-the-finalisation', async () => {
    // The `inserted: false` branch, forced deterministically: the INSERT is answered EMPTY, which is
    // exactly what `ON CONFLICT DO NOTHING` returns when the row was already there. Without the
    // check the finalisation would carry on and write a `journal_transaction` whose
    // `chain_segment_id` points at a segment this transaction believes it created.
    const db = await migratedDb();
    const swallowSegment = (inner: Db): Db => ({
      query: async <T>(sqlText: string, params?: unknown[]): Promise<T[]> => {
        if (/^\s*INSERT INTO chain_segment/i.test(sqlText)) {
          await inner.query(sqlText, params);
          return [] as T[];
        }
        return inner.query<T>(sqlText, params);
      },
      transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> =>
        inner.transaction<T>((tx) => fn(swallowSegment(tx))),
    });

    await expect(finaliseSale(swallowSegment(db), deps(), aSale())).rejects.toThrow(
      /duplicate-append.*chain_segment|chain_segment.*already holds/s,
    );
    const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction');
    expect(Number(rows[0]?.n)).toBe(0);
  });

  it('finalise-does-not-set-isolation-level', async () => {
    // O-23, D-19. READ COMMITTED is a real REQUIREMENT of the allocator, not a default it tolerates:
    // under REPEATABLE READ the contended `SELECT … FOR UPDATE` raises a serialization failure and
    // `allocate` has no retry. Finalisation inherits the server's setting and never overrides it.
    const sql: Statement[] = [];
    const db = await migratedDb();
    await finaliseSale(recordingDb(db, (statement) => sql.push(statement)), deps(), aSale());

    for (const statement of sql) {
      expect(statement.sql, statement.step).not.toMatch(/\bSET\s+(TRANSACTION|SESSION|LOCAL)\b/i);
      expect(statement.sql, statement.step).not.toMatch(/\bISOLATION\s+LEVEL\b/i);
    }
  });

  it('journal-row-carries-digest-and-renderer-version-from-the-same-render', async () => {
    // O-8's second named test, stated over IDENTITY rather than over presence: the digest on the row
    // is the digest of the bytes in `rendered_receipt`, at the version the row names.
    const db = await migratedDb();
    const result = await finaliseSale(db, deps(), aSale());
    const row = await readTransactionByEventId(db, result.eventId);
    const stored = await db.query<{ bytes: Uint8Array; renderer_version: string }>(
      'SELECT bytes, renderer_version FROM rendered_receipt WHERE transaction_id = $1',
      [result.transactionId],
    );
    const { receiptDigest } = await import('../../src/receipt/render');

    expect(row?.receipt_renderer_version).toBe(RENDERER_VERSION);
    expect(stored[0]?.renderer_version).toBe(RENDERER_VERSION);
    expect(receiptDigest(Uint8Array.from(stored[0]!.bytes))).toBe(row?.receipt_digest);
  });
});

// ---------------------------------------------------------------------------
// O-4 — allocate EXACTLY ONCE
// ---------------------------------------------------------------------------

describe(`U-4b · allocation (${LEG})`, () => {
  it('allocates-exactly-once-per-finalisation', async () => {
    // O-4, U-3 review finding E. Nothing catches a double allocation: the counter cannot tell a
    // number that was consumed and used from one that was consumed and dropped, it does not roll
    // back because the transaction commits, and it is invisible until an audit counts the series.
    const db = await migratedDb();

    const counting = (): { calls: number; d: import('../../src/core/finalise').FinaliseDeps } => {
      const base = deps();
      const state = { calls: 0 };
      return {
        get calls() {
          return state.calls;
        },
        d: {
          ...base,
          allocator: {
            allocate: async (tx: Db, companyId: string) => {
              state.calls += 1;
              return base.allocator.allocate(tx, companyId);
            },
          },
        },
      };
    };

    const counterNow = async (): Promise<bigint | undefined> =>
      (
        await db.query<{ next_value: bigint }>(
          'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
          [ID.company],
        )
      )[0]?.next_value;

    // 1. Success: exactly one call.
    const ok = counting();
    await finaliseSale(db, ok.d, aSale({ eventId: eventId('a1') }));
    expect(ok.calls).toBe(1);
    const afterSuccess = await counterNow();
    expect(afterSuccess).toBe(2n);

    // 2. SIGN throws: one call, and the counter is unchanged by the rollback.
    const signFails = counting();
    await expect(
      finaliseSale(
        db,
        {
          ...signFails.d,
          signerFor: (tx: Db) => {
            const signer = signerFor()(tx);
            return {
              resolve: signer.resolve.bind(signer),
              currentKeyId: signer.currentKeyId.bind(signer),
              byId: signer.byId.bind(signer),
              sign: async () => {
                throw new Error('the signing service is down');
              },
            };
          },
        },
        aSale({ eventId: eventId('a2') }),
      ),
    ).rejects.toThrow(/signing service is down/);
    expect(signFails.calls).toBe(1);
    expect(await counterNow()).toBe(afterSuccess);

    // 3. RENDER throws (U+200B in a description): one call, counter unchanged.
    const renderFails = counting();
    const base = aSale();
    await expect(
      finaliseSale(
        db,
        renderFails.d,
        aSale({
          eventId: eventId('a3'),
          lines: [{ ...base.lines[0]!, description: 'Kaffe​' }],
        }),
      ),
    ).rejects.toThrow(/may not appear on a receipt/);
    expect(renderFails.calls).toBe(1);
    expect(await counterNow()).toBe(afterSuccess);

    // 4. APPEND throws: one call, counter unchanged.
    const appendFails = counting();
    const breakOnEvent = (inner: Db): Db => ({
      query: async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
        if (/^INSERT INTO journal_event/i.test(sql.trim())) {
          throw new Error('the disk is full');
        }
        return inner.query<T>(sql, params);
      },
      transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> =>
        inner.transaction<T>((tx) => fn(breakOnEvent(tx))),
    });
    await expect(
      finaliseSale(breakOnEvent(db), appendFails.d, aSale({ eventId: eventId('a4') })),
    ).rejects.toThrow(/disk is full/);
    expect(appendFails.calls).toBe(1);
    expect(await counterNow()).toBe(afterSuccess);

    // And the series is still gap-free: the next real sale gets 2, not 5.
    const next = await finaliseSale(db, deps(), aSale({ eventId: eventId('a5') }));
    expect(next.nr).toBe('2');
  });
});

// ---------------------------------------------------------------------------
// O-14 — the source scan
// ---------------------------------------------------------------------------

describe('U-4b · no raw journal write in src/core (O-14)', () => {
  const CORE = resolve(import.meta.dirname, '../../src/core');

  async function coreSources(): Promise<Array<{ path: string; source: string }>> {
    const out: Array<{ path: string; source: string }> = [];
    const walk = async (directory: string): Promise<void> => {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await walk(path);
        else if (entry.name.endsWith('.ts')) out.push({ path, source: await readFile(path, 'utf8') });
      }
    };
    await walk(CORE);
    return out;
  }

  it('src-core-contains-no-raw-journal-insert', async () => {
    // Every journal write goes through `src/journal/repository.ts` / `src/receipt/store.ts` (P-D9,
    // D-20), which is what carries the `ON CONFLICT … DO NOTHING` that AC-2 needs on EVERY append.
    // A raw INSERT here would be a write with no conflict clause, and a second replay would abort
    // the whole transaction rather than quietly no-opping.
    const files = await coreSources();
    expect(files.length).toBeGreaterThan(3);

    for (const file of files) {
      // Comments are stripped first: this file's own prose names the tables, and a lint that turns
      // red for an honest comment is a lint that gets deleted by the first person it annoys.
      const code = file.source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(code, file.path).not.toMatch(
        /INSERT\s+INTO\s+(journal_event|journal_transaction|transaction_line|transaction_payment|rendered_receipt)\b/i,
      );
    }
  });

  it('src-core-issues-no-mutating-statement-against-a-journal-table', async () => {
    // Layer 3, run here over `src/core` with U-1's own scanner — the same one
    // `npm run lint:append-only` runs over `src` and `db` in CI.
    const { extractSqlCandidates } = await import('../../src/journal/append-only');
    for (const file of await coreSources()) {
      for (const candidate of extractSqlCandidates(file.source)) {
        expect(findJournalMutations(candidate.text), `${file.path}: ${candidate.text.slice(0, 60)}`).toEqual([]);
      }
    }
  });
});
