<!-- U-PT0. Research agent's report, 2026-12-19, unedited. Read the evidence labels before relying on a claim. -->
# Card-present provider for a Danish POS (accessed 2026-12-19)

## Verdict

**Build the Stripe Terminal adapter first (server-driven). Runner-up: Vibrant, as the Dankort route.**

- Stripe has the best documented crash recovery and a hardware-free simulator, and it can be polled from localhost.
- **Stripe does not process on the Dankort network.** Visa/Dankort cards run as Visa. Dankort-only cards will presumably fail (inference).
- If the first paying cafe must accept Dankort-only cards or get Dankort pricing, build Vibrant first.

**Evidence labels**
- **[P]** primary doc, full text read
- **[P~]** primary page, read through an automated extract; recheck exact wording before coding
- **[S]** search extract or third party
- **[I]** my inference

## Comparison

| | Dankort in person | Localhost Node, no webhook | Lookup after crash | No-hardware test | Danish price |
|---|---|---|---|---|---|
| **Stripe** | Co-badged only, via Visa | Yes, polling | Strong | Yes | 1.4% + 0.75 kr (EEA cards) |
| **Vibrant** | Yes, with own Dankort agreement | Yes, polling | By provider ID; own-reference lookup not found | Virtual terminal, access by email | Not found |
| **Adyen** | Yes; no referenced refunds | Yes, LAN or sync cloud | Strong | Not found for cards | Partly published |
| **Viva** | On request via sales | Yes, polling | By own `sessionId` | Not found | 1.9% + 0.1 kr |
| **SumUp** | Not listed | Probably | By own reference | Virtual Solo | 0.89%, Solo 599 kr |
| **Zettle** | Not listed | Unclear | Not found | Not found | 1.95%, reader 199 kr |
| **Nets/Nexi** | Yes | Unclear | Not found publicly | Credentials on request | 1% bundle |
| **Worldline** | In-store: not found | REST product exists | Not found | Not found | Not found |
| **Verifone** | Yes, historically | Not found | "Last transaction" command | Not found | Not found |
| **MobilePay** | Wallet, not a terminal | Yes, polling | By own reference | Test app, needs customer relationship | 0.99% |

## Provider detail

### Stripe Terminal
- **Denmark:** supported; "Stripe can support co-branded Dankort over the co-brand rails." [P] [regional](https://docs.stripe.com/terminal/payments/regional?integration-country=DK)
- **MobilePay:** not supported on Terminal. [P] [MobilePay](https://docs.stripe.com/payments/mobilepay)
- **Style:** REST to smart readers; poll the Reader or PaymentIntent, though webhooks are recommended. [P] [collect payments](https://docs.stripe.com/terminal/payments/collect-card-payment?terminal-sdk-platform=server-driven)
- **Idempotency:** `Idempotency-Key`, up to 255 characters. Keys are removed once at least 24 hours old. Changed parameters cause an error. [P] [idempotency](https://docs.stripe.com/api/idempotent_requests)
- **Recovery:**
  - Retrieve the PaymentIntent by ID. An authorised intent cannot be processed again. [P, collect payments]
  - Metadata search usually lags under a minute, and up to an hour in outages. Don't rely on it for read-after-write. [P] [search](https://docs.stripe.com/api/payment_intents/search)
- **Misleading errors:** `terminal_reader_timeout` can be a false negative, and `connection_error` can hide a successful authorisation. [P, collect payments]
- **Cancel:** refused with `terminal_reader_busy` during authorisation. [P, collect payments]
- **Offline:** not supported for server-driven. [P] [setup](https://docs.stripe.com/terminal/payments/setup-integration?terminal-sdk-platform=server-driven)
- **Simulator:** yes, in a sandbox, including declines and PIN flows. [P] [testing](https://docs.stripe.com/terminal/references/testing) What signup requires was not checked.
- **Price:** WisePOS E 1,499 kr, S700 1,899 kr. Non-EEA cards 2.9% + 0.75 kr. [P~] [pricing](https://stripe.com/en-dk/terminal)
- **Receipt:** structured EMV fields, not a ready-made text block. [P] [receipts](https://docs.stripe.com/terminal/features/receipts)
- **Amount changes:** on-reader tips work in Denmark and raise the final `amount`. `skip_tipping` disables them. [P] [tips](https://docs.stripe.com/terminal/features/collecting-tips/on-reader) Partial approval and surcharge: not found.

### Vibrant (still operating)
- **Dankort:** needs the merchant's own Dankort agreement and TOF number. [P~] [help](https://vibrant.io/help-centre/articles/how-can-i-enable-extra-payment-methods-(dankort-anyday-mobilepay-etc-)) The terminal then defaults to Dankort where possible. [P~] [Dankort](https://vibrant.io/integrations/integrations/dankort)
- **Contactless only in store** [S, Vibrant help centre]. Dankort-only cards are not addressed explicitly.
- **Style:** REST. Subscribe to a webhook or poll the payment intent by ID. [P~] [flow](https://docs.vibrant.io/vibrant/vibrant-sandbox/payment-flow.md)
- **Idempotency:** a key exists; its name, limits and lifetime were not found.
- **Cancel:** the docs conflict. Payment flow says `processing` can no longer be cancelled, but also describes a terminal cancel action.
- **Offline:** not documented, and terminal connectivity is not verified. [P~] [actions](https://docs.vibrant.io/vibrant/vibrant-sandbox/terminal-actions.md)
- **Sandbox:** email for a partner account, then create a `"virtual": true` terminal that simulates success. [P~] [sandbox](https://docs.vibrant.io/vibrant/vibrant-sandbox/getting-started-with-vibrant-sandbox.md)
- **Receipt:** formatted text, plus charge ID, brand, last four digits and authorisation code. [P~] [receipts](https://docs.vibrant.io/vibrant/vibrant-sandbox/receipts.md)
- Own-reference field, tipping and partial approval: not found.

### Adyen
- **Dankort:** supported, but with **unreferenced refunds only**. [P~] [methods](https://docs.adyen.com/point-of-sale/what-we-support/payment-methods)
- **Style:** direct LAN, or cloud. [P~] [Terminal API](https://docs.adyen.com/point-of-sale/design-your-integration/terminal-api.md) Synchronous cloud needs no webhook, but a client timeout above 150 s. [P~] [cloud](https://docs.adyen.com/point-of-sale/design-your-integration/choose-your-architecture/cloud.md)
- **Duplicate control:** `ServiceID`, 1–10 alphanumeric characters, unique per terminal for 48 hours.
- **Recovery:** `TransactionStatus` after 120 s (local) or 150 s (cloud), using the original `SaleID` and `ServiceID`. `NotFound` with matching IDs means the request probably never arrived. [P~] [status](https://docs.adyen.com/point-of-sale/basic-tapi-integration/verify-transaction-status)
- **Cancel:** can lose to approval; you must then refund. [P~] [cancel](https://docs.adyen.com/point-of-sale/basic-tapi-integration/cancel-a-transaction)
- **Offline:** store-and-forward exists, but not for most local schemes, and the merchant bears the risk. [P~] [offline](https://docs.adyen.com/point-of-sale/offline-payment)
- **Result:** unique transaction ID and receipt data; the result can be `Partial`. [P~] [payment](https://docs.adyen.com/point-of-sale/basic-tapi-integration/make-a-payment)
- **Price:** Dankort $0.13 plus a separately contracted rate; a minimum invoice applies, amount unpublished. [P~] [pricing](https://www.adyen.com/pricing)

### Viva
Its developer and help pages timed out, so this comes from search extracts.
- Dankort on request; no surcharge, cashback or offline. [S] [Dankort](https://euhelp.viva.com/en/articles/12841237-dankort)
- The till generates `sessionId` and polls for the result. [S] [Cloud Terminal API](https://developer.viva.com/apis-for-point-of-sale/card-terminals-devices/rest-api/)
- Webhook samples include transaction ID, masked PAN, tip amount and merchant reference. [S, Viva developer site]
- Plan fees vary. [S] [pricing](https://www.viva.com/da-dk/pricing)

### SumUp
- **Dankort:** absent from the Danish card list; not proof of refusal. [S] [pricing](https://www.sumup.com/da-dk/betalingsterminal-pris/)
- **Own reference:** `affiliate.foreign_transaction_id`. `READER_BUSY` blocks a second checkout for 60 s. Optional tipping. [P~] [create](https://developer.sumup.com/api/readers/create-checkout/)
- **Lookup:** by that reference; returns status, card type, last four digits and authorisation code. [P~] [transactions](https://developer.sumup.com/api/transactions/get/) Uniqueness is not stated.
- **Polling:** the Cloud API guide says final results need `return_url`, so polling needs a test.
- **Cancel:** asynchronous and unconfirmed. [P~] [Cloud API](https://developer.sumup.com/terminal-payments/cloud-api/index.md)
- Idempotency key: not found.

### Zettle
- Reader Connect is reportedly partner-gated. [S] [directory](https://supergood.ai/api-report-card/zettle) Official reference: not found.
- Dankort is not named on the price page. [P~] [prices](https://www.zettle.com/dk/priser)

### Nets/Nexi
- Connect@Cloud is in use on MOVE 3500, DESK 3500 and Lane 3000-type terminals. [S] [Nets support](https://support.nets.eu/article/how-to-setup-your-terminal-for-connectcloud) No public API specification found. Connect@Till: nothing current found.
- An integrator says Nets reports completion by webhook and test credentials come from support. [S] [Confirma](https://docs.confirmapay.com/doc-2202713)
- The SmartPOS cloud route also uses callbacks and needs Nexi coordination. [P~] [options](https://developer.nexigroup.com/smartpos/en-EU/docs/integration-options/)
- 1% covers Visa, Mastercard and Dankort, including an N950 terminal. [P~] [Nets](https://www.nets.eu/dk-da)

### Worldline/Bambora and Verifone
- Worldline's Samport is a REST API for tills; Danish coverage was not stated. [P~] [docs](https://docs.instore.worldline-solutions.com/)
- Verifone entered a Danish in-store partnership with Unzer in February 2026. [S] [Paypers](https://thepaypers.com/payments/news/unzer-and-verifone-launch-in-store-pos-solutions-in-denmark) Public Danish integration terms: not found.

### MobilePay (a second adapter, not a replacement)
- `reference`: 8–64 letters, digits or hyphens, unique per sales unit. `Idempotency-Key`: up to 50 characters; lifetime not found. [P~] [ePayment](https://developer.vippsmobilepay.com/api/epayment)
- Poll after 5 s, then every 2 s. [P~] [polling](https://developer.vippsmobilepay.com/docs/knowledge-base/polling-guidelines/) Payments expire after 10 minutes by default. [P~] [states](https://developer.vippsmobilepay.com/docs/APIs/epayment-api/api-guide/concepts/)
- **Authorised is not captured:** capture is a separate step. `AUTHORIZED` stays even after cancel or refund, so check the aggregate amounts.
- `cancelTransactionOnly` avoids releasing an already authorised payment. [P~] [cancel](https://developer.vippsmobilepay.com/docs/APIs/epayment-api/api-guide/operations/cancel/)
- Testing needs API access through a customer relationship. [P~] [test](https://developer.vippsmobilepay.com/docs/knowledge-base/test-environment/)
- Physical payments cost 0.99%. Extracts conflict on whether a January 2027 change applies. [P~] [pricing](https://vippsmobilepay.com/da-DK/pricing)

**Also worth a call:** Surfboard says Dankort is on by default on its Danish Android terminals. [P~] [release](https://surfboardpayments.com/knowledge-hub/dankort-release)

## Why this order [I]

1. The crash gap is the hardest requirement. Stripe documents each failure, and the simulator lets you test much of it now.
2. Adyen matches it on recovery, but the minimum invoice and commercial process look poor for single cafes, and Dankort refunds need separate handling.
3. Vibrant best matches a small Danish cafe, but its public docs leave idempotency and own-reference recovery unproven.

**What would flip it**
- **To Vibrant:** written answers on key lifetime, lookup by our reference, Dankort-only cards and price, plus a passed kill-the-process test.
- **To Viva:** confirmed Dankort activation and fees for small merchants, and readable session docs.
- **To Adyen:** an acceptable minimum invoice, or a need for LAN or store-and-forward.
- **Away from Stripe:** a pilot cafe with meaningful Dankort-only volume. The Dankort-only share was not found. The competition authority's 2024 report puts co-badged cards at three in five transactions. [S] [KFST](https://kfst.dk/media/4qgjicmw/20240920-betalingsrapport-2024.pdf)

## What the port must support [I]

**States:** `created`, `pending`, `approved`, `declined`, `cancelled`, `expired`, `unknown`. Track authorised, captured and refunded amounts separately.

1. **Save the attempt before any network call:** our reference, amount, currency, terminal and idempotency key.
2. **Save the provider ID before starting the terminal.** For Stripe: create the intent, save its ID, then process it. If the crash falls between create and save, replay the same create within 24 hours.
3. **A timeout means `unknown`, never `declined`.** Query before retrying; never start a second attempt while one is unresolved.
4. **Reconcile at startup** and on operator request. Block closing the sale until it resolves or a manager records an outcome.
5. **Cancel is a request.** Its result may be `approved`; then record the sale or refund it.
6. **Compare approved with requested amount.** Disable tipping at first, and treat a mismatch or partial approval as an exception.
7. **Recording is idempotent** on provider plus provider transaction ID. Enforce uniqueness ourselves.
8. **Refunds are separate attempts** with their own reference and `unknown` state, with or without a link to the original.
9. **Polling must be sufficient;** webhooks only speed things up.
10. **Capabilities are declared per adapter:** offline, tips, partial approval, linked refunds, receipt text.
11. **Store only** brand, last four digits or masked PAN, authorisation code, references and receipt data.

**Two design consequences [I]**
- Every cloud option puts a provider secret on the till or in a relay. That needs a custody decision before live use.
- Semi-integration keeps card data out of the app, but the merchant still has PCI duties; confirm scope with the provider.

**Not done:** no signup, sandbox call or hardware test. Refund flows were not examined in depth for any provider.
