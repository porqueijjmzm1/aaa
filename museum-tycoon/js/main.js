// Entry point: load or create a save, start the simulation, 3D world, audio and UI.
import { EventBus } from './core/eventbus.js';
import { Game } from './systems/game.js';
import { newGameState, loadGame, deleteSave, loadSettings } from './systems/state.js';
import { World } from './world/scene.js';
import { AudioEngine } from './audio/audio.js';
import { UI } from './ui/ui.js';
import * as Modals from './ui/modals.js';

const loading = document.getElementById('loading');
const progress = p => { const b = loading.querySelector('.lbar i'); if (b) b.style.width = `${p}%`; };
const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));

function fail(message) {
  progress(100);
  const box = document.createElement('div');
  box.className = 'err';
  box.innerHTML = message;
  loading.appendChild(box);
}

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGL2RenderingContext && c.getContext('webgl2')) || !!c.getContext('webgl');
  } catch (e) { return false; }
}

async function boot() {
  progress(8);
  if (!webglAvailable()) {
    fail('Your browser or device does not support WebGL, which this 3D game needs.<br>Try an up-to-date Chrome, Edge, Firefox or Safari, and make sure hardware acceleration is on.');
    return;
  }
  const settings = loadSettings();
  const { state: loaded, error } = loadGame();
  const state = loaded || newGameState();
  const isNew = !loaded;
  progress(25);
  // fonts are used by in-world signs; wait briefly but never block the game
  try { await Promise.race([document.fonts?.ready, new Promise(r => setTimeout(r, 1500))]); } catch (e) { /* ignore */ }
  await nextFrame();
  const bus = new EventBus();
  const game = new Game(state, bus, settings);
  progress(45);
  await nextFrame();
  const world = new World(document.getElementById('viewport'), game, settings, bus);
  world.rig.invertPan = !!settings.invertPan;
  progress(80);
  await nextFrame();
  const audio = new AudioEngine(settings);
  const ui = new UI({
    game, world, audio, settings, bus,
    onNewGame: () => { deleteSave(); window.__noSave = true; location.reload(); },
  });
  window.__mt = { game, world, ui, bus };
  progress(100);
  setTimeout(() => loading.classList.add('done'), 250);
  setTimeout(() => loading.remove(), 1200);

  if (error) ui.toast(error, 'warn');
  if (isNew || !state.flags.tutorial) Modals.welcome(ui);
  else ui.toast(`Welcome back to ${state.meta.museumName}!`, 'gold');

  let last = performance.now();
  let saveTimer = 0;
  let errors = 0;
  const frame = t => {
    const dt = Math.min(0.1, Math.max(0, (t - last) / 1000));
    last = t;
    try {
      game.tick(dt);
      world.update(dt);
      ui.update(dt);
      world.render();
    } catch (e) {
      errors++;
      console.error(e);
      if (errors === 1 || errors % 300 === 0) ui.toast('Something went wrong — the game recovered. (Details in the console.)', 'warn');
    }
    saveTimer += dt;
    if (saveTimer > 30) { saveTimer = 0; if (!window.__noSave) ui.save(true); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  const persist = () => { if (!window.__noSave) ui.save(true); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
  window.addEventListener('pagehide', persist);
  window.addEventListener('beforeunload', persist);
}

boot().catch(e => {
  console.error(e);
  fail(`The game failed to start: ${String(e && e.message || e)}<br>Please reload the page.`);
});
