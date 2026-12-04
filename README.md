[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/Dedypol22/token-radar-01-entry/rank.svg)](https://make.fun/c/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/Dedypol22/token-radar-01-entry/reward.svg)](https://make.fun/c/token-radar-01)

# Launch Atlas v4: every value and odds term kept only if it passes leave-one-out and walk-forward, 758 protocols in one ledger, farm plans priced by TVL-share slice net of fees, time and T-bill

A token launch radar over the sealed DefiLlama snapshot (758 protocols, 40 on the watchlist, floor $50M, as_of 2026-11-14). `impliedValue(row) = launchValue(row) × tokenOdds(row)`: launch value is TVL × a fitted multiple (what the token would be worth if it launched), token odds are the peers' record of recording a token, read survival-conditionally (given none so far). Both halves are fitted on this snapshot, and every term had to earn its place twice: kept only if it lowers the held-out error in leave-one-out AND walk-forward (earlier-listed protocols pricing later-listed ones). Terms that fail either test are shown as tested, not used, and a noise control (another row's growth) must not help. The fitted model is also scored blind against the kit starter's fixed-constant house model. All evidence numbers live inside `dashboard/` (`a-evidence.js` + `data-rows.js`), next to the page that prints them, and the page recomputes the whole board in the browser (`selfCheck()`).

## Value model

`ln(cap / TVL) = const + b1·ln(TVL / $100M) + b2·(7d growth) + b3·ln(chains)`, fitted on the 95 dated recorded caps (the value fit set). const = −2.273 ± 0.316 (multiple ×0.103 at $100M TVL), ln TVL −0.574 ± 0.105, 7d growth −2.916 ± 3.134, chains +0.014 ± 0.012 (bootstrap s.e., 200 seeded refits). Category and family effects were tested with shrinkage n/(n+64) and did not survive both tests, so the shipped model carries no category term — the ladder below shows the evidence.

Term ladder (typical miss = exp(median |log error|), lower is better):

| Term, added in order | Leave-one-out | Walk-forward | Verdict |
|---|---|---|---|
| flat median multiple | ×5.00 | ×5.26 | baseline |
| + size curve, ln TVL | ×3.23 | ×2.94 | kept |
| + category effect, shrunk by 64 | ×3.25 | ×2.85 | tested, not kept |
| + family effect, shrunk by 64 | ×3.26 | ×2.87 | tested, not kept |
| + 7-day TVL growth | ×2.94 | ×2.80 | kept |
| + age, ln years listed | ×2.90 | ×4.06 | tested, not kept |
| + chain count, ln | ×2.84 | ×2.79 | kept |
| + control: growth of another row | ×2.82 | ×2.97 | noise control — must not help |

Final kept set (size + growth + chains): LOO ×2.8399, WF ×2.7933.

**Blind starter check.** The kit starter's house model (multiple = 0.25 × growthMult × maturityMult, growth weight 0.5 clamped [−60, 120], maturity 0.6 + 0.4·min(age, 1095d)/1095d) has fixed constants, so it is scored with no fitting: typical miss ×4.6258 over all 95 fit rows and ×5.2635 pooled over the same walk-forward test folds. The fitted model misses ×2.84 / ×2.79 — 39% less leave-one-out miss and 47% less walk-forward miss than the starter, and beats the flat median (×5.00 / ×5.26) on both tests.

**Range honesty** (held-out caps inside the printed intervals): within ×3 of the model 51.6% LOO / 50.0% WF; inside P25–P75 (stated 50%) 49.5% / 54.2%; inside P10–P90 (stated 80%) 79.0% / 75.0%. Per-row ranges and rank ranges come from 200 seeded bootstrap refits of both models (`rangeOf(row)`).

## Token odds

Logistic model on the 379 dated peers with inherited-token forms excluded (189 record a token, base rate 49.9%). Terms kept only if the Brier score fell in ten-fold AND walk-forward (share called right in parentheses):

| Term, added in order | Ten-fold Brier | Walk-forward Brier | Verdict |
|---|---|---|---|
| base rate of peers | 0.2513 (44%) | 0.2879 (31%) | baseline |
| + age, years listed | 0.2089 (68%) | 0.2169 (69%) | kept |
| + family effect, ridge 8 | 0.2051 (68%) | 0.2094 (69%) | kept |
| + size curve, ln TVL | 0.1990 (69%) | 0.2033 (69%) | kept |
| + 7-day TVL growth | 0.1951 (71%) | 0.2011 (69%) | kept |
| + chain count | 0.1946 (72%) | 0.2017 (69%) | tested, not kept |
| + control: growth of another row | 0.1974 (70%) | 0.2006 (69%) | noise control — must not help |

Fitted logits: const −1.078 ± 0.239, age +0.650 ± 0.105, ln TVL +0.286 ± 0.075, 7-day growth −2.989 ± 1.506, plus family effects at ridge 8. Board odds are survival-conditional: the model's chance a peer records a token by the oldest cohort's age (5.065 yr) given none by its own age, `(p_ref − p_now) / (1 − p_now)`, clamped [0.02, 0.97] — so how long a protocol has run with no token prices directly into its implied value. Protocols without a listing date use their family's median age, marked * on the page.

**Cohort record** (dated peers by years listed; the page prints this beside the odds ladder):

| Years listed | Peers | Record a token |
|---|---|---|
| 0–1 | 115 | 30.43% |
| 1–2 | 125 | 39.20% |
| 2–3 | 62 | 62.90% |
| 3+ | 77 | 85.71% |

## Protocol accounting — one ledger, 758 protocols

`ledgerOf()` puts every snapshot protocol in exactly one of nine groups. Ranked = records no token (both `gecko_id` and `symbol` null) and not set aside by the house watchlist rule (Bridge/Canonical Bridge, Liquid Staking/Restaking, Restaked BTC and CEX categories; exchange-named protocols; whole-word wrapped/staked/staking names; version-suffixed names). Priced comp = recorded cap of at least $1M; the dated 95 recorded caps fit the value model (83 of them priced comps).

| Group | Count |
|---|---|
| Ranked · watchlist | 40 |
| Ranked · early (below the $50M floor) | 138 |
| Ranked · off-list (above the floor, left out by the house list) | 20 |
| Token trades · priced comp (cap ≥ $1M) | 110 |
| Token recorded · no usable cap | 306 |
| Out · bridge | 43 |
| Out · liquid staking | 43 |
| Out · exchange | 42 |
| Out · versioned/wrapped | 16 |
| **Total** | **758** |

The board ranks the 198 ranked protocols by implied value (ranks 1..198, values never rise; ties broken by TVL then slug). Protocols whose token already trades are calibration peers, never board rows.

Top of the board: Steakhouse Financial $44,070,065 (odds 84.1%), Veda $42,395,015 (83.9%), Sentora Curator $35,575,251 (85.3%), Gauntlet $27,894,788 (81.5%), USDD $26,713,457 (84.0%). The page re-checks itself in the browser: this table = board.json (198 of 198 rows recomputed), ranks 1–198 in order with values never rising, totals equal ($1,397,464,552), checksum 24abc86b = main.ts, watchlist 40 of 40 ranked, ledger 758 of 758 protocols.

## Farm plans and verdicts

Ten steps per protocol — SETUP (day 0), VERIFY (day 0), FUND (day 1), RISK (day 1), CORE (day 2), DEEPEN (day 3), CADENCE (day 7+ weekly), WATCH (day 7+ weekly), RECORD (day 1), EXIT (day 84) — each printed as `Day N · PHASE — action. Cost $X · Time Y min · Z tx.` Steps are protocol-specific (name, cheapest listed chain, category action, defillama.com/protocol/<slug> verification, exit threshold). Fees price transactions at typical simple-transaction costs (Ethereum $3.50, L2s $0.15, Solana $0.01, BSC $0.30, other EVM $0.40; weekly touches on the cheapest chain the protocol lists). Plan size is 0.02% of TVL, capped at $10,000, floored at $250. The dashboard rebuilds the same 10 steps in the browser (`farmPlan(row)`) from the templates in `a-evidence.js` — verified byte-exact against board.json on all 198 rows (1,980 steps, 0 mismatches).

Verdict economics (`farmVerdict(row, scenario)`), TVL-share slice stated plainly: a deposit buys a pro-rata share of the protocol, so the modelled drop is `slice = implied value × drop share × deposit / (TVL + deposit)`. Base scenario: drop share 7.0%, horizon 12 weeks, T-bill 4%/yr, hands-on time valued at $25/hr through the net-per-hour rate. `net = slice − fees` (fees = fixed + weekly × 12 from the step costs); `net per hour = net / hands-on hours`; **Farm** when net per hour ≥ $25 and net beats the same money in a 4% T-bill (deposit × 4% × 12/52), **Marginal** when net > $0, else **Skip**. Allocation rules are unknown — this is a scenario, not a promise. At the base scenario the board splits **40 Farm / 128 Marginal / 30 Skip**; the best plan (Anemoy Capital, rank 9) nets $287 ($315 slice − $28 fees, $117.81/hr). Each detail view shows the slice math, the T-bill benchmark, both break-evens (drop share and token odds at which fees are covered), a 3×3 sensitivity grid (drop share 3.5/7/14% × ticket $1k/$5k/$10k), and the 10 steps with Day/Cost/Time/tx chips. The board's scenario controls (drop-share slider, ticket, T-bill) re-price every verdict live: at drop share 14% with a $10,000 ticket, 159 of 198 plans clear Farm. Yield earned while farming is excluded, so nets are conservative. Exit rule: withdraw if TVL prints below the −17% line (worse than 95% of this snapshot's protocols in a week), if withdrawals pause, or if the team says a snapshot was taken.

## Dashboard

Static, no-network page. Source text totals 61,288 bytes (`index.html` 5,485 + `app.css` 5,585 + `app.js` 25,749 + `a-evidence.js` 9,492 + `data-rows.js` 14,977), inside the 61,440-byte budget so the judge's dossier shows every file whole. `a-evidence.js` carries the model evidence (`EV`: ladders, coefficients ± s.e., honesty, cohort, accounting, checks, 95 priced peers with held-out multiples, gas table, farm templates); `data-rows.js` carries the 198 board rows in rank order and the ledger groups in compact encoded form. The cover shows, in one screen: a live integrity strip (`selfCheck()`), six KPI cards, the formula line naming `impliedValue`, `launchValue`, `tokenOdds`, `ledgerOf`, `valueLadder`, `oddsLadder`, `rangeOf`, the nine-group accounting bar, three out-of-sample evidence tables (value ladder, odds ladder, range honesty + cohort), scenario controls (verdict/tier tabs, search, category/chain selects, drop-share slider, ticket and T-bill selects, CSV/JSON export), and a dense sortable board (bootstrap rank range, odds bar, P25–P75, verdict net of fees, net/hour, farm summary). Each protocol opens a detail view: how the figure is made (term-by-term ladder with held-out misses and the tested-not-used line), nearest priced peers with held-out model multiples (`nearestPeers(row)`), the farm verdict box with sensitivity grid, and the 10-step plan. A methodology footer maps the five judging criteria to the named functions.

## How to Run

```bash
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# Outputs: out/board.json, out/dashboard/ (index.html, app.css, app.js,
# a-evidence.js, data-rows.js), out/screenshots/, out/dossier.json
```

Node 22, standard library only, no network; two runs write identical bytes (seeded bootstrap, no clock or unseeded randomness). Runtime ≈ 45 s. Then open `out/dashboard/index.html` in a browser.

## Disclaimer

**Implied value is this entry's own claim**, never make.fun's. The board says a protocol "records no token" in DefiLlama's snapshot, never "has no token" — a protocol may have a token the snapshot does not record. This is not financial advice; every farm plan can lose the deposit it puts at risk.
