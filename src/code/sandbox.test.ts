import { createServer } from 'node:http';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest';
import { rest, say, type Workshop, workshop } from '../testing/engine.js';
import type { Engine } from './engine.js';
import { closeSandbox, keptFrom, Sandbox, siteOf } from './sandbox.js';

let shop: Workshop;
beforeEach(async () => (shop = await workshop()));
afterEach(() => shop.end());
afterAll(closeSandbox);

/** Where it has to work. On a computer without one, only the other tests can say something. */
const needed = process.env['CI'] !== undefined && process.platform === 'linux';
const missing = await new Sandbox(
  { name: 'x', root: homedir(), data: join(homedir(), 'x', 'y'), git: false },
  async () => [],
).problem();
test.runIf(needed)('it works where it is tested', () => expect(missing).toBeUndefined());

/** Allows one command, and gives back what the agent got. */
async function run(engine: Engine, command: string, more: object = {}) {
  shop.does(['run_command', { command, ...more }]);
  const { job } = await say(engine, 'Go');
  const [ask] = await engine.waiting(job.id);
  await engine.answer(ask!, 'allow');
  await rest(engine, job.id);
  const result = JSON.parse(shop.ai.requests.at(-1)!.messages.at(-1)!.content) as {
    exit: number;
    output: string;
    sandbox?: string;
  };
  return { ask: ask!, ...result };
}

test.skipIf(missing)('a command changes files only in the project', async () => {
  const project = await shop.project('app', { 'a.txt': 'one\n', '.git/config': '[core]\n' });
  const engine = await shop.start(project);
  const inside = await run(engine, 'echo two > a.txt && echo x > "$TMPDIR/x" && cat a.txt');
  expect(inside).toMatchObject({ exit: 0, output: 'two\n' });
  expect(inside.ask.action.details).toMatchObject({ outside: false });
  // It is a step like all others, and can be undone.
  const [step] = await engine.steps.list();
  expect(Object.keys(step!.changes)).toEqual(['a.txt']);

  const other = join(shop.root, 'other.txt');
  const away = await run(engine, `echo x > "${other}"`);
  expect(away.exit).not.toBe(0);
  expect(away.sandbox).toContain('only in the project');
  await expect(readFile(other)).rejects.toThrow('ENOENT');
  // Git would run such a file later, outside of the sandbox.
  const hook = await run(engine, 'mkdir -p .git/hooks; echo x > .git/hooks/pre-commit');
  expect(hook.exit).not.toBe(0);

  const out = await run(engine, `echo x > "${other}"`, { outside: true });
  expect(out.exit).toBe(0);
  expect(out.ask.action.details).toMatchObject({ outside: true });
  expect(await readFile(other, 'utf8')).toBe('x\n');
});

test.skipIf(missing)('a command cannot read the keys of Netro Code', async () => {
  const engine = await shop.start(await shop.project('app'));
  const secret = join(shop.root, 'home', 'key');
  await mkdir(join(shop.root, 'home'), { recursive: true });
  await writeFile(secret, 'the-main-key');
  await chmod(secret, 0o644);
  const { output } = await run(engine, `cat "${secret}"; echo end`);
  expect(output).toContain('end');
  expect(output).not.toContain('the-main-key');
});

test.skipIf(missing)('a command reaches no site that is not allowed', async () => {
  const seen: string[] = [];
  const server = createServer((request, answer) => {
    seen.push(request.url!);
    answer.end('hello');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    const engine = await shop.start(await shop.project('app'));
    const { port } = server.address() as AddressInfo;
    const local = await run(engine, `curl -sS --max-time 5 http://127.0.0.1:${port}/`);
    expect(local.exit).not.toBe(0);
    const site = await run(engine, 'curl -sS --max-time 5 https://not-allowed.example');
    expect(site.sandbox).toContain('reach not-allowed.example');
    expect(seen).toEqual([]);
    // Allowed now, though there is no such site.
    await engine.setSites(['https://not-allowed.example/some/page']);
    expect(await engine.sites()).toEqual(['not-allowed.example']);
    const again = await run(engine, 'curl -sS --max-time 5 https://not-allowed.example');
    expect(again.sandbox ?? '').not.toContain('did not let it reach');
  } finally {
    server.close();
  }
});

test('says what the agent can do about it', () => {
  const marked =
    '<sandbox_violations>\ndeny network-outbound example.com:443 (host is not on the allow list)\ndeny network-outbound example.com:443 (host is not on the allow list)\ndeny network-outbound a.test:8080 (x)\n</sandbox_violations>';
  expect(keptFrom(marked, '')).toContain('reach example.com, a.test:8080.');
  expect(keptFrom('', 'all fine')).toBeUndefined();
  expect(siteOf('https://Example.com/a')).toBe('example.com');
  for (const wrong of ['*', '*.com', 'com', 'a b.com', '-', 'localhost', '10.0.0.1'])
    expect(() => siteOf(wrong), wrong).toThrow('is not a site');
});
