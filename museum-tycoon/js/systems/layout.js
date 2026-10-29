// Turns the museum's owned cells into concrete geometry data shared by the 3D
// builder and the visitor simulation: walls, doors, painting slots, furniture,
// obstacles and a navigation graph. Pure logic, no rendering.

import { ROOM_TYPES } from '../data/museum.js';

export const CELL = 12;
export const HALF = CELL / 2;
export const WALL_T = 0.3;
export const WALL_H = 4.6;
export const FLOOR_H = 5.2;
export const COLS = 5;
export const ROWS = 3;
export const FLOORS = 2;
export const DOOR_W = 3.0;
export const ENTRANCE_W = 3.6;
export const DOOR_H = 3.2;
export const PAINT_Y = 1.75;
export const LOBBY_KEY = '0:2:0';

export const cellKey = (f, c, r) => `${f}:${c}:${r}`;
export function parseKey(k) {
  const [f, c, r] = k.split(':').map(Number);
  return { f, c, r };
}
export function cellCenter(c, r, f = 0) {
  return { x: (c - (COLS - 1) / 2) * CELL, y: f * FLOOR_H, z: -r * CELL };
}
export function cellAt(x, z, f = 0) {
  const c = Math.round(x / CELL + (COLS - 1) / 2);
  const r = Math.round(-z / CELL);
  if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return null;
  return cellKey(f, c, r);
}

// North is deeper into the building (-z, higher row). South faces the street.
export const SIDES = {
  n: { dc: 0, dr: 1, nx: 0, nz: -1 },
  s: { dc: 0, dr: -1, nx: 0, nz: 1 },
  e: { dc: 1, dr: 0, nx: 1, nz: 0 },
  w: { dc: -1, dr: 0, nx: -1, nz: 0 },
};
const OPP = { n: 's', s: 'n', e: 'w', w: 'e' };

export function neighborKey(key, side) {
  const { f, c, r } = parseKey(key);
  const d = SIDES[side];
  const nc = c + d.dc, nr = r + d.dr;
  if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) return null;
  return cellKey(f, nc, nr);
}

// Which cells may be built next, and on which floor.
export function buildableCells(museum) {
  const owned = museum.cells;
  const out = [];
  for (let f = 0; f < FLOORS; f++) {
    for (let c = 0; c < COLS; c++) {
      for (let r = 0; r < ROWS; r++) {
        const k = cellKey(f, c, r);
        if (owned[k]) continue;
        let ok = false;
        for (const side of Object.keys(SIDES)) {
          const nk = neighborKey(k, side);
          if (nk && owned[nk]) { ok = true; break; }
        }
        if (f === 1) {
          const below = owned[cellKey(0, c, r)];
          if (!below) ok = false; // upper rooms need a room underneath
          if (below && below.type === 'atrium') ok = true;
          // an upper room must connect to the stairs network
          if (ok && !(below && below.type === 'atrium')) {
            ok = Object.keys(SIDES).some(side => {
              const nk = neighborKey(k, side);
              return nk && owned[nk];
            });
          }
        }
        if (ok) out.push(k);
      }
    }
  }
  return out;
}

function atriumBelow(museum, key) {
  const { f, c, r } = parseKey(key);
  if (f !== 1) return false;
  return museum.cells[cellKey(0, c, r)]?.type === 'atrium';
}

export function buildLayout(museum) {
  const owned = museum.cells;
  const keys = Object.keys(owned);
  const cells = [];
  const cellMap = {};
  const walls = [];
  const slots = [];
  const doors = [];
  const stairs = [];
  const colliders = []; // {f, x0, x1, z0, z1}
  const graph = {};

  for (const key of keys) {
    const { f, c, r } = parseKey(key);
    const center = cellCenter(c, r, f);
    const type = owned[key].type;
    const cell = {
      key, f, c, r, type, center,
      def: ROOM_TYPES[type] || ROOM_TYPES.gallery,
      obstacles: [], seats: [], points: [], furniture: [],
      stairAbove: false, stairHole: null,
    };
    cells.push(cell);
    cellMap[key] = cell;
    graph[key] = [];
  }

  // --- walls, doors and slots ---
  for (const cell of cells) {
    const { key, f, center } = cell;
    const cx = center.x, cz = center.z, y = center.y;
    const isAtrium = cell.type === 'atrium' && f === 0;
    const aboveAtrium = atriumBelow(museum, key);
    cell.stairAbove = aboveAtrium;
    for (const side of ['n', 's', 'e', 'w']) {
      const nk = neighborKey(key, side);
      const hasNb = !!(nk && owned[nk]);
      const entrance = key === LOBBY_KEY && side === 's';
      const door = hasNb || entrance;
      const d = SIDES[side];
      // Wall entity: exterior walls belong to this cell; shared walls are built once (by n/e side).
      if (!hasNb || side === 'n' || side === 'e') {
        const alongX = side === 'n' || side === 's';
        const mid = { x: cx + d.nx * HALF, z: cz + d.nz * HALF };
        const len = alongX ? CELL + WALL_T : CELL - WALL_T;
        const wall = {
          id: `${key}:${side}`, f, side, y, alongX, mid, len,
          door, doorW: entrance ? ENTRANCE_W : DOOR_W, entrance,
          exterior: !hasNb, outward: { x: d.nx, z: d.nz },
          cells: hasNb ? [key, nk] : [key],
        };
        walls.push(wall);
        // collision rectangles (solid parts)
        const half = len / 2;
        const pieces = door ? [[-half, -wall.doorW / 2], [wall.doorW / 2, half]] : [[-half, half]];
        for (const [a, b] of pieces) {
          if (alongX) colliders.push({ f, x0: mid.x + a, x1: mid.x + b, z0: mid.z - WALL_T / 2, z1: mid.z + WALL_T / 2 });
          else colliders.push({ f, x0: mid.x - WALL_T / 2, x1: mid.x + WALL_T / 2, z0: mid.z + a, z1: mid.z + b });
        }
      }
      if (hasNb && (side === 'n' || side === 'e')) {
        const dp = { x: cx + d.nx * HALF, y, z: cz + d.nz * HALF };
        doors.push({ a: key, b: nk, ...dp });
        graph[key].push({ to: nk, via: [dp] });
        graph[nk].push({ to: key, via: [dp] });
      }
      // Painting slots on this cell's inner face
      if (!cell.def.slots) continue;
      if ((isAtrium || aboveAtrium) && side === 'w') continue;
      const offsets = door ? [-4, 4] : [-4, 0, 4];
      const inset = HALF - WALL_T / 2 - 0.03;
      offsets.forEach((off, i) => {
        const idx = door ? (i === 0 ? 0 : 2) : i;
        const n = { x: -d.nx, z: -d.nz }; // painting faces into the room
        let px, pz;
        if (side === 'n' || side === 's') { px = cx + off; pz = cz + d.nz * inset; }
        else { px = cx + d.nx * inset; pz = cz + off; }
        slots.push({
          id: `${key}:${side}:${idx}`, cell: key, side, idx, kind: 'wall',
          pos: { x: px, y: y + PAINT_Y, z: pz }, normal: n,
          view: { x: px + n.x * 2.3, y, z: pz + n.z * 2.3 },
          maxW: 2.6,
        });
      });
    }
  }

  // --- furniture, obstacles, seats and stairs per room type ---
  for (const cell of cells) {
    const { center, key, f } = cell;
    const cx = center.x, cz = center.z, y = center.y;
    const obst = (x, z, r) => cell.obstacles.push({ x, z, r });
    const rect = (x0, x1, z0, z1) => colliders.push({ f, x0, x1, z0, z1 });
    switch (cell.type) {
      case 'lobby': {
        cell.furniture.push({ kind: 'desk', x: cx, z: cz - 1.4, rot: 0 });
        obst(cx, cz - 1.4, 1.9);
        rect(cx - 1.7, cx + 1.7, cz - 1.9, cz - 0.9);
        cell.points.push({ kind: 'pay', x: cx - 0.9, z: cz - 0.2 }, { kind: 'pay', x: cx + 0.9, z: cz - 0.2 });
        cell.points.push({ kind: 'staff', role: 'receptionist', x: cx, z: cz - 2.4 });
        cell.furniture.push({ kind: 'plant', x: cx - 5, z: cz + 4.6 }, { kind: 'plant', x: cx + 5, z: cz + 4.6 });
        cell.furniture.push({ kind: 'sign', x: cx, z: cz - 5.75 });
        break;
      }
      case 'gallery': {
        cell.furniture.push({ kind: 'bench', x: cx, z: cz, rot: 0 });
        obst(cx, cz, 1.5);
        rect(cx - 1.2, cx + 1.2, cz - 0.3, cz + 0.3);
        cell.seats.push({ x: cx - 0.6, z: cz + 0.05, face: 0 }, { x: cx + 0.6, z: cz - 0.05, face: Math.PI });
        break;
      }
      case 'luxury': {
        cell.furniture.push({ kind: 'sculpture', x: cx, z: cz });
        cell.furniture.push({ kind: 'velvetBench', x: cx, z: cz + 3.2, rot: 0 }, { kind: 'velvetBench', x: cx, z: cz - 3.2, rot: Math.PI });
        cell.furniture.push({ kind: 'chandelier', x: cx, z: cz });
        obst(cx, cz, 1.3); obst(cx, cz + 3.2, 1.3); obst(cx, cz - 3.2, 1.3);
        rect(cx - 0.6, cx + 0.6, cz - 0.6, cz + 0.6);
        cell.seats.push({ x: cx, z: cz + 3.25, face: 0 }, { x: cx, z: cz - 3.25, face: Math.PI });
        break;
      }
      case 'glass': {
        const pos = [[-2.7, -2.7], [2.7, -2.7], [-2.7, 2.7], [2.7, 2.7]];
        pos.forEach(([dx, dz], i) => {
          const nz = dz > 0 ? 1 : -1;
          const px = cx + dx, pz = cz + dz;
          cell.furniture.push({ kind: 'case', x: px, z: pz, face: nz });
          obst(px, pz, 1.1);
          rect(px - 0.75, px + 0.75, pz - 0.55, pz + 0.55);
          slots.push({
            id: `${key}:c:${i}`, cell: key, side: 'c', idx: i, kind: 'case',
            pos: { x: px, y: y + 1.35, z: pz + nz * 0.05 }, normal: { x: 0, z: nz },
            view: { x: px, y, z: pz + nz * 1.7 }, maxW: 1.25,
          });
        });
        break;
      }
      case 'vip': {
        cell.furniture.push({ kind: 'lounge', x: cx, z: cz });
        cell.furniture.push({ kind: 'bar', x: cx + 4.4, z: cz - 3.5 });
        obst(cx, cz, 2.3); obst(cx + 4.4, cz - 3.5, 1.2);
        rect(cx - 1.9, cx + 1.9, cz - 1.6, cz + 1.6);
        cell.seats.push({ x: cx - 1.5, z: cz, face: Math.PI / 2 }, { x: cx + 1.5, z: cz, face: -Math.PI / 2 }, { x: cx, z: cz + 1.3, face: Math.PI });
        break;
      }
      case 'shop': {
        cell.furniture.push({ kind: 'shelves', x: cx, z: cz });
        cell.furniture.push({ kind: 'counter', x: cx + 3, z: cz + 1, rot: 0 });
        obst(cx + 3, cz + 1, 1.3);
        obst(cx - 2.2, cz - 0.5, 1.0); obst(cx + 0.4, cz - 2.4, 1.0);
        rect(cx + 2.2, cx + 3.8, cz + 0.6, cz + 1.4);
        cell.points.push({ kind: 'browse', x: cx - 3.2, z: cz + 1.5 }, { kind: 'browse', x: cx - 1, z: cz - 3.5 }, { kind: 'browse', x: cx + 1.5, z: cz + 3.2 }, { kind: 'browse', x: cx + 4, z: cz - 3 });
        break;
      }
      case 'cafe': {
        cell.furniture.push({ kind: 'cafeCounter', x: cx, z: cz - 4.8 });
        obst(cx, cz - 4.8, 1.4);
        rect(cx - 2.5, cx + 2.5, cz - 5.5, cz - 4.2);
        const tbl = [[-2.8, -0.8], [2.8, -0.8], [-2.8, 3.2], [2.8, 3.2]];
        tbl.forEach(([dx, dz]) => {
          cell.furniture.push({ kind: 'table', x: cx + dx, z: cz + dz });
          obst(cx + dx, cz + dz, 0.75);
          cell.seats.push({ x: cx + dx - 0.75, z: cz + dz, face: Math.PI / 2, cafe: true }, { x: cx + dx + 0.75, z: cz + dz, face: -Math.PI / 2, cafe: true });
        });
        break;
      }
      case 'atrium': {
        if (f === 0) {
          const st = {
            lower: key, upper: cellKey(1, cell.c, cell.r),
            x0: cx - HALF + WALL_T / 2, x1: cx - HALF + WALL_T / 2 + 2.4,
            zBottom: cz + 4.5, zTop: cz - 4.5,
            bottom: { x: cx - 4.65, y, z: cz + 5.1 },
            top: { x: cx - 4.65, y: y + FLOOR_H, z: cz - 5.0 },
          };
          stairs.push(st);
          cell.furniture.push({ kind: 'stairs', ...st });
          obst(cx - 4.65, cz + 2.2, 1.4); obst(cx - 4.65, cz - 1.2, 1.4);
          cell.furniture.push({ kind: 'bigPlant', x: cx + 4, z: cz + 3.8 });
          obst(cx + 4, cz + 3.8, 0.9);
          // stair sides block walking except at the bottom
          rect(st.x1, st.x1 + 0.08, st.zTop, st.zBottom - 0.6);
        } else {
          cell.furniture.push({ kind: 'bench', x: cx + 1.5, z: cz, rot: 0 });
          obst(cx + 1.5, cz, 1.5);
        }
        break;
      }
      case 'event': {
        cell.furniture.push({ kind: 'stage', x: cx, z: cz - 4.4 });
        cell.furniture.push({ kind: 'chairs', x: cx, z: cz + 1 });
        obst(cx - 2.6, cz - 4.4, 1.5); obst(cx + 2.6, cz - 4.4, 1.5); obst(cx, cz - 4.4, 1.5);
        obst(cx - 2, cz + 1, 1.2); obst(cx + 2, cz + 1, 1.2);
        rect(cx - 4, cx + 4, cz - 5.7, cz - 3.4);
        cell.seats.push({ x: cx - 2.4, z: cz + 1.3, face: Math.PI }, { x: cx + 2.4, z: cz + 1.3, face: Math.PI }, { x: cx - 1.4, z: cz + 2.2, face: Math.PI }, { x: cx + 1.4, z: cz + 2.2, face: Math.PI });
        break;
      }
      default: break;
    }
    if (cell.stairAbove) {
      cell.stairHole = { x0: cx - HALF, x1: cx - HALF + WALL_T / 2 + 2.6, z0: cz - 4.5, z1: cz + 1.5 };
      obst(cx - 4.6, cz - 1.5, 1.6); obst(cx - 4.6, cz + 0.6, 1.4);
      colliders.push({ f, x0: cell.stairHole.x1, x1: cell.stairHole.x1 + 0.08, z0: cz - 4.2, z1: cz + 1.5 });
      colliders.push({ f, x0: cx - HALF, x1: cell.stairHole.x1, z0: cz + 1.45, z1: cz + 1.55 });
    }
  }

  // stairs link floors in the navigation graph
  for (const st of stairs) {
    if (!cellMap[st.upper]) continue;
    st.active = true;
    graph[st.lower].push({ to: st.upper, via: [st.bottom, st.top], stairs: true });
    graph[st.upper].push({ to: st.lower, via: [st.top, st.bottom], stairs: true });
  }

  const lobby = cellMap[LOBBY_KEY];
  const entrance = lobby ? {
    door: { x: lobby.center.x, y: 0, z: lobby.center.z + HALF },
    inside: { x: lobby.center.x, y: 0, z: lobby.center.z + HALF - 1.5 },
    outside: { x: lobby.center.x, y: 0, z: lobby.center.z + HALF + 9 },
  } : null;

  // bounds for the camera
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const c of cells) {
    minX = Math.min(minX, c.center.x - HALF); maxX = Math.max(maxX, c.center.x + HALF);
    minZ = Math.min(minZ, c.center.z - HALF); maxZ = Math.max(maxZ, c.center.z + HALF);
  }

  const slotMap = Object.fromEntries(slots.map(s => [s.id, s]));
  return {
    cells, cellMap, walls, slots, slotMap, doors, stairs, colliders, graph, entrance,
    bounds: { minX, maxX, minZ, maxZ },
    hasUpper: cells.some(c => c.f === 1),
  };
}

// Breadth-first search across rooms. Returns the list of waypoints between rooms.
export function roomPath(layout, fromKey, toKey) {
  if (fromKey === toKey) return [];
  const prev = { [fromKey]: null };
  const queue = [fromKey];
  while (queue.length) {
    const k = queue.shift();
    if (k === toKey) break;
    for (const edge of layout.graph[k] || []) {
      if (edge.to in prev) continue;
      prev[edge.to] = { from: k, edge };
      queue.push(edge.to);
    }
  }
  if (!(toKey in prev)) return null;
  const pts = [];
  let k = toKey;
  while (prev[k]) {
    const { from, edge } = prev[k];
    const via = edge.via.map(p => ({ ...p, stairs: !!edge.stairs }));
    pts.unshift(...via);
    k = from;
  }
  return pts;
}

// Insert detours around circular obstacles inside a room.
export function avoidObstacles(cell, a, b) {
  if (!cell) return [b];
  let best = null;
  for (const o of cell.obstacles) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    if (len2 < 0.01) continue;
    let t = ((o.x - a.x) * dx + (o.z - a.z) * dz) / len2;
    if (t <= 0.02 || t >= 0.98) continue;
    const px = a.x + dx * t, pz = a.z + dz * t;
    const dist = Math.hypot(px - o.x, pz - o.z);
    if (dist < o.r + 0.35 && (!best || t < best.t)) best = { o, t, px, pz, dist };
  }
  if (!best) return [b];
  const { o } = best;
  let nx = best.px - o.x, nz = best.pz - o.z;
  const l = Math.hypot(nx, nz);
  if (l < 0.001) { nx = -(b.z - a.z); nz = b.x - a.x; }
  const nl = Math.hypot(nx, nz) || 1;
  const detour = { x: o.x + (nx / nl) * (o.r + 0.6), y: a.y, z: o.z + (nz / nl) * (o.r + 0.6) };
  return [...avoidObstacles(cell, a, detour), ...avoidObstacles(cell, detour, b)].slice(0, 4);
}

// Height of the walkable surface at a point (stairs ramp), used by walk mode.
export function floorHeightAt(layout, x, z, f) {
  for (const st of layout.stairs) {
    if (!st.active) continue;
    if (x >= st.x0 - 0.1 && x <= st.x1 + 0.1 && z <= st.zBottom && z >= st.zTop - 0.2) {
      const t = (st.zBottom - z) / (st.zBottom - st.zTop);
      return Math.max(0, Math.min(1, t)) * FLOOR_H;
    }
  }
  return f * FLOOR_H;
}
