import { median } from './median.js';

/** The middle, and the newest number, which is the last one. */
export function summary(numbers) {
  return { middle: median(numbers), newest: numbers.at(-1) };
}
