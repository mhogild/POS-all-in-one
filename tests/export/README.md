# tests/export — the SAF-T writer's suite and its two authority gates

Lane `saft` (item 16) built the harness; lane `saft2` (D-1280…D-1285) made gate B runnable locally.

## The two gates (both in `support/`)

| Gate | What | Where it reads the authority from | When it runs |
|---|---|---|---|
| **A — `validateSaftXsd`** (`support/xsd-gate.ts`) | XSD v1.0.4 validation via xmllint-wasm, `xmldsig-core-schema.xsd` preloaded offline under its w3.org URL | `tools/authority/saf-t.zip` + the v1.0.9 zip (never vendored, never edited) | **everywhere, always** |
| **B — `runV109`** (`support/v109-gate.ts`, `support/v109_pipeline.py`) | Skattestyrelsen's v1.0.9 WHOLE pipeline (naming, structure, certificate, signature, **value check**) in its own pinned venv, offline by construction AND by check (`networkAttempts` must be `[]`, D-202) | `tools/authority/ufst-xml-validation-v109.zip` + `SHA256SUMS` | only where `PYTHON_V109` is set; **skips loudly locally when unset, FAILS on CI when unset** (AC-7: a leg that did not execute is unproven) |

Certificate findings are tolerated only from the frozen allow-list `support/v109-allow-list.ts`
(D-199); any value-check finding on our own file is a stop-and-escalate, never allow-listed.

## Running the suite locally (local-only mode, D-956)

```bash
export PATH=/home/claude/.cache/node-v24.22.1/bin:$PATH   # Node 24 LTS
npm ci
tests/export/support/build-v109-venv.sh                    # once per box; prints the PYTHON_V109 line
export PYTHON_V109=/tmp/v109venv/bin/python
env -u CI PYTHON_V109="$PYTHON_V109" timeout 600 npx vitest run tests/export --no-file-parallelism
```

- **`env -u CI` matters**: this sandbox exports `CI=true`, which turns gate B's loud local skip into
  a failure (6 red files) — the same artifact as RUN.md row 64.
- **Serial, one process**: `--no-file-parallelism`, `timeout 600` — the box is small and shared with
  another lane (R-4a budget). Target files while iterating: `npx vitest run tests/export/<file> --no-file-parallelism`.
- Typecheck + append-only lint are the other gates: `npx tsc --noEmit`, `npm run lint:append-only`.

## Files

- `harness.test.ts` — the gates' self-tests (positive control = the authority sample; mutations invalid; tripwire self-test; AC-7 availability).
- `end-to-end*.test.ts`, `production-*.test.ts` — generate real files from real signed journals (PGlite) and run gate A, and gate B where `PYTHON_V109` exists: `end-to-end.test.ts`, `end-to-end-db-master.test.ts` (DB-seeded master data), `end-to-end-catalogue-articles.test.ts`, `end-to-end-drawer-events.test.ts`, `end-to-end-art-group-ppu.test.ts`, `production-gaps.test.ts` (AC-16.4 named gaps), `production-master-data.test.ts` (AC-16.11–16.14), `production-articles.test.ts`, `production-employees.test.ts`, `nr-continuity.test.ts`. Lane saft2's units 2–4 add `production-residual-gaps.test.ts`, `periods-vat-emission.test.ts`, `production-employees-f7.test.ts` on their own `lane/saft2-*` branches (present once the driver merges them).
- The writer's unit tests: `assemble.test.ts`, `read.test.ts`, `write.test.ts`, `xml.test.ts`, `file-name.test.ts`, `contract.test.ts`, `master-data-schema.test.ts`.
- `fixtures/` — everything here is TEST-ONLY labelled; never import from `src/`.
