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
source ~/.cache/pos-chromium-libs/env.sh   # sets LD_LIBRARY_PATH and FONTCONFIG_FILE for this shell
(cd apps/till/web && npm ci && npx playwright test e2e/sign-in.spec.ts)   # one spec file at a time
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

**Offline:** the script reuses any `.deb` already in `<PREFIX>/debs`. A copy of the debs used on 2026-10-28 sits in session
scratchpad `/tmp/claude-1001/-home-claude-projects-POS-all-in-one/5fd1f2e6-783f-41d0-9d0a-73833ab56d7c/scratchpad/{debs,fdebs}`
(scratchpads are temporary: do not rely on that path; re-run the script when the network is up).

### Memory rule
Do not run the e2e while vitest is running; run one spec file at a time (each starts a Node server and Chromium; keep >= 3500 MB free).

### Results on record (2026-11-01, origin/main cf2f148, headless Chromium 153, this recipe)
| Spec | Result |
|---|---|
| `e2e/sign-in.spec.ts` (U-A7c ACs 1-5, 7) | 7 passed |
| `e2e/server.spec.ts` (AC-11, foreign-origin write) | 3 passed |
| `e2e/order-entry.spec.ts` | 3 passed, 1 failed: `every category and every sheet @ 1024x768`: "Tilføj · 38,00 kr overflows" (layout check; may depend on the machine's fonts) |
| `e2e/tender.spec.ts` | 6 passed, 2 failed: `a double tap on Afslut ...` at both viewports, first round "touch 80 ms": `expect(getByTestId('next')).toBeFocused()` received inactive |
With only DejaVu fonts, the 40-column receipt width check also failed (4 failures); adding Liberation fonts + aliases fixed it, which is why
`fonts-liberation` and the aliases are in the script. Open, not triaged here: the two remaining failure groups above.
Not covered by this suite or recipe: headed Chrome, 60 s production idle (the e2e server idles at 15 s).
