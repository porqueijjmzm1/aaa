// Analisa uma partida com o Stockfish e transforma os erros do usuário em puzzles.
import { Chess, type Move } from "chess.js";
import { Engine, winPctK, negate, type AnalysisResult } from "./engine";
import { REVIEW_VERSION, type GameRecord, type GameReview, type MoveClass, type Puzzle, type ReviewMove, type Score, type Severity } from "./storage";
import { newSRS } from "./srs";
import { bookKey } from "./bookkey.mjs";

interface Book { pos: Set<string>; names: string[]; ends: Record<string, number> }
let bookP: Promise<Book> | null = null;
/** Livro de aberturas (lichess-org/chess-openings, CC0), carregado sob demanda. */
export function loadBook(): Promise<Book> {
  return (bookP ??= import("./book.json").then((m) => {
    const d = (m.default ?? m) as { p: string; n: string[]; e: Record<string, number> };
    return { pos: new Set(d.p.split(",")), names: d.n, ends: d.e };
  }));
}

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export interface PosEval {
  lines: AnalysisResult["lines"]; // ponto de vista de quem joga
  terminal?: "mate" | "draw";
}

function phaseOf(fen: string, moveNumber: number): Puzzle["phase"] {
  if (moveNumber <= 10) return "opening";
  const board = fen.split(" ")[0];
  let material = 0;
  for (const ch of board) {
    const v = VALUES[ch.toLowerCase()];
    if (v && ch.toLowerCase() !== "p") material += v;
  }
  return material <= 26 ? "endgame" : "middlegame";
}

function uci(m: Move) {
  return m.from + m.to + (m.promotion ?? "");
}

export function sanOf(fen: string, uciMove: string): string {
  try {
    const c = new Chess(fen);
    return c.move({ from: uciMove.slice(0, 2), to: uciMove.slice(2, 4), promotion: uciMove[4] }).san;
  } catch {
    return uciMove;
  }
}

/** Score do ponto de vista do jogador `color` numa posição avaliada. */
function scoreFor(ev: PosEval, fen: string, color: "w" | "b"): Score {
  const turn = fen.split(" ")[1] as "w" | "b";
  let s: Score;
  if (ev.terminal === "mate") s = { mate: 0 };
  else if (ev.terminal === "draw" || !ev.lines[0]) s = { cp: 0 };
  else s = ev.lines[0].score;
  if (turn === color) return s;
  if (s.mate === 0) return { mate: 1 }; // o adversário levou mate
  return negate(s);
}

function toWhite(s: Score, color: "w" | "b"): Score {
  return color === "w" ? s : negate(s);
}

async function evaluate(engine: Engine, fen: string, depth: number, multipv: number): Promise<PosEval> {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { lines: [], terminal: "mate" };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { lines: [], terminal: "draw" };
  const r = await engine.analyse(fen, depth, multipv);
  return { lines: r.lines };
}

export interface AnalyzeOptions {
  depth: number;
  includeInaccuracies: boolean;
  onMove?: (ply: number, total: number) => void;
  shouldStop?: () => boolean;
}

export class StoppedError extends Error {}

export interface AnalysisOutput {
  puzzles: Puzzle[];
  review: GameReview;
}


/** Precisão de um lance a partir da queda de % de vitória (fórmula do Lichess). */
function moveAccuracy(before: number, after: number) {
  if (after >= before) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411 + 1;
  return Math.max(0, Math.min(100, raw));
}

function stdDev(xs: number[]) {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}

/**
 * Precisão da partida exatamente como o Lichess: média ponderada pela volatilidade
 * (desvio-padrão numa janela deslizante) combinada com a média harmônica, que pune
 * muito mais os lances ruins do que uma média simples.
 */
export function gameAccuracy(whiteWins: number[], drops: number[]): { w: number; b: number } {
  const n = whiteWins.length - 1;
  if (n < 1) return { w: 0, b: 0 };
  const win = Math.max(2, Math.min(8, Math.floor(n / 10)));
  const windows: number[][] = [];
  for (let i = 0; i < win - 2; i++) windows.push(whiteWins.slice(0, win));
  for (let i = 0; i + win <= whiteWins.length; i++) windows.push(whiteWins.slice(i, i + win));
  const weights = windows.map((w) => Math.max(0.5, Math.min(12, stdDev(w))));
  const per: Record<"w" | "b", { a: number; w: number }[]> = { w: [], b: [] };
  for (let i = 0; i < n; i++) {
    const white = i % 2 === 0;
    const a = moveAccuracy(drops[i], 0);
    per[white ? "w" : "b"].push({ a, w: weights[i] ?? 1 });
  }
  const one = (xs: { a: number; w: number }[]) => {
    if (!xs.length) return 0;
    const wsum = xs.reduce((s, x) => s + x.w, 0);
    const weighted = xs.reduce((s, x) => s + x.a * x.w, 0) / wsum;
    const harmonic = xs.length / xs.reduce((s, x) => s + 1 / Math.max(x.a, 1), 0);
    return Math.round(((weighted + harmonic) / 2) * 10) / 10;
  };
  return { w: one(per.w), b: one(per.b) };
}

/** Peças (cavalo ou maior) do lado `color` que podem ser capturadas com lucro. */
function hanging(fen: string, color: "w" | "b"): Map<string, string> {
  const c = new Chess(fen);
  const opp = color === "w" ? "b" : "w";
  const out = new Map<string, string>();
  for (const row of c.board())
    for (const sq of row) {
      if (!sq || sq.color !== color || sq.type === "p" || sq.type === "k") continue;
      const attackers = c.attackers(sq.square, opp);
      if (!attackers.length) continue;
      const cheapest = Math.min(...attackers.map((a) => VALUES[c.get(a)!.type] || 100));
      if (!c.isAttacked(sq.square, color) || cheapest < VALUES[sq.type]) out.set(sq.square, sq.type);
    }
  return out;
}

/**
 * Detecta sacrifício: depois do lance, alguma peça (cavalo ou maior) fica "pendurada"
 * e não estava antes (ou é a própria peça que se moveu). Retorna a maior peça sacrificada.
 */
function sacrificedPiece(fenBefore: string, fenAfter: string, mv: Move): string | undefined {
  if (mv.promotion) return undefined;
  const before = hanging(fenBefore, mv.color);
  const after = hanging(fenAfter, mv.color);
  let best: string | undefined;
  for (const [sq, type] of after) {
    const isMoved = sq === mv.to;
    if (!isMoved && before.has(sq)) continue;
    if (isMoved && mv.captured && VALUES[mv.captured] >= VALUES[type] - 1) continue; // troca, não sacrifício
    if (!best || VALUES[type] > VALUES[best]) best = type;
  }
  return best;
}

/**
 * Classificação no estilo do Chess.com, por perda de pontos esperados (% de vitória):
 * Melhor 0 · Excelente <2 · Bom <5 · Imprecisão <10 · Erro <20 · Capivarada ≥20.
 */
const K_SHARP = 0.00368208;
const K_FLAT = K_SHARP / 4;

function cpOf(s: Score) {
  if (s.mate !== undefined) return s.mate > 0 ? 3000 - s.mate * 10 : -3000 - s.mate * 10;
  return Math.max(-2000, Math.min(2000, s.cp ?? 0));
}
function sameScore(a: Score, b: Score) {
  if (a.mate !== undefined || b.mate !== undefined) return a.mate === b.mate;
  return Math.abs((a.cp ?? 0) - (b.cp ?? 0)) <= 10;
}

function classify(o: {
  legalCount: number; isBest: boolean; loss: number; winBefore: number; winAfter: number;
  secondGap: number; cpLoss: number; sac?: string; mateSac: boolean; book: boolean; lostMate: boolean; oppErred: boolean; recapture: boolean;
}): MoveClass {
  const { legalCount, isBest, loss, winBefore, winAfter, secondGap, sac } = o;
  if (o.book) return "book";
  if (legalCount === 1) return "forced";
  // Lance perdido: o adversário errou (ou havia mate) e você não aproveitou, mas não entregou a partida.
  const missedChance = (o.oppErred && winBefore >= 70 && loss >= 10) || o.lostMate;
  if (missedChance && winAfter >= 40) return "miss";
  if (loss >= 20) return "blunder";
  if (loss >= 10) return "mistake";
  if (loss >= 5) return "inaccuracy";
  if (sac && loss <= 2 && winAfter >= 50 && (winBefore <= 95 || o.mateSac)) return "brilliant";
  if (isBest && !o.recapture && secondGap >= 20 && winBefore > 15 && winBefore < 90 && winAfter >= 40) return "great";
  if (isBest) return "best";
  // só o lance do motor é "Melhor"; em posições decididas a perda em centipeões também conta
  if (loss < 2 && o.cpLoss < 120) return "excellent";
  return "good";
}

export async function analyzeGame(game: GameRecord, engine: Engine, opt: AnalyzeOptions): Promise<AnalysisOutput> {
  const chess = new Chess();
  chess.loadPgn(game.pgn);
  const history = chess.history({ verbose: true });
  const fens = history.length ? [history[0].before, ...history.map((m) => m.after)] : [chess.fen()];
  const me = game.userColor;
  // % de vitória (curva do Lichess) e uma curva "plana", que continua medindo a perda
  // quando a posição já está decidida (ex.: entregar a dama com +12 ainda é um erro).
  const winPct = (sc: Score) => winPctK(sc, K_SHARP);
  const accWin = (sc: Score) => winPctK(sc, K_SHARP, 1500);
  const flatWin = (sc: Score) => winPctK(sc, K_FLAT, 4000);
  const moverDrops: number[] = [];
  const evals = new Map<number, PosEval>();

  const getEval = async (i: number) => {
    let ev = evals.get(i);
    if (!ev) {
      const turn = fens[i].split(" ")[1];
      ev = await evaluate(engine, fens[i], opt.depth, turn === me ? 3 : 2);
      evals.set(i, ev);
    }
    return ev;
  };

  const puzzles: Puzzle[] = [];
  const moves: ReviewMove[] = [];
  const ev0 = await getEval(0);
  const e0 = toWhite(scoreFor(ev0, fens[0], "w"), "w");
  const whiteWins = [accWin(e0)];
  const book = await loadBook();
  const standardStart = fens[0].startsWith("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w");
  let inBook = standardStart;
  let opening: string | undefined;

  for (let i = 0; i < history.length; i++) {
    const move = history[i];
    const mover = move.color;
    if (opt.shouldStop?.()) throw new StoppedError();
    opt.onMove?.(i, history.length);

    const evBefore = await getEval(i);
    const evAfter = await getEval(i + 1);
    const best = evBefore.lines[0];
    const played = uci(move);
    const before = scoreFor(evBefore, fens[i], mover);
    const after = scoreFor(evAfter, fens[i + 1], mover);
    const bestWin = winPct(before);
    const afterWin = winPct(after);
    const twin = evBefore.lines.find((l) => l.pv[0] === played);
    const isBest = !!best && (played === best.pv[0] || (!!twin && sameScore(twin.score, best.score)));
    const cpLoss = cpOf(before) - cpOf(after);
    const loss = isBest ? 0 : Math.max(0, bestWin - afterWin, flatWin(before) - flatWin(after));
    const second = evBefore.lines[1];
    const secondGap = second ? bestWin - winPct(second.score) : 0;
    const legalCount = new Chess(fens[i]).moves().length;
    const sac = sacrificedPiece(fens[i], fens[i + 1], move);
    const key = bookKey(fens[i + 1]);
    inBook = inBook && book.pos.has(key);
    if (inBook && key in book.ends) opening = book.names[book.ends[key]];
    const prev = moves[i - 1];
    const c = classify({
      legalCount, isBest, loss, cpLoss, winBefore: bestWin, winAfter: afterWin, secondGap, sac,
      book: inBook,
      // sacrifício que força mate (ex.: Qb8+!! na partida da Ópera) também é brilhante
      mateSac: !!sac && after.mate !== undefined && after.mate > 0 && !move.san.includes("#") && (before.mate === undefined || before.mate <= 0 || after.mate <= before.mate),
      lostMate: before.mate !== undefined && before.mate > 0 && before.mate <= 3 && !(after.mate !== undefined && after.mate > 0) && afterWin < 95,
      oppErred: !!prev && ["mistake", "blunder", "miss"].includes(prev.c),
      recapture: i > 0 && !!history[i - 1].captured && history[i - 1].to === move.to && !!move.captured,
    });

    const eWhite = toWhite(scoreFor(evAfter, fens[i + 1], "w"), "w");
    const eWhitePrev = i === 0 ? e0 : moves[i - 1].e;
    whiteWins.push(accWin(eWhite));
    const sign = mover === "w" ? 1 : -1;
    const drop = (f: (x: Score) => number) => sign * (f(eWhitePrev) - f(eWhite));
    moverDrops.push(isBest ? 0 : Math.max(0, drop(accWin), drop(flatWin)));
    const rm: ReviewMove = { u: played, s: move.san, c, e: eWhite, l: Math.round(loss) };
    if (best && !isBest) {
      rm.b = best.pv[0];
      rm.bs = sanOf(fens[i], best.pv[0]);
    }
    if (["inaccuracy", "mistake", "miss", "blunder"].includes(c)) {
      rm.bl = best?.pv.slice(0, 6);
      rm.r = evAfter.lines[0]?.pv.slice(0, 6);
    }
    if (c === "brilliant") rm.sac = sac;
    moves.push(rm);

    if (mover !== me || history.length < 6 || !best || best.pv.length === 0 || isBest) continue;

    let severity: Severity | null = null;
    if (loss >= 20) severity = "blunder";
    else if (loss >= 10) severity = "mistake";
    else if (loss >= 5 && opt.includeInaccuracies) severity = "inaccuracy";
    // Mate perdido também é erro, mesmo se ainda estiver ganhando.
    if (!severity && before.mate !== undefined && before.mate > 0 && before.mate <= 3 && !(after.mate && after.mate > 0)) {
      severity = "mistake";
    }
    if (!severity) continue;

    // Lances alternativos quase tão bons (aceitos como corretos).
    const alts = evBefore.lines
      .slice(1)
      .filter((l) => l.pv[0] && l.pv[0] !== played && bestWin - winPct(l.score) < 4 && (before.mate === undefined || (l.score.mate ?? 0) > 0))
      .map((l) => l.pv[0]);

    const isMate = before.mate !== undefined && before.mate > 0 && before.mate <= 5 && best.pv.length >= before.mate * 2 - 1;
    const solution = isMate ? best.pv.slice(0, before.mate! * 2 - 1) : [best.pv[0]];
    const moveNumber = Math.floor(i / 2) + 1;

    puzzles.push({
      id: `${game.id}#${i}`,
      gameId: game.id,
      fen: fens[i],
      prevFen: i > 0 ? fens[i - 1] : undefined,
      prevMove: i > 0 ? uci(history[i - 1]) : undefined,
      color: me,
      solution,
      alts,
      line: best.pv.slice(0, 10),
      isMate,
      played,
      playedSan: move.san,
      bestSan: sanOf(fens[i], best.pv[0]),
      refutation: evAfter.lines[0]?.pv.slice(0, 6) ?? [],
      before: toWhite(before, me),
      after: toWhite(after, me),
      loss: Math.round(loss),
      severity,
      missedWin: c === "miss" || (bestWin >= 75 && afterWin <= 60),
      moveNumber,
      phase: phaseOf(fens[i], moveNumber),
      opponent: game.opponent,
      opponentRating: game.opponentRating,
      timeClass: game.timeClass,
      date: game.endTime,
      gameUrl: game.url,
      createdAt: Date.now(),
      srs: newSRS(),
    });
  }
  const acc = gameAccuracy(whiteWins, moverDrops);
  return { puzzles, review: { v: REVIEW_VERSION, e0, moves, acc, op: opening } };
}
