import { execFile } from 'node:child_process';
import { cp, mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Id, TrailStep } from '@netro-runtime/contracts';
import type { Ask, Engine } from '../code/engine.js';
import { git } from '../code/git.js';
import { type Project, projectAt, trust } from '../code/project.js';
import { linesOf } from '../code/words.js';

export const tasksFolder = fileURLToPath(new URL('../../tasks', import.meta.url));

/** A small project with a request, and how to see whether it was done right. */
export interface Task {
  name: string;
  kind: 'fix' | 'add' | 'change' | 'ask';
  request: string;
  /** For a question: patterns that all have to be in the answer. */
  answer?: string[];
  /** Files that the right solution takes away. */
  gone?: string[];
}

export interface Result {
  name: string;
  right: boolean;
  /** In dollars, or null if a price is not known. */
  cost: number | null;
  seconds: number;
  /** How many tools it used. */
  steps: number;
  /** What was wrong. */
  why?: string;
  /** What it did, a line for each step. Only if it was wrong. */
  did?: string[];
}

export async function allTasks(): Promise<Task[]> {
  const names = (await readdir(tasksFolder, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name)
    .sort();
  return Promise.all(
    names.map(async (name) => ({
      name,
      ...(JSON.parse(await readFile(join(tasksFolder, name, 'task.json'), 'utf8')) as Omit<
        Task,
        'name'
      >),
    })),
  );
}

/** A fresh copy of the project of a task, so that no run sees another. */
export async function workplace({ name }: Task) {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'netro-task-')));
  const root = join(folder, name);
  await cp(join(tasksFolder, name, 'project'), root, { recursive: true });
  for (const words of [
    ['init', '--quiet', '--initial-branch=work'],
    ['add', '.'],
    [
      ...['-c', 'user.name=Netro', '-c', 'user.email=tasks@netro.invalid'],
      ...['-c', 'commit.gpgsign=false', 'commit', '--quiet', '--message=Start'],
    ],
  ]) {
    const { code, error } = await git(root, words);
    if (code !== 0) throw new Error(error);
  }
  const project = await projectAt(root, join(folder, 'home'));
  await trust(project);
  return {
    project,
    end: () => rm(folder, { recursive: true, force: true, maxRetries: 10 }),
  };
}

const run = (root: string, words: string[]) =>
  new Promise<string | undefined>((done) =>
    execFile(process.execPath, words, { cwd: root, timeout: 60_000 }, (error, out, problem) =>
      done(error ? `${out}\n${problem}`.trim() || error.message : undefined),
    ),
  );

/** What is wrong with the work, or nothing if it is right. */
export async function check(
  task: Task,
  { root }: Project,
  answer: string,
): Promise<string | undefined> {
  if (task.answer) {
    const { out } = await git(root, ['status', '--porcelain']);
    if (out.length > 0) return `It changed files:\n${out.toString('utf8')}`;
    const missing = task.answer.find((pattern) => !new RegExp(pattern, 'i').test(answer));
    return missing === undefined ? undefined : `Not in the answer: ${missing}\n${answer}`;
  }
  // Only now, so that it cannot be read before.
  await cp(join(tasksFolder, task.name, 'check.test.js'), join(root, 'check.test.js'));
  return run(root, ['--test', '--test-reporter=spec', 'check.test.js']);
}

/** Without a sandbox, only the commands that a test or a script of the task needs. */
export const isHarmless = (command: string) =>
  /^\s*(npm (run )?test|node( --test)?( [\w./*-]+)*)\s*$/.test(command) && !/\.\.\//.test(command);

function mayDo({ action }: Ask): boolean {
  if (action.name !== 'folders.run_command') return action.name.startsWith('folders.');
  const { command, outside } = action.details as { command: string; outside: boolean };
  return !outside || isHarmless(command);
}

/** Says what a person would say, until the task ends or the time is over. */
async function finish(engine: Engine, jobId: Id, end: number): Promise<string | undefined> {
  const { runtime, scope } = engine;
  let problem: string | undefined;
  const timer = setTimeout(
    () => {
      problem = 'It took too long.';
      runtime.jobs.stop(scope, jobId).catch(() => undefined);
    },
    Math.max(0, end - Date.now()),
  );
  try {
    for (;;) {
      for await (const event of await engine.watch(jobId))
        if (event.type === 'error') problem ??= event.message;
      const status = await engine.status(jobId);
      if (status === 'waiting') {
        for (const ask of await engine.waiting(jobId))
          await engine.answer(ask, mayDo(ask) ? 'allow' : 'deny');
      } else if (status === 'running' || status === 'queued') {
        await new Promise((done) => setTimeout(done, 50));
      } else if (status === 'done') return undefined;
      else return problem ?? `It ended as "${status}".`;
    }
  } finally {
    clearTimeout(timer);
  }
}

/** Has Netro Code do a task, and looks at what came out. */
export async function perform(
  task: Task,
  open: (project: Project) => Promise<Engine>,
  minutes: number,
): Promise<Result> {
  const place = await workplace(task);
  const from = Date.now();
  try {
    const engine = await open(place.project);
    let problem: string | undefined;
    let answer = '';
    let cost: number | null = null;
    let steps: TrailStep[] = [];
    try {
      const { id, chatId } = await engine.send(task.request);
      problem = await finish(engine, id, from + minutes * 60_000);
      const { db, trails } = engine.runtime;
      const row = await db
        .selectFrom('messages')
        .select('text')
        .where((is) => is.and({ jobId: id, from: 'agent' }))
        .orderBy('seq', 'desc')
        .executeTakeFirst();
      answer = row?.text ?? '';
      const found = await engine.cost(chatId);
      cost = found.all ? found.total : null;
      const trail = (await trails.inChat(engine.scope.workspaceId, chatId))[id];
      steps = trail?.steps ?? [];
    } finally {
      await engine.close();
    }
    const seconds = Math.round((Date.now() - from) / 1000);
    const why = problem ?? (await check(task, place.project, answer));
    return {
      name: task.name,
      right: why === undefined,
      cost,
      seconds,
      steps: steps.filter(({ type }) => type === 'tool').length,
      ...(why !== undefined && {
        why: why.slice(0, 4000),
        did: linesOf(steps, place.project.root).map(
          ({ state, text, problem }) => `${state}: ${text}${problem ? `: ${problem}` : ''}`,
        ),
      }),
    };
  } finally {
    await place.end();
  }
}
