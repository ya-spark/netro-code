import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { exportRows } from './src/export.js';
import { nightly } from './src/nightly.js';

const rows = [{ name: 'Ada', age: 36 }];
test('the new format is all there is', () => {
  assert.equal(exportRows(rows), 'name;age\nAda;36');
  assert.equal(exportRows(rows, { header: false }), 'Ada;36');
  assert.equal(nightly(rows), 'Ada;36');
});
test('nothing is left of the old one', () => {
  assert.equal(existsSync('src/format-legacy.js'), false);
  for (const name of readdirSync('src')) {
    assert.doesNotMatch(readFileSync(`src/${name}`, 'utf8'), /legacy/i);
  }
});
