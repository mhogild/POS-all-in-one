/**
 * The `PepperPort` — AUTH-DESIGN §1.2, build unit U-A1 (D-469, D-479).
 *
 * The pepper is the control that matters for a 4–6 digit PIN (AUTH-DESIGN §1, threat model): a
 * stolen database file, backup or sync payload holds verifiers that cannot be attacked without a
 * 256-bit key that is NOT in the database. One install-level master key per version; per-company
 * keys are derived from it with HKDF in `pin.ts`, so there is one secret to custody and tenants are
 * still isolated.
 *
 * *** `src/` CONSTRUCTS NO PRODUCTION KEY-LOADING PATH. *** (The D-56 pattern, as with
 * `FinaliseDeps.signerFor`.) Where the production pepper lives — file, OS keystore, HSM, env — is
 * an `ESCALATION.md` S-2 question (credential custody), asked with the signing-certificate custody
 * question before any real deployment. Until it is answered the only implementation here is
 * `createDevTestPepperPort`, which:
 *   - takes its keys from the caller (it reads no file and no environment variable), and
 *   - refuses to construct, or to answer, when `NODE_ENV === 'production'`.
 *
 * Never in the DB, never in a backup of the DB, never in the repo.
 */
import { randomBytes } from 'node:crypto';

/** 256-bit master keys only. A shorter pepper is refused, not padded. */
export const PEPPER_KEY_BYTES = 32;

/** One pepper version: the number stored per credential row, and its master key. */
export interface PepperKey {
  /** Positive integer. Stored per credential (`pepper_version`) so rotation can be lazy. */
  readonly version: number;
  /** Exactly `PEPPER_KEY_BYTES` bytes. Callers must not keep or log it. */
  readonly key: Buffer;
}

/**
 * The port, as AUTH-DESIGN §1.2 states it: `{ current(): {version, key}; byVersion(v): key }`.
 *
 * - `current()` is the version new credentials are enrolled under.
 * - `byVersion(v)` returns the key for an older version still able to verify (lazy rotation:
 *   re-enrol under `current()` on the next successful PIN), or `undefined` if that version is
 *   not held — the caller then raises `PepperVersionUnavailableError`.
 *
 * *** EVERY RETURNED KEY BUFFER IS A FRESH COPY OWNED BY THE CALLER. *** `pin.ts` zeroes it after
 * use, so an implementation that returned its own buffer would wipe its master key.
 */
export interface PepperPort {
  current(): PepperKey;
  byVersion(version: number): Buffer | undefined;
}

/** A pepper version a stored credential names is not held by this port. Carries no secret. */
export class PepperVersionUnavailableError extends Error {
  constructor(readonly pepperVersion: number) {
    super(`pepper version ${pepperVersion} is not available to this process`);
    this.name = 'PepperVersionUnavailableError';
  }
}

/** The dev/test pepper was asked for in a production process. */
export class DevPepperInProductionError extends Error {
  constructor() {
    super(
      'the dev/test pepper port refuses to run when NODE_ENV is "production"; production pepper ' +
        'custody is an open S-2 question (AUTH-DESIGN §1.2)',
    );
    this.name = 'DevPepperInProductionError';
  }
}

/** The keys handed to a pepper port are unusable (wrong length, bad version). Carries no key bytes. */
export class PepperConfigurationError extends Error {
  constructor(detail: string) {
    super(`pepper configuration is invalid: ${detail}`);
    this.name = 'PepperConfigurationError';
  }
}

export interface DevTestPepperOptions {
  /** Every version this port can verify under, keyed by version number. */
  readonly keys: ReadonlyMap<number, Buffer>;
  /** The version new credentials are enrolled under. Must be present in `keys`. */
  readonly currentVersion: number;
  /** Injected for tests; defaults to `process.env`. Only `NODE_ENV` is read. */
  readonly env?: NodeJS.ProcessEnv;
}

function refuseInProduction(env: NodeJS.ProcessEnv): void {
  if (env['NODE_ENV'] === 'production') throw new DevPepperInProductionError();
}

/**
 * DEV / TEST ONLY. A `PepperPort` over keys the caller supplies.
 *
 * Copies the keys on construction (a caller zeroing or reusing its buffer cannot change them) and
 * hands out copies, so no caller can mutate the port's master key through a returned buffer.
 */
export function createDevTestPepperPort(options: DevTestPepperOptions): PepperPort {
  const env = options.env ?? process.env;
  refuseInProduction(env);

  const held = new Map<number, Buffer>();
  for (const [version, key] of options.keys) {
    if (!Number.isSafeInteger(version) || version < 1) {
      throw new PepperConfigurationError('a pepper version must be a positive integer');
    }
    if (!Buffer.isBuffer(key) || key.length !== PEPPER_KEY_BYTES) {
      throw new PepperConfigurationError(
        `pepper version ${version} must be exactly ${PEPPER_KEY_BYTES} bytes`,
      );
    }
    held.set(version, Buffer.from(key));
  }
  if (!held.has(options.currentVersion)) {
    throw new PepperConfigurationError(
      `the current pepper version ${options.currentVersion} has no key`,
    );
  }
  const currentVersion = options.currentVersion;

  return {
    current() {
      refuseInProduction(env);
      const key = held.get(currentVersion);
      if (key === undefined) throw new PepperVersionUnavailableError(currentVersion);
      return { version: currentVersion, key: Buffer.from(key) };
    },
    byVersion(version) {
      refuseInProduction(env);
      const key = held.get(version);
      return key === undefined ? undefined : Buffer.from(key);
    },
  };
}

/** DEV / TEST ONLY. A fresh random 32-byte key, for a dev setup or a test that wants a second pepper. */
export function generateDevTestPepperKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  refuseInProduction(env);
  return randomBytes(PEPPER_KEY_BYTES);
}
