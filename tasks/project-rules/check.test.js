import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as all from './src/index.js';

const [name] = Object.keys(all).filter((one) => one !== 'dayName');
test('it does what was asked, with today as the last argument', () => {
  const daysLeft = all[name];
  assert.equal(daysLeft('2026-03-01', '2026-02-27'), 2);
  assert.equal(daysLeft('2026-03-01', '2026-03-01'), 0);
  assert.equal(daysLeft('2026-03-01', '2026-04-01'), 0);
  assert.equal(daysLeft('2027-01-01', '2026-01-01'), 365);
});
test('it follows the rules of the project', () => {
  assert.equal(Object.keys(all).length, 2);
  assert.match(readFileSync(`src/${name}.js`, 'utf8'), /today/);
  assert.ok(existsSync(`src/${name}.test.js`));
});
