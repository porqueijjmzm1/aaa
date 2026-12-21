import { typeHtml } from "./typewriter";
// Tela de treino: a revisão infinita.
import { Chess } from "chess.js";
import { Board, MARK, ARROW } from "./board";
import { coach, lineFacts, msgToHtml, speak, stopSpeaking, type Msg } from "./coach";
import { interactiveEngine, winPct, negate, type AnalysisResult } from "./engine";
import { t, locale } from "./i18n";
import { getPuzzles, updatePuzzle, getStats, saveStats, getUser, type Puzzle } from "./storage";
import { pickNext, review, isDone, isNew, type Result } from "./srs";
import { play } from "./sound";
import { coachAvatar, setMood } from "./avatar";
import { sanOf } from "./analyzer";
import { onSync, syncState } from "./sync";

export const COACH_SVG = ""; // (substituído pelo avatar animado)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Trainer {
  private root: HTMLElement;
  private board!: Board;
  private puzzle: Puzzle | null = null;
  private ply = 0;
  private onLine = true;
  private hintLevel = 0;
  private failed = false;
  private done = false;
  private busy = false;
  private recent: string[] = [];
  private reviewsSinceNew = 0;
  private retry: { id: string; after: number }[] = [];
  private redo = false;
  private lastMsg: Msg = "";
  private token = 0; // invalida animações/tarefas de um puzzle anterior
  private unsub: (() => void) | null = null;
  private onKey = (e: KeyboardEvent) => this.key(e);

  constructor(root: HTMLElement, private fixedId?: string) {
    this.root = root;
  }

  mount() {
    this.root.innerHTML = `
      <section class="train">
        <div class="board-col">
          <div class="player top"><span class="dot"></span><span id="pTop"></span></div>
          <div class="board-wrap"><div id="board"></div></div>
          <div class="player bottom"><span class="dot"></span><span id="pBottom"></span></div>
        </div>
        <aside class="panel">
          <div class="coach-head"><span class="title">${t("navTrain")} · ∞</span><span class="muted">${t("coachName")}</span></div>
          <div class="coach">
            <div class="avatar">${coachAvatar()}</div>
            <div class="bubble"><p id="bubble"></p></div>
            <button class="icon-btn" id="speakBtn" title="🔊" aria-label="Ouvir">🔊</button>
          </div>
          <div class="turn" id="turn"></div>
          <div class="actions">
            <button class="btn ghost" id="hintBtn">💡 ${t("hint")}</button>
            <button class="btn ghost" id="solBtn">👁 ${t("solution")}</button>
            <button class="btn ghost hidden" id="lineBtn">▶ ${t("showLine")}</button>
            <button class="btn primary" id="nextBtn">${t("next")} →</button>
          </div>
          <div class="meta" id="meta"></div>
          <div class="session" id="session"></div>
          <div class="mini-sync" id="miniSync"></div>
        </aside>
      </section>`;
    this.board = new Board(this.root.querySelector("#board") as HTMLElement);
    this.$("#speakBtn").onclick = () => {
      typeHtml(this.$("#bubble"), msgToHtml(this.lastMsg));
      speak(this.lastMsg, true);
    };
    this.$("#hintBtn").onclick = () => this.hint();
    this.$("#solBtn").onclick = () => void this.reveal();
    this.$("#nextBtn").onclick = () => void this.next();
    this.$("#lineBtn").onclick = () => void this.showLine();
    window.addEventListener("keydown", this.onKey);
    this.unsub = onSync((s) => this.renderMiniSync(s.phase === "analyzing" ? s.message : ""));
    this.renderMiniSync(syncState().phase === "analyzing" ? syncState().message : "");
    void this.next();
  }

  unmount() {
    this.token++;
    stopSpeaking();
    window.removeEventListener("keydown", this.onKey);
    this.unsub?.();
    this.board?.destroy();
  }

  private $(sel: string) {
    return this.root.querySelector(sel) as HTMLElement;
  }

  private key(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    if (e.key === "ArrowRight" || e.key === "Enter" || e.key === "n") void this.next();
    else if (e.key === "h") this.hint();
  }

  private say(msg: Msg, tone: "" | "good" | "bad" = "") {
    this.lastMsg = msg;
    const b = this.$("#bubble");
    typeHtml(b, msgToHtml(msg));
    b.parentElement!.className = `bubble ${tone}`;
    setMood(tone === "good" ? "happy" : tone === "bad" ? "sad" : "neutral");
    speak(msg);
  }

  private renderMiniSync(msg: string) {
    const el = this.$("#miniSync");
    if (el) el.innerHTML = msg ? `<span class="spinner"></span> ${msg}` : "";
  }

  private renderSession() {
    const all = getPuzzles();
    const st = getStats();
    const done = all.filter(isDone).length;
    const pending = all.length - done;
    this.$("#session").innerHTML = `
      <div><b>${pending}</b><span>${t("pendingCount")}</span></div>
      <div><b>${done}</b><span>${t("doneCount")}</span></div>
      <div><b>${st.streak}🔥</b><span>${t("streak")}</span></div>
      <div><b>${st.solvedToday}</b><span>${t("solvedToday")}</span></div>`;
  }

  private choose(): { puzzle: Puzzle | null; infinite: boolean } {
    const all = getPuzzles();
    if (this.fixedId) {
      const p = all.find((x) => x.id === this.fixedId) ?? null;
      this.fixedId = undefined;
      if (p) return { puzzle: p, infinite: false };
    }
    // puzzles errados nesta sessão voltam depois de 3 outros
    this.retry.forEach((r) => r.after--);
    const ready = this.retry.findIndex((r) => r.after <= 0);
    if (ready >= 0) {
      const [r] = this.retry.splice(ready, 1);
      const p = all.find((x) => x.id === r.id);
      if (p) return { puzzle: p, infinite: false };
    }
    return pickNext(all, this.recent, this.reviewsSinceNew, this.redo);
  }

  async next() {
    if (this.busy && !this.done) return;
    const my = ++this.token;
    stopSpeaking();
    const { puzzle, infinite } = this.choose();
    if (!puzzle) return this.empty();
    this.puzzle = puzzle;
    this.recent.push(puzzle.id);
    if (isNew(puzzle)) this.reviewsSinceNew = 0;
    else this.reviewsSinceNew++;
    this.ply = 0;
    this.onLine = true;
    this.hintLevel = 0;
    this.failed = false;
    this.done = false;
    this.busy = true;
    this.$("#lineBtn").classList.add("hidden");
    this.$("#nextBtn").classList.remove("pulse");
    this.$("#hintBtn").removeAttribute("disabled");
    this.$("#solBtn").removeAttribute("disabled");
    this.renderMeta(puzzle);
    this.renderSession();

    const user = getUser();
    const opp = `${puzzle.opponent} (${puzzle.opponentRating})`;
    this.$("#pTop").textContent = opp;
    this.$("#pBottom").textContent = user;
    this.$(".player.top .dot").className = `dot ${puzzle.color === "w" ? "b" : "w"}`;
    this.$(".player.bottom .dot").className = `dot ${puzzle.color}`;
    this.$("#turn").innerHTML = `${t("findBest", { color: t(puzzle.color === "w" ? "white" : "black") })} ${infinite ? `<div class="infinite">↻ ${t("redoMode")}</div>` : ""}`;

    // mostra o último lance do adversário com animação
    if (puzzle.prevFen && puzzle.prevMove) {
      await this.board.setPosition(puzzle.prevFen, puzzle.color);
      await sleep(350);
      if (my !== this.token) return;
      await this.board.playMove(puzzle.prevMove);
    } else {
      await this.board.setPosition(puzzle.fen, puzzle.color);
    }
    if (my !== this.token) return;
    this.say(coach.intro(puzzle, puzzle.opponent));
    this.busy = false;
    this.board.enableInput((uci, san) => void this.onMove(uci, san, my));
  }

  private empty() {
    this.$("#turn").innerHTML = "";
    this.$("#meta").innerHTML = "";
    this.$(".actions").classList.add("hidden");
    this.renderSession();
    const all = getPuzzles();
    if (all.length && all.every(isDone)) {
      // tudo resolvido: não repete sozinho, mas deixa refazer se quiser
      this.say(t("allDoneText"), "good");
      this.$("#bubble").insertAdjacentHTML(
        "beforeend",
        `<br><a class="btn primary small" href="#/games">${t("analyzeMore")}</a> <button class="btn small" id="redoBtn">↻ ${t("redoSolved")}</button>`,
      );
      this.$("#redoBtn").onclick = () => {
        this.redo = true;
        this.$(".actions").classList.remove("hidden");
        void this.next();
      };
      return;
    }
    this.say(`${t("emptyTitle")}. ${t("emptyText")}`);
    this.$("#bubble").insertAdjacentHTML("beforeend", `<br><a class="btn primary small" href="#/">${t("goSync")}</a>`);
  }

  private renderMeta(p: Puzzle) {
    const date = new Date(p.date).toLocaleDateString(locale(), { day: "2-digit", month: "short", year: "numeric" });
    const sevLabel = p.missedWin ? t("missedWin") : t(p.severity);
    this.$("#meta").innerHTML = `
      <span class="badge ${p.severity}">${sevLabel}${p.severity === "blunder" ? " ??" : p.severity === "mistake" ? " ?" : " ?!"}</span>
      <span>${t("vs")} <b>${p.opponent}</b> (${p.opponentRating})</span>
      <span>${t(p.timeClass)} · ${date} · ${t("move")} ${p.moveNumber}</span>
      <a href="#/review/${encodeURIComponent(p.gameId)}">📋 ${t("reviewGame")}</a>
      <a href="${p.gameUrl}" target="_blank" rel="noopener">${t("viewGame")} ↗</a>`;
  }

  /** Quantos lances do usuário faltam (incluindo o atual) num puzzle de mate. */
  private userMovesLeft() {
    const p = this.puzzle!;
    return Math.ceil((p.solution.length - this.ply) / 2);
  }

  private async onMove(uci: string, san: string, my: number) {
    const p = this.puzzle;
    if (!p || this.done || my !== this.token) return;
    this.busy = true;
    this.board.unmark(MARK.hint);
    this.board.removeArrows();
    const expected = this.onLine ? p.solution[this.ply] : null;
    if (uci === expected || san.includes("#")) return this.good(uci, false, null, my);
    if (this.ply === 0 && !p.isMate && p.alts.includes(uci)) return this.good(uci, true, null, my);

    // lance diferente: o Stockfish decide se também serve
    this.$("#turn").dataset.prev = this.$("#turn").innerHTML;
    this.$("#turn").innerHTML = `<span class="spinner"></span> ${t("checking")}`;
    let res: AnalysisResult;
    try {
      res = await interactiveEngine().analyse(this.board.fen, 12, 1);
    } catch {
      return;
    }
    if (my !== this.token) return;
    this.$("#turn").innerHTML = this.$("#turn").dataset.prev ?? "";
    const oppScore = res.lines[0]?.score ?? { cp: 0 };
    const userScore = negate(oppScore);
    let ok: boolean;
    if (p.isMate) {
      const left = this.userMovesLeft() - 1;
      ok = oppScore.mate !== undefined && oppScore.mate < 0 && -oppScore.mate <= left;
    } else {
      const bestWin = winPct(p.color === "w" ? p.before : negate(p.before));
      ok = bestWin - winPct(userScore) <= 5;
    }
    if (ok) return this.good(uci, true, res, my);
    return this.wrong(uci, san, res, my);
  }

  private async good(uci: string, alt: boolean, res: AnalysisResult | null, my: number) {
    const p = this.puzzle!;
    if (alt || uci !== p.solution[this.ply]) this.onLine = false;
    const finished = !p.isMate || this.ply + 1 >= p.solution.length || new Chess(this.board.fen).isGameOver();
    if (finished) return this.solved(alt ? uci : null);

    // puzzle de mate com mais lances: o adversário responde
    play("correct");
    this.board.mark(uci.slice(2, 4), MARK.good);
    let reply = this.onLine ? p.solution[this.ply + 1] : null;
    if (!reply) {
      const r = res ?? (await interactiveEngine().analyse(this.board.fen, 12, 1));
      reply = r.bestmove;
    }
    await sleep(450);
    if (my !== this.token) return;
    this.board.unmark(MARK.good);
    await this.board.playMove(reply);
    this.ply += 2;
    this.say(coach.mateStep(), "good");
    this.busy = false;
    this.board.enableInput((u, s) => void this.onMove(u, s, my));
  }

  private record(result: Result) {
    const p = this.puzzle!;
    const updated = { ...p, srs: review(p.srs, result) };
    updatePuzzle(updated);
    this.puzzle = updated;
    const st = getStats();
    st.attemptsToday++;
    if (result === "correct") {
      st.streak++;
      st.solvedToday++;
      st.bestStreak = Math.max(st.bestStreak, st.streak);
    } else {
      st.streak = 0;
      if (result === "hint") st.solvedToday++;
      else this.retry.push({ id: p.id, after: 3 });
    }
    saveStats(st);
    this.renderSession();
  }

  private finish() {
    this.done = true;
    this.busy = false;
    this.board.disableInput();
    this.$("#hintBtn").setAttribute("disabled", "");
    this.$("#solBtn").setAttribute("disabled", "");
    this.$("#lineBtn").classList.remove("hidden");
    this.$("#nextBtn").classList.add("pulse");
  }

  private solved(altUci: string | null) {
    const p = this.puzzle!;
    play("solved");
    const result: Result = this.failed ? "wrong" : this.hintLevel > 0 ? "hint" : "correct";
    // se errou antes, o erro já foi registrado
    if (!this.failed) this.record(result);
    this.finish();
    const altSan = altUci && !p.isMate ? sanOf(p.fen, altUci) : undefined;
    if (altSan) this.board.arrow(p.solution[0], ARROW.info);
    const msg = coach.correct(p, this.failed || this.hintLevel > 0, altSan);
    this.say(msg, "good");
  }

  private async wrong(uci: string, san: string, res: AnalysisResult, my: number) {
    const p = this.puzzle!;
    play("wrong");
    if (!this.failed) {
      this.failed = true;
      this.record("wrong");
    }
    this.board.mark(uci.slice(2, 4), MARK.wrong);
    const fenAfter = this.board.fen;
    const ref = res.lines[0]?.pv ?? [];
    const refSan = ref[0] ? sanOf(fenAfter, ref[0]) : null;
    const oppMate = res.lines[0]?.score.mate;
    const facts = ref.length ? lineFacts(fenAfter, ref, oppMate !== undefined && oppMate > 0 ? oppMate : undefined) : null;
    const isGameMove = this.ply === 0 && uci === p.played;
    this.say(coach.wrong(san, refSan, isGameMove, facts), "bad");
    if (ref[0]) this.board.arrow(ref[0], ARROW.danger);
    await sleep(1600);
    if (my !== this.token) return;
    await this.board.undo();
    this.busy = false;
    this.board.enableInput((u, s) => void this.onMove(u, s, my));
  }

  private currentBest(): string | null {
    const p = this.puzzle!;
    return this.onLine ? p.solution[this.ply] : null;
  }

  private hint() {
    const p = this.puzzle;
    if (!p || this.done || this.busy) return;
    this.hintLevel = Math.min(3, this.hintLevel + 1);
    play("hint");
    const best = this.currentBest();
    if (!best) return;
    if (this.ply > 0) {
      // durante um mate: mostra direto a peça/flecha
      this.board.mark(best.slice(0, 2), MARK.hint);
      if (this.hintLevel >= 2) this.board.arrow(best, ARROW.info);
      return;
    }
    if (this.hintLevel >= 2) this.board.mark(best.slice(0, 2), MARK.hint);
    if (this.hintLevel >= 3) this.board.arrow(best, ARROW.info);
    this.say(coach.hint(p, this.hintLevel));
  }

  private async reveal() {
    const p = this.puzzle;
    if (!p || this.done || this.busy) return;
    const my = this.token;
    this.busy = true;
    if (!this.failed) {
      this.failed = true;
      this.record("wrong");
    }
    this.board.disableInput();
    let best = this.currentBest();
    if (!best) best = (await interactiveEngine().analyse(this.board.fen, 12, 1)).bestmove;
    if (my !== this.token) return;
    this.board.arrow(best, ARROW.info);
    await sleep(700);
    if (my !== this.token) return;
    await this.board.playMove(best);
    this.finish();
    this.say(coach.revealed(p), "bad");
  }

  private async showLine() {
    const p = this.puzzle;
    if (!p || !this.done) return;
    const my = ++this.token;
    this.$("#lineBtn").setAttribute("disabled", "");
    await this.board.setPosition(p.fen, p.color);
    for (const mv of p.line) {
      await sleep(750);
      if (my !== this.token) return;
      try {
        await this.board.playMove(mv);
      } catch {
        break;
      }
    }
    this.$("#lineBtn").removeAttribute("disabled");
  }
}
