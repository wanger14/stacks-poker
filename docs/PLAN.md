# Build plan

Status legend: ✅ done · 🟡 partly done · ⬜ not started

## Architecture

```
 ┌──────────────── apps/mobile (Expo) ────────────────┐
 │ Expo Router screens · TanStack Query · expo-sqlite │
 │ offline sync queue (ledger rows carry client_id)   │
 └───────┬─────────────────────────────┬──────────────┘
         │ imports                     │ HTTPS / WebSocket
 ┌───────▼─────────┐        ┌──────────▼──────────────────────────┐
 │ packages/core   │        │ Supabase                             │
 │ pure TS: money, │◄───────┤  Postgres + RLS (source of truth)    │
 │ ledger, settle, │ same   │  Auth (Apple, Google, email)         │
 │ scores, ranks,  │ code   │  Realtime (live game, chat)          │
 │ hand evaluator  │        │  Storage (avatars, chat images)      │
 └─────────────────┘        │  Edge Functions (Deno, import core): │
                            │   finalize-game, compute-scores,     │
                            │   weekly-recap, season-rollover,     │
                            │   notifications (cron)               │
                            └──────────────────────────────────────┘
```

The same `packages/core` code runs on the phone (instant previews, offline) and in Edge Functions (authoritative numbers written to snapshots). The phone never writes scores.

## Phases

### Phase 0: Plan ✅
- This file, `CLAUDE.md`, schema (`supabase/migrations/…_initial_schema.sql`), screen list (`docs/SCREENS.md`), App Store notes (`docs/APP_STORE.md`), `docs/FUTURE.md`.

### Phase 1: Scaffold ✅
- pnpm monorepo, Expo app, `packages/core` with money utilities and tests, CI (GitHub Actions).
- Accept: `pnpm check` passes; app opens in Expo Go. ✅ Bundles cleanly (verified with `expo export`).
- Done early (because they're pure logic and tests-first): ledger, verification, anti-gaming, settlement, stats, scores, rankings, hand evaluator, demo data. 97 tests, ~99% statement coverage.
- Remaining: create the Supabase project and link it (`supabase init && supabase link`), add EAS config (`eas build:configure`).

### Phase 2: Accounts, profiles, privacy, friends, guests 🟡 (built; needs testing on a real Supabase project)
- ✅ Auth: email 6-digit code (works in Expo Go), Google via Supabase OAuth, Apple (iOS). Demo mode when no keys.
- ✅ Onboarding: region, date of birth, age gate (19+ Canada, 21+ US; checked in the app AND by the server), username with live
  availability, display name, currency. Birth date is stored in an owner-only table.
- ✅ Profile, privacy settings (server-enforced), friends (search, request, accept/decline, auto-accept when both ask, remove, block,
  report), invite link + QR (deep link `add/<username>`), export my data, delete account.
- ✅ Guest claims (server): host offers or member self-claims; merges every same-name guest row in that room after BOTH confirm;
  confirm UI on Profile. Starting a claim from a game's player list comes with Phase 4, when games are saved.
- ✅ Tests: 27 core tests (age, usernames, links), Phase 2 DB tests (onboarding, friends, blocks, claims, export, anon access),
  9 UI tests (onboarding, sign-in, friends).
- ⬜ Deferred: contact matching (needs expo-contacts and a hashed-matching design for privacy; proposing for Phase 11),
  avatar upload (moves to Phase 3 with Supabase Storage for chat images), editing username/region after onboarding.

### Web app (0.4.0) ✅
Installable web app in `apps/web` with its own accounts (email, username, password), groups, live games, Pay hub with group tab,
poker school (15 lessons) and trainer (drills + practice table with coach). Stands in for Supabase until the mobile backend is live.

### Web app simplified (0.5.0) ✅
Five tabs: Games (rooms with up-front settings, chip counts, fewest-transfer settle), Friends, Groups (P/L leaderboard), Learn, Odds.

### Phase 3: Rooms, chat, scheduling, feed ⬜
- Room CRUD, roles, invite link/QR (`join_room(code)` RPC already exists).
- Realtime chat with system messages; scheduling + RSVP + waitlist + calendar export; feed cards.

### Phase 4: Live game, audit log, offline sync, verification 🟡
- ✅ Live screen (local state): 1-tap rebuy, custom cash-out by dollars or chips, guests, late join, undo via correction rows, audit list, balance check that blocks finishing, split/assign gap.
- ✅ Verification rules + anti-gaming flags in core; append-only ledger + audit trigger in DB.
- ⬜ Persist to Supabase, Realtime sync for viewers, expo-sqlite queue with idempotent `client_id`, per-player Confirm screen, `finalize-game` Edge Function running `verifyGame`.

### Phase 5: Settlement + Interac flow 🟡
- ✅ Engine (fewest payments, banker, carry-over, status machine, memo, reminder rate limit) with property tests.
- ✅ Settle screen: copy email / amount / memo, mark sent, confirm received, share summary.
- ⬜ Save payment handles, bank picker, verified bank URL schemes (test each on a real device; fallback = store/share sheet), PayPal.me/Wise/Venmo/Cash App/Zelle, reminders via Edge Function, shareable settlement image, time-to-pay tracking.

### Phase 6: Personal stats + seed data ⬜ → BETA
- Stats screen (engine done): filters, cumulative chart, monthly bars, heatmap, CSV export (engine done), manual sessions.
- `supabase/seed.sql` generated from `generateDemoData()` (generator done and tested).

### Phase 7: Scores + Home + "Why this score?" 🟡
- ✅ Edge Score, Form, Session Grade, Tilt Risk, Bankroll Health engines with reasons; Home and Why screens on demo data.
- ⬜ `compute-scores` Edge Function writing `score_snapshots`; per-league averages; tune weights after beta.

### Phase 8: Leaderboards, seasons, tiers, badges, rivalries 🟡
- ✅ Engine: eligibility, tie ranks, dollar-board guard, tiers, quarterly seasons, head-to-head, rival suggestion. Leaderboards screen on demo data.
- ⬜ Badges engine, season recap card, `season-rollover` cron, leaderboard snapshots.

### Phase 9: Journal, recaps, responsible play 🟡
- ✅ Responsible-play screen shell; tilt engine.
- ⬜ Check-in/post-game journal, pattern insights (n ≥ 10, "correlation, not causation"), weekly recap push (Monday), monthly report card image, limits + take-a-break wired to `limits` (DB already blocks starting games during a break), verified help links for every province/state.

### Phase 10: Learn 🟡
- ✅ Hand evaluator (verified against all 2,598,960 five-card hands), hand rankings with vector cards and odds, "Which hand wins?".
- ⬜ Searchable rules (all topics in spec 5.11), side-pot worked example, quizzes → Rule Scholar badge.

### Phase 11: Polish ⬜
- Notifications, accessibility pass (VoiceOver/TalkBack), empty states, performance, Sentry, PostHog, store assets, review notes.

### Phase 12: AI weekly coach (flagged) ⬜
- Claude API from aggregated stats only; guardrails: never encourage playing more, chasing or raising stakes.

## Open questions for you
1. **App name.** I used "Stacks" as a placeholder. Change it in `apps/mobile/src/config.ts` and `app.json`. Check trademarks before you commit to a name.
2. **Who can enter ledger rows?** I allowed any room member (so players can log their own rebuys); the host still sees every edit. Should it be host/banker only?
3. **Age gate.** ~~Open~~ Went with the spec: 19+ across Canada, and 21+ across the US until per-state rules are reviewed. One-line change in `packages/core/src/accounts.ts` + `minimum_age()` in SQL.
4. **Scores visibility default** is "friends". Room-mates who aren't friends can't see your Edge Score. OK, or should room-mates count?
5. **Rooms with history can't be deleted** (it would erase friends' stats). They can be archived. OK?
6. **Supabase plan.** Free tier is enough for the beta; Pro (~US$25/mo) needed for daily backups and no project pausing. Approve when you're ready.
7. **Sentry / PostHog** both have free tiers; confirm before Phase 11.
8. **Bank deep links.** None of the Canadian banks publicly document a URL scheme. Plan: test schemes on real devices in Phase 5 and only ship verified ones; otherwise "Open my bank" falls back to the app store/share sheet (current behaviour).
9. **Apple Sign-In** needs the Apple Developer Program (US$99/yr). Code is ready; turn it on before the App Store build. OK to wait?
