# Architecture — POS-all-in-one

> **Status: part built, part target.** The **event core is built** (item 2b, 2026-09-30) and so is the
> **catalogue** (item 3, 2026-10-09); both are drawn from the code in the **"As built"** sections below. The *Component view* and *Critical path* further down
> are still the Level-1 target for the product around it — client, API, staff identity, payments,
> devices, exports — none of which exists yet. **A stale diagram is a bug** — see the
> `agent-team:diagrams` skill.
>
> Derived from `PROJECT.md` §5 (constraints) and §6 (risks).
>
> **Checkpoint 2026-08-16 (item 1).** Still a seed — no code exists yet, so nothing here is
> "from what was actually built." This pass folded in the compliance findings that item 1 produced:
> a **correction** to the tamper-evidence claim (see the callout below), signing added to the
> component and critical-path views, the export port split into its statutory and commercial
> outputs, and the open-questions list re-scored (1 and 3 answered, 5–7 added).
>
> **Checkpoint 2026-08-22 (item 2a).** Item 1's findings were written from **search summaries**;
> item 2a opened the primary sources directly and **corrected five schema-affecting points**. This
> pass discharges the correction `FIELD-CONTRACT.md` §G carried here as *"still outstanding"*, and
> applies the confirmed text: the certificate is **OCES3 VOCES only** (the eIDAS alternative did not
> exist), the consecutive number and the signature chain have **two different scopes**, the
> provision is **§ 64 of BEK nr 1435 af 29/11/2023** (item 1 cited the wrong bekendtgørelse), and
> three further journalled facts are mandated. Source:
> `.planning/compliance-confirmation-pass/CONFIRMATIONS.md`.
>
> **Checkpoint 2026-09-01 (item 9).** Still a seed — no code exists yet. This pass closes **open
> question 6** (certificate custody) to a decision and turns it into a **structural constraint on
> the signing port**: the certificate + key are resolved **per `(company, cash register)`**, never a
> global constant, even though in Milestone 1 every lookup returns the same supplier certificate.
> That indirection is what keeps Milestone 3's offline fork (open question 5) a config change rather
> than a fleet-wide re-signing migration. Two identities now coexist inside one signature — the
> **certificate** is *us*, `companyIdent` is the **café's CVR**. Open question 9 is added for chain
> continuity across certificate rotation. Source:
> `.planning/vendor-registration-regime/FINDINGS.md` (§3.2, §4.1).
>
> **Checkpoint 2026-09-30 (item 2b).** The first checkpoint with code behind it. Added **"As built"**:
> the module map of `src/` and the finalisation sequence exactly as `src/core/finalise.ts` runs it
> (allocate → format → sign → render → append → project, one transaction). Re-scored the open
> questions (2 and 8 answered by the build, 9 half-answered), and replaced "candidate stack" with
> the stack the core actually runs on. Stated the one limit that must not be lost: **journal
> immutability was application-layer only** at that checkpoint (D-108). *Updated 2026-10-01 (O-4
> unit 1):* DML on the journal tables became refused by database triggers (`ENABLE ALWAYS`, migration
> `0003`); the owner or a superuser could still bypass them. *Updated 2026-10-01 (O-4 unit 2,
> migration `0004`):* **Postgres (CI today; any future server deployment):** the application connects as `pos_app`, which holds only `SELECT, INSERT` on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by privilege (`42501`) before the `ENABLE ALWAYS` triggers (migration `0003`, `P0001`) are reached. Those triggers refuse every principal that does hold the privilege. `pos_app` is neither owner nor superuser, so it cannot disable or drop the triggers, replace the function, drop the tables or set `session_replication_role`, and the app refuses to start as the owner or a superuser. **Still able to bypass:** the owner role `pos_owner` (through the migration login) and any superuser. That is credential custody and operations (bogføringsloven § 15 nr. 1–2), not a database setting. **PGlite offline tills:** the database is single-user and that user is a superuser, so role separation cannot apply. The control there is the O-4 triggers plus **detection** by the signature chain and receipt digest. That is a stated temporary control (D-186), not prevention. O-4 on the till is "partially closed by a temporary control", never "closed", until item 13 and the Danish-advisor question (with U15) answer it. Source:
> `.planning/event-core-sale-contract/SUMMARY.md`.

## The one idea

Everything hangs off an **append-only sale event log**, with all readable state (tabs, totals,
reports, receipts) as **projections** over it. This single choice pays for three things at once:

- **half** of the tamper-evidence Danish rules require — the immutability half (PROJECT.md C1, R1);
- **future offline-first** sync — replayable, idempotent, client-generated IDs (C3, R2),
- **re-derivable historical receipts**, because the tax rule is recorded on the event (C7).

If any part of the system mutates a sale in place, that is an architecture violation, not a detail.

> ### ⚠️ Corrected 2026-08-16 (item 1), **confirmed and re-corrected 2026-08-22** (item 2a)
>
> This section once claimed the append-only log delivers "the tamper-evident audit trail Danish
> rules require." **That was wrong.** Item 1 established why; item 2a then read the provision itself
> and confirmed the finding **verbatim at the highest grade** — while correcting three details item 1
> got wrong.
>
> **Momsbekendtgørelsen § 64 mandates a specific mechanism**, not merely an outcome: each
> transaction's data must be **digitally signed** (**RSA-SHA512-3072**) and each signature must
> **chain onto the previous transaction's signature**, created **at transaction finalisation — never
> batched**.
>
> Append-only proves *we did not rewrite our own database*. The rules additionally require proof
> verifiable by an auditor **who does not trust our database at all**. That is what the chained
> signature provides, and nothing in the original design supplied it.
>
> **Three corrections from reading the source** (`CONFIRMATIONS.md` §9 — all schema-affecting):
>
> - **The provision is § 64 of BEK nr 1435 af 29/11/2023.** Item 1 cited BEK 808/2015, whose § 64
>   is about foreign businesses under the special schemes. Every §A row rested on that citation.
> - **The certificate is OCES3 VOCES — only.** The "or eIDAS at corresponding security level"
>   alternative **does not appear in the provision** and is withdrawn; OCES2 has been invalid since
>   31/10/2023. This narrows the signing port's driver contract rather than widening it.
> - **Two scopes, not one.** The **consecutive number** is unique per **CVR**; the **signature
>   chain** is scoped per **(company, cash register)**. Item 1 conflated them into "(CVR, cash
>   register)". Collapsing them into one key would breach § 64 nr. 2 litra b.
>
> **The event log therefore carries signature material as first-class content**, not as an
> add-on: `signature`, `previous_signature` (chain head = the literal one-character string `0`), the
> certificate/key identifier in force, the per-CVR consecutive number, register identity, and staff
> identity. § 64 additionally requires **payment method per transaction**, **X/Z-report generation**
> and **every clock adjustment** to be journalled events — obligations the first draft of §A missed.
> See `FIELD-CONTRACT.md` §A (now **27 rows**, not 17).
>
> ⚠️ **Implementation trap, recorded here because it is invisible in prose:** Skattestyrelsen's own
> reference code signs **SHA-512(SHA-512(message))** — it digests the message, then passes that
> digest to a signer that hashes again. A textbook-correct single-hash signature **cannot be
> verified by the authority**. `CONFIRMATIONS.md` §6 has the exact canonical form and both traps.

## As built — the event core (item 2b, 2026-09-30)

Everything in this section exists on `main` (last merge `2cd1222`, contract **v1.6.0**) and was
proven by phase verification V-1…V-8 (`.planning/event-core-sale-contract/SUMMARY.md`). It is a
**library**, not a service: *as of 2026-09-30* there was no API, no client and no route — the first caller
became the checkout work; the till server and UI now exist, see *As built — the till* below. Everything in the *Component view* further down that is not
in this diagram is **still target architecture, unbuilt**.

```mermaid
flowchart TB
    subgraph entry["Public entry points — src/core"]
        FIN["finaliseSale(db, deps, sale)<br/>finalise.ts"]
        COR["recordCorrection(db: DbDriver, deps, input)<br/>correction.ts · root driver only"]
        REP["replayEvents / replayCompany<br/>replay.ts"]
    end

    subgraph core["Domain — src/core"]
        BODY["shared finalisation body<br/>ONE frozen order (CONTRACT §7.4)"]
        MONEY["money.ts · bigint minor units"]
        TAX["tax.ts · TaxRuleV1 on the line<br/>deriveCtLineVat"]
        PROJ["projections/ · pure over the journal<br/>register-day · tender · seller"]
    end

    subgraph infra["Mechanisms"]
        NUM["numbering/ · counter allocator<br/>per CVR · SELECT … FOR UPDATE"]
        FMT["format/canonical.ts<br/>11 signed fields, verbatim"]
        SIG["signing/ · dev-key driver<br/>SHA-512(SHA-512(msg)) · RSA-3072<br/>key per (company, register)"]
        CHAIN["signing/chain.ts · walkChain<br/>per (company, register), seed '0'"]
        RND["receipt/render.ts · deterministic<br/>digest is an append-time input"]
        JR["journal/repository.ts<br/>append + read only"]
        AO["journal/append-only.ts<br/>appendOnly() runtime guard"]
    end

    subgraph db["Postgres 17 (CI) · PGlite (local) — one Db port"]
        JT[("5 protected tables<br/>journal_event · journal_transaction<br/>transaction_line · transaction_payment<br/>rendered_receipt")]
        MUT[("mutable: counter · chain_segment<br/>signing_key (public half) · dimensions")]
        PT[("proj_* · rebuildable")]
    end

    FIN --> BODY
    COR -->|"resolves lines from the original"| BODY
    BODY --> MONEY & TAX
    BODY --> NUM --> MUT
    BODY --> FMT --> SIG
    BODY --> RND
    BODY --> JR --> AO --> JT
    BODY --> PROJ --> PT
    REP -->|"reads recorded rows; never re-allocates nr"| JR
    REP --> PROJ
    CHAIN -.->|"verifies"| JT
```

**What the picture must not be read as:**

- **The journal is not owner-proof** (SPEC O-4). `appendOnly()` and the `lint:append-only` scan stop
  application code. **Postgres (CI today; any future server deployment):** the application connects as `pos_app`, which holds only `SELECT, INSERT` on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by privilege (`42501`) before the `ENABLE ALWAYS` triggers (migration `0003`, `P0001`) are reached. Those triggers refuse every principal that does hold the privilege. `pos_app` is neither owner nor superuser, so it cannot disable or drop the triggers, replace the function, drop the tables or set `session_replication_role`, and the app refuses to start as the owner or a superuser. **Still able to bypass:** the owner role `pos_owner` (through the migration login) and any superuser. That is credential custody and operations (bogføringsloven § 15 nr. 1–2), not a database setting. **PGlite offline tills:** the database is single-user and that user is a superuser, so role separation cannot apply. The control there is the O-4 triggers plus **detection** by the signature chain and receipt digest. That is a stated temporary control (D-186), not prevention. O-4 on the till is "partially closed by a temporary control", never "closed", until item 13 and the Danish-advisor question (with U15) answer it. O-4 must close before Milestone 1 exits.
- **The private key never touches the database.** `signing_key` holds the public half; the private
  half arrives through a `PrivateKeyProvider` (in-memory or environment). Only a **self-signed dev
  certificate** has ever signed anything — a real OCES3 VOCES path is unproven (D-109).
- **No SAF-T writer exists.** `docs/SAFT-SUFFICIENCY.md` proves the data suffices; the writer is
  ROADMAP item 16.
- **No caller authorisation.** `recordCorrection` records any refund the policy allows; exposing it
  through any route before item 5's manager PIN is an ESCALATION **S-1** stop (D-107).

### Database roles (Postgres only; O-4 unit 2)

Three roles, created once per database by `npm run provision` (`db/provision.ts`, run by a superuser;
it reads `PROVISION_DATABASE_URL`, `POS_MIGRATOR_PASSWORD` and `POS_APP_PASSWORD` and has **no
defaults**): **`pos_owner`** never logs in and owns schema `public` and everything in it;
**`pos_migrator`** logs in for `npm run migrate` (`MIGRATION_DATABASE_URL`) and its sessions start as
`pos_owner`, so what it creates is owner-owned; **`pos_app`** is the application (`DATABASE_URL`) and holds
only the privilege matrix that migration `0004_role_grants.sql` grants. The order on a fresh server is
**provision → migrate → app**. `createDb()` refuses to start the app as the owner or a superuser, and
`migrate()` refuses anything but `pos_owner`. PGlite tills have one superuser and none of this (D-186).

### Finalisation, as built — one transaction, fixed order

```mermaid
sequenceDiagram
    autonumber
    participant C as Caller (till, later)
    participant F as finaliseSale / recordCorrection
    participant N as Counter allocator
    participant S as Signer (key per company+register)
    participant R as Receipt renderer
    participant J as Journal (append-only)
    participant P as Projections

    C->>F: sale (client eventId, lines, tenders, taxRule per line)
    F->>F: I-1 NFC · I-2 validate (every refusal here, before any number)
    Note over F,P: BEGIN — everything below is one transaction
    F->>J: I-4 idempotency pre-check on eventId (a retry must not burn a number)
    F->>N: 1 · allocate nr (per CVR, row lock)
    F->>J: read chain segment + tip AFTER the lock
    F->>F: 2 · canonical message (11 fields, previous signature first)
    F->>S: 3 · sign, bind key id
    F->>R: 4 · render → bytes, digest, renderer version
    F->>J: 5a event · 5b transaction (carries the digest) · 5c lines, tenders
    F->>J: 6 · rendered_receipt (after 5b, FK)
    F->>P: 7 · project (recomputed from journal rows)
    Note over F,P: COMMIT — a rollback anywhere consumes no number (V-4)
    F-->>C: FinalisationResult (nr, signature, chain segment, receipt …)
```

A **correction** runs the same body: the kind supplies `transType` (`FULL_CANCELLATION` /
`PARTIAL_REFUND`), `amntTp = D`, the C-05 reference to the original, and a `resolveBody` that reads
the original's lines from the journal under the lock. The original stays in the journal and in the
chain — nothing is updated.

## As built — the catalogue (item 3, 2026-10-09)

Everything in this section is on `main` (U-C1…U-C7, last catalogue merge `5de7743`, integration CI
`37981098564` green on both legs). Item 3 bumps **no contract** and touches **no journal table**
(D-161, D-373). Source: `.planning/menu-catalogue/SUMMARY.md`; ERD: `docs/ERD.md` §1 and §7.

```mermaid
flowchart TB
    subgraph admin["apps/catalogue-admin — owner UI (Danish), UNAUTHENTICATED (D-168)"]
        SRV["server.ts · node:http<br/>binds LISTEN_HOST = literal 127.0.0.1<br/>port only configurable (ADMIN_PORT, 4317)"]
        GRD["guard.ts · runs first on every request<br/>loopback Host · same-origin Origin on writes"]
        HDR["headers.ts · CSP script-src 'none'<br/>Referrer-Policy same-origin (D-388) · no CORS"]
        RT["routes.ts · 7 GET pages (incl. read-only preview)<br/>31 POST writes · none reach sale/refund/correction"]
        BOOT["boot.ts · in-memory PGlite<br/>migrate + Café Prøve seed · resets on restart"]
    end

    subgraph cat["src/catalogue — public only through index.ts"]
        SVC["services: categories · products (axes, variants, prices)<br/>modifiers · presentation setters · seed"]
        SEL["validateModifierSelection"]
        TV["getTillView(db, companyId)<br/>till-view.ts · types.ts · read-only"]
        LA["listArticles(db, companyId)<br/>articles.ts · every artID ever assigned"]
        HLP["pure: price · artid · names · vat · errors"]
    end

    subgraph db["Postgres 17 (CI) · PGlite (admin, tests)"]
        CT[("10 catalogue_* tables · 0005_catalogue<br/>+ 9 presentation columns · 0007_catalogue_presentation<br/>company_id on every row · VAT-incl. bigint øre")]
        PH[("catalogue_variant_price · catalogue_option_price<br/>append-only price history (seq)")]
    end

    TILL["apps/till (item 4, built) — see As built — the till"]
    SAFT["src/export/production-master-data.ts<br/>SAF-T master-data adapter (item 16 writer)"]
    CORE["src/core · src/journal · src/receipt"]

    SRV --> GRD --> RT --> SVC
    SRV --> HDR
    RT -->|"preview"| TV
    BOOT --> CT
    SVC --> CT & PH
    SVC --> HLP
    SVC --> SEL
    TV --> CT & PH
    LA --> CT
    TILL -.->|"reads; copies a snapshot onto each sold line"| TV
    SAFT -->|"articles (artID → article)"| LA
    CORE -.-|"NEVER imports (D-143, AC-17)"| cat
```

**What the catalogue owns.** Categories → products with **0..3 option axes**; a **variant** is one
combination of axis values, with an absolute VAT-inclusive price in integer øre and its own
system-assigned, immutable `artID`. Modifier groups are reusable, carry min/max, and attach to
products; each option has a delta ≥ 0 and its own `artID` (D-141). Every row carries `company_id`,
with composite tenant FKs; there is **no location column** (per-store prices arrive as a new table in item 14, AC-12). Nothing is
ever deleted, only archived, and prices change by appending a history row (AC-6, AC-8). The services
live in `src/catalogue/` and are public **only** through the named exports in
`src/catalogue/index.ts`.

**The snapshot rule (D-143).** The catalogue is **upstream only**. `src/core/`, `src/journal/` and
`src/receipt/` never import it, directly or transitively, type-only imports included
(`tests/catalogue/import-boundary.test.ts`, rule 1). A sold line carries its own description, price
and `TaxRuleV1`, so **a receipt never reads a catalogue row**: renaming, repricing or archiving a
product cannot change a recorded sale or its re-rendered receipt (AC-14, AC-30: byte-identical
after a rename). The catalogue in turn may import only `src/contract/types`, `src/core/tax`,
`src/core/money`, `src/format/**`, `src/db/port` and `node:*` (rule 2), and neither
`src/catalogue/` nor `apps/catalogue-admin/` may reach a journal write path, directly or at runtime
(`CATALOGUE_REACHES_SALE_PATH`; rule 3 "the admin cannot sell"; D-367).

**The till-view contract item 4 consumes.** `getTillView(db, companyId)` (signature frozen, PLAN
§2.4; types in `src/catalogue/types.ts`) returns the **active** catalogue in admin order:
categories → products → variants, each product's modifier groups in link order. Each variant
carries its own freshly built `TaxRuleV1`; an option has none and is taxed with its variant (D-157,
D-166). U-C7 added the presentation projection: axes as `kind: 'variant'` groups, `defaultVariantId`,
`basePriceInclMinor`, short labels, `available` (greys, never removes), and `receiptName`. It does
**not** supply `nr`, `lineId`, `lineType`, `qnt` or ex-VAT amounts; those are item 4's (D-155).
**Item 4 must follow RECONCILE-PROTO §9**, not PLAN §2.2 alone: `receiptName` is the only text an
option line may carry (never `name` or `shortLabel`, D-381); `shortLabel` is tile text only; a value
tuple with no variant (a sparse grid) must be disabled; a required 1/1 group with
`defaultOptionIds: []` forces a tap. The full hand-off list is SUMMARY §6.

**`listArticles` is the SAF-T `articles` source.** It returns every `artID` the company was ever
assigned, archived and superseded included, because an old sale's line still points at it.
`src/export/production-master-data.ts` reads it through the public barrel
(`listArticles(appendOnly(db), companyId)`, D-309) and holds no catalogue SQL of its own; a
removal option exports as "Uden <name>" (`receiptNameFor` in `src/catalogue/articles.ts`, D-379;
saft's export test for it, D-312, is not on `main` yet). `artDesc` is the **current** name, since names
have no history (S5-10, Q-S5-2).

**Migrations and grants.** `0005_catalogue` creates the ten `catalogue_*` tables;
`0007_catalogue_presentation` adds nine columns on five of them plus two partial unique indexes
(`0006` is saft's master data). On Postgres, `pos_app` gets table-level `SELECT, INSERT` on all ten
tables and **column-level `UPDATE` only on mutable entity and link columns**: never on the two price
history tables, `art_id`, `company_id`, or `catalogue_modifier_group.presentation` (set at create
only, D-381); a refused write is `42501` (D-362, D-365). On Postgres that is a privilege, not a trigger:
`pos_app` is refused (`42501`), but unlike the journal there are **no `ENABLE ALWAYS` triggers** on
catalogue tables (`0005` says so). The owner `pos_owner`, any superuser, and every PGlite database
(the admin's included) can still rewrite catalogue history. Never call it "DB-protected" without that
qualifier; O-4 is still OPEN (D-108, D-215).

**The admin is loopback-only, and that is a security condition, not a deployment preference.**
`apps/catalogue-admin` runs unauthenticated under the human's S-1-A yes (**D-168**), which holds only
while **all** of these hold:

- it binds to the literal `127.0.0.1` (`LISTEN_HOST`), which no variable, flag or config changes;
- it is never deployed or tunnelled;
- `guard()` refuses any `Host` other than `127.0.0.1:<port>` / `localhost:<port>` (DNS rebinding),
  and any write whose `Origin` is not exactly the same origin (CSRF; a missing or `null` Origin is
  refused);
- it sends no `Access-Control-*` header;
- and, separately (AC-21, D-107): no route reaches sale, refund, correction, finalise or the
  journal (`routes.test.ts`; D-107's S-1 tripwire on `recordCorrection`).

Its data is an in-memory PGlite seeded with Café Prøve; it never opens the environment-selected
database. **D-388:** `Referrer-Policy` is `same-origin`, not `no-referrer`, because under
`no-referrer` browsers send `Origin: null` on every form POST and the guard (rightly) refused every
real-browser save; the guard itself is unchanged. The D-168 conditions **expire when item 5 adds
staff auth** — met by U-A6 (2026-11-01, row 46): every write route needs a manager session and every read redirects to sign-in; the loopback, Origin-guard and no-CORS conditions **stay** and widening any of them is still an `ESCALATION.md` S-1 stop. (The text above describes the unauthenticated admin as it was built; see "As built — staff and authority".)

## As built — the till (item 4, closed for build 2026-10-31)

Everything in this section is on `main` (U-K1…U-K6; contract **1.19.0** from this item, `main` at 1.21.0; migration `0011`).
Nothing was proven on Postgres 17 (D-224). The server is a **dev surface**: in-memory PGlite, ephemeral dev key, 127.0.0.1
only, never deployed (human S-1 yes, D-229/D-421). *Updated 2026-11-01:* the diagram below is the item-4 build; since item 5 the server has 13 routes (see "As built — staff and authority") and needs a PIN sign-in. Source: `.planning/checkout/SUMMARY.md`.

```mermaid
flowchart TB
    subgraph web["apps/till/web — React + Vite, Danish (browser)"]
        UI["order entry · tender panel · locked state · receipt<br/>no void/refund/discount control"]
        API["api/http.ts (real) · in-browser fake (tests, build-time seam)"]
    end

    subgraph srv["apps/till/server — node:http, LISTEN_HOST = literal 127.0.0.1"]
        GRD["guard + headers · loopback Host · same-origin Origin on writes · CSP"]
        RT["routes.ts · 9 checkout routes at item 4 (13 with U-A7b) + idempotency key<br/>GET view · order · receipts/:id<br/>POST lines · update · remove · clear · finalise · next"]
        BOOT["boot.ts · in-memory PGlite · migrate + seed<br/>synthetic employee TEST-FIXTURE (D-438; removed by D-867)"]
        KEY["dev-key.ts · ephemeral in-memory key (NODE_ENV allowlist)"]
    end

    subgraph chk["src/checkout — in-process service"]
        SVC["createCheckoutService<br/>view · addLine · update/remove · clear · finalise · next · receipt<br/>park · resume · newOrder · takeLeg (no route yet)<br/>many open orders per register, rebuilt from the journal (U-T3b)"]
        PRC["pricing.ts · line snapshot, amounts rounded once per line"]
        PAY["payment.ts · PaymentPort: cashPort (round down to 50 øre) · manualCardPort<br/>no card-data field"]
        EVT["events.ts · sale.started / line_added / discontinued (§7.15)"]
        SIG["signer.ts · FinalisationSigner adapter"]
    end

    subgraph core["src/core · src/receipt · src/journal"]
        FIN["finaliseSale (requires employeeId — S-U2)<br/>payload v2: artGroupID + ppu (§7.16, 0011)"]
        RCP["rendered_receipt bytes"]
    end

    CAT["src/catalogue — getTillView"]

    UI --> API -->|"HTTP, JSON DTO (apps/till/shared)"| GRD --> RT --> SVC
    BOOT --> SVC
    KEY --> SIG
    SVC --> PRC & PAY & EVT & SIG
    SVC -->|"snapshot at line creation"| CAT
    SVC --> FIN --> RCP
    COR["recordCorrection · verifyEmployeePin<br/>no route, no import from checkout or apps/till"]
    SVC -.-|"NEVER imports (AC-10, D-107, D-499)"| COR
```

**Sale, as built.** The UI adds lines (the service copies description, price and tax rule from the till view onto each line and
writes `sale.started` on the first); the tender panel posts one customer tender (cash: given amount and change are shown but never
stored; card: a staff confirmation, no card data, no reference). `finalise` is idempotent per order (same `eventId`/`transId` on every
attempt, D-412); a cash due that is not a multiple of 50 øre records a `CASH_ROUNDING` tender (never on card). Finalisation signs and chains
through `finaliseSale`; the receipt shown is the stored `rendered_receipt`. After a sale the order is locked until "Næste ordre".

## As built — staff and authority (item 5, closed for build 2026-11-01)

Everything here is on `main` (contract **1.30.0** overall; this item's bumps 1.15.0, 1.17.0, 1.18.0, 1.21.0, 1.23.0, 1.24.0,
1.26.0; migrations `0009` and `0010`). **PG17-unproven (D-224); the till's Playwright e2e has never run.** Only synthetic dev
staff exist and the pepper is an in-memory dev pepper (S-2, S-3). Source: `.planning/staff-authority/SUMMARY.md`.

**The rule that holds the shape:** `verifyEmployeePin` and `recordCorrection` have no route (D-107, D-499 (a)-(g)). The only
code allowed to reach `signIn` / `resolveOperator` from `apps/` is the pair of reviewed files `apps/till/server/auth.ts` and
`dev-staff.ts` (n1-guard `ALLOWED_IN_FILE`, D-867), and `apps/catalogue-admin` under D-796. Corrections need an `AuthorityGrant`
that `authoriseAction` mints from a manager PIN (U-A4a); no route or UI calls it (U-A7d is NOT READY).

```mermaid
sequenceDiagram
    autonumber
    participant W as Till web (PIN pad, tiles)
    participant G as guard + headers (127.0.0.1)
    participant R as routes.ts (13 routes)
    participant A as auth.ts (only caller of signIn)
    participant S as src/staff (throttle, PIN, sessions)
    participant K as CheckoutService
    participant F as finaliseSale (S-U2)
    participant J as Journal

    W->>G: GET /api/staff/tiles (no bearer)
    G->>R: loopback Host, same-origin Origin
    R-->>W: tiles = employeeId + displayName only
    W->>G: POST /api/session/sign-in {employeeId, PIN}
    G->>R: Origin guard runs before auth
    R->>A: startSession (register bound by the server, never by the body)
    A->>S: signIn, throttled per register BEFORE any scrypt (U-A2c)
    S->>J: staff.signed_in, or staff.account_changed locked on the 5th wrong PIN
    S-->>A: OperatorContext + token (shown once)
    A-->>W: 200 token (43 chars, page memory only), idleSeconds
    W->>G: POST /api/order/finalise  Authorization: Bearer
    G->>R: bearerToken, one reader of the header
    R->>A: resolveOperator (idle, ended, other register: one 401)
    R->>K: finalise, OperatorContext
    K->>F: employeeId from attributionFrom(ctx) only (U-A7a)
    F->>J: employee must exist in company, be active, match the signed empId, before any nr
    F-->>W: receipt, "Ekspedient: empId"
    Note over W,S: switch employee ends the old token and keeps the order; idle ends the session (default 60 s, 15-300 s) and the sweep journals staff.signed_out
```

**Routes (13).** Unauthenticated: `GET /api/staff/tiles`, `POST /api/session/sign-in`. Bearer: `GET /api/session`,
`POST /api/session/sign-out`, and the nine checkout routes of item 4. Still **no** correction, void, refund, discount, PIN-setting or
employee-creation route (D-737). Other surfaces: the catalogue admin uses a manager-only cookie session (HttpOnly,
SameSite=Strict, 15 min idle, U-A6); sessions are in memory; admin sessions are not ended on deactivation (BACKLOG I-1).

**Data.** `employee` (master data, one-way deactivation, column-level `UPDATE` grant) and `employee_credential` (mutable PIN
hash and lock state, never exported, no trigger): `docs/ERD.md` section 3. No table was added after `0010`; the ERD was checked
against `0012` and needs no change.

## Component view — the target product (mostly unbuilt)

The *As built* section above is the part of this picture that exists. Everything else here is still
the Level-1 target that later items build toward.


```mermaid
flowchart TB
    subgraph client["Client — tablet-first PWA (C4)"]
        POS["POS surface<br/>order · tab · split · pay"]
        ADMIN["Back-office surface<br/>menu · prices · VAT class"]
        KDS["Kitchen surface<br/>ticket display"]
        RPT["Day-end surface<br/>shift · cash count · Z-report"]
    end

    subgraph api["API — one service, no microservices at this size"]
        CMD["Command handlers<br/>validate → append"]
        QRY["Query handlers<br/>read projections"]
        AUTH["Staff identity<br/>PIN · per-action authority (C6)"]
    end

    subgraph core["Domain core — the bet (R2)"]
        LOG[("Event log<br/>append-only · client IDs<br/>idempotent replay")]
        PROJ["Projections<br/>tabs · totals · reports"]
        TAX["Tax engine<br/>rule recorded per line (C7)"]
        SIGN["Signing + chaining<br/>OCES3 VOCES · RSA-SHA512-3072<br/>chain per (company, register)<br/>cert+key resolved PER TENANT<br/>MANDATED (mombek. § 64)"]
    end

    subgraph ports["Ports — boundaries chosen now, drivers added later"]
        PAY["Payment port (C2)"]
        DEV["Device port (C4)"]
        EXP["Export port (C1)<br/>two distinct outputs"]
    end

    subgraph drivers["Drivers — milestone 1 vs later"]
        CASH["cash + manual card<br/>M1"]
        TERM["terminal / MobilePay<br/>later"]
        BROW["browser print<br/>M1"]
        USB["USB printer · drawer<br/>later, desktop shell"]
        BOOK["bookkeeper export<br/>commercial · M1"]
        SAFT["SAF-T Cash Register XML<br/>statutory · shape fixed by SKAT"]
    end

    POS & ADMIN & KDS & RPT --> CMD & QRY
    CMD --> AUTH
    CMD --> TAX --> SIGN --> LOG
    LOG --> PROJ --> QRY
    CMD --> PAY
    CMD --> DEV
    QRY --> EXP
    PAY -.-> CASH
    PAY -.-> TERM
    DEV -.-> BROW
    DEV -.-> USB
    EXP -.-> BOOK
    EXP -.-> SAFT

    classDef later stroke-dasharray: 5 5
    class TERM,USB later
```

**Note the two export drivers.** The statutory **SAF-T Cash Register XML** and the commercial
**bookkeeper export** are different artifacts for different consumers. Shipping the second does not
discharge the first (`RESEARCH.md` §6, `FIELD-CONTRACT.md` E-08).

Dashed drivers are deliberately absent from milestone 1 (PROJECT.md C2, C4). The **ports** exist
in milestone 1 regardless — that is what makes their arrival an implementation rather than a
redesign (R3).

## Critical path — a sale, from first tap to closed tab

```mermaid
sequenceDiagram
    autonumber
    actor S as Server (PIN)
    participant P as POS surface
    participant C as Command handler
    participant T as Tax engine
    participant L as Event log
    participant J as Projections
    participant K as Kitchen surface

    S->>P: add items to a tab
    P->>C: AppendOrderLines {clientEventId, staffId, tabId}
    C->>T: price + VAT class per line
    T-->>C: line totals, tax rule recorded on the line
    C->>L: append OrderLinesAdded (idempotent on clientEventId)
    L-->>J: project → open tab, running total
    J-->>K: routed ticket items
    J-->>P: tab state

    Note over S,P: later — possibly a different staff PIN (C6)
    S->>P: split the bill, take payment
    P->>C: SettleTab {clientEventId, splits[], tenders[]}
    C->>C: manager PIN if discount/void present
    C->>L: append TenderCaptured ×N, SaleClosed
    Note over C,L: on finalisation — sign(prev signature ‖ transaction fields)<br/>chain per (company, register) · number per CVR<br/>Mandated, never batched
    L-->>J: project → receipt, Z-report totals
    J-->>P: receipt (re-derivable, unbroken sequence)
```

The replayability of this path is the acceptance test for R2: the same event stream must always
produce byte-identical projections.

**Signing sits on the write path, and that has a cost.** Because each signature covers the previous
one, **finalisation within a single register is inherently serialised**. That is a real constraint
on concurrency (open question 2 below) and the largest known threat to offline-first (question 5).

## Stack — decided for the core (item 2b), still candidate around it

**Decided and built (PLAN P-D1…P-D10, CONTRACT §9):** TypeScript on **Node 24 LTS**, npm, Vitest;
**Postgres 17** as the store, with **PGlite** for local and in-process tests behind one `Db` port;
plain numbered SQL migrations (`0001`…`0008` today) with a checksumming runner, no ORM; CI runs the whole
suite on both drivers on every push (blocked since 2026-10-09 by a GitHub billing failure — merges marked
PG17-unproven, D-224). The rows below for client, API and desktop shell are still
**candidates**, as first proposed.

| Layer | Candidate | Why it fits the constraints |
|-------|-----------|------------------------------|
| Client | TypeScript + React, PWA, tablet-first | C4 one codebase; a later Tauri/Electron shell wraps it for USB hardware |
| API | TypeScript (Node) — one deployable | Same language across the codebase; the system is not big enough to justify services |
| Store | Postgres — event table + projection tables | Append-only writes and derived reads in one transactional store; no second technology to operate |
| Desktop shell | Tauri or Electron, later milestone | C4; deferred until hardware needs it |

**Deliberately not chosen now:** an event-store product, a message broker, a microservice split, or
a mobile-native client. Each is a plausible later step and none is needed to satisfy C1–C7.

## Open questions

Re-scored at checkpoint 2026-08-22 against item 2a's confirmations, and again at checkpoint
2026-09-01 against item 9's findings (6 answered, 5 sharpened, 9 added).

1. ✅ **Answered — residue now discharged.** What the Danish e-journal obliges the event schema to
   contain (R1). The four confirmations that gated the schema freeze (**U0, U1, U3, U4**) are
   **all closed** by item 2a; `CONFIRMATIONS.md` §11 records the verdict *"the event contract may
   freeze"*, subject to human approval. Authority: `FIELD-CONTRACT.md` §A as revised (27 rows).
2. ✅ **Answered by the build (U-4c, 2026-09-27): synchronously, in the finalisation
   transaction** — step 7 of the frozen order, recomputed from the journal rows just written, so a
   committed sale and its projections can never disagree. Replay rebuilds the same tables from the
   journal. Tab latency under real load is untested (no tabs exist yet — item 6).
3. ✅ **Answered — and corrected 2026-08-22 to two distinct scopes.** Neither guarantee is global:
   - the **consecutive transaction number** is unique per **CVR** (§ 64 nr. 2 litra b);
   - the **signature chain** links *"the last receipt for the same company in the same cash
     register"* — per **(company, cash register)**.

   Item 1 recorded a single "(CVR, cash register)" scope; **that conflation is the correction.**
   Consequences: a `cash_register` entity must exist in milestone 1 even with one store and one
   register; the consecutive number **is** load-bearing business logic, in tension with C3's "no
   server-generated autoincrement is load-bearing", so it must be generated deterministically,
   never by a global DB sequence — and its **per-CVR** uniqueness domain spans registers, which is
   the harder of the two constraints.
4. ⬜ Kitchen surface as a browser page vs a printed ticket first.
5. ⬜ **How does the per-register signature chain survive offline operation?** An offline register
   cannot chain onto a sequence it cannot observe. Largest known threat to C3's funded offline-first
   milestone (`RESEARCH.md` U7). Must be answered before milestone 3, and ideally understood before
   the event contract freezes. **Unchanged by item 2a** — the guideline does not address it.
   **Sharpened 2026-09-01 by item 9:** the *certificate model* is the fork. Skattestyrelsen
   recommends the **trader's own** certificate for offline solutions not cloud-connected to the
   supplier, so an offline register may need to sign under a different subject than an online one.
   Question 6's per-tenant resolution is precisely what keeps that a configuration change.
6. ✅ **Answered 2026-09-01 — closed to a decision, and it became a structural constraint.**
   Certificate custody for a multi-tenant cloud POS is **supplier-held OCES3 VOCES**, with the
   certificate subject modelled as **per-tenant configuration**. The cost argument that seemed to
   decide this is dead — an organisationscertifikat is **20 kr**, so "one is cheaper than many"
   decides nothing. The real driver is **blast radius**: signaturvejledning v1.5.2 §3.5 obliges the
   supplier to rectify or **withdraw the system from the market** on key compromise, which under a
   genuinely shared certificate is fleet-wide by construction.

   **What this obliges of the signing port**, and it is not optional:
   - Certificate + private key are resolved **per `(company, cash register)`**. In Milestone 1 every
     lookup returns the supplier certificate. **No `SUPPLIER_CERT` global, nothing baked into the
     signer's construction** — this is the one condition with a real migration cost if skipped.
   - **Two identities coexist in one signature and must not be collapsed:** the **certificate**
     identifies *us* (the leverandør, permitted by § 64 nr. 1's *"eller leverandøren"*); the signed
     string's **`companyIdent`** is the **café's CVR**. Different values, different meanings.
   - Key custody is a supplier obligation: *"the private key is the supplier's unique knowledge,
     properly protected in the software environment"* — storage, access control, rotation and
     revocation are ours to run. → `FINDINGS.md` §3–§4.

   The end-to-end spike is now **procurable and unblocked**: free MitID Erhverv integration test
   environment, 20 kr for a real certificate, no lead-time barrier (`FINDINGS.md` §5).
7. ⬜ **Does momsloven § 55 d's duty to integrate digital payment solutions bite on us or on the
   operator's terminal setup?** Constrains the payment port's contract (R3) and sits in tension with
   C2's "payments start unintegrated" (`RESEARCH.md` §8.2, U8). **Not re-read by item 2a** — out of
   its scope, still open.
8. ✅ **Answered 2026-09-02 (S-2) and at phase verification 2026-09-30 (V-2):** the authority's
   own v1.0.9 pipeline reports *Signature check OK* on our signatures, and byte-equality against
   the S-2 reference vectors pins the exact construction. *(Original question kept below.)*
   **Does our signer reproduce Skattestyrelsen's double-hash construction byte-for-byte?**
   Not a design question — an **acceptance test**. The authority publishes a signature validation
   script and a sample `saf-t.zip`, and names "not using it" as a classic pitfall. **D1's dev-key
   signer is not done until it validates against that script** (`CONFIRMATIONS.md` U11). Belongs to
   item 2b, recorded here because it constrains the signing port's shape.
9. 🆕 **Does the signature chain survive certificate rotation, and how?** OCES3 certificates expire
   every **3 years**; the journal must be retained **5**. So a `(company, register)` chain
   *necessarily* spans more than one certificate within its own retention window. Does the chain
   continue across the boundary or re-seed? Must superseded certificates stay retrievable for
   verification? Do signatures made before a revocation survive it? **No source answers this**
   (`FINDINGS.md` §4.1, U16 — the reading there is inference from field semantics, not a stated
   rule). 2b's job is **not** to resolve it, but the schema must not foreclose it: `keyVersion` is
   load-bearing, and **chain segment boundaries must be representable**.
   🟡 **Half-answered by 2b:** segments *are* representable — `chain_segment` rows carry the key
   and `closed_at`, and `walkChain` walks across them. **Whether** the chain continues or re-seeds
   at rotation is still U16, unanswered by any source.

> **The ERD is `docs/ERD.md`.** It was item 2b's deliverable (U-6), drawn from the frozen event
> contract, and is machine-checked against every migration in `db/migrations/` (currently `0001`
> through `0008`) by `tests/compliance/field-contract.test.ts`. This note used to say no ERD existed,
> which was true before 2b.
