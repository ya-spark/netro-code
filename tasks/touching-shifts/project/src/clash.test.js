import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clash } from './clash.js';

test('shifts at the same time clash', () => {
  assert.equal(clash({ start: 60, end: 120 }, { start: 90, end: 150 }), true);
});
