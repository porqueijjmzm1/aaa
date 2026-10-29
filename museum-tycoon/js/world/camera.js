// Camera controllers: tycoon orbit (pan / rotate / zoom), first-person walk,
// and cinematic tweens. Handles mouse, touch and keyboard.
import * as THREE from 'three';
import { clamp, lerp } from '../core/rng.js';
import { WALL_H, FLOOR_H, floorHeightAt } from '../systems/layout.js';

const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class CameraRig {
  constructor(camera, dom, world) {
    this.camera = camera;
    this.dom = dom;
    this.world = world;
    this.mode = 'tycoon';
    // tycoon state (current + desired)
    this.target = new THREE.Vector3(0, 0, -6);
    this.yaw = 0.35;
    this.pitch = 0.9;
    this.dist = 34;
    this.want = { target: this.target.clone(), yaw: this.yaw, pitch: this.pitch, dist: this.dist };
    // walk state
    this.walk = { pos: new THREE.Vector3(0, 1.65, 4), yaw: Math.PI, pitch: 0, floor: 0, vel: new THREE.Vector3() };
    this.keys = new Set();
    this.pointers = new Map();
    this.gesture = null;
    this.joy = { x: 0, y: 0 };
    this.cine = null;
    this.onTap = null;
    this.invertPan = false;
    this.bounds = { minX: -30, maxX: 30, minZ: -40, maxZ: 15 };
    this.bind();
  }

  setBounds(b) { this.bounds = { minX: b.minX - 8, maxX: b.maxX + 8, minZ: b.minZ - 8, maxZ: b.maxZ + 16 }; }

  bind() {
    const d = this.dom;
    d.addEventListener('contextmenu', e => e.preventDefault());
    d.addEventListener('pointerdown', e => this.down(e));
    window.addEventListener('pointermove', e => this.move(e));
    window.addEventListener('pointerup', e => this.up(e));
    window.addEventListener('pointercancel', e => this.up(e));
    d.addEventListener('wheel', e => { e.preventDefault(); this.zoomBy(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    window.addEventListener('keydown', e => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }

  down(e) {
    if (this.cine) return;
    this.dom.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), button: e.button, type: e.pointerType });
    if (this.pointers.size === 2) this.gesture = this.twoFinger();
  }

  twoFinger() {
    const [a, b] = [...this.pointers.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), angle: Math.atan2(b.y - a.y, b.x - a.x), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, moved: true };
  }

  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (Math.hypot(p.x - p.sx, p.y - p.sy) > 8) p.dragged = true;
    if (this.mode === 'walk') {
      if (p.type !== 'touch' || p.sx > window.innerWidth * 0.35 || this.pointers.size > 1) {
        this.walk.yaw -= dx * 0.0042;
        this.walk.pitch = clamp(this.walk.pitch - dy * 0.0035, -1.2, 1.2);
      }
      return;
    }
    if (this.pointers.size === 2 && this.gesture) {
      const g = this.twoFinger();
      const scale = this.gesture.dist / Math.max(10, g.dist);
      this.zoomBy(scale);
      let da = g.angle - this.gesture.angle;
      if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
      this.want.yaw -= da;
      const my = g.mid.y - this.gesture.mid.y;
      this.want.pitch = clamp(this.want.pitch + my * 0.004, 0.35, 1.45);
      this.gesture = g;
      return;
    }
    const rotate = p.button === 2 || p.button === 1 || (p.type === 'mouse' && (e.shiftKey || e.altKey));
    if (rotate) {
      this.want.yaw -= dx * 0.006;
      this.want.pitch = clamp(this.want.pitch + dy * 0.005, 0.35, 1.45);
    } else {
      this.panScreen(dx, dy);
    }
  }

  up(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.gesture = null;
    const dt = performance.now() - p.t;
    if (!p.dragged && dt < 450 && this.onTap && p.button !== 2) {
      const r = this.dom.getBoundingClientRect();
      this.onTap((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1, e);
    }
  }

  panScreen(dx, dy) {
    const k = this.want.dist * 0.0018 * (this.invertPan ? -1 : 1);
    const s = Math.sin(this.want.yaw), c = Math.cos(this.want.yaw);
    // screen right = (cos, -sin), screen up (forward on ground) = (-sin, -cos)
    this.want.target.x -= (dx * c + dy * s) * k;
    this.want.target.z -= (-dx * s + dy * c) * k;
    this.clampTarget();
  }

  zoomBy(f) { this.want.dist = clamp(this.want.dist * f, 7, 95); }

  clampTarget() {
    const b = this.bounds, t = this.want.target;
    t.x = clamp(t.x, b.minX, b.maxX);
    t.z = clamp(t.z, b.minZ, b.maxZ);
  }

  focus(x, z, y = 0, dist = null) {
    this.want.target.set(x, y, z);
    if (dist) this.want.dist = dist;
  }

  setMode(mode, opts = {}) {
    this.mode = mode;
    this.keys.clear();
    if (mode === 'walk') {
      const t = this.target;
      this.walk.floor = opts.floor || 0;
      this.walk.pos.set(opts.x ?? t.x, (opts.floor || 0) * FLOOR_H + 1.65, opts.z ?? t.z);
      this.walk.yaw = opts.yaw ?? this.yaw + Math.PI;
      this.walk.pitch = 0;
    }
  }

  // Cinematic: animate the tycoon camera to a pose; resolves when done.
  cinematic(pose, duration = 2.5, hold = 0) {
    return new Promise(resolve => {
      const from = { target: this.target.clone(), yaw: this.yaw, pitch: this.pitch, dist: this.dist };
      let toYaw = pose.yaw ?? from.yaw;
      while (toYaw - from.yaw > Math.PI) toYaw -= Math.PI * 2;
      while (toYaw - from.yaw < -Math.PI) toYaw += Math.PI * 2;
      this.cine = {
        t: 0, duration, hold, from, resolve, orbit: pose.orbit || 0,
        to: { target: pose.target ? new THREE.Vector3(pose.target.x, pose.target.y || 0, pose.target.z) : from.target.clone(), yaw: toYaw, pitch: pose.pitch ?? from.pitch, dist: pose.dist ?? from.dist },
      };
    });
  }
  cancelCinematic() {
    if (!this.cine) return;
    const c = this.cine; this.cine = null;
    this.want.target.copy(this.target); this.want.yaw = this.yaw; this.want.pitch = this.pitch; this.want.dist = this.dist;
    c.resolve();
  }

  update(dt, layout) {
    if (this.cine) return this.updateCine(dt);
    if (this.mode === 'walk') return this.updateWalk(dt, layout);
    // keyboard pan/rotate
    const k = this.keys;
    const sp = 260 * dt;
    if (k.has('w') || k.has('arrowup')) this.panScreen(0, sp);
    if (k.has('s') || k.has('arrowdown')) this.panScreen(0, -sp);
    if (k.has('a') || k.has('arrowleft')) this.panScreen(sp, 0);
    if (k.has('d') || k.has('arrowright')) this.panScreen(-sp, 0);
    if (k.has('q')) this.want.yaw += dt * 1.6;
    if (k.has('e')) this.want.yaw -= dt * 1.6;
    if (k.has('r') || k.has('=') || k.has('+')) this.zoomBy(1 - dt * 1.5);
    if (k.has('f') || k.has('-')) this.zoomBy(1 + dt * 1.5);
    const a = 1 - Math.exp(-dt * 9);
    this.target.lerp(this.want.target, a);
    this.yaw = lerp(this.yaw, this.want.yaw, a);
    this.pitch = lerp(this.pitch, this.want.pitch, a);
    this.dist = lerp(this.dist, this.want.dist, a);
    this.applyOrbit();
  }

  applyOrbit() {
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.dist,
      this.target.y + sp * this.dist,
      this.target.z + Math.cos(this.yaw) * cp * this.dist,
    );
    this.camera.lookAt(this.target);
  }

  updateCine(dt) {
    const c = this.cine;
    c.t += dt;
    const t = Math.min(1, c.t / c.duration);
    const e = ease(t);
    this.target.lerpVectors(c.from.target, c.to.target, e);
    this.yaw = lerp(c.from.yaw, c.to.yaw, e) + (c.orbit ? c.orbit * Math.max(0, c.t - c.duration * 0.3) : 0);
    this.pitch = lerp(c.from.pitch, c.to.pitch, e);
    this.dist = lerp(c.from.dist, c.to.dist, e);
    this.applyOrbit();
    if (c.t >= c.duration + c.hold) {
      this.cine = null;
      this.want = { target: this.target.clone(), yaw: this.yaw, pitch: this.pitch, dist: this.dist };
      c.resolve();
    }
  }

  updateWalk(dt, layout) {
    const w = this.walk;
    const k = this.keys;
    let fx = 0, fz = 0;
    if (k.has('w') || k.has('arrowup')) fz += 1;
    if (k.has('s') || k.has('arrowdown')) fz -= 1;
    if (k.has('a') || k.has('arrowleft')) fx -= 1;
    if (k.has('d') || k.has('arrowright')) fx += 1;
    if (k.has('q')) w.yaw += dt * 1.8;
    if (k.has('e')) w.yaw -= dt * 1.8;
    fx += this.joy.x; fz += -this.joy.y;
    const len = Math.hypot(fx, fz);
    if (len > 1) { fx /= len; fz /= len; }
    const speed = (k.has('shift') ? 5.5 : 3.2);
    const fwd = { x: -Math.sin(w.yaw), z: -Math.cos(w.yaw) };
    const right = { x: Math.cos(w.yaw), z: -Math.sin(w.yaw) };
    const mx = (fwd.x * fz + right.x * fx) * speed * dt;
    const mz = (fwd.z * fz + right.z * fx) * speed * dt;
    if (layout) {
      const f = w.floor;
      const tryMove = (nx, nz) => !layout.colliders.some(r => r.f === f && nx > r.x0 - 0.28 && nx < r.x1 + 0.28 && nz > r.z0 - 0.28 && nz < r.z1 + 0.28);
      const inside = (nx, nz) => {
        if (nz > layout.bounds.maxZ + 0.2 && Math.abs(nx - (layout.entrance?.door.x ?? 0)) > 30) return false;
        return true;
      };
      if (tryMove(w.pos.x + mx, w.pos.z) && inside(w.pos.x + mx, w.pos.z)) w.pos.x += mx;
      if (tryMove(w.pos.x, w.pos.z + mz) && inside(w.pos.x, w.pos.z + mz)) w.pos.z += mz;
      w.pos.x = clamp(w.pos.x, layout.bounds.minX - 25, layout.bounds.maxX + 25);
      w.pos.z = clamp(w.pos.z, layout.bounds.minZ - 25, layout.bounds.maxZ + 30);
      // stairs
      const gh = floorHeightAt(layout, w.pos.x, w.pos.z, w.floor);
      const onStairs = layout.stairs.some(st => st.active && w.pos.x >= st.x0 - 0.1 && w.pos.x <= st.x1 + 0.1 && w.pos.z <= st.zBottom && w.pos.z >= st.zTop - 0.2);
      if (onStairs) {
        w.floor = gh > FLOOR_H * 0.5 ? 1 : 0;
        w.pos.y = lerp(w.pos.y, gh + 1.65, Math.min(1, dt * 10));
      } else {
        w.pos.y = lerp(w.pos.y, w.floor * FLOOR_H + 1.65, Math.min(1, dt * 10));
      }
    }
    const bob = len > 0.1 ? Math.sin(performance.now() * 0.011) * 0.025 : 0;
    this.camera.position.set(w.pos.x, w.pos.y + bob, w.pos.z);
    const look = new THREE.Vector3(
      w.pos.x - Math.sin(w.yaw) * Math.cos(w.pitch),
      w.pos.y + Math.sin(w.pitch),
      w.pos.z - Math.cos(w.yaw) * Math.cos(w.pitch),
    );
    this.camera.lookAt(look);
  }

  // Horizontal forward direction (for wall cutaway).
  forward() {
    const v = new THREE.Vector3();
    this.camera.getWorldDirection(v);
    v.y = 0;
    return v.normalize();
  }
}

export { WALL_H };
