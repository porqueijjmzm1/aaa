// Tiny publish/subscribe hub that connects the simulation, 3D world, audio and UI.
export class EventBus {
  constructor() { this.handlers = new Map(); }
  on(evt, fn) {
    if (!this.handlers.has(evt)) this.handlers.set(evt, new Set());
    this.handlers.get(evt).add(fn);
    return () => this.off(evt, fn);
  }
  off(evt, fn) { this.handlers.get(evt)?.delete(fn); }
  emit(evt, data) {
    const set = this.handlers.get(evt);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(data); } catch (err) { console.error(`[event:${evt}]`, err); }
    }
  }
}
