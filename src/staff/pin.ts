/**
 * Staff PIN policy, hashing and verification — AUTH-DESIGN §1.1, §1.4; build unit U-A1
 * (D-468, D-469, D-470, D-479).
 *
 * =====================================================================================
 *  THE CONSTRUCTION (AUTH-DESIGN §1.1). Read this before changing a character below it.
 * =====================================================================================
 *
 *   k_company = HKDF-SHA256(ikm = pepper[v], salt = "pos/pin/v1", info = companyId, 32 bytes)
 *   pre       = HMAC-SHA256(k_company, employeeId ‖ 0x00 ‖ pin)     // binds PIN to employee + tenant
 *   verifier  = scrypt(pre, salt = 16 random bytes, N=2^15, r=8, p=1, 32 bytes, maxmem 64 MiB)
 *   compare   = crypto.timingSafeEqual
 *
 * - SELECT-EMPLOYEE-THEN-PIN (D-468). The PIN is never a lookup key: every function here takes
 *   the employee the caller already selected. PINs are not unique; nothing here could find an
 *   employee from a PIN, and nothing should be added that could.
 * - The pepper (`PepperPort`, `pepper.ts`) is the real control. A copy of the stored credential
 *   without the pepper cannot be verified or attacked offline.
 * - Async `crypto.scrypt` only — the sync form would stall every till served by this process.
 *   `maxmem` is explicit: N=2^15, r=8 needs exactly 32 MiB, which is Node's default ceiling, so a
 *   later parameter bump would otherwise fail at runtime rather than at review.
 * - Parameters, salt, KDF name and pepper version travel WITH the credential, so raising the
 *   parameters, rotating the pepper or moving to Argon2id is a lazy re-enrol (`needsRehash`), not a
 *   migration.
 * - An unknown employee, or one with no PIN, is verified against a dummy credential through the
 *   SAME code path (one HKDF, one HMAC, one scrypt at the current parameters), so the "has a PIN"
 *   bit does not leak through timing.
 * - PIN length is NOT stored: every verifier is 32 bytes whatever the PIN's length.
 *
 * *** THE PIN NEVER LEAVES THIS MODULE. *** It never enters an `Error` message, a log line or a
 * returned object; refusals are closed-enum reasons. `tests/staff/pin.test.ts` sets, verifies and
 * refuses a distinctive PIN and fails if it appears in any error, stack, console call or result.
 * The PIN is handled as a `Buffer` and zeroed after use (best effort: the caller's JS string is
 * immutable and cannot be wiped).
 *
 * Attempt counting and locks live in `pin-attempts.ts` (U-A2b, under row lock, refusing BEFORE scrypt runs).
 * Throttled per register before any transaction or scrypt (`register-throttle.ts`, U-A2c). Exposure only through a reviewed route unit meeting PLAN-AUTH-UNITS §5.
 * (D-499 (h) retired 2026-10-31, merge-queue row 35, D-582; D-499 (a)–(g) stay in force.)
 * NOT HERE: who may set a PIN (U-A5), any route.
 */
import {
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';

import { PepperVersionUnavailableError, type PepperPort } from './pepper';

// ---------------------------------------------------------------------------------------------
// Parameters
// ---------------------------------------------------------------------------------------------

/** Construction version. Bumping it means a new HKDF salt and a new encoded prefix. */
export const PIN_SCHEME_VERSION = 1;

/** HKDF salt: domain separation for this construction, AUTH-DESIGN §1.1. */
const HKDF_SALT = Buffer.from('pos/pin/v1', 'utf8');
const DERIVED_KEY_BYTES = 32;
const SALT_BYTES = 16;

/** 64 MiB, explicit (AUTH-DESIGN §1.1). The current parameters need exactly 32 MiB. */
export const SCRYPT_MAXMEM = 64 * 1024 * 1024;

export interface ScryptParams {
  /** CPU/memory cost; a power of two. */
  readonly N: number;
  readonly r: number;
  readonly p: number;
  /** Verifier length in bytes. Always 32 under scheme 1. */
  readonly keyLen: number;
}

/** The parameters new credentials are enrolled under (D-469). Below OWASP's N=2^17 on purpose. */
export const CURRENT_SCRYPT_PARAMS: ScryptParams = Object.freeze({
  N: 2 ** 15,
  r: 8,
  p: 1,
  keyLen: DERIVED_KEY_BYTES,
});

/**
 * Bounds on parameters READ FROM A STORED CREDENTIAL. A tampered or corrupt row must not be able to
 * make one verification cost minutes. `SCRYPT_MAXMEM` bounds N·r; these bound the rest.
 */
const MIN_LOG2_N = 14; // a row below 2^14 is a downgrade: refused as corrupt, never verified
const MAX_LOG2_N = 20;
const MAX_R = 32;
const MAX_P = 4;
/** CPU budget N·r·p: 4× the current 2^15·8·1 = 2^18. */
const MAX_COST = 2 ** 20;

/** Longest PIN-shaped input accepted before any crypto (a real PIN is ≤ 6 digits). */
export const MAX_PIN_INPUT_LENGTH = 64;

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

export type PinRole = 'staff' | 'manager';

/** Closed enum. A refusal names the rule, never the PIN. */
export type PinPolicyRefusal =
  | 'not_digits'
  | 'wrong_length'
  | 'all_same'
  | 'straight_run'
  | 'repeated_pattern'
  | 'keypad_pattern'
  | 'blocklisted'
  | 'confirmation_mismatch';

/** Allowed PIN lengths per role (AUTH-DESIGN §1.4, D-470): staff 4–6, managers exactly 6. */
export const PIN_LENGTH: Readonly<Record<PinRole, { readonly min: number; readonly max: number }>> =
  Object.freeze({
    staff: Object.freeze({ min: 4, max: 6 }),
    manager: Object.freeze({ min: 6, max: 6 }),
  });

/**
 * The explicit list the design names (AUTH-DESIGN §1.4: "`1212`, `2580`, `0000`…"). The "…" is
 * carried by RULES in `checkPinPolicy` (all-same, runs, repeated units, doubled pairs, keypad
 * lines), so every entry here is also caught by a rule; the list is kept for traceability and as a
 * backstop if a rule is ever narrowed.
 */
export const PIN_BLOCKLIST: ReadonlySet<string> = new Set(['1212', '2580', '0000']);

/** One stored credential — the columns AUTH-DESIGN §1.3 names, minus the lock state (U-A2). */
export interface PinCredential {
  readonly scheme: typeof PIN_SCHEME_VERSION;
  readonly kdf: 'scrypt';
  readonly params: ScryptParams;
  readonly pepperVersion: number;
  /** 16 random bytes, per credential. */
  readonly salt: Buffer;
  /** `params.keyLen` bytes. */
  readonly verifier: Buffer;
}

export type PinPolicyResult = { readonly ok: true } | { readonly ok: false; readonly refusal: PinPolicyRefusal };

export type NewPinResult =
  | { readonly ok: true; readonly credential: PinCredential }
  | { readonly ok: false; readonly refusal: PinPolicyRefusal };

export interface NewPinInput {
  readonly pin: string;
  /** The PIN entered a second time (AUTH-DESIGN §1.4: "set twice to confirm"). */
  readonly confirmation: string;
  readonly role: PinRole;
  readonly companyId: string;
  readonly employeeId: string;
}

export interface VerifyPinInput {
  readonly pin: string;
  readonly companyId: string;
  /** The employee the operator SELECTED. Never derived from the PIN (D-468). */
  readonly employeeId: string;
  /** `undefined` for an unknown employee or one with no PIN: verified against a dummy, same cost. */
  readonly credential: PinCredential | undefined;
}

export interface PinVerification {
  readonly ok: boolean;
  /** True only on a successful match whose credential is not at current params / pepper version. */
  readonly needsRehash: boolean;
}

// ---------------------------------------------------------------------------------------------
// Errors — none of them takes, stores or formats a PIN.
// ---------------------------------------------------------------------------------------------

/** A caller passed something that is not a usable input. The message names the field only. */
export class PinInputError extends Error {
  constructor(field: 'pin' | 'confirmation' | 'role' | 'companyId' | 'employeeId') {
    super(`invalid ${field}`);
    this.name = 'PinInputError';
  }
}

/** A stored credential cannot be read or uses parameters outside the accepted bounds. */
export class PinCredentialFormatError extends Error {
  constructor(detail: string) {
    super(`unreadable PIN credential: ${detail}`);
    this.name = 'PinCredentialFormatError';
  }
}

/** The KDF itself failed (e.g. parameters beyond `SCRYPT_MAXMEM`). */
export class PinHashingError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('PIN key derivation failed', options);
    this.name = 'PinHashingError';
  }
}

// ---------------------------------------------------------------------------------------------
// Policy (AUTH-DESIGN §1.4)
// ---------------------------------------------------------------------------------------------

const DIGITS_ONLY = /^[0-9]+$/;

function isStraightRun(pin: string, step: 1 | -1): boolean {
  for (let i = 1; i < pin.length; i += 1) {
    if (pin.charCodeAt(i) - pin.charCodeAt(i - 1) !== step) return false;
  }
  return true;
}

/** `1212`, `121212` (unit 2); `123123` (unit 3). Only when the unit fills the length exactly. */
function isRepeatedUnit(pin: string, unit: 2 | 3): boolean {
  if (pin.length % unit !== 0 || pin.length === unit) return false;
  return pin === pin.slice(0, unit).repeat(pin.length / unit);
}

/** `1122`, `112233`, `7733`: every pair is one digit doubled. */
function isDoubledPairs(pin: string): boolean {
  if (pin.length % 2 !== 0) return false;
  for (let i = 0; i < pin.length; i += 2) if (pin[i] !== pin[i + 1]) return false;
  return true;
}

/**
 * Lines on the phone keypad (1-2-3 on top, 0 under 8): rows and columns, each walked in both
 * directions. A PIN is a keypad pattern when it is a contiguous window of one line repeated
 * cyclically and fills the whole length: `2580`, `0852`, `5802`, `258025`, `147147`, `369`-based,
 * `456456`, `9874`-style row/column walks.
 */
const KEYPAD_LINES: readonly string[] = (() => {
  const forward = ['123', '456', '789', '147', '2580', '369'];
  return [...forward, ...forward.map((l) => l.split('').reverse().join(''))];
})();

function isKeypadLine(pin: string): boolean {
  for (const line of KEYPAD_LINES) {
    const cycled = line.repeat(Math.ceil(pin.length / line.length) + 1);
    for (let start = 0; start < line.length; start += 1) {
      if (cycled.slice(start, start + pin.length) === pin) return true;
    }
  }
  return false;
}

/**
 * Checks a NEW PIN against the rules for `role`. Pure; returns a closed-enum reason, never the PIN.
 * Straight runs do not wrap (`7890` is not a run: 0 does not follow 9).
 */
export function checkPinPolicy(pin: string, role: PinRole): PinPolicyResult {
  assertPinInput(pin, 'pin');
  if (role !== 'staff' && role !== 'manager') throw new PinInputError('role');
  const length = PIN_LENGTH[role];

  if (!DIGITS_ONLY.test(pin)) return { ok: false, refusal: 'not_digits' };
  if (pin.length < length.min || pin.length > length.max) return { ok: false, refusal: 'wrong_length' };
  if (pin.split('').every((d) => d === pin[0])) return { ok: false, refusal: 'all_same' };
  if (isStraightRun(pin, 1) || isStraightRun(pin, -1)) return { ok: false, refusal: 'straight_run' };
  if (isRepeatedUnit(pin, 2) || isRepeatedUnit(pin, 3) || isDoubledPairs(pin)) {
    return { ok: false, refusal: 'repeated_pattern' };
  }
  if (isKeypadLine(pin)) return { ok: false, refusal: 'keypad_pattern' };
  if (PIN_BLOCKLIST.has(pin)) return { ok: false, refusal: 'blocklisted' };
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// Derivation
// ---------------------------------------------------------------------------------------------

/** A PIN-shaped input: a string of at most `MAX_PIN_INPUT_LENGTH` characters. Never echoed. */
function assertPinInput(value: unknown, field: 'pin' | 'confirmation'): asserts value is string {
  if (typeof value !== 'string' || value.length > MAX_PIN_INPUT_LENGTH) throw new PinInputError(field);
}

function assertIdentifier(value: unknown, field: 'companyId' | 'employeeId'): asserts value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256 || value.includes('\u0000')) {
    throw new PinInputError(field);
  }
}

function scryptAsync(password: Buffer, salt: Buffer, params: ScryptParams): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Node validates the parameters (including `maxmem`) SYNCHRONOUSLY and throws a RangeError
    // before the callback exists; both failure routes surface as the same named error.
    try {
      scrypt(
        password,
        salt,
        params.keyLen,
        { N: params.N, r: params.r, p: params.p, maxmem: SCRYPT_MAXMEM },
        (err, derived) => {
          if (err) reject(new PinHashingError({ cause: err }));
          else resolve(derived);
        },
      );
    } catch (err) {
      reject(new PinHashingError({ cause: err }));
    }
  });
}

/**
 * The full construction for one (pepper key, company, employee, PIN, salt, params). Every buffer it
 * creates that is derived from the PIN is zeroed before it returns. The pepper key copy is zeroed
 * by the caller once `derive` settles.
 */
async function derive(
  pepperKey: Buffer,
  companyId: string,
  employeeId: string,
  pin: string,
  salt: Buffer,
  params: ScryptParams,
): Promise<Buffer> {
  const kCompany = Buffer.from(
    hkdfSync('sha256', pepperKey, HKDF_SALT, Buffer.from(companyId, 'utf8'), DERIVED_KEY_BYTES),
  );
  const pinBytes = Buffer.from(pin, 'utf8');
  let pre: Buffer | undefined;
  try {
    pre = createHmac('sha256', kCompany)
      .update(Buffer.from(employeeId, 'utf8'))
      .update(Buffer.of(0))
      .update(pinBytes)
      .digest();
    return await scryptAsync(pre, salt, params);
  } finally {
    pinBytes.fill(0);
    kCompany.fill(0);
    pre?.fill(0);
  }
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ha, hb);
}

function validateParams(params: ScryptParams): void {
  const { N, r, p, keyLen } = params;
  const log2N = Math.log2(N);
  if (!Number.isSafeInteger(N) || !Number.isInteger(log2N) || log2N < MIN_LOG2_N || log2N > MAX_LOG2_N) {
    throw new PinCredentialFormatError('scrypt N out of bounds');
  }
  if (!Number.isSafeInteger(r) || r < 1 || r > MAX_R) throw new PinCredentialFormatError('scrypt r out of bounds');
  if (!Number.isSafeInteger(p) || p < 1 || p > MAX_P) throw new PinCredentialFormatError('scrypt p out of bounds');
  // scrypt's working memory is 128·N·r bytes; refuse here rather than let the KDF fail at runtime.
  if (128 * N * r > SCRYPT_MAXMEM) throw new PinCredentialFormatError('scrypt memory beyond maxmem');
  if (N * r * p > MAX_COST) throw new PinCredentialFormatError('scrypt cost beyond budget');
  if (keyLen !== DERIVED_KEY_BYTES) throw new PinCredentialFormatError('verifier length is not 32 bytes');
}

function validateCredential(credential: PinCredential): void {
  if (credential.scheme !== PIN_SCHEME_VERSION) throw new PinCredentialFormatError('unsupported scheme');
  if (credential.kdf !== 'scrypt') throw new PinCredentialFormatError('unsupported KDF');
  validateParams(credential.params);
  if (!Number.isSafeInteger(credential.pepperVersion) || credential.pepperVersion < 1) {
    throw new PinCredentialFormatError('pepper version out of bounds');
  }
  if (!Buffer.isBuffer(credential.salt) || credential.salt.length !== SALT_BYTES) {
    throw new PinCredentialFormatError('salt is not 16 bytes');
  }
  if (!Buffer.isBuffer(credential.verifier) || credential.verifier.length !== credential.params.keyLen) {
    throw new PinCredentialFormatError('verifier length does not match its parameters');
  }
}

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------

/**
 * Enrols a new PIN for the SELECTED employee: policy (§1.4), confirmation, then the construction at
 * the current parameters under the pepper's current version. Who may call this is U-A5's question.
 */
export async function hashNewPin(input: NewPinInput, pepper: PepperPort): Promise<NewPinResult> {
  assertPinInput(input.pin, 'pin');
  assertPinInput(input.confirmation, 'confirmation');
  assertIdentifier(input.companyId, 'companyId');
  assertIdentifier(input.employeeId, 'employeeId');

  const policy = checkPinPolicy(input.pin, input.role);
  if (!policy.ok) return policy;
  if (!constantTimeStringEqual(input.pin, input.confirmation)) {
    return { ok: false, refusal: 'confirmation_mismatch' };
  }

  const { version, key } = pepper.current();
  const salt = randomBytes(SALT_BYTES);
  const params = CURRENT_SCRYPT_PARAMS;
  let verifier: Buffer;
  try {
    verifier = await derive(key, input.companyId, input.employeeId, input.pin, salt, params);
  } finally {
    key.fill(0); // the port hands out a copy (PepperPort contract); wipe it, best effort
  }
  return {
    ok: true,
    credential: { scheme: PIN_SCHEME_VERSION, kdf: 'scrypt', params: { ...params }, pepperVersion: version, salt, verifier },
  };
}

/**
 * Re-enrols a PIN that `verifyPin` has JUST accepted (lazy upgrade, `needsRehash`): the construction
 * at the current parameters under the pepper's current version, with a fresh salt. No policy check —
 * the policy governs choosing a PIN, not keeping one, so a PIN set under an older policy still
 * upgrades. Only `verifyEmployeePin` (U-A2b) calls this, after a successful match.
 */
export async function rehashVerifiedPin(
  input: { readonly pin: string; readonly companyId: string; readonly employeeId: string },
  pepper: PepperPort,
): Promise<PinCredential> {
  assertPinInput(input.pin, 'pin');
  assertIdentifier(input.companyId, 'companyId');
  assertIdentifier(input.employeeId, 'employeeId');
  const { version, key } = pepper.current();
  const salt = randomBytes(SALT_BYTES);
  const params = CURRENT_SCRYPT_PARAMS;
  let verifier: Buffer;
  try {
    verifier = await derive(key, input.companyId, input.employeeId, input.pin, salt, params);
  } finally {
    key.fill(0);
  }
  return { scheme: PIN_SCHEME_VERSION, kdf: 'scrypt', params: { ...params }, pepperVersion: version, salt, verifier };
}

/** Dummy salt and verifier for the no-credential path. Random per process; never matches. */
let dummy: { salt: Buffer; verifier: Buffer } | undefined;
function dummyMaterial(): { salt: Buffer; verifier: Buffer } {
  dummy ??= { salt: randomBytes(SALT_BYTES), verifier: randomBytes(DERIVED_KEY_BYTES) };
  return dummy;
}

/**
 * Verifies a PIN for the SELECTED employee. Always runs exactly one HKDF, one HMAC and one scrypt:
 * with no credential, against a dummy at the current parameters, and the answer is `ok: false`.
 *
 * Attempt limits are NOT here: `verifyEmployeePinAt` (pin-attempts.ts) refuses a throttled attempt
 * (`register-throttle.ts`, U-A2c) and a locked one BEFORE calling this, so neither runs scrypt
 * (AUTH-DESIGN §1.1, §2). Exposure only through a reviewed route unit meeting PLAN-AUTH-UNITS §5
 * (D-499 (h) retired 2026-10-31, merge-queue row 35).
 *
 * Throws `PepperVersionUnavailableError` if the credential names a pepper version this process
 * does not hold (a configuration fault, made loud rather than reported as a wrong PIN), and
 * `PinCredentialFormatError` for a corrupt credential.
 */
export async function verifyPin(input: VerifyPinInput, pepper: PepperPort): Promise<PinVerification> {
  assertPinInput(input.pin, 'pin');
  assertIdentifier(input.companyId, 'companyId');
  assertIdentifier(input.employeeId, 'employeeId');

  const { credential } = input;
  if (credential === undefined) {
    const { key } = pepper.current();
    const { salt, verifier } = dummyMaterial();
    let derived: Buffer;
    try {
      derived = await derive(key, input.companyId, input.employeeId, input.pin, salt, CURRENT_SCRYPT_PARAMS);
    } finally {
      key.fill(0);
    }
    timingSafeEqual(derived, verifier);
    derived.fill(0);
    return { ok: false, needsRehash: false };
  }

  validateCredential(credential);
  const key = pepper.byVersion(credential.pepperVersion);
  if (key === undefined) throw new PepperVersionUnavailableError(credential.pepperVersion);

  let derived: Buffer;
  try {
    derived = await derive(key, input.companyId, input.employeeId, input.pin, credential.salt, credential.params);
  } finally {
    key.fill(0);
  }
  const ok = timingSafeEqual(derived, credential.verifier);
  derived.fill(0);
  return { ok, needsRehash: ok && needsRehash(credential, pepper) };
}

/**
 * True when a credential was not made at the current KDF, parameters and pepper version — the
 * caller re-enrols it (with the PIN it just verified) on the next successful sign-in.
 */
function currentPepperVersion(pepper: PepperPort): number {
  const { version, key } = pepper.current();
  key.fill(0);
  return version;
}

export function needsRehash(credential: PinCredential, pepper: PepperPort): boolean {
  const c = CURRENT_SCRYPT_PARAMS;
  return (
    credential.scheme !== PIN_SCHEME_VERSION ||
    credential.kdf !== 'scrypt' ||
    credential.params.N !== c.N ||
    credential.params.r !== c.r ||
    credential.params.p !== c.p ||
    credential.params.keyLen !== c.keyLen ||
    credential.pepperVersion !== currentPepperVersion(pepper)
  );
}

// ---------------------------------------------------------------------------------------------
// Encoded form
// ---------------------------------------------------------------------------------------------

/*
 * Self-describing string form, for storage or transport of one credential:
 *
 *   $pos-pin$v1$scrypt$ln=15,r=8,p=1,len=32$pv=1$<salt base64>$<verifier base64>
 *
 * `ln` is log2(N). An Argon2id credential would carry `argon2id` and its own parameter segment;
 * this version decodes only `scrypt` and refuses anything else with `PinCredentialFormatError`.
 */
const ENCODED_PREFIX = '$pos-pin$v1$';
const PARAMS_SEGMENT = /^ln=([0-9]{1,2}),r=([0-9]{1,3}),p=([0-9]{1,3}),len=([0-9]{1,3})$/;
const PEPPER_SEGMENT = /^pv=([1-9][0-9]{0,8})$/;
const BASE64_SEGMENT = /^[A-Za-z0-9+/]+={0,2}$/;

export function encodePinCredential(credential: PinCredential): string {
  validateCredential(credential);
  const { N, r, p, keyLen } = credential.params;
  return [
    '',
    'pos-pin',
    `v${credential.scheme}`,
    credential.kdf,
    `ln=${Math.log2(N)},r=${r},p=${p},len=${keyLen}`,
    `pv=${credential.pepperVersion}`,
    credential.salt.toString('base64'),
    credential.verifier.toString('base64'),
  ].join('$');
}

function decodeBase64Strict(segment: string | undefined, what: string): Buffer {
  if (segment === undefined || !BASE64_SEGMENT.test(segment)) throw new PinCredentialFormatError(`${what} is not base64`);
  const bytes = Buffer.from(segment, 'base64');
  if (bytes.toString('base64') !== segment) throw new PinCredentialFormatError(`${what} is not canonical base64`);
  return bytes;
}

export function decodePinCredential(encoded: string): PinCredential {
  if (typeof encoded !== 'string' || !encoded.startsWith(ENCODED_PREFIX)) {
    throw new PinCredentialFormatError('unknown prefix or scheme');
  }
  const parts = encoded.split('$');
  if (parts.length !== 8) throw new PinCredentialFormatError('wrong number of segments');
  const [, , , kdf, paramsSeg, pepperSeg, saltSeg, verifierSeg] = parts;
  if (kdf !== 'scrypt') throw new PinCredentialFormatError('unsupported KDF');

  const pm = PARAMS_SEGMENT.exec(paramsSeg ?? '');
  if (pm === null) throw new PinCredentialFormatError('malformed parameters');
  const log2N = Number(pm[1]);
  if (log2N < MIN_LOG2_N || log2N > MAX_LOG2_N) throw new PinCredentialFormatError('scrypt N out of bounds');
  const params: ScryptParams = { N: 2 ** log2N, r: Number(pm[2]), p: Number(pm[3]), keyLen: Number(pm[4]) };

  const pv = PEPPER_SEGMENT.exec(pepperSeg ?? '');
  if (pv === null) throw new PinCredentialFormatError('malformed pepper version');

  const credential: PinCredential = {
    scheme: PIN_SCHEME_VERSION,
    kdf: 'scrypt',
    params,
    pepperVersion: Number(pv[1]),
    salt: decodeBase64Strict(saltSeg, 'salt'),
    verifier: decodeBase64Strict(verifierSeg, 'verifier'),
  };
  validateCredential(credential);
  return credential;
}
