# Token Launch Radar — pre-token protocols priced against live-token comps

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zefrinr/token-radar-entry/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zefrinr/token-radar-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entry for the make.fun bounty **“Build the best token launch radar”**:
https://make.fun/bounty/token-radar-01

The radar reads a sealed DefiLlama snapshot (758 protocols, as of 2026-11-14),
separates the protocols whose token already trades from the ones that **record
no token** — and are not a wrapped, staked or bridged product of a traded
token — then ranks the pre-token set by what a launch would plausibly be worth,
with a concrete farm plan for every row.

## The board

- **196 rows**: all **40 watchlist** protocols (≥ $50M TVL, records no token,
  passes the house exclusions) plus **156 early-radar** protocols found by
  re-applying the same exclusions below the floor — wrapped/staked/bridged
  products, versioned redeploys and exchange-prefixed products stay out.
- Every row carries rank, implied launch value, the multiple behind it, three
  scores (farm attractiveness, launch readiness, model confidence) and a
  six-step farm plan. “Records no token” is DefiLlama’s record, not proof that
  none exists.

## The model — comps first, no hardcoded names

1. **Live-token comps.** The 128 protocols with a recorded symbol and market
   cap are set aside as the pricing set. Their mcap/TVL multiples are
   winsorized to 0.01–3.0x (a 400x outlier sits in this snapshot) and pooled
   into economic families — allocators, trading venues, credit, yield,
   RWA & stable, infrastructure. Medians, not means.
2. **Shrinkage.** A family with *n* comps keeps *n/(n+8)* of its own median in
   log space and borrows the rest from the global median (0.21x), so thin
   families cannot produce heroic multiples. A category read with ≥3 comps is
   blended in 50/50.
3. **Four snapshot-only adjustments**, each shown in the detail view’s
   valuation bridge: 7-day TVL momentum (clamped ±30%), time operating with no
   token recorded (peaks in the 1–3 year pre-launch window, decays after),
   chain breadth, and size decay — a $2.8B protocol does not launch at a $30M
   protocol’s multiple.

`implied value = TVL × family multiple × momentum × age × breadth × size decay`

Rename every protocol and the ranking is unchanged: nothing is keyed to a name.

## Farm plans

Category playbooks (lending, DEXs, derivatives, RWA, allocators, restaking,
prediction markets, …) instantiated per protocol with its cheapest usable
chain, capital tiers scaled to its TVL ($125 test → $1k/$2.5k/$5k working tier
→ scale-up), an activity cadence in distinct weeks, Sybil/claim hygiene, and
the category’s real risk (liquidation, impermanent loss, slashing, issuer and
redemption risk, depeg). Farming an unannounced token is speculation; the plans
say so and size accordingly.

## The dashboard

Static, offline, no framework, no network: search, tier (watchlist / early /
all), category and chain filters, TVL floor, six sort orders, top-3 spotlight,
the comps table behind the model, and a detail drawer per protocol with its
valuation bridge, scores, farm timeline, risks and raw snapshot record. View
state lives in the URL hash, so any board, filter or protocol is linkable —
the three screenshots are exactly those hash states.

## Run it

Requires Node.js 22.18+ (standard library only, TypeScript runs directly).

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
# then open out/dashboard/index.html
```

The program reads `/input/snapshot.json` in the grader (or `--input
<file|dir>` locally) and writes `board.json`, `data.js`, `dashboard/`,
`screenshots/` and `dossier.json` (via the vendored `vendor/makefun-board.ts`)
to `/output` (or `MAKEFUN_OUTPUT_DIR`). Two runs on the same snapshot are
byte-identical.

## Layout

- `main.ts` — program entry: read snapshot, write board/data, copy dashboard
  and screenshots, write the dossier last.
- `lib/model.ts` — comps, valuation, scores, farm playbooks, board validation.
- `dashboard/` — `index.html`, `app.css`, `app.js` (renders `../data.js`).
- `screenshots/` — board, protocol detail, filtered view (1440×900).
- `vendor/makefun-board.ts` — make.fun dossier library, copied from the kit.

## License

MIT — see `LICENSE`.
