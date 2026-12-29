import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrongWith } from './src/check.js';
import { label } from './src/label.js';
import { count, orders } from './src/orders.js';

test('the data', () => {
  assert.deepEqual(orders(2025), [
    { item: 'Cup', quantity: 3 },
    { item: 'Plate', quantity: 1 },
  ]);
  assert.deepEqual([count(2025), count(2026)], [4, 18]);
});
test('the code', () => {
  assert.equal(label({ item: 'Cup', quantity: 2 }), '2 x Cup');
  assert.equal(label({ item: 'Cup', quantity: 1 }), 'Cup');
  assert.equal(wrongWith({ item: 'Cup', quantity: 2 }), undefined);
  assert.equal(wrongWith({ item: 'Cup', qty: 2 }), 'It has no quantity.');
});
