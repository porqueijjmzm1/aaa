// Art market: valuation, trends, money flow and daily running costs.
import { STYLES, THEMES, SIZES, RARITY, FRAMES } from '../data/art.js';
import { ROOM_TYPES, UPGRADES } from '../data/museum.js';
import { clamp, rand } from '../core/rng.js';
import { niceRound } from '../core/format.js';
import { criticMultiplier } from './critic.js';

export function initMarket(rng = rand) {
  const mk = ids => Object.fromEntries(ids.map(id => {
    const v = clamp(1 + rng.gauss(0, 0.12), 0.75, 1.35);
    return [id, { v, hist: [Math.round(v * 100) / 100] }];
  }));
  return {
    trends: { style: mk(Object.keys(STYLES)), theme: mk(Object.keys(THEMES)) },
    supply: {},
    confidence: 1,
    news: [{ day: 1, text: 'Art market opens the season steady. Impressionism remains a crowd favourite.' }],
  };
}

export function trendFor(state, style, theme) {
  const s = state.market.trends.style[style]?.v ?? 1;
  const t = state.market.trends.theme[theme]?.v ?? 1;
  return s * 0.6 + t * 0.4;
}

export const intrinsic = p => p.q * 0.45 + p.o * 0.3 + p.e * 0.25;
export const artistMult = fame => 1 + Math.pow(Math.max(0, fame) / 150, 0.7);

export function roomBoost(state, p) {
  if (!p.slotId || p.location !== 'wall') return 1;
  const key = p.slotId.split(':').slice(0, 3).join(':');
  const type = state.museum.cells[key]?.type;
  return 1 + (ROOM_TYPES[type]?.valueBoost || 0);
}

// Market estimate of a painting today.
export function estimateValue(p, state) {
  const trend = trendFor(state, p.style, p.theme);
  const trendMult = 0.5 + 0.5 * trend;
  const pop = 1 + Math.min(100, p.popularity || 0) / 250;
  const mystique = 1 + Math.min(5, p.mystique || 0) * 0.05;
  const viral = 1 + (p.viral || 0);
  const praise = 1 + (p.praise || 0);
  const condition = 0.5 + (p.condition ?? 100) / 200;
  if (p.famous) {
    return niceRound(p.baseValue * trendMult * pop * mystique * praise * condition);
  }
  const I = intrinsic(p);
  const base = 160 * Math.pow(Math.max(5, I) / 40, 2.3);
  const v = base
    * (SIZES[p.size]?.value || 1)
    * (RARITY[p.rarity]?.mult || 1)
    * (FRAMES[p.frame]?.value || 1)
    * criticMultiplier(p)
    * trendMult
    * artistMult(state.artist.fame)
    * pop * mystique * viral * praise * condition
    * (state.market.confidence || 1)
    * roomBoost(state, p);
  return niceRound(Math.max(10, v));
}

export function suggestedPrice(p, state) {
  return niceRound(estimateValue(p, state) * 1.15);
}

export function transact(state, amount, cat, note = '') {
  amount = Math.round(amount);
  state.money += amount;
  state.ledger.push({ day: state.time.day, t: Math.round(state.time.minutes), amount, cat, note });
  if (state.ledger.length > 300) state.ledger.splice(0, state.ledger.length - 300);
  const bucket = amount >= 0 ? state.today.income : state.today.expenses;
  bucket[cat] = (bucket[cat] || 0) + Math.abs(amount);
  return amount;
}

export function canAfford(state, cost) { return state.money >= cost; }

export function displayedValue(state) {
  let v = 0;
  for (const p of Object.values(state.paintings)) if (p.location === 'wall') v += estimateValue(p, state);
  return v;
}
export function collectionValue(state) {
  let v = 0;
  for (const p of Object.values(state.paintings)) if (p.location === 'wall' || p.location === 'storage') v += estimateValue(p, state);
  return v;
}

export function dailyExpenses(state) {
  const up = state.museum.upgrades;
  const loc = up.location || 0;
  const rooms = Object.keys(state.museum.cells).length;
  const staff = state.staff.reduce((s, m) => s + m.salary, 0);
  const maintenance = Math.round((30 + 22 * rooms) * (1 + loc * 0.8));
  const climate = (UPGRADES.climate.tiers[up.climate]?.run || 0) * (1 + rooms * 0.05);
  let insurance = 0;
  if (up.security >= 1) insurance = Math.round(displayedValue(state) * 0.0005);
  return { staff, maintenance, climate: Math.round(climate), insurance, total: Math.round(staff + maintenance + climate + insurance) };
}

const BOOM = [
  '{X} revival! Collectors scramble for {x} works.',
  'A record auction sends {x} prices soaring.',
  'Influencers can’t stop posting {x} art. Demand spikes.',
  'Major museum announces a {x} retrospective. Prices climb.',
];
const CRASH = [
  'Critics declare {x} "tired". Prices slide.',
  'A forgery scandal rattles the {x} market.',
  'Collectors cool on {x}; galleries report slow sales.',
];

export function updateMarketDaily(state, rng = rand) {
  const m = state.market;
  const news = [];
  const step = (group, id) => {
    const t = m.trends[group][id];
    const supply = m.supply[id] || 0;
    let drift = rng.gauss(0, 0.045) + (1 - t.v) * 0.06 - supply * 0.012;
    for (const ex of state.exhibitions) if (ex.focus === id) drift += 0.025;
    t.v = clamp(t.v + drift, 0.55, 2.2);
    t.hist.push(Math.round(t.v * 100) / 100);
    if (t.hist.length > 30) t.hist.shift();
  };
  for (const id of Object.keys(m.trends.style)) step('style', id);
  for (const id of Object.keys(m.trends.theme)) step('theme', id);
  for (const k of Object.keys(m.supply)) { m.supply[k] *= 0.7; if (m.supply[k] < 0.05) delete m.supply[k]; }

  if (rng.chance(0.14)) {
    const group = rng.chance(0.65) ? 'style' : 'theme';
    const ids = Object.keys(m.trends[group]);
    const id = rng.pick(ids);
    const t = m.trends[group][id];
    const name = (group === 'style' ? STYLES : THEMES)[id].name;
    const up = t.v < 1.15 ? rng.chance(0.7) : rng.chance(0.35);
    const amt = rng.range(0.22, 0.5);
    t.v = clamp(t.v + (up ? amt : -amt), 0.55, 2.2);
    t.hist[t.hist.length - 1] = Math.round(t.v * 100) / 100;
    const tpl = rng.pick(up ? BOOM : CRASH);
    news.push({ day: state.time.day, up, text: tpl.replace('{X}', name).replace('{x}', name.toLowerCase()) });
  }

  // Market confidence follows how your recent sales compared with estimates.
  const recent = state.sales.slice(-12);
  if (recent.length >= 3) {
    const avg = recent.reduce((s, x) => s + x.price / Math.max(1, x.estimate), 0) / recent.length;
    m.confidence = clamp(0.92 + (avg - 1) * 0.35, 0.85, 1.2);
  }
  m.news.push(...news);
  if (m.news.length > 40) m.news.splice(0, m.news.length - 40);
  return news;
}

export function recordSupply(state, p) {
  state.market.supply[p.style] = (state.market.supply[p.style] || 0) + 1;
  state.market.supply[p.theme] = (state.market.supply[p.theme] || 0) + 0.5;
}

export function fameFromSale(price, estimate) {
  const ratio = clamp(price / Math.max(1, estimate), 0.4, 2.5);
  const lg = Math.log10(Math.max(10, price));
  return lg * lg * 0.45 * (0.6 + ratio * 0.4);
}

export function locationWealth(state) {
  return UPGRADES.location.tiers[state.museum.upgrades.location]?.wealth || 1;
}
