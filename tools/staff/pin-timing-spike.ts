/**
 * U-A1 spike (AUTH-DESIGN §8): how long one PIN verification takes on THIS machine at the current
 * parameters (scrypt N=2^15, r=8, p=1, maxmem 64 MiB, after HKDF + HMAC). Not run in CI.
 *
 *   npx tsx tools/staff/pin-timing-spike.ts [runs=20]
 *
 * Prints the median, min and max of `runs` sequential verifications (after 2 warm-ups), plus the
 * median of the no-credential (dummy) path, which must cost the same. Uses the dev/test pepper
 * with a random key; nothing is persisted.
 */
import { cpus, totalmem } from 'node:os';

import { createDevTestPepperPort, generateDevTestPepperKey } from '../../src/staff/pepper';
import { hashNewPin, verifyPin, type PinCredential } from '../../src/staff/pin';

const runs = Number(process.argv[2] ?? 20);
const pepper = createDevTestPepperPort({ keys: new Map([[1, generateDevTestPepperKey()]]), currentVersion: 1 });
const companyId = 'spike-company';
const employeeId = 'spike-employee';

async function timeOne(credential: PinCredential | undefined): Promise<number> {
  const t0 = performance.now();
  await verifyPin({ pin: '371958', companyId, employeeId, credential }, pepper);
  return performance.now() - t0;
}

async function series(credential: PinCredential | undefined): Promise<number[]> {
  await timeOne(credential);
  await timeOne(credential);
  const out: number[] = [];
  for (let i = 0; i < runs; i += 1) out.push(await timeOne(credential));
  return out.sort((a, b) => a - b);
}

const median = (xs: number[]): number => xs[Math.floor(xs.length / 2)]!;
const fmt = (n: number): string => `${n.toFixed(1)} ms`;

const set = await hashNewPin({ pin: '371958', confirmation: '371958', role: 'manager', companyId, employeeId }, pepper);
if (!set.ok) throw new Error(`spike enrolment refused: ${set.refusal}`);
const real = await series(set.credential);
const dummy = await series(undefined);

console.log(`node ${process.version}; ${cpus()[0]?.model ?? 'unknown CPU'} x${cpus().length}; ${(totalmem() / 2 ** 30).toFixed(1)} GiB`);
console.log(`verify (credential): median ${fmt(median(real))}, min ${fmt(real[0]!)}, max ${fmt(real[real.length - 1]!)} over ${runs}`);
console.log(`verify (dummy):      median ${fmt(median(dummy))}, min ${fmt(dummy[0]!)}, max ${fmt(dummy[dummy.length - 1]!)} over ${runs}`);
