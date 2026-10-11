# PLAN — item 5, steps 1–2 (S-U1a, S-U1b, S-U2)

**Owner** tech-lead (lane `staff`) · **Input** `SPEC.md` · research+plan merged (Build bias); facts below
were verified against the tree at `ae2360f`. Step 3 (PIN/authority) is a separate RESEARCH+PLAN.

## 0. Facts this plan builds on (verified)

- `employee` (`0001`:66): `id uuid PK`, `company_id → company`, `emp_id text 1..36` + field-safe CHECK
  `employee_emp_id_field_safe_chk` (`0002`:374), `name text NULL`, `created_at timestamptz NOT NULL
  DEFAULT now()`, `UNIQUE (company_id, emp_id)`. No code `UPDATE`s it; `src/export` reads only `emp_id` (`read.ts`:125, :293), never a name (D-201).
- `0004`:33 grants `pos_app` table-level `SELECT, INSERT, UPDATE` on `employee`; `PRIVILEGE_MATRIX`
  (`tests/db/role-separation.test.ts`:62) has `employee: MASTER`. The matrix type already supports
  `updateColumns`.
- `journal_event.employee_id uuid NULL → employee(id)`. `FinaliseSaleInput.employeeId?: string | null`
  (`src/core/finalise.ts`:634) is only uuid-checked (:1247); `RecordCorrectionInput.employeeId?`
  (`src/core/correction.ts`:182) passes through to the same `accept()`/`recordOn` path. Signed `empId`
  is separate and required. I-4 idempotency (:1612) precedes I-5 `readRegisterContext` (:1616), which
  precedes `allocate`.
- Every finalise fixture already passes `employeeId` with a matching `empId` (`'1002'`), **except**
  `tests/acceptance/replay.test.ts` (sales with `empId: '1003'` on register B) and `tests/export/read.test.ts`
  (`OTHER-EMP`) — check each against its fixture's `employee` row.
- 13 test sites `INSERT INTO employee (id, company_id, emp_id …)` (grep `INSERT INTO employee` under
  `tests/`): all must add `first_name, sur_name` once those are NOT NULL.
- SAF-T: `firstName` String50, `surName` String100 (`src/export/xml.ts`:208). F-6 probe
  `f6-employee-missing-children` (`tests/compliance/saft-sufficiency.test.ts`:537) is "none of the four
  columns exist" — adding `first_name` flips it.

## 1. Units

| Unit | Concern | Depends on | Est. lines | Schema? |
|---|---|---|---|---|
| **S-U1a** | `0009` migration + grants + R-2 drag + fixtures | `main` | ~300 (≈60 SQL, ≈90 tests, ≈150 docs/fixtures) | yes |
| **S-U1b** | `src/staff/` in-process API + `tests/staff/` | S-U1a head | ~500 | no |
| **S-U2** | attribution checks in the finalise path | S-U1a head (needs `deactivated_at`); not S-U1b | ~350 | no (contract bump) |

S-U1a is split from S-U1b so saft S-U-5 can start on the columns as soon as S-U1a merges. S-U1b and S-U2
can be built in parallel from S-U1a's head (they share no files). Tell the driver when S-U1a is READY.

---

## 2. S-U1a — employee columns, grants, drag-along

**Files:** `db/migrations/0009_employee_master_data.sql` (new) · `tests/db/migrate.test.ts` ·
`tests/db/role-separation.test.ts` · `tests/db/employee-master-data.test.ts` (new; finds the file by
suffix `_employee_master_data.sql`, never by number) · `tests/compliance/saft-sufficiency.test.ts` ·
`docs/SAFT-SUFFICIENCY.md` · `docs/ERD.md` · `docs/CONTRACT.md` + `src/contract/types.ts`
(`CONTRACT_VERSION` minor) · the 13 `INSERT INTO employee` test sites.

### 2.1 Migration sketch (frozen in substance; comments free)

```sql
-- 0009_employee_master_data.sql — item 5 S-U1a. NUMBERED AT MERGE (R-2). Renumber sites: file name +
-- header line 1; migrate.test (both applied lists + count); role-separation 7d count + the matrix
-- comment; ERD (header "checked against", §7, Provenance, employee annotations); CONTRACT ("In code"
-- list, §3 employee row, changelog). Re-grep; do not trust this list alone.
-- Additive; no row written; no journal table touched. `created_at` IS the SAF-T entry instant (D-45x).
-- A database already holding employee rows refuses (NOT NULL without default) — no backfill: a
-- fabricated name is a fabricated fact. No real deployment holds employee rows (S-3, D-196).

ALTER TABLE employee ADD COLUMN IF NOT EXISTS first_name text NOT NULL
    CHECK (char_length(first_name) BETWEEN 1 AND 50);
ALTER TABLE employee ADD COLUMN IF NOT EXISTS sur_name text NOT NULL
    CHECK (char_length(sur_name) BETWEEN 1 AND 100);
ALTER TABLE employee ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'staff'
    CHECK (role IN ('staff', 'manager'));
ALTER TABLE employee ADD COLUMN IF NOT EXISTS deactivated_at timestamptz;
-- `name` (0001) is left in place, DEPRECATED: never written by src/staff, never UPDATE-able by pos_app.

DO $grants$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN
        RAISE NOTICE '0009 employee grants: role pos_owner absent (PGlite, D-186): none applied';
        RETURN;
    END IF;
    REVOKE UPDATE ON employee FROM pos_app;   -- table-level UPDATE from 0004 narrowed (also drops column UPDATEs)
    GRANT UPDATE (first_name, sur_name, role, deactivated_at) ON employee TO pos_app;
END
$grants$;
```

Coder checks, and escalates to tech-lead if false: (a) `applyAlters` in saft-sufficiency models
`ADD COLUMN IF NOT EXISTS … NOT NULL CHECK (…)` (0007 is the precedent); (b) no test seeds `employee`
at an *earlier* version and then migrates through `0009` (`tests/db/migration-0002.test.ts` seeds at
0001 — confirm it stops at 0002).

### 2.2 ACs → tests

- AC-1/AC-2 → `employee-master-data.test.ts` on migrated PGlite: columns, NOT NULL, the four CHECK refusals
  (`''`, 51-char first name, 101-char surname, `role='owner'`), `role` default `staff`, apply-twice no-op,
  and "migrating a DB that already holds an employee row refuses" (seed at 0008, apply 0009 → throws,
  version not recorded).
- AC-3 → `PRIVILEGE_MATRIX.employee = { table: ['SELECT','INSERT'], updateColumns: ['first_name','sur_name','role','deactivated_at'] }`
  plus a 7c-style case: as `pos_app`, `UPDATE employee SET emp_id`/`company_id`/`created_at`/`name`
  refused (`42501`), `SET first_name` accepted. PG leg — **PG17-unproven** under R-4a.
- AC-4 → delete the `f6` probe function and its §5.1 row together; reword F-6 (keep the ID — `src/export/types.ts`
  uses gap code `'F-6'`) and §6.1 row 11; suite green.
- Fixtures: each `INSERT INTO employee` adds `first_name, sur_name` with synthetic values
  (`'Test'`, `'Medarbejder-<emp_id>'`). No other fixture change.

### 2.3 DoR (asserted by tech-lead here; verified before assignment)
SPEC ACs testable ✔ · no integration risk needing a spike (pure schema; PGlite runs locally) ✔ ·
contract stub = §2.1 SQL + matrix entry above ✔ · `main` has no other open `employee` migration (saft
D-196 defers to us) ✔.

### 2.4 Verifier smoke (real DB, not tests)
`tsx` scratch script: `createPGliteDriver()` on a fresh **file-backed** dir → `migrate()` → list
`schema_migrations` (0009 present) → `\d`-equivalent via `information_schema.columns` for `employee` →
insert a valid row (synthetic names) → attempt the four invalid inserts and print each SQLSTATE → re-run
`migrate()` (no-op) → second DB: migrate through 0008, insert an employee, apply 0009 → refusal printed.
State "PG17-unproven" for AC-3.

---

## 3. S-U1b — `src/staff/` in-process API

**Files:** `src/staff/index.ts` (barrel, named exports only) · `src/staff/employees.ts` ·
`src/staff/errors.ts` · `tests/staff/employees.test.ts` · `tests/staff/import-boundary.test.ts`.
No contract bump (module API frozen here, like catalogue's).

### 3.1 Frozen contract

```ts
import type { Db } from '../db/port';

export type EmployeeRole = 'staff' | 'manager';      // 'manager' is a label only until step 3

export interface Employee {
  readonly id: string;              // uuid, minted by createEmployee (randomUUID)
  readonly companyId: string;
  readonly empId: string;           // SAF-T empID, signed into every sale; immutable
  readonly firstName: string;
  readonly surName: string;
  readonly role: EmployeeRole;
  readonly createdAt: Date;         // the SAF-T dateOfEntry/timeOfEntry instant (DB now())
  readonly deactivatedAt: Date | null;
}

export interface CreateEmployeeInput {
  readonly companyId: string;
  readonly empId: string;
  readonly firstName: string;
  readonly surName: string;
  readonly role?: EmployeeRole;     // default 'staff'
}
export interface UpdateEmployeeInput {
  readonly firstName?: string;
  readonly surName?: string;
  readonly role?: EmployeeRole;
}

export function createEmployee(db: Db, input: CreateEmployeeInput): Promise<Employee>;
export function updateEmployee(db: Db, companyId: string, id: string, patch: UpdateEmployeeInput): Promise<Employee>;
export function deactivateEmployee(db: Db, companyId: string, id: string): Promise<Employee>;
export function getEmployee(db: Db, companyId: string, id: string): Promise<Employee | null>;
export function listEmployees(db: Db, companyId: string, opts?: { readonly includeDeactivated?: boolean }): Promise<readonly Employee[]>;

export type StaffErrorCode =
  | 'invalid-uuid' | 'company-not-found' | 'employee-not-found' | 'employee-deactivated'
  | 'emp-id-invalid' | 'emp-id-taken' | 'name-invalid' | 'role-invalid' | 'empty-patch';
export class StaffError extends Error {
  constructor(readonly code: StaffErrorCode, readonly field: string, detail: string);
}
```

Rules: names → `normalize('NFC')`, trim; refuse empty, over-length (50/100 chars), or any C0/C1 control
character (`name-invalid`). `empId` field-safety has **one** source of truth, the DB CHECK
`employee_emp_id_field_safe_chk`: map SQLSTATE `23514` on that constraint → `emp-id-invalid`, `23505` on
the unique → `emp-id-taken`, `23503` on `company_id` → `company-not-found`. If the PGlite driver does not
surface the constraint name, pre-check in TS with a parity test against the DB, and say so in the PR.
`created_at` is never supplied. `update`/`deactivate` filter `WHERE id = $1 AND company_id = $2`;
`deactivate` is `SET deactivated_at = now() … AND deactivated_at IS NULL`, then re-reads (idempotent).
Every statement is a single row, so no explicit transaction is needed. No `DELETE` statement exists in `src/staff`.

### 3.2 Tests
AC-5…AC-8 on migrated PGlite; two companies; NFC (`'é'` stored as `'é'`); a cross-tenant matrix for
get/update/deactivate; list ordering and deactivated filter; idempotent deactivate keeps the first stamp.
AC-9 boundary test: scan imports (both directions) and assert that `src/staff` has no `http`/`node:net` import.
A grep-style test checks that no `tests/staff` fixture name matches a non-synthetic pattern (names come
from one `SYNTHETIC` helper).

### 3.3 DoR
S-U1a head available ✔ · contract above frozen ✔ · no integration risk ✔.

### 3.4 Verifier smoke
Scratch `tsx` script against a file-backed PGlite DB migrated through 0009: create two companies'
employees through the barrel; print `listEmployees` for each; update a name; deactivate twice (same
stamp); try cross-tenant update (prints `employee-not-found`); try duplicate `empId` and `' 1002'`
(prints codes); `SELECT` the raw rows to show nothing else changed and `name` is NULL.

---

### 2.5 Review amendments (plan review, one round — D-463…D-466)

- **Immutability trigger (D-463).** `0009` also adds `BEFORE UPDATE` trigger `employee_immutable_columns`
  (`ENABLE ALWAYS`, like `0003`) refusing any change to `id`, `company_id`, `emp_id`, `created_at`, `name`,
  and any change to `deactivated_at` once it is non-NULL (one-way: NULL → instant only). It holds on PGlite
  too, **but** a PGlite superuser can drop it (D-186): CONTRACT/AC-3 wording says "refused to `pos_app` on
  Postgres by privilege; on a PGlite till by trigger only, bypassable by the superuser". New ACs: AC-1
  gains "UPDATE of emp_id/created_at refused on PGlite (trigger)", "deactivated_at cannot be cleared or moved".
- **Grants guard (D-464).** The `$grants$` block raises if `pos_owner` exists but `pos_app` does not (as
  `0005`:206).
- **Active check is at commit time (D-465)** — see D-465 for the offline reasoning.
- **Error order (D-466).** `employee-required` is raised before `assertUuid`'s generic missing-value error;
  `finalise-ingress.test.ts`:380's expected code is updated deliberately, not incidentally.

## 4. S-U2 — sale attribution in the finalise path

**Files:** `src/core/finalise.ts` (ingress + I-5) · `src/core/correction.ts` (type only) ·
`docs/CONTRACT.md` (§7.4 order, §7.8 refusals, new limitation note, changelog) · `src/contract/types.ts`
(`CONTRACT_VERSION` minor, numbered at merge) · `tests/core/finalise-attribution.test.ts` (new) ·
`tests/core/finalise-order.test.ts` / `correction-order.test.ts` (pinned SQL sequence) · fixtures that need
a matching employee row (`tests/acceptance/replay.test.ts`: employee `'1003'` already exists at :979 — the `empId:'1003'` specs (:270, 315, 360, 479, 503) spread `aSale()` (:592) and so carry `ID.employee` (emp_id 1002); map each spec's `empId` to its row's `employeeId`, do **not** add a row; `tests/export/read.test.ts`
checks `OTHER-EMP`). `src/core` must **not** import `src/staff` — the check is SQL inside the transaction.

### 4.1 Frozen contract delta

```ts
// FinaliseSaleInput and RecordCorrectionInput — BREAKS CALLERS (type-level), minor bump at merge:
readonly employeeId: string;   // was `?: string | null`. employee.id of the employee the CALLER asserts
                               // rang up the sale. Not authenticated (step 3). Must match `empId`.
readonly empId: string;        // unchanged: signed SAF-T empID; must equal that employee's emp_id.

// New FinaliseError codes (field in parentheses):
// 'employee-required' (employeeId)   — ingress, I-2, before any connection
// 'employee-not-found' (employeeId)  — I-5: no row with this id IN companyId (cross-tenant looks identical)
// 'employee-deactivated' (employeeId)— I-5
// 'emp-id-mismatch' (empId)          — I-5: empId !== employee.emp_id; message names neither value
```

Placement: fold the lookup into I-5. The preferred form is one statement next to `readRegisterContext`
(`SELECT emp_id, deactivated_at FROM employee WHERE id = $1 AND company_id = $2`), placed after I-4 and
before `allocate`. Do not take a row lock: `FOR SHARE` needs an UPDATE privilege that `pos_app` should
not use for this, and a sale racing a deactivation is benign. `replayRecorded` (I-4) and
`src/core/replay.ts` are unchanged.

### 4.2 Tests (`finalise-attribution.test.ts`, migrated PGlite)
Missing/null `employeeId` → `employee-required`, no connection used (spy) · other company's employee →
`employee-not-found`, counter unchanged · deactivated → `employee-deactivated`, counter unchanged ·
`empId` ≠ row → `emp-id-mismatch` · happy path: `journal_event.employee_id` = the id ·
deactivate-then-retry same `eventId` → `replayed: true` · correction by a deactivated employee refused
the same way · uppercase uuid still matches (existing `finalise.test.ts`:526 stays green) · existing suites green.

### 4.3 DoR
S-U1a merged into the S-U2 branch ✔ · contract delta frozen above ✔ · the frozen finalise order
(CONTRACT §7.4, J-10) changes **only** by an added read in I-5. Tech-lead approves that here; the reviewer
confirms that no write moved ✔ · checkout lane told (§6) before merge ✔.

### 4.4 Verifier smoke
Scratch script, file-backed PGlite through 0009, dev signing key as the existing `finalise-fixture` does:
create a company, register and two employees through `src/staff`; finalise one sale with employee A
(print `journal_event.employee_id`, `journal_transaction.emp_id`, `nr`); deactivate A; finalise a new
sale as A → `employee-deactivated` and print `consecutive_number_counter` unchanged; retry the first
eventId → `replayed: true`; finalise as company B's employee → `employee-not-found`.

---

## 5. R-2 drag-along (per schema/contract unit)

| Site | S-U1a | S-U2 |
|---|---|---|
| `tests/db/migrate.test.ts` — both applied lists, `count`, version assertion (~:641); `EXPECTED_TABLES` unchanged | ✔ | — |
| `tests/db/role-separation.test.ts` — `PRIVILEGE_MATRIX.employee`, 7d `schema_migrations` count, refusal case | ✔ | — |
| `docs/ERD.md` — names `0009` (field-contract test ~:580), new columns, `name` deprecated, :502 F-6 line | ✔ | — |
| `docs/CONTRACT.md` header + changelog + "In code" list + §3 employee row; **§ numbers at merge** | ✔ | ✔ (§7.4, §7.8, limitation) |
| `src/contract/types.ts` `CONTRACT_VERSION` (minor, at merge) | ✔ | ✔ |
| `tests/compliance/saft-sufficiency.test.ts` + `docs/SAFT-SUFFICIENCY.md` (F-6 probe, §5.1 row, F-6 text, §6.1 row 11) | ✔ | — |
| 13 `INSERT INTO employee` test sites | ✔ | — |
| `.github/workflows/*` | — | — |

Two minor contract bumps (S-U1a, S-U2), each numbered at merge on the then-current `main`.

## 6. For lane `checkout` (relay via STATUS)

1. Once S-U2 merges, `finaliseSale` **requires** `employeeId` (an `employee.id` uuid) and an `empId`
   equal to that employee's `emp_id`. The employee must be active and belong to the same company. If
   not, the call is refused with `employee-required`, `employee-not-found`, `employee-deactivated` or
   `emp-id-mismatch`, before a number is drawn.
2. Give your checkout service an explicit in-process parameter `employeeId: string` and resolve `empId`
   with `getEmployee(db, companyId, employeeId)` from `src/staff` (S-U1b). Alternatively, take both values
   from the caller. **Do not** pick the employee in a till UI, from a request body, or from a default
   "first employee" lookup. Until step 3 is approved, it comes from tests and fixtures only, and nothing
   may present it as a logged-in user.
3. Fixtures: add `first_name, sur_name` to any `INSERT INTO employee` (NOT NULL after S-U1a), using
   synthetic names only.
4. Payment `empId`s are not validated (SPEC AC-13). Use the sale's employee for tenders unless your spec
   says otherwise.

## 7. Decisions to log (D-450+)

| # | What | Why | Alternative not taken | Reversal cost | Confidence |
|---|---|---|---|---|---|
| 1 | SAF-T `dateOfEntry`/`timeOfEntry` = Copenhagen rendering of `employee.created_at` (DB `now()` at insert). No new columns | Record registration in this POS is what the field asks for, and it matches the article precedent (J-30). A second timestamp would only drift | `date_of_entry`/`time_of_entry` columns; or employment start date (that is HR data, not SAF-T's meaning) | low (add a column later) | med-high (advisor may read "entry" as hire date: add to S5 list) |
| 2 | `first_name`/`sur_name` NOT NULL with no default. The migration refuses a DB already holding employee rows | A mandatory SAF-T element cannot come from a nullable column (§5.2 rule), and a backfilled name is fabricated. No real deployment has employees | Nullable columns plus a §5.2 register entry; or a placeholder backfill | medium (relaxing to nullable later is easy; the reverse is not) | high |
| 3 | `role text CHECK IN ('staff','manager') DEFAULT 'staff'`; `manager` grants nothing until step 3 | It is the minimum the step-3 design needs to gate on, and defaulting to least privilege is safe | Role table; or more roles (shift lead, owner) | low | high |
| 4 | Deactivation = `deactivated_at timestamptz`; no DELETE path, no reactivation yet | Attributed rows are FK-pinned anyway, bookkeeping retention applies, and GDPR erasure is S-5 | Boolean `active`; or allowing hard delete of never-attributed rows | low | high |
| 5 | Keep `employee.name`, deprecated: never written and not UPDATE-able by `pos_app` | Dropping it drags tests/ERD for no gain, and two test fixtures still insert it | Drop it; or migrate it into `first_name` (splitting a name is guesswork) | low | high |
| 6 | Narrow `pos_app` UPDATE on `employee` to `(first_name, sur_name, role, deactivated_at)` | `emp_id` is signed and projections key on it, and `created_at` is the SAF-T entry instant. Neither may change | Keep table-level UPDATE | low | high |
| 7 | `empId` is caller-supplied (an owner's staff number), unique per company, immutable, and never reused | It is meaningful to staff and on receipts, fixtures already use it, and `UNIQUE` covers deactivated rows | System-minted like `art_id` | medium after real data | med |
| 8 | Split S-U1 into S-U1a (schema) and S-U1b (API) | It unblocks saft S-U-5 sooner and keeps each unit at or below about 600 lines | One unit | none | high |
| 9 | `employeeId` becomes **required** on `finaliseSale`/`recordCorrection`. Validation is in I-5 (company, active, `emp_id` = `empId`), after idempotency and before allocation | "Every sale attributed" (ROADMAP item 5). Refusals burn no number, and a retry of a recorded sale never re-judges history | Optional plus validate-if-present; or derive `empId` from `employeeId` (changes the signed-input shape for 110 call sites) | low-med (type-level break already paid) | high |
| 10 | No DB constraint making `journal_event.employee_id` NOT NULL for sales; F-7 stays open | System events have no operator (F-7 is item 16/7's call), and the app-level requirement covers sales | `CHECK (event_type <> 'sale.finalised' OR employee_id IS NOT NULL)` on a journal table | low | med |
| 11 | Payment `empId`s are not validated in this item | It keeps S-U2 small. The export's `DANGLING_POINTER` already refuses an unknown `empID` | Validate every tender's `empId` (fixture churn) | low | med |
| 12 | No row lock on the employee during finalise | `FOR SHARE` needs UPDATE privilege, and a sale racing a deactivation is harmless | `SELECT … FOR SHARE` | low | high |
| 13 | S-5 question written, not decided: retention or erasure of former employees' names vs bogføringsloven retention | It is legal interpretation with liability (S-5). The built minimum is "never delete" | Deciding a retention period | — | — |
