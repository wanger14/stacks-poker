# CLAUDE.md

Guidance for Claude Code (and humans) working in this repo. The full product spec is `docs/SPEC.md`; the build plan is `docs/PLAN.md`.

## What this is
A ledger, stats and social app for home poker games (working name **Stacks**, set in `apps/mobile/src/config.ts` + `app.json`).
It NEVER holds, moves or processes money, never takes a rake, has no wagering, chips for sale or prizes.

## Stack
- `apps/web`: the installable web app. `server/` is a plain Node HTTP server + `node:sqlite` (routes in `server/routes.ts`, schema and
  append-only triggers in `server/db.ts`); `src/` is a vanilla TypeScript client (`h()` DOM helper, text nodes only, no innerHTML with data).
  The server is the authority for every write and uses core for all money rules. Model: friends → groups → game rooms
  (settings fixed at creation; buy-ins and chip counts append-only, frozen once settled) → transfers. Group leaderboards use settled rooms only.
- `apps/mobile`: Expo SDK 58, React Native 0.88, TypeScript, Expo Router (file-based routes in `app/`).
- `packages/core`: pure TypeScript domain logic: money, ledger, verification, anti-gaming flags, settlement, stats, scores, rankings, hand evaluator, demo data. **No React Native imports, no network, no `Date.now()` inside logic** (pass `now` in).
- `supabase/`: SQL migrations (schema + RLS), tests, later Edge Functions and seed.
- Package manager: pnpm workspaces (`node-linker=hoisted` for React Native).

## Commands
```bash
pnpm install                         # once
pnpm check                           # typecheck + lint + tests, all packages
pnpm --filter @poker/core test       # core unit tests
pnpm --filter @poker/core test:coverage
pnpm test:db                         # apply migrations to a throwaway Postgres + run every supabase/tests/*_test.sql
pnpm --filter @poker/mobile test     # React Native Testing Library (jest-expo); v14 APIs are async: await render/fireEvent
pnpm --filter @poker/mobile start    # Expo dev server; scan QR with Expo Go
pnpm --filter @poker/web test        # web API tests (real server + temp SQLite)
pnpm --filter @poker/web build && pnpm --filter @poker/web start   # web app on :8787
```

## Non-negotiable rules
- **Money is integer cents** (`number` in TS, `BIGINT` in Postgres) + ISO currency code. Never floats, never `parseFloat`. Use `parseMoney`, `formatMoney`, `splitEvenly` from core.
- Never mix currencies inside one game.
- **Ledger is append-only.** Edits are correction rows (`correctsEntryId` / `corrects_entry_id` pointing at the ORIGINAL row). Enforced by a DB trigger.
- Discrepancies are never fixed silently: the user picks split / assign / fix.
- Scores and leaderboards are recomputed deterministically from verified ledger data. Snapshots are a cache.
- Only VERIFIED games count toward anything other people can see.
- RLS on every table; privacy is enforced in the database.
- Multi-step or rule-bearing writes (onboarding, friends, blocks, guest claims) go through security-definer RPCs; don't add direct
  insert/update policies for them. Rules that exist in both TS and SQL (age gate, username) must stay in sync and are tested on both sides.
- Screens talk to Supabase only through `apps/mobile/src/lib/api.ts` (tests mock that module).
- Without `EXPO_PUBLIC_SUPABASE_*` keys the app runs in demo mode; keep demo mode working.
- **Never commit secrets.** Use `.env` (see `.env.example`). The service role key never ships in the app.
- Tests first for anything touching money, settlement, scores or rankings.
- No "you're due", no notifications that push play after a loss, never encourage chasing or raising stakes.
- Don't use Whoop's name, logos, colours or wording.
- Ask before adding a paid service or a major dependency.
- Web: every non-GET `/api` call needs the `x-stacks: 1` header (CSRF guard). Never store raw session tokens or passwords; keep the CSP free of inline script/style.
- Payments are a ledger only: show details and links, never call a payment or request-money API.

## Conventions
- TypeScript strict + `noUncheckedIndexedAccess`.
- Core functions are pure and return plain data with human-readable `reason`/`message` strings for the "Why?" screens.
- Score weights/thresholds live ONLY in `packages/core/src/scores/config.ts`.
- UI: colour states are always paired with an icon and text (`StatePill`). Every pressable has an `accessibilityLabel`. Live screen tap targets >= 64 px.
- Commits: one per phase or logical step, imperative subject line; update `CHANGELOG.md` each phase.
