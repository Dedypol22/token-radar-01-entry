[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/Dedypol22/token-radar-01-entry/rank.svg)](https://make.fun/c/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/Dedypol22/token-radar-01-entry/reward.svg)](https://make.fun/c/token-radar-01)

# Launch Atlas v3: 758 protocols in four named lanes, every term fitted and held out twice, token odds from nearest peers, 10-step farm plans priced net per hour

A token launch radar over the sealed DefiLlama snapshot (758 protocols, 40 on the watchlist, floor $50M, as_of 2026-11-14). Expected value = TVL × fitted multiple (the value if a token launches) × token odds (the chance one ever does, given none so far). Both halves are fitted on this snapshot, and every term had to earn its place twice: kept only if it lowers the held-out error in leave-one-out AND walk-forward (earlier-listed protocols pricing later-listed ones). The fitted model is also scored blind against the kit starter's fixed-constant house model. All evidence numbers live inside `dashboard/` (`data-evidence.js` + `z-rows.js`), next to the page that prints them, and the page recomputes the whole board in the browser.

## Value model

`ln(cap / TVL) = a + b·ln(TVL / $100M) + category effect`, fitted on the 95 lane-2 priced peers (recorded cap, positive TVL, listing date). a = −1.881 ± 0.21 (multiple ×0.152 at $100M TVL), b = −0.543 ± 0.10 (bootstrap s.e., 200 refits). Category effects are mean residuals shrunk by n/(n+16), spanning ×0.64–×1.46.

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
| + control: growth of another row | ×3.01 | ×3.65 | noise control — must not help |

**Blind starter check.** The kit starter's house model (multiple = 0.25 × growthMult × maturityMult, growth weight 0.5 clamped [−60, 120], maturity 0.6 + 0.4·min(age, 1095d)/1095d) has fixed constants, so it is scored with no fitting: typical miss ×4.63 over all 95 fit rows and ×5.26 pooled over the same walk-forward test folds. The fitted model misses ×2.93 / ×2.82 — 37% less leave-one-out miss and 46% less walk-forward miss than the starter, and beats the flat median (×5.00 / ×5.26) on both tests.

**Range honesty** (held-out caps inside the printed intervals): within ×3 of the model 51% LOO / 50% WF; inside P25–P75 (stated 50%) 49% / 46%; inside P10–P90 (stated 80%) 79% / 73%. Per-row ranges and rank ranges come from 200 seeded bootstrap refits of both models.

## Token odds

Logistic model on the 645 peers with a listing date (327 record a token, base rate 50.7%). Terms kept only if the Brier score fell in ten-fold AND walk-forward:

| Term, added in order | Ten-fold Brier | Walk-forward Brier | Verdict |
|---|---|---|---|
| base rate of peers | 0.251 (49%) | 0.281 (34%) | baseline |
| + age, years listed | 0.217 (66%) | 0.233 (66%) | kept |
| + family effect, ridge 8 | 0.203 (67%) | 0.222 (66%) | kept |
| + size curve, ln TVL | 0.203 (68%) | 0.221 (66%) | kept |
| + 7-day TVL growth | 0.201 (68%) | 0.220 (66%) | kept |
| + chain count | 0.202 (69%) | 0.220 (66%) | tested, not kept |
| + control: growth of another row | 0.203 (68%) | 0.220 (66%) | noise control — must not help |

Fitted logits: years listed +0.58 ± 0.08, ln TVL +0.09 ± 0.05, 7-day growth −1.76 ± 0.84. Board odds are survival-conditional: the model's chance a peer records a token by the oldest cohort's age (5.07 yr) given none by its own age, `(p_ref − p_now) / (1 − p_now)`, clamped [0.02, 0.97] — so how long a protocol has run with no token prices directly into its expected value. Protocols without a listing date use their family's median age, marked * on the page.

**Calibration** (walk-forward test fold, 194 later-listed peers the model had not seen): predicted 0–20% → mean predicted 14.5%, observed 18.7% (n=75); 20–40% → 27.5% vs 44.4% (n=115); 40–60% → 41.7% vs 25.0% (n=4); no test peer was predicted above 60%. The model underpredicts the later cohort's token rate in the 20–40% bin — printed on the page, not hidden.

**Size curve** (peers by TVL band; mean odds = mean survival odds over pre-token peers in the band):

| TVL band | Peers | Token rate | Mean odds |
|---|---|---|---|
| $0–10M | 125 | 46.4% | 67.6% |
| $10–25M | 164 | 50.0% | 68.3% |
| $25–50M | 93 | 46.2% | 70.4% |
| $50–100M | 83 | 51.8% | 72.1% |
| $100–250M | 75 | 54.7% | 72.7% |
| $250M+ | 105 | 57.1% | 62.8% |

## Four named lanes

Every one of the 758 protocols sits in exactly one lane:

| Lane | Rule | Count | TVL | Figure sum |
|---|---|---|---|---|
| 1 · Ranked radar | Pre-token and eligible: ranked by expected value | 197 | $20.66B | $1,553,736,845 expected |
| 2 · Priced peers | Records a token with a cap and a listing date: the value-model fit set | 95 | $57.07B | $10,154,032,008 cap |
| 3 · Token trades, outside the fit | Records a token but outside the fit: cap without a listing date, or no usable cap | 321 | $272.83B | $5,392,153,661 cap |
| 4 · Set aside: forms of traded tokens | Pre-token but set aside: bridge, liquid staking/restaking, CEX/exchange, wrapped/staked/versioned name, or other watchlist-rule exclusion | 145 | $115.14B | $2,079,828,156 if ranked |

Lane 1 holds all 40 watchlist protocols + 137 early (below the $50M floor) + 20 off-list (above the floor, left out by the house list's own rules). Non-watchlist eligibility applies the watchlist exclusions: Bridge/Canonical Bridge, Liquid Staking/Restaking, Restaked BTC and CEX categories; exchange-named protocols; whole-word wrapped/staked/staking names; version-suffixed names. Ranks are 1..197 by expected value, strictly decreasing (ties broken by $1 decrements). Lane-4 protocols are each priced at the value the model would imply if ranked. Protocols whose token already trades are calibration peers, never board rows.

Top of the board: Sentora Curator $56,524,735 (odds 73.3%, multiple ×0.028), Steakhouse Financial $55,769,527 (72.4%, ×0.028), Gauntlet $41,742,999 (69.9%, ×0.038), Veda $34,026,633 (74.0%, ×0.029), USDD $28,216,277 (75.9%, ×0.035). The page re-checks itself in the browser: watchlist coverage 40/40, lanes sum 758/758, board sorted, code recomputes board 197/197, checksum 3c82b29a = main.ts, board total $1,553,736,845.

## Farm plans and verdicts

Ten steps per protocol — SETUP (day 0), VERIFY (day 0), FUND (day 1), RISK (day 1), CORE (day 1), DEEPEN (day 2), CADENCE (day 7+ weekly), WATCH (day 7+ weekly), EXIT (day 84), RECORD (day 1) — each printed as `Day N · PHASE — action. Cost $X · Time Y min · Z tx.` Fees price transactions at typical simple-transaction costs (Ethereum $3.50, L2s $0.15, Solana $0.01, BSC $0.30, other EVM $0.40; weekly touches on the cheapest chain the protocol lists). Plan size is 0.02% of TVL, capped at $10,000, floored at $250. The dashboard rebuilds the same 10 steps in the browser (`farmPlan`) from the same family scripts main.ts uses — verified step-for-step identical to board.json on all 197 rows.

Verdict waterfall (`farmVerdict`), farmer-count scenario stated plainly: points-era allocations reward active wallets sublinearly rather than strict TVL pro-rata, so the 7.0% drop pool of expected value is split across an estimated farmer count `farmers = clamp(round(4000 × √(TVL / $100M)), 300, 40000)`, weighted by activity `w = 0.5 + deposit / (deposit + $5,000)`; `gross = expected value × 7% × w / farmers`. Horizon 12 weeks; T-bill 4%/yr; hands-on time $25/hr. Net = gross − fees (fixed + weekly × 12) − time cost (total hours × $25) − T-bill opportunity (deposit × 4% × 12/52); net per hour = net / total hours; **Farm** ≥ $15/hr, **Selective** ≥ $0/hr, else **Skip**. All scenario constants live in `RADAR_MODEL.scenario` (main.ts) and the dashboard reads them from there. Allocation rules are unknown — this is a scenario, not a promise. At the base scenario the board splits **89 Farm / 79 Selective / 29 Skip**; the best plan (Drakewell, rank 45) nets $60.23/hr (gross $334.00 across ≈2,125 farmers at weight ×1.030). Sensitivity on the pool: at half (3.5%) 0 Farm / 7 Selective / 190 Skip; at double (14%) 189 Farm / 2 Selective / 6 Skip. Each detail view shows the waterfall — farmers, weight and the gross formula line included so the gross is auditable — plus this sensitivity. Yield earned while farming is excluded, so nets are conservative. Exit rule: withdraw if TVL prints 17% down in a week (worse than 95% of this snapshot's protocols), if withdrawals pause, or if the team says a snapshot was taken.

## Dashboard

Static, no-network page (`dashboard/index.html` + `app.css` + `app.js` + `data-evidence.js` = 59,631 bytes of source text, inside the 61,440-byte dossier budget, plus compact `z-rows.js` at 47,956 bytes): `data-evidence.js` carries `RADAR_MODEL` and the 95 priced peers (`RADAR_PEERS`), `z-rows.js` carries the 197 board rows in rank order and the lane-grouped ledger (`RADAR_LEDGER` = slugs grouped 197/95/321/145). Header with snapshot line and a live integrity strip (coverage, lanes, ordering, recomputation, checksum, total, and the base-scenario verdict counts), the four-lane ledger, a sticky controls bar with search + scope chips (All ranked / Watchlist / Early / Off-list) + verdict chips + sort (expected value, launch value, odds, TVL, net per hour), a dense sortable board (rank, protocol, lane/scope tag, TVL, 7d, age, multiple, odds, launch value, expected value, net/hr, verdict), a detail view per protocol (value breakdown base × size × category, bootstrap ranges and rank range, 6 nearest priced peers with held-out ratios and peer-median vs model multiple, odds context from the size curve, farm waterfall with sensitivity, the 10-step plan — rank 1 open by default), an evidence section (value ladder with kept/dropped and the noise control, blind starter comparison, odds ladder with Brier vs base rate, calibration table, size × odds SVG curve, range honesty), and a methodology footer mapping the five judging criteria to the named functions `impliedValue`, `farmPlan`, `farmVerdict`, `nearestPeers`.

## How to Run

```bash
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# Outputs: out/board.json, out/dashboard/ (index.html, app.css, app.js,
# data-evidence.js, z-rows.js), out/screenshots/, out/dossier.json
```

Node 22, standard library only, no network; two runs write identical bytes (seeded bootstrap, no clock or unseeded randomness). Runtime ≈ 15 s. Then open `out/dashboard/index.html` in a browser.

## Disclaimer

**Implied/expected value is this entry's own claim**, never make.fun's. The board says a protocol "records no token" in DefiLlama's snapshot, never "has no token" — a protocol may have a token the snapshot does not record. This is not financial advice; every farm plan can lose the deposit it puts at risk.
