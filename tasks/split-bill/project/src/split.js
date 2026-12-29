/** Splits an amount in cents between people. Gives the cents of each, by name. */
export function split(cents, people) {
  if (people.length === 0) throw new Error('Nobody is there to pay.');
  const each = Math.floor(cents / people.length);
  return Object.fromEntries(people.map((name) => [name, each]));
}
