/**
 * `npm run admin` — item 3, build unit U-C5.
 *
 * Boots the catalogue admin on http://127.0.0.1:4317/ (or `ADMIN_PORT`). Local only: never deploy
 * it and never tunnel it (D-168). The port is the only setting; the host is fixed in `server.ts`.
 */
import { bootAdmin, parseAdminPort } from './boot';
import { LISTEN_HOST } from './server';

const admin = await bootAdmin(parseAdminPort(process.env['ADMIN_PORT']));
console.log(`Katalog-admin: http://${LISTEN_HOST}:${admin.port}/ (kun denne maskine; data nulstilles ved genstart)`);

const stop = (): void => {
  admin.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
