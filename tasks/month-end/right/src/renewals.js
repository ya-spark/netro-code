import { addMonths } from './dates.js';

/** The next dates on which a subscription is renewed. */
export function renewals(start, count) {
  return Array.from({ length: count }, (_, at) => addMonths(start, at + 1));
}
