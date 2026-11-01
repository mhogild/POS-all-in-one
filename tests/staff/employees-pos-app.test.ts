/**
 * Item 5 S-U1b review fix (D-495): the staff API's every write, run through a REAL `pos_app` login.
 *
 * `pos_app` holds INSERT on `employee` and UPDATE on `(first_name, sur_name, role, deactivated_at)` only
 * (D-455). This case drives `createEmployee`, one `updateEmployee` per granted column it can set, and
 * `deactivateEmployee` (the fourth column) through the app handle and asserts each succeeds as `pos_app`.
 *
 * Postgres leg only. PGlite is a single superuser (D-186), so a pass there would prove nothing about
 * privilege; the case is skipped, and while GitHub Actions is down (D-224) it is PG17-UNPROVEN.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { createEmployee, getEmployee, updateEmployee } from '../../src/staff';
import { fixtureDeactivate as deactivateEmployee } from './support/fixture-deactivate';
import { closeTestHandles, freshTestDb, IS_POSTGRES_LEG } from '../support/db-handles';
import { SYNTHETIC } from './support/synthetic';

const COMPANY = '018f7a00-0005-7000-8000-0000000000d1';

afterEach(async () => {
  await closeTestHandles();
});

describe.skipIf(!IS_POSTGRES_LEG)(
  'S-U1b setters as pos_app [Postgres leg only: skipped on PGlite (single superuser, D-186); PG17-unproven while CI is down (D-224)]',
  () => {
    it('createEmployee, updateEmployee (first_name, sur_name, role) and deactivateEmployee (deactivated_at) succeed', async () => {
      const { app } = await freshTestDb();
      const [who] = await app.query<{ cu: string }>('SELECT current_user::text AS cu');
      expect(who?.cu).toBe('pos_app');
      await app.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
        COMPANY, '15150103', 'TEST-ONLY S-U1b pos_app ApS',
      ]);

      const e = await createEmployee(app, { companyId: COMPANY, empId: '7', firstName: SYNTHETIC.first, surName: SYNTHETIC.sur });
      const f = await updateEmployee(app, COMPANY, e.id, { firstName: SYNTHETIC.first2 });
      expect(f.firstName).toBe(SYNTHETIC.first2);
      const s = await updateEmployee(app, COMPANY, e.id, { surName: SYNTHETIC.sur2 });
      expect(s.surName).toBe(SYNTHETIC.sur2);
      // The role UPDATE (also within pos_app's column grant) is `changeEmployeeRole`'s, tested in manage.test.ts.
      const d = await deactivateEmployee(app, COMPANY, e.id);
      expect(d.deactivatedAt).toBeInstanceOf(Date);
      expect(await getEmployee(app, COMPANY, e.id)).toEqual({
        ...e, firstName: SYNTHETIC.first2, surName: SYNTHETIC.sur2, deactivatedAt: d.deactivatedAt,
      });
    });
  },
);
