/**
 * Shared by src/drawer/payload-checks.ts too: reports is the pure lower layer, and moving this into src/drawer would need
 * another entry in the AC-Z.16 allow-list for the period checks, so the unusual drawer -> reports direction stays (D-793).
 *
 * Strict shape helpers for the day-end payloads (item 7, U-D0). Pure: no DB, no node.
 *
 * Each `check*` returns `null` when the value is fine, or a short reason naming the field. The payload is
 * ours, so a refusal is a bug in the builder, not user input; the callers either test `=== null` (the
 * `is*` guards) or throw a `TypeError` carrying the reason (the `assert*` wrappers).
 */

export const MINOR_TEXT_RE = /^(?:0|[1-9][0-9]*)$/;
export const SIGNED_MINOR_TEXT_RE = /^(?:0|-?[1-9][0-9]*)$/;   // optional leading '-', never '-0'
export const NR_TEXT_RE = /^[1-9][0-9]*$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;   // case-insensitive, as src/reports/dates.ts

export type Reason = string | null;

/** Plain objects only (no array, class instance or null-prototype object), with EXACTLY these keys. */
export function exactRecord(value: unknown, field: string, keys: readonly string[]): { readonly r?: Record<string, unknown>; readonly bad?: string } {
  if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype) {
    return { bad: `${field} must be a plain object` };
  }
  const r = value as Record<string, unknown>;
  const have = Object.keys(r);
  for (const k of have) if (!keys.includes(k)) return { bad: `${field}.${k} is an unknown key` };
  for (const k of keys) if (!Object.prototype.hasOwnProperty.call(r, k)) return { bad: `${field}.${k} is missing` };
  return { r };
}

export function textMatching(v: unknown, field: string, re: RegExp, what: string): Reason {
  return typeof v === 'string' && re.test(v) ? null : `${field} must be ${what} text`;
}
export const minorText = (v: unknown, f: string): Reason => textMatching(v, f, MINOR_TEXT_RE, 'canonical minor-unit');
export const signedMinorText = (v: unknown, f: string): Reason => textMatching(v, f, SIGNED_MINOR_TEXT_RE, 'canonical signed minor-unit');
export const nrText = (v: unknown, f: string): Reason => textMatching(v, f, NR_TEXT_RE, 'a consecutive-number');
export const uuidText = (v: unknown, f: string): Reason => textMatching(v, f, UUID_RE, 'a UUID');
export const nonEmptyText = (v: unknown, f: string): Reason => (typeof v === 'string' && v.length > 0 ? null : `${f} must be non-empty text`);

export function nullable(v: unknown, f: string, check: (v: unknown, f: string) => Reason): Reason {
  return v === null ? null : check(v, f);
}

export function safeInt(v: unknown, f: string, min: number): Reason {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= min ? null : `${f} must be an integer >= ${min}`;
}

export function arrayOf(v: unknown, f: string, check: (v: unknown, f: string) => Reason, minLength = 0): Reason {
  if (!Array.isArray(v)) return `${f} must be an array`;
  if (v.length < minLength) return `${f} must hold at least ${minLength} element(s)`;
  for (let i = 0; i < v.length; i++) {
    const bad = check(v[i], `${f}[${i}]`);
    if (bad !== null) return bad;
  }
  return null;
}

export function firstProblem(...checks: Reason[]): Reason {
  for (const c of checks) if (c !== null) return c;
  return null;
}

/** Throws a `TypeError` naming the first problem; returns the value typed. */
export function assertNoProblem<T>(value: unknown, problem: Reason, what: string): T {
  if (problem !== null) throw new TypeError(`${what}: ${problem}`);
  return value as T;
}
