// Saves in the browser: { v, progress, run }. If the browser allows no storage, the game goes on without it and says so.
import { newProgress } from './tree.js';

const KEY = 'project-t';
export const VERSION = 1;

export class Save {
  constructor(storage) {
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
      // Lasting progress survives a new version of the save. A run from another version does not fit the rules any more.
      this.progress = { ...newProgress(), ...all.progress };
      this.run = all.v === VERSION ? all.run : null;
    } catch {
      // A damaged save counts as none.
    }
  }

  write(changes = {}) {
    Object.assign(this, changes);
    if (!this.works) return false;
    try {
      this.storage.setItem(KEY, JSON.stringify({ v: VERSION, progress: this.progress, run: this.run }));
      return true;
    } catch {
      return (this.works = false);
    }
  }

  reset() {
    this.write({ progress: newProgress(), run: null });
  }
}
