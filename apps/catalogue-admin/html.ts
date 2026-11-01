/**
 * HTML output — item 3, build unit U-C5 (AC-20).
 *
 * ONE escaper, `escapeHtml`, for every owner-supplied string, in element AND attribute context: it
 * escapes all five of `& < > " '`, `&` first so nothing is double-decoded. Attribute values are always
 * written double-quoted by the pages, and `'` is escaped too so a single-quoted attribute would also
 * hold.
 *
 * The `html` tagged template is how pages are written: EVERY `${…}` is escaped unless it is already a
 * `SafeHtml` (the output of another `html` template, or of `layout`). A page therefore cannot forget to
 * escape: `SafeHtml` can only be built inside this module.
 * Values that are not text (objects, functions, symbols) throw instead of printing `[object Object]`.
 */
import { T } from './text-da';

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

/**
 * Markup that has already been escaped. The class is MODULE-PRIVATE: only `html` and `layout` below
 * construct one, so no other file can wrap unescaped text as "safe". Other files get the type and the
 * `isSafeHtml` guard; `tests/catalogue/admin/escape.test.ts` also scans that `new SafeHtml(` appears
 * nowhere else.
 */
class SafeHtml {
  readonly #value: string;
  constructor(value: string) {
    this.#value = value;
  }
  toString(): string {
    return this.#value;
  }
}

export type { SafeHtml };

export function isSafeHtml(value: unknown): value is SafeHtml {
  return value instanceof SafeHtml;
}

type HtmlValue = SafeHtml | string | number | bigint | null | undefined | false | readonly HtmlValue[];

function render(value: HtmlValue): string {
  if (value instanceof SafeHtml) return value.toString();
  if (value === null || value === undefined || value === false) return '';
  if (Array.isArray(value)) return value.map((v: HtmlValue) => render(v)).join('');
  if (typeof value === 'string') return escapeHtml(value);
  if (typeof value === 'number' || typeof value === 'bigint') return escapeHtml(String(value));
  throw new TypeError(`html: cannot interpolate a ${typeof value}`);
}

export function html(strings: TemplateStringsArray, ...values: readonly HtmlValue[]): SafeHtml {
  let out = strings[0] ?? '';
  values.forEach((value, i) => {
    out += render(value) + (strings[i + 1] ?? '');
  });
  return new SafeHtml(out);
}

/** The Danish banner (RESEARCH §6.7): the admin's data is in memory and resets on restart. */
export const RESET_BANNER = T.resetBanner;

/**
 * A whole page. No inline script or style anywhere (CSP `default-src 'self'`, `script-src 'none'`):
 * the admin is plain HTML forms and one same-origin stylesheet. `nav` is the page header's menu
 * (U-C6); error pages pass none. The reset banner is always first.
 */
export function layout(title: string, body: SafeHtml, nav?: SafeHtml): SafeHtml {
  return html`<!doctype html>
<html lang="da">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${T.siteName}</title>
<link rel="stylesheet" href="/static/admin.css">
</head>
<body>
<p class="banner" role="status">${RESET_BANNER}</p>
${nav === undefined ? '' : nav}
<main>
${body}
</main>
</body>
</html>
`;
}

/**
 * The signed-in operator's bar (U-A6): their name and a "Log ud" form, inserted straight after the reset
 * banner (the first `</p>` `layout` writes). Applied by `server.ts` to every authenticated page, so no page
 * has to thread the operator through. The name is escaped like any interpolation.
 */
export function withOperatorBar(page: SafeHtml, operatorName: string): SafeHtml {
  const text = page.toString();
  const marker = '</p>\n';
  const at = text.indexOf(marker);
  // Fail loudly: a silent return would ship an authenticated page with no operator name and no "Log ud".
  if (at === -1) throw new Error('withOperatorBar: the page has no banner to attach the operator bar to');
  const bar = html`<form method="post" action="/log-ud" class="operator"><span>${T.signedInAs(operatorName)}</span> <button type="submit">${T.signOut}</button></form>
`;
  return new SafeHtml(text.slice(0, at + marker.length) + bar.toString() + text.slice(at + marker.length));
}
