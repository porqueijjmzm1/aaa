// Game state creation, saving, loading and validation.
import { initMarket } from './economy.js';
import { LOBBY_KEY } from './layout.js';
import { RNG } from '../core/rng.js';

export const SAVE_KEY = 'museumTycoon.save.v1';
export const BACKUP_KEY = 'museumTycoon.save.backup';
export const SETTINGS_KEY = 'museumTycoon.settings.v1';
export const SAVE_VERSION = 1;

export function freshToday() {
  return { income: {}, expenses: {}, visitors: 0, sales: 0, bestRating: 0, premiumSales: 0, reviews: [] };
}

export function newGameState(opts = {}) {
  const seed = opts.seed ?? ((Math.random() * 4294967296) >>> 0);
  const rng = new RNG(seed);
  return {
    version: SAVE_VERSION,
    meta: {
      seed, created: Date.now(), lastSaved: 0, playTime: 0,
      museumName: opts.museumName || 'The Little Gallery', ownerName: opts.ownerName || 'You',
    },
    time: { day: 1, minutes: 9 * 60, speed: 1 },
    money: 2500,
    stats: {
      created: 0, reviews: 0, hung: 0, sales: 0, salesValue: 0, highestSale: 0, visitors: 0, ticketIncome: 0,
      ratings: {}, bestRatio: 0, refusals: 0, auctionSales: 0, auctionWins: 0, vipSales: 0, legendaryPainted: 0,
      bestDayVisitors: 0, yukiBest: 0, spentOnArt: 0,
    },
    today: freshToday(),
    ledger: [],
    daily: [],
    sales: [],
    artist: { xp: 0, fame: 0 },
    prestige: { points: 0, level: 1 },
    museum: {
      cells: { [LOBBY_KEY]: { type: 'lobby', built: 1 }, '0:2:1': { type: 'gallery', built: 1 } },
      upgrades: { lighting: 0, walls: 0, floors: 0, security: 0, climate: 0, marketing: 0, studio: 0, facade: 0, location: 0 },
      ticketPrice: 6,
      cleanliness: 100,
      autoDeal: 0,
    },
    paintings: {},
    nextId: 1,
    combos: {},
    sessionsUsed: 0,
    staff: [],
    candidates: { day: 0, list: [] },
    market: initMarket(rng),
    reviews: [],
    rating: 3.2,
    collectors: {},
    achievements: {},
    goals: { index: 0 },
    challenges: { day: 0, list: [] },
    exhibitions: [],
    auction: { consignments: [], lotsDay: 0, lots: [], heldDay: 0 },
    events: { log: [], pending: [], todayFlags: {} },
    flags: { tutorial: 0, won: false },
  };
}

// Fill in anything missing from older or partially corrupted saves.
export function migrate(raw) {
  const base = newGameState({ seed: raw?.meta?.seed });
  const merge = (dst, src) => {
    for (const k of Object.keys(dst)) {
      if (src[k] === undefined || src[k] === null) continue;
      if (typeof dst[k] === 'object' && !Array.isArray(dst[k]) && dst[k] !== null && typeof src[k] === 'object' && !Array.isArray(src[k])) {
        // maps keyed by ids are taken wholesale
        if (['paintings', 'cells', 'combos', 'collectors', 'achievements', 'ratings', 'supply', 'income', 'expenses'].includes(k)) dst[k] = src[k];
        else merge(dst[k], src[k]);
      } else {
        dst[k] = src[k];
      }
    }
    return dst;
  };
  const s = merge(base, raw || {});
  s.version = SAVE_VERSION;
  if (!s.museum.cells[LOBBY_KEY]) s.museum.cells[LOBBY_KEY] = { type: 'lobby', built: 1 };
  if (!Number.isFinite(s.money)) s.money = 0;
  if (!Number.isFinite(s.time.minutes)) s.time.minutes = 540;
  // paintings stuck in transient states go back to storage
  for (const p of Object.values(s.paintings)) {
    if (p.location === 'lot') p.location = 'storage';
    if (p.location === 'wall' && !p.slotId) p.location = 'storage';
    p.reviews = p.reviews || [];
    p.valueHistory = p.valueHistory || [];
  }
  return s;
}

export function serialize(state) {
  return JSON.stringify(state);
}

export function saveGame(state, storage = globalThis.localStorage) {
  try {
    state.meta.lastSaved = Date.now();
    const data = serialize(state);
    storage.setItem(SAVE_KEY, data);
    return { ok: true, bytes: data.length };
  } catch (err) {
    console.error('Save failed', err);
    return { ok: false, error: String(err && err.message || err) };
  }
}

export function loadGame(storage = globalThis.localStorage) {
  let raw;
  try { raw = storage.getItem(SAVE_KEY); } catch (e) { return { state: null, error: 'Storage unavailable' }; }
  if (!raw) return { state: null };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.meta) throw new Error('Invalid save structure');
    return { state: migrate(parsed) };
  } catch (err) {
    console.error('Corrupt save, backing up', err);
    try { storage.setItem(BACKUP_KEY, raw); } catch (e) { /* ignore */ }
    return { state: null, error: 'Your save file was damaged. A backup copy was kept and a new game was started.' };
  }
}

export function deleteSave(storage = globalThis.localStorage) {
  try { storage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
}

export function importSave(text) {
  const parsed = JSON.parse(text);
  if (!parsed || !parsed.meta || !parsed.museum) throw new Error('This file is not a Museum Tycoon save.');
  return migrate(parsed);
}

export const DEFAULT_SETTINGS = {
  quality: 'auto', master: 0.8, music: 0.5, sfx: 0.8, ambience: 0.6,
  invertPan: false, autoReport: false, showFps: false, cinematics: true,
};

export function loadSettings(storage = globalThis.localStorage) {
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    return { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) };
  } catch (e) { return { ...DEFAULT_SETTINGS }; }
}
export function saveSettings(settings, storage = globalThis.localStorage) {
  try { storage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
}
