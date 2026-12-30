import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  agent,
  type AgentApp,
  type AgentContext,
  type AgentConnection,
  type ContentBlock,
  methods,
  type PermissionOption,
  PROTOCOL_VERSION,
  RequestError,
  type RequestPermissionRequest,
  type SessionConfigOption,
  type SessionUpdate,
  type Stream,
  type ToolCallContent,
  type ToolKind,
} from '@agentclientprotocol/sdk';
import type { Id } from '@netro-runtime/contracts';
import { contentOf } from './content.js';
import { Conversation, type Entry } from './conversation.js';
import { textOf } from './diff.js';
import { changing } from './edits.js';
import type { Ask, Engine, Used } from './engine.js';
import { type Mode, modes } from './mode.js';
import { modelChoice, modelName } from './models.js';
import type { Opened } from './open.js';
import { messageOf, Problem } from './problem.js';
import { isTrusted, type Project, projectAt, trust } from './project.js';
import { usableModels } from './setup.js';
import { usageMethod } from './spent.js';
import { commands, type Desk, isCommand, runCommand } from './screen/commands.js';
import { linesOf, type ToolStep, usedText } from './words.js';

/** Those that make sense without the screen of a terminal. */
const offered = [
  'review',
  'changes',
  'undo',
  'details',
  'memory',
  'rules',
  'sites',
  'limits',
  'usage',
];

const kinds: Record<string, ToolKind> = {
  ...{ search_code: 'search', find_files: 'search', find_definitions: 'search' },
  ...{ folder_list: 'read', folder_read: 'read', git_changes: 'read', read_github: 'fetch' },
  ...{ folder_write: 'edit', folder_edit: 'edit', folder_move: 'move', folder_delete: 'delete' },
  ...{ run_command: 'execute', git_commit: 'execute', open_pull_request: 'execute' },
};

export interface AcpOptions {
  open: (project: Project) => Promise<Opened>;
  /** The version of this program. */
  version: string;
  home?: string;
}

/** One project that an editor has open, for all of its chats there. */
interface Work {
  project: Project;
  engine: Engine;
}

/**
 * Netro Code for editors and other programs, over the Agent Client Protocol. What is allowed is
 * decided in the same place as for the terminal. Here it is only passed on.
 */
export class AcpServer {
  readonly app: AgentApp;
  private readonly works = new Map<string, Promise<Work>>();
  private readonly sessions = new Map<Id, Session>();

  constructor(private readonly options: AcpOptions) {
    this.app = agent({ name: 'netro-code' })
      .onRequest(methods.agent.initialize, () => ({
        protocolVersion: PROTOCOL_VERSION,
        agentInfo: { name: 'netro-code', title: 'Netro Code', version: options.version },
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: { embeddedContext: true },
          sessionCapabilities: { list: {}, close: {} },
        },
        authMethods: [
          {
            type: 'terminal' as const,
            id: 'setup',
            name: 'Choose an AI model',
            description: 'Asks for a key, or for a model on this computer.',
            args: ['--setup'],
          },
        ],
      }))
      // The setup is another program. What it saved is found when a chat begins.
      .onRequest(methods.agent.authenticate, () => ({}))
      .onRequest(methods.agent.session.new, ({ params, client }) =>
        said(async () => {
          const work = await this.work(params.cwd);
          const id = await work.engine.newChat(newTitle);
          const session = this.start(id, work, client);
          return { sessionId: id, ...(await session.settings()) };
        }),
      )
      .onRequest(methods.agent.session.load, ({ params, client }) =>
        said(async () => {
          const work = await this.work(params.cwd);
          const known = (await work.engine.chats()).some(({ id }) => id === params.sessionId);
          if (!known) throw RequestError.sessionNotFound(params.sessionId);
          const session = this.start(params.sessionId, work, client);
          await session.replay();
          return session.settings();
        }),
      )
      .onRequest(methods.agent.session.list, ({ params }) =>
        said(async () => {
          if (!params.cwd) return { sessions: [] };
          const { engine, project } = await this.work(params.cwd);
          const chats = await engine.chats();
          return {
            sessions: chats
              .filter(({ title }) => title !== newTitle)
              .map(({ id, title, updatedAt }) => ({
                ...{ sessionId: id, cwd: project.root, title, updatedAt },
              })),
          };
        }),
      )
      .onRequest(
        usageMethod,
        (params) => ({ cwd: String((params as { cwd?: unknown } | null)?.cwd) }),
        ({ params }) =>
          said(async () => ({ spent: await (await this.work(params.cwd)).engine.spent() })),
      )
      .onRequest(methods.agent.session.close, async ({ params }) => {
        await this.sessions.get(params.sessionId)?.cancel();
        this.sessions.delete(params.sessionId);
      })
      .onRequest(methods.agent.session.prompt, ({ params }) =>
        said(async () => ({
          stopReason: await this.session(params.sessionId).prompt(textIn(params.prompt)),
        })),
      )
      .onNotification(methods.agent.session.cancel, ({ params }) =>
        this.sessions.get(params.sessionId)?.cancel(),
      )
      .onRequest(methods.agent.session.setMode, ({ params }) =>
        said(async () => {
          await this.session(params.sessionId).setMode(params.modeId);
          return {};
        }),
      )
      .onRequest(methods.agent.session.setConfigOption, ({ params }) =>
        said(async () => {
          const session = this.session(params.sessionId);
          const value = String(params.value);
          if (params.configId === 'mode') await session.setMode(value);
          else if (params.configId === 'model') await session.setModel(value);
          else throw RequestError.invalidParams(undefined, 'There is no such option.');
          return { configOptions: await session.configOptions() };
        }),
      );
  }

  private session(id: Id): Session {
    const found = this.sessions.get(id);
    if (!found) throw RequestError.sessionNotFound(id);
    return found;
  }

  private start(id: Id, work: Work, client: AgentContext): Session {
    const session = new Session(id, work, client);
    this.sessions.set(id, session);
    return session;
  }

  /** Each project is opened once, however many chats there are in it. */
  private async work(cwd: string): Promise<Work> {
    if (!isAbsolute(cwd)) throw RequestError.invalidParams(undefined, 'Give the whole path.');
    const project = await projectAt(cwd, this.options.home);
    let found = this.works.get(project.data);
    if (!found) {
      found = this.open(project);
      this.works.set(project.data, found);
      // So that the next try finds what was set up in the meantime.
      found.catch(() => this.works.delete(project.data));
    }
    return found;
  }

  private async open(project: Project): Promise<Work> {
    const { engine, needsSetup } = await this.options.open(project);
    if (!needsSetup) return { project, engine };
    await engine.close();
    throw RequestError.authRequired(
      undefined,
      'Netro Code needs an AI model. Run "netro code" in a terminal to set one up.',
    );
  }

  /** What is being worked on waits, and can go on after the next start. */
  async close(): Promise<void> {
    for (const found of this.works.values()) {
      const work = await found.catch(() => undefined);
      if (!work) continue;
      for (const { id, title } of await work.engine.chats())
        if (title === newTitle) await work.engine.runtime.chats.delete(work.engine.scope, id);
      await work.engine.close();
    }
    this.works.clear();
    this.sessions.clear();
  }

  /** Until the other side is gone. */
  async serve(stream: Stream): Promise<void> {
    const connection: AgentConnection = this.app.connect(stream);
    await connection.closed;
    await this.close();
  }
}

/** Of a chat that nothing was said in yet. */
const newTitle = 'New chat';

/** What a person can read goes to them. Only the words of our own mistakes are kept back. */
async function said<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RequestError) throw error;
    if (!(error instanceof Problem)) console.error(error);
    throw RequestError.internalError(undefined, messageOf(error));
  }
}

/** The words of a message, with the files that go with it. */
function textIn(blocks: ContentBlock[]): string {
  const parts = blocks.map((block) => {
    if (block.type === 'text') return block.text;
    if (block.type === 'resource_link') return placeOf(block.uri);
    if (block.type === 'resource' && 'text' in block.resource)
      return `\n\n${placeOf(block.resource.uri)}:\n${block.resource.text}\n\n`;
    throw RequestError.invalidParams(undefined, 'Netro Code can take only text for now.');
  });
  return parts.join('').trim();
}

function placeOf(uri: string): string {
  if (!uri.startsWith('file:')) return uri;
  const url = new URL(uri);
  const lines = /^#L(\d+)(?:[:-]L?(\d+))?$/.exec(url.hash);
  url.hash = '';
  url.search = '';
  const path = fileURLToPath(url);
  return lines ? `${path}, lines ${lines[1]} to ${lines[2] ?? lines[1]}` : path;
}

type Outcome = 'end_turn' | 'cancelled' | 'max_turn_requests';

/** One chat, as an editor shows it. */
class Session {
  private readonly chat: Conversation;
  /** What was sent of each step, so that only news goes out. */
  private readonly steps = new Map<string, string>();
  private text = '';
  private entries = 0;
  private quiet = false;
  private cancelled = false;
  private named = false;
  /** Everything goes out in the order it happened. */
  private last: Promise<void> = Promise.resolve();
  private readonly shown = new Set<Id>();
  private used: Used | undefined;

  constructor(
    private readonly id: Id,
    private readonly work: Work,
    private readonly client: AgentContext,
  ) {
    this.chat = new Conversation(
      work.engine,
      () => this.changed(),
      (text) => text,
    );
    this.chat.begin(id);
  }

  private send(update: SessionUpdate | (() => Promise<SessionUpdate | undefined>)): void {
    this.last = this.last
      .then(async () => {
        const one = typeof update === 'function' ? await update() : update;
        if (one)
          await this.client.notify(methods.client.session.update, {
            sessionId: this.id,
            update: one,
          });
      })
      // Nobody listens any more, or a copy of a file is gone.
      .catch(() => undefined);
  }

  private say(text: string): void {
    if (text === '') return;
    this.send({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
  }

  private offer(): void {
    const availableCommands = offered.map((name) => ({
      name,
      description: commands[name]!.about,
      ...(['sites', 'limits'].includes(name) && { input: { hint: 'What to change' } }),
    }));
    this.send({ sessionUpdate: 'available_commands_update', availableCommands });
  }

  /** The steps and the text of what goes on, and what is over since the last time. */
  private changed(): void {
    if (this.quiet) return;
    const { now, entries } = this.chat;
    for (const step of now.steps) if (step.type === 'tool') this.step(step);
    if (now.text !== this.text) {
      // Another text begins after a step.
      const goesOn = this.text !== '' && now.text.startsWith(this.text);
      this.say(goesOn ? now.text.slice(this.text.length) : now.text);
      if (now.text !== '') this.text = now.text;
    }
    for (const entry of entries.slice(this.entries)) this.over(entry);
    this.entries = entries.length;
    this.usage();
  }

  /** The standard has the size of the last message and the cost. The tokens go along for our own. */
  private usage(): void {
    const { cost } = this.chat.now;
    if (cost === this.used || cost.input + cost.output === 0) return;
    this.used = cost;
    const { total, all, input, output } = cost;
    this.send(async () => {
      const context = await this.work.engine.context(this.id);
      return (
        context && {
          ...{ sessionUpdate: 'usage_update', ...context },
          ...(all && { cost: { amount: total, currency: 'USD' } }),
          _meta: { 'netro.used': { text: usedText(cost), input, output } },
        }
      );
    });
  }

  private over(entry: Entry): void {
    if (entry.type === 'answer') {
      // Most of it was sent as it came.
      const sent = this.text.trim();
      if (entry.text !== sent)
        this.say(
          sent !== '' && entry.text.startsWith(sent) ? entry.text.slice(sent.length) : entry.text,
        );
      this.text = '';
    } else if (entry.type === 'problem') this.say(`\n\nProblem: ${entry.text}\n\n`);
    else if (entry.type === 'note') {
      if (!this.cancelled) this.say(`\n\n${asCode(entry.text)}\n\n`);
    } else if (entry.type === 'details')
      this.say(`\n\n**${entry.title}**\n\`\`\`\n${entry.text}\n\`\`\`\n`);
  }

  private step(step: ToolStep): void {
    const now = JSON.stringify([step.state, step.about, step.problem]);
    const before = this.steps.get(step.id);
    if (before === now) return;
    this.steps.set(step.id, now);
    const { root } = this.work.project;
    const [line] = linesOf([step], root);
    const status = { doing: 'in_progress', done: 'completed', failed: 'failed' } as const;
    const names = changing[step.action];
    const isFile = names !== undefined || step.action === 'folder_read';
    const about = {
      toolCallId: this.callId(step.id),
      title: line!.text,
      kind: kinds[step.action] ?? 'other',
      status: status[step.state],
      ...(isFile && step.about && { locations: [{ path: resolve(root, step.about) }] }),
      ...(step.problem && {
        content: [
          { type: 'content' as const, content: { type: 'text' as const, text: step.problem } },
        ],
      }),
    };
    this.send(
      before === undefined
        ? { sessionUpdate: 'tool_call', ...about }
        : { sessionUpdate: 'tool_call_update', ...about },
    );
    if (names && step.state === 'done') {
      this.send(async () => {
        const content = await this.changeOf(step);
        return content.length === 0
          ? undefined
          : { sessionUpdate: 'tool_call_update', toolCallId: about.toolCallId, content };
      });
    }
  }

  private readonly callId = (stepId: string) => `${this.chat.job ?? ''}/${stepId}`;

  /** What a step did to files, from the copies that undo has. */
  private async changeOf({ about }: ToolStep): Promise<ToolCallContent[]> {
    const { engine, project } = this.work;
    const jobId = this.chat.job;
    const path = about === undefined ? undefined : resolve(project.root, about);
    const found = (await engine.steps.list(this.id))
      .reverse()
      .find(
        (one) =>
          one.jobId === jobId &&
          !this.shown.has(one.id) &&
          Object.keys(one.changes).some((name) => join(project.root, name) === path),
      );
    if (!found) return [];
    this.shown.add(found.id);
    const content: ToolCallContent[] = [];
    for (const [name, { before, after }] of Object.entries(found.changes)) {
      const { copies } = engine.steps;
      const [was, is] = [await copies.read(before), await copies.read(after)];
      const [oldText, newText] = [was && textOf(was), is ? textOf(is) : ''];
      if (newText === undefined || (was && oldText === undefined)) continue;
      content.push({
        ...{ type: 'diff', path: join(project.root, name), newText },
        oldText: oldText ?? null,
      });
    }
    return content;
  }

  /** Gives back which of them, or nothing if it was cancelled. */
  private async choose<T>(
    title: string,
    options: (Omit<PermissionOption, 'optionId'> & { value: T })[],
    call: { toolCallId: string; content?: ToolCallContent[] } = {
      toolCallId: crypto.randomUUID(),
    },
  ): Promise<T | undefined> {
    await this.last;
    const asked: RequestPermissionRequest = {
      sessionId: this.id,
      toolCall: { status: 'pending', title, ...call },
      options: options.map(({ name, kind }, at) => ({ name, kind, optionId: String(at) })),
    };
    const { outcome } = await this.client.request(methods.client.session.requestPermission, asked);
    return outcome.outcome === 'selected' ? options[Number(outcome.optionId)]?.value : undefined;
  }

  private async ask(ask: Ask): Promise<void> {
    const { title, lines } = contentOf(ask);
    const { edit, suggested } = ask;
    const [rule] = suggested;
    const content: ToolCallContent[] = edit
      ? [
          {
            type: 'diff',
            path: join(this.work.project.root, edit.path),
            oldText: edit.before ?? null,
            newText: edit.after,
          },
        ]
      : [
          {
            type: 'content',
            content: { type: 'text', text: lines.map(({ text }) => text).join('\n') },
          },
        ];
    const always = rule ? `: ${rule.text}` : '';
    const chosen = await this.choose(
      title,
      [
        { name: 'Allow once', kind: 'allow_once', value: ['allow', false] as const },
        ...(rule
          ? [
              {
                name: `Allow always${always}`,
                kind: 'allow_always' as const,
                value: ['allow', true] as const,
              },
            ]
          : []),
        { name: 'Deny once', kind: 'reject_once', value: ['deny', false] as const },
        ...(rule
          ? [
              {
                name: 'Deny always',
                kind: 'reject_always' as const,
                value: ['deny', true] as const,
              },
            ]
          : []),
      ],
      {
        toolCallId: ask.stepId ? this.callId(ask.stepId) : crypto.randomUUID(),
        ...(content.length > 0 && { content }),
      },
    );
    // Cancelled, so nothing is allowed.
    if (!chosen) return this.cancel();
    const [answer, forEver] = chosen;
    await this.chat.answer(ask, answer, forEver);
  }

  private async trusted(): Promise<boolean> {
    const { project } = this.work;
    if (await isTrusted(project)) return true;
    const yes = await this.choose(`Do you trust what is in ${project.root}?`, [
      { name: 'Yes, work in it', kind: 'allow_once', value: true },
      { name: 'No', kind: 'reject_once', value: false },
    ]);
    if (yes) await trust(project);
    else if (yes === false) this.say('Netro Code works only in folders that you trust.');
    return yes === true;
  }

  async prompt(text: string): Promise<Outcome> {
    this.cancelled = false;
    if (!(await this.trusted())) {
      await this.last;
      return this.cancelled ? 'cancelled' : 'end_turn';
    }
    const { chat } = this;
    if (!this.named && !isCommand(text)) {
      this.named = true;
      const { runtime, scope } = this.work.engine;
      const about = (await this.work.engine.chats()).find(({ id }) => id === this.id);
      if (about?.title === newTitle) {
        const title = text.split('\n')[0]!.slice(0, 60) || newTitle;
        await runtime.chats.rename(scope, this.id, title);
        this.send({ sessionUpdate: 'session_info_update', title });
      }
    }
    if (isCommand(text)) await this.command(text);
    else await chat.send(text);
    let outcome: Outcome = 'end_turn';
    for (;;) {
      await chat.settled();
      const { state, asks, why = '' } = chat.now;
      if (state === 'idle') break;
      if (state === 'asking' && asks[0]) await this.ask(asks[0]);
      else if (state === 'held') {
        const go = await this.choose(why, [
          { name: 'Carry on', kind: 'allow_once', value: true },
          { name: 'Stop here', kind: 'reject_once', value: false },
        ]);
        if (go) await chat.carryOn();
        else {
          outcome = 'max_turn_requests';
          await chat.stop();
        }
      }
    }
    await this.last;
    return this.cancelled ? 'cancelled' : outcome;
  }

  /** The commands of the terminal, with questions as an editor can show them. */
  private async command(text: string): Promise<void> {
    const name = /^\/([a-z]+)/.exec(text)?.[1] ?? '';
    if (!offered.includes(name)) {
      return this.say(
        `There is no /${name} here. There is ${offered.map((one) => `/${one}`).join(', ')}.`,
      );
    }
    const elsewhere = () => Promise.resolve();
    const choose: Desk['choose'] = (title, options) =>
      this.choose(title, [
        ...options.map(({ label, value }) => ({ name: label, kind: 'allow_once' as const, value })),
        { name: 'Cancel', kind: 'reject_once' as const, value: undefined },
      ]);
    await runCommand(
      {
        chat: this.chat,
        choose: choose as Desk['choose'],
        review: async (changed) => {
          const reviewed = [];
          for (const file of changed) {
            const { path, was, now, edit } = file;
            const keep = await this.choose(
              `Keep ${path}?`,
              [
                { name: 'Keep', kind: 'allow_once', value: true },
                { name: 'Put back', kind: 'reject_once', value: false },
              ],
              {
                toolCallId: crypto.randomUUID(),
                content: edit
                  ? [
                      {
                        type: 'diff',
                        path: join(this.work.project.root, path),
                        oldText: was === null ? null : (edit.before ?? ''),
                        newText: now === null ? '' : edit.after,
                      },
                    ]
                  : [],
              },
            );
            if (keep === undefined) return undefined;
            reviewed.push({ file, kept: [keep] });
          }
          return reviewed;
        },
        askKey: async () => undefined,
        open: elsewhere,
        refresh: elsewhere,
        setup: () => undefined,
        quit: () => undefined,
      },
      text,
    );
  }

  async cancel(): Promise<void> {
    this.cancelled = true;
    await this.chat.stop();
  }

  /** All that was said and done before, for an editor that opens the chat again. */
  async replay(): Promise<void> {
    this.quiet = true;
    await this.chat.open(this.id);
    this.quiet = false;
    this.entries = this.chat.entries.length;
    let count = 0;
    for (const entry of this.chat.entries) {
      if (entry.type === 'user') {
        const content = { type: 'text' as const, text: entry.text };
        this.send({ sessionUpdate: 'user_message_chunk', content });
      } else if (entry.type === 'steps') {
        for (const { state, text } of entry.lines) {
          if (state === 'said') this.say(`${text}\n\n`);
          else
            this.send({
              ...{ sessionUpdate: 'tool_call', toolCallId: `before/${count++}`, title: text },
              status: state === 'failed' ? 'failed' : 'completed',
            });
        }
      } else if ('text' in entry) this.say(entry.text);
    }
    this.usage();
    await this.last;
  }

  async setMode(mode: string): Promise<void> {
    if (!Object.hasOwn(modes, mode))
      throw RequestError.invalidParams(undefined, `There is no mode "${mode}".`);
    this.work.engine.useMode(mode as Mode, this.id);
    this.send({ sessionUpdate: 'current_mode_update', currentModeId: mode });
    this.send(async () => ({
      sessionUpdate: 'config_option_update',
      configOptions: await this.configOptions(),
    }));
    await this.last;
  }

  async setModel(name: string): Promise<void> {
    await this.work.engine.useModel(modelChoice(name));
  }

  async configOptions(): Promise<SessionConfigOption[]> {
    const { engine } = this.work;
    const [all, now] = [await usableModels(engine), await engine.model()];
    const names = [...new Set([...(now ? [now] : []), ...all].map(modelName))];
    return [
      {
        ...{ type: 'select', id: 'mode', name: 'Mode', category: 'mode' },
        currentValue: engine.modeOf(this.id),
        options: Object.entries(modes).map(([value, { name, about }]) => ({
          ...{ value, name, description: about },
        })),
      },
      ...(now
        ? [
            {
              ...{ type: 'select' as const, id: 'model', name: 'Model', category: 'model' },
              description: 'Counts for all chats of this project',
              currentValue: modelName(now),
              options: names.map((value) => ({ value, name: value })),
            },
          ]
        : []),
    ];
  }

  async settings() {
    const configOptions = await this.configOptions();
    // An editor does not know the chat before it has the answer to this.
    setTimeout(() => this.offer(), 0);
    return {
      modes: {
        currentModeId: this.work.engine.modeOf(this.id),
        availableModes: Object.entries(modes).map(([id, { name, about }]) => ({
          ...{ id, name, description: about },
        })),
      },
      configOptions,
    };
  }
}

/** A list of files with the numbers under each other. */
const asCode = (text: string) => {
  const [first, ...rest] = text.split('\n');
  return rest.length === 0 ? first! : `${first}\n\`\`\`\n${rest.join('\n')}\n\`\`\``;
};
