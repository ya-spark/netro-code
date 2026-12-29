import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summary } from './summary.js';

test('the middle and the newest', () => {
  assert.deepEqual(summary([5, 9, 1]), { middle: 5, newest: 1 });
});
