#!/usr/bin/env bash
# Make Playwright's bundled Chromium launchable on this dev machine WITHOUT root.
#
# Why: the machine is a minimal Ubuntu with no sudo. Playwright's browsers (~/.cache/ms-playwright) download fine, but the
# system libraries and fonts Chromium links against (libatk, libgbm, libXrandr, ... and any font) are not installed, so
# `chrome` dies with "error while loading shared libraries: libatk-1.0.so.0" and, with no fonts at all, pages can render
# or hang oddly. This script fetches the .deb files with `apt-get download` (no root needed), unpacks them into a
# private prefix with `dpkg-deb -x`, and writes an env file to source. Nothing is installed system-wide; no binary is
# committed to the repo.
#
# Usage:   tools/env/chromium-libs.sh [PREFIX]          (default PREFIX: ~/.cache/pos-chromium-libs)
#          source <PREFIX>/env.sh                          (sets LD_LIBRARY_PATH and FONTCONFIG_FILE)
#          cd apps/till/web && npx playwright test
# Offline: copy an existing PREFIX (or its debs/ directory) over and re-run; debs already in PREFIX/debs are reused.
# The first copy on this machine was unpacked into a session scratchpad (see docs/DEV-ENV.md).
set -euo pipefail

PREFIX="${1:-$HOME/.cache/pos-chromium-libs}"
DEBS="$PREFIX/debs"
ROOT="$PREFIX/root"
# Packages found missing by `ldd chrome-headless-shell` / `ldd chrome` on Ubuntu 26.04 (amd64). The full (headed) chrome
# additionally needs libcups2, libcairo2, libpango-1.0-0 (and their deps): add them if you want a headed browser.
PKGS=(libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libgbm1 libxcomposite1 libxdamage1
      libxfixes3 libxi6 libxrandr2 libxrender1 libxres1 fonts-dejavu-core fonts-liberation)

mkdir -p "$DEBS" "$ROOT"
cd "$DEBS"
for p in "${PKGS[@]}"; do
  if ! ls "$p"_*.deb >/dev/null 2>&1; then
    apt-get download "$p" >/dev/null   # needs network + the machine's apt lists; no root
  fi
done
for d in "$DEBS"/*.deb; do dpkg-deb -x "$d" "$ROOT"; done

LIBDIR="$ROOT/usr/lib/x86_64-linux-gnu"
FONTS="$ROOT/usr/share/fonts"
mkdir -p "$PREFIX/fcache"
cat > "$PREFIX/fonts.conf" <<CONF
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
<dir>$FONTS</dir>
<cachedir>$PREFIX/fcache</cachedir>
<alias binding="same"><family>Courier New</family><prefer><family>Liberation Mono</family></prefer></alias>
<alias binding="same"><family>Consolas</family><prefer><family>Liberation Mono</family></prefer></alias>
<alias><family>monospace</family><prefer><family>Liberation Mono</family></prefer></alias>
<alias><family>sans-serif</family><prefer><family>Liberation Sans</family></prefer></alias>
<alias binding="same"><family>Arial</family><prefer><family>Liberation Sans</family></prefer></alias>
</fontconfig>
CONF
cat > "$PREFIX/env.sh" <<ENV
export LD_LIBRARY_PATH="$LIBDIR\${LD_LIBRARY_PATH:+:\$LD_LIBRARY_PATH}"
export FONTCONFIG_FILE="$PREFIX/fonts.conf"
ENV

echo "unpacked $(ls "$DEBS"/*.deb | wc -l) packages into $ROOT"
echo "next:  source $PREFIX/env.sh"
# Self-check: any library still missing for the headless shell?
HS="$(ls -d "$HOME"/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell 2>/dev/null | tail -1 || true)"
if [ -n "${HS:-}" ]; then
  missing="$(LD_LIBRARY_PATH="$LIBDIR" ldd "$HS" | grep 'not found' || true)"
  if [ -n "$missing" ]; then echo "STILL MISSING for headless shell:"; echo "$missing"; exit 1; fi
  echo "ldd check: headless shell has all libraries"
else
  echo "(no Playwright headless shell found under ~/.cache/ms-playwright; run: npx playwright install chromium)"
fi
