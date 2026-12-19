/**
 * The admin's stylesheet, as a TS module — item 3, build units U-C5 (shell) and U-C6 (owner UI).
 *
 * Inlined here rather than read from a `.css` file so that `static.ts` serves it from memory without
 * any filesystem access, and so the AC-17 boundary test needs no `ADMIN_ALLOWED_ASSETS` entry (DC-20,
 * D-370). Served same-origin at `/static/admin.css`; CSP `default-src 'self'` allows exactly that, and
 * forbids inline `style` attributes, so every page styles itself through classes only.
 *
 * Design: a calm, high-contrast form tool for café owners at a laptop (also usable on a tablet).
 * Tap targets are at least 44 px; focus is always visible; light and dark follow the system.
 * No JavaScript exists, so two pieces of behaviour are CSS:
 *   * the group form shows "N" only for "Vælg op til N", and hides prices for "Fravalg" (`:has()`;
 *     without `:has()` support everything simply stays visible and the server ignores what does not
 *     apply);
 *   * the till preview opens a product's panel with `:target` when its tile is tapped;
 *   * a table wider than its card (390 px phones) shows a shadow at the edge that has more to scroll
 *     to (U-C8, D-389 #5): "scroll shadows" from `background-attachment: local` covers over `scroll`
 *     shades, so the cue appears only while there IS more, and needs no script and no inline style.
 */
export const ADMIN_CSS = `:root {
  color-scheme: light dark;
  --bg: #f6f4ef;
  --surface: #ffffff;
  --surface-2: #f0ede6;
  --ink: #1d1b17;
  --muted: #5d584e;
  --line: #d9d4c8;
  --accent: #1f5f4a;
  --accent-ink: #ffffff;
  --accent-soft: #e3efe9;
  --groups: #f3effa;
  --groups-line: #b8a6dd;
  --warn-bg: #fff3c4;
  --warn-ink: #3d3200;
  --error: #b00020;
  --error-bg: #fdecee;
  --danger: #9b1c1c;
  --focus: #1a56db;
  --till-bg: #22201c;
  --till-tile: #34312b;
  --till-ink: #f6f4ef;
  --radius: 10px;
  --scroll-shade: rgba(29, 27, 23, 0.38);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  font-size: 17px;
  line-height: 1.45;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #171614;
    --surface: #211f1c;
    --surface-2: #2a2824;
    --ink: #f1eee8;
    --muted: #b3ada1;
    --line: #3e3a33;
    --accent: #5fb796;
    --accent-ink: #0d1f18;
    --accent-soft: #1f3a30;
    --groups: #29243a;
    --groups-line: #6f5fa0;
    --warn-bg: #4a3d0a;
    --warn-ink: #fff3c4;
    --error: #ff8a95;
    --error-bg: #3d1a1e;
    --danger: #ff8a8a;
    --focus: #8ab4ff;
    --scroll-shade: rgba(241, 238, 232, 0.32);
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); }
main { max-width: 64rem; margin: 0 auto; padding: 0 1rem 4rem; }
a { color: var(--accent); text-underline-offset: 0.15em; }
h1 { font-size: 1.9rem; margin: 0.5rem 0; line-height: 1.2; }
h2 { font-size: 1.3rem; margin: 0 0 0.75rem; }
h3 { font-size: 1.1rem; margin: 0 0 0.5rem; }
h4 { font-size: 1rem; margin: 0.75rem 0 0.4rem; }
p { margin: 0.4rem 0; }
:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }

.banner { margin: 0; padding: 0.5rem 1rem; background: var(--warn-bg); color: var(--warn-ink); text-align: center; font-size: 0.95rem; }
.site-header { background: var(--surface); border-bottom: 1px solid var(--line); }
.site-header ul { list-style: none; margin: 0 auto; padding: 0 1rem; max-width: 64rem; display: flex; flex-wrap: wrap; gap: 0.25rem; }
.site-header a { display: inline-flex; align-items: center; min-height: 48px; padding: 0 1rem; text-decoration: none; color: var(--ink); font-weight: 600; border-bottom: 3px solid transparent; }
.site-header a:hover { background: var(--surface-2); }
.site-header a[aria-current="page"] { border-bottom-color: var(--accent); color: var(--accent); }

.page-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; margin: 1.25rem 0 0.5rem; }
.breadcrumb { margin: 1rem 0 0; }
.lead { color: var(--muted); max-width: 46rem; }
.meta { color: var(--muted); margin: 0; }
.muted { color: var(--muted); }
.mono { font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 0.8rem; word-break: break-all; }
.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

.card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 1.25rem; margin: 1rem 0; }
.card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.5rem; }
.card-head h2 { margin: 0; }
.card-groups { background: var(--groups); border-color: var(--groups-line); border-left: 6px solid var(--groups-line); }
.subcard { background: var(--surface); border: 1px dashed var(--line); border-radius: var(--radius); padding: 1rem; margin-top: 1rem; }
.danger-zone { border-color: var(--danger); }
.actions { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }

.flash { background: var(--accent-soft); border-left: 5px solid var(--accent); padding: 0.75rem 1rem; border-radius: var(--radius); margin: 1rem 0; }
.notice { background: var(--surface-2); border-left: 5px solid var(--muted); padding: 0.75rem 1rem; border-radius: var(--radius); margin: 1rem 0; }
.warning { background: var(--warn-bg); color: var(--warn-ink); border-left: 5px solid #c9a400; padding: 0.6rem 0.9rem; border-radius: 6px; }
.error, .form-error { color: var(--error); background: var(--error-bg); border-left: 5px solid var(--error); padding: 0.6rem 0.9rem; border-radius: 6px; font-weight: 600; }
.field-error { color: var(--error); font-weight: 600; margin: 0.2rem 0; }
.hint { color: var(--muted); font-size: 0.92rem; margin: 0.15rem 0 0.35rem; }

form.stack { display: flex; flex-direction: column; gap: 0.9rem; }
.field label, legend { display: block; font-weight: 600; margin-bottom: 0.15rem; }
input[type="text"], input[type="number"], select {
  font: inherit; color: var(--ink); background: var(--surface); width: 100%; max-width: 32rem;
  min-height: 48px; padding: 0.5rem 0.75rem; border: 2px solid var(--line); border-radius: 8px;
}
.field.short input, .field.short select { max-width: 14rem; }
.field.tiny input { max-width: 7rem; }
.has-error input, .has-error select, input[aria-invalid="true"], select[aria-invalid="true"] { border-color: var(--error); }
input:disabled { opacity: 0.6; }
fieldset { border: 1px solid var(--line); border-radius: var(--radius); padding: 0.75rem 1rem 1rem; margin: 0; }
legend { padding: 0 0.35rem; }
.choice { display: grid; grid-template-columns: auto 1fr; column-gap: 0.6rem; align-items: center; margin: 0.35rem 0; }
.choice .hint { grid-column: 2; margin: 0; }
.choice-inline { display: inline-grid; margin-right: 1.5rem; }
input[type="radio"], input[type="checkbox"] { width: 26px; height: 26px; margin: 0; accent-color: var(--accent); }
.choice label { font-weight: 600; min-height: 44px; display: flex; align-items: center; cursor: pointer; }
.inline-fields { display: flex; flex-wrap: wrap; gap: 1rem; }
details > summary { cursor: pointer; font-weight: 600; min-height: 44px; display: flex; align-items: center; color: var(--accent); }
details.advanced { margin-top: 0.5rem; }

button, .button, .button-secondary, .button-danger, .button-small {
  font: inherit; font-weight: 600; display: inline-flex; align-items: center; justify-content: center;
  min-height: 48px; padding: 0.4rem 1.2rem; border-radius: 8px; border: 2px solid var(--accent);
  background: var(--accent); color: var(--accent-ink); text-decoration: none; cursor: pointer;
}
.button-secondary, button.button-secondary { background: var(--surface); color: var(--accent); }
.button-small, button.button-small { min-height: 44px; padding: 0.25rem 0.8rem; font-size: 0.92rem; background: var(--surface); color: var(--accent); }
.button-danger, button.button-danger { background: var(--surface); color: var(--danger); border-color: var(--danger); }
button:hover, .button:hover { filter: brightness(1.08); }
.inline-form { display: inline; margin: 0; }

.table-scroll {
  max-width: 100%; overflow-x: auto;
  background:
    linear-gradient(to right, var(--surface) 40%, transparent) left center / 2.5rem 100% no-repeat local,
    linear-gradient(to left, var(--surface) 40%, transparent) right center / 2.5rem 100% no-repeat local,
    radial-gradient(farthest-side at 0 50%, var(--scroll-shade), transparent) left center / 1.25rem 100% no-repeat scroll,
    radial-gradient(farthest-side at 100% 50%, var(--scroll-shade), transparent) right center / 1.25rem 100% no-repeat scroll;
}
table.list { width: 100%; border-collapse: collapse; }
table.list td.wrap { overflow-wrap: anywhere; min-width: 6rem; }
table.list th, table.list td { text-align: left; padding: 0.55rem 0.5rem; border-bottom: 1px solid var(--line); vertical-align: middle; }
table.list thead th { font-size: 0.85rem; color: var(--muted); font-weight: 600; }
table.list td.num, table.list th.num { text-align: right; }
table.prices .price-input { min-width: 6.5rem; max-width: 9rem; text-align: right; }
table.prices .sku-input { min-width: 9rem; max-width: 14rem; text-transform: uppercase; }
table.prices td label { margin-right: 0.5rem; }
tr.is-unavailable th, tr.is-unavailable td { color: var(--muted); }
.badge { display: inline-block; font-size: 0.8rem; font-weight: 700; padding: 0.1rem 0.5rem; border-radius: 999px; background: var(--surface-2); color: var(--muted); border: 1px solid var(--line); }
.badge-default { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
.rule { font-size: 0.85rem; font-weight: 600; color: var(--muted); margin-left: 0.4rem; }

ul.plain { list-style: none; padding: 0; margin: 0.5rem 0; }
.row-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; padding: 0.35rem 0; }
.order-list { padding-left: 1.5rem; }
.order-list .row-actions > a { min-width: 12rem; }
.move { display: inline-flex; gap: 0.35rem; }
.group-item { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.75rem; padding: 0.75rem 0; border-bottom: 1px solid var(--groups-line); }
.group-item:last-child { border-bottom: 0; }
ul.groups.card { padding: 0.5rem 1.25rem; }
.group-item h2, .group-item h3 { margin: 0; }
.attach-form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.75rem; }
.attach-form .field { flex: 1 1 22rem; }
.option-row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 0.75rem; margin: 0.5rem 0; }
.option-row .field label { font-weight: 500; font-size: 0.9rem; }
.value-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr)); gap: 0.6rem; }
.axis { border-top: 1px solid var(--line); padding-top: 0.75rem; margin-top: 0.75rem; }
.axis-name-form, .value-form, .option-form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.75rem; }
.value-form .field, .option-form .field { flex: 1 1 12rem; }
.value-form .form-error, .axis-name-form .form-error, .option-form .form-error { flex-basis: 100%; }
.value-row, .option-card { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.75rem; padding: 0.75rem 0; border-bottom: 1px solid var(--line); }
.value-row .value-form, .option-card .option-form { flex: 1 1 30rem; }
.value-actions { display: flex; gap: 0.5rem; align-items: center; min-height: 48px; }
.option-card.is-unavailable { opacity: 0.75; }

/* Group form: "N" only for "Vælg op til N"; no prices for "Fravalg" (CSS only, no JavaScript). */
.presets .upto-n { margin-left: 2.2rem; }
.presets:has(input[value="upto"]) .upto-n { display: none; }
.presets:has(input[value="upto"]:checked) .upto-n, .presets .upto-n:has(.has-error) { display: block; }
.group-form:has(input[value="removal"]:checked) .option-price,
.group-form:has(input[value="removal"]:checked) .option-price-hint { display: none; }
.group-form:has(input[value="removal"]:checked) .option-row { grid-template-columns: minmax(0, 1fr); }

/* Till preview */
.till { background: var(--till-bg); color: var(--till-ink); border-radius: var(--radius); padding: 1rem 1.25rem 1.5rem; margin: 1rem 0; }
.till a { color: var(--till-ink); }
.till .lead, .till .muted { color: #cfc9bd; }
.till .warning { color: var(--warn-ink); }
.till-tabs { list-style: none; padding: 0; margin: 0.75rem 0; display: flex; flex-wrap: wrap; gap: 0.5rem; }
.till-tabs a { display: inline-flex; align-items: center; min-height: 48px; padding: 0 1rem; border-radius: 999px; background: var(--till-tile); text-decoration: none; font-weight: 600; }
.till-category { padding-top: 0.75rem; scroll-margin-top: 1rem; }
.till-category h2 { color: var(--till-ink); }
.tiles { list-style: none; padding: 0; margin: 0.5rem 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr)); gap: 0.6rem; }
.tile { display: flex; flex-direction: column; justify-content: space-between; min-height: 6rem; padding: 0.75rem; border-radius: 10px; background: var(--till-tile); text-decoration: none; border: 2px solid transparent; }
.tile:hover { border-color: #8fd3b6; }
.tile-label { font-weight: 700; font-size: 1.05rem; overflow-wrap: anywhere; }
.tile-price { font-variant-numeric: tabular-nums; color: #cfc9bd; }
.tile-included { display: block; font-size: 0.85rem; color: #e8e2d4; }
.till-included { font-weight: 600; color: #1f5f4a; }
.tile-status, .till .chip-flag { font-size: 0.78rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; }
.tile.is-unavailable { opacity: 0.45; filter: grayscale(1); }
.till-panel { display: none; background: #fbf9f4; color: #1d1b17; border-radius: 12px; padding: 1rem 1.25rem; margin: 0.75rem 0; scroll-margin-top: 1rem; }
.till-panel:target { display: block; box-shadow: 0 0 0 4px #8fd3b6; }
.till-panel a { color: #1f5f4a; }
.till-panel .muted { color: #5d584e; }
.till-panel-head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
.till-panel-head h3 { margin: 0; font-size: 1.3rem; }
.till-close { display: inline-flex; align-items: center; min-height: 44px; padding: 0 0.9rem; border-radius: 8px; border: 2px solid #1f5f4a; text-decoration: none; font-weight: 600; }
.till-panel-meta { display: flex; flex-wrap: wrap; gap: 0.4rem 1rem; align-items: center; }
.till-price { font-size: 1.25rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.till-panel.is-unavailable .till-panel-head h3 { color: #6b665c; }
.chips { list-style: none; padding: 0; margin: 0.25rem 0 0.5rem; display: flex; flex-wrap: wrap; gap: 0.5rem; }
.chip { display: inline-flex; align-items: center; gap: 0.4rem; min-height: 44px; padding: 0.3rem 0.9rem; border-radius: 999px; border: 2px solid #b9b2a3; background: #ffffff; font-weight: 600; color: #1d1b17; }
.chip.is-default { border-color: #1f5f4a; background: #e3efe9; }
.chip.is-unavailable { opacity: 0.5; text-decoration: line-through; }
.chip-price { font-weight: 500; color: #5d584e; font-variant-numeric: tabular-nums; }
.choice-group.is-removal .chip { border-style: dashed; }
.variant-prices { max-width: 26rem; color: #1d1b17; }
.variant-prices caption { text-align: left; font-weight: 700; padding: 0.5rem 0 0.25rem; }
.variant-prices tr.is-default th { font-weight: 800; }
.till-panel-foot { margin-top: 0.75rem; }

/* U-A6: sign-in. The PIN field is type=text (a password field would be offered for saving), masked here. */
.pin { -webkit-text-security: disc; font-size: 1.5rem; letter-spacing: 0.3rem; width: 8rem; }
.tiles { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.5rem; }
.tile { display: inline-block; padding: 0.6rem 0.9rem; border: 1px solid #c9c3b6; border-radius: 0.4rem; background: #fff; }
.operator { margin: 0; padding: 0.4rem 1rem; text-align: right; font-size: 0.95rem; }

@media (max-width: 40rem) {
  main { padding: 0 0.75rem 3rem; }
  .card { padding: 1rem 0.75rem; }
  table.list th, table.list td { padding: 0.5rem 0.35rem; }
  .option-row { grid-template-columns: minmax(0, 1fr); }
  h1 { font-size: 1.6rem; }
}
`;
