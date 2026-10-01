# Lane `o4` — DB-level journal immutability (SPEC O-4)

**Read first:** `.planning/lanes/_COMMON.md`. **Decision IDs:** D-170…D-189.

## Goal
Close **O-4** (`.planning/event-core-sale-contract/SPEC.md` §5, D-108): today journal immutability is
**application-layer only** — runtime guard `src/journal/append-only.ts`, lint
`tools/lint/no-journal-mutation.ts`, tests `tests/journal/`. A raw driver can `UPDATE`/`DELETE` a
journal row. O-4 must close before Milestone 1 exits (§ 64 stk. 3, bogføringsloven § 15 nr. 1–2).

## Scope
`research` → `plan` → `build` → `review`, artifacts in `.planning/journal-immutability/`.
- **Research** what the database itself can enforce on PGlite *and* Postgres 17: `BEFORE
  UPDATE/DELETE/TRUNCATE` triggers on every table in `JOURNAL_TABLES`, rules, event triggers against
  `DROP`/`ALTER`/`DISABLE TRIGGER`, and what a superuser/owner can still bypass. Prove each claim with a
  test that **attempts the mutation through a raw driver** and is refused (V-6 style: the 250-attempt
  harness from 2b's phase verification is the model).
- **Unit 1 (decide and build): triggers.** A migration that makes journal rows refuse
  UPDATE/DELETE/TRUNCATE at the DB layer, on both legs. Small, merge early — other lanes rebase over it.
- **Unit 2 (plan only, then STOP): role separation / `REVOKE` / connection credentials.** This
  changes database permissions and how the application authenticates to the database — **ESCALATION
  S-1 (permissions) and S-2 (credentials)**. Write the plan, then put **one** §4-format question in
  STATUS.md → *BLOCKED — needs human*, and do not build it until answered.

## Boundaries
- Anything that needs a **superuser** or a different migration role (event triggers need superuser on
  Postgres) is a role/credential change — it goes under unit 2's S-1/S-2 stop, not unit 1.
- Until unit 1 is merged **and** verified on Postgres 17, nobody calls the journal "DB-protected"
  (D-108). After: say precisely what is protected and what a DB owner can still bypass.
- Update `docs/CONTRACT.md` §7.5, `docs/ERD.md` §6, `docs/COMPLIANCE-MAP.md` J-14 to match reality.
- The custom lint deliberately does not scan `db/migrations/*.sql` — keep or change that consciously.

## Exit
Unit 1 merged via the driver; unit 2 planned and waiting at its S-1/S-2 question. Then stop.
