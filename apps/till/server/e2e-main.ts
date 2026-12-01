/**
 * TEST-ONLY entry for the verifier's real-browser smoke and the Playwright e2e (PLAN-AUTH-UNITS §4.2; U-A7b, D-867).
 *
 * `NODE_ENV=test npx tsx apps/till/server/e2e-main.ts` boots the till on 127.0.0.1 with FIXED synthetic PINs for its three
 * dev people (the same standing as the dev pepper key: code-labelled test fixtures protecting nothing real) and the idle rule
 * lowered to 15 s (the lowest the registry allows; U-A7c AC 3). It refuses unless `NODE_ENV` is exactly `test`, and no
 * production entry imports it. Same loopback bind, guard, headers and in-memory data as `main.ts`; nothing else differs.
 */
// Import order matters (tsx quirk, hit 2026-12-01 on the U-D11 head): `routes/day-end.ts` must be
// transformed via `routes.ts`'s import chain. Loaded directly through `server.ts` first, tsx's
// keepNames transform emits `__name(...)` calls without the helper and the boot dies with
// "__name is not a function". Loading `./routes` first puts a good transform in tsx's cache.
import './routes';
import { startTill, LISTEN_HOST } from './server';
import type { DevStaffKey } from './dev-staff';

if (process.env['NODE_ENV'] !== 'test') {
  console.error('e2e-main: refuses to run unless NODE_ENV=test');
  process.exit(1);
}

/** Synthetic. Manager: six digits; staff: four to six. No run, no repeat, not blocklisted (the PIN policy accepts them). */
export const E2E_PINS: Readonly<Record<DevStaffKey, string>> = Object.freeze({ manager: '830516', 'staff-1': '4827', 'staff-2': '7391' });
export const E2E_IDLE_SECONDS = 15;

const DEFAULT_E2E_PORT = 4318;
const raw = process.env['TILL_PORT'];
const port = raw === undefined || raw === '' ? DEFAULT_E2E_PORT : Number(raw);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('e2e-main: TILL_PORT must be 1-65535');
  process.exit(1);
}

const running = await startTill(port, {
  obtainPin: async (who) => ({ pin: E2E_PINS[who], confirmation: E2E_PINS[who] }),
  idleSeconds: E2E_IDLE_SECONDS,
});
console.log(`e2e till: http://${LISTEN_HOST}:${running.port}/ (manager "Leder D." PIN ${E2E_PINS.manager}; staff "Anna D." ${E2E_PINS['staff-1']}, "Bo D." ${E2E_PINS['staff-2']}; idle ${E2E_IDLE_SECONDS} s)`);

const stop = (): void => {
  running.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
