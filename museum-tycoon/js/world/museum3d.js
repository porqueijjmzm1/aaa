// Builds the physical museum from the layout and upgrades: walls, floors,
// furniture, facade, scenery and the framed paintings themselves.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL, HALF, WALL_T, WALL_H, FLOOR_H, DOOR_W, DOOR_H, ENTRANCE_W, parseKey, cellCenter, COLS, ROWS } from '../systems/layout.js';
import { FRAMES } from '../data/art.js';
import { canvasMeters } from '../systems/painting.js';
import { renderPainting } from '../systems/paintgen.js';
import { material, solid, glass, radialTexture, textTexture } from './textures.js';

const WALL_TEX = ['plaster', 'white', 'feature', 'damask', 'marbleWall'];
const FLOOR_TEX = ['concrete', 'oak', 'herringbone', 'travertine', 'checker'];
const FLOOR_TILE = { concrete: 3, oak: 2.2, herringbone: 2.4, travertine: 3.2, checker: 2.4, carpet: 4 };
const FEATURE_COLORS = ['#2f4a45', '#283a5a', '#5a2430', '#6a5330', '#3e4248', '#3b2f4f'];
const EXTERIOR = ['brick', 'limestone', 'stucco', 'glassCurtain', 'palace'];

// BoxGeometry whose UVs are in metres (so one material tiles correctly at any size).
function boxM(w, h, d, texM = 2) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let face = 0; face < 6; face++) {
    const [du, dv] = dims[face];
    for (let i = 0; i < 4; i++) {
      const idx = face * 4 + i;
      uv.setXY(idx, uv.getX(idx) * du / texM, uv.getY(idx) * dv / texM);
    }
  }
  return g;
}
function planeM(w, h, texM = 2) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / texM, uv.getY(i) * h / texM);
  return g;
}

// Collects static geometry per material and merges it into few draw calls.
class Batcher {
  constructor() { this.groups = new Map(); }
  add(geo, mat, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!this.groups.has(mat)) this.groups.set(mat, []);
    this.groups.get(mat).push(g);
  }
  box(w, h, d, mat, x, y, z, ry = 0, texM = 2) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1));
    this.add(boxM(w, h, d, texM), mat, m);
  }
  mesh(geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s));
    this.add(geo, mat, m);
  }
  flush(parent, { cast = true, receive = true } = {}) {
    for (const [mat, geos] of this.groups) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = cast; mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      parent.add(mesh);
    }
    this.groups.clear();
  }
}

export class Museum3D {
  constructor(world) {
    this.world = world;
    this.root = new THREE.Group();
    this.root.name = 'museum';
    this.floors = [new THREE.Group(), new THREE.Group()];
    this.scenery = new THREE.Group();
    this.paintingRoot = [new THREE.Group(), new THREE.Group()];
    this.overlay = new THREE.Group();
    this.floors.forEach((g, i) => { g.add(this.paintingRoot[i]); this.root.add(g); });
    this.root.add(this.scenery, this.overlay);
    this.walls = [];
    this.ceilings = [];
    this.paintings = new Map();
    this.textures = new Map();
    this.texQueue = [];
    this.pickables = [];
    this.lightPools = [];
    this.nightMats = [];
    this.interiorLightSpots = [];
    this.floorView = 'all';
    this.cutaway = true;
    this.paintPx = 512;
  }

  // ---------- build ----------
  build(layout, state) {
    this.layout = layout;
    this.state = state;
    for (const g of this.floors) {
      for (const c of [...g.children]) if (!this.paintingRoot.includes(c)) { g.remove(c); disposeTree(c); }
    }
    this.walls = [];
    this.ceilings = [];
    this.nightMats = [];
    this.spinners = [];
    this.interiorLightSpots = [];
    this.clearOverlay();
    this.pickables = [];
    const up = state.museum.upgrades;
    const batch = [new Batcher(), new Batcher()];
    const roomWallMat = cell => {
      const t = up.walls;
      if (cell.type === 'luxury' && t < 3) return material('damask', [1, 1], { color: '#4a1820' });
      if (cell.type === 'vip' && t < 3) return material('feature', [1, 1], { color: '#1f2b3d' });
      if (cell.type === 'event' && t < 2) return material('feature', [1, 1], { color: '#2b2b30' });
      if (t === 2) return material('feature', [1, 1], { color: FEATURE_COLORS[(cell.c * 3 + cell.r * 5 + cell.f) % FEATURE_COLORS.length] });
      if (t === 3) return material('damask', [1, 1], { color: FEATURE_COLORS[(cell.c + cell.r * 2) % FEATURE_COLORS.length] });
      return material(WALL_TEX[t], [1, 1]);
    };
    const extMat = this.exteriorMaterial(up.facade);
    const trim = solid(up.walls >= 3 ? '#c9a45c' : '#e8e2d6', { rough: up.walls >= 3 ? 0.35 : 0.7, metal: up.walls >= 3 ? 0.8 : 0 });
    const baseboard = solid(up.floors >= 2 ? '#2a1d14' : '#d9d2c4', { rough: 0.6 });

    // walls
    for (const w of layout.walls) {
      const fi = w.f;
      const cellA = layout.cellMap[w.cells[0]];
      const cellB = w.cells[1] ? layout.cellMap[w.cells[1]] : null;
      // which face points into cellA? outward points away from cellA
      const matA = roomWallMat(cellA);
      const matB = cellB ? roomWallMat(cellB) : extMat;
      const pieces = [];
      const half = w.len / 2;
      if (w.door) {
        const dw = w.doorW / 2;
        pieces.push({ a: -half, b: -dw, y0: 0, y1: WALL_H }, { a: dw, b: half, y0: 0, y1: WALL_H }, { a: -dw, b: dw, y0: DOOR_H, y1: WALL_H, lintel: true });
      } else pieces.push({ a: -half, b: half, y0: 0, y1: WALL_H });
      const wallGroup = new THREE.Group();
      for (const pc of pieces) {
        const len = pc.b - pc.a, h = pc.y1 - pc.y0, mid = (pc.a + pc.b) / 2;
        let geo, mats;
        if (w.alongX) {
          geo = boxM(len, h, WALL_T, 2);
          // faces: px, nx, py, ny, pz, nz. outward z sign = w.outward.z
          const pzIsOut = w.outward.z > 0;
          mats = [trim, trim, trim, trim, pzIsOut ? matB : matA, pzIsOut ? matA : matB];
        } else {
          geo = boxM(WALL_T, h, len, 2);
          const pxIsOut = w.outward.x > 0;
          mats = [pxIsOut ? matB : matA, pxIsOut ? matA : matB, trim, trim, trim, trim];
        }
        const mesh = new THREE.Mesh(geo, mats);
        if (w.alongX) mesh.position.set(w.mid.x + mid, w.y + pc.y0 + h / 2, w.mid.z);
        else mesh.position.set(w.mid.x, w.y + pc.y0 + h / 2, w.mid.z + mid);
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.userData.baseY = mesh.position.y; mesh.userData.h = h; mesh.userData.y0 = pc.y0;
        wallGroup.add(mesh);
        // baseboards on interior faces
        if (!pc.lintel) {
          for (const side of [-1, 1]) {
            const isOutFace = w.exterior && ((w.alongX ? w.outward.z : w.outward.x) === side);
            if (isOutFace) continue;
            if (w.alongX) batch[fi].box(len, 0.12, 0.03, baseboard, w.mid.x + mid, w.y + 0.06, w.mid.z + side * (WALL_T / 2 + 0.015));
            else batch[fi].box(0.03, 0.12, len, baseboard, w.mid.x + side * (WALL_T / 2 + 0.015), w.y + 0.06, w.mid.z + mid);
          }
        }
      }
      // door frames
      if (w.door && !w.entrance) {
        const dw = w.doorW / 2;
        const fm = solid(up.walls >= 3 ? '#b8924a' : '#cfc6b6', { rough: 0.5, metal: up.walls >= 3 ? 0.7 : 0 });
        for (const s of [-1, 1]) {
          if (w.alongX) batch[fi].box(0.12, DOOR_H, WALL_T + 0.08, fm, w.mid.x + s * dw, w.y + DOOR_H / 2, w.mid.z);
          else batch[fi].box(WALL_T + 0.08, DOOR_H, 0.12, fm, w.mid.x, w.y + DOOR_H / 2, w.mid.z + s * dw);
        }
        if (w.alongX) batch[fi].box(w.doorW + 0.24, 0.14, WALL_T + 0.08, fm, w.mid.x, w.y + DOOR_H + 0.07, w.mid.z);
        else batch[fi].box(WALL_T + 0.08, 0.14, w.doorW + 0.24, fm, w.mid.x, w.y + DOOR_H + 0.07, w.mid.z);
      }
      // parapet / cornice on exterior walls (hidden together with the wall when cut away)
      if (w.exterior) {
        const cm = this.corniceMaterial(up.facade);
        const cg = w.alongX ? boxM(w.len + 0.3, 0.35, WALL_T + 0.25) : boxM(WALL_T + 0.25, 0.35, w.len + 0.3);
        const cmesh = new THREE.Mesh(cg, cm);
        cmesh.position.set(w.mid.x, w.y + WALL_H + 0.17, w.mid.z);
        cmesh.castShadow = true;
        cmesh.userData = { y0: WALL_H, h: 0.35 };
        wallGroup.add(cmesh);
      }
      wallGroup.userData = { wall: w };
      this.floors[fi].add(wallGroup);
      this.walls.push(wallGroup);
    }

    // floors, ceilings, slabs
    for (const cell of layout.cells) {
      const { center: c, f } = cell;
      let fname = FLOOR_TEX[up.floors];
      if (cell.type === 'luxury' && up.floors < 4) fname = 'checker';
      if (cell.type === 'vip') fname = 'carpet';
      if (cell.type === 'event' && up.floors < 2) fname = 'herringbone';
      const fm = fname === 'carpet' ? material('carpet', [1, 1], { color: '#3a1d24' }) : material(fname, [1, 1]);
      const tile = FLOOR_TILE[fname] || 2.4;
      const fl = new THREE.Mesh(planeM(CELL, CELL, tile), fm);
      fl.rotation.x = -Math.PI / 2;
      fl.position.set(c.x, c.y + 0.01, c.z);
      fl.receiveShadow = true;
      fl.userData = { pick: 'floor', cell: cell.key };
      if (cell.stairHole) {
        // floor with a hole: split into strips around the hole
        const h = cell.stairHole;
        const parts = [
          [h.x1, c.x + HALF, c.z - HALF, c.z + HALF],
          [c.x - HALF, h.x1, c.z - HALF, h.z0],
          [c.x - HALF, h.x1, h.z1, c.z + HALF],
        ];
        for (const [x0, x1, z0, z1] of parts) {
          if (x1 - x0 < 0.01 || z1 - z0 < 0.01) continue;
          const m = new THREE.Mesh(planeM(x1 - x0, z1 - z0, tile), fm);
          m.rotation.x = -Math.PI / 2;
          m.position.set((x0 + x1) / 2, c.y + 0.01, (z0 + z1) / 2);
          m.receiveShadow = true;
          m.userData = { pick: 'floor', cell: cell.key };
          this.floors[f].add(m);
        }
        const slabMat = solid('#d8d2c6', { rough: 0.9 });
        for (const [x0, x1, z0, z1] of parts) {
          if (x1 - x0 < 0.01 || z1 - z0 < 0.01) continue;
          batch[f].box(x1 - x0, FLOOR_H - WALL_H, z1 - z0, slabMat, (x0 + x1) / 2, c.y - (FLOOR_H - WALL_H) / 2, (z0 + z1) / 2);
        }
        // railings
        const rail = solid('#8a8f96', { rough: 0.3, metal: 0.9 });
        const gl = glass(0.22);
        batch[f].box(0.06, 1.0, h.z1 - h.z0 - 0.4, gl, h.x1 + 0.04, c.y + 0.5, (h.z0 + 0.4 + h.z1) / 2);
        batch[f].box(0.08, 0.06, h.z1 - h.z0 - 0.4, rail, h.x1 + 0.04, c.y + 1.02, (h.z0 + 0.4 + h.z1) / 2);
        batch[f].box(h.x1 - h.x0, 1.0, 0.06, gl, (h.x0 + h.x1) / 2, c.y + 0.5, h.z1);
        batch[f].box(h.x1 - h.x0, 0.06, 0.08, rail, (h.x0 + h.x1) / 2, c.y + 1.02, h.z1);
      } else {
        this.floors[f].add(fl);
        if (f === 1) batch[1].box(CELL, FLOOR_H - WALL_H, CELL, solid('#d8d2c6', { rough: 0.9 }), c.x, c.y - (FLOOR_H - WALL_H) / 2, c.z);
      }
      if (fl.parent) this.pickables.push(fl);
      // base slab for ground floor
      if (f === 0) batch[0].box(CELL + 0.02, 0.4, CELL + 0.02, solid('#6d6a64', { rough: 0.9 }), c.x, -0.2, c.z);
      // ceilings (only visible in walk mode)
      const hasAbove = f === 0 && layout.cellMap[`1:${cell.c}:${cell.r}`];
      if (!hasAbove) {
        const ceil = new THREE.Mesh(new THREE.PlaneGeometry(CELL, CELL), solid('#f1ede6', { rough: 0.95 }));
        ceil.rotation.x = Math.PI / 2;
        ceil.position.set(c.x, c.y + WALL_H, c.z);
        ceil.visible = false;
        this.floors[f].add(ceil);
        this.ceilings.push(ceil);
        // roof surface visible from above (gravel)
      }
      this.interiorLightSpots.push({ x: c.x, y: c.y + WALL_H - 0.6, z: c.z, f });
      this.buildFurniture(cell, batch[f], up);
      this.buildUpgradeDetails(cell, batch[f], up, layout);
    }

    batch[0].flush(this.floors[0]);
    batch[1].flush(this.floors[1]);
    this.buildFacade(layout, up);
    this.buildScenery(layout, up);
    this.updateFloorVisibility();
    this.refreshPaintingMeshes();
  }

  exteriorMaterial(tier) {
    switch (EXTERIOR[tier]) {
      case 'brick': return material('brick', [1, 1]);
      case 'limestone': return material('limestone', [1, 1]);
      case 'stucco': return material('stucco', [1, 1]);
      case 'glassCurtain': {
        if (!this._glassCurtain) {
          this._glassCurtain = new THREE.MeshStandardMaterial({ color: '#6d8796', roughness: 0.08, metalness: 0.85, envMapIntensity: 1.4 });
        }
        return this._glassCurtain;
      }
      default: return material('stucco', [1, 1]);
    }
  }
  corniceMaterial(tier) {
    if (tier === 0) return solid('#7a3a2a', { rough: 0.8 });
    if (tier === 3) return solid('#3b4046', { rough: 0.3, metal: 0.8 });
    if (tier === 4) return solid('#c9a45c', { rough: 0.3, metal: 0.9 });
    return solid('#e6dccb', { rough: 0.7 });
  }

  buildFurniture(cell, B, up) {
    const c = cell.center;
    const y = c.y;
    const wood = solid('#6b4a2e', { rough: 0.55 });
    const darkWood = solid('#3a2718', { rough: 0.5 });
    const metal = solid('#8a8f96', { rough: 0.3, metal: 0.9 });
    const gold = solid('#c9a045', { rough: 0.3, metal: 1 });
    const marble = material('marbleWall', [1, 1]);
    const leather = solid('#2a1b14', { rough: 0.45 });
    const velvet = solid('#6b1424', { rough: 0.9 });
    const plantPot = solid('#d8d0c2', { rough: 0.8 });
    const leaf = solid('#3f6b3a', { rough: 0.85 });
    const ico = new THREE.IcosahedronGeometry(1, 1);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 16);
    const plant = (x, z, s = 1) => {
      B.add(new THREE.CylinderGeometry(0.28 * s, 0.22 * s, 0.6 * s, 14), plantPot, new THREE.Matrix4().makeTranslation(x, y + 0.3 * s, z));
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x + Math.sin(i * 2.1) * 0.18 * s, y + (0.95 + i * 0.18) * s, z + Math.cos(i * 2.1) * 0.18 * s), new THREE.Quaternion(), new THREE.Vector3(0.34 * s, 0.4 * s, 0.34 * s));
        B.add(ico, leaf, m);
      }
    };
    for (const fu of cell.furniture) {
      switch (fu.kind) {
        case 'desk': {
          const top = up.walls >= 3 ? marble : solid('#efe9df', { rough: 0.35 });
          B.box(3.4, 1.05, 0.9, darkWood, fu.x, y + 0.525, fu.z);
          B.box(3.6, 0.06, 1.05, top, fu.x, y + 1.08, fu.z);
          B.box(0.8, 0.04, 0.5, solid('#151515', { rough: 0.3 }), fu.x - 0.8, y + 1.13, fu.z - 0.1);
          B.box(0.5, 0.35, 0.04, solid('#0e1116', { rough: 0.2, emissive: '#223548', emissiveIntensity: 0.6 }), fu.x - 0.8, y + 1.32, fu.z - 0.25);
          // stanchions
          for (let i = -2; i <= 2; i++) {
            B.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.95, 8), gold, fu.x + i * 0.9, y + 0.48, fu.z + 2.4);
            B.mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 14), gold, fu.x + i * 0.9, y + 0.02, fu.z + 2.4);
          }
          B.box(3.6, 0.05, 0.05, velvet, fu.x, y + 0.85, fu.z + 2.4);
          break;
        }
        case 'plant': plant(fu.x, fu.z, 1.1); break;
        case 'bigPlant': plant(fu.x, fu.z, 1.8); break;
        case 'sign': {
          const name = this.state.meta.museumName;
          const tex = textTexture(name, { color: up.walls >= 3 ? '#e2c27a' : '#2b2622', size: 70 });
          const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4, metalness: up.walls >= 3 ? 0.6 : 0 }));
          m.position.set(fu.x, y + 3.2, fu.z + 0.02);
          this.floors[cell.f].add(m);
          break;
        }
        case 'bench': {
          B.box(2.3, 0.08, 0.55, wood, fu.x, y + 0.46, fu.z);
          for (const s of [-1, 1]) B.box(0.08, 0.42, 0.5, metal, fu.x + s * 1.0, y + 0.21, fu.z);
          break;
        }
        case 'velvetBench': {
          B.box(2.0, 0.22, 0.6, velvet, fu.x, y + 0.42, fu.z);
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.mesh(new THREE.CylinderGeometry(0.035, 0.025, 0.32, 8), gold, fu.x + sx * 0.9, y + 0.16, fu.z + sz * 0.24);
          break;
        }
        case 'sculpture': {
          B.box(0.9, 1.0, 0.9, marble, fu.x, y + 0.5, fu.z);
          const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(0.38, 0.12, 120, 16, 2, 3), solid('#b88a3a', { rough: 0.22, metal: 1 }));
          knot.position.set(fu.x, y + 1.6, fu.z);
          knot.castShadow = true;
          knot.userData.spin = 0.25;
          this.spinners.push(knot);
          this.floors[cell.f].add(knot);
          break;
        }
        case 'chandelier': {
          const g = new THREE.Group();
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.04, 8, 32), gold);
          ring.rotation.x = Math.PI / 2;
          g.add(ring);
          const bulb = solid('#fff2cc', { emissive: '#ffd68a', emissiveIntensity: 1.2 });
          this.nightMats.push(bulb);
          for (let i = 0; i < 10; i++) {
            const a = i / 10 * Math.PI * 2;
            const b = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), bulb);
            b.position.set(Math.cos(a) * 0.9, 0.08, Math.sin(a) * 0.9);
            g.add(b);
          }
          g.position.set(fu.x, y + WALL_H - 0.9, fu.z);
          this.floors[cell.f].add(g);
          break;
        }
        case 'case': {
          B.box(1.4, 0.9, 1.0, solid('#1d1d20', { rough: 0.4 }), fu.x, y + 0.45, fu.z);
          B.box(1.44, 0.04, 1.04, gold, fu.x, y + 0.92, fu.z);
          const g = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.3, 1.0), glass(0.16));
          g.position.set(fu.x, y + 1.6, fu.z);
          g.renderOrder = 2;
          this.floors[cell.f].add(g);
          break;
        }
        case 'lounge': {
          B.mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.02, 40), material('carpet', [1, 1], { color: '#4a2a1a' }), fu.x, y + 0.02, fu.z);
          B.box(1.2, 0.42, 0.7, darkWood, fu.x, y + 0.21, fu.z);
          B.box(1.25, 0.03, 0.75, glass(0.3), fu.x, y + 0.44, fu.z);
          const sofa = (x, z, ry) => {
            B.box(2.0, 0.42, 0.85, leather, x, y + 0.21, z, ry);
            const back = new THREE.Vector3(0, 0, -0.38).applyEuler(new THREE.Euler(0, ry, 0));
            B.box(2.0, 0.55, 0.18, leather, x + back.x, y + 0.6, z + back.z, ry);
          };
          sofa(fu.x - 1.6, fu.z, Math.PI / 2);
          sofa(fu.x + 1.6, fu.z, -Math.PI / 2);
          sofa(fu.x, fu.z + 1.45, Math.PI);
          B.mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.25, 10), solid('#2d6b3a', { rough: 0.2 }), fu.x + 0.3, y + 0.58, fu.z);
          break;
        }
        case 'bar': {
          B.box(2.6, 1.1, 0.7, darkWood, fu.x - 0.6, y + 0.55, fu.z);
          B.box(2.7, 0.05, 0.8, marble, fu.x - 0.6, y + 1.12, fu.z);
          const bottleMat = solid('#5a8a5a', { rough: 0.15, emissive: '#1b2e1b', emissiveIntensity: 0.5 });
          for (let i = 0; i < 7; i++) B.mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.32, 8), bottleMat, fu.x - 1.7 + i * 0.32, y + 1.31, fu.z + 0.15);
          break;
        }
        case 'shelves': {
          const shelfMat = solid('#8a6a4a', { rough: 0.6 });
          const prod = ['#c94f3d', '#3d6fc9', '#e0b43a', '#4a9a6b', '#7b4ab0', '#222'].map(cc => solid(cc, { rough: 0.6 }));
          const spots = [[-2.2, -0.5, 0], [0.4, -2.4, Math.PI / 2]];
          for (const [dx, dz, ry] of spots) {
            B.box(2.4, 1.6, 0.5, shelfMat, c.x + dx, y + 0.8, c.z + dz, ry);
            for (let lv = 0; lv < 3; lv++) for (let k = 0; k < 6; k++) {
              const off = new THREE.Vector3(-1 + k * 0.4, 0, 0).applyEuler(new THREE.Euler(0, ry, 0));
              B.box(0.28, 0.32, 0.22, prod[(k + lv) % prod.length], c.x + dx + off.x, y + 0.3 + lv * 0.5, c.z + dz + off.z, ry);
            }
          }
          for (const side of [-1, 1]) B.box(0.4, 2.2, 8, shelfMat, c.x + side * 5.6, y + 1.1, c.z - 0.5);
          break;
        }
        case 'counter': {
          B.box(1.6, 1.0, 0.8, darkWood, fu.x, y + 0.5, fu.z);
          B.box(0.4, 0.3, 0.3, solid('#222', { rough: 0.3 }), fu.x - 0.3, y + 1.15, fu.z);
          break;
        }
        case 'cafeCounter': {
          B.box(5, 1.05, 0.9, darkWood, fu.x, y + 0.52, fu.z);
          B.box(5.1, 0.05, 1.0, marble, fu.x, y + 1.07, fu.z);
          B.box(0.6, 0.55, 0.45, metal, fu.x - 1.4, y + 1.37, fu.z);
          const cake = solid('#e8c39a', { rough: 0.8 });
          for (let i = 0; i < 4; i++) B.mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 14), cake, fu.x + 0.4 + i * 0.4, y + 1.15, fu.z + 0.1);
          const board = textTexture('CAFÉ', { color: '#f3e6c8', bg: '#1f1d1b', size: 80, w: 256, h: 128 });
          const bm = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8), new THREE.MeshStandardMaterial({ map: board, roughness: 0.8 }));
          bm.position.set(fu.x, y + 2.3, c.z - HALF + 0.17);
          this.floors[cell.f].add(bm);
          break;
        }
        case 'table': {
          B.mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.04, 20), marble, fu.x, y + 0.75, fu.z);
          B.mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.73, 8), metal, fu.x, y + 0.37, fu.z);
          for (const s of [-1, 1]) {
            B.box(0.42, 0.05, 0.42, wood, fu.x + s * 0.75, y + 0.45, fu.z);
            B.box(0.05, 0.45, 0.42, wood, fu.x + s * 0.95, y + 0.7, fu.z);
          }
          break;
        }
        case 'stairs': {
          const steps = 16;
          const run = fu.zBottom - fu.zTop;
          const stepMat = up.floors >= 3 ? material('travertine', [1, 1]) : solid('#d9d3c7', { rough: 0.6 });
          const w = fu.x1 - fu.x0;
          for (let i = 0; i < steps; i++) {
            const z = fu.zBottom - (i + 0.5) * run / steps;
            const h = (i + 1) * FLOOR_H / steps;
            B.box(w, h, run / steps, stepMat, (fu.x0 + fu.x1) / 2, y + h / 2, z, 0, 1);
          }
          const gl = glass(0.22);
          const ang = Math.atan2(FLOOR_H, run);
          const len = Math.hypot(FLOOR_H, run);
          const m = new THREE.Matrix4().compose(new THREE.Vector3(fu.x1 + 0.03, y + FLOOR_H / 2 + 0.5, (fu.zBottom + fu.zTop) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(ang, 0, 0)), new THREE.Vector3(1, 1, 1));
          B.add(new THREE.BoxGeometry(0.05, 0.9, len), gl, m);
          const m2 = new THREE.Matrix4().compose(new THREE.Vector3(fu.x1 + 0.03, y + FLOOR_H / 2 + 0.97, (fu.zBottom + fu.zTop) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(ang, 0, 0)), new THREE.Vector3(1, 1, 1));
          B.add(new THREE.BoxGeometry(0.08, 0.06, len), metal, m2);
          break;
        }
        case 'stage': {
          B.box(8, 0.6, 2.4, darkWood, fu.x, y + 0.3, fu.z);
          B.box(0.6, 1.1, 0.5, darkWood, fu.x + 2.5, y + 1.15, fu.z + 0.3);
          const banner = solid('#6b1424', { rough: 0.9 });
          for (const s of [-1, 1]) B.box(1.2, 3.2, 0.05, banner, fu.x + s * 3.4, y + 2.3, c.z - HALF + 0.2);
          break;
        }
        case 'chairs': {
          for (let r = 0; r < 2; r++) for (let k = -3; k <= 3; k++) {
            if (k === 0) continue;
            const x = fu.x + k * 0.8, z = fu.z + r * 1.0;
            B.box(0.45, 0.05, 0.45, velvet, x, y + 0.45, z);
            B.box(0.45, 0.5, 0.05, velvet, x, y + 0.72, z + 0.22);
          }
          break;
        }
        default: break;
      }
    }
  }

  // Security, climate and other upgrades leave visible traces in every room.
  buildUpgradeDetails(cell, B, up, layout) {
    const c = cell.center, y = c.y;
    const H = WALL_H;
    if (up.security >= 2) {
      // CCTV camera in the north-east corner, aimed at the room
      const body = solid('#e8e8e8', { rough: 0.4 });
      const dark = solid('#1b1d20', { rough: 0.3, metal: 0.5 });
      const cx = c.x + HALF - 0.45, cz = c.z - HALF + 0.45;
      B.box(0.08, 0.3, 0.08, dark, cx, y + H - 0.25, cz);
      B.box(0.18, 0.14, 0.34, body, cx - 0.1, y + H - 0.45, cz + 0.12, Math.PI / 4);
      B.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10), dark, cx - 0.2, y + H - 0.45, cz + 0.24, Math.PI / 2, Math.PI / 4, 0);
    }
    if (up.security >= 3) {
      // laser grid: thin red beams in front of every wall slot of this room
      const laser = solid('#ff2a2a', { emissive: '#ff2020', emissiveIntensity: 1.4, opacity: 0.55 });
      this.nightMats.push(laser);
      for (const s of layout.slots) {
        if (s.cell !== cell.key || s.kind !== 'wall') continue;
        const along = Math.abs(s.normal.z) > 0.5;
        const px = s.pos.x + s.normal.x * 0.7, pz = s.pos.z + s.normal.z * 0.7;
        if (along) B.box(2.2, 0.012, 0.012, laser, px, y + 0.3, pz);
        else B.box(0.012, 0.012, 2.2, laser, px, y + 0.3, pz);
        const post = solid('#2a2c30', { rough: 0.3, metal: 0.8 });
        for (const o of [-1.15, 1.15]) {
          if (along) B.box(0.05, 0.4, 0.05, post, px + o, y + 0.2, pz);
          else B.box(0.05, 0.4, 0.05, post, px, y + 0.2, pz + o);
        }
      }
    }
    if (up.security >= 4 && cell.type === 'lobby') {
      const panel = solid('#101418', { emissive: '#1d6bff', emissiveIntensity: 0.8 });
      this.nightMats.push(panel);
      B.box(0.25, 0.35, 0.05, panel, c.x + 2.2, y + 1.4, c.z + HALF - 0.2);
    }
    if (up.climate >= 1 && cell.slotCount !== 0) {
      // dehumidifier / air handling unit in the south-west corner
      const unit = solid('#f2f2ef', { rough: 0.5 });
      if (up.climate === 1) B.box(0.45, 0.7, 0.35, unit, c.x - HALF + 0.5, y + 0.35, c.z + HALF - 0.6);
      if (up.climate >= 2) {
        const grille = solid('#cfd2d6', { rough: 0.4, metal: 0.6 });
        B.box(1.2, 0.25, 0.04, grille, c.x, y + H - 0.4, c.z + HALF - 0.17);
        B.box(1.2, 0.25, 0.04, grille, c.x, y + H - 0.4, c.z - HALF + 0.17);
      }
      if (up.climate >= 3) {
        const led = solid('#0f1412', { emissive: '#3fdc8a', emissiveIntensity: 0.9 });
        this.nightMats.push(led);
        B.box(0.16, 0.22, 0.03, led, c.x - HALF + 0.17, y + 1.5, c.z + 1.2, Math.PI / 2);
      }
    }
  }

  buildMarketing(B, up, zf) {
    const t = up.marketing;
    if (t >= 1) {
      // posters on the lamp posts
      const poster = new THREE.MeshStandardMaterial({ map: textTexture('ART', { color: '#1a140b', bg: '#d9b878', size: 70, w: 128, h: 256 }), roughness: 0.7 });
      for (let x = -48; x <= 48; x += 16) B.box(0.45, 0.8, 0.02, poster, x, 2.6, zf + 9.33);
    }
    if (t >= 2) {
      // billboard by the street
      const tex = textTexture(this.state.meta.museumName.toUpperCase(), { color: '#fff3d6', bg: '#2a1d14', size: 54, w: 768, h: 256, weight: 700 });
      const bill = new THREE.Mesh(new THREE.PlaneGeometry(9, 3), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.15 }));
      bill.position.set(-26, 5.2, zf + 22.5);
      bill.rotation.y = 0.35;
      this.scenery.add(bill);
      this.nightMats.push(bill.material);
      const post = solid('#3a3d42', { rough: 0.4, metal: 0.8 });
      B.mesh(new THREE.CylinderGeometry(0.18, 0.18, 4, 10), post, -26, 2, zf + 22.6);
    }
    if (t >= 3) {
      const screen = solid('#0b0d10', { emissive: '#6fa8ff', emissiveIntensity: 0.6 });
      this.nightMats.push(screen);
      B.box(4, 2.2, 0.15, screen, 26, 4.5, zf + 22.5, -0.35);
      B.mesh(new THREE.CylinderGeometry(0.15, 0.15, 3.4, 10), solid('#3a3d42', { rough: 0.4, metal: 0.8 }), 26, 1.7, zf + 22.6);
    }
    if (t >= 4) {
      // searchlights sweeping the night sky
      this.searchlights = [];
      for (const x of [-14, 14]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.2, 60, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#fff4d0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        cone.geometry.rotateX(Math.PI).translate(0, 30, 0); // narrow end at the lamp, wide end in the sky
        cone.position.set(x, 0.5, zf + 4);
        cone.userData.phase = x;
        this.scenery.add(cone);
        this.searchlights.push(cone);
      }
    } else this.searchlights = [];
  }

  buildFacade(layout, up) {
    const lobby = layout.cellMap['0:2:0'];
    if (!lobby) return;
    const c = lobby.center;
    const zf = c.z + HALF;
    const g = new THREE.Group();
    const B = new Batcher();
    const tier = up.facade;
    // entrance glass doors
    const frame = solid(tier >= 3 ? '#2b2f34' : '#3a2b1e', { rough: 0.4, metal: tier >= 3 ? 0.8 : 0.2 });
    for (const s of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(ENTRANCE_W / 2 - 0.1, DOOR_H - 0.1, 0.05), glass(0.25));
      door.position.set(c.x + s * (ENTRANCE_W / 4 + 0.6), DOOR_H / 2, zf + 0.6);
      door.rotation.y = s * 1.1;
      g.add(door);
    }
    B.box(ENTRANCE_W + 0.3, 0.2, 0.4, frame, c.x, DOOR_H + 0.1, zf);
    // sign above entrance
    const name = this.state.meta.museumName;
    const signTex = textTexture(name.toUpperCase(), { color: tier === 0 ? '#f6e7c8' : tier >= 3 ? '#ffffff' : '#2a241e', bg: tier === 0 ? '#1e3a2f' : 'rgba(0,0,0,0)', size: 58, weight: 700 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshStandardMaterial({ map: signTex, transparent: true, roughness: 0.5, emissive: tier >= 3 ? '#ffffff' : '#000000', emissiveMap: tier >= 3 ? signTex : null, emissiveIntensity: 0.4 }));
    sign.position.set(c.x, DOOR_H + 0.95, zf + 0.2);
    g.add(sign);
    if (tier >= 3) this.nightMats.push(sign.material);
    if (tier === 0) {
      // awning
      const aw = new THREE.Mesh(new THREE.BoxGeometry(ENTRANCE_W + 1.6, 0.08, 1.6), solid('#1e3a2f', { rough: 0.8 }));
      aw.position.set(c.x, DOOR_H + 0.25, zf + 0.85);
      aw.rotation.x = 0.25;
      aw.castShadow = true;
      g.add(aw);
    }
    if (tier === 2 || tier === 4) {
      // portico with columns, pediment and steps
      const stone = tier === 4 ? material('stucco', [1, 1]) : material('limestone', [1, 1]);
      const colGeo = new THREE.CylinderGeometry(0.32, 0.38, WALL_H - 0.2, 20);
      const span = 8.5;
      for (let i = 0; i < 6; i++) {
        const x = c.x - span / 2 + i * span / 5;
        B.mesh(colGeo, stone, x, (WALL_H - 0.2) / 2 + 0.6, zf + 2.6);
        B.box(0.9, 0.2, 0.9, stone, x, 0.7, zf + 2.6);
      }
      B.box(span + 1.6, 0.6, 1.2, stone, c.x, WALL_H + 0.3, zf + 2.4);
      const tri = new THREE.Shape();
      tri.moveTo(-span / 2 - 0.8, 0); tri.lineTo(span / 2 + 0.8, 0); tri.lineTo(0, 1.8); tri.closePath();
      const pedGeo = new THREE.ExtrudeGeometry(tri, { depth: 1.2, bevelEnabled: false });
      B.mesh(pedGeo, stone, c.x, WALL_H + 0.6, zf + 1.8);
      for (let s = 0; s < 3; s++) B.box(span + 2 - s * 0.4, 0.2, 4.2 - s * 0.6, stone, c.x, 0.1 + s * 0.2, zf + 2.4 + s * 0.3);
      if (tier === 4) {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(4.2, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), solid('#5f8f7a', { rough: 0.35, metal: 0.6 }));
        dome.position.set(c.x, WALL_H + 0.4, c.z);
        dome.castShadow = true;
        g.add(dome);
        const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 1.4, 16), solid('#c9a045', { rough: 0.3, metal: 1 }));
        lantern.position.set(c.x, WALL_H + 5.2, c.z);
        g.add(lantern);
        for (const s of [-1, 1]) {
          const statue = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.3, 4, 10), material('marbleWall', [1, 1]));
          statue.position.set(c.x + s * 6.5, 1.6, zf + 3);
          statue.castShadow = true;
          g.add(statue);
          B.box(1.2, 0.8, 1.2, stone, c.x + s * 6.5, 0.4, zf + 3);
        }
      }
    }
    if (tier === 1) {
      B.box(ENTRANCE_W + 1.2, 0.25, 0.5, material('limestone', [1, 1]), c.x, DOOR_H + 1.9, zf + 0.15);
      for (let s = 0; s < 2; s++) B.box(ENTRANCE_W + 2 - s * 0.6, 0.18, 1.6 - s * 0.5, material('limestone', [1, 1]), c.x, 0.09 + s * 0.18, zf + 0.8);
    }
    if (tier === 3) {
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(10, 0.15, 4), solid('#2b2f34', { rough: 0.3, metal: 0.9 }));
      canopy.position.set(c.x, WALL_H - 0.4, zf + 2);
      canopy.castShadow = true;
      g.add(canopy);
      for (const s of [-1, 1]) B.mesh(new THREE.CylinderGeometry(0.08, 0.08, WALL_H - 0.4, 10), solid('#2b2f34', { rough: 0.3, metal: 0.9 }), c.x + s * 4.6, (WALL_H - 0.4) / 2, zf + 3.8);
    }
    B.flush(g);
    this.floors[0].add(g);
    this.facade = g;
  }

  buildScenery(layout, up) {
    for (const ch of [...this.scenery.children]) { this.scenery.remove(ch); disposeTree(ch); }
    const loc = up.location;
    const B = new Batcher();
    const zf = HALF; // front of row 0
    const ground = new THREE.Mesh(planeM(400, 400, 6), material('grass', [1, 1]));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.02, -20);
    ground.receiveShadow = true;
    this.scenery.add(ground);
    // sidewalk and street
    const pav = material('pavers', [1, 1]);
    const side = new THREE.Mesh(planeM(140, 10, 2), pav);
    side.rotation.x = -Math.PI / 2; side.position.set(0, 0.0, zf + 5); side.receiveShadow = true;
    this.scenery.add(side);
    const street = new THREE.Mesh(planeM(140, 12, 4), material('asphalt', [1, 1]));
    street.rotation.x = -Math.PI / 2; street.position.set(0, 0.01, zf + 16); street.receiveShadow = true;
    this.scenery.add(street);
    const lineMat = solid('#e8e2c8', { rough: 0.8 });
    for (let x = -66; x < 66; x += 6) B.box(3, 0.01, 0.18, lineMat, x, 0.02, zf + 16);
    B.box(140, 0.18, 0.3, solid('#9a968e', { rough: 0.8 }), 0, 0.09, zf + 10);
    // lamp posts
    const post = solid('#26292d', { rough: 0.4, metal: 0.8 });
    const bulb = solid('#fff3d0', { emissive: '#ffd890', emissiveIntensity: 0.1 });
    this.lampBulb = bulb;
    this.streetPools = [];
    for (let x = -48; x <= 48; x += 16) {
      B.mesh(new THREE.CylinderGeometry(0.07, 0.1, 4.2, 8), post, x, 2.1, zf + 9.4);
      B.box(0.9, 0.08, 0.1, post, x + 0.4, 4.2, zf + 9.4);
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), bulb);
      b.position.set(x + 0.8, 4.05, zf + 9.4);
      this.scenery.add(b);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: radialTexture(), color: '#ffcf8a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x + 0.8, 0.04, zf + 9.4);
      this.scenery.add(pool);
      this.streetPools.push(pool);
    }
    // trees
    const trunk = solid('#4a3626', { rough: 0.9 });
    const foliage = [solid('#3d5e33', { rough: 0.9 }), solid('#4b6b38', { rough: 0.9 }), solid('#36502e', { rough: 0.9 })];
    const ico = new THREE.IcosahedronGeometry(1, 1);
    const treeAt = (x, z, s) => {
      B.mesh(new THREE.CylinderGeometry(0.14 * s, 0.2 * s, 2.4 * s, 8), trunk, x, 1.2 * s, z);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, 3.2 * s, z), new THREE.Quaternion(), new THREE.Vector3(1.5 * s, 1.7 * s, 1.5 * s));
      B.add(ico, foliage[Math.abs(Math.round(x * 7 + z * 3)) % 3], m);
    };
    const W = COLS * CELL / 2 + 4;
    const treeCount = [12, 9, 8, 8][loc] || 8;
    for (let i = 0; i < treeCount; i++) {
      const x = -60 + i * (120 / treeCount) + 4;
      if (Math.abs(x) < W - 2) treeAt(x, zf + 7.8, 1.1);
      else treeAt(x, zf + 2 + (i % 3) * 4, 1.2);
    }
    for (let i = 0; i < 8; i++) treeAt(-W - 6 - (i % 2) * 6, -i * 6 + 2, 1.1 + (i % 3) * 0.2);
    for (let i = 0; i < 8; i++) treeAt(W + 6 + (i % 2) * 6, -i * 6 + 1, 1.0 + (i % 2) * 0.3);
    // skyline
    const sky = [0, 10, 18, 28][loc];
    const winMat = this.windowMaterial();
    for (let i = 0; i < sky; i++) {
      const x = -110 + (i * 220) / sky + ((i * 37) % 9);
      const h = 10 + ((i * 53) % 7) * (4 + loc * 3);
      const w = 8 + ((i * 17) % 5) * 2;
      B.box(w, h, w, winMat, x, h / 2, -80 - ((i * 29) % 30), 0, 3);
    }
    // houses for small town
    if (loc === 0) {
      const house = [solid('#b9a48a', { rough: 0.9 }), solid('#a5785a', { rough: 0.9 }), solid('#cfc4b0', { rough: 0.9 })];
      const roof = solid('#6b3a2a', { rough: 0.9 });
      for (let i = 0; i < 8; i++) {
        const x = -56 + i * 16;
        B.box(9, 6, 8, house[i % 3], x, 3, zf + 28);
        B.mesh(new THREE.ConeGeometry(6.6, 3, 4), roof, x, 7.5, zf + 28, 0, Math.PI / 4, 0);
      }
    } else {
      for (let i = 0; i < 8; i++) {
        const x = -56 + i * 16;
        const h = 10 + (i % 3) * 6 + loc * 4;
        B.box(12, h, 10, winMat, x, h / 2, zf + 30, 0, 3);
      }
    }
    this.buildMarketing(B, up, zf);
    B.flush(this.scenery, { cast: false, receive: true });
  }

  windowMaterial() {
    if (this._winMat) return this._winMat;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const x = c.getContext('2d');
    x.fillStyle = '#5d6168'; x.fillRect(0, 0, 64, 64);
    const e = document.createElement('canvas');
    e.width = 64; e.height = 64;
    const ex = e.getContext('2d');
    ex.fillStyle = '#000'; ex.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      x.fillStyle = '#2b3138'; x.fillRect(i * 16 + 3, j * 16 + 3, 10, 9);
      if ((i * 7 + j * 3) % 5 < 2) { ex.fillStyle = '#ffd890'; ex.fillRect(i * 16 + 3, j * 16 + 3, 10, 9); }
    }
    const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace;
    const emap = new THREE.CanvasTexture(e); emap.wrapS = emap.wrapT = THREE.RepeatWrapping; emap.colorSpace = THREE.SRGBColorSpace;
    this._winMat = new THREE.MeshStandardMaterial({ map, emissiveMap: emap, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.6, metalness: 0.2 });
    return this._winMat;
  }

  // ---------- paintings ----------
  refreshPaintingMeshes() {
    // rebuild all frames (after layout or lighting changes)
    for (const [pid, entry] of this.paintings) { entry.group.parent?.remove(entry.group); }
    this.paintings.clear();
    this.lightPools = [];
    this.pickables = this.pickables.filter(p => p.userData.pick !== 'painting');
    this.syncPaintings();
  }

  syncPaintings() {
    if (!this.state || !this.layout) return;
    const want = new Map();
    for (const p of Object.values(this.state.paintings)) if (p.location === 'wall' && p.slotId && this.layout.slotMap[p.slotId]) want.set(p.id, p);
    for (const [pid, entry] of [...this.paintings]) {
      const p = want.get(pid);
      if (!p || p.slotId !== entry.slotId) {
        entry.group.parent?.remove(entry.group);
        this.paintings.delete(pid);
        // free GPU memory for paintings that left the walls (regenerated if hung again)
        if (!p) {
          const tex = this.textures.get(pid);
          if (tex) { tex.dispose(); this.textures.delete(pid); }
          this.texQueue = this.texQueue.filter(q => q.id !== pid);
        }
        this.pickables = this.pickables.filter(m => m !== entry.hit);
        this.lightPools = this.lightPools.filter(l => l !== entry.pool);
      }
    }
    for (const [pid, p] of want) {
      if (this.paintings.has(pid)) { this.updateSticker(this.paintings.get(pid), p); continue; }
      this.addPaintingMesh(p);
    }
  }

  getTexture(p) {
    if (this.textures.has(p.id)) return this.textures.get(p.id);
    const c = document.createElement('canvas');
    c.width = 8; c.height = 8;
    const x = c.getContext('2d');
    x.fillStyle = '#d8d0c0'; x.fillRect(0, 0, 8, 8);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.textures.set(p.id, tex);
    this.texQueue.push(p);
    return tex;
  }

  processTextureQueue(budgetMs = 10) {
    const t0 = performance.now();
    while (this.texQueue.length && performance.now() - t0 < budgetMs) {
      const p = this.texQueue.shift();
      const tex = this.textures.get(p.id);
      if (!tex) continue;
      try {
        const canvas = renderPainting(p, this.paintPx);
        tex.dispose(); // new image size: GPU storage must be reallocated
        tex.image = canvas;
        tex.needsUpdate = true;
      } catch (e) { console.error('painting render failed', p.id, e); }
    }
  }

  addPaintingMesh(p) {
    const slot = this.layout.slotMap[p.slotId];
    const f = slot.pos.y > FLOOR_H * 0.5 ? 1 : 0;
    const { w: cw0, h: ch0 } = canvasMeters(p);
    const k = Math.min(1, (slot.maxW - 0.1) / (cw0 + 0.3));
    const cw = cw0 * k, ch = ch0 * k;
    const frame = FRAMES[p.frame] || FRAMES.simple;
    const g = new THREE.Group();
    const tex = this.getTexture(p);
    const canvasMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0, envMapIntensity: 0.5 });
    const canvas = new THREE.Mesh(new THREE.PlaneGeometry(cw, ch), canvasMat);
    canvas.position.z = 0.045;
    g.add(canvas);
    const back = new THREE.Mesh(new THREE.BoxGeometry(cw, ch, 0.04), solid('#e8e0d0', { rough: 0.9 }));
    back.position.z = 0.02;
    g.add(back);
    const fw = frame.width;
    if (fw > 0) {
      const fm = solid(frame.color, { rough: frame.rough, metal: frame.metal });
      const depth = 0.06 + frame.ornate * 0.03;
      const bars = [
        [cw + fw * 2, fw, 0, ch / 2 + fw / 2], [cw + fw * 2, fw, 0, -ch / 2 - fw / 2],
        [fw, ch, -cw / 2 - fw / 2, 0], [fw, ch, cw / 2 + fw / 2, 0],
      ];
      const parts = bars.map(([bw, bh, x, y]) => new THREE.BoxGeometry(bw, bh, depth).translate(x, y, depth / 2));
      if (frame.ornate === 2) {
        for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          parts.push(new THREE.SphereGeometry(fw * 0.55, 10, 8).scale(1, 1, 0.4).translate(x * (cw / 2 + fw / 2), y * (ch / 2 + fw / 2), depth + 0.01).toNonIndexed());
        }
      }
      const merged = mergeGeometries(parts.map(p => (p.index ? p.toNonIndexed() : p)), false);
      parts.forEach(p => p.dispose());
      const frameMesh = new THREE.Mesh(merged, fm);
      g.add(frameMesh);
      if (frame.ornate) {
        const inner = solid(frame.ornate === 2 ? '#8a6420' : '#d8b25a', { rough: 0.35, metal: 1 });
        const iw = 0.025;
        const ib = [[cw, iw, 0, ch / 2 - iw / 2], [cw, iw, 0, -ch / 2 + iw / 2], [iw, ch, -cw / 2 + iw / 2, 0], [iw, ch, cw / 2 - iw / 2, 0]]
          .map(([bw, bh, x, y]) => new THREE.BoxGeometry(bw, bh, 0.02).translate(x, y, 0.06).toNonIndexed());
        g.add(new THREE.Mesh(mergeGeometries(ib, false), inner));
      }
    }
    // sale sticker (green = for sale, blue = exhibit only)
    const sticker = new THREE.Mesh(new THREE.CircleGeometry(0.025, 12), solid('#3fa060', { rough: 0.5, emissive: '#3fa060', emissiveIntensity: 0.4 }).clone());
    sticker.position.set(cw / 2 + 0.03, -ch / 2 - fw - 0.16, 0.02);
    g.add(sticker);
    // spotlight fixture and pool
    let pool = null;
    const tier = this.state.museum.upgrades.lighting;
    if (slot.kind === 'wall') {
      if (tier >= 1) {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.22, 10), solid(tier >= 3 ? '#c9a045' : '#202226', { rough: 0.3, metal: 0.9 }));
        arm.rotation.x = Math.PI / 2.6;
        arm.position.set(0, ch / 2 + fw + 0.55, 0.32);
        g.add(arm);
      }
      pool = new THREE.Mesh(new THREE.PlaneGeometry(cw + 1.4, ch + 1.5), new THREE.MeshBasicMaterial({ map: radialTexture(), color: '#ffe2b0', transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }));
      pool.position.set(0, 0.15, 0.005);
      pool.userData.tier = tier;
      g.add(pool);
      this.lightPools.push(pool);
    } else {
      g.rotation.x = -0.3;
    }
    g.position.set(slot.pos.x, slot.pos.y, slot.pos.z);
    g.rotation.y = Math.atan2(slot.normal.x, slot.normal.z);
    if (slot.kind === 'case') {
      g.rotation.order = 'YXZ';
      g.rotation.x = -0.28;
      const s = Math.min(1, 1.15 / (cw + fw * 2));
      g.scale.setScalar(s);
    }
    // invisible hit box for picking
    const hit = new THREE.Mesh(new THREE.BoxGeometry(cw + fw * 2 + 0.1, ch + fw * 2 + 0.3, 0.2), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.z = 0.08;
    hit.userData = { pick: 'painting', pid: p.id };
    g.add(hit);
    this.pickables.push(hit);
    this.paintingRoot[f].add(g);
    const ext = slot.kind === 'wall' ? this.layout.walls.find(w => w.cells[0] === slot.cell && w.side === slot.side && w.exterior) : null;
    const entry = { group: g, slotId: p.slotId, hit, sticker, pool, canvas, extOut: ext ? ext.outward : null };
    this.paintings.set(p.id, entry);
    this.updateSticker(entry, p);
    return entry;
  }

  updateSticker(entry, p) {
    const col = p.forSale ? '#3fa060' : '#4a78c0';
    entry.sticker.material.color.set(col);
    entry.sticker.material.emissive.set(col);
  }

  paintingWorldPos(pid) {
    const e = this.paintings.get(pid);
    if (!e) return null;
    const v = new THREE.Vector3();
    e.group.getWorldPosition(v);
    return v;
  }

  // ---------- overlays ----------
  showSlotMarkers(slots) {
    this.clearOverlay('slot');
    const mat = new THREE.MeshBasicMaterial({ color: '#e6c98f', transparent: true, opacity: 0.45, depthWrite: false });
    for (const s of slots) {
      if (this.floorView !== 'all' && Math.round(s.pos.y / FLOOR_H) !== this.floorView) continue;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s.kind === 'case' ? 1.0 : 1.5, s.kind === 'case' ? 0.8 : 1.1), mat.clone());
      m.position.set(s.pos.x + s.normal.x * 0.08, s.pos.y, s.pos.z + s.normal.z * 0.08);
      m.rotation.y = Math.atan2(s.normal.x, s.normal.z);
      m.userData = { pick: 'slot', slotId: s.id, overlay: 'slot' };
      this.overlay.add(m);
      this.pickables.push(m);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.62, 32), new THREE.MeshBasicMaterial({ color: '#fff3d6', transparent: true, opacity: 0.8, depthWrite: false }));
      ring.position.copy(m.position).add(new THREE.Vector3(s.normal.x * 0.01, 0, s.normal.z * 0.01));
      ring.rotation.copy(m.rotation);
      ring.userData = { overlay: 'slot', pulse: true };
      this.overlay.add(ring);
    }
  }

  showBuildCells(cells, priceFor) {
    this.clearOverlay('build');
    for (const key of cells) {
      const { f, c, r } = parseKey(key);
      if (this.floorView !== 'all' && f !== this.floorView) continue;
      const cc = cellCenter(c, r, f);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(CELL - 0.6, CELL - 0.6), new THREE.MeshBasicMaterial({ color: '#7fd49a', transparent: true, opacity: 0.22, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(cc.x, cc.y + 0.06, cc.z);
      m.userData = { pick: 'build', cell: key, overlay: 'build' };
      this.overlay.add(m);
      this.pickables.push(m);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(CELL - 0.6, CELL - 0.6)), new THREE.LineBasicMaterial({ color: '#b5f0c6' }));
      edge.rotation.x = -Math.PI / 2;
      edge.position.copy(m.position);
      edge.userData = { overlay: 'build' };
      this.overlay.add(edge);
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(`+ ${priceFor(key)}`, { color: '#ffffff', bg: 'rgba(20,40,28,0.85)', size: 56, w: 512, h: 112, font: 'Inter, sans-serif' }), depthTest: false }));
      label.scale.set(5, 1.1, 1);
      label.position.set(cc.x, cc.y + 1.5, cc.z);
      label.userData = { overlay: 'build' };
      label.renderOrder = 10;
      this.overlay.add(label);
    }
    // existing rooms can be selected for conversion
    for (const cell of this.layout.cells) {
      if (this.floorView !== 'all' && cell.f !== this.floorView) continue;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(CELL - 0.6, CELL - 0.6), new THREE.MeshBasicMaterial({ color: '#e6c98f', transparent: true, opacity: 0.08, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(cell.center.x, cell.center.y + 0.05, cell.center.z);
      m.userData = { pick: 'room', cell: cell.key, overlay: 'build' };
      this.overlay.add(m);
      this.pickables.push(m);
    }
  }

  clearOverlay(kind) {
    for (const ch of [...this.overlay.children]) {
      if (!kind || ch.userData.overlay === kind) {
        this.overlay.remove(ch);
        ch.geometry?.dispose();
        if (ch.material?.map && ch.isSprite) ch.material.map.dispose();
        ch.material?.dispose?.();
      }
    }
    this.pickables = this.pickables.filter(p => p.parent);
  }

  highlight(pid) {
    if (this.highlighted) { this.highlighted.group.scale.setScalar(this.highlighted.baseScale); this.highlighted = null; }
    const e = pid && this.paintings.get(pid);
    if (e) { e.baseScale = e.group.scale.x; this.highlighted = e; }
  }

  // ---------- per-frame ----------
  setFloorView(v) { this.floorView = v; this.updateFloorVisibility(); }
  updateFloorVisibility() {
    this.floors[0].visible = this.floorView === 'all' || this.floorView === 0;
    this.floors[1].visible = this.floorView === 'all' || this.floorView === 1;
  }

  update(dt, camRig, night, time) {
    // wall cutaway
    const walk = camRig.mode === 'walk';
    const fwd = camRig.forward();
    for (const wg of this.walls) {
      const w = wg.userData.wall;
      let cut = false;
      if (!walk && this.cutaway && camRig.dist < 58) {
        if (w.exterior) cut = (w.outward.x * fwd.x + w.outward.z * fwd.z) < -0.3;
        if (this.floorView === 0 && w.f === 0 && this.layout.hasUpper) cut = cut || false;
      }
      const target = cut ? 0.18 : 1;
      if (w.entrance && this.facade) this.facade.visible = !cut;
      for (const m of wg.children) {
        const cur = m.userData.cut ?? 1;
        const nv = cur + (target - cur) * Math.min(1, dt * 8);
        if (Math.abs(nv - cur) < 0.0005 && m.userData.cut !== undefined) continue;
        m.userData.cut = nv;
        if (m.userData.y0 > 0) { m.visible = nv > 0.9; continue; } // lintels
        const h = m.userData.h * Math.max(0.05, nv);
        m.scale.y = Math.max(0.05, nv);
        m.position.y = w.y + h / 2;
      }
      // hide paintings on cut walls
    }
    // paintings hanging on a cut-away exterior wall are hidden
    const cutting = !walk && this.cutaway && camRig.dist < 58;
    for (const e of this.paintings.values()) {
      if (!e.extOut || !cutting) { e.group.visible = true; continue; }
      e.group.visible = (e.extOut.x * fwd.x + e.extOut.z * fwd.z) >= -0.3;
    }
    for (const c of this.ceilings) c.visible = walk;
    // light pools brighten at night
    for (const pool of this.lightPools) {
      const tier = pool.userData.tier;
      const base = tier >= 2 ? 0.22 + tier * 0.05 : tier >= 1 ? 0.12 : 0.04;
      pool.material.opacity = base * (0.45 + night * 0.9);
    }
    for (const m of this.nightMats) m.emissiveIntensity = 0.3 + night * 1.2;
    if (this.lampBulb) this.lampBulb.emissiveIntensity = night * 2.5;
    if (this.streetPools) for (const p of this.streetPools) p.material.opacity = night * 0.55;
    if (this._winMat) this._winMat.emissiveIntensity = night * 1.1;
    for (const s of this.searchlights || []) {
      s.material.opacity = night * 0.07;
      s.rotation.z = Math.sin(time * 0.4 + s.userData.phase) * 0.45;
      s.rotation.x = -0.25 + Math.cos(time * 0.3 + s.userData.phase) * 0.15;
    }
    // spinning sculptures and pulsing markers
    for (const o of this.spinners || []) o.rotation.y += dt * o.userData.spin;
    const pulse = 0.55 + Math.sin(time * 4) * 0.25;
    for (const o of this.overlay.children) if (o.userData.pulse) o.material.opacity = pulse;
    if (this.highlighted) {
      const s = this.highlighted.baseScale * (1.04 + Math.sin(time * 5) * 0.015);
      this.highlighted.group.scale.setScalar(s);
    }
    this.processTextureQueue(8);
  }

  dispose() {
    disposeTree(this.root);
    for (const t of this.textures.values()) t.dispose();
    this.textures.clear();
  }
}

function disposeTree(obj) {
  obj.traverse(o => {
    if (o.geometry) o.geometry.dispose();
  });
}
