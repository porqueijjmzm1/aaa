// Random events. Each event is plain data so it can be saved; the Game resolves choices by type.
import { FAMOUS_COLLECTORS } from '../data/people.js';
import { UPGRADES } from '../data/museum.js';
import { rand } from '../core/rng.js';
import { money, niceRound } from '../core/format.js';
import { estimateValue } from './economy.js';
import { bestRating } from './critic.js';

let evtCounter = 1;
const mk = (type, title, text, choices, data = {}, extra = {}) => ({ id: `e${Date.now().toString(36)}${evtCounter++}`, type, title, text, choices, data, ...extra });

export function morningEvents(game, rng = rand) {
  const st = game.state;
  const out = [];
  const lvl = st.prestige.level;
  const owned = Object.values(st.paintings).filter(p => (p.location === 'wall' || p.location === 'storage'));
  const hung = owned.filter(p => p.location === 'wall');
  const flags = st.events.todayFlags = {};

  // Weather & crowds
  const w = rng.next();
  if (w < 0.08) { flags.storm = true; out.push(mk('notice', 'Storm warning', 'Heavy rain all day. Expect fewer visitors.', [{ id: 'ok', label: 'Understood' }])); }
  else if (w < 0.17 && st.time.day > 2) { flags.schoolTrip = true; out.push(mk('notice', 'School trip!', 'Three classes of art students are visiting today. Expect crowds of young visitors.', [{ id: 'ok', label: 'Great' }])); }
  else if (w < 0.24) { flags.sunny = true; }

  // Anonymous offer for one of your works
  if (owned.length >= 3 && rng.chance(0.07 + Math.min(0.05, lvl * 0.01))) {
    const p = rng.pick(owned.filter(x => !x.famous)) || rng.pick(owned);
    if (p) {
      const est = estimateValue(p, st);
      const mult = rng.chance(0.05) ? rng.range(4, 6) : rng.range(1.7, 3.2);
      const offer = niceRound(est * mult);
      out.push(mk('offer', 'A letter on heavy cream paper',
        `An anonymous collector writes: “I have admired "${p.name}" from afar. I am prepared to pay ${money(offer)} — today only.” (Market estimate: ${money(est)}.)`,
        [{ id: 'accept', label: `Sell for ${money(offer, true)}` }, { id: 'decline', label: 'Decline politely' }],
        { pid: p.id, offer }, { expires: st.time.day }));
    }
  }

  // Viral moment — ordinary paintings can suddenly become valuable
  if (hung.length >= 2 && rng.chance(0.05)) {
    const sorted = [...hung].sort((a, b) => estimateValue(a, st) - estimateValue(b, st));
    const p = rng.pick(sorted.slice(0, Math.max(1, Math.ceil(sorted.length / 2))));
    const boost = Math.round(rng.range(1.5, 3) * 100) / 100;
    p.viral = Math.max(p.viral || 0, boost);
    p.popularity = Math.min(100, (p.popularity || 0) + 25);
    out.push(mk('notice', 'Going viral! 📱', `A photo of "${p.name}" exploded on social media overnight. Its value has jumped about ${Math.round(boost * 100)}% — but hype fades fast.`, [{ id: 'ok', label: 'Ride the wave' }], { pid: p.id }));
  }

  // Traveling exhibition
  if (lvl >= 2 && rng.chance(0.07) && !st.exhibitions.some(e => e.kind === 'traveling')) {
    const fee = niceRound(2500 * Math.pow(2.6, lvl - 2));
    const names = ['Treasures of the Hermitage', 'Light of the North', 'Masters of the Golden Age', 'Visions of Tomorrow', 'The Sea in Art'];
    const name = rng.pick(names);
    out.push(mk('traveling', 'Traveling exhibition offer', `The touring show “${name}” can stop at your museum for 3 days for a fee of ${money(fee)}. It typically boosts attendance by 60%.`,
      [{ id: 'host', label: `Host for ${money(fee, true)}` }, { id: 'decline', label: 'Not now' }], { fee, name }));
  }

  // Billionaire private viewing
  if (lvl >= 3 && game.hasRoom('vip') && owned.length >= 3 && rng.chance(0.045)) {
    out.push(mk('private', 'A private viewing request 💎', 'A billionaire’s assistant asks for an after-hours private viewing in your VIP lounge. They are known to pay far above estimates for work they love.',
      [{ id: 'accept', label: 'Arrange it' }, { id: 'decline', label: 'Decline' }], {}));
  }

  // Leak / humidity damage without climate control
  const climate = st.museum.upgrades.climate;
  if (hung.length && rng.chance(climate === 0 ? 0.05 : climate === 1 ? 0.02 : 0)) {
    const p = rng.pick(hung);
    const dmg = rng.int(12, 28);
    p.condition = Math.max(30, (p.condition ?? 100) - dmg);
    const repair = niceRound(estimateValue(p, st) * 0.05 + 50);
    out.push(mk('leak', 'Humidity damage', `Moisture warped the canvas of "${p.name}" (condition −${dmg}%). A conservator can restore it for ${money(repair)}. Better climate control prevents this.`,
      [{ id: 'repair', label: `Restore (${money(repair, true)})` }, { id: 'ignore', label: 'Leave it' }], { pid: p.id, repair, dmg }));
  }
  return out;
}

// Rolled once per in-game hour while open.
export function hourlyEvents(game, rng = rand) {
  const st = game.state;
  const lvl = st.prestige.level;
  const out = [];
  const hung = Object.values(st.paintings).filter(p => p.location === 'wall');

  // A famous critic praises a painting in public
  const rated = hung.filter(p => bestRating(p) >= 6 && !p.famous);
  if (rated.length && rng.chance(0.012 + lvl * 0.002)) {
    const p = rng.pick(rated);
    const boost = rng.range(0.2, 0.45);
    p.praise = Math.min(1.2, (p.praise || 0) + boost);
    out.push({ kind: 'praise', pid: p.id, boost });
  }
  // Celebrity drop-in
  if (lvl >= 2 && rng.chance(0.012 + lvl * 0.004)) out.push({ kind: 'spawn', archetype: 'celebrity' });
  // Named collector visit
  const eligible = FAMOUS_COLLECTORS.filter(c => c.minLevel <= lvl);
  if (eligible.length && rng.chance(0.02 + lvl * 0.004)) {
    const c = rng.pick(eligible);
    const rel = st.collectors[c.id]?.relationship || 0;
    out.push({ kind: 'collector', collector: c, relationship: rel });
  }
  return out;
}

// Night-time theft attempt. Returns an outcome or null.
export function theftCheck(game, rng = rand) {
  const st = game.state;
  const hung = Object.values(st.paintings).filter(p => p.location === 'wall');
  if (!hung.length) return null;
  const vals = hung.map(p => ({ p, v: estimateValue(p, st) })).sort((a, b) => b.v - a.v);
  const top = vals[0].v;
  const exposure = Math.min(1.4, Math.log10(Math.max(10, top)) / 4.5);
  const protect = UPGRADES.security.tiers[st.museum.upgrades.security].protect;
  const rooms = Object.keys(st.museum.cells).length;
  const guards = st.staff.filter(s => s.role === 'guard').length;
  const coverage = Math.min(1, (guards * 4) / Math.max(1, rooms));
  const caseProtected = hung.filter(p => p.slotId && p.slotId.includes(':c:')).length;
  let chance = 0.06 * exposure * (1 - protect) * (1 - coverage * 0.6);
  if (st.time.day < 4) chance = 0;
  if (!rng.chance(chance)) return null;
  const targetPool = vals.slice(0, Math.max(1, Math.min(4, vals.length))).filter(x => !(x.p.slotId || '').includes(':c:') || caseProtected === vals.length);
  const target = rng.pick(targetPool.length ? targetPool : vals.slice(0, 1));
  const stopChance = Math.min(0.92, protect * 0.6 + coverage * 0.5);
  if (rng.chance(stopChance)) return { stopped: true, p: target.p, guard: rng.pick(st.staff.filter(s => s.role === 'guard'))?.name || 'The alarm system' };
  return { stopped: false, p: target.p, value: target.v, insure: UPGRADES.security.tiers[st.museum.upgrades.security].insure };
}
