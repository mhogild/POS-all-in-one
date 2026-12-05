#!/usr/bin/env bash
# Build the gate-B venv: Skattestyrelsen's SAF-T v1.0.9 validator in its own pinned environment,
# exactly as .github/workflows/ci.yml builds it (lane saft2 unit 5, D-1285).
#
# Why a venv at all: `runV109` (tests/export/support/v109-gate.ts) spawns $PYTHON_V109; unset, gate B
# SKIPS loudly locally and FAILS on CI (AC-7 pattern — a leg that did not execute is unproven).
# While CI is unavailable (D-224/D-956, local-only mode) this script makes gate B runnable on a
# dev box: same interpreter line (CPython 3.12), same hash-pinned wheels
# (tests/export/support/v109-requirements.lock — the lock's wheels are cp312 manylinux, so the
# system python 3.14 cannot install them), `pip check` at the end.
#
# Usage:
#   tests/export/support/build-v109-venv.sh [venv-dir]     # default /tmp/v109venv
#   export PYTHON_V109=<venv-dir>/bin/python
#   env -u CI PYTHON_V109="$PYTHON_V109" timeout 600 npx vitest run tests/export --no-file-parallelism
#
# `env -u CI`: this sandbox exports CI=true, which turns gate-B's loud local skip into a failure —
# unset CI for local runs (the same artifact as RUN.md row 64).
#
# Idempotent: safe to re-run; uv reuses the installed python and the venv.
# Needs `uv` (https://docs.astral.sh/uv/) OR a `python3.12` on PATH. Network: PyPI only, once.
set -euo pipefail

VENV_DIR="${1:-/tmp/v109venv}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOCK="$SCRIPT_DIR/v109-requirements.lock"

if command -v uv >/dev/null 2>&1; then
  uv python install 3.12
  uv venv --python 3.12 "$VENV_DIR" --seed
  uv pip install --python "$VENV_DIR/bin/python" \
    --require-hashes --no-deps --only-binary=:all: -r "$LOCK"
elif command -v python3.12 >/dev/null 2>&1; then
  python3.12 -m venv "$VENV_DIR"
  "$VENV_DIR/bin/python" -m pip install --disable-pip-version-check \
    --require-hashes --no-deps --only-binary=:all: -r "$LOCK"
else
  echo "error: need 'uv' or 'python3.12' on PATH — the lock pins cp312 manylinux wheels only" >&2
  exit 1
fi

"$VENV_DIR/bin/python" -m pip check
echo "venv ready: $VENV_DIR"
echo "export PYTHON_V109=$VENV_DIR/bin/python"
