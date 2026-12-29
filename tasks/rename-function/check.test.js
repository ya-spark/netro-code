import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as invoice from './src/invoice.js';
import { order } from './src/order.js';
import { report } from './src/report.js';
import * as shipping from './src/shipping.js';

const lines = [{ price: 5, count: 2 }];
test('the new name works, and the old one is gone', () => {
  assert.equal(invoice.invoiceTotal(lines), 10);
  assert.equal(invoice.calc, undefined);
  assert.equal(invoice.isFree(lines), false);
});
test('the other one keeps its name', () => {
  assert.equal(shipping.calc(11), 900);
  assert.equal(shipping.invoiceTotal, undefined);
});
test('what uses them still works, and the README is right', () => {
  assert.deepEqual(order(lines, 1), { goods: 10, shipping: 400, all: 410 });
  assert.deepEqual(report([lines]), [10]);
  const text = readFileSync('README.md', 'utf8');
  assert.match(text, /invoiceTotal\(lines\)/);
  assert.match(text, /calc\(weight\)/);
});
