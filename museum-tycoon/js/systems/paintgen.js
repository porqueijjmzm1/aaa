// Procedural painting renderer (Canvas 2D). Every painting is regenerated from
// its seed and creative choices, so saves only store parameters, not images.
// Composition: a theme scene (or an abstract/modern/experimental composition)
// is painted, then re-rendered through the style, technique and canvas texture.
import { RNG } from '../core/rng.js';
import { PALETTES } from '../data/art.js';

// ---------- small helpers ----------
// Canvases are CPU-backed (willReadFrequently) because the painter samples pixels often;
// GPU canvases would stall on every readback.
const mk = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  c.getContext('2d', { willReadFrequently: true });
  return c;
};
const hex2rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const cl = v => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const css = (c, a = 1) => `rgba(${cl(c[0])},${cl(c[1])},${cl(c[2])},${a})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c, f) => (f >= 0 ? mix(c, [255, 255, 255], f) : mix(c, [0, 0, 0], -f));
const jit = (c, rng, a) => [c[0] + rng.range(-a, a), c[1] + rng.range(-a, a), c[2] + rng.range(-a, a)];
const lum = c => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
function saturate(c, amt) {
  const l = (c[0] + c[1] + c[2]) / 3;
  return [l + (c[0] - l) * (1 + amt), l + (c[1] - l) * (1 + amt), l + (c[2] - l) * (1 + amt)];
}

class Noise2D {
  constructor(rng) {
    this.p = new Uint8Array(512);
    const base = [...Array(256).keys()];
    for (let i = 255; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [base[i], base[j]] = [base[j], base[i]]; }
    for (let i = 0; i < 512; i++) this.p[i] = base[i & 255];
  }
  val(x, y) {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x), yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const p = this.p;
    const a = p[p[X] + Y] / 255, b = p[p[X + 1] + Y] / 255, c = p[p[X] + Y + 1] / 255, d = p[p[X + 1] + Y + 1] / 255;
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
  }
  fbm(x, y, oct = 4) {
    let s = 0, a = 0.5, f = 1;
    for (let i = 0; i < oct; i++) { s += this.val(x * f, y * f) * a; f *= 2; a *= 0.5; }
    return s;
  }
}

function blurCanvas(src, amount) {
  const s = Math.max(0.06, 1 - amount);
  const tw = Math.max(2, Math.round(src.width * s)), th = Math.max(2, Math.round(src.height * s));
  const t = mk(tw, th);
  const tc = t.getContext('2d');
  tc.imageSmoothingQuality = 'high';
  tc.drawImage(src, 0, 0, tw, th);
  const out = mk(src.width, src.height);
  const oc = out.getContext('2d');
  oc.imageSmoothingEnabled = true;
  oc.imageSmoothingQuality = 'high';
  oc.drawImage(t, 0, 0, src.width, src.height);
  return out;
}

function sampler(canvas) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const d = ctx.getImageData(0, 0, W, H).data;
  return (x, y) => {
    const xi = Math.min(W - 1, Math.max(0, x | 0)), yi = Math.min(H - 1, Math.max(0, y | 0));
    const i = (yi * W + xi) * 4;
    return [d[i], d[i + 1], d[i + 2]];
  };
}

const SKY_BIAS = { meadow: 0.75, autumn: 0.45, earth: 0.5, pastel: 0.55, ocean: 0.25, verdigris: 0.4, royal: 0.15, sunset: 0.05, crimson: 0.12, nocturne: 0, mono: 0, neon: 0 };
const SKINS = [[241, 211, 189], [232, 185, 150], [201, 141, 99], [160, 102, 63], [110, 68, 40], [245, 223, 207]];
const HAIRS = [[26, 20, 16], [59, 36, 22], [107, 68, 35], [168, 116, 61], [214, 178, 109], [138, 138, 138], [90, 30, 20]];

function skyColors(env) {
  const { pal } = env;
  const b = SKY_BIAS[env.paletteId] ?? 0.3;
  return {
    top: mix(pal[1], [60, 100, 165], b),
    mid: mix(pal[3], [130, 170, 215], b * 0.8),
    hor: mix(pal[4], [235, 225, 205], 0.25 + b * 0.25),
  };
}

function drawSky(env, ctx, horizon, opts = {}) {
  const { W } = env;
  const s = skyColors(env);
  const g = ctx.createLinearGradient(0, 0, 0, horizon);
  g.addColorStop(0, css(s.top));
  g.addColorStop(0.55, css(s.mid));
  g.addColorStop(1, css(s.hor));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, horizon + 2);
  return s;
}

function sun(env, ctx, x, y, r, color, glow = 4) {
  const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * glow);
  g.addColorStop(0, css(color, 0.9));
  g.addColorStop(0.25, css(color, 0.35));
  g.addColorStop(1, css(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r * glow, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = css(shade(color, 0.4));
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

function cloud(env, ctx, x, y, s, color, alpha = 0.75) {
  const { rng } = env;
  const n = rng.int(5, 9);
  for (let i = 0; i < n; i++) {
    const cx = x + rng.range(-1.6, 1.6) * s, cy = y + rng.range(-0.35, 0.3) * s;
    const r = s * rng.range(0.45, 0.95);
    const g = ctx.createRadialGradient(cx, cy - r * 0.3, r * 0.1, cx, cy, r);
    g.addColorStop(0, css(shade(color, 0.25), alpha));
    g.addColorStop(0.7, css(color, alpha * 0.6));
    g.addColorStop(1, css(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(cx, cy, r * 1.4, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function ridge(env, ctx, yBase, amp, rough, color, n = 64) {
  const { W, H, rng } = env;
  const pts = new Array(n + 1).fill(0);
  pts[0] = rng.range(-1, 1); pts[n] = rng.range(-1, 1);
  const sub = (a, b, r) => {
    if (b - a < 2) return;
    const m = (a + b) >> 1;
    pts[m] = (pts[a] + pts[b]) / 2 + rng.range(-r, r);
    sub(a, m, r * rough); sub(m, b, r * rough);
  };
  sub(0, n, 1);
  ctx.fillStyle = typeof color === 'string' ? color : css(color);
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let i = 0; i <= n; i++) ctx.lineTo((i / n) * W, yBase - pts[i] * amp);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
  return pts.map((v, i) => ({ x: (i / n) * W, y: yBase - v * amp }));
}

function tree(env, ctx, x, y, s, leaf, trunk, kind = 'round') {
  const { rng } = env;
  ctx.strokeStyle = css(trunk);
  ctx.lineCap = 'round';
  if (kind === 'conifer') {
    ctx.lineWidth = s * 0.08;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - s * 0.25); ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const ty = y - s * (0.15 + i * 0.22), w = s * (0.42 - i * 0.08);
      ctx.fillStyle = css(shade(leaf, -0.1 + i * 0.06));
      ctx.beginPath(); ctx.moveTo(x - w, ty); ctx.lineTo(x + w, ty); ctx.lineTo(x, ty - s * 0.38); ctx.closePath(); ctx.fill();
    }
    return;
  }
  if (kind === 'cypress') {
    ctx.fillStyle = css(shade(leaf, -0.15));
    ctx.beginPath(); ctx.ellipse(x, y - s * 0.55, s * 0.13, s * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = css(shade(leaf, 0.08), 0.6);
    ctx.beginPath(); ctx.ellipse(x - s * 0.04, y - s * 0.62, s * 0.06, s * 0.45, 0, 0, Math.PI * 2); ctx.fill();
    return;
  }
  ctx.lineWidth = s * 0.07;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + rng.range(-0.06, 0.06) * s, y - s * 0.3, x, y - s * 0.5); ctx.stroke();
  const n = rng.int(6, 10);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2), d = rng.range(0, s * 0.28);
    const cx = x + Math.cos(a) * d, cy = y - s * 0.62 + Math.sin(a) * d * 0.8;
    const r = s * rng.range(0.16, 0.26);
    const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
    g.addColorStop(0, css(shade(leaf, 0.22)));
    g.addColorStop(1, css(shade(leaf, -0.25)));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  }
}

function waterBand(env, ctx, y0, y1, top, bottom, reflect) {
  const { W, rng } = env;
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, css(top)); g.addColorStop(1, css(bottom));
  ctx.fillStyle = g; ctx.fillRect(0, y0, W, y1 - y0);
  const n = Math.round((y1 - y0) / 3);
  for (let i = 0; i < n; i++) {
    const y = y0 + rng.range(0, y1 - y0);
    const len = rng.range(W * 0.02, W * 0.12) * (0.5 + (y - y0) / (y1 - y0));
    const x = rng.range(-len, W);
    ctx.strokeStyle = css(shade(top, 0.35), rng.range(0.1, 0.35));
    ctx.lineWidth = Math.max(1, (y - y0) / (y1 - y0) * env.u * 0.6);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y); ctx.stroke();
  }
  if (reflect) {
    for (let i = 0; i < 40; i++) {
      const y = y0 + rng.range(0, y1 - y0);
      const w = rng.range(0.3, 1) * reflect.w * (1 - (y - y0) / (y1 - y0) * 0.4);
      ctx.fillStyle = css(reflect.c, rng.range(0.25, 0.6));
      ctx.fillRect(reflect.x - w / 2 + rng.range(-1, 1) * env.u, y, w, Math.max(1, env.u * 0.5));
    }
  }
}

// ---------- theme scenes ----------
function sceneLandscape(env, ctx) {
  const { W, H, pal, rng, u } = env;
  const hz = H * rng.range(0.42, 0.62);
  const s = drawSky(env, ctx, hz);
  const sx = W * rng.range(0.15, 0.85), sy = hz * rng.range(0.35, 0.85);
  sun(env, ctx, sx, sy, u * rng.range(4, 7), mix(pal[5], pal[4], 0.3), rng.range(3, 6));
  for (let i = 0, n = rng.int(2, 6); i < n; i++) cloud(env, ctx, rng.range(0, W), rng.range(hz * 0.1, hz * 0.7), u * rng.range(4, 9), mix(s.hor, [255, 255, 255], 0.4), 0.6);
  ridge(env, ctx, hz - H * 0.02, H * 0.12, 0.55, mix(s.hor, pal[1], 0.35));
  ridge(env, ctx, hz + H * 0.03, H * 0.08, 0.5, mix(s.hor, pal[1], 0.55));
  // fields
  const g = ctx.createLinearGradient(0, hz, 0, H);
  g.addColorStop(0, css(mix(pal[2], s.hor, 0.35)));
  g.addColorStop(1, css(shade(pal[1], -0.1)));
  ctx.fillStyle = g;
  ridge(env, ctx, hz + H * 0.1, H * 0.05, 0.6, mix(pal[2], s.hor, 0.2));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let i = 0; i <= 20; i++) ctx.lineTo((i / 20) * W, hz + H * 0.16 + Math.sin(i * 0.7 + rng.range(0, 1)) * H * 0.015);
  ctx.lineTo(W, H); ctx.fill();
  // river
  if (rng.chance(0.45)) {
    const x0 = W * rng.range(0.3, 0.7);
    ctx.fillStyle = css(mix(s.mid, s.hor, 0.5));
    ctx.beginPath();
    ctx.moveTo(x0 - u, hz + H * 0.1);
    ctx.bezierCurveTo(x0 + W * 0.2, hz + H * 0.2, x0 - W * 0.3, hz + H * 0.3, x0 - W * 0.1, H);
    ctx.lineTo(x0 + W * 0.25, H);
    ctx.bezierCurveTo(x0 + W * 0.0, hz + H * 0.3, x0 + W * 0.3, hz + H * 0.2, x0 + u, hz + H * 0.1);
    ctx.fill();
  }
  // trees
  const kinds = rng.chance(0.4) ? ['cypress', 'round'] : rng.chance(0.5) ? ['conifer'] : ['round'];
  const n = rng.int(3, 9);
  const items = [];
  for (let i = 0; i < n; i++) items.push({ x: rng.range(0, W), y: rng.range(hz + H * 0.08, H * 0.98) });
  items.sort((a, b) => a.y - b.y);
  for (const t of items) {
    const depth = (t.y - hz) / (H - hz);
    tree(env, ctx, t.x, t.y, H * (0.12 + depth * 0.35), mix(shade(pal[1], -0.1), pal[2], rng.range(0, 0.5)), shade(pal[0], 0.1), rng.pick(kinds));
  }
}

function sceneSeascape(env, ctx) {
  const { W, H, pal, rng, u } = env;
  const hz = H * rng.range(0.38, 0.55);
  const s = drawSky(env, ctx, hz);
  const sx = W * rng.range(0.2, 0.8), sy = hz * rng.range(0.5, 0.9);
  const sunC = mix(pal[5], pal[4], 0.3);
  sun(env, ctx, sx, sy, u * rng.range(3.5, 6), sunC, 5);
  for (let i = 0, n = rng.int(2, 5); i < n; i++) cloud(env, ctx, rng.range(0, W), rng.range(hz * 0.15, hz * 0.75), u * rng.range(4, 9), mix(s.hor, [255, 255, 255], 0.3), 0.55);
  waterBand(env, ctx, hz, H, mix(s.mid, pal[2], 0.4), shade(pal[1], -0.2), { x: sx, w: u * 10, c: shade(sunC, 0.2) });
  // waves
  for (let i = 0; i < 26; i++) {
    const y = hz + (H - hz) * Math.pow(rng.next(), 0.7);
    const sz = (y - hz) / (H - hz);
    const x = rng.range(0, W);
    ctx.strokeStyle = css(shade(pal[4], 0.3), 0.55);
    ctx.lineWidth = Math.max(1, sz * u * 1.2);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + sz * u * 8, y - sz * u * 3, x + sz * u * 16, y); ctx.stroke();
  }
  // cliff or lighthouse
  if (rng.chance(0.55)) {
    const left = rng.chance(0.5);
    ctx.fillStyle = css(shade(pal[0], 0.1));
    ctx.beginPath();
    const x0 = left ? 0 : W;
    const dir = left ? 1 : -1;
    ctx.moveTo(x0, H);
    ctx.lineTo(x0, hz - H * 0.18);
    ctx.lineTo(x0 + dir * W * 0.12, hz - H * 0.16);
    ctx.lineTo(x0 + dir * W * 0.22, hz + H * 0.05);
    ctx.lineTo(x0 + dir * W * 0.3, H);
    ctx.fill();
    if (rng.chance(0.6)) {
      const lx = x0 + dir * W * 0.08, ly = hz - H * 0.17;
      ctx.fillStyle = css(pal[5]);
      ctx.fillRect(lx - u * 1.2, ly - H * 0.16, u * 2.4, H * 0.16);
      ctx.fillStyle = css(pal[2]);
      for (let k = 0; k < 3; k++) ctx.fillRect(lx - u * 1.2, ly - H * 0.16 + k * H * 0.055, u * 2.4, H * 0.02);
      sun(env, ctx, lx, ly - H * 0.17, u * 1.1, [255, 240, 190], 4);
    }
  }
  // sailboat
  if (rng.chance(0.7)) {
    const bx = W * rng.range(0.15, 0.85), by = hz + (H - hz) * rng.range(0.1, 0.35);
    const sc = u * rng.range(2.5, 5);
    ctx.fillStyle = css(shade(pal[0], 0.15));
    ctx.beginPath(); ctx.moveTo(bx - sc * 2, by); ctx.lineTo(bx + sc * 2, by); ctx.lineTo(bx + sc * 1.4, by + sc * 0.7); ctx.lineTo(bx - sc * 1.4, by + sc * 0.7); ctx.fill();
    ctx.fillStyle = css(shade(pal[5], -0.05));
    ctx.beginPath(); ctx.moveTo(bx, by - sc * 4); ctx.lineTo(bx, by - sc * 0.2); ctx.lineTo(bx + sc * 1.9, by - sc * 0.2); ctx.fill();
    ctx.fillStyle = css(shade(pal[4], -0.05));
    ctx.beginPath(); ctx.moveTo(bx - sc * 0.15, by - sc * 3.4); ctx.lineTo(bx - sc * 0.15, by - sc * 0.2); ctx.lineTo(bx - sc * 1.6, by - sc * 0.2); ctx.fill();
  }
}

function drawFigureBust(env, ctx, cx, top, scale, opts = {}) {
  const { W, H, pal, rng, u } = env;
  const rx = W * 0.14 * scale, ry = rx * 1.3;
  const headY = top + ry;
  const skin = opts.skin || mix(rng.pick(SKINS), pal[4], 0.12);
  const hair = opts.hair || mix(rng.pick(HAIRS), pal[0], 0.2);
  const cloth = opts.cloth || mix(pal[2], pal[1], rng.range(0, 0.5));
  const turn = rng.range(-0.22, 0.22);
  const style = opts.hairStyle || rng.pick(['short', 'long', 'bun', 'curly', 'long', 'bald']);
  // long hair behind
  if (style === 'long') {
    ctx.fillStyle = css(shade(hair, -0.15));
    ctx.beginPath(); ctx.ellipse(cx, headY + ry * 0.5, rx * 1.25, ry * 1.4, 0, 0, Math.PI * 2); ctx.fill();
  }
  // torso
  const shY = headY + ry * 1.45;
  const tg = ctx.createLinearGradient(cx - W * 0.4, shY, cx + W * 0.4, H);
  tg.addColorStop(0, css(shade(cloth, 0.15))); tg.addColorStop(1, css(shade(cloth, -0.35)));
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(cx - rx * 3.4, H * 1.02);
  ctx.bezierCurveTo(cx - rx * 3.2, shY + ry * 0.3, cx - rx * 2.2, shY - ry * 0.05, cx - rx * 0.6, shY - ry * 0.12);
  ctx.lineTo(cx + rx * 0.6, shY - ry * 0.12);
  ctx.bezierCurveTo(cx + rx * 2.2, shY - ry * 0.05, cx + rx * 3.2, shY + ry * 0.3, cx + rx * 3.4, H * 1.02);
  ctx.fill();
  // neck
  ctx.fillStyle = css(shade(skin, -0.12));
  ctx.fillRect(cx - rx * 0.36 + turn * rx * 0.3, headY + ry * 0.55, rx * 0.72, ry * 0.95);
  // neckline
  ctx.fillStyle = css(shade(skin, -0.05));
  ctx.beginPath(); ctx.moveTo(cx - rx * 0.75, shY - ry * 0.1); ctx.lineTo(cx + rx * 0.75, shY - ry * 0.1); ctx.lineTo(cx + turn * rx * 0.4, shY + ry * 0.55); ctx.fill();
  if (rng.chance(0.4)) {
    ctx.fillStyle = css([220, 190, 110]);
    for (let i = -5; i <= 5; i++) { ctx.beginPath(); ctx.arc(cx + i * rx * 0.13, shY + Math.abs(i) * -ry * 0.02 + ry * 0.08, u * 0.5 * scale, 0, Math.PI * 2); ctx.fill(); }
  }
  // ears
  ctx.fillStyle = css(shade(skin, -0.1));
  ctx.beginPath(); ctx.ellipse(cx - rx * 0.98 + turn * rx * 0.4, headY + ry * 0.05, rx * 0.14, ry * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx + rx * 0.98 + turn * rx * 0.4, headY + ry * 0.05, rx * 0.14, ry * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  // head
  const hg = ctx.createRadialGradient(cx - rx * 0.35, headY - ry * 0.35, rx * 0.1, cx, headY, ry * 1.1);
  hg.addColorStop(0, css(shade(skin, 0.18))); hg.addColorStop(0.7, css(skin)); hg.addColorStop(1, css(shade(skin, -0.3)));
  ctx.fillStyle = hg;
  ctx.beginPath(); ctx.ellipse(cx, headY, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  // features
  const fx = cx + turn * rx * 0.6;
  const eyeY = headY - ry * 0.05;
  const sp = rx * 0.4;
  for (const side of [-1, 1]) {
    const ex = fx + side * sp;
    ctx.fillStyle = css([240, 236, 228]);
    ctx.beginPath(); ctx.ellipse(ex, eyeY, rx * 0.17, ry * 0.07, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = css(mix(pal[2], [60, 40, 30], 0.6));
    ctx.beginPath(); ctx.arc(ex + turn * rx * 0.08, eyeY, rx * 0.075, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(10,8,6,0.9)';
    ctx.beginPath(); ctx.arc(ex + turn * rx * 0.08, eyeY, rx * 0.035, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = css(shade(hair, -0.1), 0.9);
    ctx.lineWidth = Math.max(1, rx * 0.06);
    ctx.beginPath(); ctx.moveTo(ex - rx * 0.2, eyeY - ry * 0.16); ctx.quadraticCurveTo(ex, eyeY - ry * 0.22, ex + rx * 0.2, eyeY - ry * 0.15); ctx.stroke();
    ctx.strokeStyle = css(shade(skin, -0.45), 0.8);
    ctx.lineWidth = Math.max(1, rx * 0.03);
    ctx.beginPath(); ctx.ellipse(ex, eyeY, rx * 0.17, ry * 0.07, 0, Math.PI, Math.PI * 2); ctx.stroke();
  }
  // nose
  ctx.strokeStyle = css(shade(skin, -0.35), 0.7);
  ctx.lineWidth = Math.max(1, rx * 0.04);
  ctx.beginPath(); ctx.moveTo(fx + rx * 0.05, eyeY + ry * 0.05); ctx.lineTo(fx + rx * 0.12 + turn * rx * 0.2, eyeY + ry * 0.3); ctx.lineTo(fx - rx * 0.06, eyeY + ry * 0.34); ctx.stroke();
  // mouth
  const lip = mix(skin, [170, 60, 60], 0.45);
  ctx.fillStyle = css(lip);
  ctx.beginPath();
  const my = headY + ry * 0.48;
  ctx.moveTo(fx - rx * 0.24, my);
  ctx.quadraticCurveTo(fx, my - ry * 0.07, fx + rx * 0.24, my);
  ctx.quadraticCurveTo(fx, my + ry * 0.11, fx - rx * 0.24, my);
  ctx.fill();
  // cheeks
  for (const side of [-1, 1]) {
    const g = ctx.createRadialGradient(fx + side * rx * 0.5, headY + ry * 0.25, 1, fx + side * rx * 0.5, headY + ry * 0.25, rx * 0.35);
    g.addColorStop(0, 'rgba(220,110,100,0.22)'); g.addColorStop(1, 'rgba(220,110,100,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(fx + side * rx * 0.5, headY + ry * 0.25, rx * 0.35, 0, Math.PI * 2); ctx.fill();
  }
  // hair front
  ctx.fillStyle = css(hair);
  if (style === 'short' || style === 'long' || style === 'bun') {
    ctx.beginPath();
    ctx.ellipse(cx, headY - ry * 0.35, rx * 1.06, ry * 0.75, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(cx + rx * 0.2, headY - ry * 0.75, cx - rx * 0.9, headY - ry * 0.25);
    ctx.fill();
    if (style === 'bun') { ctx.beginPath(); ctx.arc(cx, headY - ry * 1.05, rx * 0.42, 0, Math.PI * 2); ctx.fill(); }
    if (style === 'long') {
      ctx.beginPath(); ctx.ellipse(cx - rx * 0.92, headY + ry * 0.2, rx * 0.25, ry * 0.75, 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + rx * 0.92, headY + ry * 0.2, rx * 0.25, ry * 0.75, -0.1, 0, Math.PI * 2); ctx.fill();
    }
  } else if (style === 'curly') {
    for (let i = 0; i < 26; i++) {
      const a = rng.range(Math.PI * 0.95, Math.PI * 2.05);
      ctx.fillStyle = css(shade(hair, rng.range(-0.15, 0.15)));
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rx * 0.95, headY - ry * 0.25 + Math.sin(a) * ry * 0.85, rx * rng.range(0.2, 0.3), 0, Math.PI * 2); ctx.fill();
    }
  } else if (style === 'bald') {
    ctx.fillStyle = css(shade(skin, 0.3), 0.35);
    ctx.beginPath(); ctx.ellipse(cx - rx * 0.3, headY - ry * 0.65, rx * 0.3, ry * 0.15, -0.4, 0, Math.PI * 2); ctx.fill();
  }
  return { headY, rx, ry };
}

function scenePortrait(env, ctx) {
  const { W, H, pal, rng, u } = env;
  const bgA = shade(pal[1], -0.1), bgB = shade(pal[0], -0.05);
  const g = ctx.createRadialGradient(W * 0.4, H * 0.3, 1, W * 0.5, H * 0.5, H * 0.8);
  g.addColorStop(0, css(shade(bgA, 0.15))); g.addColorStop(1, css(bgB));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const bg = rng.next();
  if (bg < 0.3) {
    // window with landscape view
    const wx = W * rng.range(0.6, 0.72), wy = H * 0.12, ww = W * 0.3, wh = H * 0.32;
    const sc = skyColors(env);
    const wg = ctx.createLinearGradient(0, wy, 0, wy + wh);
    wg.addColorStop(0, css(sc.mid)); wg.addColorStop(1, css(sc.hor));
    ctx.fillStyle = wg; ctx.fillRect(wx, wy, ww, wh);
    ctx.fillStyle = css(mix(pal[2], sc.hor, 0.4));
    ctx.fillRect(wx, wy + wh * 0.7, ww, wh * 0.3);
    ctx.strokeStyle = css(shade(pal[0], 0.1)); ctx.lineWidth = u * 1.2;
    ctx.strokeRect(wx, wy, ww, wh);
    ctx.beginPath(); ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh); ctx.moveTo(wx, wy + wh / 2); ctx.lineTo(wx + ww, wy + wh / 2); ctx.stroke();
  } else if (bg < 0.55) {
    // drapery
    for (let i = 0; i < 7; i++) {
      const x = rng.range(0, W);
      const dg = ctx.createLinearGradient(x - W * 0.08, 0, x + W * 0.08, 0);
      dg.addColorStop(0, css(pal[2], 0)); dg.addColorStop(0.5, css(shade(pal[2], -0.2), 0.35)); dg.addColorStop(1, css(pal[2], 0));
      ctx.fillStyle = dg; ctx.fillRect(x - W * 0.08, 0, W * 0.16, H);
    }
  }
  drawFigureBust(env, ctx, W * rng.range(0.42, 0.55), H * rng.range(0.12, 0.2), rng.range(1.0, 1.25));
}

function sceneStillLife(env, ctx) {
  const { W, H, pal, rng, u } = env;
  const tableY = H * rng.range(0.55, 0.66);
  const g = ctx.createRadialGradient(W * 0.3, H * 0.2, 1, W * 0.5, H * 0.4, W);
  g.addColorStop(0, css(shade(pal[1], 0.1))); g.addColorStop(1, css(shade(pal[0], -0.1)));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, tableY);
  const tg = ctx.createLinearGradient(0, tableY, 0, H);
  const tc = mix(pal[2], pal[1], 0.5);
  tg.addColorStop(0, css(shade(tc, 0.1))); tg.addColorStop(1, css(shade(tc, -0.4)));
  ctx.fillStyle = tg; ctx.fillRect(0, tableY, W, H - tableY);
  // cloth
  ctx.fillStyle = css(mix(pal[5], [240, 236, 228], 0.5), 0.92);
  ctx.beginPath();
  const cx0 = W * rng.range(0.05, 0.35);
  ctx.moveTo(cx0, tableY);
  ctx.bezierCurveTo(cx0 + W * 0.2, tableY - u * 2, cx0 + W * 0.45, tableY + u * 3, cx0 + W * 0.6, tableY);
  ctx.lineTo(cx0 + W * 0.7, H); ctx.lineTo(cx0 - W * 0.05, H); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = u * 0.6;
  for (let i = 0; i < 5; i++) { const x = cx0 + rng.range(0.05, 0.6) * W; ctx.beginPath(); ctx.moveTo(x, tableY + u * 2); ctx.quadraticCurveTo(x + rng.range(-1, 1) * u * 6, (tableY + H) / 2, x + rng.range(-1, 1) * u * 4, H); ctx.stroke(); }
  // vase / bottle
  const vx = W * rng.range(0.3, 0.6), vh = H * rng.range(0.3, 0.42), vw = W * rng.range(0.08, 0.13);
  const vc = mix(pal[3], pal[2], rng.range(0, 1));
  const vg = ctx.createLinearGradient(vx - vw, 0, vx + vw, 0);
  vg.addColorStop(0, css(shade(vc, -0.3))); vg.addColorStop(0.35, css(shade(vc, 0.35))); vg.addColorStop(1, css(shade(vc, -0.45)));
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(vx + vw * 0.6, tableY + u, vw * 1.4, u * 1.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = vg;
  ctx.beginPath();
  ctx.moveTo(vx - vw * 0.35, tableY - vh);
  ctx.bezierCurveTo(vx - vw * 0.3, tableY - vh * 0.7, vx - vw * 1.3, tableY - vh * 0.5, vx - vw * 0.7, tableY);
  ctx.lineTo(vx + vw * 0.7, tableY);
  ctx.bezierCurveTo(vx + vw * 1.3, tableY - vh * 0.5, vx + vw * 0.3, tableY - vh * 0.7, vx + vw * 0.35, tableY - vh);
  ctx.fill();
  ctx.fillStyle = css(shade(vc, -0.2)); ctx.beginPath(); ctx.ellipse(vx, tableY - vh, vw * 0.38, u * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  // flowers in vase
  if (rng.chance(0.6)) {
    for (let i = 0; i < rng.int(4, 8); i++) {
      const fx = vx + rng.range(-1, 1) * vw * 2, fy = tableY - vh - rng.range(H * 0.05, H * 0.2);
      ctx.strokeStyle = css(shade(pal[1], -0.1)); ctx.lineWidth = u * 0.4;
      ctx.beginPath(); ctx.moveTo(vx, tableY - vh); ctx.quadraticCurveTo((vx + fx) / 2, fy + u * 4, fx, fy); ctx.stroke();
      flower(env, ctx, fx, fy, u * rng.range(2.2, 3.8), rng.pick([pal[3], pal[4], pal[5], pal[2]]));
    }
  }
  // fruits
  const fruitCol = [pal[3], mix(pal[3], [200, 40, 30], 0.5), [230, 200, 60], mix(pal[2], [120, 50, 120], 0.5)];
  const n = rng.int(3, 6);
  for (let i = 0; i < n; i++) {
    const fx = W * rng.range(0.15, 0.85), fr = u * rng.range(3.5, 6), fy = tableY + rng.range(0.3, 1.6) * fr;
    if (Math.abs(fx - vx) < vw * 1.2) continue;
    const c = rng.pick(fruitCol);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(fx + fr * 0.4, fy + fr * 0.8, fr * 1.1, fr * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    const fg = ctx.createRadialGradient(fx - fr * 0.4, fy - fr * 0.4, fr * 0.1, fx, fy, fr);
    fg.addColorStop(0, css(shade(c, 0.45))); fg.addColorStop(0.6, css(c)); fg.addColorStop(1, css(shade(c, -0.45)));
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.arc(fx, fy, fr, 0, Math.PI * 2); ctx.fill();
  }
  // candle
  if (rng.chance(0.35)) {
    const cx = W * rng.range(0.7, 0.88);
    ctx.fillStyle = css([236, 228, 210]);
    ctx.fillRect(cx - u * 1.2, tableY - H * 0.22, u * 2.4, H * 0.22);
    sun(env, ctx, cx, tableY - H * 0.24, u * 0.9, [255, 210, 120], 6);
  }
}

function flower(env, ctx, x, y, r, c) {
  const { rng } = env;
  const n = rng.int(5, 9);
  const rot = rng.range(0, Math.PI);
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    ctx.fillStyle = css(shade(c, rng.range(-0.15, 0.2)));
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.55, r * 0.25, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = css(mix(c, [60, 40, 10], 0.6));
  ctx.beginPath(); ctx.arc(x, y, r * 0.28, 0, Math.PI * 2); ctx.fill();
}

function sceneNature(env, ctx) {
  const { W, H, pal, rng, u } = env;
  const v = rng.next();
  if (v < 0.4) {
    // flower field
    const hz = H * rng.range(0.3, 0.45);
    const s = drawSky(env, ctx, hz);
    for (let i = 0; i < 3; i++) cloud(env, ctx, rng.range(0, W), rng.range(hz * 0.2, hz * 0.7), u * 6, mix(s.hor, [255, 255, 255], 0.4), 0.5);
    ridge(env, ctx, hz + H * 0.02, H * 0.04, 0.5, mix(pal[1], s.hor, 0.4));
    const g = ctx.createLinearGradient(0, hz, 0, H);
    g.addColorStop(0, css(mix(pal[2], s.hor, 0.3))); g.addColorStop(1, css(shade(pal[1], -0.15)));
    ctx.fillStyle = g; ctx.fillRect(0, hz + H * 0.03, W, H);
    for (let i = 0; i < 6; i++) tree(env, ctx, rng.range(0, W), hz + H * 0.04, H * 0.1, shade(pal[1], -0.2), pal[0], 'round');
    const cols = [pal[3], pal[4], pal[5], pal[2]];
    for (let i = 0; i < 520; i++) {
      const t = Math.pow(rng.next(), 1.4);
      const y = hz + H * 0.05 + t * (H - hz);
      const r = u * (0.25 + t * 2.4);
      ctx.fillStyle = css(shade(rng.pick(cols), rng.range(-0.1, 0.25)), 0.9);
      ctx.beginPath(); ctx.arc(rng.range(0, W), y, r, 0, Math.PI * 2); ctx.fill();
    }
  } else if (v < 0.75) {
    // forest interior with light rays
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, css(mix(pal[4], pal[5], 0.4))); g.addColorStop(1, css(mix(pal[2], pal[1], 0.5)));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (let layer = 0; layer < 3; layer++) {
      const fog = 0.6 - layer * 0.25;
      const n = 6 + layer * 3;
      for (let i = 0; i < n; i++) {
        const x = rng.range(0, W), w = u * (1.5 + layer * 2.5) * rng.range(0.7, 1.4);
        ctx.fillStyle = css(mix(shade(pal[0], 0.1), pal[4], fog));
        ctx.fillRect(x - w / 2, 0, w, H);
      }
    }
    for (let i = 0; i < 5; i++) {
      const x = rng.range(0, W);
      ctx.fillStyle = css(pal[5], 0.12);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + W * 0.1, 0); ctx.lineTo(x + W * 0.35, H); ctx.lineTo(x + W * 0.15, H); ctx.fill();
    }
    ctx.fillStyle = css(shade(pal[1], -0.2));
    ridge(env, ctx, H * 0.88, H * 0.04, 0.6, shade(pal[1], -0.2));
    for (let i = 0; i < 40; i++) {
      const x = rng.range(0, W), y = H * rng.range(0.82, 1);
      ctx.strokeStyle = css(mix(pal[2], pal[3], rng.next()), 0.8); ctx.lineWidth = u * 0.5;
      for (let k = -3; k <= 3; k++) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + k * u * 1.5, y - u * rng.range(3, 6)); ctx.stroke(); }
    }
  } else {
    // bouquet close-up
    const g = ctx.createRadialGradient(W / 2, H / 2, 1, W / 2, H / 2, W * 0.7);
    g.addColorStop(0, css(shade(pal[4], 0.1))); g.addColorStop(1, css(shade(pal[1], -0.1)));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = css(mix(pal[1], pal[2], rng.next()), 0.9);
      const x = rng.range(0, W), y = rng.range(H * 0.3, H);
      ctx.beginPath(); ctx.ellipse(x, y, u * 3, u * 9, rng.range(-1, 1), 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 16; i++) flower(env, ctx, rng.range(W * 0.1, W * 0.9), rng.range(H * 0.15, H * 0.85), u * rng.range(5, 11), rng.pick([pal[3], pal[4], pal[5], pal[2]]));
  }
}

function sceneArchitecture(env, ctx) {
  const { W, H, pal, rng, u } = env;
  const v = rng.next();
  const stone = mix(pal[4], pal[3], 0.3);
  if (v < 0.4) {
    // perspective street
    const vx = W * rng.range(0.4, 0.6), vy = H * rng.range(0.45, 0.6);
    drawSky(env, ctx, vy);
    ctx.fillStyle = css(mix(pal[2], pal[1], 0.6));
    ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(vx, vy); ctx.lineTo(W, H); ctx.fill();
    for (const side of [-1, 1]) {
      let near = side < 0 ? 0 : W;
      const bands = rng.int(3, 5);
      for (let b = 0; b < bands; b++) {
        const t0 = b / bands, t1 = (b + 1) / bands;
        const x0 = near + (vx - near) * (t0 * 0.85), x1 = near + (vx - near) * (t1 * 0.85);
        const top0 = H * rng.range(0.0, 0.2) + (vy - H * 0.1) * t0 * 0.9, top1 = top0 + (vy - top0) * 0.25;
        const bot0 = H + (vy - H) * t0 * 0.85, bot1 = H + (vy - H) * t1 * 0.85;
        const c = mix(stone, pal[rng.int(1, 3)], rng.range(0.1, 0.5));
        ctx.fillStyle = css(shade(c, side < 0 ? -0.05 : -0.25));
        ctx.beginPath(); ctx.moveTo(x0, top0); ctx.lineTo(x1, top1); ctx.lineTo(x1, bot1); ctx.lineTo(x0, bot0); ctx.fill();
        // windows
        ctx.fillStyle = css(shade(pal[0], 0.1), 0.75);
        for (let r = 0; r < 4; r++) {
          for (let k = 0; k < 2; k++) {
            const tt = (k + 0.3) / 2.2;
            const wx = x0 + (x1 - x0) * tt;
            const yt = top0 + (top1 - top0) * tt, yb = bot0 + (bot1 - bot0) * tt;
            const wy = yt + (yb - yt) * (0.12 + r * 0.2);
            const wh = (yb - yt) * 0.1, ww = Math.abs(x1 - x0) * 0.22;
            ctx.fillRect(wx - ww / 2, wy, ww, wh);
          }
        }
      }
    }
  } else if (v < 0.75) {
    // classical temple / colonnade
    const hz = H * 0.72;
    drawSky(env, ctx, hz);
    ctx.fillStyle = css(mix(pal[2], pal[1], 0.4)); ctx.fillRect(0, hz, W, H - hz);
    const cols = rng.int(4, 6);
    const x0 = W * 0.12, x1 = W * 0.88, top = H * 0.32, base = H * 0.78;
    ctx.fillStyle = css(shade(stone, -0.1));
    for (let s = 0; s < 3; s++) ctx.fillRect(x0 - u * (s + 1) * 2, base + s * u * 2, (x1 - x0) + u * (s + 1) * 4, u * 2);
    for (let i = 0; i < cols; i++) {
      const cx = x0 + (i + 0.5) * (x1 - x0) / cols, cw = (x1 - x0) / cols * 0.42;
      const cg = ctx.createLinearGradient(cx - cw / 2, 0, cx + cw / 2, 0);
      cg.addColorStop(0, css(shade(stone, -0.3))); cg.addColorStop(0.4, css(shade(stone, 0.3))); cg.addColorStop(1, css(shade(stone, -0.4)));
      ctx.fillStyle = cg; ctx.fillRect(cx - cw / 2, top, cw, base - top);
      ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1;
      for (let f = -2; f <= 2; f++) { ctx.beginPath(); ctx.moveTo(cx + f * cw / 6, top); ctx.lineTo(cx + f * cw / 6, base); ctx.stroke(); }
    }
    ctx.fillStyle = css(shade(stone, 0.05)); ctx.fillRect(x0 - u * 2, top - u * 5, x1 - x0 + u * 4, u * 5);
    ctx.fillStyle = css(shade(stone, -0.08));
    ctx.beginPath(); ctx.moveTo(x0 - u * 3, top - u * 5); ctx.lineTo(W / 2, top - H * 0.17); ctx.lineTo(x1 + u * 3, top - u * 5); ctx.fill();
  } else {
    // cathedral facade
    const g = drawSky(env, ctx, H);
    const cx = W / 2, fw = W * 0.6, top = H * 0.25;
    ctx.fillStyle = css(shade(stone, -0.05));
    ctx.fillRect(cx - fw / 2, top, fw, H - top);
    for (const s of [-1, 1]) {
      ctx.fillRect(cx + s * fw / 2 - (s > 0 ? 0 : W * 0.12), H * 0.08, W * 0.12, H);
      ctx.beginPath(); ctx.moveTo(cx + s * fw / 2 - (s > 0 ? 0 : W * 0.12), H * 0.08); ctx.lineTo(cx + s * fw / 2 + (s > 0 ? W * 0.06 : -W * 0.06), -H * 0.02); ctx.lineTo(cx + s * fw / 2 + (s > 0 ? W * 0.12 : 0), H * 0.08); ctx.fill();
    }
    ctx.beginPath(); ctx.moveTo(cx - fw / 2, top); ctx.lineTo(cx, top - H * 0.12); ctx.lineTo(cx + fw / 2, top); ctx.fill();
    const rr = fw * 0.18;
    const rg = ctx.createRadialGradient(cx, top + rr * 1.4, 1, cx, top + rr * 1.4, rr);
    rg.addColorStop(0, css(pal[4])); rg.addColorStop(0.5, css(pal[3])); rg.addColorStop(1, css(pal[2]));
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(cx, top + rr * 1.4, rr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = css(shade(stone, -0.4)); ctx.lineWidth = u * 0.5;
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(cx, top + rr * 1.4); ctx.lineTo(cx + Math.cos(a) * rr, top + rr * 1.4 + Math.sin(a) * rr); ctx.stroke(); }
    ctx.fillStyle = css(shade(pal[0], 0.05));
    ctx.beginPath(); ctx.moveTo(cx - fw * 0.15, H); ctx.lineTo(cx - fw * 0.15, H * 0.72); ctx.quadraticCurveTo(cx, H * 0.58, cx + fw * 0.15, H * 0.72); ctx.lineTo(cx + fw * 0.15, H); ctx.fill();
  }
}

function sceneCityscape(env, ctx) {
  const { W, H, pal, rng, u } = env;
  const hz = H * rng.range(0.6, 0.72);
  const g = ctx.createLinearGradient(0, 0, 0, hz);
  g.addColorStop(0, css(shade(pal[0], -0.1))); g.addColorStop(0.7, css(pal[1])); g.addColorStop(1, css(mix(pal[2], pal[3], 0.4)));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, hz);
  for (let i = 0; i < 90; i++) { ctx.fillStyle = css(pal[5], rng.range(0.3, 0.9)); ctx.fillRect(rng.range(0, W), rng.range(0, hz * 0.6), 1.2, 1.2); }
  sun(env, ctx, W * rng.range(0.1, 0.9), H * rng.range(0.1, 0.25), u * 3.5, mix(pal[5], [250, 245, 220], 0.5), 3);
  const layers = [[0.55, 0.35], [0.85, 0.15], [1, 0]];
  for (const [heightK, fade] of layers) {
    let x = -rng.range(0, W * 0.05);
    while (x < W) {
      const bw = W * rng.range(0.04, 0.1), bh = H * rng.range(0.1, 0.45) * heightK;
      const c = mix(shade(pal[0], 0.05), pal[2], fade);
      ctx.fillStyle = css(c);
      ctx.fillRect(x, hz - bh, bw, bh + 1);
      if (rng.chance(0.2)) { ctx.beginPath(); ctx.moveTo(x, hz - bh); ctx.lineTo(x + bw / 2, hz - bh - H * 0.05); ctx.lineTo(x + bw, hz - bh); ctx.fill(); }
      if (fade < 0.2) {
        for (let wy = hz - bh + u * 1.5; wy < hz - u; wy += u * 2.2) {
          for (let wx = x + u; wx < x + bw - u; wx += u * 1.8) {
            if (rng.chance(0.42)) { ctx.fillStyle = css(rng.chance(0.8) ? pal[4] : pal[3], rng.range(0.55, 1)); ctx.fillRect(wx, wy, u * 0.9, u * 1.1); }
          }
        }
      }
      x += bw + rng.range(0, u);
    }
  }
  waterBand(env, ctx, hz, H, mix(pal[1], pal[2], 0.3), shade(pal[0], -0.1));
  for (let i = 0; i < 70; i++) {
    const x = rng.range(0, W), y = hz + rng.range(0, H - hz);
    ctx.fillStyle = css(rng.chance(0.7) ? pal[4] : pal[3], rng.range(0.15, 0.5));
    ctx.fillRect(x, y, u * rng.range(0.4, 1), u * rng.range(1.5, 5));
  }
}

function sceneMythology(env, ctx) {
  const { W, H, pal, rng, u } = env;
  const v = rng.next();
  const hz = H * rng.range(0.6, 0.75);
  const s = drawSky(env, ctx, hz);
  // god rays
  const rx = W * rng.range(0.3, 0.7), ry = H * rng.range(0.12, 0.3);
  for (let i = 0; i < 14; i++) {
    const a = rng.range(Math.PI * 0.15, Math.PI * 0.85);
    const w = rng.range(0.03, 0.08);
    ctx.fillStyle = css(pal[5], rng.range(0.05, 0.13));
    ctx.beginPath(); ctx.moveTo(rx, ry);
    ctx.lineTo(rx + Math.cos(a - w) * H * 1.4, ry + Math.sin(a - w) * H * 1.4);
    ctx.lineTo(rx + Math.cos(a + w) * H * 1.4, ry + Math.sin(a + w) * H * 1.4);
    ctx.fill();
  }
  sun(env, ctx, rx, ry, u * 5, mix(pal[5], pal[4], 0.3), 5);
  for (let i = 0; i < 5; i++) cloud(env, ctx, rng.range(0, W), rng.range(H * 0.15, hz * 0.85), u * rng.range(6, 11), mix(s.mid, pal[1], 0.3), 0.6);
  if (v < 0.5) {
    // sea and falling winged figure (Icarus)
    waterBand(env, ctx, hz, H, mix(pal[2], s.hor, 0.3), shade(pal[0], 0.05), { x: rx, w: u * 8, c: pal[4] });
    const fx = rx + W * rng.range(-0.2, 0.2), fy = ry + H * rng.range(0.15, 0.3);
    figureWinged(env, ctx, fx, fy, H * 0.22, rng.range(-0.6, 0.6));
    for (let i = 0; i < 12; i++) {
      const x = fx + rng.range(-W * 0.2, W * 0.2), y = fy + rng.range(0, H * 0.35);
      ctx.fillStyle = css(pal[5], 0.8);
      ctx.beginPath(); ctx.ellipse(x, y, u * 0.6, u * 1.8, rng.range(0, Math.PI), 0, Math.PI * 2); ctx.fill();
    }
  } else {
    // temple on a cliff with a towering figure
    ctx.fillStyle = css(shade(pal[0], 0.1));
    ridge(env, ctx, hz, H * 0.06, 0.6, shade(pal[0], 0.1));
    const tx = W * rng.range(0.15, 0.4), ty = hz - H * 0.02;
    ctx.fillStyle = css(mix(pal[4], pal[3], 0.3));
    for (let i = 0; i < 5; i++) ctx.fillRect(tx + i * u * 3, ty - H * 0.1, u * 1.4, H * 0.1);
    ctx.beginPath(); ctx.moveTo(tx - u * 2, ty - H * 0.1); ctx.lineTo(tx + u * 7.5, ty - H * 0.15); ctx.lineTo(tx + u * 16, ty - H * 0.1); ctx.fill();
    const gx = W * rng.range(0.55, 0.75), gy = H * 0.15;
    ctx.fillStyle = css(mix(pal[1], s.mid, 0.4), 0.55);
    ctx.beginPath(); ctx.ellipse(gx, gy + H * 0.25, W * 0.14, H * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(gx, gy, W * 0.06, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = css(pal[5], 0.7); ctx.lineWidth = u * 0.8;
    ctx.beginPath(); ctx.arc(gx, gy, W * 0.09, 0, Math.PI * 2); ctx.stroke();
    // lightning
    ctx.strokeStyle = css([255, 250, 220], 0.9); ctx.lineWidth = u * 0.6;
    let lx = gx + W * 0.1, ly = gy + H * 0.1;
    ctx.beginPath(); ctx.moveTo(lx, ly);
    for (let i = 0; i < 6; i++) { lx += rng.range(-u * 4, u * 4); ly += H * 0.07; ctx.lineTo(lx, ly); }
    ctx.stroke();
  }
}

function figureWinged(env, ctx, x, y, s, rot) {
  const { pal, rng } = env;
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const body = mix(pal[0], pal[1], 0.4);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = css(shade(pal[5], -0.05 - i * 0.03), 0.95);
      ctx.beginPath();
      ctx.ellipse(side * s * (0.12 + i * 0.05), -s * 0.05 - i * s * 0.025, s * 0.32, s * 0.05, side * (0.35 + i * 0.09), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = css(body);
  ctx.beginPath(); ctx.ellipse(0, s * 0.1, s * 0.07, s * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(0, -s * 0.14, s * 0.06, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = s * 0.035; ctx.strokeStyle = css(body); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-s * 0.03, s * 0.28); ctx.lineTo(-s * 0.08, s * 0.48); ctx.moveTo(s * 0.03, s * 0.28); ctx.lineTo(s * 0.1, s * 0.45); ctx.stroke();
  ctx.restore();
}

function sceneCosmic(env, ctx) {
  const { W, H, pal, rng, u } = env;
  ctx.fillStyle = css(shade(pal[0], -0.2)); ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 26; i++) {
    const x = rng.range(-0.1, 1.1) * W, y = rng.range(-0.1, 1.1) * H, r = rng.range(0.1, 0.4) * W;
    const c = rng.pick([pal[1], pal[2], pal[3], pal[4]]);
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, css(c, 0.22)); g.addColorStop(1, css(c, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 260; i++) {
    const x = rng.range(0, W), y = rng.range(0, H), r = rng.range(0.3, 1.2) * (rng.chance(0.05) ? 2.5 : 1);
    ctx.fillStyle = css(mix(pal[5], [255, 255, 255], 0.5), rng.range(0.4, 1));
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  const n = rng.int(1, 3);
  for (let i = 0; i < n; i++) {
    const x = rng.range(0.15, 0.85) * W, y = rng.range(0.2, 0.8) * H, r = rng.range(0.06, 0.2) * Math.min(W, H) * (i === 0 ? 1.6 : 0.8);
    const c = rng.pick([pal[2], pal[3], pal[4]]);
    const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, css(shade(c, 0.4))); g.addColorStop(0.7, css(c)); g.addColorStop(1, css(shade(c, -0.7)));
    if (rng.chance(0.5)) {
      ctx.strokeStyle = css(pal[4], 0.6); ctx.lineWidth = r * 0.08;
      ctx.beginPath(); ctx.ellipse(x, y, r * 1.8, r * 0.45, -0.3, Math.PI, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x, y, r * 1.8, r * 0.45, -0.3, 0, Math.PI); ctx.stroke();
    } else {
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (rng.chance(0.5)) {
    const x = rng.range(0.2, 0.8) * W, y = rng.range(0.1, 0.4) * H;
    const g = ctx.createLinearGradient(x, y, x - W * 0.3, y - H * 0.15);
    g.addColorStop(0, css(pal[5], 0.9)); g.addColorStop(1, css(pal[5], 0));
    ctx.strokeStyle = g; ctx.lineWidth = u * 1.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - W * 0.3, y - H * 0.15); ctx.stroke();
  }
}

const SCENES = {
  landscape: sceneLandscape, seascape: sceneSeascape, portrait: scenePortrait, stilllife: sceneStillLife,
  nature: sceneNature, architecture: sceneArchitecture, cityscape: sceneCityscape, mythology: sceneMythology, cosmic: sceneCosmic,
};

function sceneCanvas(env) {
  const c = mk(env.W, env.H);
  const ctx = c.getContext('2d');
  (SCENES[env.theme] || sceneLandscape)(env, ctx);
  return c;
}

// ---------- surreal additions ----------
function surrealize(env, canvas) {
  const ctx = canvas.getContext('2d');
  const { W, H, pal, rng, u } = env;
  const picks = rng.shuffle(['spheres', 'clock', 'door', 'eye', 'checker', 'island', 'stairs']).slice(0, rng.int(2, 3));
  for (const k of picks) {
    if (k === 'checker') {
      const hz = H * 0.62;
      for (let r = 0; r < 8; r++) {
        const y0 = hz + (H - hz) * Math.pow(r / 8, 1.6), y1 = hz + (H - hz) * Math.pow((r + 1) / 8, 1.6);
        for (let c = -8; c < 8; c++) {
          const x0a = W / 2 + c * (W / 6) * ((y0 - hz) / (H - hz)) * 1.4, x1a = W / 2 + (c + 1) * (W / 6) * ((y0 - hz) / (H - hz)) * 1.4;
          const x0b = W / 2 + c * (W / 6) * ((y1 - hz) / (H - hz)) * 1.4, x1b = W / 2 + (c + 1) * (W / 6) * ((y1 - hz) / (H - hz)) * 1.4;
          ctx.fillStyle = (r + c) % 2 === 0 ? css(shade(pal[5], -0.05), 0.85) : css(shade(pal[0], 0.1), 0.85);
          ctx.beginPath(); ctx.moveTo(x0a, y0); ctx.lineTo(x1a, y0); ctx.lineTo(x1b, y1); ctx.lineTo(x0b, y1); ctx.fill();
        }
      }
    } else if (k === 'spheres') {
      for (let i = 0; i < rng.int(2, 5); i++) {
        const x = rng.range(0.1, 0.9) * W, y = rng.range(0.15, 0.6) * H, r = u * rng.range(3, 9);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.ellipse(x + r * 2, H * 0.86, r * 1.3, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
        const c = rng.pick([pal[3], pal[4], pal[2]]);
        const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
        g.addColorStop(0, css(shade(c, 0.6))); g.addColorStop(1, css(shade(c, -0.5)));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
    } else if (k === 'clock') {
      const x = rng.range(0.25, 0.75) * W, y = rng.range(0.55, 0.75) * H, r = u * rng.range(7, 11);
      ctx.fillStyle = css(shade(pal[0], 0.15));
      ctx.fillRect(x - r * 1.6, y + r * 0.2, r * 3.2, u * 1.2);
      ctx.fillStyle = css([230, 200, 120]);
      ctx.beginPath();
      ctx.moveTo(x - r, y);
      ctx.bezierCurveTo(x - r, y - r * 1.3, x + r, y - r * 1.3, x + r, y);
      ctx.bezierCurveTo(x + r * 0.9, y + r * 0.6, x + r * 0.5, y + r * 1.8, x + r * 0.2, y + r * 2.2);
      ctx.bezierCurveTo(x, y + r * 1.2, x - r * 0.6, y + r * 0.4, x - r, y);
      ctx.fill();
      ctx.fillStyle = css([248, 240, 220]);
      ctx.beginPath(); ctx.ellipse(x, y - r * 0.2, r * 0.8, r * 0.7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = css([40, 30, 20]); ctx.lineWidth = u * 0.4;
      ctx.beginPath(); ctx.moveTo(x, y - r * 0.2); ctx.lineTo(x + r * 0.4, y - r * 0.45); ctx.moveTo(x, y - r * 0.2); ctx.lineTo(x - r * 0.1, y + r * 0.3); ctx.stroke();
    } else if (k === 'door') {
      const x = rng.range(0.15, 0.85) * W, base = H * rng.range(0.78, 0.9), dh = H * 0.32, dw = dh * 0.45;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.moveTo(x + dw / 2, base); ctx.lineTo(x + dw / 2 + W * 0.25, base + u * 2); ctx.lineTo(x + dw / 2 + W * 0.25, base + u * 4); ctx.lineTo(x - dw / 2, base); ctx.fill();
      ctx.fillStyle = css(shade(pal[4], -0.1)); ctx.fillRect(x - dw / 2 - u, base - dh - u, dw + u * 2, dh + u);
      const sc = skyColors(env);
      const g = ctx.createLinearGradient(0, base - dh, 0, base);
      g.addColorStop(0, css(sc.top)); g.addColorStop(1, css(sc.hor));
      ctx.fillStyle = g; ctx.fillRect(x - dw / 2, base - dh, dw, dh);
      cloud(env, ctx, x, base - dh * 0.6, u * 2.5, [255, 255, 255], 0.8);
    } else if (k === 'eye') {
      const x = rng.range(0.2, 0.8) * W, y = H * rng.range(0.12, 0.3), r = u * rng.range(8, 13);
      ctx.fillStyle = css([245, 240, 230], 0.95);
      ctx.beginPath(); ctx.moveTo(x - r * 1.6, y); ctx.quadraticCurveTo(x, y - r * 1.2, x + r * 1.6, y); ctx.quadraticCurveTo(x, y + r * 1.2, x - r * 1.6, y); ctx.fill();
      const g = ctx.createRadialGradient(x, y, 1, x, y, r * 0.6);
      g.addColorStop(0, css(pal[3])); g.addColorStop(1, css(pal[1]));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#080808'; ctx.beginPath(); ctx.arc(x, y, r * 0.25, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(x - r * 0.15, y - r * 0.15, r * 0.08, 0, Math.PI * 2); ctx.fill();
    } else if (k === 'island') {
      const x = rng.range(0.25, 0.75) * W, y = H * rng.range(0.3, 0.45), w = W * 0.16;
      ctx.fillStyle = css(shade(pal[1], -0.1));
      ctx.beginPath(); ctx.moveTo(x - w, y); ctx.lineTo(x + w, y); ctx.lineTo(x, y + H * 0.15); ctx.fill();
      ctx.strokeStyle = css(shade(pal[1], -0.2)); ctx.lineWidth = u * 0.3;
      for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.moveTo(x + rng.range(-w, w) * 0.4, y + H * 0.08); ctx.quadraticCurveTo(x + rng.range(-w, w), y + H * 0.2, x + rng.range(-w, w) * 0.6, y + H * 0.26); ctx.stroke(); }
      tree(env, ctx, x, y, H * 0.22, pal[2], pal[0], 'round');
    } else if (k === 'stairs') {
      const x = rng.range(0.2, 0.7) * W, base = H * 0.9;
      for (let i = 0; i < 9; i++) {
        ctx.fillStyle = css(shade(pal[5], -0.05 - i * 0.03));
        ctx.fillRect(x + i * u * 2.5, base - (i + 1) * u * 3.5, u * 6, u * 3.5);
        ctx.fillStyle = 'rgba(0,0,0,0.15)';
        ctx.fillRect(x + i * u * 2.5, base - (i + 1) * u * 3.5 + u * 3, u * 6, u * 0.5);
      }
    }
  }
}

// ---------- abstract / modern / experimental compositions ----------
function abstractComp(env) {
  const { W, H, pal, rng, u, theme } = env;
  const c = mk(W, H);
  const ctx = c.getContext('2d');
  const variants = { nature: ['blobs', 'gestural'], portrait: ['kandinsky', 'blobs'], architecture: ['kandinsky'], cosmic: ['kandinsky', 'gestural'], cityscape: ['kandinsky', 'gestural'] };
  const v = rng.pick(variants[theme] || ['kandinsky', 'gestural', 'blobs']);
  const light = rng.chance(0.6);
  const bg = light ? mix(pal[5], pal[4], rng.range(0, 0.5)) : shade(pal[0], 0.05);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, css(shade(bg, 0.05))); g.addColorStop(1, css(shade(bg, -0.1)));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const cols = [pal[1], pal[2], pal[3], pal[4], light ? pal[0] : pal[5]];
  if (v === 'kandinsky') {
    // large concentric circle
    const cx = W * rng.range(0.25, 0.75), cy = H * rng.range(0.25, 0.7), R = Math.min(W, H) * rng.range(0.15, 0.3);
    for (let i = 4; i >= 1; i--) { ctx.fillStyle = css(rng.pick(cols)); ctx.beginPath(); ctx.arc(cx, cy, R * i / 4, 0, Math.PI * 2); ctx.fill(); }
    for (let i = 0; i < rng.int(6, 12); i++) {
      ctx.fillStyle = css(rng.pick(cols), rng.range(0.7, 1));
      const x = rng.range(0, W), y = rng.range(0, H), r = u * rng.range(1.5, 7);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = css(light ? [20, 20, 20] : [240, 235, 225]); ctx.lineCap = 'round';
    for (let i = 0; i < rng.int(5, 10); i++) {
      ctx.lineWidth = u * rng.range(0.3, 1.4);
      ctx.beginPath(); const x = rng.range(0, W), y = rng.range(0, H), a = rng.range(0, Math.PI), l = W * rng.range(0.15, 0.6);
      ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    for (let i = 0; i < rng.int(2, 5); i++) {
      ctx.fillStyle = css(rng.pick(cols), 0.9);
      const x = rng.range(0, W), y = rng.range(0, H), s = u * rng.range(5, 14);
      ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s, y + s * 0.7); ctx.lineTo(x - s, y + s * 0.7); ctx.fill();
    }
    // checker patch
    const px = rng.range(0, W * 0.7), py = rng.range(0, H * 0.7), cs = u * 2.5;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { ctx.fillStyle = (i + j) % 2 ? css(rng.pick(cols)) : css(bg); ctx.fillRect(px + i * cs, py + j * cs, cs, cs); }
    ctx.strokeStyle = css(rng.pick(cols)); ctx.lineWidth = u * 0.8;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(rng.range(0, W), rng.range(0, H), u * rng.range(6, 18), rng.range(0, 3), rng.range(3, 6)); ctx.stroke(); }
  } else if (v === 'gestural') {
    for (let i = 0; i < rng.int(10, 18); i++) {
      ctx.strokeStyle = css(rng.pick(cols), rng.range(0.6, 0.95));
      ctx.lineWidth = u * rng.range(3, 12); ctx.lineCap = 'round';
      ctx.beginPath();
      const x = rng.range(-0.1, 1.1) * W, y = rng.range(-0.1, 1.1) * H;
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(rng.range(0, W), rng.range(0, H), rng.range(0, W), rng.range(0, H), rng.range(0, W), rng.range(0, H));
      ctx.stroke();
    }
    for (let i = 0; i < 6; i++) { ctx.fillStyle = css(rng.pick(cols), 0.85); ctx.fillRect(rng.range(0, W), rng.range(0, H), u * rng.range(6, 20), u * rng.range(4, 14)); }
  } else {
    for (let i = 0; i < rng.int(6, 11); i++) {
      ctx.fillStyle = css(rng.pick(cols), 0.95);
      const x = rng.range(0.05, 0.95) * W, y = rng.range(0.05, 0.95) * H, r = u * rng.range(5, 16);
      ctx.beginPath();
      const n = 7;
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * Math.PI * 2, rr = r * rng.range(0.6, 1.3);
        const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(px, py); else ctx.quadraticCurveTo(x + Math.cos(a - 0.4) * rr * 1.3, y + Math.sin(a - 0.4) * rr * 1.3, px, py);
      }
      ctx.fill();
    }
  }
  return c;
}

function modernComp(env) {
  const { W, H, pal, rng, u, theme } = env;
  const c = mk(W, H);
  const ctx = c.getContext('2d');
  const pref = { architecture: 'mondrian', cityscape: 'mondrian', landscape: 'rothko', seascape: 'rothko', portrait: 'pop', stilllife: 'pop', mythology: 'pop', cosmic: 'albers', nature: 'stripes' };
  const v = rng.chance(0.65) ? pref[theme] || 'rothko' : rng.pick(['mondrian', 'rothko', 'pop', 'albers', 'stripes']);
  if (v === 'mondrian') {
    ctx.fillStyle = css(mix(pal[5], [245, 242, 235], 0.6)); ctx.fillRect(0, 0, W, H);
    const xs = [0, W], ys = [0, H];
    for (let i = 0; i < rng.int(2, 4); i++) xs.push(rng.range(0.1, 0.9) * W);
    for (let i = 0; i < rng.int(2, 4); i++) ys.push(rng.range(0.1, 0.9) * H);
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
      if (rng.chance(0.3)) { ctx.fillStyle = css(rng.pick([pal[2], pal[3], pal[4], pal[1]])); ctx.fillRect(xs[i], ys[j], xs[i + 1] - xs[i], ys[j + 1] - ys[j]); }
    }
    ctx.fillStyle = '#121212';
    const lw = u * 1.6;
    for (const x of xs) ctx.fillRect(x - lw / 2, 0, lw, H);
    for (const y of ys) ctx.fillRect(0, y - lw / 2, W, lw);
  } else if (v === 'rothko') {
    ctx.fillStyle = css(shade(pal[rng.int(0, 2)], -0.05)); ctx.fillRect(0, 0, W, H);
    const n = rng.int(2, 3);
    let y = H * 0.06;
    const total = H * 0.88;
    for (let i = 0; i < n; i++) {
      const h = total / n - u * 2;
      const col = rng.pick([pal[2], pal[3], pal[4], pal[1]]);
      for (let k = 0; k < 6; k++) {
        ctx.fillStyle = css(shade(col, rng.range(-0.08, 0.08)), 0.35);
        const e = u * rng.range(0, 2);
        ctx.fillRect(W * 0.08 + e, y + e, W * 0.84 - e * 2, h - e * 2);
      }
      y += h + u * 2;
    }
  } else if (v === 'pop') {
    const scene = sceneCanvas(env);
    const sctx = scene.getContext('2d');
    const d = sctx.getImageData(0, 0, W, H);
    const levels = [pal[0], pal[2], pal[3], pal[5]];
    for (let i = 0; i < d.data.length; i += 4) {
      const l = (d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11) / 255;
      const q = levels[Math.min(3, Math.floor(l * 4))];
      d.data[i] = q[0]; d.data[i + 1] = q[1]; d.data[i + 2] = q[2];
    }
    ctx.putImageData(d, 0, 0);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    const step = Math.max(3, u * 1.4);
    for (let y = 0; y < H; y += step) for (let x = (y / step) % 2 ? step / 2 : 0; x < W; x += step) { ctx.beginPath(); ctx.arc(x, y, step * 0.22, 0, Math.PI * 2); ctx.fill(); }
  } else if (v === 'albers') {
    const n = 4;
    for (let i = 0; i < n; i++) {
      const k = i / n;
      ctx.fillStyle = css(pal[(i + 1) % 6]);
      const w = W * (1 - k * 0.7), h = H * (1 - k * 0.7);
      ctx.fillRect((W - w) / 2, (H - h) * 0.65, w, h);
    }
  } else {
    const n = rng.int(7, 14), ang = rng.pick([0, Math.PI / 4, -Math.PI / 4, Math.PI / 2]);
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(ang);
    const D = Math.hypot(W, H);
    for (let i = 0; i < n; i++) { ctx.fillStyle = css(pal[i % 6]); ctx.fillRect(-D / 2 + i * D / n, -D / 2, D / n + 1, D); }
    ctx.restore();
  }
  return c;
}

function experimentalComp(env) {
  const { W, H, pal, rng, u, noise } = env;
  const v = rng.pick(['flow', 'glitch', 'sort', 'truchet']);
  if (v === 'glitch' || v === 'sort') {
    const base = sceneCanvas(env);
    const ctx = base.getContext('2d');
    if (v === 'glitch') {
      const copy = mk(W, H); copy.getContext('2d').drawImage(base, 0, 0);
      for (let i = 0; i < 26; i++) {
        const y = rng.range(0, H), h = rng.range(2, H * 0.06), dx = rng.range(-W * 0.12, W * 0.12);
        ctx.drawImage(copy, 0, y, W, h, dx, y, W, h);
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.25;
      ctx.drawImage(copy, u * 1.2, 0);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = css(pal[3], 0.6);
      for (let i = 0; i < 10; i++) ctx.fillRect(rng.range(0, W), rng.range(0, H), rng.range(u * 2, W * 0.2), rng.range(1, u));
    } else {
      const d = ctx.getImageData(0, 0, W, H);
      const px = d.data;
      const cols = [];
      for (let x = 0; x < W; x++) {
        if (rng.chance(0.55)) continue;
        const y0 = Math.floor(rng.range(0, H * 0.6)), y1 = Math.min(H, y0 + Math.floor(rng.range(H * 0.2, H * 0.6)));
        const seg = [];
        for (let y = y0; y < y1; y++) { const i = (y * W + x) * 4; seg.push([px[i], px[i + 1], px[i + 2]]); }
        seg.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
        for (let y = y0; y < y1; y++) { const i = (y * W + x) * 4; const s = seg[y - y0]; px[i] = s[0]; px[i + 1] = s[1]; px[i + 2] = s[2]; }
        cols.push(x);
      }
      ctx.putImageData(d, 0, 0);
    }
    return base;
  }
  const c = mk(W, H);
  const ctx = c.getContext('2d');
  if (v === 'flow') {
    ctx.fillStyle = css(shade(pal[0], -0.1)); ctx.fillRect(0, 0, W, H);
    const scale = 0.004 * (512 / Math.max(W, H)) * rng.range(0.6, 1.6);
    ctx.lineCap = 'round';
    for (let i = 0; i < 700; i++) {
      let x = rng.range(0, W), y = rng.range(0, H);
      ctx.strokeStyle = css(pal[1 + Math.floor(rng.next() * 5)], rng.range(0.3, 0.8));
      ctx.lineWidth = rng.range(0.4, 1.6) * u * 0.6;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 40; k++) {
        const a = noise.fbm(x * scale, y * scale, 3) * Math.PI * 3;
        x += Math.cos(a) * u * 0.9; y += Math.sin(a) * u * 0.9;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = css(pal[5]); ctx.fillRect(0, 0, W, H);
    const s = u * rng.range(5, 9);
    ctx.lineWidth = s * 0.22;
    for (let y = 0; y < H + s; y += s) for (let x = 0; x < W + s; x += s) {
      ctx.strokeStyle = css(rng.pick([pal[1], pal[2], pal[3]]));
      ctx.beginPath();
      if (rng.chance(0.5)) { ctx.arc(x, y, s / 2, 0, Math.PI / 2); ctx.moveTo(x + s, y + s / 2); ctx.arc(x + s, y + s, s / 2, Math.PI * 1.5, Math.PI, true); }
      else { ctx.arc(x + s, y, s / 2, Math.PI / 2, Math.PI); ctx.moveTo(x + s / 2, y + s); ctx.arc(x, y + s, s / 2, Math.PI * 1.5, Math.PI * 2); }
      ctx.stroke();
    }
  }
  return c;
}

// ---------- style passes ----------
function impressionize(env, base, opts = {}) {
  const { W, H, r2, u } = env;
  const out = mk(W, H);
  const ctx = out.getContext('2d');
  ctx.drawImage(blurCanvas(base, 0.75), 0, 0);
  const sample = sampler(base);
  const dab = (env.brushDab || 1) * u * (opts.size || 1.3);
  const dots = env.technique === 'pointillism' || opts.dots;
  const count = Math.round((W * H) / (dab * dab * (dots ? 0.8 : 1.4)));
  const sloppy = 1 - env.finesse;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = r2.range(0, W), y = r2.range(0, H);
    let c = sample(x, y);
    c = jit(saturate(c, 0.25), r2, 18 + sloppy * 20);
    if (r2.chance(0.08)) c = shade(c, 0.25);
    ctx.fillStyle = ctx.strokeStyle = css(c, 0.85);
    if (dots) {
      ctx.beginPath(); ctx.arc(x, y, dab * r2.range(0.25, 0.45), 0, Math.PI * 2); ctx.fill();
    } else {
      const a = env.noise.val(x * 0.01, y * 0.01) * 1.2 + r2.range(-0.4, 0.4);
      const l = dab * r2.range(0.6, 1.4);
      ctx.lineWidth = dab * r2.range(0.35, 0.6);
      ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * l / 2, y - Math.sin(a) * l / 2); ctx.lineTo(x + Math.cos(a) * l / 2, y + Math.sin(a) * l / 2); ctx.stroke();
    }
  }
  return out;
}

function expressionize(env, base) {
  const { W, H, r2, u, noise } = env;
  const out = mk(W, H);
  const ctx = out.getContext('2d');
  ctx.filter = 'none';
  ctx.drawImage(base, 0, 0);
  // exaggerate contrast and saturation
  const d = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < d.data.length; i += 4) {
    const c = saturate([d.data[i], d.data[i + 1], d.data[i + 2]], 0.6);
    for (let k = 0; k < 3; k++) d.data[i + k] = cl((c[k] - 128) * 1.25 + 128);
  }
  ctx.putImageData(d, 0, 0);
  const sample = sampler(out);
  const cx = W * r2.range(0.3, 0.7), cy = H * r2.range(0.15, 0.4);
  const dab = (env.brushDab || 1) * u * 1.4;
  ctx.lineCap = 'round';
  const n = Math.round((W * H) / (dab * dab * 6));
  for (let i = 0; i < n; i++) {
    let x = r2.range(0, W), y = r2.range(0, H);
    const c = jit(sample(x, y), r2, 25);
    ctx.strokeStyle = css(c, 0.75);
    ctx.lineWidth = dab * r2.range(0.4, 0.9);
    ctx.beginPath(); ctx.moveTo(x, y);
    const swirl = y < H * 0.5;
    for (let k = 0; k < 6; k++) {
      let a;
      if (swirl) a = Math.atan2(y - cy, x - cx) + Math.PI / 2 + noise.val(x * 0.02, y * 0.02) * 0.6;
      else a = noise.fbm(x * 0.008, y * 0.008, 2) * Math.PI * 2;
      x += Math.cos(a) * dab * 0.9; y += Math.sin(a) * dab * 0.9;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // dark outlines
  ctx.strokeStyle = 'rgba(15,10,10,0.35)';
  for (let i = 0; i < 40; i++) {
    ctx.lineWidth = u * r2.range(0.4, 1);
    ctx.beginPath();
    const x = r2.range(0, W), y = r2.range(H * 0.4, H);
    ctx.moveTo(x, y); ctx.quadraticCurveTo(x + r2.range(-1, 1) * u * 10, y + r2.range(-1, 1) * u * 6, x + r2.range(-1, 1) * u * 14, y + r2.range(-1, 1) * u * 10);
    ctx.stroke();
  }
  return out;
}

function classicize(env, base) {
  const { W, H, r2, u } = env;
  const out = mk(W, H);
  const ctx = out.getContext('2d');
  ctx.drawImage(blurCanvas(base, 0.25), 0, 0);
  // warm amber glaze
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(214,170,100,0.45)';
  ctx.fillRect(0, 0, W, H);
  // chiaroscuro: strong light from upper left
  const g = ctx.createRadialGradient(W * 0.38, H * 0.32, Math.min(W, H) * 0.1, W * 0.45, H * 0.45, Math.max(W, H) * 0.8);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(150,130,110,1)'); g.addColorStop(1, 'rgba(25,18,12,1)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = 'rgba(60,40,15,0.12)'; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  // craquelure
  ctx.strokeStyle = 'rgba(30,20,10,0.16)'; ctx.lineWidth = Math.max(0.5, u * 0.12);
  for (let i = 0; i < 60; i++) {
    let x = r2.range(0, W), y = r2.range(0, H);
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += r2.range(-1, 1) * u * 3; y += r2.range(-1, 1) * u * 3; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  return out;
}

function realize(env, base, crisp = false) {
  const { W, H, r2 } = env;
  const out = mk(W, H);
  const ctx = out.getContext('2d');
  ctx.drawImage(base, 0, 0);
  if (!crisp) {
    ctx.globalAlpha = 0.35;
    ctx.drawImage(blurCanvas(base, 0.5), 0, 0);
    ctx.globalAlpha = 1;
  }
  // soft light & grain
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, 'rgba(255,245,225,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0.10)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(0,0,0,0.05)';
  for (let i = 0; i < W * H / 60; i++) ctx.fillRect(r2.range(0, W), r2.range(0, H), 1, 1);
  return out;
}

// ---------- techniques & finishing ----------
function applyTechnique(env, canvas) {
  const ctx = canvas.getContext('2d');
  const { W, H, pal, r2, u } = env;
  switch (env.technique) {
    case 'impasto': {
      const dab = u * 1.6 * (env.brushDab || 1);
      for (let i = 0; i < (W * H) / (dab * dab * 3); i++) {
        const x = r2.range(0, W), y = r2.range(0, H), a = r2.range(-0.6, 0.6), l = dab * r2.range(0.8, 1.6);
        ctx.lineWidth = dab * 0.25; ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(255,250,240,0.14)';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
        ctx.strokeStyle = 'rgba(0,0,0,0.12)';
        ctx.beginPath(); ctx.moveTo(x + 1.2, y + 1.6); ctx.lineTo(x + Math.cos(a) * l + 1.2, y + Math.sin(a) * l + 1.6); ctx.stroke();
      }
      break;
    }
    case 'glazing': {
      ctx.globalCompositeOperation = 'soft-light';
      const g = ctx.createRadialGradient(W * 0.45, H * 0.4, 1, W / 2, H / 2, Math.max(W, H) * 0.7);
      g.addColorStop(0, css(pal[5], 0.55)); g.addColorStop(1, css(pal[1], 0.4));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      break;
    }
    case 'sfumato': {
      const b = blurCanvas(canvas, 0.6);
      ctx.globalAlpha = 0.45; ctx.drawImage(b, 0, 0); ctx.globalAlpha = 1;
      break;
    }
    case 'drip': {
      for (let i = 0; i < 26; i++) {
        const x = r2.range(0, W), y = r2.range(-H * 0.1, H * 0.7), len = r2.range(H * 0.08, H * 0.45);
        const c = r2.pick([pal[0], pal[3], pal[4], pal[5], pal[2]]);
        ctx.strokeStyle = css(c, 0.85); ctx.lineWidth = u * r2.range(0.3, 1.1); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + r2.range(-1, 1) * u, y + len); ctx.stroke();
        ctx.fillStyle = css(c, 0.85); ctx.beginPath(); ctx.arc(x, y + len, u * 0.7, 0, Math.PI * 2); ctx.fill();
      }
      for (let i = 0; i < 140; i++) {
        ctx.fillStyle = css(r2.pick([pal[0], pal[4], pal[5]]), r2.range(0.5, 0.9));
        ctx.beginPath(); ctx.arc(r2.range(0, W), r2.range(0, H), u * r2.range(0.15, 0.8), 0, Math.PI * 2); ctx.fill();
      }
      ctx.lineWidth = u * 0.35;
      for (let i = 0; i < 8; i++) {
        ctx.strokeStyle = css(r2.pick([pal[0], pal[5]]), 0.7);
        ctx.beginPath(); let x = r2.range(0, W), y = r2.range(0, H); ctx.moveTo(x, y);
        for (let k = 0; k < 10; k++) { x += r2.range(-1, 1) * W * 0.12; y += r2.range(-1, 1) * H * 0.12; ctx.lineTo(x, y); }
        ctx.stroke();
      }
      break;
    }
    case 'collage': {
      for (let i = 0; i < r2.int(4, 7); i++) {
        const w = W * r2.range(0.12, 0.3), h = H * r2.range(0.08, 0.22);
        ctx.save();
        ctx.translate(r2.range(0, W), r2.range(0, H)); ctx.rotate(r2.range(-0.4, 0.4));
        ctx.fillStyle = css(r2.chance(0.5) ? [236, 230, 214] : shade(r2.pick(pal), 0.2), 0.9);
        ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2);
        for (let k = 0; k <= 8; k++) ctx.lineTo(-w / 2 + (w * k) / 8, -h / 2 + r2.range(-1, 1) * u * 0.6);
        ctx.lineTo(w / 2, h / 2);
        for (let k = 8; k >= 0; k--) ctx.lineTo(-w / 2 + (w * k) / 8, h / 2 + r2.range(-1, 1) * u * 0.6);
        ctx.fill();
        ctx.fillStyle = 'rgba(30,30,30,0.35)';
        for (let ln = -h / 2 + u; ln < h / 2 - u; ln += u * 1.3) ctx.fillRect(-w / 2 + u, ln, w * r2.range(0.5, 0.9), Math.max(0.6, u * 0.3));
        ctx.restore();
      }
      break;
    }
    case 'pointillism': {
      if (env.style !== 'impressionism') {
        const dotted = impressionize(env, canvas, { dots: true, size: 1.1 });
        ctx.globalAlpha = 0.6; ctx.drawImage(dotted, 0, 0); ctx.globalAlpha = 1;
      }
      break;
    }
    default: { // alla prima: visible loose strokes
      ctx.lineCap = 'round';
      const sample = sampler(canvas);
      for (let i = 0; i < 120; i++) {
        const x = r2.range(0, W), y = r2.range(0, H);
        ctx.strokeStyle = css(jit(sample(x, y), r2, 14), 0.35);
        ctx.lineWidth = u * r2.range(1, 2.4) * (env.brushDab || 1);
        const a = r2.range(-0.5, 0.5);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * u * 4, y + Math.sin(a) * u * 4); ctx.stroke();
      }
    }
  }
}

function sloppiness(env, canvas) {
  const sloppy = 1 - env.finesse;
  if (sloppy < 0.25) return;
  const ctx = canvas.getContext('2d');
  const { W, H, r2, u } = env;
  const sample = sampler(canvas);
  const n = Math.round(sloppy * 70);
  for (let i = 0; i < n; i++) {
    const x = r2.range(0, W), y = r2.range(0, H);
    const c = mix(sample(x, y), [110, 95, 80], 0.35);
    ctx.fillStyle = css(c, sloppy * 0.35);
    ctx.beginPath(); ctx.ellipse(x, y, u * r2.range(3, 9), u * r2.range(2, 5), r2.range(0, 3), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgba(150,135,115,${(sloppy - 0.25) * 0.35})`;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
}

const weaveCache = {};
function weavePattern(ctx, material) {
  const key = material;
  if (!weaveCache[key]) {
    const s = material === 'belgian' ? 3 : material === 'linen' ? 4 : 5;
    const c = mk(s * 2, s * 2);
    const x = c.getContext('2d');
    x.fillStyle = '#808080'; x.fillRect(0, 0, s * 2, s * 2);
    x.fillStyle = '#9a9a9a'; x.fillRect(0, 0, s, s); x.fillRect(s, s, s, s);
    x.fillStyle = '#6a6a6a'; x.fillRect(s, 0, s, 1); x.fillRect(0, s, s, 1);
    weaveCache[key] = c;
  }
  return ctx.createPattern(weaveCache[key], 'repeat');
}

function finish(env, canvas, p) {
  const ctx = canvas.getContext('2d');
  const { W, H, u } = env;
  // canvas weave
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = p.material === 'belgian' ? 0.05 : p.material === 'linen' ? 0.08 : 0.11;
  ctx.fillStyle = weavePattern(ctx, p.material || 'cotton');
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  // vignette
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // signature
  const name = p.artist || 'Artist';
  const initials = p.famous ? name.split(' ').pop() : name.split(/\s+/).map(s => s[0]).join('').slice(0, 3);
  const sx = W - u * 3, sy = H - u * 3;
  const px = ctx.getImageData(Math.max(0, Math.round(sx - u * 4)), Math.max(0, Math.round(sy - u)), 1, 1).data;
  const sample = [px[0], px[1], px[2]];
  ctx.font = `italic ${Math.max(7, u * 3.4)}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = 'right';
  ctx.fillStyle = lum(sample) > 0.5 ? 'rgba(25,20,15,0.75)' : 'rgba(245,235,215,0.75)';
  ctx.fillText(p.famous ? initials : `${initials} ’${String(p.createdDay || 1).padStart(2, '0')}`, sx, sy);
}

// ---------- public API ----------
export function paintingPixelSize(p, maxPx) {
  const portrait = p.orient === 'port';
  return portrait ? { W: Math.round(maxPx * 0.75), H: maxPx } : { W: maxPx, H: Math.round(maxPx * 0.75) };
}

const BRUSH_DAB = { round: 1, flat: 1.25, fine: 0.6, knife: 1.7, fan: 1.1, airbrush: 0.9, sponge: 1.4 };

export function renderPainting(p, maxPx = 512) {
  const { W, H } = paintingPixelSize(p, maxPx);
  const pal = (PALETTES[p.palette] || PALETTES.sunset).colors.map(hex2rgb);
  const rng = new RNG(p.seed >>> 0);
  const env = {
    W, H, pal, paletteId: p.palette, rng, r2: new RNG((p.seed ^ 0x5bd1e995) >>> 0),
    noise: new Noise2D(new RNG((p.seed ^ 0x27d4eb2f) >>> 0)),
    u: Math.min(W, H) / 100, theme: p.theme, style: p.style, technique: p.technique,
    finesse: p.finesse ?? 0.6, brushDab: BRUSH_DAB[p.brush] || 1,
  };
  let base;
  if (p.style === 'abstract') base = abstractComp(env);
  else if (p.style === 'modern') base = modernComp(env);
  else if (p.style === 'experimental') base = experimentalComp(env);
  else base = sceneCanvas(env);
  if (p.style === 'surrealism') surrealize(env, base);
  let out;
  switch (p.style) {
    case 'impressionism': out = impressionize(env, base); break;
    case 'expressionism': out = expressionize(env, base); break;
    case 'classical': out = classicize(env, base); break;
    case 'realism': out = realize(env, base); break;
    case 'surrealism': out = realize(env, base, true); break;
    default: out = base;
  }
  applyTechnique(env, out);
  sloppiness(env, out);
  finish(env, out, p);
  return out;
}

// Small cached JPEG thumbnails for the UI.
const thumbCache = new Map();
export function thumbnail(p, size = 180) {
  const key = `${p.id}:${p.seed}:${size}`;
  if (thumbCache.has(key)) return thumbCache.get(key);
  let url = '';
  try {
    const c = renderPainting(p, size);
    url = c.toDataURL('image/jpeg', 0.85);
  } catch (e) {
    console.error('thumbnail failed', e);
  }
  if (thumbCache.size > 400) thumbCache.delete(thumbCache.keys().next().value);
  thumbCache.set(key, url);
  return url;
}

// Faces for critics, buyers and staff in the UI.
const faceCache = new Map();
export function portraitAvatar(look, size = 96) {
  const key = JSON.stringify(look) + size;
  if (faceCache.has(key)) return faceCache.get(key);
  const c = mk(size, size);
  const ctx = c.getContext('2d');
  const rng = new RNG((look.seed || 1) >>> 0);
  const bg = hex2rgb(look.bg || '#2a2724');
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, css(shade(bg, 0.15))); g.addColorStop(1, css(shade(bg, -0.2)));
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const skin = typeof look.skin === 'number' ? SKINS[look.skin % SKINS.length] : hex2rgb(look.skin || '#e8b996');
  const hair = hex2rgb(look.hair || '#3b2416');
  const cloth = hex2rgb(look.outfit || look.top || '#33363d');
  const env = { W: size, H: size * 1.15, pal: [bg, bg, cloth, cloth, [240, 230, 210], [250, 245, 235]], rng, u: size / 100 };
  ctx.save(); ctx.translate(0, size * 0.04);
  const hs = { bun: 'bun', long: 'long', bob: 'short', short: 'short', bald: 'bald', curly: 'curly', ponytail: 'bun' }[look.hairStyle] || 'short';
  const r = drawFigureBust(env, ctx, size / 2, size * 0.12, 1.55, { skin, hair, cloth, hairStyle: hs });
  if (look.glasses) {
    ctx.strokeStyle = 'rgba(20,20,20,0.9)'; ctx.lineWidth = Math.max(1, size * 0.02);
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(size / 2 + s * r.rx * 0.4, r.headY - r.ry * 0.05, r.rx * 0.22, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(size / 2 - r.rx * 0.18, r.headY - r.ry * 0.05); ctx.lineTo(size / 2 + r.rx * 0.18, r.headY - r.ry * 0.05); ctx.stroke();
  }
  if (look.beard) {
    ctx.fillStyle = css(hair, 0.85);
    ctx.beginPath(); ctx.ellipse(size / 2, r.headY + r.ry * 0.6, r.rx * 0.65, r.ry * 0.4, 0, 0, Math.PI); ctx.fill();
  }
  if (look.sunglasses) {
    ctx.fillStyle = 'rgba(10,10,10,0.92)';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(size / 2 + s * r.rx * 0.4, r.headY - r.ry * 0.04, r.rx * 0.26, r.ry * 0.13, 0, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.restore();
  const url = c.toDataURL('image/png');
  faceCache.set(key, url);
  return url;
}
