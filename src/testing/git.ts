import { execFileSync } from 'node:child_process';
import type { Ask, Engine } from '../code/engine.js';
import { rest, say, type Workshop } from './engine.js';

/** A project with one commit, and git to look at it. */
export async function repo(shop: Workshop, files: Record<string, string>, branch = 'work') {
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

export type Use = [string, object];

/** Says yes to everything but what `no` picks, and gives back all that was asked. */
export async function go(
  shop: Workshop,
  engine: Engine,
  uses: Use[],
  chatId?: string,
  no?: (ask: Ask) => boolean,
) {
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
