import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sendAll } from './src/send-all.js';
import { sendOne } from './src/send.js';

const later = () => new Promise((done) => setTimeout(done, 5));
function server(refuse) {
  const tries = {};
  return {
    tries,
    async post({ id }) {
      tries[id] = (tries[id] ?? 0) + 1;
      await later();
      if (refuse(id, tries[id])) throw new Error('Refused');
      return `sent ${id}`;
    },
  };
}
test('those that failed are given back, and the others are sent', async () => {
  const post = server((id) => id === 2);
  assert.deepEqual(await sendAll(post, [{ id: 1 }, { id: 2 }, { id: 3 }]), [2]);
  assert.equal(post.tries[1], 1);
  assert.equal(post.tries[3], 1);
});
test('it tries three times', async () => {
  const post = server((id, tries) => tries < 3);
  assert.equal(await sendOne(post, { id: 1 }), 'sent 1');
  assert.deepEqual(
    await sendAll(
      server((id, tries) => tries < 3),
      [{ id: 1 }],
    ),
    [],
  );
});
