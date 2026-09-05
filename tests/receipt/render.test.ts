/**
 * U-5's renderer gate — PLAN.md §6 U-5's first, third and fourth verifications.
 *
 * These tests run on both legs (PGlite locally, real Postgres 17 in CI) but touch no database:
 * `render` is pure by construction and takes a value object, not a row (D-14, CONTRACT §7.4).
 *
 * *** WHAT THESE TESTS ARE DESIGNED NOT TO BE. *** The U-1 review BLOCKED a unit whose 103 tests
 * were largely one spelling each over a matrix, none of which could catch the narrowing that let
 * three bypasses through. So the assertions below are chosen to be DISCRIMINATING: several of them
 * name the plausible broken implementation they exist to reject, and the J-24 test in particular is
 * built to fail against the obvious wrong answer (print a minus sign) rather than merely to pass
 * against the right one.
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
} from '../../src/receipt/render';
import { GOLDEN, VAT_20, VAT_25, line, payment, source } from './fixture';

const HERE = dirname(fileURLToPath(import.meta.url));
const golden = (name: string): Buffer => readFileSync(join(HERE, 'golden', `${name}.txt`));

/** The exact CHECK on `journal_transaction.receipt_digest` in `0001_event_core.sql`. */
const DIGEST_SHAPE = /^[0-9a-f]{64}$/;

const lines = (bytes: Uint8Array): string[] => receiptText(bytes).split('\n');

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

  it('pins the exact bytes of every golden document, so a change cannot land quietly', () => {
    // ⚠️ IF THIS FAILS, THE OUTPUT BYTES CHANGED. That is allowed — but it REQUIRES a new
    // `RENDERER_VERSION`, because `rendered_receipt` stores the version WITH the bytes and a
    // receipt is only reproducible against the renderer that made it. Do not regenerate the
    // golden file and move on; bump the version, and leave the old golden in place.
    for (const { name, source: src } of GOLDEN) {
      expect(receiptText(render(src).bytes), `golden/${name}.txt`).toBe(
        golden(name).toString('utf8'),
      );
    }
  });

  it('renders in bytes that carry no platform, clock or locale dependence', () => {
    for (const { name, source: src } of GOLDEN) {
      const text = receiptText(render(src).bytes);
      expect(text, name).not.toContain('\r');
      expect(text.endsWith('\n'), `${name} ends with exactly one newline`).toBe(true);
      expect(text.endsWith('\n\n'), name).toBe(false);
      // A non-breaking space is what `Intl.NumberFormat` emits as a group separator in several
      // locales. Its absence is evidence the hand-rolled formatter is the one that ran.
      expect(text, name).not.toContain(String.fromCharCode(0x00a0));
      expect(text, name).not.toContain(String.fromCharCode(0x202f));
      for (const l of text.split('\n')) {
        expect(l, `trailing whitespace in ${name}: ${JSON.stringify(l)}`).toBe(l.trimEnd());
        // Code points, not UTF-16 units: `æ` and `é` occupy one column of paper each.
        expect([...l].length, `${name}: ${l}`).toBeLessThanOrEqual(40);
      }
    }
  });

  it('derives its ordering from the data, not from the caller`s array order', () => {
    // A renderer that walked `source.lines` in the order handed to it would produce different
    // bytes here — and would then produce different bytes again when the same transaction was
    // re-read from a database, where row order is whatever the planner chose.
    const forwards = source({
      lines: [
        line({ nr: '1', lineId: 'L1' }),
        line({ nr: '2', lineId: 'L2', description: 'Kage' }),
        line({ nr: '10', lineId: 'L10', description: 'Te' }),
      ],
      payments: [
        payment({ paymentType: '101', label: 'Kontant', amountMinor: 2500n }),
        payment({ paymentType: '102', label: 'Dankort', amountMinor: 2500n }),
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

  it('renders two identical split tenders identically, so their order cannot be observed', () => {
    // `transaction_payment` has no business ordering key until D-21's migration lands, so the
    // renderer sorts payments by CONTENT. This is the case that makes that sound: two legitimate
    // 25,00 cash tenders on one 50,00 sale tie on every field, and ties are unobservable.
    const twice = source({
      transAmntInMinor: 5000n,
      transAmntExMinor: 4000n,
      payments: [payment({ amountMinor: 2500n }), payment({ amountMinor: 2500n })],
    });
    const text = receiptText(render(twice).bytes);
    expect(text.split('Kontant (101)').length - 1).toBe(2);
    expect(render(twice).bytes).toEqual(render(source({ ...twice })).bytes);
  });
});

describe('render — J-24, positive and negative amounts visibly distinguished', () => {
  const increase = source({ amntTp: 'C', lines: [line({ amntTp: 'C' })] });
  const decrease = source({ amntTp: 'D', lines: [line({ amntTp: 'D' })] });

  it('distinguishes direction by a WORD, not only by a sign character', () => {
    const plus = receiptText(render(increase).bytes);
    const minus = receiptText(render(decrease).bytes);
    expect(plus).not.toBe(minus);

    // *** THE DISCRIMINATING ASSERTION. *** Delete every `-` from both documents. If the only
    // difference between a sale and a return were the minus sign — the obvious implementation, and
    // the one P-D7/S-2 shows is worthless downstream, because the authority applies abs() before
    // applying `amntTp` and swallows the sign — the two would now be identical and this fails.
    const stripped = (text: string): string => text.replaceAll('-', '');
    expect(stripped(minus)).not.toBe(stripped(plus));
  });

  it('states the direction in a full-width banner and beside every directed amount', () => {
    const minus = lines(render(decrease).bytes);
    expect(minus.some((l) => l.includes('** RETUR **'))).toBe(true);
    expect(minus.filter((l) => l.includes('RETUR')).length).toBeGreaterThan(1);

    const plus = receiptText(render(increase).bytes);
    expect(plus).toContain('** SALG **');
    // A sale must not be marked as a return anywhere, or the marker means nothing.
    expect(plus).not.toContain('RETUR');
  });

  it('shows a mixed transaction`s directions per line rather than netting them away', () => {
    const mixed = receiptText(
      render(
        source({
          lines: [
            line({ nr: '1', lineId: 'L1', amntTp: 'C' }),
            line({ nr: '2', lineId: 'L2', description: 'Retur kage', amntTp: 'D' }),
          ],
        }),
      ).bytes,
    );
    const items = mixed.slice(mixed.indexOf('VARER'), mixed.indexOf('Total ekskl.'));
    expect(items).toContain('Kaffe, stor');
    expect(items).toContain('Retur kage');
    expect(items.split('RETUR').length - 1).toBe(1);
  });
});

describe('render — AC-3, the tax rule lives on the line', () => {
  it('prints the rule recorded ON THE LINE, so a rate change cannot reach a historical receipt', () => {
    // Same transaction, same amounts, different recorded rule. If the renderer looked a rate up
    // anywhere — a constant, a config, a clock-dependent table — these two would render the same.
    const at25 = render(source({ lines: [line({ taxRule: VAT_25 })] }));
    const at20 = render(source({ lines: [line({ taxRule: VAT_20 })] }));
    expect(receiptText(at25.bytes)).toContain('Moms 25%');
    expect(receiptText(at20.bytes)).toContain('Moms 20%');
    expect(at20.bytes).not.toEqual(at25.bytes);
  });

  it('keeps two different rules in two VAT groups even when their labels collide', () => {
    // The grouping key is the WHOLE rule, canonicalised — not its label. Two rules that print the
    // same but differ underneath must not be silently summed into one VAT figure.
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

  it('is not confused by key order inside the rule object', () => {
    // Object insertion order is not part of the data and must never reach the bytes.
    const a = render(source({ lines: [line({ taxRule: { label: 'Moms 25%', code: 'X' } })] }));
    const b = render(source({ lines: [line({ taxRule: { code: 'X', label: 'Moms 25%' } })] }));
    expect(b.bytes).toEqual(a.bytes);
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
    expect(receiptText(render(source({ trainingId: 'T-1' })).bytes)).toContain(
      'IKKE GYLDIG KVITTERING',
    );
    expect(receiptText(render(source()).bytes)).not.toContain('IKKE GYLDIG');
  });

  it('shows the seller, the date and the totals a receipt must carry (R-01, R-02, R-04)', () => {
    const text = receiptText(render(source()).bytes);
    expect(text).toContain('Café Nordstjernen');
    expect(text).toContain('CVR 12345678');
    expect(text).toContain('2026-10-25');
    expect(text).toContain('Total ekskl. moms');
    expect(text).toContain('TOTAL inkl. moms (DKK)');
  });

  it('shows the payment pointer itself, never a guessed 12xxx code', () => {
    const text = receiptText(render(source()).bytes);
    expect(text).toContain('Kontant (101)');
    // `paymentType` is a pointer to a `basics` row of basicType 12; the 12xxx domain lives on THAT
    // row and U-6 owns the mapping. Inferring one here would be a fabricated value on a statutory
    // document (CONTRACT §4.2).
    expect(text).not.toMatch(/\b12[0-9]{3}\b/);
  });

  it('publishes a stable renderer version and content type, stored with every document', () => {
    expect(RENDERER_VERSION).toBe('text-40col-da-v1');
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
    const text = readFileSync(join(HERE, '..', '..', 'src', 'receipt', 'render.ts'), 'utf8');
    // Strip comments first: this file DISCUSSES `Intl` and `Date` at length, and a naive grep
    // would fail on the documentation that exists to prevent the very thing it is checking for.
    const code = text
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('//'))
      .join('\n');
    // Word-bounded, so `transDate` -- a STRING the caller supplies, already rendered to
    // Europe/Copenhagen -- is not mistaken for the `Date` constructor.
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
});
