// Conta com Firebase (Auth + Firestore). Carregado sob demanda por cloud.ts.
//
// Estrutura no Firestore (cada pessoa só acessa users/{uid}/…):
//   users/{uid}                 → usuário do Chess.com, ajustes, estatísticas, índice das revisões
//   users/{uid}/puzzles/c0..c15 → exercícios (com o progresso de cada um), em 16 pedaços
//   users/{uid}/reviews/{id}    → revisão de cada partida analisada
import { initializeApp } from "firebase/app";
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup, sendPasswordResetEmail, signOut, type Auth, type User,
} from "firebase/auth";
import { initializeFirestore, connectFirestoreEmulator, doc, getDoc, getDocs, setDoc, collection, writeBatch, type Firestore } from "firebase/firestore/lite";
import { firebaseConfig } from "./firebase-config";
import { setCloudState } from "./cloud";
import {
  getGames, getPuzzles, getReview, getStats, getUser, localMainAt, onLocalChange, quietly, reviewIds, saveGames, savePuzzles,
  saveReview, saveSettings, REVIEW_VERSION, recentIds, KEEP_FULL, saveStats, setUser, settings, type GameRecord, type GameReview, type Puzzle, type Settings, type Stats,
} from "./storage";
import { lang } from "./i18n";

const CHUNKS = 16;
const L = (pt: string, en: string) => (lang() === "pt" ? pt : en);

let auth: Auth;
let db: Firestore;
let uid: string | null = null;
let ready: Promise<void>;

function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
const chunkOf = (id: string) => hash(id) % CHUNKS;
const reviewDocId = (gameId: string) => gameId.replace(/[^A-Za-z0-9_-]/g, "_").slice(-140);

interface MainDoc {
  chessUser?: string;
  settings?: Settings;
  stats?: Stats;
  updatedAt?: number;
  reviews?: Record<string, string>; // id do documento → id da partida
}

export function init() {
  const emu = localStorage.getItem("ri.fbemu") === "1";
  const app = initializeApp(firebaseConfig ?? { apiKey: "demo-key", projectId: "demo-revisao", authDomain: "localhost" });
  auth = getAuth(app);
  db = initializeFirestore(app, { ignoreUndefinedProperties: true });
  if (emu) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
  }
  onLocalChange(markDirty);
  ready = new Promise((resolve) => {
    onAuthStateChanged(auth, (user) => {
      void onUser(user).finally(resolve);
    });
  });
  return ready;
}

async function onUser(user: User | null) {
  uid = user?.uid ?? null;
  if (!user) {
    setCloudState({ status: "signedout", email: undefined, name: undefined });
    return;
  }
  setCloudState({ status: "syncing", email: user.email ?? undefined, name: user.displayName ?? undefined, error: undefined });
  try {
    await pullAndMerge();
    setCloudState({ status: "synced", lastSync: Date.now() });
    window.dispatchEvent(new CustomEvent("cloud-pulled"));
  } catch (e) {
    console.error(e);
    setCloudState({ status: "error", error: L("Não foi possível sincronizar.", "Couldn't sync.") });
  }
}

// ---------- mescla ----------
function mergePuzzle(a: Puzzle, b: Puzzle): Puzzle {
  const base = (b.srs.lastSeen ?? 0) > (a.srs.lastSeen ?? 0) ? b : a;
  const solvedAll = [a.srs.solved, b.srs.solved].filter((x): x is number => !!x);
  return solvedAll.length ? { ...base, srs: { ...base.srs, solved: Math.min(...solvedAll) } } : base;
}

function mergeStats(local: Stats, remote?: Stats): Stats {
  if (!remote) return local;
  const sameDay = remote.day === local.day;
  return {
    streak: Math.max(local.streak, remote.streak),
    bestStreak: Math.max(local.bestStreak, remote.bestStreak),
    day: local.day,
    solvedToday: sameDay ? Math.max(local.solvedToday, remote.solvedToday) : local.solvedToday,
    attemptsToday: sameDay ? Math.max(local.attemptsToday, remote.attemptsToday) : local.attemptsToday,
  };
}

function gameMeta(gameId: string): GameRecord | undefined {
  const g = getGames().find((x) => x.id === gameId);
  return g ? { ...g, pgn: "" } : undefined;
}

async function pullAndMerge() {
  if (!uid) return;
  const mainRef = doc(db, "users", uid);
  const snap = await getDoc(mainRef);
  const remote = (snap.exists() ? snap.data() : {}) as MainDoc;

  // usuário, ajustes, estatísticas: vale o mais recente
  const remoteNewer = (remote.updatedAt ?? 0) > localMainAt() || !getUser();
  quietly(() => {
    if (remoteNewer && remote.chessUser) setUser(remote.chessUser);
    if (remoteNewer && remote.settings) saveSettings({ ...remote.settings });
    saveStats(mergeStats(getStats(), remote.stats));
  });
  if (remoteNewer && remote.updatedAt) localStorage.setItem("ri.localAt", String(remote.updatedAt));

  // exercícios
  const chunkSnap = await getDocs(collection(db, "users", uid, "puzzles"));
  const remoteChunks = new Map<number, Puzzle[]>();
  chunkSnap.forEach((d) => remoteChunks.set(Number(d.id.slice(1)), (d.data().list ?? []) as Puzzle[]));
  const merged = new Map<string, Puzzle>();
  for (const p of getPuzzles()) merged.set(p.id, p);
  for (const list of remoteChunks.values()) for (const p of list) merged.set(p.id, merged.has(p.id) ? mergePuzzle(merged.get(p.id)!, p) : p);
  const all = [...merged.values()];
  quietly(() => savePuzzles(all));
  const byChunk = new Map<number, Puzzle[]>();
  for (const p of all) {
    const c = chunkOf(p.id);
    if (!byChunk.has(c)) byChunk.set(c, []);
    byChunk.get(c)!.push(p);
  }
  for (const [c, list] of byChunk) {
    const sortIt = (l: Puzzle[]) => JSON.stringify([...l].sort((a, b) => (a.id < b.id ? -1 : 1)));
    if (sortIt(list) !== sortIt(remoteChunks.get(c) ?? [])) dirty.chunks.add(c);
  }

  // revisões: baixa as que faltam aqui, envia as que faltam lá
  const index = remote.reviews ?? {};
  const local = new Set(reviewIds());
  // só baixa as revisões das partidas mais recentes (as antigas vêm sob demanda, ao abrir)
  const recent = recentIds();
  const known = new Set(getGames().map((g) => g.id));
  let unknownLeft = KEEP_FULL;
  for (const [docId, gameId] of Object.entries(index)) {
    if (local.has(gameId) && getReview(gameId)) continue;
    if (known.has(gameId) ? !recent.has(gameId) : unknownLeft-- <= 0) continue;
    const r = await getDoc(doc(db, "users", uid, "reviews", docId));
    if (!r.exists()) continue;
    const data = r.data() as { review: GameReview; game?: GameRecord };
    if (data.review?.v !== REVIEW_VERSION) continue; // revisão antiga: será refeita ao abrir
    quietly(() => saveReview(gameId, data.review));
    // relê a lista agora (a sincronização com o Chess.com pode ter acrescentado partidas enquanto baixávamos)
    const games = getGames();
    const i = games.findIndex((g) => g.id === gameId);
    if (i >= 0) games[i] = { ...games[i], status: "analyzed", accuracy: data.review.acc };
    else if (data.game) games.push({ ...data.game, status: "analyzed", accuracy: data.review.acc });
    else continue;
    saveGames(games);
  }
  for (const gameId of local) if (!Object.values(index).includes(gameId) && getReview(gameId)) dirty.reviews.add(gameId);
  dirty.main = true;
  await push();
}

/** Revisão guardada na conta (para partidas antigas que não ficam no navegador). */
export async function remoteReview(gameId: string): Promise<GameReview | null> {
  await ready;
  if (!uid) return null;
  const r = await getDoc(doc(db, "users", uid, "reviews", reviewDocId(gameId)));
  const review = r.exists() ? (r.data() as { review?: GameReview }).review : undefined;
  return review && review.v === REVIEW_VERSION ? review : null;
}

// ---------- envio ----------
const dirty = { main: false, chunks: new Set<number>(), reviews: new Set<string>() };
let timer: number | undefined;
let pushing: Promise<void> | null = null;

function markDirty(kind: "main" | "puzzles" | "review", ids?: string[]) {
  if (kind === "main") dirty.main = true;
  else if (kind === "puzzles") (ids ?? getPuzzles().map((p) => p.id)).forEach((id) => dirty.chunks.add(chunkOf(id)));
  else ids?.forEach((id) => dirty.reviews.add(id));
  if (!uid) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => void push().catch(() => setCloudState({ status: "error", error: L("Sem conexão: tentarei de novo.", "Offline: will retry.") })), 2500);
}

async function push(): Promise<void> {
  if (!uid) return;
  if (pushing) {
    await pushing;
    return push();
  }
  if (!dirty.main && !dirty.chunks.size && !dirty.reviews.size) return;
  const me = uid;
  const chunks = [...dirty.chunks];
  const reviews = [...dirty.reviews];
  const main = dirty.main;
  dirty.main = false;
  dirty.chunks.clear();
  dirty.reviews.clear();
  setCloudState({ status: "syncing" });
  pushing = (async () => {
    try {
      // revisões (cada uma num documento)
      const index: Record<string, string> = {};
      for (const gameId of reviews) {
        const r = getReview(gameId);
        if (!r) continue;
        const id = reviewDocId(gameId);
        await setDoc(doc(db, "users", me, "reviews", id), { gameId, review: r, game: gameMeta(gameId) ?? null });
        index[id] = gameId;
      }
      // exercícios: só os pedaços que mudaram
      if (chunks.length) {
        const all = getPuzzles();
        const batch = writeBatch(db);
        for (const c of chunks) batch.set(doc(db, "users", me, "puzzles", `c${c}`), { list: all.filter((p) => chunkOf(p.id) === c) });
        await batch.commit();
      }
      if (main || reviews.length) {
        const data: MainDoc = { updatedAt: localMainAt() || Date.now() };
        if (main) Object.assign(data, { chessUser: getUser(), settings: settings(), stats: getStats() });
        if (Object.keys(index).length) data.reviews = index;
        await setDoc(doc(db, "users", me), JSON.parse(JSON.stringify(data)), { merge: true });
      }
      setCloudState({ status: "synced", lastSync: Date.now(), error: undefined });
    } catch (e) {
      // devolve para a fila e tenta depois
      if (main) dirty.main = true;
      chunks.forEach((c) => dirty.chunks.add(c));
      reviews.forEach((r) => dirty.reviews.add(r));
      throw e;
    } finally {
      pushing = null;
    }
  })();
  return pushing;
}

// ---------- ações ----------
function friendly(e: unknown): Error {
  const code = (e as { code?: string })?.code ?? "";
  const map: Record<string, [string, string]> = {
    "auth/invalid-credential": ["E-mail ou senha incorretos.", "Wrong email or password."],
    "auth/wrong-password": ["E-mail ou senha incorretos.", "Wrong email or password."],
    "auth/user-not-found": ["Não existe conta com esse e-mail.", "No account with that email."],
    "auth/email-already-in-use": ["Já existe uma conta com esse e-mail. Tente entrar.", "That email already has an account. Try signing in."],
    "auth/weak-password": ["A senha precisa ter pelo menos 6 caracteres.", "Password must be at least 6 characters."],
    "auth/invalid-email": ["E-mail inválido.", "Invalid email."],
    "auth/missing-password": ["Digite a senha.", "Enter your password."],
    "auth/popup-closed-by-user": ["Login com Google cancelado.", "Google sign-in was cancelled."],
    "auth/popup-blocked": ["O navegador bloqueou a janela do Google. Permita pop-ups e tente de novo.", "The browser blocked the Google window. Allow pop-ups and retry."],
    "auth/unauthorized-domain": ["Este site ainda não foi autorizado no Firebase (Authentication → Settings → Authorized domains).", "This site isn't an authorized domain in Firebase yet."],
    "auth/operation-not-allowed": ["Esse tipo de login não está ativado no Firebase.", "This sign-in method isn't enabled in Firebase."],
    "auth/too-many-requests": ["Muitas tentativas. Espere um pouco.", "Too many attempts. Wait a bit."],
    "auth/network-request-failed": ["Sem conexão com a internet.", "No internet connection."],
  };
  const m = map[code];
  return new Error(m ? L(m[0], m[1]) : L("Algo deu errado. Tente de novo.", "Something went wrong. Try again.") + (code ? ` (${code})` : ""));
}

async function run<T>(fn: () => Promise<T>): Promise<T> {
  await ready;
  try {
    return await fn();
  } catch (e) {
    throw friendly(e);
  }
}

export const signIn = (email: string, password: string) => run(() => signInWithEmailAndPassword(auth, email.trim(), password)).then(() => ready);
export const signUp = (email: string, password: string) => run(() => createUserWithEmailAndPassword(auth, email.trim(), password)).then(() => ready);
export const signInGoogle = () => run(() => signInWithPopup(auth, new GoogleAuthProvider()));
export const resetPassword = (email: string) => run(() => sendPasswordResetEmail(auth, email.trim()));
export const signOutCloud = async () => {
  await push().catch(() => undefined);
  await run(() => signOut(auth));
};
export const syncNow = () => run(async () => {
  setCloudState({ status: "syncing" });
  await pullAndMerge();
  setCloudState({ status: "synced", lastSync: Date.now() });
  window.dispatchEvent(new CustomEvent("cloud-pulled"));
});
