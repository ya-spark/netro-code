import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { say, type Workshop, workshop } from '../testing/engine.js';
import { go, repo, type Use } from '../testing/git.js';
import { fakeGitHub } from '../testing/github.js';
import { repoOf } from './github.js';

let shop: Workshop;
let hub: Awaited<ReturnType<typeof fakeGitHub>>;
let open: object[];
beforeEach(async () => {
  shop = await workshop();
  open = [];
  hub = await fakeGitHub((tool, input) => {
    if (tool === 'list_pull_requests') return open;
    if (tool === 'create_pull_request')
      return { id: '1', url: 'https://github.com/acme/app/pull/7' };
    if (tool === 'issue_read') return { title: 'It breaks', number: input['issue_number'] };
    if (tool === 'get_job_logs') return `${'x'.repeat(40_000)}the end`;
    return new Error('Not here.');
  });
  vi.stubEnv('GH_TOKEN', 'good');
  vi.stubEnv('GITHUB_TOKEN', '');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await shop.end();
  await hub.close();
});

const last = () => shop.ai.requests.at(-1)!.messages.at(-1)!.content;
const tools = () => shop.ai.requests.at(-1)!.tools!.map((tool) => tool.function.name);
const request = (more: object = {}): Use => [
  'open_pull_request',
  { title: 'Fix it', body: 'It was broken.', ...more },
];

/** A project that is on GitHub, as far as git can tell, with a branch that has one more commit. */
async function onGitHub() {
  const { project, run } = await repo(shop, { 'a.txt': 'one\n' }, 'main');
  const there = join(shop.root, 'there.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', there]);
  // Git reaches it over SSH, which is only a small program here.
  const ssh = join(shop.root, 'ssh.mjs');
  await writeFile(
    ssh,
    `import { spawnSync } from 'node:child_process';
const [, name] = /git-(\\S+)/.exec(process.argv.at(-1));
process.exit(spawnSync('git', [name, ${JSON.stringify(there)}], { stdio: 'inherit' }).status);`,
  );
  const quoted = (path: string) => `"${path.replaceAll('\\', '/')}"`;
  run('config', 'core.sshCommand', `${quoted(process.execPath)} ${quoted(ssh)}`);
  run('config', 'ssh.variant', 'simple');
  run('remote', 'add', 'origin', 'git@github.com:acme/app.git');
  run('push', '-q', 'origin', 'main');
  run('switch', '-q', '-c', 'fix');
  await writeFile(join(project.root, 'a.txt'), 'two\n');
  run('commit', '-qam', 'Fix the thing');
  const pushed = () =>
    execFileSync('git', ['branch', '--format=%(refname:short) %(subject)'], {
      cwd: there,
      encoding: 'utf8',
    }).trim();
  return { project, run, there, pushed };
}

test('knows the addresses of GitHub', () => {
  const app = { owner: 'acme', name: 'my.app' };
  for (const address of [
    'https://github.com/acme/my.app.git',
    'https://github.com/acme/my.app',
    'https://someone:secret@github.com/acme/my.app.git',
    'git@github.com:acme/my.app.git',
    'ssh://git@github.com/acme/my.app.git',
    'ssh://git@ssh.github.com:443/acme/my.app.git',
  ])
    expect(repoOf(address), address).toEqual(app);
  for (const address of [
    'https://gitlab.com/acme/app.git',
    'https://github.com.evil.test/acme/app',
    'https://evil.test/github.com/acme/app',
    '/tmp/app',
  ])
    expect(repoOf(address), address).toBeUndefined();
});

test('pushes and opens a pull request, after a yes to exactly that', async () => {
  const { project, pushed } = await onGitHub();
  const engine = await shop.start(project, { github: hub.service });
  // Not even in Auto mode does it go alone.
  await engine.setMode('auto');
  const no = await go(shop, engine, [request()], undefined, () => true);
  expect(no.asked).toHaveLength(1);
  expect(pushed()).toBe('main First');
  const { asked } = await go(shop, engine, [
    ['folder_write', { path: 'b.txt', text: 'new\n' }],
    request(),
  ]);
  const ask = asked.at(-1)!;
  expect(ask.action.details).toMatchObject({
    repository: 'acme/app',
    branch: 'fix',
    base: 'main',
    commits: ['Fix the thing'],
    left: ['b.txt'],
    title: 'Fix it',
  });
  expect(ask.suggested).toEqual([]);
  expect(pushed()).toBe('fix Fix the thing\nmain First');
  expect(last()).toContain('https://github.com/acme/app/pull/7');
  expect(hub.calls.at(-1)).toEqual({
    tool: 'create_pull_request',
    input: {
      ...{ owner: 'acme', repo: 'app', head: 'fix', base: 'main' },
      ...{ title: 'Fix it', body: 'It was broken.', draft: false },
    },
  });
});

test('with a pull request that is open, it only pushes, and never over the work of others', async () => {
  const { project, run, there, pushed } = await onGitHub();
  const engine = await shop.start(project, { github: hub.service });
  open = [{ number: 7, html_url: 'https://github.com/acme/app/pull/7', base: { ref: 'main' } }];
  const { asked } = await go(shop, engine, [request()]);
  expect(asked[0]!.action.summary).toBe('Push to #7');
  expect(pushed()).toBe('fix Fix the thing\nmain First');
  expect(hub.calls.map(({ tool }) => tool)).toEqual(['list_pull_requests', 'list_pull_requests']);

  // Someone else pushed to the same branch.
  run('commit', '-q', '--allow-empty', '-m', 'Theirs');
  run('push', '-q', 'origin', 'fix');
  run('reset', '-q', '--hard', 'HEAD~1');
  run('commit', '-q', '--allow-empty', '-m', 'Mine');
  await go(shop, engine, [request()]);
  expect(last()).toContain('There are commits on GitHub that are not here');
  expect(pushed()).toBe('fix Theirs\nmain First');
  expect(there).toBeTruthy();
});

test('says what is missing before it asks', async () => {
  const { project, run } = await onGitHub();
  const engine = await shop.start(project, { github: hub.service });
  const wrong = async (text: string) => {
    const { asked } = await go(shop, engine, [request()]);
    expect(asked).toEqual([]);
    expect(last()).toContain(text);
  };
  run('switch', '-q', 'main');
  await wrong('is the main branch');
  run('switch', '-q', '-c', 'empty');
  await wrong('no commits here that are not in main');
  run('switch', '-q', 'fix');
  vi.stubEnv('GH_TOKEN', 'bad');
  await wrong('/github');
  vi.stubEnv('GH_TOKEN', '');
  await wrong('The user adds one with /github');
  expect(tools()).toContain('open_pull_request');
  expect(tools()).not.toContain('read_github');
});

test('reads issues and logs, and offers none of it for a project that is not on GitHub', async () => {
  const { project, run } = await onGitHub();
  const engine = await shop.start(project, { github: hub.service });
  const uses: Use[] = [
    ['read_github', { number: 12 }],
    ['read_github', { number: 5, part: 'log' }],
  ];
  const outside: string[] = [];
  shop.says(({ messages }) => {
    // What others wrote is read by a model that has no tools.
    if (messages[0]!.content.includes('content that came from outside')) {
      outside.push(messages[1]!.content);
      return { text: `Report ${outside.length}` };
    }
    const [name, input] = uses.shift() ?? [];
    return name ? { use: [{ name, input: input! }] } : { text: 'Done.' };
  });
  const { status } = await say(engine, 'Go');
  expect(status).toBe('done');
  expect(outside[0]).toContain('It breaks');
  expect(outside[1]).toMatch(/only the end of it.*the end/s);
  const results = shop.ai.requests.at(-1)!.messages.filter(({ role }) => role === 'tool');
  expect(results.map(({ content }) => content).join()).not.toContain('It breaks');
  run('remote', 'set-url', 'origin', 'https://gitlab.com/acme/app.git');
  await go(shop, engine, []);
  expect(tools()).not.toContain('open_pull_request');
  expect(tools()).not.toContain('read_github');
});
