// Cliente da API pública do Chess.com (https://www.chess.com/news/view/published-data-api)
import type { GameRecord, TimeClass } from "./storage";

const API = "https://api.chess.com/pub";

export class UserNotFoundError extends Error {}

interface ApiPlayer {
  username: string;
  rating: number;
  result: string;
}
interface ApiGame {
  url: string;
  pgn?: string;
  time_control: string;
  end_time: number;
  rated: boolean;
  time_class: string;
  rules: string;
  white: ApiPlayer;
  black: ApiPlayer;
}

async function getJson<T>(url: string): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) throw new UserNotFoundError(url);
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as T;
    } catch (e) {
      if (e instanceof UserNotFoundError) throw e;
      lastErr = e;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastErr;
}

const DRAW_RESULTS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);

function toRecord(g: ApiGame, user: string): GameRecord | null {
  if (g.rules !== "chess" || !g.pgn) return null;
  const isWhite = g.white.username.toLowerCase() === user.toLowerCase();
  const me = isWhite ? g.white : g.black;
  const opp = isWhite ? g.black : g.white;
  const result: GameRecord["result"] = me.result === "win" ? "win" : DRAW_RESULTS.has(me.result) ? "draw" : "loss";
  return {
    id: g.url,
    url: g.url,
    pgn: g.pgn,
    endTime: g.end_time * 1000,
    timeClass: (["bullet", "blitz", "rapid", "daily"].includes(g.time_class) ? g.time_class : "rapid") as TimeClass,
    timeControl: g.time_control,
    userColor: isWhite ? "w" : "b",
    opponent: opp.username,
    opponentRating: opp.rating,
    userRating: me.rating,
    result,
    status: "pending",
    puzzleCount: 0,
  };
}

export interface FetchProgress {
  (msg: { kind: "archives" } | { kind: "month"; month: string }): void;
}

/**
 * Busca as partidas mais recentes do usuário (do mês mais novo para o mais antigo)
 * até juntar `limit` partidas novas (ignorando `knownIds`).
 */
export async function fetchRecentGames(
  user: string,
  limit: number,
  knownIds: Set<string>,
  timeClasses: TimeClass[],
  onProgress?: FetchProgress,
): Promise<GameRecord[]> {
  onProgress?.({ kind: "archives" });
  const { archives } = await getJson<{ archives: string[] }>(`${API}/player/${encodeURIComponent(user.toLowerCase())}/games/archives`);
  const out: GameRecord[] = [];
  let consecutiveKnownMonths = 0;
  for (const monthUrl of [...archives].reverse()) {
    const [y, m] = monthUrl.split("/").slice(-2);
    onProgress?.({ kind: "month", month: `${m}/${y}` });
    const { games } = await getJson<{ games: ApiGame[] }>(monthUrl);
    let newInMonth = 0;
    for (const g of [...games].sort((a, b) => b.end_time - a.end_time)) {
      if (knownIds.has(g.url)) continue;
      const rec = toRecord(g, user);
      if (!rec || !timeClasses.includes(rec.timeClass)) continue;
      out.push(rec);
      newInMonth++;
      if (out.length >= limit) return out;
    }
    // Se meses inteiros já estão sincronizados, não precisa voltar mais no tempo.
    consecutiveKnownMonths = newInMonth === 0 && games.length > 0 ? consecutiveKnownMonths + 1 : 0;
    if (knownIds.size > 0 && consecutiveKnownMonths >= 2) break;
  }
  return out;
}

export async function checkUser(user: string): Promise<string> {
  const p = await getJson<{ username: string }>(`${API}/player/${encodeURIComponent(user.toLowerCase())}`);
  return p.username;
}
