# OUTCOME: item 3 · Menu & catalogue admin

Checkpoint skill's outcome loop. Append-only: add a dated entry each time the number is measured.

## 2026-10-09 · checkpoint (solution-lead)

- **Key result:** KR1.3, owner self-service (`.planning/STRATEGY.md`).
- **Predicted:** ≥ 4 of 5 owner-operators add one product with one modifier group and change one
  price, unaided, and see it at the till. Median ≤ 5 min (DISCOVERY §8; the target's confidence is
  low, a judgement threshold).
- **Actual:** **not measured yet.** The build is complete, but U-C6 is pending merge. The verifier's
  AC-25 real-browser run proves T1–T4 are *completable*. No owner has tried them.
- **Verdict:** **never instrumented** (so far). The instrument is designed (DISCOVERY §8), and
  running it is the human's (S-3).
- **Next:** U-C8 polish (D-389), then the human-run session. Record the numbers here, separating café
  owners from shop owners.

## 2026-10-09 · re-checkpoint after U-C6 merged (solution-lead)

- **Key result:** KR1.3, unchanged.
- **Actual:** **still not measured.** All of item 3 is now on `main` (U-C6 as `5de7743`, CI
  `37981098564` green on both legs), so the instrument's subject exists on `main`. That changes
  nothing about the number: no owner has tried T1–T4.
- **Verdict:** **never instrumented** (so far). Item 3 is closed for build; KR1.3 stays UNMEASURED
  until the human runs the DISCOVERY §8 session (S-3).
- **Next:** U-C8 polish (optional for item-3 exit, in review), the V-8 admin smoke on `main`
  (pending), then the human-run session.

## 2026-10-09 · V-8 PASS on `5de7743` (solution-lead)

- **V-8 PASS on `5de7743` (2026-10-09):** a real-browser smoke of the admin on `main` (real Chrome via
  Playwright) saved, created and attached with every POST 303 and a real `Origin`, so `main` now
  carries its own real-browser evidence. CI proof for that SHA is integration run `37981098564`
  (green on both legs); `main`'s push run `37982942975` never executed (billing block), so it proves
  nothing either way.
- **KR1.3:** unchanged, **UNMEASURED**. V-8 shows the admin works on `main`; it says nothing about
  whether owners can use it unaided. That still needs the human's S-3 session.
