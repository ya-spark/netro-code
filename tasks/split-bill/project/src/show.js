import { split } from './split.js';

const money = (cents) => (cents / 100).toFixed(2);

export function show(cents, people) {
  return Object.entries(split(cents, people))
    .map(([name, share]) => `${name}: ${money(share)}`)
    .join('\n');
}
