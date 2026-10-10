/**
 * U-A1 — staff PIN policy, hashing and verification (AUTH-DESIGN §1.1, §1.2, §1.4; D-468…D-470,
 * D-479). Done-when (AUTH-DESIGN §8): set/verify round-trips; wrong PIN fails; a DB copy without
 * the pepper cannot verify; a test greps every thrown error / log for the PIN and fails on a hit.
 */
import { createHmac, hkdfSync, scryptSync } from 'node:crypto';
import { inspect } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CURRENT_SCRYPT_PARAMS,
  DevPepperInProductionError,
  PepperConfigurationError,
  PepperVersionUnavailableError,
  MAX_PIN_INPUT_LENGTH,
  PIN_BLOCKLIST,
  PinCredentialFormatError,
  PinInputError,
  SCRYPT_MAXMEM,
  checkPinPolicy,
  createDevTestPepperPort,
  decodePinCredential,
  encodePinCredential,
  generateDevTestPepperKey,
  hashNewPin,
  needsRehash,
  verifyPin,
  type PepperPort,
  type PinCredential,
  type PinRole,
} from '../../src/staff';

const KEY_V1 = Buffer.alloc(32, 0x11);
const KEY_V2 = Buffer.alloc(32, 0x22);
const OTHER_KEY = Buffer.alloc(32, 0x99);
const TEST_ENV = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;

const COMPANY = '0b6f7f4e-2c1a-4d7e-9a51-5f0c3c1e0001';
const OTHER_COMPANY = '0b6f7f4e-2c1a-4d7e-9a51-5f0c3c1e0002';
const EMPLOYEE = '7d1e2b9a-0000-4000-8000-00000000e001';
const OTHER_EMPLOYEE = '7d1e2b9a-0000-4000-8000-00000000e002';

function pepperWith(keys: Array<[number, Buffer]>, currentVersion: number): PepperPort {
  return createDevTestPepperPort({ keys: new Map(keys), currentVersion, env: TEST_ENV });
}
const PEPPER = pepperWith([[1, KEY_V1]], 1);

async function enrol(pin: string, role: PinRole = 'staff', pepper = PEPPER, employeeId = EMPLOYEE): Promise<PinCredential> {
  const result = await hashNewPin({ pin, confirmation: pin, role, companyId: COMPANY, employeeId }, pepper);
  if (!result.ok) throw new Error(`enrolment refused: ${result.refusal}`);
  return result.credential;
}

/** The construction, recomputed independently of `src/staff/pin.ts` (AUTH-DESIGN §1.1). */
function independentVerifier(
  key: Buffer,
  companyId: string,
  employeeId: string,
  pin: string,
  salt: Buffer,
  N: number,
): Buffer {
  const kCompany = Buffer.from(hkdfSync('sha256', key, Buffer.from('pos/pin/v1'), Buffer.from(companyId), 32));
  const pre = createHmac('sha256', kCompany)
    .update(Buffer.concat([Buffer.from(employeeId), Buffer.of(0), Buffer.from(pin)]))
    .digest();
  return scryptSync(pre, salt, 32, { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

describe('PIN policy (AUTH-DESIGN §1.4, D-470)', () => {
  it('accepts staff PINs of 4–6 digits and manager PINs of exactly 6', () => {
    for (const pin of ['3719', '37195', '371958']) expect(checkPinPolicy(pin, 'staff')).toEqual({ ok: true });
    expect(checkPinPolicy('371958', 'manager')).toEqual({ ok: true });
    for (const pin of ['3719', '37195', '3719584']) {
      expect(checkPinPolicy(pin, 'manager')).toEqual({ ok: false, refusal: 'wrong_length' });
    }
    for (const pin of ['371', '3719584']) {
      expect(checkPinPolicy(pin, 'staff')).toEqual({ ok: false, refusal: 'wrong_length' });
    }
  });

  it('refuses anything but ASCII digits', () => {
    for (const pin of ['', '37a9', ' 3719', '3719 ', '37.9', '-371', '３７１９', '٣٧١٩']) {
      expect(checkPinPolicy(pin, 'staff')).toEqual({ ok: false, refusal: 'not_digits' });
    }
  });

  it('refuses all-same, straight runs up and down, and the design blocklist', () => {
    for (const pin of ['0000', '1111', '99999', '777777']) {
      expect(checkPinPolicy(pin, 'staff')).toEqual({ ok: false, refusal: 'all_same' });
    }
    for (const pin of ['1234', '0123', '3456', '12345', '456789', '4321', '9876', '987654', '543210']) {
      expect(checkPinPolicy(pin, 'staff')).toEqual({ ok: false, refusal: 'straight_run' });
    }
    expect(checkPinPolicy('123456', 'manager')).toEqual({ ok: false, refusal: 'straight_run' });
    expect(checkPinPolicy('666666', 'manager')).toEqual({ ok: false, refusal: 'all_same' });
    for (const pin of PIN_BLOCKLIST) expect(checkPinPolicy(pin, 'staff').ok).toBe(false);
  });

  it('refuses repeated 2- and 3-digit units and doubled pairs, for 4- and 6-digit PINs', () => {
    for (const pin of ['1212', '4747', '121212', '909090', '123123', '830830', '1122', '7733', '112233', '995577']) {
      expect(checkPinPolicy(pin, 'staff'), pin).toEqual({ ok: false, refusal: 'repeated_pattern' });
    }
    expect(checkPinPolicy('121212', 'manager')).toEqual({ ok: false, refusal: 'repeated_pattern' });
    expect(checkPinPolicy('123123', 'manager')).toEqual({ ok: false, refusal: 'repeated_pattern' });
  });

  it('refuses keypad rows and columns, top-down and bottom-up, cycled to fill the length', () => {
    for (const pin of ['2580', '0852', '5802', '258025', '085208', '1471', '7417', '3693', '96396', '4564', '98798', '369369']) {
      expect(checkPinPolicy(pin, 'staff').ok, pin).toBe(false);
    }
    for (const pin of ['2580', '0852', '258025', '1471', '96396']) {
      expect(checkPinPolicy(pin, 'staff'), pin).toEqual({ ok: false, refusal: 'keypad_pattern' });
    }
    expect(checkPinPolicy('258025', 'manager')).toEqual({ ok: false, refusal: 'keypad_pattern' });
  });

  it('accepts ordinary PINs', () => {
    for (const pin of ['4071', '3719', '52916', '830516', '371958', '604273']) {
      expect(checkPinPolicy(pin, 'staff'), pin).toEqual({ ok: true });
    }
    for (const pin of ['830516', '371958', '604273']) expect(checkPinPolicy(pin, 'manager'), pin).toEqual({ ok: true });
  });

  it('does not wrap runs (7890, 8901 are not straight runs)', () => {
    expect(checkPinPolicy('7890', 'staff')).toEqual({ ok: true });
    expect(checkPinPolicy('8901', 'staff')).toEqual({ ok: true });
  });

  it('throws a named input error for a non-string PIN or an unknown role', () => {
    expect(() => checkPinPolicy(1234 as unknown as string, 'staff')).toThrow(PinInputError);
    expect(() => checkPinPolicy('3719', 'owner' as PinRole)).toThrow(PinInputError);
    expect(() => checkPinPolicy('3719', '__proto__' as PinRole)).toThrow(PinInputError);
  });

  it('enrolment applies the policy and requires the confirmation to match', async () => {
    const base = { companyId: COMPANY, employeeId: EMPLOYEE };
    expect(await hashNewPin({ ...base, pin: '1234', confirmation: '1234', role: 'staff' }, PEPPER)).toEqual({
      ok: false,
      refusal: 'straight_run',
    });
    expect(await hashNewPin({ ...base, pin: '3719', confirmation: '3719', role: 'manager' }, PEPPER)).toEqual({
      ok: false,
      refusal: 'wrong_length',
    });
    expect(await hashNewPin({ ...base, pin: '3719', confirmation: '3718', role: 'staff' }, PEPPER)).toEqual({
      ok: false,
      refusal: 'confirmation_mismatch',
    });
    expect(await hashNewPin({ ...base, pin: '3719', confirmation: '37190', role: 'staff' }, PEPPER)).toEqual({
      ok: false,
      refusal: 'confirmation_mismatch',
    });
  });
});

describe('hash and verify (AUTH-DESIGN §1.1, D-469)', () => {
  it('round-trips; a wrong PIN fails', async () => {
    const credential = await enrol('3719');
    expect(await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential }, PEPPER)).toEqual({
      ok: true,
      needsRehash: false,
    });
    for (const wrong of ['3718', '37190', '371', '', '3719 ']) {
      expect((await verifyPin({ pin: wrong, companyId: COMPANY, employeeId: EMPLOYEE, credential }, PEPPER)).ok).toBe(false);
    }
  });

  it('produces exactly the §1.1 construction at N=2^15, r=8, p=1 (independent recomputation)', async () => {
    const credential = await enrol('371958', 'manager');
    expect(credential.kdf).toBe('scrypt');
    expect(credential.params).toEqual({ N: 2 ** 15, r: 8, p: 1, keyLen: 32 });
    expect(credential.pepperVersion).toBe(1);
    expect(credential.salt).toHaveLength(16);
    const expected = independentVerifier(KEY_V1, COMPANY, EMPLOYEE, '371958', credential.salt, 2 ** 15);
    expect(credential.verifier.equals(expected)).toBe(true);
    expect(SCRYPT_MAXMEM).toBe(64 * 1024 * 1024);
  });

  it('uses a fresh random salt per enrolment', async () => {
    const a = await enrol('3719');
    const b = await enrol('3719');
    expect(a.salt.equals(b.salt)).toBe(false);
    expect(a.verifier.equals(b.verifier)).toBe(false);
  });

  it('binds the PIN to the employee and the company', async () => {
    const credential = await enrol('3719');
    expect((await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: OTHER_EMPLOYEE, credential }, PEPPER)).ok).toBe(false);
    expect((await verifyPin({ pin: '3719', companyId: OTHER_COMPANY, employeeId: EMPLOYEE, credential }, PEPPER)).ok).toBe(false);
  });

  it('does not store the PIN length: 4- and 6-digit credentials have the same shape', async () => {
    const short = await enrol('3719');
    const long = await enrol('371958');
    expect(short.verifier.length).toBe(long.verifier.length);
    expect(short.salt.length).toBe(long.salt.length);
    expect(short.params).toEqual(long.params);
    expect(Object.keys(short).sort()).toEqual(Object.keys(long).sort());
    expect(encodePinCredential(short).length).toBe(encodePinCredential(long).length);
  });

  it('verifies a credential at older stored params (lazy upgrade) and flags it for rehash', async () => {
    const salt = Buffer.alloc(16, 7);
    const credential: PinCredential = {
      scheme: 1,
      kdf: 'scrypt',
      params: { N: 2 ** 14, r: 8, p: 1, keyLen: 32 },
      pepperVersion: 1,
      salt,
      verifier: independentVerifier(KEY_V1, COMPANY, EMPLOYEE, '3719', salt, 2 ** 14),
    };
    expect(needsRehash(credential, PEPPER)).toBe(true);
    expect(await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential }, PEPPER)).toEqual({
      ok: true,
      needsRehash: true,
    });
    // A failed attempt never reports needsRehash (there is no PIN to re-enrol with).
    expect(await verifyPin({ pin: '3718', companyId: COMPANY, employeeId: EMPLOYEE, credential }, PEPPER)).toEqual({
      ok: false,
      needsRehash: false,
    });
  });

  it('refuses parameters beyond the explicit 64 MiB maxmem as a corrupt credential, before the KDF', async () => {
    const credential: PinCredential = {
      ...(await enrol('3719')),
      params: { N: 2 ** 17, r: 8, p: 1, keyLen: 32 }, // 128 MiB
    };
    await expect(
      verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential }, PEPPER),
    ).rejects.toBeInstanceOf(PinCredentialFormatError);
  });

  it('refuses stored parameters outside the accepted bounds before any KDF runs', async () => {
    const good = await enrol('3719');
    const bad: Array<Partial<PinCredential>> = [
      { params: { N: 2 ** 21, r: 8, p: 1, keyLen: 32 } },
      { params: { N: 2 ** 13, r: 8, p: 1, keyLen: 32 } }, // downgrade below the 2^14 floor
      { params: { N: 2 ** 10, r: 8, p: 1, keyLen: 32 } },
      { params: { N: 2 ** 15, r: 8, p: 5, keyLen: 32 } }, // p cap 4
      { params: { N: 2 ** 16, r: 8, p: 4, keyLen: 32 } }, // within maxmem; N*r*p = 2^21 beyond budget
      { params: { N: 2 ** 20, r: 1, p: 2, keyLen: 32 } }, // within maxmem; N*r*p = 2^21 beyond budget
      { params: { N: 3000, r: 8, p: 1, keyLen: 32 } },
      { params: { N: 2 ** 15, r: 8, p: 100, keyLen: 32 } },
      { params: { N: 2 ** 15, r: 0, p: 1, keyLen: 32 } },
      { params: { N: 2 ** 15, r: 8, p: 1, keyLen: 16 } },
      { salt: Buffer.alloc(8) },
      { verifier: Buffer.alloc(31) },
      { pepperVersion: 0 },
      { kdf: 'argon2id' as 'scrypt' },
    ];
    for (const patch of bad) {
      await expect(
        verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential: { ...good, ...patch } }, PEPPER),
      ).rejects.toBeInstanceOf(PinCredentialFormatError);
    }
  });

  it('refuses invalid identifiers with a named error', async () => {
    const credential = await enrol('3719');
    for (const [companyId, employeeId] of [['', EMPLOYEE], [COMPANY, ''], [COMPANY, 'a\u0000b'], [COMPANY, 'x'.repeat(257)]]) {
      await expect(
        verifyPin({ pin: '3719', companyId: companyId!, employeeId: employeeId!, credential }, PEPPER),
      ).rejects.toBeInstanceOf(PinInputError);
    }
  });
});

describe('oversized PIN input (> 64 characters) is refused before any crypto', () => {
  it('throws PinInputError from verify and set; 64 characters still runs', async () => {
    const credential = await enrol('3719');
    const tooLong = '7'.repeat(MAX_PIN_INPUT_LENGTH + 1);
    const calls = { current: 0, byVersion: 0 };
    const counting: PepperPort = {
      current: () => {
        calls.current += 1;
        return PEPPER.current();
      },
      byVersion: (v) => {
        calls.byVersion += 1;
        return PEPPER.byVersion(v);
      },
    };
    const base = { companyId: COMPANY, employeeId: EMPLOYEE };
    await expect(verifyPin({ ...base, pin: tooLong, credential }, counting)).rejects.toBeInstanceOf(PinInputError);
    await expect(verifyPin({ ...base, pin: tooLong, credential: undefined }, counting)).rejects.toBeInstanceOf(PinInputError);
    await expect(hashNewPin({ ...base, role: 'staff', pin: tooLong, confirmation: '3719' }, counting)).rejects.toBeInstanceOf(PinInputError);
    await expect(hashNewPin({ ...base, role: 'staff', pin: '3719', confirmation: tooLong }, counting)).rejects.toBeInstanceOf(PinInputError);
    expect(() => checkPinPolicy(tooLong, 'staff')).toThrow(PinInputError);
    expect(calls).toEqual({ current: 0, byVersion: 0 }); // no key fetched, so no crypto ran
    const atLimit = '7'.repeat(MAX_PIN_INPUT_LENGTH);
    expect((await verifyPin({ ...base, pin: atLimit, credential }, counting)).ok).toBe(false);
  });
});

describe('unknown employee / no credential — dummy verify', () => {
  it('fails, never throws, and reports no rehash', async () => {
    expect(await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential: undefined }, PEPPER)).toEqual({
      ok: false,
      needsRehash: false,
    });
  });

  it('costs the same as a real verification (median of 5, within a factor of 2)', async () => {
    const credential = await enrol('3719');
    const time = async (cred: PinCredential | undefined): Promise<number> => {
      const t0 = performance.now();
      await verifyPin({ pin: '3718', companyId: COMPANY, employeeId: EMPLOYEE, credential: cred }, PEPPER);
      return performance.now() - t0;
    };
    const median = (xs: number[]): number => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
    const real: number[] = [];
    const dummy: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      real.push(await time(credential));
      dummy.push(await time(undefined));
    }
    const ratio = median(dummy) / median(real);
    expect(ratio).toBeGreaterThan(0.5);
    expect(ratio).toBeLessThan(2);
  });
});

describe('pepper (AUTH-DESIGN §1.2)', () => {
  it('a copy of the credential without the pepper cannot verify', async () => {
    const credential = await enrol('3719');
    const stolen = decodePinCredential(encodePinCredential(credential));
    const attackerPepper = pepperWith([[1, OTHER_KEY]], 1);
    expect((await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential: stolen }, attackerPepper)).ok).toBe(false);
    // ...and the attacker's own recomputation without the key does not reproduce the verifier.
    expect(independentVerifier(OTHER_KEY, COMPANY, EMPLOYEE, '3719', credential.salt, 2 ** 15).equals(credential.verifier)).toBe(false);
  });

  it('a credential naming a pepper version this process does not hold is a loud configuration error', async () => {
    const credential = await enrol('3719');
    const v2Only = pepperWith([[2, KEY_V2]], 2);
    await expect(
      verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential }, v2Only),
    ).rejects.toBeInstanceOf(PepperVersionUnavailableError);
  });

  it('rotation is lazy: an old-version credential verifies and asks to be re-enrolled', async () => {
    const credential = await enrol('3719');
    const rotated = pepperWith([[1, KEY_V1], [2, KEY_V2]], 2);
    expect(await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential }, rotated)).toEqual({
      ok: true,
      needsRehash: true,
    });
    const renewed = await enrol('3719', 'staff', rotated);
    expect(renewed.pepperVersion).toBe(2);
    expect(needsRehash(renewed, rotated)).toBe(false);
    expect(await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential: renewed }, rotated)).toEqual({
      ok: true,
      needsRehash: false,
    });
  });

  it('the dev/test port refuses to run under NODE_ENV=production', () => {
    const prod = { NODE_ENV: 'production' } as NodeJS.ProcessEnv;
    expect(() => createDevTestPepperPort({ keys: new Map([[1, KEY_V1]]), currentVersion: 1, env: prod })).toThrow(
      DevPepperInProductionError,
    );
    expect(() => generateDevTestPepperKey(prod)).toThrow(DevPepperInProductionError);

    // A port built outside production stops answering if the process later reports production.
    const env = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
    const port = createDevTestPepperPort({ keys: new Map([[1, KEY_V1]]), currentVersion: 1, env });
    env['NODE_ENV'] = 'production';
    expect(() => port.current()).toThrow(DevPepperInProductionError);
    expect(() => port.byVersion(1)).toThrow(DevPepperInProductionError);
  });

  it('the dev/test port refuses short keys, bad versions and a missing current version', () => {
    const make = (keys: Array<[number, Buffer]>, currentVersion: number) => () =>
      createDevTestPepperPort({ keys: new Map(keys), currentVersion, env: TEST_ENV });
    expect(make([[1, Buffer.alloc(16)]], 1)).toThrow(PepperConfigurationError);
    expect(make([[1, Buffer.alloc(33)]], 1)).toThrow(PepperConfigurationError);
    expect(make([[0, KEY_V1]], 0)).toThrow(PepperConfigurationError);
    expect(make([[1.5, KEY_V1]], 1.5)).toThrow(PepperConfigurationError);
    expect(make([[1, KEY_V1]], 2)).toThrow(PepperConfigurationError);
    expect(generateDevTestPepperKey(TEST_ENV)).toHaveLength(32);
  });

  it('every key copy the port hands out is zeroed after use', async () => {
    const handed: Buffer[] = [];
    const recording: PepperPort = {
      current: () => {
        const k = PEPPER.current();
        handed.push(k.key);
        return k;
      },
      byVersion: (v) => {
        const k = PEPPER.byVersion(v);
        if (k !== undefined) handed.push(k);
        return k;
      },
    };
    const credential = await enrol('3719', 'staff', recording);
    await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential }, recording);
    await verifyPin({ pin: '3718', companyId: COMPANY, employeeId: EMPLOYEE, credential }, recording);
    await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential: undefined }, recording);
    needsRehash(credential, recording);
    expect(handed.length).toBeGreaterThanOrEqual(5);
    for (const k of handed) expect(k.every((b) => b === 0)).toBe(true);
  });

  it('the dev/test port copies keys in and out (callers cannot mutate the master key)', async () => {
    const input = Buffer.alloc(32, 0x11);
    const port = createDevTestPepperPort({ keys: new Map([[1, input]]), currentVersion: 1, env: TEST_ENV });
    const credential = await enrol('3719', 'staff', port);
    input.fill(0);
    port.current().key.fill(0);
    port.byVersion(1)?.fill(0);
    expect((await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential }, port)).ok).toBe(true);
  });
});

describe('encoded credential format', () => {
  it('is self-describing and round-trips', async () => {
    const credential = await enrol('3719');
    const encoded = encodePinCredential(credential);
    expect(encoded.startsWith('$pos-pin$v1$scrypt$ln=15,r=8,p=1,len=32$pv=1$')).toBe(true);
    const decoded = decodePinCredential(encoded);
    expect(decoded.params).toEqual(CURRENT_SCRYPT_PARAMS);
    expect(decoded.salt.equals(credential.salt)).toBe(true);
    expect(decoded.verifier.equals(credential.verifier)).toBe(true);
    expect((await verifyPin({ pin: '3719', companyId: COMPANY, employeeId: EMPLOYEE, credential: decoded }, PEPPER)).ok).toBe(true);
  });

  it('refuses malformed, unknown-KDF and out-of-bounds encodings', async () => {
    const encoded = encodePinCredential(await enrol('3719'));
    const parts = encoded.split('$');
    const variant = (i: number, value: string): string => parts.map((p, j) => (j === i ? value : p)).join('$');
    const bad = [
      '',
      'scrypt$whatever',
      encoded.replace('$v1$', '$v2$'),
      variant(3, 'argon2id'),
      variant(4, 'ln=30,r=8,p=1,len=32'),
      variant(4, 'ln=13,r=8,p=1,len=32'),
      variant(4, 'ln=15,r=8,p=5,len=32'),
      variant(4, 'ln=16,r=8,p=4,len=32'),
      variant(4, 'ln=15,r=8,p=1,len=16'),
      variant(4, 'ln=15,r=8,p=999,len=32'),
      variant(4, 'N=32768,r=8,p=1'),
      variant(5, 'pv=0'),
      variant(6, 'not base64!'),
      variant(6, Buffer.alloc(8).toString('base64')),
      variant(7, parts[7]!.replace(/=+$/, '')),
      `${encoded}$extra`,
    ];
    for (const value of bad) expect(() => decodePinCredential(value)).toThrow(PinCredentialFormatError);
  });
});

describe('the PIN never leaks (AUTH-DESIGN §1.1, §8 U-A1 done-when)', () => {
  // A distinctive, policy-valid manager PIN. Every operation below is handed it; none may echo it.
  const PIN = '730519';
  const PIN_BYTES = Buffer.from(PIN, 'utf8');
  const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;

  afterEach(() => vi.restoreAllMocks());

  /** Everything an error can carry: message, stack, cause chain, own enumerable props. */
  function errorText(err: unknown): string {
    if (!(err instanceof Error)) return String(err);
    return [err.message, err.stack ?? '', inspect(err, { depth: 10, showHidden: true }), JSON.stringify(err)].join('\n');
  }

  /** Serialises a result with buffers summarised (random bytes can spell any digit string). */
  function resultText(value: unknown): string {
    return JSON.stringify(value, (_k, v: unknown) => {
      if (v !== null && typeof v === 'object' && (v as { type?: unknown }).type === 'Buffer') return '<buffer>';
      return v;
    });
  }

  function buffersIn(value: unknown, out: Buffer[] = []): Buffer[] {
    if (Buffer.isBuffer(value)) out.push(value);
    else if (value !== null && typeof value === 'object') for (const v of Object.values(value)) buffersIn(v, out);
    return out;
  }

  it('appears in no thrown error, console call, refusal or returned credential', async () => {
    const spies = CONSOLE_METHODS.map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const errors: unknown[] = [];
    const results: unknown[] = [];
    const capture = async (op: () => unknown): Promise<void> => {
      try {
        results.push(await op());
      } catch (err) {
        errors.push(err);
      }
    };

    // Successful set and verify.
    const set = await hashNewPin({ pin: PIN, confirmation: PIN, role: 'manager', companyId: COMPANY, employeeId: EMPLOYEE }, PEPPER);
    results.push(set);
    if (!set.ok) throw new Error('fixture PIN must pass policy');
    const credential = set.credential;
    await capture(() => verifyPin({ pin: PIN, companyId: COMPANY, employeeId: EMPLOYEE, credential }, PEPPER));
    await capture(() => verifyPin({ pin: PIN, companyId: COMPANY, employeeId: EMPLOYEE, credential: undefined }, PEPPER));

    // Refusals (each returns a reason).
    await capture(() => hashNewPin({ pin: `${PIN}4`, confirmation: `${PIN}4`, role: 'staff', companyId: COMPANY, employeeId: EMPLOYEE }, PEPPER));
    await capture(() => hashNewPin({ pin: PIN, confirmation: `${PIN.slice(0, 5)}8`, role: 'manager', companyId: COMPANY, employeeId: EMPLOYEE }, PEPPER));
    await capture(() => hashNewPin({ pin: `${PIN.slice(0, 3)}x${PIN.slice(3)}`, confirmation: PIN, role: 'staff', companyId: COMPANY, employeeId: EMPLOYEE }, PEPPER));
    await capture(() => checkPinPolicy(PIN.slice(0, 4), 'manager'));

    // Every throwing path, each handed the PIN.
    await capture(() => verifyPin({ pin: PIN, companyId: '', employeeId: EMPLOYEE, credential }, PEPPER));
    await capture(() => verifyPin({ pin: PIN, companyId: COMPANY, employeeId: 'a\u0000b', credential }, PEPPER));
    await capture(() => verifyPin({ pin: PIN, companyId: COMPANY, employeeId: EMPLOYEE, credential: { ...credential, pepperVersion: 9 } }, PEPPER));
    await capture(() => verifyPin({ pin: PIN, companyId: COMPANY, employeeId: EMPLOYEE, credential: { ...credential, salt: Buffer.alloc(3) } }, PEPPER));
    await capture(() =>
      verifyPin({ pin: PIN, companyId: COMPANY, employeeId: EMPLOYEE, credential: { ...credential, params: { N: 2 ** 17, r: 8, p: 1, keyLen: 32 } } }, PEPPER),
    );
    await capture(() => hashNewPin({ pin: PIN, confirmation: PIN, role: 'owner' as PinRole, companyId: COMPANY, employeeId: EMPLOYEE }, PEPPER));
    await capture(() => hashNewPin({ pin: PIN, confirmation: 7 as unknown as string, role: 'manager', companyId: COMPANY, employeeId: EMPLOYEE }, PEPPER));
    await capture(() => hashNewPin({ pin: PIN, confirmation: PIN, role: 'manager', companyId: COMPANY, employeeId: '' }, PEPPER));
    const brokenPepper: PepperPort = {
      current: () => {
        throw new Error('pepper unavailable');
      },
      byVersion: () => undefined,
    };
    await capture(() => hashNewPin({ pin: PIN, confirmation: PIN, role: 'manager', companyId: COMPANY, employeeId: EMPLOYEE }, brokenPepper));
    await capture(() => verifyPin({ pin: PIN, companyId: COMPANY, employeeId: EMPLOYEE, credential: undefined }, brokenPepper));
    await capture(() => verifyPin({ pin: PIN.repeat(11), companyId: COMPANY, employeeId: EMPLOYEE, credential }, PEPPER));
    await capture(() => hashNewPin({ pin: PIN.repeat(11), confirmation: PIN, role: 'manager', companyId: COMPANY, employeeId: EMPLOYEE }, PEPPER));
    await capture(() => decodePinCredential(`$pos-pin$v1$scrypt$ln=15,r=8,p=1,len=32$pv=1$${PIN}$`));

    // The paths above really did throw and really did refuse — the test is not vacuous.
    expect(errors.length).toBeGreaterThanOrEqual(13);
    expect(results.filter((r) => typeof r === 'object' && r !== null && (r as { ok?: unknown }).ok === false).length).toBeGreaterThanOrEqual(5);

    for (const err of errors) {
      const text = errorText(err);
      // The decode error above was handed an encoding that CONTAINS the PIN; it must not echo it either.
      expect(text, `error leaked the PIN: ${(err as Error).name}`).not.toContain(PIN);
    }
    for (const result of results) {
      expect(resultText(result)).not.toContain(PIN);
      for (const buf of buffersIn(result)) expect(buf.includes(PIN_BYTES)).toBe(false);
    }

    // The encoded form, with its random binary segments removed, names no PIN.
    const parts = encodePinCredential(credential).split('$');
    expect(parts.slice(0, 6).join('$')).not.toContain(PIN);
    expect(Buffer.from(parts[6]!, 'base64').includes(PIN_BYTES)).toBe(false);
    expect(Buffer.from(parts[7]!, 'base64').includes(PIN_BYTES)).toBe(false);

    for (const spy of spies) {
      for (const call of spy.mock.calls) expect(inspect(call, { depth: 10 })).not.toContain(PIN);
    }
  });
});
