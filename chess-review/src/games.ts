// Tela "Partidas": todas as partidas sincronizadas, taxa de vitórias e gráfico de rating no tempo.
import { lang, locale, t } from "./i18n";
import { animate } from "./anim";
import { getGames, getReview, getUser, type GameRecord, type TimeClass } from "./storage";
import { isSyncing, syncGames, syncState, onSync } from "./sync";

type TcFilter = TimeClass | "all";
const L = (pt: string, en: string) => (lang() === "pt" ? pt : en);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const TC_COLOR: Record<TimeClass, string> = { rapid: "#81b64c", blitz: "#f7c045", bullet: "#ec8a54", daily: "#6f9bbd" };
const TC_ICON: Record<TimeClass, string> = { rapid: "⏱", blitz: "⚡", bullet: "•", daily: "☀" };
const PERIODS: [number, string, string][] = [[30, "30 dias", "30 days"], [90, "90 dias", "90 days"], [365, "1 ano", "1 year"], [0, "Tudo", "All"]];

let ro: ResizeObserver | null = null;
const state = { tc: "all" as TcFilter, period: 0, result: "all", search: "", shown: 50 };

function howLabel(how?: string): string {
  const m: Record<string, [string, string]> = {
    checkmated: ["Xeque-mate", "Checkmate"],
    resigned: ["Abandono", "Resignation"],
    timeout: ["Tempo", "Timeout"],
    abandoned: ["Abandonou", "Abandoned"],
    agreed: ["Acordo", "Agreement"],
    repetition: ["Repetição", "Repetition"],
    stalemate: ["Afogamento", "Stalemate"],
    insufficient: ["Material insuficiente", "Insufficient material"],
    "50move": ["Regra dos 50 lances", "50-move rule"],
    timevsinsufficient: ["Tempo × material", "Timeout vs material"],
  };
  return how && m[how] ? m[how][lang() === "pt" ? 0 : 1] : "";
}

function tcLabel(g: GameRecord): string {
  const tc = g.timeControl ?? "";
  if (tc.includes("/")) {
    const days = Math.round(Number(tc.split("/")[1]) / 86400);
    return L(`${days} dia${days > 1 ? "s" : ""}`, `${days} day${days > 1 ? "s" : ""}`);
  }
  const [base, inc] = tc.split("+").map(Number);
  if (!base) return "";
  const min = base >= 60 ? `${Math.round(base / 60)}` : `${base}s`;
  return inc ? `${min} | ${inc}` : `${min} min`;
}

function filtered(games: GameRecord[], withPeriod = true) {
  const cutoff = state.period ? Date.now() - state.period * 86_400_000 : 0;
  return games.filter((g) => (state.tc === "all" || g.timeClass === state.tc) && (!withPeriod || g.endTime >= cutoff));
}

// ---------- taxa de vitórias ----------
function winrateHtml(list: GameRecord[]) {
  const n = list.length || 1;
  const c = (r: string, color?: "w" | "b") => list.filter((g) => g.result === r && (!color || g.userColor === color)).length;
  const w = c("win"), d = c("draw"), l = c("loss");
  const pct = (x: number, tot = n) => Math.round((x / (tot || 1)) * 100);
  const byColor = (color: "w" | "b") => {
    const tot = list.filter((g) => g.userColor === color).length;
    const ww = c("win", color), dd = c("draw", color), ll = c("loss", color);
    return `<div class="wr-color"><span class="dot ${color}"></span><b>${color === "w" ? L("Brancas", "White") : L("Pretas", "Black")}</b>
      <div class="wr-bar small">${seg(ww, dd, ll, tot)}</div><span class="muted">${pct(ww, tot)}% · ${tot}</span></div>`;
  };
  const seg = (a: number, b: number, c2: number, tot: number) =>
    tot ? `<i class="w" style="width:0" data-w="${(a / tot) * 100}%"></i><i class="d" style="width:0" data-w="${(b / tot) * 100}%"></i><i class="l" style="width:0" data-w="${(c2 / tot) * 100}%"></i>` : "";
  return `
    <div class="card-title">${L("Taxa de vitórias", "Win rate")}</div>
    <div class="wr-big"><b data-count="${list.length ? pct(w) : 0}" data-suffix="%">0%</b><span class="muted">${list.length} ${L("partidas", "games")}</span></div>
    <div class="wr-bar">${seg(w, d, l, list.length)}</div>
    <div class="wr-legend">
      <span><i class="w"></i>${L("Vitórias", "Wins")} <b>${w}</b> (${pct(w)}%)</span>
      <span><i class="d"></i>${L("Empates", "Draws")} <b>${d}</b> (${pct(d)}%)</span>
      <span><i class="l"></i>${L("Derrotas", "Losses")} <b>${l}</b> (${pct(l)}%)</span>
    </div>
    ${byColor("w")}${byColor("b")}`;
}

// ---------- gráfico de rating ----------
interface Pt { t: number; r: number; g: GameRecord }

function series(list: GameRecord[]): { tc: TimeClass; pts: Pt[] }[] {
  const classes: TimeClass[] = state.tc === "all" ? ["rapid", "blitz", "bullet", "daily"] : [state.tc];
  return classes
    .map((tc) => {
      let pts = list.filter((g) => g.timeClass === tc && g.userRating).sort((a, b) => a.endTime - b.endTime).map((g) => ({ t: g.endTime, r: g.userRating, g }));
      if (pts.length > 500) {
        const k = Math.ceil(pts.length / 500);
        pts = pts.filter((_, i) => i % k === 0 || i === pts.length - 1);
      }
      return { tc, pts };
    })
    .filter((s) => s.pts.length > 0);
}

function eloHeader(list: GameRecord[]) {
  const ss = series(list);
  if (!ss.length) return "";
  return ss
    .map((s) => {
      const last = s.pts[s.pts.length - 1].r;
      const first = s.pts[0].r;
      const peak = Math.max(...s.pts.map((p) => p.r));
      const diff = last - first;
      return `<div class="elo-stat"><span class="tc-dot" style="background:${TC_COLOR[s.tc]}"></span>
        <span class="muted">${t(s.tc)}</span><b>${last}</b>
        <span class="${diff >= 0 ? "up" : "down"}">${diff >= 0 ? "▲" : "▼"} ${Math.abs(diff)}</span>
        <span class="muted small">${L("pico", "peak")} ${peak}</span></div>`;
    })
    .join("");
}

function drawElo(box: HTMLElement, list: GameRecord[], fromResize = false) {
  const ss = series(list);
  const W = Math.max(280, box.clientWidth);
  if (fromResize && box.dataset.w === String(W)) return; // mesmo tamanho: não redesenha (nem reanima)
  box.dataset.w = String(W);
  const intro = !fromResize;
  const H = 230;
  const pl = 44, pr = 12, pt = 12, pb = 26;
  if (!ss.length || ss.every((s) => s.pts.length < 2)) {
    box.innerHTML = `<p class="muted empty-chart">${L("Poucas partidas neste período para o gráfico.", "Not enough games in this period for a chart.")}</p>`;
    return;
  }
  const all = ss.flatMap((s) => s.pts);
  const t0 = Math.min(...all.map((p) => p.t)), t1 = Math.max(...all.map((p) => p.t));
  let r0 = Math.min(...all.map((p) => p.r)), r1 = Math.max(...all.map((p) => p.r));
  const padR = Math.max(20, (r1 - r0) * 0.08);
  r0 = Math.floor((r0 - padR) / 50) * 50;
  r1 = Math.ceil((r1 + padR) / 50) * 50;
  const x = (tt: number) => pl + ((tt - t0) / Math.max(1, t1 - t0)) * (W - pl - pr);
  const y = (r: number) => pt + (1 - (r - r0) / Math.max(1, r1 - r0)) * (H - pt - pb);
  const step = Math.max(50, Math.ceil((r1 - r0) / 4 / 50) * 50);
  let grid = "";
  for (let r = r0; r <= r1; r += step) grid += `<line x1="${pl}" x2="${W - pr}" y1="${y(r)}" y2="${y(r)}" class="eg"/><text x="${pl - 6}" y="${y(r) + 4}" class="el" text-anchor="end">${r}</text>`;
  for (let i = 0; i <= 3; i++) {
    const tt = t0 + ((t1 - t0) * i) / 3;
    grid += `<text x="${x(tt)}" y="${H - 6}" class="el" text-anchor="${i === 0 ? "start" : i === 3 ? "end" : "middle"}">${new Date(tt).toLocaleDateString(locale(), { day: "2-digit", month: "short", year: "2-digit" })}</text>`;
  }
  const paths = ss
    .map((s) => {
      const d = s.pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.r).toFixed(1)}`).join("");
      const area = ss.length === 1 ? `<path class="elo-area" d="${d}L${x(s.pts[s.pts.length - 1].t)},${H - pb}L${x(s.pts[0].t)},${H - pb}Z" fill="url(#eloFill)"/>` : "";
      return `${area}<path class="${intro ? "draw" : ""}" d="${d}" fill="none" stroke="${TC_COLOR[s.tc]}" stroke-width="2.4" stroke-linejoin="round"/>`;
    })
    .join("");
  const col = ss.length === 1 ? TC_COLOR[ss[0].tc] : "#81b64c";
  box.innerHTML = `<svg width="${W}" height="${H}" class="elo-svg">
    <defs><linearGradient id="eloFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    ${grid}${paths}<line id="eloCur" y1="${pt}" y2="${H - pb}" class="ecur" style="display:none"/><g id="eloDots"></g></svg>
    <div class="elo-tip hidden" id="eloTip"></div>`;
  if (intro) {
    box.classList.remove("in", "reveal");
    box.classList.add("reveal");
    animate(box.parentElement ?? box);
  } else box.classList.add("in");
  const svg = box.querySelector("svg")!;
  const tip = box.querySelector("#eloTip") as HTMLElement;
  const cur = box.querySelector("#eloCur") as SVGLineElement;
  const dots = box.querySelector("#eloDots") as SVGGElement;
  svg.onpointermove = (e) => {
    const rect = svg.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const tt = t0 + ((mx - pl) / (W - pl - pr)) * (t1 - t0);
    const near = ss.map((s) => ({ s, p: s.pts.reduce((a, b) => (Math.abs(b.t - tt) < Math.abs(a.t - tt) ? b : a)) }));
    const px = x(near[0].p.t);
    cur.setAttribute("x1", String(px));
    cur.setAttribute("x2", String(px));
    cur.style.display = "";
    dots.innerHTML = near.map(({ s, p }) => `<circle cx="${x(p.t)}" cy="${y(p.r)}" r="4.5" fill="${TC_COLOR[s.tc]}" stroke="#fff" stroke-width="2"/>`).join("");
    const g = near[0].p.g;
    tip.innerHTML = `<b>${new Date(near[0].p.t).toLocaleDateString(locale())}</b>` +
      near.map(({ s, p }) => `<div><span class="tc-dot" style="background:${TC_COLOR[s.tc]}"></span>${t(s.tc)}: <b>${p.r}</b></div>`).join("") +
      (ss.length === 1 ? `<div class="muted">${t(g.result)} vs ${esc(g.opponent)} (${g.opponentRating})</div>` : "");
    tip.classList.remove("hidden");
    tip.style.left = `${Math.min(px + 12, W - 170)}px`;
    tip.style.top = `10px`;
  };
  svg.onpointerleave = () => {
    tip.classList.add("hidden");
    cur.style.display = "none";
    dots.innerHTML = "";
  };
}

// ---------- lista ----------
function rowHtml(g: GameRecord) {
  const res = g.result === "win" ? "+" : g.result === "loss" ? "−" : "=";
  const date = new Date(g.endTime).toLocaleDateString(locale(), { day: "2-digit", month: "short", year: "numeric" });
  const fresh = g.status === "analyzed" && !!getReview(g.id);
  const acc = fresh && g.accuracy ? `<span class="acc-pill">${g.accuracy[g.userColor].toFixed(1)}</span>` : "";
  return `<a class="grow" href="#/review/${encodeURIComponent(g.id)}">
    <span class="gres ${g.result}" title="${t(g.result)}">${res}</span>
    <span class="gtc" title="${t(g.timeClass)}" style="color:${TC_COLOR[g.timeClass]}">${TC_ICON[g.timeClass]}<small>${tcLabel(g)}</small></span>
    <span class="gplayers">
      <span><span class="dot ${g.userColor}"></span>${esc(getUser())} <span class="muted">(${g.userRating})</span></span>
      <span><span class="dot ${g.userColor === "w" ? "b" : "w"}"></span>${esc(g.opponent)} <span class="muted">(${g.opponentRating})</span></span>
    </span>
    <span class="ghow"><b class="${g.result}">${t(g.result)}</b><small class="muted">${howLabel(g.how)}</small></span>
    <span class="gdate muted">${date}</span>
    <span class="gact">${fresh ? `${acc}<span class="btn small">📋 ${t("review")}</span>` : `<span class="btn small primary">⚡ ${L("Analisar", "Analyze")}</span>`}</span>
  </a>`;
}

function listHtml(games: GameRecord[]) {
  const q = state.search.trim().toLowerCase();
  const list = filtered(games, false)
    .filter((g) => (state.result === "all" || g.result === state.result) && (!q || g.opponent.toLowerCase().includes(q)))
    .sort((a, b) => b.endTime - a.endTime);
  return {
    total: list.length,
    html: list.slice(0, state.shown).map(rowHtml).join("") + (list.length > state.shown ? `<button class="btn ghost more" id="more">${L("Mostrar mais", "Show more")} (${list.length - state.shown})</button>` : ""),
  };
}

export function gamesView(v: HTMLElement) {
  const user = getUser();
  const render = () => {
    const games = getGames();
    const inPeriod = filtered(games);
    const tcs: [TcFilter, string][] = [["all", L("Todas", "All")], ["rapid", t("rapid")], ["blitz", t("blitz")], ["bullet", t("bullet")], ["daily", t("daily")]];
    const counts = (tc: TcFilter) => (tc === "all" ? games.length : games.filter((g) => g.timeClass === tc).length);
    const sync = syncState();
    const syncing = isSyncing();
    v.innerHTML = `
      <section class="profile">
        <div class="prof-head">
          <div class="prof-ava">${esc(user[0]?.toUpperCase() ?? "?")}</div>
          <div>
            <h1>${esc(user)}</h1>
            <p class="muted">${games.length} ${L("partidas", "games")} · ${games.filter((g) => g.status === "analyzed").length} ${L("analisadas", "analyzed")}</p>
          </div>
          <div class="prof-sync">
            ${syncing ? `<span class="muted"><span class="spinner"></span> ${esc(sync.message)}</span>` : `<button class="btn" id="syncBtn">⟳ ${t("syncNew")}</button>`}
          </div>
        </div>
        <div class="tabs tc-tabs">${tcs.map(([k, l]) => `<a href="javascript:void 0" data-tc="${k}" class="${state.tc === k ? "on" : ""}">${k !== "all" ? `<span style="color:${state.tc === k ? "#fff" : TC_COLOR[k as TimeClass]}">${TC_ICON[k as TimeClass]}</span> ` : ""}${l} <small>${counts(k)}</small></a>`).join("")}</div>
        <div class="prof-grid">
          <div class="pcard elo-card">
            <div class="card-title row"><span>${L("Rating ao longo do tempo", "Rating over time")}</span>
              <span class="periods">${PERIODS.map(([d, p, e]) => `<a href="javascript:void 0" data-period="${d}" class="${state.period === d ? "on" : ""}">${L(p, e)}</a>`).join("")}</span></div>
            <div class="elo-stats">${eloHeader(inPeriod)}</div>
            <div class="elo-box" id="eloBox"></div>
          </div>
          <div class="pcard wr-card reveal">${winrateHtml(inPeriod)}</div>
        </div>
        <div class="filters row">
          <input id="search" placeholder="🔎 ${L("Buscar adversário…", "Search opponent…")}" value="${esc(state.search)}"/>
          <select id="resultSel">
            ${[["all", L("Todos os resultados", "All results")], ["win", L("Vitórias", "Wins")], ["loss", L("Derrotas", "Losses")], ["draw", L("Empates", "Draws")]].map(([k, l]) => `<option value="${k}" ${state.result === k ? "selected" : ""}>${l}</option>`).join("")}
          </select>
          <span class="muted" id="listCount"></span>
        </div>
        <div class="glist" id="glist"></div>
        ${games.length === 0 && !syncing ? `<p class="muted">${L("Nenhuma partida ainda. Clique em sincronizar.", "No games yet. Click sync.")}</p>` : ""}
      </section>`;
    const box = v.querySelector("#eloBox") as HTMLElement;
    animate(v.querySelector(".prof-grid")!);
    drawElo(box, inPeriod);
    ro?.disconnect();
    ro = new ResizeObserver(() => drawElo(box, filtered(getGames()), true));
    ro.observe(box);
    renderList();
    v.querySelectorAll<HTMLElement>("[data-tc]").forEach((a) => (a.onclick = () => { state.tc = a.dataset.tc as TcFilter; state.shown = 50; render(); }));
    v.querySelectorAll<HTMLElement>("[data-period]").forEach((a) => (a.onclick = () => { state.period = Number(a.dataset.period); render(); }));
    const search = v.querySelector("#search") as HTMLInputElement;
    search.oninput = () => { state.search = search.value; state.shown = 50; renderList(); };
    (v.querySelector("#resultSel") as HTMLSelectElement).onchange = (e) => { state.result = (e.target as HTMLSelectElement).value; state.shown = 50; renderList(); };
    const sb = v.querySelector<HTMLButtonElement>("#syncBtn");
    if (sb) sb.onclick = () => { void syncGames(user).catch(() => undefined); render(); };
  };
  const renderList = () => {
    const el = v.querySelector("#glist");
    if (!el) return;
    const { html, total } = listHtml(getGames());
    el.innerHTML = html;
    v.querySelector("#listCount")!.textContent = `${total} ${L("partidas", "games")}`;
    const more = v.querySelector<HTMLButtonElement>("#more");
    if (more) more.onclick = () => { state.shown += 100; renderList(); };
  };
  render();
  // atualiza enquanto sincroniza (no máximo a cada 1,5 s)
  let last = 0;
  let timer = 0;
  const unsub = onSync(() => {
    if (!document.body.contains(v) || !v.querySelector(".profile")) return unsub();
    clearTimeout(timer);
    const wait = Math.max(0, 1500 - (Date.now() - last));
    timer = window.setTimeout(() => {
      if (!v.querySelector(".profile")) return;
      last = Date.now();
      const y = window.scrollY;
      const focused = document.activeElement?.id;
      render();
      window.scrollTo(0, y);
      if (focused === "search") (v.querySelector("#search") as HTMLInputElement)?.focus();
    }, wait);
  });
}
