# S1-B-saft-5 — which certificate the sync server trusts per register

**Prepared:** 2026-10-31 by security-architect · **Raised by:** lane `saft`, 2026-10-11 (`lane/saft-next`
`.planning/lanes/saft/STATUS.md` § BLOCKED) · **Never sent until now** · **Blocks:** U-O1b only.
**Decision log:** D-570, D-571.

## The message (sent verbatim over the supervisor channel)

```text
[POS-all-in-one/saft] APPROVAL NEEDED - which certificate the server trusts when an offline till uploads its signed sales
Trigger: S-1 (how till signatures are authenticated: a trust decision in the threat model) and S-2 (it fixes which key each till holds and who may register it).

What we want to do. When a till comes back online and uploads the sales it signed offline, the server checks every signature against a certificate it already trusts for that one register. A batch signed with any other key is refused whole.

Why. Today nothing checks who signed. The sync check built so far (U-O1a, not yet on main) checks order and numbering only. Our chain walk trusts the certificate stored next to each sale (src/signing/chain.ts:169), and in our offline tests the till's certificate is simply copied to the server. A tampered till could make its own key, sign invented or edited sales, and pass. The app's database login may also add certificates freely (db/migrations/0004_role_grants.sql:34), so the trusted record must be something the upload path cannot write.

What we are NOT doing. Not deciding whose certificate Danish law requires an offline till to use (advisor question S5-23), how the key is protected on the till (a later S-2 ask), or how the till reaches the server over the network (a later S-1). Not fixing the known limit you accepted (D-326): a till holding its own key can still rewrite its own unsynced sales. Pinning stops a foreign key, not a dishonest till with its own pinned key. No offline sync ships before U-O2 and these answers.

If this is wrong. Too loose, and a forged offline chain is accepted as genuine. Too strict, or tied to a source we cannot run, and honest tills cannot upload.

The alternatives.
A. Per-register pinning. Each till makes its own key. At setup a manager approves registering that till's certificate for that register (manager PIN, journalled). Upload accepts only that certificate. A key change is a new registration; the old certificate is kept for checking history. One stolen till exposes one register.
B. One shared certificate per cafe, used by all its tills. Simpler setup, but every till holds the same key, so one stolen tablet can sign as any register in that cafe. Putting our own supplier certificate on tills is not a real option: Skattestyrelsen's key guideline forbids sharing the key, and one leak would hit every cafe (we must notify the CA and fix or withdraw from market).
C. Issuer trust. Accept any OCES3 certificate naming the cafe. Weakest: an OCES3 company certificate costs DKK 20 and the cafe owner can order one, so the person these rules guard against could sign a fake chain that passes. It also needs certificate-path and revocation checks on the server.

Our recommendation: A, high confidence. It is the only option where a forged upload fails unless the attacker has that till's own key, and it works with any certificate source the advisor names, as long as each till has its own key.
With A you also accept: (1) item 5 has no owner role, so registration is a manager action, and a lone manager may approve their own (D-474). A dishonest manager could register a key they control; it is journalled and listed for the owner. (2) U-O1b cannot merge before item 5's manager approval (U-A4/U-A5) is on main.

On A: U-O1b builds a per-register trusted-certificate record, written only by a manager-approved, journalled registration and never by the upload path, and checks every uploaded signature against it. On B or C: U-O1b checks against that trust root instead; B also needs a key-distribution design (a new S-2). On LATER: U-O1a ships alone, no offline upload is enabled, U-O1b waits. If the advisor's S5-23 answer rules out one key per till, this comes back to you.
Meanwhile: U-O1a integration and U-O2 planning continue.
Reply: A / B / C / LATER
```

Erratum (2026-10-31): the message above says Skattestyrelsen's key guideline "forbids sharing the key". That overstates it: V-10 §3.2 forbids sharing with other parties but permits a business owner using the supplier's keypair (item 9 FINDINGS §3.1 table, §4 table, U17), so whether our key on café tills counts as "sharing" is unsettled. The rejection of the supplier key on tills rests on V-10 §2 (the key must be the vendor's unique knowledge, properly protected), §3.3 (storage) and §3.5 (fleet-wide blast radius, possible market withdrawal). The driver sends the human a one-line correction.

## Corrections to the lane's 2026-10-11 draft

1. Line cite: `verifyAgainstCertificate` is `src/signing/dev-key-driver.ts:128-139` on `main` (draft: 122-133). The
   load-bearing call is `src/signing/chain.ts:169`.
2. The draft did not say the app login can already add certificates (`0004_role_grants.sql:34`) — the pin must not
   be writable from the upload path (THREAT-MODEL TM-F1).
3. Option B "one company OCES3/VOCES certificate" was ambiguous. Under item 9 the production certificate is
   the **supplier's** (FINDINGS §3.2, §7 condition 2). Putting it on every till conflicts with V-10 §2 (the private
   key must be the vendor's unique knowledge and properly protected) and §3.3 (never in plaintext, ideally in a secure
   module, access limited to privileged persons), and makes one stolen tablet a fleet-wide compromise with possible
   market withdrawal (V-10 §3.5). Whether it is also forbidden "sharing" under V-10 §3.2 is **unsettled**: §3.2
   forbids sharing with other parties but permits a business owner using the supplier's keypair (FINDINGS lines
   215, 264-266, 407; U17). B is restated as "one certificate per café".
4. Option C "subject names the company": under the supplier model the subject names the supplier, not the café.
   Restated as issuer trust over a café certificate, with the DKK 20 self-order attack stated.
5. "Registered by an owner action under item 5's authority": item 5 has no owner role. It is a `manager`
   action, self-approvable (D-474), and needs a new `AuthorityAction` value (AUTH-DESIGN §4.1 allows extension).
   `AuthorityGrant` is not on `main` yet (U-A4/U-A5).
6. Option A's "or a successor a pinned one signed" is dropped from the recommendation (D-571): it would let a
   compromised till key roll itself forward indefinitely.
7. Separated what this question does not decide: the legal certificate source (S5-23), on-device key custody
   (S-2), till–server transport (S-1). The D-326 residual is stated as not fixed by any option.

## Threat-model excerpt it rests on

- THREAT-MODEL §5 AC-2 (till rewrites its own unsynced chain — residual D-326), AC-3 (forged sync chain — GAP),
  AC-4 / TM-F1 / TM-F2 (the server-side twin).
- TB-3 (till ↔ sync server): today the till's `signing_key` and `chain_segment` rows are copied to the server as
  master data (`src/core/replay.ts:17`; `tests/offline/*.test.ts` `MASTER_TABLES`), so the till chooses the
  certificate it is verified against.

## What each answer commits the product to

- **A:** every till generates and keeps its own key (key never leaves the device: item 9
  §3.1's offline case); a setup ceremony per till with a manager PIN; a new `AuthorityAction`; a journalled
  registration event (SAF-T mapping goes to the advisor list); a pin record outside the upload path; rotation and
  replacement of a till = re-registration; U-O1b cannot merge before U-A4/U-A5. Needs one OCES3 (or advisor-named)
  certificate per till if S5-23 says offline tills must sign with OCES3.
- **B:** a key-distribution mechanism that puts one café key on every till of that café (a new S-2); one stolen
  till compromises the café's whole record; café-wide re-key on any loss; no per-register revocation.
- **C:** server-side X.509 path validation to the OCES3 CA plus revocation (OCSP/CRL, a network dependency at
  sync); an accepted forgery path for anyone able to order a certificate for the CVR; no per-register binding.
- **LATER:** no offline upload is enabled; U-O1a can merge alone; single-register offline (c) cannot ship.

## What U-O1b would build under each

- **A:** a `register_certificate_pin`-style record (name decided in design) keyed by `(company, cash register)`
  with certificate fingerprint, `valid_from`/`valid_to`, registering approver and grant id; written only by a
  manager-approved, journalled call; `verifySyncBatch` gains: every uploaded transaction's `signing_key` must
  match an active pin for its register, and every signature verifies against the **pinned** certificate (not the
  uploaded one); the upload path never inserts `signing_key`; forged-fixture tests from D-332 re-done with real
  signatures. Plus a decision on TM-F1 (narrowing `pos_app` on `signing_key`).
- **B:** a per-café trust root record; the same verification against it; no per-register binding check.
- **C:** a trust store of CA certificates, path validation, revocation lookup, subject-to-CVR matching.
- **LATER:** nothing.
