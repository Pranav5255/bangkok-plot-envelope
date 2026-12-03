// Undo/redo history for plot edits (D-B21). Pure: no map, no DOM. Holds snapshots the caller defines.

export const HISTORY_CAP = 50;

export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  constructor(private cap = HISTORY_CAP) {}

  /** Records `before`, the state that an edit is about to replace. A new edit drops the redo branch. */
  push(before: T) {
    this.past.push(before);
    if (this.past.length > this.cap) this.past.shift();
    this.future = [];
  }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  /** Steps back: remembers `current` for redo and returns the earlier state (undefined when none). */
  undo(current: T): T | undefined {
    const prev = this.past.pop();
    if (prev === undefined) return undefined;
    this.future.push(current);
    return prev;
  }
  /** Steps forward: remembers `current` for undo and returns the later state (undefined when none). */
  redo(current: T): T | undefined {
    const next = this.future.pop();
    if (next === undefined) return undefined;
    this.past.push(current);
    return next;
  }
  /** Drops the redo branch only (the drawing moved on). */
  clearRedo() { this.future = []; }
  /** A fresh plot (example, redraw, URL) starts a fresh history. */
  reset() { this.past = []; this.future = []; }
}
