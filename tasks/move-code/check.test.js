import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as app from './src/app.js';
import { submit } from './src/form.js';
import * as passwords from './src/passwords.js';

test('it is in its own file', () => {
  assert.deepEqual(Object.keys(app).sort(), ['signIn', 'signUp']);
  assert.equal(passwords.weakness('short1'), 'Use at least 8 signs.');
  assert.equal(typeof passwords.matches, 'function');
  assert.doesNotMatch(readFileSync('src/app.js', 'utf8'), /createHash|timingSafeEqual/);
});
test('it all still works', () => {
  assert.equal(submit('ada', 'nodigits'), 'Use at least one digit.');
  assert.equal(submit('ada', 'digits123'), 'Welcome, ada');
  assert.equal(app.signIn('ada', 'digits123'), true);
  assert.equal(app.signIn('ada', 'digits124'), false);
  assert.throws(() => app.signUp('ada', 'digits123'), /taken/);
});
