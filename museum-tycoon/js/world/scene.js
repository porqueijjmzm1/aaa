// World: renderer, sky, day/night lighting, environment, picking, effects and
// switching between the museum and the studio scene.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CameraRig } from './camera.js';
import { Museum3D } from './museum3d.js';
import { NPCManager } from './npc3d.js';
import { Studio3D } from './studio3d.js';
import { setTextureSize, radialTexture, disposeCaches } from './textures.js';
import { clamp, lerp } from '../core/rng.js';
import { WALL_H } from '../systems/layout.js';

export const QUALITY = {
  low: { name: 'low', pixelRatio: 1, shadows: false, shadowSize: 512, antialias: false, tex: 256, paint: 256, lights: 2 },
  medium: { name: 'medium', pixelRatio: 1.5, shadows: true, shadowSize: 1024, antialias: true, tex: 512, paint: 384, lights: 4 },
  high: { name: 'high', pixelRatio: 2, shadows: true, shadowSize: 2048, antialias: true, tex: 512, paint: 512, lights: 6 },
};

export function isMobile() {
  return (navigator.maxTouchPoints > 1 && Math.min(window.innerWidth, window.innerHeight) < 900) || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}
export function resolveQuality(setting) {
  if (setting && setting !== 'auto' && QUALITY[setting]) return setting;
  if (isMobile()) return (navigator.hardwareConcurrency || 4) >= 6 ? 'medium' : 'low';
  return 'high';
}

// Sky keyframes by hour: [hour, top, horizon, sunIntensity, hemi, night]
const SKY_KEYS = [
  [0, '#060a17', '#121a33', 0, 0.12, 1],
  [5, '#0a1430', '#2c2a4a', 0, 0.14, 1],
  [6.3, '#35558a', '#f0a477', 0.6, 0.45, 0.45],
  [8, '#4f86c6', '#cfe0ef', 1.7, 0.62, 0],
  [16.5, '#4a80c2', '#d6e3ee', 1.85, 0.66, 0],
  [19, '#3d5285', '#f29a62', 1.1, 0.6, 0.15],
  [20.4, '#141c3a', '#4a2f4a', 0.05, 0.25, 0.8],
  [21.5, '#070b19', '#151c36', 0, 0.12, 1],
  [24, '#060a17', '#121a33', 0, 0.12, 1],
];
const cA = new THREE.Color(), cB = new THREE.Color();
function skyAt(minutes) {
  const h = (minutes / 60) % 24;
  let i = 0;
  while (i < SKY_KEYS.length - 2 && SKY_KEYS[i + 1][0] <= h) i++;
  const a = SKY_KEYS[i], b = SKY_KEYS[i + 1];
  const t = clamp((h - a[0]) / (b[0] - a[0]), 0, 1);
  const top = cA.set(a[1]).clone().lerp(cB.set(b[1]), t);
  const hor = cA.set(a[2]).clone().lerp(cB.set(b[2]), t);
  return { top, hor, sun: lerp(a[3], b[3], t), hemi: lerp(a[4], b[4], t), night: lerp(a[5], b[5], t), h };
}

export class World {
  constructor(container, game, settings, bus) {
    this.container = container;
    this.game = game;
    this.settings = settings;
    this.bus = bus;
    this.qName = resolveQuality(settings.quality);
    this.quality = QUALITY[this.qName];
    settings.resolvedQuality = this.qName;
    setTextureSize(this.quality.tex);
    this.renderer = new THREE.WebGLRenderer({ antialias: this.quality.antialias, powerPreference: 'high-performance', alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.id = 'gl';

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 700);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(this.renderer), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.envTex;
    this.scene.fog = new THREE.Fog('#cfe0ef', 120, 420);

    this.buildSky();
    this.buildLights();

    this.museum = new Museum3D(this);
    this.museum.paintPx = this.quality.paint;
    this.scene.add(this.museum.root);
    this.npcs = new NPCManager(this.scene);
    this.npcs.setQuality(this.qName);
    this.rig = new CameraRig(this.camera, this.renderer.domElement, this);
    this.studio = new Studio3D(this);
    this.mode = 'museum';
    this.interaction = 'normal';
    this.raycaster = new THREE.Raycaster();
    this.particles = [];
    this.time = 0;
    this.fps = { frames: 0, acc: 0, value: 60, low: 0 };
    this.envFactor = 1;
    this.lastLightSort = 0;

    this.resize();
    if (window.ResizeObserver) new ResizeObserver(() => this.resize()).observe(container);
    window.addEventListener('resize', () => this.resize());
    this.rebuild();
    this.rig.focus(0, -4, 0, 30);
  }

  buildSky() {
    this.skyUniforms = {
      top: { value: new THREE.Vector3() }, hor: { value: new THREE.Vector3() }, bottom: { value: new THREE.Vector3(0.2, 0.22, 0.2) },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Vector3(1, 0.9, 0.7) }, stars: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        uniform vec3 top; uniform vec3 hor; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor; uniform float stars;
        varying vec3 vDir;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = h > 0.0 ? mix(hor, top, pow(clamp(h,0.0,1.0), 0.55)) : mix(hor, bottom, pow(clamp(-h,0.0,1.0), 0.35));
          float sd = max(dot(d, normalize(sunDir)), 0.0);
          col += sunColor * (pow(sd, 600.0) * 3.0 + pow(sd, 10.0) * 0.22);
          if (stars > 0.01) {
            vec3 p = floor(d * 260.0);
            float n = hash(p);
            col += vec3(step(0.9975, n) * (0.5 + 0.5 * hash(p + 3.1))) * stars * smoothstep(0.02, 0.25, h);
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), mat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  buildLights() {
    this.hemi = new THREE.HemisphereLight('#dfe9ff', '#5d5a4c', 0.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff1dc', 2.4);
    this.sun.castShadow = this.quality.shadows;
    this.sun.shadow.mapSize.set(this.quality.shadowSize, this.quality.shadowSize);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    this.ambient = new THREE.AmbientLight('#ffd9a8', 0.0);
    this.scene.add(this.ambient);
    this.pointLights = [];
    for (let i = 0; i < this.quality.lights; i++) {
      const l = new THREE.PointLight('#ffd7a0', 0, 18, 2);
      this.scene.add(l);
      this.pointLights.push(l);
    }
  }

  rebuild() {
    const layout = this.game.layout;
    this.museum.build(layout, this.game.state);
    this.rig.setBounds(layout.bounds);
    const b = layout.bounds;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const ext = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 14;
    const sc = this.sun.shadow.camera;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 220;
    sc.updateProjectionMatrix();
    this.shadowCenter = new THREE.Vector3(cx, 0, cz);
    this.lastLightSort = -99;
    this.envDirty = true;
  }

  setQuality(q) {
    this.settings.quality = q;
    // full quality switch needs a reload for renderer flags; do the cheap parts live
    const name = resolveQuality(q);
    this.qName = name;
    this.quality = QUALITY[name];
    this.settings.resolvedQuality = name;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio));
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.sun.castShadow = this.quality.shadows;
    this.npcs.setQuality(name);
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 62 : 48;
    this.camera.updateProjectionMatrix();
    this.studio.resize(w / h);
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'studio') {
      this.studio.build(this.game.state.museum.upgrades.studio, this.envTex);
      this.studio.focus('default');
    }
  }

  // ---------- picking ----------
  pick(nx, ny) {
    if (this.mode !== 'museum') return null;
    this.raycaster.setFromCamera({ x: nx, y: ny }, this.camera);
    let list = [...this.museum.pickables, ...this.npcs.pickables];
    list = list.filter(o => {
      let p = o; while (p) { if (!p.visible && !(p.material && p.material.visible === false && p === o)) return false; p = p.parent; }
      return true;
    });
    const hits = this.raycaster.intersectObjects(list, false);
    if (!hits.length) return null;
    const pri = { place: ['slot'], build: ['build', 'room'] }[this.interaction] || [];
    for (const want of pri) {
      const h = hits.find(x => x.object.userData.pick === want);
      if (h) return { ...h.object.userData, point: h.point };
    }
    for (const h of hits) {
      const u = h.object.userData;
      if (u.pick === 'agent' || u.pick === 'painting') return { ...u, point: h.point };
      if (u.pick === 'floor' || u.pick === 'build' || u.pick === 'room' || u.pick === 'slot') return { ...u, point: h.point };
    }
    return null;
  }

  project(v) {
    const p = v.clone().project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: (p.x * 0.5 + 0.5) * r.width + r.left, y: (-p.y * 0.5 + 0.5) * r.height + r.top, visible: p.z < 1 && p.z > -1 };
  }

  agentScreen(agent, yOff = 2.1) {
    const m = this.npcs.modelFor(agent.id);
    if (!m || !m.root.visible) return null;
    const v = m.root.position.clone(); v.y += yOff * (agent.look?.height || 1);
    if (agent.anim === 'sit') v.y -= 0.45;
    return this.project(v);
  }

  // ---------- effects ----------
  celebrate(pos, kind = 'gold', count = 160) {
    const n = count;
    const geo = new THREE.BufferGeometry();
    const p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    const vel = [];
    const palette = kind === 'gold' ? ['#ffd66b', '#fff1c1', '#e2a93b', '#ffffff'] : ['#ff5c7a', '#5cc8ff', '#ffe066', '#7dff9a', '#c48bff'];
    const col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      p[i * 3] = pos.x; p[i * 3 + 1] = pos.y; p[i * 3 + 2] = pos.z;
      const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 3.5;
      vel.push(new THREE.Vector3(Math.cos(a) * s * 0.6, 2.5 + Math.random() * 4, Math.sin(a) * s * 0.6));
      col.set(palette[i % palette.length]);
      c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const mat = new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, map: radialTexture(), depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.particles.push({ pts, vel, life: 2.8, age: 0 });
  }

  updateParticles(dt) {
    for (const ps of [...this.particles]) {
      ps.age += dt;
      const pos = ps.pts.geometry.attributes.position;
      for (let i = 0; i < ps.vel.length; i++) {
        const v = ps.vel[i];
        v.y -= 6 * dt;
        v.multiplyScalar(1 - dt * 0.6);
        pos.setXYZ(i, pos.getX(i) + v.x * dt, Math.max(0.02, pos.getY(i) + v.y * dt), pos.getZ(i) + v.z * dt);
      }
      pos.needsUpdate = true;
      ps.pts.material.opacity = clamp(1 - ps.age / ps.life, 0, 1);
      if (ps.age >= ps.life) {
        this.scene.remove(ps.pts);
        ps.pts.geometry.dispose();
        ps.pts.material.dispose();
        this.particles = this.particles.filter(x => x !== ps);
      }
    }
  }

  // ---------- lighting ----------
  updateLighting(dt) {
    const st = this.game.state;
    const s = skyAt(st.time.minutes);
    this.night = s.night;
    const lin = c => { const k = c.clone().convertLinearToSRGB(); return new THREE.Vector3(k.r, k.g, k.b); };
    // Colors from hex are stored linear; the sky shader writes display values directly.
    this.skyUniforms.top.value.copy(lin(s.top));
    this.skyUniforms.hor.value.copy(lin(s.hor));
    this.skyUniforms.bottom.value.set(0.16 + 0.1 * (1 - s.night), 0.17 + 0.1 * (1 - s.night), 0.15 + 0.08 * (1 - s.night));
    this.skyUniforms.stars.value = s.night;
    this.scene.fog.color.copy(s.hor);
    // sun position: rises east (+x) at 6:00, sets west at 20:00
    const dayT = clamp((s.h - 6) / 14, 0, 1);
    const elev = Math.sin(dayT * Math.PI) * 1.05 + 0.08;
    const az = lerp(-1.2, 1.2, dayT);
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev) * -1, Math.sin(elev), Math.sin(az) * Math.cos(elev) * 0.6 + 0.5).normalize();
    const moon = s.night > 0.5;
    this.skyUniforms.sunDir.value.copy(moon ? new THREE.Vector3(-0.3, 0.6, -0.7).normalize() : dir);
    this.skyUniforms.sunColor.value.set(moon ? 0.5 : 1, moon ? 0.55 : 0.85, moon ? 0.7 : 0.6);
    const center = this.shadowCenter || new THREE.Vector3();
    const lightDir = moon ? new THREE.Vector3(-0.3, 0.8, -0.5).normalize() : dir;
    this.sun.position.copy(center).addScaledVector(lightDir, 90);
    this.sun.target.position.copy(center);
    this.sun.intensity = moon ? 0.25 : s.sun;
    this.sun.color.set(moon ? '#9fb4e0' : s.sun < 1.2 ? '#ffc58a' : '#fff1dc');
    this.hemi.intensity = s.hemi;
    this.hemi.color.copy(s.top).lerp(new THREE.Color('#ffffff'), 0.5);
    this.ambient.intensity = s.night * 0.3;
    this.renderer.toneMappingExposure = lerp(0.95, 0.92, s.night);
    // interior lights near the camera focus
    const lighting = st.museum.upgrades.lighting;
    const strength = (14 + lighting * 9) * (0.35 + s.night * 1.0);
    this.lastLightSort -= dt;
    if (this.lastLightSort <= 0) {
      this.lastLightSort = 0.5;
      const t = this.rig.mode === 'walk' ? this.camera.position : this.rig.target;
      const spots = [...this.museum.interiorLightSpots].filter(sp => this.museum.floorView === 'all' || sp.f === this.museum.floorView)
        .sort((a, b) => (a.x - t.x) ** 2 + (a.z - t.z) ** 2 - ((b.x - t.x) ** 2 + (b.z - t.z) ** 2));
      this.pointLights.forEach((l, i) => {
        const sp = spots[i];
        if (sp) { l.position.set(sp.x, sp.y, sp.z); l.userData.on = true; } else l.userData.on = false;
      });
    }
    for (const l of this.pointLights) l.intensity = l.userData.on ? strength : 0;
    // environment reflections dim at night
    const ef = Math.round(lerp(0.8, 0.22, s.night) * 20) / 20;
    if (ef !== this.envFactor || this.envDirty) { this.envFactor = ef; this.envDirty = false; this.applyEnvFactor(ef); }
  }

  applyEnvFactor(f) {
    const seen = new Set();
    this.scene.traverse(o => {
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        if (seen.has(m) || m.envMapIntensity === undefined) continue;
        seen.add(m);
        if (m.userData.envBase === undefined) m.userData.envBase = m.envMapIntensity;
        m.envMapIntensity = m.userData.envBase * f;
      }
    });
  }

  // ---------- frame ----------
  update(dt) {
    this.time += dt;
    this.fps.frames++; this.fps.acc += dt;
    if (this.fps.acc >= 1) {
      this.fps.value = this.fps.frames / this.fps.acc;
      this.fps.frames = 0; this.fps.acc = 0;
      if (this.settings.quality === 'auto' && this.fps.value < 22 && this.qName !== 'low') {
        this.fps.low++;
        if (this.fps.low >= 6) { this.fps.low = 0; this.setQuality(this.qName === 'high' ? 'medium' : 'low'); this.settings.quality = 'auto'; this.bus?.emit('qualityAuto', { q: this.qName }); }
      } else this.fps.low = 0;
    }
    if (this.mode === 'studio') {
      this.studio.update(dt);
      return;
    }
    this.rig.update(dt, this.game.layout);
    this.sky.position.copy(this.camera.position);
    this.updateLighting(dt);
    this.museum.update(dt, this.rig, this.night, this.time);
    this.npcs.sync(this.game.sim.agents, dt, this.camera, this.museum.floorView);
    this.updateParticles(dt);
  }

  render() {
    if (this.mode === 'studio') this.renderer.render(this.studio.scene, this.studio.camera);
    else this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.museum.dispose();
    disposeCaches();
    this.renderer.dispose();
  }
}

export { WALL_H };
