// Low-poly human figures built from primitives, with walk/idle/sit/talk/cheer
// animations and simple facial expressions.
import * as THREE from 'three';
import { radialTexture } from './textures.js';

const GEO = {};
function geos() {
  if (GEO.ready) return GEO;
  GEO.leg = new THREE.CapsuleGeometry(0.075, 0.68, 4, 8); GEO.leg.translate(0, -0.42, 0);
  GEO.arm = new THREE.CapsuleGeometry(0.052, 0.48, 4, 8); GEO.arm.translate(0, -0.29, 0);
  GEO.torso = new THREE.CapsuleGeometry(0.17, 0.36, 4, 12); GEO.torso.scale(1.12, 1, 0.68);
  GEO.skirt = new THREE.ConeGeometry(0.3, 0.6, 14, 1, true); GEO.skirt.translate(0, -0.3, 0);
  GEO.head = new THREE.SphereGeometry(0.115, 16, 12);
  GEO.neck = new THREE.CylinderGeometry(0.045, 0.05, 0.1, 8);
  GEO.hairShort = new THREE.SphereGeometry(0.122, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  GEO.hairLong = new THREE.CapsuleGeometry(0.11, 0.22, 4, 10); GEO.hairLong.scale(1.15, 1, 0.8);
  GEO.bun = new THREE.SphereGeometry(0.06, 10, 8);
  GEO.curly = new THREE.IcosahedronGeometry(0.135, 1);
  GEO.face = new THREE.PlaneGeometry(0.17, 0.17);
  GEO.shoe = new THREE.BoxGeometry(0.1, 0.06, 0.2); GEO.shoe.translate(0, -0.875, 0.04);
  GEO.hatTop = new THREE.CylinderGeometry(0.1, 0.11, 0.12, 14);
  GEO.hatBrim = new THREE.CylinderGeometry(0.17, 0.17, 0.015, 18);
  GEO.cap = new THREE.CylinderGeometry(0.12, 0.125, 0.07, 14);
  GEO.capBill = new THREE.BoxGeometry(0.16, 0.012, 0.1);
  GEO.glasses = new THREE.BoxGeometry(0.17, 0.035, 0.02);
  GEO.box = new THREE.BoxGeometry(1, 1, 1);
  GEO.blob = new THREE.PlaneGeometry(0.9, 0.9);
  GEO.hit = new THREE.CylinderGeometry(0.32, 0.32, 1.8, 8); GEO.hit.translate(0, 0.9, 0);
  GEO.mop = new THREE.CylinderGeometry(0.015, 0.015, 1.2, 6);
  GEO.ready = true;
  return GEO;
}

const MATS = new Map();
function mat(color, opts = {}) {
  const key = `${color}:${opts.metal || 0}:${opts.lambert ? 1 : 0}`;
  if (MATS.has(key)) return MATS.get(key);
  const m = opts.lambert ? new THREE.MeshLambertMaterial({ color }) : new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.75, metalness: opts.metal || 0 });
  MATS.set(key, m);
  return m;
}

// Face textures: eyes + mouth on transparent background.
const FACES = {};
function faceTexture(kind) {
  if (FACES[kind]) return FACES[kind];
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#1a120c';
  const eyeY = kind === 'bored' ? 28 : 26;
  for (const ex of [22, 42]) {
    x.beginPath();
    if (kind === 'happy') { x.lineWidth = 3; x.strokeStyle = '#1a120c'; x.arc(ex, eyeY + 2, 4, Math.PI * 1.1, Math.PI * 1.9); x.stroke(); }
    else if (kind === 'bored') { x.fillRect(ex - 4, eyeY, 8, 2.5); }
    else { x.ellipse(ex, eyeY, 2.8, 3.5, 0, 0, Math.PI * 2); x.fill(); }
  }
  if (kind === 'angry') { x.lineWidth = 2.5; x.strokeStyle = '#1a120c'; x.beginPath(); x.moveTo(16, 18); x.lineTo(27, 22); x.moveTo(48, 18); x.lineTo(37, 22); x.stroke(); }
  x.strokeStyle = '#7a2a24'; x.lineWidth = 2.5; x.lineCap = 'round';
  x.beginPath();
  if (kind === 'happy') { x.arc(32, 38, 8, Math.PI * 0.15, Math.PI * 0.85); }
  else if (kind === 'wow') { x.fillStyle = '#5a1a14'; x.ellipse(32, 44, 4, 5, 0, 0, Math.PI * 2); x.fill(); }
  else if (kind === 'angry' || kind === 'bored') { x.arc(32, 50, 7, Math.PI * 1.2, Math.PI * 1.8); }
  else { x.moveTo(26, 44); x.lineTo(38, 44); }
  x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  FACES[kind] = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
  return FACES[kind];
}

let blobMat = null;
function blobMaterial() {
  if (!blobMat) blobMat = new THREE.MeshBasicMaterial({ map: radialTexture(), color: '#000000', transparent: true, opacity: 0.35, depthWrite: false });
  return blobMat;
}

function buildFigure(agent, lambert) {
  const G = geos();
  const L = agent.look || {};
  const o = { lambert };
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const s = L.height || 1;
  body.scale.setScalar(s);
  const skin = mat(L.skin || '#e8b996', o);
  const top = mat(L.top || '#444', o);
  const bottom = mat(L.bottom || '#222', o);
  const shoes = mat(L.shoes || '#111', o);
  const hips = new THREE.Group(); hips.position.y = 0.92; body.add(hips);
  const legs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(G.leg, L.skirt ? skin : bottom);
    leg.position.x = side * 0.09;
    const shoe = new THREE.Mesh(G.shoe, shoes);
    leg.add(shoe);
    hips.add(leg);
    legs.push(leg);
  }
  if (L.skirt) {
    const sk = new THREE.Mesh(G.skirt, bottom);
    sk.position.y = 0.06;
    hips.add(sk);
  }
  const torso = new THREE.Mesh(G.torso, top);
  torso.position.y = 0.33;
  hips.add(torso);
  const chest = new THREE.Group(); chest.position.y = 0.58; hips.add(chest);
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(G.arm, top);
    arm.position.set(side * 0.235, 0, 0);
    arm.rotation.z = side * 0.08;
    const hand = new THREE.Mesh(G.head, skin);
    hand.scale.setScalar(0.4);
    hand.position.y = -0.6;
    arm.add(hand);
    chest.add(arm);
    arms.push(arm);
  }
  const neck = new THREE.Mesh(G.neck, skin);
  neck.position.y = 0.07;
  chest.add(neck);
  const head = new THREE.Group(); head.position.y = 0.22; chest.add(head);
  const skull = new THREE.Mesh(G.head, skin);
  skull.scale.set(1, 1.08, 1);
  head.add(skull);
  const face = new THREE.Mesh(G.face, faceTexture('neutral'));
  face.position.set(0, 0, 0.112);
  head.add(face);
  const hairMat = mat(L.hair || '#3b2416', o);
  const hs = L.hairStyle || 'short';
  if (hs !== 'bald') {
    const cap = new THREE.Mesh(hs === 'curly' ? G.curly : G.hairShort, hairMat);
    cap.position.y = hs === 'curly' ? 0.04 : 0.012;
    cap.rotation.x = hs === 'curly' ? 0 : -0.25;
    if (hs === 'curly') cap.scale.set(1, 0.85, 1);
    head.add(cap);
    if (hs === 'long') { const lh = new THREE.Mesh(G.hairLong, hairMat); lh.position.set(0, -0.12, -0.05); head.add(lh); }
    if (hs === 'bun' || hs === 'ponytail') { const b = new THREE.Mesh(G.bun, hairMat); b.position.set(0, 0.06, -0.12); head.add(b); }
    if (hs === 'bob') { const b = new THREE.Mesh(G.hairLong, hairMat); b.scale.set(1.05, 0.55, 0.9); b.position.set(0, -0.02, -0.03); head.add(b); }
  }
  if (L.glasses || L.escort || L.vip) {
    const gl = new THREE.Mesh(G.glasses, mat('#0b0b0c', o));
    gl.position.set(0, 0.01, 0.115);
    head.add(gl);
  }
  if (L.uniform === 'guard') {
    const cap = new THREE.Mesh(G.cap, mat('#151c2e', o)); cap.position.y = 0.1; head.add(cap);
    const bill = new THREE.Mesh(G.capBill, mat('#0b0e16', o)); bill.position.set(0, 0.075, 0.1); head.add(bill);
  } else if (L.hat) {
    const hm = mat(['#3a2b20', '#1c1c1c', '#c8b28a'][(L.seed || 0) % 3], o);
    const t1 = new THREE.Mesh(G.hatTop, hm); t1.position.y = 0.13; head.add(t1);
    const t2 = new THREE.Mesh(G.hatBrim, hm); t2.position.y = 0.075; head.add(t2);
  }
  // accessories / props
  if (L.prop === 'camera') { const b = new THREE.Mesh(G.box, mat('#1c1c1c', o)); b.scale.set(0.12, 0.08, 0.06); b.position.set(0, -0.2, 0.12); chest.add(b); }
  if (L.prop === 'backpack') { const b = new THREE.Mesh(G.box, mat('#2f4f6f', o)); b.scale.set(0.28, 0.34, 0.14); b.position.set(0, -0.2, -0.17); chest.add(b); }
  if (L.prop === 'bag') { const b = new THREE.Mesh(G.box, mat('#6b3a1e', o)); b.scale.set(0.2, 0.16, 0.07); b.position.set(0, -0.62, 0.02); arms[0].add(b); }
  if (L.prop === 'phone') { const b = new THREE.Mesh(G.box, mat('#111', o)); b.scale.set(0.06, 0.11, 0.01); b.position.set(0, -0.62, 0.05); arms[1].add(b); }
  if (L.vip === 'billionaire') { const w = new THREE.Mesh(G.box, mat('#d4af37', { metal: 1, rough: 0.3 })); w.scale.set(0.07, 0.03, 0.07); w.position.set(0, -0.5, 0); arms[0].add(w); }
  if (L.vip === 'celebrity') { const sc = new THREE.Mesh(G.box, mat('#d4af37', { metal: 1, rough: 0.3 })); sc.scale.set(0.3, 0.04, 0.2); sc.position.set(0, 0.02, 0.02); chest.add(sc); }
  if (L.uniform === 'janitor') {
    const mop = new THREE.Mesh(G.mop, mat('#8a6a3a', o)); mop.position.set(0, -0.5, 0.25); mop.rotation.x = 0.5; arms[1].add(mop);
  }
  if (L.uniform === 'receptionist' || L.uniform === 'curator' || L.uniform === 'appraiser') {
    const badge = new THREE.Mesh(G.box, mat('#d4af37', { metal: 1, rough: 0.3 })); badge.scale.set(0.05, 0.03, 0.01); badge.position.set(0.09, -0.06, 0.12); chest.add(badge);
  }
  const blob = new THREE.Mesh(G.blob, blobMaterial());
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.02;
  root.add(blob);
  const hit = new THREE.Mesh(G.hit, new THREE.MeshBasicMaterial({ visible: false }));
  hit.userData = { pick: 'agent', id: agent.id };
  root.add(hit);
  // blob shadows are used instead of real shadow casting (much cheaper)
  return { root, body, hips, legs, arms, chest, head, face, hit, phase: Math.random() * 6, faceKind: 'neutral' };
}

export class NPCManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'npcs';
    scene.add(this.group);
    this.models = new Map();
    this.pickables = [];
    this.lambert = false;
    this.shadows = true;
  }

  setQuality(q) { this.lambert = q === 'low'; this.shadows = q === 'high'; }

  sync(agents, dt, camera, floorView) {
    const seen = new Set();
    const camPos = camera.position;
    for (const a of agents) {
      seen.add(a.id);
      let m = this.models.get(a.id);
      if (!m) {
        m = buildFigure(a, this.lambert);
        m.root.position.set(a.pos.x, a.pos.y, a.pos.z);
        this.group.add(m.root);
        this.models.set(a.id, m);
        this.pickables.push(m.hit);
      }
      this.animate(m, a, dt, camPos, floorView);
    }
    for (const [id, m] of this.models) {
      if (!seen.has(id)) {
        this.group.remove(m.root);
        this.models.delete(id);
        this.pickables = this.pickables.filter(h => h !== m.hit);
      }
    }
  }

  animate(m, a, dt, camPos, floorView) {
    const r = m.root;
    const k = Math.min(1, dt * 14);
    r.position.x += (a.pos.x - r.position.x) * k;
    r.position.z += (a.pos.z - r.position.z) * k;
    r.position.y += (a.pos.y - r.position.y) * k;
    let dy = a.heading - r.rotation.y;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    r.rotation.y += dy * Math.min(1, dt * 10);
    r.visible = floorView === 'all' || floorView === (a.f || 0);
    const dist = r.position.distanceTo(camPos);
    m.face.visible = dist < 45;
    const anim = a.anim || 'idle';
    m.phase += dt * (anim === 'walk' ? a.speed * 5.2 : 2);
    const ph = m.phase;
    const [lL, lR] = m.legs, [aL, aR] = m.arms;
    let hipsY = 0.92, legL = 0, legR = 0, armL = 0, armR = 0, armZL = -0.08, armZR = 0.08, headX = 0, chestX = 0, bodyY = 0;
    switch (anim) {
      case 'walk':
        legL = Math.sin(ph) * 0.55; legR = -legL;
        armL = -Math.sin(ph) * 0.45; armR = -armL;
        bodyY = Math.abs(Math.cos(ph)) * 0.03;
        break;
      case 'view':
        armL = 0.25; armR = 0.25; armZL = -0.25; armZR = 0.25;
        headX = -0.12 + Math.sin(ph * 0.3) * 0.04;
        bodyY = Math.sin(ph * 0.8) * 0.004;
        break;
      case 'sit':
        hipsY = 0.48; legL = legR = -1.5; armL = armR = -0.5;
        break;
      case 'talk':
        armR = -0.5 + Math.sin(ph * 3) * 0.35; armL = Math.sin(ph * 2.3) * 0.15; headX = Math.sin(ph * 2.5) * 0.08;
        break;
      case 'cheer':
        armL = armR = -2.7 + Math.sin(ph * 6) * 0.25; armZL = -0.3; armZR = 0.3;
        bodyY = Math.max(0, Math.sin(ph * 6)) * 0.12;
        break;
      case 'clean':
        armL = armR = -0.6 + Math.sin(ph * 3) * 0.25; chestX = 0.25;
        break;
      default:
        bodyY = Math.sin(ph * 0.8) * 0.004;
        armZL = -0.06; armZR = 0.06;
    }
    const s = Math.min(1, dt * 12);
    m.hips.position.y += (hipsY + bodyY - m.hips.position.y) * s;
    lL.rotation.x += (legL - lL.rotation.x) * s;
    lR.rotation.x += (legR - lR.rotation.x) * s;
    aL.rotation.x += (armL - aL.rotation.x) * s;
    aR.rotation.x += (armR - aR.rotation.x) * s;
    aL.rotation.z += (armZL - aL.rotation.z) * s;
    aR.rotation.z += (armZR - aR.rotation.z) * s;
    m.head.rotation.x += (headX - m.head.rotation.x) * s;
    m.chest.rotation.x += (chestX - m.chest.rotation.x) * s;
    // expression
    let face = 'neutral';
    const b = a.bubble;
    if (b) {
      if (b.kind === 'love' || b.text === '😍' || b.text === '🎉' || b.kind === 'vip') face = 'happy';
      else if (b.text === '😮') face = 'wow';
      else if (b.text === '🥱' || b.text === '😞') face = 'bored';
      else if (b.text === '😤') face = 'angry';
      else if (b.kind === 'buyer') face = 'happy';
    } else if (a.reaction === 'excited' && anim === 'view') face = 'happy';
    else if (a.reaction === 'bored' && anim === 'view') face = 'bored';
    if (face !== m.faceKind) { m.face.material = faceTexture(face); m.faceKind = face; }
  }

  modelFor(id) { return this.models.get(id); }

  clear() {
    for (const m of this.models.values()) this.group.remove(m.root);
    this.models.clear();
    this.pickables = [];
  }
}
