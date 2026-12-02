[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/Dedypol22/token-radar-01-entry/rank.svg)](https://make.fun/c/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/Dedypol22/token-radar-01-entry/reward.svg)](https://make.fun/c/token-radar-01)

# Launch Atlas v2: every term earned its place twice blind, 758 protocols in one ledger, farm plans priced net per hour

A token launch radar over the sealed DefiLlama snapshot (758 protocols, 40 on the watchlist, floor $50M, as_of 2026-11-14). Implied value = TVL × fitted multiple (the value if a token launches) × token odds (the chance one ever does, given none so far). Both halves are fitted on this snapshot, and every term had to earn its place twice: kept only if it lowers the held-out error in leave-one-out AND walk-forward.

## Value model

`ln(cap / TVL) = a + b·ln(TVL / $100M) + category effect`, fitted on the 95 protocols with a recorded cap, positive TVL and a listing date. a = −1.881 ± 0.21 (multiple ×0.15 at $100M TVL), b = −0.543 ± 0.10 (bootstrap s.e., 200 refits). Category effects are mean residuals shrunk by n/(n+16), spanning ×0.64–×1.46.

Term ladder (typical miss = exp(median |log error|), lower is better):

| Term, added in order | Leave-one-out | Walk-forward | Verdict |
|---|---|---|---|
| flat median multiple | ×5.00 | ×5.26 | baseline |
| + size curve, ln TVL | ×3.23 | ×2.94 | kept |
| + family effect, shrunk by 16 | ×3.07 | ×3.03 | tested, not kept |
| + category effect, shrunk by 16 | ×2.93 | ×2.82 | kept |
| + 7-day TVL growth | ×2.71 | ×2.93 | tested, not kept |
| + age, years listed | ×3.16 | ×3.55 | tested, not kept |
| + chain count | ×2.85 | ×2.84 | tested, not kept |
| + control: growth of another row | ×3.01 | ×3.65 | must not help |

Walk-forward = five expanding windows by listing date; earlier-listed protocols price later-listed ones. Growth and age fail to price a token better, so the value model leaves them out; both help tell which peers record a token, so they enter through the odds.

**Range honesty** (held-out caps inside the printed intervals): within ×3 of the model 51% LOO / 50% WF; inside P25–P75 (stated 50%) 49% / 46%; inside P10–P90 (stated 80%) 79% / 73%. Per-row ranges and rank ranges come from 200 seeded bootstrap refits of both models.

## Token odds

Logistic model on the 645 peers with a listing date (327 record a token). Terms kept only if the Brier score fell in ten-fold AND walk-forward:

| Term, added in order | Ten-fold Brier | Walk-forward Brier | Verdict |
|---|---|---|---|
| base rate of peers | 0.251 (49%) | 0.281 (34%) | baseline |
| + age, years listed | 0.217 (66%) | 0.233 (66%) | kept |
| + family effect, ridge 8 | 0.203 (67%) | 0.222 (66%) | kept |
| + size curve, ln TVL | 0.203 (68%) | 0.221 (66%) | kept |
| + 7-day TVL growth | 0.201 (68%) | 0.220 (66%) | kept |
| + chain count | 0.202 (69%) | 0.220 (66%) | tested, not kept |
| + control: growth of another row | 0.203 (68%) | 0.220 (66%) | must not help |

Fitted logits: years listed +0.58 ± 0.08, ln TVL +0.09 ± 0.05, 7-day growth −1.76 ± 0.84. Board odds are survival-conditional: the model's chance a peer records a token by the oldest cohort's age (5.07 yr) given none by its own age, `(p_ref − p_now) / (1 − p_now)`, clamped [0.02, 0.97] — so how long a protocol has run with no token prices directly into its implied value. Protocols without a listing date use their family's median age, marked * on the page.

## Board and ledger

197 board rows: all 40 watchlist protocols + 137 early (below the floor) + 20 off-list (above the floor, left out by the house list's own rules). Non-watchlist eligibility applies the watchlist exclusions: Bridge/Canonical Bridge, Liquid Staking/Restaking, Restaked BTC and CEX categories; exchange-named protocols; whole-word wrapped/staked/staking names; version-suffixed names. Ranks are 1..197 by implied value, strictly decreasing (ties broken by $1 decrements, recorded per row).

The ledger accounts for all 758 protocols exactly once: 197 ranked, 416 already record a token (95 priced peers in the fit, 33 with a cap but no listing date, 288 with no usable cap), and 145 set aside (43 bridge, 43 liquid staking/restaking, 42 CEX/exchange, 17 wrapped/staked/versioned) — each set-aside protocol priced at the value the model would imply if ranked. Protocols whose token already trades are calibration peers, never board rows. The page re-checks itself in the browser: 197/197 rows recomputed, ranks in order, totals equal ($1,553,736,845), checksum 3c82b29a = main.ts, watchlist 40/40, ledger 758/758.

## Farm plans and verdicts

Ten steps per protocol (setup, verify, fund, risk, core, deepen, cadence, watch, exit, record), each with a dollar cost and hands-on minutes. Fees price transactions at typical simple-transaction costs (Ethereum $3.50, L2s $0.15, Solana $0.01, BSC $0.30, other EVM $0.40; weekly touches on the cheapest chain the protocol lists). Plan size is 0.02% of TVL, capped at $10,000, floored at $250.

Verdict arithmetic (scenario dials on the page: deposit cap, drop share, horizon): modelled drop = implied value × drop share × deposit ÷ (TVL + deposit); net = drop − fees over the horizon; FARM = net beats a 4% T-bill and $25 an hour (22 of 197 at the default 7.0% / 12-week scenario), MARGINAL = net > 0 (156), SKIP = fees exceed the drop (19). Each detail view shows the sensitivity matrix, breakeven drop share and odds, and an exit rule: withdraw if TVL prints 17% down in a week (worse than 95% of this snapshot's protocols). Yield earned while farming is excluded, so nets are conservative. The drop share is a scenario dial, not a promise.

## Dashboard

Static, no-network page (`dashboard/index.html` + `app.css` + `app.js`, 56 KB of source) loading `../data.js`: KPI cards, protocol accounting bar, browser self-checks, the out-of-sample evidence panel, tier/scope/scenario controls, a sortable board with rank ranges, odds bars, P25–P75 ranges and live-repriced verdicts, a 758-protocol ledger view, CSV/JSON export, and a detail view per protocol (figure waterfall, nearest priced peers with held-out ratios, farm verdict with matrix and breakevens, the 10-step plan, methodology). URL params: `?view=detail&slug=`, `?tier=`, `?scope=`, `?group=`, `?q=`, `?category=`, `?chain=`, `?sort=`, `?cap=`, `?share=`, `?weeks=`.

## How to Run

```bash
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# Outputs: out/board.json, out/data.js, out/dashboard/, out/screenshots/, out/dossier.json
```

Node 22, standard library only, no network; two runs write identical bytes (seeded bootstrap). Runtime ≈ 5 s. Then open `out/dashboard/index.html` in a browser.

## Disclaimer

**Implied value is this entry's own claim**, never make.fun's. The board says a protocol "records no token" in DefiLlama's snapshot, never "has no token" — a protocol may have a token the snapshot does not record. This is not financial advice; every farm plan can lose the deposit it puts at risk.
