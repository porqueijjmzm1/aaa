// Sincronização: baixa partidas do Chess.com e analisa em segundo plano.
import { fetchAllGames, fetchGamePgn, UserNotFoundError } from "./chesscom";
import { analyzeGame, StoppedError } from "./analyzer";
import { backgroundEngine, interactiveEngine } from "./engine";
import { addPuzzles, saveReview, getGames, saveGames, settings, setLastSync, upsertGame, getPuzzles, getUser, quietly, type GameRecord, type GameReview } from "./storage";
import { t } from "./i18n";
import { cloudReview } from "./cloud";

export interface SyncState {
  phase: "idle" | "fetching" | "analyzing" | "done" | "error";
  message: string;
  gameIndex: number;
  gameTotal: number;
  ply: number;
  plies: number;
  newPuzzles: number;
  newGames?: number;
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

/** Busca todas as partidas do usuário (sem analisar: a análise é feita ao abrir cada partida). */
export async function syncGames(user: string) {
  if (running) return;
  running = true;
  set({ phase: "fetching", message: t("fetchingArchives", { user }), newPuzzles: 0, gameIndex: 0, gameTotal: 0, ply: 0, plies: 0 });
  try {
    const known = new Set(getGames().map((g) => g.id));
    let total = 0;
    const added = await fetchAllGames(user, known, (fresh, label, idx, months) => {
      if (fresh.length) saveGames([...getGames(), ...fresh]);
      total += fresh.length;
      set({ message: t("fetchingMonth", { month: label }) + ` · ${t("gamesFound", { n: total })}`, gameIndex: idx, gameTotal: months, newGames: total });
    });
    setLastSync(Date.now());
    set({ phase: "done", message: added ? t("gamesSynced", { n: added }) : t("noNewGames") });
  } catch (e) {
    set({ phase: "error", message: e instanceof UserNotFoundError ? t("userNotFound") : t("networkError") });
    throw e;
  } finally {
    running = false;
  }
}

/** Garante que temos os lances (PGN) da partida, baixando do Chess.com se preciso. */
export async function ensurePgn(game: GameRecord): Promise<GameRecord> {
  if (game.pgn) return game;
  const pgn = await fetchGamePgn(game, getUser());
  const updated = { ...(getGames().find((g) => g.id === game.id) ?? game), pgn };
  upsertGame(updated);
  return updated;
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

const inflight = new Map<string, { promise: Promise<GameReview>; listeners: Set<(ply: number, total: number) => void> }>();

export function isAnalyzing(gameId: string) {
  return inflight.has(gameId);
}

/** Analisa uma partida agora (ao abrir a revisão). Reaproveita uma análise já em andamento. */
export function analyzeNow(gameId: string, onMove?: (ply: number, total: number) => void): Promise<GameReview> {
  const running = inflight.get(gameId);
  if (running) {
    if (onMove) running.listeners.add(onMove);
    return running.promise;
  }
  const listeners = new Set<(ply: number, total: number) => void>();
  if (onMove) listeners.add(onMove);
  const promise = (async () => {
    const found = getGames().find((g) => g.id === gameId);
    if (!found) throw new Error("no game");
    // partida antiga já analisada antes: tenta trazer a revisão da conta em vez de analisar de novo
    const saved = await cloudReview(gameId);
    if (saved) {
      quietly(() => saveReview(gameId, saved));
      upsertGame({ ...getGames().find((g) => g.id === gameId)!, status: "analyzed", accuracy: saved.acc });
      return saved;
    }
    const game = await ensurePgn(found);
    const engine = interactiveEngine();
    await engine.whenReady();
    const { puzzles, review } = await analyzeGame(game, engine, {
      depth: settings().depth,
      includeInaccuracies: settings().includeInaccuracies,
      onMove: (ply, total) => listeners.forEach((l) => l(ply, total)),
    });
    addPuzzles(puzzles);
    saveReview(game.id, review);
    upsertGame({ ...getGames().find((g) => g.id === gameId)!, status: "analyzed", puzzleCount: puzzles.length, accuracy: review.acc });
    return review;
  })().finally(() => inflight.delete(gameId));
  inflight.set(gameId, { promise, listeners });
  return promise;
}
