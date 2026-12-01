// Two-team game engine. North Island (phones, cobalt-heavy) and South Island (EVs, nickel-heavy)
// each choose their own strategy, but share one cobalt corridor. ILLUSTRATIVE MODEL.
//
// Interactions between the teams (this is what makes it a multiplayer game, not two solo games):
//  1. Shortage priority: when quotas or port problems cut the corridor, scarce cobalt is allocated
//     in proportion to need × (1.6 − cost pressure). Suppliers favour buyers who pay fairly.
//  2. Shared harm: labour abuse lives in the shared source. Its likelihood depends on BOTH teams'
//     cost pressure and worker protection (weighted by how much corridor cobalt each buys).
//  3. Shared discovery: if either team's traceability finds abuse, the source is remediated for both,
//     but the team that did not find it is caught unprepared and loses a month of corridor shipments
//     at customs. If outsiders find it first, both teams are hit.
//  4. Optional joint-audit pact: both pay half of the stronger team's traceability, and a discovery
//     by either counts as a discovery by both.
import { rng, drawWorld, pct, mean, spearman } from './montecarlo.js';

export const TEAM_LEVERS = {
  costPressure: { label: 'Push suppliers on price', min: 0, max: 1, step: 0.05 },
  trace: { label: 'Trace to the mine', min: 0, max: 1, step: 0.05 },
  protect: { label: 'Worker protection', min: 0, max: 1, step: 0.05 },
  altShare: { label: 'Move cobalt to alternative mine', min: 0, max: 0.8, step: 0.05 },
  buffer: { label: 'Safety stock (weeks)', min: 0, max: 12, step: 1 },
  extra: { label: 'North: recycled cobalt · South: alternative nickel', min: 0, max: 1, step: 0.05 },
};

export const DEFAULT_TEAMS = {
  north: { name: 'North Island', costPressure: 0.8, trace: 0.2, protect: 0.2, altShare: 0, buffer: 2, extra: 0 },
  south: { name: 'South Island', costPressure: 0.6, trace: 0.4, protect: 0.3, altShare: 0.2, buffer: 4, extra: 0.3 },
};

const BASE = 42, MONTHS = 12;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const active = (ev, m) => ev && m >= ev.start && m < ev.start + ev.dur;

export function drawMatchWorld(R) {
  const w = drawWorld(R);
  w.detectDrawS = Array.from({ length: MONTHS }, () => R.u());
  w.onboardDelayS = R.int(1, 6);
  return w;
}

/** Play one year for both teams in one world. Returns per-team results and a month-by-month log. */
export function playYear(tN, tS, w, { pact = false, log = false } = {}) {
  const T = {
    north: { s: tN, cobaltNeed: 1.0, rec: clamp(tN.extra, 0, 0.2), nickelAlt: 0, demandLevel: w.demandA, noise: w.noiseA, onboard: w.onboardDelay, detect: w.detectDraw },
    south: { s: tS, cobaltNeed: 0.3, rec: 0, nickelAlt: clamp(tS.extra, 0, 1), demandLevel: w.demandB, noise: w.noiseB, onboard: w.onboardDelayS, detect: w.detectDrawS },
  };
  for (const t of Object.values(T)) {
    Object.assign(t, { alt: clamp(t.s.altShare, 0, 0.8) * (w.auditFail ? 0.5 : 1), inv: t.s.buffer / 4.33, detain: 0, demandHit: 0, oneOff: 0,
      r: { costSum: 0, served: 0, demand: 0, shortMonths: 0, hr: 0, env: 0, surprises: 0, foundFirst: 0, caughtUnprepared: 0, priorityShare: [], months: [] } });
  }
  const effTrace = pact ? Math.max(tN.trace, tS.trace) : null;
  let abuse = false, known = false;
  const events = [];

  for (let m = 0; m < MONTHS; m++) {
    const delay = w.redTape + (active(w.freeze, m) ? w.freeze.days : 0) + (active(w.port, m) ? w.port.days : 0);
    const lateFrac = clamp((delay - 15) / 60, 0, 0.8);
    let corridorAvail = 1;
    if (active(w.quota, m)) corridorAvail *= 1 - w.quota.cut;
    if (active(w.port, m)) corridorAvail *= 0.7;
    if (log) {
      if (w.quota && m === w.quota.start) events.push({ m, kind: 'quota', text: `Export quota: the corridor loses ${(w.quota.cut * 100).toFixed(0)}% of supply for ${w.quota.dur} month${w.quota.dur > 1 ? "s" : ""}` });
      if (w.freeze && m === w.freeze.start) events.push({ m, kind: 'redtape', text: `Permit freeze: +${w.freeze.days.toFixed(0)} days of delay for ${w.freeze.dur} month${w.freeze.dur > 1 ? "s" : ""}` });
      if (w.port && m === w.port.start) events.push({ m, kind: 'port', text: `Port disruption: +${w.port.days.toFixed(0)} days and dearer freight for ${w.port.dur} month${w.port.dur > 1 ? "s" : ""}` });
    }

    // Demand and corridor needs
    for (const t of Object.values(T)) {
      t.onboarding = m < t.onboard && t.alt > 0;
      t.altNow = t.onboarding ? 0 : t.alt;
      t.corridorShare = Math.max(0, 1 - t.altNow - t.rec);
      t.d = t.demandLevel * (1 + t.noise[m]) * (t.demandHit > 0 ? 0.9 : 1);
      t.want = t.d * t.cobaltNeed * t.corridorShare;
      t.weight = t.want * (1.6 - t.s.costPressure);
    }
    // Interaction 1: shortage priority
    const totalWant = T.north.want + T.south.want, capacity = totalWant * corridorAvail, totalWeight = T.north.weight + T.south.weight || 1;
    for (const t of Object.values(T)) {
      let alloc = corridorAvail >= 1 ? t.want : Math.min(t.want, capacity * t.weight / totalWeight);
      if (corridorAvail < 1) { // redistribute any unused allocation
        const other = t === T.north ? T.south : T.north;
        const otherAlloc = Math.min(other.want, capacity * other.weight / totalWeight);
        alloc = Math.min(t.want, alloc + Math.max(0, capacity - alloc - otherAlloc));
        t.r.priorityShare.push(t.want ? alloc / t.want : 1);
      }
      if (t.detain > 0) { alloc *= 0.2; t.detain--; }
      const need = t.d * t.cobaltNeed || 1e-9;
      t.cobaltSupply = (alloc * (1 - lateFrac) + need * t.altNow * (1 - 0.3 * lateFrac) + need * t.rec) / need;
      t.supply = t === T.south ? 0.3 * t.cobaltSupply + 0.7 * ((1 - t.nickelAlt) * (1 - 0.5 * lateFrac) + t.nickelAlt * (1 - 0.3 * lateFrac)) : t.cobaltSupply;
      t.inv += Math.min(1.25, t.supply) * t.d - t.d;
      let served = t.d; if (t.inv < 0) { served += t.inv; t.r.shortMonths++; t.inv = 0; }
      t.inv = Math.min(t.inv, t.s.buffer / 4.33 + 0.05);
      t.served = served; t.r.served += served; t.r.demand += t.d;
      if (t.demandHit > 0) t.demandHit--;
    }

    // Interactions 2 & 3: shared harm and shared discovery
    const vol = T.north.want + T.south.want || 1;
    const cpW = (T.north.want * tN.costPressure + T.south.want * tS.costPressure) / vol;
    const prW = (T.north.want * tN.protect + T.south.want * tS.protect) / vol;
    const pStart = clamp(0.01 + 0.05 * cpW - 0.03 * prW, 0.003, 0.09) * (w.mixing / 0.2);
    if (!abuse && w.abuseDraw[m] < pStart) { abuse = true; known = false; }
    if (abuse && !known) {
      const found = Object.entries(T).filter(([, t]) => t.detect[m] < 0.6 * (effTrace ?? t.s.trace) && t.want > 0);
      if (found.length) {
        known = true;
        for (const [k, t] of Object.entries(T)) {
          const finder = pact || found.some(([f]) => f === k);
          if (finder) { t.r.foundFirst++; t.oneOff += 1.5 * w.surprise.remediation * (pact ? 0.5 : 1); }
          else if (t.want > 0) { t.r.caughtUnprepared++; t.detain = 1; t.oneOff += 3 * w.surprise.remediation; }
        }
        if (log) events.push({ m, kind: 'found', text: `Labour abuse found in the shared source by ${pact ? 'the joint audit' : found.map(([k]) => T[k].s.name).join(' and ')}${!pact && found.length < 2 ? `; ${Object.entries(T).filter(([k]) => !found.some(([f]) => f === k)).map(([, t]) => t.s.name).join('')} is caught unprepared at customs` : ''}` });
      } else if (w.exposeDraw[m] < 0.08) {
        known = true;
        for (const t of Object.values(T)) if (t.want > 0) { t.r.surprises++; t.detain = w.surprise.detainMonths; t.demandHit = 3; t.oneOff += 6 * w.surprise.remediation; }
        if (log) events.push({ m, kind: 'exposed', text: 'Journalists expose labour abuse in the shared source before either team found it. Shipments detained, sales hit.' });
      }
    }
    for (const t of Object.values(T)) if (abuse) t.r.hr += t.corridorShare * t.cobaltNeed * (known ? 0.4 : 1) * (1 - 0.5 * t.s.protect);
    if (known && abuse && w.detectDraw[m] < 0.35 + 0.4 * prW) { abuse = false; if (log) events.push({ m, kind: 'fixed', text: 'The problem in the shared source is remediated.' }); }

    // Environment and cost per team
    for (const [k, t] of Object.entries(T)) {
      let env = k === 'north' ? 0.25 * t.corridorShare * t.d - 0.15 * t.rec * t.d : 0.6 * (1 - t.nickelAlt) * t.d + 0.08 * t.corridorShare * t.d;
      if (k === 'south' && w.envDrawN[m] < 0.012 * (1 - t.nickelAlt)) { env += 1.5; if (log) events.push({ m, kind: 'env', text: 'Tailings incident at the laterite nickel source supplying South Island' }); }
      t.r.env += env;
      const price = w.priceWalk[m];
      const cobaltBase = k === 'north' ? 0.45 : 0.15, nickelBase = k === 'north' ? 0.1 : 0.4;
      const material = cobaltBase * BASE * (t.corridorShare * price + t.altNow * price * 1.18 + t.rec * 1.1) * (1 - 0.12 * t.s.costPressure)
        + nickelBase * BASE * ((1 - t.nickelAlt) + t.nickelAlt * 1.15);
      const freight = 0.08 * BASE * w.logistics * (active(w.port, m) ? 1.4 : 1);
      const holding = 0.002 * BASE * delay / 7 + 0.004 * BASE * t.s.buffer;
      const traceCost = pact ? 0.02 * BASE * effTrace * 0.5 : 0.02 * BASE * t.s.trace;
      const programmes = traceCost + 0.035 * BASE * t.s.protect + (t.alt > 0 ? 0.6 : 0);
      const monthly = material + freight + holding + programmes + 0.37 * BASE + t.oneOff; t.oneOff = 0;
      t.r.costSum += monthly * t.served;
      if (log) t.r.months.push({ m, inv: t.inv, served: t.served / t.d, supply: t.supply });
    }
  }
  const out = {};
  for (const [k, t] of Object.entries(T)) {
    const r = t.r, lost = Math.max(0, r.demand - r.served);
    out[k] = { cost: r.costSum / Math.max(r.served, 1e-6) + (lost / r.demand) * 0.6 * BASE, served: r.served / r.demand, shortMonths: r.shortMonths,
      hr: r.hr, env: r.env, surprises: r.surprises, foundFirst: r.foundFirst, caughtUnprepared: r.caughtUnprepared,
      priority: r.priorityShare.length ? mean(r.priorityShare) : null, months: r.months };
  }
  out.events = events;
  return out;
}

/** Monte Carlo for a match: the same N worlds for both teams. */
export function runMatch(tN, tS, { n = 500, seed = 4242, pact = false } = {}) {
  const R = rng(seed); const worlds = Array.from({ length: n }, () => drawMatchWorld(R));
  const runs = worlds.map(w => playYear(tN, tS, w, { pact }));
  return { worlds, runs };
}

const KEYS = { cost: 'low', served: 'high', hr: 'low', env: 'low', surprises: 'low', caughtUnprepared: 'low' };
export function summariseMatch(runs) {
  const S = {};
  for (const team of ['north', 'south']) {
    S[team] = {};
    for (const k of Object.keys(KEYS)) { const v = runs.map(r => r[team][k]); S[team][k] = { p5: pct(v, .05), p50: pct(v, .5), p95: pct(v, .95), mean: mean(v) }; }
    S[team].pShort = mean(runs.map(r => r[team].shortMonths > 0 ? 1 : 0));
    S[team].pSurprise = mean(runs.map(r => r[team].surprises > 0 ? 1 : 0));
    S[team].pUnprepared = mean(runs.map(r => r[team].caughtUnprepared > 0 ? 1 : 0));
    const pr = runs.map(r => r[team].priority).filter(x => x != null); S[team].priority = pr.length ? mean(pr) : null;
  }
  S.bothShort = mean(runs.map(r => r.north.shortMonths > 0 && r.south.shortMonths > 0 ? 1 : 0));
  S.rhoShort = spearman(runs.map(r => r.north.shortMonths), runs.map(r => r.south.shortMonths));
  return S;
}

/** Counterfactual insights: how much each team's choices helped or hurt the other. */
export function matchInsights(tN, tS, opts = {}) {
  const base = summariseMatch(runMatch(tN, tS, opts).runs);
  const I = [];
  // Spillover of tracing: what if the OTHER team stopped tracing?
  for (const [me, other, mine, theirs] of [['north', 'south', tN, tS], ['south', 'north', tS, tN]]) {
    if (theirs.trace < 0.15) continue;
    const cf = summariseMatch(runMatch(me === 'north' ? tN : { ...tN, trace: 0 }, me === 'north' ? { ...tS, trace: 0 } : tS, opts).runs);
    const d = cf[me].pSurprise - base[me].pSurprise;
    if (Math.abs(d) >= 0.01) I.push({ title: `${theirs.name}'s tracing protects ${mine.name}`, text: `If ${theirs.name} stopped tracing, ${mine.name} would be caught out by journalists in ${(cf[me].pSurprise * 100).toFixed(0)}% of years instead of ${(base[me].pSurprise * 100).toFixed(0)}%. Abuse in a shared source is a shared problem, so one team's investment benefits the other.` });
  }
  // Priority during shortages
  if (base.north.priority != null && base.south.priority != null) {
    const [hi, lo] = base.north.priority > base.south.priority ? ['north', 'south'] : ['south', 'north'];
    const team = { north: tN, south: tS };
    I.push({ title: 'In a shortage, suppliers choose who gets cobalt', text: `During quota or port shortages, ${team[hi].name} received ${(base[hi].priority * 100).toFixed(0)}% of the corridor cobalt it wanted and ${team[lo].name} ${(base[lo].priority * 100).toFixed(0)}%. Pushing suppliers hard on price (${team[lo].name}: ${team[lo].costPressure}, ${team[hi].name}: ${team[hi].costPressure}) costs priority when supply is scarce.` });
  }
  // Common mode
  I.push({ title: 'Separate islands, shared fate', text: `Both islands ran short in the same year in ${(base.bothShort * 100).toFixed(0)}% of runs (correlation ${base.rhoShort.toFixed(2)}). One corridor ties their risks together, whatever each team chooses.` });
  // Pact
  if (!opts.pact) {
    const P = summariseMatch(runMatch(tN, tS, { ...opts, pact: true }).runs);
    const dN = P.north.cost.p50 - base.north.cost.p50, dS = P.south.cost.p50 - base.south.cost.p50;
    I.push({ title: 'What a joint-audit pact would change', text: `With a pact, the chance that outsiders find abuse first goes from ${(base.north.pSurprise * 100).toFixed(0)}% to ${(P.north.pSurprise * 100).toFixed(0)}% of years, and neither team is caught unprepared by the other's discovery. Median cost changes by ${dN >= 0 ? '+' : '−'}$${Math.abs(dN).toFixed(2)} for North and ${dS >= 0 ? '+' : '−'}$${Math.abs(dS).toFixed(2)} for South.` });
  }
  return { base, insights: I };
}
