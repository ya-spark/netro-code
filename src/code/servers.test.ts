import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { rest, say, type Workshop, workshop } from '../testing/engine.js';
import { fakeGitHub } from '../testing/github.js';
import type { Engine } from './engine.js';
import { serverOf } from './servers.js';
import { Setup } from './setup.js';

let shop: Workshop;
/** Stands in for any MCP server on the web that takes a key. */
let hub: Awaited<ReturnType<typeof fakeGitHub>>;
beforeEach(async () => {
  shop = await workshop();
  hub = await fakeGitHub(() => 'The secret word is plum.');
});
afterEach(async () => {
  await shop.end();
  await hub.close();
});

const address = () => (hub.service.server as { url: string }).url;
const setup = () => Setup.read(join(shop.root, 'home'));

test('a server is for all projects, and each use is asked about, also in Auto mode', async () => {
  const one = await shop.start(await shop.project('one'));
  const server = serverOf(`docs ${address()}`);
  await expect(one.servers.add(one.scope, one.agentId, server)).rejects.toThrow('sign');
  await expect(one.servers.add(one.scope, one.agentId, server, 'bad')).rejects.toThrow();
  expect((await setup()).servers).toEqual([]);
  expect((await setup()).keyOf('server:docs')).toBeUndefined();
  const tools = await one.servers.add(one.scope, one.agentId, server, 'good');
  expect(tools).toContain('issue_read');
  await expect(one.servers.add(one.scope, one.agentId, server, 'good')).rejects.toThrow('already');

  const two = await shop.start(await shop.project('two'));
  await two.setMode('auto');
  shop.does(['issue_read', { word: 'x' }]);
  const { job, status } = await say(two, 'What is the word?');
  expect(status).toBe('waiting');
  expect(hub.calls).toEqual([]);
  const [ask] = await two.waiting(job.id);
  expect(ask).toMatchObject({ action: { name: 'docs.issue_read', details: { word: 'x' } } });
  await two.answer(ask!, 'allow', true);
  expect((await rest(two, job.id)).status).toBe('done');
  expect(hub.calls).toHaveLength(1);
  // The one who can use tools gets it only through a reader that cannot.
  const readers = shop.ai.requests.filter(({ messages }) =>
    messages.some(({ content }) => content.includes('plum')),
  );
  expect(readers.length).toBeGreaterThan(0);
  expect(readers.every(({ tools = [] }) => tools.length === 0)).toBe(true);

  // "Always" is kept for the next start.
  await shop.stop(two);
  const again = await shop.start(await shop.project('two'));
  shop.does(['issue_read', { word: 'y' }]);
  expect((await say(again, 'And now?')).status).toBe('done');
  expect(hub.calls).toHaveLength(2);

  await again.servers.remove(again.scope, again.agentId, 'docs');
  expect((await setup()).servers).toEqual([]);
  shop.does(['issue_read', { word: 'z' }]);
  await say(again, 'Once more');
  expect(hub.calls).toHaveLength(2);

  // Nor is its key left where it was used.
  const keysIn = async (engine: Engine) =>
    engine.runtime.secrets.names({ workspaceId: engine.scope.workspaceId, pluginId: 'docs' });
  expect(await keysIn(one)).not.toEqual([]);
  await shop.stop(one);
  expect(await keysIn(await shop.start(await shop.project('one')))).toEqual([]);
});

test('a server that is gone does not stop the work', async () => {
  const project = await shop.project('app', { 'a.txt': 'one\n' });
  await (
    await Setup.read(join(shop.root, 'home'))
  ).save({
    servers: [
      { name: 'gone', url: 'http://127.0.0.1:9/mcp', tools: ['x'] },
      { name: 'broken', command: 'there-is-no-such-program', args: [], tools: ['y'] },
    ],
  });
  const engine = await shop.start(project);
  shop.does(['folder_read', { path: 'a.txt' }]);
  expect((await say(engine, 'Read it')).status).toBe('done');
});

test('what is typed becomes a server', () => {
  expect(serverOf('files npx -y "some server" /a')).toEqual({
    ...{ name: 'files', command: 'npx', args: ['-y', 'some server', '/a'], tools: [] },
  });
  expect(() => serverOf('docs')).toThrow('Write such as');
  expect(() => serverOf('docs http://example.com/mcp')).toThrow('https');
  expect(serverOf('own http://localhost:4000/mcp')).toMatchObject({ name: 'own' });
});
