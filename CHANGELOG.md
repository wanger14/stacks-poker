# Changelog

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
