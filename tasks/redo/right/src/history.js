/** Remembers each state of a drawing. */
export class History {
  #past = [];
  #future = [];
  #now;

  constructor(first) {
    this.#now = first;
  }

  get now() {
    return this.#now;
  }

  get canUndo() {
    return this.#past.length > 0;
  }

  get canRedo() {
    return this.#future.length > 0;
  }

  change(next) {
    this.#past.push(this.#now);
    this.#future = [];
    this.#now = next;
  }

  /** Goes back one change. Does nothing if there is none. */
  undo() {
    if (this.canUndo) {
      this.#future.push(this.#now);
      this.#now = this.#past.pop();
    }
    return this.#now;
  }

  /** Does again what was undone last. Does nothing if there is nothing. */
  redo() {
    if (this.canRedo) {
      this.#past.push(this.#now);
      this.#now = this.#future.pop();
    }
    return this.#now;
  }
}
