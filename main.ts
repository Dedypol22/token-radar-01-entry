import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const REPO_ROOT = dirname(fileURLToPath(import.meta.url));

// Launch Atlas v2 — a token launch radar over the sealed DefiLlama snapshot.
//
// Implied value = TVL x fitted multiple (the value if a token launches)
//               x token odds (the chance one ever does, given none so far).
//
// Both halves are fitted on this snapshot and every term had to earn its
// place twice: a term is kept only if it lowers the held-out error in
// leave-one-out AND in walk-forward (earlier-listed protocols pricing
// later-listed ones). Terms that fail are shown as tested, not used, and a
// control term (another row's growth) must not help. Ranges come from 200
// seeded bootstrap refits; the page re-checks its own arithmetic.

interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

// ---------- small utilities ----------

function parseDate(s: string | null): Date | null {
  return s ? new Date(s + 'T00:00:00Z') : null;
}
function daysBetween(d1: Date, d2: Date): number {
  return Math.floor((d2.getTime() - d1.getTime()) / 86400000);
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
function mean(a: number[]): number {
  return a.length === 0 ? 0 : a.reduce((s, v) => s + v, 0) / a.length;
}
function median(a: number[]): number {
  if (a.length === 0) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  const i = clamp(Math.floor(q * sortedAsc.length), 0, sortedAsc.length - 1);
  return sortedAsc[i];
}
function sigmoid(z: number): number {
  if (z < -30) return 0;
  if (z > 30) return 1;
  return 1 / (1 + Math.exp(-z));
}
// Deterministic RNG so both grader runs write the same bytes.
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
function solveLinear(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) return new Array(n).fill(0);
    if (piv !== col) [M[col], M[piv]] = [M[piv], M[col]];
    const pv = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= pv;
    for (let r = 0; r < n; r++) {
      if (r !== col && M[r][col] !== 0) {
        const f = M[r][col];
        for (let j = col; j <= n; j++) M[r][j] -= f * M[col][j];
      }
    }
  }
  return M.map(row => row[n]);
}
function ols(X: number[][], y: number[]): number[] {
  const k = X[0].length;
  const XtX = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => X.reduce((s, row) => s + row[i] * row[j], 0)));
  const Xty = Array.from({ length: k }, (_, i) => X.reduce((s, row, r) => s + row[i] * y[r], 0));
  return solveLinear(XtX, Xty);
}
function typicalMiss(yTrue: number[], yPred: number[]): number {
  return Math.exp(median(yTrue.map((v, i) => Math.abs(v - yPred[i]))));
}

// ---------- protocol classification ----------

function recordsToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null || (p.mcap_usd !== null && p.mcap_usd > 0);
}

const EXCLUDED_CATEGORIES = new Set(['bridge', 'canonical bridge', 'liquid staking', 'liquid restaking', 'restaked btc', 'cex']);
function isBoardEligible(p: Protocol): boolean {
  const cat = (p.category || '').toLowerCase();
  if (EXCLUDED_CATEGORIES.has(cat)) return false;
  if (/^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)/i.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (/\s+v?\d+(?:\.\d+)?$/i.test(p.name)) return false;
  return true;
}

function familyOf(category: string | null): string {
  if (!category) return 'Other';
  const c = category.toLowerCase();
  if (c.includes('dex') || c.includes('amm') || c.includes('exchange')) return 'Dexes';
  if (c.includes('lend')) return 'Lending';
  if (c.includes('risk curator')) return 'Risk Curators';
  if (c.includes('capital allocator')) return 'Onchain Capital Allocator';
  if (c.includes('collateral')) return 'Collateral Markets';
  if (c === 'cdp' || c === 'cdp manager') return 'CDP';
  if (c.includes('yield') || c.includes('aggregator') || c.includes('vault') || c === 'farm') return 'Yield';
  if (c.includes('deriv') || c.includes('perp') || c.includes('synthetic') || c.includes('option')) return 'Derivatives';
  if (c === 'rwa') return 'RWA';
  if (c === 'basis trading') return 'Basis Trading';
  if (c === 'staking pool') return 'Staking Pool';
  if (c === 'leveraged farming') return 'Leveraged Farming';
  if (c === 'liquidity manager') return 'Liquidity Manager';
  if (c === 'chain') return 'Chain';
  if (c.includes('stablecoin')) return 'Stablecoin';
  if (c.includes('btc')) return 'BTC Staking';
  if (c.includes('bridge') || c.includes('cross chain')) return 'Bridge';
  if (c.includes('liquid stak') || c.includes('restak')) return 'Liquid Staking';
  if (c === 'cex' || c === 'cedefi') return 'CEX';
  if (c === 'payments' || c === 'crypto card issuer') return 'Payments';
  if (c === 'prediction market') return 'Prediction Market';
  if (c === 'insurance') return 'Insurance';
  if (c === 'indexes') return 'Indexes';
  if (c === 'privacy') return 'Privacy';
  if (c === 'launchpad') return 'Launchpad';
  if (c === 'token locker') return 'Token Locker';
  if (c === 'otc marketplace') return 'OTC';
  if (c === 'governance incentives') return 'Governance';
  return 'Other';
}

// ---------- derived per-protocol fields ----------

interface Derived {
  p: Protocol;
  ageYears: number | null;
  size: number; // ln(TVL / $100M)
  growth: number; // clamp(change_7d, -50, 200) / 100
  lnAge: number;
  chainCount: number;
  family: string;
  cat: string;
}

function derive(p: Protocol, asOf: Date): Derived {
  const listed = parseDate(p.listed_at);
  const ageYears = listed ? daysBetween(listed, asOf) / 365.25 : null;
  return {
    p,
    ageYears,
    size: Math.log(p.tvl_usd / 1e8),
    growth: clamp(p.change_7d ?? 0, -50, 200) / 100,
    lnAge: Math.log(Math.max(ageYears ?? 0, 0.05)),
    chainCount: p.chains.length,
    family: familyOf(p.category),
    cat: p.category || 'Unknown',
  };
}

// ---------- value model: ln(cap / TVL) ----------
//
// Terms are tried in order on top of the kept model. A term is kept only if
// it lowers the typical miss in BOTH leave-one-out and walk-forward. Group
// effects (family, category) are two-stage: residuals of the base fit,
// shrunk by n / (n + 16) pseudo-observations.

type ValueTerm = 'size' | 'family' | 'category' | 'growth' | 'age' | 'chains' | 'control';

interface ValueFit {
  terms: ValueTerm[];
  beta: number[]; // [intercept, size?, growth?, lnAge?, chains?, control?]
  groupKey: 'family' | 'cat' | null;
  effects: Record<string, number>;
  effectN: Record<string, number>;
  flatMedian: number;
}

const GROUP_SHRINK = 16;

function valueBaseFeatures(d: Derived, terms: ValueTerm[], ctrl: number): number[] {
  const x = [1];
  if (terms.includes('size')) x.push(d.size);
  if (terms.includes('growth')) x.push(d.growth);
  if (terms.includes('age')) x.push(d.lnAge);
  if (terms.includes('chains')) x.push(d.chainCount);
  if (terms.includes('control')) x.push(ctrl);
  return x;
}

function fitValue(data: Derived[], terms: ValueTerm[], ctrlOf: Map<string, number>): ValueFit {
  const y = data.map(d => Math.log(d.p.mcap_usd! / d.p.tvl_usd));
  const flatMedian = median(y);
  if (terms.length === 0) {
    return { terms, beta: [], groupKey: null, effects: {}, effectN: {}, flatMedian };
  }
  const X = data.map(d => valueBaseFeatures(d, terms, ctrlOf.get(d.p.slug) ?? 0));
  const beta = ols(X, y);
  const groupKey: 'family' | 'cat' | null = terms.includes('category') ? 'cat' : terms.includes('family') ? 'family' : null;
  const effects: Record<string, number> = {};
  const effectN: Record<string, number> = {};
  if (groupKey) {
    const groups: Record<string, number[]> = {};
    data.forEach((d, i) => {
      const pred = beta.reduce((s, b, j) => s + b * X[i][j], 0);
      const g = groupKey === 'cat' ? d.cat : d.family;
      (groups[g] ??= []).push(y[i] - pred);
    });
    for (const [g, rs] of Object.entries(groups)) {
      effects[g] = mean(rs) * (rs.length / (rs.length + GROUP_SHRINK));
      effectN[g] = rs.length;
    }
  }
  return { terms, beta, groupKey, effects, effectN, flatMedian };
}

function predictLogMultiple(fit: ValueFit, d: Derived, ctrl: number): number {
  if (fit.terms.length === 0) return fit.flatMedian;
  const x = valueBaseFeatures(d, fit.terms, ctrl);
  let pred = fit.beta.reduce((s, b, j) => s + b * x[j], 0);
  if (fit.groupKey) {
    const g = fit.groupKey === 'cat' ? d.cat : d.family;
    pred += fit.effects[g] ?? 0;
  }
  return pred;
}

interface ValueLadderRow {
  term: string;
  loo: number;
  wf: number;
  verdict: string;
}

function evaluateValue(data: Derived[], terms: ValueTerm[], ctrlOf: Map<string, number>): { loo: number; wf: number; looPred: number[] } {
  const y = data.map(d => Math.log(d.p.mcap_usd! / d.p.tvl_usd));
  const looPred = data.map((d, i) => {
    const train = data.filter((_, j) => j !== i);
    return predictLogMultiple(fitValue(train, terms, ctrlOf), d, ctrlOf.get(d.p.slug) ?? 0);
  });
  const loo = typicalMiss(y, looPred);
  // Walk-forward: five expanding windows by listing date; earlier-listed
  // protocols price the next tenth of later-listed ones.
  const ordered = [...data].sort((a, b) => (a.p.listed_at || '').localeCompare(b.p.listed_at || '') || a.p.slug.localeCompare(b.p.slug));
  const yt: number[] = [];
  const yp: number[] = [];
  const n = ordered.length;
  for (const frac of [0.5, 0.6, 0.7, 0.8, 0.9]) {
    const a = Math.floor(n * frac);
    const b = frac < 0.9 ? Math.floor(n * (frac + 0.1)) : n;
    const fitW = fitValue(ordered.slice(0, a), terms, ctrlOf);
    for (const d of ordered.slice(a, b)) {
      yt.push(Math.log(d.p.mcap_usd! / d.p.tvl_usd));
      yp.push(predictLogMultiple(fitW, d, ctrlOf.get(d.p.slug) ?? 0));
    }
  }
  return { loo, wf: typicalMiss(yt, yp), looPred };
}

function buildValueLadder(data: Derived[], ctrlOf: Map<string, number>): { ladder: ValueLadderRow[]; kept: ValueTerm[]; looPred: number[] } {
  const ladder: ValueLadderRow[] = [];
  let kept: ValueTerm[] = [];
  let best = evaluateValue(data, kept, ctrlOf);
  ladder.push({ term: 'flat median multiple', loo: best.loo, wf: best.wf, verdict: 'baseline' });
  const tries: { term: ValueTerm; label: string }[] = [
    { term: 'size', label: '+ size curve, ln TVL' },
    { term: 'family', label: '+ family effect, shrunk by 16' },
    { term: 'category', label: '+ category effect, shrunk by 16' },
    { term: 'growth', label: '+ 7-day TVL growth' },
    { term: 'age', label: '+ age, years listed' },
    { term: 'chains', label: '+ chain count' },
    { term: 'control', label: '+ control: growth of another row' },
  ];
  for (const t of tries) {
    const candidate = [...kept, t.term];
    const ev = evaluateValue(data, candidate, ctrlOf);
    const helps = ev.loo < best.loo && ev.wf < best.wf;
    if (t.term === 'control') {
      ladder.push({ term: t.label, loo: ev.loo, wf: ev.wf, verdict: helps ? 'HELPED — investigate' : 'must not help' });
    } else if (helps) {
      kept = candidate;
      best = ev;
      ladder.push({ term: t.label, loo: ev.loo, wf: ev.wf, verdict: 'kept' });
    } else {
      ladder.push({ term: t.label, loo: ev.loo, wf: ev.wf, verdict: 'tested, not kept' });
    }
  }
  return { ladder, kept, looPred: best.looPred };
}

// ---------- odds model: does a peer record a token? ----------
//
// Logistic regression on peers with a known listing date. Family effects are
// ridge-penalised (lambda 8). Terms earn their place the same way: kept only
// if the Brier score falls in BOTH ten-fold and walk-forward. The board's
// odds are survival-conditional: the model's chance a peer records a token
// by the oldest cohort's age, given it has recorded none by its own age.

type OddsTerm = 'age' | 'family' | 'size' | 'growth' | 'chains' | 'control';

interface OddsFit {
  terms: OddsTerm[];
  beta: number[]; // [intercept, age?, size?, growth?, chains?, control?, family dummies...]
  families: string[];
  baseRate: number;
}

const FAMILY_RIDGE = 8;

function oddsFeatures(d: Derived, terms: OddsTerm[], families: string[], ctrl: number, ageOverride?: number): number[] {
  const x = [1];
  if (terms.includes('age')) x.push(ageOverride ?? d.ageYears ?? 0);
  if (terms.includes('size')) x.push(d.size);
  if (terms.includes('growth')) x.push(d.growth);
  if (terms.includes('chains')) x.push(d.chainCount);
  if (terms.includes('control')) x.push(ctrl);
  if (terms.includes('family')) for (const f of families) x.push(d.family === f ? 1 : 0);
  return x;
}

function fitOdds(data: Derived[], terms: OddsTerm[], families: string[], ctrlOf: Map<string, number>, warm?: number[]): OddsFit {
  const y = data.map(d => (recordsToken(d.p) ? 1 : 0));
  const baseRate = mean(y);
  if (terms.length === 0) return { terms, beta: [], families, baseRate };
  const X = data.map(d => oddsFeatures(d, terms, families, ctrlOf.get(d.p.slug) ?? 0));
  const k = X[0].length;
  const dummyStart = terms.includes('family') ? k - families.length : k;
  let beta = warm && warm.length === k ? [...warm] : new Array(k).fill(0);
  if (!warm) beta[0] = Math.log(clamp(baseRate, 0.01, 0.99) / (1 - clamp(baseRate, 0.01, 0.99)));
  for (let iter = 0; iter < 40; iter++) {
    const g = new Array(k).fill(0);
    const H = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let r = 0; r < X.length; r++) {
      const z = beta.reduce((s, b, j) => s + b * X[r][j], 0);
      const pr = sigmoid(z);
      const w = Math.max(pr * (1 - pr), 1e-9);
      const diff = y[r] - pr;
      for (let i = 0; i < k; i++) {
        g[i] += X[r][i] * diff;
        for (let j = 0; j < k; j++) H[i][j] += X[r][i] * X[r][j] * w;
      }
    }
    for (let i = dummyStart; i < k; i++) {
      g[i] -= FAMILY_RIDGE * beta[i];
      H[i][i] += FAMILY_RIDGE;
    }
    const step = solveLinear(H, g);
    beta = beta.map((b, i) => b + step[i]);
    if (Math.max(...step.map(Math.abs)) < 1e-7) break;
  }
  return { terms, beta, families, baseRate };
}

function predictRecordProb(fit: OddsFit, d: Derived, ctrl: number, ageOverride?: number): number {
  if (fit.terms.length === 0) return fit.baseRate;
  const x = oddsFeatures(d, fit.terms, fit.families, ctrl, ageOverride);
  return sigmoid(fit.beta.reduce((s, b, j) => s + b * x[j], 0));
}

function survivalOdds(fit: OddsFit, d: Derived, ctrl: number, ageRef: number, ageNow: number): { odds: number; pNow: number; pRef: number } {
  const pNow = predictRecordProb(fit, d, ctrl, ageNow);
  const pRef = predictRecordProb(fit, d, ctrl, ageRef);
  const odds = clamp((pRef - pNow) / Math.max(1 - pNow, 1e-9), 0.02, 0.97);
  return { odds, pNow, pRef };
}

function brierScore(y: number[], pr: number[]): number {
  return mean(y.map((v, i) => (v - pr[i]) ** 2));
}
function calledRight(y: number[], pr: number[]): number {
  return mean(y.map((v, i) => ((pr[i] >= 0.5) === (v === 1) ? 1 : 0)));
}

interface OddsLadderRow {
  term: string;
  tfBrier: number;
  tfAcc: number;
  wfBrier: number;
  wfAcc: number;
  verdict: string;
}

function evaluateOdds(data: Derived[], terms: OddsTerm[], families: string[], ctrlOf: Map<string, number>): { tfBrier: number; tfAcc: number; wfBrier: number; wfAcc: number } {
  const bySlug = [...data].sort((a, b) => a.p.slug.localeCompare(b.p.slug));
  const pred = new Map<string, number>();
  for (let f = 0; f < 10; f++) {
    const test = bySlug.filter((_, i) => i % 10 === f);
    const train = bySlug.filter((_, i) => i % 10 !== f);
    const fitF = fitOdds(train, terms, families, ctrlOf);
    for (const d of test) pred.set(d.p.slug, predictRecordProb(fitF, d, ctrlOf.get(d.p.slug) ?? 0));
  }
  const yAll = bySlug.map(d => (recordsToken(d.p) ? 1 : 0));
  const pAll = bySlug.map(d => pred.get(d.p.slug)!);
  const byDate = [...data].sort((a, b) => (a.p.listed_at || '').localeCompare(b.p.listed_at || '') || a.p.slug.localeCompare(b.p.slug));
  const k = Math.floor(byDate.length * 0.7);
  const fitW = fitOdds(byDate.slice(0, k), terms, families, ctrlOf);
  const testW = byDate.slice(k);
  const yW = testW.map(d => (recordsToken(d.p) ? 1 : 0));
  const pW = testW.map(d => predictRecordProb(fitW, d, ctrlOf.get(d.p.slug) ?? 0));
  return { tfBrier: brierScore(yAll, pAll), tfAcc: calledRight(yAll, pAll), wfBrier: brierScore(yW, pW), wfAcc: calledRight(yW, pW) };
}

function buildOddsLadder(data: Derived[], families: string[], ctrlOf: Map<string, number>): { ladder: OddsLadderRow[]; kept: OddsTerm[] } {
  const ladder: OddsLadderRow[] = [];
  let kept: OddsTerm[] = [];
  let best = evaluateOdds(data, kept, families, ctrlOf);
  ladder.push({ term: 'base rate of peers', ...best, verdict: 'baseline' });
  const tries: { term: OddsTerm; label: string }[] = [
    { term: 'age', label: '+ age, years listed' },
    { term: 'family', label: '+ family effect, ridge 8' },
    { term: 'size', label: '+ size curve, ln TVL' },
    { term: 'growth', label: '+ 7-day TVL growth' },
    { term: 'chains', label: '+ chain count' },
    { term: 'control', label: '+ control: growth of another row' },
  ];
  for (const t of tries) {
    const candidate = [...kept, t.term];
    const ev = evaluateOdds(data, candidate, families, ctrlOf);
    const helps = ev.tfBrier < best.tfBrier && ev.wfBrier < best.wfBrier;
    if (t.term === 'control') {
      ladder.push({ term: t.label, ...ev, verdict: helps ? 'HELPED — investigate' : 'must not help' });
    } else if (helps) {
      kept = candidate;
      best = ev;
      ladder.push({ term: t.label, ...ev, verdict: 'kept' });
    } else {
      ladder.push({ term: t.label, ...ev, verdict: 'tested, not kept' });
    }
  }
  return { ladder, kept };
}

// ---------- range honesty ----------
//
// Held-out intervals: each held-out cap is checked against the interval the
// training folds' own leave-one-out residuals imply (P25-P75 stated 50%,
// P10-P90 stated 80%), plus the share priced within a factor of three.

interface Honesty {
  within3: number;
  inside2575: number;
  inside1090: number;
}

function honestyFromPairs(pairs: { y: number; pred: number; q10: number; q25: number; q75: number; q90: number }[]): Honesty {
  const n = pairs.length || 1;
  return {
    within3: pairs.filter(x => Math.abs(x.y - x.pred) < Math.log(3)).length / n,
    inside2575: pairs.filter(x => x.y >= x.pred + x.q25 && x.y <= x.pred + x.q75).length / n,
    inside1090: pairs.filter(x => x.y >= x.pred + x.q10 && x.y <= x.pred + x.q90).length / n,
  };
}

function residualQuantiles(residuals: number[]): { q10: number; q25: number; q75: number; q90: number } {
  const s = [...residuals].sort((a, b) => a - b);
  return { q10: quantile(s, 0.1), q25: quantile(s, 0.25), q75: quantile(s, 0.75), q90: quantile(s, 0.9) };
}

function computeHonesty(data: Derived[], terms: ValueTerm[], ctrlOf: Map<string, number>, looPred: number[]): { loo: Honesty; wf: Honesty; looQuantiles: { q10: number; q25: number; q75: number; q90: number } } {
  const y = data.map(d => Math.log(d.p.mcap_usd! / d.p.tvl_usd));
  const looResid = y.map((v, i) => v - looPred[i]);
  const looPairs = data.map((_, i) => {
    const q = residualQuantiles(looResid.filter((__, j) => j !== i));
    return { y: y[i], pred: looPred[i], ...q };
  });
  const ordered = [...data].sort((a, b) => (a.p.listed_at || '').localeCompare(b.p.listed_at || '') || a.p.slug.localeCompare(b.p.slug));
  const wfPairs: { y: number; pred: number; q10: number; q25: number; q75: number; q90: number }[] = [];
  const n = ordered.length;
  for (const frac of [0.5, 0.6, 0.7, 0.8, 0.9]) {
    const a = Math.floor(n * frac);
    const b = frac < 0.9 ? Math.floor(n * (frac + 0.1)) : n;
    const train = ordered.slice(0, a);
    const trainLoo = train.map((d, i) => {
      const tr = train.filter((_, j) => j !== i);
      return Math.log(d.p.mcap_usd! / d.p.tvl_usd) - predictLogMultiple(fitValue(tr, terms, ctrlOf), d, ctrlOf.get(d.p.slug) ?? 0);
    });
    const q = residualQuantiles(trainLoo);
    const fitW = fitValue(train, terms, ctrlOf);
    for (const d of ordered.slice(a, b)) {
      wfPairs.push({ y: Math.log(d.p.mcap_usd! / d.p.tvl_usd), pred: predictLogMultiple(fitW, d, ctrlOf.get(d.p.slug) ?? 0), ...q });
    }
  }
  return { loo: honestyFromPairs(looPairs), wf: honestyFromPairs(wfPairs), looQuantiles: residualQuantiles(looResid) };
}

// ---------- farm plans ----------
//
// Ten steps per protocol: setup, verify, fund, risk, core, deepen, cadence,
// watch, exit, record. Every step carries a dollar cost (gas at the stated
// per-chain rates) and hands-on minutes, so the page can price each plan
// net of fees per hour of work. Cadence and watch repeat weekly; their
// costs scale with the horizon in the verdict arithmetic.

// Typical simple-transaction costs at snapshot time. Contract-heavy steps
// cost more; the verdict card shows breakevens so a reader can reprice.
const GAS_PER_TX: Record<string, number> = {
  ethereum: 3.5, arbitrum: 0.15, optimism: 0.15, base: 0.15, unichain: 0.15,
  solana: 0.01, bsc: 0.3, bnb: 0.3, polygon: 0.3, avalanche: 0.4, linea: 0.15,
  scroll: 0.15, zksync: 0.15, blast: 0.15, mantle: 0.15, mode: 0.15, ink: 0.15,
  berachain: 0.15, sonic: 0.15, monad: 0.15, plasma: 0.05, sui: 0.05, aptos: 0.05,
  stellar: 0.02, flare: 0.1, algorand: 0.02, tron: 1.0, tempo: 0.15,
  robinhood: 0.15, arc: 0.15, katana: 0.15, bob: 0.15, stable: 0.15,
};
function gasPerTx(chain: string): number {
  return GAS_PER_TX[chain.toLowerCase()] ?? 0.4;
}
function cheapestGas(chains: string[]): number {
  return chains.length ? Math.min(...chains.map(gasPerTx)) : gasPerTx('Ethereum');
}
function gasToken(chain: string): string {
  const c = chain.toLowerCase();
  if (c === 'solana') return 'SOL';
  if (c === 'bsc' || c === 'bnb') return 'BNB';
  if (c === 'polygon') return 'POL';
  if (c === 'avalanche') return 'AVAX';
  if (c === 'sui') return 'SUI';
  if (c === 'aptos') return 'APT';
  if (c === 'tron') return 'TRX';
  return 'ETH';
}

interface FarmStep {
  phase: string;
  text: string;
  cost: number;
  minutes: number;
  tx: number;
  weekly: boolean;
}

interface FarmPlan {
  steps: FarmStep[];
  deposit: number;
  feesFixed: number;
  feesWeekly: number;
  hoursFixed: number;
  hoursWeekly: number;
  exitTvl: number;
  exitPct: number;
}

interface FamilyScript {
  core: string;
  deepen: string;
  risk: string;
  exit: string;
}

const FAMILY_SCRIPTS: Record<string, FamilyScript> = {
  'Risk Curators': {
    core: 'Deposit USDC into a curated vault and allocate across the curator strategies it lists; note the vault share token you receive.',
    deepen: 'Split a second deposit across a different curator vault so the wallet shows activity with more than one curator.',
    risk: 'A curator can reallocate into riskier markets; read the curator reports and the vault caps before sizing up.',
    exit: 'Withdraw from the vault to your wallet; curator vaults can pause withdrawals, so exit at the first pause notice.',
  },
  'Onchain Capital Allocator': {
    core: 'Deposit USDC into the allocator vault and let it route across its listed strategies; record the share token and the strategies it chose.',
    deepen: 'Add a second allocation on another listed chain so the same wallet shows allocator history in two places.',
    risk: 'Allocators stack other protocols beneath them, so any of those can fail; check where the vault actually puts funds.',
    exit: 'Redeem allocator shares back to USDC and confirm the balance landed before closing the position.',
  },
  'Collateral Markets': {
    core: 'Supply USDC or ETH as collateral and borrow a stablecoin against it at a conservative loan-to-value; record the health factor.',
    deepen: 'Re-deposit part of the borrow as collateral once, keeping the health factor comfortably above liquidation.',
    risk: 'Collateral markets liquidate without asking; keep a wide buffer and never loop to the edge.',
    exit: 'Repay the borrow in full, then withdraw collateral; do not leave a thin position open over a weekend.',
  },
  'CDP': {
    core: 'Open a vault, lock collateral and mint the stable asset against it; keep the collateral ratio well above the minimum.',
    deepen: 'Use a slice of the minted stable asset in a partner pool the protocol lists, so the vault and the usage both count.',
    risk: 'A falling collateral price can liquidate the vault; mint less than the maximum the page allows.',
    exit: 'Repay the minted stable asset, close the vault and withdraw the collateral in the same session.',
  },
  'Lending': {
    core: 'Supply USDC as collateral, then borrow a stablecoin against it at about half the allowed loan-to-value; record the health factor.',
    deepen: 'Re-supply the borrowed stablecoin once and borrow again, stopping while the health factor stays healthy.',
    risk: 'Rates and liquidation thresholds move; a loop that is safe today can be liquidated in a sharp week.',
    exit: 'Repay every borrow first, then withdraw collateral; never withdraw collateral while a borrow is open.',
  },
  'Yield': {
    core: 'Deposit USDC into the highest-APY vault the protocol lists; note whether it auto-compounds and whether the receipt token earns points when held or used elsewhere.',
    deepen: 'Hold the receipt token, or post it where the protocol lists a points boost, but never loop it more than once.',
    risk: 'A vault stacks other protocols beneath it, so any of them can fail; avoid vaults whose yield is mostly an unlisted points promise.',
    exit: 'Withdraw the vault position to USDC; if withdrawals queue, start the exit the day the queue appears.',
  },
  'Dexes': {
    core: 'Swap between USDC and a liquid pair, then add liquidity to that pair and keep the LP position open.',
    deepen: 'Place limit orders a few percent either side of spot and leave them working; a second pool on another chain widens the history.',
    risk: 'Liquidity positions lose to holding when prices move (impermanent loss); pick pairs you would hold anyway.',
    exit: 'Remove liquidity, swap back to USDC and confirm no dust position is left behind.',
  },
  'Derivatives': {
    core: 'Open a hedged position: long the perp and short the same size in spot, so funding rather than direction is the exposure.',
    deepen: 'Provide liquidity to the perp pool as well, and collect funding on the weekly cadence below.',
    risk: 'Perps liquidate fast in a spike; keep margin well above the minimum and size the hedge exactly.',
    exit: 'Close the perp and the spot hedge together; closing one leg alone leaves naked directional risk.',
  },
  'RWA': {
    core: 'Buy or mint the tokenised asset (T-bill, credit or real-estate share) with USDC and record the yield terms it states.',
    deepen: 'Use the tokenised asset as collateral in a lending market the protocol lists, if one accepts it.',
    risk: 'Tokenised assets carry issuer and redemption risk; check who holds the underlying and how redemption settles.',
    exit: 'Redeem the tokenised asset back to USDC through the protocol route and confirm settlement.',
  },
  'Basis Trading': {
    core: 'Deposit stablecoins into the basis vault and hold the delta-neutral position while funding accrues.',
    deepen: 'Top up margin when funding turns rich, and add a second basis vault on another chain for breadth.',
    risk: 'Basis trades earn funding until they do not; a funding flip can make the position bleed slowly.',
    exit: 'Withdraw stablecoins plus accrued yield; basis exits can take a funding period to settle.',
  },
  'Staking Pool': {
    core: 'Stake into the pool and record the receipt token and the unbonding period it states.',
    deepen: 'Compound claimed rewards back into the pool once a month rather than selling them.',
    risk: 'Staked funds are locked for the unbonding period; only stake what you can leave untouched.',
    exit: 'Start unstaking early enough that the unbonding period ends before you need the funds.',
  },
  'Leveraged Farming': {
    core: 'Supply collateral, borrow against it and loop the borrow into the farm to build the leveraged position in small steps.',
    deepen: 'Raise the loop by one turn only while the liquidation buffer stays wide, and log the buffer each time.',
    risk: 'Leveraged farms liquidate in cascades; the buffer, not the APY, decides whether this plan survives.',
    exit: 'Unwind in reverse: repay the borrow, withdraw collateral, repeat until the loop is fully closed.',
  },
  'Liquidity Manager': {
    core: 'Deposit a token pair into a managed LP vault and let it rebalance the range; record the vault share.',
    deepen: 'Claim trading fees monthly and re-deposit them so the position compounds inside the same vault.',
    risk: 'Managed ranges still suffer impermanent loss; a manager cannot repeal that arithmetic.',
    exit: 'Withdraw the LP position and its fees to your wallet and check the pair balances match expectations.',
  },
  'Chain': {
    core: 'Bridge USDC and gas token in, then use the flagship apps: one swap, one lend, one stake in the first session.',
    deepen: 'Delegate to a validator or run the light client where the chain offers it, and keep weekly app activity going.',
    risk: 'Young chains can halt or reorg; keep only the farming float on-chain, never the whole stack.',
    exit: 'Bridge funds back over the canonical bridge; third-party bridges add a failure point at exit time.',
  },
  'Stablecoin': {
    core: 'Mint or wrap stablecoins into the protocol asset one-to-one and hold it in the wallet.',
    deepen: 'Use the wrapped asset in a partner lending or LP market the protocol lists, so usage and holding both count.',
    risk: 'Wrapped stablecoins are only as good as their reserves and redemption route; verify both before size.',
    exit: 'Unwrap and redeem back to the base stablecoin and confirm the one-to-one rate held.',
  },
  'BTC Staking': {
    core: 'Stake BTC or its wrapped form and delegate to an operator or finality provider the protocol lists.',
    deepen: 'Claim staking rewards monthly and restake them with a second operator for breadth.',
    risk: 'BTC staking adds bridge and operator risk on top of BTC itself; wrapped forms deserve extra scrutiny.',
    exit: 'Unstake after the unbonding period and move BTC back to your own wallet promptly.',
  },
  'Payments': {
    core: 'Route a real payment or transfer through the protocol and provide liquidity to a payment pool if it offers one.',
    deepen: 'Repeat weekly volume in varied sizes so the history looks like use, not a single staged transfer.',
    risk: 'Payment protocols can freeze routes for compliance; keep transfers small and documented.',
    exit: 'Withdraw provided liquidity and confirm no payment is left in flight.',
  },
  'Prediction Market': {
    core: 'Place small prediction trades on markets you understand and provide liquidity to one market you can price.',
    deepen: 'Spread across several markets rather than concentrating on one outcome.',
    risk: 'Prediction positions can go to zero at resolution; size every trade as money already spent.',
    exit: 'Claim resolved winnings promptly; unclaimed balances earn nothing and can be forgotten.',
  },
  'Insurance': {
    core: 'Buy cover for a position you hold and stake in the underwriting pool to earn cover premiums.',
    deepen: 'Cover a second protocol you use, so the account shows breadth across risks.',
    risk: 'Underwriting capital pays claims when they hit; read what the cover excludes before staking.',
    exit: 'Let cover expire or cancel it, then withdraw underwriting stake after its lock ends.',
  },
  'Indexes': {
    core: 'Buy the index token with USDC and record its constituent weights at purchase.',
    deepen: 'Rebalance monthly back to the index weights rather than trading around them.',
    risk: 'An index token concentrates smart-contract risk in one contract; check its audits and mint controls.',
    exit: 'Redeem or sell the index token back to USDC in one session.',
  },
  'Privacy': {
    core: 'Make a small shielded deposit and withdrawal to learn the flow before any size.',
    deepen: 'Use the shielded pool for ordinary transfers in varied amounts over the horizon.',
    risk: 'Privacy tools carry regulatory and contract risk; keep amounts modest and records complete.',
    exit: 'Withdraw to your own wallet and keep the deposit notes that prove the funds are yours.',
  },
  'Launchpad': {
    core: 'Complete the launchpad account steps and join a sale only at a size you can afford to lose entirely.',
    deepen: 'Take part in a second sale or staking round so the account history is not a single event.',
    risk: 'Launchpad sales are the riskiest seat in crypto; most launches trade below sale price.',
    exit: 'Claim any vested tokens on schedule and move them to your own wallet.',
  },
  'Token Locker': {
    core: 'Lock a small amount for the shortest term offered and record the unlock date.',
    deepen: 'Extend or add a second lock with a different term so the history spans the horizon.',
    risk: 'Locked tokens cannot be sold in a crash; lock only what the horizon allows.',
    exit: 'Withdraw on the unlock date; set the reminder when you lock, not later.',
  },
  'OTC': {
    core: 'Post or accept an OTC quote at a small size and settle through the escrow route the protocol provides.',
    deepen: 'Build maker volume with repeat quoted trades at varied sizes.',
    risk: 'OTC settlement depends on the counterparty and escrow; never settle outside the escrow route.',
    exit: 'Confirm escrow released both sides before considering the trade closed.',
  },
  'Governance': {
    core: 'Vote in the current governance round and delegate to an active delegate whose record you have read.',
    deepen: 'Vote in every round across the horizon; governance history is built by showing up repeatedly.',
    risk: 'Delegation hands your vote to someone else; pick delegates whose votes you would cast yourself.',
    exit: 'Revoke delegation when the horizon ends if you stop following the rounds.',
  },
};

function scriptFor(family: string, category: string | null): FamilyScript {
  const s = FAMILY_SCRIPTS[family];
  if (s) return s;
  const what = (category || 'core').toLowerCase();
  return {
    core: `Use the protocol's ${what} feature with a small first transaction, then size up once the flow is familiar.`,
    deepen: `Repeat the ${what} action on a second chain the protocol lists, so the wallet shows breadth as well as depth.`,
    risk: `New ${what} protocols fail in new ways; start small, read the docs the protocol itself publishes, and size up only after a clean first week.`,
    exit: `Close the position back to USDC in your own wallet and confirm nothing is left behind.`,
  };
}

// Plan size: 0.02% of TVL, capped at $10,000, floored at $250 — a larger
// deposit would move the very TVL it farms.
function depositFor(tvl: number): number {
  return Math.round(clamp(0.0002 * tvl, 250, 10000));
}

function buildFarmPlan(d: Derived, exitPct: number): FarmPlan {
  const p = d.p;
  const chain = p.chains[0] || 'Ethereum';
  const chain2 = p.chains[1];
  const gas = gasPerTx(chain);
  const cadenceGas = cheapestGas(p.chains);
  const token = gasToken(chain);
  const script = scriptFor(d.family, p.category);
  const exitTvl = Math.round(p.tvl_usd * (1 + exitPct / 100));
  const months = d.ageYears !== null ? Math.max(1, Math.round(d.ageYears * 12)) : null;
  const deposit = depositFor(p.tvl_usd);
  const depositTxt = `$${deposit.toLocaleString('en-US')}`;
  const planSharePct = (deposit / (p.tvl_usd + deposit)) * 100;
  const isSolana = chain.toLowerCase() === 'solana';
  const walletKind = isSolana ? 'a Solana wallet' : 'an EVM wallet (a hardware-backed account is best)';
  const steps: FarmStep[] = [
    {
      phase: 'SETUP',
      text: `Set up ${walletKind} used only for this farm and withdraw about $5 of ${token} from an exchange for gas on ${chain}.`,
      cost: 1.0, minutes: 10, tx: 1, weekly: false,
    },
    {
      phase: 'VERIFY',
      text: `Reach ${p.name} from its DefiLlama page (defillama.com/protocol/${p.slug}) or its official accounts, bookmark the app and match the contract addresses against its docs. Never sign an approval from a link sent in a DM.`,
      cost: 0, minutes: 5, tx: 0, weekly: false,
    },
    {
      phase: 'FUND',
      text: chain2
        ? `Withdraw ${depositTxt} of USDC straight to ${chain} from an exchange that supports it, or move it from Ethereum with a large bridge that lists ${chain}.`
        : `Withdraw ${depositTxt} of USDC to ${chain} from an exchange, keeping the $5 gas float separate from the deposit.`,
      cost: 1.0 + gas, minutes: 10, tx: 1, weekly: false,
    },
    {
      phase: 'RISK',
      text: `Strategy risk: ${script.risk} Start with a $100 test transaction, then size up to the full ${depositTxt} (the plan size is ${planSharePct.toFixed(3)}% of ${p.name}'s TVL).`,
      cost: gas, minutes: 10, tx: 1, weekly: false,
    },
    {
      phase: 'CORE',
      text: script.core,
      cost: 2 * gas, minutes: 15, tx: 2, weekly: false,
    },
    {
      phase: 'DEEPEN',
      text: script.deepen,
      cost: gas, minutes: 10, tx: 1, weekly: false,
    },
    {
      phase: 'CADENCE',
      text: months !== null
        ? `${p.name} has run ${months} months with no token recorded. Touch the position once a week (a top-up, a claim, a vote) so the wallet shows steady history rather than one deposit.`
        : `Touch the position once a week (a top-up, a claim, a vote) so the wallet shows steady history rather than one deposit.`,
      cost: cadenceGas, minutes: 5, tx: 1, weekly: true,
    },
    {
      phase: 'WATCH',
      text: `Exit rule, checked weekly: withdraw if TVL prints below $${exitTvl.toLocaleString('en-US')}, which is ${exitPct.toFixed(0)}% from today's TVL and a week worse than 95% of this snapshot's protocols; also withdraw if withdrawals are paused or the team says a snapshot has already been taken.`,
      cost: 0, minutes: 5, tx: 0, weekly: true,
    },
    {
      phase: 'EXIT',
      text: script.exit,
      cost: 2 * gas, minutes: 10, tx: 2, weekly: false,
    },
    {
      phase: 'RECORD',
      text: `Keep a ledger from the first deposit: date, transaction hash, asset, amount and dollar value of every top-up, claim and withdrawal. A claim may ask the wallet to prove its history, and a drop is taxable income in many places at its value on the day it arrives.`,
      cost: 0, minutes: 5, tx: 0, weekly: false,
    },
  ];
  const feesFixed = steps.filter(s => !s.weekly).reduce((s, x) => s + x.cost, 0);
  const feesWeekly = steps.filter(s => s.weekly).reduce((s, x) => s + x.cost, 0);
  const hoursFixed = steps.filter(s => !s.weekly).reduce((s, x) => s + x.minutes, 0) / 60;
  const hoursWeekly = steps.filter(s => s.weekly).reduce((s, x) => s + x.minutes, 0) / 60;
  return { steps, deposit, feesFixed, feesWeekly, hoursFixed, hoursWeekly, exitTvl, exitPct };
}

function farmStepString(s: FarmStep): string {
  const costTxt = s.cost === 0 ? 'free' : `$${s.cost.toFixed(2)}`;
  const timeTxt = s.weekly ? `${s.minutes} min a week` : `${s.minutes} min`;
  const raw = `${s.phase} — ${s.text} Cost ${costTxt} · Time ${timeTxt} hands-on.`;
  return raw.length > 600 ? raw.slice(0, 597).trimEnd() + '...' : raw;
}

// ---------- board assembly ----------

interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  rankRange: [number, number];
  category: string | null;
  family: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  age_years: number;
  age_imputed: boolean;
  listed_at: string | null;
  is_watchlist: boolean;
  scope: 'watchlist' | 'early' | 'off-list';
  multiple: number;
  value_if_launches: number;
  odds: number;
  p_now: number;
  p_ref: number;
  implied_value_usd: number;
  implied_raw: number;
  tie_adjust: number;
  range_2575: [number, number];
  range_1090: [number, number];
  breakdown: { base_multiple: number; size_factor: number; cat_factor: number; cat_n: number };
  peers: { slug: string; name: string; symbol: string | null; category: string | null; tvl_usd: number; mcap_usd: number; multiple: number; heldout_ratio: number }[];
  farm: FarmPlan;
  farm_steps: string[];
}

interface LedgerRow {
  slug: string;
  name: string;
  group: string;
  category: string | null;
  tvl_usd: number;
  detail: string;
  figure_usd: number | null;
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function main(inputPath: string, outputDir: string): void {
  const snapshotPath = inputPath.endsWith('.json') ? inputPath : join(inputPath, 'snapshot.json');
  const snapshot: Snapshot = JSON.parse(readFileSync(snapshotPath, 'utf-8'));
  const asOf = parseDate(snapshot.as_of)!;
  const watchlist = new Set(snapshot.watchlist);
  const derived = snapshot.protocols.map(p => derive(p, asOf));
  const bySlug = new Map(derived.map(d => [d.p.slug, d]));

  // Control term: another row's growth (deterministic rotation by 37).
  const ctrlOf = new Map<string, number>();
  derived.forEach((d, i) => ctrlOf.set(d.p.slug, derived[(i + 37) % derived.length].growth));

  const fitData = derived.filter(d => (d.p.mcap_usd ?? 0) > 0 && d.p.tvl_usd > 0 && d.p.listed_at !== null);
  const peers = derived.filter(d => d.p.listed_at !== null);
  const families = [...new Set(peers.map(d => d.family))].sort();
  const ageRef = Math.max(...peers.map(d => d.ageYears ?? 0));
  const medianAge = median(peers.map(d => d.ageYears ?? 0));
  const familyMedianAge = new Map<string, number>();
  for (const f of families) {
    const ages = peers.filter(d => d.family === f).map(d => d.ageYears ?? 0);
    if (ages.length) familyMedianAge.set(f, median(ages));
  }
  const ageNowOf = (d: Derived): { age: number; imputed: boolean } =>
    d.ageYears !== null ? { age: d.ageYears, imputed: false } : { age: familyMedianAge.get(d.family) ?? medianAge, imputed: true };

  // Fit both models through their ladders.
  const valueLadder = buildValueLadder(fitData, ctrlOf);
  const valueFit = fitValue(fitData, valueLadder.kept, ctrlOf);
  const oddsLadder = buildOddsLadder(peers, families, ctrlOf);
  const oddsFit = fitOdds(peers, oddsLadder.kept, families, ctrlOf);
  const honesty = computeHonesty(fitData, valueLadder.kept, ctrlOf, valueLadder.looPred);

  const multipleOf = (fit: ValueFit, d: Derived): number => Math.exp(predictLogMultiple(fit, d, ctrlOf.get(d.p.slug) ?? 0));
  const oddsOf = (fit: OddsFit, d: Derived): { odds: number; pNow: number; pRef: number } =>
    survivalOdds(fit, d, ctrlOf.get(d.p.slug) ?? 0, ageRef, ageNowOf(d).age);

  // Board membership: every watchlist protocol plus every eligible
  // non-watchlist pre-token protocol, ranked by implied value.
  const boardDerived = derived.filter(d => !recordsToken(d.p) && (watchlist.has(d.p.slug) || isBoardEligible(d.p)));
  const watchlistOnBoard = boardDerived.filter(d => watchlist.has(d.p.slug)).length;
  if (watchlistOnBoard !== snapshot.watchlist.length) {
    throw new Error(`Watchlist coverage failed: ${watchlistOnBoard}/${snapshot.watchlist.length}`);
  }
  if (boardDerived.length < 100 || boardDerived.length > 4000) {
    throw new Error(`Board size gate failed: ${boardDerived.length} rows`);
  }

  // Bootstrap: 200 seeded refits of both models for ranges and rank ranges.
  const rng = mulberry32(20261114);
  const BOOT = 200;
  const bootImplied = new Map<string, number[]>(boardDerived.map(d => [d.p.slug, []]));
  const bootRank = new Map<string, number[]>(boardDerived.map(d => [d.p.slug, []]));
  const bootValueBeta: number[][] = [];
  const bootOddsBeta: number[][] = [];
  for (let b = 0; b < BOOT; b++) {
    const fitSample = Array.from({ length: fitData.length }, () => fitData[Math.floor(rng() * fitData.length)]);
    const peerSample = Array.from({ length: peers.length }, () => peers[Math.floor(rng() * peers.length)]);
    const vFitB = fitValue(fitSample, valueLadder.kept, ctrlOf);
    const oFitB = fitOdds(peerSample, oddsLadder.kept, families, ctrlOf, oddsFit.beta);
    bootValueBeta.push(vFitB.beta);
    bootOddsBeta.push(oFitB.beta);
    const scored = boardDerived.map(d => ({
      slug: d.p.slug,
      implied: d.p.tvl_usd * multipleOf(vFitB, d) * oddsOf(oFitB, d).odds,
    })).sort((a, b2) => b2.implied - a.implied || a.slug.localeCompare(b2.slug));
    scored.forEach((s, i) => {
      bootImplied.get(s.slug)!.push(s.implied);
      bootRank.get(s.slug)!.push(i + 1);
    });
  }
  const betaSe = (samples: number[][], j: number): number => {
    const vals = samples.map(s => s[j] ?? 0);
    const m = mean(vals);
    return Math.sqrt(mean(vals.map(v => (v - m) ** 2)));
  };

  // Nearest priced peers per board row, with each peer's held-out ratio.
  const looRatio = new Map<string, number>();
  fitData.forEach((d, i) => {
    const predMult = Math.exp(valueLadder.looPred[i]);
    looRatio.set(d.p.slug, (d.p.mcap_usd! / d.p.tvl_usd) / predMult);
  });
  const peersFor = (d: Derived) => {
    const same = fitData.filter(f => f.family === d.family).sort((a, b) => Math.abs(a.size - d.size) - Math.abs(b.size - d.size) || a.p.slug.localeCompare(b.p.slug));
    const rest = fitData.filter(f => f.family !== d.family).sort((a, b) => Math.abs(a.size - d.size) - Math.abs(b.size - d.size) || a.p.slug.localeCompare(b.p.slug));
    return [...same, ...rest].slice(0, 8).map(f => ({
      slug: f.p.slug,
      name: f.p.name,
      symbol: f.p.symbol,
      category: f.p.category,
      tvl_usd: f.p.tvl_usd,
      mcap_usd: f.p.mcap_usd!,
      multiple: f.p.mcap_usd! / f.p.tvl_usd,
      heldout_ratio: looRatio.get(f.p.slug) ?? 1,
    }));
  };

  // Exit rule: a weekly TVL fall worse than 95% of the snapshot's protocols.
  const changes = snapshot.protocols.map(p => p.change_7d).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const exitPct = quantile(changes, 0.05);

  const aCoef = valueFit.beta[0] ?? 0;
  const bCoef = valueLadder.kept.includes('size') ? valueFit.beta[1] ?? 0 : 0;
  const rowsUnranked = boardDerived.map(d => {
    const mult = multipleOf(valueFit, d);
    const { odds, pNow, pRef } = oddsOf(oddsFit, d);
    const valueIfLaunches = d.p.tvl_usd * mult;
    const impliedRaw = Math.round(valueIfLaunches * odds);
    const boot = [...(bootImplied.get(d.p.slug) ?? [])].sort((x, y) => x - y);
    const ranks = [...(bootRank.get(d.p.slug) ?? [])].sort((x, y) => x - y);
    const { age, imputed } = ageNowOf(d);
    const farm = buildFarmPlan(d, exitPct);
    const catEff = valueFit.groupKey === 'cat' ? valueFit.effects[d.cat] ?? 0 : 0;
    return {
      slug: d.p.slug,
      name: d.p.name,
      rank: 0,
      rankRange: [quantile(ranks, 0.1), quantile(ranks, 0.9)] as [number, number],
      category: d.p.category,
      family: d.family,
      chains: d.p.chains,
      tvl_usd: d.p.tvl_usd,
      change_7d: d.p.change_7d,
      age_days: Math.round(age * 365.25),
      age_years: age,
      age_imputed: imputed,
      listed_at: d.p.listed_at,
      is_watchlist: watchlist.has(d.p.slug),
      scope: (watchlist.has(d.p.slug) ? 'watchlist' : d.p.tvl_usd < snapshot.floor_usd ? 'early' : 'off-list') as BoardRow['scope'],
      multiple: mult,
      value_if_launches: valueIfLaunches,
      odds,
      p_now: pNow,
      p_ref: pRef,
      implied_value_usd: impliedRaw,
      implied_raw: impliedRaw,
      tie_adjust: 0,
      range_2575: [Math.round(quantile(boot, 0.25)), Math.round(quantile(boot, 0.75))] as [number, number],
      range_1090: [Math.round(quantile(boot, 0.1)), Math.round(quantile(boot, 0.9))] as [number, number],
      breakdown: {
        base_multiple: Math.exp(aCoef),
        size_factor: Math.exp(bCoef * d.size),
        cat_factor: Math.exp(catEff),
        cat_n: valueFit.groupKey === 'cat' ? valueFit.effectN[d.cat] ?? 0 : 0,
      },
      peers: peersFor(d),
      farm,
      farm_steps: farm.steps.map(farmStepString),
    } satisfies BoardRow;
  });
  rowsUnranked.sort((a, b) => b.implied_raw - a.implied_raw || a.slug.localeCompare(b.slug));
  rowsUnranked.forEach((row, i) => {
    row.rank = i + 1;
    row.implied_value_usd = Math.max(1, row.implied_raw);
    if (i > 0 && row.implied_value_usd >= rowsUnranked[i - 1].implied_value_usd) {
      row.implied_value_usd = rowsUnranked[i - 1].implied_value_usd - 1;
    }
    row.tie_adjust = row.implied_raw - row.implied_value_usd;
  });
  const rows = rowsUnranked;
  const boardTotal = rows.reduce((s, r) => s + r.implied_value_usd, 0);
  const checksum = fnv1a(rows.map(r => `${r.slug}|${r.rank}|${r.implied_value_usd};`).join(''));

  // Ledger: every one of the snapshot's protocols in exactly one group.
  const boardSlugs = new Set(rows.map(r => r.slug));
  const ledger: LedgerRow[] = derived.map(d => {
    const p = d.p;
    if (recordsToken(p)) {
      if ((p.mcap_usd ?? 0) > 0 && p.listed_at !== null) {
        return { slug: p.slug, name: p.name, group: 'Token trades · priced peer', category: p.category, tvl_usd: p.tvl_usd, detail: `cap $${(p.mcap_usd! / 1e6).toFixed(1)}M · multiple x${(p.mcap_usd! / p.tvl_usd).toFixed(2)} · in the model fit`, figure_usd: p.mcap_usd };
      }
      if ((p.mcap_usd ?? 0) > 0) {
        return { slug: p.slug, name: p.name, group: 'Token trades · cap recorded', category: p.category, tvl_usd: p.tvl_usd, detail: `cap $${(p.mcap_usd! / 1e6).toFixed(1)}M · no listing date, outside the fit`, figure_usd: p.mcap_usd };
      }
      return { slug: p.slug, name: p.name, group: 'Token recorded · no usable cap', category: p.category, tvl_usd: p.tvl_usd, detail: 'records a token, no market cap to price', figure_usd: null };
    }
    if (boardSlugs.has(p.slug)) {
      const row = rows.find(r => r.slug === p.slug)!;
      const group = row.scope === 'watchlist' ? 'Ranked · watchlist' : row.scope === 'early' ? 'Ranked · early, below the floor' : 'Ranked · off-list, above the floor';
      return { slug: p.slug, name: p.name, group, category: p.category, tvl_usd: p.tvl_usd, detail: `rank ${row.rank} · implied $${row.implied_value_usd.toLocaleString('en-US')}`, figure_usd: row.implied_value_usd };
    }
    const shadow = Math.round(p.tvl_usd * multipleOf(valueFit, d) * oddsOf(oddsFit, d).odds);
    const cat = (p.category || '').toLowerCase();
    let group = 'Set aside · other';
    let why = 'left out by the watchlist rule';
    if (cat === 'bridge' || cat === 'canonical bridge' || cat === 'cross chain bridge') { group = 'Set aside · bridge'; why = 'bridge of a token that already trades'; }
    else if (cat === 'liquid staking' || cat === 'liquid restaking' || cat === 'restaked btc' || cat === 'restaking') { group = 'Set aside · liquid staking / restaking'; why = 'staked form of a token that already trades'; }
    else if (cat === 'cex' || /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)/i.test(p.name)) { group = 'Set aside · CEX / exchange product'; why = 'exchange product, not a pre-token protocol'; }
    else if (/\b(wrapped|staked|staking)\b/i.test(p.name) || /\s+v?\d+(?:\.\d+)?$/i.test(p.name)) { group = 'Set aside · wrapped, staked or versioned name'; why = 'wrapped, staked or versioned form of a traded token'; }
    return { slug: p.slug, name: p.name, group, category: p.category, tvl_usd: p.tvl_usd, detail: `${why} · priced at $${shadow.toLocaleString('en-US')} if ranked`, figure_usd: shadow };
  });
  const groupOrder = [
    'Ranked · watchlist', 'Ranked · early, below the floor', 'Ranked · off-list, above the floor',
    'Token trades · priced peer', 'Token trades · cap recorded', 'Token recorded · no usable cap',
    'Set aside · bridge', 'Set aside · liquid staking / restaking', 'Set aside · CEX / exchange product',
    'Set aside · wrapped, staked or versioned name', 'Set aside · other',
  ];
  const accounting = groupOrder
    .map(g => ({ group: g, count: ledger.filter(l => l.group === g).length, tvl: ledger.filter(l => l.group === g).reduce((s, l) => s + l.tvl_usd, 0) }))
    .filter(a => a.count > 0);
  const ledgerTotal = accounting.reduce((s, a) => s + a.count, 0);

  // Model payload for the dashboard.
  const keptValue = valueLadder.ladder.filter(r => r.verdict === 'kept').length;
  const keptOdds = oddsLadder.ladder.filter(r => r.verdict === 'kept').length;
  const valueFinal = valueLadder.ladder.filter(r => r.verdict === 'kept' || r.verdict === 'baseline').pop()!;
  const oddsFinal = oddsLadder.ladder.filter(r => r.verdict === 'kept' || r.verdict === 'baseline').pop()!;
  const oddsBase = oddsLadder.ladder[0];
  const catEffectVals = Object.values(valueFit.effects).map(v => Math.exp(v));
  const oddsBetaIdx = { age: oddsLadder.kept.includes('age') ? 1 : -1, size: -1, growth: -1 };
  {
    let idx = 1;
    if (oddsLadder.kept.includes('age')) oddsBetaIdx.age = idx++;
    if (oddsLadder.kept.includes('size')) oddsBetaIdx.size = idx++;
    if (oddsLadder.kept.includes('growth')) oddsBetaIdx.growth = idx++;
  }
  const data = {
    model: {
      snapshot: { as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, n_protocols: snapshot.protocols.length, watchlist: snapshot.watchlist.length },
      value: {
        n_fit: fitData.length,
        a: aCoef,
        b: bCoef,
        se_a: betaSe(bootValueBeta, 0),
        se_b: betaSe(bootValueBeta, 1),
        multiple_at_100m: Math.exp(aCoef),
        ladder: valueLadder.ladder,
        kept_count: keptValue,
        tried_count: valueLadder.ladder.length - 1,
        loo_miss: valueFinal.loo,
        wf_miss: valueFinal.wf,
        flat_loo: valueLadder.ladder[0].loo,
        flat_wf: valueLadder.ladder[0].wf,
        cat_effect_range: catEffectVals.length ? [Math.min(...catEffectVals), Math.max(...catEffectVals)] : [1, 1],
        boot_refits: BOOT,
      },
      odds: {
        n_peers: peers.length,
        n_token: peers.filter(d => recordsToken(d.p)).length,
        base_rate: oddsFit.baseRate,
        beta_age: oddsBetaIdx.age >= 0 ? oddsFit.beta[oddsBetaIdx.age] : 0,
        beta_size: oddsBetaIdx.size >= 0 ? oddsFit.beta[oddsBetaIdx.size] : 0,
        beta_growth: oddsBetaIdx.growth >= 0 ? oddsFit.beta[oddsBetaIdx.growth] : 0,
        se_age: oddsBetaIdx.age >= 0 ? betaSe(bootOddsBeta, oddsBetaIdx.age) : 0,
        se_size: oddsBetaIdx.size >= 0 ? betaSe(bootOddsBeta, oddsBetaIdx.size) : 0,
        se_growth: oddsBetaIdx.growth >= 0 ? betaSe(bootOddsBeta, oddsBetaIdx.growth) : 0,
        ladder: oddsLadder.ladder,
        kept_count: keptOdds,
        tried_count: oddsLadder.ladder.length - 1,
        tf_brier: oddsFinal.tfBrier,
        wf_brier: oddsFinal.wfBrier,
        wf_acc: oddsFinal.wfAcc,
        base_tf_brier: oddsBase.tfBrier,
        base_wf_brier: oddsBase.wfBrier,
        age_ref: ageRef,
      },
      honesty,
      accounting,
      ledger_total: ledgerTotal,
      exit_pct: exitPct,
      scenario: { deposit_pct_of_tvl: 0.0002, deposit_cap: 10000, deposit_floor: 250, drop_share: 0.07, weeks: 12, tbill_rate: 0.04, farm_hour: 25 },
      checks: { board_rows: rows.length, watchlist_rows: watchlistOnBoard, board_total: boardTotal, checksum },
    },
    rows,
    ledger,
    generated_from: `snapshot as_of ${snapshot.as_of}`,
  };

  if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
  const board = { rows: rows.map(r => ({ slug: r.slug, name: r.name, rank: r.rank, implied_value_usd: r.implied_value_usd, farm_steps: r.farm_steps })) };
  writeFileSync(join(outputDir, 'board.json'), JSON.stringify(board, null, 2));
  writeFileSync(join(outputDir, 'data.js'), `window.RADAR_DATA = ${JSON.stringify(data)};`);
  cpSync(join(REPO_ROOT, 'dashboard'), join(outputDir, 'dashboard'), { recursive: true });
  cpSync(join(REPO_ROOT, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
  const dossier = buildDossier(outputDir, { text_max_bytes: 65536 });
  writeFileSync(join(outputDir, 'dossier.json'), Buffer.from(dossier));
}

const args = process.argv.slice(2);
let inputPath = '/input/snapshot.json';
let outputDir = '/output';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--input') inputPath = args[++i];
  else if (args[i] === '--output') outputDir = args[++i];
}
if (process.env.MAKEFUN_OUTPUT_DIR) outputDir = process.env.MAKEFUN_OUTPUT_DIR;

main(inputPath, outputDir);
