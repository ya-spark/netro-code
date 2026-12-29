import { execFileSync } from 'node:child_process';
import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { read, rest, say, type Workshop, workshop } from '../testing/engine.js';
import type { Ask, Engine } from './engine.js';
import { isCommit } from './git-tools.js';
import type { Project } from './project.js';

let shop: Workshop;
beforeEach(async () => (shop = await workshop()));
afterEach(() => shop.end());

type Use = [string, object];
const last = () => shop.ai.requests.at(-1)!.messages.at(-1)!.content;
const lines = Array.from({ length: 20 }, (_, n) => `line ${n}\n`);

async function repo(files: Record<string, string>, branch = 'work') {
  const project = await shop.project('app', { '.git/x': '', ...files });
  const run = (...words: string[]) =>
    execFileSync('git', words, { cwd: project.root, encoding: 'utf8', stdio: 'pipe' }).trim();
  run('init', '-q', '-b', branch);
  run('config', 'user.name', 'Some One');
  run('config', 'user.email', 'some@one.test');
  run('config', 'commit.gpgsign', 'false');
  run('config', 'core.autocrlf', 'false');
  run('add', '.');
  run('commit', '-q', '-m', 'First');
  return { project, run };
}

/** Says yes to everything but what `no` picks, and gives back all that was asked. */
async function go(engine: Engine, uses: Use[], chatId?: string, no?: (ask: Ask) => boolean) {
  shop.does(...uses);
  const { job } = await say(engine, 'Go', chatId);
  const asked: Ask[] = [];
  for (;;) {
    const { status } = await rest(engine, job.id);
    if (status !== 'waiting') return { chatId: job.chatId, status, asked };
    for (const ask of await engine.waiting(job.id)) {
      asked.push(ask);
      await engine.answer(ask, no?.(ask) ? 'deny' : 'allow');
    }
  }
}
const edit = (path: string, old: string, text: string): Use => [
  'folder_edit',
  { path, old, new: text },
];
const commit = (more: object = {}): Use => ['git_commit', { message: 'Change it', ...more }];
const write = (project: Project, path: string, text: string) =>
  writeFile(join(project.root, path), text);

test('only the changes of the chat are committed, also in a file that the user is changing', async () => {
  const { project, run } = await repo({ 'a.txt': lines.join(''), 'b.txt': 'b\n', 'c.txt': 'c\n' });
  await write(project, 'a.txt', lines.with(1, 'MINE\n').join(''));
  await write(project, 'b.txt', 'MINE\n');
  await write(project, 'c.txt', 'STAGED\n');
  await write(project, 'new.txt', 'MINE\n');
  run('add', 'c.txt');
  const engine = await shop.start(project);
  const { status, asked } = await go(engine, [
    edit('a.txt', 'line 15', 'ITS'),
    ['folder_write', { path: 'made/d.txt', text: 'its\n' }],
    commit(),
  ]);
  expect(status).toBe('done');
  const ask = asked.at(-1)!;
  expect(ask.action.details).toMatchObject({
    message: 'Change it',
    files: ['a.txt', 'made/d.txt'],
    on: 'work',
  });
  // It is asked about every time.
  expect(ask.suggested).toEqual([]);
  expect(run('log', '--format=%an %s')).toBe('Some One Change it\nSome One First');
  expect(run('show', '--name-only', '--format=')).toBe('a.txt\nmade/d.txt');
  expect(run('show', 'HEAD:a.txt')).toBe(lines.with(15, 'ITS\n').join('').trim());
  // The work of the user is as they left it, also what they had staged.
  expect(await read(project, 'a.txt')).toBe(lines.with(1, 'MINE\n').with(15, 'ITS\n').join(''));
  expect(run('diff', '--cached', '--name-only')).toBe('c.txt');
  expect(run('diff', '--name-only')).toBe('a.txt\nb.txt');
  expect(run('status', '--porcelain', 'new.txt')).toBe('?? new.txt');
});

test('the next commit has only what is new, and an undone one can be committed too', async () => {
  const { project, run } = await repo({ 'a.txt': 'one\n', 'b.txt': 'b\n' });
  const engine = await shop.start(project);
  const { chatId } = await go(engine, [edit('a.txt', 'one', 'two'), commit()]);
  await go(engine, [commit()], chatId);
  expect(last()).toContain('nothing of yours to commit');
  await go(engine, [['folder_delete', { path: 'b.txt' }], commit({ message: 'Second' })], chatId);
  expect(run('show', '--name-status', '--format=')).toBe('D\tb.txt');
  const [, first] = await engine.steps.list();
  await engine.steps.undo(first!.id);
  expect(await read(project, 'a.txt')).toBe('one\n');
  await go(engine, [commit({ message: 'Back' })], chatId);
  expect(run('show', '--name-status', '--format=')).toBe('M\ta.txt\nA\tb.txt');
  expect(run('status', '--porcelain')).toBe('');
});

test('it never commits without a yes, and not with a command either', async () => {
  const { project, run } = await repo({ 'a.txt': 'one\n' });
  const engine = await shop.start(project);
  const no = ({ action }: Ask) => action.name === 'code.git_commit';
  const { asked } = await go(engine, [edit('a.txt', 'one', 'two'), commit()], undefined, no);
  expect(asked).toHaveLength(2);
  const more = await go(engine, [['run_command', { command: 'git commit -am x' }]]);
  expect(more.asked).toEqual([]);
  expect(last()).toContain('git_commit');
  expect(run('log', '--format=%s')).toBe('First');

  for (const command of [
    'git commit',
    'git add . && git commit --no-verify -m "x"',
    'git -c a.b=c commit',
    'git -C "some where" commit',
    'cd x; git.exe commit',
  ])
    expect(isCommit(command), command).toBe(true);
  for (const command of ['git log', 'git commit-tree x', 'npm run commit', 'git show commit'])
    expect(isCommit(command), command).toBe(false);
});

test('a check that fails is told and never skipped, and no new branch stays behind', async () => {
  const { project, run } = await repo({ 'a.txt': 'one\n' }, 'main');
  const hook = join(project.root, '.git', 'hooks', 'pre-commit');
  await writeFile(
    hook,
    '#!/bin/sh\necho "no two allowed" >&2\ngit diff --cached | grep -q +two && exit 1\nexit 0\n',
  );
  await chmod(hook, 0o755);
  const engine = await shop.start(project);
  const { chatId, asked } = await go(engine, [
    edit('a.txt', 'one', 'two'),
    commit(),
    commit({ branch: 'new/a' }),
  ]);
  // On the main branch it is told to make a new one, before anybody is asked.
  expect(asked).toHaveLength(2);
  expect(asked[1]!.action.details).toMatchObject({ branch: 'new/a', on: 'main' });
  expect(last()).toContain('no two allowed');
  expect(run('log', '--format=%s')).toBe('First');
  expect(run('branch', '--format=%(refname:short)')).toBe('main');
  expect(run('status', '--porcelain')).toBe('M a.txt');

  await go(engine, [edit('a.txt', 'two', 'three'), commit({ branch: 'new/a' })], chatId);
  expect(run('log', '--format=%s', 'new/a')).toBe('Change it\nFirst');
  expect(run('log', '--format=%s', 'main')).toBe('First');
  expect(run('branch', '--show-current')).toBe('new/a');
  expect(run('status', '--porcelain')).toBe('');
});

test('what cannot go in is said, and is not in the way of the rest', async () => {
  const { project, run } = await repo({
    'a.txt': 'one\n',
    'b.txt': 'b\n',
    '.gitignore': 'out\n',
  });
  await write(project, 'a.txt', 'mine\n');
  await write(project, 'own.txt', 'own\n');
  const engine = await shop.start(project);
  const { asked } = await go(engine, [
    edit('a.txt', 'mine', 'mine and its'),
    edit('own.txt', 'own', 'own and its'),
    ['folder_write', { path: 'out/x', text: 'x' }],
    edit('b.txt', 'b', 'B'),
    commit(),
  ]);
  const { files, left } = asked.at(-1)!.action.details as { files: string[]; left: string[] };
  expect(files).toEqual(['b.txt']);
  expect(left.map((line) => line.split(':')[0])).toEqual(['a.txt', 'out/x', 'own.txt']);
  expect(run('show', '--name-only', '--format=')).toBe('b.txt');
});

test('it shows what changed, and what is of the user', async () => {
  const { project } = await repo({ 'a.txt': 'one\n', 'b.txt': 'b\n' });
  await write(project, 'b.txt', 'B\n');
  const engine = await shop.start(project);
  const { chatId } = await go(engine, [edit('a.txt', 'one', 'two'), ['git_changes', {}]]);
  expect(JSON.parse(last())).toMatchObject({
    branch: 'work',
    yours: ['a.txt'],
    alsoChanged: ['b.txt (M)'],
    lastCommits: ['First'],
  });
  await go(engine, [['git_changes', { path: 'a.txt' }]], chatId);
  expect(last()).toContain('-one');
  expect(last()).toContain('+two');
});

test('the very first commit of a repo can be made too', async () => {
  const project = await shop.project('app', { '.git/x': '' });
  const run = (...words: string[]) =>
    execFileSync('git', words, { cwd: project.root, encoding: 'utf8' }).trim();
  run('init', '-q', '-b', 'main');
  run('config', 'user.name', 'Some One');
  run('config', 'user.email', 'some@one.test');
  run('config', 'commit.gpgsign', 'false');
  const engine = await shop.start(project);
  await go(engine, [['folder_write', { path: 'a.txt', text: 'a\n' }], commit({ onMain: true })]);
  expect(run('log', '--format=%s')).toBe('Change it');
  expect(run('status', '--porcelain')).toBe('');
});

test('without git it says so, and everything else works', async () => {
  const project = await shop.project('app', { 'a.txt': 'one\n' });
  const engine = await shop.start(project);
  const { status } = await go(engine, [edit('a.txt', 'one', 'two'), commit()]);
  expect(status).toBe('done');
  expect(last()).toContain('does not use git');
  expect(await read(project, 'a.txt')).toBe('two\n');
});
