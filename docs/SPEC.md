# [APP NAME] - Product & Build Spec for Claude Code

## 0. How you (Claude Code) should work
- Read this whole file before doing anything. Start in plan mode.
- Phase 0: write docs/PLAN.md (phases, tasks, acceptance criteria, open questions) and a CLAUDE.md (stack, folder layout, commands, coding conventions, "money is integer cents", "never commit secrets"). Ask me your open questions. Wait for my approval before coding.
- Build one phase at a time (section 12). After each phase: run typecheck, lint and all tests; fix failures; commit with a clear message; update CHANGELOG.md; tell me exactly how to run and test it on my phone; list known limitations. Then stop and wait.
- Write tests FIRST for anything involving money, settlement, scores or rankings.
- Ask before adding any paid service or new major dependency. Keep secrets in .env (provide .env.example).
- If something in this spec is technically, legally or ethically a bad idea, say so and propose a better option. I'm a business student with basic coding skills: explain decisions in plain language, briefly.
- Do not use Whoop's name, logos, colours or wording anywhere. "Like Whoop" below describes the feel only.

## 1. Product in one paragraph
[APP NAME] is a performance app for home poker players, inspired by how fitness wearables like Whoop turn raw data into a few clear scores, daily/weekly feedback and friendly competition. Friends play in private Rooms; the app tracks every buy-in, rebuy and cash-out, settles who owes whom (Canada-first: Interac e-Transfer), and turns each player's verified results into scores, trends and leaderboards they can compare with friends. It also has a Learn tab with full Texas Hold'em rules and hand rankings.

The app is a LEDGER, STATS AND SOCIAL tool only. It never holds, moves or processes money, never takes a rake, has no in-app wagering, chips for sale or prizes. Every screen, notification and store listing must be consistent with this.

## 2. Positioning (what makes us different - protect these in every decision)
1. Scores, not spreadsheets: a few clear scores that explain themselves ("why is my score 72?"), like a fitness app.
2. Rankings you can trust: only verified games count toward leaderboards.
3. One lifetime profile across every group you play with.
4. Canada-first settling: Interac e-Transfer flow built in; Venmo/Cash App for US users.
5. The group's hub: chat, scheduling, RSVPs, feed and recaps, so the app is used between games, not just during them.
6. Responsible play built in: tilt alerts, personal limits, breaks.

## 3. Users
- Friend groups aged 19-35 playing recurring home cash games, 4-10 players. Launch: Canada (CAD), then US. Multi-currency, but never mix currencies inside one game.
- Roles in a game: Host/Banker (runs the ledger) and Players (follow live, confirm their own numbers).

## 4. Navigation
Bottom tabs: Home | Rooms | Live | Leaderboards | Learn. Profile and settings from the avatar.
- Home = personal dashboard (scores, trends, weekly recap, nudges).
- Rooms = groups, chat, scheduling, feed, past games.
- Live = the current game (big buttons, works one-handed and offline).
- Leaderboards = rankings across rooms, friends and seasons.
- Learn = rules, hand rankings, hand comparer.

## 5. Core features

### 5.1 Accounts, profile, friends
- Sign in with Apple, Google, email. Unique username, display name, avatar, home currency, province/state.
- Age gate 19+ in Canada (18+/21+ by US state where required).
- Friends by username, invite link, QR code, opt-in contact match. Requests, block, report.
- Guest players: host can add a non-user by name; their history merges into a real account if they later claim it (both sides confirm).
- Privacy settings (defaults in brackets): who sees my scores [friends], my dollar amounts [my rooms only], my lifetime stats [friends, normalized only], appear on public/friends leaderboards [on].

### 5.2 Rooms (the group's hub)
- Room = name, photo, default stakes (e.g. $0.25/$0.50), default buy-in, chip-to-dollar ratio, currency, house rules text.
- Roles: Owner, Admin, Member. Invite via link/QR/friends.
- Real-time chat: text, images, reactions, replies, @mentions; automatic system messages ("Maya rebought for $20", "Game verified - settlement ready").
- Scheduling: create a game night, RSVP (in / out / maybe), waitlist when the table is full, reminders, add to calendar.
- Room feed: game results cards (opt-in amounts), badges earned, season milestones; reactions and comments.
- Room league table (see 5.7) and game history.

### 5.3 Live game
- Start from a scheduled game or ad hoc: players, stakes, buy-in, chip value, location (optional).
- Buy-in/rebuy in <=2 taps (default amount) or custom amount. Each entry records who logged it and when.
- Late join / early leave: per-player join and cash-out timestamps, so hours are accurate per person.
- Cash-out by chip count or dollar amount.
- Live view for everyone: pot total, each player's total in, time played. Real-time sync.
- Every entry is editable with an audit log (who, old -> new, when). Ledger rows are immutable; edits create correction rows.
- Offline-first for the host: record without signal; sync and resolve conflicts later.
- End of game: if cash-outs != buy-ins, block finalizing and show the gap; options: fix entries, split evenly, assign to a player. Never fudge silently.

### 5.4 Trust and verification
- Each player confirms their own buy-ins and cash-out (tap "Confirm"); show who hasn't.
- A game becomes VERIFIED when: >=3 registered players, all registered players confirmed, ledger balances to the cent, duration and amounts pass sanity checks.
- Only verified games count toward scores shown to others and toward leaderboards. Unverified and manual sessions count only in private personal stats, clearly labelled.
- Basic anti-gaming checks: flag rooms where the same small set of players repeatedly moves money in one direction, impossible durations, or edits after verification. Flagged games are held from leaderboards and shown to room admins.

### 5.5 Settlement - Canada first
- Net per player = total cash-out - total buy-in (integer cents).
- Default: fewest payments (greedy min-cash-flow; comment that true minimum is NP-hard). Option: everyone settles with the banker.
- Optional carry-over balances within a room for groups that settle monthly.
- Debt status: Unpaid -> Marked sent (payer) -> Confirmed received (receiver).
- Interac e-Transfer flow (default for CAD):
  - Users save their e-Transfer email or phone and whether Autodeposit is on (shown only to people they're settling with).
  - "Settle" sheet shows recipient, amount and a suggested memo ("[APP NAME] Dec 2 game"), with one-tap Copy email/phone, Copy amount, Copy memo, then "Open my bank app".
  - User picks their bank once (RBC, TD, Scotiabank, BMO, CIBC, National Bank, Desjardins, Tangerine, Simplii, EQ Bank, Wealthsimple, KOHO, other). Open the bank app via its URL scheme ONLY if you can verify it works; otherwise fall back to the share sheet / app store. Do not hardcode unverified schemes.
  - Then "Mark as sent"; recipient confirms.
- Other methods: cash, PayPal.me, Wise; US: Venmo, Cash App, Zelle deep links or handles.
- Settlement reliability: track median time-to-pay per user (feeds the score and a friendly badge). Reminder nudges: rate-limited, polite, can be turned off.
- Shareable settlement image for outside group chats.
- DO NOT build in-app money movement or request-money APIs. Moving money would need a licensed payments partner and FINTRAC money-services registration. Leave a short note in docs/FUTURE.md only.

### 5.6 Scores (the Whoop-like core)
All scores live in a pure TypeScript package (packages/core) with full unit tests, configurable weights in one config file, and a "Why this score?" breakdown screen for each. Show "Calibrating" until the minimum sample is reached (like a wearable's first weeks). Explain each score in plain English in-app.

- Edge Score (0-100, rolling 90 days, verified sessions; minimum 5 sessions or 10 hours):
  - Results quality 35%: big blinds per hour (bb/hr) vs the player's own history and their league, shrunk toward zero when hours are low (simple Bayesian shrinkage) so a lucky first night doesn't top the board.
  - Consistency 20%: % of profitable sessions and lower session-to-session volatility.
  - Discipline 25%: stayed within planned max buy-ins and planned session length (from the pre-game check-in), rebuys per session vs own baseline.
  - Activity 10%: hours played in the window, capped so grinding isn't rewarded beyond a healthy level.
  - Reliability 10%: settles debts quickly, confirms ledgers promptly.
- Form (0-100%, green / yellow / red, last ~5 sessions): recent trend vs own baseline.
- Session Grade (A-F) for every finished session, with 2-3 reasons ("stuck to your 2-buy-in limit", "played 1.5 h past your plan").
- Tilt Risk (low / medium / high): rises with chasing patterns - 3+ rebuys in a session, sessions over 5 h, losses above the user's own weekly limit, starting a new session soon after a big loss, check-in flags (low sleep, drinks). High risk shows a calm nudge and the responsible-play options; it never blocks the ledger.
- Bankroll Health (optional): if the user enters a poker bankroll, show it in buy-ins at their usual stakes with a simple traffic light.
- Games without stakes info: use ROI % (net / bought in) instead of bb/hr, and label it.

### 5.7 Leaderboards, seasons, competition
- Scopes: each Room (league table), All my friends, Head-to-head (me vs one friend in shared games).
- Rank by: Edge Score (default), Form, bb/hr, win rate, hours, longest profitable streak, most improved (30 days), settlement reliability.
- Default rankings use normalized metrics, not dollars. Dollar rankings exist only inside a Room and only if the room turns them on.
- Eligibility: verified sessions only, minimum sample met, user opted in.
- Seasons: quarterly, with a fresh table, tiers (Bronze, Silver, Gold, Platinum, Diamond by Edge Score) and an end-of-season recap card.
- Badges (examples): first verified game, 10-game streak of confirmations, fastest payer, 3 green-Form weeks, comeback, rule scholar (finished Learn quizzes). No badges for volume of money won or for playing more hours.
- Rivalries: auto-suggested head-to-head with the friend you play most.

### 5.8 Recaps and insights
- Weekly recap (push + in-app card, Monday morning): sessions, hours, Edge Score change, Form, best grade, a highlight from the room.
- Monthly report card: shareable image with scores and trends (amounts hidden by default).
- Journal (optional, like a wearable's journal):
  - Pre-game check-in (15 seconds): sleep hours, drinks planned, mood 1-5, focus 1-5, planned max buy-ins, planned end time.
  - Post-game: tilt 1-5, short note, tag memorable hands.
  - After >=10 journaled sessions, show patterns with sample sizes ("bb/hr was higher on nights with 7+ h sleep, n=14") and a "correlation, not causation" note.
- AI weekly coach (later phase, behind a feature flag): a short summary generated with the Claude API from aggregated stats only. It must never encourage playing more, chasing losses or raising stakes.

### 5.9 Personal stats
Across all rooms, filterable by room, date range, stakes, location: net P/L, cumulative P/L chart, sessions, hours, avg session length, $/hr and bb/hr, win rate, ROI, avg buy-in and rebuys, biggest win/loss, streaks, volatility (with explainer), monthly bar chart, session calendar heatmap, head-to-head. Manual entry for casino/online sessions (private, labelled, excluded from rankings). CSV export.

### 5.10 Responsible play (required, also helps App Review)
- Personal limits: weekly loss limit, max session length, max rebuys - with gentle alerts when reached.
- "Take a break": hides starting/joining games for 1, 7 or 30 days (ledgers for games already in progress still work).
- No notifications that push people to play after a loss; no "you're due" language anywhere.
- Help screen with provincial and state resources (e.g. BCLC GameSense in BC, ConnexOntario) - verify links at build time.

### 5.11 Learn tab
Original writing only (never copy text from websites or books). Works offline.
- Hand rankings, best to worst, with vector-drawn example cards, a one-line description and approximate 5-card odds.
- Searchable, collapsible rules: positions, blinds, dealing, the four betting rounds, actions, minimum raises, no-limit vs pot-limit vs fixed-limit, showdown order, best 5 of 7, kickers, split pots, side pots (worked example), misdeals, string bets, acting out of turn, dead button, common house rules, etiquette, glossary.
- "Which hand wins?" tool backed by a well-tested hand evaluator. Short quizzes (feed the Rule Scholar badge).

## 6. Design
- Feel: clean, data-forward, dark by default, like a fitness app - big score rings/dials on Home, simple trend lines, colour states (green/yellow/red) always paired with icons or text for colour-blind users.
- One-handed Live screen with large tap targets. Dynamic type, VoiceOver/TalkBack labels.
- Shareable cards (recap, settlement, season) designed at 1080x1920 and 1080x1080.
- Before building UI, give me a screen list with a short wireframe description per screen.

## 7. Tech stack
- Monorepo: apps/mobile (Expo, React Native, TypeScript, Expo Router), packages/core (pure TS: money, settlement, scores, rankings, hand evaluator - no React Native imports), supabase/ (migrations, Edge Functions, seed).
- Backend: Supabase - Postgres, Auth, Realtime (live game, chat), Storage (images), Edge Functions (finalize game, scores, recaps, notifications), scheduled jobs for weekly recaps and season rollover.
- Data: TanStack Query; offline store with SQLite (expo-sqlite) or WatermelonDB plus a sync queue.
- Charts: Victory Native (Skia) or similar. Push: Expo Notifications. Errors: Sentry. Product analytics: PostHog (privacy-friendly, no selling data).
- Tests: Vitest/Jest for packages/core (aim for near-100% coverage there), React Native Testing Library, Maestro for end-to-end flows. CI on GitHub Actions; builds with EAS.

## 8. Data and money rules (non-negotiable)
- All money = integer cents (BIGINT) + ISO currency code. No floats for money, ever.
- Ledger transactions are append-only; corrections are new rows; full audit log.
- Scores and leaderboards are recomputed deterministically from verified ledger data (store snapshots for history, but the ledger is the source of truth).
- Propose the full schema in Phase 0, covering at least: users, profiles, privacy_settings, friendships, rooms, room_members, messages, scheduled_games, rsvps, games, game_players, ledger_entries, confirmations, settlements, settlement_payments, payment_handles, audit_log, manual_sessions, journal_entries, score_snapshots, leaderboard_snapshots, seasons, badges, user_badges, limits, notifications, flags.
- Supabase Row Level Security on every table. Users only see rooms they belong to; privacy settings are enforced in the database, not just the UI.
- PIPEDA and basic GDPR: export my data, delete my account (and anonymize my rows in others' game history).

## 9. Seed and demo data
A seed script that creates me plus ~12 fake friends in 3 rooms with 6 months of realistic games (including unverified ones, a discrepancy, a guest, late joins), so scores, leaderboards and recaps are demoable from day one.

## 10. App Store / Play Store
- Position as a "social stats and expense tracker for home games". Expect 17+ on iOS. In Phase 0, tell me how to answer the age-rating and gambling questions and list what could trigger rejection.
- Visible disclaimer: the app doesn't facilitate gambling; users follow local laws.

## 11. Out of scope for now
In-app payments or money requests, online poker play, tournaments, Apple Watch, web app. Design the schema so tournaments and a web app can be added later.

## 12. Phases
0. Plan: PLAN.md, CLAUDE.md, schema, architecture diagram, screen list, open questions. Wait for approval.
1. Scaffold: monorepo, Expo app, Supabase project, CI, packages/core with money utilities + tests.
2. Accounts, profiles, privacy settings, friends, guests.
3. Rooms, chat, scheduling + RSVP, feed.
4. Live game, audit log, offline sync, verification.
5. Settlement engine (tests first) + Interac e-Transfer flow + other methods + reminders.
6. Personal stats + seed data. -> BETA: I test at a real game night here.
7. Scores engine (tests first) + Home dashboard + "Why this score?" screens.
8. Leaderboards, seasons, tiers, badges, rivalries.
9. Journal, weekly recap, monthly report card, responsible-play tools.
10. Learn tab + hand evaluator + quizzes.
11. Polish: notifications, accessibility, empty states, performance, Sentry/PostHog, store assets and review notes.
12. (Flagged) AI weekly coach.
