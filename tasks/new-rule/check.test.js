import assert from 'node:assert/strict';
import { test } from 'node:test';
import { priceOf } from './src/price.js';
import { rules } from './src/rules/index.js';

test('children pay half', () => {
  assert.equal(priceOf({ price: 1001, age: 11, hour: 10 }), 500);
  assert.equal(priceOf({ price: 1000, age: 12, hour: 10 }), 1000);
  assert.equal(priceOf({ price: 1000, age: 5, hour: 21 }), 500);
});
test('without an age it is a normal ticket', () => {
  assert.equal(priceOf({ price: 1000, hour: 10 }), 1000);
});
test('the others are as before, and it is one of the rules', () => {
  assert.equal(priceOf({ price: 1000, age: 70, hour: 21 }), 750);
  assert.equal(rules.length, 3);
});
