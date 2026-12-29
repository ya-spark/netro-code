import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaults } from './src/defaults.js';
import { settings } from './src/settings.js';

const before = structuredClone(defaults);
test('what was not set is kept, however deep', () => {
  const { mail, name } = settings({ mail: { port: 465, retry: { times: 1 } } });
  assert.deepEqual(mail, { host: 'localhost', port: 465, retry: { times: 1, wait: 10 } });
  assert.equal(name, 'My site');
});
test('lists are taken as a whole, and new names are kept', () => {
  assert.deepEqual(settings({ languages: ['fr'] }).languages, ['fr']);
  assert.deepEqual(settings({ extra: { a: 1 } }).extra, { a: 1 });
});
test('the defaults stay', () => {
  settings({ mail: { port: 1, retry: { wait: 0 } } });
  assert.deepEqual(defaults, before);
  assert.deepEqual(settings(), before);
});
