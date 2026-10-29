// Buyer negotiation. Each buyer has a hidden maximum price derived from the
// painting's market value, their taste, trust in critics, budget and personality.
import { PERSONALITIES, DIALOGUE } from '../data/people.js';
import { estimateValue } from './economy.js';
import { bestRating } from './critic.js';
import { clamp, rand } from '../core/rng.js';
import { money, niceRound } from '../core/format.js';

export function buyerValuation(p, buyer, state, rng = rand) {
  const ev = estimateValue(p, state);
  let pv = ev;
  if (buyer.prefs.styles.includes(p.style)) pv *= 1.3;
  if (buyer.prefs.dislike === p.style) pv *= 0.65;
  if (buyer.prefs.theme === p.theme) pv *= 1.18;
  const rated = bestRating(p);
  if (!rated) pv *= 1 - buyer.critSens * 0.3;
  else pv *= 1 + (rated - 5) * 0.045 * buyer.critSens;
  if (buyer.archetype === 'billionaire' && (p.rarity === 'epic' || p.rarity === 'legendary')) pv *= rng.range(1.3, 2.0);
  if (buyer.archetype === 'celebrity' && p.e >= 70) pv *= 1.25;
  if (buyer.archetype === 'collector' && p.rarity !== 'common') pv *= 1.1;
  if (buyer.archetype === 'investor') pv *= 0.85 + (state.market.trends.style[p.style]?.v ?? 1) * 0.2;
  if (buyer.archetype === 'bargain') pv *= 0.85;
  if (buyer.inVip) pv *= 1.12;
  if (p.famous && buyer.wealthy) pv *= 1.15;
  if (buyer.relationship) pv *= 1 + clamp(buyer.relationship, -50, 100) / 400;
  pv *= Math.exp(rng.gauss(0, 0.15));
  const pers = PERSONALITIES[buyer.personality] || PERSONALITIES.casual;
  const flex = rng.range(pers.flex[0], pers.flex[1]);
  const maxPay = Math.max(5, Math.min(buyer.budget, pv * (1 + flex)));
  return { ev, pv: Math.round(pv), maxPay: Math.round(maxPay) };
}

const fill = (t, ctx) => t.replace(/\{(\w+)\}/g, (_, k) => ctx[k] ?? '');

export class Negotiation {
  constructor({ painting, buyer, state, rng = rand, hintLevel = 0 }) {
    this.p = painting;
    this.b = buyer;
    this.state = state;
    this.rng = rng;
    this.pers = PERSONALITIES[buyer.personality] || PERSONALITIES.casual;
    const val = buyer.valuation || buyerValuation(painting, buyer, state, rng);
    this.estimate = val.ev;
    this.maxPay = val.maxPay;
    this.asking = Math.max(1, Math.round(painting.askingPrice || val.ev * 1.15));
    this.maxPatience = rng.int(this.pers.patience[0], this.pers.patience[1]);
    this.patience = this.maxPatience;
    this.interest = 65 + rng.range(0, 30);
    this.offer = 0;
    this.lastCounter = this.asking;
    this.history = [];
    this.status = 'open';
    this.round = 0;
    this.finalOffer = false;
    this.price = 0;
    this.timer = this.pers.timer || 0;
    this.hintLevel = hintLevel;
    if (hintLevel > 0) {
      const err = hintLevel >= 2 ? 0.1 : 0.25;
      this.hint = {
        low: niceRound(this.maxPay * (1 - err * rng.range(0.5, 1))),
        high: niceRound(this.maxPay * (1 + err * rng.range(0.5, 1))),
      };
    }
  }

  get mood() {
    if (this.status === 'sold') return 'happy';
    if (this.interest >= 60) return 'interested';
    if (this.interest >= 35) return 'neutral';
    if (this.interest >= 15) return 'annoyed';
    return 'angry';
  }

  ctx(extra = {}) {
    return { painting: this.p.name, offer: money(this.offer), asking: money(this.asking), ...extra };
  }
  say(text, kind = 'line') {
    this.history.push({ who: 'buyer', text, amount: this.offer, kind });
    return text;
  }
  line(group, extra) {
    const bank = DIALOGUE[group];
    let arr = bank;
    if (!Array.isArray(bank)) arr = bank[this.pers.id] || bank.default || Object.values(bank)[0];
    return fill(this.rng.pick(arr), this.ctx(extra));
  }

  open() {
    const { rng, pers } = this;
    if (this.asking <= this.maxPay * 0.95 && rng.chance(pers.direct)) {
      this.offer = this.asking;
      this.say(this.line('direct'), 'direct');
    } else {
      const base = Math.min(this.asking, this.maxPay);
      let o = base * rng.range(pers.open[0], pers.open[1]);
      o = Math.min(o, this.asking * 0.97);
      this.offer = Math.max(1, niceRound(o));
      this.say(this.line('greet'), 'offer');
    }
    return this.result();
  }

  result() {
    return { status: this.status, offer: this.offer, price: this.price, mood: this.mood, patience: this.patience, last: this.history[this.history.length - 1] };
  }

  _deal(price, group = 'acceptCounter') {
    this.status = 'sold';
    this.price = Math.round(price);
    this.offer = this.price;
    this.say(this.line(group, { counter: money(this.price) }), 'deal');
    this.satisfaction = clamp((this.maxPay - this.price) / Math.max(1, this.maxPay), 0, 1);
    this.say(this.line(this.satisfaction > 0.12 ? 'dealHappy' : 'dealHard'), 'after');
    return this.result();
  }
  _leave(group) {
    this.status = 'left';
    this.interest = Math.min(this.interest, 10);
    this.say(this.line(group), 'leave');
    return this.result();
  }
  _afterRound() {
    if (this.patience <= 0.01) return this._leave('leave');
    this.timer = this.pers.timer || 0;
    return this.result();
  }

  accept() {
    if (this.status !== 'open') return this.result();
    this.history.push({ who: 'you', amount: this.offer, kind: 'accept', text: `I accept ${money(this.offer)}.` });
    return this._deal(this.offer, 'acceptCounter');
  }

  counter(amount) {
    if (this.status !== 'open') return this.result();
    const { rng, pers } = this;
    const X = Math.max(1, Math.round(amount));
    this.round++;
    const prev = this.lastCounter;
    this.history.push({ who: 'you', amount: X, kind: 'counter', text: `How about ${money(X)}?` });
    this.lastCounter = X;
    if (X <= this.offer) return this._deal(X);

    if (pers.id === 'bargain' && X > this.offer * 1.2 && prev > X && (prev - X) / prev < 0.06 && rng.chance(0.5)) {
      return this._leave('bargainWalk');
    }
    const ratio = X / this.maxPay;
    if (ratio > pers.insultAt) {
      this.patience -= 2;
      this.interest -= 25;
      this.say(this.line('insulted', { counter: money(X) }), 'insulted');
      return this._afterRound();
    }
    let newOffer;
    if (X <= this.maxPay) {
      const gap = (X - this.offer) / Math.max(1, this.maxPay - this.offer);
      let pA = 0.12 + 0.85 * Math.pow(1 - clamp(gap, 0, 1), 1.4) + pers.accept + (this.patience <= 1.5 ? 0.12 : 0);
      if (X < prev) pA += 0.05;
      if (rng.chance(clamp(pA, 0.02, 0.97))) return this._deal(X);
      const goodwill = X < prev ? 1.15 : 1;
      newOffer = this.offer + (X - this.offer) * pers.concede * rng.range(0.8, 1.2) * goodwill;
      this.interest -= 3;
    } else {
      this.interest -= 7;
      if (this.offer >= this.maxPay * 0.97) {
        this.patience -= 0.4;
        this.finalOffer = true;
        this.patience -= 1;
        this.say(this.line('final'), 'final');
        return this._afterRound();
      }
      newOffer = this.offer + (this.maxPay - this.offer) * pers.concede * rng.range(0.8, 1.2);
    }
    newOffer = Math.min(niceRound(newOffer), Math.floor(this.maxPay), X - 1);
    if (newOffer > this.offer) this.offer = newOffer;
    this.patience -= 1;
    if (this.offer >= this.maxPay * 0.97) {
      this.finalOffer = true;
      this.say(this.line('final'), 'final');
    } else {
      this.say(this.line('concede'), 'offer');
    }
    return this._afterRound();
  }

  askMore() {
    if (this.status !== 'open') return this.result();
    const { rng, pers } = this;
    this.round++;
    this.history.push({ who: 'you', kind: 'ask', text: 'Could you improve your offer?' });
    if (this.offer < this.maxPay * 0.97) {
      const inc = (this.maxPay - this.offer) * rng.range(0.15, 0.35) * (pers.concede + 0.5);
      this.offer = Math.min(Math.floor(this.maxPay), niceRound(this.offer + inc));
      this.patience -= 0.8;
      this.interest -= 4;
      this.say(this.line('askMoreYes'), 'offer');
    } else {
      this.patience -= 1;
      this.interest -= 10;
      this.finalOffer = true;
      this.say(this.line('askMoreNo'), 'final');
    }
    return this._afterRound();
  }

  reject() {
    if (this.status !== 'open') return this.result();
    const { rng } = this;
    this.round++;
    this.history.push({ who: 'you', kind: 'reject', text: 'No, I can’t accept that.' });
    this.patience -= 1.5;
    this.interest -= 12;
    if (this.patience > 0 && this.offer < this.maxPay * 0.95) {
      this.offer = Math.min(Math.floor(this.maxPay), niceRound(this.offer + (this.maxPay - this.offer) * rng.range(0.3, 0.55)));
      this.say(this.line('rejectRaise'), 'offer');
      return this._afterRound();
    }
    return this._leave('leave');
  }

  refuse() {
    if (this.status !== 'open') return this.result();
    this.history.push({ who: 'you', kind: 'refuse', text: 'I’m sorry — it’s not for sale.' });
    this.status = 'refused';
    this.say(this.line('refuse'), 'leave');
    return this.result();
  }

  timeout() {
    if (this.status !== 'open') return this.result();
    return this._leave('timeout');
  }
}
