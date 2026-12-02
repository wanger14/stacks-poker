# App Store / Play Store notes

Not legal advice. Have a lawyer check the final listing before launch.

## Positioning
"Social stats and expense tracker for home games." Lead with tracking, settling up and stats. Avoid "bet", "wager", "win money" and casino imagery in the listing and screenshots.

## Apple age rating questionnaire (expect 17+)
- **Simulated Gambling**: answer *None*. There is no simulated gambling: no cards are dealt and nothing is played in the app. The "Which hand wins?" tool is a rules reference.
- **Gambling (real money)**: answer *No*. The app doesn't offer real-money gaming, accept wagers or pay out.
- **Contests**: *None* (badges/leaderboards have no prizes).
- **Mature/Suggestive Themes**, **Alcohol, Tobacco or Drug Use or References**: the journal asks about "drinks planned". Answer *Infrequent/Mild* for alcohol references. Together with the subject matter, this is why we expect 17+ (or 18+ under Apple's newer age bands).
- **User-generated content**: yes (chat, images). Apple requires: a way to report content, block users, filter objectionable content, and a published contact. We have report and block in the schema (Phase 2/3); add a simple profanity filter.

## Google Play
- Content rating (IARC): answer the gambling questions the same way. Expect "Mature 17+"/"PEGI 16-18".
- Real-money gambling policy shouldn't apply (no wagering); still avoid gambling ads and keep the disclaimer visible.

## What could trigger rejection
1. Anything that looks like the app facilitates gambling: dollar leaderboards outside private rooms, "win money" copy, chip purchases. (We default to normalized rankings.)
2. Moving or requesting money in-app (we don't; payment is done in the user's bank app).
3. UGC without report/block/filter (Guideline 1.2).
4. Sign in with Apple missing when Google sign-in is offered (Guideline 4.8).
5. No account deletion inside the app (Guideline 5.1.1(v)). We have `delete_my_account()`.
6. Deep links to bank apps that don't work → broken-feature rejection. Ship only verified schemes.
7. Demo/placeholder content in review builds: give reviewers a demo account with the seeded data.
8. Weak privacy labels: declare analytics (PostHog), crash data (Sentry), contacts (only if contact match is used, opt-in).

## Review notes template
> This app is a private expense ledger and statistics tool for friends' home card games. It does not offer, facilitate or process gambling or payments. Users record amounts they exchanged offline and settle with each other using their own bank (e.g. Interac e-Transfer). Demo account: …

## Required in-app disclaimer
Shown on Welcome and in Settings › About: "Stacks doesn't facilitate gambling or move money. Follow the laws where you live."
