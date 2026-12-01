// "Stress test" panel: 500 possible years across two islands, rendered inside the existing ETHOS modal.
import * as MC from './montecarlo.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = { original: '#ffb347', replace: '#b49cff', rebuilt: '#3df0a0', resilient: '#3df0ff' };
const AGENT_NAMES = { procurement: 'Procurement', humanrights: 'Human Rights', environment: 'Environment', compliance: 'Compliance', investigation: 'Investigation', resilience: 'Resilience' };
const STANCE = { support: '✓', conditional: '◐', object: '✕' };

function islandsSVG() {
  return `<svg viewBox="0 0 640 210" class="mc-map" role="img" aria-label="Two islands sharing one cobalt corridor">
    <defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L10,5L0,10z" fill="#3df0ff"/></marker></defs>
    <ellipse cx="510" cy="55" rx="105" ry="42" fill="#13283a" stroke="#3df0ff" stroke-opacity=".5"/>
    <text x="510" y="48" text-anchor="middle" class="t1">North Island</text><text x="510" y="66" text-anchor="middle" class="t2">phones · cobalt-heavy cells</text>
    <ellipse cx="510" cy="160" rx="105" ry="42" fill="#13283a" stroke="#3df0a0" stroke-opacity=".5"/>
    <text x="510" y="153" text-anchor="middle" class="t1">South Island</text><text x="510" y="171" text-anchor="middle" class="t2">EVs &amp; grid · nickel-heavy cells</text>
    <g class="src"><rect x="10" y="20" width="150" height="34" rx="8"/><text x="85" y="42" text-anchor="middle">S1 Corridor cobalt</text></g>
    <g class="src alt"><rect x="10" y="64" width="150" height="34" rx="8"/><text x="85" y="86" text-anchor="middle">S2 Alternative mine</text></g>
    <g class="src alt"><rect x="10" y="108" width="150" height="34" rx="8"/><text x="85" y="130" text-anchor="middle">S3 Recycled cobalt</text></g>
    <g class="src nk"><rect x="10" y="152" width="150" height="34" rx="8"/><text x="85" y="174" text-anchor="middle">N1/N2 Nickel</text></g>
    <rect x="205" y="22" width="170" height="30" rx="15" fill="#3a1d2a" stroke="#ff3d6e" stroke-opacity=".6"/><text x="290" y="41" text-anchor="middle" class="t2" fill="#ff8aa6">one port · quotas · red tape</text>
    <path d="M160,37 L205,37" stroke="#ffb347" stroke-width="2" marker-end="url(#ar)"/>
    <path d="M375,37 C395,37 390,55 402,55" stroke="#ffb347" stroke-width="2" fill="none" marker-end="url(#ar)"/>
    <path d="M375,37 C395,37 375,150 402,155" stroke="#ffb347" stroke-width="2" fill="none" stroke-dasharray="4 3" marker-end="url(#ar)"/>
    <path d="M160,81 C300,81 330,60 402,60" stroke="#b49cff" stroke-width="1.5" fill="none" marker-end="url(#ar)"/>
    <path d="M160,125 C300,125 330,70 402,66" stroke="#b49cff" stroke-width="1.5" fill="none" marker-end="url(#ar)"/>
    <path d="M160,169 L402,165" stroke="#3df0a0" stroke-width="1.5" marker-end="url(#ar)"/>
  </svg>`;
}

function histogram(series, key, { bins = 24, width = 520, height = 120 } = {}) {
  const all = Object.values(series).flat().map(r => r[key]);
  const lo = MC.pct(all, 0.005), hi = MC.pct(all, 0.995), w = (hi - lo) / bins || 1;
  let max = 0; const H = {};
  for (const [k, runs] of Object.entries(series)) {
    H[k] = new Array(bins).fill(0);
    for (const r of runs) { const b = Math.min(bins - 1, Math.max(0, Math.floor((r[key] - lo) / w))); H[k][b]++; }
    max = Math.max(max, ...H[k]);
  }
  const x = (i) => 30 + (i / bins) * (width - 40), y = (v) => height - 18 - (v / max) * (height - 30);
  const paths = Object.entries(H).map(([k, h]) => `<path d="${h.map((v, i) => `${i ? 'L' : 'M'}${x(i + 0.5).toFixed(1)},${y(v).toFixed(1)}`).join('')}" stroke="${COLORS[k]}" stroke-width="2" fill="none"/>`).join('');
  const fmt = MC.OUTPUTS[key].fmt;
  return `<svg viewBox="0 0 ${width} ${height}" class="mc-hist">${paths}
    <line x1="30" x2="${width - 10}" y1="${height - 18}" y2="${height - 18}" stroke="rgba(255,255,255,.2)"/>
    <text x="30" y="${height - 4}" class="t2">${fmt(lo)}</text><text x="${width - 10}" y="${height - 4}" text-anchor="end" class="t2">${fmt(hi)}</text>
    <text x="${width / 2}" y="${height - 4}" text-anchor="middle" class="t2">${esc(MC.OUTPUTS[key].label)} · number of years</text></svg>`;
}

function tornado(list) {
  return `<div class="mc-tornado">${list.slice(0, 6).map(d => `<div class="row"><span>${esc(d.input)}</span><div class="bar"><i style="--w:${Math.abs(d.rho) * 100}%;--c:${d.rho > 0 ? '#ff8aa6' : '#3df0a0'};${d.rho < 0 ? 'right:50%' : 'left:50%'}"></i></div><b>${d.rho > 0 ? '+' : ''}${d.rho.toFixed(2)}</b></div>`).join('')}</div>`;
}

function spark(bins, key, better) {
  const v = bins.map(b => b[key]); const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const W = 120, H = 34, x = (i) => 4 + i * (W - 8) / Math.max(1, v.length - 1), y = (val) => H - 4 - (val - lo) / span * (H - 8);
  const good = better === 'low' ? v[v.length - 1] < v[0] : v[v.length - 1] > v[0];
  return `<svg viewBox="0 0 ${W} ${H}" class="mc-spark"><path d="${v.map((val, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(val).toFixed(1)}`).join('')}" stroke="${Math.abs(v[v.length - 1] - v[0]) / (Math.abs(v[0]) || 1) < 0.03 ? '#8fa6bd' : good ? '#3df0a0' : '#ff8aa6'}" stroke-width="2" fill="none"/></svg>`;
}

export function renderStressTest(container, { n = 500, linkQuotaPrice = false } = {}) {
  const t0 = performance.now();
  const opts = { linkQuotaPrice };
  const { worlds, res } = MC.runStrategies(n, undefined, undefined, opts);
  const S = MC.summarise(res);
  const D = MC.drivers(worlds, res.original);
  const X = MC.explore(n, undefined, opts);
  const U = MC.usefulRanges(X), M = MC.marginals(X);
  const F = MC.findings(worlds, res, S);
  const A = MC.isolatedVerdicts(S);
  const ms = Math.round(performance.now() - t0);
  const keys = Object.keys(MC.STRATEGIES);
  const rowsDef = [
    ['trueCost', 'Cost incl. lost sales'], ['unitCost', 'Cost per pack sold'], ['fillRate', 'Demand served'],
    ['hrExposure', 'Labour-abuse exposure'], ['envIndex', 'Environmental pressure'],
  ];
  container.innerHTML = `
    <div class="mc-head"><div><span class="eyebrow-mc">Stress test · Monte Carlo</span><h2>${n} possible years, two islands, four strategies</h2></div>
      <span class="sim-chip">ILLUSTRATIVE MODEL · ${n * keys.length + n} SIMULATIONS · ${ms} ms</span></div>
    <p class="lede">Two markets buy batteries. They make different products from different materials, but both get cobalt through the same corridor. Each strategy faces the same ${n} randomly drawn years (export quotas, red tape, port disruptions, logistics costs, prices, demand, and labour problems nobody has noticed yet), so the comparison is fair.</p>
    ${islandsSVG()}
    <div class="mc-controls">
      <label><input type="checkbox" id="mcLink" ${linkQuotaPrice ? 'checked' : ''}/> Export quotas also push the cobalt price up</label>
      <label>Runs <select id="mcN">${[200, 500, 1000, 2000].map(v => `<option ${v === n ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <button class="ghost" id="mcRerun">↻ Run again</button>
    </div>

    <h3 class="mc-h">1 · Four strategies across the same ${n} years</h3>
    <div class="mc-legend">${keys.map(k => `<span style="--c:${COLORS[k]}">${esc(MC.STRATEGIES[k].name)}</span>`).join('')}</div>
    <table class="mc-table"><thead><tr><th></th>${keys.map(k => `<th style="color:${COLORS[k]}">${esc(MC.STRATEGIES[k].name)}</th>`).join('')}</tr></thead><tbody>
      ${rowsDef.map(([o, l]) => `<tr><th>${l}<small>median · bad year (P95/P5)</small></th>${keys.map(k => { const q = S[k][o], f = MC.OUTPUTS[o].fmt, bad = MC.OUTPUTS[o].better === 'low' ? q.p95 : q.p5; return `<td>${f(q.p50)}<small>${f(bad)}</small></td>`; }).join('')}</tr>`).join('')}
      <tr><th>Years with a shortage<small>North · South</small></th>${keys.map(k => `<td>${(S[k].pStockoutA * 100).toFixed(0)}% · ${(S[k].pStockoutB * 100).toFixed(0)}%</td>`).join('')}</tr>
      <tr><th>Outsiders find abuse first<small>share of years</small></th>${keys.map(k => `<td>${(S[k].pSurprise * 100).toFixed(0)}%</td>`).join('')}</tr>
    </tbody></table>
    <div class="mc-grid2">${histogram(res, 'trueCost')}${histogram(res, 'fillRate')}</div>

    <h3 class="mc-h">2 · What you might be missing</h3>
    <div class="mc-findings">${F.map(f => `<article><b>${esc(f.metric)}</b><h4>${esc(f.title)}</h4><p>${esc(f.text)}</p></article>`).join('')}
      <article class="limits"><b>Model limits</b><h4>What this simulation itself leaves out</h4><p>Cost variation is driven mostly by the assumed cobalt price (see section 3), so price contracts and hedging, which this model does not include, may matter more than any sourcing choice. Competitors, price responses to shortages and multi-year contracts are not modelled. Every distribution is an assumption; change them in <code>js/sim/montecarlo.js</code> and rerun before trusting a number.</p></article>
    </div>

    <h3 class="mc-h">3 · What drives the outcomes (original strategy)</h3>
    <p class="fine">Spearman rank correlation between each uncertain input and the outcome across ${n} years. Longer bars matter more. Pink means "makes it higher", green "makes it lower".</p>
    <div class="mc-grid2">
      <div><h4>Cost incl. lost sales</h4>${tornado(D.trueCost)}</div>
      <div><h4>Demand served</h4>${tornado(D.fillRate)}</div>
      <div><h4>Labour-abuse exposure</h4>${tornado(D.hrExposure)}</div>
      <div><h4>Environmental pressure</h4>${tornado(D.envIndex)}</div>
    </div>

    <h3 class="mc-h">4 · Which ranges of each decision are useful</h3>
    <p class="fine">A second set of ${n} runs varies the decisions themselves, as well as the world. Each sparkline shows the average outcome as the decision rises from low to high (green: improves, pink: worsens, grey: little effect). "Good runs" are the best quarter on a balanced score: −cost, +reliability, −abuse exposure, −½ environment, −½ surprises. That weighting is a value judgement.</p>
    <table class="mc-table mc-ranges"><thead><tr><th>Decision</th><th>Range in good runs<small>P10–P90</small></th><th>Cost</th><th>Served</th><th>Abuse</th><th>Environment</th><th>Surprises</th></tr></thead><tbody>
      ${Object.entries(MC.LEVERS).map(([k, L]) => `<tr><th>${esc(L.label)}</th><td>${k === 'dualPort' ? `${(U.lev[k].goodP50 >= 0.5 ? 'mostly on' : 'mixed')}` : `${U.lev[k].goodP10.toFixed(k === 'buffer' ? 0 : 2)}–${U.lev[k].goodP90.toFixed(k === 'buffer' ? 0 : 2)}`}</td>
        <td>${spark(M[k], 'trueCost', 'low')}</td><td>${spark(M[k], 'fill', 'high')}</td><td>${spark(M[k], 'hr', 'low')}</td><td>${spark(M[k], 'env', 'low')}</td><td>${spark(M[k], 'surprise', 'low')}</td></tr>`).join('')}
    </tbody></table>

    <h3 class="mc-h">5 · Isolated agents</h3>
    <p class="fine">Here each agent receives only the statistics for its own mandate and applies a fixed rule. No agent sees another agent's data or stance, so their objectives cannot bleed into each other through conversation. They can still agree when the same underlying risk drives both of their metrics.</p>
    <table class="mc-table"><thead><tr><th>Agent</th><th>Can see</th>${keys.map(k => `<th style="color:${COLORS[k]}">${esc(MC.STRATEGIES[k].name)}</th>`).join('')}</tr></thead><tbody>
      ${Object.entries(A.V).map(([a, v]) => `<tr><th>${AGENT_NAMES[a]}</th><td class="fine">${MC.AGENT_VIEWS[a].sees.map(o => esc(MC.OUTPUTS[o]?.label || o)).join(', ')}</td>${keys.map(k => `<td class="v-${v[k]}">${STANCE[v[k]]}</td>`).join('')}</tr>`).join('')}
    </tbody></table>
    <p class="fine">Bleed check: ${A.identicalPairs} of ${A.pairs} agent pairs voted identically on all four strategies. ${A.identicalPairs ? 'Identical pairs share an underlying driver (for example labour abuse drives both human-rights exposure and surprise detentions); that is correlation in the world, not leakage between agents.' : ''} ✓ supports · ◐ conditional · ✕ objects</p>

    <h3 class="mc-h">6 · Assumptions</h3>
    <table class="mc-table"><tbody>${MC.ASSUMPTIONS.map(a => `<tr><th>${esc(a.label)}</th><td class="fine">${esc(a.dist)}</td></tr>`).join('')}</tbody></table>
    <p class="fine">Strategies: ${keys.map(k => `<b style="color:${COLORS[k]}">${esc(MC.STRATEGIES[k].name)}</b> (${Object.entries(MC.STRATEGIES[k]).filter(([x]) => x !== 'name').map(([x, v]) => `${esc(MC.LEVERS[x].label.toLowerCase())} ${v}`).join(', ')})`).join('; ')}.</p>`;

  const rerun = () => renderStressTest(container, { n: Number(container.querySelector('#mcN').value), linkQuotaPrice: container.querySelector('#mcLink').checked });
  container.querySelector('#mcRerun').addEventListener('click', rerun);
  container.querySelector('#mcLink').addEventListener('change', rerun);
  container.querySelector('#mcN').addEventListener('change', rerun);
}
