/**
 * U-1 · Gate B — Skattestyrelsen's v1.0.9 whole pipeline over one SAF-T file, offline (D-202), with
 * certificate findings tolerated only from the frozen D-199 allow-list. PLAN.md §"U-1",
 * RESEARCH.md §4 / §10.2.
 *
 * The interpreter is `PYTHON_V109` — a venv holding v1.0.9's own `requirements.txt`, created by the
 * CI step in `.github/workflows/ci.yml`. Locally it is usually unset: gate B then SKIPS, LOUDLY.
 * On CI (`CI` set) an unset `PYTHON_V109` is a failure, never a skip — the AC-7 pattern
 * (`tests/acceptance/authority-script.test.ts`): a leg that did not execute is unproven.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { REPO_ROOT } from './authority-zip';
import { V109_ALLOW_LIST } from './v109-allow-list';

const PIPELINE = fileURLToPath(new URL('./v109_pipeline.py', import.meta.url));

/** The five checks `run_analysis` always reports (each gets at least an OK row). */
export const V109_CHECKS = ['Naming check', 'Structure check', 'Certificate check', 'Signature check', 'Value check'] as const;

/** v1.0.9's `Status.ok` text with `language = en` (the harness pre-writes that config). */
export const V109_STATUS_OK = 'OK';

export interface V109Finding {
  readonly check: string;
  readonly status: string;
  readonly type: string;
  readonly element: string;
  readonly row: string;
}

export interface V109Report {
  /** Every row v1.0.9 produced, OK rows included, as `run_analysis` returned them. */
  readonly findings: readonly V109Finding[];
  /** Every network attempt the in-process tripwire recorded (and refused). Must be empty (D-202). */
  readonly networkAttempts: readonly string[];
  /** Exceptions v1.0.9 swallowed inside a check (which would otherwise read as that check OK). */
  readonly unexpectedErrors: readonly string[];
  /** v1.0.9's own "error" status text (`Status.error`), against which `findings[].status` compares. */
  readonly statusError: string;
  /** The Python child's exit status (`null` if killed by a signal). Anything but 0 fails the gate. */
  readonly exitStatus: number | null;
  readonly lxml?: string;
  /** Set when the harness itself failed; the report is then not a v1.0.9 verdict at all. */
  readonly harnessError?: string;
  readonly tb?: string;
}

export type GateBMode = { readonly kind: 'run'; readonly python: string } | { readonly kind: 'skip'; readonly reason: string };

/** Whether gate B runs here. On CI a `skip` is a failure: `harness.test.ts` asserts `run` when `CI` is set. */
export function gateBMode(env: NodeJS.ProcessEnv = process.env): GateBMode {
  const python = env['PYTHON_V109'];
  if (python !== undefined && python !== '') return { kind: 'run', python };
  return { kind: 'skip', reason: 'PYTHON_V109 is unset (no v1.0.9 venv on this machine)' };
}

export interface V109Job {
  readonly xmlPath: string;
  /** Harness self-test only: makes the network calls v1.0.9 could make, to prove the tripwire (acceptance 6). */
  readonly selfTest?: 'tripwire';
}

/** Runs the Python harness on one job. Lower-level than `runV109`; exported for the self-test. */
export async function runV109Job(job: V109Job): Promise<V109Report> {
  const mode = gateBMode();
  if (mode.kind === 'skip') throw new Error(`gate B cannot run: ${mode.reason}`);
  const result = spawnSync(mode.python, [PIPELINE], {
    input: JSON.stringify({ repoRoot: REPO_ROOT, ...job }),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  if (result.error !== undefined || result.stdout === undefined || result.stdout.length === 0) {
    throw new Error(`v1.0.9 harness produced no report (status ${String(result.status)}): ${String(result.error ?? result.stderr)}`);
  }
  return reportFromChild(result.status, result.stdout);
}

/**
 * Parses the harness's stdout into a report, carrying the child's exit status. Pure, so the
 * exit-status rule is testable without Python. A non-zero (or signal-killed, `null`) status is a
 * violation even when a JSON report was printed and `harnessError` is absent.
 */
export function reportFromChild(exitStatus: number | null, stdout: string): V109Report {
  const raw = JSON.parse(stdout) as Partial<V109Report>;
  return {
    findings: raw.findings ?? [],
    networkAttempts: raw.networkAttempts ?? [],
    unexpectedErrors: raw.unexpectedErrors ?? [],
    statusError: raw.statusError ?? '',
    exitStatus,
    ...(raw.lxml === undefined ? {} : { lxml: raw.lxml }),
    ...(raw.harnessError === undefined ? {} : { harnessError: raw.harnessError }),
    ...(raw.tb === undefined ? {} : { tb: raw.tb }),
  };
}

/** Gate B over one file. The file name must already follow v1.0.9's naming pattern. */
export function runV109(xmlPath: string): Promise<V109Report> {
  return runV109Job({ xmlPath });
}

const allowed = (f: V109Finding): boolean =>
  V109_ALLOW_LIST.some((a) => a.check === f.check && a.type === f.type && a.element === f.element);

/**
 * Gate B's verdict: every reason the report fails, as readable lines. Empty means PASS.
 * Fails on: a non-zero harness exit status; a harness error; any network attempt; any swallowed crash; a check with no row at all;
 * and any error-status finding outside the D-199 allow-list (matched on check + type + element).
 */
export function gateBViolations(report: V109Report): string[] {
  const out: string[] = [];
  if (report.exitStatus !== 0) out.push(`harness exit status ${String(report.exitStatus)} (must be 0)`);
  if (report.harnessError !== undefined) out.push(`harness error: ${report.harnessError}`);
  for (const a of report.networkAttempts) out.push(`network attempt (D-202): ${a}`);
  for (const e of report.unexpectedErrors) out.push(`v1.0.9 check crashed (swallowed): ${e}`);
  for (const check of V109_CHECKS) {
    if (!report.findings.some((f) => f.check === check)) out.push(`no row at all for ${check}`);
  }
  for (const f of report.findings) {
    // Fail closed: anything that is not exactly OK counts, whatever v1.0.9 called it.
    if (f.status !== V109_STATUS_OK && !allowed(f)) out.push(`[${f.check}] ${f.type} element=${f.element} row=${f.row}`);
  }
  return out;
}
