// Launch Atlas v3 dashboard: recomputes the board, rebuilds farm plans
// step-for-step, prices plans net per hour. Data: RADAR_MODEL + RADAR_PEERS
// (data-evidence.js) and RADAR_ROWS + lane-grouped RADAR_LEDGER (z-rows.js).
(function () {
'use strict';
var M = window.RADAR_MODEL, CATS = window.RADAR_CATS, FAMS = window.RADAR_FAMS, CHAINS = window.RADAR_CHAINS;
if (!M) { document.body.innerHTML = '<p>Data not loaded.</p>'; return; }
function $(id) { return document.getElementById(id); }
var N = ' class="num"';
var rows = window.RADAR_ROWS.map(function (a, i) {
 var r = { rank: i + 1, slug: a[0], name: a[1], cat: CATS[a[2]], family: FAMS[a[3]],
  chains: a[4] === '' ? [] : a[4].split('|').map(function (x) { return CHAINS[+x]; }),
  tvl: a[5], growth: a[6], ageDays: a[7], watch: !!(a[8] & 1), ageImp: !!(a[8] & 2),
  mult: a[9], odds: a[10], implied: a[11], launch: a[12], rankLo: a[13], rankHi: a[14],
  r2575: [a[15] * 1000, a[16] * 1000], r1090: [a[17] * 1000, a[18] * 1000],
  deposit: a[19], feesFixed: a[20], feesWeekly: a[21], hoursFixed: a[22], hoursWeekly: a[23], exitTvl: a[24] };
 r.scope = r.watch ? 'watchlist' : (r.tvl < M.snapshot.floor_usd ? 'early' : 'off-list');
 return r;
});
var peers = window.RADAR_PEERS.map(function (a) {
 return { slug: a[0], name: a[1], sym: a[2], cat: CATS[a[3]], family: FAMS[a[4]], tvl: a[5], mcap: a[6], mult: a[7], held: a[8], size: a[9] };
});
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function fmt$(n) {
 var u = [[1e9, 'B', 2], [1e6, 'M', 1], [1e3, 'k', 1]];
 for (var i = 0; i < u.length; i++) if (n >= u[i][0]) return '$' + (n / u[i][0]).toFixed(u[i][2]) + u[i][1];
 return '$' + Math.round(n);
}
function fmtFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
function pct(n, d) { return (n * 100).toFixed(d === undefined ? 1 : d) + '%'; }
function tbl(head, body) { return '<table class="mini"><tr>' + head + '</tr>' + body + '</table>'; }
function thN(t) { return '<th' + N + '>' + t + '</th>'; }
function tdN(t) { return '<td' + N + '>' + t + '</td>'; }

function impliedValue(row) { return Math.round(row.tvl * row.mult * row.odds); }
function fnv1a(text) {
 var h = 0x811c9dc5;
 for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
 return (h >>> 0).toString(16).padStart(8, '0');
}
function selfCheck() {
 var watch = rows.filter(function (r) { return r.watch; }).length;
 var laneSum = M.lanes.reduce(function (s, l) { return s + l.count; }, 0);
 var ledgerN = window.RADAR_LEDGER.reduce(function (s, g) { return s + g.length; }, 0);
 var sorted = rows.every(function (r, i) { return i === 0 || rows[i - 1].implied > r.implied; });
 var ordered = rows.slice().sort(function (a, b) { return impliedValue(b) - impliedValue(a) || a.slug.localeCompare(b.slug); });
 var expected = {}, prev = Infinity;
 ordered.forEach(function (r) { var v = Math.max(1, impliedValue(r)); if (v >= prev) v = prev - 1; expected[r.slug] = v; prev = v; });
 var recomputed = rows.filter(function (r) { return expected[r.slug] === r.implied; }).length;
 var total = rows.reduce(function (s, r) { return s + r.implied; }, 0);
 var sum = fnv1a(rows.map(function (r) { return r.slug + '|' + r.rank + '|' + r.implied + ';'; }).join(''));
 function seg(label, good, txt) { return ' · ' + label + ' <span' + (good ? '' : ' class="bad"') + '>' + txt + '</span>'; }
 return '<b>Self-check</b>' +
  seg('watchlist coverage', watch === M.snapshot.watchlist, watch + '/' + M.snapshot.watchlist) +
  seg('lanes sum', laneSum === M.snapshot.n_protocols && ledgerN === M.snapshot.n_protocols, laneSum + '/' + M.snapshot.n_protocols) +
  seg('board sorted', sorted, sorted ? 'yes, strictly decreasing' : 'NO') +
  seg('code recomputes board', recomputed === rows.length, recomputed + '/' + rows.length) +
  seg('checksum', sum === M.checks.checksum, sum + (sum === M.checks.checksum ? ' = main.ts' : ' != main.ts ' + M.checks.checksum)) +
  seg('board total', total === M.checks.board_total, fmtFull(total)) +
  '<br>Verdicts at base scenario: ' + verdictCounts() + ' (' + pct(M.scenario.drop_share, 0) + ' pool, farmer-count share; sensitivity in detail)';
}
function verdictCounts() {
 var c = { Farm: 0, Selective: 0, Skip: 0 };
 rows.forEach(function (r) { c[r._v.verdict]++; });
 return c.Farm + ' Farm · ' + c.Selective + ' Selective · ' + c.Skip + ' Skip';
}

function gasPerTx(chain) { var v = M.gas_per_tx[chain.toLowerCase()]; return v === undefined ? 0.4 : v; }
var GT = { solana: 'SOL', bsc: 'BNB', bnb: 'BNB', polygon: 'POL', avalanche: 'AVAX', sui: 'SUI', aptos: 'APT', tron: 'TRX' };
function gasToken(chain) { return GT[chain.toLowerCase()] || 'ETH'; }
function scriptFor(row) {
 var s = M.farm_families[row.family];
 if (s) return s;
 var w = (row.cat || 'core').toLowerCase();
 return {
  core: 'Use the protocol\'s ' + w + ' feature with a small first transaction, then size up once the flow is familiar.',
  deepen: 'Repeat the ' + w + ' action on a second chain the protocol lists, so the wallet shows breadth as well as depth.',
  risk: 'New ' + w + ' protocols fail in new ways; start small, read the docs the protocol itself publishes, and size up only after a clean first week.',
  exit: 'Close the position back to USDC in your own wallet and confirm nothing is left behind.' };
}
function farmPlan(row) {
 var chain = row.chains[0] || 'Ethereum', chain2 = row.chains[1], gas = gasPerTx(chain);
 var cadenceGas = row.chains.length ? Math.min.apply(null, row.chains.map(gasPerTx)) : gasPerTx('Ethereum');
 var script = scriptFor(row), dep = fmtFull(row.deposit);
 var sharePct = (row.deposit / (row.tvl + row.deposit)) * 100;
 var months = row.ageImp ? null : Math.max(1, Math.round((row.ageDays / 365.25) * 12));
 var steps = [
  ['SETUP', 0, 1.0, 10, 1, 0, 'Set up ' + (chain.toLowerCase() === 'solana' ? 'a Solana wallet' : 'an EVM wallet (a hardware-backed account is best)') + ' used only for this farm and withdraw about $5 of ' + gasToken(chain) + ' from an exchange for gas on ' + chain + '.'],
  ['VERIFY', 0, 0, 5, 0, 0, 'Reach ' + row.name + ' from its DefiLlama page (defillama.com/protocol/' + row.slug + ') or its official accounts, bookmark the app and match the contract addresses against its docs. Never sign an approval from a link sent in a DM.'],
  ['FUND', 1, 1.0 + gas, 10, 1, 0, chain2 ? 'Withdraw ' + dep + ' of USDC straight to ' + chain + ' from an exchange that supports it, or move it from Ethereum with a large bridge that lists ' + chain + '.' : 'Withdraw ' + dep + ' of USDC to ' + chain + ' from an exchange, keeping the $5 gas float separate from the deposit.'],
  ['RISK', 1, gas, 10, 1, 0, 'Strategy risk: ' + script.risk + ' Start with a $100 test transaction, then size up to the full ' + dep + ' (the plan size is ' + sharePct.toFixed(3) + '% of ' + row.name + '\'s TVL).'],
  ['CORE', 1, 2 * gas, 15, 2, 0, script.core],
  ['DEEPEN', 2, gas, 10, 1, 0, script.deepen],
  ['CADENCE', 7, cadenceGas, 5, 1, 1, months !== null ? row.name + ' has run ' + months + ' months with no token recorded. Touch the position once a week (a top-up, a claim, a vote) so the wallet shows steady history rather than one deposit.' : 'Touch the position once a week (a top-up, a claim, a vote) so the wallet shows steady history rather than one deposit.'],
  ['WATCH', 7, 0, 5, 0, 1, 'Exit rule, checked weekly: withdraw if TVL prints below ' + fmtFull(row.exitTvl) + ', which is ' + M.exit_pct.toFixed(0) + '% from today\'s TVL and a week worse than 95% of this snapshot\'s protocols; also withdraw if withdrawals are paused or the team says a snapshot has already been taken.'],
  ['EXIT', 84, 2 * gas, 10, 2, 0, script.exit],
  ['RECORD', 1, 0, 5, 0, 0, 'Keep a ledger from the first deposit: date, transaction hash, asset, amount and dollar value of every top-up, claim and withdrawal. A claim may ask the wallet to prove its history, and a drop is taxable income in many places at its value on the day it arrives.']];
 return steps.map(function (s) {
  var raw = (s[5] ? 'Day ' + s[1] + '+ weekly' : 'Day ' + s[1]) + ' · ' + s[0] + ' — ' + s[6] +
   ' Cost ' + (s[2] === 0 ? 'free' : '$' + s[2].toFixed(2)) + ' · Time ' + (s[5] ? s[3] + ' min a week' : s[3] + ' min') + ' · ' + s[4] + ' tx.';
  return raw.length > 600 ? raw.slice(0, 597).trimEnd() + '...' : raw;
 });
}

function farmVerdict(row, shareMult) {
 var sc = M.scenario, share = sc.drop_share * (shareMult || 1), weeks = sc.weeks;
 // Farmer-count scenario: points-era allocations reward active wallets
 // sublinearly, so the pool is split across an estimated farmer count
 // (scaling with sqrt TVL), not strict TVL pro-rata. Every constant
 // comes from RADAR_MODEL.scenario; nothing is hardcoded here.
 var farmers = Math.max(sc.farmers_min, Math.min(sc.farmers_max,
  Math.round(sc.farmers_base * Math.sqrt(row.tvl / sc.farmers_ref_tvl))));
 var weight = sc.weight_base + row.deposit / (row.deposit + sc.weight_half);
 var gross = row.implied * share * weight / farmers;
 var fees = row.feesFixed + row.feesWeekly * weeks;
 var hours = row.hoursFixed + row.hoursWeekly * weeks;
 var time = hours * sc.farm_hour;
 var opp = row.deposit * sc.tbill_rate * weeks / 52;
 var net = gross - fees - time - opp;
 var nph = hours > 0 ? net / hours : 0;
 return { gross: gross, fees: fees, time: time, opp: opp, net: net, hours: hours, nph: nph, share: share,
  farmers: farmers, weight: weight,
  verdict: nph >= sc.farm_threshold ? 'Farm' : (nph >= sc.selective_threshold ? 'Selective' : 'Skip') };
}
rows.forEach(function (r) { r._v = farmVerdict(r); });

function nearestPeers(row) {
 var size = Math.log(row.tvl / 1e8);
 function byDist(a, b) { return Math.abs(a.size - size) - Math.abs(b.size - size) || a.slug.localeCompare(b.slug); }
 var same = peers.filter(function (p) { return p.family === row.family && p.slug !== row.slug; }).sort(byDist);
 var rest = peers.filter(function (p) { return p.family !== row.family && p.slug !== row.slug; }).sort(byDist);
 return same.concat(rest).slice(0, 6);
}

var state = { scope: 'all', verdict: 'all', sort: 'implied', q: '', slug: rows[0].slug };
function renderBoard() {
 var list = rows.filter(function (r) {
  if (state.scope !== 'all' && r.scope !== state.scope) return false;
  if (state.verdict !== 'all' && r._v.verdict !== state.verdict) return false;
  if (state.q && (r.name + ' ' + r.slug + ' ' + r.cat + ' ' + r.family + ' ' + r.chains.join(' ')).toLowerCase().indexOf(state.q) < 0) return false;
  return true;
 });
 var key = { implied: function (r) { return r.implied; }, launch: function (r) { return r.launch; }, odds: function (r) { return r.odds; }, tvl: function (r) { return r.tvl; }, nethr: function (r) { return r._v.nph; } }[state.sort];
 list.sort(function (a, b) { return key(b) - key(a) || a.rank - b.rank; });
 $('boardBody').innerHTML = list.map(function (r) {
  var age = r.ageDays < 365 ? r.ageDays + ' d' : (r.ageDays / 365.25).toFixed(1) + ' yr';
  var g = r.growth === null ? '—' : (r.growth >= 0 ? '+' : '') + r.growth.toFixed(1) + '%';
  return '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === state.slug ? ' class="sel"' : '') + '><td>' + r.rank + '</td>' +
   '<td><b>' + esc(r.name) + '</b><br><span class="note">' + esc(r.slug) + ' · ' + esc(r.cat) + '</span></td><td><span class="tag' + (r.scope === 'watchlist' ? ' watch' : (r.scope === 'early' ? ' early' : '')) + '">Lane 1 · ' + (r.scope === 'watchlist' ? 'Watchlist' : (r.scope === 'early' ? 'Early' : 'Off-list')) + '</span></td>' +
   tdN(fmt$(r.tvl)) + '<td class="num ' + (r.growth === null ? '' : (r.growth >= 0 ? 'pos' : 'neg')) + '">' + g + '</td>' +
   tdN(age + (r.ageImp ? '*' : '')) + tdN('×' + r.mult.toFixed(2)) + tdN(pct(r.odds)) + tdN(fmt$(r.launch)) + tdN('<b>' + fmt$(r.implied) + '</b>') +
   tdN(r._v.nph < 0 ? '−$' + Math.abs(r._v.nph).toFixed(2) : '$' + r._v.nph.toFixed(2)) +
   '<td><span class="pill ' + r._v.verdict + '">' + r._v.verdict + '</span></td></tr>';
 }).join('');
 var counts = { Farm: 0, Selective: 0, Skip: 0 };
 rows.forEach(function (r) { counts[r._v.verdict]++; });
 $('rowCount').textContent = list.length + '/' + rows.length + ' ranked · Farm ' + counts.Farm + ' · Selective ' + counts.Selective + ' · Skip ' + counts.Skip + ' · * imputed age';
 document.querySelectorAll('#boardBody tr').forEach(function (tr) {
  tr.addEventListener('click', function () { state.slug = tr.dataset.slug; renderBoard(); renderDetail(state.slug); });
 });
}
function renderDetail(slug) {
 var row = rows.find(function (r) { return r.slug === slug; }) || rows[0];
 state.slug = row.slug;
 $('detailCard').hidden = false;
 $('detailTitle').textContent = 'Rank ' + row.rank + ' · ' + row.name + ' · defillama.com/protocol/' + row.slug;
 var v = row._v, sc = M.scenario, size = Math.log(row.tvl / 1e8);
 var sizeF = Math.exp(M.value.b * size), catF = M.value.effects[row.cat] || 1, catN = M.value.effect_n[row.cat] || 0;
 var band = M.odds.size_curve.find(function (s) { return row.tvl >= s.lo && (s.hi === null || row.tvl < s.hi); });
 var np = nearestPeers(row), pm = np.map(function (p) { return p.mult; }).sort(function (x, y) { return x - y; }), peerMed = (pm[2] + pm[3]) / 2;
 var maxBar = Math.max(v.gross, v.fees, v.time, v.opp, Math.abs(v.net), 1);
 function bar(label, val, cls) {
  return '<div class="wf-row"><span>' + label + '</span><span class="bar"><i class="' + cls + '" style="width:' + Math.min(100, Math.abs(val) / maxBar * 100).toFixed(1) + '%"></i></span><span' + N + '>' + (val < 0 ? '−' : '') + fmt$(Math.abs(val)) + '</span></div>';
 }
 function sens(mult, label) {
  var s = farmVerdict(row, mult);
  return '<tr><td>' + label + ' (' + pct(s.share) + ')</td>' + tdN(fmt$(s.net)) + tdN('$' + s.nph.toFixed(2)) + '<td><span class="pill ' + s.verdict + '">' + s.verdict + '</span></td></tr>';
 }
 function kv(k, val) { return '<div><div class="k">' + k + '</div><div class="v">' + val + '</div></div>'; }
 $('detail').innerHTML =
  '<div class="kv">' + kv('Expected value', fmt$(row.implied)) + kv('Launch value', fmt$(row.launch)) + kv('Token odds', pct(row.odds)) + kv('Multiple', '×' + row.mult.toFixed(3)) +
  kv('Net per hour', '$' + v.nph.toFixed(2) + ' <span class="pill ' + v.verdict + '">' + v.verdict + '</span>') + '</div>' +
  '<h3>Value breakdown</h3><p>Base ×' + M.value.multiple_at_100m.toFixed(3) + ' at $100M × size ×' + sizeF.toFixed(3) + ' × category ×' + catF.toFixed(3) + ' (' + esc(row.cat) + ', ' + catN + ' peers) = ×' + (M.value.multiple_at_100m * sizeF * catF).toFixed(3) + ' ≈ model ×' + row.mult.toFixed(3) + '. Launch ' + fmtFull(row.launch) + '; expected = launch × odds = ' + fmtFull(impliedValue(row)) + (impliedValue(row) === row.implied ? ' (recomputed, matches board)' : ' (board: ' + fmtFull(row.implied) + ' after $1 tie rule)') + '.</p>' +
  '<p>Bootstrap ranges (' + M.value.boot_refits + ' refits): P25–P75 ' + fmt$(row.r2575[0]) + '–' + fmt$(row.r2575[1]) + ' · P10–P90 ' + fmt$(row.r1090[0]) + '–' + fmt$(row.r1090[1]) + ' · rank ' + row.rankLo + '–' + row.rankHi + '. Chains ' + esc(row.chains.join(', ') || '—') + ' · no-token age ' + row.ageDays + ' d' + (row.ageImp ? ' (imputed)' : '') + '.</p>' +
  '<h3>Nearest priced peers (lane 2)</h3><p>Peer-median ×' + peerMed.toFixed(2) + ' vs model ×' + row.mult.toFixed(2) + '. Held-out ratio: actual ÷ held-out predicted.</p>' +
  tbl('<th>Peer</th><th>Category</th>' + thN('TVL') + thN('Cap') + thN('Multiple') + thN('Held-out'),
   np.map(function (p) { return '<tr><td>' + esc(p.name) + (p.sym ? ' (' + esc(p.sym) + ')' : '') + '</td><td>' + esc(p.cat) + '</td>' + tdN(fmt$(p.tvl)) + tdN(fmt$(p.mcap)) + tdN('×' + p.mult.toFixed(2)) + tdN(p.held.toFixed(2)) + '</tr>'; }).join('')) +
  '<h3>Odds context</h3><p>Band ' + esc(band.band) + ': ' + pct(band.token_rate) + ' of ' + band.n + ' peers record a token; mean survival odds ' + (band.mean_odds === null ? '—' : pct(band.mean_odds)) + '. This protocol: ' + pct(row.odds) + ' (survival-conditional on ' + row.ageDays + ' d with none; base ' + pct(M.odds.base_rate) + ').</p>' +
  '<h3>Farm verdict waterfall</h3><p>Scenario (farmer-count share): deposit ' + fmtFull(row.deposit) + ' (0.02% TVL, $250–$10k), drop pool ' + pct(sc.drop_share) + ' of expected value split across an estimated farmer count, ' + sc.weeks + ' wk, T-bill ' + pct(sc.tbill_rate, 0) + ', time $' + sc.farm_hour + '/hr. Allocation rules are unknown; this is a scenario, not a promise. Yield excluded.</p>' +
  '<div class="wf">' +
  '<div class="wf-row"><span>Farmers ≈ ' + sc.farmers_base.toLocaleString('en-US') + '·√(TVL/' + fmt$(sc.farmers_ref_tvl) + '), clamped ' + sc.farmers_min + '–' + sc.farmers_max.toLocaleString('en-US') + '</span><span></span><span' + N + '>' + v.farmers.toLocaleString('en-US') + '</span></div>' +
  '<div class="wf-row"><span>Activity weight ' + sc.weight_base + ' + deposit/(deposit+' + fmt$(sc.weight_half) + ')</span><span></span><span' + N + '>×' + v.weight.toFixed(3) + '</span></div>' +
  '<div class="wf-row"><span>Gross = expected × ' + pct(sc.drop_share) + ' × weight / farmers</span><span></span><span' + N + '>' + fmt$(v.gross) + '</span></div>' +
  bar('Gross drop share', v.gross, '') + bar('Minus fees', -v.fees, 'neg') + bar('Minus time (' + v.hours.toFixed(1) + ' h)', -v.time, 'neg') + bar('Minus opportunity', -v.opp, 'neg') + bar('Net', v.net, 'net') + '</div>' +
  '<p>Net ' + fmt$(v.net) + ' / ' + v.hours.toFixed(1) + ' h = <b>$' + v.nph.toFixed(2) + '/hr</b> → <span class="pill ' + v.verdict + '">' + v.verdict + '</span> (Farm ≥ $' + sc.farm_threshold + ', Selective ≥ $' + sc.selective_threshold + ', else Skip).</p>' +
  tbl('<th>Drop-share sensitivity</th>' + thN('Net') + thN('Net/hr') + '<th>Verdict</th>', sens(0.5, 'Half') + sens(1, 'Base') + sens(2, 'Double')) +
  '<h3>10-step farm plan</h3><ol class="steps">' + farmPlan(row).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
}
function ladRows(ladder, cells) {
 return ladder.map(function (r) {
  return '<tr><td>' + esc(r.term) + '</td>' + cells(r) + '<td class="' + (r.verdict === 'kept' ? 'kept' : (r.verdict === 'baseline' ? 'base' : 'drop')) + '">' + esc(r.verdict === 'must not help' ? 'noise control — must not help' : r.verdict) + '</td></tr>';
 }).join('');
}
function sizeSvg() {
 var sc = M.odds.size_curve, W = 520, H = 190, L = 36, B = 26, T = 14;
 function X(i) { return L + i * (W - L - 10) / (sc.length - 1); }
 function Y(v) { return T + (1 - v) * (H - T - B); }
 function line(key, color) {
  var pts = [], dots = '';
  sc.forEach(function (s, i) {
   if (s[key] === null) return;
   pts.push(X(i).toFixed(1) + ',' + Y(s[key]).toFixed(1));
   dots += '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(s[key]).toFixed(1) + '" r="3" fill="' + color + '"/>';
  });
  return '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + color + '" stroke-width="2"/>' + dots;
 }
 var grid = [0, 0.5, 1].map(function (g) {
  return '<line x1="' + L + '" y1="' + Y(g).toFixed(1) + '" x2="' + (W - 10) + '" y2="' + Y(g).toFixed(1) + '" stroke="#26344a"/><text x="2" y="' + (Y(g) + 3).toFixed(1) + '">' + g.toFixed(2) + '</text>';
 }).join('');
 var labels = sc.map(function (s, i) { return '<text x="' + (X(i) - 16).toFixed(1) + '" y="' + (H - 8) + '">' + esc(s.band) + '</text>'; }).join('');
 return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Size curve">' + grid + line('token_rate', '#f5b942') + line('mean_odds', '#2dd4bf') + labels +
  '<text x="' + L + '" y="10" fill="#f5b942">token rate</text><text x="' + (L + 80) + '" y="10" fill="#2dd4bf">mean survival odds</text></svg>';
}
function renderEvidence() {
 var V = M.value, O = M.odds, H = M.honesty;
 var gain = (1 - V.loo_miss / V.starter_loo) * 100;
 var vRows = ladRows(V.ladder, function (r) { return tdN('×' + r.loo.toFixed(2)) + tdN('×' + r.wf.toFixed(2)); });
 var oRows = ladRows(O.ladder, function (r) { return tdN(r.tfBrier.toFixed(3) + ' (' + pct(r.tfAcc, 0) + ')') + tdN(r.wfBrier.toFixed(3) + ' (' + pct(r.wfAcc, 0) + ')'); });
 var calRows = O.calibration.map(function (c) {
  return '<tr><td>' + pct(c.lo, 0) + '–' + pct(c.hi, 0) + '</td>' + tdN(c.n) + tdN(c.mean_pred === null ? '—' : pct(c.mean_pred)) + tdN(c.observed === null ? '—' : pct(c.observed)) + '</tr>';
 }).join('');
 function honRow(label, h) { return '<tr><td>' + label + '</td>' + tdN(pct(h.within3, 0)) + tdN(pct(h.inside2575, 0)) + tdN(pct(h.inside1090, 0)) + '</tr>'; }
 $('evidence').innerHTML =
  '<div class="grid2"><div><h3>Value model — typical miss</h3>' +
  '<p>Fitted on ' + V.n_fit + ' lane-2 peers: ln(cap/TVL) = ' + V.a.toFixed(3) + ' ± ' + V.se_a.toFixed(2) + ' + (' + V.b.toFixed(3) + ' ± ' + V.se_b.toFixed(2) + ')·ln(TVL/$100M) + category effect (×' + V.cat_effect_range[0].toFixed(2) + '–×' + V.cat_effect_range[1].toFixed(2) + '). At $100M: ×' + V.multiple_at_100m.toFixed(3) + '.</p>' +
  tbl('<th>Term, added in order</th>' + thN('Leave-one-out') + thN('Walk-forward') + '<th>Verdict</th>', vRows) +
  '<p><b>Blind starter check:</b> starter (fixed ×0.25 × growth × maturity) misses ×' + V.starter_loo.toFixed(2) + ' LOO / ×' + V.starter_wf.toFixed(2) + ' WF; fitted ×' + V.loo_miss.toFixed(2) + ' / ×' + V.wf_miss.toFixed(2) + ' — ' + gain.toFixed(0) + '% less LOO miss.</p></div>' +
  '<div><h3>Token odds — Brier</h3>' +
  '<p>Logistic on ' + O.n_peers + ' peers (' + O.n_token + ' record a token, base ' + pct(O.base_rate) + '). Logits: age +' + O.beta_age.toFixed(2) + ' ± ' + O.se_age.toFixed(2) + ', size +' + O.beta_size.toFixed(2) + ' ± ' + O.se_size.toFixed(2) + ', growth ' + O.beta_growth.toFixed(2) + ' ± ' + O.se_growth.toFixed(2) + '. Survival-conditional to ' + O.age_ref.toFixed(2) + ' yr.</p>' +
  tbl('<th>Term, added in order</th>' + thN('Ten-fold') + thN('Walk-forward') + '<th>Verdict</th>', oRows) +
  '<p>WF Brier ' + O.wf_brier.toFixed(3) + ' vs base ' + O.base_wf_brier.toFixed(3) + '; ' + pct(O.wf_acc, 0) + ' of later-listed peers called right.</p></div></div>' +
  '<div class="grid2"><div><h3>Odds calibration</h3><p>Mean predicted vs observed (unseen later-listed peers, WF test fold).</p>' +
  tbl('<th>Predicted bin</th>' + thN('Peers') + thN('Mean predicted') + thN('Observed'), calRows) +
  '<p>Calibration scores the walk-forward record-probability; board odds are survival odds from the same fit (still pre-token at the reference age), so they sit higher than the raw record rate.</p></div>' +
  '<div><h3>Size curve by TVL band</h3>' + sizeSvg() + '</div></div>' +
  '<h3>Range honesty</h3>' +
  tbl('<th>Test</th>' + thN('Within ×3') + thN('Inside P25–P75 (stated 50%)') + thN('Inside P10–P90 (stated 80%)'), honRow('Leave-one-out', H.loo) + honRow('Walk-forward', H.wf)) +
  '<p>Ranges: ' + V.boot_refits + ' seeded bootstrap refits. A term is kept only if it helps in both held-out tests; the noise control must not help.</p>';
}

$('snapLine').textContent = M.snapshot.source + ' · as of ' + M.snapshot.as_of + ' · ' + M.snapshot.n_protocols + ' protocols · watchlist ' + M.snapshot.watchlist + ' · floor ' + fmt$(M.snapshot.floor_usd) + ' · ' + M.version;
$('integrity').innerHTML = selfCheck();
$('lanes').innerHTML = '<div class="lanes">' + M.lanes.map(function (l) {
 return '<div class="lane"><div class="n">' + l.count + '</div><div class="t">Lane ' + l.lane + ' · ' + esc(l.name) + '</div><div class="r">' + esc(l.rule) + '</div><div class="f">TVL ' + fmt$(l.tvl_sum) + ' · figure sum ' + fmt$(l.figure_sum) + '</div></div>';
}).join('') + '</div>';
renderEvidence(); renderBoard(); renderDetail(state.slug);
$('search').addEventListener('input', function (e) { state.q = e.target.value.trim().toLowerCase(); renderBoard(); });
$('sortSel').addEventListener('change', function (e) { state.sort = e.target.value; renderBoard(); });
function chipGroup(id, key) {
 document.querySelectorAll('#' + id + ' .chip').forEach(function (b) {
  b.addEventListener('click', function () {
   state[key] = b.dataset[key];
   document.querySelectorAll('#' + id + ' .chip').forEach(function (x) { x.classList.toggle('on', x === b); });
   renderBoard();
  });
 });
}
chipGroup('scopeChips', 'scope');
chipGroup('verdictChips', 'verdict');
})();
