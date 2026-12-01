// Two-island game: two teams on one screen, sharing one cobalt corridor.
import * as MP from './multiplayer.js';
import { rng } from './montecarlo.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TEAM_COLOR = { north: '#3df0ff', south: '#3df0a0' };
const EVENT_ICON = { quota: '⛔', redtape: '📄', port: '⚓', found: '🔍', exposed: '📰', fixed: '✚', env: '❋' };
const ROWS = [
  ['cost', 'Cost per pack (incl. lost sales)', 'low', v => `$${v.toFixed(2)}`],
  ['served', 'Demand served', 'high', v => `${(v * 100).toFixed(0)}%`],
  ['hr', 'Labour-abuse exposure', 'low', v => v.toFixed(2)],
  ['env', 'Environmental pressure', 'low', v => v.toFixed(1)],
  ['caught', 'Caught out (by journalists or customs)', 'low', v => `${v}`],
];
const KEY = 'ethos.game.v1';
const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || null; } catch { return null; } };
const save = (st) => sessionStorage.setItem(KEY, JSON.stringify(st));

export function renderGame(container) {
  const st = load() || { teams: structuredClone(MP.DEFAULT_TEAMS), pact: false, rounds: [] };
  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  const slider = (team, k, L) => {
    const label = k === 'extra' ? (team === 'north' ? 'Recycled cobalt share' : 'Nickel from alternative source') : L.label;
    const max = k === 'extra' && team === 'north' ? 0.2 : L.max;
    const v = st.teams[team][k];
    return `<label class="g-sl"><span>${label}<output>${k === 'buffer' ? `${v} wks` : Math.round(v / (max || 1) * 100) + '%'}</output></span>
      <input type="range" data-team="${team}" data-k="${k}" min="${L.min}" max="${max}" step="${k === 'extra' && team === 'north' ? 0.01 : L.step}" value="${v}"/></label>`;
  };
  const teamPanel = (team) => `<section class="g-team" style="--tc:${TEAM_COLOR[team]}">
    <input class="g-name" data-team="${team}" value="${esc(st.teams[team].name)}" aria-label="Team name"/>
    <p class="fine">${team === 'north' ? 'Makes phones · cobalt-heavy cells · steady demand' : 'Makes EVs and grid storage · nickel-heavy cells · volatile demand'}</p>
    ${Object.entries(MP.TEAM_LEVERS).map(([k, L]) => slider(team, k, L)).join('')}
  </section>`;

  container.innerHTML = `
    <div class="mc-head"><div><span class="eyebrow-mc">Multiplayer · two teams, one corridor</span><h2>The two-island game</h2></div><span class="sim-chip">ILLUSTRATIVE MODEL</span></div>
    <p class="lede">Split the room into two teams. Each runs one island's battery sourcing. Your choices affect the other team:</p>
    <ul class="g-rules">
      <li><b>Shortage priority.</b> When quotas squeeze the corridor, suppliers serve the buyer who pays fairly first.</li>
      <li><b>Shared harm.</b> Labour abuse in the shared source depends on <i>both</i> teams' price pressure and worker protection.</li>
      <li><b>Shared discovery.</b> If your tracing finds abuse, it is fixed for everyone, but the other team is caught unprepared at customs. If journalists find it first, you both suffer.</li>
      <li><b>Optional pact.</b> A joint audit: share tracing costs and discoveries.</li>
    </ul>
    <div class="g-teams">${teamPanel('north')}
      <div class="g-mid"><label class="g-pact"><input type="checkbox" id="gPact" ${st.pact ? 'checked' : ''}/> Joint-audit pact</label>
        <button class="rebuild small" id="gPlay"><span class="rb-glow"></span><span class="rb-text">▶ Play one year</span></button>
        <button class="ghost" id="gMC">Run 500 years</button>
        <button class="link small" id="gReset">↺ New game</button>
        <p class="fine">Round ${st.rounds.length + 1}</p></div>
      ${teamPanel('south')}</div>
    <div id="gBoard"></div>
    <div id="gMCout"></div>
    <div id="gHistory"></div>`;

  // Inputs
  container.querySelectorAll('input[type=range][data-team]').forEach(inp => inp.addEventListener('input', () => {
    const { team, k } = inp.dataset; st.teams[team][k] = +inp.value; save(st);
    const max = +inp.max; inp.previousElementSibling.querySelector('output').textContent = k === 'buffer' ? `${inp.value} wks` : Math.round(inp.value / max * 100) + '%';
  }));
  container.querySelectorAll('.g-name').forEach(inp => inp.addEventListener('input', () => { st.teams[inp.dataset.team].name = inp.value || inp.dataset.team; save(st); }));
  container.querySelector('#gPact').addEventListener('change', e => { st.pact = e.target.checked; save(st); });
  container.querySelector('#gReset').addEventListener('click', () => { sessionStorage.removeItem(KEY); renderGame(container); });
  renderHistory();

  // ▶ Play one year: one random world, revealed month by month
  container.querySelector('#gPlay').addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true;
    const seed = Math.floor(Math.random() * 1e9);
    const w = MP.drawMatchWorld(rng(seed));
    const res = MP.playYear(st.teams.north, st.teams.south, w, { pact: st.pact, log: true });
    const board = container.querySelector('#gBoard');
    board.innerHTML = `<h3 class="mc-h">Round ${st.rounds.length + 1} · one possible year</h3>
      <div class="g-months">${Array.from({ length: 12 }, (_, m) => `<div class="g-month" data-m="${m}"><span>${'JFMAMJJASOND'[m]}</span>
        ${['north', 'south'].map(t => `<i class="g-bar" data-t="${t}" style="--tc:${TEAM_COLOR[t]}"></i>`).join('')}<em></em></div>`).join('')}</div>
      <ol class="g-feed" aria-live="polite"></ol><div class="g-score"></div>`;
    const feed = board.querySelector('.g-feed');
    for (let m = 0; m < 12; m++) {
      const cell = board.querySelector(`.g-month[data-m="${m}"]`); cell.classList.add('on');
      for (const t of ['north', 'south']) { const mo = res[t].months[m]; const bar = cell.querySelector(`.g-bar[data-t="${t}"]`); bar.style.setProperty('--h', `${Math.round(mo.served * 100)}%`); bar.classList.toggle('short', mo.served < 0.98); bar.title = `${st.teams[t].name}: ${(mo.served * 100).toFixed(0)}% served`; }
      for (const ev of res.events.filter(x => x.m === m)) { cell.querySelector('em').textContent += EVENT_ICON[ev.kind] || '•'; feed.insertAdjacentHTML('beforeend', `<li class="ev-${ev.kind}"><b>${'JanFebMarAprMayJunJulAugSepOctNovDec'.slice(m * 3, m * 3 + 3)}</b> ${EVENT_ICON[ev.kind] || ''} ${esc(ev.text)}</li>`); }
      await wait(380);
    }
    if (!res.events.length) feed.insertAdjacentHTML('beforeend', '<li>A quiet year: no major shocks.</li>');
    const vals = (t) => ({ cost: res[t].cost, served: res[t].served, hr: res[t].hr, env: res[t].env, caught: res[t].surprises + res[t].caughtUnprepared });
    const V = { north: vals('north'), south: vals('south') };
    board.querySelector('.g-score').innerHTML = scoreTable(V, st.teams);
    st.rounds.push({ seed, pact: st.pact, teams: structuredClone(st.teams), V, events: res.events.length }); save(st);
    renderHistory(); btn.disabled = false;
    container.querySelector('.g-mid .fine').textContent = `Round ${st.rounds.length + 1}`;
  });

  // Run 500 years: was it luck?
  container.querySelector('#gMC').addEventListener('click', () => {
    const out = container.querySelector('#gMCout'); out.innerHTML = '<p class="fine">Running 500 years for both teams…</p>';
    setTimeout(() => {
      const { base: S, insights } = MP.matchInsights(st.teams.north, st.teams.south, { n: 500, pact: st.pact });
      const V = (t) => ({ cost: S[t].cost.p50, served: S[t].served.p50, hr: S[t].hr.mean, env: S[t].env.p50, caught: `${((S[t].pSurprise + S[t].pUnprepared) * 100).toFixed(0)}%` });
      out.innerHTML = `<h3 class="mc-h">Same choices, 500 possible years</h3>
        <p class="fine">Medians across 500 years (abuse exposure: average; caught out: share of years). One good or bad year can be luck. This shows what the choices usually lead to.</p>
        ${scoreTable({ north: V('north'), south: V('south') }, st.teams, true)}
        <table class="mc-table"><tbody>
          <tr><th>Years with a shortage</th><td style="color:${TEAM_COLOR.north}">${(S.north.pShort * 100).toFixed(0)}%</td><td style="color:${TEAM_COLOR.south}">${(S.south.pShort * 100).toFixed(0)}%</td></tr>
          <tr><th>Bad-year cost (P95)</th><td>$${S.north.cost.p95.toFixed(2)}</td><td>$${S.south.cost.p95.toFixed(2)}</td></tr>
        </tbody></table>
        <div class="mc-findings">${insights.map(i => `<article><h4>${esc(i.title)}</h4><p>${esc(i.text)}</p></article>`).join('')}</div>`;
    }, 30);
  });

  if (new URLSearchParams(location.search).has('autoplay')) { container.querySelector('#gPlay').click(); setTimeout(() => container.querySelector('#gMC').click(), 6000); }

  function scoreTable(V, teams, aggregated = false) {
    return `<table class="mc-table g-scoretable"><thead><tr><th></th><th style="color:${TEAM_COLOR.north}">${esc(teams.north.name)}</th><th style="color:${TEAM_COLOR.south}">${esc(teams.south.name)}</th></tr></thead><tbody>
      ${ROWS.map(([k, label, better, f]) => {
        const a = V.north[k], b = V.south[k];
        const num = typeof a === 'number' && typeof b === 'number';
        const winA = num && (better === 'low' ? a < b : a > b), winB = num && (better === 'low' ? b < a : b > a);
        const fmt = (v) => typeof v === 'number' ? f(v) : v;
        return `<tr><th>${label}</th><td class="${winA ? 'g-win' : ''}">${fmt(a)}</td><td class="${winB ? 'g-win' : ''}">${fmt(b)}</td></tr>`;
      }).join('')}</tbody></table>
      <p class="fine">${aggregated ? '' : 'Teams make different products, so compare each team against its own earlier rounds as well as against the other team. '}★ marks the better value on each row. There is no single winner: each team has to decide which rows matter.</p>`;
  }

  function renderHistory() {
    const h = container.querySelector('#gHistory');
    if (!st.rounds.length) { h.innerHTML = ''; return; }
    h.innerHTML = `<h3 class="mc-h">Rounds played</h3><table class="mc-table"><thead><tr><th>#</th><th>Pact</th>${['north', 'south'].map(t => `<th style="color:${TEAM_COLOR[t]}">${esc(st.teams[t].name)}: price push · trace · protect · stock</th><th>cost · served · caught</th>`).join('')}</tr></thead><tbody>
      ${st.rounds.map((r, i) => `<tr><td>${i + 1}</td><td>${r.pact ? '✓' : ''}</td>${['north', 'south'].map(t => `<td class="fine">${r.teams[t].costPressure} · ${r.teams[t].trace} · ${r.teams[t].protect} · ${r.teams[t].buffer}w</td><td>$${r.V[t].cost.toFixed(2)} · ${(r.V[t].served * 100).toFixed(0)}% · ${r.V[t].caught}</td>`).join('')}</tr>`).join('')}
    </tbody></table>`;
  }
}
