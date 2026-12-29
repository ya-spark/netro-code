import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renewals } from './src/renewals.js';

test('short months give their last day, and the 31st comes back', () => {
  assert.deepEqual(renewals('2026-01-31', 4), [
    '2026-02-28',
    '2026-03-31',
    '2026-04-30',
    '2026-05-31',
  ]);
  assert.deepEqual(renewals('2028-01-30', 2), ['2028-02-29', '2028-03-30']);
});
test('other days are as before, also over a new year', () => {
  assert.deepEqual(renewals('2026-11-15', 3), ['2026-12-15', '2027-01-15', '2027-02-15']);
});
