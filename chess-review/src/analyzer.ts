// Analisa uma partida com o Stockfish e transforma os erros do usuário em puzzles.
import { Chess, type Move } from "chess.js";
import { Engine, winPct, negate, type AnalysisResult } from "./engine";
import type { GameRecord, Puzzle, Score, Severity } from "./storage";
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

export async function analyzeGame(game: GameRecord, engine: Engine, opt: AnalyzeOptions): Promise<Puzzle[]> {
  const chess = new Chess();
  chess.loadPgn(game.pgn);
  const history = chess.history({ verbose: true });
  if (history.length < 6) return [];
  const fens = [history[0].before, ...history.map((m) => m.after)];
  const me = game.userColor;
  const evals = new Map<number, PosEval>();

  const getEval = async (i: number) => {
    let ev = evals.get(i);
    if (!ev) {
      const turn = fens[i].split(" ")[1];
      ev = await evaluate(engine, fens[i], opt.depth, turn === me ? 3 : 1);
      evals.set(i, ev);
    }
    return ev;
  };

  const puzzles: Puzzle[] = [];
  for (let i = 0; i < history.length; i++) {
    const move = history[i];
    if (move.color !== me) continue;
    if (opt.shouldStop?.()) throw new StoppedError();
    opt.onMove?.(i, history.length);

    const evBefore = await getEval(i);
    const evAfter = await getEval(i + 1);
    const best = evBefore.lines[0];
    if (!best || best.pv.length === 0) continue;
    const played = uci(move);
    if (played === best.pv[0]) continue;

    const before = scoreFor(evBefore, fens[i], me);
    const after = scoreFor(evAfter, fens[i + 1], me);
    const bestWin = winPct(before);
    const afterWin = winPct(after);
    const loss = bestWin - afterWin;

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
  return puzzles;
}
