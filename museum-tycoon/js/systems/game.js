// The Game ties every system together: clock, money, paintings, rooms, staff,
// buyers, auctions, events and progression. All state changes go through here.
import { STYLES, THEMES, PALETTES, BRUSHES, TECHNIQUES, SIZES, MATERIALS, FRAMES, RARITY } from '../data/art.js';
import { CRITICS, CRITIC_BY_ID } from '../data/critics.js';
import { ROOM_TYPES, UPGRADES, STAFF_ROLES, CELL_BASE_COST } from '../data/museum.js';
import { FIRST_NAMES, LAST_NAMES, REVIEWS, REVIEW_COMPLAINTS } from '../data/people.js';
import { rand, clamp } from '../core/rng.js';
import { money, niceRound } from '../core/format.js';
import { buildLayout, buildableCells, parseKey, LOBBY_KEY } from './layout.js';
import { createPainting, productionCost, artistLevel, comboKey } from './painting.js';
import { evaluate, bestRating } from './critic.js';
import {
  estimateValue, suggestedPrice, transact, dailyExpenses, updateMarketDaily, recordSupply,
  fameFromSale, intrinsic, collectionValue, locationWealth,
} from './economy.js';
import { Negotiation } from './negotiation.js';
import { VisitorSim } from './visitorsim.js';
import { AuctionSession, auctionLotsForDay, COMMISSION, BUYER_PREMIUM } from './auction.js';
import { morningEvents, hourlyEvents, theftCheck } from './events.js';
import { addPrestige, checkAchievements, checkGoals, makeChallenges, checkChallenges, levelName } from './progression.js';
import { freshToday } from './state.js';

export const MIN_PER_SEC = 5; // game minutes per real second at 1x
export const OPEN = 9 * 60;
export const CLOSE = 20 * 60;
export const REPORT = 21 * 60;
export const AUCTION_TIME = 18 * 60;

export class Game {
  constructor(state, bus, settings = {}) {
    this.state = state;
    this.bus = bus;
    this.settings = settings;
    this.pauses = new Set();
    this.buyers = [];
    this.pendingEvents = [];
    this.layout = buildLayout(state.museum);
    this.sim = new VisitorSim(this);
    this._attractCache = { t: -1, v: 1 };
    this.rebuildSlotIndex();
    this.lastHour = Math.floor(state.time.minutes / 60);
    if (!state.challenges.list.length || state.challenges.day !== state.time.day) makeChallenges(state);
    if (state.candidates.day !== state.time.day) this.refreshCandidates();
    if (state.prestige.level >= 2 && state.auction.lotsDay !== state.time.day) this.refreshLots();
    this.checkProgress(true);
  }

  // ---------------- clock ----------------
  get paused() { return this.pauses.size > 0; }
  pause(reason) { this.pauses.add(reason); }
  resume(reason) { this.pauses.delete(reason); }
  setSpeed(s) { this.state.time.speed = clamp(s, 0, 4); this.bus.emit('speed', s); }
  isOpen() { const m = this.state.time.minutes; return m >= OPEN && m < CLOSE; }
  isNight() { const m = this.state.time.minutes; return m < 7 * 60 || m >= 20 * 60 + 30; }

  tick(dtReal) {
    const st = this.state;
    st.meta.playTime += dtReal;
    if (this.paused || st.time.speed <= 0) return;
    const m = st.time.minutes;
    const nightFast = (m >= REPORT || m < OPEN - 30) && this.sim.visitors.length === 0;
    const speed = st.time.speed * (nightFast ? 14 : 1);
    const dtSim = Math.min(dtReal, 0.1) * speed;
    const prev = m;
    st.time.minutes += dtSim * MIN_PER_SEC;
    const now = st.time.minutes;
    const crossed = t => prev < t && now >= t;

    if (crossed(OPEN)) this.openMuseum();
    if (crossed(CLOSE)) { this.sim.closeMuseum(); this.toast('The museum is closing. Visitors are heading out.', 'info'); }
    if (crossed(AUCTION_TIME)) this.startAuctionEvening();
    if (crossed(REPORT)) this.endDay();
    if (now >= 1440) {
      st.time.minutes -= 1440;
      this.newDay();
    }
    const hour = Math.floor(st.time.minutes / 60);
    if (hour !== this.lastHour) { this.lastHour = hour; this.onHour(hour); }

    this.sim.update(Math.min(dtReal, 0.1) * st.time.speed * (nightFast ? 1 : 1));
    this.updateBuyers();
    this.updateCleanliness(dtSim);
  }

  onHour(hour) {
    if (!this.isOpen()) return;
    for (const ev of hourlyEvents(this)) {
      if (ev.kind === 'praise') {
        const p = this.state.paintings[ev.pid];
        if (!p) continue;
        const critic = rand.pick(CRITICS);
        this.state.artist.fame += 6;
        const lvl = addPrestige(this.state, 8);
        this.toast(`📰 ${critic.name} publicly praised "${p.name}" in ${critic.outlet}! Its value rose ${Math.round(ev.boost * 100)}%.`, 'gold');
        this.bus.emit('praise', { painting: p, critic });
        if (lvl) this.levelUp(lvl);
      } else if (ev.kind === 'spawn') {
        this.sim.spawnVisitor({ archetype: ev.archetype });
      } else if (ev.kind === 'collector') {
        const c = ev.collector;
        if (this.sim.agents.some(a => a.collectorId === c.id)) continue;
        this.sim.spawnVisitor({
          archetype: c.archetype, personality: c.personality, name: c.name, loves: c.loves, theme: c.theme,
          budgetMult: c.budget * (1 + Math.max(0, ev.relationship) / 100), collectorId: c.id, relationship: ev.relationship,
          female: c.female, outfit: c.outfit, hair: c.hair,
        });
      }
    }
  }

  openMuseum() {
    const st = this.state;
    this.toast(`Day ${st.time.day}: the doors are open!`, 'info');
    this.bus.emit('opened', {});
    const evs = morningEvents(this);
    for (const e of evs) this.queueEvent(e);
  }

  newDay() {
    const st = this.state;
    st.time.day++;
    st.today = freshToday();
    st.sessionsUsed = 0;
    this.sim.peopleToday = 0;
    st.exhibitions = st.exhibitions.filter(e => e.endDay >= st.time.day);
    for (const p of Object.values(st.paintings)) {
      if (p.viral) p.viral = p.viral * 0.7 < 0.05 ? 0 : Math.round(p.viral * 0.7 * 100) / 100;
      if (p.praise) p.praise = Math.max(0, Math.round((p.praise - 0.03) * 100) / 100);
      if (p.popularity) p.popularity = Math.max(0, p.popularity * 0.97);
    }
    makeChallenges(st);
    this.refreshCandidates();
    if (st.prestige.level >= 2) this.refreshLots();
    st.events.todayFlags = {};
    this.bus.emit('dayStarted', { day: st.time.day });
  }

  endDay() {
    const st = this.state;
    const exp = dailyExpenses(st);
    if (exp.staff) transact(st, -exp.staff, 'staff', 'Salaries');
    if (exp.maintenance) transact(st, -exp.maintenance, 'maintenance', 'Building upkeep');
    if (exp.climate) transact(st, -exp.climate, 'climate', 'Climate control');
    if (exp.insurance) transact(st, -exp.insurance, 'insurance', 'Insurance premium');
    const news = updateMarketDaily(st);
    // record painting values for history charts
    for (const p of Object.values(st.paintings)) {
      if (p.location === 'wall' || p.location === 'storage') {
        p.valueHistory.push(estimateValue(p, st));
        if (p.valueHistory.length > 20) p.valueHistory.shift();
      }
    }
    const theft = theftCheck(this);
    let theftText = null;
    if (theft) {
      if (theft.stopped) {
        addPrestige(st, 6);
        theftText = `🚨 ${theft.guard} stopped a thief trying to steal "${theft.p.name}"!`;
      } else {
        const p = theft.p;
        const payout = Math.round(theft.value * theft.insure);
        this.removeFromWall(p);
        p.location = 'stolen';
        if (payout) transact(st, payout, 'insurance', `Insurance payout: ${p.name}`);
        theftText = `🚨 "${p.name}" was stolen overnight! ${payout ? `Insurance paid ${money(payout)}.` : 'It was not insured — better security unlocks insurance.'}`;
        this.bus.emit('layoutChanged', {});
      }
    }
    const income = Object.values(st.today.income).reduce((a, b) => a + b, 0);
    const expenses = Object.values(st.today.expenses).reduce((a, b) => a + b, 0);
    const report = {
      day: st.time.day, visitors: Math.round(st.today.visitors), income: { ...st.today.income }, expenses: { ...st.today.expenses },
      net: income - expenses, sales: st.today.sales, reviews: st.today.reviews.slice(-3), news, theft: theftText,
      money: st.money, rating: st.rating, collection: collectionValue(st),
    };
    st.daily.push({ day: st.time.day, income, expenses, net: income - expenses, visitors: report.visitors, sales: st.today.sales, money: st.money });
    if (st.daily.length > 60) st.daily.shift();
    st.stats.bestDayVisitors = Math.max(st.stats.bestDayVisitors || 0, report.visitors);
    if (st.money < 0) report.warning = 'You are in debt! Sell paintings or cut staff — at −€5,000 the bank will force a sale.';
    if (st.money < -5000) this.forceSale(report);
    this.checkProgress();
    this.bus.emit('dayEnded', report);
  }

  forceSale(report) {
    const st = this.state;
    const own = Object.values(st.paintings).filter(p => p.location === 'wall' || p.location === 'storage').sort((a, b) => estimateValue(b, st) - estimateValue(a, st));
    while (st.money < 0 && own.length) {
      const p = own.shift();
      const price = Math.round(estimateValue(p, st) * 0.6);
      this.completeSale(p, price, { name: 'The bank', archetype: 'bank' }, 'forced');
      report.warning = `The bank seized and sold "${p.name}" for ${money(price)} to cover your debts.`;
    }
  }

  // ---------------- helpers used by simulation ----------------
  rebuildSlotIndex() {
    this.slotIndex = new Map();
    for (const p of Object.values(this.state.paintings)) {
      if (p.location === 'wall' && p.slotId) this.slotIndex.set(p.slotId, p.id);
    }
  }
  hungPaintings() {
    const out = [];
    for (const pid of this.slotIndex.values()) { const p = this.state.paintings[pid]; if (p) out.push(p); }
    return out;
  }
  hasRoom(type) { return Object.values(this.state.museum.cells).some(c => c.type === type); }
  staffPower(role) { return this.state.staff.filter(s => s.role === role).reduce((a, s) => a + s.skill / 3, 0); }
  staffCount(role) { return this.state.staff.filter(s => s.role === role).length; }
  maxAgents() { return { low: 16, medium: 28, high: 42 }[this.settings.resolvedQuality || 'medium'] || 28; }
  capacity() {
    const cells = Object.values(this.state.museum.cells);
    return Math.round(cells.reduce((a, c) => a + (ROOM_TYPES[c.type]?.capacity || 8), 0) * (1 + 0.1 * this.staffCount('receptionist')) * 1.6);
  }
  galaActive() { const g = this.state.events.todayFlags?.gala; const m = this.state.time.minutes; return !!g && m >= 17 * 60 && m < CLOSE; }
  get event() { return this.state.events.todayFlags || {}; }

  appealUpgrades() {
    const up = this.state.museum.upgrades;
    return UPGRADES.lighting.tiers[up.lighting].appeal + UPGRADES.walls.tiers[up.walls].appeal +
      UPGRADES.floors.tiers[up.floors].appeal + UPGRADES.facade.tiers[up.facade].appeal;
  }

  displayBonus(p) {
    const up = this.state.museum.upgrades;
    let b = (UPGRADES.lighting.tiers[up.lighting].appeal + UPGRADES.walls.tiers[up.walls].appeal) * 0.5 + UPGRADES.floors.tiers[up.floors].appeal * 0.25;
    b += this.staffPower('curator') * 3;
    if (p.slotId) {
      const key = p.slotId.split(':').slice(0, 3).join(':');
      b += ROOM_TYPES[this.state.museum.cells[key]?.type]?.appeal || 0;
      if (p.slotId.includes(':c:')) b += 5;
    }
    for (const ex of this.state.exhibitions) if (ex.focus && (ex.focus === p.style || ex.focus === p.theme)) b += 8;
    return b;
  }

  attractiveness() {
    const t = this.sim.time;
    if (Math.abs(t - this._attractCache.t) < 2) return this._attractCache.v;
    let art = 0;
    for (const p of this.hungPaintings()) {
      art += Math.pow(intrinsic(p) / 50, 1.5) * (p.famous ? 3 : 1) * (1 + bestRating(p) / 20) * (1 + (p.viral || 0) * 0.5);
    }
    const cells = Object.values(this.state.museum.cells);
    const roomAppeal = cells.reduce((a, c) => a + (ROOM_TYPES[c.type]?.appeal || 0), 0);
    const v = 0.35 + Math.pow(art, 0.65) * 0.45 + this.appealUpgrades() / 30 + roomAppeal / 40 + this.state.prestige.level * 0.15;
    this._attractCache = { t, v };
    return v;
  }

  fairTicket() {
    const st = this.state;
    return Math.max(3, Math.round(5 + st.prestige.level * 3 + st.museum.upgrades.location * 6 + (st.rating - 3) * 2 + this.appealUpgrades() / 10));
  }
  ticketFactor() {
    const ratio = this.state.museum.ticketPrice / this.fairTicket();
    return clamp(1.35 - 0.45 * ratio, 0.12, 1.45);
  }
  trafficBoost() {
    let b = 1;
    for (const ex of this.state.exhibitions) b *= ex.boost || 1;
    const f = this.state.events.todayFlags || {};
    if (f.storm) b *= 0.55;
    if (f.sunny) b *= 1.15;
    if (f.schoolTrip) b *= 1.35;
    if (this.galaActive()) b *= 1.5;
    return b;
  }

  updateCleanliness(dtSim) {
    const m = this.state.museum;
    const visitors = this.sim.visitors.reduce((a, v) => a + v.group, 0);
    const rooms = Object.keys(m.cells).length;
    const jan = this.staffPower('janitor');
    const coverage = Math.min(1.2, (this.staffCount('janitor') * 5) / Math.max(1, rooms));
    m.cleanliness = clamp(m.cleanliness - visitors * dtSim * 0.0035 + jan * coverage * dtSim * 0.05 + (this.isOpen() ? 0 : dtSim * 0.02), 0, 100);
  }

  chargeTicket(a) {
    const st = this.state;
    const n = a.group;
    const amount = Math.round(st.museum.ticketPrice * n * (1 + 0.05 * this.staffCount('receptionist')));
    if (amount > 0) transact(st, amount, 'tickets', 'Tickets');
    st.stats.visitors += n;
    st.stats.ticketIncome += amount;
    st.today.visitors += n;
  }
  shopSpend(a) {
    const amount = Math.round(rand.range(4, 16) * Math.sqrt(locationWealth(this.state)) * a.group * (a.wealthy ? 3 : 1));
    transact(this.state, amount, 'shop', 'Gift shop');
    this.bus.emit('coins', { agent: a, amount });
  }
  cafeSpend(a) {
    const amount = Math.round(rand.range(5, 13) * Math.sqrt(locationWealth(this.state)) * a.group * (a.wealthy ? 2.5 : 1));
    transact(this.state, amount, 'cafe', 'Café');
    a.satisfaction += 6;
    this.bus.emit('coins', { agent: a, amount });
  }

  visitorLeft(a) {
    const st = this.state;
    let sat = a.satisfaction;
    const complaints = [];
    if (st.museum.cleanliness < 55) { sat -= 10; complaints.push('dirty'); }
    const ratio = st.museum.ticketPrice / this.fairTicket();
    if (ratio > 1.3) { sat -= (ratio - 1.3) * 25; complaints.push('ticket'); }
    if (this.hungPaintings().length < 4) { sat -= 8; complaints.push('empty'); }
    if (a.reactions.bored > a.reactions.impressed + a.reactions.excited + 1) complaints.push('bored');
    const occ = this.sim.occupancy();
    if (Object.values(occ).some(n => n > 14)) { sat -= 6; complaints.push('crowded'); }
    sat += this.staffCount('receptionist') ? 4 : 0;
    sat += UPGRADES.climate.tiers[st.museum.upgrades.climate].comfort * 0.5;
    const stars = clamp(Math.round(sat / 20), 1, 5);
    if (rand.chance(a.vip ? 0.9 : 0.35)) {
      let text = rand.pick(REVIEWS[stars]).replace('{painting}', a.loved || 'the collection');
      const c = complaints.find(x => stars <= 3 && x);
      if (c) text += ' ' + REVIEW_COMPLAINTS[c];
      const review = { day: st.time.day, stars, text, name: a.name, vip: !!a.vip };
      st.reviews.push(review);
      if (st.reviews.length > 60) st.reviews.shift();
      st.today.reviews.push(review);
      const recent = st.reviews.slice(-40);
      st.rating = Math.round(((recent.reduce((s, r) => s + r.stars * (r.vip ? 3 : 1), 0) + 3.2 * 3) / (recent.reduce((s, r) => s + (r.vip ? 3 : 1), 0) + 3)) * 100) / 100;
      this.bus.emit('review', review);
      if (stars >= 4 && rand.chance(0.3)) addPrestige(st, a.vip ? 4 : 1);
    }
  }

  onVipArrived(a) {
    const label = a.collectorId ? `Famous collector ${a.name}` : a.vip === 'billionaire' ? `Billionaire ${a.name}` : `Celebrity ${a.name}`;
    this.toast(`${a.vip === 'billionaire' ? '💎' : '⭐'} ${label} has arrived!`, 'gold', { agentId: a.id });
    this.bus.emit('vipArrived', { agent: a });
  }

  // ---------------- buyers & negotiation ----------------
  buyerFor(pid) { return this.buyers.find(b => b.pid === pid); }
  canAddBuyer() { return this.buyers.length < 2 + this.staffCount('curator') + (this.state.prestige.level >= 3 ? 1 : 0); }
  buyerChanceMult(a) {
    return 1 + this.staffPower('curator') * 0.25 + (a.wealthy && this.hasRoom('vip') ? 0.3 : 0) + (this.galaActive() ? 0.5 : 0);
  }

  addBuyer(agent, p, valuation, notForSale = false) {
    const wait = 55 + rand.range(0, 30) + (agent.vip ? 20 : 0);
    agent.state = 'buyer';
    agent.timer = wait;
    agent.valuation = valuation;
    agent.inVip = p.slotId && this.state.museum.cells[p.slotId.split(':').slice(0, 3).join(':')]?.type === 'vip';
    const buyer = { id: agent.id, agent, pid: p.id, valuation, notForSale, wait, created: this.sim.time };
    this.buyers.push(buyer);
    this.sim.bubble(agent, '💶', 999, 'buyer');
    // Curator auto-deal
    const auto = this.state.museum.autoDeal;
    if (auto > 0 && this.staffCount('curator') > 0 && !notForSale && p.forSale) {
      const neg = new Negotiation({ painting: p, buyer: agent, state: this.state });
      neg.open();
      if (neg.offer < neg.asking * auto) neg.counter(neg.asking);
      if (neg.status === 'open' && neg.offer >= neg.asking * auto) neg.accept();
      if (neg.status === 'sold') {
        this.removeBuyer(buyer);
        this.completeSale(p, neg.price, { name: agent.name, archetype: agent.archetype, agent, collectorId: agent.collectorId, satisfaction: neg.satisfaction }, 'curator');
        this.toast(`🤝 Your curator sold "${p.name}" to ${agent.name} for ${money(neg.price)}.`, 'success');
        return;
      }
    }
    this.bus.emit('buyerArrived', { buyer, painting: p });
  }

  removeBuyer(buyer) {
    this.buyers = this.buyers.filter(b => b !== buyer);
    if (buyer.agent) { buyer.agent.negotiating = false; if (buyer.agent.bubble?.kind === 'buyer') buyer.agent.bubble = null; }
    this.bus.emit('buyersChanged', {});
  }

  updateBuyers() {
    for (const b of [...this.buyers]) {
      const p = this.state.paintings[b.pid];
      if (!p || p.location !== 'wall' || b.agent.state === 'gone' || (b.agent.state !== 'buyer')) this.removeBuyer(b);
    }
  }

  buyerTimeout(agent) {
    const b = this.buyers.find(x => x.agent === agent);
    if (b) this.removeBuyer(b);
    agent.satisfaction -= 10;
    this.sim.bubble(agent, '😞', 3);
    agent.state = 'choose';
    agent.timer = 1;
    if (b) this.toast(`${agent.name} got tired of waiting and left the painting.`, 'warn');
  }

  hintLevel() { return this.staffCount('appraiser') ? 2 : this.staffCount('curator') ? 1 : 0; }

  startNegotiation(buyerId) {
    const b = this.buyers.find(x => x.id === buyerId);
    if (!b) return null;
    const p = this.state.paintings[b.pid];
    if (!p) return null;
    b.agent.negotiating = true;
    if (b.notForSale && !p.askingPrice) p.askingPrice = niceRound(estimateValue(p, this.state) * 1.6);
    const neg = new Negotiation({ painting: p, buyer: b.agent, state: this.state, hintLevel: this.hintLevel() });
    if (b.notForSale) neg.asking = Math.max(neg.asking, niceRound(estimateValue(p, this.state) * 1.5));
    neg.buyerRef = b;
    neg.open();
    this.pause('negotiation');
    return neg;
  }

  finishNegotiation(neg) {
    const b = neg.buyerRef;
    const a = b?.agent;
    const p = neg.p;
    if (neg.status === 'open') neg._leave('leave');
    if (b) this.removeBuyer(b);
    if (neg.status === 'sold') {
      this.completeSale(p, neg.price, { name: a?.name, archetype: a?.archetype, agent: a, collectorId: a?.collectorId, satisfaction: neg.satisfaction, vip: a?.vip }, 'direct');
    } else if (a) {
      a.state = 'choose'; a.timer = 1.5;
      if (neg.status === 'refused') {
        if (a.wealthy) this.state.stats.refusals++;
        if (a.wealthy && RARITY[p.rarity].order >= 2) p.mystique = Math.min(5, (p.mystique || 0) + 1);
        this.sim.bubble(a, '🙏', 3);
      } else {
        a.satisfaction -= 15;
        this.sim.bubble(a, '😤', 3);
        if (a.collectorId) this.relationship(a.collectorId, -6);
      }
    }
    this.resume('negotiation');
    this.checkProgress();
  }

  relationship(id, delta) {
    const c = this.state.collectors[id] || (this.state.collectors[id] = { relationship: 0, purchases: 0, visits: 0 });
    c.relationship = clamp(c.relationship + delta, -50, 100);
  }

  completeSale(p, price, buyer = {}, channel = 'direct') {
    const st = this.state;
    const estimate = estimateValue(p, st);
    const wasOnWall = p.location === 'wall';
    const cat = channel === 'auction' ? 'auction' : channel === 'offer' ? 'offers' : 'sales';
    transact(st, price, cat, `Sold "${p.name}"`);
    if (channel === 'auction') transact(st, -Math.round(price * COMMISSION), 'commission', 'Auction commission');
    if (wasOnWall) this.removeFromWall(p);
    p.location = 'sold';
    p.soldPrice = price;
    p.soldDay = st.time.day;
    p.soldTo = buyer.name || 'Private buyer';
    const ratio = price / Math.max(1, estimate);
    st.stats.sales++;
    st.stats.salesValue += price;
    const record = price > st.stats.highestSale;
    st.stats.highestSale = Math.max(st.stats.highestSale, price);
    st.stats.bestRatio = Math.max(st.stats.bestRatio || 0, ratio);
    st.today.sales++;
    if (ratio >= 1.1) st.today.premiumSales = (st.today.premiumSales || 0) + 1;
    if (buyer.vip || buyer.archetype === 'celebrity' || buyer.archetype === 'billionaire') st.stats.vipSales++;
    if (channel === 'auction') st.stats.auctionSales++;
    if (p.own !== false && !p.famous) st.artist.fame += fameFromSale(price, estimate);
    const lvl = addPrestige(st, Math.round(Math.sqrt(price) / 16 * (p.famous ? 0.5 : 1)));
    st.sales.push({ day: st.time.day, pid: p.id, name: p.name, price, estimate, buyer: p.soldTo, archetype: buyer.archetype || '', channel, style: p.style });
    if (st.sales.length > 300) st.sales.shift();
    recordSupply(st, p);
    if (buyer.collectorId) {
      this.relationship(buyer.collectorId, Math.round((buyer.satisfaction || 0) * 30) - 3);
      st.collectors[buyer.collectorId].purchases++;
    }
    if (buyer.agent) {
      buyer.agent.satisfaction += 15;
      this.sim.bubble(buyer.agent, '🎉', 3.5);
      buyer.agent.state = 'choose';
      buyer.agent.timer = 2;
      buyer.agent.stayTarget = Math.min(buyer.agent.stayTarget, buyer.agent.viewed.size + 1);
    }
    this.pruneSold();
    const recent = st.sales.slice(-15).map(s => s.price).sort((a, b) => a - b);
    const median = recent[Math.floor(recent.length / 2)] || price;
    const big = record && st.stats.sales > 1 || price >= Math.max(5000, median * 3);
    this.bus.emit('sold', { painting: p, price, estimate, ratio, buyer, channel, big, record, slotId: p.slotId });
    if (lvl) this.levelUp(lvl);
    this.checkProgress();
  }

  pruneSold() {
    const sold = Object.values(this.state.paintings).filter(p => p.location === 'sold' || p.location === 'stolen');
    if (sold.length <= 150) return;
    sold.sort((a, b) => (a.soldDay || 0) - (b.soldDay || 0));
    for (const p of sold.slice(0, sold.length - 150)) delete this.state.paintings[p.id];
  }

  // ---------------- studio & critics ----------------
  maxSessions() { return UPGRADES.studio.tiers[this.state.museum.upgrades.studio].sessions; }
  sessionsLeft() { return Math.max(0, this.maxSessions() - this.state.sessionsUsed); }

  unlockedOptions() {
    const lvl = this.state.prestige.level;
    const filt = obj => Object.values(obj).filter(o => o.unlock <= lvl).map(o => o.id);
    const studio = this.state.museum.upgrades.studio;
    return {
      style: filt(STYLES), theme: filt(THEMES), palette: filt(PALETTES), brush: filt(BRUSHES), technique: filt(TECHNIQUES),
      size: Object.values(SIZES).filter(s => s.unlock <= lvl || (s.id === 'large' && studio >= 2)).map(s => s.id),
      material: filt(MATERIALS), frame: filt(FRAMES),
    };
  }

  paint(params, mini) {
    const st = this.state;
    const opts = this.unlockedOptions();
    for (const k of Object.keys(opts)) {
      if (!opts[k].includes(params[k])) return { error: `${k} "${params[k]}" is not unlocked yet.` };
    }
    if (this.sessionsLeft() <= 0) return { error: 'No studio sessions left today. Upgrade the studio for more.' };
    const cost = productionCost(params);
    if (st.money < cost) return { error: `You need ${money(cost)} for materials.` };
    transact(st, -cost, 'materials', 'Art materials');
    const p = createPainting(st, params, mini);
    st.paintings[p.id] = p;
    st.combos[comboKey(params)] = (st.combos[comboKey(params)] || 0) + 1;
    st.sessionsUsed++;
    st.stats.created++;
    st.stats.spentOnArt += cost;
    if (p.rarity === 'legendary') st.stats.legendaryPainted++;
    const before = artistLevel(st.artist.xp);
    st.artist.xp += Math.round(10 + (p.q + p.o + p.e) / 10 + SIZES[p.size].area * 4);
    const after = artistLevel(st.artist.xp);
    p.askingPrice = suggestedPrice(p, st);
    this.bus.emit('paintingCreated', { painting: p });
    if (after > before) {
      this.toast(`🎨 Your artistic skill improved to level ${after}!`, 'gold');
      this.bus.emit('artistLevel', { level: after });
    }
    this.checkProgress();
    return { painting: p, cost };
  }

  availableCritics() { return CRITICS.filter(c => c.unlock <= this.state.prestige.level); }
  criticFee(c) { return niceRound(c.fee * (1 + (this.state.prestige.level - 1) * 0.25)); }

  review(pid, criticId) {
    const st = this.state;
    const p = st.paintings[pid];
    const c = CRITIC_BY_ID[criticId];
    if (!p || !c) return { error: 'Unknown painting or critic.' };
    if (c.unlock > st.prestige.level) return { error: `${c.name} only reviews museums of higher prestige.` };
    if (p.reviews.some(r => r.criticId === criticId)) return { error: `${c.name} has already reviewed this painting.` };
    const fee = this.criticFee(c);
    if (st.money < fee) return { error: `${c.name}'s fee is ${money(fee)}.` };
    const before = estimateValue(p, st);
    transact(st, -fee, 'critics', `${c.name} review`);
    const r = evaluate(p, criticId, st);
    p.reviews.push(r);
    const after = estimateValue(p, st);
    r.valueBefore = before;
    r.valueAfter = after;
    st.stats.reviews++;
    st.stats.ratings[r.rating] = (st.stats.ratings[r.rating] || 0) + 1;
    st.today.bestRating = Math.max(st.today.bestRating || 0, r.rating);
    if (criticId === 'yuki') st.stats.yukiBest = Math.max(st.stats.yukiBest || 0, r.rating);
    if (r.rating >= 6) st.artist.fame += Math.pow(r.rating - 5, 2) * c.influence;
    const lvl = addPrestige(st, r.rating >= 6 ? Math.round(Math.pow(r.rating - 5, 2) * 3 * c.influence) : 0);
    if (p.forSale && p.askingPrice && p.askingPrice < after * 0.8) r.priceHint = suggestedPrice(p, st);
    this.bus.emit('reviewed', { painting: p, review: r });
    if (lvl) this.levelUp(lvl);
    this.checkProgress();
    return { review: r, fee };
  }

  // ---------------- hanging ----------------
  freeSlots() { return this.layout.slots.filter(s => !this.slotIndex.has(s.id)); }

  hang(pid, slotId) {
    const st = this.state;
    const p = st.paintings[pid];
    const slot = this.layout.slotMap[slotId];
    if (!p || !slot) return { error: 'Invalid painting or wall slot.' };
    if (this.slotIndex.has(slotId)) return { error: 'That spot is already taken.' };
    if (p.location !== 'storage' && p.location !== 'wall') return { error: 'This painting is not available.' };
    if (p.location === 'wall') this.removeFromWall(p);
    p.location = 'wall';
    p.slotId = slotId;
    this.slotIndex.set(slotId, pid);
    st.stats.hung++;
    if (!p.askingPrice) p.askingPrice = suggestedPrice(p, st);
    this.bus.emit('hung', { painting: p, slot });
    this.checkProgress();
    return { ok: true };
  }

  autoHang(pid) {
    const free = this.freeSlots();
    if (!free.length) return { error: 'No free wall space. Build another room!' };
    const p = this.state.paintings[pid];
    const prefersCase = p && (p.famous || RARITY[p.rarity].order >= 3);
    const pick = (prefersCase && free.find(s => s.kind === 'case')) || free.find(s => s.kind === 'wall') || free[0];
    return this.hang(pid, pick.id);
  }

  removeFromWall(p) {
    if (p.slotId) this.slotIndex.delete(p.slotId);
    const slotId = p.slotId;
    p.slotId = null;
    if (p.location === 'wall') p.location = 'storage';
    const b = this.buyerFor(p.id);
    if (b && !b.agent.negotiating) this.buyerTimeout(b.agent);
    this.bus.emit('unhung', { painting: p, slotId });
  }

  unhang(pid) {
    const p = this.state.paintings[pid];
    if (!p || p.location !== 'wall') return { error: 'Not on a wall.' };
    this.removeFromWall(p);
    return { ok: true };
  }

  setPrice(pid, price, forSale) {
    const p = this.state.paintings[pid];
    if (!p) return;
    if (price !== undefined) p.askingPrice = Math.max(1, Math.round(price));
    if (forSale !== undefined) p.forSale = !!forSale;
    this.bus.emit('priceChanged', { painting: p });
  }

  // ---------------- building ----------------
  buildable() { return buildableCells(this.state.museum); }
  cellCost(key, type = 'gallery') {
    const owned = Object.keys(this.state.museum.cells).length;
    const { f } = parseKey(key);
    const base = CELL_BASE_COST * Math.pow(1.33, Math.max(0, owned - 2)) * (f === 1 ? 1.4 : 1);
    return niceRound(base + (ROOM_TYPES[type]?.cost || 0));
  }
  roomTypesFor(key) {
    const { f } = parseKey(key);
    return Object.values(ROOM_TYPES).filter(t => t.buildable && !(t.groundOnly && f !== 0));
  }

  buildRoom(key, type) {
    const st = this.state;
    const def = ROOM_TYPES[type];
    if (!def || !def.buildable) return { error: 'Unknown room type.' };
    if (!this.buildable().includes(key)) return { error: 'You cannot build there yet.' };
    if (def.unlock > st.prestige.level) return { error: `${def.name} unlocks at "${levelName(def.unlock)}".` };
    if (def.groundOnly && parseKey(key).f !== 0) return { error: `${def.name} must be on the ground floor.` };
    const cost = this.cellCost(key, type);
    if (st.money < cost) return { error: `You need ${money(cost)}.` };
    transact(st, -cost, 'construction', `Built ${def.name}`);
    st.museum.cells[key] = { type, built: st.time.day };
    const lvl = addPrestige(st, 10 + Math.round(def.appeal * 2));
    this.relayout();
    this.bus.emit('roomBuilt', { key, type });
    if (lvl) this.levelUp(lvl);
    this.checkProgress();
    return { ok: true, cost };
  }

  convertRoom(key, type) {
    const st = this.state;
    const cell = st.museum.cells[key];
    const def = ROOM_TYPES[type];
    if (!cell || cell.type === 'lobby' || !def?.buildable) return { error: 'This room cannot be converted.' };
    if (cell.type === type) return { error: 'It already is that kind of room.' };
    if (def.unlock > st.prestige.level) return { error: `${def.name} unlocks at "${levelName(def.unlock)}".` };
    if (def.groundOnly && parseKey(key).f !== 0) return { error: `${def.name} must be on the ground floor.` };
    if (cell.type === 'atrium') {
      const { c, r } = parseKey(key);
      if (st.museum.cells[`1:${c}:${r}`]) return { error: 'This atrium holds the staircase to the upper floor.' };
    }
    const cost = niceRound(def.cost * 0.6 + 500);
    if (st.money < cost) return { error: `You need ${money(cost)}.` };
    transact(st, -cost, 'construction', `Converted to ${def.name}`);
    cell.type = type;
    this.relayout();
    this.bus.emit('roomBuilt', { key, type, converted: true });
    this.checkProgress();
    return { ok: true, cost };
  }

  relayout() {
    this.layout = buildLayout(this.state.museum);
    const moved = [];
    for (const p of Object.values(this.state.paintings)) {
      if (p.location === 'wall' && !this.layout.slotMap[p.slotId]) {
        p.location = 'storage';
        p.slotId = null;
        moved.push(p);
      }
    }
    this.rebuildSlotIndex();
    if (moved.length) this.toast(`${moved.length} painting(s) were moved to storage because a wall changed.`, 'info');
    // agents re-plan from wherever they are
    for (const a of this.sim.agents) {
      if (a.state === 'walk' || a.state === 'leave') {
        a.path = [];
        if (a.kind === 'visitor') { if (a.leaving) this.sim.sendToExit(a); else { a.state = 'choose'; a.timer = 0.2; } }
        else { a.state = 'staffIdle'; a.timer = 0.2; }
      }
    }
    this._attractCache.t = -99;
    this.bus.emit('layoutChanged', { moved });
  }

  upgradeInfo(line) {
    const def = UPGRADES[line];
    const tier = this.state.museum.upgrades[line];
    const next = def.tiers[tier + 1] || null;
    return { def, tier, current: def.tiers[tier], next, locked: next ? next.unlock > this.state.prestige.level : false };
  }

  buyUpgrade(line) {
    const st = this.state;
    const info = this.upgradeInfo(line);
    if (!info.next) return { error: 'Already at the highest tier.' };
    if (info.locked) return { error: `Unlocks at "${levelName(info.next.unlock)}".` };
    if (st.money < info.next.cost) return { error: `You need ${money(info.next.cost)}.` };
    transact(st, -info.next.cost, 'upgrades', `${info.def.name}: ${info.next.name}`);
    st.museum.upgrades[line]++;
    const lvl = addPrestige(st, info.next.prestige || 0);
    this._attractCache.t = -99;
    this.bus.emit('upgradeBought', { line, tier: st.museum.upgrades[line], def: info.next });
    if (lvl) this.levelUp(lvl);
    this.checkProgress();
    return { ok: true };
  }

  setTicketPrice(v) {
    this.state.museum.ticketPrice = clamp(Math.round(v), 0, 500);
    this.bus.emit('ticketChanged', {});
  }

  // ---------------- staff ----------------
  refreshCandidates() {
    const st = this.state;
    const lvl = st.prestige.level;
    const roles = Object.values(STAFF_ROLES).filter(r => r.unlock <= lvl);
    const loc = st.museum.upgrades.location;
    const list = [];
    const n = 5;
    for (let i = 0; i < n; i++) {
      const role = i < roles.length ? roles[(st.time.day + i) % roles.length] : rand.pick(roles);
      const skill = clamp(Math.round(rand.range(1, 3.2) + lvl * 0.35 + (rand.chance(0.12) ? 1 : 0)), 1, 5);
      const female = rand.chance(0.5);
      list.push({
        id: `c${st.time.day}_${i}_${rand.int(0, 1e6)}`, role: role.id, skill, female,
        name: `${rand.pick(FIRST_NAMES)} ${rand.pick(LAST_NAMES)}`,
        salary: niceRound(role.base * (0.65 + skill * 0.3) * (1 + loc * 0.45)),
        uniformColor: role.uniform,
      });
    }
    st.candidates = { day: st.time.day, list };
  }

  hire(cid) {
    const st = this.state;
    const c = st.candidates.list.find(x => x.id === cid);
    if (!c) return { error: 'Candidate not found.' };
    const role = STAFF_ROLES[c.role];
    if (this.staffCount(c.role) >= role.max) return { error: `You can employ at most ${role.max} ${role.name.toLowerCase()}s.` };
    const fee = c.salary * 2;
    if (st.money < fee) return { error: `Hiring costs a signing bonus of ${money(fee)}.` };
    transact(st, -fee, 'staff', `Hired ${c.name}`);
    st.candidates.list = st.candidates.list.filter(x => x !== c);
    st.staff.push({ id: `s${st.nextId++}`, role: c.role, name: c.name, skill: c.skill, salary: c.salary, female: c.female, uniformColor: c.uniformColor, hired: st.time.day });
    this.bus.emit('staffChanged', {});
    this.checkProgress();
    return { ok: true };
  }

  fire(sid) {
    const st = this.state;
    const s = st.staff.find(x => x.id === sid);
    if (!s) return { error: 'Not found.' };
    st.staff = st.staff.filter(x => x !== s);
    transact(st, -s.salary, 'staff', `Severance: ${s.name}`);
    this.bus.emit('staffChanged', {});
    return { ok: true };
  }

  // ---------------- exhibitions & galas ----------------
  exhibitionCost() { return niceRound(700 * Math.pow(2.4, this.state.prestige.level - 1)); }
  hostExhibition(focus) {
    const st = this.state;
    if (st.exhibitions.some(e => e.kind === 'exhibition')) return { error: 'An exhibition is already running.' };
    const cost = this.exhibitionCost();
    if (st.money < cost) return { error: `You need ${money(cost)}.` };
    const name = (STYLES[focus] || THEMES[focus])?.name || focus;
    transact(st, -cost, 'events', `Exhibition: ${name}`);
    st.exhibitions.push({ kind: 'exhibition', focus, name: `${name} Season`, boost: 1.25, endDay: st.time.day + 2 });
    addPrestige(st, 6);
    this.bus.emit('exhibition', {});
    this.toast(`🖼️ "${name} Season" opens today and runs for 3 days.`, 'gold');
    return { ok: true };
  }
  galaCost() { return niceRound(4000 * Math.pow(2.4, Math.max(0, this.state.prestige.level - 3))); }
  hostGala() {
    const st = this.state;
    if (!this.hasRoom('event')) return { error: 'You need an Event Hall.' };
    if (st.events.todayFlags?.gala) return { error: 'A gala is already planned today.' };
    if (st.time.minutes >= 17 * 60 || st.time.minutes < OPEN) return { error: 'Galas are organised while the museum is open, before 17:00.' };
    const cost = this.galaCost();
    if (st.money < cost) return { error: `You need ${money(cost)}.` };
    transact(st, -cost, 'events', 'Gala evening');
    st.events.todayFlags.gala = true;
    addPrestige(st, 10);
    this.toast('🥂 A gala is planned for 17:00–20:00. Expect collectors and celebrities!', 'gold');
    return { ok: true };
  }

  // ---------------- auctions ----------------
  refreshLots() {
    const st = this.state;
    st.auction.lots = auctionLotsForDay(st, st.time.day);
    st.auction.lotsDay = st.time.day;
  }

  consign(pid, reserve = 0) {
    const st = this.state;
    if (st.prestige.level < 2) return { error: 'The auction house works with "Local Attraction" museums and above.' };
    const p = st.paintings[pid];
    if (!p || (p.location !== 'storage' && p.location !== 'wall')) return { error: 'Not available.' };
    if (st.auction.consignments.length >= 3) return { error: 'At most 3 consignments per evening.' };
    if (p.location === 'wall') this.removeFromWall(p);
    p.location = 'consigned';
    st.auction.consignments.push({ pid, reserve: Math.max(0, Math.round(reserve)) });
    this.bus.emit('consigned', { painting: p });
    return { ok: true };
  }
  withdraw(pid) {
    const st = this.state;
    st.auction.consignments = st.auction.consignments.filter(c => c.pid !== pid);
    const p = st.paintings[pid];
    if (p && p.location === 'consigned') p.location = 'storage';
    this.bus.emit('consigned', {});
  }

  startAuctionEvening() {
    const st = this.state;
    if (st.prestige.level < 2 || st.auction.heldDay === st.time.day) return;
    st.auction.heldDay = st.time.day;
    const sessions = this.auctionSessions();
    if (!sessions.length) return;
    this.bus.emit('auctionStart', { sessions });
  }

  auctionSessions() {
    const st = this.state;
    const sessions = [];
    const appraiser = this.staffCount('appraiser');
    for (const c of st.auction.consignments) {
      const p = st.paintings[c.pid];
      if (!p) continue;
      sessions.push(new AuctionSession({ lot: p, mode: 'sell', state: st, reserve: c.reserve, appraiser }));
    }
    for (const lot of st.auction.lots) {
      if (lot.bought) continue;
      sessions.push(new AuctionSession({ lot, mode: 'buy', state: st }));
    }
    return sessions;
  }

  auctionResult(session) {
    const st = this.state;
    const res = session.result || session.simulate();
    const lot = session.lot;
    if (session.mode === 'sell') {
      st.auction.consignments = st.auction.consignments.filter(c => c.pid !== lot.id);
      if (res.sold) {
        lot.location = 'storage';
        this.completeSale(lot, res.price, { name: res.winner, archetype: 'auction' }, 'auction');
        return { text: `"${lot.name}" sold for ${money(res.price)} (commission ${money(res.price * COMMISSION)}).`, good: true };
      }
      lot.location = 'storage';
      return { text: `"${lot.name}" did not sell${res.reserveNotMet ? ' — the reserve was not met' : ''}. It is back in storage.`, good: false };
    }
    // buy mode
    if (res.sold && res.winner === 'you') {
      const total = Math.round(res.price * (1 + BUYER_PREMIUM));
      if (st.money < total) {
        addPrestige(st, -15);
        lot.bought = true;
        return { text: `You could not cover ${money(total)}. The lot went to the underbidder and the auction house is not amused (−prestige).`, good: false };
      }
      transact(st, -total, 'acquisitions', `Bought "${lot.name}" at auction`);
      lot.bought = true;
      const p = { ...lot, location: 'storage', bought: undefined };
      p.purchasePrice = total;
      st.paintings[p.id] = p;
      st.stats.auctionWins++;
      const lvl = addPrestige(st, Math.round(Math.sqrt(res.price) / 6));
      this.bus.emit('acquired', { painting: p, price: total });
      if (lvl) this.levelUp(lvl);
      this.checkProgress();
      return { text: `You acquired "${lot.name}" by ${lot.artist} for ${money(total)} (incl. premium). Hang it to draw crowds!`, good: true };
    }
    if (res.sold) lot.bought = true;
    return { text: res.sold ? `"${lot.name}" went to ${res.winner} for ${money(res.price)}.` : `"${lot.name}" was withdrawn — no bids.`, good: null };
  }

  // ---------------- events ----------------
  queueEvent(e) {
    this.pendingEvents.push(e);
    this.bus.emit('event', e);
  }

  resolveEvent(id, choiceId) {
    const st = this.state;
    const e = this.pendingEvents.find(x => x.id === id);
    if (!e) return null;
    this.pendingEvents = this.pendingEvents.filter(x => x !== e);
    let msg = null;
    switch (e.type) {
      case 'offer': {
        const p = st.paintings[e.data.pid];
        if (choiceId === 'accept' && p && (p.location === 'wall' || p.location === 'storage')) {
          this.completeSale(p, e.data.offer, { name: 'Anonymous collector', archetype: 'collector' }, 'offer');
          msg = `Sold "${p.name}" for ${money(e.data.offer)}.`;
        } else if (p) {
          p.mystique = Math.min(5, (p.mystique || 0) + 1);
          msg = `Word spreads that you turned down a fortune for "${p.name}". Its mystique grows.`;
        }
        break;
      }
      case 'traveling': {
        if (choiceId === 'host') {
          if (st.money < e.data.fee) { msg = 'Not enough money to host it.'; break; }
          transact(st, -e.data.fee, 'events', `Hosted ${e.data.name}`);
          st.exhibitions.push({ kind: 'traveling', name: e.data.name, boost: 1.6, endDay: st.time.day + 2 });
          addPrestige(st, 12);
          msg = `“${e.data.name}” is now on show. Visitors are lining up!`;
        }
        break;
      }
      case 'private': {
        if (choiceId === 'accept') {
          const a = this.sim.spawnVisitor({ archetype: 'billionaire', personality: 'tycoon', budgetMult: 1.5 });
          if (a) { a.stayTarget = 10; a.taste -= 10; msg = `${a.name} is on the way. Make sure your best work is on the walls!`; }
        }
        break;
      }
      case 'leak': {
        const p = st.paintings[e.data.pid];
        if (choiceId === 'repair' && p) {
          if (st.money < e.data.repair) { msg = 'Not enough money for restoration.'; break; }
          transact(st, -e.data.repair, 'maintenance', `Restored "${p.name}"`);
          p.condition = Math.min(100, (p.condition ?? 100) + e.data.dmg);
          msg = `"${p.name}" has been restored.`;
        }
        break;
      }
      default: break;
    }
    this.checkProgress();
    return msg;
  }

  // ---------------- progression ----------------
  levelUp(lvl) {
    this.bus.emit('levelUp', { level: lvl.level, name: lvl.name });
    if (lvl.level >= 6 && !this.state.flags.won) {
      this.state.flags.won = true;
      this.bus.emit('victory', {});
    }
  }

  checkProgress(silent = false) {
    const st = this.state;
    const goals = checkGoals(st);
    for (const g of goals) {
      if (!silent) {
        transact(st, g.reward, 'rewards', `Goal: ${g.text}`);
        this.bus.emit('goal', { goal: g });
      }
    }
    const ach = checkAchievements(st);
    if (!silent) for (const a of ach) { addPrestige(st, 5); this.bus.emit('achievement', { achievement: a }); }
    const ch = checkChallenges(st);
    for (const c of ch) {
      if (!silent) {
        transact(st, c.reward, 'rewards', `Daily challenge: ${c.text}`);
        this.bus.emit('challenge', { challenge: c });
      }
    }
  }

  toast(text, kind = 'info', extra = {}) { this.bus.emit('toast', { text, kind, ...extra }); }
}
