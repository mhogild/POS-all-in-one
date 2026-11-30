# Dev environment notes

Machine facts that cost real time when forgotten. Keep this short and true.

## Running the till's Playwright e2e (real Chromium) on this machine

**It works.** An earlier note said Chromium "cannot launch here"; that was wrong. The failure is two missing things, both fixable
without root, nothing system-wide, no binary committed:

1. **Shared libraries.** Playwright's Chromium (`~/.cache/ms-playwright/chromium_headless_shell-*`, `chromium-*`) links against
   libraries a minimal Ubuntu does not have. Symptom: `error while loading shared libraries: libatk-1.0.so.0`.
2. **Fonts.** The machine has *no* fonts (`fc-list` is empty). Without any, pages load but text layout is unreliable and, in
   our hands, a real browser session could stall on form controls. Playwright's layout assertions also need fonts.

### Recipe

```bash
tools/env/chromium-libs.sh                 # fetch + unpack the .debs into ~/.cache/pos-chromium-libs (no root)
(cd apps/till/web && npm ci)
# subshell: LD_LIBRARY_PATH/FONTCONFIG_FILE must not leak into later node/npm/vitest runs
( source ~/.cache/pos-chromium-libs/env.sh && cd apps/till/web && npx playwright test e2e/sign-in.spec.ts )   # one spec file at a time
```

`playwright` itself must have its browser: `npx playwright install chromium` (downloads to `~/.cache/ms-playwright`; revision must
match the installed `@playwright/test`, e.g. 1.63.0 -> chromium 1243). The config (`apps/till/web/playwright.config.ts`) builds the
web app and starts `apps/till/server/e2e-main.ts` itself (`NODE_ENV=test`, port 4319, override with `TILL_E2E_PORT`).

What the script does: `apt-get download` (works without root; needs network and apt lists) the packages below, `dpkg-deb -x` each
into `<PREFIX>/root`, writes `<PREFIX>/fonts.conf` (font dir + a cache dir + aliases Courier New/monospace -> Liberation Mono,
Arial/sans-serif -> Liberation Sans) and `<PREFIX>/env.sh`, then runs `ldd` on the headless shell as a self-check.

Debian/Ubuntu packages (Ubuntu 26.04, amd64): `libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libgbm1
libxcomposite1 libxdamage1 libxfixes3 libxi6 libxrandr2 libxrender1 libxres1`, fonts `fonts-dejavu-core fonts-liberation`.
The **headed/full** `chrome` binary additionally needs `libcups2 libcairo2 libpango-1.0-0` (+ their dependencies); the e2e suite
only needs the headless shell, so they are not in the script.

**Offline:** copy a previous `<PREFIX>/debs` folder over and re-run. A `.deb` there is reused only if its SHA256 equals apt's record
(which needs the apt lists); without lists the script prints `UNVERIFIED` and refuses unless `ALLOW_UNVERIFIED=1`. Only the named
packages' files are unpacked, never everything in `debs/`. `PREFIX` must match `^/[A-Za-z0-9._/-]+$`.

### Port clashes
Several sessions share this machine. If another run already holds 4319 the config's server dies with `EADDRINUSE` and your tests
silently talk to *that* server (stale sessions, locked PINs: a spec that passed alone then fails). Pick a private port:
`TILL_E2E_PORT=4392 npx playwright test ...` and check `ss -ltn | grep 4319` first.

### Memory rule
Do not run the e2e while vitest is running (at most one other node test run live); run one spec file at a time (each starts a Node server and Chromium; keep >= 3500 MB free).

### Results on record (2026-11-01, origin/main cf2f148, headless Chromium 153, this recipe)
19 passed / 3 failed of 22 tests.
| Spec | Result |
|---|---|
| `e2e/sign-in.spec.ts` (U-A7c ACs 1-5, 7) | 7 passed |
| `e2e/server.spec.ts` (AC-11, foreign-origin write) | 3 passed |
| `e2e/order-entry.spec.ts` | 3 passed, 1 failed: `every category and every sheet @ 1024x768`: "Tilføj · 38,00 kr overflows" (layout check; may depend on the machine's fonts) |
| `e2e/tender.spec.ts` | 6 passed, 2 failed: `a double tap on Afslut ...` at both viewports, first round "touch 80 ms": `expect(getByTestId('next')).toBeFocused()` received inactive |
With only DejaVu fonts, the 40-column receipt width check also failed (4 failures); adding Liberation fonts + aliases fixed it, which is why
`fonts-liberation` and the aliases are in the script. Open, not triaged here: the two remaining failure groups above.
Caveats: touch is Playwright-emulated (`hasTouch`), not a touch device. axe runs only in `order-entry.spec`, so axe at 1024x768 is
unproven while that case fails. Not covered: headed Chrome, 60 s production idle (the e2e server idles at 15 s).
