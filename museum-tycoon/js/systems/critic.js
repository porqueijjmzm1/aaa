// Critic evaluation: a weighted, biased, noisy judgement that produces a 1-10
// rating and feedback written from the painting's actual attributes.
import { CRITIC_BY_ID, PHRASES } from '../data/critics.js';
import { STYLES, THEMES, PALETTES, TECHNIQUES, BRUSHES, FRAMES, RATING_MULT, ratingLabel } from '../data/art.js';
import { clamp, rand } from '../core/rng.js';
import { trendFor } from './economy.js';

export function rawScore(p, critic, state, rng = rand) {
  const trend = trendFor(state, p.style, p.theme);
  const dn = clamp(((trend - 0.6) / 1.3) * 100, 0, 100);
  const w = critic.w;
  let raw = w.q * p.q + w.o * p.o + w.e * p.e + w.d * dn;
  raw += critic.styleBias[p.style] || 0;
  raw += critic.themeBias[p.theme] || 0;
  raw += critic.harsh || 0;
  raw += (p.fit?.technique || 0) * 1.5 + (p.fit?.palette || 0) * 1.2 + (p.fit?.frame || 0) * 0.8;
  if (p.rarity === 'legendary') raw += 3;
  raw += rng.gauss(0, critic.variance);
  return { raw, demandScore: dn };
}

// raw <18 -> 1, 18-28 -> 2 ... 78-88 -> 8, 88-97 -> 9. A 10 needs 97+ and some luck.
export function ratingFromRaw(raw, rng = rand) {
  if (raw >= 97) {
    const p = raw >= 103 ? 0.6 : raw >= 99.5 ? 0.35 : 0.18;
    return rng.chance(p) ? 10 : 9;
  }
  return clamp(1 + Math.floor((raw - 8) / 10), 1, 9);
}

function fill(t, ctx) {
  return t.replace(/\{(\w+)\}/g, (_, k) => (ctx[k] !== undefined ? ctx[k] : `{${k}}`));
}
const band = v => (v >= 70 ? 'high' : v >= 45 ? 'mid' : 'low');

export function evaluate(p, criticId, state, rng = rand) {
  const critic = CRITIC_BY_ID[criticId];
  const { raw, demandScore } = rawScore(p, critic, state, rng);
  const rating = ratingFromRaw(raw, rng);
  const ctx = {
    name: p.name,
    style: STYLES[p.style].name.toLowerCase(),
    theme: THEMES[p.theme].name.toLowerCase(),
    palette: PALETTES[p.palette].name,
    technique: TECHNIQUES[p.technique].name.toLowerCase(),
    brush: BRUSHES[p.brush].name.toLowerCase(),
    frame: FRAMES[p.frame].name.toLowerCase(),
  };
  const lines = [];
  lines.push(fill(rng.pick(critic.intros), ctx));

  const bias = critic.styleBias[p.style] || 0;
  if (bias >= 7 && critic.love.length) lines.push(fill(rng.pick(critic.love), ctx));
  if (bias <= -7 && critic.hate.length) lines.push(fill(rng.pick(critic.hate), ctx));

  // Order observations by what this critic cares about most.
  const obs = [
    { k: 'quality', v: p.q, w: critic.w.q },
    { k: 'originality', v: p.o, w: critic.w.o },
    { k: 'emotion', v: p.e, w: critic.w.e },
  ].sort((a, b) => b.w - a.w);
  const used = new Set();
  for (const o of obs.slice(0, 2)) {
    const t = rng.pick(PHRASES[o.k][band(o.v)]);
    if (!used.has(t)) { lines.push(fill(t, ctx)); used.add(t); }
  }
  // contrast: mention the weakest attribute if it differs a lot from the strongest
  const sorted = [...obs].sort((a, b) => a.v - b.v);
  if (sorted[2].v - sorted[0].v > 22 && !obs.slice(0, 2).includes(sorted[0])) {
    lines.push(fill(rng.pick(PHRASES[sorted[0].k][band(sorted[0].v)]), ctx).replace(/^./, c => 'Yet ' + c.toLowerCase()));
  }

  const details = [];
  if (p.fit?.technique >= 1) details.push(fill(rng.pick(PHRASES.synergyGood), ctx));
  else if (p.fit?.technique < 0) details.push(fill(rng.pick(PHRASES.synergyBad), ctx));
  if (p.fit?.palette > 0) details.push(fill(rng.pick(PHRASES.paletteGood), ctx));
  else if (p.fit?.palette < 0) details.push(fill(rng.pick(PHRASES.paletteBad), ctx));
  if (p.fit?.frame > 0 && rng.chance(0.5)) details.push(fill(rng.pick(PHRASES.frameGood), ctx));
  else if (p.fit?.frame < 0) details.push(fill(rng.pick(PHRASES.frameBad), ctx));
  if (details.length) lines.push(...rng.shuffle(details).slice(0, 2));
  if (p.inspired) lines.push(rng.pick(PHRASES.inspired));
  if (critic.w.d >= 0.3 || rng.chance(0.25)) {
    if (demandScore > 55) lines.push(fill(rng.pick(PHRASES.market.high), ctx));
    else if (demandScore < 25) lines.push(fill(rng.pick(PHRASES.market.low), ctx));
  }
  const vb = rating >= 10 ? 'legendary' : rating >= 8 ? 'great' : rating >= 6 ? 'good' : rating >= 4 ? 'mid' : 'low';
  lines.push(rng.pick(critic.verdicts[vb]));

  return {
    criticId, rating, raw: Math.round(raw * 10) / 10,
    label: ratingLabel(rating),
    text: lines.join(' '),
    scores: { q: p.q, o: p.o, e: p.e, d: Math.round(demandScore) },
    day: state.time.day,
  };
}

// Combined value multiplier from all reviews a painting has received.
export function criticMultiplier(p) {
  if (!p.reviews || !p.reviews.length) return 0.9;
  const mults = p.reviews.map(r => {
    const c = CRITIC_BY_ID[r.criticId];
    const inf = c ? c.influence : 1;
    return 1 + (RATING_MULT[r.rating] - 1) * inf;
  }).sort((a, b) => b - a);
  let m = mults[0];
  for (let i = 1; i < mults.length; i++) {
    if (mults[i] >= 2) m *= 1.08; // a second strong opinion builds consensus
    if (mults[i] < 0.6) m *= 0.92; // a damning review lingers
  }
  return m;
}

export function bestRating(p) {
  if (!p.reviews || !p.reviews.length) return 0;
  return Math.max(...p.reviews.map(r => r.rating));
}
