# HANDOFF — item 7 discovery → `/entelechy:spec`

**From:** `.planning/day-end-reporting/DISCOVERY.md` (verdict **VALIDATED, NARROWED**, D-600) on branch
`discovery/day-end`. **To:** the spec phase (product-manager writes the SPEC; tech-lead verifies Definition
of Ready). Decisions D-600…D-609. Advisor questions S5-34…S5-38.

## 1. What to spec — one opportunity, option B
1. **Drawer session per register.**
   - **Open:** declare the float, with an optional denomination breakdown. Journal `drawer.opened`.
   - **Close:** the closer does a **blind count**, then sees *Forventet / Optalt / Difference*, and enters a
     reason code (plus optional text) when the variance ≠ 0. Journal `drawer.closed`, then the Z.
   - Whether drawer close, variance acceptance or Z generation need a manager grant is routed to
     security-architect (S-1, §4). The recommendation is no grant (D-605). Expected cash follows D-609.
2. **X-report** at any time and **Z-report** at close.
   - Both cover the period **since the previous Z on this register** (D-603).
   - Both are journalled as `report.x_generated` / `report.z_generated`. The Z payload v1 is a frozen figure
     snapshot sufficient for SAF-T `eventReport` (D-607), and is written before the period closes (J-19).
   - **A Z is refused while the register has an open order** (D-606).
   - The figures come from `src/reports` (extend it, do not fork it). The D-110 count shape is D-314,
     confirmed by D-601.
3. **Bookkeeper string handover.** A signed-in manager downloads the existing `pos-z-day-summary/1` day/range
   string from the admin surface, **after U-A6** (D-608). No new content.

## 2. Out of scope — say so in the SPEC
Bookkeeper integrations or sending (S-3), ledger mapping, new export formats or Danish CSV headers (KR3.2
rule, D-600). Per-employee drawers. Pay-in/pay-out. Tips. Drawer hardware (item 12). Printing (item 12).
Offline Z (item 13; nothing here may foreclose it, so compute on the till, from the journal). The SAF-T XML
`eventReport` writer (item 16). Location roll-up. Corrections, refunds and voids UI (D-107 stands until U-A4a).

## 3. Acceptance-criteria seeds (make each falsifiable)
- **KR2.2(a) instrument.** A scripted day with float 1 000,00 kr, cash sales, one 50-øre rounding, one
  correction and a deliberate –20,00 kr count. `drawer.closed` carries `expectedMinor` = float + Σ `CASH` net
  (excluding `CASH_ROUNDING`), `varianceMinor = countedMinor − expectedMinor`, and the reason. The named query
  returns 0 *unexplained*.
- **KR2.2(b).** AC-Z.5 holds on the Z payload.
- **Period.**
  - Two Zs on one register partition its transactions exactly, with no row in both and none in neither.
  - A Z after midnight covers both `trans_date`s and lists them.
  - The first Z covers everything since the register's first transaction.
- **J-19 ordering.** `report.z_generated` is in the journal before any later sale is counted in the next
  period.
- **Grand totals** are monotone non-decreasing across Zs for sales and returns (S5-36 default).
- **Refusals.**
  - A Z with an open order is refused.
  - A close with no open session is refused.
  - A second `drawer.opened` while a session is open is refused.
- **Attribution.** Every new event has `employee_id` from an `OperatorContext` (U-A3 core). None is written
  without one. At the till this needs U-A2c and U-A7 (§5); until then it can be tested in-process only.
- **SAF-T mapping.** Each new event type has a `mapping-defaults` entry and its **own** `basics` row
  (13999). The export's eventType pointer validates.
- **Real-browser smoke** of open → sell → X → close → Z (D-388).

## 4. Before Definition of Ready
- **Security-architect:** do the new till routes (drawer open/close, X, Z) fall inside D-421's S-1-A scope
  ("sale actions" on 127.0.0.1)? D-421 covers only "the checkout service's sale actions" and calls any
  widening a new S-1. Drawer, X and Z are new journal-writing routes, so treat this as **likely a new S-1**,
  and prepare the yes/no in §4 format before PLAN unless security-architect finds them inside D-421's text.
- **Security-architect, permission model (S-1, like D-592):** does closing the drawer, accepting a non-zero
  variance or generating a Z need a manager `AuthorityGrant` (an `AuthorityAction` extension, AUTH-DESIGN
  §4.1)? The recommendation on record is **no grant** (D-605): a lone non-manager closer at night, and the
  journal names the closer and the reason. Against that, PROJECT §2 gives "close the day, count the drawer"
  to the shift lead/manager. Prepare it before PLAN freezes. It can be bundled into one message with the
  route question only if the human can answer each part separately (ESCALATION §4 "never bundle").
- **RESEARCH:** re-read code-list §2.5 against `tools/authority/` for the open/close cash drawer
  `predefinedBasicID`s (U10). Until then map to `13999`. Never hard-code a mid-range ID from the PDF.
- **Coordinate with lane saft:** the mapping and `basics` rows are a merge dependency (AUTH-DESIGN §5
  precedent).
- **Migration:** the next free number at READY (R-2). There is one event-type CHECK replacement (14 → 16).
  Add no new table unless the spec needs a projection; if it does, it needs a grants block and a
  `PRIVILEGE_MATRIX` entry.
- **Payload schemas** for `drawer.*` and `report.*` v1 go in a new CONTRACT section, with a contract bump.

## 5. Open, carried
- **Advisor:** S5-11…S5-16, S5-32, S5-34…S5-38. This is a GA gate, not a build gate. The Z stays
  `provisional`.
- **The human (S-3):** the §5.1 closing-time test in 2 cafés, bundled with the KR3.1/KR3.2 conversations.
- **CI billing (D-224):** every unit stays PG17-unproven until it is fixed.
- **Item 5 at the till:** the per-register sign-in throttle (U-A2c, D-499 (h), in build) and the till PIN pad
  (U-A7, planned). Till-side drawer/X/Z flows are blocked on both. The in-process core and tests are not.
- **Sequencing:** item 7 build before item 6 (D-591, branch `discovery/open-tabs`). Unaffected by the item-5
  blockers, because both items wait on the same two units.
