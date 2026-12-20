# KR Instrument — e2e Timing Harness

**PLAN P2 Item 8 | Driver Decision D-1435**

## What this instrument is

A Playwright end-to-end test that executes 10 typical café counter orders against the real till server (synthetic seed "Café Prøve"), measuring:

1. **Wall-clock timing (KR1.1 proxy)**: Time from first product tap to the moment `final-head` shows the sale number (tender confirmed). This is a proxy for order speed — the actual KR1.1 ratio (ours ÷ participant's own till) requires real café staff and is tracked separately as **S-3, D-1428** (human-owned).

2. **Receipt accuracy (KR1.2)**: After each order finalisation, the receipt is diffed against an expected script key. Checks include:
   - Every expected line present with correct name/price
   - Correct total
   - Correct tender line (cash or card)
   - No unexpected lines

## How to run

```bash
cd apps/till/web
npm run test:e2e -- kr-instrument
```

This:
- Boots the real till server via `e2e-main.ts` (NODE_ENV=test, synthetic PINs)
- Runs the single test in `e2e/kr-instrument.spec.ts`
- Uses the "Café Prøve" seed menu (Varme drikke, Kolde drikke, Kage, Frokost)
- Writes a JSON report to `e2e-results/kr-instrument.json`

## How to read the JSON report

**File**: `apps/till/web/e2e-results/kr-instrument.json`

**Structure**:
```json
{
  "runAt": "<ISO timestamp>",
  "viewport": { "width": 1180, "height": 820 },
  "perOrder": [
    {
      "index": 0,
      "label": "<order description>",
      "ms": <wall-clock milliseconds>,
      "saleNr": <sale number>,
      "discrepancies": []
    }
  ],
  "summary": {
    "orders": 10,
    "medianMs": <median time>,
    "p90Ms": <90th percentile time>,
    "meanMs": <arithmetic mean time>,
    "discrepancyPct": <percentage of orders with discrepancies>,
    "wrongTender": <count of wrong tender type>,
    "kr12Target": "<=5% and zero wrong-tender (STRATEGY KR1.2)",
    "note": "KR1.1 ratio unmeasurable without participant baseline (human, S-3)"
  }
}
```

## What it proves

- **KR1.2 accuracy**: Zero discrepancies across all 10 orders with correct tender types = passes KR1.2 target (<=5% and zero wrong-tender)
- **KR1.1 proxy**: Wall-clock timing provides a speed proxy for O1 ("counter staff serve a real queue without the till being the bottleneck")

## What it deliberately does NOT prove

- **KR1.1 ratio**: The ratio vs. the participant's own till **cannot be measured** without real café staff running the same script on their existing till. This is explicitly human-owned (**S-3, D-1428**).
- **In-product analytics**: This is a headless e2e harness, not production telemetry. In-product analytics for live speed tracking is a possible future enhancement.
- **Participant baseline**: No human participant data is used or required for this automated instrument.

## Test assertions (hard gates)

- All 10 orders finalise with incrementing sale numbers
- **ZERO discrepancies** in receipt diffs
- **ZERO wrong-tender** finalisations
- Per-order timing < 60 seconds (generous sanity bound for headless execution)

## Measured baseline (2026-12-20, lane/kr-instrument)

Two consecutive green full-suite runs in headless Chromium on the dev box (36/36 e2e tests passed each time, including this instrument; the suite is not in CI — CI gates typecheck+vitest on both legs only):

| Run | Orders | Median | p90 | Discrepancy | Wrong tender |
|---|---|---|---|---|---|
| 1 (isolated spec run, port 4399) | 10 | 645 ms | 723 ms | 0% | 0 |
| 2 (full suite, port 4398) | 10 | 656 ms | 674 ms | 0% | 0 |

Raw reports: `apps/till/web/e2e-results/kr-instrument.json` (regenerated per run; gitignored). Interpretation: the till completes a scripted counter order in well under a second first-tap → tender-confirmed on this machine, with byte-exact receipts — KR1.2 target (≤5% discrepancies, zero wrong-tender) met with margin; KR1.1 ratio vs. a participant's own till remains human-owned (S-3, D-1428).

## Order script

The 10 orders cover:
1. Espresso (cash exact)
2. Cappuccino with Havre milk (card manual)
3. Caffè latte Stor with Ekstra shot (cash with change)
4. Two Cookies (cash exact)
5. Iskaffe with Soja and Vaniljesirup (card manual)
6. Sandwich med kylling without Løg (cash with change)
7. Te + Kanelsnegl combo (cash exact)
8. Varm kakao Lille with Sødmælk (card manual)
9. Salat Stor (cash with change)
10. Flat white with Sødmælk (cash exact)

Categories used: Varme drikke, Kolde drikke, Kage, Frokost
Modifiers used: Mælk (Sødmælk, Havre, Soja), Ekstra (Ekstra shot, Vaniljesirup), Uden (Løg)
Sizes used: Lille, Stor
Tender types: cash-exact, cash with change, card-manual
