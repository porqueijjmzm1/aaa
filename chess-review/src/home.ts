import { typeHtml, typeText } from "./typewriter";
// Página inicial: apresentação (sem usuário) e painel (com usuário).
import { lang, locale, t } from "./i18n";
import { getGames, getPuzzles, getStats, getUser, getLastSync, getReview, setUser, type GameRecord, type TimeClass, type MoveClass } from "./storage";
import { syncGames, syncState, onSync, type SyncState } from "./sync";
import { lastFetch } from "./chesscom";
import { checkUser, UserNotFoundError } from "./chesscom";
import { isDone } from "./srs";
import { speak } from "./coach";
import { coachAvatar, setMood } from "./avatar";
import { clsIcon } from "./icons";
import { cloudAvailable } from "./cloud";
import { animate } from "./anim";
import { Board } from "./board";
import { bindRangeControl, getRange, inRange, rangeBounds, rangeControlHtml, rangeLabel } from "./range";

const L = (pt: string, en: string) => (lang() === "pt" ? pt : en);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const TC_COLOR: Record<TimeClass, string> = { rapid: "#81b64c", blitz: "#f7c045", bullet: "#ec8a54", daily: "#6f9bbd" };
const TC_ICON: Record<TimeClass, string> = { rapid: "⏱", blitz: "⚡", bullet: "•", daily: "☀" };

// ============================================================ apresentação
const DEMO: { san: string; uci: string; c: MoveClass; say?: [string, string] }[] = [
  { san: "e4", uci: "e2e4", c: "book", say: ["e4: ocupa o centro. Lance de teoria.", "e4: takes the center. Book move."] },
  { san: "e5", uci: "e7e5", c: "book" },
  { san: "Nf3", uci: "g1f3", c: "book", say: ["♘f3: desenvolve o cavalo e ataca e5.", "♘f3: develops and hits e5."] },
  { san: "d6", uci: "d7d6", c: "book" },
  { san: "Bc4", uci: "f1c4", c: "book", say: ["♗c4 mira f7, o ponto fraco do rei.", "♗c4 eyes f7, the weak spot."] },
  { san: "Bg4", uci: "c8g4", c: "inaccuracy", say: ["♗g4 crava o cavalo… mas é uma imprecisão!", "♗g4 pins the knight… but it's an inaccuracy!"] },
  { san: "Nc3", uci: "b1c3", c: "best" },
  { san: "g6", uci: "g7g6", c: "mistake", say: ["g6? Erro: perde tempo na abertura.", "g6? A mistake: wastes time."] },
  { san: "Nxe5", uci: "f3e5", c: "brilliant", say: ["Brilhante! ♘xe5 sacrifica a dama!", "Brilliant! ♘xe5 sacrifices the queen!"] },
  { san: "Bxd1", uci: "g4d1", c: "blunder", say: ["Capivarada! Pegar a dama leva a mate.", "Blunder! Taking the queen allows mate."] },
  { san: "Bxf7+", uci: "c4f7", c: "best" },
  { san: "Ke7", uci: "e8e7", c: "forced" },
  { san: "Nd5#", uci: "c3d5", c: "best", say: ["♘d5#, xeque-mate! O famoso Mate de Légal.", "♘d5#, checkmate! Légal's mate."] },
];

async function runDemo(root: HTMLElement) {
  const el = root.querySelector<HTMLElement>("#demoBoard");
  if (!el) return;
  const board = new Board(el);
  const badge = root.querySelector<HTMLElement>("#demoBadge")!;
  const say = root.querySelector<HTMLElement>("#demoSay")!;
  const evalFill = root.querySelector<HTMLElement>("#demoEval")!;
  const evals = [52, 50, 54, 52, 56, 58, 60, 70, 75, 99, 99, 100, 100];
  const alive = () => el.isConnected;
  await sleep(900);
  while (alive()) {
    await board.setPosition("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    badge.className = "cls-badge hidden";
    evalFill.style.height = "50%";
    for (let i = 0; i < DEMO.length && alive(); i++) {
      const m = DEMO[i];
      await board.playMove(m.uci);
      const sq = m.uci.slice(2, 4);
      const col = sq.charCodeAt(0) - 97;
      const row = 8 - Number(sq[1]);
      badge.innerHTML = clsIcon(m.c);
      badge.style.left = `calc(${(col + 1) * 12.5}% - 18px)`;
      badge.style.top = `calc(${row * 12.5}% - 10px)`;
      badge.className = "cls-badge pop";
      evalFill.style.height = `${evals[i]}%`;
      if (m.say) {
        say.classList.remove("show");
        await sleep(60);
        typeText(say, L(...m.say));
        say.classList.add("show");
        setMood(m.c === "brilliant" ? "wow" : m.c === "blunder" || m.c === "mistake" ? "sad" : "happy");
      }
      await sleep(m.say ? 1900 : 900);
    }
    await sleep(2600);
  }
  board.destroy();
}

const FEATURES = (): [string, string, string][] => [
  ["🔍", L("Revisão lance a lance", "Move-by-move review"), L("Brilhante, melhor, imprecisão, capivarada… cada lance classificado como no Chess.com, com precisão e gráfico de avaliação.", "Brilliant, best, inaccuracy, blunder… every move classified Chess.com-style, with accuracy and an eval graph.")],
  ["🗣", L("Treinador que fala", "A coach that talks"), L("O Léo explica cada lance em voz alta, em português: desenvolvimento, cravadas, garfos, ameaças de mate.", "Leo explains every move out loud: development, pins, forks, mate threats.")],
  ["♾", L("Treino com seus erros", "Train your own mistakes"), L("Cada erro vira um exercício. Acertou sem ajuda? Ele sai da fila. Errou? Volta até você aprender.", "Every mistake becomes a puzzle. Solved it? It leaves the queue. Missed? It comes back.")],
  ["📈", L("Suas estatísticas", "Your stats"), L("Todas as partidas, taxa de vitórias por cor e gráfico de rating ao longo do tempo.", "Every game, win rate by color and your rating over time.")],
  ["♟", L("Stockfish no navegador", "Stockfish in your browser"), L("A análise roda no seu aparelho com o Stockfish 18. Sem esperar fila, sem limite.", "Analysis runs on your device with Stockfish 18. No queues, no limits.")],
  ["☁", L("Conta opcional", "Optional account"), L("Entre com Google ou e-mail para levar seu progresso para qualquer aparelho.", "Sign in with Google or email to take your progress anywhere.")],
];

function landing(v: HTMLElement) {
  const classes: MoveClass[] = ["brilliant", "great", "best", "excellent", "good", "book", "inaccuracy", "mistake", "miss", "blunder"];
  const names: Record<string, [string, string]> = {
    brilliant: ["Brilhante", "Brilliant"], great: ["Ótimo", "Great"], best: ["Melhor", "Best"], excellent: ["Excelente", "Excellent"], good: ["Bom", "Good"],
    book: ["Teoria", "Book"], inaccuracy: ["Imprecisão", "Inaccuracy"], mistake: ["Erro", "Mistake"], miss: ["Vitória perdida", "Miss"], blunder: ["Capivarada", "Blunder"],
  };
  v.innerHTML = `
    <section class="land">
      <div class="land-hero">
        <div class="land-copy">
          <span class="pill reveal">♞ ${L("Grátis · sem cadastro · em português", "Free · no sign-up · in Portuguese")}</span>
          <h1 class="reveal">${L("Transforme seus <em>erros</em><br/>em <em>vitórias</em>.", "Turn your <em>mistakes</em><br/>into <em>wins</em>.")}</h1>
          <p class="lead reveal">${L("Digite seu usuário do Chess.com. A gente analisa suas partidas com o Stockfish, o treinador Léo explica cada lance e seus erros viram exercícios até você nunca mais repeti-los.", "Type your Chess.com username. We analyze your games with Stockfish, coach Leo explains every move and your mistakes become puzzles until you never repeat them.")}</p>
          <form id="userForm" class="land-form reveal">
            <div class="land-input">
              <span class="at">♟</span>
              <input id="u" autocomplete="off" spellcheck="false" placeholder="${L("seu usuário do Chess.com", "your Chess.com username")}" required />
              <button class="btn primary big" type="submit">${L("Analisar minhas partidas", "Analyze my games")} →</button>
            </div>
            <p class="error" id="err"></p>
          </form>
          ${cloudAvailable() ? `<p class="muted have-acc reveal">${L("Já tem conta?", "Have an account?")} <a href="#/account">${L("Entre para recuperar seu progresso", "Sign in to restore your progress")}</a></p>` : ""}
          <div class="land-trust reveal">
            <span><b data-count="11">0</b> ${L("classificações de lance", "move classes")}</span>
            <span><b>SF 18</b> ${L("no seu navegador", "in your browser")}</span>
            <span><b>∞</b> ${L("revisões", "reviews")}</span>
          </div>
        </div>
        <div class="land-demo reveal">
          <div class="demo-card">
            <div class="demo-top"><span class="dot b"></span> Rival (1450) <span class="tag">${L("Exemplo", "Example")}</span></div>
            <div class="demo-row">
              <div class="demo-eval"><div id="demoEval"></div></div>
              <div class="demo-board-wrap board-wrap"><div id="demoBoard"></div><div id="demoBadge" class="cls-badge hidden"></div></div>
            </div>
            <div class="demo-bottom"><span class="dot w"></span> ${L("Você", "You")} (1500)</div>
          </div>
          <div class="demo-coach">
            <div class="avatar">${coachAvatar()}</div>
            <p id="demoSay" class="demo-say">${L("Vamos rever esta partida juntos!", "Let's review this game together!")}</p>
          </div>
        </div>
      </div>

      <div class="land-classes reveal">
        ${classes.map((c, i) => `<div class="lc" style="--i:${i}">${clsIcon(c)}<span>${L(...names[c])}</span></div>`).join("")}
      </div>

      <h2 class="land-h2 reveal">${L("Tudo o que você precisa para evoluir", "Everything you need to improve")}</h2>
      <div class="land-features">
        ${FEATURES().map(([ic, h, p], i) => `<div class="feat reveal" data-delay="${i % 3}"><span class="feat-ic">${ic}</span><h3>${h}</h3><p>${p}</p></div>`).join("")}
      </div>

      <h2 class="land-h2 reveal">${L("Como funciona", "How it works")}</h2>
      <div class="land-steps">
        ${[
          [L("Digite seu usuário", "Type your username"), L("Sem colar PGN: buscamos todas as suas partidas do Chess.com.", "No PGN pasting: we fetch all your Chess.com games.")],
          [L("Escolha uma partida", "Pick a game"), L("Clique para analisar. O Léo narra lance por lance.", "Click to analyze. Leo narrates move by move.")],
          [L("Treine seus erros", "Train your mistakes"), L("Cada erro vira um exercício na sua fila infinita.", "Each mistake becomes a puzzle in your endless queue.")],
        ]
          .map(([h, p], i) => `<div class="step reveal" data-delay="${i}"><span class="step-n">${i + 1}</span><h3>${h}</h3><p>${p}</p></div>`)
          .join('<div class="step-arrow reveal">→</div>')}
      </div>

      <div class="land-cta reveal">
        <div class="avatar">${coachAvatar()}</div>
        <div><h2>${L("Pronto para parar de repetir os mesmos erros?", "Ready to stop repeating the same mistakes?")}</h2>
        <p class="muted">${L("Leva 10 segundos para começar.", "It takes 10 seconds to start.")}</p></div>
        <a class="btn primary big" href="#/" id="ctaTop">${L("Começar agora", "Start now")} ↑</a>
      </div>
    </section>`;

  const form = v.querySelector("#userForm") as HTMLFormElement;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const input = (v.querySelector("#u") as HTMLInputElement).value.trim();
    const err = v.querySelector("#err")!;
    const btn = form.querySelector("button")!;
    if (!input) return;
    btn.disabled = true;
    btn.classList.add("loading");
    err.textContent = "";
    try {
      const name = await checkUser(input);
      setUser(name || input);
      speak(t("fetchingArchives", { user: name || input }));
      void syncGames(getUser()).catch(() => undefined);
      location.hash = "#/games";
    } catch (e2) {
      err.textContent = e2 instanceof UserNotFoundError ? t("userNotFound") : t("networkError");
      btn.disabled = false;
      btn.classList.remove("loading");
    }
  };
  v.querySelector<HTMLAnchorElement>("#ctaTop")!.onclick = (e) => {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => v.querySelector<HTMLInputElement>("#u")?.focus(), 400);
  };
  animate(v);
  void runDemo(v);
}

// ============================================================ painel
function ratingSeries(games: GameRecord[]) {
  const counts = new Map<TimeClass, number>();
  for (const g of games) if (g.userRating) counts.set(g.timeClass, (counts.get(g.timeClass) ?? 0) + 1);
  const tc = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!tc) return null;
  const pts = games.filter((g) => g.timeClass === tc && g.userRating).sort((a, b) => a.endTime - b.endTime).map((g) => ({ t: g.endTime, r: g.userRating }));
  return { tc, pts: pts.slice(-80) };
}

function sparkline(pts: { t: number; r: number }[], color: string) {
  if (pts.length < 2) return `<p class="muted small">${L("Jogue mais partidas para ver o gráfico.", "Play more games to see the chart.")}</p>`;
  const W = 560, H = 150, P = 8;
  const rs = pts.map((p) => p.r);
  const min = Math.min(...rs), max = Math.max(...rs);
  const span = Math.max(20, max - min);
  const x = (i: number) => P + (i / (pts.length - 1)) * (W - 2 * P);
  const y = (r: number) => H - P - ((r - min) / span) * (H - 2 * P);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.r).toFixed(1)}`).join(" ");
  const area = `${d} L${x(pts.length - 1).toFixed(1)},${H} L${x(0).toFixed(1)},${H} Z`;
  const peakI = rs.indexOf(max);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <defs><linearGradient id="sg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <path class="spark-area" d="${area}" fill="url(#sg)"/>
    <path class="draw" d="${d}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <circle class="spark-peak" cx="${x(peakI)}" cy="${y(max)}" r="4" fill="${color}"/>
  </svg>
  <div class="spark-axis"><span>${min}</span><span>${L("pico", "peak")} <b>${max}</b></span></div>`;
}

function donut(w: number, d: number, l: number) {
  const tot = w + d + l || 1;
  const r = 42;
  const seg = (val: number, offset: number, cls: string) =>
    `<circle class="${cls}" r="${r}" cx="50" cy="50" data-p="${val / tot}" style="transform: rotate(${-90 + (offset / tot) * 360}deg)"/>`;
  return `<svg class="donut" viewBox="0 0 100 100">
    <circle class="track" r="${r}" cx="50" cy="50"/>
    ${seg(w, 0, "w")}${seg(d, w, "d")}${seg(l, w + d, "l")}
  </svg>`;
}

function ring(p: number) {
  return `<svg class="ring" viewBox="0 0 120 120"><circle class="track" r="52" cx="60" cy="60"/><circle class="bar" r="52" cx="60" cy="60" data-p="${Math.max(0, Math.min(1, p))}"/></svg>`;
}

function coachLine(pending: number, last?: GameRecord) {
  if (last && last.status !== "analyzed")
    return L(`Sua última partida foi uma ${last.result === "win" ? "vitória" : last.result === "loss" ? "derrota" : "partida empatada"}. Bora ver onde dava para melhorar?`, `Your last game was a ${last.result}. Want to see what could be better?`);
  if (pending) return L(`Você tem <b>${pending}</b> ${pending === 1 ? "erro esperando" : "erros esperando"} para virar acerto. Vamos treinar?`, `You have <b>${pending}</b> mistake${pending === 1 ? "" : "s"} waiting to be fixed. Let's train!`);
  return L("Tudo em dia! Analise mais partidas para eu encontrar novos exercícios para você.", "All caught up! Analyze more games so I can find new puzzles for you.");
}

function recentRow(g: GameRecord) {
  const res = g.result === "win" ? "+" : g.result === "loss" ? "−" : "=";
  const acc = g.status === "analyzed" && getReview(g.id) && g.accuracy ? `<span class="acc-pill">${g.accuracy[g.userColor].toFixed(1)}</span>` : `<span class="go">⚡</span>`;
  const date = new Date(g.endTime).toLocaleDateString(locale(), { day: "2-digit", month: "short" });
  return `<a class="rrow" href="#/review/${encodeURIComponent(g.id)}">
    <span class="gres ${g.result}">${res}</span>
    <span class="rr-tc" style="color:${TC_COLOR[g.timeClass]}">${TC_ICON[g.timeClass]}</span>
    <span class="rr-opp"><b>${esc(g.opponent)}</b> <span class="muted">(${g.opponentRating})</span></span>
    <span class="muted rr-date">${date}</span>${acc}</a>`;
}

function dashboard(v: HTMLElement) {
  const user = getUser();
  const puzzles = getPuzzles();
  const games = [...getGames()].sort((a, b) => b.endTime - a.endTime);
  const st = getStats();
  const done = puzzles.filter(isDone).length;
  const pending = puzzles.length - done;
  const last = games[0];
  // estatísticas só do período escolhido (ex.: "começar a contar agora")
  const range = getRange();
  const ranged = games.filter((g) => inRange(g.endTime, range));
  const w = ranged.filter((g) => g.result === "win").length;
  const d = ranged.filter((g) => g.result === "draw").length;
  const l = ranged.filter((g) => g.result === "loss").length;
  const wr = ranged.length ? Math.round((w / ranged.length) * 100) : 0;
  const rsAll = ratingSeries(games);
  const cur = rsAll ? rsAll.pts[rsAll.pts.length - 1].r : 0;
  let rs = rsAll;
  let delta = 0;
  if (rsAll) {
    const { from } = rangeBounds(range);
    const allPts = games.filter((g) => g.timeClass === rsAll.tc && g.userRating).sort((a, b) => a.endTime - b.endTime).map((g) => ({ t: g.endTime, r: g.userRating }));
    const before = allPts.filter((p) => p.t < from).pop(); // rating de quando começou o período
    const inside = allPts.filter((p) => inRange(p.t, range));
    const pts = [...(before && range.mode !== "all" ? [before] : []), ...inside].slice(-80);
    rs = { tc: rsAll.tc, pts };
    const base = pts[0]?.r ?? cur;
    delta = pts.length ? pts[pts.length - 1].r - base : 0;
  }
  const analyzed = ranged.filter((g) => g.status === "analyzed").length;
  const emptyRange = range.mode !== "all" && !ranged.length;
  const sev = (s: string) => puzzles.filter((p) => p.severity === s).length;
  const phase = (s: string) => puzzles.filter((p) => p.phase === s).length;
  const pct = (n: number) => `${puzzles.length ? (n / puzzles.length) * 100 : 0}%`;
  const hour = new Date().getHours();
  const hello = hour < 12 ? L("Bom dia", "Good morning") : hour < 18 ? L("Boa tarde", "Good afternoon") : L("Boa noite", "Good evening");

  v.innerHTML = `
    <section class="dash2">
      <div class="d-hero reveal">
        <div class="d-hero-coach"><div class="avatar">${coachAvatar("big")}</div></div>
        <div class="d-hero-body">
          <p class="d-hello">${hello},</p>
          <h1>${esc(user)} <span class="wave">👋</span></h1>
          <div class="d-bubble">${coachLine(pending, last)}</div>
          <div class="d-actions">
            <a class="btn primary big" href="#/train">🎯 ${pending ? L(`Treinar agora (${pending})`, `Train now (${pending})`) : L("Treinar", "Train")}</a>
            ${last ? `<a class="btn big" href="#/review/${encodeURIComponent(last.id)}">📋 ${t("reviewLast")}</a>` : ""}
            <a class="btn big ghost" href="#/games">♟ ${t("allGames")}</a>
          </div>
        </div>
        <div class="d-sync" id="homeProgress"></div>
      </div>

      <div class="d-statsbar">
        <h2>${L("Estatísticas", "Stats")}</h2>
        ${rangeControlHtml()}
      </div>
      ${emptyRange ? `<div class="d-range-empty reveal">⏱ ${range.mode === "since" ? L("Contando do zero! Jogue partidas no Chess.com e clique em <b>Buscar novas partidas</b>: só elas vão entrar nas estatísticas.", "Counting from zero! Play on Chess.com and click <b>Fetch new games</b>: only those will count.") : L("Nenhuma partida neste período.", "No games in this period.")}</div>` : ""}
      <div class="d-tiles">
        <div class="tile reveal"><span class="tile-ic">♟</span><b data-count="${ranged.length}">0</b><span>${L("partidas", "games")}</span><small class="muted">${analyzed} ${L("analisadas", "analyzed")}</small></div>
        <div class="tile reveal"><span class="tile-ic">🏆</span><b data-count="${wr}" data-suffix="%">0%</b><span>${L("taxa de vitórias", "win rate")}</span><small class="muted">${w}V · ${d}E · ${l}D</small></div>
        <div class="tile reveal"><span class="tile-ic" style="color:${rs ? TC_COLOR[rs.tc] : ""}">${rs ? TC_ICON[rs.tc] : "📈"}</span><b data-count="${cur}" data-from="${Math.max(0, cur - 120)}">0</b><span>${L("rating", "rating")} ${rs ? t(rs.tc).toLowerCase() : ""}</span><small class="${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)} <span class="muted">${range.mode === "all" ? "" : L("no período", "in period")}</span></small></div>
        <div class="tile reveal"><span class="tile-ic">🔥</span><b data-count="${st.streak}">0</b><span>${L("sequência de acertos", "solve streak")}</span><small class="muted">${L("recorde", "best")} ${st.bestStreak}</small></div>
      </div>

      <div class="d-grid">
        <div class="dcard reveal d-train">
          <div class="dcard-h"><h3>🎯 ${L("Seu treino", "Your training")}</h3><a href="#/puzzles" class="small">${L("ver todos", "see all")} →</a></div>
          <div class="ring-wrap">
            ${ring(puzzles.length ? done / puzzles.length : 0)}
            <div class="ring-c"><b data-count="${puzzles.length ? Math.round((done / puzzles.length) * 100) : 0}" data-suffix="%">0%</b><span>${L("resolvidos", "solved")}</span></div>
          </div>
          <div class="d-train-nums">
            <div><b data-count="${pending}">0</b><span>${L("a resolver", "to solve")}</span></div>
            <div><b data-count="${done}">0</b><span>${L("resolvidos", "solved")}</span></div>
            <div><b data-count="${st.solvedToday}">0</b><span>${L("hoje", "today")}</span></div>
          </div>
          <a class="btn primary" href="#/train">${pending ? L("Continuar treino", "Keep training") : L("Analisar partidas", "Analyze games")} →</a>
        </div>

        <div class="dcard reveal d-rating">
          <div class="dcard-h"><h3>📈 ${L("Rating", "Rating")} ${rs ? `<span class="muted small">${t(rs.tc)}</span>` : ""}</h3><a href="#/games" class="small">${L("detalhes", "details")} →</a></div>
          <div class="d-rating-now"><b data-count="${cur}" data-from="${Math.max(0, cur - 120)}">0</b><span class="${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)}</span></div>
          ${rs ? sparkline(rs.pts, TC_COLOR[rs.tc]) : ""}
          <span class="muted small">${rangeLabel(range)}</span>
        </div>

        <div class="dcard reveal d-results">
          <div class="dcard-h"><h3>🏆 ${L("Resultados", "Results")}</h3><span class="muted small">${rangeLabel(range)}</span></div>
          <div class="donut-wrap">${donut(w, d, l)}<div class="donut-c"><b data-count="${wr}" data-suffix="%">0%</b><span>${L("vitórias", "wins")}</span></div></div>
          <div class="legend">
            <span><i class="w"></i>${L("Vitórias", "Wins")} <b>${w}</b></span>
            <span><i class="d"></i>${L("Empates", "Draws")} <b>${d}</b></span>
            <span><i class="l"></i>${L("Derrotas", "Losses")} <b>${l}</b></span>
          </div>
        </div>

        <div class="dcard reveal d-recent">
          <div class="dcard-h"><h3>♟ ${L("Partidas recentes", "Recent games")}</h3><a href="#/games" class="small">${L("todas", "all")} →</a></div>
          <div class="rlist">${games.slice(0, 6).map(recentRow).join("") || `<p class="muted">${L("Nenhuma partida ainda.", "No games yet.")}</p>`}</div>
        </div>

        <div class="dcard reveal d-errors">
          <div class="dcard-h"><h3>🧩 ${L("Seus erros", "Your mistakes")}</h3><span class="muted small">${puzzles.length} ${L("no total", "total")}</span></div>
          ${puzzles.length ? `
          <div class="ebars">
            ${[["blunder", sev("blunder")], ["mistake", sev("mistake")], ["inaccuracy", sev("inaccuracy")]].map(([c, n]) => `<div class="ebar"><span class="ebar-l">${clsIcon(c as MoveClass)} ${t(c as "blunder")}</span><div class="ebar-t"><i class="${c}" data-w="${pct(n as number)}"></i></div><b data-count="${n}">0</b></div>`).join("")}
          </div>
          <div class="ephase">
            ${[["opening", L("Abertura", "Opening")], ["middlegame", L("Meio-jogo", "Middlegame")], ["endgame", L("Final", "Endgame")]].map(([k, lbl]) => `<div><b data-count="${phase(k)}">0</b><span>${lbl}</span><div class="ebar-t"><i class="ph" data-w="${pct(phase(k))}"></i></div></div>`).join("")}
          </div>` : `<p class="muted">${L("Analise uma partida para descobrir seus erros.", "Analyze a game to find your mistakes.")}</p>`}
        </div>
      </div>
    </section>`;
  renderHomeProgress(syncState());
  bindRangeControl(v, () => dashboard(v));
  animate(v);
  const bubble = v.querySelector<HTMLElement>(".d-bubble");
  if (bubble) typeHtml(bubble, bubble.innerHTML);
}

const fmtWhen = (t: number) => new Date(t).toLocaleString(locale(), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export function renderHomeProgress(s: SyncState) {
  const el = document.getElementById("homeProgress");
  if (!el) return;
  const active = s.phase === "fetching" || s.phase === "analyzing";
  const last = getLastSync();
  const newest = getGames().reduce((m, g) => Math.max(m, g.endTime), 0);
  el.innerHTML = active
    ? `<span class="spinner"></span> <span>${esc(s.message)}</span>`
    : `<span class="muted">${last ? `${L("Atualizado", "Updated")} ${fmtWhen(last)}` : ""}${newest ? ` · ${L("última partida", "last game")} ${fmtWhen(newest)}` : ""}${s.phase === "done" || s.phase === "error" ? ` · ${esc(s.message)}` : ""}${
         lastFetch.at
           ? `<br><small>${L("Chess.com", "Chess.com")} (${esc(lastFetch.user)}, ${lastFetch.month}): ${lastFetch.total} ${L("partidas no mês", "games this month")}${
               lastFetch.newest ? `, ${L("a mais recente em", "newest")} ${fmtWhen(lastFetch.newest)}` : ""
             }${lastFetch.skipped ? ` · ${lastFetch.skipped} ${L("de variantes (ignoradas)", "variant games (skipped)")}` : ""}</small>`
           : ""
       }</span>
       <button class="btn small" id="syncBtn">⟳ ${t("syncNew")}</button>`;
  const sb = el.querySelector<HTMLButtonElement>("#syncBtn");
  if (sb) sb.onclick = () => void syncGames(getUser()).catch(() => undefined);
}

let lastPhase = "";
onSync((s) => {
  if (!document.getElementById("homeProgress")) return;
  if (s.phase === "done" && lastPhase !== "done") {
    const v = document.getElementById("view");
    if (v && (location.hash === "" || location.hash === "#/")) dashboard(v);
  } else renderHomeProgress(s);
  lastPhase = s.phase;
});

export function homeView(v: HTMLElement) {
  if (!getUser()) landing(v);
  else dashboard(v);
}

