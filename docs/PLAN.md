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

### Phase 2: Accounts, profiles, privacy, friends, guests ⬜
- Supabase Auth (Apple, Google, email magic link); onboarding with age gate (19+ CA, by-state US), username, home currency, region.
- Privacy settings screen; friends by username, invite link, QR, opt-in contact match; block/report.
- Guest claim flow (both sides confirm) via `guest_claims`.
- Accept: RLS tests cover friend visibility; RN Testing Library tests for onboarding.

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
3. **Age gate.** 19+ everywhere in Canada except 18+ in Alberta, Manitoba and Quebec (their gambling age). Should the app just use 19+ everywhere for simplicity?
4. **Scores visibility default** is "friends". Room-mates who aren't friends can't see your Edge Score. OK, or should room-mates count?
5. **Rooms with history can't be deleted** (it would erase friends' stats). They can be archived. OK?
6. **Supabase plan.** Free tier is enough for the beta; Pro (~US$25/mo) needed for daily backups and no project pausing. Approve when you're ready.
7. **Sentry / PostHog** both have free tiers; confirm before Phase 11.
8. **Bank deep links.** None of the Canadian banks publicly document a URL scheme. Plan: test schemes on real devices in Phase 5 and only ship verified ones; otherwise "Open my bank" falls back to the app store/share sheet (current behaviour).
