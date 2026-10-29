// Main UI controller: HUD, dock, side sheet, modals, toasts, NPC bubbles,
// event cards and the bridge between taps in the 3D world and the game.
import { $, $$, el, on, esc, ICON } from './dom.js';
import { money, clock, stars, niceRound } from '../core/format.js';
import { levelName, nextLevel, currentGoal, challengeProgress } from '../systems/progression.js';
import { PRESTIGE_LEVELS } from '../data/museum.js';
import { ARCHETYPES, PERSONALITIES } from '../data/people.js';
import { estimateValue } from '../systems/economy.js';
import { thumbnail, portraitAvatar } from '../systems/paintgen.js';
import { saveGame } from '../systems/state.js';
import { FLOOR_H } from '../systems/layout.js';
import * as Panels from './panels.js';
import { StudioUI } from './studio.js';
import { openCritic } from './critic.js';
import { openNegotiation } from './negotiation.js';
import { openAuction } from './auction.js';
import * as Modals from './modals.js';

export class UI {
  constructor({ game, world, audio, settings, bus, onNewGame, onSettings }) {
    this.game = game;
    this.world = world;
    this.audio = audio;
    this.settings = settings;
    this.bus = bus;
    this.onNewGame = onNewGame;
    this.onSettings = onSettings;
    this.sheet = null;
    this.mode = 'normal';
    this.cards = new Map();
    this.bubbleEls = new Map();
    this.shownMoney = game.state.money;
    this.follow = null;
    this.hudCache = {};
    this.root = $('#app');
    this.buildDom();
    this.studio = new StudioUI(this);
    this.bindBus();
    this.bindInput();
    this.refreshTracker();
    this.syncBuyerCards();
    for (const e of game.pendingEvents) this.addEventCard(e);
  }

  get state() { return this.game.state; }

  // ---------------- DOM ----------------
  buildDom() {
    const app = this.root;
    app.insertAdjacentHTML('beforeend', `
      <div id="hud-top">
        <div class="glass hud-block hud-museum" data-act="stats">
          <div class="crest">M</div>
          <div class="grow">
            <div class="name" id="h-name"></div>
            <div class="lvl" id="h-lvl"></div>
            <div class="bar"><i id="h-lvlbar"></i></div>
          </div>
        </div>
        <div class="glass hud-block hud-time">
          <div class="tline"><div class="clock" id="h-clock">09:00</div><div class="day" id="h-day">Day 1</div></div>
          <div class="row speed" id="speed">
            <button data-speed="0" title="Pause (Space)">${ICON.pause}</button>
            <button data-speed="1" title="Normal speed (1)">${ICON.play}</button>
            <button data-speed="2" title="Fast (2)">${ICON.fast}</button>
            <button data-speed="4" title="Very fast (3)"><b style="font-size:11px">×4</b></button>
          </div>
        </div>
        <div class="glass hud-block hud-money" data-act="stats">
          <div class="m" id="h-money">€0</div>
          <div class="sub"><span>${ICON.people}<b id="h-vis">0</b></span><span>${ICON.star}<b id="h-rating">3.0</b></span><span>${ICON.easel}<b id="h-sess">3</b></span></div>
        </div>
      </div>
      <div id="goal-tracker" class="glass"></div>
      <div id="cards"></div>
      <div id="view-tools">
        <button class="btn" data-tool="walk" title="Walk through the museum">${ICON.walk}</button>
        <button class="btn" data-tool="floor" title="Show floors">${ICON.layers}<span class="lbl" id="floor-lbl">ALL</span></button>
        <button class="btn on" data-tool="walls" title="Cut-away walls">${ICON.walls}</button>
        <button class="btn" data-tool="center" title="Recenter camera">${ICON.target}</button>
      </div>
      <nav id="dock" class="glass">
        <button class="studio-btn" data-panel="studio">${ICON.easel}<span>Studio</span></button>
        <button data-panel="collection">${ICON.frames}<span>Collection</span></button>
        <button data-panel="build">${ICON.build}<span>Build</span></button>
        <button data-panel="staff">${ICON.staff}<span>Staff</span></button>
        <button data-panel="market">${ICON.market}<span>Market</span></button>
        <button data-panel="stats">${ICON.stats}<span>Finance</span></button>
        <button data-panel="goals">${ICON.trophy}<span>Goals</span></button>
        <button data-panel="menu">${ICON.menu}<span>Menu</span></button>
      </nav>
      <aside id="sheet" class="glass"><div class="sheet-head"><h2 id="sheet-title"></h2><button class="btn icon ghost" data-act="close-sheet">${ICON.close}</button></div><div class="sheet-body" id="sheet-body"></div></aside>
      <div id="bubbles"></div>
      <div id="toasts"></div>
      <div id="letterbox"><div class="caption"><div class="small" id="cine-small"></div><div class="big" id="cine-big"></div></div></div>
      <div id="confetti"></div>
      <div id="modal-layer"></div>
      <div id="joystick" class="hidden"><div class="knob"></div></div>
      <div id="walk-hint" class="glass walk-hint hidden"></div>
      <div id="modebar" class="glass modebar hidden"></div>
      <div id="popover" class="glass popover hidden"></div>
      <div id="studio-ui"></div>
      <div id="fps" class="hidden"></div>
    `);
    $('#h-name').textContent = this.state.meta.museumName;
  }

  bindInput() {
    const app = this.root;
    on($('#dock'), 'click', 'button', (e, b) => {
      this.audio.start();
      this.audio.play('click');
      const p = b.dataset.panel;
      if (p === 'studio') return this.studio.open();
      if (this.sheet === p) this.closeSheet(); else this.openSheet(p);
    });
    on($('#speed'), 'click', 'button', (e, b) => { this.audio.start(); this.game.setSpeed(Number(b.dataset.speed)); this.audio.play('click'); });
    on(app, 'click', '[data-act="close-sheet"]', () => this.closeSheet());
    on($('#hud-top'), 'click', '[data-act="stats"]', () => this.openSheet('stats'));
    $('#goal-tracker').addEventListener('click', () => $('#goal-tracker').classList.toggle('open'));
    on($('#view-tools'), 'click', 'button', (e, b) => this.tool(b.dataset.tool));
    on($('#bubbles'), 'click', '.bubble.buyer', (e, b) => this.negotiate(Number(b.dataset.id)));
    // taps in the 3D world
    this.world.rig.onTap = (nx, ny) => { this.audio.start(); this.handleTap(this.world.pick(nx, ny)); };
    window.addEventListener('keydown', e => this.key(e));
    // first interaction unlocks audio
    const unlock = () => { this.audio.start(); window.removeEventListener('pointerdown', unlock); };
    window.addEventListener('pointerdown', unlock);
    this.bindJoystick();
  }

  key(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (this.mode === 'studio') { if (e.key === 'Escape') this.studio.close(); return; }
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if ($('#modal-layer').classList.contains('show')) return;
      if (this.mode === 'place' || this.mode === 'build') return this.setMode('normal');
      if (this.world.rig.mode === 'walk') return this.tool('walk');
      if (this.sheet) return this.closeSheet();
    }
    if ($('#modal-layer').classList.contains('show')) return;
    if (k === ' ') { e.preventDefault(); this.game.setSpeed(this.state.time.speed > 0 ? 0 : 1); }
    if (k === '1') this.game.setSpeed(1);
    if (k === '2') this.game.setSpeed(2);
    if (k === '3') this.game.setSpeed(4);
    if (k === 'p') this.studio.open();
    if (k === 'c') this.openSheet('collection');
    if (k === 'b') this.openSheet('build');
  }

  // ---------------- bus ----------------
  bindBus() {
    const b = this.bus;
    b.on('toast', t => this.toast(t.text, t.kind, t.agentId));
    b.on('sold', d => this.onSold(d));
    b.on('buyerArrived', d => { this.audio.play('notify'); this.syncBuyerCards(); this.badge(); });
    b.on('buyersChanged', () => this.syncBuyerCards());
    b.on('event', e => { this.audio.play('notify'); this.addEventCard(e); });
    b.on('dayEnded', r => this.onDayEnded(r));
    b.on('levelUp', d => this.onLevelUp(d));
    b.on('achievement', d => { this.audio.play('upgrade'); this.toast(`🏆 Achievement unlocked: ${d.achievement.name}`, 'gold'); });
    b.on('goal', d => { this.audio.play('upgrade'); this.toast(`✔ Goal complete: ${d.goal.text} (+${money(d.goal.reward)})`, 'success'); this.refreshTracker(); });
    b.on('challenge', d => { this.audio.play('coin'); this.toast(`★ Daily challenge done: ${d.challenge.text} (+${money(d.challenge.reward)})`, 'success'); this.refreshTracker(); });
    b.on('vipArrived', d => this.addVipCard(d.agent));
    b.on('auctionStart', d => this.addAuctionCard(d.sessions));
    b.on('layoutChanged', () => { this.world.rebuild(); this.refreshSheet(); });
    b.on('roomBuilt', d => this.onRoomBuilt(d));
    b.on('upgradeBought', d => this.onUpgrade(d));
    b.on('hung', () => { this.world.museum.syncPaintings(); this.refreshSheet(); });
    b.on('unhung', () => { this.world.museum.syncPaintings(); });
    b.on('priceChanged', () => this.world.museum.syncPaintings());
    b.on('consigned', () => { this.world.museum.syncPaintings(); this.refreshSheet(); });
    b.on('staffChanged', () => this.refreshSheet());
    b.on('praise', d => { this.audio.play('reveal'); });
    b.on('victory', () => setTimeout(() => Modals.victory(this), 1500));
    b.on('qualityAuto', d => this.toast(`Graphics lowered to "${d.q}" for smoother play.`, 'info'));
    b.on('coins', d => { if (d.agent && !d.agent.bubble) d.agent.bubble = { text: `+${money(d.amount)}`, kind: 'text', until: this.game.sim.time + 2 }; });
    b.on('speed', () => this.updateSpeedButtons());
    b.on('dayStarted', () => this.refreshTracker());
    b.on('opened', () => this.refreshTracker());
    b.on('acquired', d => { this.audio.play('bigsale'); this.confetti(60, true); });
  }

  // ---------------- sheet ----------------
  openSheet(name, ctx = null) {
    if (this.mode === 'studio') return;
    this.audio.play('open');
    this.sheet = name;
    this.sheetCtx = ctx;
    $$('#dock button').forEach(b => b.classList.toggle('on', b.dataset.panel === name));
    $('#sheet').classList.add('open');
    this.renderSheet();
    if (window.innerWidth <= 760) $('#goal-tracker').classList.add('hidden');
  }
  closeSheet() {
    if (!this.sheet) return;
    this.audio.play('close');
    this.sheet = null;
    $('#sheet').classList.remove('open');
    $$('#dock button').forEach(b => b.classList.remove('on'));
    $('#goal-tracker').classList.remove('hidden');
    this.world.museum.highlight(null);
    if (this.mode === 'build') this.setMode('normal');
  }
  renderSheet() {
    if (!this.sheet) return;
    const body = $('#sheet-body');
    const scroll = body.scrollTop;
    const fn = Panels[this.sheet];
    if (!fn) return;
    try {
      const { title, html, bind } = fn(this, this.sheetCtx);
      $('#sheet-title').textContent = title;
      body.innerHTML = html;
      bind?.(body);
      body.scrollTop = scroll;
    } catch (e) {
      console.error('panel failed', e);
      body.innerHTML = `<p class="red">Something went wrong rendering this panel.</p>`;
    }
  }
  refreshSheet() { if (this.sheet) this.renderSheet(); }

  // ---------------- modal ----------------
  modal(html, { wide = false, onClose = null, closable = true, pause = true, cls = '' } = {}) {
    const layer = $('#modal-layer');
    layer.innerHTML = `<div class="glass modal ${wide ? 'wide' : ''} ${cls}">${closable ? `<button class="btn icon ghost x" data-act="mclose">${ICON.close}</button>` : ''}${html}</div>`;
    layer.classList.add('show');
    if (pause) this.game.pause('modal');
    this._onModalClose = onClose;
    const m = layer.firstElementChild;
    layer.onclick = e => { if (e.target.closest('[data-act="mclose"]')) this.closeModal(); };
    return m;
  }
  closeModal() {
    const layer = $('#modal-layer');
    if (!layer.classList.contains('show')) return;
    layer.classList.remove('show');
    layer.innerHTML = '';
    this.game.resume('modal');
    const cb = this._onModalClose;
    this._onModalClose = null;
    cb?.();
  }
  confirm(title, text, okLabel = 'Confirm', danger = false) {
    return new Promise(res => {
      const m = this.modal(`<h2>${esc(title)}</h2><p class="sub">${text}</p><div class="modal-actions"><button class="btn" data-a="no">Cancel</button><button class="btn ${danger ? 'bad' : 'primary'}" data-a="yes">${esc(okLabel)}</button></div>`, { onClose: () => res(false) });
      m.querySelector('[data-a="no"]').onclick = () => this.closeModal();
      m.querySelector('[data-a="yes"]').onclick = () => { this._onModalClose = null; this.closeModal(); res(true); };
    });
  }

  // ---------------- toasts & confetti ----------------
  toast(text, kind = 'info') {
    const box = $('#toasts');
    const t = el('div', { class: `toast ${kind}` }, esc(text));
    box.appendChild(t);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 450); }, kind === 'gold' ? 5200 : 3600);
  }
  confetti(n = 80, gold = false) {
    const box = $('#confetti');
    const cols = gold ? ['#f3dc9e', '#d9b878', '#fff3d6', '#b8924f'] : ['#ff5c7a', '#5cc8ff', '#ffe066', '#7dff9a', '#c48bff', '#f3dc9e'];
    for (let i = 0; i < n; i++) {
      const c = el('div', { class: 'cf', style: `left:${Math.random() * 100}%;background:${cols[i % cols.length]};animation-duration:${2 + Math.random() * 2.5}s;animation-delay:${Math.random() * 0.6}s;transform:rotate(${Math.random() * 360}deg)` });
      box.appendChild(c);
      setTimeout(() => c.remove(), 5500);
    }
  }
  moneyPop(amount) {
    const p = el('div', { class: 'money-pop', style: `color:${amount >= 0 ? 'var(--green)' : 'var(--red)'}` }, `${amount >= 0 ? '+' : ''}${money(amount, true)}`);
    this.root.appendChild(p);
    setTimeout(() => p.remove(), 1700);
  }
  badge() {
    const n = this.game.buyers.length;
    const btn = $('#dock [data-panel="collection"]');
    let b = btn.querySelector('.badge');
    if (n && !b) { b = el('span', { class: 'badge' }); btn.appendChild(b); }
    if (b) { if (n) b.textContent = n; else b.remove(); }
  }

  // ---------------- cinematic ----------------
  async cinematic(pose, big = '', small = '', duration = 2.6, hold = 1.2) {
    if (this.world.rig.mode === 'walk') return;
    if (!this.settings.cinematics) { this.world.rig.focus(pose.target.x, pose.target.z, pose.target.y || 0, pose.dist); if (big) this.toast(`${small} — ${big}`, 'gold'); return; }
    const lb = $('#letterbox');
    $('#cine-big').textContent = big;
    $('#cine-small').textContent = small;
    lb.classList.add('on');
    document.body.classList.add('cine');
    const prevCut = this.world.museum.cutaway;
    this.game.pause('cinematic');
    try { await this.world.rig.cinematic(pose, duration, hold); } finally {
      lb.classList.remove('on');
      document.body.classList.remove('cine');
      this.world.museum.cutaway = prevCut;
      this.game.resume('cinematic');
    }
  }

  // ---------------- world taps ----------------
  handleTap(hit) {
    $('#popover').classList.add('hidden');
    if (this.mode === 'place') {
      if (hit?.pick === 'slot') {
        const r = this.game.hang(this.placing, hit.slotId);
        if (r.error) { this.toast(r.error, 'warn'); this.audio.play('fail'); return; }
        this.audio.play('build');
        const pid = this.placing;
        this.setMode('normal');
        const slot = this.game.layout.slotMap[hit.slotId];
        if (slot) this.world.rig.focus(slot.view.x, slot.view.z, slot.view.y, Math.min(this.world.rig.want.dist, 22));
        this.toast('Painting hung. Set its price in the Collection.', 'success');
        this.openSheet('collection', { pid });
      }
      return;
    }
    if (this.mode === 'build') {
      if (hit?.pick === 'build') Modals.roomPicker(this, hit.cell, false);
      else if (hit?.pick === 'room') Modals.roomPicker(this, hit.cell, true);
      return;
    }
    if (!hit) { this.world.museum.highlight(null); this.follow = null; return; }
    if (hit.pick === 'painting') {
      this.audio.play('click');
      this.world.museum.highlight(hit.pid);
      this.openSheet('collection', { pid: hit.pid });
      return;
    }
    if (hit.pick === 'agent') {
      this.audio.play('click');
      const a = this.game.sim.agents.find(x => x.id === hit.id);
      if (a) this.agentPopover(a);
      return;
    }
    this.follow = null;
    this.world.museum.highlight(null);
  }

  agentPopover(a) {
    const pop = $('#popover');
    const buyer = this.game.buyers.find(b => b.id === a.id);
    const look = { ...a.look, outfit: a.look.top, seed: a.look.seed };
    let html = `<div class="row"><img class="avatar" src="${portraitAvatar(look, 88)}"><div class="grow"><div class="serif" style="font-size:17px;font-weight:600">${esc(a.name)}</div>`;
    if (a.kind === 'visitor') {
      const arch = ARCHETYPES[a.archetype];
      const pers = PERSONALITIES[a.personality];
      html += `<div class="small muted">${arch.name}${a.collectorId ? ' · Famous collector' : ''} · ${pers.name}</div></div></div>`;
      const mood = a.satisfaction >= 70 ? 'Delighted' : a.satisfaction >= 50 ? 'Content' : a.satisfaction >= 30 ? 'Unimpressed' : 'Annoyed';
      html += `<div class="divider"></div><div class="small">Mood: <b>${mood}</b> · Seen ${a.viewed.size} artworks</div>`;
      html += `<div class="small muted" style="margin-top:4px">Likes ${a.prefs.styles.map(s => s).join(', ')}${a.prefs.dislike ? ` · dislikes ${a.prefs.dislike}` : ''}</div>`;
      if (this.game.hintLevel() >= 1) html += `<div class="small gold" style="margin-top:4px">Est. budget: ${money(niceRound(a.budget * 0.7), true)} – ${money(niceRound(a.budget * 1.3), true)}</div>`;
      if (a.loved) html += `<div class="small" style="margin-top:4px">Favourite so far: <i>${esc(a.loved)}</i></div>`;
    } else if (a.kind === 'staff') {
      html += `<div class="small muted">${esc(a.role)} · on duty</div></div></div>`;
    } else html += `<div class="small muted">Private security</div></div></div>`;
    html += `<div class="row" style="margin-top:10px">${buyer ? `<button class="btn primary small grow" data-a="neg">Negotiate</button>` : ''}<button class="btn small grow" data-a="follow">${ICON.eye} Follow</button></div>`;
    pop.innerHTML = html;
    pop.classList.remove('hidden');
    const sp = this.world.agentScreen(a, 2.4);
    const w = 270;
    const x = sp ? Math.min(window.innerWidth - w - 8, Math.max(8, sp.x - w / 2)) : 20;
    const y = sp ? Math.max(80, Math.min(window.innerHeight - 260, sp.y - 210)) : 100;
    pop.style.left = `${x}px`; pop.style.top = `${y}px`;
    pop.onclick = e => {
      const act = e.target.closest('[data-a]')?.dataset.a;
      if (act === 'neg') { pop.classList.add('hidden'); this.negotiate(a.id); }
      if (act === 'follow') { pop.classList.add('hidden'); this.follow = a.id; this.world.rig.want.dist = Math.min(this.world.rig.want.dist, 18); this.toast(`Following ${a.name}. Tap the ground to stop.`); }
    };
  }

  // ---------------- modes ----------------
  setMode(mode, opts = {}) {
    const mb = $('#modebar');
    const museum = this.world.museum;
    museum.clearOverlay();
    this.mode = mode;
    this.world.interaction = mode === 'place' ? 'place' : mode === 'build' ? 'build' : 'normal';
    if (mode === 'place') {
      this.placing = opts.pid;
      const free = this.game.freeSlots();
      museum.showSlotMarkers(free);
      mb.innerHTML = `<span class="msg">${free.length ? 'Tap a glowing spot on a wall to hang the painting.' : 'No free wall space — build another room.'}</span><button class="btn small" data-a="auto">Auto-place</button><button class="btn small" data-a="cancel">Cancel</button>`;
      mb.classList.remove('hidden');
      mb.onclick = e => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'cancel') this.setMode('normal');
        if (a === 'auto') {
          const r = this.game.autoHang(this.placing);
          if (r.error) return this.toast(r.error, 'warn');
          this.audio.play('build');
          const pid = this.placing;
          this.setMode('normal');
          this.openSheet('collection', { pid });
        }
      };
      this.closeSheetSoft();
      // pull the camera back so the slots are visible
      if (this.world.rig.want.dist < 24) this.world.rig.want.dist = 30;
    } else if (mode === 'build') {
      const cells = this.game.buildable();
      museum.showBuildCells(cells, k => money(this.game.cellCost(k), true));
      mb.innerHTML = `<span class="msg">Tap a green plot to build a room, or tap an existing room to convert it.</span><button class="btn small" data-a="cancel">Done</button>`;
      mb.classList.remove('hidden');
      mb.onclick = e => { if (e.target.closest('[data-a="cancel"]')) this.setMode('normal'); };
      if (this.world.rig.want.dist < 40) this.world.rig.want.dist = 46;
      this.world.rig.want.pitch = Math.max(this.world.rig.want.pitch, 1.05);
    } else {
      mb.classList.add('hidden');
      this.placing = null;
    }
  }
  closeSheetSoft() {
    this.sheet = null;
    $('#sheet').classList.remove('open');
    $$('#dock button').forEach(b => b.classList.remove('on'));
    $('#goal-tracker').classList.remove('hidden');
  }

  tool(name) {
    this.audio.play('click');
    const rig = this.world.rig;
    const museum = this.world.museum;
    if (name === 'walk') {
      const walking = rig.mode === 'walk';
      if (walking) {
        rig.setMode('tycoon');
        $('#joystick').classList.add('hidden');
        $('#walk-hint').classList.add('hidden');
      } else {
        const lobby = this.game.layout.cellMap['0:2:0'];
        const f = museum.floorView === 1 ? 1 : 0;
        const startCell = this.game.layout.cells.find(c => c.f === f) || lobby;
        rig.setMode('walk', { x: startCell.center.x + 1, z: startCell.center.z + 3.5, floor: startCell.f, yaw: 0 });
        if (navigator.maxTouchPoints > 0) $('#joystick').classList.remove('hidden');
        const hint = $('#walk-hint');
        hint.textContent = navigator.maxTouchPoints > 0 ? 'Left stick to walk · drag to look · tap a painting to inspect' : 'WASD to walk · drag to look · Shift to run · tap a painting to inspect';
        hint.classList.remove('hidden');
        setTimeout(() => hint.classList.add('hidden'), 5000);
        this.closeSheetSoft();
      }
      $('[data-tool="walk"]').classList.toggle('on', !walking);
      $('[data-tool="walk"]').innerHTML = walking ? ICON.walk : ICON.orbit;
    } else if (name === 'floor') {
      if (!this.game.layout.hasUpper) { museum.setFloorView('all'); this.toast('Build an Atrium and an upper-floor room to unlock floor views.'); return; }
      const order = ['all', 0, 1];
      const next = order[(order.indexOf(museum.floorView) + 1) % order.length];
      museum.setFloorView(next);
      $('#floor-lbl').textContent = next === 'all' ? 'ALL' : next === 0 ? 'G' : '1F';
      if (next === 1) rig.want.target.y = FLOOR_H; else rig.want.target.y = 0;
      if (this.mode === 'build') this.setMode('build');
      if (this.mode === 'place') this.setMode('place', { pid: this.placing });
    } else if (name === 'walls') {
      museum.cutaway = !museum.cutaway;
      $('[data-tool="walls"]').classList.toggle('on', museum.cutaway);
    } else if (name === 'center') {
      const b = this.game.layout.bounds;
      rig.focus((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2 + 4, museum.floorView === 1 ? FLOOR_H : 0, Math.max(28, (b.maxX - b.minX) * 0.9));
      rig.want.pitch = 0.92; rig.want.yaw = 0.35;
      this.follow = null;
    }
  }

  bindJoystick() {
    const j = $('#joystick');
    const knob = j.querySelector('.knob');
    let id = null;
    const set = (x, y) => {
      const r = j.getBoundingClientRect();
      let dx = (x - (r.left + r.width / 2)) / (r.width / 2), dy = (y - (r.top + r.height / 2)) / (r.height / 2);
      const l = Math.hypot(dx, dy);
      if (l > 1) { dx /= l; dy /= l; }
      knob.style.transform = `translate(${dx * 35}px, ${dy * 35}px)`;
      this.world.rig.joy = { x: dx, y: dy };
    };
    j.addEventListener('pointerdown', e => { id = e.pointerId; j.setPointerCapture(id); set(e.clientX, e.clientY); e.stopPropagation(); });
    j.addEventListener('pointermove', e => { if (e.pointerId === id) set(e.clientX, e.clientY); });
    const end = e => { if (e.pointerId !== id) return; id = null; knob.style.transform = ''; this.world.rig.joy = { x: 0, y: 0 }; };
    j.addEventListener('pointerup', end);
    j.addEventListener('pointercancel', end);
  }

  // ---------------- cards ----------------
  syncBuyerCards() {
    const box = $('#cards');
    const ids = new Set(this.game.buyers.map(b => `b${b.id}`));
    for (const [id, c] of this.cards) if (id.startsWith('b') && !ids.has(id)) { c.remove(); this.cards.delete(id); }
    for (const b of this.game.buyers) {
      const id = `b${b.id}`;
      if (this.cards.has(id)) continue;
      const p = this.state.paintings[b.pid];
      if (!p) continue;
      const a = b.agent;
      const look = { ...a.look, outfit: a.look.top };
      const c = el('div', { class: `glass ecard buyer ${a.vip ? 'vip' : ''}` }, `
        <div class="row"><img class="avatar" src="${portraitAvatar(look, 80)}"><div class="grow">
          <div class="t">${esc(a.name)}</div>
          <div class="small muted">${b.notForSale ? 'Asks about' : 'Wants to buy'} <i>${esc(p.name)}</i></div>
        </div></div>
        <div class="row" style="margin-top:8px"><button class="btn primary small grow" data-a="neg">Negotiate</button><button class="btn small" data-a="look">${ICON.eye}</button><button class="btn small" data-a="dismiss">${ICON.close}</button></div>
        <div class="bar green timer"><i style="width:100%"></i></div>`);
      c.onclick = e => {
        const act = e.target.closest('[data-a]')?.dataset.a;
        if (act === 'neg') this.negotiate(b.id);
        if (act === 'look') { this.world.rig.focus(a.pos.x, a.pos.z, a.pos.y, 16); }
        if (act === 'dismiss') this.game.buyerTimeout(a);
      };
      box.prepend(c);
      this.cards.set(id, c);
    }
    this.badge();
  }

  negotiate(buyerId) {
    const neg = this.game.startNegotiation(buyerId);
    if (!neg) return;
    $('#popover').classList.add('hidden');
    openNegotiation(this, neg);
  }

  addEventCard(e) {
    const box = $('#cards');
    const c = el('div', { class: 'glass ecard' }, `<div class="t">${esc(e.title)}</div><div class="d">${esc(e.text)}</div><div class="row wrap">${e.choices.map(ch => `<button class="btn small ${ch.id === e.choices[0].id ? 'primary' : ''}" data-c="${ch.id}">${esc(ch.label)}</button>`).join('')}</div>`);
    c.onclick = ev => {
      const b = ev.target.closest('[data-c]');
      if (!b) return;
      this.audio.play('click');
      const msg = this.game.resolveEvent(e.id, b.dataset.c);
      if (msg) this.toast(msg, 'info');
      c.remove();
      this.cards.delete(e.id);
      this.refreshSheet();
    };
    box.appendChild(c);
    this.cards.set(e.id, c);
  }

  addVipCard(a) {
    const id = `v${a.id}`;
    const look = { ...a.look, outfit: a.look.top };
    const c = el('div', { class: 'glass ecard vip' }, `<div class="row"><img class="avatar" src="${portraitAvatar(look, 80)}"><div class="grow"><div class="t">${esc(a.name)}</div><div class="small gold">${a.collectorId ? 'Famous collector' : a.vip === 'billionaire' ? 'Billionaire' : 'Celebrity'} has arrived</div></div></div><div class="row" style="margin-top:8px"><button class="btn small primary grow" data-a="watch">${ICON.eye} Watch arrival</button><button class="btn small" data-a="x">${ICON.close}</button></div>`);
    c.onclick = async e => {
      const act = e.target.closest('[data-a]')?.dataset.a;
      if (!act) return;
      c.remove(); this.cards.delete(id);
      if (act === 'watch') {
        this.follow = a.id;
        await this.cinematic({ target: { x: a.pos.x, y: a.pos.y, z: a.pos.z }, dist: 11, pitch: 0.45, yaw: this.world.rig.yaw + 0.6, orbit: 0.15 }, a.name, a.collectorId ? 'Famous collector' : a.vip === 'billionaire' ? 'Billionaire' : 'Celebrity', 2.2, 1.6);
      }
    };
    $('#cards').prepend(c);
    this.cards.set(id, c);
    setTimeout(() => { if (this.cards.get(id) === c) { c.remove(); this.cards.delete(id); } }, 25000);
  }

  addAuctionCard(sessions) {
    const c = el('div', { class: 'glass ecard vip' }, `<div class="t">${ICON.gavel ? '' : ''}The evening auction is starting</div><div class="d">${sessions.filter(s => s.mode === 'sell').length} of your works and ${sessions.filter(s => s.mode === 'buy').length} famous lots go under the hammer.</div><div class="row"><button class="btn small primary grow" data-a="go">Attend</button><button class="btn small" data-a="skip">Skip</button></div>`);
    c.onclick = e => {
      const act = e.target.closest('[data-a]')?.dataset.a;
      if (!act) return;
      c.remove(); this.cards.delete('auction');
      if (act === 'go') openAuction(this, sessions);
      else {
        const lines = sessions.map(s => { s.simulate(); return this.game.auctionResult(s).text; });
        this.toast(lines[0] || 'Auction finished.', 'info');
        this.refreshSheet();
      }
    };
    $('#cards').prepend(c);
    this.cards.set('auction', c);
  }

  // ---------------- event reactions ----------------
  onSold(d) {
    const { painting, price, ratio, big, record, buyer, channel } = d;
    this.moneyPop(price);
    if (channel !== 'direct') this.audio.play(big ? 'bigsale' : 'sale'); // negotiation already played it
    this.refreshSheet();
    this.syncBuyerCards();
    this.world.museum.syncPaintings();
    if (channel === 'auction' || channel === 'forced') return;
    const slot = d.slotId && this.game.layout.slotMap[d.slotId];
    if (big && slot) {
      const pos = { x: slot.pos.x + slot.normal.x * 0.5, y: slot.pos.y, z: slot.pos.z + slot.normal.z * 0.5 };
      this.world.celebrate(pos, 'gold', 220);
      this.confetti(90, true);
      this.cinematic({ target: { x: slot.pos.x, y: slot.view.y, z: slot.pos.z }, dist: 10, pitch: 0.5, yaw: Math.atan2(slot.normal.x, slot.normal.z), orbit: 0.08 }, money(price), record ? 'New record sale' : `Sold to ${buyer.name || 'a collector'}`, 2.2, 1.8);
    } else if (slot) {
      this.world.celebrate({ x: slot.pos.x + slot.normal.x * 0.5, y: slot.pos.y, z: slot.pos.z + slot.normal.z * 0.5 }, 'confetti', 70);
    }
  }

  onDayEnded(r) {
    if (this.settings.autoReport) {
      this.toast(`Day ${r.day} closed: ${r.net >= 0 ? '+' : ''}${money(r.net)} net, ${r.visitors} visitors.`, r.net >= 0 ? 'success' : 'warn');
      if (r.theft) this.toast(r.theft, 'warn');
      return;
    }
    Modals.dayReport(this, r);
  }

  onLevelUp(d) {
    this.audio.play('levelup');
    this.confetti(120, true);
    setTimeout(() => Modals.levelUp(this, d.level), 600);
    this.refreshTracker();
  }

  async onRoomBuilt(d) {
    this.audio.play('build');
    this.world.rebuild();
    const cell = this.game.layout.cellMap[d.key];
    if (this.mode === 'build') this.setMode('build');
    this.refreshSheet();
    if (cell && !d.converted) {
      this.world.celebrate({ x: cell.center.x, y: cell.center.y + 1, z: cell.center.z }, 'gold', 140);
      const cut = this.world.museum.cutaway;
      await this.cinematic({ target: { x: cell.center.x, y: cell.center.y, z: cell.center.z }, dist: 26, pitch: 0.78, yaw: this.world.rig.yaw + 0.5, orbit: 0.06 }, cell.def.name, 'New room opened', 2.4, 1);
      this.world.museum.cutaway = cut;
      if (this.mode === 'build') this.setMode('build');
    }
  }

  async onUpgrade(d) {
    this.audio.play('upgrade');
    this.world.rebuild();
    this.refreshSheet();
    const visible = ['facade', 'location', 'lighting', 'walls', 'floors'].includes(d.line);
    if (visible) {
      const b = this.game.layout.bounds;
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      const exterior = d.line === 'facade' || d.line === 'location';
      await this.cinematic({ target: { x: cx, y: 0, z: exterior ? b.maxZ - 2 : cz }, dist: exterior ? 64 : 34, pitch: exterior ? 0.42 : 0.95, yaw: 0.25, orbit: 0.05 }, d.def.name, 'Upgrade complete', 2.4, 1.2);
    }
  }

  // ---------------- tracker ----------------
  refreshTracker() {
    const g = currentGoal(this.state);
    const ch = this.state.challenges.list;
    $('#goal-tracker').innerHTML = `
      <div class="g-title">${g ? 'Next goal' : 'All goals complete'}</div>
      <div class="g-text">${g ? esc(g.text) : 'You built a legendary art empire. Keep collecting!'}${g ? ` <span class="gold small">+${money(g.reward, true)}</span>` : ''}</div>
      <div class="g-ch">${ch.map(c => `<div class="ch ${c.done ? 'done' : ''}">★ ${esc(c.text)} <span class="faint">${Math.min(c.n, challengeProgress(this.state, c))}/${c.n}</span></div>`).join('')}</div>
      <div class="tiny faint" style="margin-top:6px">Daily challenges ${ch.filter(c => c.done).length}/${ch.length} · tap to ${'expand'}</div>`;
    // highlight the studio button for brand-new players
    $('#dock [data-panel="studio"]').classList.toggle('pulse', this.state.stats.created === 0);
  }

  updateSpeedButtons() {
    const sp = this.state.time.speed;
    $$('#speed button').forEach(b => b.classList.toggle('on', Number(b.dataset.speed) === sp));
  }

  // ---------------- per frame ----------------
  update(dt) {
    const st = this.state;
    const g = this.game;
    // money tween
    const diff = st.money - this.shownMoney;
    this.shownMoney += Math.abs(diff) < 1 ? diff : diff * Math.min(1, dt * 6);
    const m = Math.round(this.shownMoney);
    const c = this.hudCache;
    const set = (key, val, fn) => { if (c[key] !== val) { c[key] = val; fn(val); } };
    set('money', m, v => { $('#h-money').textContent = v >= 1e6 ? money(v, true) : money(v); });
    set('clock', clock(st.time.minutes), v => { $('#h-clock').textContent = v; });
    set('day', st.time.day, v => { $('#h-day').textContent = `Day ${v}`; });
    const people = Math.round(g.sim.visitors.reduce((s, a) => s + a.group, 0));
    set('vis', people, v => { $('#h-vis').textContent = v; });
    set('rating', st.rating.toFixed(1), v => { $('#h-rating').textContent = v; });
    set('sess', g.sessionsLeft(), v => { $('#h-sess').textContent = v; });
    const lvl = st.prestige.level;
    const nl = nextLevel(lvl);
    const cur = PRESTIGE_LEVELS.find(l => l.level === lvl);
    const pct = nl ? Math.min(100, ((st.prestige.points - cur.points) / (nl.points - cur.points)) * 100) : 100;
    set('lvl', `${lvl}:${Math.floor(pct)}`, () => {
      $('#h-lvl').textContent = `★ ${levelName(lvl)}${nl ? ` · ${Math.floor(pct)}%` : ''}`;
      $('#h-lvlbar').style.width = `${pct}%`;
    });
    set('speed', st.time.speed + (g.paused ? 'p' : ''), () => this.updateSpeedButtons());
    // buyer card timers
    for (const b of g.buyers) {
      const card = this.cards.get(`b${b.id}`);
      if (card) card.querySelector('.timer i').style.width = `${Math.max(0, Math.min(100, (b.agent.timer / b.wait) * 100))}%`;
    }
    // follow camera
    if (this.follow && this.world.rig.mode === 'tycoon' && !this.world.rig.cine) {
      const a = g.sim.agents.find(x => x.id === this.follow);
      if (a) this.world.rig.want.target.set(a.pos.x, a.pos.y, a.pos.z); else this.follow = null;
    }
    this.updateBubbles();
    this.audio.setCrowd(people);
    // footsteps while walking in first person
    const rig = this.world.rig;
    if (rig.mode === 'walk') {
      const p = rig.walk.pos;
      if (this._lastStep) {
        this._stepDist = (this._stepDist || 0) + Math.hypot(p.x - this._lastStep.x, p.z - this._lastStep.z);
        if (this._stepDist > 0.75) { this._stepDist = 0; this.audio.play('step'); }
      }
      this._lastStep = { x: p.x, z: p.z };
    } else this._lastStep = null;
    if (this.settings.showFps) {
      const f = $('#fps');
      f.classList.remove('hidden');
      f.textContent = `${Math.round(this.world.fps.value)} fps · ${this.world.renderer.info.render.calls} calls · ${this.world.qName}`;
    }
    if (this.mode === 'studio') this.studio.update(dt);
  }

  updateBubbles() {
    const box = $('#bubbles');
    const seen = new Set();
    if (this.mode !== 'studio' && this.world.mode === 'museum') {
      let count = 0;
      for (const a of this.game.sim.agents) {
        if (!a.bubble || count > 14) continue;
        const sp = this.world.agentScreen(a);
        if (!sp || !sp.visible) continue;
        count++;
        seen.add(a.id);
        let e = this.bubbleEls.get(a.id);
        if (!e) { e = el('div', { class: 'bubble' }); box.appendChild(e); this.bubbleEls.set(a.id, e); }
        const b = a.bubble;
        const cls = `bubble ${b.kind === 'emoji' || /^\p{Extended_Pictographic}/u.test(b.text) && b.text.length <= 2 ? 'emoji' : ''} ${b.kind === 'buyer' ? 'buyer' : ''} ${b.kind === 'vip' ? 'vip' : ''} ${b.kind === 'love' ? 'love' : ''}`;
        if (e.className !== cls) e.className = cls;
        if (e.textContent !== b.text) e.textContent = b.text;
        e.dataset.id = a.id;
        e.style.left = `${sp.x}px`;
        e.style.top = `${sp.y}px`;
      }
    }
    for (const [id, e] of this.bubbleEls) if (!seen.has(id)) { e.remove(); this.bubbleEls.delete(id); }
  }

  thumb(p, size = 200) { return thumbnail(p, size); }
  value(p) { return estimateValue(p, this.state); }

  save(quiet = false) {
    const r = saveGame(this.state);
    if (!quiet) this.toast(r.ok ? 'Game saved.' : `Save failed: ${r.error}`, r.ok ? 'success' : 'warn');
    return r;
  }

  // used by panels
  critic(pid) { openCritic(this, pid); }
  place(pid) { this.setMode('place', { pid }); }
}
