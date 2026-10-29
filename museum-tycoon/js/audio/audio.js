// Procedural audio (Web Audio API): generative music, museum ambience and UI sounds.
// No audio files are needed.

const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
// Chord progression in Eb major (MIDI notes)
const PROG = [
  [51, 58, 62, 67, 70], // Ebmaj7
  [48, 55, 60, 63, 67], // Cm7
  [44, 56, 60, 63, 67], // Abmaj7
  [46, 53, 58, 62, 65], // Bb
  [43, 55, 58, 62, 67], // Gm7
  [44, 56, 60, 63, 70], // Abmaj9
];

export class AudioEngine {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.started = false;
    this.ambLevel = 0.2;
    this.chord = 0;
    this.nextChordTime = 0;
    this.nextNoteTime = 0;
  }

  // Must be called from a user gesture (browsers block audio until then).
  start() {
    if (this.started) { if (this.ctx?.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (e) { return; }
    this.started = true;
    const c = this.ctx;
    this.master = c.createGain();
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3;
    this.master.connect(comp).connect(c.destination);
    this.music = c.createGain(); this.sfx = c.createGain(); this.amb = c.createGain();
    this.reverb = c.createConvolver();
    this.reverb.buffer = this.impulse(2.8);
    const revGain = c.createGain(); revGain.gain.value = 0.35;
    this.reverb.connect(revGain).connect(this.master);
    this.music.connect(this.master); this.music.connect(this.reverb);
    this.sfx.connect(this.master); this.sfx.connect(this.reverb);
    this.amb.connect(this.master);
    this.applyVolumes();
    this.startAmbience();
    this.nextChordTime = c.currentTime + 0.5;
    this.nextNoteTime = c.currentTime + 1;
    this.timer = setInterval(() => this.schedule(), 120);
  }

  applyVolumes() {
    if (!this.ctx) return;
    const s = this.settings;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.master, t, 0.05);
    this.music.gain.setTargetAtTime(s.music * 0.5, t, 0.1);
    this.sfx.gain.setTargetAtTime(s.sfx * 0.7, t, 0.05);
    this.amb.gain.setTargetAtTime(s.ambience * this.ambLevel, t, 0.3);
  }

  impulse(secs) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * secs);
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return buf;
  }

  noiseBuffer(secs = 2, brown = false) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * secs);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }

  startAmbience() {
    const c = this.ctx;
    // room tone
    const src = c.createBufferSource();
    src.buffer = this.noiseBuffer(4, true);
    src.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const g = c.createGain(); g.gain.value = 0.5;
    src.connect(lp).connect(g).connect(this.amb);
    src.start();
    // murmuring crowd: band-passed noise with slow modulation
    const mur = c.createBufferSource();
    mur.buffer = this.noiseBuffer(3);
    mur.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 650; bp.Q.value = 1.2;
    const mg = c.createGain(); mg.gain.value = 0.12;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.35;
    const lfoG = c.createGain(); lfoG.gain.value = 0.06;
    lfo.connect(lfoG).connect(mg.gain);
    mur.connect(bp).connect(mg).connect(this.amb);
    mur.start(); lfo.start();
    this.murmur = mg;
  }

  setCrowd(n) {
    if (!this.ctx) return;
    this.ambLevel = Math.min(1, 0.15 + n * 0.03);
    this.amb.gain.setTargetAtTime(this.settings.ambience * this.ambLevel, this.ctx.currentTime, 1.5);
  }

  // ---------- generative music ----------
  schedule() {
    const c = this.ctx;
    if (!c || this.settings.music <= 0.001) return;
    const ahead = c.currentTime + 0.4;
    while (this.nextChordTime < ahead) {
      const chord = PROG[this.chord % PROG.length];
      this.pad(chord, this.nextChordTime, 7.6);
      this.chord++;
      this.nextChordTime += 8;
    }
    while (this.nextNoteTime < ahead) {
      const chord = PROG[(this.chord - 1 + PROG.length) % PROG.length];
      if (Math.random() < 0.62) {
        const n = chord[1 + Math.floor(Math.random() * (chord.length - 1))] + (Math.random() < 0.5 ? 12 : 24);
        this.pluck(NOTE(n), this.nextNoteTime, 0.05 + Math.random() * 0.05);
      }
      this.nextNoteTime += [0.5, 0.75, 1, 1, 1.5][Math.floor(Math.random() * 5)];
    }
  }

  pad(chord, t, dur) {
    const c = this.ctx;
    const out = c.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.05, t + 2.5);
    out.gain.linearRampToValueAtTime(0.04, t + dur - 2);
    out.gain.linearRampToValueAtTime(0, t + dur + 1.5);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    out.connect(lp).connect(this.music);
    for (const n of chord.slice(0, 4)) {
      for (const det of [-6, 5]) {
        const o = c.createOscillator();
        o.type = 'triangle';
        o.frequency.value = NOTE(n);
        o.detune.value = det;
        o.connect(out);
        o.start(t); o.stop(t + dur + 2);
      }
    }
  }

  pluck(freq, t, vol = 0.08, dest = null) {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 2.2);
    g.connect(dest || this.music);
    const o1 = c.createOscillator(); o1.type = 'sine'; o1.frequency.value = freq;
    const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 2.01;
    const g2 = c.createGain(); g2.gain.value = 0.25;
    o1.connect(g); o2.connect(g2).connect(g);
    o1.start(t); o2.start(t); o1.stop(t + 2.3); o2.stop(t + 2.3);
  }

  // ---------- sound effects ----------
  tone(freq, dur, { type = 'sine', vol = 0.15, at = 0, slide = 0, dest = null } = {}) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + at;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(dest || this.sfx);
    o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, { vol = 0.2, at = 0, freq = 2000, type = 'bandpass', q = 1 } = {}) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + at;
    const s = c.createBufferSource(); s.buffer = this._nb || (this._nb = this.noiseBuffer(1));
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    s.connect(f).connect(g).connect(this.sfx);
    s.start(t); s.stop(t + dur + 0.05);
  }

  play(name) {
    if (!this.ctx || this.settings.sfx <= 0.001) return;
    switch (name) {
      case 'click': this.tone(1400, 0.05, { vol: 0.06, type: 'triangle' }); break;
      case 'open': this.noise(0.25, { vol: 0.05, freq: 1200, q: 0.6 }); this.tone(660, 0.12, { vol: 0.04, at: 0.02 }); break;
      case 'close': this.noise(0.18, { vol: 0.04, freq: 800, q: 0.6 }); break;
      case 'coin':
        this.tone(1318, 0.12, { vol: 0.12, type: 'square' });
        this.tone(1760, 0.5, { vol: 0.1, type: 'triangle', at: 0.08 });
        this.noise(0.12, { vol: 0.08, freq: 5000, at: 0.02 });
        break;
      case 'sale':
        [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.6, { vol: 0.1, type: 'triangle', at: i * 0.09 }));
        this.play('coin');
        break;
      case 'bigsale':
        [392, 523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 1.2, { vol: 0.11, type: 'triangle', at: i * 0.11 }));
        [1046, 1318, 1568].forEach(f => this.tone(f, 2.2, { vol: 0.06, at: 0.7 }));
        break;
      case 'fail': this.tone(220, 0.35, { vol: 0.12, type: 'triangle', slide: 0.6 }); break;
      case 'notify': this.tone(988, 0.25, { vol: 0.08 }); this.tone(1318, 0.4, { vol: 0.07, at: 0.12 }); break;
      case 'drumroll':
        for (let i = 0; i < 22; i++) this.noise(0.08, { vol: 0.03 + i * 0.003, freq: 1800, at: i * 0.075, q: 0.8 });
        break;
      case 'reveal': [523, 659, 784].forEach(f => this.tone(f, 1.4, { vol: 0.08, type: 'triangle' })); break;
      case 'revealBad': [392, 466, 554].forEach(f => this.tone(f, 1.0, { vol: 0.07, type: 'triangle' })); break;
      case 'legendary':
        [261, 329, 392, 523, 659, 784, 1046].forEach((f, i) => this.tone(f, 2.6, { vol: 0.07, type: 'sine', at: i * 0.14 }));
        for (let i = 0; i < 8; i++) this.tone(1568 + i * 220, 0.6, { vol: 0.04, at: 0.9 + i * 0.09 });
        break;
      case 'build': for (let i = 0; i < 3; i++) { this.noise(0.12, { vol: 0.25, freq: 300, at: i * 0.18, q: 2 }); this.tone(140, 0.12, { vol: 0.1, at: i * 0.18 }); } break;
      case 'upgrade': [880, 1108, 1318, 1760].forEach((f, i) => this.tone(f, 0.4, { vol: 0.06, at: i * 0.06 })); break;
      case 'levelup': [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.5, { vol: 0.09, type: 'triangle', at: i * 0.12 })); break;
      case 'gavel': this.noise(0.08, { vol: 0.4, freq: 900, q: 3 }); this.tone(180, 0.15, { vol: 0.15 }); break;
      case 'stroke': this.noise(0.35, { vol: 0.12, freq: 2500, q: 0.4, type: 'highpass' }); break;
      case 'perfect': this.tone(1568, 0.5, { vol: 0.08 }); this.tone(2093, 0.6, { vol: 0.06, at: 0.08 }); break;
      case 'step': this.noise(0.06, { vol: 0.05, freq: 500, q: 1 }); break;
      case 'bid': this.tone(740, 0.08, { vol: 0.06, type: 'square' }); break;
      default: break;
    }
  }
}
