// Procedural material textures (Canvas 2D) and a shared material library.
import * as THREE from 'three';
import { RNG } from '../core/rng.js';

let TEX = 512;
export function setTextureSize(s) { TEX = s; }

const mk = (w, h = w) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d', { willReadFrequently: true });
  return c;
};

function noiseFill(ctx, w, h, rng, base, amp, blobs = 300, size = [4, 30], alpha = 0.06) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < blobs; i++) {
    const r = rng.range(size[0], size[1]) * w / 512;
    const x = rng.range(0, w), y = rng.range(0, h);
    const v = rng.range(-amp, amp);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const c = v > 0 ? `rgba(255,255,255,${alpha * Math.abs(v)})` : `rgba(0,0,0,${alpha * Math.abs(v)})`;
    g.addColorStop(0, c); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    // wrap-around so the texture tiles
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
      if (x + dx + r < 0 || x + dx - r > w || y + dy + r < 0 || y + dy - r > h) continue;
      ctx.beginPath(); ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function grain(ctx, w, h, rng, n, alpha) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (rng.next() - 0.5) * alpha * 255;
    d[i] += v; d[i + 1] += v; d[i + 2] += v;
  }
  ctx.putImageData(img, 0, 0);
}

// Height (luminance) to tangent-space normal map.
function normalFrom(canvas, strength = 2) {
  const w = canvas.width, h = canvas.height;
  const src = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = mk(w, h);
  const octx = out.getContext('2d');
  const img = octx.createImageData(w, h);
  const L = (x, y) => {
    x = (x + w) % w; y = (y + h) % h;
    const i = (y * w + x) * 4;
    return (src[i] + src[i + 1] + src[i + 2]) / 765;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (L(x + 1, y) - L(x - 1, y)) * strength;
    const dy = (L(x, y + 1) - L(x, y - 1)) * strength;
    const nz = 1 / Math.sqrt(dx * dx + dy * dy + 1);
    const i = (y * w + x) * 4;
    img.data[i] = (-dx * nz * 0.5 + 0.5) * 255;
    img.data[i + 1] = (dy * nz * 0.5 + 0.5) * 255;
    img.data[i + 2] = nz * 255;
    img.data[i + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function veins(ctx, w, h, rng, color, count, width) {
  ctx.strokeStyle = color;
  for (let i = 0; i < count; i++) {
    ctx.lineWidth = rng.range(0.4, width) * w / 512;
    let x = rng.range(0, w), y = rng.range(0, h);
    let a = rng.range(0, Math.PI * 2);
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 40; k++) {
      a += rng.range(-0.4, 0.4);
      x += Math.cos(a) * w / 40; y += Math.sin(a) * h / 40;
      ctx.lineTo(x, y);
    }
    ctx.globalAlpha = rng.range(0.15, 0.5);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

const GEN = {
  plaster(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    noiseFill(x, w, w, rng, '#b9b4ab', 1, 380, [6, 50], 0.12);
    grain(x, w, w, rng, 0, 0.05);
    return { map: c, normal: normalFrom(c, 1.6), rough: 0.95 };
  },
  white(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    noiseFill(x, w, w, rng, '#ece8e0', 1, 120, [20, 80], 0.03);
    grain(x, w, w, rng, 0, 0.015);
    return { map: c, normal: normalFrom(c, 0.8), rough: 0.88 };
  },
  feature(rng, w, color = '#2f4a45') {
    const c = mk(w); const x = c.getContext('2d');
    noiseFill(x, w, w, rng, color, 1, 160, [20, 80], 0.04);
    grain(x, w, w, rng, 0, 0.02);
    return { map: c, normal: normalFrom(c, 0.6), rough: 0.85 };
  },
  damask(rng, w, color = '#5a1e2a') {
    const c = mk(w); const x = c.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, w, w);
    x.fillStyle = 'rgba(255,220,160,0.10)';
    const s = w / 4;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const cx = i * s + (j % 2 ? s / 2 : 0), cy = j * s;
      for (const [dx, dy] of [[0, 0], [w, 0], [0, w]]) {
        x.save(); x.translate(cx + dx, cy + dy + s / 2);
        for (let k = 0; k < 4; k++) {
          x.rotate(Math.PI / 2);
          x.beginPath(); x.ellipse(0, s * 0.18, s * 0.07, s * 0.2, 0, 0, Math.PI * 2); x.fill();
        }
        x.beginPath(); x.arc(0, 0, s * 0.06, 0, Math.PI * 2); x.fill();
        x.restore();
      }
    }
    grain(x, w, w, rng, 0, 0.03);
    return { map: c, normal: normalFrom(c, 1.2), rough: 0.7, sheen: true };
  },
  marbleWall(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    noiseFill(x, w, w, rng, '#ece9e3', 1, 200, [20, 90], 0.05);
    veins(x, w, w, rng, '#8a8a90', 22, 2.2);
    veins(x, w, w, rng, '#b7a98f', 10, 1.2);
    return { map: c, normal: null, rough: 0.18 };
  },
  concrete(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    noiseFill(x, w, w, rng, '#8f8c87', 1, 500, [3, 40], 0.14);
    grain(x, w, w, rng, 0, 0.08);
    return { map: c, normal: normalFrom(c, 1.2), rough: 0.55 };
  },
  oak(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    const rows = 8; const ph = w / rows;
    for (let r = 0; r < rows; r++) {
      let off = rng.range(0, w);
      const lengths = [w * 0.5, w * 0.75, w];
      let xx = -off;
      while (xx < w) {
        const len = rng.pick(lengths);
        const base = [rng.int(132, 158), rng.int(92, 112), rng.int(58, 72)];
        x.fillStyle = `rgb(${base})`;
        x.fillRect(xx, r * ph, len, ph);
        if (xx < 0) x.fillRect(xx + w, r * ph, len, ph);
        for (let g = 0; g < 14; g++) {
          x.strokeStyle = `rgba(80,45,20,${rng.range(0.05, 0.18)})`;
          x.lineWidth = rng.range(0.5, 1.5);
          const gy = r * ph + rng.range(2, ph - 2);
          x.beginPath(); x.moveTo(xx, gy); x.bezierCurveTo(xx + len * 0.3, gy + rng.range(-3, 3), xx + len * 0.7, gy + rng.range(-3, 3), xx + len, gy); x.stroke();
        }
        x.fillStyle = 'rgba(40,22,10,0.55)';
        x.fillRect(xx, r * ph, 1.5, ph);
        xx += len;
      }
      x.fillStyle = 'rgba(40,22,10,0.5)';
      x.fillRect(0, r * ph, w, 1.5);
    }
    return { map: c, normal: normalFrom(c, 1.5), rough: 0.45 };
  },
  herringbone(rng, w) {
    // chevron parquet: slanted planks alternating direction per column (tiles seamlessly)
    const c = mk(w); const x = c.getContext('2d');
    x.fillStyle = '#2a1a10'; x.fillRect(0, 0, w, w);
    const cols = 4, C = w / cols, rows = 16, P = w / rows;
    for (let ci = 0; ci < cols; ci++) {
      const dir = ci % 2 ? 1 : -1;
      for (let k = -2; k < rows + 2; k++) {
        const x0 = ci * C, y0 = k * P;
        const s = rng.int(78, 112);
        x.fillStyle = `rgb(${s + 22},${s - 8},${s - 38})`;
        x.beginPath();
        x.moveTo(x0, y0); x.lineTo(x0 + C, y0 + dir * C * 0.5); x.lineTo(x0 + C, y0 + dir * C * 0.5 + P); x.lineTo(x0, y0 + P);
        x.closePath(); x.fill();
        x.strokeStyle = 'rgba(15,8,4,0.7)'; x.lineWidth = 1.2; x.stroke();
        for (let gr = 0; gr < 3; gr++) {
          x.strokeStyle = `rgba(40,20,8,${rng.range(0.08, 0.2)})`; x.lineWidth = 0.8;
          const t = rng.range(0.2, 0.8) * P;
          x.beginPath(); x.moveTo(x0, y0 + t); x.lineTo(x0 + C, y0 + t + dir * C * 0.5); x.stroke();
        }
      }
    }
    grain(x, w, w, rng, 0, 0.04);
    return { map: c, normal: normalFrom(c, 1.4), rough: 0.35 };
  },
  travertine(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    const n = 4, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const b = rng.int(200, 220);
      x.fillStyle = `rgb(${b},${b - 14},${b - 34})`;
      x.fillRect(i * s, j * s, s, s);
      for (let k = 0; k < 18; k++) {
        x.fillStyle = `rgba(150,120,80,${rng.range(0.05, 0.2)})`;
        x.fillRect(i * s, j * s + rng.range(0, s), s, rng.range(0.5, 3));
      }
    }
    x.strokeStyle = 'rgba(120,100,70,0.6)'; x.lineWidth = 2;
    for (let i = 0; i <= n; i++) { x.beginPath(); x.moveTo(i * s, 0); x.lineTo(i * s, w); x.moveTo(0, i * s); x.lineTo(w, i * s); x.stroke(); }
    return { map: c, normal: normalFrom(c, 1.2), rough: 0.4 };
  },
  checker(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    const n = 4, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      x.fillStyle = (i + j) % 2 ? '#1b1b1d' : '#eeebe5';
      x.fillRect(i * s, j * s, s, s);
    }
    veins(x, w, w, rng, '#8f8f95', 16, 1.6);
    x.strokeStyle = 'rgba(90,90,90,0.5)'; x.lineWidth = 1.5;
    for (let i = 0; i <= n; i++) { x.beginPath(); x.moveTo(i * s, 0); x.lineTo(i * s, w); x.moveTo(0, i * s); x.lineTo(w, i * s); x.stroke(); }
    return { map: c, normal: null, rough: 0.12 };
  },
  brick(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    x.fillStyle = '#9b9286'; x.fillRect(0, 0, w, w);
    const rows = 16, bh = w / rows, bw = bh * 2.1;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let xx = -bw; xx < w + bw; xx += bw) {
        const red = rng.int(120, 160);
        x.fillStyle = `rgb(${red},${rng.int(52, 70)},${rng.int(40, 55)})`;
        x.fillRect(xx + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      }
    }
    grain(x, w, w, rng, 0, 0.08);
    return { map: c, normal: normalFrom(c, 2.5), rough: 0.9 };
  },
  limestone(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    noiseFill(x, w, w, rng, '#d8cfbf', 1, 260, [6, 40], 0.08);
    const rows = 6, bh = w / rows;
    x.strokeStyle = 'rgba(110,100,85,0.6)'; x.lineWidth = 2;
    for (let r = 0; r < rows; r++) {
      x.beginPath(); x.moveTo(0, r * bh); x.lineTo(w, r * bh); x.stroke();
      const off = r % 2 ? w / 4 : 0;
      for (let k = 0; k < 2; k++) { x.beginPath(); x.moveTo(off + k * w / 2, r * bh); x.lineTo(off + k * w / 2, (r + 1) * bh); x.stroke(); }
    }
    return { map: c, normal: normalFrom(c, 1.5), rough: 0.8 };
  },
  stucco(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    noiseFill(x, w, w, rng, '#efe9dd', 1, 240, [4, 30], 0.07);
    grain(x, w, w, rng, 0, 0.05);
    return { map: c, normal: normalFrom(c, 1.5), rough: 0.85 };
  },
  grass(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    noiseFill(x, w, w, rng, '#56663d', 1, 600, [4, 26], 0.16);
    for (let i = 0; i < 3000; i++) {
      x.strokeStyle = `rgba(${rng.int(40, 110)},${rng.int(80, 140)},${rng.int(30, 60)},0.6)`;
      x.lineWidth = 1;
      const gx = rng.range(0, w), gy = rng.range(0, w);
      x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + rng.range(-2, 2), gy - rng.range(3, 7)); x.stroke();
    }
    return { map: c, normal: null, rough: 1 };
  },
  asphalt(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    noiseFill(x, w, w, rng, '#3b3b3d', 1, 400, [2, 20], 0.15);
    grain(x, w, w, rng, 0, 0.12);
    return { map: c, normal: normalFrom(c, 1), rough: 0.9 };
  },
  pavers(rng, w) {
    const c = mk(w); const x = c.getContext('2d');
    x.fillStyle = '#6d6a65'; x.fillRect(0, 0, w, w);
    const n = 8, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const b = rng.int(112, 138);
      x.fillStyle = `rgb(${b},${b - 4},${b - 10})`;
      x.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
    }
    grain(x, w, w, rng, 0, 0.06);
    return { map: c, normal: normalFrom(c, 2), rough: 0.85 };
  },
  carpet(rng, w, color = '#5b1f24') {
    const c = mk(w); const x = c.getContext('2d');
    noiseFill(x, w, w, rng, color, 1, 500, [2, 10], 0.1);
    grain(x, w, w, rng, 0, 0.1);
    x.strokeStyle = 'rgba(220,180,90,0.5)'; x.lineWidth = w / 40;
    x.strokeRect(w * 0.05, w * 0.05, w * 0.9, w * 0.9);
    return { map: c, normal: null, rough: 1 };
  },
};

const texCache = new Map();
export function texture(name, opts = {}) {
  const key = `${name}:${opts.color || ''}:${TEX}`;
  if (texCache.has(key)) return texCache.get(key);
  const rng = new RNG(hashName(key));
  const size = opts.size || TEX;
  const res = GEN[name](rng, size, opts.color);
  const map = new THREE.CanvasTexture(res.map);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  let normal = null;
  if (res.normal) {
    normal = new THREE.CanvasTexture(res.normal);
    normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  }
  const out = { map, normal, rough: res.rough, sheen: res.sheen };
  texCache.set(key, out);
  return out;
}

function hashName(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }

// Material with its own texture repeat (textures are cloned per repeat value).
const matCache = new Map();
export function material(name, repeat = [1, 1], opts = {}) {
  const key = `${name}:${repeat.join('x')}:${opts.color || ''}:${opts.metal || 0}:${TEX}:${opts.side || 0}`;
  if (matCache.has(key)) return matCache.get(key);
  const t = texture(name, opts);
  const map = t.map.clone();
  map.repeat.set(repeat[0], repeat[1]);
  map.needsUpdate = true;
  let normalMap = null;
  if (t.normal && opts.normal !== false) {
    normalMap = t.normal.clone();
    normalMap.repeat.set(repeat[0], repeat[1]);
    normalMap.needsUpdate = true;
  }
  const m = new THREE.MeshStandardMaterial({
    map, normalMap, roughness: opts.rough ?? t.rough, metalness: opts.metal || 0,
    normalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: opts.env ?? 0.9,
    side: opts.side || THREE.FrontSide,
  });
  matCache.set(key, m);
  return m;
}

export function solid(color, opts = {}) {
  const key = `solid:${color}:${opts.rough ?? 0.6}:${opts.metal ?? 0}:${opts.emissive || ''}:${opts.opacity ?? 1}:${opts.lambert ? 1 : 0}`;
  if (matCache.has(key)) return matCache.get(key);
  let m;
  if (opts.lambert) m = new THREE.MeshLambertMaterial({ color });
  else m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.6, metalness: opts.metal ?? 0, envMapIntensity: opts.env ?? 1 });
  if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = opts.emissiveIntensity ?? 1; }
  if (opts.opacity !== undefined && opts.opacity < 1) { m.transparent = true; m.opacity = opts.opacity; m.depthWrite = false; }
  matCache.set(key, m);
  return m;
}

export function glass(opacity = 0.18) {
  const key = `glass:${opacity}`;
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({ color: '#dfe9ee', roughness: 0.04, metalness: 0.1, transparent: true, opacity, depthWrite: false, envMapIntensity: 1.6 });
  matCache.set(key, m);
  return m;
}

// Soft radial sprite used for light pools, blob shadows and glows.
let radialTex = null;
export function radialTexture() {
  if (radialTex) return radialTex;
  const c = mk(128);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  radialTex = new THREE.CanvasTexture(c);
  return radialTex;
}

// Text on a canvas texture (signs, labels).
export function textTexture(text, opts = {}) {
  const w = opts.w || 512, h = opts.h || 128;
  const c = mk(w, h);
  const x = c.getContext('2d');
  x.fillStyle = opts.bg || 'rgba(0,0,0,0)'; x.fillRect(0, 0, w, h);
  x.fillStyle = opts.color || '#f3e6c8';
  x.font = `${opts.weight || 600} ${opts.size || 64}px ${opts.font || "'Cormorant Garamond', Georgia, serif"}`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2, w * 0.92);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function disposeCaches() {
  for (const m of matCache.values()) { m.map?.dispose(); m.normalMap?.dispose(); m.dispose(); }
  matCache.clear();
  for (const t of texCache.values()) { t.map.dispose(); t.normal?.dispose(); }
  texCache.clear();
}
