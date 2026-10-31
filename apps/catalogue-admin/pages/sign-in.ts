/**
 * The sign-in page — item 5, build unit U-A6 (PLAN-AUTH-UNITS §3.2, §8 SA-3.6).
 *
 * One radio tile per ACTIVE MANAGER (display name only: role is not secret here, the list already names
 * them), a PIN field, a POST form. The PIN field is `type="text"` with a CSS mask, NOT `type="password"`:
 * Chrome ignores `autocomplete="off"` on a password field and offers to save it, and a saved manager PIN
 * on a shared back-office browser is a manager sign-in for anyone at that browser. The page never echoes
 * the employee or the PIN that was posted, and every refusal reuses the same markup, so the 401 body is
 * identical whatever the cause.
 */
import { listEmployees, type Employee } from '../../../src/staff/index';
import { html, layout, type SafeHtml } from '../html';
import type { AdminDeps } from '../routes';
import { T } from '../text-da';

export const displayName = (e: Pick<Employee, 'firstName' | 'surName'>): string => `${e.firstName} ${e.surName}`.trim();

/** The company's active managers. Sign-in considers nobody else. */
export async function activeManagers(deps: Pick<AdminDeps, 'db' | 'companyId'>): Promise<readonly Employee[]> {
  return (await listEmployees(deps.db, deps.companyId)).filter((e) => e.role === 'manager' && e.deactivatedAt === null);
}

const TIME = new Intl.DateTimeFormat('da-DK', { timeZone: 'Europe/Copenhagen', hour: '2-digit', minute: '2-digit' });
export const lockEndText = (until: Date): string => TIME.format(until);

export async function signInPage(deps: Pick<AdminDeps, 'db' | 'companyId'>, notice?: string): Promise<SafeHtml> {
  const managers = await activeManagers(deps);
  const tiles = managers.map(
    (m, i) => html`<li><label class="tile"><input type="radio" name="employeeId" value="${m.id}" required${i === 0 ? ' checked' : ''}> ${displayName(m)}</label></li>`,
  );
  const body =
    managers.length === 0
      ? html`<h1>${T.signInTitle}</h1>
<p class="error" role="alert">${T.signInNoManager}</p>`
      : html`<h1>${T.signInTitle}</h1>
<p>${T.signInIntro}</p>
${notice === undefined ? '' : html`<p class="error" role="alert">${notice}</p>`}
<form method="post" action="/log-ind" class="sign-in">
<fieldset>
<legend>${T.signInWho}</legend>
<ul class="tiles">${tiles}</ul>
</fieldset>
<p><label for="pin">${T.signInPin}</label>
<input id="pin" type="text" name="pin" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off" autocapitalize="off" spellcheck="false" class="pin" required></p>
<p><button type="submit">${T.signInSubmit}</button></p>
</form>`;
  return layout(T.signInTitle, body);
}
