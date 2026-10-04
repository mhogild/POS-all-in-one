/**
 * U-1 · Validation harness self-tests (PLAN.md §"U-1", acceptance (1)–(7); D-199, D-202).
 *
 * Gate A — `validateSaftXsd`: XSD v1.0.4 read out of `tools/authority/saf-t.zip`, with
 * `xmldsig-core-schema.xsd` from the v1.0.9 zip preloaded under its w3.org URL. No vendoring, no
 * schema rewrite. Runs everywhere.
 *
 * Gate B — `runV109`: Skattestyrelsen's v1.0.9 whole pipeline in its own pinned venv
 * (`PYTHON_V109`, exported by the CI step). Offline by construction AND by check: the harness
 * patches the network in-process before the authority's `main.py` is imported, records each
 * attempt in `networkAttempts`, and refuses it. Skips LOUDLY locally when `PYTHON_V109` is unset;
 * on CI an unset `PYTHON_V109` FAILS the suite (a leg that did not execute is unproven, not passed).
 *
 * Every line this file prints starts with `[GATE A <leg>]` or `[GATE B <leg>]`.
 */
import { X509Certificate } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { sharedDevKeys } from '../signing/helpers/dev-certificates';
import { readAuthoritySample, readV109File, SAMPLE_FILE_NAME } from './support/authority-zip';
import { gateBMode, gateBViolations, reportFromChild, runV109, runV109Job, type V109Report } from './support/v109-gate';
import { V109_ALLOW_LIST, V109_ALLOW_LIST_SOURCE_RUN } from './support/v109-allow-list';
import { runXsdGate, validateSaftXsd } from './support/xsd-gate';

const LEG = process.env['DATABASE_URL'] === undefined ? 'PGlite' : 'Postgres';
const IN_CI = process.env['CI'] === 'true' || process.env['CI'] === '1';

const sayA = (...parts: unknown[]): void => {
  console.log(`[GATE A ${LEG}]`, ...parts);
};
const sayB = (...parts: unknown[]): void => {
  console.log(`[GATE B ${LEG}]`, ...parts);
};

const SAMPLE = readAuthoritySample();

/** Applies a string mutation and proves it changed something — a no-op mutation is a false pass. */
function mutate(xml: string, from: RegExp, to: string): string {
  const out = xml.replace(from, to);
  expect(out).not.toBe(xml);
  return out;
}

// ── Gate A ──────────────────────────────────────────────────────────────────────────────────────

describe('gate A — xmllint-wasm against XSD v1.0.4 + preloaded xmldsig', () => {
  it('(1) positive control: the authority sample is valid', async () => {
    const result = await validateSaftXsd(SAMPLE);
    sayA(`(1) authority sample: valid=${String(result.valid)} errors=${String(result.errors.length)}`);
    for (const e of result.errors) sayA('   ', e);
    expect(result).toEqual({ valid: true, errors: [] });
  });

  const mutations: ReadonlyArray<readonly [name: string, from: RegExp, to: string, expect: RegExp]> = [
    // company/companyName (the first one after <company>) is mandatory.
    ['companyName removed', /(<company>\s*<companyIdent>[^<]*<\/companyIdent>\s*)<companyName>[^<]*<\/companyName>/, '$1', /companyName/],
    ['curCode USD', /<curCode>DKK<\/curCode>/, '<curCode>USD</curCode>', /curCode/],
    ['<headerComment/> (empty optional)', /<headerComment>[^<]*<\/headerComment>/, '<headerComment/>', /headerComment/],
  ];

  for (const [name, from, to, mentions] of mutations) {
    it(`(2) negative control: ${name} is invalid`, async () => {
      const result = await validateSaftXsd(mutate(SAMPLE, from, to));
      sayA(`(2) ${name}: valid=${String(result.valid)} first error=${result.errors[0] ?? '(none)'}`);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.join('\n')).toMatch(mentions);
    });
  }

  it('(3) fails closed: without the xmldsig preload the gate throws', async () => {
    // Not just any rejection: the schema must fail to COMPILE because the xmldsig import was not found.
    const error = await runXsdGate(SAMPLE, { preloadXmldsig: false }).then(
      () => undefined,
      (e: unknown) => e as Error,
    );
    expect(error, 'gate A must throw without the preload').toBeInstanceOf(Error);
    expect(error!.message).toContain("Failed to locate a schema at location 'http://www.w3.org/TR/xmldsig-core/xmldsig-core-schema.xsd'");
    expect(error!.message).toContain('xmldsig#}Signature');
    expect(error!.message).toContain('WXS schema SAF-T.xsd failed to compile');
    sayA('(3) no xmldsig preload: threw, as required (fails closed)');
  });
});

// ── The frozen allow-list (D-199) ───────────────────────────────────────────────────────────────

describe('gate B allow-list — frozen, enumerated from run 36750485869 (D-199)', () => {
  it('(5) lists exactly the certificate findings seen in that run, each with its v1.0.9 source line', () => {
    expect(V109_ALLOW_LIST_SOURCE_RUN).toBe('36750485869');
    expect(Object.isFrozen(V109_ALLOW_LIST)).toBe(true);
    expect(V109_ALLOW_LIST.map((x) => x.type).sort()).toEqual([
      'CERTIFICATE_NOT_TRUSTED_ISSUER',
      'CERTIFICATE_OCSP_COMPLETE_ERROR',
    ]);
    const source = readV109File('modules/validate_certificate.py').split('\n');
    const enumSource = readV109File('modules/conventions/error_types.py');
    for (const entry of V109_ALLOW_LIST) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(entry.check).toBe('Certificate check');
      expect(entry.element).toBe('certificateData');
      // The cited line really emits this finding in the vendored v1.0.9 — not a paraphrase.
      const match = /^modules\/validate_certificate\.py:(\d+)$/.exec(entry.source);
      expect(match, entry.source).not.toBeNull();
      const line = source[Number(match![1]) - 1] ?? '';
      const member = /^\s*(\w+) = '([A-Z_]+)'$/m;
      const enumLine = enumSource.split('\n').find((l) => l.includes(`'${entry.type}'`)) ?? '';
      const memberName = member.exec(enumLine)?.[1];
      expect(memberName, `enum member for ${entry.type}`).toBeDefined();
      expect(line, `${entry.source} for ${entry.type}`).toContain(`CertificateErrors.${memberName!}`);
      sayB(`(5) allow-list ${entry.type} @ ${entry.source}: ${line.trim()}`);
    }
  });
});

// ── The verdict, pure (no Python) ───────────────────────────────────────────────────────────────

describe('gate B verdict — gateBViolations', () => {
  const base: V109Report = {
    statusError: 'Error',
    findings: [
      { check: 'Naming check', status: 'OK', type: 'None', element: 'None', row: 'None' },
      { check: 'Structure check', status: 'OK', type: 'None', element: 'None', row: 'None' },
      { check: 'Signature check', status: 'OK', type: 'None', element: 'None', row: 'None' },
      { check: 'Value check', status: 'OK', type: 'None', element: 'None', row: 'None' },
      { check: 'Certificate check', status: 'Error', type: 'CERTIFICATE_NOT_TRUSTED_ISSUER', element: 'certificateData', row: '10' },
      { check: 'Certificate check', status: 'Error', type: 'CERTIFICATE_OCSP_COMPLETE_ERROR', element: 'certificateData', row: '10' },
    ],
    networkAttempts: [],
    unexpectedErrors: [],
    exitStatus: 0,
  };

  it('passes when the only errors are allow-listed certificate findings', () => {
    expect(gateBViolations(base)).toEqual([]);
  });

  it('fails on any value finding (value findings never go on the allow-list)', () => {
    const report = { ...base, findings: [...base.findings, { check: 'Value check', status: 'Error', type: 'NO_RELATION_TO_BASICS_FOUND', element: 'transType', row: '3' }] };
    expect(gateBViolations(report)).toEqual(['[Value check] NO_RELATION_TO_BASICS_FOUND element=transType row=3']);
  });

  it('fails on a certificate finding that is not allow-listed', () => {
    const report = { ...base, findings: [...base.findings, { check: 'Certificate check', status: 'Error', type: 'CERTIFICATE_EXPIRED', element: 'certificateData', row: '3' }] };
    expect(gateBViolations(report)).toEqual(['[Certificate check] CERTIFICATE_EXPIRED element=certificateData row=3']);
  });

  it('fails on an allow-listed type reported under a different check', () => {
    const report = { ...base, findings: [...base.findings, { check: 'Signature check', status: 'Error', type: 'CERTIFICATE_NOT_TRUSTED_ISSUER', element: 'certificateData', row: '3' }] };
    expect(gateBViolations(report)).toEqual(['[Signature check] CERTIFICATE_NOT_TRUSTED_ISSUER element=certificateData row=3']);
  });

  it('fails on any network attempt (D-202)', () => {
    expect(gateBViolations({ ...base, networkAttempts: ['urlopen http://x.invalid/'] })).toEqual(['network attempt (D-202): urlopen http://x.invalid/']);
  });

  it('fails on a check that crashed inside v1.0.9 (its swallowed error would otherwise read as OK)', () => {
    expect(gateBViolations({ ...base, unexpectedErrors: ['KeyError: x'] })).toEqual(['v1.0.9 check crashed (swallowed): KeyError: x']);
  });

  it('fails on a harness error', () => {
    expect(gateBViolations({ ...base, harnessError: 'boom' })).toEqual(['harness error: boom']);
  });

  it('fails on a non-zero child exit status even when a clean JSON report was printed', () => {
    const printed = JSON.stringify({ findings: base.findings, networkAttempts: [], unexpectedErrors: [], statusError: 'Error' });
    expect(gateBViolations(reportFromChild(0, printed))).toEqual([]);
    const crashedAfterPrinting = reportFromChild(1, printed);
    expect(crashedAfterPrinting.harnessError).toBeUndefined();
    expect(gateBViolations(crashedAfterPrinting)).toEqual(['harness exit status 1 (must be 0)']);
    expect(gateBViolations(reportFromChild(null, printed))).toEqual(['harness exit status null (must be 0)']);
  });

  it('fails when a check produced no row at all', () => {
    expect(gateBViolations({ ...base, findings: [] })).toEqual([
      'no row at all for Naming check',
      'no row at all for Structure check',
      'no row at all for Certificate check',
      'no row at all for Signature check',
      'no row at all for Value check',
    ]);
  });
});

// ── The dev certificate (D-202) ─────────────────────────────────────────────────────────────────

describe('dev certificate used by the export tests', () => {
  it('(7) carries no AIA extension, so v1.0.9 has no OCSP or CA-issuer address to call', () => {
    const AIA_OID_DER = Buffer.from('06082b06010505070101', 'hex'); // 1.3.6.1.5.5.7.1.1
    for (const [name, pair] of Object.entries(sharedDevKeys())) {
      const cert = new X509Certificate(pair.certificatePem);
      expect(cert.infoAccess, name).toBeUndefined();
      expect(cert.raw.includes(AIA_OID_DER), name).toBe(false);
    }
  });
});

// ── Gate B (Python) ─────────────────────────────────────────────────────────────────────────────

const mode = gateBMode();
if (mode.kind === 'skip') {
  // LOUD on purpose, and through two channels: a raw stderr write at module load (not captured by
  // the default reporter the way console output inside a test is), and the skipped test's own NAME,
  // which every reporter that lists skips will show.
  const banner = `*** GATE B (v1.0.9 pipeline) SKIPPED: ${mode.reason}. This leg is UNPROVEN here — it runs on CI. ***`;
  process.stderr.write(`
[GATE B ${LEG}] ${banner}

`);
}

describe('gate B — availability', () => {
  it('runs on CI (an unset PYTHON_V109 on CI fails, never skips)', () => {
    if (IN_CI) expect(mode).toMatchObject({ kind: 'run' });
    else expect(['run', 'skip']).toContain(mode.kind);
  });
});

if (mode.kind === 'skip') {
  it.skip(`gate B SKIPPED — ${mode.reason} (UNPROVEN locally; runs on CI)`, () => undefined);
}

describe.runIf(mode.kind === 'run')('gate B — Skattestyrelsen v1.0.9 whole pipeline, offline', () => {
  const work = mkdtempSync(join(tmpdir(), 'saft-u1-gate-b-'));
  afterAll(() => {
    rmSync(work, { recursive: true, force: true });
  });

  /**
   * The authority sample, renamed to the naming pattern, with every `certificateData` replaced by
   * the in-memory dev certificate (S-2). The sample's own certificate is a real OCES test-CA
   * certificate WITH an AIA extension (OCSP + CA issuers at ca1.cti-gov.dk), so running v1.0.9 over
   * it unmodified would make the authority code try two network calls — exactly what D-202 forbids.
   */
  function sampleWithDevCertificate(): string {
    const pem = sharedDevKeys().tenantA.certificatePem.trim();
    const xml = SAMPLE.replace(/<certificateData>[\s\S]*?<\/certificateData>/g, `<certificateData>${pem}</certificateData>`);
    expect(xml).not.toBe(SAMPLE);
    const path = join(work, SAMPLE_FILE_NAME);
    writeFileSync(path, xml, 'utf8');
    return path;
  }

  function log(label: string, report: V109Report): void {
    sayB(`${label}: lxml=${String(report.lxml)} findings=${String(report.findings.length)} networkAttempts=${JSON.stringify(report.networkAttempts)} unexpectedErrors=${JSON.stringify(report.unexpectedErrors)} harnessError=${String(report.harnessError)}`);
    for (const f of report.findings) sayB(`   v1.0.9 [${f.check}] status=${f.status} type=${f.type} element=${f.element} row=${f.row}`);
  }

  it('(4) runs over the sample renamed to the naming pattern and returns a parsed report (findings logged, not asserted)', async () => {
    const report = await runV109(sampleWithDevCertificate());
    log('(4) authority sample (dev certificate)', report);
    expect(report.harnessError).toBeUndefined();
    expect(report.exitStatus).toBe(0);
    const checks = new Set(report.findings.map((f) => f.check));
    for (const check of ['Naming check', 'Structure check', 'Certificate check', 'Signature check', 'Value check']) {
      expect(checks.has(check), check).toBe(true);
    }
    // D-202: offline by check. This is the line the CI log must show empty, on both legs.
    sayB(`(4) EXECUTED. networkAttempts=${JSON.stringify(report.networkAttempts)} (must be [])`);
    expect(report.networkAttempts).toEqual([]);
    sayB(`(4) verdict over the sample (informational — the sample is not ours): ${String(gateBViolations(report).length)} violation(s)`);
  }, 300_000);

  it('(6) the network tripwire works: a patched urlopen call makes gate B report a failure', async () => {
    const report = await runV109Job({ xmlPath: sampleWithDevCertificate(), selfTest: 'tripwire' });
    log('(6) tripwire self-test', report);
    expect(report.harnessError).toBeUndefined();
    expect(report.exitStatus).toBe(0);
    // One recorded, refused attempt per probe — each through the path v1.0.9 would use.
    expect(report.networkAttempts).toEqual([
      'urlopen http://tripwire.invalid/ocsp', // validate_certificate.py:62
      "socket.getaddrinfo 'tripwire-requests.invalid':80", // requests session .get, validate_certificate.py:120
      "socket.connect ('192.0.2.1', 80)",
      "socket.create_connection ('tripwire.invalid', 80)",
      "socket.getaddrinfo 'tripwire.invalid':80",
    ]);
    const violations = gateBViolations(report);
    expect(violations.some((v) => v.startsWith('network attempt'))).toBe(true);
    sayB(`(6) tripwire fired: ${String(report.networkAttempts.length)} attempt(s) recorded and refused; gate B verdict = FAIL, as required`);
  }, 300_000);
});
