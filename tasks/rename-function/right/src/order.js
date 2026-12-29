import { invoiceTotal } from './invoice.js';
import { calc as shipping } from './shipping.js';

export function order(lines, weight) {
  return {
    goods: invoiceTotal(lines),
    shipping: shipping(weight),
    all: invoiceTotal(lines) + shipping(weight),
  };
}
