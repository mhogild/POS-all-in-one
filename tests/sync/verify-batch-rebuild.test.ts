/**
 * U-O1a AC-O1a.9 (`.planning/offline-numbering/PLAN.md` § "U-O1a acceptance criteria (D-330)"; J-68,
 * D-323): ingest and rebuild agree. Split from `verify-batch.test.ts` so that each file runs well under the
 * 300 s cap; the fixtures are shared through `verify-batch-fixtures.ts`, built here WITHOUT the verify-only
 * ones (forged links and altered master data cannot be rebuilt).
 *
 * For every rebuildable fixture: the verdict is computed here, an accepted batch is applied to a copy of the
 * server and that copy is rebuilt from its own journal (`replayCompany`) with identical projections, counts
 * and counter, and a refused batch is replayed with the server's stream into an empty store to see whether
 * the rebuild refuses it too.
 *
 * Postgres leg: skips LOUDLY (several coexisting stores; `freshTestDb` resets one shared DB); PG17-unproven.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SyncBatchRefusedError, verifySyncBatch } from '../../src/sync/verify-batch';
import { closeAll, LEG } from '../core/finalise-fixture';
import { acceptApplyRebuild, batchOf, buildFixtures, ON_PG, say, type Fixture } from './verify-batch-fixtures';

let F: Record<string, Fixture> = {};

beforeAll(async () => {
  if (ON_PG) return;
  ({ F } = await buildFixtures({ withVerifyOnly: false }));
}, 300_000);

afterAll(async () => {
  await closeAll();
});

if (ON_PG) process.stderr.write(`
[U-O1a rebuild ${LEG}] *** SKIPPED on the Postgres leg: needs several coexisting stores; freshTestDb resets one shared DB. PG17-UNPROVEN. ***

`);

describe.skipIf(ON_PG)(`U-O1a — verifySyncBatch agrees with rebuild [${LEG}]`, () => {
  it('AC-O1a.9: every rebuildable fixture — refused where the rebuild refuses, and every accepted one rebuilds identically', async () => {
    // Self-contained (F-4): both verdicts are computed here, whatever ran before.
    const rows: string[] = [];
    let stricter = 0;
    for (const [name, f] of Object.entries(F)) {
      if (f.probe === undefined) continue;
      const verify = await verifySyncBatch(f.server, batchOf(f.events)).then(
        () => 'ok',
        (e: unknown) => (e instanceof SyncBatchRefusedError ? e.code : `threw: ${String(e)}`),
      );
      expect(verify, name).toBe(f.expected);
      if (verify === 'ok') {
        await acceptApplyRebuild(f.server, f.events);
        rows.push(`${name}: verify=ok | applied, rebuilt, identical`);
        continue;
      }
      const rebuild = await f.probe.rebuild(f.server, f.events);
      if (rebuild === 'ok') stricter += 1;
      rows.push(`${name}: verify=${verify} | rebuild=${rebuild}`);
    }
    say(`AC-O1a.9 agreement (${String(rows.length)} fixtures; ${String(stricter)} refused only by the verifier — stricter on chain shape and nr order, by design):\n  ${rows.map((r) => r.slice(0, 160)).join('\n  ')}`);
    expect(rows.length).toBe(18);
    // The rebuild-refused fixtures are pinned by their own reasons, so a change on either side shows here.
    for (const [name, pattern] of [
      ['rewind', /previous_signature_key/], ['forkInBatch', /previous_signature_key/], ['duplicateEvent', /duplicate-event-in-stream/],
      ['twoWriter', /duplicate-nr-in-stream/], ['takenOnB', /duplicate-nr-in-stream/], ['alreadyApplied', /duplicate-event-in-stream/],
      ['appliedPlusNewTail', /duplicate-event-in-stream/],
      ['belowServerOriginal', /correction-precedes-its-original/], ['belowBatchOriginal', /correction-precedes-its-original/],
    ] as const) {
      expect(rows.find((r) => r.startsWith(`${name}:`)), name).toMatch(pattern);
    }
  }, 300_000);
});
