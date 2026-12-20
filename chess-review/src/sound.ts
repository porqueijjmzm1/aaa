// Sons sintetizados com Web Audio (sem arquivos de áudio): madeira para as peças, sinos para feedback.
import { settings } from "./storage";

let ctx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;

export function audioContext(): AudioContext {
  return ac();
}

function ac(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.25, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Desbloqueia o áudio no primeiro gesto do usuário (exigência dos navegadores). */
export function unlockAudio() {
  const once = () => {
    ac();
    window.removeEventListener("pointerdown", once);
    window.removeEventListener("keydown", once);
  };
  window.addEventListener("pointerdown", once);
  window.addEventListener("keydown", once);
}

function out(gain: number): GainNode {
  const c = ac();
  const g = c.createGain();
  g.gain.value = gain * settings().volume;
  g.connect(c.destination);
  return g;
}

/** "Toc" de peça de madeira no tabuleiro. */
function knock(at: number, strength = 1, pitch = 1) {
  const c = ac();
  const dest = out(0.9 * strength);
  // corpo: senoide grave com queda rápida de afinação
  const o = c.createOscillator();
  const og = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(260 * pitch, at);
  o.frequency.exponentialRampToValueAtTime(110 * pitch, at + 0.08);
  og.gain.setValueAtTime(0.0001, at);
  og.gain.exponentialRampToValueAtTime(0.7, at + 0.004);
  og.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
  o.connect(og).connect(dest);
  o.start(at);
  o.stop(at + 0.15);
  // ataque: ruído filtrado (o "clique" da madeira)
  const n = c.createBufferSource();
  n.buffer = noiseBuf;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 1800 * pitch;
  bp.Q.value = 1.2;
  const ng = c.createGain();
  ng.gain.setValueAtTime(0.9, at);
  ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
  n.connect(bp).connect(ng).connect(dest);
  n.start(at);
  n.stop(at + 0.08);
}

function tone(at: number, freq: number, dur: number, type: OscillatorType = "sine", gain = 0.25) {
  const c = ac();
  const o = c.createOscillator();
  const g = out(gain);
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(1, at + 0.01);
  env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(env).connect(g);
  o.start(at);
  o.stop(at + dur + 0.05);
}

export type SoundName = "move" | "capture" | "check" | "castle" | "promote" | "correct" | "wrong" | "solved" | "hint" | "notify";

export function play(name: SoundName) {
  if (!settings().sound) return;
  try {
    const c = ac();
    const t = c.currentTime + 0.01;
    switch (name) {
      case "move":
        knock(t, 0.8, 1);
        break;
      case "capture":
        knock(t, 1, 1.25);
        knock(t + 0.055, 0.7, 0.9);
        break;
      case "castle":
        knock(t, 0.7, 1);
        knock(t + 0.12, 0.7, 1.08);
        break;
      case "check":
        knock(t, 0.9, 1.1);
        tone(t + 0.02, 880, 0.18, "triangle", 0.12);
        break;
      case "promote":
        knock(t, 0.8, 1);
        tone(t + 0.05, 660, 0.15, "triangle", 0.12);
        tone(t + 0.14, 990, 0.2, "triangle", 0.12);
        break;
      case "correct":
        tone(t, 784, 0.18, "sine", 0.22);
        tone(t + 0.09, 1175, 0.3, "sine", 0.2);
        break;
      case "solved":
        [523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.08, f, 0.35, "sine", 0.18));
        break;
      case "wrong":
        tone(t, 196, 0.25, "square", 0.06);
        tone(t + 0.12, 147, 0.3, "square", 0.06);
        break;
      case "hint":
        tone(t, 1320, 0.12, "sine", 0.1);
        break;
      case "notify":
        tone(t, 988, 0.12, "sine", 0.12);
        tone(t + 0.1, 1319, 0.16, "sine", 0.12);
        break;
    }
  } catch {
    /* áudio indisponível */
  }
}

/** Som adequado para um lance em SAN. */
export function playMoveSound(san: string) {
  if (san.includes("#") || san.includes("+")) play("check");
  else if (san.startsWith("O-O")) play("castle");
  else if (san.includes("=")) play("promote");
  else if (san.includes("x")) play("capture");
  else play("move");
}
