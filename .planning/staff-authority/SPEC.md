# SPEC — item 5, steps 1–2: employee master data and sale attribution

**Lane** `staff` · **Status** draft for one reviewer check · **Plan** `PLAN.md` (same folder) ·
**Brief** `.planning/lanes/staff/BRIEF.md` · discovery+spec merged per `_COMMON.md` Build bias.
Step 3 (PIN and authority) is **out of scope here**. It gets its own RESEARCH+PLAN and goes to the human (S-1).

## 1. Outcome and trace

- **Objective O2 (compliance-true day), KR2.1 / KR2.3.** A SAF-T file must contain `company/employees`
  (M `1..U`), and each `employee` needs `empID`, `dateOfEntry`, `timeOfEntry`, `firstName` and `surName`
  (all M, XSD v1.0.4 :247-273). Today the schema cannot produce four of these (F-6), so no export can
  be valid. This item makes the data **exist**. Lane `saft` (S-U-5) changes the export so it reads the data.
- **Every finalised sale is attributed to a real, active employee of the same company.** Today
  `employeeId` is optional and never checked against the signed `empId`. A sale can carry another
  company's employee, or an `empId` that names nobody. Attribution is a *recorded claim made by the
  caller*. It is **never** an authenticated identity until step 3 lands.
- **Measure:** no number moves here on its own. This is an enabler: it is necessary for KR2.1's validation
  run (it closes F-6 at the schema level) and it unblocks items 6 and 7. State it that way and do not
  overclaim.

## 2. Definitions (decided, see PLAN §Decisions)

- **Entry** (`dateOfEntry`/`timeOfEntry`) = the moment the employee record was registered in this POS:
  `employee.created_at`, which the DB stamps with `now()` on insert. Item 16 renders it as a Copenhagen
  date and time. This matches the article precedent (J-30). No separate columns are added.
- **Role** ∈ `staff` | `manager`, and the default is `staff`. In this item `manager` is **a label only**.
  Nothing checks it and nothing authenticates it.
- **Deactivated** = `deactivated_at IS NOT NULL`. The application never deletes an employee row (see §5).

## 3. Acceptance criteria

| AC | Criterion | Unit | Proof |
|---|---|---|---|
| AC-1 | `employee` gains `first_name` (NOT NULL, 1..50 chars), `sur_name` (NOT NULL, 1..100), `role` (NOT NULL, default `'staff'`, CHECK `staff`/`manager`) and `deactivated_at` (timestamptz, nullable). `created_at` is unchanged and remains the entry instant. The migration is idempotent and byte-identical on PGlite and PG17. | S-U1a | DB |
| AC-2 | On a migrated DB, inserting an employee without `first_name`/`sur_name`, or with an empty one, or with a 51-character `first_name`, or with `role='owner'`, is refused by the database. | S-U1a | DB |
| AC-3 | `pos_app` holds on `employee` exactly `SELECT, INSERT` plus column-level `UPDATE (first_name, sur_name, role, deactivated_at)`. An `UPDATE … SET emp_id`, `company_id`, `created_at` or `name` as `pos_app` is refused. Pinned by the `PRIVILEGE_MATRIX` entry and a role-separation case. | S-U1a | DB (PG leg — **PG17-unproven** while D-224 lasts) |
| AC-4 | The F-6 schema-defect probe and its §5.1 row are removed together. SAFT-SUFFICIENCY F-6 is reworded from a schema defect to an export gap ("`production-master-data.ts` does not read `employee` yet — lane saft S-U-5"). The suite is green. `src/export/**` is **not** touched. | S-U1a | Test |
| AC-5 | `createEmployee` stores a validated record and returns it. `empId` must be field-safe, 1..36 characters and unique per company (a duplicate gives `emp-id-taken`). Names are NFC-normalised and trimmed. Each name must be non-empty, within its length limit and free of control characters. An unknown `companyId` gives `company-not-found`. | S-U1b | DB |
| AC-6 | `updateEmployee` changes only `firstName`, `surName` and `role`, with the same validation. It refuses a deactivated employee (`employee-deactivated`). `empId` is immutable: there is no parameter for it. | S-U1b | DB |
| AC-7 | `deactivateEmployee` sets `deactivated_at` once. A repeat call is a no-op that returns the original timestamp. The row is never deleted. | S-U1b | DB |
| AC-8 | Tenant isolation (C5): every function takes `companyId`. Get, update or deactivate with company B's id on company A's employee gives `employee-not-found` (null for `get`) and reveals nothing. `listEmployees(companyId)` returns only that company's rows, ordered by `emp_id`, and excludes deactivated rows unless `includeDeactivated: true` is passed. | S-U1b | DB |
| AC-9 | `src/staff/**` imports nothing from `src/core/**`, `src/export/**`, `src/catalogue/**` or `apps/**`, and nothing under `src/core/**` or `src/export/**` imports `src/staff/**`. There is no route, HTTP, IPC, CLI or UI. A boundary test checks both. | S-U1b | Test |
| AC-10 | `finaliseSale` and `recordCorrection` **require** `employeeId`. Missing or null input is refused at ingress (`employee-required`) before any connection is used. | S-U2 | DB |
| AC-11 | Inside the transaction, after the idempotency lookup (I-4) and **before** allocation, the employee row must exist in `companyId` (otherwise `employee-not-found`, with no hint that it exists in another company), must be active (otherwise `employee-deactivated`), and its `emp_id` must equal the signed `empId` (otherwise `emp-id-mismatch`). A refusal burns no number: the counter is unchanged afterwards. | S-U2 | DB |
| AC-12 | Retrying an already-recorded `eventId` after its employee was deactivated still returns the recorded result (`replayed: true`). Journal replay (`src/core/replay.ts`) does **not** re-check active status. History is not re-judged. | S-U2 | DB |
| AC-13 | Payment `empId`s are **not** validated in this item. The existing export `DANGLING_POINTER` check remains the backstop, and the limitation is written into CONTRACT. | S-U2 | Doc |
| AC-14 | No fixture, seed or test contains a real person's name. Names are visibly synthetic (e.g. `Test`/`Medarbejder-1002`). | all | Review |

## 4. Non-goals

PIN, login, sessions, or any authenticated identity · checking `role` · a till or admin UI that picks or
edits employees · any route to `recordCorrection`, voids, refunds or discounts (D-107 stands) · reading
`employee` in `src/export` (saft S-U-5) · a DB constraint that makes `journal_event.employee_id` NOT NULL
(F-7 stays open: system events have no operator) · validating payment `empId` · reactivation · GDPR erasure
or anonymisation · per-location staff · SAF-T `employeeRole` mapping (saft's).
*Added 2026-11-01 (D-915):* · the employee's **display name on the paper receipt**. The receipt identifies the
seller by employee **number** (`Ekspedient: <empId>`, `src/receipt/render.ts:1326`). No receipt obligation in
`.planning/danish-compliance-research/FIELD-CONTRACT.md` (R-01…R-10) requires an employee identifier on a kassebon,
and the per-employee record the law does require is in the journal (J-07, J-25). A name would put staff personal data
on a paper slip handed to every guest.

## 5. Stop-list notes

- **S-3 (real people).** Employee names are personal data. Nothing in this item creates a real record,
  and there is no seed. The first real record, and the first export carrying real names, waits on the human's S-3 (D-196).
- **S-5 (law, for the human / the Danish advisor) — written, not decided.** *When employment ends, how
  long must `first_name`/`sur_name` be kept, and may or must they then be erased or pseudonymised? The
  journal and SAF-T exports reference `empID` for the bogføringsloven retention period (5 years), and
  GDPR art. 5(1)(e)/17 pull the other way.* **Built minimum:** no deletion path. There is no DELETE
  grant, the FK from `journal_event` already blocks deleting attributed rows, and deactivation keeps
  the record. Any erasure needs a later unit that the answer authorises.
- **S-1 boundary.** `manager` grants nothing. Attribution is caller-asserted. Exposing `createEmployee`,
  `updateEmployee` (role change), or `finaliseSale` with a chosen `employeeId` through any route before
  step 3 is approved is an S-1 stop.
