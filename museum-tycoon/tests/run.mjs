// Headless tests for the simulation layer. Run: node tests/run.mjs
import assert from 'node:assert/strict';
import { reseed, rand, RNG } from '../js/core/rng.js';
import { EventBus } from '../js/core/eventbus.js';
import { newGameState, migrate, serialize, saveGame, loadGame, importSave } from '../js/systems/state.js';
import { Game } from '../js/systems/game.js';
import { buildLayout, roomPath, buildableCells, LOBBY_KEY } from '../js/systems/layout.js';
import { createPainting, DEFAULT_PARAMS } from '../js/systems/painting.js';
import { evaluate } from '../js/systems/critic.js';
import { Negotiation } from '../js/systems/negotiation.js';
import { estimateValue } from '../js/systems/economy.js';
import { CRITICS } from '../js/data/critics.js';
import { STYLES, THEMES } from '../js/data/art.js';
import { AuctionSession, generateFamousLot } from '../js/systems/auction.js';

const results = [];
function test(name, fn) {
  try { fn(); results.push([name, true]); console.log(`  ✓ ${name}`); }
  catch (e) { results.push([name, false]); console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 4).join('\n    ')}`); }
}

class MemStorage { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }

console.log('Layout');
test('starting museum has lobby, gallery, slots and a path', () => {
  const st = newGameState({ seed: 1 });
  const lay = buildLayout(st.museum);
  assert.equal(lay.cells.length, 2);
  assert.ok(lay.slots.length >= 8, `slots: ${lay.slots.length}`);
  assert.deepEqual(roomPath(lay, LOBBY_KEY, '0:2:1').length, 1);
  assert.ok(lay.entrance);
});
test('upper floor requires an atrium', () => {
  const st = newGameState({ seed: 1 });
  assert.ok(!buildableCells(st.museum).some(k => k.startsWith('1:')));
  st.museum.cells['0:2:1'].type = 'atrium';
  const b = buildableCells(st.museum);
  assert.ok(b.includes('1:2:1'), b.join(','));
  st.museum.cells['1:2:1'] = { type: 'gallery' };
  const lay = buildLayout(st.museum);
  assert.ok(lay.stairs[0].active);
  const path = roomPath(lay, LOBBY_KEY, '1:2:1');
  assert.ok(path && path.some(p => p.y > 4), 'path climbs the stairs');
});
test('adding a neighbour turns a wall into a doorway', () => {
  const st = newGameState({ seed: 1 });
  const before = buildLayout(st.museum).slots.filter(s => s.cell === '0:2:1' && s.side === 'e').length;
  st.museum.cells['0:3:1'] = { type: 'gallery' };
  const after = buildLayout(st.museum).slots.filter(s => s.cell === '0:2:1' && s.side === 'e').length;
  assert.equal(before, 3); assert.equal(after, 2);
});

console.log('Critics');
test('rating distribution: 10/10 is extremely rare, low skill rarely gets 7+', () => {
  reseed(42);
  const st = newGameState({ seed: 2 });
  const counts = {}; let n = 0;
  const lowCounts = {};
  for (let lvl of [1, 20]) {
    st.artist.xp = lvl === 1 ? 0 : 60 * Math.pow(19, 1.6) + 10;
    st.museum.upgrades.studio = lvl === 1 ? 0 : 4;
    for (let i = 0; i < 4000; i++) {
      const params = { ...DEFAULT_PARAMS, style: rand.pick(Object.keys(STYLES)), theme: rand.pick(Object.keys(THEMES)), material: lvl === 1 ? 'cotton' : 'belgian', brush: 'fine', technique: 'glazing' };
      const mini = { composition: rand.range(0.4, 1), color: rand.range(0.4, 1), detail: rand.range(0.4, 1) };
      const p = createPainting(st, params, mini);
      const r = evaluate(p, rand.pick(CRITICS).id, st).rating;
      const bucket = lvl === 1 ? lowCounts : counts;
      bucket[r] = (bucket[r] || 0) + 1;
      if (lvl === 20) n++;
    }
  }
  const tens = (counts[10] || 0) / n;
  const lowHigh = Object.entries(lowCounts).filter(([r]) => r >= 7).reduce((a, [, c]) => a + c, 0) / 4000;
  console.log('    beginner ratings', JSON.stringify(lowCounts));
  console.log('    master ratings  ', JSON.stringify(counts));
  assert.ok(tens < 0.015, `10/10 frequency for masters ${tens}`);
  assert.ok(lowHigh < 0.08, `beginners scoring 7+: ${lowHigh}`);
});
test('critic biases: Margot prefers classical over experimental', () => {
  reseed(7);
  const st = newGameState({ seed: 3 });
  let classical = 0, exp = 0;
  for (let i = 0; i < 500; i++) {
    const base = createPainting(st, { ...DEFAULT_PARAMS }, { composition: 0.8, color: 0.8, detail: 0.8 });
    classical += evaluate({ ...base, style: 'classical' }, 'margot', st).raw;
    exp += evaluate({ ...base, style: 'experimental' }, 'margot', st).raw;
  }
  assert.ok(classical > exp + 500 * 15, `${classical} vs ${exp}`);
});
test('feedback text mentions the painting', () => {
  reseed(9);
  const st = newGameState({ seed: 4 });
  const p = createPainting(st, { ...DEFAULT_PARAMS }, { composition: 0.9, color: 0.9, detail: 0.9 });
  const r = evaluate(p, 'theo', st);
  assert.ok(r.text.length > 80);
  assert.ok(!/\{\w+\}/.test(r.text), r.text);
});

console.log('Negotiation');
function negStats(personality, askMult, strategy, trials = 600) {
  reseed(11);
  const st = newGameState({ seed: 5 });
  let sold = 0, revenue = 0;
  for (let i = 0; i < trials; i++) {
    const p = createPainting(st, { ...DEFAULT_PARAMS }, { composition: 0.8, color: 0.8, detail: 0.8 });
    p.askingPrice = Math.round(estimateValue(p, st) * askMult);
    const buyer = { name: 'B', archetype: 'artlover', personality, budget: 1e9, prefs: { styles: [], theme: null, dislike: null }, critSens: 0.5 };
    const neg = new Negotiation({ painting: p, buyer, state: st });
    neg.open();
    strategy(neg);
    if (neg.status === 'sold') { sold++; revenue += neg.price / estimateValue(p, st); }
  }
  return { sold: sold / trials, avg: sold ? revenue / sold : 0 };
}
test('accepting right away always sells', () => {
  const s = negStats('casual', 1.2, n => n.accept());
  assert.equal(s.sold, 1);
});
test('greedy counters lose buyers; moderate counters earn more than instant accept', () => {
  const instant = negStats('connoisseur', 1.2, n => n.accept());
  const moderate = negStats('connoisseur', 1.2, n => { let g = 0; while (n.status === 'open' && g++ < 6) { if (n.finalOffer) { n.accept(); break; } n.counter(Math.max(n.offer + 1, n.asking * (1 - g * 0.04))); } });
  const greedy = negStats('connoisseur', 1.2, n => { let g = 0; while (n.status === 'open' && g++ < 8) n.counter(n.asking * 3); });
  console.log('    instant', instant, 'moderate', moderate, 'greedy', greedy);
  assert.ok(moderate.avg > instant.avg, 'moderate haggling earns more per sale');
  assert.ok(greedy.sold < 0.05, 'absurd prices drive buyers away');
});
test('bargain hunters open lower than tycoons', () => {
  reseed(13);
  const st = newGameState({ seed: 6 });
  let b = 0, t = 0;
  for (let i = 0; i < 300; i++) {
    const p = createPainting(st, { ...DEFAULT_PARAMS }, { composition: 0.8, color: 0.8, detail: 0.8 });
    p.askingPrice = estimateValue(p, st);
    const mk = pers => new Negotiation({ painting: p, buyer: { name: 'x', archetype: 'artlover', personality: pers, budget: 1e9, prefs: { styles: [], theme: null }, critSens: 0.5 }, state: st });
    const nb = mk('bargain'); nb.open(); b += nb.offer / nb.maxPay;
    const nt = mk('tycoon'); nt.open(); t += nt.offer / nt.maxPay;
  }
  assert.ok(b < t, `${b} < ${t}`);
});

console.log('Auction');
test('auction session terminates with a result', () => {
  reseed(17);
  const st = newGameState({ seed: 7 });
  st.prestige.level = 3;
  const lot = generateFamousLot(st, new RNG(1));
  const s = new AuctionSession({ lot, mode: 'buy', state: st });
  const r = s.simulate();
  assert.ok(s.done && r);
});

console.log('Save / load');
test('roundtrip preserves state and migrates partial saves', () => {
  const mem = new MemStorage();
  const st = newGameState({ seed: 8 });
  st.money = 12345;
  st.paintings.p1 = createPainting(st, { ...DEFAULT_PARAMS }, { composition: 1, color: 1, detail: 1 });
  assert.ok(saveGame(st, mem).ok);
  const { state } = loadGame(mem);
  assert.equal(state.money, 12345);
  assert.ok(state.paintings.p1.name);
  const partial = migrate({ meta: { seed: 1 }, money: 50, museum: { cells: {} } });
  assert.ok(partial.museum.cells[LOBBY_KEY]);
  assert.ok(partial.market.trends.style.abstract);
  mem.setItem('museumTycoon.save.v1', '{broken');
  const bad = loadGame(mem);
  assert.equal(bad.state, null);
  assert.ok(bad.error);
  assert.throws(() => importSave('{"foo":1}'));
});

console.log('Full simulation (bot plays 45 days)');
test('bot can play many days without errors and the economy progresses sensibly', () => {
  reseed(1234);
  const st = newGameState({ seed: 99 });
  const bus = new EventBus();
  const errors = [];
  const g = new Game(st, bus, { resolvedQuality: 'medium' });
  const origErr = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); };
  let dayReports = [];
  bus.on('dayEnded', r => dayReports.push({ ...r, level: st.prestige.level, pts: st.prestige.points, fame: Math.round(st.artist.fame), top: st.stats.highestSale }));
  bus.on('auctionStart', ({ sessions }) => {
    for (const s of sessions) {
      if (s.mode === 'buy' && st.money > s.value * 4) { while (!s.done) { if (s.leader !== 'you' && s.nextPrice() < s.value * 1.1) s.playerBid(); s.step(); } }
      else s.simulate();
      g.auctionResult(s);
    }
  });
  const opts = () => g.unlockedOptions();
  const bestParams = () => {
    const o = opts();
    const style = rand.pick(o.style);
    const theme = rand.pick(o.theme);
    const th = THEMES[theme];
    const pal = th.palettes.find(x => o.palette.includes(x)) || o.palette[0];
    const sd = STYLES[style];
    const tech = sd.techniques.find(x => o.technique.includes(x)) || 'alla_prima';
    const brush = sd.brushes.find(x => o.brush.includes(x)) || 'round';
    const frame = sd.frames.find(x => o.frame.includes(x)) || 'simple';
    const size = o.size[o.size.length - 1];
    const material = o.material[o.material.length - 1];
    return { style, theme, palette: pal, technique: tech, brush, frame, size, material };
  };
  let lastDay = 0;
  const log = [];
  const DAYS = Number(process.env.SIM_DAYS || 45);
  for (let step = 0; step < DAYS * 24 * 60 * 12 / 5 / 2; step++) {
    g.tick(0.1);
    // daily decisions at opening
    if (st.time.day !== lastDay && g.isOpen()) {
      lastDay = st.time.day;
      // paint
      while (g.sessionsLeft() > 0) {
        let params = bestParams();
        const r = g.paint(params, { composition: rand.range(0.5, 1), color: rand.range(0.5, 1), detail: rand.range(0.5, 1) });
        if (r.error) {
          params = { ...params, size: 'small', material: 'cotton', frame: 'simple' };
          const r2 = g.paint(params, { composition: 0.7, color: 0.7, detail: 0.7 });
          if (r2.error) break;
        }
      }
      // review promising ones, hang, price
      for (const p of Object.values(st.paintings)) {
        if (p.location !== 'storage') continue;
        if (!p.reviews.length && (p.q + p.o + p.e) / 3 > 45) {
          const crit = g.availableCritics().sort((a, b) => b.influence - a.influence).find(c => g.criticFee(c) < st.money * 0.1);
          if (crit) g.review(p.id, crit.id);
        }
        p.askingPrice = Math.round(estimateValue(p, st) * 1.2);
        g.autoHang(p.id);
      }
      // reprice
      for (const p of g.hungPaintings()) if (!p.famous) p.askingPrice = Math.round(estimateValue(p, st) * 1.2);
      // invest
      const spend = () => {
        const b = g.buildable().filter(k => k.startsWith('0:'));
        if (b.length && st.money > g.cellCost(b[0]) * 1.6) {
          const lvl = st.prestige.level;
          const type = !g.hasRoom('shop') ? 'shop' : (lvl >= 3 && !g.hasRoom('vip')) ? 'vip' : (!g.hasRoom('cafe') && lvl >= 2) ? 'cafe' : 'gallery';
          if (!g.buildRoom(b[0], type).error) return true;
        }
        for (const line of ['studio', 'lighting', 'walls', 'marketing', 'floors', 'security', 'climate', 'facade', 'location']) {
          const info = g.upgradeInfo(line);
          if (info.next && !info.locked && st.money > info.next.cost * 1.5) { g.buyUpgrade(line); return true; }
        }
        for (const role of ['receptionist', 'janitor', 'guard', 'curator', 'appraiser']) {
          if (g.staffCount(role) === 0) {
            const c = st.candidates.list.find(x => x.role === role);
            if (c && st.money > c.salary * 30) { g.hire(c.id); return true; }
          }
        }
        return false;
      };
      let k = 0; while (k++ < 4 && spend());
      if (st.museum.ticketPrice < g.fairTicket()) g.setTicketPrice(g.fairTicket());
      for (const e of [...g.pendingEvents]) g.resolveEvent(e.id, e.choices[0].id);
    }
    // handle buyers: counter at asking then accept
    for (const b of [...g.buyers]) {
      const neg = g.startNegotiation(b.id);
      if (!neg) continue;
      let guard = 0;
      while (neg.status === 'open' && guard++ < 5) {
        if (neg.finalOffer || neg.offer >= neg.asking * 0.92) neg.accept();
        else neg.counter(Math.max(neg.offer + 1, neg.asking * (1 - guard * 0.05)));
      }
      g.finishNegotiation(neg);
    }
  }
  console.error = origErr;
  for (const r of dayReports.filter((_, i) => i % 5 === 0 || i === dayReports.length - 1)) {
    log.push(`day ${String(r.day).padStart(2)} | money ${String(Math.round(r.money)).padStart(9)} | visitors ${String(r.visitors).padStart(4)} | sales ${r.sales} | net ${Math.round(r.net)} | rating ${r.rating} | lvl ${r.level} (${r.pts}) | fame ${r.fame} | top ${r.top}`);
  }
  console.log('    ' + log.join('\n    '));
  console.log(`    prestige ${st.prestige.points} (level ${st.prestige.level}), rooms ${Object.keys(st.museum.cells).length}, staff ${st.staff.length}, sold ${st.stats.sales}, highest ${st.stats.highestSale}, fame ${Math.round(st.artist.fame)}`);
  assert.equal(errors.length, 0, errors.slice(0, 3).join('\n'));
  assert.ok(dayReports.length >= DAYS - 5, `days completed: ${dayReports.length}`);
  assert.ok(st.stats.sales > 10, 'bot sold paintings');
  assert.ok(st.prestige.level >= 2, 'bot progressed');
  assert.ok(st.money < 5e7, 'economy is not exploding');
  // state must still serialise
  const json = serialize(st);
  assert.ok(json.length < 2_500_000, `save size ${json.length}`);
});

const failed = results.filter(r => !r[1]);
console.log(`\n${results.length - failed.length}/${results.length} tests passed`);
process.exit(failed.length ? 1 : 0);
