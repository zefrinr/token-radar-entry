/* Token Launch Radar — static dashboard. Renders window.RADAR (data.js, written
   by main.ts from the same model that produced board.json). No network, no
   framework: filters, sorting and the per-protocol detail drawer all run here,
   and the full view state lives in the URL hash so any view is linkable. */
(function () {
  'use strict';
  var R = window.RADAR;
  var app = document.getElementById('app');
  if (!R || !R.rows) {
    app.innerHTML = '<div class="wrap"><h1>Token Launch Radar</h1><p class="sub">No data.js found beside this page. Run <b>node main.ts</b> first; it writes the board data this page renders.</p></div>';
    return;
  }
  var rows = R.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  var maxVal = rows[0].implied_value_usd;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(v >= 1e8 ? 0 : 1) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(0) + 'k';
    return '$' + Math.round(v);
  }
  function pct(v) {
    if (v === null || v === undefined) return '<span class="flat">n/a</span>';
    var cls = v > 0.05 ? 'up' : v < -0.05 ? 'down' : 'flat';
    return '<span class="' + cls + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function age(r) {
    if (r.age_years === null) return 'unknown';
    if (r.age_years < 1) return Math.max(1, Math.round(r.age_years * 12)) + ' mo';
    return r.age_years.toFixed(1) + ' yr';
  }

  /* ---- state, mirrored into the hash ---- */
  var state = { q: '', cat: '', chain: '', tier: 'all', sort: 'value', min: 0, p: '' };
  function readHash() {
    var h = location.hash.replace(/^#/, '');
    h.split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i < 0) return;
      var k = kv.slice(0, i), v = decodeURIComponent(kv.slice(i + 1));
      if (k in state) state[k] = k === 'min' ? Number(v) || 0 : v;
    });
  }
  function writeHash() {
    var parts = [];
    ['q', 'cat', 'chain', 'tier', 'sort', 'min', 'p'].forEach(function (k) {
      var v = state[k];
      if (v === '' || v === 0 || (k === 'tier' && v === 'all') || (k === 'sort' && v === 'value')) return;
      parts.push(k + '=' + encodeURIComponent(v));
    });
    history.replaceState(null, '', parts.length ? '#' + parts.join('&') : location.pathname);
  }

  var cats = [], chains = [], seenC = {}, seenCh = {};
  rows.forEach(function (r) {
    if (!seenC[r.category]) { seenC[r.category] = 1; cats.push(r.category); }
    r.chains.forEach(function (c) { if (!seenCh[c]) { seenCh[c] = 1; chains.push(c); } });
  });
  cats.sort(); chains.sort();

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var out = rows.filter(function (r) {
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.min) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + r.category + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = {
      value: function (r) { return -r.implied_value_usd; },
      tvl: function (r) { return -r.tvl_usd; },
      growth: function (r) { return -(r.change_7d === null ? -999 : r.change_7d); },
      age: function (r) { return -(r.age_years === null ? -1 : r.age_years); },
      farm: function (r) { return -r.scores.farm; },
      ready: function (r) { return -r.scores.readiness; }
    }[state.sort] || function (r) { return r.rank; };
    return out.sort(function (a, b) { return key(a) - key(b) || a.rank - b.rank; });
  }

  function tag(r) {
    return r.tier === 'watchlist'
      ? '<span class="tag watch">Watchlist</span>'
      : '<span class="tag early">Early radar</span>';
  }

  function header() {
    var top = rows.slice(0, 3).map(function (r) {
      return '<button class="spotcard" data-open="' + esc(r.slug) + '">' +
        '<span class="rk">#' + r.rank + ' · ' + esc(r.category.toUpperCase()) + '</span>' +
        '<div class="nm">' + esc(r.name) + tag(r) + '</div>' +
        '<div class="meta">' + money(r.tvl_usd) + ' TVL · ' + r.chains.length + ' chain' + (r.chains.length > 1 ? 's' : '') +
        ' · ' + age(r) + ' with no token recorded · farm score ' + r.scores.farm + '/100</div>' +
        '<div class="val">' + money(r.implied_value_usd) + '</div>' +
        '<div class="why">implied launch value at ' + r.bridge.multiple.toFixed(2) + 'x TVL (' +
        esc(r.family.toLowerCase()) + ' comps, n=' + r.bridge.family_n + ')</div></button>';
    }).join('');
    var comps = R.comps.map(function (c) {
      return '<span class="comp">' + esc(c.family) + ' <b>' + c.used.toFixed(2) + 'x</b> used · median ' +
        c.median.toFixed(2) + 'x · IQR ' + c.p25.toFixed(2) + '–' + c.p75.toFixed(2) + ' · n=' + c.n + '</span>';
    }).join('');
    return '<header class="top"><div>' +
      '<div class="eyebrow">Pre-token radar · DefiLlama snapshot</div>' +
      '<h1>Token Launch <span class="grad">Radar</span></h1>' +
      '<p class="sub">Every protocol in the sealed snapshot that <b>records no token</b> — and is not a wrapped, staked or bridged product of one that trades — priced like the tokens that already do. Ranked by <b>implied launch value</b>, with a concrete farm plan for each.</p></div>' +
      '<div class="asof">snapshot as of<b>' + esc(R.as_of) + '</b>watchlist floor ' + money(R.floor_usd) + ' TVL</div></header>' +
      '<section class="stats">' +
      stat('Protocols scanned', R.scanned, 'in the sealed snapshot') +
      stat('Live-token comps', R.live_size, 'priced the model, set aside') +
      stat('On the board', rows.length, R.watchlist_size + ' watchlist + ' + R.early_size + ' early') +
      stat('Total implied value', money(R.total_implied_usd), 'if every one launched today') +
      stat('Median live multiple', R.global_median.toFixed(2) + 'x', 'mcap / TVL, winsorized') +
      stat('Top implied value', money(maxVal), esc(rows[0].name) + ', rank #1') +
      '</section>' +
      '<section class="spot" aria-label="Top three">' + top + '</section>' +
      '<section class="method"><h2>How the price is built — comps first, no hardcoded names</h2>' +
      '<p>Live-token protocols are separated out; their <b>mcap/TVL multiples</b> are pooled by economic family (winsorized 0.01–3.0x, median, shrunk to the global median when comps are few). Each pre-token protocol inherits its family multiple, adjusted for <b>7-day momentum</b>, <b>time with no token recorded</b>, <b>chain breadth</b> and <b>size decay</b>. Click a row for its valuation bridge + farm plan. “Records no token” is DefiLlama’s record, not proof none exists.</p>' +
      '<div class="comps">' + comps + '</div></section>';
  }
  function stat(k, v, d) {
    return '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="d">' + d + '</div></div>';
  }

  function controls() {
    function opts(list, cur, all) {
      return '<option value="">' + all + '</option>' + list.map(function (x) {
        return '<option' + (x === cur ? ' selected' : '') + ' value="' + esc(x) + '">' + esc(x) + '</option>';
      }).join('');
    }
    var tiers = [['all', 'All'], ['watchlist', 'Watchlist'], ['early', 'Early radar']].map(function (t) {
      return '<button data-tier="' + t[0] + '" aria-pressed="' + (state.tier === t[0]) + '">' + t[1] + '</button>';
    }).join('');
    var sorts = [['value', 'Implied value'], ['farm', 'Farm score'], ['ready', 'Readiness'], ['tvl', 'TVL'], ['growth', '7d growth'], ['age', 'Age, no token']]
      .map(function (s) { return '<option value="' + s[0] + '"' + (state.sort === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('');
    var mins = [[0, 'Any TVL'], [1e7, '≥ $10M'], [5e7, '≥ $50M'], [1e8, '≥ $100M'], [2.5e8, '≥ $250M']]
      .map(function (m) { return '<option value="' + m[0] + '"' + (state.min === m[0] ? ' selected' : '') + '>' + m[1] + '</option>'; }).join('');
    return '<div class="controls" role="search">' +
      '<label class="grow">Search<input id="q" type="search" placeholder="Protocol, category, chain…" value="' + esc(state.q) + '"></label>' +
      '<label>Tier<span class="seg">' + tiers + '</span></label>' +
      '<label>Category<select id="cat">' + opts(cats, state.cat, 'All categories') + '</select></label>' +
      '<label>Chain<select id="chain">' + opts(chains, state.chain, 'All chains') + '</select></label>' +
      '<label>Size<select id="min">' + mins + '</select></label>' +
      '<label>Sort by<select id="sort">' + sorts + '</select></label>' +
      '<span class="count" id="count"></span></div>';
  }

  function table(list) {
    if (!list.length) return '<div class="empty">No protocol matches those filters. Loosen the search, tier or size floor.</div>';
    var body = list.map(function (r) {
      var w = Math.max(2, Math.round(100 * Math.log10(r.implied_value_usd + 1) / Math.log10(maxVal + 1)));
      return '<tr tabindex="0" data-open="' + esc(r.slug) + '"' + (state.p === r.slug ? ' class="sel"' : '') +
        ' aria-label="Open ' + esc(r.name) + ' detail">' +
        '<td><span class="rank">#' + r.rank + '</span></td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' + tag(r) +
        '<div class="psub">' + esc(r.category) + ' · ' + esc(r.family) + '</div></td>' +
        '<td class="chips hide-m">' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
        '<td>' + money(r.tvl_usd) + '</td>' +
        '<td class="hide-s">' + pct(r.change_7d) + '</td>' +
        '<td class="hide-m">' + age(r) + '</td>' +
        '<td><span class="val">' + money(r.implied_value_usd) + '</span>' +
        '<div class="bar" aria-hidden="true"><i style="width:' + w + '%"></i></div></td>' +
        '<td class="hide-s">' + r.bridge.multiple.toFixed(2) + 'x</td>' +
        '<td><span class="score">' + r.scores.farm + '<small>farm</small></span></td>' +
        '<td class="hide-m"><span class="score">' + r.scores.readiness + '<small>ready</small></span></td>' +
        '<td class="hide-m"><span class="score">' + r.scores.confidence + '<small>conf.</small></span></td></tr>';
    }).join('');
    return '<table id="board"><thead><tr><th>Rank</th><th style="text-align:left">Protocol</th>' +
      '<th class="hide-m">Chains</th><th>TVL</th><th class="hide-s">7d</th><th class="hide-m">No token for</th>' +
      '<th>Implied value</th><th class="hide-s">Multiple</th><th>Farm</th><th class="hide-m">Ready</th><th class="hide-m">Conf.</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table>';
  }

  function bridgeRow(label, factor, note) {
    var dev = Math.max(-1, Math.min(1, (factor - 1) * 3));
    var left = dev < 0 ? 50 + dev * 50 : 50;
    var width = Math.abs(dev) * 50;
    return '<div class="brow"><span class="lab"><b>' + label + '</b> ' + note + '</span>' +
      '<span class="btrack"><i class="' + (dev < 0 ? 'neg' : '') + '" style="left:' + left + '%;width:' + Math.max(width, 2) + '%"></i></span>' +
      '<span class="fac">x' + factor.toFixed(3) + '</span></div>';
  }

  function detail(r) {
    var b = r.bridge;
    var steps = r.farm_steps.map(function (s, i) {
      return '<li data-n="' + (i + 1) + '">' + esc(s) + '</li>';
    }).join('');
    var raw = 'slug ' + r.slug + ' · category ' + r.category + ' · chains ' + r.chains.join(', ') +
      '\ntvl_usd ' + r.tvl_usd.toLocaleString('en-US') + ' · change_7d ' + (r.change_7d === null ? 'null' : r.change_7d + '%') +
      ' · listed_at ' + (r.listed_at || 'null') + '\ngecko_id null · symbol null · mcap_usd null (records no token)';
    return '<div class="scrim" data-close="1"></div><aside class="drawer" role="dialog" aria-label="' + esc(r.name) + ' detail">' +
      '<button class="close" data-close="1">Close ✕</button>' +
      '<div class="eyebrow">Rank #' + r.rank + ' of ' + rows.length + ' · ' + (r.tier === 'watchlist' ? 'Watchlist (≥ ' + money(R.floor_usd) + ' floor)' : 'Early radar (below floor / outside watchlist rule)') + '</div>' +
      '<h2>' + esc(r.name) + tag(r) + '</h2>' +
      '<div class="dmeta">' + esc(r.category) + ' · ' + esc(r.family) + ' family · ' + esc(r.chains.join(', ')) + '</div>' +
      '<div class="bigval">' + money(r.implied_value_usd) + '</div>' +
      '<div class="dmeta">implied launch value · ' + b.multiple.toFixed(2) + 'x its ' + money(r.tvl_usd) + ' TVL</div>' +
      '<div class="kv">' +
      '<div><div class="k">TVL</div><div class="v">' + money(r.tvl_usd) + '</div></div>' +
      '<div><div class="k">7-day TVL</div><div class="v">' + pct(r.change_7d) + '</div></div>' +
      '<div><div class="k">No token for</div><div class="v">' + age(r) + '</div></div>' +
      '<div><div class="k">Farm score</div><div class="v">' + r.scores.farm + '/100</div></div>' +
      '<div><div class="k">Launch readiness</div><div class="v">' + r.scores.readiness + '/100</div></div>' +
      '<div><div class="k">Model confidence</div><div class="v">' + r.scores.confidence + '/100</div></div></div>' +
      '<h3>Valuation bridge</h3><div class="bridge">' +
      '<div class="brow"><span class="lab"><b>Comps base</b> ' + money(r.tvl_usd) + ' TVL x ' + b.multiple.toFixed(3) +
      ' (' + esc(r.family.toLowerCase()) + ' median ' + (b.family_median === null ? 'n/a' : b.family_median.toFixed(2) + 'x') +
      ', n=' + b.family_n + (b.category_n >= 3 ? ', category n=' + b.category_n + ' blended' : '') + ', shrunk to global ' + R.global_median.toFixed(2) + 'x)</span>' +
      '<span></span><span class="fac">' + money(b.base_usd) + '</span></div>' +
      bridgeRow('Momentum', b.momentum, '7-day TVL ' + (r.change_7d === null ? 'unreported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + ', clamped ±30%') +
      bridgeRow('Age, no token', b.age, age(r) + ' since DefiLlama listing; peaks in the 1–3 yr pre-launch window') +
      bridgeRow('Chain breadth', b.breadth, r.chains.length + ' chain' + (r.chains.length > 1 ? 's' : '') + ' counted') +
      bridgeRow('Size decay', b.size_decay, 'large TVL launches at a lower multiple than small TVL') +
      '<div class="brow"><span class="lab"><b>Implied launch value</b></span><span></span>' +
      '<span class="fac">' + money(r.implied_value_usd) + '</span></div></div>' +
      '<h3>Farm plan — start on ' + esc(r.chain) + ', meaningful tier ' + money(r.ticket_usd) + '</h3>' +
      '<ol class="steps">' + steps + '</ol>' +
      '<div class="risk"><b>Watch out:</b> ' + esc(r.risk) + '. Farming is speculation on an unannounced token; never size beyond what a total loss would merely annoy.</div>' +
      '<h3>Snapshot record</h3><div class="raw">' + esc(raw) + '</div>' +
      '</aside>';
  }

  function render() {
    var list = filtered();
    app.innerHTML = '<div class="wrap">' + header() + controls() +
      '<main id="boardwrap">' + table(list) + '</main>' +
      '<footer>Method in one line: implied value = TVL x family mcap/TVL multiple (live-token comps, winsorized, shrunk) x momentum x age x breadth x size decay. ' +
      'Watchlist = the house rule at the ' + money(R.floor_usd) + ' floor; Early radar = clean pre-token protocols below the floor or outside that rule, found by re-applying the same wrapped/staked/bridged/versioned exclusions. ' +
      'Scores are model outputs from this snapshot only — farm = value, category farmability, age window and chain cost; readiness = age, size, breadth, momentum; confidence = comp depth and field completeness. Snapshot as of ' + esc(R.as_of) + '; figures do not update.</footer></div>' +
      (state.p && bySlug[state.p] ? detail(bySlug[state.p]) : '');
    app.setAttribute('aria-busy', 'false');
    var count = document.getElementById('count');
    if (count) count.innerHTML = '<b>' + list.length + '</b> of ' + rows.length + ' shown';
    bind();
    writeHash();
  }

  function bind() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () {
      state.q = q.value;
      var pos = q.selectionStart;
      render();
      var nq = document.getElementById('q');
      nq.focus(); nq.setSelectionRange(pos, pos);
    });
    ['cat', 'chain', 'sort'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('change', function () { state[id] = el.value; render(); });
    });
    var min = document.getElementById('min');
    if (min) min.addEventListener('change', function () { state.min = Number(min.value); render(); });
    app.querySelectorAll('[data-tier]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.tier = btn.getAttribute('data-tier'); render(); });
    });
    app.querySelectorAll('[data-open]').forEach(function (el) {
      el.addEventListener('click', function () { state.p = el.getAttribute('data-open'); render(); });
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.p = el.getAttribute('data-open'); render(); }
      });
    });
    app.querySelectorAll('[data-close]').forEach(function (el) {
      el.addEventListener('click', function () { state.p = ''; render(); });
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.p) { state.p = ''; render(); }
  });
  readHash();
  render();
})();
