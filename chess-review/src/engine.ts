// Wrapper do Stockfish 18 (WebAssembly, single-thread) rodando num Web Worker.
import type { Score } from "./storage";

export interface Line {
  multipv: number;
  depth: number;
  score: Score; // do ponto de vista de quem joga na posição
  pv: string[];
}

export interface AnalysisResult {
  bestmove: string;
  lines: Line[];
}

interface Job {
  fen: string;
  depth: number;
  multipv: number;
  resolve: (r: AnalysisResult) => void;
  reject: (e: unknown) => void;
}

export class Engine {
  private worker: Worker;
  private ready: Promise<void>;
  private queue: Job[] = [];
  private current: Job | null = null;
  private lines = new Map<number, Line>();
  private currentMultipv = 1;

  constructor() {
    const url = new URL("stockfish/stockfish-18-lite-single.js", document.baseURI).href;
    this.worker = new Worker(url);
    this.ready = new Promise((resolve, reject) => {
      const onMsg = (e: MessageEvent) => {
        const line = String(e.data);
        if (line === "uciok") {
          this.send("setoption name Hash value 32");
          this.send("isready");
        } else if (line === "readyok") {
          this.worker.removeEventListener("message", onMsg);
          this.worker.addEventListener("message", (ev) => this.onLine(String(ev.data)));
          resolve();
        }
      };
      this.worker.addEventListener("message", onMsg);
      this.worker.addEventListener("error", (e) => reject(e));
    });
    this.send("uci");
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd);
  }

  whenReady() {
    return this.ready;
  }

  analyse(fen: string, depth: number, multipv = 1): Promise<AnalysisResult> {
    return new Promise((resolve, reject) => {
      this.queue.push({ fen, depth, multipv, resolve, reject });
      void this.pump();
    });
  }

  /** Descarta trabalhos pendentes (o atual termina normalmente). */
  clear() {
    for (const j of this.queue) j.reject(new Error("cancelled"));
    this.queue = [];
  }

  private async pump() {
    if (this.current || this.queue.length === 0) return;
    await this.ready;
    if (this.current) return;
    const job = this.queue.shift();
    if (!job) return;
    this.current = job;
    this.lines.clear();
    if (job.multipv !== this.currentMultipv) {
      this.send(`setoption name MultiPV value ${job.multipv}`);
      this.currentMultipv = job.multipv;
    }
    this.send(`position fen ${job.fen}`);
    this.send(`go depth ${job.depth}`);
  }

  private onLine(line: string) {
    const job = this.current;
    if (!job) return;
    if (line.startsWith("info") && line.includes(" pv ")) {
      const tok = line.split(" ");
      const get = (k: string) => tok[tok.indexOf(k) + 1];
      const multipv = tok.includes("multipv") ? Number(get("multipv")) : 1;
      const depth = Number(get("depth"));
      const si = tok.indexOf("score");
      const score: Score = tok[si + 1] === "mate" ? { mate: Number(tok[si + 2]) } : { cp: Number(tok[si + 2]) };
      if (tok.includes("lowerbound") || tok.includes("upperbound")) return;
      const pv = tok.slice(tok.indexOf("pv") + 1);
      this.lines.set(multipv, { multipv, depth, score, pv });
    } else if (line.startsWith("bestmove")) {
      const bestmove = line.split(" ")[1];
      const lines = [...this.lines.values()].sort((a, b) => a.multipv - b.multipv);
      this.current = null;
      job.resolve({ bestmove, lines });
      void this.pump();
    }
  }

  terminate() {
    this.clear();
    this.worker.terminate();
  }
}

let bg: Engine | null = null;
let fg: Engine | null = null;
/** Motor da análise em segundo plano. */
export function backgroundEngine() {
  return (bg ??= new Engine());
}
/** Motor do treino (resposta rápida, não espera a análise). */
export function interactiveEngine() {
  return (fg ??= new Engine());
}

/** Converte score para % de vitória (fórmula do Lichess), do ponto de vista de quem o score se refere. */
export function winPct(s: Score): number {
  if (s.mate !== undefined) return s.mate > 0 ? 100 : 0; // mate 0 = quem joga levou mate
  const cp = Math.max(-1000, Math.min(1000, s.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/**
 * % de vitória dependente do nível (como os "pontos esperados" do Chess.com):
 * para jogadores fracos uma vantagem vale menos, porque o jogo ainda vira muito.
 */
export function ratingK(rating: number) {
  const f = Math.max(0.4, Math.min(1, 0.4 + (0.6 * (rating - 200)) / 1800));
  return 0.00368208 * f;
}
export function winPctK(s: Score, k: number, mateCp = 0): number {
  if (s.mate !== undefined && !mateCp) return s.mate > 0 ? 100 : 0;
  const cap = Math.max(2000, mateCp);
  const cp = s.mate !== undefined ? (s.mate > 0 ? mateCp : -mateCp) : Math.max(-cap, Math.min(cap, s.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-k * cp)) - 1);
}

export function negate(s: Score): Score {
  if (s.mate !== undefined) return { mate: -s.mate };
  return { cp: -(s.cp ?? 0) };
}

export function formatScore(s: Score): string {
  if (s.mate !== undefined) return `${s.mate > 0 ? "+" : "-"}M${Math.abs(s.mate)}`;
  const v = (s.cp ?? 0) / 100;
  return `${v > 0 ? "+" : ""}${v.toFixed(1)}`;
}
