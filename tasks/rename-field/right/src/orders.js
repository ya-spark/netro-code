import { readFileSync } from 'node:fs';

export function orders(year) {
  return JSON.parse(readFileSync(new URL(`../data/${year}.json`, import.meta.url), 'utf8'));
}

export const count = (year) => orders(year).reduce((sum, { quantity }) => sum + quantity, 0);
