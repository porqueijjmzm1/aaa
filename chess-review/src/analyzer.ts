// Analisa uma partida com o Stockfish e transforma os erros do usuário em puzzles.
import { Chess, type Move } from "chess.js";
import { Engine, winPct, negate, type AnalysisResult } from "./engine";
import type { GameRecord, GameReview, MoveClass, Puzzle, ReviewMove, Score, Severity } from "./storage";
import { newSRS } from "./srs";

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

/** Precisão de um lance a partir da perda de % de vitória (fórmula do Lichess). */
function moveAccuracy(loss: number) {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669));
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

function classify(o: {
  ply: number; legalCount: number; isBest: boolean; loss: number; winBefore: number; winAfter: number;
  secondGap: number; sac?: string; standardStart: boolean; mate: boolean; lostMate: boolean;
}): MoveClass {
  const { ply, legalCount, isBest, loss, winBefore, winAfter, secondGap, sac } = o;
  if (legalCount === 1) return "forced";
  if (loss >= 30) return "blunder";
  if ((winBefore >= 75 && winAfter <= 60 && loss >= 10) || o.lostMate) return "miss";
  if (loss >= 20) return "mistake";
  if (loss >= 10) return "inaccuracy";
  if (sac && loss <= 2 && winAfter >= 50 && winBefore <= 95) return "brilliant";
  if (o.standardStart && ply < 12 && loss < 3 && winBefore > 35 && winBefore < 65 && !o.mate) return "book";
  if (isBest && secondGap >= 15 && winBefore > 10 && winBefore < 95) return "great";
  if (isBest || loss < 1) return "best";
  if (loss < 3) return "excellent";
  return "good";
}

export async function analyzeGame(game: GameRecord, engine: Engine, opt: AnalyzeOptions): Promise<AnalysisOutput> {
  const chess = new Chess();
  chess.loadPgn(game.pgn);
  const history = chess.history({ verbose: true });
  const fens = history.length ? [history[0].before, ...history.map((m) => m.after)] : [chess.fen()];
  const me = game.userColor;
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
  const accSum = { w: 0, b: 0 };
  const accN = { w: 0, b: 0 };
  const ev0 = await getEval(0);
  const e0 = toWhite(scoreFor(ev0, fens[0], "w"), "w");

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
    const isBest = !!best && played === best.pv[0];
    const loss = isBest ? 0 : Math.max(0, bestWin - afterWin);
    const second = evBefore.lines[1];
    const secondGap = second ? bestWin - winPct(second.score) : 0;
    const legalCount = new Chess(fens[i]).moves().length;
    const sac = sacrificedPiece(fens[i], fens[i + 1], move);
    const c = classify({
      ply: i, legalCount, isBest, loss, winBefore: bestWin, winAfter: afterWin, secondGap, sac,
      standardStart: fens[0].startsWith("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w"),
      mate: move.san.includes("#"),
      lostMate: before.mate !== undefined && before.mate > 0 && before.mate <= 3 && !(after.mate !== undefined && after.mate > 0),
    });

    accSum[mover] += moveAccuracy(loss);
    accN[mover]++;
    const rm: ReviewMove = { u: played, s: move.san, c, e: toWhite(scoreFor(evAfter, fens[i + 1], "w"), "w"), l: Math.round(loss) };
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
    if (loss >= 30) severity = "blunder";
    else if (loss >= 20) severity = "mistake";
    else if (loss >= 10 && opt.includeInaccuracies) severity = "inaccuracy";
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
      missedWin: bestWin >= 75 && afterWin <= 60,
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
  const acc = {
    w: accN.w ? Math.round((accSum.w / accN.w) * 10) / 10 : 0,
    b: accN.b ? Math.round((accSum.b / accN.b) * 10) / 10 : 0,
  };
  return { puzzles, review: { v: 1, e0, moves, acc } };
}
