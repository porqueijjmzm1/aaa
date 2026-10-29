// The painting studio: a separate small 3D scene with an easel whose canvas
// shows the artwork live. Each studio upgrade visibly changes the room.
import * as THREE from 'three';
import { material, solid, glass, radialTexture } from './textures.js';

export class Studio3D {
  constructor(world) {
    this.world = world;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 80);
    this.camPose = { pos: new THREE.Vector3(0.6, 1.65, 4.3), look: new THREE.Vector3(0, 1.45, 0) };
    this.want = { pos: this.camPose.pos.clone(), look: this.camPose.look.clone() };
    this.look = this.camPose.look.clone();
    this.tier = -1;
    this.canvasTex = null;
    this.recent = [];
    this.time = 0;
  }

  build(tier, env) {
    if (tier === this.tier && this.room) return;
    this.tier = tier;
    if (this.room) this.scene.remove(this.room);
    const R = new THREE.Group();
    this.room = R;
    this.scene.add(R);
    // no image-based lighting here: the studio is lit by its window and lamp only
    this.scene.environment = null;
    this.scene.background = new THREE.Color(tier >= 4 ? '#1d1a16' : '#181614');
    const W = tier >= 3 ? 11 : tier >= 1 ? 9 : 7, D = 8, H = tier >= 4 ? 6.5 : tier >= 1 ? 4.4 : 3.4;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), material(tier === 0 ? 'concrete' : tier >= 3 ? 'herringbone' : 'oak', [W / 2.2, D / 2.2]));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    R.add(floor);
    const wallName = tier === 0 ? 'plaster' : tier === 1 ? 'brick' : tier === 4 ? 'stucco' : 'white';
    const wmat = n => material(wallName, [n / 2.5, H / 2.5]);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wmat(W));
    back.position.set(0, H / 2, -D / 2); back.receiveShadow = true; R.add(back);
    const left = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wmat(D));
    left.rotation.y = Math.PI / 2; left.position.set(-W / 2, H / 2, 0); left.receiveShadow = true; R.add(left);
    const right = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wmat(D));
    right.rotation.y = -Math.PI / 2; right.position.set(W / 2, H / 2, 0); right.receiveShadow = true; R.add(right);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), solid(tier >= 4 ? '#3a3026' : '#e9e4da', { rough: 0.9 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.y = H; R.add(ceil);

    // window on the left wall
    const winW = tier >= 1 ? 3.2 : 1.4, winH = tier >= 1 ? 2.6 : 1.2;
    const skyC = document.createElement('canvas'); skyC.width = 64; skyC.height = 128;
    const sx = skyC.getContext('2d');
    const g = sx.createLinearGradient(0, 0, 0, 128);
    if (tier >= 4) { g.addColorStop(0, '#5a3d8a'); g.addColorStop(0.5, '#c25b5b'); g.addColorStop(1, '#f2c26b'); }
    else { g.addColorStop(0, '#9ec4ea'); g.addColorStop(1, '#f4ead8'); }
    sx.fillStyle = g; sx.fillRect(0, 0, 64, 128);
    const skyTex = new THREE.CanvasTexture(skyC); skyTex.colorSpace = THREE.SRGBColorSpace;
    const win = new THREE.Mesh(new THREE.PlaneGeometry(winW, winH), new THREE.MeshBasicMaterial({ map: skyTex }));
    win.rotation.y = Math.PI / 2; win.position.set(-W / 2 + 0.02, H * 0.55, -0.4);
    R.add(win);
    const frameMat = solid(tier >= 3 ? '#2a2a2e' : '#f0ece4', { rough: 0.5, metal: tier >= 3 ? 0.6 : 0 });
    const bars = [
      [0.1, winH, 0.08, H * 0.55, -0.4 - winW / 2],
      [0.1, winH, 0.08, H * 0.55, -0.4 + winW / 2],
      [0.1, 0.08, winW, H * 0.55 + winH / 2, -0.4],
      [0.1, 0.08, winW, H * 0.55 - winH / 2, -0.4],
      [0.1, winH, 0.05, H * 0.55, -0.4],
    ];
    for (const [bx, by, bz, y, z] of bars) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bx, by, bz), frameMat);
      m.position.set(-W / 2 + 0.05, y, z);
      R.add(m);
    }
    if (tier >= 4) {
      // stained-glass rose window
      const rose = new THREE.Mesh(new THREE.CircleGeometry(1.1, 32), new THREE.MeshBasicMaterial({ map: this.stainedGlass(), toneMapped: false }));
      rose.position.set(0, H - 1.5, -D / 2 + 0.02);
      R.add(rose);
    }
    // light shafts
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(winW * 1.2, 5), new THREE.MeshBasicMaterial({ color: '#fff1d6', transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    shaft.position.set(-W / 2 + 1.6, H * 0.4, -0.4);
    shaft.rotation.set(0, Math.PI / 2, 0.6);
    R.add(shaft);

    // lights
    const hemi = new THREE.HemisphereLight('#fff6e8', '#4a3b2c', 0.85);
    R.add(hemi);
    const sun = new THREE.DirectionalLight('#ffe9c8', tier >= 1 ? 2.2 : 1.5);
    sun.position.set(-W / 2 - 3, H + 2, 1);
    sun.target.position.set(0.5, 0, -0.5);
    sun.castShadow = this.world.quality.shadows;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -6; sun.shadow.camera.right = 6; sun.shadow.camera.top = 6; sun.shadow.camera.bottom = -6;
    sun.shadow.bias = -0.0005;
    R.add(sun, sun.target);
    const lamp = new THREE.PointLight('#ffd49a', tier >= 2 ? 6 : 3, 9, 2);
    lamp.position.set(1.8, H - 0.6, 1.2);
    R.add(lamp);
    if (tier === 0) {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), solid('#fff2d0', { emissive: '#ffd68a', emissiveIntensity: 2 }));
      bulb.position.copy(lamp.position);
      R.add(bulb);
    } else {
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.3, 20, 1, true), solid(tier >= 3 ? '#c9a045' : '#2a2a2e', { rough: 0.4, metal: 0.8 }));
      shade.position.copy(lamp.position).add(new THREE.Vector3(0, 0.12, 0));
      R.add(shade);
    }

    // easel
    const wood = solid(tier >= 3 ? '#4a2d1a' : '#8a6038', { rough: 0.55 });
    const easel = new THREE.Group();
    const legGeo = new THREE.BoxGeometry(0.06, 2.3, 0.06);
    for (const [x, z, rx, rz] of [[-0.45, 0.1, -0.08, 0.12], [0.45, 0.1, -0.08, -0.12], [0, -0.5, 0.28, 0]]) {
      const l = new THREE.Mesh(legGeo, wood);
      l.position.set(x, 1.1, z); l.rotation.set(rx, 0, rz); l.castShadow = true;
      easel.add(l);
    }
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 0.12), wood);
    ledge.position.set(0, 0.92, 0.2); easel.add(ledge);
    this.canvasTex = new THREE.CanvasTexture(this.blankCanvas());
    this.canvasTex.colorSpace = THREE.SRGBColorSpace;
    this.canvasTex.anisotropy = 8;
    this.canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.9), new THREE.MeshStandardMaterial({ map: this.canvasTex, roughness: 0.6 }));
    this.canvasMesh.position.set(0, 1.42, 0.27);
    this.canvasMesh.rotation.x = -0.08;
    this.canvasMesh.castShadow = true;
    easel.add(this.canvasMesh);
    const canvasBack = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.92, 0.03), solid('#d9cfbd', { rough: 0.9 }));
    canvasBack.position.set(0, 1.42, 0.25); canvasBack.rotation.x = -0.08;
    easel.add(canvasBack);
    this.canvasBack = canvasBack;
    easel.position.set(0, 0, 0);
    R.add(easel);
    this.easel = easel;

    // table with paints
    const table = new THREE.Group();
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.7), wood);
    top.position.y = 0.85; top.castShadow = true; top.receiveShadow = true; table.add(top);
    for (const [x, z] of [[-0.62, -0.28], [0.62, -0.28], [-0.62, 0.28], [0.62, 0.28]]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.85, 0.05), wood);
      l.position.set(x, 0.42, z); table.add(l);
    }
    const palette = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.015, 28), solid('#b88a58', { rough: 0.5 }));
    palette.scale.z = 0.7; palette.position.set(-0.25, 0.89, 0.05); table.add(palette);
    this.paletteBlobs = [];
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), solid('#ffffff', { rough: 0.3 }).clone());
      const a = (i / 7) * Math.PI * 1.6 + 0.3;
      b.position.set(-0.25 + Math.cos(a) * 0.19, 0.9, 0.05 + Math.sin(a) * 0.13);
      b.scale.y = 0.4;
      table.add(b);
      this.paletteBlobs.push(b);
    }
    const tubeCols = ['#c0392b', '#2e86c1', '#f1c40f', '#27ae60', '#8e44ad', '#ecf0f1', '#d35400'];
    tubeCols.forEach((c, i) => {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.14, 10), solid(c, { rough: 0.4, metal: 0.3 }));
      t.rotation.z = Math.PI / 2; t.position.set(0.15 + (i % 4) * 0.12, 0.9, -0.15 + Math.floor(i / 4) * 0.08);
      table.add(t);
    });
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.18, 14), glass(0.35));
    jar.position.set(0.45, 0.97, 0.18); table.add(jar);
    for (let i = 0; i < 5; i++) {
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.36, 6), solid(['#8a5a2b', '#222', '#c9a045'][i % 3], { rough: 0.5 }));
      br.position.set(0.45 + (i - 2) * 0.015, 1.1, 0.18 + ((i * 7) % 3 - 1) * 0.015);
      br.rotation.z = (i - 2) * 0.1;
      table.add(br);
    }
    table.position.set(1.5, 0, 0.6);
    table.rotation.y = -0.4;
    R.add(table);
    // stool
    const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 18), wood);
    stool.position.set(-0.3, 0.68, 1.1); R.add(stool);
    for (let i = 0; i < 3; i++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.68, 6), wood);
      const a = i / 3 * Math.PI * 2;
      l.position.set(-0.3 + Math.cos(a) * 0.15, 0.34, 1.1 + Math.sin(a) * 0.15);
      R.add(l);
    }
    // rug, shelves, plants by tier
    if (tier >= 1) {
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.2), material('carpet', [1, 1], { color: tier >= 3 ? '#5b1f24' : '#3d4a5a' }));
      rug.rotation.x = -Math.PI / 2; rug.position.set(0.2, 0.01, 0.8); rug.receiveShadow = true; R.add(rug);
    }
    if (tier >= 2) {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 0.4), wood);
      shelf.position.set(W / 2 - 1.5, 1.1, -D / 2 + 0.25); shelf.castShadow = true; R.add(shelf);
      for (let i = 0; i < 10; i++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 0.25), solid(['#7a2d2d', '#2d4a7a', '#4a7a2d', '#c9a045', '#333'][i % 5], { rough: 0.7 }));
        b.position.set(W / 2 - 2.5 + (i % 5) * 0.4, 0.55 + Math.floor(i / 5) * 0.8, -D / 2 + 0.3);
        R.add(b);
      }
      const easel2 = easel.clone();
      easel2.position.set(-2.6, 0, -1.6); easel2.rotation.y = 0.6; easel2.scale.setScalar(0.85);
      R.add(easel2);
    }
    if (tier >= 3) {
      const chand = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.03, 8, 28), solid('#c9a045', { rough: 0.3, metal: 1 }));
      ring.rotation.x = Math.PI / 2; chand.add(ring);
      for (let i = 0; i < 8; i++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), solid('#fff2cc', { emissive: '#ffd68a', emissiveIntensity: 1.5 }));
        const a = i / 8 * Math.PI * 2; b.position.set(Math.cos(a) * 0.6, 0.05, Math.sin(a) * 0.6); chand.add(b);
      }
      chand.position.set(0, H - 0.8, 0.5); R.add(chand);
      const bust = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), material('marbleWall', [1, 1]));
      bust.position.set(-W / 2 + 1, 1.35, -D / 2 + 1); R.add(bust);
      const ped = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.1, 0.5), material('marbleWall', [1, 1]));
      ped.position.set(-W / 2 + 1, 0.55, -D / 2 + 1); R.add(ped);
    }
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.2, 0.5, 14), solid('#c86f4a', { rough: 0.8 }));
    pot.position.set(W / 2 - 0.6, 0.25, 1.8); R.add(pot);
    for (let i = 0; i < 5; i++) {
      const l = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), solid('#3f6b3a', { rough: 0.85 }));
      l.position.set(W / 2 - 0.6 + Math.sin(i * 2) * 0.15, 0.75 + i * 0.16, 1.8 + Math.cos(i * 2) * 0.15);
      R.add(l);
    }
    // leaning canvases (recent works)
    this.leaners = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.68), new THREE.MeshStandardMaterial({ color: '#d9cfbd', roughness: 0.7 }));
      m.position.set(-1.6 + i * 1.05, 0.38, -D / 2 + 0.25 + i * 0.03);
      m.rotation.x = -0.18;
      R.add(m);
      this.leaners.push(m);
    }
    this.applyRecent();
    this.dust = this.makeDust(W, H, D);
    R.add(this.dust);
  }

  stainedGlass() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d');
    const cols = ['#c0392b', '#2e86c1', '#f1c40f', '#27ae60', '#8e44ad', '#e67e22'];
    for (let i = 0; i < 12; i++) {
      x.fillStyle = cols[i % cols.length];
      x.beginPath(); x.moveTo(128, 128);
      x.arc(128, 128, 128, (i / 12) * Math.PI * 2, ((i + 1) / 12) * Math.PI * 2); x.fill();
    }
    x.strokeStyle = '#1a1a1a'; x.lineWidth = 6;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; x.beginPath(); x.moveTo(128, 128); x.lineTo(128 + Math.cos(a) * 128, 128 + Math.sin(a) * 128); x.stroke(); }
    x.beginPath(); x.arc(128, 128, 60, 0, Math.PI * 2); x.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  makeDust(W, H, D) {
    const n = 140;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = -W / 2 + Math.random() * 3.5; pos[i * 3 + 1] = Math.random() * H; pos[i * 3 + 2] = -1.5 + Math.random() * 2.5; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff4dc', size: 0.025, transparent: true, opacity: 0.6, map: radialTexture(), depthWrite: false, blending: THREE.AdditiveBlending }));
  }

  blankCanvas() {
    const c = document.createElement('canvas'); c.width = 64; c.height = 48;
    const x = c.getContext('2d'); x.fillStyle = '#f2ede2'; x.fillRect(0, 0, 64, 48);
    return c;
  }

  setArtwork(canvas, portrait = false) {
    if (!this.canvasTex) return;
    const img = canvas || this.blankCanvas();
    const prev = this.canvasTex.image;
    if (!prev || prev.width !== img.width || prev.height !== img.height) this.canvasTex.dispose();
    this.canvasTex.image = img;
    this.canvasTex.needsUpdate = true;
    const w = portrait ? 0.9 : 1.2, h = portrait ? 1.2 : 0.9;
    this.canvasMesh.geometry.dispose();
    this.canvasMesh.geometry = new THREE.PlaneGeometry(w, h);
    this.canvasMesh.position.y = 0.95 + h / 2 + 0.02;
    this.canvasBack.scale.set(w / 1.22 + 0.02, h / 0.92 + 0.02, 1);
    this.canvasBack.position.y = this.canvasMesh.position.y;
  }

  setPalette(colors) {
    if (!this.paletteBlobs) return;
    this.paletteBlobs.forEach((b, i) => b.material.color.set(colors[i % colors.length]));
  }

  setRecent(canvases) { this.recent = canvases; this.applyRecent(); }
  applyRecent() {
    if (!this.leaners) return;
    this.leaners.forEach((m, i) => {
      const c = this.recent[i];
      if (c) {
        if (m.material.map) m.material.map.dispose();
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
        m.material.map = t; m.material.color.set('#ffffff'); m.material.needsUpdate = true;
        m.visible = true;
      } else m.visible = i === 0;
    });
  }

  focus(mode) {
    if (mode === 'close') this.want = { pos: new THREE.Vector3(0.15, 1.6, 2.5), look: new THREE.Vector3(0, 1.25, 0.2) };
    else if (mode === 'reveal') this.want = { pos: new THREE.Vector3(0, 1.62, 3.1), look: new THREE.Vector3(0, 1.0, 0.2) };
    else this.want = { pos: this.camPose.pos.clone(), look: this.camPose.look.clone() };
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    // pull back on narrow (portrait) screens so the easel stays in frame
    this.camera.fov = aspect < 0.8 ? 62 : 42;
    this.camera.updateProjectionMatrix();
  }

  update(dt) {
    this.time += dt;
    const k = 1 - Math.exp(-dt * 3);
    const sway = new THREE.Vector3(Math.sin(this.time * 0.3) * 0.08, Math.sin(this.time * 0.23) * 0.03, 0);
    const target = this.want.pos.clone().add(sway);
    this.camera.position.lerp(target, k);
    this.look.lerp(this.want.look, k);
    this.camera.lookAt(this.look);
    if (this.dust) {
      const p = this.dust.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) + dt * 0.03;
        if (y > 4) y = 0;
        p.setY(i, y);
        p.setX(i, p.getX(i) + Math.sin(this.time + i) * dt * 0.01);
      }
      p.needsUpdate = true;
    }
  }
}
