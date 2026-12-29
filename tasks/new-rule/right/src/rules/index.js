import { child } from './child.js';
import { evening } from './evening.js';
import { senior } from './senior.js';

/** Every rule. Each gives a price in cents, or undefined if it is not for this ticket. */
export const rules = [child, evening, senior];
