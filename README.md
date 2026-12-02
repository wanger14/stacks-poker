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
pnpm check     # typecheck + lint + unit tests (core) + UI tests (mobile)
pnpm test:db   # database schema + security tests (needs Postgres 15+ installed locally)
```

## Use it in Claude now (no Supabase needed)

`apps/claude` is a one-page version of Stacks that runs as a claude.ai Artifact. Claude's shared database stands in for Supabase,
and Claude accounts are the logins. It reuses `packages/core` unchanged: it's bundled with Vite and inlined into the page.

```bash
node apps/claude/build.mjs   # writes apps/claude/dist/stacks.html
```

One artifact = one home-game group. Everyone you share it with (Contributor access) can log games, confirm and settle up.
