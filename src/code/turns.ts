/** Has things done one after another, in the order they were asked for. */
export class Turns {
  private last: Promise<unknown> = Promise.resolve();

  take<T>(work: () => Promise<T>): Promise<T> {
    const mine = this.last.catch(() => undefined).then(work);
    this.last = mine;
    return mine;
  }
}

/** Does something for each item, a few at a time. */
export async function each<T>(items: Iterable<T>, work: (item: T) => Promise<void>) {
  const rest = items[Symbol.iterator]();
  const worker = async () => {
    for (let next = rest.next(); !next.done; next = rest.next()) await work(next.value);
  };
  await Promise.all(Array.from({ length: 16 }, worker));
}
