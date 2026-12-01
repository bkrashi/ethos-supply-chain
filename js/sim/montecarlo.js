// ETHOS Monte Carlo engine. ILLUSTRATIVE MODEL: every distribution below is an
// assumption chosen for teaching, not calibrated to real markets. It is written so
// each assumption is visible and can be challenged.
//
// World: two islands (markets) that buy battery packs.
//   North Island  – consumer electronics, cobalt-heavy cells (LCO), steadier demand.
//   South Island  – EVs and grid storage, nickel-heavy cells (NMC), volatile demand.
// Both islands draw cobalt through the same "Corridor" (a DRC-like route via one port),
// which creates a common-mode risk. Sources:
//   S1 Corridor cobalt  – cheapest; exposed to export quotas, port congestion, red tape,
//                         and mixing with artisanal ore (latent labour abuse).
//   S2 Alternative mine – "replace the mining source": dearer, audited, needs onboarding.
//   S3 Recycled cobalt  – capacity-capped, short lead time, no mining risk.
//   N1 Laterite nickel  – South Island's main nickel; high environmental pressure.
//   N2 Alternative nickel – dearer, lower environmental pressure.

// ───────── Random numbers (seeded, reproducible) ─────────
export function rng(seed) {
  let a = seed >>> 0;
  const u = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const normal = (m = 0, s = 1) => { const x = Math.max(u(), 1e-12), y = u(); return m + s * Math.sqrt(-2 * Math.log(x)) * Math.cos(2 * Math.PI * y); };
  return {
    u, normal,
    uniform: (a, b) => a + (b - a) * u(),
    int: (a, b) => Math.floor(a + (b - a + 1) * u()),
    chance: (p) => u() < p,
    lognormal: (m, s) => Math.exp(normal(m, s)),
    tri: (a, c, b) => { const x = u(), f = (c - a) / (b - a); return x < f ? a + Math.sqrt(x * (b - a) * (c - a)) : b - Math.sqrt((1 - x) * (b - a) * (b - c)); },
  };
}

// ───────── Assumptions (all illustrative; shown in the UI) ─────────
export const ASSUMPTIONS = [
  { key: 'quota', label: 'Export quota shock on the corridor', dist: '40% chance per year; lasts 2–5 months; cuts corridor supply 30–70%' },
  { key: 'redtape', label: 'Red-tape delay per shipment', dist: 'Triangular 3 / 8 / 25 days; 12% chance of a permit freeze adding 30–90 days for 1–3 months' },
  { key: 'port', label: 'Port or shipping disruption', dist: '25% chance per year; 1–3 months; +10–30 days and freight ×1.4' },
  { key: 'logistics', label: 'Logistics cost index', dist: 'Lognormal, median 1.0, σ 0.2 (freight is ~8% of pack cost)' },
  { key: 'price', label: 'Cobalt price path', dist: 'Monthly random walk, ~30% annual volatility; optionally, quota months raise the price by up to 56%' },
  { key: 'demand', label: 'Demand', dist: 'North: level ±12%, South: level ±25%, plus monthly noise' },
  { key: 'abuse', label: 'Latent labour abuse at corridor sources', dist: '1–9% chance per month a problem starts, higher under cost pressure, lower with protection' },
  { key: 'detect', label: 'Who finds it first', dist: 'Your own traceability finds it with probability ≈ 0.6 × traceability per month; otherwise outsiders expose it at 8% per month' },
  { key: 'surprise', label: 'Cost of being surprised', dist: 'Corridor shipments detained 1–2 months; remediation cost; North Island demand −5–15% for 3 months' },
  { key: 'onboard', label: 'Replacing the mining source', dist: 'Onboarding takes 1–6 months; 15% chance the new source fails audit and only half the volume arrives' },
  { key: 'env', label: 'Environmental incidents', dist: 'Laterite nickel: 1.2% per month; corridor cobalt: 0.5% per month' },
];

export const LEVERS = {
  costPressure: { label: 'Cost pressure', min: 0, max: 1 },
  trace: { label: 'Traceability', min: 0, max: 1 },
  protect: { label: 'Worker protection', min: 0, max: 1 },
  altShare: { label: 'Cobalt moved to alternative mine', min: 0, max: 0.8 },
  recycled: { label: 'Recycled cobalt share', min: 0, max: 0.2 },
  buffer: { label: 'Safety stock (weeks)', min: 0, max: 12 },
  dualPort: { label: 'Second shipping route', min: 0, max: 1 },
  nickelAlt: { label: 'South Island nickel from alternative source', min: 0, max: 1 },
};

export const STRATEGIES = {
  original: { name: 'Original (cheapest)', costPressure: 0.85, trace: 0.15, protect: 0.1, altShare: 0, recycled: 0, buffer: 2, dualPort: 0, nickelAlt: 0 },
  replace:  { name: 'Replace mining source', costPressure: 0.6, trace: 0.3, protect: 0.2, altShare: 0.6, recycled: 0, buffer: 2, dualPort: 0, nickelAlt: 0 },
  rebuilt:  { name: 'Rebuilt by the council', costPressure: 0.55, trace: 0.85, protect: 0.6, altShare: 0.3, recycled: 0.2, buffer: 4, dualPort: 0, nickelAlt: 0.3 },
  resilient:{ name: 'Rebuilt + resilience', costPressure: 0.5, trace: 0.85, protect: 0.6, altShare: 0.3, recycled: 0.2, buffer: 8, dualPort: 1, nickelAlt: 0.5 },
};

const BASE_COST = 42;   // $ per pack before adjustments (illustrative)
const MONTHS = 12;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Draw one possible world (the uncertainties), independent of strategy. */
export function drawWorld(R, opts = {}) {
  const w = {
    linkQuotaPrice: !!opts.linkQuotaPrice,   // if true, an export quota also pushes the cobalt price up
    quota: R.chance(0.4) ? { start: R.int(0, 11), dur: R.int(2, 5), cut: R.uniform(0.3, 0.7) } : null,
    redTape: R.tri(3, 8, 25),
    freeze: R.chance(0.12) ? { start: R.int(0, 11), dur: R.int(1, 3), days: R.uniform(30, 90) } : null,
    port: R.chance(0.25) ? { start: R.int(0, 11), dur: R.int(1, 3), days: R.uniform(10, 30) } : null,
    logistics: R.lognormal(0, 0.2),
    demandA: Math.max(0.5, R.normal(1, 0.12)), demandB: Math.max(0.3, R.normal(1, 0.25)),
    mixing: R.uniform(0.1, 0.3),               // share of artisanal ore mixed into corridor supply
    onboardDelay: R.int(1, 6), auditFail: R.chance(0.15),
    priceWalk: [], noiseA: [], noiseB: [], abuseDraw: [], detectDraw: [], exposeDraw: [], envDrawN: [], envDrawC: [],
    surprise: { detainMonths: R.int(1, 2), demandHit: R.uniform(0.05, 0.15), remediation: R.uniform(0.6, 1.4) },
  };
  let p = 1;
  for (let m = 0; m < MONTHS; m++) {
    p *= Math.exp(R.normal(0, 0.3 / Math.sqrt(12))); w.priceWalk.push(p);
    w.noiseA.push(R.normal(0, 0.05)); w.noiseB.push(R.normal(0, 0.1));
    w.abuseDraw.push(R.u()); w.detectDraw.push(R.u()); w.exposeDraw.push(R.u());
    w.envDrawN.push(R.u()); w.envDrawC.push(R.u());
  }
  return w;
}

const active = (ev, m) => ev && m >= ev.start && m < ev.start + ev.dur;

/** Simulate one strategy in one world. Same world → fair comparison between strategies. */
export function simulate(s, w) {
  const out = { costSum: 0, units: 0, served: 0, demand: 0, stockoutA: 0, stockoutB: 0, delaySum: 0,
    hrExposure: 0, surprises: 0, foundEarly: 0, detentionMonths: 0, envIndex: 0, envIncidents: 0,
    altOverlapQuota: false, unitCost: 0 };
  const recycled = clamp(s.recycled, 0, 0.2);
  let alt = clamp(s.altShare, 0, 0.8) * (w.auditFail ? 0.5 : 1);
  const corridorShareAfter = Math.max(0, 1 - alt - recycled);
  let invA = s.buffer / 4.33, invB = s.buffer / 4.33;      // in months of demand
  let abuseActive = false, abuseKnown = false, detainLeft = 0, demandHitLeft = 0, oneOff = 0;

  for (let m = 0; m < MONTHS; m++) {
    const onboarding = m < w.onboardDelay && alt > 0;
    const altNow = onboarding ? 0 : alt;
    const corridorShare = onboarding ? Math.max(0, 1 - recycled) : corridorShareAfter;
    if (onboarding && active(w.quota, m)) out.altOverlapQuota = true;

    // Corridor availability: quota, detention after a surprise, port disruption (mitigated by a 2nd route)
    let corridorAvail = 1;
    if (active(w.quota, m)) corridorAvail *= 1 - w.quota.cut;
    if (detainLeft > 0) { corridorAvail *= 0.2; detainLeft--; out.detentionMonths++; }
    const portHit = active(w.port, m) ? (s.dualPort ? 0.35 : 1) : 0;
    corridorAvail *= 1 - 0.3 * portHit;

    // Lead-time delay (days) beyond plan; red tape hits every route, freezes and port events add more
    let delay = w.redTape + (active(w.freeze, m) ? w.freeze.days : 0) + (w.port && active(w.port, m) ? w.port.days * (s.dualPort ? 0.35 : 1) : 0);
    const lateFrac = clamp((delay - 15) / 60, 0, 0.8);  // plans already allow ~15 days; only delay beyond that slips shipments
    out.delaySum += delay;

    // Supply fraction for cobalt (both islands use the same corridor)
    const cobaltSupply = corridorShare * corridorAvail * (1 - lateFrac) + altNow * (1 - 0.3 * lateFrac) + recycled;
    // South Island also needs nickel; laterite route shares red tape but not the cobalt quota
    const nickelSupply = (1 - s.nickelAlt) * (1 - 0.5 * lateFrac) + s.nickelAlt * (1 - 0.3 * lateFrac);

    const dA = w.demandA * (1 + w.noiseA[m]) * (demandHitLeft > 0 ? 1 - w.surprise.demandHit : 1);
    const dB = w.demandB * (1 + w.noiseB[m]);
    if (demandHitLeft > 0) demandHitLeft--;
    const supA = Math.min(1.25, cobaltSupply) * dA;                      // cobalt-heavy cells
    const supB = Math.min(1.25, 0.3 * cobaltSupply + 0.7 * nickelSupply) * dB; // nickel-heavy cells
    invA += supA - dA; invB += supB - dB;
    let servedA = dA, servedB = dB;
    if (invA < 0) { servedA += invA; out.stockoutA++; invA = 0; }
    if (invB < 0) { servedB += invB; out.stockoutB++; invB = 0; }
    invA = Math.min(invA, s.buffer / 4.33 + 0.05); invB = Math.min(invB, s.buffer / 4.33 + 0.05);
    out.served += servedA + servedB; out.demand += dA + dB;

    // Latent labour abuse in corridor supply (exists whether or not anyone knows)
    const pStart = clamp(0.01 + 0.05 * s.costPressure - 0.03 * s.protect, 0.003, 0.09) * (w.mixing / 0.2);
    if (!abuseActive && w.abuseDraw[m] < pStart * corridorShare / 0.8) abuseActive = true;
    if (abuseActive && !abuseKnown) {
      if (w.detectDraw[m] < 0.6 * s.trace) { abuseKnown = true; out.foundEarly++; oneOff += 1.5 * w.surprise.remediation; }           // found by you: remediation only
      else if (w.exposeDraw[m] < 0.08) { abuseKnown = true; out.surprises++; detainLeft = w.surprise.detainMonths; demandHitLeft = 3; oneOff += 6 * w.surprise.remediation; } // found by outsiders
    }
    if (abuseActive) out.hrExposure += corridorShare * (abuseKnown ? 0.4 : 1) * (1 - 0.5 * s.protect);
    if (abuseKnown && abuseActive && w.detectDraw[m] < 0.35 + 0.4 * s.protect) abuseActive = false; // remediation

    // Environment: laterite nickel pressure + incidents
    const envBase = 0.6 * (1 - s.nickelAlt) * dB + 0.25 * corridorShare * dA - 0.15 * recycled * dA;
    let env = envBase;
    if (w.envDrawN[m] < 0.012 * (1 - s.nickelAlt)) { env += 1.5; out.envIncidents++; }
    if (w.envDrawC[m] < 0.005 * corridorShare) { env += 0.8; out.envIncidents++; }
    out.envIndex += env;

    // Cost per pack this month
    const price = w.priceWalk[m] * (w.linkQuotaPrice && active(w.quota, m) ? 1 + 0.8 * w.quota.cut : 1);
    const material = 0.45 * BASE_COST * (corridorShare * price + altNow * price * 1.18 + recycled * 1.1) * (1 - 0.12 * s.costPressure);
    const nickelCost = 0.1 * BASE_COST * ((1 - s.nickelAlt) + s.nickelAlt * 1.15);
    const freight = 0.08 * BASE_COST * w.logistics * (1 + 0.4 * portHit) * (s.dualPort ? 1.04 : 1);
    const holding = 0.002 * BASE_COST * delay / 7 + 0.004 * BASE_COST * s.buffer;
    const programmes = BASE_COST * (0.02 * s.trace + 0.035 * s.protect) + (alt > 0 ? 0.6 : 0);
    const other = 0.37 * BASE_COST;
    let monthly = material + nickelCost + freight + holding + programmes + other;
    monthly += oneOff; oneOff = 0;                    // one-off remediation / surprise cost, booked in the month it happens
    out.costSum += monthly * (servedA + servedB); out.units += servedA + servedB;
  }
  out.unitCost = out.costSum / Math.max(out.units, 1e-6);
  // Lost sales: each unserved pack forgoes an (illustrative) gross margin of 60% of base cost.
  out.lostUnits = Math.max(0, out.demand - out.served);
  out.trueCost = out.unitCost + (out.lostUnits / Math.max(out.demand, 1e-6)) * 0.6 * BASE_COST;
  out.fillRate = out.served / out.demand;
  out.avgDelay = out.delaySum / MONTHS;
  out.anyStockoutA = out.stockoutA > 0; out.anyStockoutB = out.stockoutB > 0;
  return out;
}

// ───────── Experiments ─────────
export const OUTPUTS = {
  unitCost: { label: 'Cost per pack sold ($)', better: 'low', fmt: v => `$${v.toFixed(2)}` },
  trueCost: { label: 'Cost incl. lost sales ($/pack demanded)', better: 'low', fmt: v => `$${v.toFixed(2)}` },
  fillRate: { label: 'Demand served', better: 'high', fmt: v => `${(v * 100).toFixed(1)}%` },
  hrExposure: { label: 'Labour-abuse exposure (index)', better: 'low', fmt: v => v.toFixed(2) },
  surprises: { label: 'Problems found by outsiders first', better: 'low', fmt: v => v.toFixed(2) },
  envIndex: { label: 'Environmental pressure (index)', better: 'low', fmt: v => v.toFixed(2) },
  stockoutA: { label: 'North Island months short', better: 'low', fmt: v => v.toFixed(2) },
  stockoutB: { label: 'South Island months short', better: 'low', fmt: v => v.toFixed(2) },
};

/** Run every strategy against the same N worlds. */
export function runStrategies(n = 500, seed = 20261130, strategies = STRATEGIES, opts = {}) {
  const R = rng(seed); const worlds = Array.from({ length: n }, () => drawWorld(R, opts));
  const res = {};
  for (const [k, s] of Object.entries(strategies)) res[k] = worlds.map(w => simulate(s, w));
  return { worlds, res };
}

/** Sample the levers too, to find which ranges of each decision are useful. */
export function explore(n = 500, seed = 77, opts = {}) {
  const R = rng(seed); const rows = [];
  for (let i = 0; i < n; i++) {
    const s = {}; for (const [k, L] of Object.entries(LEVERS)) s[k] = k === 'dualPort' ? (R.chance(0.5) ? 1 : 0) : R.uniform(L.min, L.max);
    const w = drawWorld(R, opts); rows.push({ s, w, o: simulate(s, w) });
  }
  return rows;
}

// ───────── Statistics ─────────
export const pct = (arr, p) => { const a = [...arr].sort((x, y) => x - y); const i = (a.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
export const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
function ranks(a) { const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]); const r = new Array(a.length); let i = 0; while (i < idx.length) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2; i = j + 1; } return r; }
function pearson(x, y) { const mx = mean(x), my = mean(y); let n = 0, dx = 0, dy = 0; for (let i = 0; i < x.length; i++) { n += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2; } return dx && dy ? n / Math.sqrt(dx * dy) : 0; }
export const spearman = (x, y) => pearson(ranks(x), ranks(y));

export function summarise(res) {
  const S = {};
  for (const [k, runs] of Object.entries(res)) {
    S[k] = {};
    for (const o of Object.keys(OUTPUTS)) { const v = runs.map(r => r[o]); S[k][o] = { p5: pct(v, .05), p50: pct(v, .5), p95: pct(v, .95), mean: mean(v) }; }
    S[k].pStockoutA = mean(runs.map(r => r.anyStockoutA ? 1 : 0));
    S[k].pStockoutB = mean(runs.map(r => r.anyStockoutB ? 1 : 0));
    S[k].pSurprise = mean(runs.map(r => r.surprises > 0 ? 1 : 0));
    const cost = runs.map(r => r.unitCost), cut = pct(cost, .95); S[k].cvar95 = mean(cost.filter(c => c >= cut));
    const tc = runs.map(r => r.trueCost), tcut = pct(tc, .95); S[k].cvar95True = mean(tc.filter(c => c >= tcut));
    S[k].pAbuse = mean(runs.map(r => r.hrExposure > 0 ? 1 : 0));
  }
  return S;
}

/** Which uncertain inputs drive each output, within one strategy (Spearman ρ). */
export function drivers(worlds, runs) {
  const inputs = {
    'Export quota shock': worlds.map(w => w.quota ? w.quota.cut * w.quota.dur : 0),
    'Red-tape delay': worlds.map(w => w.redTape),
    'Permit freeze': worlds.map(w => w.freeze ? w.freeze.days * w.freeze.dur : 0),
    'Port disruption': worlds.map(w => w.port ? w.port.days * w.port.dur : 0),
    'Logistics cost index': worlds.map(w => w.logistics),
    'Cobalt price': worlds.map(w => mean(w.priceWalk)),
    'South demand': worlds.map(w => w.demandB),
    'North demand': worlds.map(w => w.demandA),
    'Artisanal mixing': worlds.map(w => w.mixing),
    'Onboarding delay': worlds.map(w => w.onboardDelay),
  };
  const out = {};
  for (const o of ['unitCost', 'trueCost', 'fillRate', 'hrExposure', 'envIndex']) {
    const y = runs.map(r => r[o]);
    out[o] = Object.entries(inputs).map(([k, x]) => ({ input: k, rho: spearman(x, y) })).sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho));
  }
  return out;
}

/** Scenario discovery: which lever ranges show up in the best quarter of explored runs. */
export function usefulRanges(rows) {
  const cost = rows.map(r => r.o.unitCost), fill = rows.map(r => r.o.fillRate), hr = rows.map(r => r.o.hrExposure), env = rows.map(r => r.o.envIndex);
  const z = (a) => { const m = mean(a), sd = Math.sqrt(mean(a.map(v => (v - m) ** 2))) || 1; return a.map(v => (v - m) / sd); };
  const sur = rows.map(r => r.o.surprises);
  const zc = z(rows.map(r => r.o.trueCost)), zf = z(fill), zh = z(hr), ze = z(env), zs = z(sur);
  // Balanced score: cheap (incl. lost sales), reliable, low harm, low environmental pressure, few surprises. The weights are a value judgement and are shown in the UI.
  const score = rows.map((_, i) => -zc[i] + zf[i] - zh[i] - 0.5 * ze[i] - 0.5 * zs[i]);
  const cut = pct(score, .75);
  const good = rows.filter((_, i) => score[i] >= cut);
  const lev = {};
  for (const k of Object.keys(LEVERS)) {
    const all = rows.map(r => r.s[k]), g = good.map(r => r.s[k]);
    lev[k] = { goodP10: pct(g, .1), goodP50: pct(g, .5), goodP90: pct(g, .9), allP50: pct(all, .5),
      rhoCost: spearman(all, rows.map(r => r.o.trueCost)), rhoFill: spearman(all, fill), rhoHR: spearman(all, hr), rhoEnv: spearman(all, env), rhoSurprise: spearman(all, sur) };
  }
  return { lev, nGood: good.length };
}

/** Outcome by quintile of each lever: shows where returns flatten out. */
export function marginals(rows, bins = 5) {
  const out = {};
  for (const [k, L] of Object.entries(LEVERS)) {
    const edges = Array.from({ length: bins + 1 }, (_, i) => L.min + (L.max - L.min) * i / bins);
    out[k] = [];
    for (let b = 0; b < bins; b++) {
      const sel = rows.filter(r => k === 'dualPort' ? (b < bins / 2 ? r.s[k] === 0 : r.s[k] === 1) : r.s[k] >= edges[b] && (b === bins - 1 ? r.s[k] <= edges[b + 1] : r.s[k] < edges[b + 1]));
      if (!sel.length) continue;
      out[k].push({ lo: edges[b], hi: edges[b + 1], n: sel.length, trueCost: mean(sel.map(r => r.o.trueCost)), fill: mean(sel.map(r => r.o.fillRate)),
        hr: mean(sel.map(r => r.o.hrExposure)), env: mean(sel.map(r => r.o.envIndex)), surprise: mean(sel.map(r => r.o.surprises > 0 ? 1 : 0)) });
    }
    if (k === 'dualPort') out[k] = out[k].filter((x, i, a) => a.findIndex(y => y.n === x.n && y.fill === x.fill) === i);
  }
  return out;
}

/** Automated "what might you be missing" checks. Each returns evidence, not opinion. */
export function findings(worlds, res, S) {
  const F = [];
  const o = res.original, rb = res.rebuilt, rp = res.replace;
  // 1. Common-mode failure across the two islands
  const rhoIsl = spearman(o.map(r => r.stockoutA), o.map(r => r.stockoutB));
  const both = mean(o.map(r => r.anyStockoutA && r.anyStockoutB ? 1 : 0));
  F.push({ id: 'common', title: 'The two islands are not independent', metric: `ρ = ${rhoIsl.toFixed(2)}`,
    text: `Under the original strategy, North and South Island shortages move together (Spearman ρ ${rhoIsl.toFixed(2)}); in ${(both * 100).toFixed(0)}% of runs both run short in the same year. They share one cobalt corridor, so diversifying markets does not diversify supply risk.` });
  // 2. What "cheap" leaves out: lost sales, and the bad years
  const cheaper = S.original.unitCost.p50 < S.rebuilt.unitCost.p50;
  const flip = cheaper && S.original.trueCost.p50 > S.rebuilt.trueCost.p50;
  F.push({ id: 'tail', title: flip ? 'The cheapest strategy is only cheap if you ignore lost sales' : 'Cost per pack sold hides lost sales',
    metric: `$${S.original.trueCost.p50.toFixed(2)} vs $${S.rebuilt.trueCost.p50.toFixed(2)}`,
    text: `Per pack actually sold, the original strategy costs $${S.original.unitCost.p50.toFixed(2)} against $${S.rebuilt.unitCost.p50.toFixed(2)} for the rebuilt one (median). Counting the margin lost on packs it fails to deliver, it costs $${S.original.trueCost.p50.toFixed(2)} against $${S.rebuilt.trueCost.p50.toFixed(2)}, and in its worst 5% of years $${S.original.cvar95True.toFixed(2)} against $${S.rebuilt.cvar95True.toFixed(2)}. ${flip ? 'The ranking flips once lost sales are counted.' : 'The gap narrows once lost sales are counted.'}` });
  // 3. Surprise: harm you don't see until it hurts
  F.push({ id: 'surprise', title: 'Most harm is invisible until someone else finds it', metric: `${(S.original.pSurprise * 100).toFixed(0)}% → ${(S.rebuilt.pSurprise * 100).toFixed(0)}%`,
    text: `With low traceability, outsiders expose a labour problem first in ${(S.original.pSurprise * 100).toFixed(0)}% of years, which then triggers detentions and lost sales. With high traceability that falls to ${(S.rebuilt.pSurprise * 100).toFixed(0)}%. Traceability's value shows up mainly in these surprise years, not in the average cost.` });
  // 4. Replacing the source: compare only years WITH a quota shock, switching overlapped vs not
  const q = rp.filter((r, i) => worlds[i].quota);
  const ov = q.filter(r => r.altOverlapQuota), nov = q.filter(r => !r.altOverlapQuota);
  if (ov.length > 5 && nov.length > 5) {
    const a = mean(ov.map(r => r.anyStockoutA ? 1 : 0)), b = mean(nov.map(r => r.anyStockoutA ? 1 : 0));
    F.push({ id: 'replace', title: a > b ? 'Switching mines is riskiest exactly when you need it' : 'Switching mines did not add shortage risk here',
      metric: `${(a * 100).toFixed(0)}% vs ${(b * 100).toFixed(0)}%`,
      text: `Among years with an export-quota shock, when the new mine was still being onboarded during the shock (${ov.length} runs) North Island ran short in ${(a * 100).toFixed(0)}% of them, against ${(b * 100).toFixed(0)}% when onboarding was already complete (${nov.length} runs). ${a > b ? 'Replacing a source needs a transition buffer, not just a new contract.' : ''}` });
  }
  // 5. Red tape × safety stock interaction
  const hiRT = worlds.map(w => w.redTape > 14 || !!w.freeze);
  const pS = (runs, mask) => { const sel = runs.filter((_, i) => mask[i]); return sel.length ? mean(sel.map(r => r.anyStockoutA || r.anyStockoutB ? 1 : 0)) : 0; };
  const lowBuf = res.original, highBuf = res.resilient;
  const t = { lowBufHiRT: pS(lowBuf, hiRT), lowBufLoRT: pS(lowBuf, hiRT.map(x => !x)), hiBufHiRT: pS(highBuf, hiRT), hiBufLoRT: pS(highBuf, hiRT.map(x => !x)) };
  F.push({ id: 'redtape', title: 'Red tape only bites when buffers are thin', metric: `${(t.lowBufHiRT * 100).toFixed(0)}% vs ${(t.hiBufHiRT * 100).toFixed(0)}%`, table: t,
    text: `In heavy-red-tape years, a shortage somewhere occurs in ${(t.lowBufHiRT * 100).toFixed(0)}% of runs with 2 weeks of stock, against ${(t.hiBufHiRT * 100).toFixed(0)}% with 8 weeks and a second route. Delays and thin buffers multiply rather than add.` });
  // 6. Environmental pressure moves to other materials
  const envCut = 1 - S.rebuilt.envIndex.p50 / S.original.envIndex.p50, envReplace = 1 - S.replace.envIndex.p50 / S.original.envIndex.p50;
  F.push({ id: 'env', title: 'A cobalt-only fix leaves the nickel problem untouched', metric: `−${(envReplace * 100).toFixed(0)}% vs −${(envCut * 100).toFixed(0)}%`,
    text: `Replacing the cobalt mine cuts environmental pressure by only ${(envReplace * 100).toFixed(0)}%, because most of it sits in South Island's nickel. The rebuilt strategy, which also moves some nickel, cuts it by ${(envCut * 100).toFixed(0)}%. A cobalt-focused lens misses where the damage is.` });
  return F;
}

// ───────── Isolated agents ─────────
// Each agent receives ONLY the summary statistics for its own mandate (an information
// partition) and a fixed decision rule. No agent sees another agent's view or stance.
export const AGENT_VIEWS = {
  procurement: { sees: ['unitCost', 'fillRate'], rule: (v, b) => (v.unitCost.p50 <= b.unitCost.p50 * 1.06 && v.fillRate.p50 >= 0.95) ? 'support' : v.unitCost.p50 <= b.unitCost.p50 * 1.1 ? 'conditional' : 'object' },
  humanrights: { sees: ['hrExposure', 'surprises'], rule: (v, b) => v.hrExposure.p50 <= b.hrExposure.p50 * 0.5 ? 'support' : v.hrExposure.p50 <= b.hrExposure.p50 * 0.8 ? 'conditional' : 'object' },
  environment: { sees: ['envIndex'], rule: (v, b) => v.envIndex.p50 <= b.envIndex.p50 * 0.8 ? 'support' : v.envIndex.p50 <= b.envIndex.p50 * 0.95 ? 'conditional' : 'object' },
  compliance:  { sees: ['surprises', 'stockoutA'], rule: (v, b) => v.surprises.mean <= b.surprises.mean * 0.5 ? 'support' : v.surprises.mean <= b.surprises.mean * 0.8 ? 'conditional' : 'object' },
  investigation: { sees: ['surprises'], rule: (v) => v.surprises.mean < 0.1 ? 'support' : v.surprises.mean < 0.2 ? 'conditional' : 'object' },
  resilience:  { sees: ['fillRate', 'stockoutA', 'stockoutB'], rule: (v, b) => v.fillRate.p5 >= 0.97 ? 'support' : v.fillRate.p5 >= b.fillRate.p5 ? 'conditional' : 'object' },
};

export function isolatedVerdicts(S) {
  const base = S.original; const V = {};
  for (const [agent, def] of Object.entries(AGENT_VIEWS)) {
    V[agent] = {};
    for (const k of Object.keys(S)) {
      const view = Object.fromEntries(def.sees.map(o => [o, S[k][o]]));      // the only data this agent gets
      const bview = Object.fromEntries(def.sees.map(o => [o, base[o]]));
      V[agent][k] = def.rule(view, bview);
    }
  }
  // Bleed check: if agents' stances are highly correlated across strategies, their objectives are not independent.
  const score = { support: 1, conditional: 0.5, object: 0 };
  const agents = Object.keys(V), strategies = Object.keys(S);
  const vec = (a) => strategies.map(s => score[V[a][s]]);
  let pairs = 0, agree = 0;
  for (let i = 0; i < agents.length; i++) for (let j = i + 1; j < agents.length; j++) { pairs++; if (vec(agents[i]).every((x, k) => x === vec(agents[j])[k])) agree++; }
  return { V, identicalPairs: agree, pairs };
}
