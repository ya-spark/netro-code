import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { Setup } from './code/setup.js';
import { fakeOllama } from './testing/fake-ollama.js';
import { fakeGitHub } from './testing/github.js';

// Or the one that was packed and installed, to see that it works too.
const program =
  process.env['NETRO_PROGRAM'] || fileURLToPath(new URL('../bin/netro.js', import.meta.url));
let home: string;
let work: string;
let ai: Awaited<ReturnType<typeof fakeOllama>>;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'netro-code-'));
  work = await mkdtemp(join(tmpdir(), 'netro-work-'));
  ai = await fakeOllama(({ messages }) => ({
    text: messages.at(-1)!.content.includes('2 + 2') ? 'It is 4.' : 'I do not know.',
  }));
});
afterEach(async () => {
  await ai.close();
  for (const folder of [home, work]) await rm(folder, { recursive: true, maxRetries: 10 });
});

/** Runs the built program, as a person does. */
function netro(words: string[], more: Record<string, string> = {}, input = '') {
  const env: Record<string, string | undefined> = {
    ...process.env,
    NETRO_CODE_HOME: home,
    OLLAMA_HOST: ai.address,
    ANTHROPIC_API_KEY: '',
    OPENAI_API_KEY: '',
    GEMINI_API_KEY: '',
    AWS_BEARER_TOKEN_BEDROCK: '',
    ...more,
  };
  return new Promise<{ exit: number | null; out: string; error: string }>((done, failed) => {
    const child = spawn(process.execPath, [program, ...words], { env, cwd: work });
    child.stdin.end(input);
    let out = '';
    let error = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => (out += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (error += text));
    child.once('error', failed);
    child.once('close', (exit) => done({ exit, out, error }));
  });
}

test('answers a question', async () => {
  const words = ['code', '--trust', '--model', 'ollama/fake', 'what is 2 + 2?'];
  expect(await netro(words)).toEqual({ exit: 0, out: 'It is 4.\n', error: '' });
  // Also when its data is there already, with the model from the environment.
  const again = await netro(['code', 'what is 2 + 2?'], { NETRO_CODE_MODEL: 'ollama/fake' });
  expect(again).toEqual({ exit: 0, out: 'It is 4.\n', error: '' });
});

test('a folder that is not trusted sends nothing to an AI model', async () => {
  const { exit, error } = await netro(['code', '--model', 'ollama/fake', 'what is 2 + 2?']);
  expect(exit).toBe(1);
  expect(error).toContain('If you trust what is in it, add --trust.');
  expect(ai.requests).toEqual([]);
});

test('lists its parts, and says so when there is no such part', async () => {
  const alone = await netro([]);
  expect(alone.exit).toBe(0);
  expect(alone.out).toContain('netro code');
  const other = await netro(['something-else']);
  expect(other.exit).toBe(1);
  expect(other.error).toContain('no part called "something-else"');
  expect(other.error).toContain('netro code');
});

test('says plainly what is missing or wrong', async () => {
  const without = await netro(['code', '--trust', 'hello']);
  expect(without).toMatchObject({ exit: 1, out: '' });
  expect(without.error).toContain('needs an AI model');
  const wrong = await netro(['code', '--model', 'nobody/x', 'hello']);
  expect(wrong.error).toContain('"nobody/x" is not a model');
  await ai.close();
  const away = await netro(['code', '--model', 'ollama/fake', 'hello']);
  expect(away).toMatchObject({ exit: 1 });
  expect(away.error).toContain('Could not reach Ollama');
  ai = await fakeOllama(() => ({}));
});

test('a command runs, in the sandbox or without it', async () => {
  // Nobody is there to say yes, so it is only asked for.
  const more = { NETRO_CODE_MODEL: 'ollama/fake' };
  await ai.close();
  ai = await fakeOllama(() => ({ use: [{ name: 'run_command', input: { command: 'echo hi' } }] }));
  const { exit, error } = await netro(['code', '--trust', 'Go'], {
    ...more,
    OLLAMA_HOST: ai.address,
  });
  expect(error).toContain('It wanted to change something or run a command');
  expect(error).toContain('Not allowed: Run echo hi');
  expect(exit).toBe(2);
});

test('it knows what is defined in the code', async () => {
  await ai.close();
  let asked = '';
  ai = await fakeOllama(({ messages }) => {
    asked = messages.at(-1)!.content;
    return messages.at(-1)!.role === 'tool'
      ? { text: 'There.' }
      : { use: [{ name: 'find_definitions', input: { name: 'tellTime' } }] };
  });
  await writeFile(join(work, 'a.ts'), '\nexport function tellTime() {}\n');
  const more = { NETRO_CODE_MODEL: 'ollama/fake', OLLAMA_HOST: ai.address };
  expect(await netro(['code', '--trust', 'Where?'], more)).toMatchObject({ out: 'There.\n' });
  expect(asked).toContain('2-2: export function tellTime');
});

test('a script gets the outcome of a task, and nothing that needs a yes is done', async () => {
  await ai.close();
  const uses = [
    { name: 'folder_write', input: { path: 'a.txt', text: 'new\n' } },
    { name: 'run_command', input: { command: 'echo out > b.txt', outside: true } },
  ];
  ai = await fakeOllama(() => {
    const next = uses.shift();
    return next ? { use: [next] } : { text: 'All done.' };
  });
  const more = { NETRO_CODE_MODEL: 'ollama/fake', OLLAMA_HOST: ai.address };
  const words = ['code', '--trust', '--mode', 'auto', '--json', '--max-steps', '9', 'Do it', '-'];
  const { exit, out, error } = await netro(words, more, 'some more\n');
  expect(error).toBe('');
  const outcome = JSON.parse(out) as { chat: string };
  expect(outcome).toMatchObject({
    ...{ state: 'done', answer: 'All done.', cost: 0 },
    changed: [{ path: 'a.txt', kind: 'new' }],
    notAllowed: ['Run echo out > b.txt'],
  });
  expect(exit).toBe(0);
  expect(await readdir(work)).toEqual(['a.txt']);
  expect(ai.requests[0]!.messages.at(-1)!.content).toContain('Do it\n\nsome more');

  // The next one is in the same chat, and in Ask mode again.
  const next = await netro(['code', '--chat', outcome.chat, 'And now?'], more);
  expect(next).toMatchObject({ exit: 0, out: 'All done.\n' });
  expect(
    ai.requests
      .at(-1)!
      .messages.map(({ content }) => content)
      .join(),
  ).toContain('Do it');
  expect(ai.requests.at(-1)!.messages[0]!.content).not.toContain('The user has set Auto mode');
});

test('a script hears that a limit was reached, and of words that are wrong', async () => {
  await ai.close();
  ai = await fakeOllama(() => ({ use: [{ name: 'folder_list', input: { path: '.' } }] }));
  const more = { NETRO_CODE_MODEL: 'ollama/fake', OLLAMA_HOST: ai.address };
  const limited = await netro(['code', '--trust', '--max-steps', '2', 'Go'], more);
  expect(limited).toMatchObject({ exit: 2, out: '' });
  expect(limited.error).toContain('2 steps');
  for (const [words, text] of [
    [['--mode', 'free'], 'There is ask, plan, auto.'],
    [['--max-steps', '0'], '1 to 500'],
    [['--max-cost', 'much'], 'an amount in dollars'],
    [['--chat', 'x'], 'no chat "x"'],
  ] as const) {
    const { exit, error } = await netro(['code', ...words, 'Go'], more);
    expect(exit).toBe(1);
    expect(error).toContain(text);
  }
});

test('it has the tools of a server that was added', async () => {
  const hub = await fakeGitHub(() => 'x');
  try {
    const { url } = hub.service.server as { url: string };
    await (
      await Setup.read(home)
    ).save({ servers: [{ name: 'docs', url, tools: [] }], keys: { 'server:docs': 'good' } });
    const { exit } = await netro(['code', '--trust', '--model', 'ollama/fake', 'what is 2 + 2?']);
    expect(exit).toBe(0);
    const names = ai.requests[0]!.tools!.map((tool) => tool.function.name);
    expect(names).toEqual(expect.arrayContaining(['folder_edit', 'issue_read']));
  } finally {
    await hub.close();
  }
});

test('it talks to an editor, and writes nothing else there', async () => {
  const lines = [
    ['initialize', { protocolVersion: 1, clientCapabilities: {} }],
    ['session/new', { cwd: work, mcpServers: [] }],
  ].map(([method, params], id) => JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  const more = { NETRO_CODE_MODEL: 'ollama/fake' };
  const child = spawn(process.execPath, [program, 'code', '--acp'], {
    env: { ...process.env, NETRO_CODE_HOME: home, OLLAMA_HOST: ai.address, ...more },
  });
  let out = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => (out += text));
  const ended = new Promise((done) => child.once('close', done));
  child.stdin.write(`${lines.join('\n')}\n`);
  const answers = () =>
    out
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { id?: number; result?: object });
  await expect
    .poll(() => answers().filter(({ id }) => id === 1), { timeout: 20_000 })
    .toHaveLength(1);
  expect(answers()[0]!.result).toMatchObject({ protocolVersion: 1 });
  expect(answers().find(({ id }) => id === 1)!.result).toMatchObject({
    modes: { currentModeId: 'ask' },
  });
  child.stdin.end();
  expect(await ended).toBe(0);
  // The next one can open the same project.
  const { exit } = await netro(['code', '--trust', 'what is 2 + 2?'], more);
  expect(exit).toBe(0);
});
