import { calc } from './invoice.js';
import { calc as shipping } from './shipping.js';

export function order(lines, weight) {
  return { goods: calc(lines), shipping: shipping(weight), all: calc(lines) + shipping(weight) };
}
