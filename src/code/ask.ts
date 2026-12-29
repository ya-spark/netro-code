import { text as readAll } from 'node:stream/consumers';
import type { Id, JobStatus } from '@netro-runtime/contracts';
import type { Ask, Engine, Limits } from './engine.js';
import type { Mode } from './mode.js';
import { Problem } from './problem.js';
import { changesOf } from './review.js';

/** How a script knows what happened, without reading the answer. */
export const exits = { done: 0, problem: 1, needsPerson: 2 } as const;

/** What a script gets with `--json`. New names can come, but these stay. */
export interface Outcome {
  /** "needs a person" is for something that has to be asked, and for a limit. */
  state: 'done' | 'needs a person' | 'problem';
  answer: string;
  /** What went wrong, or what it needs. */
  problem?: string;
  /** To go on with --chat. */
  chat: Id;
  changed: { path: string; kind: 'new' | 'changed' | 'deleted' }[];
  /** What it wanted to do and may not without a person. */
  notAllowed: string[];
  /** In dollars, or null if a price is not known. */
  cost: number | null;
  seconds: number;
}

export interface AskOptions {
  mode: Mode;
  chatId?: Id;
  limits?: Partial<Limits>;
  /** Gets the answer as it comes. */
  write?: (text: string) => void;
  /** Ends the work when it is told to. */
  stop?: AbortSignal;
}

const inAsk =
  'It wanted to change something or run a command, which has to be asked first. --mode auto lets it do that in the project.';

/** Does one task with nobody there to answer, and says what came out. */
export async function ask(engine: Engine, text: string, options: AskOptions): Promise<Outcome> {
  const { mode, chatId, write = () => {}, stop } = options;
  const from = Date.now();
  const { runtime, scope, steps } = engine;
  engine.useMode(mode);
  const before = await engine.limits();
  if (options.limits) await engine.setLimits(options.limits);
  try {
    const job = await engine.send(text, chatId);
    const end = () => void runtime.jobs.stop(scope, job.id).catch(() => undefined);
    stop?.addEventListener('abort', end, { once: true });
    if (stop?.aborted) end();
    let last = '';
    let problem: string | undefined;
    let needsPerson = false;
    const refused: string[] = [];
    let status: JobStatus;
    for (;;) {
      for await (const event of await engine.watch(job.id)) {
        if (event.type === 'error') problem = event.message;
        // What it said before it used a tool is not the answer, but ends here.
        if (event.type === 'trail' && last !== '' && !last.endsWith('\n')) write((last = '\n'));
        if (event.type === 'text') write((last = event.text));
      }
      status = await engine.status(job.id);
      if (status === 'running' || status === 'queued') {
        await new Promise((done) => setTimeout(done, 30));
        continue;
      }
      if (status !== 'waiting') break;
      if (await engine.answerAlone(job.id)) continue;
      const asks = await engine.waiting(job.id);
      refused.push(...asks.map(whatFor));
      if (mode !== 'auto') {
        needsPerson = true;
        problem = inAsk;
        await runtime.jobs.stop(scope, job.id);
        break;
      }
      // It hears that this is not allowed, and does the rest.
      for (const one of asks) await engine.answer(one, 'deny');
    }
    if (last !== '' && !last.endsWith('\n')) write('\n');
    stop?.removeEventListener('abort', end);

    const answer = await engine.answerOf(job.id);
    if (status === 'paused') {
      needsPerson = true;
      problem = answer || 'This was not finished.';
    } else if (status === 'failed') {
      needsPerson = /stopped to check with you/.test(problem ?? '');
      problem = engine.aboutFailed(problem).replace('/limits changes', '--max-cost changes');
    } else if (status === 'stopped') problem ??= 'It was stopped.';
    // Nothing is left to be carried on. A next message in this chat still knows all of it.
    if (status === 'paused' || status === 'failed') await runtime.jobs.stop(scope, job.id);
    const { total, all } = await engine.cost(job.chatId);
    const own = (await steps.list(job.chatId)).filter((step) => step.jobId === job.id);
    return {
      state: needsPerson ? 'needs a person' : problem === undefined ? 'done' : 'problem',
      answer: status === 'paused' ? '' : answer,
      ...(problem !== undefined && { problem }),
      chat: job.chatId,
      changed: (await changesOf(steps, own.reverse())).map(({ path, kind }) => ({ path, kind })),
      notAllowed: refused,
      cost: all ? total : null,
      seconds: Math.round((Date.now() - from) / 1000),
    };
  } finally {
    if (options.limits) await engine.setLimits(before);
  }
}

const whatFor = ({ action }: Ask): string => {
  const { command } = (action.details ?? {}) as { command?: unknown };
  return typeof command === 'string' ? `Run ${command}` : action.summary;
};

const most = 1_000_000;

/** What another program passes on, such as in: git diff | netro code "Review this" -. */
export async function piped(): Promise<string> {
  const text = await readAll(process.stdin);
  if (text.length > most) {
    throw new Problem('That is too much to pass on at once. Put it in a file, and name the file.');
  }
  return text.trim();
}
