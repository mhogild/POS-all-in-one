/**
 * U-2e — `saftFileName` (PLAN §4.4, §U-2e; RESEARCH §1 "File name").
 *
 * The pattern is the one Skattestyrelsen's v1.0.9 naming check enforces
 * (`modules/validate_naming.py`): the stem split on `_` gives the prefix `SAF-T Cash Register`,
 * an 8-digit CVR, a 14-digit `YYYYMMDDhhmmss` with year in [1970, 2050), then two single digits
 * 1–9. v2.0 O-4 allows one file only, so it always ends `_1_1` (D-198).
 * The timestamp is Danish local time, DST-adjusted (v1.5.3 §2.2, same as header timeCreated).
 */
import { describe, expect, it } from 'vitest';
import { saftFileName } from '../../src/export/file-name';

/** A port of v1.0.9's `validate_naming.py` acceptance rule, so the test checks THEIR rule. */
function passesV109Naming(fileName: string): boolean {
  if (!fileName.endsWith('.xml')) return false;
  const parts = fileName.slice(0, -'.xml'.length).split('_');
  // v1.0.9 accepts 5 parts (prefix with spaces) or 7 (prefix words joined by `_`).
  let rest: string[];
  if (parts.length === 5) {
    if (parts[0] !== 'SAF-T Cash Register') return false;
    rest = parts.slice(1);
  } else if (parts.length === 7) {
    if (parts.slice(0, 3).join(' ') !== 'SAF-T Cash Register') return false;
    rest = parts.slice(3);
  } else {
    return false;
  }
  const [cvr, ts, n, m] = rest as [string, string, string, string];
  if (!/^\d{8}$/.test(cvr)) return false;
  if (!/^\d{14}$/.test(ts)) return false;
  const year = Number(ts.slice(0, 4));
  const month = Number(ts.slice(4, 6));
  const day = Number(ts.slice(6, 8));
  const hour = Number(ts.slice(8, 10));
  const minute = Number(ts.slice(10, 12));
  const second = Number(ts.slice(12, 14));
  if (!(year >= 1970 && year < 2050 && month > 0 && month <= 12 && day > 0 && day <= 31)) return false;
  if (!(hour < 24 && minute <= 60 && second <= 60)) return false;
  return [n, m].every((d) => /^[1-9]$/.test(d));
}

describe('saftFileName', () => {
  it('renders a CEST instant in Danish summer time (UTC+2)', () => {
    // 12:30:00Z on 1 October 2026 is 14:30:00 in Copenhagen (CEST).
    const name = saftFileName('12345678', new Date('2026-10-01T12:30:00.000Z'));
    expect(name).toBe('SAF-T Cash Register_12345678_20261001143000_1_1.xml');
    expect(passesV109Naming(name)).toBe(true);
  });

  it('renders a CET instant in Danish winter time (UTC+1)', () => {
    // 13:30:00Z on 1 December 2026 is 14:30:00 in Copenhagen (CET).
    const name = saftFileName('12345678', new Date('2026-12-01T13:30:00.000Z'));
    expect(name).toBe('SAF-T Cash Register_12345678_20261201143000_1_1.xml');
    expect(passesV109Naming(name)).toBe(true);
  });

  it('rolls the Copenhagen calendar date past UTC midnight', () => {
    // 23:15:07Z on 31 December 2026 is already 00:15:07 on 1 January 2027 in Copenhagen.
    expect(saftFileName('87654321', new Date('2026-12-31T23:15:07.000Z'))).toBe(
      'SAF-T Cash Register_87654321_20270101001507_1_1.xml',
    );
  });

  it('keeps a leading-zero CVR as eight digits', () => {
    expect(saftFileName('01234567', new Date('2026-06-15T10:00:00.000Z'))).toBe(
      'SAF-T Cash Register_01234567_20260615120000_1_1.xml',
    );
  });

  it.each(['1234567', '123456789', '1234567A', '', '12 34567'])(
    'refuses a CVR v1.0.9 would reject: %j',
    (cvr) => {
      expect(() => saftFileName(cvr, new Date('2026-10-01T12:30:00.000Z'))).toThrow(/CVR/);
    },
  );

  it('refuses an invalid Date', () => {
    expect(() => saftFileName('12345678', new Date('not a date'))).toThrow();
  });

  it('refuses an instant whose year v1.0.9 rejects (outside 1970–2049)', () => {
    expect(() => saftFileName('12345678', new Date('2050-06-01T10:00:00.000Z'))).toThrow(/year/);
  });
});
