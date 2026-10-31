# Item 7 (day-end) — S-1 asks prepared for the human

**Prepared:** 2026-10-31 by security-architect · **Source SPEC:** `spec/day-end` @ `5ff1590` (§6.7, §6.8, §6.9, §10.2)
· **Decisions:** D-667, D-668, D-669 · **Ask ids:** 24 = 7-B, 25 = 7-A (sent by the driver over Telegram 2026-10-31 ~19:52 CET (18:52Z); filled in at docs-5) · **Not sent by me.**

**Naming.** This file keeps the SPEC's names: **Q-S1-A = routes**, **Q-S1-B = the grant for variance/Z**. (The
driver's brief had them the other way round.) In this file they are messages **7-B** (grant) and **7-A** (routes).
**Send 7-B first**, because 7-A's text says what happens under each 7-B answer. Each message is one decision, under
4 000 characters (measured: see the end of this file).

**SPEC §10.2 Check C (the manager download, AC-Z.51) is answered here: it does *not* sit inside U-A6's envelope.**
The catalogue admin runs on **its own** in-memory PGlite (`apps/catalogue-admin/boot.ts:4,42`), which holds no
sales. A download there would always be empty. Making the admin read the till's journal means a shared or stored
database, and that is a new S-1 under D-168 and PLAN-AUTH-UNITS SA-4. So the team (D-668) moves the download onto
the till server as a manager-only read route, and offers it to the human as option A of 7-A rather than as a third
message. Product-manager amends AC-Z.51 ("on the admin surface, behind U-A6" becomes "on the till server, behind
till sign-in, role `manager`") at PLAN.

---

## Message 7-B — grant for a close with a difference, and for the Z (SPEC Q-S1-B, AC-Z.47)

```text
[POS-all-in-one/day-end] APPROVAL NEEDED - does closing the drawer with a difference, or running the Z-report, need a manager's PIN?
Trigger: S-1 (permission model: which till actions need a manager approval, AUTH-DESIGN §4.1. Item 7 either adds to that list or decides not to).

What we want to do. Any signed-in employee may open the drawer, count it at close, accept a difference with a reason from a fixed list, and run the Z. No manager PIN. The record names who opened, who counted, every count they typed (re-counts too), the difference and the reason. The Z shows all of it.

Why. The theft that matters at close is a closer pocketing cash. A manager gate does not catch that. A closer who wants 200 kr makes the count match, and a close with no difference needs no approval under any option. Under B a manager also approves every Z, but a Z with no difference gives them nothing to question. What a gate does catch is an honest difference. So it mostly stops the closer on a staff-only evening from closing at all. In a small cafe the likely result is that closers get told the manager PIN, and that same PIN will also approve refunds once refunds reach the till (planned, not built). A shared manager PIN is worse than no gate.
We also found two holes that no option closes, so we add two cheap records. (1) An X-report shows cash takings, so a closer can work out the expected amount before counting. The close record will list every X run during that drawer session. (2) An opener who declares less float than they put in can take the surplus at close. The Z will flag any float that differs from the cafe's standard float.

What we are NOT doing. Not deciding the till routes (separate message). Not changing who may refund (manager only, as in the design you approved; not built yet). No free-text reason. No real cafe closes a day on this before the advisor answers (the Z stays marked provisional).

If this is wrong. A closer can explain away a shortage with a plausible reason ("Forkert byttepenge givet"), and no second person agrees to it at the time. The owner sees it next morning, with the closer's name, every count attempt and the reason, but nobody stopped it.

The alternatives.
A. No grant (recommended). Any signed-in employee closes and runs the Z, plus the two records above.
B. Manager PIN for a close with a difference and for every Z (the SPEC's variant GB). A second person signs off at the time. Costs: a staff-only closer cannot close or run the Z; a lone manager approves themselves (allowed, and flagged); pressure to share the manager PIN.
C. Manager PIN only when the difference is over a limit the cafe sets (say 100 kr). Small errors flow, large ones need a manager. Costs: closers learn to stay under the limit, and the lone-closer problem stays for large ones.

Our recommendation: A, medium-high confidence. Under every option the owner's review is what catches a skim with no difference. A just does not add a reason to share the manager PIN. Cheap to reverse: the code keeps a slot for an approval, so B or C later is a small addition.

On A: the build continues as written, plus the two records. No new approval action. On B: two new approval actions; the close and the Z wait for U-A4 (manager approval) on main. On C: as B, plus a per-cafe limit setting.
Meanwhile: the drawer, count, X and Z logic keeps being built inside the till program. Nothing reaches the till screen until the routes message is answered.
Reply: A / B / C
```

### Analysis behind 7-B

**Threats (who gains what).**

| # | Actor | Move | Gain | Caught by GA (A) | Caught by GB (B) |
|---|---|---|---|---|---|
| T7-1 | A1 closer | Pockets cash during the day, closes with a shortage and the reason `CHANGE_GIVEN` / `COUNT_ERROR` | The cash; the reason makes it look innocent | Journal: closer, all count attempts, the reason. Owner review, after the fact | A manager must agree at the time. A lone manager self-approves (flagged, D-474). A staff closer cannot close |
| T7-2 | A1 closer | Takes an **overage** (from a change error in the café's favour): counts, sees expected, re-counts to the expected figure and pockets the rest | The overage | `countAttempts[]` (D-671) shows the first count and the re-count | Not caught: no variance grant; the Z grant is asked but shows nothing |
| T7-3 | A1 closer | **Blind-count bypass**: runs an X shortly before close (X carries cash tender totals and the session's float, AC-Z.37), or submits a throwaway first count (e.g. 0) to read the expected figure | Knows the target, so T7-2 leaves no first-count trace | Only with the proposed record: X event ids in `drawer.closed`. The throwaway count is in `countAttempts[]` | Not caught: no variance grant; the Z grant is asked but shows nothing |
| T7-4 | A1 opener (= closer) | **Under-declares the float**: drawer holds 1 200, declares 1 000, takes the 200 surplus before the blind count | 200 kr, variance 0 | **Not caught by the SPEC as written.** Proposed: flag `floatMinor ≠` the café's standard float on the Z | Not caught: no variance grant (GB does not gate open); the Z grant is asked but shows nothing |
| T7-5 | A1 | Runs a Z mid-shift to confuse the owner | Nothing real: a Z needs a closed drawer (AC-Z.32), cannot remove takings, and the next Z covers the rest (AC-Z.34) | Journal, Z numbering (AC-Z.40) | A manager gate prevents the confusion |
| T7-6 | A2 manager | Approves their own shortage | The cash | Same as T7-1 | `selfApproved: true`, which is the same detection as GA |

**Read-out.** GB gates only T7-1 and T7-5. The theft paths that leave **no** variance (T7-2, T7-3, T7-4) are untouched
by any grant, because the variance grant triggers only on a non-zero confirmed variance, and the Z grant, which fires on
every Z, carries no signal about a skim that left no difference. GB's cost is structural: in the target café
(one barista closing at 17:30), a staff closer cannot finish the day, and the manager PIN gets shared. A shared
manager PIN also approves `correction.partial_refund` once U-A7d exists, which is the bigger money-out path
(THREAT-MODEL AC-8, AC-10). Option C has the same shape and teaches "stay under the limit".

**Controls under the recommendation (A), including the two amendments (D-667).**
1. Blind count (AC-Z.24), every attempt journalled (AC-Z.28, D-671), closed reason list with no free text (D-626),
   closer named, and the KR's first-count variance (§2.1).
2. **Amendment 1 (X peek, T7-3):** `drawer.closed` payload v1 gains `xReportsInSession[]`, the event ids of every
   `report.x_generated` on the register while the session was open. Product-manager adds it before payload v1 freezes
   (a field missing at merge costs a v2, SPEC §7 risk 5).
3. **Amendment 2 (float, T7-4):** a per-register **standard float** (till-server configuration, like
   `requireDrawerSession`), and `drawer.opened` / the Z carry `floatDeviationMinor = floatMinor − standardFloatMinor`.
   It is shown on the Z and listed beside KR2.2(a). Product-manager's to specify. It is detection, not prevention.
4. Owner review: the Z lists closers, reasons and attempts; AUTH-DESIGN §0 already promised an owner report of
   approvals and locks (item 7).

**Residual the human accepts with A.** A closer can explain a shortage with a plausible code, and nobody confirms it
at the time (T7-1). Skims that leave variance 0 (T7-2…T7-4) are detection-only under every option. On a PGlite till
the `drawer.*` and `report.*` events are unsigned. A2/A3 (anyone with OS access) can delete them, and only a Z
deletion is detected (AC-Z.40). A1, who has only the till screen, cannot.

**What changes in THREAT-MODEL.md:** proposed abuse cases AC-21…AC-24 and proposed residual R-10 (appended, pending).

**Review:** coordinator review 2026-10-31 (`review-s1-asks.md`): **FIX** (F-1 refunds not yet built, F-2 option B gates every Z); both applied 2026-10-31.

**Reversal.** A → B or C: add two `AuthorityAction` values and a bind shape, then wire the reserved `grant` parameter
(SPEC §6.7 build rule). About one unit after U-A4 is on `main`. B → A: remove a check. Both cheap.

---

## Message 7-A — new till routes for drawer, X, Z and the manager download (SPEC Q-S1-A, AC-Z.48…51)

```text
[POS-all-in-one/day-end] APPROVAL NEEDED - may the till's local server get routes to open and close the drawer, run X and Z, and let a manager download the day summary?
Trigger: S-1 (widens the till server's approved surface. D-421 approved its sale routes (9 today) and made any widening a new question. These routes write the day-end record the law requires).

What we want to do. Once till sign-in (U-A7b) is on main, add to the till's local server:
- write: open the drawer (float), submit a count, confirm the close (reason), run an X, run a Z;
- read: drawer open or closed (never the expected amount), and a stored X or Z;
- read, managers only: download the day or date-range bookkeeper summary (the existing file, no new content).
Every route keeps the D-421 conditions: 127.0.0.1 only, origin check, strict headers, never deployed or tunnelled, in-memory database, throwaway dev signing key. Every route needs a signed-in operator. The server takes the employee, register, expected amount and period from its own state, never from the request.

Why. Without routes, day-end exists only in tests. Nobody can close a day on the till screen, so Milestone 1's "the day closes true" cannot be shown. We put the download on the till, not the catalogue admin. The admin has its own separate in-memory database with no sales in it, and letting it read the till's database would be a bigger change that needs its own approval.

What we are NOT doing. No refund, void or correction route (D-107 stands). No route shows expected cash before a count. No route turns off the "no cash without an open drawer" setting; it is set on the machine only. We send the summary to nobody (S-3). No network, LAN or stored database.

If this is wrong. Any program on the till computer that holds a signed-in operator's token could close the drawer or run a Z in that person's name. (A Z cannot delete takings; the next Z covers what comes after.) A staff member who knows a manager's PIN can download the summary: takings figures, no guest data.

The alternatives.
A. All routes above, including the manager download (recommended).
B. Drawer, X and Z routes only, no download yet. The owner then has no way to get the bookkeeper file out until a later ask.
C. No routes. Day-end stays inside the program and in tests, and item 7 cannot meet its exit criterion.

Our recommendation: A, high confidence. It is the envelope you already approved, now behind sign-in, and the download is read-only figures for the owner's own business.
If the manager-PIN message is answered B or C, the close and Z routes also carry the manager's PIN in the same request, through the same lockout and throttle. This approval covers that.

On A: routes are planned after U-A7b, each with a security review and a real-browser check before merge. On B: the same without the download; AC-Z.51 waits. On C: in-program only.
Meanwhile: the in-program day-end build continues.
Reply: A / B / C
```

### Analysis behind 7-A

**Why this is S-1 and not inside D-421.** D-421 approved "the checkout service's **sale** actions" on `127.0.0.1`,
and named any widening as a new S-1. Drawer, count, X and Z are not sale actions. They write the statutory day-end
record (`drawer.*`, `report.*`). The download reads figures that are not on the till today. The SPEC also reached
"likely a new S-1" (§10.2).

**Threats.**

| # | Actor | Move | Gain | Control under A |
|---|---|---|---|---|
| T7-7 | A5 local process / hostile page | Drives `POST` drawer/X/Z | Disruption: a premature close or Z in someone's name | `guard()` (loopback Host, exact Origin), CSP, no CORS (D-421). **Bearer token required** (U-A7b, SA-5 order: bearer before body and cache). Without a token: 401. A process that steals a token from page memory is already inside the A5 boundary (residual R-5) |
| T7-8 | A1 | Reads expected cash for an open session through a route | Defeats the blind count | AC-Z.24 + AC-Z.50: no route returns expected before a count. The drawer-state read carries no amounts. T7-3 (the X peek) stays and is handled under 7-B amendment 1 |
| T7-9 | A1 | Sends `employeeId`, `expectedMinor`, `throughNr` or a register in the body | Mis-attribution, a forged period | AC-Z.50 strict bodies. The server derives all of it (SA-5 point 8, §5 rule 8) |
| T7-10 | A1 | Turns `requireDrawerSession` off to take cash outside a session | Untracked cash | **No route** for the setting (host configuration only). `cashOutsideSessionsMinor` on the Z (AC-Z.33) |
| T7-11 | A1 who knows a manager PIN | Downloads the day summary | Figures (no PII: META/TOTAL/RETURN_KIND/TENDER/VAT/TRAINING/VOIDED rows, D-608) | Role `manager` from the `OperatorContext`, 403 otherwise. Signing in as the manager ends the cashier's session (one per register) and writes `staff.signed_in` with the manager's id |
| T7-12 | A1 | Replays a Z or close request | A double Z | Idempotency cache fingerprint includes SHA-256(token) (SA-5 point 3). The Z needs a closed drawer and a new period, so a replay is `replayed` or refused |
| T7-13 | A5 | Exfiltrates the download via a cross-origin read | Figures | No CORS. `Content-Disposition: attachment`. `Cache-Control: no-store` (§5 rule 10). Bearer from page memory, not a cookie, so no ambient credential |

**Binding conditions for PLAN, if the answer is A or B** (they become the reviewer's checklist, alongside
PLAN-AUTH-UNITS §5/§8):
1. The routes merge only after U-A7b is on `main`. Every new route sits behind the bearer resolve.
2. The route-table test pins the new list exactly, and still no correction/refund/void/discount route (D-107, D-581).
3. No route returns `expectedMinor` or `varianceMinor` except the `submitCount` response, and only after the count.
4. No route reads or writes `requireDrawerSession` or the standard float.
5. The download route checks `role === 'manager'` from the resolved `OperatorContext`, server-side, before any figure
   is computed. It serves `text/csv; charset=utf-8` with `Content-Disposition: attachment`, and AC-Z.52's no-sending
   import scan covers its module.
6. Under 7-B = B or C: the close/Z routes use AUTH-DESIGN §4.2a shape 1 (manager tile + PIN in the same request,
   through `verifyEmployeePin` and the U-A2c throttle). There is no approval token.
7. Real-browser smoke (D-388) before READY.

**Residual the human accepts with A.** R-5 widened in scope, not in kind. Any local OS process that obtains a live
operator token can write day-end events in that operator's name for up to 60 s idle. A manager PIN learned by staff
opens the download (figures only).

**Future, not asked now (from item 6 RESEARCH, D-640).** A **stored** till database (so that drawer sessions, Zs and
open orders survive a power cut) is a new S-1 under D-421. On the in-memory dev till, Z numbering restarts at every
boot. That is acceptable for dev, but it means no persistent statutory record exists. It will be prepared with item 13
(or earlier, if PLAN needs it), together with on-device key custody (S-2, TM-F6).

**What changes in THREAT-MODEL.md:** TB-1's crossing list (proposed) and abuse case AC-25 (proposed).
**INVENTORY.md:** planned route rows, the `requireDrawerSession` / standard-float host settings, and the download route.

**Review:** coordinator review 2026-10-31 (`review-s1-asks.md`): **SEND**; nits ("sale routes (9 today)", throwaway dev signing key in the D-421 conditions) applied 2026-10-31.

---

## Measured length (characters inside each message block)

Measured with `awk` over this file at commit time; recorded in D-669. Both are under 4 000.

| Message | Characters |
|---|---|
| 7-B (grant) | 3 480 (after review fixes; 3 282 at first commit, as in D-669) |
| 7-A (routes) | 2 951 (after review nits; 2 916 at first commit) |
