# Changelog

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
