/**
 * TEST-ONLY entry for the verifier's real-browser smoke (PLAN-AUTH-UNITS §3.4; D-686).
 *
 * `NODE_ENV=test npx tsx apps/catalogue-admin/e2e-main.ts` boots the admin on 127.0.0.1 with a FIXED
 * synthetic manager PIN (the same standing as the dev pepper key: a code-labelled test fixture, protecting
 * nothing real). It refuses unless `NODE_ENV` is exactly `test`, and no production entry imports it.
 */
import { bootAdmin, parseAdminPort } from './boot';
import { LISTEN_HOST } from './server';

if (process.env['NODE_ENV'] !== 'test') {
  console.error('e2e-main: refuses to run unless NODE_ENV=test');
  process.exit(1);
}

/** Synthetic. Six digits, no run, no repeat, not blocklisted. */
export const E2E_MANAGER_PIN = '830516';

const admin = await bootAdmin(parseAdminPort(process.env['ADMIN_PORT']), {
  obtainPin: async () => ({ pin: E2E_MANAGER_PIN, confirmation: E2E_MANAGER_PIN }),
});
console.log(`e2e admin: http://${LISTEN_HOST}:${admin.port}/ (manager "Leder – dev", test PIN ${E2E_MANAGER_PIN})`);

const stop = (): void => {
  admin.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
