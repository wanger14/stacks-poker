# Changelog

## 0.5.1 (2026-12-23): Share from your own computer
### Added
- `pnpm --filter @poker/web share`: runs the app on 127.0.0.1 behind a free Cloudflare Tunnel and prints the public link
  (optional named tunnel via `TUNNEL_TOKEN` for a fixed link).
- Server: `HOST` setting; with `TRUST_PROXY=1` it uses `cf-connecting-ip`/`x-forwarded-for` for rate limits, accepts
  `x-forwarded-host` in the cross-site check, and marks cookies Secure (plus HSTS) for HTTPS visitors. 4 new tests.

## 0.5.0 (2026-12-23): Simpler web app: friends, game rooms, group leaderboards, odds
### Changed
- `apps/web` rebuilt around five tabs: Games, Friends, Groups, Learn, Odds. Old groups/games/Pay hub/notifications replaced
  (the database drops the old tables once when it upgrades to schema version 2).
### Added
- Game rooms with settings chosen before creation (buy-in, chips per buy-in, rebuy limit, blinds, currency, settle mode), join by code,
  rebuy log, host ends game, players submit chip counts, auto-settle when counts add up, recount or "settle anyway" when they don't.
  Buy-ins and chip counts are append-only and frozen once settled (SQLite triggers).
- `packages/core/smartSettle`: exact chip payouts (largest remainder) and an exact minimum-transfer settlement (zero-sum subset search,
  up to 16 players, greedy above that), or settle through the host.
- `packages/core/poker/odds`: fast 7-card evaluator, exact heads-up equity on flop/turn/river, Monte Carlo with 95% margin otherwise,
  outs with next-card and by-river chances, final-hand distribution. Runs in a Web Worker in the browser.
- Friends (requests, accept, decline, remove), groups of friends with a P/L leaderboard.
- Tests: 15 new core tests, web API suite rewritten (23 tests).

## 0.4.0 (2026-12-06): Web app with accounts, payments hub, poker school and trainer
### Added
- `apps/web`: installable web app (PWA) with a Node server and SQLite (`node:sqlite`, no new runtime dependencies).
  - Accounts with email + username + password only (scrypt hashes, hashed session tokens in HttpOnly cookies, login/sign-up rate limits,
    CSRF header + Origin checks, strict CSP). Change password, export data, delete account (game history kept anonymized).
  - Launch page; everything else needs a login. Invite links survive sign-up.
  - Groups, live games, append-only ledger enforced by SQLite triggers, gap split/assign, three settle modes (fewest, banker, group tab),
    confirmations and verification, opt-in leaderboard, notifications, live refresh by polling.
  - Pay hub: multiple payment methods per person, copy fields and profile links built per method, mark sent / got it / undo,
    rate-limited reminders, group tab that carries balances across games, median time to pay.
  - Poker school: 15 lessons for complete beginners (hand rankings, how a hand plays, betting, positions, limits, showdown, kickers,
    side pots, starting hands, outs and odds, bluffing, etiquette, running a home game, other variants), quizzes and a glossary.
  - Trainer: drills (best hand, who wins, outs, pot odds, preflop, side pots) and a practice table vs three bot styles with a coach.
- `packages/core`: `poker/equity` (seeded RNG, Monte Carlo equity, Chen score, preflop advice, pot odds), `poker/table`
  (full No-Limit Hold'em engine with side pots), `poker/coach` (advice, grading, bots, drills), `payments` (methods, handles, links, tab balances,
  password rules). 35 new tests. 17 API tests for the web server.

## 0.3.0: Claude Artifact version
- `apps/claude`: single-page Stacks for claude.ai using Artifact `db` + `user` capabilities: live game ledger (append-only with corrections), gap split/assign, fewest-payments or banker settle with Interac copy helpers, per-player confirm and verification, Edge Score/Form/Grade/Tilt, opt-in leaderboard, hand quiz and rankings.

## 0.2.0 (2026-12-02): Phase 2, accounts and friends
### Added
- Sign-in: email 6-digit code, Google (Supabase OAuth), Apple (iOS). Auth-gated navigation; demo mode without keys.
- Onboarding with age gate (19+ CA, 21+ US) checked in the app and again by the server; live username availability.
- Profile, privacy settings, friends (search, requests, auto-accept, remove, block, report), invite link + QR, deep link `add/<username>`.
- Export my data (JSON via share sheet) and delete account (anonymizes game history).
- Guest-claim server flow (both sides confirm, merges same-name guest rows in the room) and confirm UI.
- `packages/core/accounts.ts`: regions, age rules, username/display-name validation, invite link build/parse (27 tests).
- Migration `…_phase2_accounts_friends.sql`: blocks table, friend/claim/onboarding/export RPCs, tighter policies.
- UI tests with React Native Testing Library + jest-expo (9 tests). DB test runner now runs each test file in a fresh database.

### Fixed
- Either person in a friendship could rewrite the row directly (e.g. un-block themselves). All friend writes now go through RPCs.
- Repeat friend requests sent duplicate notifications.
- Users could insert their own profile (skipping the server-side age check) or change their username directly.

### Known limitations
- Not yet run against a real Supabase project (no project/credentials in this environment). Follow README "Set up accounts".
- No contact matching or avatar upload yet (see PLAN.md).

## 0.1.0 (2026-12-02): Phase 0 + Phase 1, plus core engines
### Added
- Plan, CLAUDE.md, screen list, App Store notes, future notes.
- pnpm monorepo: `apps/mobile` (Expo SDK 58), `packages/core`, `supabase/`.
- `packages/core` (97 tests, ~99% statement coverage): integer-cent money utilities; append-only ledger with corrections + audit trail;
  balance check and explicit gap resolution; game verification rules; anti-gaming flags; settlement (greedy fewest payments, banker,
  carry-over, payment status, reminders); personal stats + CSV; Edge Score / Form / Session Grade / Tilt Risk / Bankroll Health with
  plain-English reasons; leaderboards, tiers, quarterly seasons, head-to-head, rivals; hand evaluator verified against all 2,598,960
  five-card hands; deterministic demo data (13 players, 3 rooms, 6 months).
- Supabase migration: 30 tables, RLS on every table, append-only ledger trigger, audit trigger, edit-after-verification flag, privacy
  enforced in SQL, take-a-break enforced in SQL, account deletion with anonymization. RLS test suite runs on plain Postgres.
- Mobile app on demo data: Home (score ring, form, grade, tilt), Why this score, Live game (local), Settle up (Interac copy flow),
  Leaderboards, Rooms, Learn (hand rankings + which hand wins), Responsible play.
- GitHub Actions CI: typecheck, lint, unit tests, DB tests.

### Known limitations
- No backend connection yet: the app runs on generated demo data and live games live in memory (lost on reload).
- Bank "Open my bank" opens the app store search until bank URL schemes are verified on devices.
- No UI tests yet (React Native Testing Library + Maestro come with Phase 2).
