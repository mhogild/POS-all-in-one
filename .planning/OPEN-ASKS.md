# OPEN-ASKS — the only things that genuinely need the owner

Rule (PROJECT.md § Pre-authorised): if it is not on this list, the team decides it on its own recommendation
and keeps building. Each line = one question, the default the team is already building on, and exactly where
to act. The watchdog prints this list into STATUS-now.md; the Agent Lobby shows it as the room's "needs you".

- A card terminal provider sandbox account (accepting terms, holding a test key) · default taken: Stripe Terminal first, Vibrant if Dankort-only cards matter; till-side rules proven on our own simulator, live card work waits · where: .planning/payment-terminal/RESEARCH.md + D-1400; open a Stripe test account and put the test key on this machine yourself, or name another provider
- Where the real signing certificate (OCES3) and the PIN pepper will live, and who holds them (S-2, secrets) · default taken: dev certificate and throwaway pepper, nothing real stored · where: docs/security/INVENTORY.md; needed before the first real sale, not before
