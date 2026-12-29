import type { Id, JobStatus, Json, TrailStep } from '@netro-runtime/contracts';
import type { Ask, Engine } from './engine.js';
import { messageOf } from './problem.js';
import { changesOf, listOf } from './review.js';
import { files, type Line, linesOf, plain } from './words.js';

/** Something that is over, and does not change any more. */
export type Entry =
  | { type: 'user' | 'answer' | 'note' | 'problem'; text: string }
  | { type: 'steps'; lines: Line[] }
  | { type: 'details'; title: string; text: string };

export interface Now {
  /** Nothing is going on, it works, it waits for a yes or no, or it can be carried on. */
  state: 'idle' | 'working' | 'asking' | 'held';
  /** Why it can be carried on, for "held". */
  why?: string;
  steps: TrailStep[];
  /** The answer so far. */
  text: string;
  asks: Ask[];
  since: number;
  cost: { total: number; all: boolean };
}

/**
 * One chat with Netro Code: what was said and done, and what goes on now. A screen shows it, and
 * passes on what the person does.
 */
export class Conversation {
  readonly entries: Entry[] = [];
  now: Now = {
    state: 'idle',
    steps: [],
    text: '',
    asks: [],
    since: 0,
    cost: { total: 0, all: true },
  };
  private chatId: Id | undefined;
  private jobId: Id | undefined;
  /** Steps that are shown among the entries already. */
  private shown = 0;
  private following: Promise<void> = Promise.resolve();
  private last: { jobId: Id; steps: TrailStep[] } | undefined;

  constructor(
    readonly engine: Engine,
    private readonly changed: () => void,
  ) {}

  get id(): Id | undefined {
    return this.chatId;
  }

  add(...entries: Entry[]): void {
    this.entries.push(...entries);
    this.changed();
  }

  private set(now: Partial<Now>): void {
    this.now = { ...this.now, ...now };
    this.changed();
  }

  /** Shows an earlier chat, and what is not finished in it. */
  async open(chatId: Id): Promise<void> {
    const { runtime, scope } = this.engine;
    this.chatId = chatId;
    const [unfinished] = (await this.engine.unfinished(chatId)).slice(-1);
    const trails = await runtime.trails.inChat(scope.workspaceId, chatId);
    const entries: Entry[] = [];
    let after: string | undefined;
    do {
      const page = await runtime.chats.messages(scope, chatId, after);
      for (const { from, text, jobId } of page.items) {
        if (from === 'user') entries.push({ type: 'user', text: plain(text) });
        else {
          const steps = (jobId !== undefined && trails[jobId]?.steps) || [];
          if (jobId !== undefined && steps.length > 0) this.last = { jobId, steps };
          const lines = linesOf(steps, this.engine.project.root);
          if (lines.length > 0 && jobId !== unfinished?.jobId)
            entries.push({ type: 'steps', lines });
          entries.push({ type: 'answer', text: plain(text) });
        }
      }
      after = page.next;
    } while (after !== undefined);
    this.add(...entries);
    this.set({ cost: await this.engine.cost(chatId) });
    if (unfinished) {
      this.jobId = unfinished.jobId;
      const steps = trails[unfinished.jobId]?.steps ?? [];
      this.last = { jobId: unfinished.jobId, steps };
      this.set({ steps });
      await this.rested(unfinished.status);
    }
  }

  /** A new message, or another direction for what is being done. */
  async send(text: string): Promise<void> {
    const { runtime, scope } = this.engine;
    this.add({ type: 'user', text: plain(text) });
    try {
      if (this.jobId !== undefined && this.now.state !== 'idle') {
        const status = await this.engine.status(this.jobId);
        if (status !== 'done' && status !== 'stopped' && status !== 'failed') {
          this.set({ state: 'working', asks: [] });
          await runtime.jobs.redirect(scope, this.jobId, text);
          this.follow(this.jobId);
          return;
        }
      }
      this.set({ state: 'working', steps: [], text: '', asks: [], since: Date.now() });
      this.shown = 0;
      const job = await this.engine.send(text, this.chatId);
      this.chatId = job.chatId;
      this.jobId = job.id;
      this.follow(job.id);
    } catch (error) {
      this.set({ state: 'idle' });
      this.add({ type: 'problem', text: messageOf(error) });
    }
  }

  private follow(jobId: Id): void {
    this.following = this.following
      .then(() => this.watch(jobId))
      .catch((error: unknown) => {
        this.set({ state: 'idle' });
        this.add({ type: 'problem', text: messageOf(error) });
      });
  }

  /** Until it rests. A screen need not wait for this. */
  settled(): Promise<void> {
    return this.following;
  }

  private async watch(jobId: Id): Promise<void> {
    this.set({ state: 'working', since: this.now.since || Date.now() });
    let status: JobStatus;
    do {
      for await (const event of await this.engine.watch(jobId)) {
        if (event.type === 'trail') {
          const { steps } = event.trail;
          this.last = { jobId, steps };
          this.set({ steps, text: plain(event.text) });
        } else if (event.type === 'text') this.set({ text: this.now.text + plain(event.text) });
        else if (event.type === 'error') this.set({ why: event.message });
      }
      status = await this.engine.status(jobId);
      if (status === 'waiting' && (await this.engine.answerAlone(jobId))) status = 'running';
      if (status === 'running' || status === 'queued') {
        await new Promise((done) => setTimeout(done, 30));
      }
    } while (status === 'running' || status === 'queued');
    // It may have been told to go on meanwhile.
    if (this.jobId === jobId) await this.rested(status);
  }

  private async rested(status: JobStatus): Promise<void> {
    const jobId = this.jobId!;
    const cost = await this.engine.cost(this.chatId!);
    if (status === 'waiting') {
      const asks = await this.engine.waiting(jobId);
      this.set({ state: 'asking', asks, cost });
      return;
    }
    const lines = linesOf(this.now.steps, this.engine.project.root).slice(this.shown);
    this.shown += lines.length;
    if (lines.length > 0) this.entries.push({ type: 'steps', lines });
    if (status === 'done' || status === 'stopped') {
      const text = status === 'done' ? await this.answerOf(jobId) : '';
      if (text !== '') this.entries.push({ type: 'answer', text });
      if (status === 'stopped') this.entries.push({ type: 'note', text: 'Stopped.' });
      if (this.engine.mode === 'auto') await this.addChanges(jobId);
      this.set({ state: 'idle', steps: [], text: '', asks: [], cost, since: 0 });
      return;
    }
    const why = {
      // The runtime knows nothing about the screen.
      failed: (this.now.why ?? 'Something went wrong.').replace(
        / Press Try again.*in Settings\.$/,
        ' /limits changes how much a task may use.',
      ),
      paused: (await this.answerOf(jobId)) || 'This was not finished.',
    }[status as 'failed' | 'paused'];
    this.set({ state: 'held', why: plain(why), text: '', asks: [], cost });
  }

  /** In Auto mode nobody saw the changes before they were made. */
  private async addChanges(jobId: Id): Promise<void> {
    const { steps } = this.engine;
    const own = (await steps.list(this.chatId)).filter((step) => step.jobId === jobId);
    const changed = await changesOf(steps, own.reverse());
    if (changed.length === 0) return;
    const text = `It changed ${files(changed.length)}. /review goes through what to keep, and /undo goes back.\n${listOf(changed)}`;
    this.entries.push({ type: 'note', text });
  }

  private async answerOf(jobId: Id): Promise<string> {
    const row = await this.engine.runtime.db
      .selectFrom('messages')
      .select('text')
      .where((is) => is.and({ jobId, from: 'agent' }))
      .orderBy('seq', 'desc')
      .limit(1)
      .executeTakeFirst();
    return plain(row?.text ?? '').trim();
  }

  /** After a yes or no. The task goes on once nothing waits any more. */
  private async answered(work: Promise<void>): Promise<void> {
    try {
      await work;
    } catch (error) {
      this.add({ type: 'problem', text: (error as Error).message });
    }
    const asks = await this.engine.waiting(this.jobId!);
    if (asks.length > 0) return this.set({ asks });
    this.set({ state: 'working', asks: [] });
    this.follow(this.jobId!);
  }

  answer(ask: Ask, answer: 'allow' | 'deny', always = false): Promise<void> {
    return this.answered(this.engine.answer(ask, answer, always));
  }

  answerParts(ask: Ask, chosen: boolean[]): Promise<void> {
    return this.answered(this.engine.answerParts(ask, chosen));
  }

  /** Goes on with a task that failed or was not finished. */
  async carryOn(): Promise<void> {
    const { runtime, scope } = this.engine;
    const jobId = this.jobId;
    if (jobId === undefined || this.now.state !== 'held') return;
    const { why: _, ...now } = this.now;
    this.now = now;
    this.set({ state: 'working', since: Date.now() });
    if ((await this.engine.status(jobId)) === 'failed') await runtime.jobs.retry(scope, jobId);
    else await runtime.jobs.resume(scope, jobId);
    this.follow(jobId);
  }

  /** Nothing more is started once this is done. */
  async stop(): Promise<void> {
    if (this.jobId === undefined || this.now.state === 'idle') return;
    const { runtime, scope } = this.engine;
    const { state } = this.now;
    await runtime.jobs.stop(scope, this.jobId);
    // Nobody follows one that was resting.
    if (state !== 'working') await this.rested('stopped');
  }

  /** What the last task did, with what each step gave back. */
  async details(): Promise<void> {
    const { last } = this;
    const tools = (last?.steps ?? []).filter((step) => step.type === 'tool');
    if (!last || tools.length === 0)
      return this.add({ type: 'note', text: 'There are no steps to show.' });
    for (const step of tools) {
      const result = await this.engine.result(last.jobId, step.id);
      const [line] = linesOf([step], this.engine.project.root);
      const text = plain(resultText(result) || step.problem || 'It gave nothing back.');
      this.entries.push({ type: 'details', title: line!.text, text: shortened(text) });
    }
    this.changed();
  }
}

const mostLines = 40;

function shortened(text: string): string {
  const lines = text.trimEnd().split('\n');
  if (lines.length <= mostLines) return lines.join('\n');
  const left = lines.length - mostLines;
  const half = mostLines / 2;
  return [...lines.slice(0, half), `[${left} more lines]`, ...lines.slice(-half)].join('\n');
}

/** The part of a result that a person wants to read. */
function resultText(result: Json | undefined): string {
  if (result === undefined || result === null) return '';
  if (typeof result !== 'object' || Array.isArray(result)) return JSON.stringify(result, null, 2);
  const { output, text, exit, stopped } = result;
  if (typeof output === 'string') {
    const end = typeof stopped === 'string' ? stopped : `It ended with ${String(exit)}.`;
    return `${output.trimEnd()}\n${end}`.trim();
  }
  return typeof text === 'string' ? text : JSON.stringify(result, null, 2);
}
