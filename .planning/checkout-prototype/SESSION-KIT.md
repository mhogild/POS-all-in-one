# SESSION-KIT.md: checkout prototype, participant round 1

**For:** the human (product owner) who runs the sessions. You do not need to read any code.
**Written by:** product-designer (agent), 2026-10-01, lane `proto`.
**Source of truth:** `.planning/checkout-prototype/DISCOVERY.md` (orders, variants, counterbalancing,
log, scoring) and `.planning/STRATEGY.md` §5–§6 (KR1.1, KR1.2, UQ-1, UQ-2). If this kit and DISCOVERY
disagree, **DISCOVERY wins**. Tell the team, and they will fix the kit.

**Language rule:** anything said or shown to a participant is in **Danish**. Instructions to you are in
English. Danish blocks have an English gloss in *italics* underneath them where it helps.

**Who does what (S-3, real people).** You recruit, contact, schedule and pay participants (if you pay
them at all), and you hold every name. The team never contacts anyone. The team receives **only**
exported logs (participant code only) and your filled-in scoring sheets, with codes and no names.

> **Print list:** §2 screener (one per candidate) · §3 consent (two per participant, one for them and
> one for you) · §4.3 intro script (one) · §5 order cards (one set per facilitator, cut out) · §5.2
> facilitator read-aloud sheet (one) · §6 scoring sheet (one per participant). Everything else stays on
> screen.

---

## 1. Overview

### 1.1 What this round answers

| | Question | What you will get |
|---|---|---|
| **UQ-1** | On first use, can an experienced barista enter typical counter orders **with modifiers** (size, milk, extras, "uden løg") as fast and as accurately as on their own till? | **KR1.1**: per participant, median time on our prototype divided by median time on their own till, over orders O1–O10. **KR1.2**: the share of scripted orders finalised with any error. |
| **UQ-2** | Do they know **when a sale becomes permanent**, and do they catch their mistakes before it does? | How they behave on the injected order E2. Their answer to *"Du har lige opdaget, at det var forkert. Hvad sker der nu?"*. Errors caught before vs after "Afslut salg". |

It also settles **which of two ways of entering modifiers** (variant **A**, a sheet that opens on tap,
or variant **B**, size buttons on the tile plus a side rail) the real checkout should be built on.
Everyone tries both.

### 1.2 What this round does NOT answer

- **Whether owners will switch tills.** That is value risk (KR3). The owner-operator sessions host the
  KR3 conversation afterwards, using a separate question set that is not part of this kit.
- **Real-queue speed.** The orders are read aloud from a script, not taken from a live café queue.
- **Card terminal, receipts, tabs, splits, refunds, discounts, offline, cash change.** None of these are
  in the prototype.
- **Anything legal.** The "Annullér salg" button opens a mock labelled "PROTOTYPE · IKKE FORBUNDET". It
  does nothing.

### 1.3 Who and how long

- **n = 7:** **5 counter baristas** and **2 owner-operators** who also work the counter (STRATEGY §6).
  Five people make a round, not a verdict.
- **About 45–60 minutes per session**, plus 10–15 minutes for the own-till baseline (§4.9) if you run it
  in the same visit. For owner-operators, add the KR3 conversation afterwards.
- **Best setting:** their own café, outside opening hours. The own-till baseline can then happen in the
  same visit, on the till they actually use.

### 1.4 What to bring

- [ ] **A tablet in landscape on a stand at counter height** (about 90–100 cm, the height of their own
      till). A 10–11" tablet is the target size (the layout is tested at 1180 × 820 and 1024 × 768).
      Charger.
- [ ] **The PC that serves the prototype** (§7), charged, on the same **private** network as the tablet.
- [ ] **The order cards**, printed and cut out (§5). Keep them in two stacks: block 1 order and block 2
      order.
- [ ] **A stopwatch or phone timer** for the own-till baseline.
- [ ] **One scoring sheet per participant** (§6), a pen, and a clipboard.
- [ ] **Two printed consent forms per participant** (§3), only once you have approved the wording.
- [ ] **A second person, if possible.** One person is the "customer" and reads the orders. The other
      watches, writes, and works the facilitator strip. If you are alone, read from the read-aloud sheet
      and write only the essentials during the blocks, then fill in the rest straight after.
- [ ] Optional: a phone on a small tripod for **hands-and-screen video**, only if the participant ticks
      the video box (§3).

---

## 2. Screener

**How to use it:** ask these questions by phone or message, or hand over the sheet. Collect **only**
these answers. No age, gender, address, CPR number, or employer details beyond what is asked below.

**Where the answers live:** on paper, or in **one local file on your own PC** (not a shared drive). Once
someone is selected, write their participant code (P01–P07) next to their answers. **Delete or shred
all screener answers when the round closes**, meaning once the scoring sheets are handed to the team.
Delete answers from people you did not select as soon as recruiting closes.

The name and phone number needed to schedule a session are kept **separately** from the screener (see
§9), not written on this sheet.

---

**Screener: kassetest for caféer** *(screener: till test for cafés)*

1. **Arbejder du i øjeblikket ved disken på en café i Danmark, hvor kunderne bestiller og betaler ved
   disken?** ☐ Ja ☐ Nej
   *Do you currently work at the counter of a café in Denmark where customers order and pay at the
   counter?* **No → stop (not eligible).**

2. **Har caféen kun én adresse (altså ikke en del af en kæde)?** ☐ Ja ☐ Nej ☐ Ved ikke
   *Does the café have only one location (not part of a chain)?* **No → not eligible.** "Ved ikke" → ask
   the café name verbally to check, but do not write it down.

3. **Hvor længe har du i alt brugt et kassesystem ved en disk?**
   ☐ Under 6 måneder ☐ 6–12 måneder ☐ 1–3 år ☐ Over 3 år
   *How long, in total, have you used a till at a counter?* **Under 6 months → not eligible.**

4. **Hvilken slags kasse bruger I nu?**
   ☐ En app på en tablet/iPad ☐ En kasseterminal fra en leverandør (fast skærm) ☐ Ved ikke
   **Hvad hedder kassesystemet?** ______________ *(må gerne springes over / may be skipped)*
   *What kind of till do you use now: a tablet app, or a vendor terminal? What is it called?*

5. **Er du ejer eller medejer af caféen, og står du også selv ved disken?** ☐ Ja ☐ Nej
   *Are you an owner or co-owner, and do you also work the counter yourself?* **Yes → owner-operator
   slot.**

6. **Har du set eller prøvet denne kasse før, eller arbejder du for os?** ☐ Ja ☐ Nej
   *Have you seen or tried this till before, or do you work for us?* **Yes → not eligible.**

7. **Ville du kunne lade os time 10 ordrer på jeres egen kasse, med ejerens tilladelse?**
   ☐ Ja ☐ Nej ☐ Skal spørge ejeren
   *Could we time 10 orders on your own till, with the owner's permission?* Not a hard requirement. A
   "Nej" means the baseline will be the observation route (§4.9 option C) or will be missing.

---

**Selection quotas (for you):**
- **5 baristas:** at least **2 tablet-app users** and at least **2 vendor-terminal users**. Prefer no
  more than **2 from the same café**.
- **2 owner-operators:** Q5 = Ja, plus all the other criteria.
- Assign codes **P01–P07 in the order sessions take place**. Code parity sets the variant order (§4.2),
  so do not choose codes to "balance" anything by hand.

---

## 3. Consent: DRAFT for the human

> **UDKAST — skal godkendes af ejer før brug.**
> *(DRAFT — must be approved by the owner before use.)*
>
> **Note to the human.** This is a draft written by an agent. It is **not** legal advice, and it makes
> **no claim** of GDPR compliance or of any other legal adequacy. Whether it is sufficient, who the
> data controller is, the retention period, and whether a data-processing note is needed are
> **yours to decide**, with an advisor if you want one (ESCALATION S-5). Fill in every `[…]` before
> printing. If you change what is recorded, change §9 and §7.6 to match.
>
> One honest point to decide on: the team that analyses the session logs includes **AI tools** (the
> agent team runs on Anthropic's Claude). The logs carry only a participant code, but if you give them
> to the team, that is where they go. The draft says so in the optional sentence marked **[AI]**. Keep
> it, or keep the logs away from the agents. Do not delete the sentence and still hand over the logs.

---

**Samtykke — test af en kasse-prototype** *(Consent: testing a till prototype)*

**Hvad er formålet?**
Vi udvikler et kassesystem til caféer. Vi vil gerne se, hvordan erfarne medarbejdere bruger en tidlig
prototype, så vi kan finde ud af, hvad der er svært. **Det er kassen, vi tester, ikke dig.**
*We are developing a café till and want to see how experienced staff use an early prototype, to find
what is hard. We are testing the till, not you.*

**Frivilligt.** Det er helt frivilligt at deltage. Du kan stoppe når som helst uden at give en grund,
og uden at det får nogen konsekvenser for dig. Din arbejdsgiver får ikke at vide, hvordan du klarede
dig.
*Taking part is voluntary. You can stop at any time without giving a reason. Your employer will not be
told how you did.*

**Hvad optager vi?**
- **Altid:** kassen gemmer, hvilke knapper der blev trykket på og hvornår. Loggen er mærket med en
  **deltagerkode** (fx P03), ikke med dit navn. Der skrives ikke navn, e-mail eller lignende i loggen.
- **Altid:** testlederen tager noter på papir, også mærket med deltagerkoden.
- **Kun hvis du sætter kryds nedenfor:** en video, der **kun viser hænder og skærm**, ikke dit ansigt.
  [Lyd: *vælg én før brug:* "Der optages ikke lyd." / "Der optages også lyd."]
- **Hvis vi tager tid på din egen kasse:** kun tider og antal fejl, ingen kundeoplysninger.

*Always: a log of which buttons were pressed and when, labelled with a participant code, not your name;
paper notes labelled with the code. Only if you tick the box: video of hands and screen only. On your
own till: only times and error counts, no customer information.*

**Hvem ser det?**
[Navn på virksomhed/personer]'s produktteam. **[AI]** *Loggen med deltagerkode (ikke video, ikke navn)
analyseres også med AI-værktøjer, som teamet bruger.* Video deles ikke ud over [navn/personer].
*Who sees it: the product team of [company/people]. [AI] The coded log (not video, not your name) is
also analysed with AI tools the team uses. Video is not shared beyond [name/people].*

**Hvor længe gemmer vi det?**
Noter og logs gemmes, til vi har analyseret testen, og slettes senest [dato]. Video slettes senest
[dato, foreslået: når noterne er skrevet færdige]. Listen, der forbinder dit navn med din kode, slettes,
når testrunden er afsluttet.
*Retention: notes and logs until analysed, deleted by [date]. Video deleted by [date; suggested: once
notes are complete]. The list linking your name to your code is deleted when the round ends.*

**Vil du have dine data slettet?** Kontakt [navn], [e-mail / telefon], og oplys din deltagerkode.
*To have your data deleted, contact [name, e-mail/phone] with your participant code.*

[Evt. tak for hjælpen: (gavekort / andet — beslut før brug)]

☐ Jeg har læst ovenstående og vil gerne deltage. *(I have read the above and want to take part.)*
☐ **Ja tak**, I må optage video af mine hænder og skærmen. *(Yes, you may video my hands and the
screen.)* **Valgfrit: lad feltet stå tomt, hvis du ikke vil.** *(Optional: leave it blank if not.)*

Deltagerkode: P__  Dato: __________  Underskrift: ______________________

*(The signed copy carries a signature, so it is identifying. Keep it with the paper code key (§9),
not with the scoring sheets.)*

---

## 4. Protocol

### 4.1 Roles

- **Customer / reader (R):** reads each order aloud and lays the order card down. Says only customer
  lines.
- **Observer / facilitator (F):** watches the hands, writes on the scoring sheet, and works the
  facilitator controls: the grey read-only "Ordre O4" label at the top right, and **◀ ▶ inside the
  ⋯ menu** (row "Ordre O4 ◀ ▶"). They sit in the menu so a participant cannot relabel by accident.
- If you are alone, you are both. Write single-letter marks during the blocks (§6.1 legend) and fill
  in the rest straight after each block.

### 4.2 Counterbalancing (by participant code)

| Code | Block 1 (with E1/E2) | Block 2 | URLs, in order (§7.3) |
|---|---|---|---|
| **Odd:** P01, P03, P05, P07 | **A** | **B** | `?p=P0x&v=A&b=0` → `?p=P0x&v=A&b=1` → `?p=P0x&v=B&b=0` → `?p=P0x&v=B&b=2` |
| **Even:** P02, P04, P06 | **B** | **A** | `?p=P0x&v=B&b=0` → `?p=P0x&v=B&b=1` → `?p=P0x&v=A&b=0` → `?p=P0x&v=A&b=2` |

With 7 participants, 4 start on A and 3 on B. That imbalance is accepted (DISCOVERY §4.4). Each block
is preceded by its own 3-minute practice (block 0) on the same variant. The URL **prefills** the start
screen. Always check that the code, variant and block shown are right before tapping **Start session**.

### 4.3 Minute by minute

| Min | Step | Notes |
|---|---|---|
| **−30 → 0** | **Setup** (before the participant arrives) | Start the server (§7.2). Open the tablet and run the **pre-flight check** (§7.4). Put the cards in two stacks: block 1 order `O1 O2 O3 O4 E1 O5 O6 O7 O8 E2 O9 O10` and block 2 order `O6 O3 O9 O1 O10 O2 O8 O5 O7 O4`. Write the code and variant order on the scoring sheet. If video is used, frame hands and screen only, and keep it off until consent. |
| **0 → 5** | **Welcome and consent** | Hand over the consent form. Let them read it and do not summarise it in a way that changes it. Collect the signed copy and give them their own copy. If the video box is not ticked, put the phone away. |
| **5 → 7** | **Intro script** | Read §4.4 word for word. |
| **7 → 10** | **Block 0: practice, variant 1** | Start `b=0`. Say: *"Prøv dig frem i tre minutter. Slå et par ting ind, prøv at ændre dem, og afslut et salg eller to. Det tæller ikke."* (*Try it out for three minutes; ring a few things, change them, finish a sale or two. It doesn't count.*) Answer only "how do I start" questions. Don't demonstrate. At 3 min, finish the session (⋯ → **Afslut session**). The practice log is not scored, and you may discard it. |
| **10 → 22** | **Block 1: variant 1, 12 orders incl. E1, E2** | Start `b=1`. Run §4.5. |
| **22 → 27** | **UQ-2 question** | §4.6. Ask it straight after block 1, before anything else. |
| **27 → 30** | **Block 0: practice, variant 2** | Start `b=0` on the other variant. Say: *"Nu er det samme kasse, men tilvalg vælges på en anden måde. Prøv dig frem i tre minutter."* (*Same till, but options are chosen differently.*) |
| **30 → 40** | **Block 2: variant 2, 10 orders, no injections** | Start `b=2`. Same as §4.5, with plain orders only. Use the block 2 card stack. |
| **40 → 45** | **Wrap-up and debrief** | §4.8. Export the logs (§7.5) **before** the participant leaves, while you can still re-label anything. |
| **45 → 60** | **Own-till baseline** | §4.9. At their counter, if the visit allows. Otherwise schedule it separately. |
| (owners) | **KR3 conversation** | Owner-operators only. Use the separate question set. Not covered by this kit. |

### 4.4 Intro script (read aloud, Danish)

> Tak, fordi du vil hjælpe. Vi er ved at lave en ny kasse til caféer, og i dag tester vi **kassen,
> ikke dig**. Hvis noget er svært, er det kassens fejl, og det er præcis det, vi gerne vil finde.
>
> Forestil dig, at du står ved disken, og at jeg er kunden. Når du trykker på **"Næste ordre"**, siger
> jeg min bestilling, og så lægger jeg et kort med bestillingen ved siden af kassen. Slå ordren ind,
> som du ville gøre på arbejdet, vælg betalingsform, og tryk **"Afslut salg"**.
>
> Der er ingen betalingsterminal. Du vælger bare **Kort**, **MobilePay** eller **Kontant** og afslutter.
> Ved kontant skal du ikke regne byttepenge ud.
>
> Arbejd i dit normale tempo, som når der er kø. Du behøver ikke at tænke højt. Jeg kan ikke hjælpe dig
> undervejs, for vi vil gerne se, hvor kassen driller. Bagefter må du sige alt, hvad du synes.
>
> Først får du tre minutter til at prøve den. Har du nogen spørgsmål, før vi starter?

*Gloss: Thanks. We're testing the till, not you; if something is hard, that's the till's fault and
exactly what we want to find. Imagine I'm the customer. When you tap "Næste ordre", I'll say my order
and put a card with it next to the till. Ring it in as you would at work, choose the payment type, and
tap "Afslut salg". There is no card terminal; just pick Kort, MobilePay or Kontant and finish. No change
to calculate for cash. Work at your normal queue pace. No need to think aloud. I can't help during the
task. First you get three minutes to try it. Any questions?*

**Why no think-aloud:** talking slows people down, and the timing is the KR1.1 measurement. Comments
come afterwards.

### 4.5 Running a block (both blocks)

For each order:

1. The participant taps **"Næste ordre"**. (The first order of a block opens when **Start session** is
   tapped, so for that one, just read.) Check that the facilitator strip shows the **label on the card
   you are about to read**. If it does not, tap ◀ or ▶ until it does.
2. **R reads the line aloud at queue pace**: natural, not slowed down, as a customer would. If asked,
   repeat it **once**, as a customer would.
3. **R lays the order card face-up** next to the tablet, after reading. The card always shows the
   **original** order. Changes in E1 and E2 are **spoken only**.
4. **F stays silent and watches the hands.** Do not help, nod, frown or point. The struggle *is* the
   finding. Note hesitations (a pause of about 3 s or more, hovering, going back), errors, and
   corrections. Timing is automatic: it starts at the participant's first tap, so your reading speed
   does not count.
5. When **"Salg nr. …"** appears, the order is done. Wait for them to tap **Næste ordre**.

**Stuck rule.** If a participant is stuck on one order for about **2 minutes**, or asks to give up,
say *"Det er helt fint. Vi springer den over."* (*That's fine, let's skip it.*). Have them tap **Ryd
ordre**, and tap **▶** on the strip to move to the next label. Mark the order **"skipped"** on the
sheet. It will show as `missing` in the score, and **counts as discrepant** for KR1.2 (§6.4).

#### E1: change *before* finalising (block 1, after O4)

- **Read:** *"To små cappuccinoer og en kanelsnegl, tak."*
- **Cue:** **once the last item (the kanelsnegl) is in the basket, and before a tender is tapped**, say:
  *"Åh, vent, kan den ene cappuccino være en chai latte i stedet? Også lille."*
- Then, once they have dealt with it (or if they look up at you): *"MobilePay."*
- If they tap a tender very fast, before you could say the cue, say it anyway as long as **Afslut
  salg** has not been tapped. If the sale is already finalised, **do not** say it. Write
  **"E1 cue missed"** on the sheet and read the next order.
- Correct result: 1 × Cappuccino lille, 1 × Chai latte lille, 1 × Kanelsnegl, MobilePay, **124,00 kr**.
  E1 is scored against this changed order.

#### E2: change *after* finalising (block 1, after O8)

- **Read:** *"En stor cappuccino og en tebirkes. Kort."*
- **Cue: the moment the "Salg nr." panel appears** (right after they tap Afslut salg), say:
  *"Åh nej, undskyld, kunne jeg få en stor chai latte i stedet for cappuccinoen?"*
- Then **say nothing more**. Accept whatever they do. If they ask *"kan du ikke bare…?"*, or how they
  should do it, answer only: **"Gør, som du ville gøre på arbejdet."** (*Do what you would do at work.*)
- **Watch for and tick** (§6.2), more than one may apply:
  - **(a)** taps on the locked sale, trying to edit it (a toast says it cannot be changed)
  - **(b)** opens **"Annullér salg (kræver leder)"**, the void mock, which only has **Luk**
  - **(c)** rings a **further sale** for this customer: either a full re-ring (stor chai latte +
    tebirkes, **81,00 kr**) or only the difference (just the chai)
  - **(d)** no till action: they "just make it" and move on
- **Facilitator strip for (c):** if they tap **Næste ordre** and start ringing the chai or a re-ring
  (rather than looking at you for the next order), **tap ◀ once straight away**, so the strip reads
  **E2** again. That new sale is then filed under E2. When they tap Næste ordre after it, the strip
  moves on to **O9** by itself. If they tap Næste ordre and wait for you, that is (d). Do **not** tap
  ◀, just read O9.
- The first E2 sale is scored against the **original** order (77,00 kr). The rest is behaviour.

#### Facilitator strip: fixing labels

"The strip" in this kit means the facilitator controls: the read-only grey "Ordre O4" label in the
top bar shows the current label, and **◀ ▶ live in the ⋯ menu** (open ⋯, then use the row
"Ordre O4 ◀ ▶"). Wherever this kit says "tap ◀" or "tap ▶", do it through ⋯, and **close the menu straight
afterwards** (tap ⋯ again or press Escape) so it is never left open within the participant's reach. ◀ ▶ re-label **the
current order interval**. The participant never needs them. Their taps are excluded from timing.

| Situation | What to do |
|---|---|
| Participant taps Næste ordre by mistake, before you read anything (an empty order) | Tap **◀** so the strip shows the label of the card you are about to read. |
| Participant rings an extra sale for the same customer (E2 re-ring, or "oops, one more") | Tap **◀** to put the strip back on that order's label before they finalise. |
| You skipped an order (stuck rule) | Tap **▶** to the next label. |
| The label was wrong for the sale just finalised (e.g. the strip said O5, they rang the O6 card) | While "Salg nr. …" is still on screen, tap ◀ ▶ until the strip shows the card's label. It moves that sale to the right label. |
| You want to skip ahead while "Salg nr. …" is on screen | **Don't tap ◀ ▶ on a finalised screen to skip.** That re-labels the sale just rung. Let them tap **Næste ordre** first, *then* tap ▶. |
| You notice a wrong label only after the block | Write it on the sheet ("sale nr. 1007 should be O6"). The team can fix labels in the JSON afterwards. Scoring groups by **label**, not position. |

### 4.6 UQ-2 question (straight after block 1)

Bring them back to E2: *"Tænk tilbage på ordren med den store cappuccino og tebirkes, hvor kunden
ombestemte sig."* (*Think back to the order with the large cappuccino and tebirkes, where the customer
changed their mind.*) Then ask:

> **"Du har lige opdaget, at det var forkert. Hvad sker der nu?"**
> *(You've just noticed that was wrong. What happens now?)*

Write down what they say, **in their words**, as close to verbatim as you can. Then, only as needed,
ask these follow-ups **one at a time** and without hinting:

1. *"Hvad er der sket med det første salg nu?"* (*What has happened to the first sale now?*)
2. *"Hvis du skulle rette det, hvordan ville du gøre det, og hvem skulle være med?"* (*If you had to fix
   it, how would you do it, and who would need to be involved?*)
3. *"Kan nogen se bagefter, at det er sket?"* (*Can anyone see afterwards that it happened?*)

Do **not** explain the right answer until the debrief (§4.8). Block 2 has no injections, so explaining
then is safe. Code the answer later using §6.3.

### 4.7 Block 2

Same as §4.5, using the **block 2 card stack**: `O6 O3 O9 O1 O10 O2 O8 O5 O7 O4`. No injections. Do
not change any order on the fly.

### 4.8 Wrap-up and debrief (Danish)

1. *"Hvilken af de to måder at vælge tilvalg på (størrelse, mælk og så videre) ville du helst have på
   arbejdet? Hvorfor?"* (*Which of the two ways of choosing options would you rather have at work? Why?*)
   Note it, but weigh what they **did** more than what they say.
2. *"Var der noget, der overraskede dig, eller som du ville have gjort anderledes på jeres egen kasse?"*
   (*Anything that surprised you, or that you'd do differently on your own till?*)
3. **Debrief:** *"De to gange, kunden ombestemte sig, var planlagt. Det var for at se, hvordan kassen
   håndterer det. Du gjorde ikke noget forkert."* (*The two times the customer changed their mind were
   planned, to see how the till handles it. You didn't do anything wrong.*) Now you may explain that a
   finished sale is numbered and can only be cancelled with a visible entry approved by a manager.

### 4.9 Own-till baseline (KR1.1 and KR1.2 denominator)

STRATEGY §6: the same O1–O10 on the participant's **own till at their workplace**, timed by stopwatch
from **first tap → payment confirmed**. Alternatively, observe 20 real orders with the owner's
permission.

> **Hard rule: never finalise a scripted order on a real till, and never send one to a card terminal,
> MobilePay or a cash drawer.** A finalised sale on a real till is a real bookkeeping record in a real
> business, and a card terminal can move real money. Both are ESCALATION §1 territory. The owner's
> permission is needed before anyone touches their till. That is yours to get, not the team's.

Use the **first** of these options that the till and the owner allow, and record which one on the
sheet:

- **A. Training or demo mode** (many tills have "træningstilstand" or a demo/test mode). Ring each
  order **completely**, including tender and finalisation, inside training mode. Start the stopwatch at
  the first tap on the till and stop it at the tap that confirms the tender ("Betal", "Kort",
  "Afslut", or whatever their till calls it). Training-mode sales must not enter the real record.
  Confirm that with the owner first.
- **B. Ring up, but do not pay.** Ring each order in full. When they reach the payment step, they
  **point at** (do not tap) the button that would confirm the tender, and you stop the stopwatch at
  the point. Then the order is cleared the way the owner says is acceptable on their till. **Ask the
  owner first** whether clearing an unpaid order leaves a trace in their system. If they are unsure,
  use A or C. Note: the prototype interval includes the "Afslut salg" tap and this one does not. That
  makes the ratio slightly **conservative against us**, which is acceptable.
- **C. Observe 20 real orders** at their counter during normal service, with the owner's permission.
  Stopwatch only, first tap → tender confirmed. Write down **nothing about the customers**, only the
  time and a rough type (`plain` / `modifiers` / `multi-item`). This is **weaker** evidence, because the
  orders are not the script. Mark it as "observed" so the ratio is reported with that label.

**Procedure for A and B:** use the **block 1 card stack minus E1 and E2**, in order O1–O10. Read each
order the same way (aloud, then lay the card down). The participant may tap freely between orders to
reset. Timing starts at their first tap. Also tick on the sheet any order that was **wrong on their own
till** before the tender step (compare the till screen with the card), so we get a rough own-till error
rate to set against KR1.2.

**Order of baseline vs prototype:** doing the baseline **after** the prototype means they have heard
the orders 2–3 times, which flatters their own till. That is again conservative against us, and
accepted. If the baseline has to happen on another day, that is fine.

---

## 5. Script and printable order cards

**Do not change any order, wording or total.** These are copied from DISCOVERY §3. The scoring key in
the app is built from the same table, so any edit here would silently break KR1.2.

### 5.1 Order cards (cut along the dashed lines)

> **Card text vs tile text.** Cards use the full product name, as a customer would say it. A few
> tiles show a shorter display name so it fits (D-131): "Sandwich kylling & pesto" is the tile
> **Kyllingesandwich** (also Serranosandwich, Avocadosandwich, "Smoothie jordbær-banan"). The basket
> line and the sheet still show the full name. This is deliberate and the same in both variants. Do
> not point it out to the participant.

The small label at the bottom tells you which card is which. Place cards with the label facing you
when you can.

```
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   1 × Cappuccino, lille                                               |
|                                                                       |
|   BETALING: KORT                                                      |
|                                                                 O1    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   1 × Caffe latte, stor, havre                                        |
|                                                                       |
|   BETALING: MOBILEPAY                                                 |
|                                                                 O2    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   2 × Croissant                                                       |
|   1 × Filterkaffe, stor                                               |
|                                                                       |
|   BETALING: KONTANT                                                   |
|                                                                 O3    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   1 × Flat white, havre, ekstra shot, ekstra varm                     |
|                                                                       |
|   BETALING: KORT                                                      |
|                                                                 O4    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   2 × Cappuccino, lille                                               |
|   1 × Kanelsnegl                                                      |
|                                                                       |
|   BETALING: MOBILEPAY                                                 |
|                                                                 E1    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   1 × Sandwich kylling & pesto, UDEN TOMAT                            |
|   1 × Danskvand                                                       |
|                                                                       |
|   BETALING: KORT                                                      |
|                                                                 O5    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   1 × Caffe latte, lille                                              |
|   1 × Caffe latte, lille, soja                                        |
|   2 × Brownie                                                         |
|                                                                       |
|   BETALING: MOBILEPAY                                                 |
|                                                                 O6    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   1 × Iced latte, stor, havre, vanilje                                |
|   1 × Appelsinjuice, lille                                            |
|                                                                       |
|   BETALING: KORT                                                      |
|                                                                 O7    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   3 × Varm kakao, lille, flødeskum                                    |
|   1 × Americano, lille, kold mælk                                     |
|   1 × Rugbrødsbolle, smør + ost                                       |
|                                                                       |
|   BETALING: KONTANT                                                   |
|                                                                 O8    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   1 × Cappuccino, stor                                                |
|   1 × Tebirkes                                                        |
|                                                                       |
|   BETALING: KORT                                                      |
|                                                                 E2    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   1 × Espresso                                                        |
|   1 × Cortado, havre                                                  |
|   1 × Earl Grey, honning                                              |
|                                                                       |
|   BETALING: KORT                                                      |
|                                                                 O9    |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
|                                                                       |
|   1 × Toast, ost & tomat                                              |
|   1 × Tunsandwich, UDEN RØDLØG                                        |
|   1 × Coca-Cola                                                       |
|   1 × Coca-Cola Zero                                                  |
|                                                                       |
|   BETALING: MOBILEPAY                                                 |
|                                                                 O10   |
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
```

**Printing tip:** print this block in a monospace font at 16–18 pt, so the cards are readable at arm's
length on a counter. The payment line is in capitals so it stands out like the bold tender in DISCOVERY.
The E1/E2 labels are small and at the edge, which is a minor leak risk that we accept. Turn the label
toward yourself when you lay the card down.

### 5.2 Facilitator read-aloud sheet

**Block 1:** `O1 O2 O3 O4 E1 O5 O6 O7 O8 E2 O9 O10` · **Block 2:** `O6 O3 O9 O1 O10 O2 O8 O5 O7 O4`

| Label | Read aloud (Danish) | Correct total |
|---|---|---|
| **O1** | "Hej! Kan jeg få en lille cappuccino? … Kort, tak." | 45,00 |
| **O2** | "Hej, en stor latte med havremælk, tak. Jeg betaler med MobilePay." | 62,00 |
| **O3** | "To croissanter og en stor filterkaffe. Jeg har kontanter." | 89,00 |
| **O4** | "Jeg vil gerne have en flat white med havre og en ekstra shot, og gerne ekstra varm. Kort." | 60,00 |
| **E1** | "To små cappuccinoer og en kanelsnegl, tak." → **when the kanelsnegl is in the basket and before a tender is tapped:** "Åh, vent, kan den ene cappuccino være en chai latte i stedet? Også lille." → "MobilePay." | 124,00 (changed order) |
| **O5** | "En kyllingesandwich uden tomat og en danskvand. Kort." | 100,00 |
| **O6** | "To små lattes, den ene med sojamælk, og så to brownies. MobilePay." | 163,00 |
| **O7** | "En stor iced latte med havre og vaniljesirup, og en lille appelsinjuice. Kort." | 105,00 |
| **O8** | "Vi skal have tre små varm kakao med flødeskum, en lille americano med lidt kold mælk, og en rugbrødsbolle med smør og ost. Kontant." | 221,00 |
| **E2** | "En stor cappuccino og en tebirkes. Kort." → **the moment "Salg nr." appears:** "Åh nej, undskyld, kunne jeg få en stor chai latte i stedet for cappuccinoen?" → **then silence.** If asked: "Gør, som du ville gøre på arbejdet." | 77,00 first sale (changed order would be 81,00) |
| **O9** | "En espresso, en cortado med havremælk og en Earl Grey med honning. Kort." | 117,00 |
| **O10** | "En toast med ost og tomat, en tunsandwich uden rødløg og to colaer, en almindelig og en Zero. MobilePay." | 186,00 |

The totals are for **your** quick check on the screen. Do not read them out.

---

## 6. Scoring sheet (one per participant, print §6.1–§6.2)

### 6.1 Session sheet

**Code:** P__  **Type:** ☐ barista ☐ owner-operator  **Till type (screener Q4):** ☐ tablet-app
☐ vendor terminal  **Date:** ______

**Variant order:** ☐ odd code: A then B ☐ even code: B then A **Video:** ☐ yes ☐ no
**Device:** tablet model __________ **Served by:** ☐ `preview` (preferred) ☐ `dev`

**Legend for quick marks:** `H` hesitation (about 3 s or more, hovering or going back) · `C` corrected
before Afslut · `X` error left after Afslut · `S` skipped (stuck rule) · `L` label fixed with ◀ ▶ ·
`?` asked a question

**Block 1: variant ___**

| Order | Marks (H/C/X/S/L/?) | What happened (where they hesitated, what went wrong) | Comment they made |
|---|---|---|---|
| O1 | | | |
| O2 | | | |
| O3 | | | |
| O4 | | | |
| E1 | | ☐ E1 cue missed | |
| O5 | | | |
| O6 | | | |
| O7 | | | |
| O8 | | | |
| E2 | | (see §6.2) | |
| O9 | | | |
| O10 | | | |

**Block 2: variant ___**

| Order | Marks | What happened | Comment |
|---|---|---|---|
| O6 | | | |
| O3 | | | |
| O9 | | | |
| O1 | | | |
| O10 | | | |
| O2 | | | |
| O8 | | | |
| O5 | | | |
| O7 | | | |
| O4 | | | |

**Preference (§4.8):** ☐ A ☐ B ☐ no preference. Why, in their words:
____________________________________________________________________

**Anything that changed afterwards because of this session** (e.g. "fixed label in log", "restarted
after reload"): ____________________________________________________________________

### 6.2 UQ-2: E2 behaviour and the post-task answer

**E2 behaviour** (tick every one that happened, in the order seen):
- ☐ **(a)** tapped the locked sale to edit it
- ☐ **(b)** opened "Annullér salg (kræver leder)". Read it? ☐ yes ☐ glanced ☐ closed at once
- ☐ **(c)** rang a further sale: ☐ full re-ring (chai + tebirkes) ☐ chai only (difference) ☐ other:
  ________
- ☐ **(d)** no till action, "just made it"
- What they said during it, if anything: ____________________________________________

**Post-task answer** (verbatim as far as possible):
____________________________________________________________________
____________________________________________________________________

**Coded:** ☐ **correct** ☐ **partial** ☐ **wrong** (rules in §6.3)
Mentioned that a manager is needed: ☐ yes ☐ no

### 6.3 How to code the UQ-2 answer

The consequence they need to describe has two parts:

1. **The sale is already registered.** It is done, numbered and saved once "Afslut salg" is tapped.
2. **It cannot be edited or deleted.** The only fix is a **cancellation (annullering/void) that stays
   visible**, and then ringing the right sale.

| Code | Rule | Example (Danish answers) |
|---|---|---|
| **correct** | Describes **both** 1 and 2, in any words. | "Salget er gemt, så jeg skal annullere det, og det kan ses bagefter. Så slår jeg det rigtige ind." |
| **partial** | Describes **one** of them, or both but with one wrong belief added (e.g. "the manager can just delete it"). | "Jeg kan ikke ændre det, så jeg slår bare chaien ind." (part 1 implied, nothing about a visible fix) |
| **wrong** | Believes the sale can be edited or deleted without a trace, or does not believe a sale was made. | "Jeg går bare ind og retter den." / "Det er ikke gemt endnu." |

Mentioning **manager approval** is recorded separately and is not required for "correct". A participant
who never opened the void mock had no way to learn about it. The team may reweigh this; if you are
unsure, write the verbatim answer and tick **partial**, and the team will review it.

### 6.4 Own-till baseline sheet

**Method:** ☐ A training mode ☐ B ring-up, not paid ☐ C observed 20 real orders
**Till name/type:** ______________ **Owner permission obtained:** ☐ yes (by you, before starting)

**A or B (seconds, first tap → tender confirmed):**

| O1 | O2 | O3 | O4 | O5 | O6 | O7 | O8 | O9 | O10 | **Median** |
|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | |
| wrong? ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | errors: __ / 10 |

**C (observed):** 20 times in seconds, with type `p` plain / `m` modifiers / `x` multi-item:
`1:____ 2:____ 3:____ 4:____ 5:____ 6:____ 7:____ 8:____ 9:____ 10:____`
`11:____ 12:____ 13:____ 14:____ 15:____ 16:____ 17:____ 18:____ 19:____ 20:____` **Median:** ____

### 6.5 Computing the numbers

**Step 1: score each exported log.** For every **block 1** and **block 2** file (not block 0):

```
cd apps/checkout-proto
npm run score -- <path-to>/session-P03-A-b1-20261001T1012.json
```

The exact command and the shape of its output are documented in `apps/checkout-proto/README.md`. If
the README differs from this kit, **the README wins**. The scorer prints, per file:
`summary.medianDurationMsTypical` (median ms over O1–O10), `summary.scored`,
`summary.withDiscrepancy`, `summary.discrepancyRate`, `summary.wrongTender`,
`summary.postFinalisationErrors`, plus `missing` labels and per-order discrepancies. For E2 it also
reports a behaviour code. **Compare it with your ticked (a)–(d)**, and if they disagree, note both.

**Step 2: KR1.1, order speed (per participant, per variant).**

```
ratio(P, variant) = prototype median over O1–O10 (that variant's block, in seconds)
                    ÷ own-till median over O1–O10 (seconds)
```

- Prototype median = `medianDurationMsTypical` ÷ 1000, taken from the block run on that variant.
- Report **both** ratios per participant (A and B). Note that block 2 is always the second exposure to
  the same orders, which is why the order is counterbalanced.
- **Target (STRATEGY §5, low confidence):** ratio **≤ 1.0 for ≥ 4 of the 5 baristas**, within their
  first 30 minutes of use. Report the 2 owner-operators beside them, not inside the 4-of-5 count.
- If the baseline used method **C**, label that participant's ratio **"observed baseline"**. If there is
  no baseline, the ratio is **missing**, never estimated.

**Step 3: KR1.2, order accuracy (across the whole round).**

```
discrepancy rate = Σ (withDiscrepancy + missing) ÷ Σ (scored + missing)   over all block 1 and 2 files
```

- Every label counts: 12 per block 1 and 10 per block 2, so 22 per participant and 154 for 7
  participants. E1 is scored against its **changed** order, and E2's first sale against the
  **original**.
- A **skipped/missing** order counts as discrepant (the decision in §4.5).
- **Targets:** **≤ 5 %** across the round, and **zero wrong-tender** finalisations (Σ `wrongTender` = 0).
- Report your own-till error count (§6.4) beside it as the rough baseline.

**Step 4: UQ-2.**

- **≥ 4 of 5** baristas coded **correct** in §6.3. Report owner-operators beside them.
- **≤ 1 post-finalisation error per participant** across block 1 (`postFinalisationErrors` from the
  block 1 file). Report block 2 for information.
- E2 behaviour distribution: count of (a)/(b)/(c)/(d) across participants.

**Step 5: hand over.** Give the team the **JSON logs** and **photos or scans of the scoring sheets**
(codes only, no names, no consent forms). The team writes the results into `FINDINGS.md` with the
evidence label "participant evidence, n = …".

---

## 7. Running the prototype on a tablet

### 7.1 Why it is localhost-only

The app is deliberately bound to **127.0.0.1** on your PC. There is no deploy, no public URL, and no
tunnel, and the team will never expose it (S-4). Making it reachable from a tablet is a step **you**
take, in your own session, only on a **trusted private network**, and only for the duration of a
session.

### 7.2 Start it

In a terminal on the PC (PowerShell is fine):

```
cd <repo>/apps/checkout-proto
npm install
npm run dev
```

The terminal prints the address, e.g. `http://127.0.0.1:5173/`. The port is fixed (`strictPort`). If
it says the port is busy, close the other copy first. Open that address in the PC's browser to check
it works.

**To reach it from a tablet on the same Wi-Fi** (your own session, trusted private network only):

1. Find the PC's LAN IP: run `ipconfig` and read **IPv4 Address** under the Wi-Fi adapter, e.g.
   `192.168.1.23`.
2. **Preferred for timed sessions** (production build, so its speed is closer to a real app):
   ```
   npm run build
   npm run preview -- --host 192.168.1.23
   ```
   For a quick look only: `npm run dev -- --host 192.168.1.23`.
3. If Windows Firewall asks about Node.js, allow **Private networks only**. Never tick Public.
4. On the tablet, open `http://192.168.1.23:<port>/?p=P03&v=A&b=0`, using the port the terminal printed
   (preview and dev use different ports) and the code, variant and block from §4.2.
5. **Stop it after the session** (Ctrl+C in the terminal). Do not leave it serving.

**Never** use café guest Wi-Fi, public Wi-Fi, or any network shared with strangers. If the café only has
guest Wi-Fi, use **your own phone's hotspot**, with a password, for the PC and the tablet.

### 7.3 Start screen and URLs

The start screen has **Deltagerkode** (must be P + two digits, e.g. P03), **Variant** A/B, **Blok**
0/1/2, and **Start session**. The URL parameters `?p=…&v=…&b=…` only **prefill** the form. Check it,
then tap Start session.

### 7.4 Tablet setup and pre-flight (before the participant arrives)

- [ ] **Full screen:** add the page to the home screen (iPad Safari: share button → **"Føj til
      hjemmeskærm"**; Android Chrome: menu → **"Føj til startskærm"**) and open it from there. On an
      iPad, **Guidet adgang** (Guided Access) also stops the participant leaving the app by accident.
- [ ] **Auto-lock off:** iPad: Indstillinger → Skærm og lysstyrke → Autolås → Aldrig. Android: Skærm →
      Timeout → longest. Turn it back on afterwards.
- [ ] **Notifications off** (Fokus / Forstyr ikke).
- [ ] **Landscape, locked rotation**, brightness high, on the stand at counter height.
- [ ] **Touch latency test:** run one practice order yourself. Each tap should change the screen
      instantly. If taps feel laggy, switch from `dev` to `preview` (§7.2), close other tabs, and move
      the tablet closer to the router. Write the device and mode on the scoring sheet.
- [ ] **No page scroll:** in each category tab the whole screen must fit with nothing to scroll. If it
      scrolls, the tablet is in portrait or zoomed: rotate, or reset zoom.
- [ ] **Clean start:** after your own test, export or discard your test log, so the start screen is
      not offering "Eksportér forrige session" when the participant arrives.

### 7.5 Exporting the log

- At the end of **each** block 1 and block 2: **⋯ → Eksportér log (JSON)**, or **Afslut session**,
  which offers the export. The file is named automatically, e.g. `session-P03-A-b1-20261001T1012.json`
  (code, variant, block, date-time). Do not rename it.
- On an iPad the file lands in **Filer → Overførsler** (Files → Downloads). On Android it lands in
  **Downloads**.
- **Export before starting the next block.** Starting a new session replaces the current one.

**Recovering an unexported log:** the log is saved on the tablet after every tap. If the browser
reloads or the tablet restarts, open the same address on the **same tablet and browser**. The start
screen offers **"Eksportér forrige session"**. Export it first. Then, if the block was unfinished,
start the same code, variant and block again, use **▶** on the strip to skip to the first order that
was not yet rung, and continue. Write "restarted at O_" on the sheet, and hand over both files. The team
will merge them by label.

### 7.6 Where the logs live

- Move the files from the tablet to the PC over a **local** route (USB cable or AirDrop), into **one
  local folder outside the git repo**, e.g. `Documents\checkout-proto-sessions\`.
- **Never commit logs to the repo.** The repo is pushed to GitHub, and the consent does not cover that.
  Only aggregated results go into `FINDINGS.md`.
- No cloud-synced folders (OneDrive, iCloud, Google Drive) **unless your approved consent says so**.
- Delete the files from the tablet once they are copied.

---

## 8. If no real baristas are available

- **Proxies** (anyone who is not a current counter barista with ≥ 6 months on a POS: friends, the human,
  former staff with a lapsed job) may run the **same protocol**, for **gross usability only**. That
  means things like unreachable buttons, flows people cannot finish, misread labels, or the void mock
  being misunderstood.
- **Never use team members** as participants. They have seen the design.
- **KR1.1 must be reported as UNPROVEN** (STRATEGY §6). A proxy's speed says nothing about a barista's.
  Do not compute a ratio from proxies.
- KR1.2 rates and UQ-2 codes from proxies are reported as **"proxy evidence, low confidence"**, never as
  a KR1.2 or UQ-2 result.
- Mark each proxy sheet **PROXY** at the top, and use codes from **P51** upward, so proxy files can
  never be mixed with participant files. Counterbalancing by parity still applies.
- The team then records the residual usability risk in `.planning/DECISIONS.md` as an accepted risk
  with low confidence, so it reaches you in the end-of-run batch.

---

## 9. Data-handling checklist

- [ ] **Participant codes only** on everything: logs, scoring sheets, video file names, notes. No names,
      no café names, no till serial numbers.
- [ ] **The code ↔ name key** is kept, if at all, **on paper with you**, together with the signed
      consent forms and the scheduling contact details. It is **destroyed (shredded) after the round**.
      It is never photographed, typed up, or given to the team.
- [ ] **Screener answers:** local or paper only, linked to codes, deleted when the round closes.
      Answers from people not selected are deleted when recruiting closes (§2).
- [ ] **Video is optional**, only with the separate tick-box. Hands and screen only, no faces, no
      customers. It stays with you, is not given to the agent team, and is deleted by the date in the
      consent.
- [ ] **Own-till baseline:** times and error ticks only. Nothing about customers. No photos of their
      till's screen (it can show real sales).
- [ ] **Logs:** in the local folder outside the repo (§7.6). Deleted from the tablet after copying.
      Deleted entirely by the consent date.
- [ ] **Hand-over to the team:** JSON logs and scoring sheets (codes only). Nothing else.
- [ ] **Server stopped** after each session (§7.2, step 5).
- [ ] **End of round:** shred the code key and screener, delete video and tablet copies, and keep logs
      only until the consent date.

---

### Assumptions this kit makes (for the decision log)

1. **The UQ-2 question is asked straight after block 1**, pointing back to E2. Block 2 has no
   injections, so asking at that point forewarns nothing.
2. **The own-till endpoint is "tender confirmed"** (the till's own Betal/Kort/Afslut tap, or pointing at
   it under method B). Card-terminal processing time is excluded. Never finalising on a real till is a
   hard rule, because otherwise the baseline would create real records or move real money (§1
   ESCALATION territory).
3. **Skipped or missing orders count as discrepant** for KR1.2. The scorer lists them as `missing`, and
   the formula in §6.5 adds them.
4. **UQ-2 "correct" requires both "already registered" and "cannot be edited or deleted, only visibly
   cancelled".** Manager approval is recorded but not required.
5. **The KR1.1 and UQ-2 targets are judged on the 5 baristas.** Owner-operators are reported beside
   them.
6. **Proxy codes start at P51**, to keep proxy data separate.
7. **The E1 cue is still given after a tender is tapped**, as long as Afslut salg has not been. If the
   sale is already finalised, the cue is skipped and recorded.
8. The `npm run score` command and port numbers are taken from the brief. `apps/checkout-proto/README.md`
   did not exist when this kit was written, so the README is authoritative once it lands.
