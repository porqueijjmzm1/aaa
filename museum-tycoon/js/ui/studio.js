// Studio mode: choose creative options with a live preview on the 3D easel,
// play the three-stroke timing minigame, then reveal the finished painting.
import { $, el, esc, ICON } from './dom.js';
import { money } from '../core/format.js';
import { STYLES, THEMES, PALETTES, BRUSHES, TECHNIQUES, SIZES, MATERIALS, FRAMES, RARITY } from '../data/art.js';
import { UPGRADES } from '../data/museum.js';
import { DEFAULT_PARAMS, productionCost, previewHints, artistLevel, stageBonus } from '../systems/painting.js';
import { renderPainting } from '../systems/paintgen.js';
import { estimateValue } from '../systems/economy.js';
import { levelName } from '../systems/progression.js';

const GROUPS = [
  ['style', 'Style', STYLES], ['theme', 'Subject', THEMES], ['palette', 'Palette', PALETTES],
  ['brush', 'Brush', BRUSHES], ['technique', 'Technique', TECHNIQUES], ['size', 'Canvas size', SIZES],
  ['material', 'Canvas material', MATERIALS], ['frame', 'Frame', FRAMES],
];
const STAGES = [
  { key: 'composition', name: 'Composition', text: 'Lay down the composition — stop the brush in the green zone.' },
  { key: 'color', name: 'Colour', text: 'Build the colour harmony.' },
  { key: 'detail', name: 'Detail', text: 'The finishing touches. Steady hand…' },
];

export class StudioUI {
  constructor(ui) {
    this.ui = ui;
    this.root = $('#studio-ui');
    this.params = { ...DEFAULT_PARAMS };
    this.phase = 'closed';
    this.previewSeed = 12345;
    this.mg = null;
  }
  get game() { return this.ui.game; }
  get state() { return this.ui.state; }
  get studio3d() { return this.ui.world.studio; }

  open() {
    const ui = this.ui;
    if (ui.mode === 'studio') return;
    if (ui.world.rig.mode === 'walk') ui.tool('walk');
    ui.setMode('normal');
    ui.closeSheetSoft();
    $('#popover').classList.add('hidden');
    ui.mode = 'studio';
    ui.world.setMode('studio');
    this.game.pause('studio');
    document.body.classList.add('in-studio');
    for (const id of ['hud-top', 'goal-tracker', 'cards', 'view-tools', 'dock', 'bubbles']) $(`#${id}`).classList.add('hidden');
    this.root.classList.add('show');
    const last = this.state.flags.lastParams;
    if (last) this.params = { ...DEFAULT_PARAMS, ...last };
    this.sanitize();
    this.previewSeed = (Math.random() * 1e9) | 0;
    this.recent();
    this.phase = 'choose';
    this.renderChoose();
    this.preview();
    ui.audio.play('open');
  }

  close() {
    const ui = this.ui;
    if (this.mg) { cancelAnimationFrame(this.mg.raf); this.mg = null; }
    this.phase = 'closed';
    this.root.classList.remove('show');
    this.root.innerHTML = '';
    document.body.classList.remove('in-studio');
    for (const id of ['hud-top', 'goal-tracker', 'cards', 'view-tools', 'dock', 'bubbles']) $(`#${id}`).classList.remove('hidden');
    ui.mode = 'normal';
    ui.world.setMode('museum');
    this.game.resume('studio');
    ui.refreshTracker();
    ui.audio.play('close');
  }

  sanitize() {
    const opts = this.game.unlockedOptions();
    for (const k of Object.keys(opts)) if (!opts[k].includes(this.params[k])) this.params[k] = opts[k][0];
  }

  recent() {
    const own = Object.values(this.state.paintings).filter(p => !p.famous).sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true })).slice(0, 3);
    try { this.studio3d.setRecent(own.map(p => renderPainting(p, 192))); } catch (e) { console.error(e); }
  }

  previewPainting() {
    return {
      id: 'preview', seed: this.previewSeed, ...this.params, orient: THEMES[this.params.theme].orient,
      finesse: Math.min(0.95, 0.35 + artistLevel(this.state.artist.xp) * 0.03 + this.state.museum.upgrades.studio * 0.05),
      artist: this.state.meta.ownerName, createdDay: this.state.time.day,
    };
  }

  preview() {
    clearTimeout(this._pv);
    this._pv = setTimeout(() => {
      try {
        const p = this.previewPainting();
        this.previewCanvas = renderPainting(p, 320);
        this.studio3d.setArtwork(this.previewCanvas, p.orient === 'port');
        this.studio3d.setPalette(PALETTES[this.params.palette].colors);
      } catch (e) { console.error('preview failed', e); }
    }, 90);
  }

  // ---------------- choose phase ----------------
  renderChoose() {
    const g = this.game, st = this.state;
    const opts = g.unlockedOptions();
    const tier = UPGRADES.studio.tiers[st.museum.upgrades.studio];
    const cost = productionCost(this.params);
    const { hints } = previewHints(this.params, st);
    const left = g.sessionsLeft();
    const lvl = artistLevel(st.artist.xp);
    const optHtml = (key, label, obj) => `
      <div class="opt-group"><h4>${label}</h4><div class="opts">${Object.values(obj).map(o => {
        const unlocked = opts[key].includes(o.id);
        const on = this.params[key] === o.id;
        const sw = key === 'palette' ? `<span class="sw">${o.colors.map(c => `<i style="background:${c}"></i>`).join('')}</span>` : '';
        const c = key === 'size' ? o.cost : key === 'material' ? o.cost : (o.cost || 0);
        const lockLabel = key === 'size' && o.id === 'large' ? 'Atelier or ' + levelName(o.unlock) : levelName(o.unlock);
        return `<button class="opt ${on ? 'on' : ''} ${unlocked ? '' : 'locked'}" data-k="${key}" data-v="${o.id}" title="${esc(o.desc || '')}${unlocked ? '' : ` — unlocks at ${lockLabel}`}">${unlocked ? '' : ICON.lock}${sw}${esc(o.name)}${key === 'size' ? ` <span class="cost">${o.dims}</span>` : c && unlocked ? ` <span class="cost">€${c}</span>` : ''}</button>`;
      }).join('')}</div></div>`;
    this.root.innerHTML = `
      <div class="glass studio-top"><button class="btn small" data-a="close">← Museum</button><div><div class="serif" style="font-size:17px;font-weight:600">${tier.name}</div><div class="tiny muted">Artist level ${lvl} · ${left}/${g.maxSessions()} sessions left today</div></div></div>
      <div class="glass studio-panel">
        <div class="sp-head"><h2>New painting</h2><div class="small muted">Choices that suit each other raise quality. The live preview shows the look — every finished work is unique.</div></div>
        <div class="sp-body">${GROUPS.map(([k, l, o]) => optHtml(k, l, o)).join('')}</div>
        <div class="sp-foot">
          <div style="margin-bottom:8px">${hints.slice(0, 5).map(h => `<div class="hint ${h.good ? 'good' : 'bad'}">${h.good ? '✓' : '✗'} ${esc(h.text)}</div>`).join('') || '<div class="hint muted">Pick your options.</div>'}</div>
          <div class="row between"><div><div class="tiny muted">MATERIALS</div><div class="serif gold" style="font-size:24px;font-weight:700">${money(cost)}</div></div>
          <button class="btn primary" data-a="paint" ${left <= 0 || st.money < cost ? 'disabled' : ''}>${ICON.easel} ${left <= 0 ? 'No sessions left' : st.money < cost ? 'Not enough money' : 'Start painting'}</button></div>
          ${left <= 0 ? `<div class="tiny muted" style="margin-top:6px">You recover your energy overnight. Upgrade the studio for more sessions per day.</div>` : ''}
        </div>
      </div>`;
    this.root.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.a === 'close') return this.close();
      if (b.dataset.a === 'paint') return this.startPainting();
      if (b.dataset.k) {
        if (b.classList.contains('locked')) { this.ui.toast(b.title.split(' — ').pop()); return; }
        this.params[b.dataset.k] = b.dataset.v;
        this.ui.audio.play('click');
        const body = this.root.querySelector('.sp-body');
        const scroll = body.scrollTop;
        this.renderChoose();
        this.root.querySelector('.sp-body').scrollTop = scroll;
        this.preview();
      }
    };
  }

  // ---------------- minigame ----------------
  startPainting() {
    const st = this.state;
    if (this.game.sessionsLeft() <= 0) return;
    if (st.money < productionCost(this.params)) return;
    this.phase = 'paint';
    this.results = {};
    this.stageIdx = 0;
    st.flags.lastParams = { ...this.params };
    this.studio3d.focus('close');
    const base = this.previewCanvas || renderPainting(this.previewPainting(), 320);
    this.sketch = toSketch(base);
    this.colorPass = toBlurColor(base);
    this.studio3d.setArtwork(paperCanvas(base), THEMES[this.params.theme].orient === 'port');
    this.root.innerHTML = `<div class="glass studio-top"><div class="serif" style="font-size:17px;font-weight:600">Painting…</div></div><div class="glass minigame" id="mg"></div>`;
    this.root.onclick = null;
    this.runStage();
  }

  runStage() {
    const st = this.state;
    const stage = STAGES[this.stageIdx];
    const studioTier = st.museum.upgrades.studio;
    const difficulty = (this.params.size === 'monumental' ? 0.03 : this.params.size === 'large' ? 0.015 : 0) + (this.params.brush === 'fine' ? -0.01 : 0) + (this.params.technique === 'sfumato' || this.params.technique === 'glazing' ? 0.01 : 0);
    const half = Math.max(0.07, 0.15 + studioTier * 0.018 - difficulty - this.stageIdx * 0.015);
    const center = 0.25 + Math.random() * 0.5;
    const speed = 0.75 + this.stageIdx * 0.25 + Math.random() * 0.15;
    const box = $('#mg');
    box.innerHTML = `
      <div class="tiny muted" style="letter-spacing:.2em">STROKE ${this.stageIdx + 1} OF 3</div>
      <div class="stage">${stage.name}</div>
      <div class="small muted">${stage.text}</div>
      <div class="mg-track" id="mg-track"><div class="mg-zone" style="left:${(center - half) * 100}%;width:${half * 200}%"></div><div class="mg-perfect" style="left:${(center - half * 0.25) * 100}%;width:${half * 50}%"></div><div class="mg-needle" id="mg-needle"></div></div>
      <div class="mg-result" id="mg-result"></div>
      <button class="btn primary" id="mg-btn" style="min-width:180px">${ICON.easel} Stroke!</button>
      <div class="tiny faint" style="margin-top:6px">Tap the bar, the button or press Space</div>`;
    const needle = $('#mg-needle');
    const mg = { pos: 0, dir: 1, done: false, center, half, speed, last: performance.now() };
    this.mg = mg;
    const tick = t => {
      if (!this.mg || mg.done) return;
      const dt = Math.max(0, Math.min(0.05, (t - mg.last) / 1000));
      mg.last = t;
      mg.pos += mg.dir * mg.speed * dt;
      if (mg.pos > 1) { mg.pos = 1; mg.dir = -1; }
      if (mg.pos < 0) { mg.pos = 0; mg.dir = 1; }
      needle.style.left = `${mg.pos * 100}%`;
      mg.raf = requestAnimationFrame(tick);
    };
    mg.raf = requestAnimationFrame(tick);
    const stop = () => {
      if (mg.done) return;
      mg.done = true;
      cancelAnimationFrame(mg.raf);
      window.removeEventListener('keydown', key);
      const dist = Math.abs(mg.pos - mg.center);
      const acc = dist <= mg.half ? 1 - (dist / mg.half) * 0.5 : Math.max(0, 0.5 - (dist - mg.half) * 1.6);
      this.results[stage.key] = acc;
      const r = stageBonus(acc);
      const res = $('#mg-result');
      res.textContent = r.label + '!';
      res.style.color = acc >= 0.92 ? '#f3dc9e' : acc >= 0.5 ? '#8fd8a8' : '#e2735f';
      this.ui.audio.play('stroke');
      if (acc >= 0.92) this.ui.audio.play('perfect');
      // progressive canvas
      const prog = this.stageIdx === 0 ? this.sketch : this.stageIdx === 1 ? this.colorPass : (this.previewCanvas || this.colorPass);
      this.studio3d.setArtwork(prog, THEMES[this.params.theme].orient === 'port');
      setTimeout(() => {
        this.stageIdx++;
        if (this.stageIdx < STAGES.length) this.runStage();
        else this.finish();
      }, 850);
    };
    const key = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); stop(); } };
    window.addEventListener('keydown', key);
    $('#mg-btn').onclick = stop;
    $('#mg-track').onclick = stop;
  }

  finish() {
    this.mg = null;
    const r = this.game.paint(this.params, this.results);
    if (r.error) {
      this.ui.toast(r.error, 'warn');
      this.phase = 'choose';
      this.studio3d.focus('default');
      this.renderChoose();
      return;
    }
    const p = r.painting;
    this.painting = p;
    const final = renderPainting(p, 512);
    this.studio3d.focus('reveal');
    this.revealAnim(final, () => this.showResult(p));
  }

  revealAnim(final, done) {
    const W = final.width, H = final.height;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    const from = this.previewCanvas || final;
    const start = performance.now();
    const portrait = THEMES[this.params.theme].orient === 'port';
    const legendary = this.painting.rarity === 'legendary' || this.painting.inspired === 2;
    this.ui.audio.play(legendary ? 'legendary' : 'reveal');
    const step = t => {
      // rAF timestamps can be slightly earlier than performance.now(), so clamp at 0
      const k = Math.max(0, Math.min(1, (t - start) / (legendary ? 2200 : 1300)));
      x.drawImage(from, 0, 0, W, H);
      x.save();
      x.beginPath();
      x.arc(W / 2, H / 2, Math.hypot(W, H) * 0.55 * k, 0, Math.PI * 2);
      x.clip();
      x.drawImage(final, 0, 0);
      x.restore();
      this.studio3d.setArtwork(c, portrait);
      if (k < 1) requestAnimationFrame(step);
      else { this.studio3d.setArtwork(final, portrait); done(); }
    };
    requestAnimationFrame(step);
    this.root.innerHTML = `<div class="glass studio-top"><div class="serif" style="font-size:17px;font-weight:600">${legendary ? 'Something extraordinary…' : 'The canvas comes alive…'}</div></div>`;
  }

  showResult(p) {
    const ui = this.ui, st = this.state;
    const est = estimateValue(p, st);
    const rar = RARITY[p.rarity];
    if (p.rarity === 'legendary' || p.inspired === 2) ui.confetti(140, true);
    else if (p.rarity === 'epic' || p.inspired) ui.confetti(50, true);
    const attr = (label, v, cls = '') => `<div class="attr"><span class="muted">${label}</span><div class="bar ${cls}"><i style="width:${v}%"></i></div><b>${v}</b></div>`;
    const left = this.game.sessionsLeft();
    this.phase = 'reveal';
    this.root.innerHTML = `
      <div class="glass studio-top"><button class="btn small" data-a="close">← Museum</button></div>
      <div class="glass reveal-card">
        ${p.inspired ? `<div class="inspired-banner">${p.inspired === 2 ? '✦ Divine inspiration ✦' : '✦ A flash of inspiration ✦'}</div>` : ''}
        <div class="row between"><div class="grow"><input type="text" value="${esc(p.name)}" maxlength="60" data-name style="font-family:var(--serif);font-size:20px;font-weight:600;background:transparent;border:0;border-bottom:1px solid var(--line-2);border-radius:0;padding:2px 0"></div>
        <span class="chip" style="color:${rar.color};border-color:${rar.color}66;margin-left:8px"><i class="rarity-dot" style="background:${rar.color}"></i>${rar.name}</span></div>
        <div class="small muted" style="margin:4px 0 8px">${STYLES[p.style].name} · ${THEMES[p.theme].name} · strokes: ${p.stages.composition} / ${p.stages.color} / ${p.stages.detail}</div>
        ${attr('Quality', p.q)}${attr('Originality', p.o, 'blue')}${attr('Emotion', p.e, 'red')}
        <div class="row between" style="margin-top:8px"><div><div class="tiny muted">ESTIMATED VALUE (UNREVIEWED)</div><div class="serif gold" style="font-size:26px;font-weight:700">${money(est)}</div></div><div class="small muted" style="text-align:right">Materials ${money(p.cost)}<br>A critic review can change this a lot.</div></div>
        <div class="row wrap" style="margin-top:12px;gap:6px">
          <button class="btn primary" data-a="critic">${ICON.star} Send to a critic</button>
          <button class="btn" data-a="hang">${ICON.frames} Hang in museum</button>
          <button class="btn" data-a="again" ${left <= 0 ? 'disabled' : ''}>Paint another (${left})</button>
          <button class="btn ghost" data-a="close">Done</button>
        </div>
      </div>`;
    const nameInput = this.root.querySelector('[data-name]');
    nameInput.onchange = () => { const v = nameInput.value.trim(); if (v) p.name = v; };
    this.root.onclick = e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      const v = nameInput.value.trim(); if (v) p.name = v;
      if (a === 'close') this.close();
      if (a === 'again') { this.previewSeed = (Math.random() * 1e9) | 0; this.recent(); this.phase = 'choose'; this.studio3d.focus('default'); this.renderChoose(); this.preview(); }
      if (a === 'critic') ui.critic(p.id);
      if (a === 'hang') { this.close(); ui.place(p.id); }
    };
  }

  update() { /* animation handled with requestAnimationFrame */ }
}

// ---------- progressive canvas helpers ----------
function paperCanvas(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const x = c.getContext('2d');
  x.fillStyle = '#efe8da'; x.fillRect(0, 0, c.width, c.height);
  return c;
}
function toSketch(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const W = c.width;
  const lum = new Float32Array(c.width * c.height);
  for (let i = 0; i < lum.length; i++) lum[i] = (d.data[i * 4] * 0.3 + d.data[i * 4 + 1] * 0.59 + d.data[i * 4 + 2] * 0.11);
  for (let i = 0; i < lum.length; i++) {
    const e = Math.abs(lum[i] - (lum[i + 1] || lum[i])) + Math.abs(lum[i] - (lum[i + W] || lum[i]));
    const v = Math.max(0, 235 - e * 3.2 - (255 - lum[i]) * 0.18);
    d.data[i * 4] = v; d.data[i * 4 + 1] = v * 0.97; d.data[i * 4 + 2] = v * 0.9;
  }
  x.putImageData(d, 0, 0);
  return c;
}
function toBlurColor(src) {
  const small = document.createElement('canvas');
  small.width = Math.max(4, src.width / 10); small.height = Math.max(4, src.height / 10);
  small.getContext('2d').drawImage(src, 0, 0, small.width, small.height);
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(small, 0, 0, c.width, c.height);
  x.globalAlpha = 0.25;
  x.drawImage(toSketch(src), 0, 0);
  return c;
}
