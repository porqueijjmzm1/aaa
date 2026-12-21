// Persistência local (localStorage). Nada sai do navegador.

export type TimeClass = "bullet" | "blitz" | "rapid" | "daily";
export type Severity = "blunder" | "mistake" | "inaccuracy";

export interface Settings {
  lang: "pt" | "en";
  sound: boolean;
  volume: number; // 0..1
  voice: boolean;
  voiceURI: string; // "" = padrão
  voiceRate: number; // 0.6..1.6
  rate2?: boolean; // já migrou para a velocidade padrão nova
  depth: number;
  includeInaccuracies: boolean;
  timeClasses: TimeClass[];
  gamesToSync: number;
  autoSync: boolean;
  boardTheme: "green" | "brown" | "blue";
  narration: "all" | "errors" | "off"; // narração na revisão de partidas
  voiceEngine: "neural" | "system"; // voz neural (natural) ou do sistema
  statsRange: StatsRange; // período das estatísticas (taxa de vitórias, rating, resultados)
}

export interface StatsRange {
  mode: "all" | "7" | "30" | "90" | "365" | "since" | "custom";
  from?: number; // "since": momento em que começou a contar; "custom": início
  to?: number; // "custom": fim (inclusive, fim do dia)
}

export interface GameRecord {
  id: string; // url da partida
  url: string;
  pgn: string; // vazio até a partida ser analisada
  archive?: string; // URL do arquivo mensal no Chess.com
  how?: string; // como terminou (checkmated, resigned, timeout, agreed…)
  endTime: number; // ms
  timeClass: TimeClass;
  timeControl: string;
  userColor: "w" | "b";
  opponent: string;
  opponentRating: number;
  userRating: number;
  result: "win" | "loss" | "draw";
  status: "pending" | "analyzed" | "error";
  puzzleCount: number;
  accuracy?: { w: number; b: number };
}

export interface SRS {
  reps: number; // acertos seguidos
  ease: number;
  interval: number; // dias
  due: number; // timestamp ms
  lapses: number;
  seen: number;
  lastSeen: number;
  lastResult: "" | "correct" | "hint" | "wrong";
  solved?: number; // resolvido sem ajuda: não volta mais na fila
}

/** Score do ponto de vista das brancas. */
export interface Score {
  cp?: number;
  mate?: number;
}

export interface Puzzle {
  id: string;
  gameId: string;
  fen: string; // posição antes do lance do usuário
  prevFen?: string; // posição antes do último lance do adversário (para animar)
  prevMove?: string;
  color: "w" | "b"; // quem joga (o usuário)
  solution: string[]; // lances UCI alternando usuário/adversário (começa com o usuário)
  alts: string[]; // outros lances do usuário quase tão bons quanto a solução (aceitos de cara)
  line: string[]; // continuação principal do Stockfish a partir da posição (UCI)
  isMate: boolean;
  played: string; // UCI do lance da partida
  playedSan: string;
  bestSan: string;
  refutation: string[]; // melhor resposta do adversário após o erro (UCI)
  before: Score;
  after: Score;
  loss: number; // perda em % de vitória
  severity: Severity;
  missedWin: boolean;
  moveNumber: number;
  phase: "opening" | "middlegame" | "endgame";
  opponent: string;
  opponentRating: number;
  timeClass: TimeClass;
  date: number;
  gameUrl: string;
  createdAt: number;
  srs: SRS;
}

export type MoveClass =
  | "brilliant" | "great" | "best" | "excellent" | "good" | "book" | "forced"
  | "inaccuracy" | "mistake" | "miss" | "blunder";

/** Um lance analisado (chaves curtas para economizar espaço). */
export interface ReviewMove {
  u: string; // UCI jogado
  s: string; // SAN jogado
  c: MoveClass;
  e: Score; // avaliação depois do lance (ponto de vista das brancas)
  l: number; // perda em % de vitória de quem jogou
  b?: string; // melhor lance (UCI) na posição anterior
  bs?: string; // melhor lance (SAN)
  bl?: string[]; // linha do melhor lance (só para imprecisões/erros)
  r?: string[]; // refutação: melhor resposta do adversário depois do lance
  sac?: string; // peça sacrificada (lances brilhantes)
}

/** Versão do algoritmo de análise: revisões antigas são refeitas automaticamente. */
export const REVIEW_VERSION = 2;

export interface GameReview {
  v: number;
  op?: string; // nome da abertura
  e0: Score;
  moves: ReviewMove[];
  acc: { w: number; b: number };
}

export interface Stats {
  streak: number;
  bestStreak: number;
  day: string; // YYYY-MM-DD
  solvedToday: number;
  attemptsToday: number;
}

const K = {
  settings: "ri.settings",
  user: "ri.user",
  games: "ri.games",
  puzzles: "ri.puzzles",
  stats: "ri.stats",
  lastSync: "ri.lastSync",
};

const defaultSettings: Settings = {
  lang: "pt",
  sound: true,
  volume: 0.7,
  voice: true,
  voiceURI: "",
  voiceRate: 1.2,
  depth: 16,
  includeInaccuracies: false,
  timeClasses: ["bullet", "blitz", "rapid", "daily"],
  gamesToSync: 25,
  autoSync: true,
  boardTheme: "green",
  narration: "all",
  voiceEngine: "neural",
  statsRange: { mode: "all" },
};

// ---------- avisos de mudança (para a sincronização da conta) ----------
export type ChangeKind = "main" | "puzzles" | "review";
type ChangeFn = (kind: ChangeKind, ids?: string[]) => void;
const changeFns = new Set<ChangeFn>();
let muted = 0;
export function onLocalChange(fn: ChangeFn) {
  changeFns.add(fn);
  return () => changeFns.delete(fn);
}
/** Executa `fn` sem avisar a sincronização (usado ao aplicar dados vindos da nuvem). */
export function quietly<T>(fn: () => T): T {
  muted++;
  try {
    return fn();
  } finally {
    muted--;
  }
}
function changed(kind: ChangeKind, ids?: string[]) {
  if (muted) return;
  if (kind === "main") localStorage.setItem("ri.localAt", String(Date.now()));
  changeFns.forEach((f) => f(kind, ids));
}
export function localMainAt(): number {
  return Number(localStorage.getItem("ri.localAt") || 0);
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function isQuota(e: unknown) {
  const n = (e as { name?: string })?.name ?? "";
  return n === "QuotaExceededError" || n === "NS_ERROR_DOM_QUOTA_REACHED" || (e as { code?: number })?.code === 22;
}

/**
 * Libera espaço no localStorage, do mais barato ao mais caro. Devolve false quando não há mais o que liberar.
 * 1) revisões de versões antigas do analisador (seriam refeitas de qualquer jeito)
 * 2) PGN das partidas (é baixado de novo do Chess.com quando preciso)
 * 3) as revisões mais antigas (ficam na conta, se houver, e podem ser refeitas)
 */
function freeSpace(step: number): boolean {
  if (step === 0) {
    let freed = false;
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(RV)) continue;
      try {
        const r = JSON.parse(localStorage.getItem(k) || "null") as GameReview | null;
        if (!r || r.v !== REVIEW_VERSION) {
          localStorage.removeItem(k);
          freed = true;
        }
      } catch {
        localStorage.removeItem(k);
        freed = true;
      }
    }
    return freed;
  }
  if (step === 1) {
    const games = getGames();
    if (!games.some((g) => g.pgn)) return false;
    localStorage.setItem(K.games, packGames(games.map((g) => (g.pgn ? { ...g, pgn: "" } : g))));
    return true;
  }
  const ids = reviewIds();
  if (ids.length < 2) return false;
  const end = new Map(getGames().map((g) => [g.id, g.endTime]));
  ids.sort((a, b) => (end.get(a) ?? 0) - (end.get(b) ?? 0));
  for (const id of ids.slice(0, Math.max(1, Math.ceil(ids.length / 5)))) localStorage.removeItem(RV + id);
  return true;
}

/** Grava com tolerância a falta de espaço: libera o que for preciso e tenta de novo. */
function setRaw(key: string, raw: string | ((step: number) => string)) {
  const value = (step: number) => (typeof raw === "string" ? raw : raw(step));
  for (let step = 0; ; step++) {
    try {
      localStorage.setItem(key, value(step));
      return;
    } catch (e) {
      if (!isQuota(e)) throw e;
      if (step > 12) throw e;
      if (!freeSpace(Math.min(step, 2)) && step >= 2) throw e;
    }
  }
}

function write(key: string, value: unknown) {
  if (key === K.games) {
    // se faltar espaço, as partidas passam a ser gravadas sem PGN
    const games = value as GameRecord[];
    setRaw(key, (step) => packGames(step >= 2 ? games.map((g) => (g.pgn ? { ...g, pgn: "" } : g)) : games));
    return;
  }
  setRaw(key, JSON.stringify(value));
}

let settingsCache: Settings | null = null;
export function settings(): Settings {
  if (!settingsCache) {
    settingsCache = { ...defaultSettings, ...read<Partial<Settings>>(K.settings, {}) };
    if (settingsCache.depth < 16) settingsCache.depth = 16; // profundidade antiga (12) era rasa demais
    if (!settingsCache.rate2) {
      // velocidade padrão antiga (1,05×) era lenta: quem não mexeu passa para a nova
      if (Math.abs(settingsCache.voiceRate - 1.05) < 0.001) settingsCache.voiceRate = 1.2;
      settingsCache.rate2 = true;
    }
  }
  return settingsCache;
}
export function saveSettings(patch: Partial<Settings>) {
  settingsCache = { ...settings(), ...patch };
  write(K.settings, settingsCache);
  changed("main");
}

export function getUser(): string {
  return read<string>(K.user, "");
}
export function setUser(u: string) {
  write(K.user, u);
  changed("main");
}

// Partidas gravadas de forma compacta: sem campos repetidos ou que dá para recalcular
// (url = id, arquivo mensal = data da partida, PGN vazio). Os dados de resultado ficam todos.
type PackedGame = Omit<GameRecord, "url" | "pgn" | "archive"> & { url?: string; pgn?: string; archive?: string };
function packGames(games: GameRecord[]): string {
  return JSON.stringify(
    games.map((g) => {
      const { url, pgn, archive, ...rest } = g;
      const p: PackedGame = rest;
      if (url !== g.id) p.url = url;
      if (pgn) p.pgn = pgn;
      if (archive && !archive.endsWith(`/${archiveMonth(g.endTime)}`)) p.archive = archive;
      return p;
    }),
  );
}
function archiveMonth(t: number) {
  const d = new Date(t);
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function getGames(): GameRecord[] {
  return read<PackedGame[]>(K.games, []).map((g) => ({ ...g, url: g.url ?? g.id, pgn: g.pgn ?? "" }));
}
export function saveGames(games: GameRecord[]) {
  write(K.games, games);
}
export function upsertGame(game: GameRecord) {
  const games = getGames();
  const i = games.findIndex((g) => g.id === game.id);
  if (i >= 0) games[i] = game;
  else games.push(game);
  saveGames(games);
}

let puzzleCache: Puzzle[] | null = null;
export function getPuzzles(): Puzzle[] {
  if (!puzzleCache) puzzleCache = read<Puzzle[]>(K.puzzles, []);
  return puzzleCache;
}
export function savePuzzles(p: Puzzle[], ids?: string[]) {
  puzzleCache = p;
  write(K.puzzles, p);
  changed("puzzles", ids ?? p.map((x) => x.id));
}
export function addPuzzles(list: Puzzle[]) {
  const existing = new Set(getPuzzles().map((p) => p.id));
  const add = list.filter((p) => !existing.has(p.id));
  savePuzzles([...getPuzzles(), ...add], add.map((p) => p.id));
}
export function updatePuzzle(p: Puzzle) {
  savePuzzles(getPuzzles().map((x) => (x.id === p.id ? p : x)), [p.id]);
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
export function getStats(): Stats {
  const s = read<Stats>(K.stats, { streak: 0, bestStreak: 0, day: today(), solvedToday: 0, attemptsToday: 0 });
  if (s.day !== today()) return { ...s, day: today(), solvedToday: 0, attemptsToday: 0 };
  return s;
}
export function saveStats(s: Stats) {
  write(K.stats, s);
  changed("main");
}

export function getLastSync(): number {
  return read<number>(K.lastSync, 0);
}
export function setLastSync(ts: number) {
  write(K.lastSync, ts);
}

const RV = "ri.rv.";
export function reviewIds(): string[] {
  return Object.keys(localStorage).filter((k) => k.startsWith(RV)).map((k) => k.slice(RV.length));
}
export function getReview(gameId: string): GameReview | null {
  const r = read<GameReview | null>(RV + gameId, null);
  return r && r.v === REVIEW_VERSION ? r : null;
}
/** Quantas partidas guardam análise e lances completos neste navegador (as mais recentes). */
export const KEEP_FULL = 30;

/** Ids das partidas mais recentes, que podem guardar dados completos. */
export function recentIds(n = KEEP_FULL): Set<string> {
  return new Set([...getGames()].sort((a, b) => b.endTime - a.endTime).slice(0, n).map((g) => g.id));
}

/**
 * Mantém análise completa e lances só das partidas mais recentes. Das antigas fica o resumo
 * (resultado, adversário, rating, precisão), que é o que as estatísticas usam.
 * Ao abrir uma antiga, ela é baixada da conta ou analisada de novo.
 */
export function pruneOld(keep?: string) {
  const games = getGames();
  const end = new Map(games.map((g) => [g.id, g.endTime]));
  const ids = reviewIds().sort((a, b) => (end.get(b) ?? 0) - (end.get(a) ?? 0));
  const kept = new Set(ids.slice(0, KEEP_FULL));
  if (keep) kept.add(keep);
  for (const id of ids) if (!kept.has(id)) localStorage.removeItem(RV + id);
  if (games.some((g) => g.pgn && !kept.has(g.id))) {
    try {
      setRaw(K.games, packGames(games.map((g) => (g.pgn && !kept.has(g.id) ? { ...g, pgn: "" } : g))));
    } catch {
      /* nada */
    }
  }
}

export function saveReview(gameId: string, r: GameReview) {
  try {
    setRaw(RV + gameId, JSON.stringify(r));
  } catch (e) {
    console.warn("sem espaço para salvar a revisão", e);
  }
  pruneOld(gameId);
  changed("review", [gameId]);
}

/** Remove revisões de versões antigas (ocupam espaço e nunca mais são usadas). */
export function cleanupStorage() {
  try {
    freeSpace(0);
    pruneOld();
    setRaw(K.games, packGames(getGames())); // regrava no formato compacto
  } catch {
    /* nada */
  }
}

export function resetAll() {
  for (const k of [K.user, K.games, K.puzzles, K.stats, K.lastSync]) localStorage.removeItem(k);
  for (const k of Object.keys(localStorage)) if (k.startsWith(RV)) localStorage.removeItem(k);
  puzzleCache = null;
}
