import assert from 'node:assert/strict';
import { test } from 'node:test';
import { daysLeft } from './index.js';

test('days left', () => assert.equal(daysLeft('2026-03-01', '2026-02-27'), 2));
