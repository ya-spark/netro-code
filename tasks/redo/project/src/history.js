/** Remembers each state of a drawing. */
export class History {
  #past = [];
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

  change(next) {
    this.#past.push(this.#now);
    this.#now = next;
  }

  /** Goes back one change. Does nothing if there is none. */
  undo() {
    if (this.canUndo) this.#now = this.#past.pop();
    return this.#now;
  }
}
