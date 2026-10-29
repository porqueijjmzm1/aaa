// Negotiation modal: live offers, counteroffers, patience and mood.
import { esc, ICON } from './dom.js';
import { money, niceRound } from '../core/format.js';
import { ARCHETYPES, PERSONALITIES } from '../data/people.js';
import { portraitAvatar } from '../systems/paintgen.js';
import { bestRating } from '../systems/critic.js';

const MOOD = { interested: '😊', neutral: '😐', annoyed: '😒', angry: '😠', happy: '🤩' };

export function openNegotiation(ui, neg) {
  const p = neg.p, b = neg.b;
  const arch = ARCHETYPES[b.archetype] || { name: 'Buyer' };
  const pers = PERSONALITIES[b.personality];
  const look = { ...b.look, outfit: b.look.top };
  let counterVal = Math.max(neg.offer + 1, neg.asking);
  let timerStart = performance.now();
  let raf = 0;
  let closed = false;

  const m = ui.modal(`
    <div class="neg-head">
      <img class="avatar lg" src="${portraitAvatar(look, 120)}">
      <div class="grow">
        <div class="serif" style="font-size:22px;font-weight:600">${esc(b.name)}</div>
        <div class="small muted">${arch.name}${b.collectorId ? ' · Famous collector' : ''} · <span class="gold">${pers.name}</span></div>
        <div class="row" style="margin-top:6px"><span class="tiny muted">Patience</span><div class="pips" id="ng-pips"></div><span class="tiny muted" style="margin-left:8px">Interest</span><div class="bar green" style="width:70px"><i id="ng-int"></i></div></div>
      </div>
      <div class="mood" id="ng-mood"></div>
    </div>
    <div class="row" style="margin-top:12px;gap:10px"><img src="${ui.thumb(p, 140)}" style="width:84px;border-radius:6px"><div class="grow small">
      <b>${esc(p.name)}</b><div class="muted">Market estimate <b class="gold">${money(neg.estimate)}</b> · ${bestRating(p) ? `rated ${bestRating(p)}/10` : 'unreviewed'}</div>
      <div class="muted">Your asking price <b>${money(neg.asking)}</b>${p.forSale ? '' : ' <span class="chip">not for sale</span>'}</div>
      ${neg.hint ? `<div class="gold">${neg.hintLevel >= 2 ? 'Appraiser' : 'Curator'}: budget likely ${money(neg.hint.low)} – ${money(neg.hint.high)}</div>` : ''}
    </div></div>
    <div class="neg-log" id="ng-log"></div>
    <div id="ng-timer" class="bar red hidden" style="margin-bottom:8px"><i style="width:100%"></i></div>
    <div id="ng-controls"></div>`, { closable: true, onClose: () => finish() });

  function finish() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    ui.game.finishNegotiation(neg);
    ui.syncBuyerCards();
    ui.refreshSheet();
  }

  function render() {
    const log = m.querySelector('#ng-log');
    log.innerHTML = neg.history.map(h => `<div class="msg ${h.who === 'buyer' ? 'buyer' : 'you'}">${esc(h.text)}</div>`).join('');
    log.scrollTop = log.scrollHeight;
    const pips = m.querySelector('#ng-pips');
    pips.innerHTML = Array.from({ length: neg.maxPatience }, (_, i) => `<i class="${i < Math.ceil(neg.patience) ? 'on' : ''}"></i>`).join('');
    m.querySelector('#ng-int').style.width = `${Math.max(0, Math.min(100, neg.interest))}%`;
    m.querySelector('#ng-mood').textContent = MOOD[neg.mood] || '😐';
    const ctl = m.querySelector('#ng-controls');
    if (neg.status !== 'open') {
      m.querySelector('#ng-timer').classList.add('hidden');
      const sold = neg.status === 'sold';
      const ratio = neg.price / Math.max(1, neg.estimate);
      ctl.innerHTML = `<div class="card" style="text-align:center;${sold ? 'border-color:rgba(116,196,143,.5)' : ''}">
        ${sold ? `<div class="tiny muted" style="letter-spacing:.2em">SOLD</div><div class="serif gold" style="font-size:40px;font-weight:700">${money(neg.price)}</div><div class="small ${ratio >= 1 ? 'green' : 'muted'}">${Math.round(ratio * 100)}% of market estimate${ratio >= 1.25 ? ' — a superb deal!' : ratio >= 1.05 ? ' — well negotiated.' : ratio < 0.85 ? ' — generous to the buyer.' : ''}</div>`
          : neg.status === 'refused' ? `<div class="serif" style="font-size:22px">You kept the painting.</div><div class="small muted">Refusing wealthy buyers can add mystique to rare works.</div>`
          : `<div class="serif" style="font-size:22px">${esc(b.name.split(' ')[0])} walked away.</div><div class="small muted">Push less next time, or lower your asking price.</div>`}
      </div><div class="modal-actions"><button class="btn primary" data-a="done">Close</button></div>`;
      ctl.querySelector('[data-a="done"]').onclick = () => ui.closeModal();
      if (sold) { ui.audio.play(neg.price >= 5000 ? 'bigsale' : 'sale'); if (ratio >= 1.15) ui.confetti(60, true); }
      else ui.audio.play('fail');
      return;
    }
    const min = neg.offer + 1;
    const max = Math.max(neg.asking * 2, neg.offer * 2.2);
    counterVal = Math.min(Math.max(counterVal, min), max);
    const mid = niceRound((neg.offer + Math.max(neg.asking, neg.offer)) / 2);
    ctl.innerHTML = `
      <div class="offer-box"><div><div class="tiny muted">${neg.finalOffer ? 'FINAL OFFER' : 'CURRENT OFFER'}</div><div class="amt">${money(neg.offer)}</div><div class="tiny ${neg.offer >= neg.estimate ? 'green' : 'muted'}">${Math.round(neg.offer / Math.max(1, neg.estimate) * 100)}% of estimate</div></div>
        <button class="btn good" data-a="accept">${ICON.check} Accept</button></div>
      <div class="counter-row"><input type="range" min="${min}" max="${Math.round(max)}" step="${Math.max(1, niceRound(neg.estimate / 200))}" value="${counterVal}" data-a="slider"><input type="number" min="${min}" value="${counterVal}" data-a="num"></div>
      <div class="quick">
        <button class="btn small" data-v="${neg.asking}">Asking ${money(neg.asking, true)}</button>
        <button class="btn small" data-v="${niceRound(neg.asking * 0.92)}">−8%</button>
        <button class="btn small" data-v="${mid}">Meet halfway ${money(mid, true)}</button>
        <button class="btn small" data-v="${niceRound(neg.offer * 1.1)}">+10% on offer</button>
      </div>
      <div class="neg-actions">
        <button class="btn primary" data-a="counter">Counter ${money(counterVal, true)}</button>
        <button class="btn" data-a="more">Ask for more</button>
        <button class="btn" data-a="reject">Reject offer</button>
        <button class="btn bad" data-a="refuse">Refuse to sell</button>
      </div>`;
    const slider = ctl.querySelector('[data-a="slider"]'), num = ctl.querySelector('[data-a="num"]');
    const cbtn = ctl.querySelector('[data-a="counter"]');
    const setV = v => { counterVal = Math.max(min, Math.round(v)); slider.value = counterVal; num.value = counterVal; cbtn.textContent = `Counter ${money(counterVal, true)}`; };
    slider.oninput = () => setV(Number(slider.value));
    num.onchange = () => setV(Number(num.value));
    ctl.querySelectorAll('[data-v]').forEach(x => x.onclick = () => { setV(Number(x.dataset.v)); ui.audio.play('click'); });
    ctl.querySelector('[data-a="accept"]').onclick = () => act(() => neg.accept());
    cbtn.onclick = () => act(() => neg.counter(counterVal));
    ctl.querySelector('[data-a="more"]').onclick = () => act(() => neg.askMore());
    ctl.querySelector('[data-a="reject"]').onclick = () => act(() => neg.reject());
    ctl.querySelector('[data-a="refuse"]').onclick = () => act(() => neg.refuse());
    const tb = m.querySelector('#ng-timer');
    tb.classList.toggle('hidden', !neg.pers.timer);
    timerStart = performance.now();
  }

  function act(fn) {
    ui.audio.play('click');
    fn();
    render();
  }

  function tick() {
    if (closed) return;
    if (neg.status === 'open' && neg.pers.timer) {
      const left = 1 - Math.max(0, performance.now() - timerStart) / 1000 / neg.pers.timer;
      m.querySelector('#ng-timer i').style.width = `${Math.max(0, left * 100)}%`;
      if (left <= 0) { neg.timeout(); render(); }
    }
    raf = requestAnimationFrame(tick);
  }

  render();
  raf = requestAnimationFrame(tick);
}
