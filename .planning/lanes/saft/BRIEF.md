# Lane `saft` — item 16, SAF-T Cash Register export (E-10)

**Read first:** `.planning/lanes/_COMMON.md`. **Decision IDs:** D-190…D-209.

## Goal
ROADMAP item 16 (GA blocker, D-64, D-109): a generated export that validates against **XSD v1.0.4**
(`tools/authority/saf-t.zip`) with every mandatory element in `docs/SAFT-SUFFICIENCY.md` emitted from
real data. Today Skattestyrelsen's v1.0.9 pipeline passes *Signature check* but its value check fails
on `transType` (`NO_RELATION_TO_BASICS_FOUND`) until `basicType` 11 `basics` rows exist (O-20).

## Scope — now
`research` → `plan` in `.planning/saft-export/`, then **schema-free** build units only:
- A validation harness: generate → XSD-validate (and, where runnable, Skattestyrelsen's v1.0.9
  pipeline, as 2b's V-2 did) in tests/CI.
- A writer module under `src/export/` that emits everything derivable from **today's** schema, with the
  missing elements (F-4/F-5/F-6: company/location address, `taxRegistrationCountry`, `basics`,
  `periods`, `vatCodeDetails`, employee children, and `articles` — which lane `catalogue` will own) as explicit, tested gaps — never fabricated values.
- Fold in the v2.0 deltas already written into the ROADMAP row (D-90) **as plan notes only** — the
  v2.0 re-pin itself is S-5 and the human's (D-112).

## Sequencing
- **No schema changes until `catalogue`'s first migration has merged to `main`** (LANES.md §5). Plan
  the schema units now; build them after.
- `employee` children depend on item 5 (staff) — plan around it, don't build a staff table here.

## Boundaries
- **Never use a real certificate or read a key file.** Only the dev certificate path that 2b used
  (S-2). A real OCES3 VOCES path is unproven and stays the human's.
- Where a SAF-T element's *meaning* is a legal reading with liability, that's S-5: write the
  question, keep building the rest. Wherever a plan names a `1xxxx` code, check whether the element
  holds it or points at a `basics` row (CLAUDE.md — plans got this wrong three times).

## Exit
RESEARCH + PLAN written, the harness and schema-free writer merged via the driver, schema units
planned and queued behind `catalogue`. Then stop.
