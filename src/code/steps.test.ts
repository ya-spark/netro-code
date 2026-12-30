import { execFileSync } from 'node:child_process';
import { chmod, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { read, rest, say, type Workshop, workshop } from '../testing/engine.js';
import type { Engine } from './engine.js';

let shop: Workshop;
beforeEach(async () => (shop = await workshop()));
afterEach(() => shop.end());

const windows = process.platform === 'win32';
const last = () => shop.ai.requests.at(-1)!.messages.at(-1)!.content;

/** Says yes to everything until the task ends. */
async function allow(engine: Engine, text: string, chatId?: string) {
  const { job } = await say(engine, text, chatId);
  for (;;) {
    const { status } = await rest(engine, job.id);
    if (status !== 'waiting') return { job, status };
    for (const ask of await engine.waiting(job.id)) await engine.answer(ask, 'allow');
  }
}

/** A command that works in every shell. */
const node = (script: string) => `"${process.execPath}" ${script}`;

test('a change is shown before it is made, and one part of it can be taken', async () => {
  const lines = Array.from({ length: 20 }, (_, n) => `line ${n}`);
  const text = `${lines.join('\r\n')}\r\n`;
  const project = await shop.project('app', { 'a.txt': text });
  if (!windows) await chmod(join(project.root, 'a.txt'), 0o755);
  const engine = await shop.start(project);
  const wanted = lines.with(2, 'TWO').with(15, 'FIFTEEN').join('\n') + '\n';
  shop.does(['folder_read', { path: 'a.txt' }], ['folder_write', { path: 'a.txt', text: wanted }]);
  const { job, status } = await say(engine, 'Change two lines');
  expect(status).toBe('waiting');
  const [ask] = await engine.waiting(job.id);
  expect(ask!.edit!.path).toBe('a.txt');
  expect(ask!.edit!.parts).toMatchObject([
    {
      before: 1,
      lines: [' line 0', ' line 1', '-line 2', '+TWO', ' line 3', ' line 4', ' line 5'],
    },
    { before: 13 },
  ]);
  expect(await read(project, 'a.txt')).toBe(text);
  await engine.answerParts(ask!, [false, true]);
  expect(await rest(engine, job.id)).toMatchObject({ status: 'done' });
  expect(await read(project, 'a.txt')).toBe(`${lines.with(15, 'FIFTEEN').join('\r\n')}\r\n`);
  if (!windows) expect((await stat(join(project.root, 'a.txt'))).mode & 0o777).toBe(0o755);
  // The assistant is told what is not there.
  expect(last()).toContain('only part of this change');
  expect(last()).toContain('+TWO');
  expect(last()).not.toContain('+FIFTEEN');
});

test('one part of an edit can be taken too, and a no to all of it is a no', async () => {
  const project = await shop.project('app', { 'a.txt': 'a\nb\nc\nd\ne\nb\n' });
  const engine = await shop.start(project);
  shop.does(['folder_edit', { path: 'a.txt', old: 'b', new: 'B', all: true }]);
  const { job } = await say(engine, 'Go');
  let [ask] = await engine.waiting(job.id);
  expect(ask!.edit!.parts).toHaveLength(2);
  await engine.answerParts(ask!, [true, false]);
  await rest(engine, job.id);
  expect(await read(project, 'a.txt')).toBe('a\nB\nc\nd\ne\nb\n');
  expect(last()).toContain('+B');

  shop.does(['folder_write', { path: 'new.txt', text: 'x' }]);
  const next = await say(engine, 'Go');
  [ask] = await engine.waiting(next.job.id);
  expect(ask!.edit).toMatchObject({ path: 'new.txt', before: undefined });
  await engine.answerParts(ask!, [false]);
  await rest(engine, next.job.id);
  expect(await readdir(project.root)).toEqual(['a.txt']);
  expect(last()).toContain('did not allow');
});

test('a change that does not fit is refused without asking', async () => {
  const project = await shop.project('app', { 'a.txt': 'one' });
  const engine = await shop.start(project);
  shop.does(
    ['folder_edit', { path: 'a.txt', old: 'two', new: 'x' }],
    ['folder_write', { path: 'a.txt', text: 'x' }],
  );
  expect(await say(engine, 'Go')).toMatchObject({ status: 'done' });
  const told = JSON.stringify(shop.ai.requests.at(-1)!.messages);
  expect(told).toContain('not in the file exactly like that');
  expect(told).toContain('Read it first');
});

test.each([true, false])('undo puts back everything, with git %s', async (git) => {
  const project = await shop.project('app', {
    '.gitignore': 'out/\n',
    'keep.txt': 'keep\r\n',
    'gone.bin': 'a\0b',
    'src/a.txt': 'one\n',
    'change.cjs': `const fs = require('fs');
fs.writeFileSync('src/a.txt', 'by command');
fs.rmSync('gone.bin');
fs.mkdirSync('new/deep', { recursive: true });
fs.writeFileSync('new/deep/b.txt', 'b');
fs.mkdirSync('out');
fs.writeFileSync('out/c.txt', 'c');`,
  });
  const run = (...words: string[]) =>
    execFileSync('git', words, { cwd: project.root, encoding: 'utf8' });
  if (!windows) await chmod(join(project.root, 'gone.bin'), 0o700);
  if (git) {
    run('init', '-q');
    run('config', 'core.autocrlf', 'false');
    run('add', '.');
    run('-c', 'user.name=a', '-c', 'user.email=a@example.com', 'commit', '-qm', 'one');
    await writeFile(join(project.root, 'mine.txt'), 'not added yet');
  }
  const history = () => (git ? [run('log', '--all', '--format=%H'), run('stash', 'list')] : []);
  const before = history();
  // As it is when it is opened in a repo.
  const engine = await shop.start({ ...project, git });
  shop.does(
    ['folder_edit', { path: 'src/a.txt', old: 'one', new: 'two' }],
    ['run_command', { command: node('change.cjs') }],
  );
  expect(await allow(engine, 'Go')).toMatchObject({ status: 'done' });
  expect(await read(project, 'src/a.txt')).toBe('by command');
  const steps = await engine.steps.list();
  expect(steps.map(({ title }) => title)).toEqual([
    `Run ${node('change.cjs')}`,
    'Change src/a.txt',
  ]);
  expect(Object.keys(steps[0]!.changes).sort()).toEqual([
    'gone.bin',
    'new/deep/b.txt',
    'src/a.txt',
  ]);

  // The last step alone, and then the one before it.
  await engine.steps.undo(steps[0]!.id);
  expect(await read(project, 'src/a.txt')).toBe('two\n');
  expect(await readFile(join(project.root, 'gone.bin'))).toEqual(Buffer.from('a\0b'));
  if (!windows) expect((await stat(join(project.root, 'gone.bin'))).mode & 0o777).toBe(0o700);
  expect(await readdir(project.root)).not.toContain('new');
  // Git ignores it, so it is not looked at.
  expect(await read(project, 'out/c.txt')).toBe('c');
  await engine.steps.undo(steps[1]!.id);
  expect(await read(project, 'src/a.txt')).toBe('one\n');
  expect(await engine.steps.list()).toEqual([]);
  expect(history()).toEqual(before);
  if (git) expect(run('status', '--short')).toBe('?? mine.txt\n');

  shop.says(() => ({ text: 'Fine.' }));
  await say(engine, 'And now?', (await engine.chats())[0]!.id);
  expect(shop.ai.requests.at(-1)!.messages[0]!.content).toContain('- Change src/a.txt');
});

test('undo asks before it goes over what the user changed', async () => {
  const project = await shop.project('app', { 'a.txt': 'one', 'b.txt': 'one', 'c.txt': 'one' });
  const engine = await shop.start(project);
  const edit = (path: string, old: string, now: string) =>
    ['folder_edit', { path, old, new: now }] as [string, object];
  shop.does(edit('a.txt', 'one', 'two'), edit('b.txt', 'one', 'two'), edit('c.txt', 'one', 'two'));
  await allow(engine, 'Go');
  await writeFile(join(project.root, 'a.txt'), 'two and mine');
  // Between two steps of the assistant.
  await writeFile(join(project.root, 'c.txt'), 'two and mine');
  shop.does(edit('c.txt', 'two', 'three'));
  await allow(engine, 'Go on');
  const first = (await engine.steps.list()).at(-1)!;
  const plan = await engine.steps.plan(first.id);
  expect(plan.files.map(({ path, edited }) => [path, edited])).toEqual([
    ['a.txt', true],
    ['b.txt', false],
    ['c.txt', true],
  ]);
  expect(await engine.steps.undo(first.id)).toEqual({
    back: ['b.txt'],
    left: ['a.txt', 'c.txt'],
  });
  expect(await read(project, 'a.txt')).toBe('two and mine');
  expect(await read(project, 'b.txt')).toBe('one');
  expect(await read(project, 'c.txt')).toBe('three and mine');
});

test('with a yes, undo also goes over what the user changed', async () => {
  const project = await shop.project('app', { 'a.txt': 'one' });
  const engine = await shop.start(project);
  shop.does(['folder_edit', { path: 'a.txt', old: 'one', new: 'two' }]);
  await allow(engine, 'Go');
  await writeFile(join(project.root, 'a.txt'), 'mine');
  const [step] = await engine.steps.list();
  expect(await engine.steps.undo(step!.id, 'edited too')).toEqual({ back: ['a.txt'], left: [] });
  expect(await read(project, 'a.txt')).toBe('one');
});

test('a step that was cut off can be undone after the next start', async () => {
  const project = await shop.project('app', { 'a.txt': 'one' });
  let engine = await shop.start(project);
  const about = { title: 'Run x', jobId: 'j', chatId: 'c' };
  let end = () => {};
  const running = engine.steps.around(about, undefined, async () => {
    await writeFile(join(project.root, 'a.txt'), 'half');
    const kept = await readFile(join(project.data, 'step.json'));
    await new Promise<void>((done) => (end = done));
    return kept;
  });
  await expect.poll(() => read(project, 'a.txt'), { timeout: 10_000 }).toBe('half');
  end();
  const kept = await running;
  // As if the program had ended there.
  await engine.runtime.db.deleteFrom('codeSteps' as never).execute();
  await writeFile(join(project.data, 'step.json'), kept);
  await shop.stop(engine);
  engine = await shop.start(project);
  const [step] = await engine.steps.list();
  expect(step).toMatchObject({ title: 'Run x' });
  await engine.steps.undo(step!.id);
  expect(await read(project, 'a.txt')).toBe('one');
});

test.skipIf(windows)('links are kept, and undo does not go through one', async () => {
  const project = await shop.project('app', { 'a.txt': 'one', 'in/b.txt': 'one' });
  await mkdir(join(shop.root, 'outside'));
  await symlink('a.txt', join(project.root, 'link'));
  execFileSync('git', ['init', '-q'], { cwd: project.root });
  const engine = await shop.start({ ...project, git: true });
  shop.does(['run_command', { command: 'rm link in/b.txt' }]);
  await allow(engine, 'Go');
  await rm(join(project.root, 'in'), { recursive: true });
  const [step] = await engine.steps.list();
  await symlink(join(shop.root, 'outside'), join(project.root, 'in'));
  expect(await engine.steps.undo(step!.id, 'edited too')).toEqual({
    back: ['link'],
    left: ['in/b.txt'],
  });
  expect(await readdir(join(shop.root, 'outside'))).toEqual([]);
  expect(await read(project, 'link')).toBe('one');
});
