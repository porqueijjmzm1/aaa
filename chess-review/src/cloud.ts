// Conta opcional: a parte leve fica aqui; o Firebase só é carregado quando a conta é usada.
import { firebaseConfig } from "./firebase-config";

export type CloudStatus = "off" | "signedout" | "loading" | "syncing" | "synced" | "error";
export interface CloudState {
  status: CloudStatus;
  email?: string;
  name?: string;
  lastSync?: number;
  error?: string;
}

const ON = "ri.cloud.on"; // havia uma sessão aberta neste navegador
let state: CloudState = { status: "off" };
const fns = new Set<(s: CloudState) => void>();

export function cloudState() {
  return state;
}
export function onCloud(fn: (s: CloudState) => void) {
  fns.add(fn);
  return () => fns.delete(fn);
}
export function setCloudState(patch: Partial<CloudState>) {
  state = { ...state, ...patch };
  if (patch.status === "synced" || patch.status === "syncing") localStorage.setItem(ON, "1");
  if (patch.status === "signedout") localStorage.removeItem(ON);
  fns.forEach((f) => f(state));
}

/** Contas disponíveis neste site? (precisa da configuração do Firebase) */
export function cloudAvailable() {
  return !!firebaseConfig || localStorage.getItem("ri.fbemu") === "1";
}

let implP: Promise<typeof import("./cloud-impl")> | null = null;
function impl() {
  return (implP ??= import("./cloud-impl").then(async (m) => {
    await m.init();
    return m;
  }));
}

/** Na abertura do app: se havia sessão, reconecta e sincroniza em segundo plano. */
export function initCloud() {
  if (!cloudAvailable()) return;
  setCloudState({ status: localStorage.getItem(ON) ? "loading" : "signedout" });
  if (localStorage.getItem(ON)) void impl();
}

export async function signIn(email: string, password: string) {
  return (await impl()).signIn(email, password);
}
export async function signUp(email: string, password: string) {
  return (await impl()).signUp(email, password);
}
export async function signInGoogle() {
  return (await impl()).signInGoogle();
}
export async function resetPassword(email: string) {
  return (await impl()).resetPassword(email);
}
export async function signOutCloud() {
  return (await impl()).signOutCloud();
}
/** Busca a revisão de uma partida na conta (null se não houver conta ou revisão). */
export async function cloudReview(gameId: string) {
  if (!cloudAvailable() || !localStorage.getItem(ON)) return null;
  try {
    return await Promise.race([(await impl()).remoteReview(gameId), new Promise<null>((r) => setTimeout(() => r(null), 6000))]);
  } catch {
    return null;
  }
}

export async function syncNow() {
  return (await impl()).syncNow();
}
