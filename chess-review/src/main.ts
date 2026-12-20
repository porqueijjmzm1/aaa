import "./style.css";
import { t, locale, type Key } from "./i18n";
import {
  getUser, setUser, getGames, getPuzzles, getStats, settings, saveSettings, resetAll, getLastSync, type TimeClass, type Puzzle,
} from "./storage";
import { syncGames, onSync, syncState, analyzePending, stopAnalysis, isSyncing, pendingCount, type SyncState } from "./sync";
import { checkUser, UserNotFoundError } from "./chesscom";
import { Trainer } from "./trainer";
import { ReviewView } from "./review";
import { isDue, isNew, isMastered } from "./srs";
import { unlockAudio, play } from "./sound";
import { speak, voices, figurine } from "./coach";

const app = document.getElementById("app")!;
let trainer: Trainer | ReviewView | null = null;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// ---------- layout ----------
function shell() {
  const user = getUser();
  document.documentElement.lang = locale();
  document.title = `${t("appName")} — Chess.com`;
  app.innerHTML = `
    <header class="top">
      <a class="logo" href="#/"><span class="logo-mark">∞</span> ${t("appName")}</a>
      <nav>
        <a href="#/train" data-r="train">${t("navTrain")}</a>
        <a href="#/puzzles" data-r="puzzles">${t("navPuzzles")}</a>
        <a href="#/games" data-r="games">${t("navGames")}</a>
        <a href="#/settings" data-r="settings">${t("navSettings")}</a>
      </nav>
      <div class="right">
        <button class="lang" id="langBtn" title="${t("language")}">${settings().lang === "pt" ? "🇧🇷 PT" : "🇺🇸 EN"}</button>
        ${user ? `<span class="user-chip">♟ ${esc(user)}</span>` : ""}
      </div>
    </header>
    <div class="sync-bar hidden" id="syncBar"><div class="fill"></div><span></span></div>
    <main id="view"></main>
    <footer>${t("footer")}</footer>`;
  document.getElementById("langBtn")!.onclick = () => {
    saveSettings({ lang: settings().lang === "pt" ? "en" : "pt" });
    route();
  };
  renderSyncBar(syncState());
}

function renderSyncBar(s: SyncState) {
  const bar = document.getElementById("syncBar");
  if (!bar) return;
  const active = s.phase === "fetching" || s.phase === "analyzing";
  bar.classList.toggle("hidden", !active);
  const frac = s.gameTotal ? (s.gameIndex - 1 + (s.plies ? s.ply / s.plies : 0)) / s.gameTotal : 0;
  (bar.querySelector(".fill") as HTMLElement).style.width = `${Math.round(frac * 100)}%`;
  bar.querySelector("span")!.textContent = s.message;
}
let lastPhase = "";
let lastFound = 0;
onSync((s) => {
  renderSyncBar(s);
  if (s.phase === "done" && lastPhase !== "done" && s.newPuzzles > 0) play("notify");
  const home = document.getElementById("homeProgress");
  // atualiza o painel inicial quando muda a fase ou aparecem puzzles novos
  if (home && (s.phase !== lastPhase || s.newPuzzles !== lastFound)) homeView(document.getElementById("view")!);
  else if (home) renderHomeProgress(s);
  lastPhase = s.phase;
  lastFound = s.newPuzzles;
});

// ---------- home ----------
function homeView(v: HTMLElement) {
  const user = getUser();
  if (!user) {
    v.innerHTML = `
      <section class="hero">
        <div class="hero-text">
          <h1>${t("appName")}</h1>
          <p class="lead">${t("tagline")}</p>
          <form id="userForm" class="user-form">
            <label for="u">${t("usernameLabel")}</label>
            <div class="row">
              <input id="u" autocomplete="off" spellcheck="false" placeholder="${t("usernamePlaceholder")}" required />
              <select id="n" title="${t("gamesToSync")}">
                ${[10, 25, 50, 100].map((n) => `<option value="${n}" ${n === settings().gamesToSync ? "selected" : ""}>${n} ${t("navGames").toLowerCase()}</option>`).join("")}
              </select>
              <button class="btn primary" type="submit">${t("syncBtn")}</button>
            </div>
            <p class="error" id="err"></p>
          </form>
        </div>
        <ol class="how">
          <h3>${t("howTitle")}</h3>
          <li><span>1</span>${t("how1")}</li>
          <li><span>2</span>${t("how2")}</li>
          <li><span>3</span>${t("how3")}</li>
          <li><span>4</span>${t("how4")}</li>
        </ol>
      </section>`;
    const form = v.querySelector("#userForm") as HTMLFormElement;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const input = (v.querySelector("#u") as HTMLInputElement).value.trim();
      const n = Number((v.querySelector("#n") as HTMLSelectElement).value);
      const err = v.querySelector("#err")!;
      const btn = form.querySelector("button")!;
      if (!input) return;
      btn.disabled = true;
      err.textContent = "";
      try {
        const name = await checkUser(input);
        setUser(name || input);
        saveSettings({ gamesToSync: n });
        speak(t("fetchingArchives", { user: name || input }));
        location.hash = "#/";
        route();
        void syncGames(getUser(), n).catch(() => undefined);
      } catch (e2) {
        err.textContent = e2 instanceof UserNotFoundError ? t("userNotFound") : t("networkError");
        btn.disabled = false;
      }
    };
    return;
  }

  const puzzles = getPuzzles();
  const games = getGames();
  const st = getStats();
  const due = puzzles.filter((p) => isDue(p)).length;
  const fresh = puzzles.filter(isNew).length;
  const mastered = puzzles.filter(isMastered).length;
  const lastGame = [...games].filter((g) => g.status === "analyzed").sort((a, b) => b.endTime - a.endTime)[0];
  v.innerHTML = `
    <section class="dash">
      <div class="dash-head">
        <div>
          <h1>${settings().lang === "pt" ? "Olá" : "Hi"}, ${esc(user)} 👋</h1>
          <p class="muted">${games.filter((g) => g.status === "analyzed").length}/${games.length} ${t("navGames").toLowerCase()} · ${t("puzzlesFound", { n: puzzles.length })}</p>
        </div>
        <div class="row">
          ${lastGame ? `<a class="btn big" href="#/review/${encodeURIComponent(lastGame.id)}">📋 ${t("reviewLast")}</a>` : ""}
          <a class="btn primary big" href="#/train">${puzzles.length ? t("continueTraining") : t("startTraining")} →</a>
        </div>
      </div>
      <div class="cards">
        <div class="card"><b>${due}</b><span>${t("dueNow")}</span></div>
        <div class="card"><b>${fresh}</b><span>${t("newCount")}</span></div>
        <div class="card"><b>${mastered}</b><span>${t("mastered")}</span></div>
        <div class="card"><b>${st.bestStreak}🔥</b><span>${t("streak")}</span></div>
      </div>
      <div class="sync-panel">
        <div id="homeProgress"></div>
        <div class="row">
          <button class="btn" id="syncBtn">⟳ ${t("syncNew")}</button>
          <button class="btn ghost hidden" id="stopBtn">⏸ ${t("stopAnalysis")}</button>
          <button class="btn ghost" id="changeUser">${t("changeUser")}</button>
        </div>
      </div>
      ${breakdown(puzzles)}
    </section>`;
  renderHomeProgress(syncState());
  v.querySelector<HTMLButtonElement>("#syncBtn")!.onclick = () => void syncGames(user).catch(() => undefined);
  v.querySelector<HTMLButtonElement>("#stopBtn")!.onclick = () => stopAnalysis();
  v.querySelector<HTMLButtonElement>("#changeUser")!.onclick = () => {
    if (!confirm(t("resetConfirm"))) return;
    stopAnalysis();
    resetAll();
    route();
  };
}

function breakdown(puzzles: Puzzle[]) {
  if (!puzzles.length) return "";
  const by = (f: (p: Puzzle) => string) => puzzles.reduce<Record<string, number>>((a, p) => ((a[f(p)] = (a[f(p)] ?? 0) + 1), a), {});
  const sev = by((p) => p.severity);
  const phase = by((p) => p.phase);
  const phaseName: Record<string, [string, string]> = { opening: ["Abertura", "Opening"], middlegame: ["Meio-jogo", "Middlegame"], endgame: ["Final", "Endgame"] };
  const pt = settings().lang === "pt";
  const bar = (label: string, n: number, cls = "") =>
    `<div class="hbar"><span>${label}</span><div><i class="${cls}" style="width:${(n / puzzles.length) * 100}%"></i></div><b>${n}</b></div>`;
  return `<div class="breakdown">
    <div>${bar(t("blunder"), sev.blunder ?? 0, "blunder")}${bar(t("mistake"), sev.mistake ?? 0, "mistake")}${bar(t("inaccuracy"), sev.inaccuracy ?? 0, "inaccuracy")}</div>
    <div>${["opening", "middlegame", "endgame"].map((k) => bar(phaseName[k][pt ? 0 : 1], phase[k] ?? 0)).join("")}</div>
  </div>`;
}

function renderHomeProgress(s: SyncState) {
  const el = document.getElementById("homeProgress");
  if (!el) return;
  const active = s.phase === "fetching" || s.phase === "analyzing";
  const frac = s.gameTotal ? (s.gameIndex - 1 + (s.plies ? s.ply / s.plies : 0)) / s.gameTotal : 0;
  el.innerHTML = active
    ? `<div class="progress"><div style="width:${Math.round(frac * 100)}%"></div></div><p><span class="spinner"></span> ${s.message} · <b>${t("puzzlesFound", { n: s.newPuzzles })}</b></p>`
    : s.message
      ? `<p class="${s.phase === "error" ? "error" : "ok"}">${s.message}</p>`
      : getLastSync()
        ? `<p class="muted">⟳ ${new Date(getLastSync()).toLocaleString(locale())}</p>`
        : "";
  document.getElementById("stopBtn")?.classList.toggle("hidden", s.phase !== "analyzing");
  const sb = document.getElementById("syncBtn") as HTMLButtonElement | null;
  if (sb) sb.disabled = active;
}

// ---------- lista de puzzles ----------
function relTime(ts: number) {
  const d = ts - Date.now();
  if (d <= 0) return t("now");
  if (d < 3600_000) return t("inMin", { n: Math.ceil(d / 60_000) });
  if (d < 86_400_000) return t("inHours", { n: Math.round(d / 3600_000) });
  return t("inDays", { n: Math.round(d / 86_400_000) });
}

function puzzlesView(v: HTMLElement) {
  const filter = new URLSearchParams(location.hash.split("?")[1] ?? "").get("f") ?? "all";
  let list = [...getPuzzles()].sort((a, b) => b.date - a.date);
  if (filter === "due") list = list.filter((p) => isDue(p) || isNew(p));
  else if (["blunder", "mistake", "inaccuracy"].includes(filter)) list = list.filter((p) => p.severity === filter);
  const tabs: [string, string][] = [["all", t("filterAll")], ["due", t("dueNow")], ["blunder", t("blunder")], ["mistake", t("mistake")], ["inaccuracy", t("inaccuracy")]];
  v.innerHTML = `
    <section class="list">
      <h1>${t("navPuzzles")} <small>${list.length}</small></h1>
      <div class="tabs">${tabs.map(([k, l]) => `<a class="${k === filter ? "on" : ""}" href="#/puzzles?f=${k}">${l}</a>`).join("")}</div>
      ${list.length === 0 ? `<p class="muted">${t("emptyText")}</p>` : `
      <table>
        <thead><tr><th>${t("colDate")}</th><th>${t("colOpponent")}</th><th>${t("colMove")}</th><th>${t("colType")}</th><th>${t("colNext")}</th><th></th></tr></thead>
        <tbody>${list.slice(0, 500).map((p) => `
          <tr>
            <td>${new Date(p.date).toLocaleDateString(locale())}</td>
            <td>${esc(p.opponent)} <span class="muted">(${p.opponentRating})</span></td>
            <td>${p.moveNumber}${p.color === "w" ? "." : "…"} <b class="san">${figurine(p.playedSan)}</b></td>
            <td><span class="badge ${p.severity}">${p.missedWin ? t("missedWin") : t(p.severity)}</span></td>
            <td>${isNew(p) ? `<span class="badge new">${t("newBadge")}</span>` : isMastered(p) ? `✓ ${relTime(p.srs.due)}` : relTime(p.srs.due)}</td>
            <td><a class="btn small" href="#/train/${encodeURIComponent(p.id)}">${t("train")}</a></td>
          </tr>`).join("")}
        </tbody>
      </table>`}
    </section>`;
}

// ---------- partidas ----------
function gamesView(v: HTMLElement) {
  const games = [...getGames()].sort((a, b) => b.endTime - a.endTime);
  const pending = pendingCount();
  v.innerHTML = `
    <section class="list">
      <h1>${t("navGames")} <small>${games.length}</small></h1>
      ${pending && !isSyncing() ? `<button class="btn primary" id="resume">▶ ${t("analyzing", { i: 1, n: pending, m: 1 }).split("—")[0]}</button>` : ""}
      <table>
        <thead><tr><th>${t("colDate")}</th><th>${t("colOpponent")}</th><th>${t("colTime")}</th><th>${t("colResult")}</th><th>${t("colErrors")}</th><th>${t("accuracy")}</th><th>${t("colStatus")}</th><th></th></tr></thead>
        <tbody>${games.map((g) => `
          <tr>
            <td><a href="${g.url}" target="_blank" rel="noopener">${new Date(g.endTime).toLocaleDateString(locale())}</a></td>
            <td><span class="dot ${g.userColor === "w" ? "b" : "w"}"></span> ${esc(g.opponent)} <span class="muted">(${g.opponentRating})</span></td>
            <td>${t(g.timeClass)}</td>
            <td><span class="res ${g.result}">${t(g.result)}</span></td>
            <td>${g.status === "analyzed" ? g.puzzleCount : "–"}</td>
            <td>${g.accuracy ? `<b>${g.accuracy[g.userColor].toFixed(1)}%</b>` : "–"}</td>
            <td>${g.status === "analyzed" ? `✓ ${t("analyzed")}` : g.status === "pending" ? `⏳ ${t("pending")}` : "⚠"}</td>
            <td><a class="btn small" href="#/review/${encodeURIComponent(g.id)}">📋 ${t("review")}</a></td>
          </tr>`).join("")}
        </tbody>
      </table>
    </section>`;
  const r = v.querySelector<HTMLButtonElement>("#resume");
  if (r) r.onclick = () => { void analyzePending(); r.remove(); };
}

// ---------- ajustes ----------
function settingsView(v: HTMLElement) {
  const s = settings();
  const tc: TimeClass[] = ["bullet", "blitz", "rapid", "daily"];
  const vs = voices().filter((x) => x.lang.toLowerCase().startsWith(s.lang));
  v.innerHTML = `
    <section class="settings">
      <h1>${t("navSettings")}</h1>
      <div class="field"><label>${t("language")}</label>
        <select data-k="lang"><option value="pt" ${s.lang === "pt" ? "selected" : ""}>Português (Brasil)</option><option value="en" ${s.lang === "en" ? "selected" : ""}>English</option></select></div>
      <div class="field"><label><input type="checkbox" data-k="sound" ${s.sound ? "checked" : ""}/> ${t("sounds")}</label>
        <input type="range" min="0" max="1" step="0.05" data-k="volume" value="${s.volume}" title="${t("volume")}"/>
        <button class="btn small" id="testSound">♪</button></div>
      <div class="field"><label><input type="checkbox" data-k="voice" ${s.voice ? "checked" : ""}/> ${t("voice")}</label></div>
      <div class="field"><label>${t("voiceName")}</label>
        <select data-k="voiceURI"><option value="">${t("voiceDefault")}</option>${vs.map((x) => `<option value="${esc(x.voiceURI)}" ${x.voiceURI === s.voiceURI ? "selected" : ""}>${esc(x.name)} (${x.lang})</option>`).join("")}</select>
        <button class="btn small" id="testVoice">🔊 ${t("testVoice")}</button></div>
      <div class="field"><label>${t("voiceRate")} <b id="rateV">${s.voiceRate.toFixed(2)}×</b></label>
        <input type="range" min="0.6" max="1.6" step="0.05" data-k="voiceRate" value="${s.voiceRate}"/></div>
      <div class="field"><label>${t("boardTheme")}</label>
        <select data-k="boardTheme">${["green", "brown", "blue"].map((x) => `<option ${x === s.boardTheme ? "selected" : ""}>${x}</option>`).join("")}</select></div>
      <hr/>
      <div class="field"><label>${t("depth")} <b id="depthV">${s.depth}</b></label>
        <input type="range" min="8" max="20" step="1" data-k="depth" value="${s.depth}"/><small class="muted">${t("depthHelp")}</small></div>
      <div class="field"><label><input type="checkbox" data-k="includeInaccuracies" ${s.includeInaccuracies ? "checked" : ""}/> ${t("includeInaccuracies")}</label></div>
      <div class="field"><label>${t("timeClasses")}</label>
        <div class="chips">${tc.map((x) => `<label class="chip"><input type="checkbox" data-tc="${x}" ${s.timeClasses.includes(x) ? "checked" : ""}/> ${t(x as Key)}</label>`).join("")}</div></div>
      <div class="field"><label>${t("gamesToSync")}</label>
        <select data-k="gamesToSync">${[10, 25, 50, 100, 200].map((n) => `<option ${n === s.gamesToSync ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      <div class="field"><label><input type="checkbox" data-k="autoSync" ${s.autoSync ? "checked" : ""}/> ${t("autoSync")}</label></div>
      <hr/>
      <button class="btn danger" id="reset">${t("resetData")}</button>
      <span class="saved hidden" id="saved">✓ ${t("saved")}</span>
    </section>`;
  const flash = () => {
    const el = v.querySelector("#saved")!;
    el.classList.remove("hidden");
    setTimeout(() => el.classList.add("hidden"), 1200);
  };
  v.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-k]").forEach((el) => {
    el.addEventListener(el instanceof HTMLInputElement && el.type === "range" ? "input" : "change", () => {
      const k = el.dataset.k as keyof typeof s;
      const cur = s[k];
      let val: unknown = el instanceof HTMLInputElement && el.type === "checkbox" ? el.checked : el.value;
      if (typeof cur === "number") val = Number(val);
      saveSettings({ [k]: val } as never);
      if (k === "voiceRate") v.querySelector("#rateV")!.textContent = `${Number(val).toFixed(2)}×`;
      if (k === "depth") v.querySelector("#depthV")!.textContent = String(val);
      if (k === "lang") return route();
      flash();
    });
  });
  v.querySelectorAll<HTMLInputElement>("[data-tc]").forEach((el) =>
    el.addEventListener("change", () => {
      const list = [...v.querySelectorAll<HTMLInputElement>("[data-tc]")].filter((x) => x.checked).map((x) => x.dataset.tc as TimeClass);
      saveSettings({ timeClasses: list.length ? list : ["blitz"] });
      flash();
    }),
  );
  v.querySelector<HTMLButtonElement>("#testSound")!.onclick = () => {
    const seq = ["move", "capture", "check", "correct"] as const;
    seq.forEach((n, i) => setTimeout(() => play(n), i * 380));
  };
  v.querySelector<HTMLButtonElement>("#testVoice")!.onclick = () =>
    speak(settings().lang === "pt" ? "Olá! Eu sou seu treinador. Na partida você jogou [[Nxe5]], mas o melhor era [[Qh5+]]." : "Hi! I'm your coach. In the game you played [[Nxe5]], but the best was [[Qh5+]].", true);
  v.querySelector<HTMLButtonElement>("#reset")!.onclick = () => {
    if (!confirm(t("resetConfirm"))) return;
    stopAnalysis();
    resetAll();
    location.hash = "#/";
  };
}

// ---------- roteador ----------
function route() {
  trainer?.unmount();
  trainer = null;
  shell();
  const v = document.getElementById("view")!;
  const hash = location.hash.replace(/^#\/?/, "");
  const [path, arg] = hash.split("?")[0].split("/");
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", (a as HTMLElement).dataset.r === path));
  if (!getUser() && path !== "settings") return homeView(v);
  switch (path) {
    case "train":
      trainer = new Trainer(v, arg ? decodeURIComponent(arg) : undefined);
      trainer.mount();
      break;
    case "review":
      trainer = new ReviewView(v, decodeURIComponent(arg ?? ""));
      trainer.mount();
      break;
    case "puzzles":
      puzzlesView(v);
      break;
    case "games":
      gamesView(v);
      break;
    case "settings":
      settingsView(v);
      break;
    default:
      homeView(v);
  }
}

window.addEventListener("hashchange", route);
if ("speechSynthesis" in window) speechSynthesis.addEventListener?.("voiceschanged", () => {
  if (location.hash.startsWith("#/settings")) route();
});
unlockAudio();
route();

// sincronização automática ao abrir
const u = getUser();
if (u) {
  if (settings().autoSync && Date.now() - getLastSync() > 10 * 60_000) void syncGames(u).catch(() => undefined);
  else if (pendingCount() > 0) void analyzePending();
}
