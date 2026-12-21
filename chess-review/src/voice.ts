// Fala do treinador: voz neural (Piper, roda no navegador) com fallback para a voz do sistema.
// Emite o nível da boca para animar o avatar (evento "coach-voice").
import { settings } from "./storage";
import { audioContext } from "./sound";

const NEURAL_VOICES: Record<"pt" | "en", string> = {
  pt: "pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx",
  en: "en/en_US/ryan/medium/en_US-ryan-medium.onnx",
};
const MALE_HINTS = /antonio|donato|fabio|f[aá]bio|julio|humberto|nicolau|valerio|daniel|guy|ryan|christopher|eric|davis|tony|male|masculin/i;

export type NeuralStatus = "idle" | "loading" | "ready" | "error";
interface StatusInfo {
  status: NeuralStatus;
  progress: number; // 0..1
}

let worker: Worker | null = null;
let status: NeuralStatus = "idle";
let progress = 0;
let loadedLang = "";
let nextId = 1;
const pending = new Map<number, { resolve: (v: { pcm: Float32Array; sampleRate: number }) => void; reject: (e: unknown) => void }>();
const statusListeners = new Set<(s: StatusInfo) => void>();

let token = 0;
let sources: AudioBufferSourceNode[] = [];
let levelRaf = 0;

// ---------- progresso da fala (para o texto aparecer junto com a voz) ----------
export type SpeechEvent = { kind: "start"; seq: number } | { kind: "progress"; seq: number; frac: number } | { kind: "end"; seq: number };
const speechFns = new Set<(e: SpeechEvent) => void>();
let speechSeq = 0;
/** Número da última fala iniciada. */
export function speechSeqNow() {
  return speechSeq;
}
export function onSpeech(fn: (e: SpeechEvent) => void) {
  speechFns.add(fn);
  return () => speechFns.delete(fn);
}
function emitSpeech(e: SpeechEvent) {
  speechFns.forEach((f) => f(e));
}

function emitLevel(level: number, speaking: boolean) {
  window.dispatchEvent(new CustomEvent("coach-voice", { detail: { level, speaking } }));
}
function setStatus(s: NeuralStatus, p = progress) {
  status = s;
  progress = p;
  for (const l of statusListeners) l({ status, progress });
}
export function onVoiceStatus(l: (s: StatusInfo) => void) {
  statusListeners.add(l);
  l({ status, progress });
  return () => statusListeners.delete(l);
}
export function neuralStatus() {
  return status;
}

function useNeural() {
  return settings().voiceEngine === "neural" && typeof Worker !== "undefined" && typeof WebAssembly !== "undefined";
}

/** Começa a baixar/carregar a voz neural (uma vez; fica no cache do navegador). */
export function prepareNeural() {
  const lang = settings().lang;
  if (!useNeural() || (loadedLang === lang && (status === "ready" || status === "loading"))) return;
  if (!worker) {
    worker = new Worker(new URL("./tts.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === "progress") setStatus("loading", m.total ? m.loaded / m.total : 0);
      else if (m.type === "ready") setStatus("ready", 1);
      else if (m.type === "audio") pending.get(m.id)?.resolve(m), pending.delete(m.id);
      else if (m.type === "error") {
        if (m.id && pending.has(m.id)) pending.get(m.id)!.reject(new Error(m.error)), pending.delete(m.id);
        else setStatus("error");
      }
    };
    worker.onerror = () => setStatus("error");
  }
  loadedLang = lang;
  setStatus("loading", 0);
  worker.postMessage({ type: "load", path: NEURAL_VOICES[lang] });
}

function synth(text: string): Promise<{ pcm: Float32Array; sampleRate: number }> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    worker!.postMessage({ type: "speak", id, text, rate: settings().voiceRate });
  });
}

/** Divide o texto em frases curtas para começar a falar logo. */
function sentences(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/(?<=[.!?…])\s+/)) {
    let s = raw.trim();
    // frases longas são quebradas em vírgulas/dois-pontos: o primeiro pedaço sai mais rápido
    while (s.length > 70) {
      const cut = [...s.slice(20, 70).matchAll(/[,:;]\s/g)].pop();
      if (!cut || cut.index === undefined) break;
      const at = 20 + cut.index + 1;
      out.push(s.slice(0, at).trim());
      s = s.slice(at).trim();
    }
    if (s) out.push(s);
  }
  return out;
}

export function stopVoice() {
  token++;
  for (const s of sources) {
    try {
      s.stop();
    } catch {
      /* já parou */
    }
  }
  sources = [];
  cancelAnimationFrame(levelRaf);
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  emitLevel(0, false);
}

async function speakNeural(text: string, my: number): Promise<void> {
  const ctx = audioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  const gain = ctx.createGain();
  gain.gain.value = Math.min(1.4, 0.6 + settings().volume);
  analyser.connect(gain).connect(ctx.destination);
  const buf = new Uint8Array(analyser.fftSize);
  const seq = speechSeq;
  const parts = sentences(text);
  const lens = parts.map((x) => x.length + 1);
  const totalLen = lens.reduce((a, b) => a + b, 0) || 1;
  let seg = { a: 0, b: 0, t0: 0, dur: 1 };
  const tick = () => {
    const k = Math.min(1, Math.max(0, (ctx.currentTime - seg.t0) / seg.dur));
    if (my === token) emitSpeech({ kind: "progress", seq, frac: seg.a + (seg.b - seg.a) * k });
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += (v - 128) * (v - 128);
    emitLevel(Math.min(1, Math.sqrt(sum / buf.length) / 28), true);
    levelRaf = requestAnimationFrame(tick);
  };
  // sintetiza a próxima frase enquanto a atual toca
  const jobs = parts.map(() => null as Promise<{ pcm: Float32Array; sampleRate: number }> | null);
  const job = (i: number) => (jobs[i] ??= synth(parts[i]));
  job(0);
  let started = false;
  for (let i = 0; i < parts.length; i++) {
    const { pcm, sampleRate } = await job(i);
    if (i + 1 < parts.length) job(i + 1);
    if (my !== token) return;
    const ab = ctx.createBuffer(1, pcm.length, sampleRate);
    ab.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource();
    src.buffer = ab;
    src.connect(analyser);
    sources.push(src);
    const before = lens.slice(0, i).reduce((a, b) => a + b, 0);
    seg = { a: before / totalLen, b: (before + lens[i]) / totalLen, t0: ctx.currentTime, dur: Math.max(0.05, ab.duration) };
    if (!started) {
      started = true;
      tick();
    }
    await new Promise<void>((resolve) => {
      src.onended = () => resolve();
      src.start();
    });
    if (my !== token) return;
    await new Promise((r) => setTimeout(r, /[,:;]$/.test(parts[i]) ? 0 : 25));
  }
  cancelAnimationFrame(levelRaf);
  emitLevel(0, false);
}

function pickSystemVoice(): SpeechSynthesisVoice | undefined {
  const all = speechSynthesis.getVoices();
  const chosen = all.find((v) => v.voiceURI === settings().voiceURI);
  const lang = settings().lang;
  if (chosen && chosen.lang.toLowerCase().startsWith(lang)) return chosen;
  const loc = lang === "pt" ? "pt-br" : "en-us";
  const list = all.filter((v) => v.lang.toLowerCase().replace("_", "-") === loc);
  const pool = list.length ? list : all.filter((v) => v.lang.toLowerCase().startsWith(lang));
  const natural = (v: SpeechSynthesisVoice) => /natural|online|neural/i.test(v.name);
  return (
    pool.find((v) => natural(v) && MALE_HINTS.test(v.name)) ??
    pool.find((v) => MALE_HINTS.test(v.name)) ??
    pool.find(natural) ??
    pool[0]
  );
}

function speakSystem(text: string, my: number): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickSystemVoice();
    if (v) u.voice = v;
    u.lang = v?.lang ?? (settings().lang === "pt" ? "pt-BR" : "en-US");
    u.rate = settings().voiceRate;
    u.pitch = 0.95;
    // a voz do sistema não dá o volume real: a boca "fala" em ritmo de sílabas
    let t = 0;
    const seq = speechSeq;
    let boundary = -1;
    let t0 = 0;
    const est = Math.max(1, text.length / (14 * (u.rate || 1))); // duração estimada (s)
    u.onboundary = (e) => {
      boundary = Math.max(boundary, (e.charIndex + (e.charLength || 0)) / text.length);
    };
    const flap = () => {
      t += 1;
      if (!t0) t0 = performance.now();
      const frac = boundary >= 0 ? boundary : Math.min(0.97, (performance.now() - t0) / 1000 / est);
      if (my === token) emitSpeech({ kind: "progress", seq, frac });
      emitLevel(0.25 + 0.55 * Math.abs(Math.sin(t * 0.55)) * (0.6 + Math.random() * 0.4), true);
      levelRaf = requestAnimationFrame(flap);
    };
    u.onstart = () => flap();
    const done = () => {
      cancelAnimationFrame(levelRaf);
      emitLevel(0, false);
      if (my === token) resolve();
    };
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  });
}

/** Fala um texto (já convertido para fala). Resolve quando termina ou é interrompido. */
export async function speakText(text: string): Promise<void> {
  stopVoice();
  const my = token;
  if (!text.trim()) return;
  const seq = ++speechSeq;
  emitSpeech({ kind: "start", seq });
  try {
    await speakAny(text, my);
  } finally {
    if (my === token) emitSpeech({ kind: "end", seq });
  }
}

async function speakAny(text: string, my: number): Promise<void> {
  if (useNeural()) {
    prepareNeural();
    if (status === "ready" && loadedLang === settings().lang) {
      try {
        await speakNeural(text, my);
        return;
      } catch (e) {
        console.warn("voz neural falhou, usando a do sistema", e);
      }
    }
  }
  if (my === token) await speakSystem(text, my);
}
