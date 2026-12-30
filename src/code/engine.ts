import { resolve } from 'node:path';
import type {
  Agent,
  Chat,
  Id,
  Job,
  JobEvent,
  JobStatus,
  Json,
  MemoryItem,
  RuleView,
  Scope,
  Waiting,
} from '@netro-runtime/contracts';
import type { Service } from '@netro-gateway/core';
import {
  getOption,
  NetroRuntime,
  type Product,
  productFolder,
  setOption,
} from '@netro-runtime/core';
import { around } from './around.js';
import { Commits } from './commit.js';
import { changing, chosenParts, type Edit, editOf, realPlace } from './edits.js';
import { GitHub, githubWords, withGitHub } from './github.js';
import { guarded } from './git.js';
import { gitWords, withGit } from './git-tools.js';
import { lock } from './lock.js';
import { aboutMode, asksEachTime, forbidden, goesAlone, type Mode } from './mode.js';
import { type ModelChoice, modelName, modelsOf } from './models.js';
import { plugins } from './plugins.js';
import { Problem } from './problem.js';
import { inside, type Project } from './project.js';
import { aboutReviewed, type Changed, changesOf, type Kept, putBack } from './review.js';
import { aboutProject, FolderRules } from './rules.js';
import { codeId, searchWords, withSearch } from './search.js';
import { Sandbox, siteOf } from './sandbox.js';
import { fromOthers, Servers } from './servers.js';
import { homeOf, Setup } from './setup.js';
import type { Spent } from './spent.js';
import { databaseSteps, type Step, Steps } from './steps.js';

// Its warnings are for programmers, and would appear in the middle of an answer.
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const instructions = [
  "You work in the user's code with them. You find your way around the project, make the change they ask for, check it, and tell them what you did.",
  '- Look at the code before you say anything about it or change it. Never guess what a file says.',
  '- Follow the way the project is written already: its names, its style and the libraries it uses.',
  '- Make the smallest change that does all of what was asked. Leave everything else as it is.',
  '- Commit only when the user asks for it, with git_commit.',
  '- Answer in plain, short language. Name the files, with the line where it helps, such as src/date.ts:12.',
].join('\n');

/** What a task may use before it stops to ask. */
export interface Limits {
  steps: number;
  /** In dollars, or null for no limit. */
  cost: number | null;
}
/** What the runtime takes. */
export const mostSteps = 500;
const usualLimits: Limits = { steps: 50, cost: 2 };
const framework = 'langgraph';

const modeOption = 'code.mode';
const sitesOption = 'code.sites';

/** The token for GitHub, for every project, or the one that other programs use too. */
async function tokenOf(project: Project): Promise<string | undefined> {
  return (
    process.env['GH_TOKEN'] ||
    process.env['GITHUB_TOKEN'] ||
    (await Setup.read(homeOf(project))).keyOf('github')
  );
}

interface State {
  mode: Mode;
  /** For chats that have one of their own. */
  ofChats: Map<Id, Mode>;
}
const modeIn = ({ mode, ofChats }: State, chatId: Id | undefined) =>
  (chatId !== undefined && ofChats.get(chatId)) || mode;

/** Something that a person has to say yes or no to. */
export interface Ask extends Waiting {
  /** The change to a file that it would make. */
  edit?: Edit;
  /** The step of the task that waits for it. */
  stepId?: Id;
}

/** So that the agent does not go on as if its work was still there. */
function aboutUndone(all: Step[], chatId?: Id): string {
  const undone = all
    .filter((step) => step.undone && step.kind === 'step' && step.chatId === chatId)
    .slice(-10);
  if (undone.length === 0) return '';
  const list = undone.map(({ title }) => `- ${title}`).join('\n');
  return `The user undid these steps of yours, so the files are as they were before them. Do not do them again unless the user asks:\n${list}`;
}

/** What AI models were used for. */
export interface Used {
  /** In dollars, as an estimate. */
  total: number;
  /** False if a model has no known price. */
  all: boolean;
  /** Tokens that a model read, and those it wrote. */
  input: number;
  output: number;
}

const usedIn = (
  rows: { cost: number | null; inputTokens: number; outputTokens: number }[],
): Used => ({
  total: rows.reduce((sum, { cost }) => sum + (cost ?? 0), 0),
  all: rows.every(({ cost }) => cost !== null),
  input: rows.reduce((sum, { inputTokens }) => sum + inputTokens, 0),
  output: rows.reduce((sum, { outputTokens }) => sum + outputTokens, 0),
});

/**
 * The runtime with the one agent of Netro Code, in one project. Each project has data of its own,
 * so nothing gets from one to another, and two can be open at the same time. It knows nothing about
 * the screen.
 */
export class Engine {
  private constructor(
    readonly project: Project,
    readonly runtime: NetroRuntime,
    readonly agentId: Id,
    /** Of the person. */
    readonly scope: Scope,
    /** What changed files, and how to go back. */
    readonly steps: Steps,
    readonly sandbox: Sandbox,
    readonly github: GitHub,
    readonly servers: Servers,
    private readonly state: State,
    /** What the runtime calls the project. Its chats and memory belong to it. */
    private readonly projectId: Id,
    private readonly unlock: () => void,
  ) {}

  /** Only for a project that the person trusts. */
  static async open(project: Project, options: { github?: Service } = {}): Promise<Engine> {
    const unlock = lock(project.data);
    let runtime: NetroRuntime | undefined;
    let steps: Steps | undefined;
    const state: State = { mode: 'ask', ofChats: new Map() };
    try {
      const rules = new FolderRules(project);
      const sites = async () =>
        (await getOption<string[]>(runtime!.db, runtime!.ownerScope().workspaceId, sitesOption)) ??
        [];
      const sandbox = new Sandbox(project, sites);
      const github = new GitHub(project, {
        token: () => tokenOf(project),
        ...(options.github && { service: options.github }),
      });
      const commits = () => new Commits(project, steps!);
      const product: Product = {
        sandbox,
        steps: databaseSteps,
        forbid: async ({ action, chatId }) => forbidden(modeIn(state, chatId), action),
        profile: async (scope) => {
          const { chatId } = await runtime!.projects.around(scope);
          const all = await steps!.all();
          const parts = [
            await aboutProject(project),
            aboutMode(modeIn(state, chatId)),
            aboutUndone(all, chatId),
            await aboutReviewed(steps!, all, chatId),
          ];
          return parts.filter(Boolean).join('\n\n');
        },
        beside: (gateways) =>
          withGitHub(
            withGit(
              withSearch(fromOthers(gateways), project, () => runtime!.gate),
              { project, runtime: () => runtime!, steps: () => steps!, commits },
            ),
            { runtime: () => runtime!, commits, hub: github },
          ),
        toolWords: (id, tool) =>
          id === codeId ? { ...searchWords, ...gitWords, ...githubWords }[tool] : undefined,
        around: (gateways) =>
          around(gateways, {
            project,
            rules,
            runtime: () => runtime!,
            steps: () => steps!,
          }),
      };
      runtime = await NetroRuntime.open({
        folder: productFolder('netro-code', project.data),
        packages: await plugins(),
        product,
      });
      steps = new Steps(runtime.db, project);
      await steps.begin();
      const scope = runtime.ownerScope();
      const [known] = await runtime.projects.list(scope);
      const projectId = known?.id ?? (await runtime.projects.add(scope, project.name));
      state.mode = (await getOption<Mode>(runtime.db, scope.workspaceId, modeOption)) ?? 'ask';
      await startHeld(runtime, scope);
      // One more question to the model after each message would cost more than it helps here.
      await runtime.learner.setLearning(scope, false);
      if (!known) await setLimits(runtime, scope, usualLimits);
      const agentId = await agentIn(runtime, scope);
      await giveFolder(runtime, scope, agentId, project.root);
      const servers = new Servers(
        () => runtime!,
        () => Setup.read(homeOf(project)),
      );
      await servers.connect(scope, agentId);
      return new Engine(
        project,
        runtime,
        agentId,
        scope,
        steps,
        sandbox,
        github,
        servers,
        state,
        projectId,
        unlock,
      );
    } catch (error) {
      await runtime?.stop().catch(() => undefined);
      await runtime?.close();
      unlock();
      throw error;
    }
  }

  get mode(): Mode {
    return this.state.mode;
  }

  /** The last thing that it said in a task. */
  async answerOf(jobId: Id): Promise<string> {
    const row = await this.runtime.db
      .selectFrom('messages')
      .select('text')
      .where((is) => is.and({ jobId, from: 'agent' }))
      .orderBy('seq', 'desc')
      .limit(1)
      .executeTakeFirst();
    return (row?.text ?? '').trim();
  }

  /** Why a task failed, for a person. The runtime knows nothing about what there is here. */
  aboutFailed(why = 'Something went wrong.'): string {
    return why.replace(
      / Press Try again.*in Settings\.$/,
      ' /limits changes how much a task may use.',
    );
  }

  /** Only until this is closed, and only for one chat if there is one. */
  useMode(mode: Mode, chatId?: Id): void {
    if (chatId === undefined) this.state.mode = mode;
    else this.state.ofChats.set(chatId, mode);
  }

  modeOf(chatId: Id | undefined): Mode {
    return modeIn(this.state, chatId);
  }

  /** An empty chat, for a program that needs one before there is a message. */
  async newChat(title: string): Promise<Id> {
    const { chats, projects } = this.runtime;
    const { id } = await chats.create(this.scope, { agentId: this.agentId, title });
    await projects.take(this.scope, this.projectId, id);
    return id;
  }

  /** Counts from the next action, also in the middle of a task. */
  async setMode(mode: Mode): Promise<void> {
    this.state.mode = mode;
    await setOption(this.runtime.db, this.scope.workspaceId, modeOption, mode);
  }

  /** The sites that commands in the sandbox may reach, beside the usual ones for libraries. */
  async sites(): Promise<string[]> {
    return (await getOption<string[]>(this.runtime.db, this.scope.workspaceId, sitesOption)) ?? [];
  }

  /** Counts from the next command. Only a person may change it. */
  async setSites(sites: string[]): Promise<void> {
    const wanted = [...new Set(sites.map(siteOf))].sort();
    await setOption(this.runtime.db, this.scope.workspaceId, sitesOption, wanted);
  }

  /** What is being worked on waits, and can go on after the next start. */
  close(): Promise<void> {
    this.closing ??= this.end();
    return this.closing;
  }
  private closing: Promise<void> | undefined;

  private async end(): Promise<void> {
    await holdAll(this.runtime, this.scope);
    await this.runtime.stop();
    await this.runtime.close();
    await this.github.close();
    this.unlock();
  }

  async useModel(model: ModelChoice): Promise<void> {
    await (await this.runtime.plugins.use('agents')).update(this.scope, this.agentId, { model });
  }

  async model(): Promise<ModelChoice | undefined> {
    const agents = await this.runtime.plugins.use('agents');
    return (await agents.get(this.scope, this.agentId))?.model;
  }

  /** Changes some settings of a plugin, such as a key, and keeps the others. */
  async set(pluginId: string, changed: { [name: string]: Json }): Promise<void> {
    const forms = await this.runtime.pluginForms(this.scope);
    const values = forms.find(({ id }) => id === pluginId)?.settings?.values ?? {};
    await this.runtime.saveSettings(this.scope, pluginId, { ...values, ...changed });
  }

  /** Without a chat, it starts a new one. */
  send(text: string, chatId?: Id): Promise<Job> {
    const { agentId, projectId } = this;
    return this.runtime.jobs.send(this.scope, {
      agentId,
      text,
      ...(chatId === undefined ? { projectId } : { chatId }),
    });
  }

  /** What a task waits for. */
  async waiting(jobId: Id): Promise<Ask[]> {
    const waiting = await this.runtime.rules.waiting(this.scope);
    const calls = await this.runtime.db
      .selectFrom('calls')
      .select(['approvalId', 'callId'])
      .where((is) => is.and({ jobId, state: 'waiting' }))
      .execute();
    const own = waiting.filter((one) => calls.some((call) => call.approvalId === one.approvalId));
    return Promise.all(
      own.map(async (one) => {
        const edit = await editOf(this.project, one.action);
        // For those, no "always" is offered.
        const suggested = asksEachTime(one.action) ? [] : one.suggested;
        const callId = calls.find((call) => call.approvalId === one.approvalId)?.callId;
        const stepId = callId?.startsWith(`${jobId}/`) ? callId.slice(jobId.length + 1) : undefined;
        return { ...one, suggested, ...(edit && { edit }), ...(stepId && { stepId }) };
      }),
    );
  }

  /**
   * In Auto mode, says yes to what may be done without the person. Whether nothing waits for them
   * any more.
   */
  async answerAlone(jobId: Id, chatId?: Id): Promise<boolean> {
    const asks = await this.waiting(jobId);
    let left = asks.length;
    for (const ask of asks) {
      // Looked at each time, because the person may change it at any moment.
      if (this.modeOf(chatId) !== 'auto' || !goesAlone(ask.action)) continue;
      if (await this.isGuarded(ask.action)) continue;
      await this.answer(ask, 'allow');
      left--;
    }
    return left === 0;
  }

  /** Whether it changes a file that decides what git runs by itself, outside of the sandbox. */
  private async isGuarded({ name, details }: Ask['action']): Promise<boolean> {
    const { root, git } = this.project;
    const names = changing[name.replace(/^folders\./, '')];
    if (!git || !names) return false;
    const guards = await guarded(root);
    const given = details as Record<string, unknown>;
    for (const one of names) {
      const path = await realPlace(resolve(root, String(given[one])));
      // A folder that has one in it counts too.
      if (guards.some((guard) => inside(guard, path) || inside(path, guard))) return true;
    }
    return false;
  }

  /** What a task may use before it stops to ask. No cost is no limit. */
  async limits(): Promise<Limits> {
    const forms = await this.runtime.pluginForms(this.scope);
    const values = forms.find(({ id }) => id === framework)?.settings?.values;
    const { jobCap } = await this.runtime.costs.summary(this.scope);
    return { steps: Number(values?.['maxSteps'] ?? usualLimits.steps), cost: jobCap };
  }

  /** Counts from the next message. Only a person may change it. */
  async setLimits(limits: Partial<Limits>): Promise<void> {
    await setLimits(this.runtime, this.scope, limits);
  }

  /** What this chat changed since the person last looked at it. */
  async toReview(chatId: Id): Promise<Changed[]> {
    return changesOf(this.steps, await this.steps.toReview(chatId));
  }

  /** With an answer for each file of `toReview`. */
  async review(chatId: Id, reviewed: { file: Changed; kept: Kept }[]): Promise<void> {
    const last = (await this.steps.toReview(chatId)).at(-1);
    if (last) await putBack(this.steps, { chatId, jobId: last.jobId }, reviewed);
  }

  /** With `always`, the answer counts from now on, for the same thing in this project. */
  async answer(ask: Ask, answer: 'allow' | 'deny', always = false): Promise<void> {
    const [keep] = ask.suggested;
    if (always && (!keep || asksEachTime(ask.action)))
      throw new Problem('This has to be asked every time.');
    await this.runtime.rules.answer(
      this.scope,
      ask.approvalId,
      answer,
      always && keep ? { agentId: keep.agentId, action: keep.action, only: keep.only } : undefined,
    );
  }

  /** Says yes to some parts of a change to a file, and no to the others. */
  async answerParts(ask: Ask, chosen: boolean[]): Promise<void> {
    if (!ask.edit || !chosen.some(Boolean)) return this.answer(ask, 'deny');
    const all = ask.edit.parts.every((_, at) => chosen[at]);
    const details = all ? undefined : chosenParts(ask.action, ask.edit, chosen);
    await this.runtime.rules.answer(this.scope, ask.approvalId, 'allow', undefined, details);
  }

  /** What a person said "always" to in this project. */
  rules(): Promise<RuleView[]> {
    return this.runtime.rules.list(this.scope);
  }

  async deleteRule(id: Id): Promise<void> {
    await this.runtime.rules.delete(this.scope, id);
  }

  status(jobId: Id): Promise<JobStatus> {
    return this.runtime.jobs.status(this.scope, jobId);
  }

  /** The tasks of a chat that did not end, the oldest first. */
  async unfinished(chatId: Id): Promise<{ jobId: Id; status: JobStatus }[]> {
    const found = await this.runtime.jobs.inChat(this.scope, chatId);
    return found.map(({ job, status }) => ({ jobId: job.id, status }));
  }

  /** What a chat used so far. */
  async cost(chatId: Id): Promise<Used> {
    const rows = await this.runtime.db
      .selectFrom('usage')
      .innerJoin('jobs', 'jobs.id', 'usage.jobId')
      .select(['usage.cost', 'usage.inputTokens', 'usage.outputTokens'])
      .where('jobs.chatId', '=', chatId)
      .execute();
    return usedIn(rows);
  }

  /** What was used in this project, in all of its chats. */
  async usage(): Promise<{ today: Used; all: Used; models: { name: string; used: Used }[] }> {
    const rows = await this.runtime.db.selectFrom('usage').selectAll().execute();
    const day = new Date().toDateString();
    const names = [...new Set(rows.map(modelName))].sort();
    return {
      today: usedIn(rows.filter(({ at }) => new Date(at).toDateString() === day)),
      all: usedIn(rows),
      models: names.map((name) => ({
        name,
        used: usedIn(rows.filter((row) => modelName(row) === name)),
      })),
    };
  }

  /** Each request to an AI model in this project, the oldest first. */
  async spent(): Promise<Spent[]> {
    const rows = await this.runtime.db
      .selectFrom('usage')
      .leftJoin('jobs', 'jobs.id', 'usage.jobId')
      .leftJoin('chats', 'chats.id', 'jobs.chatId')
      .select(['usage.at', 'usage.pluginId', 'usage.model', 'usage.cost'])
      .select(['usage.inputTokens', 'usage.outputTokens', 'jobs.chatId', 'chats.title'])
      .orderBy('usage.at')
      .execute();
    return rows.map((row) => ({
      ...{ at: row.at, model: modelName(row), chatId: row.chatId ?? '', chat: row.title ?? 'Chat' },
      ...{ input: row.inputTokens, output: row.outputTokens, cost: row.cost },
    }));
  }

  /** How much of what the AI model can read at once the last message took. */
  async context(chatId: Id): Promise<{ used: number; size: number } | undefined> {
    const rows = await this.runtime.db
      .selectFrom('usage')
      .innerJoin('jobs', 'jobs.id', 'usage.jobId')
      .select(['usage.jobId', 'usage.inputTokens', 'usage.pluginId', 'usage.model'])
      .where('jobs.chatId', '=', chatId)
      .orderBy('usage.at')
      .execute();
    const last = rows.at(-1);
    if (!last) return undefined;
    const name = modelName(last);
    if (!this.sizes.has(name)) {
      const listed = await modelsOf(this.runtime, last.pluginId).catch(() => []);
      this.sizes.set(name, listed.find(({ id }) => id === last.model)?.contextTokens);
    }
    const size = this.sizes.get(name);
    // Small requests go along with each message, such as whether the work is done.
    const own = rows.filter(({ jobId }) => jobId === last.jobId);
    return size === undefined
      ? undefined
      : { used: Math.max(...own.map(({ inputTokens }) => inputTokens)), size };
  }
  private readonly sizes = new Map<string, number | undefined>();

  /** What a step gave back, word for word, for a person to read. */
  async result(jobId: Id, stepId: Id): Promise<Json | undefined> {
    const row = await this.runtime.db
      .selectFrom('calls')
      .select('result')
      .where((is) => is.and({ jobId, callId: `${jobId}/${stepId}` }))
      .executeTakeFirst();
    return row?.result == null ? undefined : (JSON.parse(row.result) as Json);
  }

  /** The one used last comes first. */
  chats(): Promise<Chat[]> {
    return this.runtime.projects.chats(this.scope, this.projectId);
  }

  /** What it remembers about this project. */
  async memories(): Promise<MemoryItem[]> {
    const memory = await this.runtime.plugins.use('memory');
    const found: MemoryItem[] = [];
    let after: string | undefined;
    do {
      const page = await memory.list(this.scope, after === undefined ? {} : { after });
      found.push(...page.items);
      after = page.next;
    } while (after !== undefined);
    return found;
  }

  async forget(memoryId: Id): Promise<void> {
    await (await this.runtime.plugins.use('memory')).delete(this.scope, memoryId);
  }

  watch(jobId: Id): Promise<AsyncIterable<JobEvent>> {
    return this.runtime.jobs.watch(this.scope, jobId);
  }
}

async function setLimits(runtime: NetroRuntime, scope: Scope, { steps, cost }: Partial<Limits>) {
  if (cost !== undefined) await runtime.costs.setJobCap(scope, cost);
  if (steps === undefined) return;
  const forms = await runtime.pluginForms(scope);
  const values = forms.find(({ id }) => id === framework)?.settings?.values ?? {};
  await runtime.saveSettings(scope, framework, { ...values, maxSteps: steps });
}

const working: JobStatus[] = ['running', 'queued'];

/** Every task that is worked on waits until a person lets it go on. */
async function holdAll(runtime: NetroRuntime, scope: Scope): Promise<void> {
  const rows = await runtime.db
    .selectFrom('jobs')
    .select('id')
    .where('state', '!=', 'ended')
    .execute();
  for (const { id } of rows) {
    const status = await runtime.jobs.status(scope, id).catch(() => undefined);
    if (status && working.includes(status)) await runtime.jobs.pause(scope, id);
  }
}

/** The runtime goes on with unfinished tasks by itself. Here the person is asked first. */
async function startHeld(runtime: NetroRuntime, scope: Scope): Promise<void> {
  await runtime.pause.set(scope.workspaceId, true);
  await runtime.start();
  await holdAll(runtime, scope);
  await runtime.pause.set(scope.workspaceId, false);
  // A yes or no that a task did not hear of before the program ended.
  await runtime.jobs.carryOn();
}

async function agentIn(runtime: NetroRuntime, scope: Scope): Promise<Id> {
  const agents = await runtime.plugins.use('agents');
  const [found] = await agents.list(scope);
  const now: Omit<Agent, 'id' | 'model'> = {
    name: 'Netro Code',
    role: 'Coding assistant',
    instructions,
    gatewayIds: [],
    skillIds: [],
    memoryIds: [],
  };
  if (!found) return (await agents.create(scope, now)).id;
  // A new version may say it better.
  await agents.update(scope, found.id, now);
  return found.id;
}

async function giveFolder(runtime: NetroRuntime, scope: Scope, agentId: Id, path: string) {
  const [given] = await runtime.folders.list(scope, agentId);
  if (given) return;
  await runtime.folders.save(scope, {
    agentId,
    path,
    access: 'ask',
    commands: true,
    trusted: true,
  });
}
