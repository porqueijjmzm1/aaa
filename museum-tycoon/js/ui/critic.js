// Critic evaluation flow: pick a critic, wait, then the rating reveal.
import { esc, ICON } from './dom.js';
import { money } from '../core/format.js';
import { CRITICS, CRITIC_BY_ID } from '../data/critics.js';
import { ratingLabel } from '../data/art.js';
import { levelName } from '../systems/progression.js';
import { portraitAvatar } from '../systems/paintgen.js';

export function openCritic(ui, pid) {
  const g = ui.game, st = ui.state;
  const p = st.paintings[pid];
  if (!p) return;
  const lvl = st.prestige.level;
  const card = c => {
    const done = p.reviews.some(r => r.criticId === c.id);
    const locked = c.unlock > lvl;
    const fee = g.criticFee(c);
    const poor = st.money < fee;
    const likes = Object.entries(c.styleBias).filter(([, v]) => v >= 7).map(([k]) => k);
    const hates = Object.entries(c.styleBias).filter(([, v]) => v <= -7).map(([k]) => k);
    return `<div class="critic-card ${done || locked || poor ? 'disabled' : ''}" data-c="${c.id}">
      <img class="avatar lg" src="${portraitAvatar({ ...c.look, bg: '#2b2620' }, 120)}">
      <div class="grow"><div class="row between"><b class="serif" style="font-size:17px">${c.name}</b><span class="small ${locked ? 'red' : 'gold'}">${locked ? levelName(c.unlock) : done ? 'Reviewed' : money(fee)}</span></div>
      <div class="small gold">${c.title} · ${c.outlet}</div>
      <div class="small muted" style="margin-top:3px">${c.blurb}</div>
      <div class="tiny" style="margin-top:4px">${likes.length ? `<span class="green">Loves ${likes.join(', ')}</span>` : ''}${likes.length && hates.length ? ' · ' : ''}${hates.length ? `<span class="red">Dislikes ${hates.join(', ')}</span>` : ''}${!likes.length && !hates.length ? `<span class="muted">Influence ×${c.influence}</span>` : ''}</div></div>
    </div>`;
  };
  const m = ui.modal(`
    <h2>Request a review</h2>
    <div class="row" style="margin:6px 0 14px"><img src="${ui.thumb(p, 160)}" style="width:96px;border-radius:8px"><div><b>${esc(p.name)}</b><div class="small muted">Each critic reviews a painting once. Their influence decides how much the rating moves the price.</div></div></div>
    ${CRITICS.map(card).join('')}`, { wide: false });
  m.querySelectorAll('[data-c]').forEach(c => c.onclick = () => {
    if (c.classList.contains('disabled')) return;
    review(ui, p, c.dataset.c);
  });
}

function review(ui, p, criticId) {
  const c = CRITIC_BY_ID[criticId];
  const res = ui.game.review(p.id, criticId);
  if (res.error) { ui.toast(res.error, 'warn'); return; }
  const r = res.review;
  ui.audio.play('drumroll');
  const m = ui.modal(`
    <div class="row"><img class="avatar lg" src="${portraitAvatar({ ...c.look, bg: '#2b2620' }, 120)}"><div><div class="serif" style="font-size:20px;font-weight:600">${c.name}</div><div class="small gold">${c.title}</div></div></div>
    <div id="cr-body"><div class="thinking"><img src="${ui.thumb(p, 260)}" style="max-width:220px;border-radius:8px;border:6px solid #2e2418;box-shadow:0 10px 30px rgba(0,0,0,.6)"><div style="margin-top:14px">${c.name.split(' ')[0]} is studying the canvas<span class="dots"></span></div></div></div>`, { closable: false });
  setTimeout(() => {
    const legend = r.rating >= 10;
    const good = r.rating >= 6;
    ui.audio.play(legend ? 'legendary' : good ? 'reveal' : 'revealBad');
    const body = m.querySelector('#cr-body');
    const scoreBar = (label, v, cls = '') => `<div class="attr"><span class="muted">${label}</span><div class="bar ${cls}"><i style="width:${v}%"></i></div><b>${v}</b></div>`;
    body.innerHTML = `
      <div class="rating-big ${legend ? 'legend' : ''}" id="cr-num">0</div>
      <div class="rating-label">${ratingLabel(r.rating)}</div>
      <div class="quote" id="cr-quote"></div>
      ${scoreBar('Quality', r.scores.q)}${scoreBar('Originality', r.scores.o, 'blue')}${scoreBar('Emotion', r.scores.e, 'red')}${scoreBar('Market heat', r.scores.d, 'green')}
      <div class="card" style="margin-top:12px"><div class="row between"><span class="muted small">Estimated value</span><span><span class="muted">${money(r.valueBefore)}</span> → <b class="${r.valueAfter >= r.valueBefore ? 'green' : 'red'}" style="font-size:18px">${money(r.valueAfter)}</b></span></div>
      ${r.priceHint ? `<div class="small gold" style="margin-top:6px">Your asking price now looks low — consider about ${money(r.priceHint)}.</div>` : ''}</div>
      <div class="modal-actions"><button class="btn" data-a="another">Another critic</button><button class="btn primary" data-a="ok">Wonderful</button></div>`;
    // count-up animation
    const num = body.querySelector('#cr-num');
    let n = 0;
    const iv = setInterval(() => { n++; num.textContent = n; if (n >= r.rating) clearInterval(iv); }, Math.max(60, 700 / r.rating));
    // typewriter quote
    const q = body.querySelector('#cr-quote');
    let i = 0;
    const text = r.text;
    const tw = setInterval(() => { i += 3; q.textContent = text.slice(0, i); if (i >= text.length) clearInterval(tw); }, 18);
    if (legend) { ui.confetti(200, true); ui.world.celebrate?.({ x: 0, y: 2, z: 0 }, 'gold', 10); }
    else if (r.rating >= 8) ui.confetti(80, true);
    body.querySelector('[data-a="ok"]').onclick = () => { clearInterval(tw); ui.closeModal(); ui.refreshSheet(); };
    body.querySelector('[data-a="another"]').onclick = () => { clearInterval(tw); ui.closeModal(); openCritic(ui, p.id); };
  }, 2100);
}
