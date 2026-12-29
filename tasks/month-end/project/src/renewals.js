import { addMonths } from './dates.js';

/** The next dates on which a subscription is renewed. */
export function renewals(start, count) {
  const dates = [];
  let date = start;
  for (let at = 0; at < count; at++) {
    date = addMonths(date, 1);
    dates.push(date);
  }
  return dates;
}
