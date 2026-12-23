# Screen list (wireframe notes)

✅ = built on demo data · ⬜ = later phase

## Onboarding ⬜
- **Welcome**: app name, one-line pitch ("Track your home game. Settle up. See your scores."), disclaimer ("Doesn't facilitate gambling; follow local laws"), Sign in with Apple / Google / email.
- **Age gate**: date of birth, region picker; blocks under 19 (or local age).
- **Profile setup**: username (live availability check), display name, avatar, home currency.

## Home tab ✅
- Big Edge Score ring (or "Calibrating" with progress), tap → Why this score.
- Two tiles: Form % with green/yellow/red pill (icon + text), Last session grade with 2 reasons.
- Tilt Risk pill + calm message; link to Responsible play when not low.
- Verified numbers card. Later: weekly recap card, nudges, rivalry card.

## Why this score? (modal) ✅
- Headline score; 5 cards (Results, Consistency, Discipline, Activity, Reliability) each with bar, weight %, points, plain-English reason; luck explainer.

## Rooms tab 🟡
- ✅ Room cards: stakes, members, recent games with Verified / reason pills.
- ⬜ Room detail with sub-tabs: Chat · Schedule · Feed · League · History. Room settings (stakes, buy-in, chip value, currency, house rules, dollar rankings toggle, carry-over). Invite sheet (link + QR).
- ⬜ Schedule: list of upcoming nights, RSVP In/Out/Maybe buttons, waitlist, add to calendar.

## Live tab ✅ (local only)
- Setup: pick room, pick players (chips), Start.
- Table: big pot total, per-player card with `+ $40` (1 tap) and Cash out (dollars or chips), Undo last buy-in, add guest.
- End panel: waiting-on list → off-by-$X warning with Split / Assign → Balanced ✓ → End game → Settle up.
- Edit history list (old → new, who, when).
- ⬜ Confirm screen for each player; offline banner + sync status.

## Settle up ✅
- Mode toggle: Fewest payments / Via banker.
- Payment card: "A pays B $X", status pill, e-Transfer recipient + Autodeposit note, Copy email / amount / memo, Open my bank, Mark as sent → Confirm received.
- Share summary. ⬜ settlement image (1080×1080 / 1080×1920), other methods.

## Leaderboards tab ✅
- Scope chips (All friends, each room), metric chips; ranked list with tier; dollar metric only in rooms that enable it.
- ⬜ Head-to-head screen, season recap card, badges.

## Learn tab 🟡
- ✅ Hand rankings with vector cards, description, odds. "Which hand wins?" tool.
- ⬜ Searchable collapsible rules, glossary, quizzes.

## Profile & settings (from avatar) ⬜
- Profile, lifetime stats (filters, charts, heatmap, CSV export), privacy settings, payment handles + bank, notification prefs, limits, take a break, export my data, delete account.

## Responsible play ✅ (shell)
- Limits, take a break, help resources.
