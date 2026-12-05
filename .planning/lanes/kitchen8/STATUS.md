# Lane `kitchen8` — live state

**Lane branch:** `lane/kitchen8` (off `main` @ `8ad04b7`) · **Decision IDs:** D-1330…D-1379 (D-1330 allocation) · **Tasked by:** driver D-1202 (wG free after saft2 rows 83–87 → item-8 discovery).
**Mode:** local-only (D-956) — no push/fetch/gh; commits on the local lane branch only. Item6 files (wF) untouched.

## Now

**DISCOVERY complete — verdict VALIDATED, narrowed** (`.planning/kitchen-cut-line/DISCOVERY.md`, D-1331).
Kitchen ticket routing builds as option C: same-device KDS overlay in the existing till PWA, tickets =
read-only view of the journal-projected open-orders model, one journalled `kitchen.ticket_done` ack
(13999 pending advisor S5-34), single station, every item routes, no printer, bearer auth + idle opt-out.
Second-tablet networked KDS deferred behind S-1 (loopback-only bind, D-437; TM-F1/F2 open).
Value risk accepted-not-retired with shrink rule D-1334 (KR3.4 tally in the KR1.1 observation round).

## Done

- Read ROADMAP item 8 / PROJECT §2,§6,§7 c5 / STRATEGY (O1–O3, KRs, §8) / open-tabs + day-end DISCOVERY (format) / codebase evidence (checkout projection, till server+web, catalogue, receipt, ARCHITECTURE, SAFT-SUFFICIENCY, RUN rows 82–87).
- `.planning/kitchen-cut-line/DISCOVERY.md` written: framing + prediction table, graded evidence (E1–E13, code facts A-grade, user-behaviour claims C/uncited — web connector failed this session, stated), solution space A–F, four risks with owners and cheapest tests, dependency table, S5-34/35, verdict + load-bearing assumptions.
- D-1330…D-1336 appended to DECISIONS.md (range allocation, verdict/narrowing, ticket source, ack event + migration-0015 claim flagged for the driver, KR3.4 + shrink rule, KDS auth/idle, M1 scope exclusions).

## READY TO MERGE

(nothing to merge — discovery artifact only, committed on `lane/kitchen8`)

## For the driver

- Migration **`0015` next-free on `main`** — D-1333 claims it loudly for item 8's `kitchen.ticket_done` event type; item 6 (wF) may also want it (U-T7's index unit); renumber at integration per R-2.
- Item 8 spec can start now; build waits for item 6's remaining units on `main` (R-7) so the ticket feed reads the settled open-orders model.
- Web search connector was broken in this session; no external market claims are cited in the DISCOVERY — if the driver wants a grade-B incumbent-KDS source, one search suffices later.

## BLOCKED — needs human

(none — S5-34/S5-35 join the advisor bundle; value evidence rides the human-run KR1.1 round, S-3)
