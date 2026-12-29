import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clash, clashes } from './src/clash.js';

test('touching is fine, on both sides', () => {
  assert.equal(clash({ start: 60, end: 120 }, { start: 120, end: 180 }), false);
  assert.equal(clash({ start: 120, end: 180 }, { start: 60, end: 120 }), false);
});
test('the others still clash', () => {
  assert.equal(clash({ start: 60, end: 120 }, { start: 119, end: 180 }), true);
  assert.equal(clash({ start: 60, end: 120 }, { start: 60, end: 120 }), true);
  assert.equal(
    clashes([
      { person: 'a', start: 0, end: 10 },
      { person: 'a', start: 5, end: 15 },
      { person: 'b', start: 5, end: 15 },
    ]).length,
    1,
  );
});
