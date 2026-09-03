/**
 * Signing-key resolution — AC-9, AC-11. Build unit U-2.
 *
 * Two halves that are deliberately kept apart:
 *
 *   * THE PUBLIC HALF lives in the database, on `signing_key`: `key_version`, `certificate_pem`,
 *     validity window, per `(company_id, cash_register_id)`. It is journal data. It is exported,
 *     inspected and retained for five years.
 *
 *   * THE PRIVATE HALF NEVER TOUCHES THE DATABASE, THE REPOSITORY, OR A FILE. It arrives through a
 *     `PrivateKeyProvider` — generated in test setup, held in memory, or injected by environment
 *     variable (PLAN.md §6 U-2, RESEARCH R-3). `.gitignore` excludes `*.pem` and `*.key`, and
 *     `.claude/settings.json` denies agent reads of any `.pem` path, so an agent reaching for a
 *     key fixture is blocked by policy — but committing one would be wrong regardless of tooling,
 *     and this interface is what makes the wrong thing awkward instead of merely forbidden.
 *
 * There is NO GLOBAL CERTIFICATE ROW and no `SUPPLIER_CERT` constant anywhere in this unit. In
 * Milestone 1 every lookup happens to return the same supplier certificate; the indirection is the
 * point (AC-9), and it is what keeps a real OCES3 certificate a second driver rather than a
 * rewrite.
 */
import type { Db } from '../db/port';
import { SigningKeyNotFoundError } from './port';

/**
 * A signing key as the database holds it. Note what is absent.
 */
export interface SigningKeyRecord {
  readonly signingKeyId: string;
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly keyVersion: string;
  readonly certificatePem: string;
  readonly validFrom: Date;
  readonly validTo: Date | null;
}

/**
 * Supplies the private half, by `(company, cash register, key version)`.
 *
 * *** IMPLEMENTATIONS MUST NOT READ FROM DISK. *** Returning `undefined` is a normal answer — it
 * means "this process is not the one that signs for that register", which is exactly what a
 * read-only reporting deployment should say.
 */
export interface PrivateKeyProvider {
  privateKeyPem(companyId: string, cashRegisterId: string, keyVersion: string): string | undefined;
}

/**
 * The composite map key for a `(company, cash register, key version)` triple.
 *
 * `JSON.stringify` of an array, deliberately — it is unambiguous (no separator can appear
 * unescaped inside a component, so no two distinct triples can collide) AND it is plain text.
 *
 * ⚠️ IT USED TO JOIN ON NUL BYTES, AND THAT WAS A REAL DEFECT — caught at review, 2026-09-03.
 * Two literal `\0`s made git classify this whole file as BINARY: the diffstat read
 * `Bin 0 -> 8355 bytes`, and `git diff`, `git blame` and line-level merge all produced NOTHING —
 * for the one module that decides which key signs a statutory record. When the real OCES3 driver
 * lands it would have landed with no diff a reviewer could read. Do not reintroduce a control
 * character here, and do not paper over it with `.gitattributes`.
 */
const keyOf = (companyId: string, cashRegisterId: string, keyVersion: string): string =>
  JSON.stringify([companyId, cashRegisterId, keyVersion]);

/**
 * In-memory provider. The Milestone-1 driver for tests and local development: a key is generated
 * into this and dies with the process.
 */
export class InMemoryPrivateKeyProvider implements PrivateKeyProvider {
  readonly #keys = new Map<string, string>();

  set(companyId: string, cashRegisterId: string, keyVersion: string, privateKeyPem: string): this {
    this.#keys.set(keyOf(companyId, cashRegisterId, keyVersion), privateKeyPem);
    return this;
  }

  privateKeyPem(companyId: string, cashRegisterId: string, keyVersion: string): string | undefined {
    return this.#keys.get(keyOf(companyId, cashRegisterId, keyVersion));
  }
}

/**
 * The environment-variable name a private key is injected under, for one
 * `(company, cash register, key version)`.
 *
 * The shape is explicit rather than clever so that an operator reading a process listing can see
 * which register a variable belongs to. Non-alphanumeric characters in the identifiers are
 * normalised to `_` because environment variable names cannot carry them.
 */
export function privateKeyEnvVar(
  companyId: string,
  cashRegisterId: string,
  keyVersion: string,
): string {
  const part = (value: string): string => value.replace(/[^A-Za-z0-9]/g, '_').toUpperCase();
  return `POS_SIGNING_KEY__${part(companyId)}__${part(cashRegisterId)}__${part(keyVersion)}`;
}

/**
 * Reads private keys from the environment. `\n` escapes are expanded so a PEM survives being set
 * as a single-line variable, which is how every secret manager and CI runner hands one over.
 */
export function envPrivateKeyProvider(
  env: NodeJS.ProcessEnv = process.env,
): PrivateKeyProvider {
  return {
    privateKeyPem(companyId, cashRegisterId, keyVersion) {
      const raw = env[privateKeyEnvVar(companyId, cashRegisterId, keyVersion)];
      if (raw === undefined || raw.length === 0) return undefined;
      return raw.includes('-----BEGIN') && raw.includes('\\n') ? raw.replace(/\\n/g, '\n') : raw;
    },
  };
}

/** Tries each provider in order and takes the first answer. */
export function firstAvailable(...providers: readonly PrivateKeyProvider[]): PrivateKeyProvider {
  return {
    privateKeyPem(companyId, cashRegisterId, keyVersion) {
      for (const provider of providers) {
        const pem = provider.privateKeyPem(companyId, cashRegisterId, keyVersion);
        if (pem !== undefined) return pem;
      }
      return undefined;
    },
  };
}

interface SigningKeyRow {
  readonly id: string;
  readonly company_id: string;
  readonly cash_register_id: string;
  readonly key_version: string;
  readonly certificate_pem: string;
  readonly valid_from: Date;
  readonly valid_to: Date | null;
}

const toRecord = (row: SigningKeyRow): SigningKeyRecord => ({
  signingKeyId: row.id,
  companyId: row.company_id,
  cashRegisterId: row.cash_register_id,
  keyVersion: row.key_version,
  certificatePem: row.certificate_pem,
  validFrom: row.valid_from,
  validTo: row.valid_to,
});

/**
 * Resolves the public half of a signing key, per `(company, cash register)`, from `signing_key`.
 *
 * The clock is injected rather than read from `Date.now()` inside the query, for two reasons: a
 * test must be able to place a key's validity window without waiting, and — more importantly — the
 * validity that matters when RE-verifying a five-year-old transaction is the validity *at the time
 * that transaction was signed*, not today's. `resolveAt` is what that later verifier will call.
 */
export class DbSigningKeyStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The key that should sign a transaction happening now. */
  async resolveCurrent(companyId: string, cashRegisterId: string): Promise<SigningKeyRecord> {
    return this.resolveAt(companyId, cashRegisterId, this.now());
  }

  /**
   * The key that was valid for this `(company, cash register)` at a given instant.
   *
   * Where several are valid at once — which the schema permits, because a rotation overlaps on
   * purpose — the most recently issued one wins. Ordering is by `valid_from`, which is a property
   * of the KEY's lifecycle and not of a transaction; the contract's "nothing orders by timestamp"
   * rule is about ordering the journal, and this does not order the journal.
   */
  async resolveAt(
    companyId: string,
    cashRegisterId: string,
    at: Date,
  ): Promise<SigningKeyRecord> {
    const rows = await this.db.query<SigningKeyRow>(
      `SELECT id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to
         FROM signing_key
        WHERE company_id = $1
          AND cash_register_id = $2
          AND valid_from <= $3
          AND (valid_to IS NULL OR valid_to > $3)
        ORDER BY valid_from DESC
        LIMIT 1`,
      [companyId, cashRegisterId, at],
    );

    const record = rows[0];
    if (record === undefined) {
      throw new SigningKeyNotFoundError(
        companyId,
        cashRegisterId,
        `no signing_key row valid at ${at.toISOString()}`,
      );
    }
    return toRecord(record);
  }

  /**
   * The key a given transaction was signed with, by `signing_key_id`. This is the AC-11 path: a
   * transaction stores its key, so its signature stays verifiable after that key has expired and
   * been replaced. Nothing here filters on validity — an expired certificate is exactly what we
   * expect to find in year four, and refusing to return it would make old transactions
   * unverifiable, which is the failure this column exists to prevent.
   */
  async byId(signingKeyId: string): Promise<SigningKeyRecord> {
    const rows = await this.db.query<SigningKeyRow>(
      `SELECT id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to
         FROM signing_key
        WHERE id = $1`,
      [signingKeyId],
    );
    const record = rows[0];
    if (record === undefined) {
      throw new SigningKeyNotFoundError('?', '?', `no signing_key row with id ${signingKeyId}`);
    }
    return toRecord(record);
  }
}
