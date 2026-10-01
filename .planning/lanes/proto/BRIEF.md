# Lane `proto` — checkout UI prototype

**Read first:** `.planning/lanes/_COMMON.md`. **Decision IDs:** D-120…D-139.
**Directed by the human 2026-09-15** (pulled forward from item 4's discovery) — not optional.

## Goal
Answer **STRATEGY.md §6 UQ-1** (can an experienced barista enter typical counter orders *with
modifiers* as fast and accurately as on their own till) and **UQ-2** (do they know when a sale becomes
permanent; do they catch mistakes before it does), feeding **KR1.1 / KR1.2**. Also produce the order
model the `catalogue` lane needs (sizes/variants/modifier groups as a barista actually taps them).

## Scope
1. `/agent-team:discovery`-style framing with `agent-team:product-designer`: the 10-order scripted
   counter set (KR1.1), the order cards, the finalisation moment design (I4 / UQ-2).
2. A **clickable, tablet-first web prototype** in `apps/checkout-proto/` (own `package.json`, own
   lockfile; Vite + React + TypeScript is the default — decide and log). Fake in-memory catalogue
   (a realistic Danish café menu). **Instrumented**: every tap timestamped; exportable session log
   (JSON) that can be diffed against the script key (KR1.2).
3. A **session kit** in `.planning/checkout-prototype/SESSION-KIT.md`: protocol, consent wording,
   script, scoring sheet, how to run the prototype on a tablet. Real participant sessions are the
   **human's** to run (S-3: real people) — you prepare everything so they can.
4. A **heuristic pass** (agent walkthrough of the 10 orders, tap counts, time-on-task estimate,
   accessibility check, `frontend-design` quality) → `.planning/checkout-prototype/FINDINGS.md`,
   clearly labelled **heuristic, not participant evidence**.

## Boundaries
- **Must not wire refunds, corrections or voids to anything real** (D-107, S-1 tripwire). It must not
  import `src/core/correction*` at all. A "void" in the prototype is a UI-only mock, labelled so.
- No root `package.json`/lockfile change; no `src/`, `db/`, `tests/` change. Root `tsconfig.json`
  doesn't include `apps/` — keep it that way.
- **No deploy, no public URL, no tunnel** (S-4). The dev server binds to localhost; serving it to a
  tablet on a LAN is something the human starts in their own session, documented in the kit.
- **No participant identifiers** in session logs — a participant code only (S-3). The consent wording
  is a **draft** for the human; recruiting or contacting participants is the human's.
- Gates still apply: code review + verifier (the verifier must open the prototype in a real browser —
  Claude-in-Chrome or Playwright — and complete one scripted order, with a screenshot).

## Exit
Prototype merged (READY TO MERGE → driver), SESSION-KIT.md + FINDINGS.md written, and a section
**"For catalogue"** in FINDINGS.md giving the modifier/variant shape. Then stop.
