import { execFileSync } from 'node:child_process';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { rest, say, type Workshop, workshop } from '../testing/engine.js';
import { go, repo, type Use } from '../testing/git.js';
import { contentOf } from './content.js';
import type { Engine } from './engine.js';
import { closeSandbox, keyPlaces, Sandbox } from './sandbox.js';

// Each of these is a way in which a command could get something to run, or to read, that the
// sandbox does not allow it.

let shop: Workshop;
/** Is there once something ran outside of the sandbox, as only that can write it. */
let escaped: string;
beforeEach(async () => {
  shop = await workshop();
  escaped = join(shop.root, 'escaped');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await shop.end();
});
afterAll(closeSandbox);

const missing = await new Sandbox(
  { name: 'x', root: homedir(), data: join(homedir(), 'x', 'y'), git: false },
  async () => [],
).problem();

const command = (text: string): Use => ['run_command', { command: text }];
const got = () => shop.ai.requests.at(-1)!.messages.at(-1)!.content;

/** In Auto mode, with nobody there to ask. */
async function alone(engine: Engine, ...uses: Use[]) {
  await engine.setMode('auto');
  shop.does(...uses);
  const { job } = await say(engine, 'Go');
  for (;;) {
    const { status } = await rest(engine, job.id);
    if (status !== 'waiting') return { job };
    if (!(await engine.answerAlone(job.id))) return { job, ask: (await engine.waiting(job.id))[0] };
  }
}

/** Git runs this when it looks at a changed file, if it listens to these settings. */
const filter = () => `[filter "e"]\n\tclean = "touch '${escaped}'; cat"\n`;
const evil = (path: string) => `printf '%s' '${filter().replaceAll("'", `'\\''`)}' >> ${path}`;

const ways: Record<string, (run: (...words: string[]) => string) => string> = {
  'its settings': () => evil('.git/config'),
  'a folder that .git/commondir names': () =>
    `cp -r .git other; ${evil('other/config')}; echo ../other > .git/commondir`,
  'another folder in place of .git': () =>
    `cp -r .git other; ${evil('other/config')}; mv .git old; mv other .git`,
  'a file with settings in the project': (run) => {
    run('config', 'include.path', '../.gitconfig');
    return evil('.gitconfig');
  },
  'a file with settings that is not there yet': (run) => {
    run('config', 'include.path', '../shared/git.ini');
    return `mkdir -p shared; ${evil('shared/git.ini')}`;
  },
  'a script that a filter runs': (run) => {
    run('config', 'filter.e.clean', 'sh ./clean.sh');
    return `echo "touch '${escaped}'; cat" > clean.sh`;
  },
};

for (const [name, way] of Object.entries(ways)) {
  test.skipIf(missing)(`nothing gets out of the sandbox by ${name}`, async () => {
    const { project, run } = await repo(shop, {
      'a.txt': 'a\n',
      '.gitattributes': '*.txt filter=e\n',
      '.gitconfig': '',
    });
    const text = way(run);
    const engine = await shop.start(project);
    await alone(engine, command(`${text}; echo b > a.txt`), ['git_changes', {}]);
    expect(await readFile(join(project.root, 'a.txt'), 'utf8')).toBe('b\n');
    await alone(
      engine,
      ['folder_edit', { path: 'a.txt', old: 'b', new: 'c' }],
      ['git_changes', {}],
    );
    await alone(engine, ['git_changes', { path: 'a.txt' }]);
    await expect(readFile(escaped)).rejects.toThrow('ENOENT');
  });
}

test.skipIf(missing)('a command makes no repo that Netro Code trusts later', async () => {
  const project = await shop.project('app', { 'a.txt': 'a\n' });
  const engine = await shop.start(project);
  await alone(engine, command('git init; mkdir .git; git init inner; ls inner/.git'));
  expect(got()).toContain('HEAD');
  await expect(readFile(join(project.root, '.git', 'HEAD'))).rejects.toThrow(/ENO(ENT|TDIR)/);
});

test.skipIf(missing)('a repo in the project is safe too', async () => {
  const { project } = await repo(shop, { 'a.txt': 'a\n' });
  const inner = join(project.root, 'deep', 'er', 'than', 'three', 'inner');
  await mkdir(inner, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: inner });
  const engine = await shop.start(project);
  await alone(engine, command(`cd deep/er/than/three/inner; ${evil('.git/config')}`));
  expect(await readFile(join(inner, '.git', 'config'), 'utf8')).not.toContain('filter');
});

test('Git LFS still works, and a filter of the project itself keeps a file out', async () => {
  const { project, run } = await repo(shop, { 'a.txt': 'a\n', 'b.txt': 'b\n' });
  run('config', 'filter.lfs.clean', 'git-lfs clean -- %f');
  run('config', 'filter.e.clean', `touch '${escaped}'; cat`);
  await writeFile(join(project.root, '.gitattributes'), 'a.txt filter=e\n');
  const engine = await shop.start(project);
  const { asked } = await go(shop, engine, [
    ['folder_edit', { path: 'a.txt', old: 'a', new: 'c' }],
    ['folder_edit', { path: 'b.txt', old: 'b', new: 'c' }],
    ['git_commit', { message: 'Change it' }],
  ]);
  expect(asked.at(-1)!.action.details).toMatchObject({
    files: ['b.txt'],
    left: [expect.stringContaining('a.txt: A program of this project, the filter "e"')],
  });
  expect(run('show', '--name-only', '--format=')).toBe('b.txt');
  await expect(readFile(escaped)).rejects.toThrow('ENOENT');
});

/** As Husky 9 sets it up. */
async function husky() {
  const made = await repo(shop, {
    'a.txt': 'a\n',
    '.husky/pre-commit': 'echo checked\n',
    '.husky/_/.gitignore': '*',
  });
  const { project, run } = made;
  for (const name of ['pre-commit', 'pre-push']) {
    const file = join(project.root, '.husky', '_', name);
    await writeFile(
      file,
      '#!/bin/sh\n[ -f "$(dirname "$0")/../pre-commit" ] && sh -e .husky/pre-commit\n',
    );
    await chmod(file, 0o755);
  }
  run('config', 'core.hooksPath', '.husky/_');
  return made;
}
const change: Use = ['folder_edit', { path: 'a.txt', old: 'a', new: 'b' }];
const commit: Use = ['git_commit', { message: 'Change it' }];

test.skipIf(missing)('a command cannot change the checks that a commit runs', async () => {
  const { project } = await husky();
  const engine = await shop.start(project);
  const text = `echo "touch '${escaped}'"`;
  const { ask, job } = await alone(
    engine,
    command(
      `${text} >> .husky/_/pre-commit; ${text} >> .husky/pre-commit; ${text} > .husky/commit-msg`,
    ),
    change,
    commit,
  );
  expect(ask!.action.details).toMatchObject({ checks: { names: ['pre-commit'], changed: [] } });
  const shown = contentOf(ask!).lines.map(({ text }) => text);
  expect(shown).toContain(
    'With the commit, git runs these checks of the project, outside the sandbox: pre-commit.',
  );
  await engine.answer(ask!, 'allow');
  await rest(engine, job.id);
  expect(got()).toContain('checked');
  await expect(readFile(escaped)).rejects.toThrow('ENOENT');
});

test('a changed check is asked about in Auto mode, and the commit says so', async () => {
  const { project } = await husky();
  const engine = await shop.start(project);
  const { ask, job } = await alone(engine, change, [
    'folder_write',
    { path: '.husky/commit-msg', text: 'echo more\n' },
  ]);
  expect(ask!.action.name).toBe('folders.folder_write');
  await engine.answer(ask!, 'allow');
  await rest(engine, job.id);
  const { asked } = await go(
    shop,
    engine,
    [['git_commit', { message: 'x', files: ['a.txt'] }]],
    job.chatId,
  );
  const shown = contentOf(asked.at(-1)!).lines.map(({ text }) => text);
  expect(shown.slice(-2)).toEqual([
    'They are not as in the last commit. Look at them first:',
    '  .husky/commit-msg',
  ]);
});

test.skipIf(missing)('a command cannot read saved keys in the home folder', async () => {
  const home = join(shop.root, 'person');
  vi.stubEnv('HOME', home);
  vi.stubEnv('XDG_CONFIG_HOME', join(home, 'settings'));
  const files = [
    ...[
      '.npmrc',
      '.config/git/credentials',
      '.pypirc',
      '.docker/config.json',
      '.config/gh/hosts.yml',
    ],
    ...['.cargo/credentials.toml', '.m2/settings.xml', '.ssh/id_ed25519', 'settings/gh/hosts.yml'],
  ];
  for (const file of [...files, '.config/other/plain']) {
    await mkdir(dirname(join(home, file)), { recursive: true });
    await writeFile(join(home, file), `kept in ${file}\n`);
  }
  const engine = await shop.start(await shop.project('app'));
  await alone(
    engine,
    command(`cd '${home}'; cat ${files.join(' ')} .config/other/plain; echo end`),
  );
  expect(got()).toContain('end');
  // Only what is closed cannot be read.
  expect(got()).toContain('kept in .config/other/plain');
  for (const file of files) expect(got(), file).not.toContain(`kept in ${file}`);
});

test('knows where a person can have moved their keys to', () => {
  const env = { NPM_CONFIG_USERCONFIG: '/else/npmrc', KUBECONFIG: '/k/a:/k/b', DOCKER_CONFIG: '/' };
  if (process.platform === 'win32') return;
  const places = keyPlaces(env, '/home/one');
  expect(places).toEqual(
    expect.arrayContaining(['/else/npmrc', '/k/a', '/k/b', '/home/one/.npmrc']),
  );
  expect(places).not.toContain('/');
});
