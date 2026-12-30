// Saves in the browser: { v, progress, run }. If the browser allows no storage, the game goes on without it and says so.
import { newProgress } from './tree.js';

const KEY = 'project-t';
export const VERSION = 1;

export class Save {
  // `newer`: called when another window has saved in the meantime. Its state counts, and this one saves no more.
  constructor({ storage, newer = () => {} } = {}) {
    this.newer = newer;
    this.n = 0;
    try {
      this.storage = storage ?? globalThis.localStorage;
      this.storage.setItem(`${KEY}-test`, '1');
      this.storage.removeItem(`${KEY}-test`);
      this.works = true;
    } catch {
      this.works = false;
    }
    this.progress = newProgress();
    this.run = null;
    this.#read();
  }

  #read() {
    if (!this.works) return;
    try {
      const all = JSON.parse(this.storage.getItem(KEY));
      if (!all || typeof all !== 'object') return;
      this.n = all.n ?? 0;
      // Lasting progress survives a new version of the save. A run from another version does not fit the rules any more.
      this.progress = { ...newProgress(), ...all.progress };
      if (!Array.isArray(this.progress.tree)) this.progress.tree = [];
      this.run = all.v === VERSION ? all.run : null;
    } catch {
      // A damaged save counts as none.
    }
  }

  // The number of the last save, whichever window made it.
  #stored() {
    try {
      return JSON.parse(this.storage.getItem(KEY))?.n ?? 0;
    } catch {
      return 0;
    }
  }

  write(changes = {}) {
    Object.assign(this, changes);
    if (!this.works || this.old) return false;
    try {
      if (this.#stored() > this.n) {
        this.old = true;
        this.newer();
        return false;
      }
      this.storage.setItem(KEY, JSON.stringify({ v: VERSION, n: ++this.n, progress: this.progress, run: this.run }));
      return true;
    } catch {
      return (this.works = false);
    }
  }

  reset() {
    this.write({ progress: newProgress(), run: null });
  }
}
