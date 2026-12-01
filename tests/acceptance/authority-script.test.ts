/**
 * AC-7 — Skattestyrelsen's own scripts accept our signature. Build unit U-2. Verifier gate V-2.
 *
 * *** HOW AC-7 RUNS IN CI IS A DECISION, AND IT IS WRITTEN DOWN IN `docs/AC-7-VERIFICATION.md`. ***
 * PLAN.md §6 U-2 note 3 left it open on purpose and said leaving it undecided was not acceptable.
 * The short version: neither vendored script has a non-interactive entry point, so this test does
 * not drive their `main.py`. It runs their VERIFICATION CORES — unmodified, out of the vendored
 * zips — through `tests/signing/authority/verify.py`. No network, no XLSX, no `while True: input()`.
 *
 * ⚠️ WHAT PASSING THIS TEST DOES AND DOES NOT PROVE.
 * Both authority scripts try a LIST of (padding × message-form) combinations, so they ACCEPT the
 * single-hash variant too, reporting it as `type was: encoded` (SPIKE.md §1, and re-proved below).
 * So this test proves our signature is IN THE SET the authority accepts. It does NOT prove we
 * picked the right member of that set — only byte-equality against the S-2 reference vectors does
 * that, and that lives in `tests/signing/construction.test.ts`. NEITHER TEST SUBSTITUTES FOR THE
 * OTHER, and weakening either one silently removes half the guarantee.
 *
 * ⚠️ v1.0.9's XML pipeline never verifies the first transaction of a register — it seeds
 * `prev_signature = "0"` and starts at the second (SPIKE.md §1, confirmed in
 * `modules/validate_signature.py`). So the stream below carries ≥2 transactions per register, and
 * a test asserts that, or the manual gate in `docs/AC-7-VERIFICATION.md` would silently verify
 * nothing.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DbDriver } from '../../src/db/port';
import { closeTestHandles, freshTestDb } from '../support/db-handles';
import { formatAmount } from '../../src/format/canonical';
import { InMemoryPrivateKeyProvider } from '../../src/signing/key-store';
import { walkChain } from '../../src/signing/chain';
import { sharedDevKeys } from '../signing/helpers/dev-certificates';
import {
  createRegister,
  createTenant,
  makeSigner,
  recordTransaction,
} from '../signing/helpers/journal-fixture';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DRIVER = fileURLToPath(new URL('../signing/authority/verify.py', import.meta.url));

interface ScriptReport {
  readonly available: boolean;
  readonly archive: string;
  readonly error?: string;
  readonly results?: ReadonlyArray<{
    readonly id: string;
    readonly message_matches_ours: boolean;
    readonly authority_message: string;
    readonly accepted: boolean;
  }>;
}

interface Report {
  readonly scripts: Record<'krypterings' | 'v109', ScriptReport>;
  readonly harnessError?: string;
}

interface Case {
  readonly id: string;
  readonly message: string;
  readonly signature: string;
  readonly fields: Record<string, string>;
}

function pythonCommand(): string {
  return process.env['PYTHON'] ?? (process.platform === 'win32' ? 'python' : 'python3');
}

function runAuthorityScripts(certificatePem: string, cases: readonly Case[]): Report {
  const result = spawnSync(pythonCommand(), [DRIVER], {
    input: JSON.stringify({ repoRoot: REPO_ROOT, certificatePem, cases }),
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error !== undefined || result.stdout === undefined || result.stdout.length === 0) {
    throw new Error(
      `authority driver did not produce a report: ${String(result.error ?? result.stderr)}`,
    );
  }
  return JSON.parse(result.stdout) as Report;
}

/**
 * Whether the AC-7 leg can run here at all.
 *
 * *** IN CI THIS MUST NEVER BE FALSE. *** A leg that did not execute is UNPROVEN, never passed, so
 * on CI an unavailable interpreter fails the suite rather than skipping quietly. Locally it skips
 * with a named reason, so a contributor without Python — or without the four pinned import-path
 * packages ci.yml installs (`cryptography`, `loguru`, `pandas`, `lxml`) — can still run
 * `npm run check` (D-1123).
 */
function availability(): { ok: boolean; reason: string } {
  for (const archive of [
    'ufst-xml-encryptionvalidation-script.zip',
    'ufst-xml-validation-v109.zip',
  ]) {
    if (!existsSync(`${REPO_ROOT}tools/authority/${archive}`)) {
      return { ok: false, reason: `vendored authority asset missing: ${archive}` };
    }
  }
  const probe = spawnSync(pythonCommand(), ['--version'], { encoding: 'utf8' });
  if (probe.error !== undefined || probe.status !== 0) {
    return { ok: false, reason: `no usable Python interpreter (${pythonCommand()})` };
  }
  // The driver imports the scripts' own packages, not just the interpreter: the krypterings core
  // needs `loguru`, v1.0.9's `modules.conventions.variables` needs `pandas` and `lxml`, and the
  // harness itself needs `cryptography` (ci.yml installs exactly these four, pinned). A machine with
  // Python but without them cannot run the leg — locally that SKIPS with a named reason (UNPROVEN
  // here, as the header above says); in CI the packages are always installed, so this probe stays
  // true there and the leg keeps failing the suite rather than skipping (D-1123).
  const MODULES = ['cryptography', 'loguru', 'pandas', 'lxml'];
  const missing = spawnSync(
    pythonCommand(),
    ['-c', `import ${MODULES.join(', ')}`],
    { encoding: 'utf8' },
  );
  if (missing.error !== undefined || missing.status !== 0) {
    return {
      ok: false,
      reason: `the interpreter (${pythonCommand()}) cannot import the driver's dependencies (${MODULES.join(', ')}): ${String(missing.stderr).split('\n')[0]}`,
    };
  }
  return { ok: true, reason: '' };
}

const IN_CI = process.env['CI'] === 'true' || process.env['CI'] === '1';
const available = availability();

afterEach(async () => {
  await closeTestHandles();
});

let keys: ReturnType<typeof sharedDevKeys>;
beforeAll(() => {
  keys = sharedDevKeys();
});

const CVR = '12345678';

/** Builds a real two-register stream and returns the cases plus the certificate that signed them. */
async function buildStream(): Promise<{ certificatePem: string; cases: Case[]; perRegister: number[] }> {
  // Reset + migrate on the OWNER handle; the test runs as the APP (pos_app on Postgres).
  // The reset is GUARDED (D-13, R-3). See `tests/support/db-handles.ts`.
  const { app: db } = await freshTestDb();

  const privateKeys = new InMemoryPrivateKeyProvider();
  const tenant = await createTenant(db, { cvr: CVR });
  // ONE key across both registers, because the driver verifies a batch under one certificate.
  // AC-9's two-tenants-two-keys case is proven in `tests/signing/signing-port.test.ts`.
  const registerOne = await createRegister(db, tenant, privateKeys, {
    registerId: '123.45678-A',
    keyPair: keys.tenantA,
    keyVersion: 'ac7-a',
  });
  const registerTwo = await createRegister(db, tenant, privateKeys, {
    registerId: '123.45678-B',
    keyPair: keys.tenantA,
    keyVersion: 'ac7-b',
  });
  privateKeys.set(tenant.companyId, registerTwo.cashRegisterId, 'ac7-b', keys.tenantA.privateKeyPem);
  const signer = makeSigner(db, privateKeys);

  // Interleaved, three per register — comfortably past v1.0.9's "skips the first" behaviour.
  const plan: Array<[typeof registerOne, string]> = [
    [registerOne, '1'],
    [registerTwo, '2'],
    [registerOne, '3'],
    [registerTwo, '4'],
    [registerOne, '5'],
    [registerTwo, '6'],
  ];
  for (const [register, nr] of plan) {
    await recordTransaction(db, signer, tenant, register, { nr });
  }

  const cases: Case[] = [];
  const perRegister: number[] = [];
  for (const register of [registerOne, registerTwo]) {
    const walk = await walkChain(db, tenant.companyId, register.cashRegisterId);
    expect(walk.intact).toBe(true);
    const links = walk.segments[0]!.links;
    perRegister.push(links.length);
    for (const link of links) {
      cases.push({
        id: `${register.registerId}#${link.nr}`,
        message: link.signedMessage,
        signature: link.signature,
        fields: {
          previousSignature: link.previousSignature,
          nr: link.nr,
          transId: link.transId,
          transType: link.transType,
          transDate: link.transDate,
          transTime: link.transTime,
          empId: link.empId,
          // Rendered from the STORED MINOR UNITS through our formatter — deliberately NOT sliced
          // out of `signedMessage`. Splitting our own message on `;` and handing the pieces back
          // for re-joining on `;` would make the comparison below circular and near-vacuous.
          transAmntIn: formatAmount(link.transAmntInMinor),
          transAmntEx: formatAmount(link.transAmntExMinor),
          registerId: link.registerId,
          companyIdent: link.companyIdent,
        },
      });
    }
  }

  return { certificatePem: keys.tenantA.certificatePem, cases, perRegister };
}

describe('AC-7 — the vendored authority scripts accept our signature', () => {
  it('has a runnable AC-7 leg', () => {
    if (!available.ok && IN_CI) {
      throw new Error(
        `AC-7 cannot run in CI and a leg that did not execute is UNPROVEN, never passed: ${available.reason}`,
      );
    }
    if (!available.ok) {
      console.warn(`[AC-7] SKIPPED LOCALLY — ${available.reason}. This leg is UNPROVEN on this machine.`);
    }
    expect(available.ok || !IN_CI).toBe(true);
  });

  it.runIf(available.ok)(
    'both scripts accept every signature in a two-register stream',
    async () => {
      const { certificatePem, cases, perRegister } = await buildStream();

      // v1.0.9's XML pipeline skips the FIRST transaction of every register, so a one-transaction
      // fixture would verify nothing at all (SPIKE.md §1, PLAN.md §6 U-2 note 4).
      expect(cases.length).toBeGreaterThanOrEqual(4);
      for (const count of perRegister) expect(count).toBeGreaterThanOrEqual(2);

      const report = runAuthorityScripts(certificatePem, cases);
      expect(report.harnessError).toBeUndefined();

      for (const name of ['krypterings', 'v109'] as const) {
        const script = report.scripts[name];
        expect(script, `${name} report missing`).toBeDefined();
        expect(script.available, `${name} could not run: ${script.error ?? ''}`).toBe(true);
        expect(script.results).toHaveLength(cases.length);
        for (const result of script.results!) {
          expect(result.accepted, `${name} rejected ${result.id}`).toBe(true);
        }
      }
    },
  );

  it.runIf(available.ok)(
    "the authority's own message builder reproduces our canonical form (AC-8)",
    async () => {
      // Both scripts join the 11 fields themselves in `Signature.full_message`. The field values
      // come from their own COLUMNS (and, for the amounts, from the stored minor units through
      // `formatAmount`) — never sliced out of `signedMessage`, which would make this circular.
      //
      // Scope, stated honestly: this catches a separator or ordering drift between our formatter
      // and the authority's parser. It does NOT independently establish which value belongs in
      // which slot — the driver's own FIELD_ORDER asserts that, and a matching error in both would
      // cancel out. What pins the slots is the S-2 reference vectors in `canonical.test.ts`, whose
      // messages were produced in a spike the authority's scripts accepted.
      const { certificatePem, cases } = await buildStream();
      const report = runAuthorityScripts(certificatePem, cases);

      for (const name of ['krypterings', 'v109'] as const) {
        for (const result of report.scripts[name].results!) {
          const ours = cases.find((c) => c.id === result.id)!;
          expect(result.authority_message, `${name} disagrees on ${result.id}`).toBe(ours.message);
          expect(result.message_matches_ours).toBe(true);
        }
      }
    },
  );

  it.runIf(available.ok)(
    'the hex-string misreading IS rejected by both scripts',
    async () => {
      const { certificatePem, cases } = await buildStream();
      const first = cases[0]!;
      // Reproduce the trap against the same key: sign the inner digest as 128 hex CHARACTERS.
      const { createHash, constants, sign } = await import('node:crypto');
      const hex = createHash('sha512').update(first.message, 'utf8').digest('hex');
      const trapped = sign('sha512', Buffer.from(hex, 'utf8'), {
        key: keys.tenantA.privateKeyPem,
        padding: constants.RSA_PKCS1_PADDING,
      }).toString('base64');

      const report = runAuthorityScripts(certificatePem, [
        { ...first, id: 'hex-misread', signature: trapped },
      ]);
      for (const name of ['krypterings', 'v109'] as const) {
        expect(report.scripts[name].results![0]!.accepted, `${name} accepted the hex trap`).toBe(false);
      }
    },
  );

  it.runIf(available.ok)(
    'the single-hash variant is ALSO accepted — which is why "differs" is the only safe assertion',
    async () => {
      // *** THIS TEST EXISTS TO STOP SOMEONE "IMPROVING" THE SINGLE-HASH ASSERTION ELSEWHERE INTO
      // "the script rejects it". IT DOES NOT. *** SPIKE.md §1 recorded this; here it is, re-proved
      // from the vendored code on every CI run, so the day an authority update changes it we find
      // out from a failing test rather than from a wrong comment.
      const { certificatePem, cases } = await buildStream();
      const first = cases[0]!;
      const { constants, sign } = await import('node:crypto');
      const singleHash = sign('sha512', Buffer.from(first.message, 'utf8'), {
        key: keys.tenantA.privateKeyPem,
        padding: constants.RSA_PKCS1_PADDING,
      }).toString('base64');

      expect(singleHash).not.toBe(first.signature);

      const report = runAuthorityScripts(certificatePem, [
        { ...first, id: 'single-hash', signature: singleHash },
      ]);
      for (const name of ['krypterings', 'v109'] as const) {
        expect(
          report.scripts[name].results![0]!.accepted,
          `${name} no longer accepts the single-hash variant — SPIKE.md §1 and PLAN.md §6 U-2 note 2 need revisiting`,
        ).toBe(true);
      }
    },
  );

  it.runIf(available.ok)('rejects a signature made with a different key', async () => {
    const { certificatePem, cases } = await buildStream();
    const first = cases[0]!;
    const { constants, createHash, sign } = await import('node:crypto');
    const foreign = sign(
      'sha512',
      createHash('sha512').update(first.message, 'utf8').digest(),
      { key: keys.tenantB.privateKeyPem, padding: constants.RSA_PKCS1_PADDING },
    ).toString('base64');

    const report = runAuthorityScripts(certificatePem, [
      { ...first, id: 'foreign-key', signature: foreign },
    ]);
    for (const name of ['krypterings', 'v109'] as const) {
      expect(report.scripts[name].results![0]!.accepted).toBe(false);
    }
  });
});
