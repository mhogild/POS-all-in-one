# OUTCOME: item 5, staff PIN & authority

**Written** 2026-11-01 (checkpoint). Nothing here has been measured by a person.

| Predicted | What happened | Verdict |
|---|---|---|
| SPEC s.1: an **enabler** for KR2.1 / KR2.3 (employee data exists so a SAF-T file can validate on F-6) and for items 6 and 7; "no number moves here on its own" | The data and the attribution exist and are on `main`; the export reads names (saft S-U-5, row 21). **No real SAF-T file exists yet** (named gaps only; F-7 and others), so KR2.1 cannot move | **too early** |
| AUTH-DESIGN s.2: sticky operator with a 60 s idle default so the PIN does not slow checkout (**KR1.1** speed) | Built (U-A3, U-A7b, U-A7c); seen only in headless-shell smokes with a 15 s test idle. No barista has used it | **never instrumented** |

No KR instrument shipped with the item. Flag for `retro`: item 4 ended "KRs unmeasured" and item 5 ended "never instrumented"; a
third item closing without a measurable instrument is a `[RECURRING >=2x]` candidate. Real-owner and barista sessions are the
human's (S-3).
