import { rules } from './rules/index.js';

/** What a ticket costs, in cents. */
export function priceOf(ticket) {
  const found = rules.map((rule) => rule(ticket)).filter((price) => price !== undefined);
  return Math.min(ticket.price, ...found);
}
