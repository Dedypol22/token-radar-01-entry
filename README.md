[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/Dedypol22/token-radar-01-entry/rank.svg)](https://make.fun/c/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/Dedypol22/token-radar-01-entry/reward.svg)](https://make.fun/c/token-radar-01)

# Launch Radar: fitted launch values, token odds from the peers' record, integrity strip, costed farm plans

This entry builds a token launch radar that reads the sealed DefiLlama snapshot (758 protocols, 40 on the watchlist, floor $50M, as_of 2026-11-14) and ranks all pre-token protocols by an implied launch value.

## Model & Methodology

**Value model:** OLS regression on token-bearing protocols (fit set: mcap > 0, TVL > 0, listed_at known):
```
log(mcap) = a + b·ln(TVL) + c·clamp(change_7d ?? 0, -50, 200)/100
```
Solved via normal equations + Gaussian elimination (stdlib only). Category offsets = mean residual per category, shrunk by n/(n+5), capped ±0.5 (categories with <3 protocols get 0). Age is not a regression term; it remains in the TVL × age token-odds bands, with odds rising as age increases.

**Prediction:** `pred_mcap = exp(a + b·ln(TVL) + c·growth + catOffset)`

**Validation (both shown in integrity strip):**
- Walk-forward: fit on oldest 70% by listed_at, test on newest 30% → R² and median |log error|
- Leave-one-out: refit N times, each left out once → R² and median |log error|
- A negative walk-forward R² means the newest-listed cohort reprices relative to older protocols, so the fit underperforms predicting that test cohort's mean.

**Term selection (every term tested held-out twice — walk-forward + leave-one-out, offsets refit on train only):**
- `ln(TVL) + growth + category offsets` — WF R² -0.211, WF med |log err| 1.286; LOO R² 0.127, LOO med |log err| 1.019 → shipped
- `+ ln(age)` — WF R² -1.059, WF med |log err| 1.635; LOO R² 0.092, LOO med |log err| 1.079 → dropped: fails both held-out tests (age acts only through the odds bands)
- `without growth` — WF R² -0.253, WF med |log err| 1.156; LOO R² 0.140, LOO med |log err| 1.102 → growth kept: better walk-forward R² and LOO median error
- `without category offsets` — WF R² -0.189, WF med |log err| 1.286; LOO R² 0.108, LOO med |log err| 1.079 → offsets kept: better LOO R² and median error

**Token odds:** From peers' launch record per TVL/age band (log10 TVL: <7.7, 7.7–8.7, 8.7–9.7, ≥9.7; age: <1y, 1–2y, 2–4y, ≥4y):
```
odds = (launched_in_band + 2·global_rate) / (total_in_band + 2), clamped [0.02, 0.95]
```
where `global_rate = launched / 758`. Odds rise with age in the peers' record (overall launch rate: <1y 32%, 1–2y 39%, 2–4y 64%, ≥4y 80%).

**Implied value:** `round(pred_mcap × odds)` (whole dollars).

**Board eligibility:** All 40 watchlist rows pass by construction. Other pre-token rows must pass the watchlist exclusions, omitting only the TVL floor: exclude Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, and CEX categories; names beginning Binance, Coinbase, Bybit, Kraken, Bitget, OKX, Bitfinex, or Gemini; names containing whole-word wrapped, staked, or staking; and names ending in a version marker (for example V2, 2.0, or V3).

**Board:** All 40 watchlist protocols + all 157 eligible non-watchlist pre-token protocols = 197 rows on this snapshot. Every eligible non-watchlist protocol is included and sorted by implied value desc; ranks are 1..197, with strictly decreasing values enforced (ties broken by $1 decrements). The board must contain 100–4000 rows and all 40 watchlist protocols. Token-bearing protocols are calibration/reference data only, never board rows.

**Farm steps:** 3–12 concrete, costed, timed steps per protocol, parameterised by category family and chains. Each step names chain(s), gas-cost range (Ethereum ≈$2–15/tx, L2s ≈$0.10–1/tx, Solana ≈$0.01/tx, BSC ≈$0.20–1/tx, other EVM ≈$0.10–2/tx), and time (e.g., "10 min", "weekly", "30 days").

## Dashboard

Static, no-network page (`dashboard/index.html` + `app.css` + `app.js`) loading `../data.js`. Features:
- Sortable board table (rank, protocol, category, chains, TVL, 7d change, age, token odds, implied value)
- Filters: text search, category, chain, lane, min TVL
- Detail view per protocol (model breakdown, farm steps, methodology note) — also via `?view=detail&slug=<slug>`
- Integrity strip (fit size, R² WF/LOO, median log errors, 758 protocols, watchlist count, excluded-board count, global launch rate, odds rise with age)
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
