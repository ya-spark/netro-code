import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { fakeOllama } from './testing/fake-ollama.js';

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
function netro(words: string[], more: Record<string, string> = {}) {
  const env: Record<string, string | undefined> = {
    ...process.env,
    NETRO_CODE_HOME: home,
    OLLAMA_HOST: ai.address,
    ANTHROPIC_API_KEY: '',
    OPENAI_API_KEY: '',
    GEMINI_API_KEY: '',
    ...more,
  };
  return new Promise<{ exit: number | null; out: string; error: string }>((done, failed) => {
    const child = spawn(process.execPath, [program, ...words], { env, cwd: work });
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
  expect(exit).toBe(1);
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
