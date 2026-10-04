/**
 * The admin's stylesheet, as a TS module — item 3, build unit U-C5.
 *
 * Inlined here rather than read from a `.css` file so that `static.ts` serves it from memory without
 * any filesystem access, and so the AC-17 boundary test needs no `ADMIN_ALLOWED_ASSETS` entry (DC-20).
 * Served same-origin at `/static/admin.css`; CSP `default-src 'self'` allows exactly that. U-C6 owns
 * the real styling and extends this file.
 */
export const ADMIN_CSS = `:root { color-scheme: light dark; font-family: system-ui, sans-serif; line-height: 1.4; }
body { margin: 0 auto; max-width: 60rem; padding: 0 1rem 2rem; }
.banner { margin: 0 -1rem 1rem; padding: 0.5rem 1rem; background: #fff3c4; color: #3d3200; }
.error { padding: 0.5rem 1rem; border-left: 4px solid #b00020; }
label { display: block; margin: 0.5rem 0; }
input[type="text"] { font: inherit; padding: 0.25rem 0.5rem; }
button { font: inherit; padding: 0.25rem 0.75rem; }
`;
