import assert from 'node:assert/strict';
import { test } from 'node:test';
import { History } from './src/history.js';

test('redo goes forward again, in order', () => {
  const history = new History('a');
  history.change('b');
  history.change('c');
  assert.equal(history.canRedo, false);
  history.undo();
  history.undo();
  assert.equal(history.now, 'a');
  assert.equal(history.canRedo, true);
  assert.equal(history.redo(), 'b');
  assert.equal(history.redo(), 'c');
  assert.equal(history.canRedo, false);
  assert.equal(history.redo(), 'c');
  assert.equal(history.undo(), 'b');
});
test('a new change ends it', () => {
  const history = new History(1);
  history.change(2);
  history.undo();
  history.change(3);
  assert.equal(history.canRedo, false);
  assert.equal(history.redo(), 3);
  assert.equal(history.undo(), 1);
});
