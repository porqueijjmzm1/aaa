// Live auction: watch your consignments sell and bid on famous works.
import { esc, ICON } from './dom.js';
import { money } from '../core/format.js';
import { STYLES } from '../data/art.js';
import { BUYER_PREMIUM } from '../systems/auction.js';

export function openAuction(ui, sessions) {
  let idx = 0;
  let timer = 0;
  let closed = false;
  const results = [];
  ui.game.pause('auction');
  const m = ui.modal(`<div class="tiny gold" style="letter-spacing:.3em;font-weight:700">EVENING AUCTION</div><h2>Lot <span id="au-n">1</span> of ${sessions.length}</h2><div id="au-body"></div>`, {
    wide: true,
    onClose: () => {
      closed = true;
      clearInterval(timer);
      // settle every remaining lot instantly
      for (let i = idx; i < sessions.length; i++) {
        const s = sessions[i];
        if (!s.done) s.simulate();
        if (!s._settled) { s._settled = true; ui.game.auctionResult(s); }
      }
      ui.game.resume('auction');
      ui.refreshSheet();
    },
  });

  function show() {
    if (closed) return;
    if (idx >= sessions.length) return summary();
    const s = sessions[idx];
    const p = s.lot;
    m.querySelector('#au-n').textContent = idx + 1;
    const body = m.querySelector('#au-body');
    body.innerHTML = `
      <div class="auction-stage">
        <img class="lot-img" src="${ui.thumb(p, 320)}">
        <div style="margin-top:10px"><b class="serif" style="font-size:20px">${esc(p.name)}</b></div>
        <div class="small muted">${esc(p.artist)}${p.year ? `, ${p.year}` : ''} · ${STYLES[p.style].name} · estimate ${money(s.value)}</div>
        <div class="small ${s.mode === 'sell' ? 'gold' : 'green'}">${s.mode === 'sell' ? `Your consignment · reserve ${money(s.reserve)}` : `Famous lot · buyer's premium ${Math.round(BUYER_PREMIUM * 100)}%`}</div>
        <div class="auction-price" id="au-price">${money(s.price)}</div>
        <div class="auction-call" id="au-call">Bidding opens at ${money(s.price)}…</div>
        ${s.mode === 'buy' ? `<div class="row" style="justify-content:center;margin-top:10px"><button class="btn primary" id="au-bid">${ICON.gavel} Bid ${money(s.nextPrice())}</button></div><div class="tiny muted" style="margin-top:4px">Cash ${money(ui.state.money, true)} — you must pay the hammer price + premium.</div>` : ''}
        <div class="bidlog" id="au-log"></div>
      </div>
      <div class="modal-actions"><button class="btn small" id="au-skip">Skip lot</button></div>`;
    const bidBtn = body.querySelector('#au-bid');
    if (bidBtn) bidBtn.onclick = () => {
      const ev = s.playerBid();
      if (ev) { ui.audio.play('bid'); onEvent(ev); }
    };
    body.querySelector('#au-skip').onclick = () => { s.simulate(); settle(s); };
    clearInterval(timer);
    timer = setInterval(() => {
      if (closed) return clearInterval(timer);
      const ev = s.step();
      if (ev) onEvent(ev);
    }, 750);
  }

  function onEvent(ev) {
    const s = sessions[idx];
    const body = m.querySelector('#au-body');
    if (!body) return;
    const price = body.querySelector('#au-price'), call = body.querySelector('#au-call'), log = body.querySelector('#au-log');
    if (ev.kind === 'bid') {
      price.textContent = money(ev.price);
      price.style.color = ev.you ? '#8fd8a8' : '';
      call.textContent = ev.you ? 'You lead the bidding!' : `${ev.who} (paddle ${ev.paddle}) bids`;
      log.insertAdjacentHTML('afterbegin', `<div>${ev.you ? '<b class="green">You</b>' : esc(ev.who)} — ${money(ev.price)}</div>`);
      ui.audio.play('bid');
      const bid = body.querySelector('#au-bid');
      if (bid) bid.innerHTML = `${ICON.gavel} Bid ${money(s.nextPrice())}`;
    } else if (ev.kind === 'call') {
      call.textContent = ['', 'Going once…', 'Going twice…', 'Last call…'][ev.n] || 'Going…';
    } else if (ev.kind === 'end') {
      settle(s);
    }
  }

  function settle(s) {
    clearInterval(timer);
    if (s._settled) return;
    s._settled = true;
    ui.audio.play('gavel');
    const r = ui.game.auctionResult(s);
    results.push(r);
    const body = m.querySelector('#au-body');
    const res = s.result;
    const call = body.querySelector('#au-call');
    if (call) call.innerHTML = `<b class="${r.good ? 'green' : r.good === false ? 'red' : ''}">${res.sold ? `SOLD to ${esc(res.winner === 'you' ? 'you' : res.winner)}!` : 'No sale.'}</b>`;
    if (res.sold && (s.mode === 'sell' || res.winner === 'you')) { ui.audio.play('bigsale'); ui.confetti(70, true); }
    const bid = body.querySelector('#au-bid');
    if (bid) bid.disabled = true;
    setTimeout(() => { idx++; show(); }, 2200);
  }

  function summary() {
    clearInterval(timer);
    const body = m.querySelector('#au-body');
    m.querySelector('h2').textContent = 'The hammer falls';
    body.innerHTML = `${results.map(r => `<div class="card small ${r.good ? 'green' : r.good === false ? 'red' : ''}">${esc(r.text)}</div>`).join('')}<div class="modal-actions"><button class="btn primary" id="au-done">Leave the auction house</button></div>`;
    body.querySelector('#au-done').onclick = () => ui.closeModal();
  }

  show();
}
