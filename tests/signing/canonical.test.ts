/**
 * AC-8 — the canonical form. Build unit U-2.
 *
 * The most valuable assertions in this file are the ones that check our formatter against the
 * S-2 REFERENCE VECTORS rather than against a restatement of the format string. A test that
 * rebuilds the expected message from the same list of fields the implementation uses proves only
 * that the file is self-consistent.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { asConsecutiveNumber, asTransId, CHAIN_HEAD_SEED } from '../../src/contract/types';
import {
  CanonicalFormatError,
  CANONICAL_SEPARATOR_COUNT,
  canonicalMessage,
  formatAmount,
} from '../../src/format/canonical';

interface Vector {
  readonly id: string;
  readonly message: string;
  readonly signature: string;
  readonly traps: { readonly single_hash: string; readonly hex_misread: string };
}

const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/authority-vectors.json', import.meta.url), 'utf8'),
) as {
  canonical_form: { format: string; separator_count: number; chain_head_seed: string };
  vectors: Vector[];
};

/** The 11 fields of `v1-chain-head`, as separate values rather than as a pre-joined string. */
const chainHeadFields = {
  previousSignature: CHAIN_HEAD_SEED,
  nr: asConsecutiveNumber('123456789'),
  transId: asTransId('11334455'),
  transType: 'CASHSAL',
  transDate: '2024-01-29',
  transTime: '23:59:59',
  empId: '1003',
  transAmntIn: 125_000n,
  transAmntEx: 100_000n,
  registerId: '123.45678-A',
  companyIdent: '12345678',
};

describe('canonical form (AC-8)', () => {
  it('reproduces the S-2 reference vector byte for byte', () => {
    const expected = fixture.vectors.find((v) => v.id === 'v1-chain-head')!;
    expect(canonicalMessage(chainHeadFields)).toBe(expected.message);
  });

  it('reproduces the chain-link vector, whose predecessor is a 512-character base64 signature', () => {
    const head = fixture.vectors.find((v) => v.id === 'v1-chain-head')!;
    const link = fixture.vectors.find((v) => v.id === 'v2-chain-link')!;
    const message = canonicalMessage({
      previousSignature: head.signature,
      nr: asConsecutiveNumber('123456790'),
      transId: asTransId('11334456'),
      transType: 'CASHSAL',
      transDate: '2024-01-30',
      transTime: '00:00:01',
      empId: '1003',
      // Both amounts absent — §4.4 requires "0.00", never an empty field.
      transAmntIn: 0n,
      transAmntEx: 0n,
      registerId: '123.45678-A',
      companyIdent: '12345678',
    });
    expect(message).toBe(link.message);
  });

  it('emits exactly ten separators, which is what the authority parses on', () => {
    const message = canonicalMessage(chainHeadFields);
    expect(message.split(';').length - 1).toBe(CANONICAL_SEPARATOR_COUNT);
    expect(CANONICAL_SEPARATOR_COUNT).toBe(fixture.canonical_form.separator_count);
  });

  it('places every field in the published order', () => {
    // Derived from the FIXTURE's format string, not from our own field list.
    const fieldNames = fixture.canonical_form.format.split(';');
    const values = canonicalMessage(chainHeadFields).split(';');
    expect(fieldNames).toHaveLength(11);
    expect(values).toHaveLength(11);
    expect(Object.fromEntries(fieldNames.map((n, i) => [n, values[i]]))).toEqual({
      previous_signature: '0',
      nr: '123456789',
      transID: '11334455',
      transType: 'CASHSAL',
      transDate: '2024-01-29',
      transTime: '23:59:59',
      empID: '1003',
      transAmntIn: '1250.00',
      transAmntEx: '1000.00',
      registerID: '123.45678-A',
      companyIdent: '12345678',
    });
  });

  it('seeds a chain head with the literal one-character string 0 (AC-6)', () => {
    expect(CHAIN_HEAD_SEED).toBe('0');
    expect(CHAIN_HEAD_SEED).toBe(fixture.canonical_form.chain_head_seed);
    expect(canonicalMessage(chainHeadFields).startsWith('0;')).toBe(true);
    // Not "00", not "", not "null".
    expect(canonicalMessage(chainHeadFields).startsWith('00;')).toBe(false);
  });
});

describe('amount formatting', () => {
  it.each([
    [0n, '0.00'],
    [1n, '0.01'],
    [99n, '0.99'],
    [100n, '1.00'],
    [125_000n, '1250.00'],
    [100_000_000_000n, '1000000000.00'],
  ])('renders %s minor units as %s', (minor, expected) => {
    expect(formatAmount(minor)).toBe(expected);
  });

  it('never uses a thousand separator', () => {
    expect(formatAmount(123_456_789n)).toBe('1234567.89');
  });

  it('renders an absent amount as "0.00" and never as an empty field', () => {
    // §4.4, corroborated by signature-guideline v1.5.2 §4.2: "cannot be left empty or excluded".
    expect(formatAmount(0n)).toBe('0.00');
    expect(formatAmount(0n)).not.toBe('');
  });

  it('stays exact past the range where a float would not (C7 — no float, at any layer)', () => {
    // 92_233_720_368_547_758.07 has no double-precision representation. bigint division does.
    expect(formatAmount(9_223_372_036_854_775_807n)).toBe('92233720368547758.07');
  });

  it('REJECTS a negative magnitude, because nothing downstream would (P-D7)', () => {
    // The authority applies abs() before applying the amntTp sign, so `-50.00` with amntTp=C is
    // read as +50.00 — silently. `Amount2decimals` has no minInclusive, so the XSD passes it too.
    expect(() => formatAmount(-5_000n)).toThrow(CanonicalFormatError);
    expect(() => formatAmount(-5_000n)).toThrow(/silently swallowed/);
  });
});

describe('field values that would silently corrupt the signed string', () => {
  const withField = (patch: Partial<typeof chainHeadFields>) =>
    canonicalMessage({ ...chainHeadFields, ...patch });

  it('rejects a field containing the separator, which would re-partition the message', () => {
    // There is no published escape. Left unchecked, an empID of "10;03" produces a message with
    // eleven separators that the authority reads with every later field shifted one position.
    expect(() => withField({ empId: '10;03' })).toThrow(/re-partition/);
  });

  it('rejects an embedded line break', () => {
    expect(() => withField({ registerId: 'REG\n01' })).toThrow(/line break/);
  });

  it('rejects an empty field', () => {
    // Signature guideline v1.5.2 §4.2: a value "cannot be left empty or excluded".
    expect(() => withField({ empId: '' })).toThrow(/cannot be left empty or excluded/);
  });

  it('an empty value would NOT have shifted the later fields — omission is the shifting bug', () => {
    // Pinning the mechanism the comment on `assertFieldSafe` used to get wrong (F-2). An empty
    // value removes no separator: the count stays 10, the authority's gate still passes, and the
    // empty value is read in its own correct slot. The rule above rests on the guideline saying
    // so, not on a positional shift. Field OMISSION is what shifts, and the separator-count guard
    // at the end of `canonicalMessage` is what catches that.
    const withEmpty = ['0', '1', 'T1', 'CASHSAL', '2024-01-29', '23:59:59', '', '1.00', '1.00', 'R', '12345678'];
    expect(withEmpty.join(';').split(';').length - 1).toBe(CANONICAL_SEPARATOR_COUNT);
    expect(withEmpty.join(';').split(';')[7]).toBe('1.00'); // transAmntIn still in slot 7
  });

  it('rejects leading or trailing whitespace, which is invisible in every report', () => {
    expect(() => withField({ registerId: ' REG01' })).toThrow(/whitespace/);
    expect(() => withField({ companyIdent: '12345678 ' })).toThrow();
  });

  it('rejects a malformed transDate', () => {
    expect(() => withField({ transDate: '29-01-2024' })).toThrow(/YYYY-MM-DD/);
    expect(() => withField({ transDate: '2024-1-29' })).toThrow(/YYYY-MM-DD/);
  });

  it('rejects a transTime carrying a fractional second', () => {
    // An unqualified Postgres `time` column is time(6) and round-trips '23:59:59.789' intact, so
    // the signed string would stop re-deriving from the row it came from.
    expect(() => withField({ transTime: '23:59:59.789' })).toThrow(/hh:mm:ss/);
    expect(() => withField({ transTime: '23:59' })).toThrow(/hh:mm:ss/);
  });

  it('requires companyIdent to be exactly the 8-digit CVR', () => {
    expect(() => withField({ companyIdent: 'DK12345678' })).toThrow(/8 digits/);
    expect(() => withField({ companyIdent: '1234567' })).toThrow(/8 digits/);
    // And NOT the leverandør identity from our certificate (AC-10).
    expect(() => withField({ companyIdent: 'NTRDK-99999999' })).toThrow(/8 digits/);
  });

  it('rejects a previous signature longer than String999', () => {
    expect(() => withField({ previousSignature: 'A'.repeat(1000) })).toThrow(/String999/);
  });
});
