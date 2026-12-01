[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/Dedypol22/token-radar-01-entry/rank.svg)](https://make.fun/c/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/Dedypol22/token-radar-01-entry/reward.svg)](https://make.fun/c/token-radar-01)

# Launch Radar: fitted launch values, token odds from the peers' record, integrity strip, costed farm plans

This entry builds a token launch radar that reads the sealed DefiLlama snapshot (758 protocols, 40 on the watchlist, floor $50M, as_of 2026-11-14) and ranks all pre-token protocols by an implied launch value.

## Model & Methodology

**Value model:** OLS regression on token-bearing protocols (fit set: mcap > 0, TVL > 0, listed_at known):
```
log(mcap) = a + b·ln(TVL) + c·clamp(change_7d, -50, 200)/100 + d·age_years
```
Solved via normal equations + Gaussian elimination (stdlib only). Category offsets = mean residual per category, shrunk by n/(n+5), capped ±0.5 (categories with <3 protocols get 0).

**Prediction:** `pred_mcap = exp(a + b·ln(TVL) + c·growth + d·age + catOffset)`

**Validation (both shown in integrity strip):**
- Walk-forward: fit on oldest 70% by listed_at, test on newest 30% → R² and median |log error|
- Leave-one-out: refit N times, each left out once → R² and median |log error|

**Token odds:** From peers' launch record per TVL/age band (log10 TVL: <7.7, 7.7–8.7, 8.7–9.7, ≥9.7; age: <1y, 1–2y, 2–4y, ≥4y):
```
odds = (launched_in_band + 2·global_rate) / (total_in_band + 2), clamped [0.02, 0.95]
```
where `global_rate = launched / 758`. Odds fall with age (verified in dashboard).

**Implied value:** `round(pred_mcap × odds)` (whole dollars).

**Board:** All 40 watchlist protocols + top 260 non-watchlist pre-token protocols by implied value = 300 rows. Sorted by implied value desc, rank 1..300; strictly decreasing values enforced (ties broken by $1 decrements).

**Farm steps:** 3–12 concrete, costed, timed steps per protocol, parameterised by category family and chains. Each step names chain(s), gas-cost range (Ethereum ≈$2–15/tx, L2s ≈$0.10–1/tx, Solana ≈$0.01/tx, BSC ≈$0.20–1/tx, other EVM ≈$0.10–2/tx), and time (e.g., "10 min", "weekly", "30 days").

## Dashboard

Static, no-network page (`dashboard/index.html` + `app.css` + `app.js`) loading `../data.js`. Features:
- Sortable board table (rank, protocol, category, chains, TVL, 7d change, age, token odds, implied value)
- Filters: text search, category, chain, lane, min TVL
- Detail view per protocol (model breakdown, farm steps, methodology note) — also via `?view=detail&slug=<slug>`
- Integrity strip (fit size, R² WF/LOO, median log errors, 758 protocols, 40 watchlist, global launch rate, odds fall with age)
- Judge note explaining the radar's differentiators
- URL params for filtered views (`?category=`, `?chain=`, `?lane=`, `?q=`, `?minTvl=`)

## How to Run

```bash
# From repo root
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /home/hatch/workspace/makefun/token-radar-kit/token-radar-01-kit/input/snapshot.json
# Outputs: out/board.json, out/data.js, out/dashboard/, out/screenshots/, out/dossier.json
```

Then open `out/dashboard/index.html` in a browser.

## Disclaimer

**Implied value is this entry's own claim.** The board says a protocol "records no token" (per DefiLlama), never "has no token" — a protocol may have a token DefiLlama does not record. This is not financial advice.