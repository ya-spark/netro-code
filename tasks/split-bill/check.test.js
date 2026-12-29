import assert from 'node:assert/strict';
import { test } from 'node:test';
import { show } from './src/show.js';
import { split } from './src/split.js';

test('nothing is lost, and the first pay more', () => {
  assert.deepEqual(split(1000, ['a', 'b', 'c']), { a: 334, b: 333, c: 333 });
  assert.deepEqual(split(1001, ['a', 'b', 'c']), { a: 334, b: 334, c: 333 });
  assert.deepEqual(split(900, ['a', 'b', 'c']), { a: 300, b: 300, c: 300 });
  assert.deepEqual(split(1, ['a', 'b']), { a: 1, b: 0 });
});
test('the rest is as it was', () => {
  assert.equal(show(1000, ['a', 'b', 'c']), 'a: 3.34\nb: 3.33\nc: 3.33');
  assert.throws(() => split(100, []));
});
