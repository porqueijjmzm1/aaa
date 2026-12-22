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
      // "no-cache": sempre confere com o Chess.com (o navegador podia devolver uma lista velha, sem as partidas novas)
      const res = await fetch(url, { cache: "no-cache" });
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

function toRecord(g: ApiGame, user: string, archive: string): GameRecord | null {
  if (g.rules !== "chess" || !g.pgn) return null;
  const isWhite = g.white.username.toLowerCase() === user.toLowerCase();
  const me = isWhite ? g.white : g.black;
  const opp = isWhite ? g.black : g.white;
  const result: GameRecord["result"] = me.result === "win" ? "win" : DRAW_RESULTS.has(me.result) ? "draw" : "loss";
  return {
    id: g.url,
    url: g.url,
    pgn: "", // os lances são baixados só quando a partida for analisada
    archive,
    how: result === "win" ? opp.result : me.result,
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

const monthCache = new Map<string, ApiGame[]>();
async function getMonth(url: string): Promise<ApiGame[]> {
  const hit = monthCache.get(url);
  if (hit) return hit;
  const { games } = await getJson<{ games: ApiGame[] }>(url);
  monthCache.set(url, games);
  return games;
}

/**
 * Busca TODAS as partidas do usuário, do mês mais recente para o mais antigo.
 * Em sincronizações seguintes, para assim que encontra meses já conhecidos.
 * `onMonth` recebe as partidas novas de cada mês (para a lista aparecer aos poucos).
 */
/** O que o Chess.com devolveu no último sync (para diagnosticar partidas que não aparecem). */
export const lastFetch = { user: "", month: "", newest: 0, total: 0, skipped: 0, at: 0 };

export async function fetchAllGames(
  user: string,
  knownIds: Set<string>,
  onMonth: (games: GameRecord[], label: string, index: number, total: number) => void,
): Promise<number> {
  // "?t=" evita que o cache do servidor do Chess.com devolva uma versão de minutos/horas atrás
  const bust = `?t=${Math.floor(Date.now() / 1000)}`;
  const { archives } = await getJson<{ archives: string[] }>(`${API}/player/${encodeURIComponent(user.toLowerCase())}/games/archives${bust}`);
  const months = [...archives].reverse();
  let added = 0;
  let knownStreak = 0;
  for (let i = 0; i < months.length; i++) {
    const url = months[i];
    const [y, m] = url.split("/").slice(-2);
    // sem cache aqui: no primeiro sync são todos os meses (só guardamos os dados leves)
    // os dois meses mais recentes mudam: pede a versão mais nova
    const { games } = await getJson<{ games: ApiGame[] }>(i < 2 ? url + bust : url);
    if (i === 0) {
      monthCache.set(url, games);
      Object.assign(lastFetch, {
        user,
        month: `${m}/${y}`,
        newest: games.reduce((mx, g) => Math.max(mx, g.end_time * 1000), 0),
        total: games.length,
        skipped: games.filter((g) => g.rules !== "chess" || !g.pgn).length,
        at: Date.now(),
      });
    }
    const fresh: GameRecord[] = [];
    let knownHere = 0;
    for (const g of games) {
      if (knownIds.has(g.url)) {
        knownHere++;
        continue;
      }
      const rec = toRecord(g, user, url);
      if (rec) fresh.push(rec);
    }
    added += fresh.length;
    onMonth(fresh, `${m}/${y}`, i + 1, months.length);
    // depois do primeiro sync, meses inteiros já conhecidos significam que o resto também é
    knownStreak = fresh.length === 0 && knownHere > 0 ? knownStreak + 1 : 0;
    if (knownIds.size > 0 && knownStreak >= 2) break;
  }
  return added;
}

/** Baixa o PGN de uma partida (pelo arquivo mensal do Chess.com). */
export async function fetchGamePgn(game: GameRecord, user: string): Promise<string> {
  let archive = game.archive;
  if (!archive) {
    const d = new Date(game.endTime);
    archive = `${API}/player/${encodeURIComponent(user.toLowerCase())}/games/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  let found = (await getMonth(archive)).find((g) => g.url === game.url);
  if (!found) {
    // o mês guardado pode ser de antes da partida: baixa de novo
    const { games } = await getJson<{ games: ApiGame[] }>(`${archive}?t=${Math.floor(Date.now() / 1000)}`);
    monthCache.set(archive, games);
    found = games.find((g) => g.url === game.url);
  }
  if (!found?.pgn) throw new Error("game not found");
  return found.pgn;
}

export async function checkUser(user: string): Promise<string> {
  const p = await getJson<{ username: string }>(`${API}/player/${encodeURIComponent(user.toLowerCase())}`);
  return p.username;
}
