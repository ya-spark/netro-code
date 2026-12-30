import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type FakeReply, fakeOllama } from '../../../src/testing/fake-ollama.js';
import type { Change, Item, Shown } from './chat.js';
import { Talk } from './talk.js';

// The real program, as the extension starts it, with a pretend AI model.
const program =
  process.env['NETRO_PROGRAM'] || fileURLToPath(new URL('../../../bin/netro.js', import.meta.url));
const model = { NETRO_CODE_MODEL: 'ollama/fake' };
let home: string;
let work: string;
let ai: Awaited<ReturnType<typeof fakeOllama>>;
let replies: FakeReply[];
let asked: Change[][];
let talks: Talk[];

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'netro-code-'));
  work = await mkdtemp(join(tmpdir(), 'netro-work-'));
  [replies, asked, talks] = [[], [], []];
  ai = await fakeOllama(() => replies.shift() ?? { text: 'It is done.' });
});
afterEach(async () => {
  for (const one of talks) await one.close();
  await ai.close();
  // The program ends by itself a moment later.
  for (const folder of [home, work])
    await rm(folder, { recursive: true, maxRetries: 20, retryDelay: 200 });
});

function talk(more: Record<string, string> = model, args = [program]): Talk {
  const env = { NETRO_CODE_HOME: home, OLLAMA_HOST: ai.address, ...none, ...more };
  const made = new Talk({
    ...{ command: process.execPath, args, folder: work, env },
    onShown: () => undefined,
    onQuestion: (changes) => asked.push(changes),
    onAnswered: () => undefined,
  });
  talks.push(made);
  return made;
}
const none = {
  ANTHROPIC_API_KEY: '',
  OPENAI_API_KEY: '',
  GEMINI_API_KEY: '',
  AWS_BEARER_TOKEN_BEDROCK: '',
};

const last = ({ items }: Shown): Item => items.at(-1)!;
async function question(one: Talk) {
  return vi.waitFor(
    () => {
      const item = last(one.shown);
      if (item?.type !== 'question' || item.answer !== undefined) throw new Error('No question');
      return item;
    },
    { timeout: 20_000, interval: 20 },
  );
}
async function answer(one: Talk, name: string) {
  const { question: at, options } = await question(one);
  one.answer(at, options.find((option) => option.name.startsWith(name))!.id);
}
const edit = (old: string, now: string): FakeReply => ({
  use: [{ name: 'folder_edit', input: { path: 'a.txt', old, new: now } }],
});

test('a change waits for a yes, and can be looked at', async () => {
  await writeFile(join(work, 'a.txt'), 'one\n');
  replies = [edit('one', 'two'), edit('two', 'three'), { text: 'It is **done**.' }];
  const one = talk();
  await one.newChat();
  expect(one.shown.choices.map(({ id, now }) => [id, now])).toEqual([
    ['mode', 'ask'],
    ['model', 'ollama/fake'],
  ]);
  one.attach({ name: 'a.txt, line 1', uri: `${pathToFileURL(join(work, 'a.txt'))}#L1` });
  const sent = one.send('Make it two');
  await answer(one, 'Yes, work in it');

  expect(await question(one)).toMatchObject({ changes: 1 });
  const change = { path: join(work, 'a.txt'), before: 'one\n', after: 'two\n' };
  expect(asked.at(-1)).toMatchObject([{ before: 'one\n', after: 'two\n' }]);
  expect(await readFile(change.path, 'utf8')).toBe('one\n');
  await answer(one, 'Allow once');
  await answer(one, 'Deny once');
  await sent;

  expect(await readFile(change.path, 'utf8')).toBe('two\n');
  const { items, busy, commands } = one.shown;
  expect(busy).toBe(false);
  expect(items[0]).toEqual({ type: 'user', text: 'Make it two\na.txt, line 1' });
  expect(last(one.shown)).toEqual({ type: 'answer', text: 'It is **done**.' });
  const done = items.findIndex((item) => item.type === 'step' && item.state === 'done');
  expect(one.changesOf(done)).toMatchObject([{ before: 'one\n', after: 'two\n' }]);
  expect(commands.map(({ name }) => name)).toContain('undo');
  expect(ai.requests[0]!.messages.at(-1)!.content).toMatch(/This is about .*a\.txt, lines 1 to 1/);
  await vi.waitFor(() => expect(one.shown.used).toMatch(/^\d+ tokens in, \d+ out, \$0\.00$/), {
    timeout: 10_000,
  });
  const { spent, now } = await one.usage();
  expect(spent.length).toBeGreaterThanOrEqual(3);
  expect(spent[0]).toMatchObject({ model: 'ollama/fake', chatId: now, input: 5, cost: 0 });
  expect(Date.parse(spent[0]!.at)).toBeGreaterThan(Date.now() - 60_000);
});

test('stopping allows nothing, and the next message works', async () => {
  await writeFile(join(work, 'a.txt'), 'one\n');
  replies = [edit('one', 'two')];
  const one = talk();
  await one.newChat();
  const sent = one.send('Make it two');
  await answer(one, 'Yes, work in it');
  await question(one);
  await one.stop();
  await sent;
  expect(await readFile(join(work, 'a.txt'), 'utf8')).toBe('one\n');
  expect(last(one.shown)).toEqual({ type: 'note', text: 'Stopped.' });
  await one.send('Go on');
  expect(last(one.shown)).toEqual({ type: 'answer', text: 'It is done.' });
});

test('an earlier chat can be opened again, also after the program has ended', async () => {
  const one = talk();
  await one.newChat();
  const sent = one.send('What is this?');
  await answer(one, 'Yes, work in it');
  await sent;
  await one.newChat();
  expect(one.shown.items).toEqual([]);
  await one.close();

  const two = talk();
  await vi.waitFor(async () => expect(await two.earlier()).toHaveLength(1), { timeout: 20_000 });
  const [chat] = await two.earlier();
  await two.openChat(chat!.sessionId);
  expect(two.shown.items).toEqual([
    { type: 'user', text: 'What is this?' },
    { type: 'answer', text: 'It is done.' },
  ]);
  await two.choose('mode', 'plan');
  expect(two.shown.choices[0]).toMatchObject({ id: 'mode', now: 'plan' });
});

test('it says what is missing', async () => {
  const unset = talk({});
  await unset.newChat();
  expect(unset.shown).toMatchObject({ needsSetup: true, items: [] });

  const wrong = talk(model, [join(work, 'nothing.js')]);
  await wrong.newChat();
  expect(last(wrong.shown)).toMatchObject({ type: 'problem' });

  const missing = new Talk({
    ...{ command: join(work, 'no-netro.exe'), folder: work },
    ...{ onShown: () => undefined, onQuestion: () => undefined, onAnswered: () => undefined },
  });
  await missing.newChat();
  expect(last(missing.shown)).toMatchObject({
    type: 'problem',
    text: expect.stringContaining('Install Netro') as string,
  });
});
