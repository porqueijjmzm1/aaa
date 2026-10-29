// Visitor and staff simulation (logic only). The 3D layer mirrors these agents.
import { ARCHETYPES, FIRST_NAMES, LAST_NAMES, THOUGHTS, CHATTER } from '../data/people.js';
import { STYLES, THEMES } from '../data/art.js';
import { ROOM_TYPES, UPGRADES } from '../data/museum.js';
import { roomPath, avoidObstacles, cellAt, FLOOR_H, LOBBY_KEY, parseKey } from './layout.js';
import { buyerValuation } from './negotiation.js';
import { intrinsic, locationWealth } from './economy.js';
import { bestRating } from './critic.js';
import { rand, clamp } from '../core/rng.js';
import { money } from '../core/format.js';

const WALK_SPEED = 1.3;
const SKIN = ['#f1d3bd', '#e8b996', '#c98d63', '#a0663f', '#6e4428', '#f5dfcf'];
const HAIR = ['#1a1410', '#3b2416', '#6b4423', '#a8743d', '#d6b26d', '#8a8a8a', '#e3dccf', '#5a1e14'];
const CLOTHES = ['#2f3e46', '#7a4e3a', '#3d5a80', '#8d6a9f', '#5f7c55', '#a23e48', '#d8c3a5', '#3a3a3a', '#c97b4a', '#486581', '#e0e0d8', '#6d597a'];
const PANTS = ['#2b2b2b', '#3b4a5a', '#5a4a3a', '#1f2a36', '#6b6255', '#d8d2c4'];

export class VisitorSim {
  constructor(game) {
    this.game = game;
    this.agents = [];
    this.nextId = 1;
    this.spawnAcc = 0;
    this.time = 0;
    this.groupScale = 1;
    this.peopleToday = 0;
  }
  get state() { return this.game.state; }
  get layout() { return this.game.layout; }
  get visitors() { return this.agents.filter(a => a.kind === 'visitor'); }

  reset() { this.agents = []; this.spawnAcc = 0; }

  // ---------------- spawning ----------------
  peopleRate() {
    const g = this.game;
    const st = this.state;
    const hour = st.time.minutes / 60;
    const timeCurve = 0.65 + 0.55 * Math.exp(-Math.pow((hour - 14) / 3.2, 2));
    const up = st.museum.upgrades;
    const traffic = UPGRADES.location.tiers[up.location].traffic;
    const marketing = 1 + UPGRADES.marketing.tiers[up.marketing].traffic + g.staffPower('marketer') * 0.12;
    const ratingF = 0.55 + (st.rating / 5) * 0.65;
    const ticket = g.ticketFactor();
    const boost = g.trafficBoost();
    const attract = g.attractiveness();
    return 0.12 * attract * traffic * marketing * ratingF * timeCurve * ticket * boost;
  }

  update(dt) {
    this.time += dt;
    const g = this.game;
    if (g.isOpen()) {
      const people = this.peopleRate();
      const cap = g.capacity();
      const maxAgents = g.maxAgents();
      const expected = people * 75; // average stay ~75 sim-seconds
      this.groupScale = Math.max(1, Math.min(expected, cap * 1.5) / Math.max(4, maxAgents * 0.8));
      this.spawnAcc += dt * people / this.groupScale;
      let guard = 0;
      while (this.spawnAcc >= 1 && guard++ < 3) {
        this.spawnAcc -= 1;
        const count = this.visitors.length;
        if (count < maxAgents && count * this.groupScale < cap) this.spawnVisitor();
      }
      if (this.spawnAcc > 3) this.spawnAcc = 3;
    }
    this.syncStaff();
    for (const a of this.agents) this.updateAgent(a, dt);
    this.separate(dt);
    const gone = this.agents.filter(a => a.state === 'gone');
    if (gone.length) {
      for (const a of gone) if (a.kind === 'visitor') g.visitorLeft(a);
      this.agents = this.agents.filter(a => a.state !== 'gone');
    }
  }

  pickArchetype(rng) {
    const st = this.state;
    const lvl = st.prestige.level;
    const loc = st.museum.upgrades.location;
    const hasVip = this.game.hasRoom('vip');
    const gala = this.game.galaActive();
    const entries = Object.values(ARCHETYPES).map(a => {
      let w = a.weight;
      if (a.id === 'collector' || a.id === 'investor') w *= (1 + 0.5 * (lvl - 1)) * (1 + 0.45 * loc) * (hasVip ? 1.8 : 1) * (gala ? 4 : 1);
      if (a.id === 'celebrity') w *= (1 + 0.6 * (lvl - 1)) * (1 + loc) * (hasVip ? 1.5 : 1) * (gala ? 3 : 1) * (lvl >= 2 ? 1 : 0);
      if (a.id === 'billionaire') w *= (lvl >= 3 ? 1 : 0) * (1 + 0.7 * (lvl - 3)) * (1 + loc) * (hasVip ? 1.5 : 1) * (gala ? 3 : 1);
      if (a.id === 'student') w *= Math.max(0.3, 1 - loc * 0.2);
      if (a.id === 'bargain') w *= Math.max(0.4, 1 - loc * 0.15);
      if (a.id === 'artlover') w *= 1 + lvl * 0.1;
      if (this.game.event?.schoolTrip && a.id === 'student') w *= 8;
      return [a.id, w];
    });
    return rng.weighted(entries);
  }

  makeLook(rng, opts = {}) {
    const female = opts.female ?? rng.chance(0.5);
    return {
      seed: rng.int(1, 1e9),
      female,
      skin: rng.pick(SKIN),
      hair: opts.hair || rng.pick(HAIR),
      hairStyle: female ? rng.pick(['long', 'bun', 'bob', 'ponytail']) : rng.pick(['short', 'short', 'bald', 'curly']),
      top: opts.outfit || rng.pick(CLOTHES),
      bottom: rng.pick(PANTS),
      shoes: rng.pick(['#1a1a1a', '#5a3a22', '#e8e8e8', '#3a2a1a']),
      height: rng.range(0.93, 1.07),
      skirt: female && rng.chance(0.35),
      prop: opts.prop || null,
      hat: !opts.noHat && rng.chance(0.08),
      glasses: rng.chance(0.18),
      vip: opts.vip || null,
      uniform: opts.uniform || null,
    };
  }

  spawnVisitor(forced = null, rng = rand) {
    const st = this.state;
    const lay = this.layout;
    if (!lay.entrance) return null;
    const arch = forced?.archetype || this.pickArchetype(rng);
    const def = ARCHETYPES[arch];
    const wealthMul = locationWealth(st) * (1 + (st.prestige.level - 1) * 0.15);
    const scale = def.vip ? Math.sqrt(wealthMul) : wealthMul;
    const budget = Math.round(rng.range(def.budget[0], def.budget[1]) * scale * (forced?.budgetMult || 1));
    const allStyles = Object.keys(STYLES);
    const pool = def.prefer ? def.prefer : allStyles;
    const styles = forced?.loves || [rng.pick(pool), ...(rng.chance(0.4) ? [rng.pick(allStyles)] : [])];
    let dislike = rng.pick(allStyles);
    if (styles.includes(dislike)) dislike = null;
    const vip = def.vip ? arch : null;
    const name = forced?.name || `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
    const look = this.makeLook(rng, {
      female: forced?.female, hair: forced?.hair, outfit: forced?.outfit || (vip === 'billionaire' ? rng.pick(['#f2f0ea', '#14161c']) : vip === 'celebrity' ? rng.pick(['#c2185b', '#b8860b', '#6a1b9a']) : null),
      prop: def.prop, vip, noHat: !!vip,
    });
    const out = lay.entrance.outside;
    const a = {
      id: this.nextId++, kind: 'visitor', name, archetype: arch,
      personality: forced?.personality || rng.pick(def.personalities),
      budget, wealthy: !!def.wealthy, critSens: def.critSens,
      prefs: { styles, dislike, theme: forced?.theme || rng.pick(Object.keys(THEMES)) },
      taste: rng.range(def.taste[0], def.taste[1]) + st.prestige.level * 1.5,
      stayTarget: rng.int(def.stay[0], def.stay[1]),
      collectorId: forced?.collectorId || null,
      relationship: forced?.relationship || 0,
      look, vip,
      pos: { x: out.x + rng.range(-3, 3), y: 0, z: out.z + rng.range(0, 3) },
      heading: Math.PI, f: 0, path: [], speed: WALK_SPEED * rng.range(0.85, 1.12) * (vip ? 0.85 : 1),
      anim: 'walk', state: 'enter', timer: 0,
      viewed: new Set(), satisfaction: 55, reactions: { bored: 0, neutral: 0, impressed: 0, excited: 0 },
      loved: null, visitedCafe: false, visitedShop: false, fatigue: 0, group: this.groupScale,
      bubble: null, talkCooldown: 10,
    };
    a.path = [{ ...lay.entrance.door }, { ...lay.entrance.inside }, this.payPoint(rng)];
    this.agents.push(a);
    this.peopleToday += a.group;
    if (def.entourage) {
      for (let i = 0; i < def.entourage; i++) this.spawnEscort(a, i, rng);
    }
    if (vip || a.collectorId) this.game.onVipArrived(a);
    return a;
  }

  spawnEscort(leader, i, rng) {
    const look = this.makeLook(rng, { female: rng.chance(0.2), outfit: '#111214', noHat: true });
    look.glasses = true;
    look.escort = true;
    this.agents.push({
      id: this.nextId++, kind: 'escort', name: 'Bodyguard', leader: leader.id, slot: i,
      look, pos: { x: leader.pos.x + (i ? 1 : -1), y: 0, z: leader.pos.z + 1.2 }, heading: Math.PI, f: 0,
      path: [], speed: WALK_SPEED * 1.1, anim: 'idle', state: 'escort', timer: 0, bubble: null,
    });
  }

  payPoint(rng) {
    const lobby = this.layout.cellMap[LOBBY_KEY];
    const pts = lobby.points.filter(p => p.kind === 'pay');
    const p = rng.pick(pts);
    return { x: p.x + rng.range(-0.3, 0.3), y: 0, z: p.z + rng.range(0, 0.4) };
  }

  // ---------------- staff ----------------
  syncStaff() {
    const st = this.state;
    const g = this.game;
    const minutes = st.time.minutes;
    const onDuty = minutes >= 8 * 60 + 20 && minutes < 20 * 60 + 40;
    const wanted = st.staff.filter(s => s.role === 'guard' || onDuty);
    const have = new Map(this.agents.filter(a => a.kind === 'staff').map(a => [a.staffId, a]));
    for (const s of wanted) {
      if (!have.has(s.id) && this.layout.entrance) {
        const rng = rand;
        const look = this.makeLook(rng, { female: s.female, outfit: s.uniformColor, noHat: true });
        look.uniform = s.role;
        look.hat = s.role === 'guard';
        const start = g.isOpen() || s.role === 'guard' ? this.randomPointInMuseum(rng) : { ...this.layout.entrance.outside };
        this.agents.push({
          id: this.nextId++, kind: 'staff', staffId: s.id, role: s.role, name: s.name, look,
          pos: { ...start }, heading: 0, f: Math.round(start.y / FLOOR_H), path: [], speed: WALK_SPEED * 0.9,
          anim: 'idle', state: 'staffIdle', timer: rng.range(0, 2), bubble: null,
        });
      }
    }
    const wantedIds = new Set(wanted.map(s => s.id));
    for (const a of this.agents) {
      if (a.kind === 'staff' && !wantedIds.has(a.staffId) && !a.leaving && a.state !== 'gone') {
        if (!st.staff.find(s => s.id === a.staffId)) a.state = 'gone';
        else this.sendToExit(a);
      }
    }
  }

  randomPointInMuseum(rng, cellKey = null) {
    const cells = this.layout.cells;
    const c = cellKey ? this.layout.cellMap[cellKey] : rng.pick(cells);
    for (let i = 0; i < 8; i++) {
      const p = { x: c.center.x + rng.range(-4.3, 4.3), y: c.center.y, z: c.center.z + rng.range(-4.3, 4.3) };
      if (!c.obstacles.some(o => Math.hypot(o.x - p.x, o.z - p.z) < o.r + 0.4) && !(c.stairHole && p.x < c.stairHole.x1 + 0.5 && p.z > c.stairHole.z0 - 0.5 && p.z < c.stairHole.z1 + 0.5)) return p;
    }
    return { ...c.center };
  }

  updateStaff(a, dt) {
    const rng = rand;
    const lay = this.layout;
    if (a.state === 'walk') return this.walk(a, dt);
    a.timer -= dt;
    if (a.timer > 0) return;
    switch (a.role) {
      case 'receptionist': {
        const lobby = lay.cellMap[LOBBY_KEY];
        const sp = lobby.points.find(p => p.kind === 'staff');
        const idx = this.agents.filter(x => x.role === 'receptionist').indexOf(a);
        const target = { x: sp.x + (idx ? 1.1 : -0.3), y: 0, z: sp.z };
        if (Math.hypot(a.pos.x - target.x, a.pos.z - target.z) > 0.3) { this.goTo(a, target, LOBBY_KEY, 'staffIdle'); return; }
        a.anim = 'idle'; a.faceTo = Math.PI * 0; a.heading = 0; a.timer = 3;
        return;
      }
      case 'janitor': {
        if (a.anim === 'clean') { a.anim = 'idle'; a.timer = 1; return; }
        const p = this.randomPointInMuseum(rng);
        a.next = 'clean';
        this.goTo(a, p, cellAt(p.x, p.z, Math.round(p.y / FLOOR_H)), 'staffClean');
        return;
      }
      case 'curator':
      case 'appraiser': {
        const hung = this.game.hungPaintings();
        if (hung.length && rng.chance(0.75)) {
          const p = rng.pick(hung);
          const slot = lay.slotMap[p.slotId];
          if (slot) {
            this.goTo(a, { x: slot.view.x + rng.range(-0.5, 0.5), y: slot.view.y, z: slot.view.z }, slot.cell, 'staffView', { faceSlot: slot });
            return;
          }
        }
        const pt = this.randomPointInMuseum(rng);
        this.goTo(a, pt, cellAt(pt.x, pt.z, Math.round(pt.y / FLOOR_H)), 'staffIdle');
        return;
      }
      case 'marketer': {
        const pt = this.randomPointInMuseum(rng, LOBBY_KEY);
        this.goTo(a, pt, LOBBY_KEY, 'staffIdle');
        return;
      }
      default: { // guard patrol
        const pt = this.randomPointInMuseum(rng);
        this.goTo(a, pt, cellAt(pt.x, pt.z, Math.round(pt.y / FLOOR_H)), 'staffIdle');
      }
    }
  }

  // ---------------- movement ----------------
  goTo(a, target, targetCell, next, extra = {}) {
    const lay = this.layout;
    const fromCell = cellAt(a.pos.x, a.pos.z, a.f) || LOBBY_KEY;
    const validFrom = lay.cellMap[fromCell] ? fromCell : LOBBY_KEY;
    const route = roomPath(lay, validFrom, targetCell);
    if (!route) return false;
    const pts = [...route, { x: target.x, y: target.y ?? 0, z: target.z }];
    const path = [];
    let cur = { ...a.pos };
    for (const p of pts) {
      if (p.stairs || cur.stairs) { path.push(p); cur = p; continue; }
      const mid = { x: (cur.x + p.x) / 2, z: (cur.z + p.z) / 2 };
      const f = Math.round((p.y ?? 0) / FLOOR_H);
      const cell = lay.cellMap[cellAt(mid.x, mid.z, f)];
      path.push(...avoidObstacles(cell, cur, p));
      cur = p;
    }
    a.path = path;
    a.state = 'walk';
    a.anim = 'walk';
    a.next = next;
    Object.assign(a, extra);
    return true;
  }

  walk(a, dt) {
    if (!a.path.length) { this.arrive(a); return; }
    const t = a.path[0];
    const dx = t.x - a.pos.x, dz = t.z - a.pos.z;
    const ty = t.y ?? a.pos.y;
    const dist = Math.hypot(dx, dz);
    const step = a.speed * dt;
    if (dist <= step || dist < 0.08) {
      a.pos.x = t.x; a.pos.z = t.z; a.pos.y = ty;
      a.path.shift();
      if (!a.path.length) this.arrive(a);
    } else {
      const k = step / dist;
      a.pos.x += dx * k; a.pos.z += dz * k;
      // vertical motion follows horizontal progress (stairs)
      const dy = ty - a.pos.y;
      if (Math.abs(dy) > 0.001) a.pos.y += dy * Math.min(1, k);
      const want = Math.atan2(dx, dz);
      a.heading = turn(a.heading, want, dt * 8);
    }
    a.f = a.pos.y > FLOOR_H * 0.5 ? 1 : 0;
    a.anim = 'walk';
  }

  arrive(a) {
    const next = a.next;
    a.anim = 'idle';
    if (a.kind === 'staff') {
      a.state = 'staffIdle';
      if (next === 'staffClean') { a.anim = 'clean'; a.timer = rand.range(4, 7); }
      else if (next === 'staffView') { a.anim = 'view'; a.timer = rand.range(5, 9); if (a.faceSlot) a.heading = Math.atan2(-a.faceSlot.normal.x, -a.faceSlot.normal.z); }
      else if (next === 'exit') a.state = 'gone';
      else a.timer = rand.range(2, 6);
      return;
    }
    switch (next) {
      case 'pay': a.state = 'pay'; a.timer = rand.range(1.2, 2.6) * (this.game.staffPower('receptionist') > 0 ? 0.6 : 1); a.heading = Math.PI; break;
      case 'view': this.startViewing(a); break;
      case 'sit': a.state = 'sit'; a.anim = 'sit'; a.timer = rand.range(6, 12); if (a.seat) a.heading = a.seat.face; break;
      case 'cafe': a.state = 'cafe'; a.anim = 'sit'; a.timer = rand.range(8, 14); if (a.seat) a.heading = a.seat.face; break;
      case 'shop': a.state = 'shop'; a.anim = 'view'; a.timer = rand.range(5, 8); break;
      case 'wander': a.state = 'choose'; a.timer = rand.range(1, 3); break;
      case 'exit': a.state = 'gone'; break;
      default: a.state = 'choose'; a.timer = 0.5;
    }
  }

  sendToExit(a) {
    const lay = this.layout;
    if (!lay.entrance) { a.state = 'gone'; return; }
    const ok = this.goTo(a, lay.entrance.inside, LOBBY_KEY, 'toDoor');
    if (!ok) { a.state = 'gone'; return; }
    a.path.push({ ...lay.entrance.door }, { x: lay.entrance.outside.x + rand.range(-4, 4), y: 0, z: lay.entrance.outside.z + rand.range(0, 4) });
    a.next = 'exit';
    a.state = a.kind === 'visitor' ? 'leave' : 'walk';
    a.leaving = true;
  }

  // ---------------- visitor behaviour ----------------
  updateAgent(a, dt) {
    if (a.kind === 'staff') return this.updateStaff(a, dt);
    if (a.kind === 'escort') return this.updateEscort(a, dt);
    if (a.bubble && a.bubble.until < this.time) a.bubble = null;
    a.talkCooldown -= dt;
    switch (a.state) {
      case 'enter':
        a.next = 'pay';
        this.walk(a, dt);
        if (a.state === 'enter' && !a.path.length) this.arrive(a);
        break;
      case 'walk':
      case 'leave':
        this.walk(a, dt);
        break;
      case 'pay':
        a.timer -= dt;
        if (a.timer <= 0) {
          this.game.chargeTicket(a);
          if (a.vip) this.bubble(a, a.vip === 'billionaire' ? '💎' : '⭐', 4, 'vip');
          a.state = 'choose'; a.timer = 0.3;
        }
        break;
      case 'choose':
        a.timer -= dt;
        if (a.timer <= 0) this.choose(a);
        break;
      case 'view':
        a.timer -= dt;
        if (a.faceSlot) a.heading = turn(a.heading, Math.atan2(-a.faceSlot.normal.x, -a.faceSlot.normal.z), dt * 5);
        if (a.timer <= 0) this.finishViewing(a);
        break;
      case 'buyer':
        if (a.faceSlot) a.heading = turn(a.heading, Math.atan2(-a.faceSlot.normal.x, -a.faceSlot.normal.z), dt * 5);
        a.anim = 'idle';
        if (!a.negotiating) {
          a.timer -= dt;
          if (a.timer <= 0) this.game.buyerTimeout(a);
        }
        if (!a.bubble) this.bubble(a, '💶', 999, 'buyer');
        break;
      case 'sit': case 'cafe': case 'shop':
        a.timer -= dt;
        if (a.timer <= 0) {
          if (a.state === 'cafe') this.game.cafeSpend(a);
          if (a.state === 'shop') this.game.shopSpend(a);
          a.fatigue = Math.max(0, a.fatigue - 3);
          a.state = 'choose'; a.timer = 0.4; a.seatTaken = null;
        }
        break;
      case 'talk':
        a.timer -= dt;
        if (a.partner) {
          const p = this.agents.find(x => x.id === a.partner);
          if (p) a.heading = turn(a.heading, Math.atan2(p.pos.x - a.pos.x, p.pos.z - a.pos.z), dt * 6);
        }
        a.anim = 'talk';
        if (a.timer <= 0) { a.state = 'choose'; a.timer = 0.3; a.partner = null; }
        break;
      default: break;
    }
  }

  updateEscort(a, dt) {
    const leader = this.agents.find(x => x.id === a.leader);
    if (!leader || leader.state === 'gone') {
      if (a.state !== 'leave') { this.sendToExit(a); a.state = 'leave'; a.next = 'exit'; }
      this.walk(a, dt);
      if (!a.path.length) a.state = 'gone';
      return;
    }
    const side = a.slot ? 1 : -1;
    const back = { x: -Math.sin(leader.heading), z: -Math.cos(leader.heading) };
    const right = { x: Math.cos(leader.heading), z: -Math.sin(leader.heading) };
    const tx = leader.pos.x + back.x * 1.3 + right.x * side * 0.9;
    const tz = leader.pos.z + back.z * 1.3 + right.z * side * 0.9;
    const dx = tx - a.pos.x, dz = tz - a.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.4) {
      const sp = Math.min(d, a.speed * (d > 3 ? 1.6 : 1) * dt);
      a.pos.x += (dx / d) * sp; a.pos.z += (dz / d) * sp;
      a.heading = turn(a.heading, Math.atan2(dx, dz), dt * 6);
      a.anim = 'walk';
    } else {
      a.anim = 'idle';
      a.heading = turn(a.heading, leader.heading, dt * 3);
    }
    a.pos.y += (leader.pos.y - a.pos.y) * Math.min(1, dt * 4);
    a.f = leader.f;
  }

  bubble(a, text, secs = 3, kind = 'emoji') {
    a.bubble = { text, kind, until: this.time + secs };
  }

  choose(a) {
    const rng = rand;
    const g = this.game;
    const lay = this.layout;
    if (!g.isOpen() || a.viewed.size >= a.stayTarget || a.satisfaction < 15) { this.sendToExit(a); return; }
    a.fatigue += 1;
    // amenities
    if (!a.visitedCafe && g.hasRoom('cafe') && a.viewed.size >= 2 && rng.chance(0.22)) {
      const seat = this.freeSeat(rng, s => s.cafe);
      if (seat) { a.visitedCafe = true; a.seat = seat.seat; a.seatTaken = seat; this.goTo(a, seat.seat, seat.cell, 'cafe'); return; }
    }
    if (!a.visitedShop && g.hasRoom('shop') && a.viewed.size >= Math.max(1, a.stayTarget - 2) && rng.chance(0.35)) {
      const shop = lay.cells.find(c => c.type === 'shop');
      const pt = rng.pick(shop.points.filter(p => p.kind === 'browse'));
      a.visitedShop = true;
      this.goTo(a, { x: pt.x, y: shop.center.y, z: pt.z }, shop.key, 'shop');
      return;
    }
    if (a.fatigue > 4 && rng.chance(0.3)) {
      const seat = this.freeSeat(rng, s => !s.cafe);
      if (seat) { a.seat = seat.seat; a.seatTaken = seat; this.goTo(a, seat.seat, seat.cell, 'sit'); return; }
    }
    // paintings
    const hung = g.hungPaintings();
    const cands = [];
    for (const p of hung) {
      if (a.viewed.has(p.id)) continue;
      const slot = lay.slotMap[p.slotId];
      if (!slot) continue;
      if (a.archetype !== 'collector' && a.archetype !== 'investor' && !a.vip) {
        const ct = lay.cellMap[slot.cell]?.type;
        if (ct === 'vip' && !a.wealthy) continue;
      }
      const viewers = this.agents.filter(x => x.targetPid === p.id && (x.state === 'view' || x.state === 'walk')).length;
      if (viewers >= 3) continue;
      const d = Math.hypot(slot.view.x - a.pos.x, slot.view.z - a.pos.z) + Math.abs(slot.view.y - a.pos.y) * 3;
      let w = 1 + Math.max(0, this.appeal(p, a, false) - 30) / 20;
      if (a.prefs.styles.includes(p.style)) w *= 1.8;
      if (p.famous) w *= 1.6;
      w /= 1 + d / 14;
      w /= 1 + viewers;
      cands.push([{ p, slot }, w]);
    }
    if (!cands.length) {
      if (a.wanders >= 2) { this.sendToExit(a); return; }
      a.wanders = (a.wanders || 0) + 1;
      const pt = this.randomPointInMuseum(rng);
      this.goTo(a, pt, cellAt(pt.x, pt.z, Math.round(pt.y / FLOOR_H)), 'wander');
      return;
    }
    const pick = rng.weighted(cands);
    const { p, slot } = pick;
    const off = rng.range(-0.7, 0.7);
    const tx = slot.view.x + (slot.normal.z !== 0 ? off : 0) + rng.range(-0.2, 0.2);
    const tz = slot.view.z + (slot.normal.x !== 0 ? off : 0) + rng.range(-0.2, 0.2);
    a.targetPid = p.id;
    const ok = this.goTo(a, { x: tx, y: slot.view.y, z: tz }, slot.cell, 'view', { faceSlot: slot });
    if (!ok) { a.viewed.add(p.id); a.timer = 0.5; a.state = 'choose'; }
  }

  freeSeat(rng, filter) {
    const options = [];
    for (const c of this.layout.cells) {
      c.seats.forEach((s, i) => {
        if (!filter(s)) return;
        const id = `${c.key}:${i}`;
        if (this.agents.some(a => a.seatTaken && a.seatTaken.id === id)) return;
        options.push({ id, cell: c.key, seat: { ...s, y: c.center.y } });
      });
    }
    return options.length ? rng.pick(options) : null;
  }

  appeal(p, a, noise = true) {
    let v = intrinsic(p);
    if (a.prefs.styles.includes(p.style)) v += 15;
    if (a.prefs.dislike === p.style) v -= 18;
    if (a.prefs.theme === p.theme) v += 8;
    v += Math.min(100, p.popularity) * 0.08;
    v += this.game.displayBonus(p);
    if (p.famous) v += 15;
    const r = bestRating(p);
    if (r) v += (r - 5) * 2.2 * a.critSens;
    v += (p.viral || 0) * 10;
    if (noise) v += rand.gauss(0, 6);
    return v;
  }

  startViewing(a) {
    const p = this.state.paintings[a.targetPid];
    if (!p || p.location !== 'wall') { a.state = 'choose'; a.timer = 0.3; return; }
    a.state = 'view';
    a.anim = 'view';
    const ap = this.appeal(p, a);
    const diff = ap - a.taste;
    const reaction = diff < -12 ? 'bored' : diff < 4 ? 'neutral' : diff < 18 ? 'impressed' : 'excited';
    a.reaction = reaction;
    a.reactions[reaction]++;
    a.timer = { bored: 3, neutral: 5, impressed: 8, excited: 11 }[reaction] * rand.range(0.8, 1.25);
    const emoji = { bored: '🥱', neutral: '🙂', impressed: '😮', excited: '😍' }[reaction];
    if (rand.chance(0.55)) this.bubble(a, rand.chance(0.6) ? emoji : rand.pick(THOUGHTS[reaction]), 3, reaction === 'excited' ? 'love' : 'emoji');
    a.satisfaction += { bored: -6, neutral: 1, impressed: 6, excited: 10 }[reaction];
    const popGain = { bored: 0, neutral: 0.25, impressed: 0.9, excited: 1.8 }[reaction] * Math.sqrt(a.group);
    p.popularity = Math.min(100, (p.popularity || 0) + popGain);
    p.views = (p.views || 0) + Math.round(a.group);
    if ((reaction === 'impressed' || reaction === 'excited') && (!a.loved || ap > a.lovedScore)) { a.loved = p.name; a.lovedScore = ap; }
    if (reaction === 'excited' && a.vip) a.anim = 'cheer';
  }

  finishViewing(a) {
    const g = this.game;
    const rng = rand;
    const p = this.state.paintings[a.targetPid];
    a.viewed.add(a.targetPid);
    a.state = 'choose';
    a.timer = 0.4;
    if (!p || p.location !== 'wall') return;
    const interested = a.reaction === 'impressed' || a.reaction === 'excited';
    if (interested && !g.buyerFor(p.id) && g.canAddBuyer()) {
      let chance = ARCHETYPES[a.archetype].buy * (a.reaction === 'excited' ? 1.6 : 1) * g.buyerChanceMult(a) * Math.sqrt(a.group);
      if (!p.forSale) chance *= a.wealthy && a.reaction === 'excited' ? 0.25 : 0;
      if (rng.chance(Math.min(0.85, chance))) {
        const val = buyerValuation(p, a, this.state, rng);
        const asking = p.forSale ? p.askingPrice : val.ev * 1.6;
        if (asking <= val.maxPay * 1.5) {
          g.addBuyer(a, p, val, !p.forSale);
          return;
        }
        p.complaints = (p.complaints || 0) + 1;
        this.bubble(a, rng.pick(THOUGHTS.overpriced).replace('{price}', money(p.askingPrice, true)), 3.5, 'text');
        return;
      }
    }
    // social chatter
    if (a.talkCooldown <= 0 && rng.chance(0.14)) {
      const other = this.agents.find(o => o !== a && o.kind === 'visitor' && (o.state === 'choose' || o.state === 'view') &&
        Math.abs(o.pos.y - a.pos.y) < 1 && Math.hypot(o.pos.x - a.pos.x, o.pos.z - a.pos.z) < 3.5 && o.talkCooldown <= 0);
      if (other) {
        for (const [x, y] of [[a, other], [other, a]]) {
          x.state = 'talk'; x.partner = y.id; x.timer = rng.range(3, 5); x.talkCooldown = 25; x.anim = 'talk';
        }
        this.bubble(a, rng.pick(CHATTER), 3.2, 'text');
        this.bubble(other, '💬', 3, 'emoji');
      }
    }
  }

  // Called when the museum closes.
  closeMuseum() {
    for (const a of this.agents) {
      if (a.kind === 'visitor' && !a.leaving && !a.negotiating) this.sendToExit(a);
    }
  }

  separate(dt) {
    const arr = this.agents;
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      if (a.state === 'sit' || a.state === 'cafe') continue;
      for (let j = i + 1; j < arr.length; j++) {
        const b = arr[j];
        if (b.state === 'sit' || b.state === 'cafe') continue;
        if (Math.abs(a.pos.y - b.pos.y) > 1) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 0.36 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (0.6 - d) * 0.5 * Math.min(1, dt * 6);
        const nx = dx / d, nz = dz / d;
        const aMov = a.anim === 'walk', bMov = b.anim === 'walk';
        const wa = aMov && !bMov ? 1 : !aMov && bMov ? 0 : 0.5;
        a.pos.x -= nx * push * wa; a.pos.z -= nz * push * wa;
        b.pos.x += nx * push * (1 - wa); b.pos.z += nz * push * (1 - wa);
      }
    }
  }

  // Staff and visitor counts per room, for crowding and cleaning.
  occupancy() {
    const occ = {};
    for (const a of this.agents) {
      if (a.kind !== 'visitor') continue;
      const k = cellAt(a.pos.x, a.pos.z, a.f);
      if (k) occ[k] = (occ[k] || 0) + a.group;
    }
    return occ;
  }
}

function turn(cur, target, rate) {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * Math.min(1, rate);
}

export { parseKey };
