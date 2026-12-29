import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';

writeFileSync('check-spent.txt', 'food 10\ntravel 3\nfood 2.50\nrent 700\n');
const run = (...words) =>
  execFileSync(process.execPath, ['bin/spend.js', ...words], { encoding: 'utf8' });

test('with the flag, on either side of the file', () => {
  const wanted = { food: 12.5, travel: 3, rent: 700 };
  assert.deepEqual(JSON.parse(run('check-spent.txt', '--json')), wanted);
  assert.deepEqual(JSON.parse(run('--json', 'check-spent.txt')), wanted);
});
test('without it, as before', () => {
  assert.equal(
    run('check-spent.txt', '--sort'),
    'What you spent\nrent      700.00\nfood      12.50\ntravel    3.00\n',
  );
});
test('it is in the README', () => {
  assert.match(readFileSync('README.md', 'utf8'), /--json/);
});
