# Questions for a Danish advisor: a till system and bogføringsloven § 19

**Prepared:** 2026-12-20. **Status:** not sent to anyone.
**We need a written answer to question 1 before the product is generally available.** The other questions
can follow. We are software developers. We have not answered any of these questions, and our working notes
contain provisional readings that we have left out so that they do not steer you.

## The product

A till system for Danish cafés and small shops. It is in development. It has no customers, has recorded no
real sales, and has no price or terms of sale yet.

| It does, or is being built to do | It does not |
|---|---|
| Record each sale, payment, cancellation and correction in a signed electronic journal | Keep a double-entry ledger or post to accounts |
| Keep the issued receipts | Use a chart of accounts (kontoplan) |
| Produce X and Z reports and a cash count | Send or receive e-invoices |
| Let a manager download a summary (CSV) of sales, payment types and VAT, for one day or a period | Send anything to a bookkeeper or a bookkeeping system |
| Produce Skattestyrelsen's SAF-T cash register file. This is not finished | Handle payroll or supplier invoices |

- **Where records are kept:** today only on a development machine. The plan is servers we run, shared by many
  businesses. A later version would also keep records on the till while it is offline.
- **Who it is for:** any café or small shop in Denmark that wants it.
- **What is public:** a demo of the till screen with made-up data is on a public web page. Nothing is for sale.

## Question 1: does bogføringsloven § 19 apply to us?

> **Er produktet et "digitalt bogføringssystem" efter bogføringslovens § 2, nr. 6, og er vi "udbyder" efter
> § 2, nr. 7, så systemet skal anmeldes til Erhvervsstyrelsen efter § 19, før det markedsføres?**

*Is the product a "digital bookkeeping system", and are we its "provider", so that it must be notified to
Erhvervsstyrelsen before it is marketed?* Please also tell us:

- **a.** Does the answer depend on where records are kept, or on the CSV summary for the bookkeeper (S5-15)?
- **b.** Which added functions would change the answer?
- **c.** If § 19 applies, what counts as marketing? A public demo, a free trial, or only a sale? *(New question.)*

**The text we hold.** Retrieved 2026-08-27. "…" marks words our notes left out.

| Provision | Quote |
|---|---|
| Bogføringsloven § 2, nr. 6 | *"En digital service eller software, som indeholder funktioner, hvorved virksomheder kan registrere transaktioner og opbevare registreringer og bilag … på en server hos en udbyder eller en anden tredjepart."* |
| § 2, nr. 7 | *"En virksomhed, som markedsfører … et digitalt bogføringssystem her i landet på ensartede vilkår til en ubestemt kreds af virksomheder."* |
| § 19, stk. 1 | *"Udbydere af digitale bogføringssystemer har pligt til at sikre, at systemerne opfylder kravene til digitale bogføringssystemer efter § 15 … Udbyderne har endvidere pligt til at anmelde systemerne, inden de markedsføres her i landet, til Erhvervsstyrelsen med henblik på registrering efter § 20."* |
| § 15, nr. 3 (parts) | *"automatisk fremsendelse og modtagelse af e-fakturaer"* and *"kontering i overensstemmelse med en offentlig standardkontoplan"* |
| BEK 97/2023 § 2 (part) | Uses *"bogføre transaktioner"*, where the Act says *"registrere transaktioner"* |

**Please recheck the text in force** and any later changes. We have not checked since August.
Act: LOV nr 700 af 24/05/2022, `retsinformation.dk/eli/lta/2022/700`.
Order: BEK nr 97 af 26/01/2023, `retsinformation.dk/eli/lta/2023/97`.

## Why it matters, and what depends on the answer

§ 19 places its duty before marketing. An answer after launch could come too late.
We found no approval or registration scheme for suppliers in the VAT rules on till systems. Skattestyrelsen writes
about supplier declarations: *"Skattestyrelsen ikke godkender disse"* (supplier page, read 2026-08-27).

| If the answer is | Then we |
|---|---|
| **No** | Remove this barrier to launch. Keep to the limits you describe in 1b. |
| **Yes** | Do not launch before notification. Compare the product with all of § 15, then size the missing work. E-invoices and a standard chart of accounts are not in the product today. Act on 1c for the demo. |
| **It depends** | Choose, with your conditions in hand, between changing the product and notifying it. |
| **Unclear, ask the authority** | Ask for your help with a written question to Erhvervsstyrelsen. The launch waits for the reply. |

## Smaller questions, most important first

The order is our judgement: first what could stop a launch or force a rebuild. "§ 64" is
momsbekendtgørelsen § 64. Codes and letters in brackets are our references, listed at the end.

1. **Protection against changes.** On a till that stores its own records, our software detects changes but
   cannot stop the device's owner making them. Is that enough under § 64, stk. 2–3, and bogføringsloven § 15,
   nr. 1–2, also offline? *(D-186, S5-24; A, B)*
2. **Rules in force.** Does version 1.5.3 or 2.0 of Skattestyrelsen's technical description apply? Version 2.0 states
   no start date. *(S5-4, D-112; A, C)*
3. **Signing certificate.** If we sign with ours, not the shop's, does any § 64 liability move to us, and must
   Skattestyrelsen be told or agree? Must an offline till use the shop's own? *(FINDINGS §9, U17, S5-23; B, E)*
4. **Certificate change.** When one expires, is replaced or is revoked, does the signature chain continue, must
   the old one be kept, and do old signatures stay valid? *(U16; E)*
5. **Who is covered.** Are clothing shops (branch code 47.71)? How is the turnover limit measured? Which order
   last changed § 65? *(D-89, U2, U14; A, E)*
6. **Staff data.** Must staff be told that sign-ins and approvals are recorded? Is recording them required? How
   long is a former employee's name kept? *(AUTH-DESIGN §9, D-462; F)*
7. **Journal content.** Must it hold order changes before payment, catalogue price changes, and pausing or
   resuming an order? *(Q4, Q-S5-2, S5-31; G, H, I)*
8. **Z report, period.** Calendar day or since the last Z? Required daily? What does it reset? How are open orders
   and part payments shown? *(S5-14, S5-32, S5-36, S5-37; J, K)*
9. **Z report, counting.** How do returns, cancellations, training sales, reprints, article groups and empty
   periods count? Must a cash count be a signed transaction, or split by coin and note? What if no drawer is
   connected? *(S5-11 to S5-13, S5-34, S5-35, S5-38, G-Z4, G-Z7, D-913; J, K)*
10. **VAT.** What may be sold at 0 %, and how is it worded? May an add-on have another rate than its product?
    *(Q-S5-1, Q-S5-3, S5-6; C, H)*
11. **Receipts and cash.** Is the seller's address required? How are cash sales and refunds rounded? Does each
    payer of a shared bill need a receipt? Is a bill shown before payment a pro forma receipt?
    *(Q2, Q3, D-653, S5-29, S5-30; A, G, I)*
12. **Shared and unpaid orders.** When does a split purchase start? Who is the seller when several staff serve?
    How is a guest who leaves without paying recorded? *(S5-28, S5-33, ask 6-B; I)*
13. **Trial beside an existing till.** May it use the training marking, or must it record nothing?
    *(STRATEGY §8; L)*
14. **Offline numbers.** May receipt numbers be out of time order, or run per till? May unused ones be closed as
    signed cancellations? May an export be bounded by number? May a sale be completed on reconnection?
    *(S5-17 to S5-22, S5-25; B)*
15. **Voucher.** Is the day summary a valid voucher (bilag), and what must it identify? *(S5-16; K)*
16. **SAF-T file.** Which standard codes fit our sales, corrections, payments and events? Must every event name a
    person? What must one file cover? Does a zero sale need a payment line? Do old periods show the names and
    addresses of that time? Is the unit price with VAT?
    *(S5-1 to S5-3, S5-5, S5-7 to S5-10, S5-26, D-414, D-1010; A, C, M)*

**Sources**, under `.planning/`: A `DECISIONS.md` · B `offline-numbering/` (`RESEARCH.md` §5, `PLAN.md`) ·
C `lanes/saft/STATUS.md`, `saft-export/RESEARCH.md` §7 · E `vendor-registration-regime/FINDINGS.md` §1.2, §4.1, §8,
§9 (also question 1) · F `staff-authority/AUTH-DESIGN.md` · G `checkout/SPEC.md` §5 · H `menu-catalogue/SPEC.md` ·
I `open-tabs-split-bills/` (`SPEC.md`, `S1-ASK.md`) · J `day-end-reporting/SPEC.md` §10.1 · K `z-report/PLAN.md` ·
L `STRATEGY.md` · M `saft-export/PLAN.md`.

**Not known to us:** the full current text of § 15 and § 20, whether similar till suppliers have notified, and
what notifying costs or how long it takes.
