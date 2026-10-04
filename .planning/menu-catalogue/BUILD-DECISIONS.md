# BUILD-DECISIONS — item 3 build-phase judgement calls awaiting decision IDs

> **2026-10-04:** driver granted D-350…D-399. DC-1…DC-23 are re-recorded in `DECISIONS.md` as
> **D-350…D-372** (DC-n → D-(349+n)). New lane decisions go straight to `DECISIONS.md`; this file is
> kept unchanged below as provenance.

The lane's reserved range D-140…D-169 is exhausted (D-169 used by U-C1). Until the driver grants an
extension block, build-phase judgement calls are recorded here as **DC-n** with the same fields as
`DECISIONS.md`. When IDs arrive, each DC is appended to `DECISIONS.md` as a new D-entry citing its DC
number; this file is then kept as the provenance trail, not edited.

## DC-1 · U-C3 lifecycle rules PLAN left silent (attach/detach/restore/list)
- **Decision:** attaching an archived group, attaching to an archived product, and adding an option
  to an archived group → `PARENT_ARCHIVED`; detaching a non-active link → `NOT_FOUND`; the active set
  for `reorderProductModifierGroups` = link active AND group active; restored options go last;
  archive/restore are idempotent no-ops; `listModifierGroups` returns groups in creation order (no
  `sort_order` column), each with all options (active in order, then archived), `includeArchived`
  applies to groups only.
- **Why:** by analogy with AC-2 (`PARENT_ARCHIVED` into an archived category) and D-165 (re-attach at
  the end). **Alternative:** silently allow and filter at till view — hides owner mistakes.
- **Reversal cost:** low (service logic only, no schema). **Confidence:** high.

## DC-2 · U-C3 input validation: delta ceiling, non-uuid ids, int4 rules, validator order
- **Decision:** option deltas > 999 999 999 øre → `INVALID_PRICE` (same 7-integer-digit ceiling as
  `parseDanishPrice`); non-uuid ids → `NOT_FOUND` / `REORDER_MISMATCH` before reaching the DB (so
  Postgres' uuid cast error cannot distinguish them — no existence leak); rule min/max must be int4
  integers else `INVALID_RULE`; `validateModifierSelection` reports the first failure in the order
  unknown → duplicate → below-min → above-max.
- **Why:** matches the existing parser ceiling and the D-167 no-leak rule. **Alternative:** let the DB
  error surface — leaks and is engine-dependent. **To align at U-C4:** U-C2's variant-price ceiling.
- **Reversal cost:** low. **Confidence:** high.

## DC-3 · U-C3 lock order
- **Decision:** `setOptionDelta` locks the option row `FOR UPDATE` (PLAN); option add/archive/restore/
  reorder lock the **group** row first (group → option); product-group attach/detach/reorder lock the
  product row, and attach also locks the group row (closing the archive-vs-attach race found at
  hand-back).
- **Why:** concurrent archives must not both pass the min check; consistent order avoids deadlock.
- **Reversal cost:** low. **Confidence:** medium-high — concurrency is real only on the Postgres CI leg.

## DC-4 · U-C2 archive/restore semantics: product archive cascades; no archive-reason provenance
- **Decision:** `archiveProduct` archives the product and its active variants; `restoreProduct`
  restores every *eligible* variant (AC-3). Consequence accepted: a variant the owner archived on its
  own comes back when its product (or axis value) is restored — the schema keeps no archive reason.
  Restore under an archived product → `PARENT_ARCHIVED`. Archive/restore idempotent; restored rows go
  last; archiving re-packs active `sort_order` to 0..n-1; variant order recomputed after structural
  changes (active first, axis-value order). Unknown company → `NOT_FOUND`.
- **Why:** an exact "undo" needs a cascade-provenance column (schema change in a frozen unit) for a
  rare path; the owner can re-archive the variant in one action.
- **Alternative:** `archived_by_cascade` flag — revisit if the KR1.3 usability session shows owners
  hitting it. **Reversal cost:** low-medium (one column + service change, additive).
- **Confidence:** medium.

## DC-5 · Price ceiling aligned and duplicate axis-value names refused
- **Decision:** variant prices and option deltas share `parseDanishPrice`'s ceiling (≤ 999 999 999
  øre, else `INVALID_PRICE`); duplicate value names within an axis (normalised, case-insensitive,
  incl. archived) are refused with an existing error code.
- **Why:** one rule everywhere; two "M" values on one axis would be indistinguishable at the till.
- **Reversal cost:** low. **Confidence:** high.

## DC-6 · `normaliseName` rejects control characters (U-C1 file, fixed on U-C1)
- **Decision:** reject C0/C1 control characters (incl. NUL, CR, LF, TAB) with `INVALID_NAME`.
- **Why:** NUL produced a raw database error (SQL error text could reach the owner); newlines/tabs
  would flow into till descriptions and receipts. Spec (trim, NFC, length) was silent.
- **Alternative:** silently strip — hides input errors. **Reversal cost:** low. **Confidence:** high.

## DC-7 · U-C3 review follow-ups (amends DC-1, DC-3)
- **Decision:** `restoreModifierOption` in an archived group → `PARENT_ARCHIVED` (aligned with add);
  `detachModifierGroup` stays allowed on an archived product/group (cleanup must not trap the owner);
  attach locks the group `FOR SHARE` (blocks a concurrent archive, lets parallel attaches run); ids are
  lowercased after the uuid check. **For U-C4:** groups with no active options are dropped from the
  till view (`TillModifierGroup.options` is documented `>= 1`).
- **Why:** review APPROVE-WITH-NITS findings 4, 6, 7. **Reversal cost:** low. **Confidence:** high.

## DC-8 · U-C1 review: names follow the receipt's character rules; D-169 confirmed (amends DC-6)
- **Decision:** `normaliseName` rejects exactly the receipt renderer's `FORBIDDEN_CHARACTER` class
  (`\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}` + invisibles; copied, parity-tested — AC-17 forbids the
  import) with `INVALID_NAME`, and collapses internal whitespace runs to one space (render collapses
  them too, so admin text = bon text). **Tech-lead confirmation of D-169 (lane lead acting as
  tech-lead):** confirmed — P-D6 protects gapless statutory `nr`; the guard still fails on any identity
  column other than the two named `seq` columns and on any `CREATE SEQUENCE`/serial; `seq` is
  ordering-only.
- **Why:** without it, a name with a tab/ZWJ/bidi override is stored, then every sale of that variant
  is refused at the till (`finaliseSale` renders before append), and item 16's XML export breaks.
- **Not done (recorded for tech-lead):** no index on `catalogue_variant.axis_value_N_id` — catalogues
  are small; DDL frozen. **Reversal cost:** low. **Confidence:** high.

## DC-9 · U-C2 review: lock order, restore precision, surface notes (amends DC-4)
- **Decision:**
  - **Lock order (catalogue-wide):** company's active categories (by id) → category → product →
    variants (by id) → value; U-C3's product → group → option (DC-3/DC-7) nests under product. Never
    lock the `company` row `FOR UPDATE` (conflicts with FK `KEY SHARE`). `addAxis` locks the variants
    it extends and copies price/VAT from the locked rows (closes the lost-price-edit race).
  - **Restore precision (refines DC-4, no schema):** `restoreProduct`/`restoreAxisValue` restore only
    eligible variants with `archived_at >= parent.archived_at` — cascade archives share the parent's
    transaction `now()`; a variant the owner archived on its own beforehand stays archived.
  - **Surface notes:** `categories.ts` `@internal` helpers must NOT be re-exported by the U-C4 barrel;
    archived/superseded variants may still be repriced; `restoreProduct` into an archived category is
    allowed (create/move refused — AC-1); the `DYNAMIC_SET` scan rule is added; unknown company in
    `reorderCategories` → `NOT_FOUND`.
- **Why:** review REQUEST-CHANGES F1/F2/F4/F7. **Alternative to the timestamp rule:** a provenance
  column — schema change, not needed. **Reversal cost:** low. **Confidence:** medium-high (concurrency
  proven only on the Postgres CI leg).

## DC-10 · Names: forbidden characters are refused before trimming (U-C1 re-review nit)
- **Decision:** keep the renderer's order — forbidden-character check after NFC and before
  collapse/trim — so a pasted `"Latte\n"` is refused (`INVALID_NAME`), not silently trimmed.
- **Why:** exact parity with `render.ts text()` is simpler to prove; HTML text inputs strip newlines
  anyway. **Revisit** if U-C6's owner UI shows real pastes hitting it. **Watch:** the BMP parity test's
  CI duration (~65k `render()` calls); sample instead if it nears its 120 s timeout.
- **Reversal cost:** low. **Confidence:** medium-high.

## DC-11 · Restore precision across multiple archived parents; concurrent move retried (amends DC-9)
- **Decision:** on a parent restore, a variant that passes the `archived_at >= parent.archived_at`
  check but is still blocked by another archived parent is **re-stamped** with the current transaction
  time, so that other parent's later restore brings it back. A variant the owner archived on its own
  fails the `>=` check, is never re-stamped, and stays archived. A variant created by `addAxis` that
  extends an archived variant inherits that variant's `archived_at`. Timestamps compared in SQL
  (JS `Date` drops microseconds). On a concurrent product move (F2 re-check mismatch) the transaction
  is retried once; a second mismatch throws a plain developer error (no frozen code fits).
- **Why:** DC-9's rule alone stranded `a×d×f` forever when `d` and `f` were archived in sequence
  (caught by the F3(b) test). **Alternative:** provenance column (schema change) — still not needed.
- **Lock order as built:** company's active categories (+archived target) by id → categories by id →
  product → its variants/values by id → a lone variant (price/VAT setters); company row never locked.
- **Reversal cost:** low. **Confidence:** medium-high.

## DC-12 · Archive stamps made order-safe; rare-race leftovers accepted (amends DC-9, DC-11)
- **Decision:** `archiveProduct` / `archiveAxisValue` stamp the parent with
  `GREATEST(clock_timestamp(), max(child archived_at) + 1 ms)` and cascade children with that same
  value (set in SQL); re-stamps use the same rule. Correction to DC-9/DC-11's rationale: PGlite's clock
  has **millisecond** resolution and Postgres `now()` is transaction-*start* time, so the earlier
  `>=` rule could tie or invert (lock waits, one outer transaction) and resurrect an owner-archived
  variant. **Accepted, not fixed:** (R3) a second concurrent product move throws a plain developer
  error (no frozen code fits; needs two concurrent moves of the same product); (R4) two concurrent
  `createCategory` in an empty company can share `sort_order` 0 (ties allowed by PLAN §2.1).
- **Why:** U-C2 re-review R1 (measured on a PGlite probe). **Alternative:** document the clock
  assumption only — rejected, the fix is local and deterministic-testable.
- **Reversal cost:** low. **Confidence:** high.

## DC-13 · Catalogue privileges for `pos_app` (fail-closed grants, driver rule after U-O4-2)
- **Decision:** `0003_catalogue.sql` (→ `0005` at integration) ends with a `DO $grants$` block in the
  shape of o4's `0004_role_grants` (no-op when `pos_owner` is absent — PGlite/D-186). `pos_app` gets
  `SELECT, INSERT, UPDATE` on the 8 catalogue entity/link tables and **`SELECT, INSERT` only** on
  `catalogue_variant_price` / `catalogue_option_price`. No `DELETE` anywhere (archive-never-delete).
  `PRIVILEGE_MATRIX` entries follow once U-O4-2 is on `main` and merged in.
- **Why:** driver rule (fail-closed new tables). Insert-only history makes AC-8's append-only rule
  **DB-enforced for `pos_app`** (not for the owner/superuser — same qualifier as O-4/D-108; never call
  it "DB-protected" unqualified). Driver baseline was S/I/U on all; this is a tightening.
- **Not done:** column-level UPDATE excluding `art_id`/`art_group_id`/`company_id` (would DB-enforce
  AC-9 too) — considered; deferred to keep the matrix simple. Candidate follow-up.
- **§1 note:** this grants privileges, so it goes through the code-reviewer tripwire; it implements
  o4's human-gated role design (S-1/S-2 decided there), it doesn't create a new one.
- **Reversal cost:** low (a later migration can GRANT more). **Confidence:** high.

## DC-14 · Stamp for variants created already-archived (U-C2 R1 follow-up; completes DC-12)
- **Decision:** a variant that `addAxis`/`addAxisValue` creates archived because a *parent* (product or
  axis value) is archived is stamped `GREATEST(clock_timestamp(), product.archived_at, latest archived
  value stamp)`; an `addAxis` child of an **owner-archived** variant inherits that variant's stamp
  exactly (`'inherit'`). `archiveVariant` keeps `now()` — a lower stamp is the safe direction because
  every later parent stamp is `max(children) + 1 ms`.
- **Why:** a child created by a transaction that started before the parent's archive committed could
  otherwise sort below the parent and be skipped by its restore. Re-review (APPROVE) proved no path
  lifts an owner-archived variant to or above a parent's stamp.
- **Reversal cost:** low. **Confidence:** high.

## DC-15 · U-C1 absorbs main and renames its migration to `0005_catalogue.sql` (driver call, 2026-10-04)
- **Decision:** merge `origin/main` (e60a3da: o4 `0003_journal_immutability`, `0004_role_grants`,
  contract 1.8.0) into `lane/catalogue-u-c1`, `git mv` → `0005_catalogue.sql`, update every pin, add
  the 10 catalogue tables to `PRIVILEGE_MATRIX`; then propagate U-C1 into U-C2/U-C3.
  **Source: the driver's instruction 2026-10-04** (supersedes the 2026-10-01 "leave the renumber to the
  driver" — which was the **driver's** call, earlier mis-attributed in STATUS.md to the human).
- **Why:** facts changed — kept at `0003`, our grants would run *before* `0004_role_grants`' `REVOKE ALL
  ON ALL TABLES FROM pos_app` and be wiped; and the fail-closed `PRIVILEGE_MATRIX` test exists only on
  main, so only a merged branch can prove the grants on the Postgres leg.
- **If the classifier refuses the rename:** stop; it goes to the human. No workaround.
- **Reversal cost:** low (driver can still renumber at integration). **Confidence:** high.
- **ID note:** the lane's D-range is exhausted; driver asked for this "in your D-range" — recorded here
  as DC-15 pending an extension block (see STATUS *For the driver*).

## DC-16 · Column-level UPDATE for `pos_app` on catalogue entity tables (amends DC-13)
- **Decision:** replace table-level `UPDATE` on the 8 entity/link tables with column-level
  `GRANT UPDATE (<mutable columns>)`, derived from the U-C2/U-C3 service UPDATE statements; never `id`,
  `company_id`, `art_id`, `art_group_id`, `created_at` or immutable parent FKs. Add Postgres-only
  `42501` refusal tests for history UPDATE/DELETE and `art_id`/`company_id` rewrites.
- **Why:** U-C1 review (APPROVE) finding 1 — table-level UPDATE let `pos_app` move a root row to
  another tenant or rewrite an artID already referenced by sales; done now because the migration is
  not merged yet (a follow-up would need its own migration). Strengthens AC-9/AC-11 at the DB layer
  for `pos_app` only (owner/superuser/PGlite still can — same qualifier as D-108).
- **Alternative:** follow-up migration before item 4. **Reversal cost:** low (GRANT more later).
- **Confidence:** high; proven only once U-C2/U-C3 absorb it and their Postgres legs run as `pos_app`.

## DC-17 · U-C4: AC-17 boundary narrowed to write paths; till-view/seed judgement calls
- **Decision (AC-17 rule 3, amends PLAN):** the admin app (and anything the catalogue loads at runtime)
  must never reach a journal **write path** — `src/core/finalise*`, `src/core/correction*`
  (`recordCorrection`, D-107), `src/journal/repository.ts`. Reaching `src/journal/append-only.ts` (the
  O-4 guard holding `JOURNAL_TABLES`) and `src/db/role-check.ts` is allowed: since O-4 the migrator and
  the DB driver load them, so the literal "nothing in `src/journal/**`" rule made U-C5's prescribed
  boot path (`createPGliteDriver → migrate → seed`) impossible. Type-only imports don't count for the
  indirect-reach walk (they load nothing). Core/journal/receipt still never import the catalogue.
- **Judgement calls accepted:** empty categories stay in the till view (`products: []`; item 4 may hide
  them); unknown/malformed company → empty view / `[]` (seed → `NOT_FOUND`); `ArticleRow.archived` is the
  row's own `archived_at`; `listArticles` orders variants then options by `created_at, art_id`; seed =
  36 active variants in 4 categories, 5 sized products built owner-style (leaving archived base variants),
  Mælk (1/1) + Ekstra (0/∞) groups, one transaction, concurrent seeds of one company not serialised
  (admin seeds once at boot); barrel = named exports only, omits `newArtId`/`newArtGroupId`/
  `normaliseName` and the DC-9 `@internal` helpers; AC-14 test-only line values (`lineType 'article'`,
  option line description = option name, ex-VAT half-up) are placeholders for item 4 (D-155).
  `createModifierGroup` gets the missing company-existence check (`NOT_FOUND`).
- **Why:** U-C4 coder escalation; D-107's purpose is "no route to sale/refund/correction", not "never
  load the guard". **Reversal cost:** low. **Confidence:** high.

## DC-18 · AC-17 write paths derived mechanically (supersedes DC-17's hand list)
- **Decision:** a forbidden "write path" for the admin app / the catalogue's runtime reach is (a) any
  reached file whose stripped source has `INSERT INTO|UPDATE|DELETE FROM` a `JOURNAL_TABLES` member
  (constant imported from `src/journal/append-only.ts`), plus (b) `src/numbering/counter-allocator.ts`
  (could burn a consecutive number → a gap), (c) `src/signing/**` key material / signing (S-2 surface),
  (d) the DC-17 entries (finalise*, correction*, `repository.ts`, any `recordCorrection` exporter).
  Imports parsed with the TypeScript compiler API (type-only per declaration and per specifier).
- **Why:** U-C4 review F-1 — DC-17's hand list let an admin import `appendRenderedReceipt`
  (`rendered_receipt` is a journal table), the counter allocator, or `DbSigningKeyStore`. My error at
  DC-17. F-2: the regex scanner could mark a value import type-only in semicolon-less code.
- **Reversal cost:** low. **Confidence:** high.

## DC-19 · AC-17 boundary hardened; its limits stated (amends DC-18)
- **Decision:** the admin/catalogue file itself is checked as a writer (not only what it reaches);
  `.js/.mjs/.cjs` are parsed and walked; any unresolved non-`node:` leaf that is not a declared npm
  dependency fails the admin rule; writer derivation adds `MERGE INTO` / `COPY … FROM` plus a coarse
  belt (any `JOURNAL_TABLES` name + any mutation verb among a file's literals; `append-only.ts` and
  `role-check.ts` exempt). **Stated limits:** interpolated import specifiers, `createRequire()`,
  `module.require`, `new Worker(new URL())`, and SQL assembled without any journal table name in a
  literal are invisible. The static check is **one of three** D-107 backstops — with U-C5's route-table
  test (no sale/refund/correction/finalise/journal route) and code review of every admin diff.
- **Why:** U-C4 re-review R-1 (blocking: an admin file with its own `INSERT INTO journal_event`
  passed), R-2, R-3, R-4. Unit is at review round 2 of R-8's 3.
- **Reversal cost:** low. **Confidence:** high that the named holes close; medium that a static scan
  is ever complete — hence the stated limits.

## DC-20 · Admin import rule specifics (U-C4 R-2/R-3 judgement calls)
- **Decision:** admin runtime (value) imports may come only from `node:*` builtins, `package.json`
  `dependencies`, and resolved repo files; `devDependencies` only type-only (a production install won't
  ship them); bare builtin names (`fs`) fail — the repo uses `node:` everywhere; non-code assets fail
  unless named in `ADMIN_ALLOWED_ASSETS` (empty today — U-C5/U-C6 must name `admin.css` there or serve it
  from a TS module). The coarse journal-writer belt is deliberately over-broad; any legitimate false
  positive is exempted by name with a recorded reason (none today).
- **Why:** U-C4 re-review R-2/R-3 hardening. **Reversal cost:** low. **Confidence:** high.

## DC-21 · U-C5 admin shell judgement calls
- **Decision:** `Origin` must be strictly same-origin (`'http://' + Host`, port from the socket's
  `localPort`) — stricter than AC-20's "a loopback origin", matching D-168; any non-`GET`/`HEAD` method
  string (incl. lowercase) is treated as a write. CSS inlined in `admin-css.ts`, served at the single
  allow-listed `/static/admin.css`; `ADMIN_ALLOWED_ASSETS` stays empty. Boot in `boot.ts`
  (`bootAdmin(port)`), `main.ts` is the entry only (reads `ADMIN_PORT`, no argv). `html` tagged template
  auto-escapes; `SafeHtml` constructed only in `html.ts`. `CatalogueError` → 404 (`NOT_FOUND`) / 400;
  anything else → generic Danish 500, logged to stderr. Route-table test fixes allowed first path
  segments; U-C6 adds new ones deliberately. tsconfig includes `apps/catalogue-admin/**/*.ts`, not
  PLAN's `apps/**/*.ts` (would pull `apps/checkout-proto`, which has its own Vite tsconfig) — possible
  line conflict with `proto` at integration. Root `package.json` gains `"admin"` script (no deps).
  N-1: a value import of `JOURNAL_TABLES` + a mutation-verb literal marks a file a journal writer.
- **Why:** U-C5 build; D-168 conditions. **Reversal cost:** low. **Confidence:** high, pending the
  dedicated security review and CI.

## DC-22 · U-C5 security review follow-ups (amends DC-21; AC-20 CSP string updated)
- **Decision:** missing-Host on HTTP/1.1 is Node's own 400 (kept — stricter; `requireHostHeader`
  stays on); HTTP/1.0 without Host reaches the guard → 403. Any response sent before the request body
  is complete carries `Connection: close` (no unbounded drain of a declared oversize body — the
  earlier "no ceiling" call was unlogged and is withdrawn). CSP adds `base-uri 'none'; script-src
  'none'; object-src 'none'` (+ `form-action 'self'`). `SafeHtml` can't be constructed outside
  `html.ts` (test-enforced). A `clientError` handler writes a hardened 400 for Node-level parse
  errors so every response carries the security headers.
- **Why:** dedicated security review of U-C5 (no S-1 finding; REQUEST-CHANGES on a red test + 4
  hardening items). **Reversal cost:** low. **Confidence:** high.

## DC-23 · Correction to DC-22's wording; U-C5 nits
- **Correction:** DC-22 said the `clientError` handler makes "every response carry the security
  headers". It does not: Node's own `requireHostHeader` 400 (HTTP/1.1 without `Host`) is written by
  Node before any handler and carries none — read DC-22 as "every response **except Node's own no-Host
  400**" (empty body, fails closed). PLAN AC-20 annotated with the amended CSP.
- **Decision (re-review nits):** `onClientError` writes its raw 400 only when the socket has no
  in-flight `ServerResponse` (mirrors Node's default), else destroys the socket; the chunked-overflow
  test is made deterministic over a raw socket.
- **Reversal cost:** low. **Confidence:** high.
