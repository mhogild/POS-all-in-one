/**
 * U-5's renderer gate — PLAN.md §6 U-5's first, third and fourth verifications.
 *
 * These tests run on both legs (PGlite locally, real Postgres 17 in CI) but touch no database:
 * `render` is pure by construction and takes a value object, not a row (D-14, CONTRACT §7.4).
 *
 * *** WHAT THESE TESTS ARE DESIGNED NOT TO BE. *** The U-1 review BLOCKED a unit whose 103 tests
 * were largely one spelling each over a matrix, none of which could catch the narrowing that let
 * three bypasses through. The U-5 review then BLOCKED this file for the same disease in a subtler
 * form: three tests asserted guarantees the code did not provide, and the headline J-24 assertion
 * was satisfied by WHITESPACE rather than by the direction word — it passed against a mutant with
 * no direction word and no direction banner anywhere on the paper.
 *
 * So the rules this file is now written under:
 *   1. Every invariant is asserted over EVERY source rendered in the file, not over the two golden
 *      fixtures the author happened to choose (`RENDER_INVARIANTS`).
 *   2. Any test named for a hazard must exercise that hazard — nested rules for nested grouping,
 *      two array orders for order-independence.
 *   3. Assertions a mutant can satisfy by accident are rewritten until it cannot.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  RECEIPT_CONTENT_TYPE,
  RENDERER_VERSION,
  receiptDigest,
  receiptText,
  render,
  type ReceiptPayment,
  type ReceiptSource,
} from '../../src/receipt/render';
import { GOLDEN, VAT_20, VAT_25, line, payment, source } from './fixture';

const HERE = dirname(fileURLToPath(import.meta.url));
const RENDER_TS = join(HERE, '..', '..', 'src', 'receipt', 'render.ts');

/**
 * Reads a golden file EXACTLY, with no line-ending normalisation.
 *
 * ⚠️ IT USED TO NORMALISE CRLF, AND THAT WAS MASKING. It untested the `.gitattributes` `-text`
 * rule — delete the rule and the suite stayed green — and it held the two sides of one comparison
 * to different standards, since `assertRenderInvariants` asserts no CR on the rendered side. A
 * golden going red because the working tree holds CRLF is CORRECT: it is the fixture reporting a
 * bad checkout, which is precisely what it is for.
 *
 * ⚠️ OPERATIONAL NOTE, MEASURED ON THIS BRANCH. `.gitattributes` does NOT protect intermediate
 * rebase states: the attributes file is itself being replayed commit by commit, and
 * `.git/info/attributes` is not replayed at all. After rebasing this branch onto `main`, both
 * golden files came back as CRLF — 1146 bytes with 39 CRs instead of 1107 with none — while
 * `git status` otherwise looked ordinary. A plain `git checkout -- tests/receipt/golden` restored
 * them byte-exactly, because the attribute IS in effect for a normal checkout. If this assertion
 * fails immediately after a rebase, that is the cause and that is the fix.
 */
const golden = (name: string): string => readFileSync(join(HERE, 'golden', `${name}.txt`), 'utf8');

/** The exact CHECK on `journal_transaction.receipt_digest` in `0001_event_core.sql`. */
const DIGEST_SHAPE = /^[0-9a-f]{64}$/;

// Built by code point, never typed as a literal: a raw control character in a test file is
// invisible in review, which is the property this module refuses to allow in its own output.
const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);
const TAB = String.fromCharCode(9);
const NUL = String.fromCharCode(0);
const BIDI_OVERRIDE = String.fromCharCode(0x202e);
const COMBINING_RING = String.fromCharCode(0x030a);
const COMBINING_ACUTE = String.fromCharCode(0x0301);
const NBSP = String.fromCharCode(0x00a0);
const NNBSP = String.fromCharCode(0x202f);
const RULE = '-'.repeat(40);

const lines = (bytes: Uint8Array): string[] => receiptText(bytes).split('\n');

/**
 * Every source this file renders, so the invariants below are asserted about THE RENDERER rather
 * than about two documents the author wrote.
 *
 * ⚠️ This registry is the direct fix for review finding F-9: the invariants that matter most —
 * no CR, no line wider than the paper, no trailing whitespace — were previously checked over the
 * two golden fixtures only, which are exactly the inputs least likely to break them.
 */
const RENDER_INVARIANTS: ReadonlyArray<{ readonly name: string; readonly source: ReceiptSource }> =
  [
    ...GOLDEN,
    { name: 'no lines, no payments', source: source({ lines: [], payments: [] }) },
    {
      name: 'zero amounts',
      source: source({
        transAmntInMinor: 0n,
        transAmntExMinor: 0n,
        lines: [line({ lineAmntInMinor: 0n, lineAmntExMinor: 0n })],
        payments: [payment({ amountMinor: 0n })],
      }),
    },
    {
      name: 'very large amounts',
      source: source({
        transAmntInMinor: 999999999999n,
        transAmntExMinor: 799999999999n,
        lines: [line({ lineAmntInMinor: 999999999999n, lineAmntExMinor: 799999999999n })],
        payments: [payment({ amountMinor: 999999999999n })],
      }),
    },
    {
      name: 'adversarial — unbroken tokens, over-wide labels, every optional present',
      source: source({
        seller: {
          cvr: '12345678',
          name: 'Andelsselskabet Nordstjernen Kaffebar og Bageri ApS under stiftelse',
          locationName: 'Nørrebrogade 123, 4. sal, 2200 København N',
        },
        register: {
          registerId:
            'REGISTER-IDENTIFIER-THAT-IS-EXACTLY-ONE-HUNDRED-CHARACTERS-LONG-01234567890123456789012345',
        },
        trainingId: true,
        voidTransaction: true,
        correctionKind: 'full_cancellation',
        correctsTransactionNr: '000000000000000000000000000000004711',
        amntTp: 'D',
        transAmntInMinor: 2500n,
        transAmntExMinor: 2000n,
        lines: [
          line({
            nr: '1',
            lineId: 'L1',
            description:
              'Supercalifragilisticexpialidocious-kaffe-med-havremælk-og-kanel-uden-mellemrum',
            amntTp: 'D',
          }),
          line({
            nr: '2',
            lineId: 'L2',
            description: 'Kanelsnegl',
            artId: 'ART-2',
            qnt: '123456.123456',
            taxRule: { label: 'Moms 20% på fødevarer solgt til afhentning uden for åbningstiden' },
          }),
          line({ nr: '3', lineId: 'L3', description: undefined, artId: undefined, taxRule: {} }),
        ],
        payments: [
          payment({
            paymentType: 'BETALINGSMIDDEL-101',
            label: 'Kontant betaling i danske kroner ved kassen',
            amountMinor: 2500n,
            curCode: 'EUR',
            exchRt: '7.460000',
            digitalPaymentRef:
              'MP-9988-A-VERY-LONG-DIGITAL-PAYMENT-REFERENCE-WITH-NO-SPACES-AT-ALL-0123456789',
          }),
        ],
      }),
    },
    {
      name: 'every optional absent',
      source: source({
        seller: { cvr: '12345678', name: 'Café' },
        lines: [line({ description: undefined, artId: undefined, qnt: undefined, taxRule: {} })],
        payments: [payment({ label: undefined })],
      }),
    },
  ];

/** The invariants that make a rendered receipt a stable statutory artefact. */
function assertRenderInvariants(src: ReceiptSource, name: string): void {
  const text = receiptText(render(src).bytes);
  expect(text, `${name}: no CR may reach the bytes`).not.toContain(CR);
  expect(text, `${name}: no NUL`).not.toContain(NUL);
  expect(text, `${name}: no TAB`).not.toContain(TAB);
  // A non-breaking space is what `Intl.NumberFormat` emits as a group separator in several
  // locales. Its absence is evidence the hand-rolled formatter is the one that ran.
  expect(text, `${name}: no NBSP`).not.toContain(NBSP);
  expect(text, `${name}: no narrow NBSP`).not.toContain(NNBSP);
  expect(text.endsWith('\n'), `${name}: ends with a newline`).toBe(true);
  expect(text.endsWith('\n\n'), `${name}: exactly one trailing newline`).toBe(false);
  expect(text.normalize('NFC'), `${name}: output is NFC`).toBe(text);
  for (const l of text.split('\n')) {
    expect(l, `${name}: trailing whitespace in ${JSON.stringify(l)}`).toBe(l.trimEnd());
    // ⚠️ CODE POINTS, NOT PRINTED COLUMNS — and the assertion message says so rather than
    // claiming a guarantee the renderer does not provide (NF-2). A CJK product name of 38 code
    // points prints at roughly 68 columns. That is accepted deliberately: invisible characters are
    // rejected at the boundary because they forge layout undetectably, while visible-but-wide ones
    // are accepted because they only LOOK wide, and refusing them would fail a sale at the till
    // over a cosmetic issue. See `width()` in render.ts.
    expect([...l].length, `${name}: line longer than 40 CODE POINTS: ${l}`).toBeLessThanOrEqual(40);
  }
}

describe('render — invariants, over every source this file renders (F-9)', () => {
  it.each(RENDER_INVARIANTS.map((c) => [c.name, c.source] as const))(
    'holds every rendering invariant for: %s',
    (name, src) => {
      assertRenderInvariants(src, name);
    },
  );
});

describe('render — determinism (PLAN §6 U-5 verification 1)', () => {
  it('re-rendering the same transaction produces the same bytes and the same digest', () => {
    const src = source();
    const first = render(src);
    const second = render(src);
    expect(second.bytes).toEqual(first.bytes);
    expect(second.digest).toBe(first.digest);

    // A SEPARATELY CONSTRUCTED but equal source, so this cannot pass by returning a cached object.
    const third = render(source());
    expect(third.bytes).toEqual(first.bytes);
  });

  it('does not mutate the caller`s object while normalising it', () => {
    // `render` normalises into a COPY. A renderer that normalised in place would silently edit the
    // transaction U-4 is about to append to the journal.
    const src = source({ lines: [line({ description: 'Kaffe, stor ' })] });
    const snapshot = (v: unknown): string =>
      JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? String(x) : x));
    const before = snapshot(src);
    render(src);
    expect(snapshot(src)).toBe(before);
  });

  it('pins the exact bytes of every golden document, so a change cannot land quietly', () => {
    // ⚠️ IF THIS FAILS, THE OUTPUT BYTES CHANGED. That is allowed — but it REQUIRES a new
    // `RENDERER_VERSION`, because `rendered_receipt` stores the version WITH the bytes and a
    // receipt is only reproducible against the renderer that made it. Do not regenerate the
    // golden file and move on; bump the version, and leave the old golden in place.
    for (const { name, source: src } of GOLDEN) {
      expect(receiptText(render(src).bytes), `golden/${name}.txt`).toBe(golden(name));
    }
  });

  it('keeps the golden files themselves free of CR, which is what tests the -text rule', () => {
    // Asserted about the FILE ON DISK, not about a normalised reading of it. Without this the
    // `.gitattributes` `-text` rule is untested: delete the rule, let a checkout rewrite these
    // files to CRLF, and a normalising reader would still report green.
    for (const { name } of GOLDEN) {
      const bytes = readFileSync(join(HERE, 'golden', `${name}.txt`));
      expect(
        bytes.includes(13),
        `golden/${name}.txt holds CR — the working tree was rewritten (see the note on golden())`,
      ).toBe(false);
    }
  });

  it('derives its ordering from the data, not from the caller`s array order', () => {
    const forwards = source({
      lines: [
        line({ nr: '1', lineId: 'L1' }),
        line({ nr: '2', lineId: 'L2', description: 'Kage' }),
        line({ nr: '10', lineId: 'L10', description: 'Te' }),
      ],
      payments: [
        payment({ nr: '1', paymentType: '101', label: 'Kontant', amountMinor: 2500n }),
        payment({ nr: '2', paymentType: '102', label: 'Dankort', amountMinor: 2500n }),
      ],
    });
    const backwards = source({
      lines: [...forwards.lines].reverse(),
      payments: [...forwards.payments].reverse(),
    });
    expect(render(backwards).bytes).toEqual(render(forwards).bytes);
  });

  it('orders lines 1, 2, 10 — not 1, 10, 2', () => {
    // The trap a plain string sort falls into. `nr` is an IdentificationString36, so this is a
    // real decision rather than a hypothetical one.
    const text = receiptText(
      render(
        source({
          lines: [
            line({ nr: '10', lineId: 'L10', description: 'Ti' }),
            line({ nr: '2', lineId: 'L2', description: 'To' }),
            line({ nr: '1', lineId: 'L1', description: 'En' }),
          ],
        }),
      ).bytes,
    );
    expect(text.indexOf('1. En')).toBeLessThan(text.indexOf('2. To'));
    expect(text.indexOf('2. To')).toBeLessThan(text.indexOf('10. Ti'));
  });
});

describe('render — payment ordering is independent of the caller (F-5)', () => {
  /** Renders every permutation of `payments` and returns the set of distinct digests. */
  function digestsOverPermutations(payments: readonly ReceiptPayment[]): Set<string> {
    const out = new Set<string>();
    const permute = (rest: readonly ReceiptPayment[], acc: ReceiptPayment[]): void => {
      if (rest.length === 0) {
        out.add(render(source({ payments: acc })).digest);
        return;
      }
      rest.forEach((p, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, p]));
    };
    permute(payments, []);
    return out;
  }

  it('renders the same bytes for every permutation of a mixed tender list', () => {
    const digests = digestsOverPermutations([
      payment({ nr: '1', paymentType: '102', label: 'Dankort', amountMinor: 2500n }),
      payment({ nr: '2', paymentType: '101', label: 'Kontant', amountMinor: 1500n }),
      payment({ nr: '10', paymentType: '101', label: 'Kontant', amountMinor: 1000n, digitalPaymentRef: 'X' }),
    ]);
    expect(digests.size, 'array order must not be observable in the bytes').toBe(1);
  });

  it('renders the same bytes when a tender label is "" in one order and undefined in the other', () => {
    // ⚠️ THE EXACT DEFECT REVIEW FINDING F-5 PROVED BY EXECUTION. `sortPayments` keyed on
    // `label ?? ''` while the renderer branched on `label !== undefined`, so `''` and `undefined`
    // SHARED a sort key and RENDERED DIFFERENTLY — the same two payments in two array orders
    // produced different bytes, which is precisely what that function exists to prevent. The
    // sanitisation boundary now collapses `''` to `undefined`, so the two agree by construction.
    const empty = payment({ nr: '1', paymentType: '101', label: '', amountMinor: 2500n });
    const absent = payment({ nr: '2', paymentType: '101', label: undefined, amountMinor: 2500n });
    expect(render(source({ payments: [empty, absent] })).digest).toBe(
      render(source({ payments: [absent, empty] })).digest,
    );
  });

  it('renders two identical split tenders identically, and their order is unobservable', () => {
    // Two legitimate 25,00 cash tenders on one 50,00 sale tie on every CONTENT field. Before D-92
    // the renderer sorted by content and relied on that tie being unobservable; it now sorts by
    // `nr`, which the two tenders do NOT share, so both array orders render identically by
    // construction. Still rendered both ways, because that is the hazard the name promises.
    const a = payment({ nr: '1', amountMinor: 2500n });
    const b = payment({ nr: '2', amountMinor: 2500n });
    expect(a).not.toBe(b);
    const forwards = render(source({ payments: [a, b] }));
    const backwards = render(source({ payments: [b, a] }));
    expect(backwards.bytes).toEqual(forwards.bytes);
    expect(receiptText(forwards.bytes).split('Kontant (101)').length - 1).toBe(2);
  });
});

describe('render — nr is the one ordering, for lines AND tenders (D-91/D-92)', () => {
  /** The printed tender names, top to bottom. */
  const tenderOrder = (src: ReceiptSource): string[] => {
    const all = lines(render(src).bytes);
    const start = all.indexOf('BETALING');
    return all.slice(start + 1, all.indexOf(RULE, start)).map((l) => l.split('  ')[0] ?? '');
  };

  it('orders tenders by nr, where content order would put them the other way round', () => {
    // 101 sorts before 102 by content, and 10,00 before 20,00. Both content keys say Kontant first;
    // `nr` says Dankort first. Only an `nr` sort prints Dankort on top.
    const src = source({
      transAmntInMinor: 3000n,
      transAmntExMinor: 2400n,
      payments: [
        payment({ nr: '2', paymentType: '101', label: 'Kontant', amountMinor: 1000n }),
        payment({ nr: '1', paymentType: '102', label: 'Dankort', amountMinor: 2000n }),
      ],
    });
    expect(tenderOrder(src)).toEqual(['Dankort (102)', 'Kontant (101)']);
  });

  it('orders tender 10 after tender 9, and the same bytes arrive from any array order', () => {
    const numbered = Array.from({ length: 11 }, (_, i) =>
      payment({ nr: String(i + 1), label: `T${i + 1}`, amountMinor: BigInt(100 * (20 - i)) }),
    );
    const forwards = source({ payments: numbered });
    const shuffled = source({
      payments: [7, 10, 0, 3, 9, 1, 5, 8, 2, 6, 4].map((i) => numbered[i] as ReceiptPayment),
    });
    expect(tenderOrder(forwards)).toEqual(numbered.map((p) => `${p.label} (101)`));
    expect(render(shuffled).bytes).toEqual(render(forwards).bytes);
  });

  it('REFUSES a non-canonical nr on a line, a tender and the transaction — what the schema refuses', () => {
    // `render` runs BEFORE the row is inserted (D-14), so a value `0002` §9 will refuse must be
    // refused here too — otherwise a receipt is produced for a sale that can never be recorded.
    // It is also what makes the renderer's order and the SQL read's order the same rule.
    // N-4: the whitespace cases. `text()` trims and collapses whitespace, so validating AFTER it let
    // `' 1'` render as `1` while `0002` \u00a79 refuses `' 1'` outright. The raw value is checked first.
    const WHITESPACE = [' 1', '1 ', '1\n', '\t1', ' 1 ', '1 2', '\u00a01', '1\u3000'];
    for (const bad of ['a', '1a', '01', '0', '-1', '1.0', '1x', '\u0661', ...WHITESPACE]) {
      const shown = JSON.stringify(bad);
      expect(() => render(source({ lines: [line({ nr: bad })] })), `line ${shown}`).toThrow(
        /lines\[0\]\.nr must be a positive decimal with no leading zero/,
      );
      expect(() => render(source({ payments: [payment({ nr: bad })] })), `tender ${shown}`).toThrow(
        /payments\[0\]\.nr must be a positive decimal with no leading zero/,
      );
      expect(() => render(source({ nr: bad as never })), `transaction ${shown}`).toThrow(
        /^render: nr must be a positive decimal with no leading zero/,
      );
    }
  });

  it('REFUSES two lines or two tenders sharing an nr — the order would be a guess', () => {
    // `UNIQUE (transaction_id, nr)` refuses this at append; the renderer refuses it first, because
    // with a tie there is no single order for SQL and render to agree on.
    expect(() =>
      render(source({ lines: [line({ nr: '2', lineId: 'A' }), line({ nr: '2', lineId: 'B' })] })),
    ).toThrow(/lines\[1\]\.nr "2" duplicates lines\[0\]\.nr/);
    expect(() =>
      render(source({ payments: [payment({ nr: '3' }), payment({ nr: '3', amountMinor: 1n })] })),
    ).toThrow(/payments\[1\]\.nr "3" duplicates payments\[0\]\.nr/);
  });
});

describe('render — J-24, positive and negative amounts visibly distinguished', () => {
  const increase = source({ amntTp: 'C', lines: [line({ amntTp: 'C' })] });
  const decrease = source({ amntTp: 'D', lines: [line({ amntTp: 'D' })] });

  /**
   * Removes BOTH the sign character and all column padding.
   *
   * ⚠️ THE WHOLE POINT OF THIS HELPER, AND THE REASON REVIEW FINDING F-4 BLOCKED THIS UNIT.
   * The previous version stripped only `-`. `row()` right-aligns by padding to
   * `WIDTH - width(value)`, so a six-character `-40,00` and a five-character `40,00` leave a
   * ONE-SPACE alignment difference — and the old assertion was satisfied by that whitespace rather
   * than by any direction word. Mutation-tested at review: a renderer emitting `-${magnitude}` and
   * an unconditional `** SALG **` banner — NO direction word and NO direction banner anywhere on
   * the paper — passed the old test. It must not pass this one.
   */
  const withoutSignOrSpacing = (text: string): string =>
    text.replaceAll('-', '').replace(/ +/g, ' ');

  it('distinguishes direction by a WORD that survives losing the sign and the spacing', () => {
    const plus = receiptText(render(increase).bytes);
    const minus = receiptText(render(decrease).bytes);
    expect(plus).not.toBe(minus);
    expect(withoutSignOrSpacing(minus)).not.toBe(withoutSignOrSpacing(plus));
  });

  it('names the direction in words, on the banner and beside every directed amount', () => {
    // Asserted directly rather than by difference, so no amount of incidental formatting can
    // satisfy it. These are the two facts a human reading the paper actually relies on.
    const minus = lines(render(decrease).bytes);
    const plus = lines(render(increase).bytes);

    expect(minus.filter((l) => l.includes('** RETUR **')), 'return banner').toHaveLength(1);
    expect(
      minus.filter((l) => l.includes('RETUR')).length,
      'RETUR beside the directed amounts too',
    ).toBeGreaterThanOrEqual(4);

    expect(plus.filter((l) => l.includes('** SALG **')), 'sale banner').toHaveLength(1);
    expect(plus.filter((l) => l.includes('RETUR')), 'a sale is never marked RETUR').toHaveLength(0);
  });

  it('shows a mixed transaction`s directions per line rather than netting them away', () => {
    const mixed = receiptText(
      render(
        source({
          lines: [
            line({ nr: '1', lineId: 'L1', amntTp: 'C' }),
            line({ nr: '2', lineId: 'L2', description: 'Returneret kage', amntTp: 'D' }),
          ],
        }),
      ).bytes,
    );
    const items = mixed.slice(mixed.indexOf('VARER'), mixed.indexOf('Total ekskl.'));
    expect(items).toContain('Kaffe, stor');
    expect(items).toContain('Returneret kage');
    expect(items.split('RETUR').length - 1, 'exactly one directed line').toBe(1);
  });
});

describe('render — AC-3, the tax rule lives on the line', () => {
  it('prints the rule recorded ON THE LINE, so a rate change cannot reach a historical receipt', () => {
    const at25 = render(source({ lines: [line({ taxRule: VAT_25 })] }));
    const at20 = render(source({ lines: [line({ taxRule: VAT_20 })] }));
    expect(receiptText(at25.bytes)).toContain('Moms 25%');
    expect(receiptText(at20.bytes)).toContain('Moms 20%');
    expect(at20.bytes).not.toEqual(at25.bytes);
  });

  it('keeps two rules apart when they differ only INSIDE A NESTED OBJECT (F-1)', () => {
    // ⚠️ THE TEST THAT USED TO GIVE FALSE ASSURANCE. It exercised only FLAT rules, so it passed
    // while the canonicaliser was `JSON.stringify(rule, Object.keys(rule).sort())` — whose second
    // argument is a property ALLOW-LIST APPLIED AT EVERY DEPTH, not a top-level key order. Every
    // nested object was serialised against a key list it shared no members with and came out as
    // `{}`, so two lines at 25 % and 6,25 % differing only inside `applied` merged into ONE VAT
    // group with ONE summed base — byte-committed, digested, and attested for five years.
    //
    // The distinguishing key `rate` is deliberately NOT also a top-level key, which is exactly
    // what the old implementation needed in order to fail.
    const rule = (rate: string) => ({ label: 'Moms', applied: { rate, ratePpm: rate } });
    const text = receiptText(
      render(
        source({
          transAmntInMinor: 10000n,
          transAmntExMinor: 8000n,
          lines: [
            line({
              nr: '1',
              lineId: 'L1',
              lineAmntInMinor: 5000n,
              lineAmntExMinor: 4000n,
              taxRule: rule('25%'),
            }),
            line({
              nr: '2',
              lineId: 'L2',
              lineAmntInMinor: 5000n,
              lineAmntExMinor: 4000n,
              taxRule: rule('6.25%'),
            }),
          ],
        }),
      ).bytes,
    );
    const vat = text.slice(text.indexOf('MOMS\n'), text.indexOf('BETALING'));
    expect(vat.split('Grundlag').length - 1, 'two rules must give two VAT groups').toBe(2);
    // And the two bases must NOT have been summed into one figure.
    expect(vat).toContain('40,00');
    expect(vat).not.toContain('80,00');
  });

  it('keeps two different rules apart even when their labels collide', () => {
    const text = receiptText(
      render(
        source({
          transAmntInMinor: 10000n,
          transAmntExMinor: 8000n,
          lines: [
            line({ nr: '1', lineId: 'L1', taxRule: { label: 'Moms 25%', code: 'DK-STD' } }),
            line({ nr: '2', lineId: 'L2', taxRule: { label: 'Moms 25%', code: 'DK-ALT' } }),
          ],
        }),
      ).bytes,
    );
    expect(text.split('Moms 25%').length - 1).toBe(2);
  });

  it('MERGES two lines whose rules differ only in key order, at every depth', () => {
    // ⚠️ THIS TEST USED TO PROVE NOTHING — and it is D-51 in the one function whose docstring
    // already says the previous version "promised the opposite of what the code did".
    //
    // It rendered ONE line per source and compared two digests. With one line there is one VAT
    // group whatever the key order, and the printed label comes from `rule.label` — so
    // `canonicalKey`'s output never reached the bytes at all. Mutant M01, "canonicalKey stops
    // sorting object keys entirely", SURVIVED THE WHOLE SUITE.
    //
    // The discriminating shape is TWO LINES IN ONE TRANSACTION carrying the same rule content in
    // different key order: they must canonicalise identically and MERGE into a single VAT group
    // with the summed base. Under M01 the keys differ and the receipt shows two groups of 40,00
    // instead of one of 80,00.
    const text = receiptText(
      render(
        source({
          transAmntInMinor: 10000n,
          transAmntExMinor: 8000n,
          lines: [
            line({
              nr: '1',
              lineId: 'L1',
              lineAmntInMinor: 5000n,
              lineAmntExMinor: 4000n,
              taxRule: { label: 'M', applied: { rate: '25%', id: 1 }, code: 'DK' },
            }),
            line({
              nr: '2',
              lineId: 'L2',
              lineAmntInMinor: 5000n,
              lineAmntExMinor: 4000n,
              taxRule: { code: 'DK', applied: { id: 1, rate: '25%' }, label: 'M' },
            }),
          ],
        }),
      ).bytes,
    );
    const vat = text.slice(text.indexOf('MOMS\n'), text.indexOf('BETALING'));
    expect(vat.split('Grundlag').length - 1, 'key order must not split the group').toBe(1);
    expect(vat, 'the two bases must be summed').toContain('80,00');
    expect(vat, 'an unsummed 40,00 means the keys did not match').not.toContain('40,00');
  });

  it('carries a bigint inside a tax rule instead of throwing mid-finalisation (F-6)', () => {
    // "Money is bigint minor units" is this codebase's rule (CONTRACT §3.2), so a rule carrying
    // one is entirely plausible. The old canonicaliser raised a raw
    // `TypeError: Do not know how to serialize a BigInt` from inside `JSON.stringify`, in the
    // middle of a finalisation transaction.
    const withBigint = () =>
      render(source({ lines: [line({ taxRule: { label: 'Moms 25%', basisMinor: 4000n } })] }));
    expect(withBigint).not.toThrow();
    expect(receiptText(withBigint().bytes)).toContain('Moms 25%');

    // And two rules differing ONLY in a bigint are still two rules — which is only observable
    // inside one transaction, where a merge would collapse two VAT groups into one summed base.
    const grouped = receiptText(
      render(
        source({
          transAmntInMinor: 10000n,
          transAmntExMinor: 8000n,
          lines: [
            line({
              nr: '1',
              lineId: 'L1',
              lineAmntInMinor: 5000n,
              lineAmntExMinor: 4000n,
              taxRule: { label: 'M', basisMinor: 1n },
            }),
            line({
              nr: '2',
              lineId: 'L2',
              lineAmntInMinor: 5000n,
              lineAmntExMinor: 4000n,
              taxRule: { label: 'M', basisMinor: 2n },
            }),
          ],
        }),
      ).bytes,
    );
    const vat = grouped.slice(grouped.indexOf('MOMS\n'), grouped.indexOf('BETALING'));
    expect(vat.split('Grundlag').length - 1).toBe(2);
    expect(vat).not.toContain('80,00');
  });

  it('computes VAT as in minus ex on the line, never by applying a rate', () => {
    // 6,25 % VAT — a rate no Danish rule table contains. A renderer applying 25 % would print
    // 10,00 here; one subtracting the recorded magnitudes prints 2,50.
    const text = receiptText(
      render(
        source({
          transAmntInMinor: 4250n,
          transAmntExMinor: 4000n,
          lines: [line({ lineAmntInMinor: 4250n, lineAmntExMinor: 4000n })],
        }),
      ).bytes,
    );
    expect(text).toContain('2,50');
    expect(text).not.toContain('10,00');
  });
});

describe('render — the sanitisation boundary (F-2, F-3, NFC)', () => {
  it('REJECTS a newline in a description instead of letting it forge receipt lines', () => {
    // ⚠️ PROVEN AT REVIEW BY EXECUTION: a description carrying newlines produced a document with a
    // fabricated `** ANNULLERET **` banner and a fabricated zero total, and `verifyStoredReceipt`
    // reported `intact: true` — because the forgery IS the bytes that were rendered and digested.
    // The append-only journal would then guarantee it could never be corrected.
    const forged = `Kaffe${LF}${'='.repeat(40)}${LF}            ** ANNULLERET **`;
    expect(() => render(source({ lines: [line({ description: forged })] }))).toThrow(
      /lines\[0\]\.description contains a character that may not appear on a receipt \(U\+000A/,
    );
  });

  it('REJECTS a carriage return — the only path by which CRLF can reach the rendered bytes', () => {
    // git cannot do this; untrusted input can.
    expect(() => render(source({ lines: [line({ artId: `A${CR}B` })] }))).toThrow(/U\+000D/);
  });

  it('REJECTS a bidirectional override, which reorders a line about money without changing a byte', () => {
    expect(() =>
      render(source({ seller: { cvr: '12345678', name: `Kafe${BIDI_OVERRIDE}x` } })),
    ).toThrow(/seller\.name contains a character that may not appear on a receipt \(U\+202E/);
  });

  it('rejects rather than strips, and names both the field and the character', () => {
    // D-43: never fabricate receipt text. Silently removing the character would issue a document
    // that disagrees with the record it was rendered from, which is worse than refusing to issue.
    try {
      render(source({ lines: [line({ description: `a${TAB}b` })] }));
      expect.unreachable('a control character must be refused');
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('lines[0].description');
      expect(message).toContain('U+0009');
      expect(message).toContain('never silently stripped');
    }
  });

  it('treats every optional arriving as null exactly as if it were absent (F-3)', () => {
    // ⚠️ EVERY OPTIONAL ARRIVES AS `null` FROM A POSTGRES READ on the AC-3 re-derivation path.
    // With `!== undefined` checks and no boundary, review proved this rendered
    // "TRÆNING - IKKE GYLDIG KVITTERING" on a perfectly valid sale — inverting R-09, the one label
    // this module itself calls dangerous rather than merely untidy — plus a fabricated
    // "DELVIS RETURNERING" banner and two literal `null`s.
    // `trainingId` is no longer in this list: it is a required boolean since R-5, and `null` for it
    // is refused rather than read as absent. See the training-flag tests below.
    const asNull = render(
      source({
        correctionKind: null as unknown as undefined,
        correctsTransactionNr: null as unknown as undefined,
        lines: [
          line({
            description: null as unknown as undefined,
            qnt: null as unknown as undefined,
            artId: 'ART-100',
          }),
        ],
        payments: [
          payment({
            label: null as unknown as undefined,
            curCode: null as unknown as undefined,
            exchRt: null as unknown as undefined,
            digitalPaymentRef: null as unknown as undefined,
          }),
        ],
      }),
    );
    const asUndefined = render(
      source({
        lines: [line({ description: undefined, qnt: undefined, artId: 'ART-100' })],
        payments: [payment({ label: undefined })],
      }),
    );
    expect(asNull.digest).toBe(asUndefined.digest);

    const text = receiptText(asNull.bytes);
    expect(text, 'a valid sale must not declare itself invalid').not.toContain('IKKE GYLDIG');
    expect(text, 'no fabricated correction banner').not.toContain('RETURNERING');
    expect(text, 'never print the four characters "null"').not.toContain('null');
    expect(text).toContain('** SALG **');
  });

  it('treats an empty-string optional as absent', () => {
    expect(render(source({ correctsTransactionNr: '' })).digest).toBe(render(source()).digest);
    expect(receiptText(render(source({ correctsTransactionNr: '' })).bytes)).not.toContain(
      'RETURNERING',
    );
  });

  it('normalises to NFC, so the same visible text is the same bytes and the same width', () => {
    const composed = render(source({ seller: { cvr: '12345678', name: 'Kafeå' } }));
    const decomposed = render(
      source({ seller: { cvr: '12345678', name: `Kafea${COMBINING_RING}` } }),
    );
    expect(decomposed.digest).toBe(composed.digest);
  });

  it('leaves the canonical signed string out of scope — this module never touches it', () => {
    // The asymmetry is deliberate and recorded in CONTRACT §3: the RECEIPT is normalised, the
    // 11-field SIGNED string is NOT, because a signature must reproduce whatever was actually
    // signed, byte for byte, forever. Asserted structurally: this module imports no formatter.
    const text = readFileSync(RENDER_TS, 'utf8');
    expect(text).not.toContain("from '../format/canonical'");
    expect(text).not.toContain('canonicalMessage');
  });

  it('collapses whitespace runs so a stray space cannot enter the digest forever', () => {
    const clean = render(source({ lines: [line({ description: 'Kaffe, stor' })] })).digest;
    for (const messy of ['Kaffe, stor ', ' Kaffe, stor', 'Kaffe,  stor', '  Kaffe,   stor  ']) {
      expect(render(source({ lines: [line({ description: messy })] })).digest, messy).toBe(clean);
    }
  });

  it('refuses a required field that is missing, rather than printing "null" or "undefined"', () => {
    expect(() => render(source({ nr: null as never }))).toThrow(/nr is required and was null/);
    expect(() => render(source({ empId: undefined as never }))).toThrow(
      /empId is required and was undefined/,
    );
    expect(() => render(source({ transType: 42 as never }))).toThrow(
      /transType must be a string, got number/,
    );
  });

  it('REJECTS the whole invisible/format class, not an enumerated list of code points (NF-1)', () => {
    // ⚠️ ALL OF THESE WERE ACCEPTED INTO THE DIGEST by the first version of the guard, which
    // enumerated the bidirectional overrides by hand. Executed at review: a payment label of
    // `Kontant` plus twenty ZWSPs is 40 CODE POINTS — passing the length invariant — at 20 visible
    // columns, dragging the amount fourteen columns left of every other amount on the receipt.
    // U+00AD is the sharpest: it displays as a HYPHEN on many devices, and on this document a
    // hyphen is the sign character (J-24).
    const invisible: ReadonlyArray<readonly [string, number]> = [
      ['ZERO WIDTH SPACE', 0x200b],
      ['ZERO WIDTH NON-JOINER', 0x200c],
      ['ZERO WIDTH JOINER', 0x200d],
      ['WORD JOINER', 0x2060],
      ['SOFT HYPHEN', 0x00ad],
      ['INVISIBLE TIMES', 0x2061],
      ['TAG LATIN A', 0xe0041],
      ['BYTE ORDER MARK', 0xfeff],
      ['LINE SEPARATOR', 0x2028],
      ['PARAGRAPH SEPARATOR', 0x2029],
      ['PRIVATE USE', 0xe000],
    ];
    for (const [name, code] of invisible) {
      expect(
        () =>
          render(
            source({ lines: [line({ description: `Kaffe${String.fromCodePoint(code)}stor` })] }),
          ),
        `${name} must be rejected`,
      ).toThrow(/contains a character that may not appear on a receipt/);
    }
  });

  it('still COLLAPSES the visible-space class rather than rejecting it', () => {
    // NBSP, NARROW NBSP and IDEOGRAPHIC SPACE are `Zs`, not `Cf`. They are spaces, so they
    // collapse; they are not invisible-and-zero-width, so they do not forge layout.
    const clean = render(source({ lines: [line({ description: 'Kaffe stor' })] })).digest;
    for (const [name, code] of [
      ['NBSP', 0x00a0],
      ['NARROW NBSP', 0x202f],
      ['IDEOGRAPHIC SPACE', 0x3000],
    ] as const) {
      expect(
        render(source({ lines: [line({ description: `Kaffe${String.fromCodePoint(code)}stor` })] }))
          .digest,
        name,
      ).toBe(clean);
    }
  });

  it('REFUSES a JavaScript number anywhere on the money path (NF-3, CONTRACT §3.2 / C7)', () => {
    // ⚠️ THE BOUNDARY USED TO VALIDATE EVERY STRING EXHAUSTIVELY AND NO AMOUNT AT ALL. A `number`
    // reached `formatMagnitude`, whose `toString().padStart(3, '0')` produced a CORRUPT AMOUNT with
    // no error: review rendered `Total ekskl. moms 40.00.,25` and `Kontant (101) 1.2.3,45`, and
    // the append-only journal would have kept them for five years. A mixed bigint/number pair was
    // worse in its own way — a raw `TypeError: Cannot mix BigInt and other types` naming no field.
    const cases: ReadonlyArray<readonly [string, () => unknown]> = [
      ['transAmntInMinor', () => render(source({ transAmntInMinor: 500000 as never }))],
      ['transAmntExMinor', () => render(source({ transAmntExMinor: 4000.25 as never }))],
      [
        'lines[0].lineAmntInMinor',
        () => render(source({ lines: [line({ lineAmntInMinor: 5000 as never })] })),
      ],
      [
        'lines[0].lineAmntExMinor',
        () => render(source({ lines: [line({ lineAmntExMinor: 4000.25 as never })] })),
      ],
      [
        'payments[0].amountMinor',
        () => render(source({ payments: [payment({ amountMinor: 12345 as never })] })),
      ],
    ];
    for (const [field, fn] of cases) {
      expect(fn, field).toThrow(
        new RegExp(
          `render: ${field.replace(/[[\]]/g, '\\$&')} must be bigint minor units \\(CONTRACT §3\\.2\\), got number`,
        ),
      );
    }
    // A string amount is refused the same way, and named.
    expect(() => render(source({ transAmntExMinor: '4000' as never }))).toThrow(
      /transAmntExMinor must be bigint minor units \(CONTRACT §3\.2\), got string/,
    );
  });

  it('BOUNDS the amount MAGNITUDE, not only its type (F-F)', () => {
    // ⚠️ AMOUNTS WERE THE ONE CALLER FIELD WITH NO BOUND — `amount()` checked the type and never
    // the magnitude, and `MAX_LENGTH` covers every string and no number. The identical
    // content-validated / length-unvalidated asymmetry that produced F-D, one field over.
    // `transAmntInMinor: 10n ** 40n` returned successfully and emitted FIVE lines wider than the
    // paper, because `padLeft` silently no-ops above `WIDTH`.
    expect(() => render(source({ transAmntInMinor: 10n ** 40n }))).toThrow(
      /transAmntInMinor is 10000000000000000000000000000000000000000, over the 9223372036854775807/,
    );
    expect(() => render(source({ transAmntInMinor: 9223372036854775808n }))).toThrow(
      /over the 9223372036854775807 a bigint column can hold/,
    );
    for (const [field, fn] of [
      ['lines[0].lineAmntInMinor', () =>
        render(source({ lines: [line({ lineAmntInMinor: 10n ** 30n })] }))],
      ['payments[0].amountMinor', () =>
        render(source({ payments: [payment({ amountMinor: 10n ** 30n })] }))],
    ] as const) {
      expect(fn, field).toThrow(/a bigint column can hold/);
    }

    // The bound is the column's, never tighter: int64 max itself renders, and fits the paper.
    const atMax = render(source({ transAmntInMinor: 9223372036854775807n, transAmntExMinor: 0n }));
    for (const l of receiptText(atMax.bytes).split('\n')) {
      expect([...l].length, `int64 max must still fit: ${l}`).toBeLessThanOrEqual(40);
    }
  });

  it('describes the class it actually rejects, not the one it used to (F-H)', () => {
    // The message read "contains a control or bidirectional character" while being emitted for
    // BRAILLE PATTERN BLANK and for the Hangul fillers. A café reading that would go looking for
    // a control character it does not have.
    try {
      render(source({ lines: [line({ description: `a${String.fromCodePoint(0x2800)}b` })] }));
      expect.unreachable('U+2800 must be refused');
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('may not appear on a receipt');
      expect(message).toContain('U+2800');
      expect(message).toContain('zero-width');
      expect(message).toContain('never silently stripped');
      expect(message, 'no longer claims this is a control character').not.toContain(
        'control or bidirectional',
      );
    }
  });

  it('REJECTS a non-plain object in a tax rule instead of flattening it to {} (NF-4)', () => {
    // ⚠️ THE ONE PLACE THE BOUNDARY BROKE ITS OWN "REJECT, NEVER REPLACE" RULE. `Object.entries`
    // on a `Date`, a `Map` or a class instance returns no own enumerable keys, so the value
    // normalised to `{}`. Executed at review: two rules differing only in a `Date`, and two
    // differing only in a `Map`, each merged into ONE VAT group at `Grundlag 80,00` — the exact
    // F-1 symptom, reintroduced by a different route. The concrete failure is worse than a merge:
    // U-4 builds a rule with `new Date(...)`, renders (grouping sees `{}`), persists to `jsonb`
    // where the Date becomes a STRING, and on AC-3 re-derivation it groups differently, the bytes
    // no longer match, and `verifyStoredReceipt` reports a mismatch on a GENUINE record.
    class Rate {}
    const rejected: ReadonlyArray<readonly [string, unknown, RegExp]> = [
      ['Date', new Date('2020-01-01'), /taxRule\.v is a Date, which has no canonical form/],
      ['Map', new Map(), /taxRule\.v is a Map, which has no canonical form/],
      ['class instance', new Rate(), /taxRule\.v is a Rate, which has no canonical form/],
      ['Set', new Set(), /taxRule\.v is a Set, which has no canonical form/],
    ];
    for (const [name, value, message] of rejected) {
      expect(
        () => render(source({ lines: [line({ taxRule: { label: 'M', v: value } })] })),
        name,
      ).toThrow(message);
    }
  });

  it('still accepts plain data however it was constructed (NF-4 must not over-reject)', () => {
    const accepted: ReadonlyArray<readonly [string, unknown]> = [
      ['plain nested object', { rate: '25%' }],
      ['null-prototype object', Object.assign(Object.create(null), { rate: '25%' })],
      ['array of plain objects', [{ rate: '25%' }, { rate: '6.25%' }]],
      ['object with a shadowed constructor key', { constructor: 'shadowed', rate: '25%' }],
    ];
    for (const [name, value] of accepted) {
      expect(
        () => render(source({ lines: [line({ taxRule: { label: 'M', v: value } })] })),
        name,
      ).not.toThrow();
    }
  });

  it('flattens inherited properties before either the key or the label reads them', () => {
    // ⚠️ LOAD-BEARING, NOT INCIDENTAL — confirmed at review and kept deliberately.
    // `normaliseValue`'s `Object.entries`/`fromEntries` reduces a rule to its OWN enumerable
    // properties BEFORE `canonicalKey` computes the grouping key and BEFORE `rule.label` is read
    // for display. That is what makes it impossible for the two to disagree about which properties
    // exist. A rule built on a prototype carrying `label` therefore prints its OWN `rate` and
    // never the inherited label.
    const inheriting = Object.create({ label: 'PROTO-LABEL' }) as Record<string, unknown>;
    inheriting['rate'] = '25%';
    const text = receiptText(render(source({ lines: [line({ taxRule: inheriting })] })).bytes);
    expect(text).toContain('25%');
    expect(text).not.toContain('PROTO-LABEL');
  });

  it('REJECTS an explicit undefined inside a tax rule, naming the key (F-A)', () => {
    // ⚠️ IT BREAKS AC-3 THROUGH `jsonb`, SILENTLY, AND IT IS EXACTLY WHAT THE NF-4 GUARD EXISTS
    // FOR. `normaliseValue` passed `undefined` through, so it reached `canonicalKey` as
    // `"legacyKey":undefined` and took part in the grouping key — but `JSON.stringify` DROPS the
    // key on the way into the column, so on re-derivation the rule no longer carries it and the
    // grouping differs. Proven end to end through a real `jsonb` column at verification: two VAT
    // groups of 100,00 as issued became one group of 200,00 re-derived, and the digest moved.
    // `Date` and `Map` were rejected loudly; `undefined` produced no error at all.
    expect(() =>
      render(source({ lines: [line({ taxRule: { label: 'Moms 25%', legacyKey: undefined } })] })),
    ).toThrow(/lines\[0\]\.taxRule\.legacyKey is undefined/);

    // Nested and in arrays too — a rule built by spread from a partial object is the reachable case.
    expect(() =>
      render(source({ lines: [line({ taxRule: { label: 'M', applied: { rate: undefined } } })] })),
    ).toThrow(/taxRule\.applied\.rate is undefined/);
    expect(() =>
      render(source({ lines: [line({ taxRule: { label: 'M', steps: [{ rate: '25%' }, undefined] } })] })),
    ).toThrow(/taxRule\.steps\[1\] is undefined/);

    // `null` is fine: it survives the round trip intact, so it cannot regroup anything.
    expect(() =>
      render(source({ lines: [line({ taxRule: { label: 'Moms 25%', legacyKey: null } })] })),
    ).not.toThrow();
  });

  it('REJECTS zero-advance-width characters outside the C and Z categories (F-B)', () => {
    // ⚠️ THE CATEGORY GUARD ALONE LET THE ZWSP LAYOUT ATTACK BACK IN, WITH A DIFFERENT CODE POINT.
    // All of these are zero-advance-width and none is `Cc`/`Cf`/`Co`/`Cs`/`Zl`/`Zp`. Verification
    // measured `Kontant` + twenty U+FE0F at 40 CODE POINTS — passing the length invariant — and
    // 14 visible columns, putting the amount twenty columns left of every other amount.
    const invisible: ReadonlyArray<readonly [string, number]> = [
      ['VARIATION SELECTOR-1', 0xfe00],
      ['VARIATION SELECTOR-16', 0xfe0f],
      ['VARIATION SELECTOR-17', 0xe0100],
      ['COMBINING GRAPHEME JOINER', 0x034f],
      ['MONGOLIAN FVS1', 0x180b],
      ['HANGUL CHOSEONG FILLER', 0x115f],
      ['HANGUL JUNGSEONG FILLER', 0x1160],
      ['HANGUL FILLER', 0x3164],
      ['HALFWIDTH HANGUL FILLER', 0xffa0],
      ['BRAILLE PATTERN BLANK', 0x2800],
    ];
    for (const [name, code] of invisible) {
      expect(
        () =>
          render(
            source({ lines: [line({ description: `Kaffe${String.fromCodePoint(code)}stor` })] }),
          ),
        `${name} must be rejected`,
      ).toThrow(/contains a character that may not appear on a receipt/);
    }

    // And the attack itself, on the field the finding used.
    expect(() =>
      render(
        source({
          payments: [
            payment({ label: `Kontant${String.fromCodePoint(0xfe0f).repeat(20)}`, amountMinor: 12500n }),
          ],
        }),
      ),
    ).toThrow(/payments\[0\]\.label contains a character that may not appear on a receipt \(U\+FE0F/);
  });

  it('ACCEPTS visible combining marks, so a living-script product name renders (F-E)', () => {
    // ⚠️ THIS GUARD USED TO REJECT ALL OF `Mn`, WHICH WOULD HAVE FAILED SALES AT THE TILL. Thai
    // tone and vowel marks, Arabic harakat, Hebrew points, Devanagari matras and Vietnamese tone
    // marks are `Mn` and have NO NFC composition, so they survive normalisation and were refused:
    // a Copenhagen café could not name `ข้าวผัด` on its menu. Those marks are VISIBLE — they are
    // the word — and D-58's rule is invisible-rejected / visible-accepted, not mark-rejected.
    // The invisible members of `Mn` are a closed set and are enumerated by code point instead.
    const names: ReadonlyArray<readonly [string, string]> = [
      ['Thai', 'ข้าวผัด'],
      ['Arabic with harakat', 'قَهْوَة'],
      ['Hebrew with points', 'קָפֶה'],
      ['Devanagari', 'चाय'],
      ['Vietnamese', 'Cà phê sữa đá'],
      ['Danish', 'Rødgrød med fløde'],
    ];
    for (const [script, name] of names) {
      const text = receiptText(
        render(source({ lines: [line({ description: name })] })).bytes,
      );
      expect(text, `${script} must render`).toContain(name.normalize('NFC'));
    }

    // A bare combining mark on a base with no composed form is now ACCEPTED too — `x` + acute is
    // visible, and refusing it was the same over-reach one code point further along.
    expect(() =>
      render(source({ lines: [line({ description: `Kaffx${COMBINING_ACUTE} stor` })] })),
    ).not.toThrow();
  });

  it('still composes accented text before checking, and the order is load-bearing (D-58)', () => {
    // NFC first, forbidden-class second. `e` + acute has a composed form, so it becomes `é` and
    // the composed and decomposed spellings produce the SAME digest — which is what the ordering
    // actually buys now that visible marks are accepted. Swapping the two steps fails eight tests.
    const composed = receiptText(
      render(source({ lines: [line({ description: `Kaffe${COMBINING_ACUTE} stor` })] })).bytes,
    );
    expect(composed).toContain('Kaffé stor');
    expect(
      render(source({ lines: [line({ description: `Kaffe${COMBINING_ACUTE} stor` })] })).digest,
    ).toBe(render(source({ lines: [line({ description: 'Kaffé stor' })] })).digest);
  });

  it('BOUNDS every string, so no field can starve the wrapper of columns (F-D)', () => {
    // ⚠️ `render()` USED TO NEVER RETURN for a line `nr` of 38 or more characters. `itemBlock`
    // computes `wrapWords(description, WIDTH - width(head))` with `head` = `` `${nr}. ` ``, so at
    // 38 the budget is 0 and `wrapWords` spins forever. Measured before the fix: 37 characters
    // returned in 6 ms; 38 was killed by a timeout having never returned. That is a till that
    // stops finalising mid-sale, and it is worse than a wrong receipt because nothing reports it.
    // `transaction_line.nr` is CHECKed at 1..36 — but per D-14 `render` runs BEFORE the row is
    // inserted, so the constraint fires after the hang.
    //
    // The boundary validated string CONTENT exhaustively and string LENGTH not at all. It now
    // bounds both, at the schema's own limits wherever the schema has one.
    // Digits, so the canonical-decimal rule (D-92) accepts every one of these and only the length
    // bound can refuse them.
    expect(() => render(source({ lines: [line({ nr: '9'.repeat(36) })] }))).not.toThrow();
    for (const over of [37, 38, 39, 100]) {
      expect(
        () => render(source({ lines: [line({ nr: '9'.repeat(over) })] })),
        `nr of ${over} characters must be refused, not hang`,
      ).toThrow(/lines\[0\]\.nr is \d+ characters, over the 36 this document allows/);
    }

    // The caps mirror `0001_event_core.sql` where it has one, so a render can never succeed on
    // data the database will refuse — and is never stricter than the database either.
    const cases: ReadonlyArray<readonly [string, number, () => unknown]> = [
      // Digits, like `payments[0].nr` below: N-4 checks the RAW value against D-92 before `text()`
      // runs, so an over-long `x` string is refused as non-canonical and never reaches the length
      // bound this row exists to prove. `9`s isolate the bound.
      ['nr', 36, () => render(source({ nr: '9'.repeat(37) as never }))],
      ['transId', 36, () => render(source({ transId: 'x'.repeat(37) as never }))],
      ['empId', 36, () => render(source({ empId: 'x'.repeat(37) }))],
      ['register.registerId', 100, () =>
        render(source({ register: { registerId: 'x'.repeat(101) } }))],
      ['signature', 999, () => render(source({ signature: 'x'.repeat(1000) }))],
      ['seller.cvr', 8, () =>
        render(source({ seller: { cvr: '1'.repeat(9), name: 'Café' } }))],
      ['currency', 3, () => render(source({ currency: 'DKKK' as never }))],
      ['lines[0].lineId', 36, () => render(source({ lines: [line({ lineId: 'x'.repeat(37) })] }))],
      ['lines[0].artId', 36, () => render(source({ lines: [line({ artId: 'x'.repeat(37) })] }))],
      ['payments[0].nr', 36, () => render(source({ payments: [payment({ nr: '9'.repeat(37) })] }))],
      ['payments[0].paymentType', 36, () =>
        render(source({ payments: [payment({ paymentType: 'x'.repeat(37) })] }))],
      ['payments[0].digitalPaymentRef', 999, () =>
        render(source({ payments: [payment({ digitalPaymentRef: 'x'.repeat(1000) })] }))],
    ];
    for (const [field, cap, fn] of cases) {
      expect(fn, field).toThrow(
        new RegExp(`${field.replace(/[[\]]/g, '\\$&')} is \\d+ characters, over the ${cap} `),
      );
    }
  });

  it('refuses a tax rule that has no canonical form, naming the offending key', () => {
    const circular: Record<string, unknown> = { label: 'M' };
    circular['self'] = circular;
    expect(() => render(source({ lines: [line({ taxRule: circular })] }))).toThrow(
      /lines\[0\]\.taxRule\.self is circular/,
    );
    expect(() => render(source({ lines: [line({ taxRule: { label: 'M', f: () => 1 } })] }))).toThrow(
      /lines\[0\]\.taxRule\.f is a function/,
    );
  });
});

describe('render — the digest (P-D5)', () => {
  it('is the SHA-256 of the bytes, lowercase hex, in the shape the column CHECK accepts', () => {
    const rendered = render(source());
    expect(rendered.digest).toMatch(DIGEST_SHAPE);
    // Computed independently of the module under test.
    expect(rendered.digest).toBe(
      createHash('sha256').update(Buffer.from(rendered.bytes)).digest('hex'),
    );
    expect(receiptDigest(rendered.bytes)).toBe(rendered.digest);
  });

  it('changes when a single byte of the document changes', () => {
    const a = render(source());
    const b = render(source({ empId: '1003' }));
    expect(b.digest).not.toBe(a.digest);
  });
});

describe('render — formatting and refusals', () => {
  it('formats Danish amounts by hand, with a comma decimal and a full-stop group separator', () => {
    const text = receiptText(
      render(
        source({
          transAmntInMinor: 123456789n,
          transAmntExMinor: 98765432n,
          lines: [line({ lineAmntInMinor: 123456789n, lineAmntExMinor: 98765432n })],
          payments: [payment({ amountMinor: 123456789n })],
        }),
      ).bytes,
    );
    expect(text).toContain('1.234.567,89');
    expect(text).toContain('987.654,32');
  });

  it('renders sub-krone and zero amounts without losing a digit', () => {
    const text = receiptText(
      render(
        source({
          transAmntInMinor: 5n,
          transAmntExMinor: 0n,
          lines: [line({ lineAmntInMinor: 5n, lineAmntExMinor: 0n })],
          payments: [payment({ amountMinor: 5n })],
        }),
      ).bytes,
    );
    expect(text).toContain('0,05');
    expect(text).toContain('0,00');
  });

  it('refuses a negative magnitude rather than rendering a sign twice (P-D7)', () => {
    // The authority applies abs() before applying `amntTp`, so a caller that encoded the sign in
    // the magnitude would be silently misread downstream. Fail here, loudly, where it is cheap.
    expect(() => render(source({ transAmntExMinor: -1n }))).toThrow(/unsigned magnitudes/);
  });

  it('never invents a description it was not given', () => {
    const noDescription = receiptText(
      render(source({ lines: [line({ description: undefined, artId: 'ART-100' })] })).bytes,
    );
    expect(noDescription).toContain('ART-100');

    const noArtId = receiptText(
      render(
        source({ lines: [line({ description: undefined, artId: undefined, lineId: 'L-42' })] }),
      ).bytes,
    );
    expect(noArtId).toContain('L-42');
  });

  it('labels a training registration so it cannot be mistaken for a valid receipt (R-09)', () => {
    expect(receiptText(render(source({ trainingId: true })).bytes)).toContain(
      'IKKE GYLDIG KVITTERING',
    );
    expect(receiptText(render(source()).bytes)).not.toContain('IKKE GYLDIG');
  });

  it('trainingId false renders NO training marker, and true does (R-5)', () => {
    const valid = receiptText(render(source({ trainingId: false })).bytes);
    expect(valid).not.toContain('TRÆNING');
    expect(valid).not.toContain('IKKE GYLDIG');
    const training = receiptText(render(source({ trainingId: true })).bytes);
    expect(training).toContain('** TRÆNING - IKKE GYLDIG KVITTERING **');
  });

  it('refuses a trainingId that is not a boolean, rather than guessing (R-5)', () => {
    // `'false'` is the defect R-5 was raised about: under the old presence check it printed the
    // training label on a valid sale. None of these may be coerced in either direction.
    for (const value of ['false', 'true', 'T-1', '', 0, 1, null, undefined]) {
      expect(
        () => render(source({ trainingId: value as unknown as boolean })),
        `trainingId ${JSON.stringify(value)}`,
      ).toThrow(/trainingId must be a boolean/);
    }
  });

  it('refuses a voidTransaction that is not a boolean, rather than reading it as "not void" (N-1)', () => {
    // It used to be `source.voidTransaction === true`, so a missing or mistyped flag silently printed
    // a voided transaction as a normal sale — the same class of silent claim N-1 removed from the
    // journal write path.
    for (const value of ['false', 'true', '', 0, 1, null, undefined]) {
      expect(
        () => render(source({ voidTransaction: value as unknown as boolean })),
        `voidTransaction ${JSON.stringify(value)}`,
      ).toThrow(/voidTransaction must be a boolean/);
    }
  });

  it('shows the seller, the date and the totals a receipt must carry (R-01, R-02, R-04)', () => {
    const text = receiptText(render(source()).bytes);
    expect(text).toContain('Café Nordstjernen');
    expect(text).toContain('CVR 12345678');
    expect(text).toContain('2026-10-25');
    expect(text).toContain('Total ekskl. moms');
    expect(text).toContain('TOTAL inkl. moms (DKK)');
  });

  it('renders the tender block EXACTLY as the pointer plus the caller`s label, and nothing else', () => {
    // ⚠️ REPLACES A VACUOUS ASSERTION. The old test said the document contained no `12xxx`
    // substring — true of almost any receipt, and satisfied by a renderer that printed nothing at
    // all. `paymentType` is a POINTER to a `basics` row of basicType 12; the 12xxx domain lives on
    // THAT row and U-6 owns the mapping, so inferring one here would be a fabricated value on a
    // statutory document (CONTRACT §4.2). Asserted as exact block equality, which a renderer that
    // substituted a code — or dropped the pointer — cannot satisfy.
    const all = lines(
      render(
        source({
          transAmntInMinor: 5000n,
          transAmntExMinor: 4000n,
          payments: [
            payment({ nr: '1', paymentType: '101', label: 'Kontant', amountMinor: 2500n }),
            payment({ nr: '2', paymentType: '102', label: undefined, amountMinor: 2500n }),
          ],
        }),
      ).bytes,
    );
    const start = all.indexOf('BETALING');
    expect(start).toBeGreaterThan(0);
    expect(all.slice(start, all.indexOf(RULE, start))).toEqual([
      'BETALING',
      'Kontant (101)                      25,00',
      '102                                25,00',
    ]);
  });

  it('publishes a stable renderer version and content type, stored with every document', () => {
    // v2 (D-92): tenders are ordered by `nr`, no longer by content. Same bytes for both goldens and
    // for every source whose tenders' `nr` order matches their content order; different bytes
    // otherwise, which is why this is a new version and not an edit to v1.
    expect(RENDERER_VERSION).toBe('text-40col-da-v2');
    expect(RECEIPT_CONTENT_TYPE).toBe('text/plain; charset=utf-8');
    const rendered = render(source());
    expect(rendered.rendererVersion).toBe(RENDERER_VERSION);
    expect(rendered.contentType).toBe(RECEIPT_CONTENT_TYPE);
  });
});

describe('render — the module`s own purity, read from its source', () => {
  /**
   * ⚠️ A WEAK TEST, AND NAMED AS ONE. It greps this one file, so it cannot see a clock reached
   * through an import, and a determined author could defeat it with a computed property name. It
   * is a tripwire against the ACCIDENTAL edit — someone reaching for `toLocaleString` to make an
   * amount look nicer — not a proof. The proofs are the golden bytes and the AC-3 tests above.
   */
  it('contains no clock, locale, randomness, environment or filesystem call', () => {
    const text = readFileSync(RENDER_TS, 'utf8');
    // Strip comments first: this file DISCUSSES `Intl` and `Date` at length, and a naive grep
    // would fail on the documentation that exists to prevent the very thing it is checking for.
    const code = text
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('//'))
      .join('\n');
    // Word-bounded, so `transDate` — a STRING the caller supplies, already rendered to
    // Europe/Copenhagen — is not mistaken for the `Date` constructor.
    for (const banned of [
      /\bDate\b/,
      /\bIntl\b/,
      /toLocale[A-Z]/,
      /Math\.random/,
      /randomUUID/,
      /process\.env/,
      /node:fs/,
      /performance\.now/,
    ]) {
      expect(code, `render.ts must not reference ${String(banned)}`).not.toMatch(banned);
    }
  });

  it('carries no raw control or bidirectional character in its own source', () => {
    // The sanitiser's character class and the key separator are written as `\uXXXX` ESCAPES. A raw
    // U+0000 in source is invisible in review — exactly the property this module refuses to allow
    // in the documents it produces, so it should not tolerate it in itself either.
    const text = readFileSync(RENDER_TS, 'utf8');
    for (const ch of text) {
      const code = ch.codePointAt(0) ?? 0;
      const raw =
        (code <= 0x1f && ch !== '\n' && ch !== '\r') ||
        (code >= 0x7f && code <= 0x9f) ||
        (code >= 0x202a && code <= 0x202e) ||
        (code >= 0x2066 && code <= 0x2069);
      expect(raw, `raw U+${code.toString(16)} in render.ts`).toBe(false);
    }
  });
});
