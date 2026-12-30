import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  client,
  type ClientContext,
  methods,
  type RequestPermissionRequest,
  type SessionUpdate,
} from '@agentclientprotocol/sdk';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { read, type Workshop, workshop } from '../testing/engine.js';
import { AcpServer } from './acp.js';
import type { Project } from './project.js';

let shop: Workshop;
let server: AcpServer;
let needsSetup: boolean;
beforeEach(async () => {
  shop = await workshop();
  needsSetup = false;
  server = new AcpServer({
    home: join(shop.root, 'home'),
    version: '1.0.0',
    open: async (project) => ({ engine: await shop.start(project), needsSetup }),
  });
});
afterEach(async () => {
  await server.close();
  await shop.end();
});

/** An editor that answers questions with the option of this name. */
async function editor<T>(
  answers: (asked: RequestPermissionRequest) => string | undefined,
  work: (context: ClientContext, seen: SessionUpdate[]) => Promise<T>,
) {
  const seen: SessionUpdate[] = [];
  const asked: RequestPermissionRequest[] = [];
  const app = client({ name: 'editor' })
    .onNotification(methods.client.session.update, ({ params }) => void seen.push(params.update))
    .onRequest(methods.client.session.requestPermission, ({ params }) => {
      asked.push(params);
      const name = answers(params);
      const option = params.options.find((one) => one.name.startsWith(name ?? '-'));
      return {
        outcome: option
          ? { outcome: 'selected', optionId: option.optionId }
          : { outcome: 'cancelled' },
      };
    });
  const result = await app.connectWith(server.app, async (context) => {
    await context.request(methods.agent.initialize, { protocolVersion: 1 });
    return work(context, seen);
  });
  return { result, seen, asked };
}
const begin = (context: ClientContext, { root }: Project) =>
  context.request(methods.agent.session.new, { cwd: root, mcpServers: [] });
const prompt = (context: ClientContext, sessionId: string, text: string) =>
  context.request(methods.agent.session.prompt, { sessionId, prompt: [{ type: 'text', text }] });
const said = (seen: SessionUpdate[]) =>
  seen
    .flatMap((one) =>
      one.sessionUpdate === 'agent_message_chunk' && one.content.type === 'text'
        ? [one.content.text]
        : [],
    )
    .join('');

test('a change is asked about with its diff, and shown as a step', async () => {
  const project = await shop.project('app', { 'a.txt': 'one\n' });
  shop.does(
    ['folder_edit', { path: 'a.txt', old: 'one', new: 'two' }],
    ['folder_edit', { path: 'a.txt', old: 'two', new: 'three' }],
  );
  let count = 0;
  const { result, seen, asked } = await editor(
    () => (count++ === 0 ? 'Allow once' : 'Deny once'),
    async (context) => {
      const { sessionId, modes, configOptions } = await begin(context, project);
      expect(modes?.currentModeId).toBe('ask');
      expect(configOptions?.map(({ id }) => id)).toEqual(['mode', 'model']);
      return prompt(context, sessionId, 'Go');
    },
  );
  expect(result).toEqual({ stopReason: 'end_turn' });
  expect(asked[0]!.toolCall.content).toEqual([
    { type: 'diff', path: join(project.root, 'a.txt'), oldText: 'one\n', newText: 'two\n' },
  ]);
  expect(await read(project, 'a.txt')).toBe('two\n');
  const steps = seen.filter((one) => one.sessionUpdate === 'tool_call');
  expect(steps.map(({ kind, title }) => `${kind} ${title}`)).toEqual([
    'edit Changing a.txt',
    'edit Changing a.txt',
  ]);
  // The question is about the step that is shown.
  expect(asked.map(({ toolCall }) => toolCall.toolCallId)).toEqual(
    steps.map(({ toolCallId }) => toolCallId),
  );
  const last = seen.flatMap((one) =>
    one.sessionUpdate === 'tool_call_update' && one.status ? [one.status] : [],
  );
  expect(last).toEqual(['completed', 'failed']);
  expect(said(seen)).toBe('Done.');
});

test('each chat has a mode of its own, and Auto shows what it changed', async () => {
  const project = await shop.project('app', { 'a.txt': 'one\n' });
  const { seen, asked } = await editor(
    () => 'Deny once',
    async (context) => {
      const [one, other] = [await begin(context, project), await begin(context, project)];
      await context.request(methods.agent.session.setMode, {
        ...{ sessionId: one.sessionId, modeId: 'auto' },
      });
      shop.does(['folder_edit', { path: 'a.txt', old: 'one', new: 'two' }]);
      await prompt(context, one.sessionId, 'Go');
      shop.does(['folder_edit', { path: 'a.txt', old: 'two', new: 'three' }]);
      await prompt(context, other.sessionId, 'Go');
    },
  );
  expect(asked).toHaveLength(1);
  expect(await read(project, 'a.txt')).toBe('two\n');
  expect(seen).toContainEqual(
    expect.objectContaining({
      sessionUpdate: 'tool_call_update',
      content: [
        { type: 'diff', path: join(project.root, 'a.txt'), oldText: 'one\n', newText: 'two\n' },
      ],
    }),
  );
  expect(said(seen)).toContain('It changed 1 file.');
});

test('a chat is listed and opened again, with what was said and done', async () => {
  const project = await shop.project('app', { 'a.txt': 'one\n' });
  shop.does(['folder_read', { path: 'a.txt' }]);
  await editor(
    () => undefined,
    async (context) => {
      await begin(context, project);
      const { sessionId } = await begin(context, project);
      await prompt(context, sessionId, 'Read it');
    },
  );
  const { result, seen } = await editor(
    () => undefined,
    async (context) => {
      const { sessions } = await context.request(methods.agent.session.list, { cwd: project.root });
      await context.request(methods.agent.session.load, {
        ...{ sessionId: sessions[0]!.sessionId, cwd: project.root, mcpServers: [] },
      });
      await expect(
        context.request(methods.agent.session.load, {
          ...{ sessionId: 'x', cwd: project.root, mcpServers: [] },
        }),
      ).rejects.toThrow();
      return sessions;
    },
  );
  expect(result.map(({ title }) => title)).toEqual(['Read it']);
  const kinds = seen.map(({ sessionUpdate }) => sessionUpdate);
  expect(kinds.filter((kind) => kind !== 'available_commands_update')).toEqual([
    ...['user_message_chunk', 'tool_call', 'agent_message_chunk', 'usage_update'],
  ]);
});

test('cancelling stops the work, and allows nothing', async () => {
  const project = await shop.project('app', { 'a.txt': 'one\n' });
  shop.does(['folder_edit', { path: 'a.txt', old: 'one', new: 'two' }]);
  const { result } = await editor(
    () => undefined,
    async (context) => {
      const { sessionId } = await begin(context, project);
      const first = await prompt(context, sessionId, 'Go');
      // Also while the model is thinking.
      let asked = () => {};
      const waits = new Promise<void>((done) => (asked = done));
      shop.says(async () => {
        asked();
        await new Promise((done) => setTimeout(done, 1000));
        return { text: 'Too late.' };
      });
      const second = prompt(context, sessionId, 'Go');
      await waits;
      await context.notify(methods.agent.session.cancel, { sessionId });
      return [first, await second];
    },
  );
  expect(result).toEqual([{ stopReason: 'cancelled' }, { stopReason: 'cancelled' }]);
  expect(await read(project, 'a.txt')).toBe('one\n');
});

test('commands of the terminal work, with the questions of the editor', async () => {
  const project = await shop.project('app', { 'a.txt': 'one\n' });
  const { seen, asked } = await editor(
    ({ toolCall }) => (toolCall.title?.startsWith('Keep') ? 'Put back' : 'Allow once'),
    async (context) => {
      const { sessionId } = await begin(context, project);
      shop.does(['folder_edit', { path: 'a.txt', old: 'one', new: 'two' }]);
      await prompt(context, sessionId, 'Go');
      expect(await read(project, 'a.txt')).toBe('two\n');
      await prompt(context, sessionId, '/review');
      await prompt(context, sessionId, '/model');
      await prompt(context, sessionId, '/usage');
    },
  );
  expect(asked.at(-1)!.toolCall.title).toBe('Keep a.txt?');
  expect(await read(project, 'a.txt')).toBe('one\n');
  expect(said(seen)).toContain('There is no /model here.');
  expect(said(seen)).toMatch(/This chat +\d+ tokens in, \d+ out, \$0\.00/);
  // The pretend AI model says that it read 5 tokens each time.
  const used = seen.filter((one) => one.sessionUpdate === 'usage_update').at(-1);
  expect(used).toMatchObject({ used: 5, size: 32_768, cost: { amount: 0, currency: 'USD' } });
  expect(used?._meta?.['netro.used']).toMatchObject({
    text: expect.stringMatching(/^\d+ tokens in/),
  });
});

test('it asks before it works in a new folder, and says when there is no AI model', async () => {
  const project = await shop.project('app', { 'AGENTS.md': 'Say hello.\n' });
  await rm(join(project.data, 'project.json'));
  const { seen, asked } = await editor(
    () => 'No',
    async (context) => {
      const { sessionId } = await begin(context, project);
      await prompt(context, sessionId, 'Go');
    },
  );
  expect(asked[0]!.toolCall.title).toContain('Do you trust what is in');
  expect(shop.ai.requests).toEqual([]);
  expect(said(seen)).toContain('only in folders that you trust');
  await server.close();
  needsSetup = true;
  await editor(
    () => undefined,
    async (context) => {
      await expect(begin(context, project)).rejects.toMatchObject({ code: -32000 });
    },
  );
});
