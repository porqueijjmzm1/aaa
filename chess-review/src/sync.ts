// Sincronização: baixa partidas do Chess.com e analisa em segundo plano.
import { fetchRecentGames, UserNotFoundError } from "./chesscom";
import { analyzeGame, StoppedError } from "./analyzer";
import { backgroundEngine, interactiveEngine } from "./engine";
import { addPuzzles, saveReview, getGames, saveGames, settings, setLastSync, upsertGame, getPuzzles } from "./storage";
import { t } from "./i18n";

export interface SyncState {
  phase: "idle" | "fetching" | "analyzing" | "done" | "error";
  message: string;
  gameIndex: number;
  gameTotal: number;
  ply: number;
  plies: number;
  newPuzzles: number;
}

type Listener = (s: SyncState) => void;
const listeners = new Set<Listener>();
let state: SyncState = { phase: "idle", message: "", gameIndex: 0, gameTotal: 0, ply: 0, plies: 0, newPuzzles: 0 };
let stopFlag = false;
let running = false;

function set(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l(state);
}

export function syncState() {
  return state;
}
export function onSync(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function isSyncing() {
  return running;
}
export function pendingCount() {
  return getGames().filter((g) => g.status === "pending").length;
}

export async function syncGames(user: string, limit = settings().gamesToSync) {
  if (running) return;
  running = true;
  stopFlag = false;
  set({ phase: "fetching", message: t("fetchingArchives", { user }), newPuzzles: 0 });
  try {
    const known = new Set(getGames().map((g) => g.id));
    const fresh = await fetchRecentGames(user, limit, known, settings().timeClasses, (p) =>
      set({ message: p.kind === "archives" ? t("fetchingArchives", { user }) : t("fetchingMonth", { month: p.month }) }),
    );
    if (fresh.length) saveGames([...getGames(), ...fresh]);
    setLastSync(Date.now());
    running = false;
    if (pendingCount() === 0) {
      set({ phase: "done", message: fresh.length ? "" : t("noNewGames") });
      return;
    }
    await analyzePending();
  } catch (e) {
    running = false;
    set({ phase: "error", message: e instanceof UserNotFoundError ? t("userNotFound") : t("networkError") });
    throw e;
  }
}

export async function analyzePending() {
  if (running && state.phase === "analyzing") return;
  running = true;
  stopFlag = false;
  const engine = backgroundEngine();
  set({ phase: "analyzing", message: t("engineLoading") });
  await engine.whenReady();
  const queue = getGames()
    .filter((g) => g.status === "pending")
    .sort((a, b) => b.endTime - a.endTime);
  const total = queue.length;
  let found = 0;
  try {
    for (let i = 0; i < queue.length; i++) {
      const game = queue[i];
      set({ gameIndex: i + 1, gameTotal: total, ply: 0, message: t("analyzing", { i: i + 1, n: total, m: 1 }) });
      try {
        const { puzzles, review } = await analyzeGame(game, engine, {
          depth: settings().depth,
          includeInaccuracies: settings().includeInaccuracies,
          shouldStop: () => stopFlag,
          onMove: (ply, plies) => set({ ply, plies, message: t("analyzing", { i: i + 1, n: total, m: Math.floor(ply / 2) + 1 }) }),
        });
        addPuzzles(puzzles);
        saveReview(game.id, review);
        found += puzzles.length;
        upsertGame({ ...game, status: "analyzed", puzzleCount: puzzles.length, accuracy: review.acc });
        set({ newPuzzles: found });
      } catch (e) {
        if (e instanceof StoppedError) throw e;
        console.error("falha ao analisar", game.url, e);
        upsertGame({ ...game, status: "error" });
      }
    }
    set({ phase: "done", message: t("analysisDone", { p: found, n: total }) });
  } catch (e) {
    if (!(e instanceof StoppedError)) throw e;
    set({ phase: "idle", message: "" });
  } finally {
    running = false;
  }
}

export function stopAnalysis() {
  stopFlag = true;
}

export function totalPuzzles() {
  return getPuzzles().length;
}

/** Analisa uma partida agora (para a revisão de uma partida antiga, sem dados lance a lance). */
export async function analyzeNow(gameId: string, onMove?: (ply: number, total: number) => void) {
  const game = getGames().find((g) => g.id === gameId);
  if (!game || !game.pgn) throw new Error("no pgn");
  const engine = interactiveEngine();
  await engine.whenReady();
  const { puzzles, review } = await analyzeGame(game, engine, {
    depth: settings().depth,
    includeInaccuracies: settings().includeInaccuracies,
    onMove,
  });
  addPuzzles(puzzles);
  saveReview(game.id, review);
  upsertGame({ ...getGames().find((g) => g.id === gameId)!, status: "analyzed", puzzleCount: Math.max(game.puzzleCount, puzzles.length), accuracy: review.acc });
  return review;
}
