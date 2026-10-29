// Generic modals: day report, level up, victory, welcome and room picker.
import { esc, ICON } from './dom.js';
import { money, stars } from '../core/format.js';
import { ROOM_TYPES, PRESTIGE_LEVELS } from '../data/museum.js';
import { STYLES, THEMES, PALETTES, TECHNIQUES, BRUSHES, MATERIALS, FRAMES, SIZES } from '../data/art.js';
import { CRITICS } from '../data/critics.js';
import { levelName } from '../systems/progression.js';
import { parseKey } from '../systems/layout.js';

const LABELS = { tickets: 'Tickets', sales: 'Painting sales', auction: 'Auctions', offers: 'Private offers', shop: 'Gift shop', cafe: 'Café', rewards: 'Rewards', insurance: 'Insurance', materials: 'Art materials', critics: 'Critic fees', staff: 'Staff', maintenance: 'Upkeep', climate: 'Climate', construction: 'Construction', upgrades: 'Upgrades', events: 'Events', commission: 'Commission', acquisitions: 'Acquisitions' };

export function dayReport(ui, r) {
  ui.game.pause('report');
  const list = obj => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `<div class="row between small" style="margin:3px 0"><span class="muted">${LABELS[k] || k}</span><span>${money(v)}</span></div>`).join('') || '<div class="small faint">—</div>';
  const m = ui.modal(`
    <div class="tiny gold" style="letter-spacing:.2em;font-weight:700">END OF DAY ${r.day}</div>
    <h2>${r.net >= 0 ? 'A profitable day' : 'A costly day'}</h2>
    <div class="kpis" style="margin-top:12px">
      <div class="kpi"><div class="l">Net result</div><div class="v ${r.net >= 0 ? 'green' : 'red'}">${r.net >= 0 ? '+' : ''}${money(r.net)}</div></div>
      <div class="kpi"><div class="l">Visitors</div><div class="v">${r.visitors}</div></div>
      <div class="kpi"><div class="l">Paintings sold</div><div class="v">${r.sales}</div></div>
      <div class="kpi"><div class="l">Rating</div><div class="v"><span class="stars small">${stars(r.rating)}</span> ${r.rating.toFixed(1)}</div></div>
    </div>
    <div class="row" style="align-items:flex-start;gap:16px;margin-top:12px"><div class="grow"><h4>Income</h4>${list(r.income)}</div><div class="grow"><h4>Spending</h4>${list(r.expenses)}</div></div>
    ${r.theft ? `<div class="card" style="margin-top:10px;border-color:rgba(226,115,95,.5)">${esc(r.theft)}</div>` : ''}
    ${r.warning ? `<div class="card red" style="margin-top:10px">${esc(r.warning)}</div>` : ''}
    ${r.news.length ? `<div class="card" style="margin-top:10px"><h4>Market news</h4>${r.news.map(n => `<div class="small">${n.up ? '<span class="green">▲</span>' : '<span class="red">▼</span>'} ${esc(n.text)}</div>`).join('')}</div>` : ''}
    ${r.reviews.length ? `<div class="card" style="margin-top:10px"><h4>Visitors said</h4>${r.reviews.map(v => `<div class="small" style="margin:5px 0"><span class="stars">${stars(v.stars)}</span> <span class="muted">“${esc(v.text)}”</span></div>`).join('')}</div>` : ''}
    <div class="row between" style="margin-top:12px"><span class="small muted">Cash ${money(r.money)} · collection ${money(r.collection, true)}</span></div>
    <div class="modal-actions"><button class="btn primary" data-a="next">Continue to day ${r.day + 1}</button></div>`,
  { onClose: () => { ui.game.resume('report'); ui.save(true); } });
  m.querySelector('[data-a="next"]').onclick = () => ui.closeModal();
}

export function levelUp(ui, level) {
  const items = [];
  const add = (obj, label) => Object.values(obj).filter(o => o.unlock === level).forEach(o => items.push(`<span class="chip gold">${label}: ${o.name}</span>`));
  add(STYLES, 'Style'); add(THEMES, 'Subject'); add(PALETTES, 'Palette'); add(TECHNIQUES, 'Technique'); add(BRUSHES, 'Brush'); add(MATERIALS, 'Canvas'); add(FRAMES, 'Frame'); add(SIZES, 'Size');
  Object.values(ROOM_TYPES).filter(r => r.buildable && r.unlock === level).forEach(r => items.push(`<span class="chip gold">Room: ${r.name}</span>`));
  CRITICS.filter(c => c.unlock === level).forEach(c => items.push(`<span class="chip gold">Critic: ${c.name}</span>`));
  if (level === 2) items.push('<span class="chip gold">Evening auctions</span>');
  const m = ui.modal(`
    <div style="text-align:center">
      <div class="tiny gold" style="letter-spacing:.3em;font-weight:700">PRESTIGE RISES</div>
      <h2 style="font-size:34px;margin:8px 0;padding:0">${esc(levelName(level))}</h2>
      <div class="muted">Your museum is now level ${level} of ${PRESTIGE_LEVELS.length}.</div>
      ${items.length ? `<div class="row wrap" style="justify-content:center;margin-top:16px;gap:6px">${items.join('')}</div>` : ''}
      <div class="small muted" style="margin-top:14px">Better locations and upgrades are also available in the Build menu.</div>
    </div>
    <div class="modal-actions" style="justify-content:center"><button class="btn primary" data-a="ok">Magnificent</button></div>`);
  m.querySelector('[data-a="ok"]').onclick = () => ui.closeModal();
}

export function victory(ui) {
  ui.confetti(200, true);
  ui.audio.play('legendary');
  const st = ui.state;
  const m = ui.modal(`
    <div style="text-align:center">
      <div class="tiny gold" style="letter-spacing:.3em;font-weight:700">LEGENDARY</div>
      <h2 style="font-size:38px;margin:10px 0;padding:0">World-Famous Art Empire</h2>
      <p class="muted">From a dusty storefront to the most prestigious museum on Earth. Collectors cross oceans to see your walls.</p>
      <div class="kpis" style="margin-top:14px;text-align:left">
        <div class="kpi"><div class="l">Days</div><div class="v">${st.time.day}</div></div>
        <div class="kpi"><div class="l">Paintings sold</div><div class="v">${st.stats.sales}</div></div>
        <div class="kpi"><div class="l">Record sale</div><div class="v gold">${money(st.stats.highestSale, true)}</div></div>
        <div class="kpi"><div class="l">Visitors welcomed</div><div class="v">${Math.round(st.stats.visitors).toLocaleString()}</div></div>
      </div>
      <p class="small muted" style="margin-top:12px">The game continues — chase a perfect 10, finish every achievement and grow your collection.</p>
    </div>
    <div class="modal-actions" style="justify-content:center"><button class="btn primary" data-a="ok">Keep building</button></div>`, { wide: true });
  m.querySelector('[data-a="ok"]').onclick = () => ui.closeModal();
}

export function welcome(ui, onDone) {
  const m = ui.modal(`
    <div class="tiny gold" style="letter-spacing:.3em;font-weight:700">WELCOME, CURATOR</div>
    <h2 style="font-size:32px">Your museum awaits</h2>
    <p class="sub">You own a tiny gallery with two rooms, an empty studio and €2,500. Paint, get reviewed, exhibit, negotiate — and build an art empire.</p>
    <div class="small muted">Name your museum</div>
    <input type="text" maxlength="40" value="${esc(ui.state.meta.museumName)}" data-name style="margin-top:4px">
    <div class="card" style="margin-top:14px"><div class="small" style="line-height:1.7">
      ${ICON.easel.replace('<svg', '<svg width="14" height="14" style="vertical-align:-2px"')} <b>Studio</b> — create paintings (3 sessions per day to start)<br>
      ${ICON.star.replace('<svg', '<svg width="14" height="14" style="vertical-align:-2px;color:#e6c98f"')} <b>Critics</b> — a strong rating multiplies value<br>
      ${ICON.frames.replace('<svg', '<svg width="14" height="14" style="vertical-align:-2px"')} <b>Collection</b> — hang works, set prices, talk to buyers<br>
      ${ICON.build.replace('<svg', '<svg width="14" height="14" style="vertical-align:-2px"')} <b>Build</b> — rooms, upgrades, tickets and events
    </div></div>
    <div class="modal-actions"><button class="btn primary" data-a="go">Open the doors</button></div>`, { closable: false });
  m.querySelector('[data-a="go"]').onclick = () => {
    const v = m.querySelector('[data-name]').value.trim();
    if (v) ui.state.meta.museumName = v;
    document.getElementById('h-name').textContent = ui.state.meta.museumName;
    ui.state.flags.tutorial = 1;
    ui.closeModal();
    ui.world.rebuild();
    ui.audio.start();
    onDone?.();
  };
}

export function roomPicker(ui, key, existing) {
  const g = ui.game;
  const st = ui.state;
  const lvl = st.prestige.level;
  const cur = existing ? st.museum.cells[key] : null;
  if (existing && cur?.type === 'lobby') { ui.toast('The lobby cannot be converted.'); return; }
  const types = g.roomTypesFor(key);
  const { f } = parseKey(key);
  const m = ui.modal(`
    <h2>${existing ? `Convert ${ROOM_TYPES[cur.type].name}` : 'Build a new room'}</h2>
    <p class="sub">${existing ? 'Paintings on walls that change go back to storage.' : `${f === 1 ? 'Upper floor' : 'Ground floor'} plot · construction ${money(g.cellCost(key, 'none'))} + fit-out`}</p>
    ${types.map(t => {
      const cost = existing ? Math.round(t.cost * 0.6 + 500) : g.cellCost(key, t.id);
      const locked = t.unlock > lvl;
      const same = existing && cur.type === t.id;
      return `<div class="critic-card ${locked || same ? 'disabled' : ''}" data-t="${t.id}" style="margin-top:8px"><div class="grow"><div class="row between"><b>${t.name}</b><span class="${locked ? 'red' : 'gold'} small">${locked ? levelName(t.unlock) : same ? 'Current' : money(cost)}</span></div><div class="small muted">${t.desc}</div></div></div>`;
    }).join('')}
    <div class="modal-actions"><button class="btn" data-x>Cancel</button></div>`);
  m.querySelector('[data-x]').onclick = () => ui.closeModal();
  m.querySelectorAll('[data-t]').forEach(c => c.onclick = () => {
    if (c.classList.contains('disabled')) return;
    const r = existing ? g.convertRoom(key, c.dataset.t) : g.buildRoom(key, c.dataset.t);
    if (r.error) { ui.toast(r.error, 'warn'); ui.audio.play('fail'); return; }
    ui.closeModal();
  });
}
