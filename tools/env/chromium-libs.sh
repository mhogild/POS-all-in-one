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
# Offline: copy a previous <PREFIX>/debs folder over and re-run; a .deb there is reused only if its SHA256 matches apt's record
# (needs apt lists); otherwise set ALLOW_UNVERIFIED=1 to accept them unchecked.
set -euo pipefail

PREFIX="${1:-$HOME/.cache/pos-chromium-libs}"
DEBS="$PREFIX/debs"
ROOT="$PREFIX/root"
# Packages found missing by `ldd chrome-headless-shell` / `ldd chrome` on Ubuntu 26.04 (amd64). The full (headed) chrome
# additionally needs libcups2, libcairo2, libpango-1.0-0 (and their deps): add them if you want a headed browser.
PKGS=(libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libgbm1 libxcomposite1 libxdamage1
      libxfixes3 libxi6 libxrandr2 libxrender1 libxres1 fonts-dejavu-core fonts-liberation)

# The prefix is written into env.sh / fonts.conf: keep it to plain path characters (no quotes, $, backticks, spaces).
if ! [[ "$PREFIX" =~ ^/[A-Za-z0-9._/-]+$ ]]; then
  echo "refusing PREFIX '$PREFIX': it must be an absolute path matching ^/[A-Za-z0-9._/-]+$" >&2; exit 2
fi
mkdir -p "$DEBS" "$ROOT"
cd "$DEBS"

# Each .deb is checked against the SHA256 apt publishes for that package before it is unpacked. Without apt lists
# the check is impossible: that is an explicit opt-in (ALLOW_UNVERIFIED=1), never silent.
USED=()
for p in "${PKGS[@]}"; do
  want="$(apt-cache show "$p" 2>/dev/null | awk '/^SHA256:/{print $2; exit}' || true)"
  if [ -z "$want" ]; then
    echo "UNVERIFIED: no apt SHA256 for $p (apt lists unavailable?)" >&2
    [ "${ALLOW_UNVERIFIED:-0}" = 1 ] || { echo "refusing to unpack unverified packages; set ALLOW_UNVERIFIED=1 to override" >&2; exit 3; }
  fi
  pick=""
  for f in "${p}"_*.deb; do
    [ -e "$f" ] || continue
    if [ -z "$want" ] || [ "$(sha256sum "$f" | awk '{print $1}')" = "$want" ]; then pick="$f"; break; fi
  done
  if [ -z "$pick" ]; then
    apt-get download "$p" >/dev/null   # needs network + the machine's apt lists; no root
    for f in "${p}"_*.deb; do
      if [ -z "$want" ] || [ "$(sha256sum "$f" | awk '{print $1}')" = "$want" ]; then pick="$f"; break; fi
    done
  fi
  [ -n "$pick" ] || { echo "no .deb for $p matches apt's SHA256 ($want)" >&2; exit 4; }
  USED+=("$pick")
done
# Unpack only the named packages' verified files, never whatever else sits in debs/.
for d in "${USED[@]}"; do dpkg-deb -x "$DEBS/$d" "$ROOT"; done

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

echo "unpacked ${#USED[@]} packages into $ROOT"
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
