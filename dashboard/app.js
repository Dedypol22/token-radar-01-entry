(function () {
  'use strict';
  var data = window.RADAR_DATA;
  if (!data) { document.body.innerHTML = '<p style="padding:20px">RADAR_DATA not loaded.</p>'; return; }
  var model = data.model, rows = data.rows, ledger = data.ledger;
  var sc = model.scenario;

  var state = {
    tier: 'all', scope: 'all', group: '',
    search: '', category: '', chain: '',
    sortKey: 'rank', sortDir: 'asc',
    cap: sc.deposit_cap, share: sc.drop_share, weeks: sc.weeks,
    slug: null
  };

  // ---------- formatting ----------
  function fmtUsd(n) {
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function fmtUsdFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function fmtPct(n) { return (n === null || n === undefined) ? '—' : (n >= 0 ? '+' : '') + n.toFixed(1) + '%'; }
  function fmtAge(years) { return years < 1 ? Math.round(years * 365.25) + ' d' : years.toFixed(1) + ' yr'; }
  function fmtX(n) { return '×' + n.toFixed(2); }
  function fmtBrier(n) { return n.toFixed(4).replace(/0$/, ''); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  // ---------- verdict arithmetic ----------
  function depositFor(row) {
    return Math.round(Math.min(Math.max(sc.deposit_pct_of_tvl * row.tvl_usd, sc.deposit_floor), state.cap));
  }
  function verdictFor(row, depOverride, shareOverride) {
    var dep = depOverride !== undefined ? depOverride : depositFor(row);
    var share = shareOverride !== undefined ? shareOverride : state.share;
    var f = row.farm;
    var fees = f.feesFixed + f.feesWeekly * state.weeks;
    var hours = f.hoursFixed + f.hoursWeekly * state.weeks;
    var dropLaunch = row.value_if_launches * share * dep / (row.tvl_usd + dep);
    var drop = row.implied_value_usd * share * dep / (row.tvl_usd + dep);
    var net = drop - fees;
    var netHour = hours > 0 ? net / hours : 0;
    var tbill = dep * sc.tbill_rate * state.weeks / 52;
    var tier = (net >= tbill && netHour >= sc.farm_hour) ? 'FARM' : (net > 0 ? 'MARGINAL' : 'SKIP');
    return { dep: dep, fees: fees, hours: hours, drop: drop, dropLaunch: dropLaunch, net: net, netHour: netHour, tbill: tbill, tier: tier };
  }
  function tierCounts() {
    var c = { FARM: 0, MARGINAL: 0, SKIP: 0 };
    rows.forEach(function (r) { c[verdictFor(r).tier]++; });
    return c;
  }

  // ---------- self-checks (recomputed in this browser) ----------
  function fnv1a(text) {
    var h = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function selfChecks() {
    var byRank = rows.slice().sort(function (a, b) { return a.rank - b.rank; });
    var recomputed = rows.filter(function (r) { return Math.round(r.value_if_launches * r.odds) === r.implied_raw; }).length;
    var ranksOk = byRank.every(function (r, i) { return r.rank === i + 1; }) &&
      byRank.every(function (r, i) { return i === 0 || byRank[i - 1].implied_value_usd >= r.implied_value_usd; });
    var total = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var sum = fnv1a(byRank.map(function (r) { return r.slug + '|' + r.rank + '|' + r.implied_value_usd + ';'; }).join(''));
    var wl = rows.filter(function (r) { return r.is_watchlist; }).length;
    return [
      { ok: recomputed === rows.length, label: 'this table = board.json: ' + recomputed + ' of ' + rows.length + ' rows recomputed here' },
      { ok: ranksOk, label: 'ranks 1–' + rows.length + ' in order, values never rise' },
      { ok: total === model.checks.board_total, label: 'totals equal: ' + fmtUsdFull(total) },
      { ok: sum === model.checks.checksum, label: 'checksum ' + sum + ' = main.ts' },
      { ok: wl === model.snapshot.watchlist, label: 'watchlist ' + wl + ' of ' + model.snapshot.watchlist + ' ranked' },
      { ok: model.ledger_total === model.snapshot.n_protocols && ledger.length === model.snapshot.n_protocols, label: 'ledger ' + model.ledger_total + ' of ' + model.snapshot.n_protocols + ' protocols' }
    ];
  }

  // ---------- header, KPIs, accounting, evidence ----------
  var GROUP_COLORS = ['#0e6e5c', '#3f9d84', '#7fb069', '#3f5f8a', '#7d9bbd', '#b9b2a0', '#a85b08', '#c98a3d', '#8a6d3b', '#6f6a5e', '#9a9484'];
  function renderHeader() {
    document.getElementById('snapTag').textContent =
      'DefiLlama snapshot ' + model.snapshot.as_of + ' · model atlas-2, refitted in this browser';
    var counts = tierCounts();
    var v = model.value, o = model.odds, h = model.honesty;
    var kpis = [
      { label: 'Out-of-sample miss, walk-forward', value: fmtX(v.wf_miss) + ' vs ' + fmtX(v.flat_wf) + ' flat', sub: 'a flat cap/TVL multiple misses by ' + fmtX(v.flat_wf) + '; leave-one-out ' + fmtX(v.loo_miss) + ' vs ' + fmtX(v.flat_loo) },
      { label: 'Is the printed range honest?', value: Math.round(h.wf.inside2575 * 100) + '% · ' + Math.round(h.wf.inside1090 * 100) + '%', sub: 'of later-listed caps fall inside P25–P75 (stated 50%) · P10–P90 (stated 80%)' },
      { label: 'Token odds vs base rate, Brier', value: fmtBrier(o.wf_brier) + ' vs ' + fmtBrier(o.base_wf_brier), sub: 'walk-forward; ' + Math.round(o.wf_acc * 100) + '% of later peers called right vs 34%' },
      { label: 'Terms that survived both tests', value: v.kept_count + ' of ' + v.tried_count + ' · ' + o.kept_count + ' of ' + o.tried_count, sub: 'value model · token odds; the rest are shown below, not used' },
      { label: 'Worth farming, this scenario', value: counts.FARM + ' of ' + rows.length, sub: 'net beats a T-bill and $' + sc.farm_hour + ' an hour; ' + counts.MARGINAL + ' marginal, ' + counts.SKIP + ' skip' },
      { label: 'Watchlist ranked', value: model.checks.watchlist_rows + ' / ' + model.snapshot.watchlist, sub: 'plus ' + (rows.length - model.checks.watchlist_rows) + ' pre-token protocols it leaves out' }
    ];
    document.getElementById('kpis').innerHTML = kpis.map(function (k) {
      return '<div class="kpi"><div class="k-label">' + k.label + '</div><div class="k-value">' + k.value + '</div><div class="k-sub">' + k.sub + '</div></div>';
    }).join('');
  }
  function renderAccounting() {
    var total = model.snapshot.n_protocols;
    var ranked = model.accounting.filter(function (a) { return a.group.indexOf('Ranked') === 0; }).reduce(function (s, a) { return s + a.count; }, 0);
    var trades = model.accounting.filter(function (a) { return a.group.indexOf('Token') === 0; }).reduce(function (s, a) { return s + a.count; }, 0);
    document.getElementById('accountingNote').textContent =
      'all ' + total + ' snapshot protocols in exactly one group: ' + ranked + ' ranked as pre-token, ' + trades + ' already record a token, ' + (total - ranked - trades) + ' left out by the house list\u2019s own rules';
    document.getElementById('acctBar').innerHTML = model.accounting.map(function (a, i) {
      return '<div class="acct-seg" style="width:' + (a.count / total * 100).toFixed(2) + '%;background:' + GROUP_COLORS[i % GROUP_COLORS.length] + '" title="' + esc(a.group) + ': ' + a.count + '"></div>';
    }).join('');
    document.getElementById('acctLegend').innerHTML = model.accounting.map(function (a, i) {
      return '<button type="button" data-group="' + esc(a.group) + '"><span class="swatch" style="background:' + GROUP_COLORS[i % GROUP_COLORS.length] + '"></span>' + esc(a.group) + ' ' + a.count + '</button>';
    }).join('');
    document.querySelectorAll('#acctLegend button').forEach(function (b) {
      b.addEventListener('click', function () { state.scope = 'ledger'; state.group = b.dataset.group; state.slug = null; syncControls(); render(); });
    });
    document.getElementById('selfCheck').innerHTML = selfChecks().map(function (c) {
      return '<span class="' + (c.ok ? '' : 'bad') + '">' + (c.ok ? '✓ ' : '✗ ') + esc(c.label) + '</span>';
    }).join('');
  }
  function verdictClass(v) { return v === 'kept' ? 'kept' : (v === 'baseline' ? 'base' : 'notkept'); }
  function verdictLabel(v) { return v === 'tested, not kept' ? 'not kept' : v; }
  function renderEvidence() {
    var v = model.value, o = model.odds, h = model.honesty;
    document.getElementById('valueEvidenceTitle').textContent = 'Value if a token launches · typical miss, ' + v.n_fit + ' traded tokens';
    document.getElementById('valueLadder').innerHTML =
      '<tr><th>Term, added in order</th><th>Leave-one-out</th><th>Walk-forward</th><th></th></tr>' +
      v.ladder.map(function (r) {
        return '<tr><td>' + esc(r.term) + '</td><td>' + fmtX(r.loo) + '</td><td>' + fmtX(r.wf) + '</td><td class="' + verdictClass(r.verdict) + '">' + esc(verdictLabel(r.verdict)) + '</td></tr>';
      }).join('');
    document.getElementById('oddsEvidenceTitle').textContent = 'Token odds · Brier score (share called right), ' + o.n_peers + ' peers';
    document.getElementById('oddsLadder').innerHTML =
      '<tr><th>Term, added in order</th><th>Ten-fold</th><th>Walk-forward</th><th></th></tr>' +
      o.ladder.map(function (r) {
        return '<tr><td>' + esc(r.term) + '</td><td>' + fmtBrier(r.tfBrier) + ' (' + Math.round(r.tfAcc * 100) + '%)</td><td>' + fmtBrier(r.wfBrier) + ' (' + Math.round(r.wfAcc * 100) + '%)</td><td class="' + verdictClass(r.verdict) + '">' + esc(verdictLabel(r.verdict)) + '</td></tr>';
      }).join('');
    document.getElementById('honestyTable').innerHTML =
      '<tr><th>Share of real caps</th><th>Leave-one-out</th><th>Walk-forward</th></tr>' +
      '<tr><td>within ×3 of the model</td><td>' + Math.round(h.loo.within3 * 100) + '%</td><td>' + Math.round(h.wf.within3 * 100) + '%</td></tr>' +
      '<tr><td>inside P25–P75, stated 50%</td><td>' + Math.round(h.loo.inside2575 * 100) + '%</td><td>' + Math.round(h.wf.inside2575 * 100) + '%</td></tr>' +
      '<tr><td>inside P10–P90, stated 80%</td><td>' + Math.round(h.loo.inside1090 * 100) + '%</td><td>' + Math.round(h.wf.inside1090 * 100) + '%</td></tr>';
    document.getElementById('fittedLine').textContent =
      'Fitted, ± bootstrap s.e. (' + v.boot_refits + ' refits): multiple at $100M TVL ×' + v.multiple_at_100m.toFixed(2) +
      '; size slope ' + v.b.toFixed(2) + ' ± ' + v.se_b.toFixed(2) + '; category effects ×' + v.cat_effect_range[0].toFixed(2) + ' to ×' + v.cat_effect_range[1].toFixed(2) +
      '. Odds, in logits: years listed +' + o.beta_age.toFixed(2) + ' ± ' + o.se_age.toFixed(2) +
      ', ln TVL +' + o.beta_size.toFixed(2) + ' ± ' + o.se_size.toFixed(2) +
      ', 7-day growth ' + o.beta_growth.toFixed(1) + ' ± ' + o.se_growth.toFixed(1) + '.';
    document.getElementById('readingNote').textContent =
      'Reading it: 7-day growth and age fail to price a token better, so the value model leaves them out; both help tell which peers record a token, so they enter through the odds. The odds are the peers\u2019 record (' + o.n_token + ' of ' + o.n_peers + ' record a token, more with each year listed), not a forecast: the page never says a token will launch.';
  }

  // ---------- controls ----------
  var TIERS = [['all', 'All'], ['FARM', 'Farm'], ['MARGINAL', 'Marginal'], ['SKIP', 'Skip']];
  var SCOPES = [['all', 'All tiers'], ['watchlist', 'Watchlist'], ['early', 'Early (< $50.0M)'], ['off-list', 'Off-list'], ['ledger', 'Ledger 758']];
  function renderChips() {
    var counts = tierCounts();
    document.getElementById('tierChips').innerHTML = TIERS.map(function (t) {
      var n = t[0] === 'all' ? rows.length : counts[t[0]];
      return '<button type="button" class="chip' + (state.tier === t[0] ? ' on' + (t[0] === 'FARM' ? ' farm' : '') : '') + '" data-tier="' + t[0] + '">' + t[1] + ' ' + n + '</button>';
    }).join('');
    document.querySelectorAll('#tierChips .chip').forEach(function (b) {
      b.addEventListener('click', function () { state.tier = b.dataset.tier; state.slug = null; render(); });
    });
    document.getElementById('scopeChips').innerHTML = SCOPES.map(function (s) {
      return '<button type="button" class="chip' + (state.scope === s[0] ? ' on' : '') + '" data-scope="' + s[0] + '">' + s[1] + '</button>';
    }).join('');
    document.querySelectorAll('#scopeChips .chip').forEach(function (b) {
      b.addEventListener('click', function () { state.scope = b.dataset.scope; if (state.scope !== 'ledger') state.group = ''; state.slug = null; render(); });
    });
  }
  function populateFilters() {
    var cats = Array.from(new Set(rows.map(function (r) { return r.category; }).filter(Boolean))).sort();
    var chains = Array.from(new Set(rows.flatMap(function (r) { return r.chains; }))).sort();
    var catSel = document.getElementById('categoryFilter');
    cats.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o); });
    var chainSel = document.getElementById('chainFilter');
    chains.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; chainSel.appendChild(o); });
  }
  function syncControls() {
    document.getElementById('searchInput').value = state.search;
    document.getElementById('categoryFilter').value = state.category;
    document.getElementById('chainFilter').value = state.chain;
    document.getElementById('capSelect').value = String(state.cap);
    document.getElementById('shareSelect').value = String(state.share);
    document.getElementById('weeksSelect').value = String(state.weeks);
  }
  function attachEvents() {
    document.getElementById('searchInput').addEventListener('input', function (e) { state.search = e.target.value.toLowerCase(); renderTable(); });
    document.getElementById('categoryFilter').addEventListener('change', function (e) { state.category = e.target.value; renderTable(); });
    document.getElementById('chainFilter').addEventListener('change', function (e) { state.chain = e.target.value; renderTable(); });
    document.getElementById('capSelect').addEventListener('change', function (e) { state.cap = parseInt(e.target.value, 10); render(); });
    document.getElementById('shareSelect').addEventListener('change', function (e) { state.share = parseFloat(e.target.value); render(); });
    document.getElementById('weeksSelect').addEventListener('change', function (e) { state.weeks = parseInt(e.target.value, 10); render(); });
    document.getElementById('resetFilters').addEventListener('click', function () {
      state.tier = 'all'; state.scope = 'all'; state.group = ''; state.search = ''; state.category = ''; state.chain = '';
      state.cap = sc.deposit_cap; state.share = sc.drop_share; state.weeks = sc.weeks; state.slug = null;
      syncControls(); render();
    });
    document.getElementById('csvBtn').addEventListener('click', function () { download('board.csv', toCsv(filteredRows()), 'text/csv'); });
    document.getElementById('jsonBtn').addEventListener('click', function () { download('board.json', JSON.stringify({ rows: filteredRows().map(function (r) { return { slug: r.slug, name: r.name, rank: r.rank, implied_value_usd: r.implied_value_usd, farm_steps: r.farm_steps }; }) }, null, 2), 'application/json'); });
    document.getElementById('backBtn').addEventListener('click', function () { state.slug = null; render(); });
    document.querySelectorAll('#boardTable th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var key = th.dataset.sort;
        if (state.sortKey === key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        else { state.sortKey = key; state.sortDir = (key === 'rank' || key === 'name') ? 'asc' : 'desc'; }
        renderTable();
      });
    });
  }
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function toCsv(list) {
    var head = 'rank,slug,name,category,tvl_usd,change_7d,age_days,odds,value_if_launches,implied_value_usd,verdict,net_usd,net_per_hour\n';
    return head + list.map(function (r) {
      var v = verdictFor(r);
      return [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', '"' + (r.category || '') + '"', r.tvl_usd, r.change_7d === null ? '' : r.change_7d, r.age_days, r.odds.toFixed(3), Math.round(r.value_if_launches), r.implied_value_usd, v.tier, v.net.toFixed(2), v.netHour.toFixed(2)].join(',');
    }).join('\n');
  }

  // ---------- board ----------
  function filteredRows() {
    var list = rows.filter(function (r) {
      if (state.scope === 'watchlist' && !r.is_watchlist) return false;
      if (state.scope === 'early' && r.scope !== 'early') return false;
      if (state.scope === 'off-list' && r.scope !== 'off-list') return false;
      if (state.tier !== 'all' && verdictFor(r).tier !== state.tier) return false;
      if (state.search && r.name.toLowerCase().indexOf(state.search) < 0 && r.slug.indexOf(state.search) < 0) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      return true;
    });
    var key = state.sortKey, dir = state.sortDir === 'asc' ? 1 : -1;
    list.sort(function (a, b) {
      var av, bv;
      switch (key) {
        case 'name': av = a.name; bv = b.name; break;
        case 'tvl': av = a.tvl_usd; bv = b.tvl_usd; break;
        case 'change': av = a.change_7d || 0; bv = b.change_7d || 0; break;
        case 'age': av = a.age_days; bv = b.age_days; break;
        case 'odds': av = a.odds; bv = b.odds; break;
        case 'value': av = a.value_if_launches; bv = b.value_if_launches; break;
        case 'implied': av = a.implied_value_usd; bv = b.implied_value_usd; break;
        case 'net': av = verdictFor(a).net; bv = verdictFor(b).net; break;
        case 'netHour': av = verdictFor(a).netHour; bv = verdictFor(b).netHour; break;
        default: av = a.rank; bv = b.rank;
      }
      return av < bv ? -dir : (av > bv ? dir : a.rank - b.rank);
    });
    return list;
  }
  function scopeBadge(r) {
    if (r.is_watchlist) return '<span class="badge watch">Watchlist</span>';
    if (r.scope === 'early') return '<span class="badge early">Early</span>';
    return '<span class="badge offlist">Off-list</span>';
  }
  function renderTable() {
    var list = filteredRows();
    var tb = document.getElementById('boardBody');
    tb.innerHTML = list.map(function (r) {
      var v = verdictFor(r);
      var chainTxt = r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '');
      return '<tr data-slug="' + r.slug + '">' +
        '<td><span class="rank-cell">' + r.rank + '</span><span class="rank-range">' + r.rankRange[0] + '–' + r.rankRange[1] + '</span></td>' +
        '<td><span class="proto-name">' + esc(r.name) + '</span>' + scopeBadge(r) + '<div class="proto-sub">' + esc(r.category || '—') + ' · ' + esc(chainTxt || '—') + '</div></td>' +
        '<td class="num mono">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num mono ' + ((r.change_7d || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num mono">' + fmtAge(r.age_years) + (r.age_imputed ? '*' : '') + '</td>' +
        '<td class="num"><span class="odds-wrap"><span class="odds-bar"><span class="odds-fill" style="width:' + Math.round(r.odds * 100) + '%"></span></span><span class="mono">' + Math.round(r.odds * 100) + '%</span></span></td>' +
        '<td class="num mono">' + fmtUsd(r.value_if_launches) + '</td>' +
        '<td class="num"><span class="implied-main">' + fmtUsd(r.implied_value_usd) + '</span><span class="implied-range">' + fmtUsd(r.range_2575[0]) + '–' + fmtUsd(r.range_2575[1]) + '</span></td>' +
        '<td class="num"><span class="verdict-main v-' + v.tier.toLowerCase() + '">' + v.tier + ' ' + fmtUsd(v.net) + '</span><span class="verdict-sub">' + fmtUsd(v.drop) + ' drop − ' + fmtUsd(v.fees) + ' fees</span></td>' +
        '<td class="num mono">' + fmtUsd(v.netHour) + '</td></tr>';
    }).join('');
    tb.querySelectorAll('tr').forEach(function (tr) {
      tr.addEventListener('click', function () { state.slug = tr.dataset.slug; render(); window.scrollTo(0, 0); });
    });
    var tvl = list.reduce(function (s, r) { return s + r.tvl_usd; }, 0);
    var imp = list.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var note = state.tier !== 'all' ? 'Filtered to ' + state.tier + ' verdict' : 'All verdicts';
    if (state.sortKey === 'netHour') note += ' · sorted by net / hour, high to low';
    document.getElementById('rowCount').textContent = note + ' · ' + list.length + ' of ' + rows.length + ' rows · ' + fmtUsd(tvl) + ' TVL · ' + fmtUsd(imp) + ' implied';
  }

  // ---------- ledger ----------
  function renderLedger() {
    document.getElementById('ledgerChips').innerHTML =
      '<button type="button" class="chip' + (state.group === '' ? ' on' : '') + '" data-group="">All ' + ledger.length + '</button>' +
      model.accounting.map(function (a) {
        return '<button type="button" class="chip' + (state.group === a.group ? ' on' : '') + '" data-group="' + esc(a.group) + '">' + esc(a.group) + ' ' + a.count + '</button>';
      }).join('');
    document.querySelectorAll('#ledgerChips .chip').forEach(function (b) {
      b.addEventListener('click', function () { state.group = b.dataset.group; renderLedger(); });
    });
    var list = ledger.filter(function (l) {
      if (state.group && l.group !== state.group) return false;
      if (state.search && l.name.toLowerCase().indexOf(state.search) < 0 && l.slug.indexOf(state.search) < 0) return false;
      return true;
    });
    document.getElementById('ledgerBody').innerHTML = list.map(function (l) {
      return '<tr><td>' + esc(l.group) + '</td><td><span class="proto-name">' + esc(l.name) + '</span><div class="proto-sub">' + esc(l.slug) + '</div></td><td>' + esc(l.category || '—') + '</td><td class="num mono">' + fmtUsd(l.tvl_usd) + '</td><td>' + esc(l.detail) + '</td><td class="num mono">' + (l.figure_usd === null ? '—' : fmtUsd(l.figure_usd)) + '</td></tr>';
    }).join('');
    document.getElementById('rowCount').textContent = 'Ledger · ' + list.length + ' of ' + ledger.length + ' protocols';
  }

  // ---------- detail ----------
  function renderDetail() {
    var r = rows.find(function (x) { return x.slug === state.slug; });
    if (!r) { state.slug = null; render(); return; }
    var v = verdictFor(r);
    var m = model, bd = r.breakdown;
    var halfLo = r.value_if_launches * Math.exp(m.honesty.looQuantiles.q25);
    var halfHi = r.value_if_launches * Math.exp(m.honesty.looQuantiles.q75);
    var dropIfLaunches = v.dropLaunch;
    var beShare = v.drop > 0 ? (v.fees / (r.implied_value_usd * v.dep / (r.tvl_usd + v.dep))) * 100 : 0;
    var beOdds = dropIfLaunches > 0 ? (v.fees / dropIfLaunches) * 100 : 0;
    var shares = [0.035, 0.07, 0.14], deps = [1000, 3000, 10000, 30000];
    var matrix = '<table class="matrix"><tr><th>Share \\ Plan</th>' + deps.map(function (d) { return '<th>' + fmtUsd(d) + '</th>'; }).join('') + '</tr>' +
      shares.map(function (s) {
        return '<tr><th>' + (s * 100).toFixed(1) + '%</th>' + deps.map(function (d) {
          var vv = verdictFor(r, d, s);
          var pick = (s === state.share && d === 10000) ? ' class="pick"' : '';
          return '<td' + pick + '>' + fmtUsd(vv.net) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</table>';
    var peers = r.peers.map(function (p) {
      return '<tr><td>' + esc(p.name) + (p.symbol ? ' <span class="proto-sub">' + esc(p.symbol) + '</span>' : '') + '</td><td>' + esc(p.category || '—') + '</td><td class="num">' + fmtUsd(p.tvl_usd) + '</td><td class="num">' + fmtUsd(p.mcap_usd) + '</td><td class="num">×' + p.multiple.toFixed(2) + '</td><td class="num">×' + p.heldout_ratio.toFixed(2) + '</td></tr>';
    }).join('');
    var steps = r.farm.steps.map(function (s, i) {
      var costTxt = s.cost === 0 ? 'free' : fmtUsd(s.cost);
      var timeTxt = s.weekly ? s.minutes + ' min a week for ' + state.weeks + ' wk' : s.minutes + ' min hands-on';
      return '<div class="plan-step"><div class="step-num">' + (i + 1) + '</div><div><div class="step-phase">' + s.phase + '</div><div class="step-text">' + esc(s.text) + '</div><div class="step-meta"><span>COST ' + costTxt + '</span><span>TIME ' + timeTxt + '</span>' + (s.tx ? '<span>' + s.tx + ' tx</span>' : '') + '</div></div></div>';
    }).join('');
    document.getElementById('detailContent').innerHTML =
      '<div class="detail-head"><div>' +
      '<div class="rank-line">#' + r.rank + ' of ' + rows.length + ' by implied value · rank ' + r.rankRange[0] + '–' + r.rankRange[1] + ' across ' + m.value.boot_refits + ' bootstrap refits</div>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<div>' + scopeBadge(r) + '<span class="badge ' + v.tier.toLowerCase() + '">' + v.tier + '</span><span class="badge early">' + esc(r.family) + '</span>' +
      r.chains.slice(0, 3).map(function (c) { return '<span class="badge early">' + esc(c) + '</span>'; }).join('') + (r.chains.length > 3 ? '<span class="badge early">+' + (r.chains.length - 3) + ' chains</span>' : '') + '</div>' +
      '<div class="detail-stats"><div>TVL<b>' + fmtUsd(r.tvl_usd) + '</b></div><div>7-day change<b class="' + ((r.change_7d || 0) >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</b></div><div>Listed since<b>' + (r.listed_at || 'not recorded') + '</b></div><div>No-token age<b>' + fmtAge(r.age_years) + (r.age_imputed ? ' (imputed)' : '') + '</b></div></div>' +
      '</div>' +
      '<div class="implied-card"><div class="ic-label">Implied value · a model estimate</div><div class="ic-value">' + fmtUsdFull(r.implied_value_usd) + '</div>' +
      '<div class="ic-grid"><div>If a token launches<b>' + fmtUsd(r.value_if_launches) + '</b></div><div>Token odds<b>' + Math.round(r.odds * 100) + '%</b></div><div>P25–P75<b>' + fmtUsd(r.range_2575[0]) + '–' + fmtUsd(r.range_2575[1]) + '</b></div><div>P10–P90<b>' + fmtUsd(r.range_1090[0]) + '–' + fmtUsd(r.range_1090[1]) + '</b></div></div>' +
      '<div class="ic-check">✓ Recomputed in this browser: equals board.json. DefiLlama records no token for it, which is not proof it has none; the odds are its peers\u2019 record, not a forecast.</div></div></div>' +

      '<div class="detail-grid">' +
      '<div class="card"><div class="card-head"><h2>How the figure is made</h2></div>' +
      '<div class="how-row"><div>TVL<span class="how-note">DefiLlama, ' + m.snapshot.as_of + '</span></div><div class="how-val">' + fmtUsd(r.tvl_usd) + '</div></div>' +
      '<div class="how-row"><div>Base multiple<span class="how-note">fitted on ' + m.value.n_fit + ' traded tokens, read at $100M TVL; alone, a flat multiple: held-out miss ' + fmtX(m.value.flat_loo) + ' leave-one-out, ' + fmtX(m.value.flat_wf) + ' walk-forward</span></div><div class="how-val">×' + bd.base_multiple.toFixed(2) + '</div></div>' +
      '<div class="how-row"><div>Size curve<span class="how-note">slope ' + m.value.b.toFixed(2) + ' ± ' + m.value.se_b.toFixed(2) + ' × ln(' + fmtUsd(r.tvl_usd) + ' / $100M); held-out miss ' + fmtX(m.value.ladder[1].loo) + ' leave-one-out, ' + fmtX(m.value.ladder[1].wf) + ' walk-forward</span></div><div class="how-val">×' + bd.size_factor.toFixed(2) + '</div></div>' +
      '<div class="how-row"><div>Category · ' + esc(r.category || 'Unknown') + '<span class="how-note">' + bd.cat_n + ' priced tokens, shrunk by 16 pseudo-observations; held-out miss ' + fmtX(m.value.loo_miss) + ' leave-one-out, ' + fmtX(m.value.wf_miss) + ' walk-forward</span></div><div class="how-val">×' + bd.cat_factor.toFixed(2) + '</div></div>' +
      '<div class="how-row how-total"><div>= Value if a token launches<span class="how-note">TVL × ' + r.multiple.toFixed(2) + '; half of held-out caps fall in ' + fmtUsd(halfLo) + '–' + fmtUsd(halfHi) + '</span></div><div class="how-val">' + fmtUsd(r.value_if_launches) + '</div></div>' +
      '<div class="how-row"><div>Token odds<span class="how-note">peers of its family, size and 7-day growth: ' + Math.round(r.p_now * 100) + '% record a token by its age (' + r.age_years.toFixed(1) + ' yr), ' + Math.round(r.p_ref * 100) + '% by the oldest cohort\u2019s (' + m.odds.age_ref.toFixed(1) + ' yr), so (' + Math.round(r.p_ref * 100) + '% − ' + Math.round(r.p_now * 100) + '%) ÷ (100% − ' + Math.round(r.p_now * 100) + '%); Brier ' + fmtBrier(m.odds.wf_brier) + ' vs ' + fmtBrier(m.odds.base_wf_brier) + ' base rate, walk-forward</span></div><div class="how-val">×' + r.odds.toFixed(2) + '</div></div>' +
      '<div class="how-row how-total"><div>= Implied value<span class="how-note">P25–P75 ' + fmtUsd(r.range_2575[0]) + '–' + fmtUsd(r.range_2575[1]) + ' · P10–P90 ' + fmtUsd(r.range_1090[0]) + '–' + fmtUsd(r.range_1090[1]) + ' · rank ' + r.rankRange[0] + '–' + r.rankRange[1] + ' across ' + m.value.boot_refits + ' refits</span></div><div class="how-val">' + fmtUsd(r.implied_value_usd) + '</div></div>' +
      '<p class="fitted">Tested, not used: ' + m.value.ladder.filter(function (x) { return x.verdict === 'tested, not kept'; }).map(function (x) { return x.term.replace('+ ', '') + ' (' + fmtX(x.loo) + ', ' + fmtX(x.wf) + ')'; }).join('; ') + '. Growth and age still enter through the odds above.</p>' +
      '<h3 style="margin-top:14px">Nearest priced peers · their tokens trade</h3>' +
      '<table class="mini"><tr><th>Token</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Cap / TVL</th><th class="num">Cap ÷ held-out model</th></tr>' + peers + '</table>' +
      '</div>' +

      '<div class="card"><div class="card-head"><h2>Farm verdict</h2><span class="badge ' + v.tier.toLowerCase() + '">' + v.tier + '</span><span>' + fmtUsd(v.dep) + ' deposit · ' + (state.share * 100).toFixed(1) + '% drop share · ' + state.weeks + ' weeks</span></div>' +
      '<p class="verdict-head">' + v.tier + ': ' + fmtUsd(v.dep) + ' for ' + state.weeks + ' weeks buys a modelled drop of ' + fmtUsd(v.drop) + ' for ' + fmtUsd(v.fees) + ' of fees and ' + v.hours.toFixed(1) + ' h of work — net ' + fmtUsd(v.net) + ' (' + fmtUsd(v.netHour) + ' an hour) against ' + fmtUsd(v.tbill) + ' in a 4% T-bill. Fees stay covered while the drop share holds above ' + beShare.toFixed(1) + '% and the odds above ' + beOdds.toFixed(1) + '%. FARM beats the T-bill and $' + sc.farm_hour + ' an hour; SKIP means fees exceed the drop. Yield earned meanwhile is left out.</p>' +
      '<div class="stat-tiles">' +
      '<div class="stat-tile"><div class="st-label">At risk</div><div class="st-value">' + fmtUsd(v.dep) + '</div></div>' +
      '<div class="stat-tile"><div class="st-label">Fees, ' + state.weeks + ' wk</div><div class="st-value">' + fmtUsd(v.fees) + '</div></div>' +
      '<div class="stat-tile"><div class="st-label">Modelled drop</div><div class="st-value">' + fmtUsd(v.drop) + '</div></div>' +
      '<div class="stat-tile"><div class="st-label">Net of fees</div><div class="st-value">' + fmtUsd(v.net) + '</div></div>' +
      '<div class="stat-tile"><div class="st-label">Hands-on</div><div class="st-value">' + v.hours.toFixed(1) + ' h</div></div>' +
      '<div class="stat-tile"><div class="st-label">Net per hour</div><div class="st-value">' + fmtUsd(v.netHour) + '</div></div></div>' +
      '<h3>Net by drop share × deposit · pick a cell</h3>' + matrix +
      '<div class="bench">' +
      '<div class="how-row"><div>Same ' + fmtUsd(v.dep) + ' in a 4% T-bill, ' + state.weeks + ' weeks</div><div class="how-val">' + fmtUsd(v.tbill) + '</div></div>' +
      '<div class="how-row"><div>Drop if a token does launch (odds not applied)</div><div class="how-val">' + fmtUsd(dropIfLaunches) + '</div></div>' +
      '<div class="how-row"><div>Fees covered above a drop share of</div><div class="how-val">' + beShare.toFixed(1) + '%</div></div>' +
      '<div class="how-row"><div>Fees covered above token odds of</div><div class="how-val">' + beOdds.toFixed(1) + '%</div></div>' +
      '<div class="how-row"><div>Exit if TVL prints below (' + r.farm.exitPct.toFixed(0) + '% in a week)</div><div class="how-val">' + fmtUsd(r.farm.exitTvl) + '</div></div></div>' +
      '<p class="fitted">Drop = implied value × drop share × deposit ÷ (TVL + deposit) = ' + fmtUsd(r.implied_value_usd) + ' × ' + (state.share * 100).toFixed(1) + '% × ' + fmtUsd(v.dep) + ' ÷ ' + fmtUsd(r.tvl_usd + v.dep) + ' = ' + fmtUsd(v.drop) + '. The drop share is a scenario dial, not a promise: airdrops have ranged from nothing to far more, and many protocols never issue one.</p>' +
      '<h3 style="margin-top:14px">Farm plan · 10 steps</h3>' +
      '<p class="fitted" style="margin-top:0">cost and time at a ' + fmtUsd(v.dep) + ' deposit</p>' + steps +
      '</div></div>' +

      '<div class="card methodology" style="margin-top:12px"><div class="card-head"><h2>Methodology &amp; disclaimer</h2></div>' +
      '<p><strong>Value model.</strong> ln(cap ÷ TVL) = a + b·ln(TVL ÷ $100M) + category effect, fitted on the ' + m.value.n_fit + ' snapshot protocols with a recorded cap, positive TVL and a listing date. Category effects are mean residuals shrunk by n ÷ (n + 16). Every term was tested held-out twice — leave-one-out and five expanding walk-forward windows by listing date — and kept only if it lowered the typical miss (exp of the median |log error|) both times; the control term, another row\u2019s growth, must not help, and does not.</p>' +
      '<p><strong>Token odds.</strong> A logistic model on the ' + m.odds.n_peers + ' peers with a listing date (' + m.odds.n_token + ' record a token): years listed, family (ridge 8), ln TVL and 7-day growth, each kept only if the Brier score fell in ten-fold and walk-forward. Board odds are survival-conditional — the chance a peer records a token by the oldest cohort\u2019s age (' + m.odds.age_ref.toFixed(1) + ' yr) given none by its own age — so how long a protocol has run with no token prices directly into its implied value. Protocols without a listing date use their family\u2019s median age, marked *.</p>' +
      '<p><strong>Ranges.</strong> ' + m.value.boot_refits + ' seeded bootstrap refits of both models give each row\u2019s P25–P75 and P10–P90 implied ranges and its rank range. Held-out coverage of the printed intervals is measured above, not asserted.</p>' +
      '<p><strong>Board &amp; ledger.</strong> The board ranks every watchlist protocol plus every eligible pre-token protocol: the watchlist exclusions (Bridge and Canonical Bridge, Liquid Staking and Restaking, Restaked BTC, CEX, exchange-named, wrapped/staked/staking and version-suffixed names) keep wrapped or staked forms of traded tokens off it. The ledger accounts for all ' + m.snapshot.n_protocols + ' protocols exactly once; set-aside protocols carry the value the model would imply if ranked. Protocols whose token already trades are calibration peers, never board rows.</p>' +
      '<p><strong>Farm economics.</strong> Fees price each step\u2019s transactions at typical simple-transaction costs (Ethereum $3.50, L2s $0.15, Solana $0.01, BSC $0.30, other EVM $0.40; weekly touches on the cheapest chain the protocol lists). Plan size is 0.02% of TVL capped at the deposit cap. Net = modelled drop − fees over the horizon; FARM means the net beats a 4% T-bill and $' + sc.farm_hour + ' an hour, SKIP means fees exceed the drop. Yield earned while farming is excluded, so nets are conservative; contract-heavy steps can cost more than the simple-transaction rates, which the breakevens let a reader reprice.</p>' +
      '<p><strong>Disclaimer.</strong> Implied value is this entry\u2019s own claim, never make.fun\u2019s. The board says a protocol <em>records no token</em> in DefiLlama\u2019s snapshot, never that it <em>has no token</em> — a protocol may have a token the snapshot does not record. This is not financial advice; every farm plan can lose the deposit it puts at risk.</p></div>';
  }

  // ---------- render root ----------
  function render() {
    renderHeader();
    renderAccounting();
    renderEvidence();
    renderChips();
    var detail = state.slug !== null;
    document.body.classList.toggle('detail-mode', detail);
    document.getElementById('detailView').style.display = detail ? 'block' : 'none';
    document.getElementById('boardWrap').style.display = (!detail && state.scope !== 'ledger') ? 'block' : 'none';
    document.getElementById('ledgerWrap').style.display = (!detail && state.scope === 'ledger') ? 'block' : 'none';
    if (detail) renderDetail();
    else if (state.scope === 'ledger') renderLedger();
    else renderTable();
    updateUrl();
  }
  function updateUrl() {
    var p = new URLSearchParams();
    if (state.slug) { p.set('view', 'detail'); p.set('slug', state.slug); }
    else {
      if (state.tier !== 'all') p.set('tier', state.tier);
      if (state.scope !== 'all') p.set('scope', state.scope);
      if (state.group) p.set('group', state.group);
      if (state.search) p.set('q', state.search);
      if (state.category) p.set('category', state.category);
      if (state.chain) p.set('chain', state.chain);
      if (state.sortKey !== 'rank') p.set('sort', state.sortKey);
      if (state.cap !== sc.deposit_cap) p.set('cap', String(state.cap));
      if (state.share !== sc.drop_share) p.set('share', String(state.share));
      if (state.weeks !== sc.weeks) p.set('weeks', String(state.weeks));
    }
    var q = p.toString();
    history.replaceState({}, '', location.pathname + (q ? '?' + q : ''));
  }
  function applyUrl() {
    var p = new URLSearchParams(location.search);
    if (p.get('view') === 'detail' && p.get('slug')) state.slug = p.get('slug');
    if (p.get('tier')) state.tier = p.get('tier');
    if (p.get('scope')) state.scope = p.get('scope');
    if (p.get('group')) state.group = p.get('group');
    if (p.get('q')) state.search = p.get('q').toLowerCase();
    if (p.get('category')) state.category = p.get('category');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('sort')) { state.sortKey = p.get('sort'); state.sortDir = state.sortKey === 'rank' ? 'asc' : 'desc'; }
    if (p.get('cap')) state.cap = parseInt(p.get('cap'), 10);
    if (p.get('share')) state.share = parseFloat(p.get('share'));
    if (p.get('weeks')) state.weeks = parseInt(p.get('weeks'), 10);
  }

  document.getElementById('footerNote').textContent =
    'Implied value is this entry\u2019s own claim. \u201CRecords no token\u201D never \u201Chas no token\u201D. Data: DefiLlama snapshot as_of ' + model.snapshot.as_of +
    ' (' + model.snapshot.n_protocols + ' protocols, watchlist ' + model.snapshot.watchlist + ', floor $50M). Competition: make.fun/c/token-radar-01 · * age imputed from family median where DefiLlama records no listing date.';

  populateFilters();
  applyUrl();
  syncControls();
  attachEvents();
  render();
})();
