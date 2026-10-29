// Evening auctions: sell your own work or bid on famous artworks.
import { OLD_MASTERS, FIRST_NAMES, LAST_NAMES } from '../data/people.js';
import { STYLES, THEMES } from '../data/art.js';
import { RNG, rand, hashStr } from '../core/rng.js';
import { niceRound } from '../core/format.js';
import { estimateValue } from './economy.js';

export const COMMISSION = 0.12;
export const BUYER_PREMIUM = 0.1;

export function famousBaseValue(level, fame, rng) {
  return niceRound(15000 * Math.pow(3.6, Math.max(0, level - 2)) * fame * rng.range(0.7, 1.5));
}

export function generateFamousLot(state, rng = rand) {
  const m = rng.pick(OLD_MASTERS);
  const theme = rng.pick(m.themes);
  const th = THEMES[theme];
  const st = STYLES[m.style];
  const id = `f${state.nextId++}`;
  const level = Math.max(2, state.prestige.level);
  const yearMatch = m.years.match(/(\d{4})[–-](\d{4})/);
  const year = yearMatch ? rng.int(+yearMatch[1] + 20, +yearMatch[2] - 2) : rng.int(2005, 2024);
  const p = {
    id, seed: hashStr(id + state.meta.seed + rng.next()),
    style: m.style, theme, palette: rng.pick(th.palettes), brush: rng.pick(st.brushes),
    technique: rng.pick(st.techniques), size: rng.pick(['medium', 'large', 'large', 'monumental']),
    material: 'linen', frame: rng.pick(st.frames.filter(f => f !== 'none')) || 'gold',
    orient: th.orient,
    q: rng.int(80, 96), o: rng.int(62, 92), e: rng.int(72, 96),
    rarity: rng.chance(0.35) ? 'legendary' : 'epic', inspired: 0, finesse: 0.95,
    cost: 0, createdDay: state.time.day, artist: m.name, year, own: false, famous: true,
    reviews: [], location: 'lot', slotId: null, askingPrice: 0, forSale: false,
    popularity: 30, views: 0, mystique: 2, viral: 0, praise: 0, complaints: 0, condition: rng.int(82, 100),
    valueHistory: [], stages: {}, fit: { technique: 1, palette: 1, frame: 1 },
  };
  p.baseValue = famousBaseValue(level, m.fame, rng);
  const titles = {
    landscape: ['Wheatfield at Dusk', 'The Road to Arles', 'Hills Above the Lake', 'Poplars in Wind'],
    seascape: ['Storm off the Cape', 'Harbour at Dawn', 'The Last Fishing Fleet', 'Calm at Étretat'],
    portrait: ['Lady with a Pearl Comb', 'The Merchant’s Daughter', 'Self-Portrait in Grey', 'The Silent Cardinal'],
    stilllife: ['Lemons and a Silver Ewer', 'Vanitas with Tulips', 'Breakfast Piece'],
    mythology: ['The Abduction of Europa', 'Venus Rising', 'Icarus Descending', 'The Judgement of Paris'],
    cityscape: ['Night on the Boulevard', 'Rain over the Bridges', 'Electric City'],
    architecture: ['Composition with Facades', 'The Red Tower', 'Arcade in Blue'],
    cosmic: ['Black Square Variations', 'Orbits No. 9', 'Signal / Noise'],
    nature: ['Water Lilies, Evening', 'The Orchard Wall', 'Garden Study'],
  };
  p.name = rng.pick(titles[theme] || ['Untitled']);
  p.history = `${m.name} (${m.years}). Painted around ${year}. Consigned from a private European collection; exhibited widely and long unseen in public.`;
  return p;
}

// Bidders for a lot: maxima scattered around the value, with the occasional whale.
export function makeBidders(value, rng, opts = {}) {
  const n = rng.int(3, 6) + (opts.extra || 0);
  const bidders = [];
  for (let i = 0; i < n; i++) {
    let m = value * Math.exp(rng.gauss(-0.05, 0.22)) * (opts.mult || 1);
    if (rng.chance(0.12)) m *= rng.range(1.4, 2.4);
    bidders.push({
      id: i, name: rng.chance(0.3) ? `Phone bidder ${rng.int(1, 9)}` : `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`,
      paddle: rng.int(100, 899), max: Math.round(m), active: true,
    });
  }
  return bidders;
}

export class AuctionSession {
  constructor({ lot, mode, state, rng = rand, reserve = 0, appraiser = 0 }) {
    this.lot = lot;
    this.mode = mode; // 'sell' or 'buy'
    this.state = state;
    this.rng = rng;
    this.value = estimateValue(lot, state);
    this.reserve = reserve;
    const extra = lot.rarity === 'legendary' ? 2 : lot.rarity === 'epic' ? 1 : 0;
    this.bidders = makeBidders(this.value, rng, { extra, mult: 1 + appraiser * 0.05 });
    this.price = niceRound(this.value * (mode === 'buy' ? 0.55 : 0.45));
    this.leader = null; // bidder object or 'you'
    this.countdown = 0;
    this.log = [];
    this.done = false;
    this.result = null;
  }
  increment() {
    const p = this.price;
    if (p < 1000) return Math.max(10, niceRound(p * 0.1));
    return niceRound(p * 0.06);
  }
  nextPrice() { return this.leader ? this.price + this.increment() : this.price; }

  step() {
    if (this.done) return null;
    const next = this.nextPrice();
    const willing = this.bidders.filter(b => b.active && b.max >= next && b !== this.leader);
    for (const b of this.bidders) if (b.active && b.max < next && b !== this.leader) b.active = false;
    if (willing.length && this.rng.chance(this.countdown > 0 ? 0.6 : 0.92)) {
      const b = this.rng.pick(willing);
      this.price = next;
      this.leader = b;
      this.countdown = 0;
      const ev = { kind: 'bid', who: b.name, paddle: b.paddle, price: this.price };
      this.log.push(ev);
      return ev;
    }
    this.countdown++;
    if (this.countdown >= 4) return this.finish();
    const ev = { kind: 'call', n: this.countdown, price: this.price };
    this.log.push(ev);
    return ev;
  }

  playerBid() {
    if (this.done || this.mode !== 'buy') return null;
    const next = this.nextPrice();
    this.price = next;
    this.leader = 'you';
    this.countdown = 0;
    const ev = { kind: 'bid', who: 'You', paddle: 1, price: this.price, you: true };
    this.log.push(ev);
    return ev;
  }

  finish() {
    this.done = true;
    let res;
    if (!this.leader) res = { sold: false, price: 0 };
    else if (this.mode === 'sell' && this.price < this.reserve) res = { sold: false, price: this.price, reserveNotMet: true };
    else res = { sold: true, price: this.price, winner: this.leader === 'you' ? 'you' : this.leader.name };
    this.result = res;
    const ev = { kind: 'end', ...res };
    this.log.push(ev);
    return ev;
  }

  // Run to completion instantly (when the player skips watching).
  simulate() {
    let guard = 0;
    while (!this.done && guard++ < 500) this.step();
    return this.result;
  }
}

export function auctionLotsForDay(state, day) {
  const rng = new RNG(hashStr(`${state.meta.seed}:lots:${day}`));
  const n = state.prestige.level >= 4 ? 3 : 2;
  const lots = [];
  for (let i = 0; i < n; i++) lots.push(generateFamousLot(state, rng));
  return lots;
}
