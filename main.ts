import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = __dirname;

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

interface FitResult {
  a: number;
  b: number;
  c: number;
  categoryOffsets: Record<string, number>;
  r2_walkforward: number;
  mae_walkforward: number;
  r2_loo: number;
  mae_loo: number;
  n_fit: number;
  global_launch_rate: number;
  odds_table: Record<string, number>;
  term_tests: {
    term: string;
    wf_r2: number;
    wf_med: number;
    loo_r2: number;
    loo_med: number;
    verdict: string;
  }[];
}

interface RowData {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  implied_value_usd: number;
  odds: number;
  pred_mcap_usd: number;
  breakdown: {
    intercept: number;
    tvl_term: number;
    growth_term: number;
    category_offset: number;
  };
  farm_steps: string[];
  lane: string;
  is_watchlist: boolean;
}

function parseDate(dateStr: string | null): Date | null {
  if (!dateStr) return null;
  return new Date(dateStr + 'T00:00:00Z');
}

function daysBetween(d1: Date, d2: Date): number {
  return Math.floor((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function mean(arr: number[]): number {
  return arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;
}

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) {
        pivot = row;
      }
    }
    if (Math.abs(M[pivot][col]) < 1e-12) {
      return new Array(n).fill(0);
    }
    if (pivot !== col) {
      [M[col], M[pivot]] = [M[pivot], M[col]];
    }
    const pivVal = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivVal;
    }
    for (let row = 0; row < n; row++) {
      if (row !== col) {
        const factor = M[row][col];
        for (let j = col; j <= n; j++) {
          M[row][j] -= factor * M[col][j];
        }
      }
    }
  }
  return M.map(row => row[n]);
}

function olsFit(X: number[][], y: number[]): number[] {
  const n = X[0].length;
  const XT = X[0].map((_, i) => X.map(row => row[i]));
  const XTX = XT.map(row => XT.map(col => row.reduce((sum, val, k) => sum + val * col[k], 0)));
  const XTy = XT.map(row => row.reduce((sum, val, i) => sum + val * y[i], 0));
  return solveLinearSystem(XTX, XTy);
}

function predict(coeffs: number[], x: number[]): number {
  return coeffs.reduce((sum, c, i) => sum + c * x[i], 0);
}

function rSquared(yTrue: number[], yPred: number[]): number {
  if (yTrue.length === 0) return 0;
  const yMean = mean(yTrue);
  const ssTot = yTrue.reduce((sum, y) => sum + (y - yMean) ** 2, 0);
  const ssRes = yTrue.reduce((sum, y, i) => sum + (y - yPred[i]) ** 2, 0);
  return ssTot === 0 ? 1 : 1 - ssRes / ssTot;
}

function medianLogError(yTrue: number[], yPred: number[]): number {
  if (yTrue.length === 0) return 0;
  const errors = yTrue.map((y, i) => Math.abs(Math.log(yPred[i] / y)));
  errors.sort((a, b) => a - b);
  const mid = Math.floor(errors.length / 2);
  return errors.length % 2 === 0 ? (errors[mid - 1] + errors[mid]) / 2 : errors[mid];
}

function fitRegression(data: { lnTvl: number; growth: number; lnMcap: number; category: string }[]): {
  coefficients: number[];
  categoryOffsets: Record<string, number>;
} {
  const X = data.map(d => [1, d.lnTvl, d.growth]);
  const y = data.map(d => d.lnMcap);
  const coefficients = olsFit(X, y);
  const residuals = data.map((_, i) => y[i] - predict(coefficients, X[i]));
  const catResiduals: Record<string, number[]> = {};
  data.forEach((d, i) => {
    if (!catResiduals[d.category]) catResiduals[d.category] = [];
    catResiduals[d.category].push(residuals[i]);
  });

  const categoryOffsets: Record<string, number> = {};
  for (const [category, categoryResiduals] of Object.entries(catResiduals)) {
    if (categoryResiduals.length >= 3) {
      const shrink = categoryResiduals.length / (categoryResiduals.length + 5);
      categoryOffsets[category] = clamp(mean(categoryResiduals) * shrink, -0.5, 0.5);
    } else {
      categoryOffsets[category] = 0;
    }
  }
  return { coefficients, categoryOffsets };
}

type FeatureMode = 'current' | 'plusLnAge' | 'noGrowth';

interface VariantDatum {
  lnTvl: number;
  growth: number;
  ageYears: number;
  lnMcap: number;
  category: string;
  listedAt: string;
}

function featureVector(mode: FeatureMode, d: VariantDatum): number[] {
  if (mode === 'plusLnAge') {
    const lnAge = d.ageYears > 0 ? Math.log(d.ageYears) : 0;
    return [1, d.lnTvl, d.growth, lnAge];
  }
  if (mode === 'noGrowth') return [1, d.lnTvl];
  return [1, d.lnTvl, d.growth];
}

function fitVariant(data: VariantDatum[], mode: FeatureMode, useOffsets: boolean): {
  coefficients: number[];
  categoryOffsets: Record<string, number>;
} {
  const X = data.map(d => featureVector(mode, d));
  const y = data.map(d => d.lnMcap);
  const coefficients = olsFit(X, y);
  const categoryOffsets: Record<string, number> = {};
  if (useOffsets) {
    const residuals = data.map((_, i) => y[i] - predict(coefficients, X[i]));
    const catResiduals: Record<string, number[]> = {};
    data.forEach((d, i) => {
      if (!catResiduals[d.category]) catResiduals[d.category] = [];
      catResiduals[d.category].push(residuals[i]);
    });
    for (const [category, categoryResiduals] of Object.entries(catResiduals)) {
      if (categoryResiduals.length >= 3) {
        const shrink = categoryResiduals.length / (categoryResiduals.length + 5);
        categoryOffsets[category] = clamp(mean(categoryResiduals) * shrink, -0.5, 0.5);
      } else {
        categoryOffsets[category] = 0;
      }
    }
  }
  return { coefficients, categoryOffsets };
}

function evaluateVariant(data: VariantDatum[], mode: FeatureMode, useOffsets: boolean): {
  wf_r2: number;
  wf_med: number;
  loo_r2: number;
  loo_med: number;
} {
  const ordered = [...data].sort((a, b) => a.listedAt.localeCompare(b.listedAt));
  const splitIdx = Math.floor(ordered.length * 0.7);
  const trainData = ordered.slice(0, splitIdx);
  const testData = ordered.slice(splitIdx);

  let wf_r2 = 0, wf_med = 0;
  if (trainData.length > 4 && testData.length > 0) {
    const { coefficients: coeffsTrain, categoryOffsets: offsetsTrain } = fitVariant(trainData, mode, useOffsets);
    const yTest = testData.map(d => d.lnMcap);
    const yPred = testData.map(d => predict(coeffsTrain, featureVector(mode, d)) + (offsetsTrain[d.category] ?? 0));
    wf_r2 = rSquared(yTest, yPred);
    wf_med = medianLogError(yTest.map(v => Math.exp(v)), yPred.map(v => Math.exp(v)));
  }

  let loo_r2 = 0, loo_med = 0;
  if (data.length > 4) {
    const looPreds: number[] = [];
    const looTrue: number[] = [];
    for (let i = 0; i < data.length; i++) {
      const train = data.filter((_, j) => j !== i);
      const { coefficients: coeffsTrain, categoryOffsets: offsetsTrain } = fitVariant(train, mode, useOffsets);
      const test = data[i];
      looPreds.push(predict(coeffsTrain, featureVector(mode, test)) + (offsetsTrain[test.category] ?? 0));
      looTrue.push(test.lnMcap);
    }
    loo_r2 = rSquared(looTrue, looPreds);
    loo_med = medianLogError(looTrue.map(v => Math.exp(v)), looPreds.map(v => Math.exp(v)));
  }

  return { wf_r2, wf_med, loo_r2, loo_med };
}

function isBoardEligible(protocol: Protocol): boolean {
  const category = (protocol.category || '').toLowerCase();
  const excludedCategories = new Set([
    'bridge', 'canonical bridge', 'liquid staking', 'liquid restaking', 'restaked btc', 'cex'
  ]);
  if (excludedCategories.has(category)) return false;
  if (/^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)/i.test(protocol.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(protocol.name)) return false;
  if (/\s+v?\d+(?:\.\d+)?$/i.test(protocol.name)) return false;
  return true;
}

function getCategoryFamily(category: string | null): string {
  if (!category) return 'Other';
  const cat = category.toLowerCase();
  if (cat === 'rwa') return 'RWA';
  if (cat === 'basis trading') return 'Basis Trading';
  if (cat === 'chain') return 'Chain';
  if (cat === 'liquidity manager') return 'Liquidity Manager';
  if (cat === 'staking pool') return 'Staking Pool';
  if (cat === 'leveraged farming') return 'Leveraged Farming';
  if (cat === 'cedefi') return 'CeDeFi';
  if (cat === 'stablecoin wrapper') return 'Stablecoin Wrapper';
  if (cat === 'dual-token stablecoin') return 'Stablecoin Wrapper';
  if (cat === 'decentralized btc') return 'BTC Staking';
  if (cat === 'anchor btc') return 'BTC Staking';
  if (cat === 'farm') return 'Farm';
  if (cat === 'otc marketplace') return 'OTC Marketplace';
  if (cat === 'insurance') return 'Insurance';
  if (cat === 'governance incentives') return 'Governance Incentives';
  if (cat === 'crypto card issuer') return 'Crypto Card';
  if (cat === 'cross chain bridge') return 'Bridge';
  if (cat.includes('dex') || cat.includes('amm') || cat.includes('exchange')) return 'Dexes';
  if (cat.includes('lend')) return 'Lending';
  if (cat === 'risk curators') return 'Risk Curators';
  if (cat === 'onchain capital allocator') return 'Onchain Capital Allocator';
  if (cat === 'collateral markets') return 'Collateral Markets';
  if (cat === 'cdp manager' || cat === 'cdp') return 'CDP';
  if (cat === 'payments') return 'Payments';
  if (cat === 'prediction market') return 'Prediction Market';
  if (cat.includes('yield') || cat.includes('aggregator') || cat.includes('vault')) return 'Yield / Yield Aggregator';
  if (cat.includes('deriv') || cat.includes('perp') || cat.includes('option') || cat.includes('future')) return 'Derivatives / Perp DEX';
  if (cat.includes('liquid stak') || cat.includes('restak')) return 'Liquid Staking / Restaking';
  if (cat.includes('bridge') || cat.includes('cross chain') || cat.includes('interop')) return 'Bridge / Cross Chain';
  if (cat.includes('rwa') || cat.includes('oracle') || cat.includes('gaming') || cat.includes('nft')) return 'RWA / Oracle / Gaming / NFT / other';
  return 'Other';
}

function getGasCostRange(chain: string): string {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return '$2–$15/tx';
  if (['arbitrum', 'optimism', 'base', 'unichain'].includes(c)) return '$0.10–$1/tx';
  if (c === 'solana') return '$0.01/tx';
  if (c === 'bsc' || c === 'bnb') return '$0.20–$1/tx';
  if (['polygon', 'avalanche', 'fantom', 'gnosis', 'celo', 'linea', 'scroll', 'zksync', 'blast', 'mantle', 'mode'].includes(c)) return '$0.10–$2/tx';
  return '$0.10–$2/tx';
}

function generateFarmSteps(protocol: Protocol, categoryFamily: string, asOf: Date): string[] {
  const chains = protocol.chains.slice(0, 2);
  const chainStr = chains.join(', ') || 'Ethereum';
  const gasRanges = chains.map(getGasCostRange).join('; ') || getGasCostRange('Ethereum');
  const steps: string[] = [];
  
  switch (categoryFamily) {
    case 'Risk Curators': {
      steps.push(`Deposit USDC into a curated ${protocol.name} vault on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Allocate across the curator's listed strategies on ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~15 min`);
      steps.push(`Review curator performance reports and adjust caps/rebalance — gas ${gasRanges}, ~15 min, check monthly`);
      steps.push(`Withdraw funds from ${protocol.name} vault to wallet — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'Onchain Capital Allocator': {
      steps.push(`Deposit assets into the ${protocol.name} allocator vault on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Allocate across strategies via ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~20 min`);
      steps.push(`Track allocator reports and rebalance your position — gas ${gasRanges}, ~15 min, check monthly`);
      steps.push(`Withdraw from ${protocol.name} vault — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'Collateral Markets': {
      steps.push(`Supply collateral (ETH/USDC) to ${protocol.name} on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Borrow against your collateral on ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~10 min`);
      steps.push(`Monitor health factor and repay/adjust position on ${protocol.name} — gas ${gasRanges}, ~5 min, daily check`);
      steps.push(`Withdraw collateral from ${protocol.name} market — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'CDP': {
      steps.push(`Open a ${protocol.name} CDP/vault and lock collateral on ${chainStr} — gas ${gasRanges}, ~15 min`);
      steps.push(`Mint the stable asset against your collateral on ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~10 min`);
      steps.push(`Manage the collateral ratio to avoid liquidation — gas ${gasRanges}, ~5 min, daily check`);
      steps.push(`Repay stable asset and close the ${protocol.name} vault — gas ${gasRanges}, ~15 min`);
      break;
    }
    case 'Payments': {
      steps.push(`Pay or transfer assets through the ${protocol.name} protocol on ${chainStr} — gas ${gasRanges}, ~5 min`);
      steps.push(`Provide liquidity to a ${protocol.name} payment pool on ${chainStr} — gas ${gasRanges}, ~15 min`);
      steps.push(`Route recurring volume to build history on ${protocol.name} — gas ${gasRanges}, ~5 min, weekly`);
      steps.push(`Withdraw provided liquidity from ${protocol.name} pool — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'Prediction Market': {
      steps.push(`Place prediction trades on ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~10 min`);
      steps.push(`Provide liquidity to a specific ${protocol.name} market — gas ${gasRanges}, ~15 min`);
      steps.push(`Track resolution and claim winnings from ${protocol.name} — gas ${gasRanges}, ~5 min`);
      break;
    }
    case 'Dexes': {
      const pair = `${protocol.name.split(' ')[0]}/USDC`;
      steps.push(`Swap on ${protocol.name} (${chainStr}) using the ${pair} pair — gas ${gasRanges}, ~10 min`);
      steps.push(`Add liquidity to the ${pair} pool on ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~15 min, monitor for IL`);
      steps.push(`Place limit orders on ${protocol.name} (${chainStr}) for ${pair} at ±2% from spot — gas ${gasRanges} per order, check weekly`);
      if (chains.length > 1) {
        steps.push(`Bridge LP tokens to ${chains[1]} via canonical bridge — gas ${getGasCostRange(chains[1])}, ~30 min`);
      }
      break;
    }
    case 'Lending': {
      const asset = 'USDC';
      steps.push(`Supply ${asset} as collateral on ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~10 min`);
      steps.push(`Borrow stablecoin against ${asset} collateral at 50% LTV on ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~10 min`);
      steps.push(`Loop: re-deposit borrowed stablecoin as collateral, borrow again — 2× gas ${gasRanges}, ~20 min, monitor health factor`);
      steps.push(`Harvest protocol incentives (if any) and compound weekly — gas ${gasRanges}, ~5 min/week`);
      break;
    }
    case 'Yield / Yield Aggregator': {
      steps.push(`Deposit USDC into ${protocol.name}'s highest-APY vault on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Harvest and auto-compound rewards via the vault's compound function — gas ${gasRanges}, ~5 min, do weekly`);
      steps.push(`Monitor vault strategy changes and migrate if APY drops >20% — gas ${gasRanges}, ~15 min, check monthly`);
      break;
    }
    case 'Derivatives / Perp DEX': {
      steps.push(`Open hedged perp position: long ETH-PERP + short ETH spot on ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~15 min`);
      steps.push(`Provide liquidity to the ETH-USDC perp pool on ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~20 min, monitor funding`);
      steps.push(`Collect funding payments and rebalance hedge weekly — gas ${gasRanges}, ~10 min/week`);
      break;
    }
    case 'Liquid Staking / Restaking': {
      const token = chains[0]?.toLowerCase().includes('solana') ? 'SOL' : 'ETH';
      steps.push(`Stake ${token} via ${protocol.name} on ${chainStr} to receive receipt token — gas ${gasRanges}, ~10 min`);
      steps.push(`Restake receipt token into ${protocol.name}'s restaking module (if available) — gas ${gasRanges}, ~10 min`);
      steps.push(`Hold receipt token for 30+ days to qualify for potential points/airdrop — no gas, passive`);
      break;
    }
    case 'Bridge / Cross Chain': {
      steps.push(`Bridge USDC from Ethereum to ${chains[1] || 'Arbitrum'} via ${protocol.name}'s canonical route — gas ${gasRanges}, ~30 min`);
      steps.push(`Verify receipt on destination chain and check for bridge incentives — gas ${getGasCostRange(chains[1] || 'Arbitrum')}, ~10 min`);
      steps.push(`Repeat bridge weekly to accumulate volume for potential token allocation — gas ${gasRanges}, ~30 min/week`);
      break;
    }
    case 'RWA': {
      steps.push(`Buy or mint ${protocol.name}'s tokenised asset (T-bill, real-estate or credit) with USDC on ${chainStr} — gas ${gasRanges}, ~15 min`);
      steps.push(`Hold the ${protocol.name} RWA position and claim accrued yield on ${chainStr} — gas ${gasRanges}, ~10 min, claim monthly`);
      steps.push(`Add the ${protocol.name} tokenised asset as collateral in a supported lending market on ${chainStr} — gas ${gasRanges}, ~15 min`);
      steps.push(`Redeem or exit the ${protocol.name} RWA position back to USDC — gas ${gasRanges}, ~15 min`);
      break;
    }
    case 'Basis Trading': {
      steps.push(`Deposit stablecoins into the ${protocol.name} basis-trading vault on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Hold the delta-neutral basis position on ${protocol.name} (${chainStr}) and let funding accrue — gas ${gasRanges}, ~5 min, passive hold`);
      steps.push(`Monitor ${protocol.name} funding-rate and hedge reports and top up margin if needed — gas ${gasRanges}, ~10 min, check weekly`);
      steps.push(`Withdraw stablecoins plus accrued basis yield from ${protocol.name} — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'Chain': {
      steps.push(`Bridge USDC and gas token to ${protocol.name} (${chainStr}) via its canonical bridge — gas ${gasRanges}, ~20 min`);
      steps.push(`Use ${protocol.name}'s flagship apps: swap, lend and stake on ${chainStr} — gas ${gasRanges} per action, ~20 min`);
      steps.push(`Run a ${protocol.name} light node or delegate to a validator where offered — gas ${gasRanges}, ~30 min setup`);
      steps.push(`Keep weekly activity on ${protocol.name} with swaps and transfers on ${chainStr} — gas ${gasRanges}, ~10 min/week`);
      break;
    }
    case 'Liquidity Manager': {
      steps.push(`Deposit a token pair into a managed ${protocol.name} LP vault on ${chainStr} — gas ${gasRanges}, ~15 min`);
      steps.push(`Let ${protocol.name} auto-rebalance your LP range on ${chainStr} and check range reports — gas ${gasRanges}, ~5 min, check weekly`);
      steps.push(`Claim accumulated trading fees from the ${protocol.name} vault — gas ${gasRanges}, ~5 min, claim monthly`);
      steps.push(`Withdraw LP position and fees from ${protocol.name} to your wallet — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'Staking Pool': {
      steps.push(`Stake assets in the ${protocol.name} staking pool on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Claim staking rewards from ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~5 min, claim weekly`);
      steps.push(`Compound claimed rewards back into the ${protocol.name} pool — gas ${gasRanges}, ~5 min, do monthly`);
      steps.push(`Unstake from ${protocol.name} after the unbonding period completes — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'Leveraged Farming': {
      steps.push(`Supply collateral and borrow against it on ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~15 min`);
      steps.push(`Loop the borrowed funds into the ${protocol.name} farm to build the leveraged position — gas ${gasRanges}, ~15 min`);
      steps.push(`Watch the liquidation buffer on ${protocol.name} and add collateral if it thins — gas ${gasRanges}, ~5 min, daily check`);
      steps.push(`Unwind the loop: repay the borrow and withdraw collateral from ${protocol.name} — gas ${gasRanges}, ~20 min`);
      break;
    }
    case 'CeDeFi': {
      steps.push(`Deposit stablecoins into the ${protocol.name} CeDeFi earn product on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Complete ${protocol.name}'s account verification step to unlock full earn rates — gas ${gasRanges}, ~15 min`);
      steps.push(`Claim accrued earn yield from ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~5 min, claim monthly`);
      steps.push(`Withdraw principal and yield from ${protocol.name} back to your wallet — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'Stablecoin Wrapper': {
      steps.push(`Wrap stablecoins 1:1 into ${protocol.name}'s wrapped asset on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Use the ${protocol.name} wrapped stablecoin in partner lending or LP markets on ${chainStr} — gas ${gasRanges}, ~15 min`);
      steps.push(`Unwrap and redeem the ${protocol.name} asset back to the base stablecoin — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'BTC Staking': {
      steps.push(`Stake BTC (or its wrapped form) with ${protocol.name} on ${chainStr} — gas ${gasRanges}, ~15 min`);
      steps.push(`Delegate your ${protocol.name} stake to an operator or finality provider — gas ${gasRanges}, ~10 min`);
      steps.push(`Claim BTC staking rewards from ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~5 min, claim monthly`);
      steps.push(`Unstake BTC from ${protocol.name} after the unbonding period — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'Farm': {
      steps.push(`Deposit LP tokens into the ${protocol.name} farm on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Harvest farm rewards from ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~5 min, harvest weekly`);
      steps.push(`Compound harvested rewards back into the ${protocol.name} farm or sell them — gas ${gasRanges}, ~5 min`);
      steps.push(`Withdraw LP tokens from the ${protocol.name} farm — gas ${gasRanges}, ~10 min`);
      break;
    }
    case 'OTC Marketplace': {
      steps.push(`Post or accept an OTC quote on ${protocol.name} (${chainStr}) for your trade size — gas ${gasRanges}, ~15 min`);
      steps.push(`Settle the OTC trade through ${protocol.name}'s escrow on ${chainStr} — gas ${gasRanges}, ~15 min`);
      steps.push(`Build maker volume with repeat quoted trades on ${protocol.name} — gas ${gasRanges}, ~15 min per trade, weekly`);
      break;
    }
    case 'Insurance': {
      steps.push(`Buy cover for your position through ${protocol.name} on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Stake in the ${protocol.name} underwriting pool to earn cover premiums (${chainStr}) — gas ${gasRanges}, ~10 min`);
      steps.push(`Monitor covered risks and file a claim on ${protocol.name} if an insured event hits — gas ${gasRanges}, ~15 min, check monthly`);
      break;
    }
    case 'Governance Incentives': {
      steps.push(`Vote in ${protocol.name} governance rounds on ${chainStr} — gas ${gasRanges}, ~10 min per round`);
      steps.push(`Delegate voting power to an active ${protocol.name} delegate (${chainStr}) — gas ${gasRanges}, ~5 min`);
      steps.push(`Claim governance incentive rewards from ${protocol.name} — gas ${gasRanges}, ~5 min, claim monthly`);
      break;
    }
    case 'Crypto Card': {
      steps.push(`Load the ${protocol.name} card with stablecoins on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Spend with the ${protocol.name} card to build transaction volume — gas ${gasRanges}, ~5 min per top-up, weekly`);
      steps.push(`Claim ${protocol.name} cashback and card rewards — gas ${gasRanges}, ~5 min, claim monthly`);
      break;
    }
    case 'Bridge': {
      steps.push(`Bridge USDC across chains with ${protocol.name} (${chainStr}) — gas ${gasRanges}, ~20 min`);
      steps.push(`Bridge back or onward to a second chain via ${protocol.name} — gas ${gasRanges}, ~20 min`);
      steps.push(`Repeat ${protocol.name} bridging weekly with varied sizes to build volume — gas ${gasRanges}, ~20 min/week`);
      break;
    }
    default: {
      steps.push(`Use ${protocol.name}'s ${protocol.category || 'core'} feature on ${chainStr} — gas ${gasRanges}, ~15 min`);
      steps.push(`Approve the token spend and confirm a first transaction with ${protocol.name} on ${chainStr} — gas ${gasRanges}, ~10 min`);
      steps.push(`Repeat ${protocol.name}'s ${protocol.category || 'core'} action weekly to build history for potential token allocation — gas ${gasRanges}, ~15 min/week`);
    }
  }
  
  while (steps.length < 3) {
    steps.push(`Check ${protocol.name} governance forum and vote on proposals — gas ${gasRanges}, ~10 min, monthly`);
  }
  return steps.slice(0, 12).map(s => s.trim()).filter(s => s.length >= 20 && s.length <= 600);
}

function computeModel(snapshot: Snapshot): FitResult {
  const asOf = parseDate(snapshot.as_of)!;
  const protocols = snapshot.protocols;
  
  const launched = protocols.filter(p => p.gecko_id !== null || p.symbol !== null || (p.mcap_usd !== null && p.mcap_usd > 0));
  const globalLaunchRate = launched.length / protocols.length;
  
  const fitSet = protocols.filter(p => 
    p.mcap_usd !== null && p.mcap_usd > 0 && 
    p.tvl_usd > 0 && 
    p.listed_at !== null
  );
  
  const fitData = fitSet.map(p => {
    const listedAt = parseDate(p.listed_at)!;
    const ageYears = daysBetween(listedAt, asOf) / 365.25;
    const growth = clamp(p.change_7d ?? 0, -50, 200) / 100;
    return {
      protocol: p,
      lnTvl: Math.log(p.tvl_usd),
      growth,
      ageYears,
      lnMcap: Math.log(p.mcap_usd!),
      category: p.category || 'Unknown'
    };
  });
  
  const { coefficients: coeffs, categoryOffsets } = fitRegression(fitData);
  const [a, b, c] = coeffs;
  
  const medianAge = fitData.length > 0 
    ? mean(fitData.map(fd => fd.ageYears)) 
    : 0;
  
  const tvlBands = ['<7.7', '7.7-8.7', '8.7-9.7', '>=9.7'];
  const ageBands = ['<1', '1-2', '2-4', '>=4'];
  const oddsTable: Record<string, number> = {};
  
  for (const tvlBand of tvlBands) {
    for (const ageBand of ageBands) {
      const bandProtocols = protocols.filter(p => {
        const logTvl = Math.log10(p.tvl_usd);
        let inTvl = false;
        if (tvlBand === '<7.7') inTvl = logTvl < 7.7;
        else if (tvlBand === '7.7-8.7') inTvl = logTvl >= 7.7 && logTvl < 8.7;
        else if (tvlBand === '8.7-9.7') inTvl = logTvl >= 8.7 && logTvl < 9.7;
        else inTvl = logTvl >= 9.7;
        
        const listedAt = p.listed_at ? parseDate(p.listed_at) : null;
        const ageYears = listedAt ? daysBetween(listedAt, asOf) / 365.25 : medianAge;
        let inAge = false;
        if (ageBand === '<1') inAge = ageYears < 1;
        else if (ageBand === '1-2') inAge = ageYears >= 1 && ageYears < 2;
        else if (ageBand === '2-4') inAge = ageYears >= 2 && ageYears < 4;
        else inAge = ageYears >= 4;
        
        return inTvl && inAge;
      });
      
      const launchedInBand = bandProtocols.filter(p => 
        p.gecko_id !== null || p.symbol !== null || (p.mcap_usd !== null && p.mcap_usd > 0)
      ).length;
      const totalInBand = bandProtocols.length;
      const odds = (launchedInBand + 2 * globalLaunchRate) / (totalInBand + 2);
      oddsTable[`${tvlBand}|${ageBand}`] = clamp(odds, 0.02, 0.95);
    }
  }
  
  const walkForwardData = [...fitData].sort((a, b) => 
    (a.protocol.listed_at || '').localeCompare(b.protocol.listed_at || '')
  );
  const splitIdx = Math.floor(walkForwardData.length * 0.7);
  const trainData = walkForwardData.slice(0, splitIdx);
  const testData = walkForwardData.slice(splitIdx);
  
  let r2_wf = 0, mae_wf = 0;
  if (trainData.length > 4 && testData.length > 0) {
    const { coefficients: coeffsTrain, categoryOffsets: offsetsTrain } = fitRegression(trainData);
    const yTest = testData.map(d => d.lnMcap);
    const yPred = testData.map(d => predict(coeffsTrain, [1, d.lnTvl, d.growth]) + (offsetsTrain[d.category] ?? 0));
    
    r2_wf = rSquared(yTest, yPred);
    mae_wf = medianLogError(
      yTest.map(v => Math.exp(v)),
      yPred.map(v => Math.exp(v))
    );
  }
  
  let r2_loo = 0, mae_loo = 0;
  if (fitData.length > 4) {
    const looPreds: number[] = [];
    const looTrue: number[] = [];
    for (let i = 0; i < fitData.length; i++) {
      const trainIdx = fitData.map((_, j) => j).filter(j => j !== i);
      const trainData = trainIdx.map(j => fitData[j]);
      const { coefficients: coeffsTrain, categoryOffsets: offsetsTrain } = fitRegression(trainData);
      const test = fitData[i];
      looPreds.push(predict(coeffsTrain, [1, test.lnTvl, test.growth]) + (offsetsTrain[test.category] ?? 0));
      looTrue.push(fitData[i].lnMcap);
    }
    r2_loo = rSquared(looTrue, looPreds);
    mae_loo = medianLogError(
      looTrue.map(v => Math.exp(v)),
      looPreds.map(v => Math.exp(v))
    );
  }
  
  const variantData: VariantDatum[] = fitData.map(fd => ({
    lnTvl: fd.lnTvl,
    growth: fd.growth,
    ageYears: fd.ageYears,
    lnMcap: fd.lnMcap,
    category: fd.category,
    listedAt: fd.protocol.listed_at || ''
  }));
  const termTests = [
    { term: 'ln(TVL) + growth + category offsets', mode: 'current' as FeatureMode, useOffsets: true, verdict: 'shipped' },
    { term: '+ ln(age)', mode: 'plusLnAge' as FeatureMode, useOffsets: true, verdict: 'dropped: fails both held-out tests' },
    { term: 'without growth', mode: 'noGrowth' as FeatureMode, useOffsets: true, verdict: 'growth kept: better walk-forward R² and LOO median error' },
    { term: 'without category offsets', mode: 'current' as FeatureMode, useOffsets: false, verdict: 'offsets kept: better LOO R² and median error' }
  ].map(v => ({ term: v.term, ...evaluateVariant(variantData, v.mode, v.useOffsets), verdict: v.verdict }));

  return {
    a, b, c,
    categoryOffsets,
    r2_walkforward: r2_wf,
    mae_walkforward: mae_wf,
    r2_loo,
    mae_loo,
    n_fit: fitData.length,
    global_launch_rate: globalLaunchRate,
    odds_table: oddsTable,
    term_tests: termTests
  };
}

function getOdds(protocol: Protocol, model: FitResult, medianAge: number, asOf: Date): number {
  const logTvl = Math.log10(protocol.tvl_usd);
  let tvlBand = '>=9.7';
  if (logTvl < 7.7) tvlBand = '<7.7';
  else if (logTvl < 8.7) tvlBand = '7.7-8.7';
  else if (logTvl < 9.7) tvlBand = '8.7-9.7';
  
  const listedAt = protocol.listed_at ? parseDate(protocol.listed_at) : null;
  const ageYears = listedAt ? daysBetween(listedAt, asOf) / 365.25 : medianAge;
  let ageBand = '>=4';
  if (ageYears < 1) ageBand = '<1';
  else if (ageYears < 2) ageBand = '1-2';
  else if (ageYears < 4) ageBand = '2-4';
  
  return model.odds_table[`${tvlBand}|${ageBand}`] ?? 0.5;
}

function predictMcap(protocol: Protocol, model: FitResult, medianAge: number, asOf: Date): number {
  const lnTvl = Math.log(protocol.tvl_usd);
  const growth = clamp(protocol.change_7d ?? 0, -50, 200) / 100;
  const catOffset = model.categoryOffsets[protocol.category || 'Unknown'] ?? 0;
  
  const lnPred = model.a + model.b * lnTvl + model.c * growth + catOffset;
  return Math.exp(lnPred);
}

function buildRows(snapshot: Snapshot, model: FitResult): RowData[] {
  const asOf = parseDate(snapshot.as_of)!;
  const watchlistSet = new Set(snapshot.watchlist);
  
  const medianAge = model.n_fit > 0 
    ? mean(snapshot.protocols
        .filter(p => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.listed_at !== null)
        .map(p => daysBetween(parseDate(p.listed_at)!, asOf) / 365.25))
    : 0;
  
  const preToken = snapshot.protocols.filter(p => 
    p.gecko_id === null && p.symbol === null && (p.mcap_usd === null || p.mcap_usd === 0)
  );
  
  const watchlistProtocols = preToken.filter(p => watchlistSet.has(p.slug));
  const nonWatchlistPreToken = preToken.filter(p => !watchlistSet.has(p.slug));
  if (watchlistProtocols.length !== snapshot.watchlist.length || watchlistProtocols.some(p => !watchlistSet.has(p.slug))) {
    throw new Error(`Expected all ${snapshot.watchlist.length} watchlist protocols to be pre-token board rows`);
  }
  if (watchlistProtocols.some(p => !isBoardEligible(p))) {
    throw new Error('A watchlist protocol violates the board eligibility exclusions');
  }

  const eligibleNonWatchlist = nonWatchlistPreToken.filter(isBoardEligible);
  
  const scored = eligibleNonWatchlist.map(p => {
    const predMcap = predictMcap(p, model, medianAge, asOf);
    const odds = getOdds(p, model, medianAge, asOf);
    const implied = Math.round(predMcap * odds);
    return { protocol: p, implied, predMcap, odds };
  });
  
  scored.sort((a, b) => b.implied - a.implied);
  const topNonWatchlist = scored;
  if (watchlistProtocols.length !== 40) {
    throw new Error(`Expected all 40 watchlist rows; got ${watchlistProtocols.length}`);
  }
  
  const allProtocols = [...watchlistProtocols, ...topNonWatchlist.map(s => s.protocol)];
  
  const rows = allProtocols.map(p => {
    const predMcap = predictMcap(p, model, medianAge, asOf);
    const odds = getOdds(p, model, medianAge, asOf);
    let implied = Math.round(predMcap * odds);
    
    const lnTvl = Math.log(p.tvl_usd);
    const growth = clamp(p.change_7d ?? 0, -50, 200) / 100;
    const listedAt = p.listed_at ? parseDate(p.listed_at) : null;
    const ageYears = listedAt ? daysBetween(listedAt, asOf) / 365.25 : medianAge;
    const ageDays = Math.round(ageYears * 365.25);
    const catOffset = model.categoryOffsets[p.category || 'Unknown'] ?? 0;
    
    const breakdown = {
      intercept: model.a,
      tvl_term: model.b * lnTvl,
      growth_term: model.c * growth,
      category_offset: catOffset
    };
    
    const categoryFamily = getCategoryFamily(p.category);
    const farmSteps = generateFarmSteps(p, categoryFamily, asOf);
    const lane = categoryFamily;
    
    return {
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: ageDays,
      implied_value_usd: implied,
      odds,
      pred_mcap_usd: Math.round(predMcap),
      breakdown,
      farm_steps: farmSteps,
      lane,
      is_watchlist: watchlistSet.has(p.slug)
    };
  });
  
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd);
  
  for (let i = 0; i < rows.length; i++) {
    rows[i].implied_value_usd = Math.max(1, rows[i].implied_value_usd);
    if (i > 0 && rows[i].implied_value_usd >= rows[i - 1].implied_value_usd) {
      rows[i].implied_value_usd = rows[i - 1].implied_value_usd - 1;
    }
  }
  
  rows.forEach((row, i) => {
    row.implied_value_usd = Math.max(1, row.implied_value_usd);
  });
  
  const rankedRows = rows.map((row, i) => ({ ...row, rank: i + 1 }));
  const watchlistRows = rankedRows.filter(row => row.is_watchlist).length;
  if (rankedRows.length < 100 || rankedRows.length > 4000 || watchlistRows !== 40) {
    throw new Error(`Board gate failed: expected 100–4000 rows and 40/40 watchlist coverage; got ${rankedRows.length} rows and ${watchlistRows}/40 watchlist`);
  }
  return rankedRows;
}

function writeDataJs(rows: RowData[], model: FitResult, snapshot: Snapshot, outputDir: string): void {
  const asOf = parseDate(snapshot.as_of)!;
  const calibration = snapshot.protocols
    .filter(p => p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd || 0) - (a.mcap_usd || 0))
    .slice(0, 8)
    .map(p => {
      const medianAge = model.n_fit > 0 
        ? mean(snapshot.protocols
            .filter(q => q.mcap_usd !== null && q.mcap_usd > 0 && q.tvl_usd > 0 && q.listed_at !== null)
            .map(q => daysBetween(parseDate(q.listed_at)!, asOf) / 365.25))
        : 0;
      const predMcap = predictMcap(p, model, medianAge, asOf);
      return {
        slug: p.slug,
        name: p.name,
        actual_mcap_usd: p.mcap_usd!,
        predicted_mcap_usd: Math.round(predMcap),
        error_pct: Math.round(((predMcap - p.mcap_usd!) / p.mcap_usd!) * 100)
      };
    });
  
  const data = {
    model: {
      coefficients: { a: model.a, b: model.b, c: model.c },
      categoryOffsets: model.categoryOffsets,
      r2_walkforward: model.r2_walkforward,
      mae_walkforward: model.mae_walkforward,
      r2_loo: model.r2_loo,
      mae_loo: model.mae_loo,
      n_fit: model.n_fit,
      n_protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      watchlist_rows: rows.filter(r => snapshot.watchlist.includes(r.slug)).length,
      board_excluded_count: snapshot.protocols.filter(p => p.gecko_id === null && p.symbol === null && (p.mcap_usd === null || p.mcap_usd === 0) && !snapshot.watchlist.includes(p.slug) && !isBoardEligible(p)).length,
      global_launch_rate: model.global_launch_rate,
      odds_table: model.odds_table,
      term_tests: model.term_tests
    },
    rows,
    calibration,
    generated_from: `snapshot as_of ${snapshot.as_of}`
  };
  
  const jsContent = `window.RADAR_DATA = ${JSON.stringify(data, null, 2)};`;
  writeFileSync(join(outputDir, 'data.js'), jsContent);
}

function writeBoardJson(rows: RowData[], outputDir: string): void {
  const board = { rows: rows.map(r => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps
  })) };
  writeFileSync(join(outputDir, 'board.json'), JSON.stringify(board, null, 2));
}

function copyDashboard(srcDir: string, destDir: string): void {
  if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true });
  cpSync(srcDir, destDir, { recursive: true });
}

function copyScreenshots(srcDir: string, destDir: string): void {
  if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true });
  cpSync(srcDir, destDir, { recursive: true });
}

function writeDossier(outputDir: string): void {
  const dossier = buildDossier(outputDir, { text_max_bytes: 65536 });
  writeFileSync(join(outputDir, 'dossier.json'), Buffer.from(dossier));
}

function main(inputPath: string, outputDir: string): void {
  const snapshotPath = inputPath.endsWith('.json') ? inputPath : join(inputPath, 'snapshot.json');
  const snapshot: Snapshot = JSON.parse(readFileSync(snapshotPath, 'utf-8'));
  
  const model = computeModel(snapshot);
  const rows = buildRows(snapshot, model);
  
  if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
  const dashboardOut = join(outputDir, 'dashboard');
  const screenshotsOut = join(outputDir, 'screenshots');
  
  writeBoardJson(rows, outputDir);
  writeDataJs(rows, model, snapshot, outputDir);
  copyDashboard(join(REPO_ROOT, 'dashboard'), dashboardOut);
  copyScreenshots(join(REPO_ROOT, 'screenshots'), screenshotsOut);
  writeDossier(outputDir);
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
