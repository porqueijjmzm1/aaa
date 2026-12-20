// Repetição espaçada (variação simples do SM-2) e fila "infinita" de revisão.
import type { Puzzle, SRS } from "./storage";

const MIN = 60_000;
const DAY = 86_400_000;

export function newSRS(): SRS {
  return { reps: 0, ease: 2.3, interval: 0, due: 0, lapses: 0, seen: 0, lastSeen: 0, lastResult: "" };
}

export type Result = "correct" | "hint" | "wrong";

export function review(s: SRS, result: Result, now = Date.now()): SRS {
  const n: SRS = { ...s, seen: s.seen + 1, lastSeen: now, lastResult: result };
  if (result === "correct") {
    n.reps = s.reps + 1;
    n.interval = n.reps === 1 ? 1 : n.reps === 2 ? 3 : Math.round(Math.max(s.interval, 1) * s.ease);
    n.ease = Math.min(3, s.ease + 0.1);
    n.due = now + n.interval * DAY;
  } else if (result === "hint") {
    n.reps = Math.max(0, s.reps - 1);
    n.interval = Math.max(1, Math.floor(s.interval / 2));
    n.ease = Math.max(1.3, s.ease - 0.15);
    n.due = now + n.interval * DAY;
  } else {
    n.reps = 0;
    n.lapses = s.lapses + 1;
    n.interval = 0;
    n.ease = Math.max(1.3, s.ease - 0.2);
    n.due = now + 10 * MIN;
  }
  return n;
}

export function isNew(p: Puzzle) {
  return p.srs.seen === 0;
}
export function isDue(p: Puzzle, now = Date.now()) {
  return !isNew(p) && p.srs.due <= now;
}
export function isMastered(p: Puzzle) {
  return p.srs.reps >= 3;
}

/**
 * Escolhe o próximo puzzle:
 * 1) revisões vencidas (mais antigas primeiro);
 * 2) puzzles novos (intercalados: a cada 2 revisões, 1 novo);
 * 3) modo infinito: os mais difíceis / vistos há mais tempo.
 * `recent` evita repetir os últimos puzzles da sessão.
 */
export function pickNext(all: Puzzle[], recent: string[], reviewsSinceNew: number): { puzzle: Puzzle | null; infinite: boolean } {
  const now = Date.now();
  const avoid = new Set(recent.slice(-Math.min(5, Math.max(0, all.length - 1))));
  const pool = all.filter((p) => !avoid.has(p.id));
  const due = pool.filter((p) => isDue(p, now)).sort((a, b) => a.srs.due - b.srs.due);
  const fresh = pool.filter(isNew).sort((a, b) => b.loss - a.loss || b.date - a.date);

  if (fresh.length && (due.length === 0 || reviewsSinceNew >= 2)) return { puzzle: fresh[0], infinite: false };
  if (due.length) return { puzzle: due[0], infinite: false };

  if (pool.length === 0) return { puzzle: all[0] ?? null, infinite: true };
  // Modo infinito: pondera dificuldade (ease baixo, lapsos) e tempo desde a última vez.
  const scored = pool.map((p) => {
    const ageDays = (now - p.srs.lastSeen) / DAY;
    const weight = (3.2 - p.srs.ease) * 2 + p.srs.lapses + Math.min(ageDays, 30) / 3 + Math.random() * 1.5;
    return { p, weight };
  });
  scored.sort((a, b) => b.weight - a.weight);
  return { puzzle: scored[0].p, infinite: true };
}
