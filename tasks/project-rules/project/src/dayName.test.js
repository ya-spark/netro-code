import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayName } from './index.js';

test('the name of a day', () => assert.equal(dayName('2026-03-01'), 'Sunday'));
