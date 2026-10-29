// Side-sheet panels. Each returns { title, html, bind(root) }.
import { esc, ICON, $, $$ } from './dom.js';
import { money, niceRound, stars, clock } from '../core/format.js';
import { STYLES, THEMES, PALETTES, BRUSHES, TECHNIQUES, SIZES, MATERIALS, FRAMES, RARITY, ratingLabel } from '../data/art.js';
import { CRITICS, CRITIC_BY_ID } from '../data/critics.js';
import { ROOM_TYPES, UPGRADES, UPGRADE_ORDER, STAFF_ROLES, PRESTIGE_LEVELS } from '../data/museum.js';
import { ACHIEVEMENTS, GOALS } from '../data/progress.js';
import { estimateValue, suggestedPrice, dailyExpenses, collectionValue, trendFor, artistMult } from '../systems/economy.js';
import { bestRating } from '../systems/critic.js';
import { artistLevel, xpForLevel } from '../systems/painting.js';
import { levelName, nextLevel, challengeProgress } from '../systems/progression.js';
import { portraitAvatar } from '../systems/paintgen.js';
import { saveGame, importSave, saveSettings } from '../systems/state.js';
import { COMMISSION, BUYER_PREMIUM } from '../systems/auction.js';

// ---------- helpers ----------
export function spark(values, color = '#e6c98f', w = 120, h = 30) {
  if (!values || !values.length) return `<svg class="spark" viewBox="0 0 ${w} ${h}"></svg>`;
  if (values.length === 1) values = [values[0], values[0]];
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 3 - ((v - min) / span) * (h - 6)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}
function bars(values, labels = [], h = 90) {
  if (!values.length) return '<div class="small muted">No data yet — finish your first day.</div>';
  const max = Math.max(1, ...values.map(v => Math.abs(v)));
  const n = values.length, w = 300, bw = w / n;
  const hasNeg = values.some(v => v < 0);
  const zero = hasNeg ? h / 2 : h - 12;
  const scale = hasNeg ? (h / 2 - 6) : (h - 18);
  const rects = values.map((v, i) => {
    const bh = Math.abs(v) / max * scale;
    const y = v >= 0 ? zero - bh : zero;
    return `<rect x="${i * bw + bw * 0.18}" y="${y}" width="${bw * 0.64}" height="${Math.max(1, bh)}" rx="2" fill="${v >= 0 ? '#c9a86a' : '#e2735f'}"/>` +
      (labels[i] !== undefined && (n <= 14 || i % 2 === 0) ? `<text x="${i * bw + bw / 2}" y="${h - 1}" font-size="8" fill="#8a8073" text-anchor="middle">${labels[i]}</text>` : '');
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px"><line x1="0" x2="${w}" y1="${zero}" y2="${zero}" stroke="rgba(255,240,215,.15)"/>${rects}</svg>`;
}
const rarityChip = r => `<span class="chip" style="color:${RARITY[r].color};border-color:${RARITY[r].color}55"><i class="rarity-dot" style="background:${RARITY[r].color}"></i>${RARITY[r].name}</span>`;
const pctTrend = v => `${v >= 1 ? '▲' : '▼'} ${Math.round(v * 100)}%`;
const statusLabel = p => ({ wall: 'On display', storage: 'In storage', consigned: 'At auction', sold: 'Sold', stolen: 'Stolen' }[p.location] || p.location);

// =====================================================================
// COLLECTION
// =====================================================================
export function collection(ui, ctx) {
  if (ctx?.pid && ui.state.paintings[ctx.pid]) return paintingDetail(ui, ui.state.paintings[ctx.pid]);
  const st = ui.state;
  const tab = ui._colTab || 'all';
  const sort = ui._colSort || 'value';
  let list = Object.values(st.paintings);
  if (tab === 'wall') list = list.filter(p => p.location === 'wall');
  else if (tab === 'storage') list = list.filter(p => p.location === 'storage' || p.location === 'consigned');
  else if (tab === 'sold') list = list.filter(p => p.location === 'sold' || p.location === 'stolen');
  else list = list.filter(p => p.location !== 'sold' && p.location !== 'stolen');
  const val = p => p.location === 'sold' ? p.soldPrice : estimateValue(p, st);
  if (sort === 'value') list.sort((a, b) => val(b) - val(a));
  else if (sort === 'rating') list.sort((a, b) => bestRating(b) - bestRating(a));
  else list.sort((a, b) => (b.soldDay || b.createdDay) - (a.soldDay || a.createdDay) || b.id.localeCompare(a.id, undefined, { numeric: true }));
  const owned = Object.values(st.paintings).filter(p => p.location === 'wall' || p.location === 'storage');
  const buyers = ui.game.buyers;
  const html = `
    ${buyers.length ? `<div class="card" style="border-color:rgba(116,196,143,.4)"><h4>Buyers waiting</h4>${buyers.map(b => `<div class="list-row"><div class="grow"><b>${esc(b.agent.name)}</b> <span class="muted small">wants</span> <i>${esc(st.paintings[b.pid]?.name || '')}</i></div><button class="btn small primary" data-neg="${b.id}">Negotiate</button></div>`).join('')}</div><div style="height:10px"></div>` : ''}
    <div class="kpis">
      <div class="kpi"><div class="l">Collection value</div><div class="v gold">${money(collectionValue(st), true)}</div></div>
      <div class="kpi"><div class="l">Owned works</div><div class="v">${owned.length} <span class="small muted">· ${ui.game.freeSlots().length} free spots</span></div></div>
    </div>
    <div style="height:12px"></div>
    <div class="tabs" data-tabs>
      ${[['all', 'Owned'], ['wall', 'On walls'], ['storage', 'Storage'], ['sold', 'Sold']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}
    </div>
    <div class="row between" style="margin-bottom:10px"><span class="small muted">${list.length} paintings</span>
      <div class="row small">Sort <select data-sort style="background:#111;border:1px solid var(--line-2);border-radius:6px;padding:4px">${[['value', 'Value'], ['rating', 'Rating'], ['new', 'Newest']].map(([k, l]) => `<option value="${k}" ${sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    ${list.length ? `<div class="pgrid">${list.slice(0, 120).map(p => `
      <div class="ptile" data-pid="${p.id}">
        <img loading="lazy" src="${ui.thumb(p, 180)}" alt="">
        ${bestRating(p) ? `<span class="rate">${bestRating(p)}/10</span>` : ''}
        <span class="tag">${p.famous ? '<span class="chip gold">Famous</span>' : ''}</span>
        <div class="meta"><div class="n">${esc(p.name)}</div><div class="v">${p.location === 'sold' ? `Sold ${money(p.soldPrice, true)}` : money(val(p), true)} <span class="faint">· ${statusLabel(p)}</span></div></div>
      </div>`).join('')}</div>` : `<div class="card muted">${tab === 'sold' ? 'Nothing sold yet.' : 'No paintings here yet. Open the <b>Studio</b> to create your first artwork.'}</div>`}
  `;
  return {
    title: 'Collection',
    html,
    bind(root) {
      root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { ui._colTab = b.dataset.tab; ui.renderSheet(); });
      root.querySelector('[data-sort]').onchange = e => { ui._colSort = e.target.value; ui.renderSheet(); };
      root.querySelectorAll('[data-pid]').forEach(t => t.onclick = () => { ui.sheetCtx = { pid: t.dataset.pid }; ui.world.museum.highlight(t.dataset.pid); ui.renderSheet(); ui.audio.play('click'); });
      root.querySelectorAll('[data-neg]').forEach(b => b.onclick = () => ui.negotiate(Number(b.dataset.neg)));
    },
  };
}

function paintingDetail(ui, p) {
  const st = ui.state;
  const g = ui.game;
  const est = estimateValue(p, st);
  const trend = trendFor(st, p.style, p.theme);
  const buyer = g.buyers.find(b => b.pid === p.id);
  const owned = p.location === 'wall' || p.location === 'storage';
  const ratio = p.askingPrice ? p.askingPrice / est : 0;
  const priceNote = !p.askingPrice ? '' : ratio > 1.8 ? '<span class="red">Very ambitious — most buyers will walk away.</span>' : ratio > 1.35 ? '<span class="gold">Ambitious — only enthusiasts will pay this.</span>' : ratio < 0.9 ? '<span class="green">Bargain price — expect quick sales.</span>' : '<span class="muted">Reasonable asking price.</span>';
  const attr = (label, v, cls = '') => `<div class="attr"><span class="muted">${label}</span><div class="bar ${cls}"><i style="width:${v}%"></i></div><b>${Math.round(v)}</b></div>`;
  const reviews = p.reviews.map(r => {
    const c = CRITIC_BY_ID[r.criticId];
    return `<div class="list-row" style="align-items:flex-start"><img class="avatar" src="${portraitAvatar(c.look, 88)}"><div class="grow"><div class="row between"><b>${c.name}</b><span class="gold serif" style="font-size:20px;font-weight:700">${r.rating}/10</span></div><div class="small muted">${ratingLabel(r.rating)} · day ${r.day}</div><div class="small" style="margin-top:4px;font-style:italic;line-height:1.45">${esc(r.text)}</div></div></div>`;
  }).join('');
  const html = `
    <button class="btn small ghost" data-a="back">← Collection</button>
    <div class="pdetail" style="margin-top:8px">
      <div class="frame"><img class="art" src="${ui.thumb(p, 420)}" alt=""></div>
      <div style="margin-top:12px">
        <div class="row between"><h3 style="font-size:22px" data-name>${esc(p.name)}</h3>${p.own !== false && !p.famous ? `<button class="btn small ghost" data-a="rename" title="Rename">✎</button>` : ''}</div>
        <div class="small muted">${esc(p.artist)}${p.famous ? ` (${esc(String(p.year))})` : ` · day ${p.createdDay}`} · ${statusLabel(p)}</div>
        <div class="row wrap" style="margin-top:8px">${rarityChip(p.rarity)}<span class="chip">${STYLES[p.style].name}</span><span class="chip">${THEMES[p.theme].name}</span><span class="chip">${SIZES[p.size].dims}</span>${p.inspired ? `<span class="chip gold">${p.inspired === 2 ? 'Divine inspiration' : 'Inspired'}</span>` : ''}${p.viral ? '<span class="chip red">Viral 📱</span>' : ''}${p.praise > 0.05 ? '<span class="chip gold">Praised 📰</span>' : ''}</div>
      </div>
    </div>
    <div class="card" style="margin-top:12px">
      <div class="row between"><div><div class="tiny muted">MARKET ESTIMATE</div><div class="serif gold" style="font-size:28px;font-weight:700">${money(est)}</div></div><div style="width:120px">${spark([...p.valueHistory, est])}</div></div>
      ${p.cost ? `<div class="small muted">Materials ${money(p.cost)}${p.purchasePrice ? '' : ''} · demand for ${STYLES[p.style].name} ${pctTrend(trend)}</div>` : `<div class="small muted">${p.purchasePrice ? `Bought for ${money(p.purchasePrice)} · ` : ''}demand ${pctTrend(trend)}</div>`}
      ${attr('Quality', p.q)}${attr('Originality', p.o, 'blue')}${attr('Emotion', p.e, 'red')}${attr('Popularity', p.popularity || 0, 'green')}
      <div class="small muted" style="margin-top:6px">${p.views || 0} views${p.complaints ? ` · <span class="red">${p.complaints} visitor(s) said it was overpriced</span>` : ''}${p.condition < 100 ? ` · condition ${Math.round(p.condition)}%` : ''}${p.mystique ? ` · mystique ${'✦'.repeat(p.mystique)}` : ''}</div>
    </div>
    ${p.location === 'sold' ? `<div class="card"><h4>Sale</h4><div>Sold for <b class="gold">${money(p.soldPrice)}</b> to ${esc(p.soldTo)} on day ${p.soldDay}.</div></div>` : ''}
    ${buyer ? `<div class="card" style="border-color:rgba(116,196,143,.45)"><div class="row between"><div><b>${esc(buyer.agent.name)}</b> is waiting to discuss this painting.</div><button class="btn primary small" data-a="neg">Negotiate</button></div></div>` : ''}
    ${p.location === 'wall' ? `
      <div class="card">
        <h4>Price & sale</h4>
        <div class="row between"><label class="row small"><input type="checkbox" data-a="forsale" ${p.forSale ? 'checked' : ''}> For sale</label><span class="small muted">Suggested ${money(suggestedPrice(p, st))}</span></div>
        <div class="counter-row"><input type="range" data-a="pslider" min="${Math.round(est * 0.5)}" max="${Math.round(est * 3)}" step="${Math.max(1, niceRound(est / 100))}" value="${p.askingPrice}"><input type="number" data-a="pinput" value="${p.askingPrice}" min="1"></div>
        <div class="quick">${[1, 1.15, 1.3, 1.6, 2].map(k => `<button class="btn small" data-k="${k}">×${k}</button>`).join('')}</div>
        <div class="small" style="margin-top:8px" data-note>${priceNote}</div>
      </div>` : ''}
    ${owned ? `<div class="row wrap" style="margin-top:12px;gap:6px">
      ${p.location === 'storage' ? `<button class="btn primary" data-a="hang">${ICON.frames} Hang on a wall</button>` : `<button class="btn" data-a="hang">Move</button><button class="btn" data-a="unhang">Take down</button>`}
      ${p.own !== false && !p.famous ? `<button class="btn" data-a="critic">${ICON.star} Critic review</button>` : ''}
      ${st.prestige.level >= 2 ? `<button class="btn" data-a="consign">${ICON.gavel} Auction</button>` : ''}
      <button class="btn bad small" data-a="dealer">Sell to dealer (${money(Math.round(est * 0.55), true)})</button>
    </div>` : ''}
    ${p.location === 'consigned' ? `<div class="card">Consigned to tonight's auction (18:00). <button class="btn small" data-a="withdraw">Withdraw</button></div>` : ''}
    ${reviews ? `<div class="divider"></div><h4>Critic reviews</h4>${reviews}` : ''}
    <div class="divider"></div><h4>Provenance</h4><div class="small muted" style="line-height:1.55">${esc(p.history)}</div>
  `;
  return {
    title: p.famous ? 'Famous artwork' : 'Painting',
    html,
    bind(root) {
      const act = (a, fn) => root.querySelectorAll(`[data-a="${a}"]`).forEach(b => b.addEventListener(b.tagName === 'INPUT' ? (b.type === 'checkbox' ? 'change' : 'input') : 'click', fn));
      act('back', () => { ui.sheetCtx = null; ui.world.museum.highlight(null); ui.renderSheet(); });
      act('neg', () => ui.negotiate(buyer.id));
      act('hang', () => ui.place(p.id));
      act('unhang', () => { g.unhang(p.id); ui.audio.play('click'); ui.renderSheet(); });
      act('critic', () => ui.critic(p.id));
      act('withdraw', () => { g.withdraw(p.id); ui.renderSheet(); });
      act('consign', async () => {
        const m = ui.modal(`<h2>Consign to auction</h2><p class="sub">Tonight at 18:00. The house takes ${Math.round(COMMISSION * 100)}% commission. Set a reserve price — the painting won't sell below it.</p>
          <div class="row"><img src="${ui.thumb(p, 160)}" style="width:110px;border-radius:8px"><div class="grow"><b>${esc(p.name)}</b><div class="small muted">Estimate ${money(est)}</div></div></div>
          <div style="margin-top:12px" class="small muted">Reserve price</div><input type="number" data-r value="${niceRound(est * 0.7)}">
          <div class="modal-actions"><button class="btn" data-x>Cancel</button><button class="btn primary" data-ok>Consign</button></div>`);
        m.querySelector('[data-x]').onclick = () => ui.closeModal();
        m.querySelector('[data-ok]').onclick = () => {
          const r = g.consign(p.id, Number(m.querySelector('[data-r]').value));
          ui.closeModal();
          if (r.error) ui.toast(r.error, 'warn'); else { ui.toast(`"${p.name}" will be auctioned tonight.`, 'success'); ui.renderSheet(); }
        };
      });
      act('dealer', async () => {
        const price = Math.round(est * 0.55);
        if (await ui.confirm('Sell to a dealer?', `A dealer will buy "${esc(p.name)}" immediately for ${money(price)} (55% of its estimate).`, `Sell for ${money(price, true)}`)) {
          g.completeSale(p, price, { name: 'Art dealer', archetype: 'dealer' }, 'dealer');
          ui.sheetCtx = null; ui.renderSheet();
        }
      });
      act('rename', () => {
        const h = root.querySelector('[data-name]');
        const input = document.createElement('input');
        input.type = 'text'; input.value = p.name; input.maxLength = 60;
        h.replaceWith(input); input.focus(); input.select();
        const done = () => { const v = input.value.trim(); if (v) p.name = v; ui.renderSheet(); };
        input.onblur = done; input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
      });
      const slider = root.querySelector('[data-a="pslider"]'), input = root.querySelector('[data-a="pinput"]');
      const setPrice = v => {
        v = Math.max(1, Math.round(v));
        g.setPrice(p.id, v);
        if (slider) slider.value = v;
        if (input && document.activeElement !== input) input.value = v;
        const r = v / est;
        const note = root.querySelector('[data-note]');
        if (note) note.innerHTML = r > 1.8 ? '<span class="red">Very ambitious — most buyers will walk away.</span>' : r > 1.35 ? '<span class="gold">Ambitious — only enthusiasts will pay this.</span>' : r < 0.9 ? '<span class="green">Bargain price — expect quick sales.</span>' : '<span class="muted">Reasonable asking price.</span>';
      };
      slider?.addEventListener('input', () => setPrice(Number(slider.value)));
      input?.addEventListener('change', () => setPrice(Number(input.value)));
      root.querySelectorAll('[data-k]').forEach(b => b.onclick = () => setPrice(niceRound(est * Number(b.dataset.k))));
      act('forsale', e => { g.setPrice(p.id, undefined, e.target.checked); });
    },
  };
}

// =====================================================================
// BUILD
// =====================================================================
export function build(ui) {
  const st = ui.state, g = ui.game;
  const tab = ui._buildTab || 'rooms';
  const lvl = st.prestige.level;
  let body = '';
  if (tab === 'rooms') {
    const counts = {};
    for (const c of Object.values(st.museum.cells)) counts[c.type] = (counts[c.type] || 0) + 1;
    const nextCost = g.buildable().length ? g.cellCost(g.buildable()[0]) : 0;
    body = `
      <div class="card"><div class="row between"><div><b>Expand the museum</b><div class="small muted">${Object.keys(st.museum.cells).length} rooms · next plot from ${money(nextCost)} + room fit-out</div></div><button class="btn primary" data-a="buildmode">${ICON.build} Build mode</button></div></div>
      <div style="height:6px"></div><h4>Room types</h4>
      ${Object.values(ROOM_TYPES).filter(t => t.buildable).map(t => `
        <div class="list-row"><div class="grow"><div class="row between"><b>${t.name}</b><span class="small ${t.unlock > lvl ? 'red' : 'gold'}">${t.unlock > lvl ? `${ICON.lock.replace('<svg', '<svg width="11" height="11"')} ${levelName(t.unlock)}` : `+${money(t.cost, true)}`}</span></div>
        <div class="small muted">${t.desc}</div>${counts[t.id] ? `<div class="tiny green">You have ${counts[t.id]}</div>` : ''}</div></div>`).join('')}
      <div class="small muted" style="margin-top:10px">Tip: in Build mode, tap an existing room to convert it into another type.</div>`;
  } else if (tab === 'upgrades') {
    body = UPGRADE_ORDER.map(line => {
      const info = g.upgradeInfo(line);
      const n = info.next;
      const icon = ICON[info.def.icon] || ICON.build;
      return `<div class="card"><div class="row"><span class="gold" style="width:22px">${icon}</span><div class="grow"><div class="row between"><b>${info.def.name}</b><span class="tiny muted">Tier ${info.tier + 1}/${info.def.tiers.length}</span></div><div class="small muted">Now: ${info.current.name}</div></div></div>
        ${n ? `<div class="divider" style="margin:8px 0"></div><div class="row between"><div class="grow"><div><b>${n.name}</b></div><div class="small muted">${n.desc}</div></div>
          <button class="btn ${info.locked ? '' : 'primary'} small" data-up="${line}" ${info.locked || st.money < n.cost ? 'disabled' : ''}>${info.locked ? `${levelName(n.unlock)}` : money(n.cost, true)}</button></div>` : '<div class="small green" style="margin-top:6px">Fully upgraded ✓</div>'}
      </div>`;
    }).join('');
  } else {
    const fair = g.fairTicket();
    const tf = g.ticketFactor();
    const hasEvent = g.hasRoom('event');
    const ex = st.exhibitions;
    body = `
      <div class="card"><h4>Ticket price</h4>
        <div class="row between"><span class="serif gold" style="font-size:26px;font-weight:700" data-tp>${money(st.museum.ticketPrice)}</span><span class="small muted">Visitors consider ~${money(fair)} fair</span></div>
        <input type="range" min="0" max="${Math.max(60, fair * 3)}" value="${st.museum.ticketPrice}" data-a="ticket">
        <div class="small" data-te>${tf >= 1.1 ? '<span class="green">Cheap — more visitors, less income per head.</span>' : tf >= 0.85 ? '<span class="muted">Fair — balanced traffic.</span>' : '<span class="red">Expensive — fewer visitors and worse reviews.</span>'}</div>
      </div>
      <div class="card"><h4>Special exhibition</h4>
        ${ex.length ? ex.map(e => `<div class="small">${e.kind === 'traveling' ? '🚚' : '🖼️'} <b>${esc(e.name)}</b> until day ${e.endDay} · traffic ×${e.boost}</div>`).join('') : '<div class="small muted">No exhibition running.</div>'}
        <div class="small muted" style="margin:8px 0">Run a 3-day season themed on a style or subject: more visitors, matching paintings shine (+appeal) and their market demand rises.</div>
        <div class="row"><select data-ex class="grow" style="background:#111;border:1px solid var(--line-2);border-radius:8px;padding:8px">${[...Object.values(STYLES).filter(s => s.unlock <= lvl), ...Object.values(THEMES).filter(t => t.unlock <= lvl)].map(o => `<option value="${o.id}">${o.name}</option>`).join('')}</select><button class="btn primary small" data-a="exhibit">Host · ${money(g.exhibitionCost(), true)}</button></div>
      </div>
      <div class="card"><h4>Gala evening</h4>
        <div class="small muted">${hasEvent ? 'Invite the wealthy for an exclusive evening (17:00–20:00). Collectors, celebrities and billionaires flock in.' : 'Build an Event Hall to host galas.'}</div>
        ${hasEvent ? `<button class="btn primary small" style="margin-top:8px" data-a="gala">Host gala · ${money(g.galaCost(), true)}</button>` : ''}
      </div>`;
  }
  return {
    title: 'Build & Improve',
    html: `<div class="tabs">${[['rooms', 'Rooms'], ['upgrades', 'Upgrades'], ['events', 'Tickets & Events']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>${body}`,
    bind(root) {
      root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { ui._buildTab = b.dataset.tab; ui.renderSheet(); });
      root.querySelector('[data-a="buildmode"]')?.addEventListener('click', () => { ui.closeSheetSoft(); ui.setMode('build'); });
      root.querySelectorAll('[data-up]').forEach(b => b.onclick = () => { const r = g.buyUpgrade(b.dataset.up); if (r.error) { ui.toast(r.error, 'warn'); ui.audio.play('fail'); } });
      const t = root.querySelector('[data-a="ticket"]');
      t?.addEventListener('input', () => {
        g.setTicketPrice(Number(t.value));
        root.querySelector('[data-tp]').textContent = money(st.museum.ticketPrice);
        const tf2 = g.ticketFactor();
        root.querySelector('[data-te]').innerHTML = tf2 >= 1.1 ? '<span class="green">Cheap — more visitors, less income per head.</span>' : tf2 >= 0.85 ? '<span class="muted">Fair — balanced traffic.</span>' : '<span class="red">Expensive — fewer visitors and worse reviews.</span>';
      });
      root.querySelector('[data-a="exhibit"]')?.addEventListener('click', () => { const r = g.hostExhibition(root.querySelector('[data-ex]').value); if (r.error) ui.toast(r.error, 'warn'); else { ui.audio.play('upgrade'); ui.renderSheet(); } });
      root.querySelector('[data-a="gala"]')?.addEventListener('click', () => { const r = g.hostGala(); if (r.error) ui.toast(r.error, 'warn'); else { ui.audio.play('upgrade'); ui.renderSheet(); } });
    },
  };
}

// =====================================================================
// STAFF
// =====================================================================
export function staff(ui) {
  const st = ui.state, g = ui.game;
  const lvl = st.prestige.level;
  const payroll = st.staff.reduce((s, m) => s + m.salary, 0);
  const face = s => portraitAvatar({ seed: s.name.length * 97 + s.skill, skin: (s.name.charCodeAt(0) % 6), hair: ['#2a1a10', '#6b4423', '#c9a45c', '#111'][s.name.length % 4], hairStyle: s.female ? 'bun' : 'short', outfit: s.uniformColor, bg: '#26231f' }, 80);
  const starsOf = n => '★'.repeat(n) + '<span class="faint">' + '★'.repeat(5 - n) + '</span>';
  const html = `
    <div class="kpis"><div class="kpi"><div class="l">Employees</div><div class="v">${st.staff.length}</div></div><div class="kpi"><div class="l">Daily payroll</div><div class="v">${money(payroll)}</div></div></div>
    <div style="height:12px"></div><h4>Your team</h4>
    ${st.staff.length ? st.staff.map(s => `<div class="list-row"><img class="avatar" src="${face(s)}"><div class="grow"><b>${esc(s.name)}</b><div class="small muted">${STAFF_ROLES[s.role].name} · <span class="stars">${starsOf(s.skill)}</span></div></div><div class="col" style="align-items:flex-end"><span class="small">${money(s.salary)}/day</span><button class="btn small bad" data-fire="${s.id}">Dismiss</button></div></div>`).join('') : '<div class="small muted">No staff yet. Hire a receptionist and a janitor to keep visitors happy.</div>'}
    ${g.staffCount('curator') ? `<div class="card" style="margin-top:12px"><h4>Curator auto-deals</h4><div class="small muted">Let your curator close sales automatically when a buyer offers at least this share of the asking price.</div>
      <div class="row" style="margin-top:8px"><input type="range" min="0" max="100" step="5" value="${Math.round((st.museum.autoDeal || 0) * 100)}" data-auto class="grow"><b data-autov style="width:60px;text-align:right">${st.museum.autoDeal ? Math.round(st.museum.autoDeal * 100) + '%' : 'Off'}</b></div></div>` : ''}
    <div class="divider"></div><h4>Candidates today</h4>
    ${st.candidates.list.length ? st.candidates.list.map(c => `<div class="list-row"><img class="avatar" src="${face(c)}"><div class="grow"><b>${esc(c.name)}</b><div class="small muted">${STAFF_ROLES[c.role].name} · <span class="stars">${starsOf(c.skill)}</span></div><div class="tiny muted">${STAFF_ROLES[c.role].desc}</div></div><div class="col" style="align-items:flex-end"><span class="small">${money(c.salary)}/day</span><button class="btn small primary" data-hire="${c.id}" ${st.money < c.salary * 2 ? 'disabled' : ''}>Hire · ${money(c.salary * 2, true)}</button></div></div>`).join('') : '<div class="small muted">No more candidates today. New applicants arrive every morning.</div>'}
    <div class="divider"></div><h4>Roles</h4>
    ${Object.values(STAFF_ROLES).map(r => `<div class="small" style="margin:6px 0"><b>${r.name}</b>${r.unlock > lvl ? ` <span class="red tiny">(${levelName(r.unlock)})</span>` : ''} — <span class="muted">${r.desc}</span></div>`).join('')}
  `;
  return {
    title: 'Staff',
    html,
    bind(root) {
      root.querySelectorAll('[data-hire]').forEach(b => b.onclick = () => { const r = g.hire(b.dataset.hire); if (r.error) ui.toast(r.error, 'warn'); else { ui.audio.play('coin'); ui.toast('Welcome aboard!', 'success'); } });
      root.querySelectorAll('[data-fire]').forEach(b => b.onclick = async () => { if (await ui.confirm('Dismiss employee?', 'They receive one day of severance pay.', 'Dismiss', true)) g.fire(b.dataset.fire); });
      const a = root.querySelector('[data-auto]');
      a?.addEventListener('input', () => { const v = Number(a.value); st.museum.autoDeal = v < 50 ? 0 : v / 100; root.querySelector('[data-autov]').textContent = st.museum.autoDeal ? `${v}%` : 'Off'; });
    },
  };
}

// =====================================================================
// MARKET
// =====================================================================
export function market(ui) {
  const st = ui.state, g = ui.game;
  const tab = ui._mkTab || 'trends';
  let body = '';
  if (tab === 'trends') {
    const forecast = g.staffCount('appraiser') > 0;
    const row = (name, t, unlocked) => {
      const dir = (1 - t.v) * 0.06;
      return `<div class="list-row"><div style="width:110px" class="${unlocked ? '' : 'faint'}">${name}</div><div class="grow">${spark(t.hist, t.v >= 1 ? '#74c48f' : '#e2735f')}</div><div style="width:70px;text-align:right" class="${t.v >= 1 ? 'green' : 'red'}"><b>${Math.round(t.v * 100)}%</b>${forecast ? `<div class="tiny muted">${dir > 0.005 ? '↗ rising' : dir < -0.005 ? '↘ cooling' : '→ steady'}</div>` : ''}</div></div>`;
    };
    body = `
      <div class="small muted">Demand index: 100% is normal. Hot styles sell for more; flooding the market with one style cools it down.${forecast ? '' : ' Hire an Art Appraiser for forecasts.'}</div>
      <div style="height:8px"></div><h4>Styles</h4>${Object.entries(st.market.trends.style).map(([id, t]) => row(STYLES[id].name, t, STYLES[id].unlock <= st.prestige.level)).join('')}
      <div style="height:8px"></div><h4>Subjects</h4>${Object.entries(st.market.trends.theme).map(([id, t]) => row(THEMES[id].name, t, THEMES[id].unlock <= st.prestige.level)).join('')}
      <div class="divider"></div><h4>Art news</h4>${st.market.news.slice(-8).reverse().map(n => `<div class="small" style="margin:6px 0"><span class="faint">Day ${n.day}</span> · ${n.up === false ? '<span class="red">▼</span>' : n.up ? '<span class="green">▲</span>' : ''} ${esc(n.text)}</div>`).join('')}`;
  } else if (tab === 'sales') {
    const s = st.sales.slice(-40).reverse();
    const avgRatio = s.length ? s.reduce((a, x) => a + x.price / Math.max(1, x.estimate), 0) / s.length : 0;
    body = `
      <div class="kpis"><div class="kpi"><div class="l">Total sales</div><div class="v">${money(st.stats.salesValue, true)}</div></div><div class="kpi"><div class="l">Record sale</div><div class="v gold">${money(st.stats.highestSale, true)}</div></div>
      <div class="kpi"><div class="l">Avg vs estimate</div><div class="v ${avgRatio >= 1 ? 'green' : 'red'}">${s.length ? Math.round(avgRatio * 100) + '%' : '—'}</div></div><div class="kpi"><div class="l">Market confidence</div><div class="v">${Math.round(st.market.confidence * 100)}%</div></div></div>
      <div class="small muted" style="margin:8px 0">Selling above estimates raises market confidence in your work; dumping paintings cheaply lowers future estimates.</div>
      ${s.length ? `<table class="t"><tr><th>Day</th><th>Painting</th><th class="r">Price</th><th class="r">vs est.</th></tr>${s.map(x => `<tr><td>${x.day}</td><td>${esc(x.name)}<div class="tiny muted">${esc(x.buyer)}${x.channel === 'auction' ? ' · auction' : ''}</div></td><td class="r gold">${money(x.price, true)}</td><td class="r ${x.price >= x.estimate ? 'green' : 'red'}">${Math.round(x.price / Math.max(1, x.estimate) * 100)}%</td></tr>`).join('')}</table>` : '<div class="card muted">No sales yet.</div>'}`;
  } else {
    if (st.prestige.level < 2) {
      body = `<div class="card"><b>The auction house is closed to you — for now.</b><div class="small muted" style="margin-top:6px">Reach "${levelName(2)}" to consign paintings and bid on famous works at the evening auction (18:00).</div></div>`;
    } else {
      const lots = st.auction.lots.filter(l => !l.bought);
      const storage = Object.values(st.paintings).filter(p => p.location === 'storage' || p.location === 'wall');
      body = `
        <div class="small muted">Auctions are held every evening at 18:00. Commission on sales: ${Math.round(COMMISSION * 100)}%. Buyer's premium on purchases: ${Math.round(BUYER_PREMIUM * 100)}%.</div>
        <div style="height:8px"></div><h4>Tonight's famous lots</h4>
        ${lots.length ? lots.map(l => `<div class="list-row"><img src="${ui.thumb(l, 120)}" style="width:72px;border-radius:6px"><div class="grow"><b>${esc(l.name)}</b><div class="small muted">${esc(l.artist)}, ${l.year} · ${STYLES[l.style].name}</div><div class="small gold">Estimate ${money(estimateValue(l, st), true)}</div></div></div>`).join('') : '<div class="small muted">All lots sold. New lots tomorrow.</div>'}
        <div class="divider"></div><h4>Your consignments</h4>
        ${st.auction.consignments.length ? st.auction.consignments.map(c => { const p = st.paintings[c.pid]; return p ? `<div class="list-row"><img src="${ui.thumb(p, 100)}" style="width:56px;border-radius:6px"><div class="grow"><b>${esc(p.name)}</b><div class="small muted">Reserve ${money(c.reserve)} · est. ${money(estimateValue(p, st), true)}</div></div><button class="btn small" data-wd="${p.id}">Withdraw</button></div>` : ''; }).join('') : '<div class="small muted">Nothing consigned. Open a painting and choose “Auction”.</div>'}
        ${storage.length && st.auction.consignments.length < 3 ? `<div class="small muted" style="margin-top:8px">Most valuable candidates:</div>${storage.sort((a, b) => estimateValue(b, st) - estimateValue(a, st)).slice(0, 4).map(p => `<div class="list-row"><div class="grow small">${esc(p.name)} <span class="gold">${money(estimateValue(p, st), true)}</span></div><button class="btn small" data-open="${p.id}">Open</button></div>`).join('')}` : ''}`;
    }
  }
  return {
    title: 'Art Market',
    html: `<div class="tabs">${[['trends', 'Trends'], ['sales', 'Sales history'], ['auction', 'Auction house']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>${body}`,
    bind(root) {
      root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { ui._mkTab = b.dataset.tab; ui.renderSheet(); });
      root.querySelectorAll('[data-wd]').forEach(b => b.onclick = () => g.withdraw(b.dataset.wd));
      root.querySelectorAll('[data-open]').forEach(b => b.onclick = () => ui.openSheet('collection', { pid: b.dataset.open }));
    },
  };
}

// =====================================================================
// FINANCE / STATS
// =====================================================================
export function stats(ui) {
  const st = ui.state, g = ui.game;
  const exp = dailyExpenses(st);
  const inc = st.today.income, ex = st.today.expenses;
  const totalInc = Object.values(inc).reduce((a, b) => a + b, 0);
  const totalEx = Object.values(ex).reduce((a, b) => a + b, 0);
  const lvl = artistLevel(st.artist.xp);
  const lvlPct = Math.min(100, (st.artist.xp - xpForLevel(lvl)) / Math.max(1, xpForLevel(lvl + 1) - xpForLevel(lvl)) * 100);
  const days = st.daily.slice(-14);
  const names = { tickets: 'Tickets', sales: 'Painting sales', auction: 'Auction sales', offers: 'Private offers', shop: 'Gift shop', cafe: 'Café', rewards: 'Rewards', insurance: 'Insurance', materials: 'Art materials', critics: 'Critic fees', staff: 'Staff', maintenance: 'Maintenance', climate: 'Climate', construction: 'Construction', upgrades: 'Upgrades', events: 'Events', commission: 'Commission', acquisitions: 'Acquisitions' };
  const breakdown = obj => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="row between small" style="margin:3px 0"><span class="muted">${names[k] || k}</span><span>${money(v)}</span></div>`).join('') || '<div class="small faint">Nothing yet today.</div>';
  const html = `
    <div class="kpis">
      <div class="kpi"><div class="l">Cash</div><div class="v gold">${money(st.money, true)}</div></div>
      <div class="kpi"><div class="l">Collection value</div><div class="v">${money(collectionValue(st), true)}</div></div>
      <div class="kpi"><div class="l">Today's net</div><div class="v ${totalInc - totalEx >= 0 ? 'green' : 'red'}">${money(totalInc - totalEx, true)}</div></div>
      <div class="kpi"><div class="l">Visitors today</div><div class="v">${Math.round(st.today.visitors)}</div></div>
      <div class="kpi"><div class="l">Museum rating</div><div class="v"><span class="stars">${stars(st.rating)}</span> <span class="small">${st.rating.toFixed(1)}</span></div></div>
      <div class="kpi"><div class="l">Cleanliness</div><div class="v ${st.museum.cleanliness < 55 ? 'red' : ''}">${Math.round(st.museum.cleanliness)}%</div></div>
    </div>
    <div class="card" style="margin-top:12px"><div class="row between"><b>Artist level ${lvl}</b><span class="small muted">Fame ${Math.round(st.artist.fame)} · values ×${artistMult(st.artist.fame).toFixed(2)}</span></div><div class="bar" style="margin-top:6px"><i style="width:${lvlPct}%"></i></div><div class="tiny muted" style="margin-top:4px">Skill rises with every painting. Fame rises with sales and great reviews.</div></div>
    <div class="card"><h4>Net income · last 14 days</h4>${bars(days.map(d => d.net), days.map(d => d.day))}</div>
    <div class="card"><h4>Visitors · last 14 days</h4>${bars(days.map(d => d.visitors), days.map(d => d.day), 70)}</div>
    <div class="card"><div class="row" style="align-items:flex-start;gap:16px"><div class="grow"><h4>Income today</h4>${breakdown(inc)}</div><div class="grow"><h4>Spending today</h4>${breakdown(ex)}</div></div></div>
    <div class="card"><h4>Daily running costs (charged at 21:00)</h4>
      <div class="row between small"><span class="muted">Staff</span><span>${money(exp.staff)}</span></div>
      <div class="row between small"><span class="muted">Building upkeep</span><span>${money(exp.maintenance)}</span></div>
      <div class="row between small"><span class="muted">Climate control</span><span>${money(exp.climate)}</span></div>
      <div class="row between small"><span class="muted">Insurance</span><span>${money(exp.insurance)}</span></div>
      <div class="row between" style="margin-top:6px"><b>Total</b><b>${money(exp.total)}</b></div></div>
    <div class="card"><h4>Recent reviews</h4>${st.reviews.slice(-6).reverse().map(r => `<div style="margin:8px 0"><div class="row between small"><b>${esc(r.name)}${r.vip ? ' ⭐' : ''}</b><span class="stars">${stars(r.stars)}</span></div><div class="small muted">“${esc(r.text)}”</div></div>`).join('') || '<div class="small muted">No reviews yet.</div>'}</div>
    <div class="card"><h4>Ledger</h4>${st.ledger.slice(-14).reverse().map(l => `<div class="row between small" style="margin:3px 0"><span class="muted">D${l.day} ${clock(l.t)} · ${esc(l.note)}</span><span class="${l.amount >= 0 ? 'green' : 'red'}">${l.amount >= 0 ? '+' : ''}${money(l.amount, true)}</span></div>`).join('')}</div>
  `;
  return { title: 'Finance & Visitors', html };
}

// =====================================================================
// GOALS
// =====================================================================
export function goals(ui) {
  const st = ui.state;
  const lvl = st.prestige.level;
  const unlocks = l => {
    const items = [];
    const add = (obj, label) => Object.values(obj).filter(o => o.unlock === l).forEach(o => items.push(`${label}: ${o.name}`));
    add(STYLES, 'Style'); add(THEMES, 'Subject'); add(PALETTES, 'Palette'); add(TECHNIQUES, 'Technique'); add(BRUSHES, 'Brush'); add(MATERIALS, 'Canvas'); add(FRAMES, 'Frame'); add(SIZES, 'Size');
    Object.values(ROOM_TYPES).filter(r => r.buildable && r.unlock === l).forEach(r => items.push(`Room: ${r.name}`));
    CRITICS.filter(c => c.unlock === l).forEach(c => items.push(`Critic: ${c.name}`));
    Object.values(STAFF_ROLES).filter(r => r.unlock === l).forEach(r => items.push(`Staff: ${r.name}`));
    if (l === 2) items.push('Evening auctions');
    return items;
  };
  const done = GOALS.slice(0, st.goals.index);
  const cur = GOALS[st.goals.index];
  const html = `
    ${cur ? `<div class="card" style="border-color:rgba(201,168,106,.45)"><div class="tiny gold" style="letter-spacing:.12em;font-weight:700">CURRENT GOAL</div><div style="font-size:15px;margin-top:4px">${esc(cur.text)}</div><div class="small gold" style="margin-top:4px">Reward ${money(cur.reward)}</div><div class="tiny muted" style="margin-top:6px">${done.length}/${GOALS.length} goals completed</div></div>` : '<div class="card gold">Every goal completed. You are an art legend.</div>'}
    <div class="card"><h4>Daily challenges</h4>${st.challenges.list.map(c => { const pr = Math.min(c.n, challengeProgress(st, c)); return `<div style="margin:8px 0"><div class="row between small"><span class="${c.done ? 'green' : ''}">${c.done ? '✓ ' : ''}${esc(c.text)}</span><span class="gold">+${money(c.reward, true)}</span></div><div class="bar ${c.done ? 'green' : ''}" style="margin-top:4px"><i style="width:${pr / c.n * 100}%"></i></div></div>`; }).join('')}<div class="tiny muted">New challenges every morning.</div></div>
    <div class="card"><h4>Prestige ladder</h4>${PRESTIGE_LEVELS.map(l => `<div style="margin:10px 0;${l.level > lvl + 1 ? 'opacity:.55' : ''}"><div class="row between"><b class="${l.level <= lvl ? 'gold' : ''}">${l.level <= lvl ? '★' : '☆'} ${l.name}</b><span class="small muted">${l.points.toLocaleString()} pts</span></div><div class="tiny muted" style="margin-top:3px;line-height:1.5">${unlocks(l.level).join(' · ') || 'The beginning.'}</div></div>`).join('')}
      <div class="small muted">Prestige: ${Math.round(st.prestige.points).toLocaleString()} points. Earn it with great reviews, sales, upgrades, new rooms and happy visitors.</div></div>
    <div class="card"><h4>Achievements · ${Object.keys(st.achievements).length}/${ACHIEVEMENTS.length}</h4><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${ACHIEVEMENTS.map(a => `<div style="padding:8px;border-radius:10px;border:1px solid var(--line);${st.achievements[a.id] ? 'background:rgba(201,168,106,.1);border-color:rgba(201,168,106,.35)' : 'opacity:.5'}"><div class="small"><b>${st.achievements[a.id] ? '🏆' : '🔒'} ${a.name}</b></div><div class="tiny muted">${a.desc}</div></div>`).join('')}</div></div>`;
  return { title: 'Goals & Progress', html };
}

// =====================================================================
// MENU
// =====================================================================
export function menu(ui) {
  const s = ui.settings, st = ui.state;
  const vol = (k, label) => `<div class="row" style="margin:6px 0"><span style="width:90px" class="small muted">${label}</span><input type="range" min="0" max="1" step="0.05" value="${s[k]}" data-vol="${k}" class="grow"></div>`;
  const tog = (k, label) => `<label class="row small" style="margin:6px 0"><input type="checkbox" data-tog="${k}" ${s[k] ? 'checked' : ''}> ${label}</label>`;
  const html = `
    <div class="card"><h4>Museum</h4><div class="small muted">Name</div><div class="row"><input type="text" maxlength="40" value="${esc(st.meta.museumName)}" data-name><button class="btn small" data-a="rename">Save</button></div>
      <div class="small muted" style="margin-top:8px">Day ${st.time.day} · played ${Math.floor(st.meta.playTime / 3600)}h ${Math.floor(st.meta.playTime / 60) % 60}m · autosaves every 30 seconds</div></div>
    <div class="card"><h4>Graphics</h4><div class="row wrap">${['auto', 'low', 'medium', 'high'].map(q => `<button class="btn small ${s.quality === q ? 'primary' : ''}" data-q="${q}">${q[0].toUpperCase() + q.slice(1)}</button>`).join('')}</div>
      <div class="tiny muted" style="margin-top:6px">Current: ${ui.world.qName}. Some changes (anti-aliasing, texture detail) apply after reloading.</div>
      ${tog('cinematics', 'Cinematic camera for big moments')}${tog('showFps', 'Show performance counter')}${tog('invertPan', 'Invert camera drag')}</div>
    <div class="card"><h4>Sound</h4>${vol('master', 'Master')}${vol('music', 'Music')}${vol('sfx', 'Effects')}${vol('ambience', 'Ambience')}</div>
    <div class="card"><h4>Gameplay</h4>${tog('autoReport', 'Show end-of-day summary as a short message')}</div>
    <div class="card"><h4>Save data</h4><div class="row wrap"><button class="btn small" data-a="save">Save now</button><button class="btn small" data-a="export">Export save</button><label class="btn small">Import save<input type="file" accept=".json,application/json" data-a="import" hidden></label><button class="btn small bad" data-a="new">New game</button></div></div>
    <div class="card"><h4>How to play</h4><div class="small" style="line-height:1.6">
      <p><b>1. Paint.</b> Open the <b>Studio</b>, choose style, subject, palette, brush, technique, canvas and frame. Matching choices (shown as green hints) raise quality. Time the three brush strokes for bonus points.</p>
      <p><b>2. Get reviewed.</b> Critics rate 1–10. Each has tastes and biases — a high rating multiplies the market value. A 10 is extremely rare.</p>
      <p><b>3. Exhibit & price.</b> Hang works on walls, set an asking price. Visitors look, react and some want to buy.</p>
      <p><b>4. Negotiate.</b> Buyers make offers. Counter, ask for more, accept or refuse — but push too hard and they walk.</p>
      <p><b>5. Grow.</b> Build rooms, buy upgrades, hire staff, sell at auction and buy famous works. Raise prestige until you rule the art world.</p>
      <p class="muted"><b>Controls:</b> drag to pan · right-drag or two fingers to rotate · wheel or pinch to zoom · WASD/arrows · Q/E rotate · Space pause · 1/2/3 speed · P studio.</p></div></div>
  `;
  return {
    title: 'Menu',
    html,
    bind(root) {
      root.querySelectorAll('[data-vol]').forEach(r => r.oninput = () => { s[r.dataset.vol] = Number(r.value); ui.audio.applyVolumes(); saveSettings(s); });
      root.querySelectorAll('[data-tog]').forEach(c => c.onchange = () => { s[c.dataset.tog] = c.checked; if (c.dataset.tog === 'invertPan') ui.world.rig.invertPan = c.checked; if (c.dataset.tog === 'showFps' && !c.checked) $('#fps').classList.add('hidden'); saveSettings(s); });
      root.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { ui.world.setQuality(b.dataset.q); s.quality = b.dataset.q; saveSettings(s); ui.toast(`Graphics set to ${b.dataset.q}.`); ui.renderSheet(); });
      root.querySelector('[data-a="rename"]').onclick = () => { const v = root.querySelector('[data-name]').value.trim(); if (v) { st.meta.museumName = v; document.getElementById('h-name').textContent = v; ui.world.rebuild(); ui.toast('Museum renamed.'); } };
      root.querySelector('[data-a="save"]').onclick = () => ui.save();
      root.querySelector('[data-a="export"]').onclick = () => {
        const blob = new Blob([JSON.stringify(st)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `museum-tycoon-day${st.time.day}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      };
      root.querySelector('[data-a="import"]').onchange = async e => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const state = importSave(await f.text());
          if (await ui.confirm('Load this save?', 'Your current progress will be replaced.', 'Load')) { saveGame(state); location.reload(); }
        } catch (err) { ui.toast(`Import failed: ${err.message}`, 'warn'); }
      };
      root.querySelector('[data-a="new"]').onclick = async () => { if (await ui.confirm('Start a new game?', 'Your current museum will be lost. Export a save first if you want to keep it.', 'Start over', true)) ui.onNewGame(); };
    },
  };
}
