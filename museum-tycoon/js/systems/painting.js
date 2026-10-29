// Painting creation: attributes, cost, rarity, names and provenance.
import { STYLES, THEMES, PALETTES, BRUSHES, TECHNIQUES, SIZES, MATERIALS, FRAMES } from '../data/art.js';
import { UPGRADES } from '../data/museum.js';
import { RNG, clamp, rand, hashStr } from '../core/rng.js';

export const DEFAULT_PARAMS = {
  style: 'impressionism', theme: 'landscape', palette: 'sunset', brush: 'round',
  technique: 'alla_prima', size: 'small', material: 'cotton', frame: 'simple',
};

export function artistLevel(xp) {
  // level n requires 60 * n^1.6 xp in total
  let lvl = 1;
  while (lvl < 30 && xp >= Math.round(60 * Math.pow(lvl, 1.6))) lvl++;
  return lvl;
}
export function xpForLevel(lvl) { return lvl <= 1 ? 0 : Math.round(60 * Math.pow(lvl - 1, 1.6)); }

export function productionCost(params) {
  const size = SIZES[params.size];
  const area = size.area;
  const frameScale = Math.sqrt(area);
  return Math.round(
    size.cost +
    MATERIALS[params.material].cost * area +
    BRUSHES[params.brush].cost +
    TECHNIQUES[params.technique].cost * (0.6 + area * 0.4) +
    FRAMES[params.frame].cost * frameScale +
    (PALETTES[params.palette].cost || 0) * area
  );
}

function techniqueFit(params) {
  const st = STYLES[params.style];
  let fit = 0;
  if (st.techniques.includes(params.technique)) fit += 1;
  else if (params.technique !== 'alla_prima') fit -= 0.6;
  if (st.brushes.includes(params.brush)) fit += 0.5;
  return fit;
}
function paletteFit(params) {
  const th = THEMES[params.theme];
  if (th.palettes.includes(params.palette)) return 1;
  if (th.bad.includes(params.palette)) return -1;
  return 0;
}
function frameFit(params) {
  const st = STYLES[params.style];
  if (st.frames.includes(params.frame)) return 1;
  if ((params.frame === 'baroque' || params.frame === 'gold') && ['experimental', 'modern', 'abstract'].includes(params.style)) return -1;
  if (params.frame === 'none' && ['classical', 'realism'].includes(params.style)) return -1;
  return 0;
}

export function comboKey(p) { return `${p.style}|${p.theme}|${p.palette}|${p.technique}`; }

// Hints shown in the studio before painting.
export function previewHints(params, state) {
  const hints = [];
  const tf = techniqueFit(params);
  const pf = paletteFit(params);
  const ff = frameFit(params);
  const st = STYLES[params.style], th = THEMES[params.theme];
  if (st.techniques.includes(params.technique)) hints.push({ good: true, text: `${TECHNIQUES[params.technique].name} suits ${st.name}` });
  else if (params.technique !== 'alla_prima') hints.push({ good: false, text: `${TECHNIQUES[params.technique].name} is an odd fit for ${st.name}` });
  if (st.brushes.includes(params.brush)) hints.push({ good: true, text: `${BRUSHES[params.brush].name} works well here` });
  if (pf > 0) hints.push({ good: true, text: `${PALETTES[params.palette].name} flatters a ${th.name.toLowerCase()}` });
  if (pf < 0) hints.push({ good: false, text: `${PALETTES[params.palette].name} clashes with ${th.name.toLowerCase()}` });
  if (ff > 0) hints.push({ good: true, text: `${FRAMES[params.frame].name} frame matches the style` });
  if (ff < 0) hints.push({ good: false, text: `${FRAMES[params.frame].name} frame feels wrong for ${st.name}` });
  const used = state.combos[comboKey(params)] || 0;
  if (used === 0) hints.push({ good: true, text: 'A fresh combination — originality bonus' });
  else if (used >= 2) hints.push({ good: false, text: `You have painted this combination ${used}× — less original` });
  const trend = state.market.trends.style[params.style]?.v ?? 1;
  if (trend > 1.2) hints.push({ good: true, text: `${st.name} is trending (${Math.round(trend * 100)}%)` });
  if (trend < 0.85) hints.push({ good: false, text: `${st.name} is out of fashion (${Math.round(trend * 100)}%)` });
  return { hints, techniqueFit: tf, paletteFit: pf, frameFit: ff };
}

// mini: minigame accuracy per stage, 0..1 (1 = perfect)
export function stageBonus(m) {
  if (m >= 0.92) return { label: 'Perfect', bonus: 10 };
  if (m >= 0.75) return { label: 'Great', bonus: 6 };
  if (m >= 0.5) return { label: 'Good', bonus: 2 };
  if (m >= 0.25) return { label: 'Okay', bonus: -2 };
  return { label: 'Miss', bonus: -6 };
}

export function createPainting(state, params, mini, rng = rand) {
  const st = STYLES[params.style], th = THEMES[params.theme];
  const br = BRUSHES[params.brush], te = TECHNIQUES[params.technique];
  const sz = SIZES[params.size], ma = MATERIALS[params.material];
  const studio = UPGRADES.studio.tiers[state.museum.upgrades.studio] || UPGRADES.studio.tiers[0];
  const level = artistLevel(state.artist.xp);
  const skill = 24 + level * 1.8;
  const tf = techniqueFit(params), pf = paletteFit(params), ff = frameFit(params);
  const comp = stageBonus(mini.composition), color = stageBonus(mini.color), detail = stageBonus(mini.detail);
  const used = state.combos[comboKey(params)] || 0;
  const novelty = used === 0 ? 9 : used === 1 ? 2 : -Math.min(15, used * 3);

  let q = skill + st.q + br.q + te.q + sz.q + ma.q * 0.6 + studio.quality * 0.6 + tf * 4 + comp.bonus * 0.5 + detail.bonus * 0.8 + rng.gauss(0, 4);
  let o = 30 + rng.range(0, 30) + st.o + br.o + te.o + novelty + comp.bonus * 0.5 + level * 0.9 + rng.gauss(0, 4);
  let e = 22 + skill * 0.45 + st.e + br.e + te.e + th.e + sz.e + pf * 11 + color.bonus * 1.1 + rng.gauss(0, 4);

  // Inspiration: rare bursts that create unexpected masterpieces.
  let inspired = 0;
  const roll = rng.next();
  const inspChance = 0.05 + studio.quality * 0.002;
  if (roll < 0.007 + studio.quality * 0.0003) inspired = 2;
  else if (roll < inspChance) inspired = 1;
  if (inspired === 1) { q += rng.range(6, 11); o += rng.range(7, 13); e += rng.range(7, 13); }
  if (inspired === 2) { q += rng.range(14, 20); o += rng.range(16, 24); e += rng.range(16, 24); }

  q = clamp(Math.round(q), 1, 100);
  o = clamp(Math.round(o), 1, 100);
  e = clamp(Math.round(e), 1, 100);

  const total = (q + o + e) / 3;
  const rscore = rng.range(0, 58) + (total - 50) * 0.65 + ma.rarity + (params.size === 'monumental' ? 6 : 0) + inspired * 14;
  let rarity = 'common';
  if (rscore >= 86 || inspired === 2) rarity = 'legendary';
  else if (rscore >= 70) rarity = 'epic';
  else if (rscore >= 54) rarity = 'rare';
  else if (rscore >= 37) rarity = 'uncommon';

  const id = `p${state.nextId++}`;
  const seed = hashStr(id + ':' + state.meta.seed + ':' + Math.floor(rng.next() * 1e9));
  const nrng = new RNG(seed ^ 0x9e3779b9);
  const p = {
    id, seed, ...params,
    orient: th.orient,
    q, o, e, rarity, inspired,
    finesse: clamp((q - 8) / 88, 0, 1),
    cost: productionCost(params),
    createdDay: state.time.day,
    artist: state.meta.ownerName || 'You',
    own: true,
    reviews: [],
    location: 'storage', slotId: null,
    askingPrice: 0, forSale: true,
    popularity: 0, views: 0, mystique: 0, viral: 0, praise: 0,
    complaints: 0, condition: 100,
    valueHistory: [],
    stages: { composition: comp.label, color: color.label, detail: detail.label },
    fit: { technique: tf, palette: pf, frame: ff },
  };
  p.name = generateName(p, nrng);
  p.history = generateHistory(p, state, nrng);
  return p;
}

// ---------- Names ----------
const ADJ = ['Amber', 'Silent', 'Golden', 'Fading', 'Restless', 'Hidden', 'Crimson', 'Pale', 'Wandering', 'Velvet', 'Distant', 'Burning', 'Quiet', 'Electric', 'Forgotten', 'Luminous', 'Broken', 'Tender', 'Sacred', 'Infinite', 'Midnight', 'Gilded', 'Weightless', 'Secret'];
const NOUNS = {
  landscape: ['Hills', 'Valley', 'Horizon', 'Fields', 'Dusk', 'Meadow', 'Road', 'Highlands', 'Harvest', 'Morning'],
  portrait: ['Woman', 'Stranger', 'Muse', 'Gaze', 'Child', 'Old Man', 'Dancer', 'Widow', 'Poet', 'Sister'],
  stilllife: ['Pears', 'Vessel', 'Table', 'Lemons', 'Bouquet', 'Bottle', 'Candle', 'Grapes', 'Pitcher'],
  nature: ['Garden', 'Orchard', 'Blossoms', 'Forest', 'Lilies', 'Thicket', 'Bloom', 'Willows', 'Fern'],
  seascape: ['Tide', 'Harbour', 'Shore', 'Waves', 'Lighthouse', 'Sails', 'Reef', 'Cove', 'Current'],
  architecture: ['Cathedral', 'Arcade', 'Bridge', 'Colonnade', 'Tower', 'Courtyard', 'Facade', 'Stairway'],
  cityscape: ['City', 'Boulevard', 'Skyline', 'Metropolis', 'Rooftops', 'Avenue', 'Neon Rain', 'District'],
  mythology: ['Icarus', 'Persephone', 'Titan', 'Oracle', 'Medusa', 'Orpheus', 'Athena', 'Prometheus', 'Siren', 'Pegasus'],
  cosmic: ['Nebula', 'Orbit', 'Eclipse', 'Comet', 'Void', 'Constellation', 'Galaxy', 'Supernova', 'Moons'],
};
const ABSTRACT_TITLES = ['Composition', 'Study', 'Rhythm', 'Movement', 'Variation', 'Improvisation', 'Construction', 'Fugue'];
const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XII', 'XIV'];

export function generateName(p, rng) {
  const adj = rng.pick(ADJ);
  const noun = rng.pick(NOUNS[p.theme] || NOUNS.landscape);
  const palWord = { sunset: 'Ember', ocean: 'Blue', meadow: 'Green', earth: 'Umber', autumn: 'Ochre', pastel: 'Rose', mono: 'Grey', crimson: 'Red', nocturne: 'Cobalt', verdigris: 'Jade', royal: 'Gold', neon: 'Neon' }[p.palette] || 'Light';
  const r = rng.next();
  if (p.style === 'abstract' || p.style === 'modern' || p.style === 'experimental') {
    if (r < 0.45) return `${rng.pick(ABSTRACT_TITLES)} in ${palWord} No. ${rng.int(1, 48)}`;
    if (r < 0.7) return `${rng.pick(ABSTRACT_TITLES)} ${rng.pick(NUMERALS)} (${noun})`;
    return `${adj} ${noun}`;
  }
  if (p.theme === 'mythology') {
    const t = [`The Fall of ${noun}`, `${noun} Awakening`, `The Lament of ${noun}`, `${noun} at the Gates`, `The ${adj} ${noun}`];
    return rng.pick(t);
  }
  if (p.theme === 'portrait') {
    const t = [`Portrait of a ${adj} ${noun}`, `The ${noun} in ${palWord}`, `Study of a ${adj} ${noun}`, `${noun} by the Window`, `The ${adj} ${noun}`];
    return rng.pick(t);
  }
  const t = [
    `${adj} ${noun}`, `Whispers of the ${adj} ${noun}`, `${noun} in ${palWord}`, `The ${adj} ${noun}`,
    `Nocturne: ${noun}`, `${noun}, After the Rain`, `${noun} at First Light`, `Memory of a ${adj} ${noun}`,
  ];
  if (p.style === 'surrealism') t.push(`The Dream of the ${noun}`, `${noun} Without Gravity`, `The Persistence of ${noun}`);
  return rng.pick(t);
}

const MOODS = ['on a rainy afternoon', 'in a single sleepless night', 'over three patient sessions', 'just after dawn', 'with the radio playing old jazz', 'during a heatwave', 'while the city slept', 'after a long walk by the river'];
export function generateHistory(p, state, rng) {
  const parts = [];
  parts.push(`Painted in the studio on day ${p.createdDay}, ${rng.pick(MOODS)}.`);
  if (p.inspired === 2) parts.push('The artist later said the painting “seemed to paint itself”.');
  else if (p.inspired === 1) parts.push('A sudden flash of inspiration changed the composition halfway through.');
  if (p.stages.composition === 'Perfect') parts.push('The composition came together in one confident stroke.');
  if (p.stages.color === 'Miss') parts.push('The colours were reworked several times.');
  parts.push(`${SIZES[p.size].dims} on ${MATERIALS[p.material].name.toLowerCase()}, ${TECHNIQUES[p.technique].name.toLowerCase()}, in a ${FRAMES[p.frame].name.toLowerCase()} frame.`);
  return parts.join(' ');
}

// Real-world dimensions in metres for the 3D canvas (without frame).
export function canvasMeters(p) {
  const s = SIZES[p.size] || SIZES.medium;
  return p.orient === 'port' ? { w: s.h, h: s.w } : { w: s.w, h: s.h };
}
