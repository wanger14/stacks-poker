# Future ideas (not in scope)

## In-app money movement / money requests
Deliberately not built. Moving money (or holding it, even briefly) would require:
- a licensed payments partner (e.g. a bank or payment processor's API), and
- registering with FINTRAC as a Money Services Business in Canada (and state money-transmitter licences in the US), with KYC/AML programs.

That is a different company. If it's ever worth it, partner with a provider that offers request-to-pay (e.g. Interac's request-money via a bank partner) rather than building it.

## Other later items
- Tournaments: `games.type` enum is ready for `'tournament'`; add blind levels, payouts table.
- Web app: `packages/core` is platform-agnostic; Expo Router can target web.
- Apple Watch quick rebuy.
