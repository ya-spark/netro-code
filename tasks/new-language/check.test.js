import assert from 'node:assert/strict';
import { test } from 'node:test';
import { languages, text } from './src/texts.js';

test('French', () => {
  assert.equal(text('fr', 'welcome'), 'Bienvenue');
  assert.equal(text('fr', 'goodbye'), 'Au revoir');
  assert.equal(text('fr', 'help'), 'Ask at the desk');
  assert.deepEqual([...languages].sort(), ['de', 'en', 'fr']);
});
test('the others are as before', () => {
  assert.equal(text('de', 'help'), 'Fragen Sie am Empfang');
  assert.throws(() => text('xx', 'help'));
});
