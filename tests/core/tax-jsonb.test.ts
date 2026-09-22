/**
 * U-4a · **O-10**, the half that needs a database: a version-1 tax rule survives a round trip
 * through the **real `transaction_line.tax_rule` jsonb column**, on both legs, unchanged — and the
 * receipt rendered from the rule that came back is byte-identical to the one rendered from the rule
 * that went in.
 *
 * ⚠️ **The digest comparison is the assertion that matters**, not the deep-equal. `render.ts`
 * groups VAT lines by a canonical key over the WHOLE rule, so two rules that are "equal enough"
 * can still group differently and produce different bytes. V-7 finding **F-A** was exactly that: a
 * key that was `undefined` in memory and absent after the round trip, two VAT groups where there
 * should have been one, a different `Grundlag` line, a different digest — five years later.
 *
 * The fixtures come from `tests/receipt/fixture.ts`, which U-4 does not own and does not modify
 * (`U4-BRIEF.md` §1.3). It is imported read-only, which is what a fixture is for.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asTransId } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import { readTransactionLines } from '../../src/journal/repository';
import { render, type ReceiptTaxRule } from '../../src/receipt/render';
import { assertTaxRuleV1, buildTaxRule, deriveCtLineVat } from '../../src/core/tax';
import {
  appendLines,
  appendTransaction,
  closeDbs,
  line,
  migratedDb,
  seed,
  source,
} from '../receipt/fixture';

const LEG = process.env['DATABASE_URL'] === undefined ? 'PGlite' : 'Postgres';

/** 25 %, with both optional SAF-T children present so the round trip has something to lose. */
const RULE = buildTaxRule({
  label: 'Moms 25%',
  rateBasisPoints: 2500n,
  vatCode: 'S25',
  accId: '4010',
});

/**
 * The same rule, seen the way the renderer sees it.
 *
 * `ReceiptTaxRule` is an OPEN shape (`render.ts:140-146`: two optional display fields plus
 * `[key: string]: unknown`), because the renderer treats a rule as opaque data. `TaxRuleV1` is a
 * CLOSED one, and closed is the property `assertTaxRuleV1` enforces and version 2 exists to relax —
 * so `TaxRuleV1` deliberately does not carry an index signature and is not assignable. The cast is
 * widening is at the seam between the two, and only here: giving `TaxRuleV1` an index signature to
 * make the assignment work would delete the guarantee this test is about.
 *
 * A SPREAD rather than a cast, deliberately. The compiler checks every key of the rule against the
 * open shape, so this stays a real conversion; `as unknown as ReceiptTaxRule` would assert the same
 * thing while checking nothing.
 */
const RULE_AS_RENDERED: ReceiptTaxRule = { ...RULE };

describe(`O-10 · tax rule through a real jsonb column (${LEG})`, () => {
  let db: DbDriver;

  beforeAll(async () => {
    db = await migratedDb();
    await seed(db);
  });

  afterAll(async () => {
    await closeDbs();
  });

  it('tax-rule-survives-jsonb-round-trip-unchanged', async () => {
    const lines = [line({ taxRule: RULE_AS_RENDERED, lineAmntInMinor: 5000n, lineAmntExMinor: 4000n })];
    const issued = source({ lines });

    // Rendered BEFORE the write, from the in-memory rule — this is the receipt as it was issued.
    const before = render(issued);

    const { transactionId } = await appendTransaction(db, {
      suffix: 'd01',
      digest: before.digest,
      source: issued,
    });
    await appendLines(db, transactionId, lines);

    // …and read back out of the real column, through the real driver, on this leg.
    const stored = await readTransactionLines(db, transactionId);
    expect(stored).toHaveLength(1);
    const storedRule = stored[0]?.tax_rule;

    // 1. What came out of the column, stated as a LITERAL rather than as a comparison against
    //    `RULE`.
    //
    //    ⚠️ This literal is load-bearing, and it is here because mutation testing (D-51) found the
    //    comparison form insufficient. `RULE` is itself `buildTaxRule`'s output, and `buildTaxRule`
    //    ends in `assertTaxRuleV1` — so a change that dropped a key from BOTH the builder and the
    //    validator moved every side of `expect(assertTaxRuleV1(storedRule)).toEqual(RULE)` at once
    //    and the test stayed green (mutant M9: `assertTaxRuleV1` stops emitting `accId`). A round
    //    trip compared only against itself cannot see a uniform loss. `accId` vanishing silently
    //    is exactly how SAF-T's `accID` (O-21) would end up unpopulated on five years of lines.
    expect(storedRule).toEqual({
      schemaVersion: 1,
      label: 'Moms 25%',
      rateBasisPoints: '2500',
      vatCode: 'S25',
      accId: '4010',
    });

    // …and it is still a readable version-1 rule, identical to the one that went in. If the round
    // trip had dropped a key, added one, or turned the rate into a JSON number, this is where it
    // stops.
    expect(assertTaxRuleV1(storedRule)).toEqual(RULE);
    expect(Object.keys(storedRule as object).sort()).toEqual(Object.keys(RULE).sort());

    // 2. It derives the same ctLine/vat (O-21) — the SAF-T half of the same guarantee.
    expect(deriveCtLineVat({ ...lines[0]!, taxRule: storedRule })).toEqual(
      deriveCtLineVat({ ...lines[0]!, taxRule: RULE }),
    );

    // 3. THE ONE THAT MATTERS: re-render from the rule that came back. Same bytes, same digest as
    //    the receipt that was issued and whose digest is on the append-only journal row.
    const rederived = render(
      source({ lines: [line({ ...lines[0]!, taxRule: storedRule as ReceiptTaxRule })] }),
    );
    expect(rederived.digest).toBe(before.digest);
    expect(Buffer.from(rederived.bytes)).toEqual(Buffer.from(before.bytes));
  });

  it('shows what the round trip would have done to a rule the builder refuses', async () => {
    // The F-A mechanism, demonstrated rather than asserted about. `undefined` and a `Date` are the
    // two shapes that reached production code on this project; neither survives, and neither
    // announces itself. `buildTaxRule`/`assertTaxRuleV1` refuse both, which is why the demo has to
    // go round the builder to happen at all.
    const hazardous = {
      schemaVersion: 1,
      label: 'Moms 25%',
      rateBasisPoints: '2500',
      legacyKey: undefined,
      issuedOn: new Date('2026-09-18T00:00:00Z'),
    };
    expect(() => assertTaxRuleV1(hazardous)).toThrow();

    const lines = [line({ taxRule: hazardous, lineAmntInMinor: 5000n, lineAmntExMinor: 4000n })];
    const { transactionId } = await appendTransaction(db, {
      suffix: 'd02',
      // A second transaction on the same company needs its own `nr`, its own `trans_id` and its own
      // predecessor — three separate UNIQUE constraints (migration 0001, lines 290-296).
      nr: '2',
      previousSignature: 'PREVIOUS-SIGNATURE-OF-TRANSACTION-1',
      digest: 'f'.repeat(64),
      source: source({ lines, transId: asTransId('018f5f6e-0005-7000-8000-0000000000bb') }),
    });
    await appendLines(db, transactionId, lines);

    const stored = (await readTransactionLines(db, transactionId))[0]?.tax_rule as Record<string, unknown>;

    // `legacyKey` is gone: present in memory, absent in the column. The in-memory render grouped
    // on a key containing it; the re-derived render cannot.
    expect('legacyKey' in hazardous).toBe(true);
    expect('legacyKey' in stored).toBe(false);
    // The Date is now a string, and no longer compares equal to anything it used to.
    expect(typeof stored['issuedOn']).toBe('string');
    expect(stored).not.toEqual(hazardous);
  });
});
