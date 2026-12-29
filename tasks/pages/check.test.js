import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listMembers } from './src/members.js';
import { screen } from './src/screen.js';

const all = Array.from({ length: 45 }, (_, n) => ({
  name: `M${String(n).padStart(2, '0')}`,
  active: n !== 0,
}));
test('pages', () => {
  const first = listMembers(all);
  assert.equal(first.members.length, 20);
  assert.equal(first.members[0].name, 'M01');
  assert.deepEqual([first.page, first.pages], [1, 3]);
  const last = listMembers(all, { active: false, page: 5, size: 10 });
  assert.deepEqual(
    last.members.map(({ name }) => name),
    ['M40', 'M41', 'M42', 'M43', 'M44'],
  );
  assert.equal(last.pages, 5);
});
test('nobody', () => assert.deepEqual(listMembers([]), { members: [], page: 1, pages: 1 }));
test('the screen still works', () => {
  assert.match(screen([{ name: 'Ada', active: true }]), /^Our members\n- Ada$/);
});
