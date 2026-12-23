# Stacks (working name): home poker tracker

Track buy-ins and cash-outs, settle up with Interac e-Transfer, and see scores and leaderboards built from verified games.
It's a ledger, stats and social app only: it never holds or moves money.

- Product spec: [`docs/SPEC.md`](docs/SPEC.md)
- Build plan & open questions: [`docs/PLAN.md`](docs/PLAN.md)
- Conventions: [`CLAUDE.md`](CLAUDE.md)

## Run the web app (friends, game rooms, groups, lessons, odds)

`apps/web` is a full installable web app with its own small Node server and a SQLite file. No outside services are needed.
Accounts need only an email, a username and a password.

```bash
pnpm install
pnpm --filter @poker/web build
pnpm --filter @poker/web start          # http://localhost:8787
```

For development, run `pnpm --filter @poker/web exec node --disable-warning=ExperimentalWarning dist/server.mjs` in one terminal
and `pnpm --filter @poker/web dev` in another (Vite proxies `/api` to port 8787).
Settings (see `apps/web/.env.example`): `PORT`, `STACKS_DB` (database file), `NODE_ENV=production` (secure cookies, needs HTTPS),
`TRUST_PROXY=1` (behind a reverse proxy). Needs Node 22.5+ (built-in `node:sqlite`).

### Share it with friends from your computer (free)

Your computer runs the app and a free [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/)
gives it a public `https://` link. No account or domain needed.

1. Install `cloudflared` once: macOS `brew install cloudflared`; Windows `winget install --id Cloudflare.cloudflared`
   (then open a new terminal); Linux: [downloads](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).
2. From the repo folder:
   ```bash
   pnpm --filter @poker/web share
   ```
3. Send friends the `https://….trycloudflare.com` link it prints. They can add it to their home screen like an app.

Keep the window open and the computer awake (on a Mac, run `caffeinate -i pnpm --filter @poker/web share`). Ctrl+C stops it.
The free link changes every time you start it. For a link that never changes, add a domain to a free Cloudflare account, create a
named tunnel pointing at `http://127.0.0.1:8787`, and run `TUNNEL_TOKEN=<token> STACKS_URL=https://your.domain pnpm --filter @poker/web share`.
The app only listens on your computer (`HOST=127.0.0.1`); everything else comes in through the tunnel.
All accounts and games live in `apps/web/data/stacks.db`: copy that file somewhere safe now and then.

What's in it (five tabs):
- **Games:** create a game room with its settings fixed up front (buy-in, chips per buy-in, rebuy limit, optional blinds, currency,
  settle mode), invite friends or group members, add guests, join by 6-letter code. Log rebuys during play. When the host ends the game
  everyone enters their own chip count (the host enters guests'). Once every count is in and the chips add up, the room settles itself:
  payouts are shared by chip count, exact to the cent, and Stacks finds the fewest possible e-Transfers (exact search, not a guess).
  If the chips don't add up, the host recounts or settles anyway with the difference shared by stack size. Each transfer shows the
  receiver's e-Transfer email with copy buttons, then "I sent it" / "Got it". Stacks never moves money.
- **Friends:** add by username; requests to accept or decline.
- **Groups:** your regular table. Every settled game in the group feeds its profit/loss leaderboard.
- **Learn:** 15 beginner lessons with quizzes and a glossary; the trainer is linked from there.
- **Odds:** pick your two cards and the flop (and optionally turn/river) and the number of opponents. Heads-up after the flop the
  win/tie/lose chance is exact (all 1,070,190 showdowns counted); otherwise it's a simulation with a 95% margin. Also shows outs,
  the chance of hitting them, and the chance of finishing with each hand type.

## Run it on your phone
1. Install Node 22+, pnpm (`npm i -g pnpm`), and the **Expo Go** app on your phone.
2. In this folder:
   ```bash
   pnpm install
   pnpm --filter @poker/mobile start
   ```
3. Scan the QR code with your phone camera (iOS) or Expo Go (Android). Phone and computer must be on the same Wi-Fi.

Without Supabase keys the app runs in **demo mode** on generated sample data, so every screen has something to show.

## Set up accounts (Supabase, free tier)
1. Create a project at supabase.com (pick the Canada region). Save the database password somewhere safe.
2. **Create the tables:** in the dashboard open *SQL Editor* and run each file in `supabase/migrations/` **in filename order** (copy, paste, Run).
   (If you install the Supabase CLI later: `supabase link` then `supabase db push` does the same.)
3. **Keys:** *Project Settings → API*. Copy `apps/mobile/.env.example` to `apps/mobile/.env` and fill in the Project URL and the `anon` key.
   Never put the `service_role` key in the app.
4. **Email sign-in code:** *Authentication → Emails → Templates → Magic Link*: make sure the body contains `{{ .Token }}`
   (e.g. "Your code is {{ .Token }}"). The app asks for the 6-digit code, which works in Expo Go without deep-link setup.
5. **Redirect URLs** (for Google): *Authentication → URL Configuration → Redirect URLs*: add `stacks://**` and `exp://**`.
6. **Google (optional, free):** create an OAuth client (type *Web application*) in Google Cloud Console, then paste its client ID and secret
   into *Authentication → Providers → Google*. Add the callback URL Supabase shows you to the Google client.
7. **Apple (optional, needs the US$99/yr Apple Developer Program):** set up later, before the App Store build. Not needed for the beta.
8. Restart the dev server (`pnpm --filter @poker/mobile start`). You'll get the sign-in screen, then onboarding.

## Checks
```bash
pnpm check     # typecheck + lint + unit tests (core) + UI tests (mobile) + API tests (web)
pnpm test:db   # database schema + security tests (needs Postgres 15+ installed locally)
```

## Use it in Claude now (no Supabase needed)

`apps/claude` is a one-page version of Stacks that runs as a claude.ai Artifact. Claude's shared database stands in for Supabase,
and Claude accounts are the logins. It reuses `packages/core` unchanged: it's bundled with Vite and inlined into the page.

```bash
node apps/claude/build.mjs   # writes apps/claude/dist/stacks.html
```

One artifact = one home-game group. Everyone you share it with (Contributor access) can log games, confirm and settle up.
