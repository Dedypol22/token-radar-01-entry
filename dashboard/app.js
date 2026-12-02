(function() {
  'use strict';
  
  const data = window.RADAR_DATA;
  if (!data) { console.error('RADAR_DATA not loaded'); return; }
  
  const { model, rows, calibration } = data;
  const state = {
    rows: [...rows],
    filteredRows: [...rows],
    sortKey: 'implied',
    sortDir: 'desc',
    search: '',
    categoryFilter: '',
    chainFilter: '',
    laneFilter: '',
    minTvlFilter: 0,
    selectedSlug: null
  };
  
  const categories = [...new Set(rows.map(r => r.category).filter(Boolean))].sort();
  const chains = [...new Set(rows.flatMap(r => r.chains))].sort();
  const lanes = [...new Set(rows.map(r => r.lane))].sort();
  
  function init() {
    populateFilters();
    applyUrlParams();
    renderIntegrityStrip();
    renderTable();
    attachEvents();
  }
  
  function populateFilters() {
    const catSel = document.getElementById('categoryFilter');
    const chainSel = document.getElementById('chainFilter');
    const laneSel = document.getElementById('laneFilter');
    
    categories.forEach(c => { const o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o); });
    chains.forEach(c => { const o = document.createElement('option'); o.value = c; o.textContent = c; chainSel.appendChild(o); });
    lanes.forEach(l => { const o = document.createElement('option'); o.value = l; o.textContent = l; laneSel.appendChild(o); });
  }
  
  function applyUrlParams() {
    const params = new URLSearchParams(window.location.search);
    if (params.has('view') && params.get('view') === 'detail' && params.has('slug')) {
      state.selectedSlug = params.get('slug');
      showDetail(state.selectedSlug);
    }
    if (params.has('q')) { state.search = params.get('q'); document.getElementById('searchInput').value = state.search; }
    if (params.has('category')) { state.categoryFilter = params.get('category'); document.getElementById('categoryFilter').value = state.categoryFilter; }
    if (params.has('chain')) { state.chainFilter = params.get('chain'); document.getElementById('chainFilter').value = state.chainFilter; }
    if (params.has('lane')) { state.laneFilter = params.get('lane'); document.getElementById('laneFilter').value = state.laneFilter; }
    if (params.has('minTvl')) { state.minTvlFilter = parseInt(params.get('minTvl'), 10); document.getElementById('minTvlFilter').value = state.minTvlFilter; }
    filterRows();
  }
  
  function updateUrl() {
    const params = new URLSearchParams();
    if (state.selectedSlug) { params.set('view', 'detail'); params.set('slug', state.selectedSlug); }
    else {
      if (state.search) params.set('q', state.search);
      if (state.categoryFilter) params.set('category', state.categoryFilter);
      if (state.chainFilter) params.set('chain', state.chainFilter);
      if (state.laneFilter) params.set('lane', state.laneFilter);
      if (state.minTvlFilter > 0) params.set('minTvl', state.minTvlFilter.toString());
    }
    const newUrl = `${window.location.pathname}${params.toString() ? '?' + params.toString() : ''}`;
    window.history.replaceState({}, '', newUrl);
  }
  
  function attachEvents() {
    document.getElementById('searchInput').addEventListener('input', e => { state.search = e.target.value.toLowerCase(); filterRows(); });
    document.getElementById('categoryFilter').addEventListener('change', e => { state.categoryFilter = e.target.value; filterRows(); });
    document.getElementById('chainFilter').addEventListener('change', e => { state.chainFilter = e.target.value; filterRows(); });
    document.getElementById('laneFilter').addEventListener('change', e => { state.laneFilter = e.target.value; filterRows(); });
    document.getElementById('minTvlFilter').addEventListener('input', e => { state.minTvlFilter = parseInt(e.target.value, 10) || 0; filterRows(); });
    document.getElementById('resetFilters').addEventListener('click', () => {
      state.search = ''; state.categoryFilter = ''; state.chainFilter = ''; state.laneFilter = ''; state.minTvlFilter = 0;
      document.getElementById('searchInput').value = '';
      document.getElementById('categoryFilter').value = '';
      document.getElementById('chainFilter').value = '';
      document.getElementById('laneFilter').value = '';
      document.getElementById('minTvlFilter').value = '';
      filterRows();
    });
    document.getElementById('backBtn').addEventListener('click', () => { state.selectedSlug = null; updateUrl(); showBoard(); });
    document.querySelectorAll('#boardTable th[data-sort]').forEach(th => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (state.sortKey === key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        else { state.sortKey = key; state.sortDir = key === 'implied' ? 'desc' : 'asc'; }
        sortRows();
        renderTable();
      });
    });
  }
  
  function filterRows() {
    state.filteredRows = state.rows.filter(r => {
      if (state.search && !r.name.toLowerCase().includes(state.search) && !r.slug.toLowerCase().includes(state.search)) return false;
      if (state.categoryFilter && r.category !== state.categoryFilter) return false;
      if (state.chainFilter && !r.chains.includes(state.chainFilter)) return false;
      if (state.laneFilter && r.lane !== state.laneFilter) return false;
      if (state.minTvlFilter > 0 && r.tvl_usd < state.minTvlFilter) return false;
      return true;
    });
    sortRows();
    renderTable();
    updateUrl();
  }
  
  function sortRows() {
    state.filteredRows.sort((a, b) => {
      let av, bv;
      switch (state.sortKey) {
        case 'rank': av = a.rank; bv = b.rank; break;
        case 'name': av = a.name; bv = b.name; break;
        case 'category': av = a.category || ''; bv = b.category || ''; break;
        case 'chains': av = a.chains.join(','); bv = b.chains.join(','); break;
        case 'tvl': av = a.tvl_usd; bv = b.tvl_usd; break;
        case 'change7d': av = a.change_7d ?? 0; bv = b.change_7d ?? 0; break;
        case 'age': av = a.age_days; bv = b.age_days; break;
        case 'odds': av = a.odds; bv = b.odds; break;
        case 'implied': default: av = a.implied_value_usd; bv = b.implied_value_usd; break;
      }
      if (av < bv) return state.sortDir === 'asc' ? -1 : 1;
      if (av > bv) return state.sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    updateSortIndicators();
  }
  
  function updateSortIndicators() {
    document.querySelectorAll('#boardTable th[data-sort]').forEach(th => {
      th.classList.remove('sorted-asc', 'sorted-desc');
      if (th.dataset.sort === state.sortKey) {
        th.classList.add(state.sortDir === 'asc' ? 'sorted-asc' : 'sorted-desc');
      }
    });
  }
  
  function fmtNum(n) { return n.toLocaleString(); }
  function fmtUsd(n) { return '$' + fmtNum(Math.round(n)); }
  function fmtPct(n) { return (n ?? 0).toFixed(2) + '%'; }
  
  function renderTable() {
    const tbody = document.getElementById('boardBody');
    tbody.innerHTML = '';
    
    state.filteredRows.forEach((row, idx) => {
      const tr = document.createElement('tr');
      tr.dataset.slug = row.slug;
      if (row.slug === state.selectedSlug) tr.classList.add('selected');
      tr.innerHTML = `
        <td>${row.rank}</td>
        <td><div class="protocol-name">${row.name}</div><div class="protocol-slug">${row.slug}</div></td>
        <td>${row.category || '—'}</td>
        <td class="chains">${row.chains.join(', ') || '—'}</td>
        <td class="tvl">${fmtUsd(row.tvl_usd)}</td>
        <td class="${(row.change_7d ?? 0) >= 0 ? 'change-pos' : 'change-neg'}">${fmtPct(row.change_7d)}</td>
        <td>${fmtNum(row.age_days)}</td>
        <td class="odds">${(row.odds * 100).toFixed(1)}%</td>
        <td class="implied">${fmtUsd(row.implied_value_usd)}</td>
      `;
      tr.addEventListener('click', () => { state.selectedSlug = row.slug; updateUrl(); showDetail(row.slug); });
      tbody.appendChild(tr);
    });
  }
  
  function showDetail(slug) {
    const row = state.rows.find(r => r.slug === slug);
    if (!row) return;
    
    document.getElementById('boardTable').style.display = 'none';
    document.querySelector('.controls').style.display = 'none';
    document.querySelector('.judge-note').style.display = 'none';
    document.getElementById('detailView').style.display = 'block';
    document.querySelector('#detailIntegrityStrip').innerHTML = document.getElementById('integrityStrip').innerHTML;
    
    const content = document.getElementById('detailContent');
    content.innerHTML = `
      <div class="detail-section">
        <h3>${row.name} (${row.slug})</h3>
        <dl class="detail-grid">
          <dt>Category</dt><dd>${row.category || '—'}</dd>
          <dt>Lane</dt><dd>${row.lane}</dd>
          <dt>Chains</dt><dd>${row.chains.join(', ') || '—'}</dd>
          <dt>TVL</dt><dd>${fmtUsd(row.tvl_usd)}</dd>
          <dt>7d Change</dt><dd class="${(row.change_7d ?? 0) >= 0 ? 'change-pos' : 'change-neg'}">${fmtPct(row.change_7d)}</dd>
          <dt>Age</dt><dd>${fmtNum(row.age_days)} days</dd>
          <dt>Token Odds</dt><dd>${(row.odds * 100).toFixed(1)}%</dd>
          <dt>Predicted Mcap</dt><dd>${fmtUsd(row.pred_mcap_usd)}</dd>
          <dt>Implied Value</dt><dd>${fmtUsd(row.implied_value_usd)}</dd>
        </dl>
      </div>
      <div class="detail-section">
        <h3>Model Breakdown</h3>
        <dl class="detail-grid">
          <dt>Intercept (a)</dt><dd>${row.breakdown.intercept.toFixed(4)}</dd>
          <dt>TVL term (b·ln TVL)</dt><dd>${row.breakdown.tvl_term.toFixed(4)}</dd>
          <dt>Growth term (c·growth)</dt><dd>${row.breakdown.growth_term.toFixed(4)}</dd>
          <dt>Category offset</dt><dd>${row.breakdown.category_offset.toFixed(4)}</dd>
          <dt>ln(pred_mcap)</dt><dd>${(row.breakdown.intercept + row.breakdown.tvl_term + row.breakdown.growth_term + row.breakdown.category_offset).toFixed(4)}</dd>
          <dt>pred_mcap = exp(ln)</dt><dd>${fmtUsd(row.pred_mcap_usd)}</dd>
          <dt>implied = pred_mcap × odds</dt><dd>${fmtUsd(row.pred_mcap_usd)} × ${row.odds.toFixed(3)} = ${fmtUsd(row.implied_value_usd)}</dd>
        </dl>
      </div>
      <div class="detail-section">
        <h3>Farm Steps</h3>
        <ul class="farm-steps">
          ${row.farm_steps.map((step, i) => `<li><strong>${i + 1}.</strong> ${step}</li>`).join('')}
        </ul>
      </div>
      <div class="detail-section methodology">
        <h3>Methodology & Disclaimer</h3>
        <p><strong>Value model:</strong> OLS fit of ln(mcap) = a + b·ln(TVL) + c·growth on token-bearing protocols (${model.n_fit} fit), with growth = clamp(change_7d ?? 0, -50, 200)/100. Category offsets are mean residuals shrunk by n/(n+5), capped ±0.5; categories with fewer than 3 protocols get 0. Age is excluded from regression but remains in the TVL × age token-odds bands, where odds rise with age in the peers' record (older cohorts launch more often); the odds term therefore favours long-running pre-token protocols.</p>
        <p><strong>Validation:</strong> Walk-forward (oldest 70% → newest 30%): R²=${model.r2_walkforward.toFixed(3)}, median |log error|=${model.mae_walkforward.toFixed(3)}. Leave-one-out: R²=${model.r2_loo.toFixed(3)}, median |log error|=${model.mae_loo.toFixed(3)}. Negative walk-forward R² means the newest-listed cohort reprices relative to older protocols, so this fit underperforms predicting its test-set mean.</p>
        ${model.term_tests ? `
        <p><strong>Term selection — every term tested held-out twice</strong> (walk-forward + leave-one-out, offsets refit on train only):</p>
        <table class="term-tests">
          <thead><tr><th>Variant</th><th>WF R²</th><th>WF med |log err|</th><th>LOO R²</th><th>LOO med |log err|</th><th>Verdict</th></tr></thead>
          <tbody>${model.term_tests.map(t => `<tr><td>${t.term}</td><td>${t.wf_r2.toFixed(3)}</td><td>${t.wf_med.toFixed(3)}</td><td>${t.loo_r2.toFixed(3)}</td><td>${t.loo_med.toFixed(3)}</td><td>${t.verdict}</td></tr>`).join('')}</tbody>
        </table>
        <p>ln(age) was dropped from the regression because it fails both held-out tests; age still acts through the TVL × age odds bands, where the peers' record shows odds rising with age.</p>` : ''}
        <p><strong>Board eligibility:</strong> All watchlist rows plus the highest-implied-value eligible non-watchlist pre-token protocols; non-watchlist exclusions follow the watchlist rules except TVL floor: Bridge/Canonical Bridge, Liquid Staking/Restaking, Restaked BTC, CEX, named exchange brands, wrapped/staked/staking names, and version-suffixed names.</p>
        <p><strong>Token odds:</strong> Per TVL/age band from peers' launch record: odds = (launched + 2·global_rate) / (total + 2), clamped [0.02, 0.95]. Global launch rate: ${(model.global_launch_rate * 100).toFixed(1)}%.</p>
        <p><strong>Implied value:</strong> round(pred_mcap × odds). This is this entry's own claim, not make.fun's.</p>
        <p><strong>Farm steps:</strong> Concrete, costed, timed actions parameterised by category and chains. Gas estimates: Ethereum $2–15/tx, L2s $0.10–1/tx, Solana $0.01/tx, BSC $0.20–1/tx, other EVM $0.10–2/tx.</p>
        <p><strong>Disclaimer:</strong> "Records no token" never "has no token". A protocol may have a token DefiLlama does not record.</p>
      </div>
    `;
  }
  
  function showBoard() {
    document.getElementById('boardTable').style.display = '';
    document.querySelector('.controls').style.display = '';
    document.querySelector('.judge-note').style.display = '';
    document.getElementById('detailView').style.display = 'none';
    renderTable();
  }
  
  function renderIntegrityStrip() {
    document.getElementById('fitSize').textContent = model.n_fit;
    document.getElementById('r2Wf').textContent = model.r2_walkforward.toFixed(3);
    document.getElementById('maeWf').textContent = model.mae_walkforward.toFixed(3);
    document.getElementById('r2Loo').textContent = model.r2_loo.toFixed(3);
    document.getElementById('maeLoo').textContent = model.mae_loo.toFixed(3);
    document.getElementById('nProtocols').textContent = model.n_protocols;
    document.getElementById('nWatchlist').textContent = state.rows.filter(r => r.is_watchlist).length;
    document.getElementById('watchlistTotal').textContent = model.watchlist;
    document.getElementById('boardExcluded').textContent = model.board_excluded_count;
    document.getElementById('globalRate').textContent = (model.global_launch_rate * 100).toFixed(1) + '%';
    
    const ageGroups = { '<1': [], '1-2': [], '2-4': [], '>=4': [] };
    for (const [key, val] of Object.entries(model.odds_table)) {
      const age = key.split('|')[1];
      if (ageGroups[age]) ageGroups[age].push(val);
    }
    const mean = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    const rise = mean(ageGroups['>=4']) > mean(ageGroups['<1']);
    document.getElementById('oddsRise').textContent = rise ? 'Yes' : 'No';
  }
  
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
