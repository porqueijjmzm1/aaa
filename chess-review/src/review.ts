import { typeHtml } from "./typewriter";
// Revisão de partida lance a lance: classificação, barra de avaliação, gráfico e narração do treinador.
import { Chess } from "chess.js";
import { Board, ARROW } from "./board";
import { reviewCoach, CLASS_ORDER, className, isBad, msgToHtml, speak, stopSpeaking, figurine, type Msg } from "./coach";
import { winPct, formatScore } from "./engine";
import { t, locale } from "./i18n";
import { getGames, getReview, getPuzzles, getUser, settings, saveSettings, type GameRecord, type GameReview, type MoveClass, type Score } from "./storage";
import { analyzeNow, ensurePgn } from "./sync";
import { coachAvatar, setMood } from "./avatar";
import { clsIcon } from "./icons";
import { loadBook } from "./analyzer";
import { bookKey } from "./bookkey.mjs";
import { openingLabel } from "./explain";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NOTABLE: MoveClass[] = ["brilliant", "great", "inaccuracy", "mistake", "miss", "blunder"];

export class ReviewView {
  private board!: Board;
  private game!: GameRecord;
  private review!: GameReview;
  private fens: string[] = [];
  private book: Awaited<ReturnType<typeof loadBook>> | null = null;
  private ply = 0;
  private auto = false;
  private token = 0;
  private lastMsg: Msg = "";
  private onKey = (e: KeyboardEvent) => this.key(e);
  private destroyed = false;

  constructor(private root: HTMLElement, private gameId: string) {}

  mount() {
    void loadBook().then((b) => (this.book = b));
    const game = getGames().find((g) => g.id === this.gameId);
    if (!game) {
      this.root.innerHTML = `<p class="muted">${t("reviewNotFound")}</p>`;
      return;
    }
    this.game = game;
    const review = getReview(game.id);
    if (!review) return this.renderNeedsAnalysis();
    this.review = review;
    if (game.pgn) return this.render();
    // revisão salva mas sem os lances (economia de espaço): baixa de novo
    this.root.innerHTML = `<p class="muted"><span class="spinner"></span> ${t("loadingGame")}</p>`;
    ensurePgn(game)
      .then((g) => {
        if (this.destroyed) return;
        this.game = g;
        this.render();
      })
      .catch(() => (this.root.innerHTML = `<p class="error">${t("networkError")}</p>`));
  }

  unmount() {
    this.destroyed = true;
    this.token++;
    stopSpeaking();
    window.removeEventListener("keydown", this.onKey);
    this.board?.destroy();
  }

  private $(sel: string) {
    return this.root.querySelector(sel) as HTMLElement;
  }

  private renderNeedsAnalysis() {
    const g = this.game;
    this.root.innerHTML = `
      <section class="needs">
        <h1>${t("gameReview")}</h1>
        <p>${t("vs")} <b>${esc(g.opponent)}</b> (${g.opponentRating}) · ${new Date(g.endTime).toLocaleDateString(locale())}</p>
        <div class="needs-coach"><div class="avatar">${coachAvatar()}</div><div class="bubble"><p>${t("analyzingGame")}</p></div></div>
        <button class="btn primary big hidden" id="go">⚡ ${t("analyzeNow")}</button><div id="prog"></div>
      </section>`;
    const say = this.root.querySelector<HTMLElement>(".needs-coach .bubble p");
    if (say) typeHtml(say, say.innerHTML);
    const go = this.root.querySelector<HTMLButtonElement>("#go");
    if (!go) return;
    setMood("think");
    const start = async () => {
      go.disabled = true;
      const prog = this.$("#prog");
      try {
        this.review = await analyzeNow(g.id, (ply, total) => {
          if (!this.destroyed) prog.innerHTML = `<div class="progress"><div style="width:${Math.round((ply / total) * 100)}%"></div></div><p><span class="spinner"></span> ${t("move")} ${Math.floor(ply / 2) + 1} / ${Math.ceil(total / 2)}</p>`;
        });
        if (this.destroyed) return;
        this.game = getGames().find((x) => x.id === g.id)!;
        this.render();
      } catch {
        prog.innerHTML = `<p class="error">${t("networkError")}</p>`;
        go.disabled = false;
        go.classList.remove("hidden");
      }
    };
    go.onclick = () => void start();
    void start();
  }

  private render() {
    const g = this.game;
    const r = this.review;
    const c = new Chess();
    c.loadPgn(g.pgn);
    const hist = c.history({ verbose: true });
    this.fens = hist.length ? [hist[0].before, ...hist.map((m) => m.after)] : [c.fen()];
    const me = g.userColor;
    const opp = me === "w" ? "b" : "w";
    const user = getUser();
    const narr = settings().narration;

    this.root.innerHTML = `
      <section class="review">
        <div class="board-col">
          <div class="player top"><span class="dot ${opp}"></span><span>${esc(g.opponent)} (${g.opponentRating})</span><span class="acc">${r.acc[opp].toFixed(1)}%</span></div>
          <div class="board-row">
            <div class="evalbar ${me === "b" ? "flip" : ""}" id="evalbar"><div class="fill"></div><span></span></div>
            <div class="board-wrap" id="bw"><div id="board"></div><div class="cls-badge hidden" id="badge"></div></div>
          </div>
          <div class="player bottom"><span class="dot ${me}"></span><span>${esc(user)} (${g.userRating})</span><span class="acc">${r.acc[me].toFixed(1)}%</span></div>

        </div>
        <aside class="panel">
          <div class="coach-head"><span class="title">${t("gameReview")}</span><span class="muted">${t("coachName")}</span></div>
          ${r.op ? `<div class="opening-name">${clsIcon("book")}<span>${esc(openingLabel(r.op))}</span><small>${esc(r.op.slice(0, 3))}</small></div>` : ""}
          <div class="coach">
            <div class="avatar">${coachAvatar()}</div>
            <div class="bubble"><p id="bubble"></p></div>
            <button class="icon-btn" id="speakBtn" aria-label="Ouvir">🔊</button>
          </div>
          <div class="row narr">
            <label>${t("narration")}</label>
            <select id="narr">
              <option value="all" ${narr === "all" ? "selected" : ""}>${t("narrAll")}</option>
              <option value="errors" ${narr === "errors" ? "selected" : ""}>${t("narrErrors")}</option>
              <option value="off" ${narr === "off" ? "selected" : ""}>${t("narrOff")}</option>
            </select>
            <span id="actions"></span>
          </div>
          <div class="rv-scroll">
            <div class="graph" id="graph"></div>
            <div class="summary">${this.summaryHtml()}</div>
            <div class="moves" id="moves">${this.movesHtml()}</div>
            <div class="meta"><a href="${g.url}" target="_blank" rel="noopener">${t("viewGame")} ↗</a></div>
          </div>
          <div class="navbar">
            <button class="btn ghost" id="first" title="Home">⏮</button>
            <button class="btn ghost" id="prev" title="←">◀</button>
            <button class="btn ghost" id="auto">▶ ${t("autoPlay")}</button>
            <button class="btn ghost" id="next" title="→">▶</button>
            <button class="btn ghost" id="last" title="End">⏭</button>
            <button class="btn" id="nextErr" title="${t("nextMistake")}">⚡ <span class="lbl">${t("nextMistake")}</span></button>
          </div>
        </aside>
      </section>`;

    this.board = new Board(this.$("#board"), this.fens[0], me);
    this.drawGraph();
    this.$("#first").onclick = () => this.go(0);
    this.$("#prev").onclick = () => this.go(this.ply - 1);
    this.$("#next").onclick = () => this.go(this.ply + 1, true);
    this.$("#last").onclick = () => this.go(this.fens.length - 1);
    this.$("#auto").onclick = () => this.toggleAuto();
    this.$("#nextErr").onclick = () => this.nextMistake();
    this.$("#speakBtn").onclick = () => {
      typeHtml(this.$("#bubble"), msgToHtml(this.lastMsg));
      speak(this.lastMsg, true);
    };
    (this.$("#narr") as HTMLSelectElement).onchange = (e) => {
      saveSettings({ narration: (e.target as HTMLSelectElement).value as "all" | "errors" | "off" });
      if (settings().narration === "off") stopSpeaking();
    };
    this.$("#moves").onclick = (e) => {
      const el = (e.target as HTMLElement).closest("[data-p]") as HTMLElement | null;
      if (el) this.go(Number(el.dataset.p));
    };
    this.root.querySelectorAll<HTMLElement>(".summary [data-c]").forEach((el) => {
      el.onclick = () => this.jumpToClass(el.dataset.c as MoveClass, el.dataset.side as "w" | "b");
    });
    window.addEventListener("keydown", this.onKey);
    this.go(0);
  }

  private summaryHtml() {
    const r = this.review;
    const me = this.game.userColor;
    const opp = me === "w" ? "b" : "w";
    const count = (side: "w" | "b", c: MoveClass) => r.moves.filter((m, i) => (i % 2 === 0 ? "w" : "b") === side && m.c === c).length;
    const rows = CLASS_ORDER.filter((c) => c !== "forced" || count(me, c) + count(opp, c) > 0)
      .map(
        (c) => `<tr>
          <td class="cnt${count(me, c) ? "" : " zero"}" data-c="${c}" data-side="${me}">${count(me, c)}</td>
          <td><span class="cls-row">${clsIcon(c)} ${className(c)}</span></td>
          <td class="cnt${count(opp, c) ? "" : " zero"}" data-c="${c}" data-side="${opp}">${count(opp, c)}</td></tr>`,
      )
      .join("");
    return `<table>
      <thead><tr><th>${esc(getUser())}</th><th></th><th>${esc(this.game.opponent)}</th></tr>
      <tr class="accrow"><td>${r.acc[me].toFixed(1)}</td><td>${t("accuracy")}</td><td>${r.acc[opp].toFixed(1)}</td></tr></thead>
      <tbody>${rows}</tbody></table>`;
  }

  private movesHtml() {
    const ms = this.review.moves;
    let html = "";
    const startBlack = this.fens[0].split(" ")[1] === "b";
    const firstNum = Number(this.fens[0].split(" ")[5] ?? 1);
    for (let i = 0; i < ms.length; i++) {
      const white = startBlack ? i % 2 === 1 : i % 2 === 0;
      if (white || i === 0) html += `<span class="num">${firstNum + Math.floor((i + (startBlack ? 1 : 0)) / 2)}.${!white ? ".." : ""}</span>`;
      const m = ms[i];
      html += `<span class="mv" data-p="${i + 1}"><span title="${className(m.c)}">${clsIcon(m.c)}</span>${figurine(m.s)}</span>`;
    }
    return html;
  }

  private scoreAt(p: number): Score {
    return p === 0 ? this.review.e0 : this.review.moves[p - 1].e;
  }

  private drawGraph() {
    const ms = this.review.moves;
    const n = ms.length;
    if (!n) return;
    const W = 600;
    const H = 90;
    const x = (p: number) => (p / n) * W;
    const y = (p: number) => H - (winPct(this.scoreAt(p)) / 100) * H;
    let d = `M0,${H} `;
    for (let p = 0; p <= n; p++) d += `L${x(p).toFixed(1)},${y(p).toFixed(1)} `;
    d += `L${W},${H} Z`;
    const dots = ms
      .map((m, i) => (isBad(m.c) && m.c !== "inaccuracy" ? `<circle class="gd cls-${m.c}" cx="${x(i + 1)}" cy="${y(i + 1)}" r="4"/>` : ""))
      .join("");
    const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <rect width="${W}" height="${H}" class="g-bg"/><path d="${d}" class="g-area"/>
      <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" class="g-mid"/>${dots}
      <line id="gcur" x1="0" x2="0" y1="0" y2="${H}" class="g-cur"/></svg>`;
    const el = this.$("#graph");
    el.innerHTML = svg;
    el.onclick = (e) => {
      const rect = el.getBoundingClientRect();
      this.go(Math.round(((e.clientX - rect.left) / rect.width) * n));
    };
  }

  private key(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.tagName === "SELECT") return;
    if (e.key === "ArrowRight") this.go(this.ply + 1, true);
    else if (e.key === "ArrowLeft") this.go(this.ply - 1);
    else if (e.key === "Home") this.go(0);
    else if (e.key === "End") this.go(this.fens.length - 1);
    else if (e.key === " ") {
      e.preventDefault();
      this.toggleAuto();
    } else return;
    e.preventDefault();
  }

  private toggleAuto() {
    this.auto = !this.auto;
    this.$("#auto").innerHTML = this.auto ? `⏸ ${t("pause")}` : `▶ ${t("autoPlay")}`;
    if (this.auto) {
      if (this.ply >= this.fens.length - 1) this.go(0);
      else this.go(this.ply + 1, true);
    }
  }

  private nextMistake() {
    const me = this.game.userColor;
    const ms = this.review.moves;
    for (let i = this.ply; i < ms.length; i++) {
      if ((i % 2 === 0 ? "w" : "b") === me && isBad(ms[i].c)) return this.go(i + 1);
    }
    for (let i = 0; i < this.ply; i++) {
      if ((i % 2 === 0 ? "w" : "b") === me && isBad(ms[i].c)) return this.go(i + 1);
    }
  }

  private jumpToClass(c: MoveClass, side: "w" | "b") {
    const ms = this.review.moves;
    const idx = [...ms.keys()].filter((i) => (i % 2 === 0 ? "w" : "b") === side && ms[i].c === c);
    if (!idx.length) return;
    const next = idx.find((i) => i + 1 > this.ply) ?? idx[0];
    this.go(next + 1);
  }

  async go(p: number, animate = false) {
    if (!this.board || p < 0 || p > this.fens.length - 1) {
      if (p > this.fens.length - 1 && this.auto) this.toggleAuto();
      return;
    }
    const my = ++this.token;
    const forward = animate && p === this.ply + 1;
    this.ply = p;
    const orientation = this.game.userColor;
    if (forward) {
      try {
        await this.board.playMove(this.review.moves[p - 1].u);
      } catch {
        await this.board.setPosition(this.fens[p], orientation);
      }
    } else await this.board.setPosition(this.fens[p], orientation);
    if (my !== this.token) return;
    this.decorate();
    this.narrate(my);
  }

  private decorate() {
    const p = this.ply;
    const bar = this.$("#evalbar");
    const sc = this.scoreAt(p);
    (bar.querySelector(".fill") as HTMLElement).style.height = `${winPct(sc)}%`;
    bar.querySelector("span")!.textContent = formatScore(sc).replace("+", "");
    bar.classList.toggle("black-adv", winPct(sc) < 50);

    this.root.querySelectorAll(".mv.on").forEach((e) => e.classList.remove("on"));
    const cur = this.root.querySelector(`.mv[data-p="${p}"]`);
    cur?.classList.add("on");
    const list = this.$("#moves");
    if (cur instanceof HTMLElement) {
      // rola só a lista de lances, não a página
      const top = cur.offsetTop - list.offsetTop;
      if (top < list.scrollTop || top > list.scrollTop + list.clientHeight - 30) list.scrollTop = top - list.clientHeight / 2;
    } else if (p === 0) list.scrollTop = 0;
    const gc = this.root.querySelector("#gcur");
    if (gc) {
      const x = (p / Math.max(1, this.review.moves.length)) * 600;
      gc.setAttribute("x1", String(x));
      gc.setAttribute("x2", String(x));
    }

    const badge = this.$("#badge");
    this.board.clear();
    const actions = this.$("#actions");
    actions.innerHTML = "";
    if (p === 0) {
      badge.classList.add("hidden");
      return;
    }
    const m = this.review.moves[p - 1];
    const mark = { class: `marker-c-${m.c}`, slice: "markerSquare" };
    this.board.mark(m.u.slice(0, 2), mark);
    this.board.mark(m.u.slice(2, 4), mark);
    if (m.b && !["best", "book", "forced", "brilliant", "great"].includes(m.c)) this.board.arrow(m.b, ARROW.success);
    if (isBad(m.c) && m.r?.[0]) this.board.arrow(m.r[0], ARROW.danger);

    // selo da classificação no canto da casa de destino
    const sq = m.u.slice(2, 4);
    const file = sq.charCodeAt(0) - 97;
    const rank = Number(sq[1]) - 1;
    const white = this.game.userColor === "w";
    const col = white ? file : 7 - file;
    const row = white ? 7 - rank : rank;
    badge.className = "cls-badge";
    badge.innerHTML = clsIcon(m.c);
    badge.style.left = `calc(${(col + 1) * 12.5}% - 21px)`;
    badge.style.top = `calc(${row * 12.5}% - 11px)`;

    const isUser = ((p - 1) % 2 === 0 ? "w" : "b") === this.game.userColor;
    const puzzle = isUser && isBad(m.c) ? getPuzzles().find((z) => z.id === `${this.game.id}#${p - 1}`) : undefined;
    if (puzzle) actions.innerHTML = `<a class="btn small primary" href="#/train/${encodeURIComponent(puzzle.id)}">🎯 ${t("trainThis")}</a>`;
  }

  private narrate(my: number) {
    const p = this.ply;
    let msg: Msg;
    let notable = true;
    if (p === 0) msg = reviewCoach.intro(this.game, this.review);
    else {
      const m = this.review.moves[p - 1];
      const isUser = ((p - 1) % 2 === 0 ? "w" : "b") === this.game.userColor;
      const key = bookKey(this.fens[p]);
      const opening = m.c === "book" && this.book && key in this.book.ends ? this.book.names[this.book.ends[key]] : undefined;
      msg = reviewCoach.move(m, this.fens[p - 1], p - 1, isUser, this.game.opponent, { prev: this.review.moves[p - 2], opening });
      notable = NOTABLE.includes(m.c) || m.s.includes("#");
      const b = this.$("#bubble");
      b.parentElement!.className = `bubble ${isBad(m.c) ? "bad" : m.c === "brilliant" || m.c === "great" ? "good" : ""}`;
    }
    if (p === 0) this.$("#bubble").parentElement!.className = "bubble";
    this.lastMsg = msg;
    typeHtml(this.$("#bubble"), msgToHtml(msg));
    if (p === 0) setMood("neutral");
    else {
      const c = this.review.moves[p - 1].c;
      const mine = ((p - 1) % 2 === 0 ? "w" : "b") === this.game.userColor;
      if (c === "brilliant" || c === "great") setMood("wow");
      else if (isBad(c)) setMood(mine ? "sad" : "happy");
      else if (c === "best" || c === "excellent") setMood("happy");
      else setMood("neutral");
    }

    const mode = settings().narration;
    const shouldSpeak = settings().voice && (mode === "all" || (mode === "errors" && (notable || p === 0)));
    const advance = async (delay: number) => {
      await sleep(delay);
      if (this.auto && my === this.token && !this.destroyed) void this.go(this.ply + 1, true);
    };
    if (shouldSpeak) speak(msg, false, () => void advance(500));
    else {
      stopSpeaking();
      if (this.auto) void advance(notable ? 2200 : 1000);
    }
  }
}
