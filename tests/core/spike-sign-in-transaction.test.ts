/**
 * ===========================================================================
 *  SPIKE **S-3** — signing INSIDE a `Db.transaction`. Obligation **O-28**, risk **§7 R-2**.
 * ===========================================================================
 *
 * **The question.** `U4-BRIEF.md` §2 freezes the finalisation order as *allocate `nr` → format
 * canonical → sign → render → append → project*, in ONE transaction. Nothing in this repository has
 * ever signed inside a transaction: the only signing fixture
 * (`tests/signing/helpers/journal-fixture.ts:204`) signs outside any, and `DbSigningKeyStore`
 * (`src/signing/key-store.ts:156-160`) reads through whichever `Db` it was CONSTRUCTED with.
 *
 * So a signer built once over the driver handle would, inside `db.transaction`:
 *   * on **PGlite** — query a single-connection database whose one connection is inside an open
 *     transaction, which is expected to HANG;
 *   * on **real Postgres** — take a DIFFERENT pooled connection (`src/db/postgres.ts:57-73` uses
 *     `pg.Pool`), and read `signing_key` OUTSIDE the finalisation snapshot. Silently. Which is the
 *     worse of the two, because nothing fails.
 *
 * **The proposed answer** is `FinaliseDeps.signerFor: (tx: Db) => SigningPort & { currentKeyId }`
 * (§2.0) — a FACTORY over `tx`, so the key store is bound to the finalisation transaction and not
 * to the driver handle. This file executes that, on both legs, before U-4b is assigned.
 *
 * **How the gate below proves it rather than assuming it:** the `signing_key` row is inserted
 * INSIDE the transaction and is therefore visible to that transaction and to nothing else. A signer
 * that resolved it has demonstrably read the finalisation snapshot. A signer that cached a
 * connection at construction — the specific failure §7 R-2 says to escalate on — could not have.
 *
 * ⚠️ **Guarded timeouts throughout.** A hang must fail this test, not hang CI.
 *
 * ⚠️ This file loads, stores and selects NO key material into `src/core`. The private half never
 * leaves `InMemoryPrivateKeyProvider`, exactly as in U-2's own tests. `src/core` takes an injected
 * signer and has no key-loading path (ESCALATION §1, D-56).
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migrate } from '../../db/migrate';
import { asConsecutiveNumber, asTransId } from '../../src/contract/types';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import { canonicalMessage } from '../../src/format/canonical';
import { DevKeySigningDriver, verifyAgainstCertificate } from '../../src/signing/dev-key-driver';
import { DbSigningKeyStore, InMemoryPrivateKeyProvider } from '../../src/signing/key-store';
import type { IssuedSignature } from '../../src/signing/port';
import { sharedDevKeys } from '../signing/helpers/dev-certificates';
import { resetPublicSchema } from '../support/reset-schema';

const LEG = process.env['DATABASE_URL'] === undefined ? 'PGlite' : 'Postgres';

/** Long enough that a slow CI runner is not mistaken for a hang; short enough to fail fast. */
const GUARD_MS = 5_000;

type Guarded<T> =
  | { readonly kind: 'resolved'; readonly value: T }
  | { readonly kind: 'threw'; readonly error: string }
  | { readonly kind: 'timed-out' };

/**
 * Races `work` against a timer, and — this is the part that matters — leaves the losing promise
 * with a rejection handler already attached. On PGlite the hung query resolves or rejects once the
 * enclosing transaction ends; without this it would surface as an unhandled rejection in an
 * unrelated test file.
 */
async function guarded<T>(work: () => Promise<T>, ms = GUARD_MS): Promise<Guarded<T>> {
  const attempt: Promise<Guarded<T>> = Promise.resolve()
    .then(work)
    .then(
      (value) => ({ kind: 'resolved' as const, value }),
      (error: unknown) => ({
        kind: 'threw' as const,
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      }),
    );

  let timer: NodeJS.Timeout | undefined;
  const expiry = new Promise<Guarded<T>>((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'timed-out' }), ms);
  });

  const outcome = await Promise.race([attempt, expiry]);
  if (timer !== undefined) clearTimeout(timer);
  return outcome;
}

const ID = {
  company: '018f7a00-0004-7000-8000-000000000001',
  location: '018f7a00-0004-7000-8000-000000000002',
  register: '018f7a00-0004-7000-8000-000000000003',
  employee: '018f7a00-0004-7000-8000-000000000004',
} as const;

const CVR = '12345678';
const REGISTER_ID = '123.45678-A';
const KEY_VERSION = 'dev-1';

/**
 * The key version installed INSIDE the transaction by the third test. It is distinct from every
 * other version in this file on purpose: "which key version signed?" is the observable that
 * separates "read the finalisation snapshot" from "read committed state", on either leg.
 */
const HANDLE_PROBE_KEY_VERSION = 'dev-handle';

const keys = new InMemoryPrivateKeyProvider();

/**
 * A FIXED clock, injected into every key store in this file.
 *
 * `DbSigningKeyStore.resolveCurrent` filters on `valid_from <= now` and orders `valid_from DESC`
 * (`key-store.ts:187`), so with `new Date()` the answer to "which key did it resolve?" would depend
 * on the runner's wall clock. This file exists to answer exactly that question, and O-28 keeps it
 * as a permanent test, so the clock is pinned. Every `valid_from` below sits before it, in a
 * deliberate order.
 */
const SPIKE_CLOCK = (): Date => new Date('2026-06-01T00:00:00Z');

/** §2.0, verbatim: a factory over `tx`, never a signer built once over the driver handle. */
const signerFor = (tx: Db): DevKeySigningDriver =>
  new DevKeySigningDriver(new DbSigningKeyStore(tx, SPIKE_CLOCK), keys);

function aMessage(nr: string): string {
  return canonicalMessage({
    previousSignature: '0',
    nr: asConsecutiveNumber(nr),
    transId: asTransId(randomUUID()),
    transType: 'SALE',
    transDate: '2026-09-18',
    transTime: '12:34:56',
    empId: '1002',
    transAmntIn: 12_500n,
    transAmntEx: 10_000n,
    registerId: REGISTER_ID,
    companyIdent: CVR,
  });
}

/**
 * Installs the PUBLIC half of a key, through whichever `Db` it is handed.
 *
 * `validFrom` is explicit on every call because `DbSigningKeyStore.resolveCurrent` orders by
 * `valid_from DESC LIMIT 1` (`key-store.ts:187`): two keys sharing a `valid_from` would make
 * "which key did it resolve?" a coin toss, and this whole file is about answering exactly that.
 */
async function installSigningKey(
  db: Db,
  options: { id: string; keyVersion: string; certificatePem: string; validFrom: string },
): Promise<void> {
  await db.query(
    `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      options.id,
      ID.company,
      ID.register,
      options.keyVersion,
      options.certificatePem,
      new Date(options.validFrom),
    ],
  );
}

describe(`SPIKE S-3 · signing inside Db.transaction (${LEG})`, () => {
  let db: DbDriver;
  const certificate = sharedDevKeys().tenantA;

  beforeAll(async () => {
    db = await createDb();
    // GUARDED (D-13, R-3), through the helper U-S1 landed. This file was written against `main`
    // before `a71b588`, where the repo-wide pattern was still an unguarded
    // `DROP SCHEMA public CASCADE` — after the rebase it was the last raw caller left, and an
    // unguarded drop is aimed at whatever `DATABASE_URL` happens to point at. `resetPublicSchema`
    // asks the connection what it is and refuses unless it is PGlite, its `current_database()` is
    // a test database, or the opt-in is exactly `1`.
    await resetPublicSchema(db);
    await migrate(db);

    // The dimension graph is COMMITTED. Only the `signing_key` row is written inside the
    // transaction under test, so that "did the signer read the transaction's snapshot?" has
    // exactly one possible answer.
    await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
      ID.company,
      CVR,
      'Café Nordstjernen',
    ]);
    await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [
      ID.location,
      ID.company,
      'Nørrebro',
    ]);
    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1, $2, $3, $4, $5)`,
      [ID.register, ID.company, ID.location, REGISTER_ID, 'SN-0001'],
    );
    await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1, $2, $3)', [
      ID.employee,
      ID.company,
      '1002',
    ]);

    // The private half goes to memory and nowhere else. Never a file, never a column.
    keys.set(ID.company, ID.register, KEY_VERSION, certificate.privateKeyPem);
  });

  afterAll(async () => {
    await db.close();
  });

  it('sign-inside-finalisation-transaction', async () => {
    const signingKeyId = randomUUID();
    const message = aMessage('1');

    const outcome = await guarded(() =>
      db.transaction(async (tx) => {
        // Written inside the transaction: visible to `tx`, invisible to everything else until
        // COMMIT. This is what makes the assertions below about the SNAPSHOT rather than about
        // "a query happened to work".
        await installSigningKey(tx, {
          id: signingKeyId,
          keyVersion: KEY_VERSION,
          certificatePem: certificate.certificatePem,
          validFrom: '2024-01-01T00:00:00Z',
        });

        // §2.1 step 3, exactly as the brief writes it.
        const signer = signerFor(tx);
        const currentKeyId = await signer.currentKeyId(ID.company, ID.register);
        const issued = await signer.sign(ID.company, ID.register, message);
        return { currentKeyId, issued };
      }),
    );

    // A hang is a failure here, and it names itself rather than stalling CI.
    expect(outcome.kind, `S-3 on ${LEG}: ${JSON.stringify(outcome)}`).toBe('resolved');
    if (outcome.kind !== 'resolved') return;

    // 1. The key store bound to `tx` resolved the row written INSIDE `tx`. Nothing constructed at
    //    driver level could have seen it, so nothing cached a connection (§7 R-2's escalation case).
    expect(outcome.value.currentKeyId).toBe(signingKeyId);
    expect(outcome.value.issued.keyVersion).toBe(KEY_VERSION);

    // 2. It is a real signature, under the real construction, verifiable against the certificate
    //    stored with it — which is the check §2.1 step 3 runs BEFORE append.
    expect(
      verifyAgainstCertificate(message, outcome.value.issued.signature, certificate.certificatePem),
    ).toBe(true);
    expect(verifyAgainstCertificate(`${message}x`, outcome.value.issued.signature, certificate.certificatePem)).toBe(
      false,
    );

    // 3. And it committed: the key the signature is bound to is on disk after the transaction.
    const rows = await db.query<{ id: string }>('SELECT id FROM signing_key WHERE id = $1', [
      signingKeyId,
    ]);
    expect(rows).toHaveLength(1);

    // D-10: the measured result belongs in the CI log, not only in a green tick.
    console.log(`[S-3 ${LEG}] signerFor(tx) signed inside the transaction: key ${signingKeyId}`);
  });

  it("classifies a genuine failure as 'threw', not as a hang", async () => {
    // Review finding: the probe below has a third assertion that pins the REASON a handle-bound
    // signer failed (`SigningKeyNotFoundError`), and on neither leg does that branch execute —
    // PGlite takes the timed-out branch, Postgres the resolved one. So the branch is a guard
    // against an outcome neither leg currently produces, and the machinery it depends on was
    // never exercised.
    //
    // This exercises it, on BOTH legs, without touching the probe: `guarded()` must report a real
    // rejection as `threw` and carry the error's name out, rather than swallowing it into
    // `timed-out` (which would make the probe's assertion 2 pass for the wrong reason — a hang it
    // never had). No transaction is opened, so nothing here can hang.
    const noKeyForThisRegister = '018f7a00-0004-7000-8000-00000000ffff';
    const outcome = await guarded(() =>
      new DevKeySigningDriver(new DbSigningKeyStore(db, SPIKE_CLOCK), keys).sign(
        ID.company,
        noKeyForThisRegister,
        aMessage('4'),
      ),
    );

    expect(outcome.kind, JSON.stringify(outcome)).toBe('threw');
    if (outcome.kind !== 'threw') return;
    expect(outcome.error).toMatch(/SigningKeyNotFoundError/);
  });

  it('rolls the whole finalisation back, signature included, when a later step throws', async () => {
    // The property the frozen order depends on: signing is INSIDE the transaction, so a failure
    // after it (render, append, project) undoes everything the transaction did. If the signer had
    // been reading or writing outside `tx`, this row would survive the rollback.
    const signingKeyId = randomUUID();
    const message = aMessage('2');

    const outcome = await guarded(() =>
      db.transaction(async (tx) => {
        await installSigningKey(tx, {
          id: signingKeyId,
          keyVersion: 'dev-rollback',
          certificatePem: certificate.certificatePem,
          validFrom: '2025-01-01T00:00:00Z',
        });
        keys.set(ID.company, ID.register, 'dev-rollback', certificate.privateKeyPem);
        const issued = await signerFor(tx).sign(ID.company, ID.register, message);
        expect(issued.signature.length).toBeGreaterThan(0);
        throw new Error('render failed after signing');
      }),
    );

    expect(outcome.kind).toBe('threw');
    const rows = await db.query<{ id: string }>('SELECT id FROM signing_key WHERE id = $1', [
      signingKeyId,
    ]);
    expect(rows).toHaveLength(0);
  });

  it('driver-handle-key-store-does-not-see-the-finalisation-snapshot', async () => {
    // The diagnostic half of S-3 — WHY `signerFor` has to be a factory over `tx` and not a signer
    // constructed once over the driver handle. The SYMPTOM is expected to differ by leg, and both
    // are recorded rather than assumed:
    //
    //   PGlite   — one connection, already inside a transaction, so a handle query queues behind it
    //              and this is expected to time out under the guard.
    //   Postgres — `pg.Pool` hands out a DIFFERENT connection, so the handle query succeeds and
    //              reads the COMMITTED state. Which is the dangerous one: nothing fails, and the
    //              transaction is recorded against a key that is not the one it resolved.
    //
    // The assertion below is the leg-independent claim underneath both symptoms: whatever the
    // handle-bound signer does, it never observes the key this transaction installed. It is
    // written as "did it see the snapshot?" so that a future driver change which made the hang go
    // away could not make the test pass for the wrong reason.
    const signingKeyId = randomUUID();
    const message = aMessage('3');

    /**
     * Carries the probe's two readings out of the transaction ON the throw that rolls it back.
     *
     * One control path does both jobs: if the throw never happens the readings never arrive, so
     * there is no way for this test to assert on a probe that did not actually run. A captured
     * `let` would leave that hole open — and, on top of it, the compiler cannot see that a callback
     * assigned it before the read.
     */
    class ProbeComplete extends Error {
      constructor(
        readonly bound: string,
        readonly unbound: Guarded<IssuedSignature>,
      ) {
        super('probe complete — roll the probe back');
        this.name = 'ProbeComplete';
      }
    }

    let probe: ProbeComplete | undefined;
    try {
      await db.transaction(async (tx) => {
        await installSigningKey(tx, {
          id: signingKeyId,
          keyVersion: HANDLE_PROBE_KEY_VERSION,
          certificatePem: certificate.certificatePem,
          validFrom: '2026-01-01T00:00:00Z',
        });
        // The private half is made available FIRST, so that "the handle-bound signer did not sign
        // with this key" can only ever mean "it did not resolve this key" — never "it resolved it
        // and then could not find the private half".
        keys.set(ID.company, ID.register, HANDLE_PROBE_KEY_VERSION, certificate.privateKeyPem);

        // The tx-bound signer resolves the key this transaction installed…
        const bound = await signerFor(tx).currentKeyId(ID.company, ID.register);

        // …and a signer built over the DRIVER HANDLE — same class, same clock, same private keys,
        // the one single difference being the `Db` its key store was constructed with — is asked
        // to do the real thing, under the guard.
        const handleSigner = new DevKeySigningDriver(new DbSigningKeyStore(db, SPIKE_CLOCK), keys);
        const unbound = await guarded(() => handleSigner.sign(ID.company, ID.register, message));

        // Nothing this probe wrote is allowed to survive it.
        throw new ProbeComplete(bound, unbound);
      });
    } catch (error) {
      if (!(error instanceof ProbeComplete)) throw error;
      probe = error;
    }

    expect(probe, 'the probe did not run to completion').toBeDefined();
    if (probe === undefined) return;

    // 1. The tx-bound signer DID read the finalisation snapshot. This is the control: without it,
    //    assertion 2 could pass simply because the key was never installed.
    expect(probe.bound).toBe(signingKeyId);

    // 2. THE LEG-INDEPENDENT CLAIM, and the whole point of this test. Whatever the handle-bound
    //    signer does — hang, throw, or succeed — it never signs with the key this transaction
    //    installed, because it is not reading this transaction's snapshot. Stated over the
    //    OBSERVABLE (which key signed) rather than over the symptom (hang vs. success), so that a
    //    future driver change which made the PGlite hang go away could not turn this green for the
    //    wrong reason.
    const sawFinalisationSnapshot =
      probe.unbound.kind === 'resolved' && probe.unbound.value.keyVersion === HANDLE_PROBE_KEY_VERSION;
    expect(
      sawFinalisationSnapshot,
      `driver-handle signer on ${LEG}: ${JSON.stringify(probe.unbound)}`,
    ).toBe(false);

    // 3. And it failed for the RIGHT reason. Without this, a `SigningKeyUnusableError` — or any
    //    unrelated breakage — would satisfy assertion 2 while proving nothing at all.
    if (probe.unbound.kind === 'threw') {
      expect(probe.unbound.error, `on ${LEG}`).toMatch(/SigningKeyNotFoundError/);
    }

    // 4. The probe left nothing behind.
    const rows = await db.query<{ id: string }>('SELECT id FROM signing_key WHERE id = $1', [
      signingKeyId,
    ]);
    expect(rows).toHaveLength(0);

    // The per-leg SYMPTOM is the evidence S-3 owes the record (D-10: the measured result belongs in
    // the CI log, not only in a green tick). The assertions above are leg-independent; this is not,
    // and it is deliberately a log rather than an assertion.
    const symptom =
      probe.unbound.kind === 'resolved'
        ? `SIGNED SILENTLY with key version ${probe.unbound.value.keyVersion} — the COMMITTED one, ` +
          'not the one this transaction installed, and nothing failed'
        : probe.unbound.kind === 'threw'
          ? `threw ${probe.unbound.error}`
          : `HUNG (no answer within ${String(GUARD_MS)} ms) — the single connection is inside the transaction`;
    console.log(`[S-3 ${LEG}] driver-handle signer inside the transaction: ${symptom}`);
  });
});
