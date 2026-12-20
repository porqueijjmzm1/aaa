// Web Worker de voz neural (Piper/VITS via ONNX Runtime). Carrega o modelo uma vez e sintetiza frase a frase.
import * as ort from "onnxruntime-web";
// Módulo de fonemas do Piper (espeak-ng em WebAssembly) que vem no pacote vits-web.
// @ts-expect-error módulo JS sem tipos
import { createPiperPhonemize } from "piper-phonemize";

const HF = "https://huggingface.co/diffusionstudio/piper-voices/resolve/main";
const ORT = "https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/";
const PHONEMIZE = "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize";
const CACHE = "coach-voice-v1";

interface VoiceCfg {
  espeak: { voice: string };
  audio: { sample_rate: number };
  inference: { noise_scale: number; length_scale: number; noise_w: number };
}

let session: ort.InferenceSession | null = null;
let cfg: VoiceCfg | null = null;
let loadedPath = "";
let loading: Promise<void> | null = null;

const post = (msg: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

async function fetchCached(url: string, onProgress?: (loaded: number, total: number) => void): Promise<ArrayBuffer> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(CACHE);
    const hit = await cache.match(url);
    if (hit) return await hit.arrayBuffer();
  } catch {
    cache = null;
  }
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length") ?? 0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.(loaded, total);
  }
  const buf = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.length;
  }
  try {
    await cache?.put(url, new Response(buf));
  } catch {
    /* sem espaço para cache: baixa de novo na próxima visita */
  }
  return buf.buffer;
}

async function load(path: string) {
  if (loadedPath === path && session) return;
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = 1;
  const json = await fetchCached(`${HF}/${path}.json`);
  cfg = JSON.parse(new TextDecoder().decode(json)) as VoiceCfg;
  const model = await fetchCached(`${HF}/${path}`, (loaded, total) => post({ type: "progress", loaded, total }));
  session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
  loadedPath = path;
}

function phonemize(text: string, voice: string): Promise<number[]> {
  return new Promise((resolve, reject) => {
    createPiperPhonemize({
      print: (line: string) => resolve(JSON.parse(line).phoneme_ids),
      printErr: (e: string) => reject(new Error(e)),
      locateFile: (f: string) => (f.endsWith(".wasm") ? `${PHONEMIZE}.wasm` : f.endsWith(".data") ? `${PHONEMIZE}.data` : f),
    })
      .then((m: { callMain: (args: string[]) => void }) =>
        m.callMain(["-l", voice, "--input", JSON.stringify([{ text }]), "--espeak_data", "/espeak-ng-data"]),
      )
      .catch(reject);
  });
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  try {
    if (msg.type === "load") {
      loading = load(msg.path);
      await loading;
      post({ type: "ready", path: msg.path });
    } else if (msg.type === "speak") {
      if (loading) await loading;
      if (!session || !cfg) throw new Error("voice not loaded");
      const ids = await phonemize(msg.text, cfg.espeak.voice);
      const inf = cfg.inference;
      const lengthScale = inf.length_scale / (msg.rate || 1);
      const out = await session.run({
        input: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
        input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)])),
        scales: new ort.Tensor("float32", Float32Array.from([inf.noise_scale, lengthScale, inf.noise_w])),
      });
      const pcm = (out.output.data as Float32Array).slice();
      post({ type: "audio", id: msg.id, pcm, sampleRate: cfg.audio.sample_rate }, [pcm.buffer]);
    }
  } catch (err) {
    post({ type: "error", id: msg.id, error: String(err) });
  }
};
