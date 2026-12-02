# Stacks (working name): home poker tracker

Track buy-ins and cash-outs, settle up with Interac e-Transfer, and see scores and leaderboards built from verified games.
It's a ledger, stats and social app only: it never holds or moves money.

- Product spec: [`docs/SPEC.md`](docs/SPEC.md)
- Build plan & open questions: [`docs/PLAN.md`](docs/PLAN.md)
- Conventions: [`CLAUDE.md`](CLAUDE.md)

## Run it on your phone
1. Install Node 22+, pnpm (`npm i -g pnpm`), and the **Expo Go** app on your phone.
2. In this folder:
   ```bash
   pnpm install
   pnpm --filter @poker/mobile start
   ```
3. Scan the QR code with your phone camera (iOS) or Expo Go (Android). Phone and computer must be on the same Wi-Fi.

The app currently runs on generated demo data, so every screen has something to show.

## Checks
```bash
pnpm check     # typecheck + lint + unit tests
pnpm test:db   # database schema + security tests (needs Postgres 15+ installed locally)
```
