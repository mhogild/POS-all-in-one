# Lane `catalogue` — item 3, menu & catalogue admin

**Read first:** `.planning/lanes/_COMMON.md`. **Decision IDs:** D-140…D-169.

## Goal
ROADMAP item 3: *owner creates categories, products, modifiers/variants, prices and a VAT class per
item, unaided.* Traces to **KR1.3** (owner self-service guardrail) in `.planning/STRATEGY.md` — the
2b waiver has expired, so discovery is real: it may return *killed* or *reshaped*.

## Scope — the full pipeline
`/agent-team:discovery` → `spec` → `research` → `plan` → `build` → `review`, artifacts in
`.planning/menu-catalogue/`. Each phase in its own spawned subagent.
- Build against contract **v1.6.0** and the 2b event core (`docs/CONTRACT.md`, `src/core/`,
  `docs/ARCHITECTURE.md` → *As built*). Catalogue state that affects a sale (price, VAT class) must be
  something a finalised sale can snapshot — the tax rule lives on the line (2b); do not make receipts
  depend on mutable catalogue rows.
- Multi-store (C5): carry the tenant key; per-store overrides are item 14, not now — but don't
  preclude them.
- Your first migration is the first schema change after 2b. Follow LANES.md R-2 (numbered at merge
  time; keep schema units small).

## Cross-lane
- The `proto` lane will publish a **"For catalogue"** section (modifier/variant shape as baristas tap
  it) in `.planning/checkout-prototype/FINDINGS.md` on `main`. Read it at SPEC time if it has merged;
  if not, decide the shape yourself, log the assumption (it's D-114's rule), and revisit at PLAN.
- `saft` waits for your first migration to merge before it adds schema — don't hold it up: make your
  first schema unit small and get it READY early.

## Boundaries
- Admin UI, if you build one, lives under `apps/` (not inside `apps/checkout-proto/`). No auth yet —
  item 5. An admin route that **writes** catalogue data is not S-1 (it's not authority over money
  already taken), but **nothing may expose `recordCorrection`** (D-107).

## Exit
Item 3's acceptance criteria met, merged via the driver, `.planning/menu-catalogue/SUMMARY.md`
written. Or: discovery returns *killed* — write why, and stop.
