import type { ContentBlock, SessionUpdate } from '@agentclientprotocol/sdk';
import type { Spent } from '../../../src/code/spent.js';
import { type Change, Chat, choicesIn, type Shown } from './chat.js';
import { isSetupNeeded, Program, type ProgramOptions } from './program.js';

/** What the view asks for. */
export type Wish =
  | { type: 'ready' | 'stop' | 'setup' | 'new' | 'usage' }
  | { type: 'send'; text: string }
  | { type: 'answer'; question: number; id: string }
  | { type: 'choose'; id: string; value: string }
  | { type: 'detach'; at: number }
  | { type: 'open'; at: number; change: number };

/** A part of a file that goes with a message, as a link to it. */
export interface Attached {
  name: string;
  uri: string;
}

export interface TalkOptions extends Pick<ProgramOptions, 'command' | 'args' | 'env' | 'folder'> {
  onShown(shown: Shown): void;
  /** A question about changes to files waits for an answer. */
  onQuestion(changes: Change[]): void;
  onAnswered(): void;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The chat that is open, and the program behind it. It knows nothing of VS Code. */
export class Talk {
  private program: Promise<Program> | undefined;
  private chat: Chat;
  private id: string | undefined;
  /** What comes before the program has said which chat it is. */
  private early: [string, SessionUpdate][] = [];
  private attached: Attached[] = [];
  /** One thing at a time, such as opening a chat. */
  private last: Promise<void> = Promise.resolve();

  constructor(private readonly options: TalkOptions) {
    this.chat = this.empty();
  }

  get shown(): Shown {
    return this.chat.shown;
  }

  changesOf(at: number): Change[] {
    return this.chat.changesOf(at);
  }

  private empty(): Chat {
    const chat: Chat = new Chat(() => {
      if (chat === this.chat) this.options.onShown(chat.shown);
    });
    return chat;
  }

  private start(): Promise<Program> {
    if (this.program) return this.program;
    const { command, args, env, folder } = this.options;
    const started: Promise<Program> = Program.start({
      ...{ command, folder, ...(args && { args }), ...(env && { env }) },
      onUpdate: (id, update) => {
        if (id === this.id) this.chat.update(update);
        else if (this.id === undefined) this.early.push([id, update]);
      },
      onQuestion: async (asked) => {
        if (asked.sessionId !== this.id) return undefined;
        const answer = this.chat.ask(asked);
        this.options.onQuestion(this.changesOf(this.shown.items.length - 1));
        const id = await answer;
        this.options.onAnswered();
        return id;
      },
      onEnd: (why) => {
        if (this.program !== started) return;
        this.program = undefined;
        this.id = undefined;
        this.chat.cancel();
        this.chat.set({ busy: false });
        this.chat.add({ type: 'problem', text: why });
      },
    });
    this.program = started;
    started.catch(() => {
      if (this.program === started) this.program = undefined;
    });
    return started;
  }

  private inTurn(work: () => Promise<void>): Promise<void> {
    this.last = this.last.then(work).catch((error: unknown) => {
      if (isSetupNeeded(error)) this.chat.set({ needsSetup: true });
      else this.chat.add({ type: 'problem', text: messageOf(error) });
    });
    return this.last;
  }

  /** Leaves the chat that is open. What it was doing stops. */
  private async begin(open: (program: Program) => Promise<string>): Promise<void> {
    const before = this.id;
    this.chat.cancel();
    this.id = undefined;
    this.early = [];
    this.attached = [];
    const { unsaved } = this.shown;
    this.chat = this.empty();
    this.chat.shown.unsaved = unsaved;
    this.options.onShown(this.shown);
    const program = await this.start();
    if (before !== undefined) await program.leave(before).catch(() => undefined);
    const id = await open(program);
    this.id = id;
    for (const [of, update] of this.early.splice(0)) if (of === id) this.chat.update(update);
  }

  newChat(): Promise<void> {
    return this.inTurn(() => this.beginNew());
  }

  private beginNew(): Promise<void> {
    return this.begin(async (program) => {
      const { sessionId, configOptions } = await program.begin();
      this.chat.set({ choices: choicesIn(configOptions) });
      return sessionId;
    });
  }

  openChat(id: string): Promise<void> {
    return this.inTurn(() =>
      this.begin(async (program) => {
        const { configOptions } = await program.load(id);
        this.chat.set({ choices: choicesIn(configOptions) });
        return id;
      }),
    );
  }

  async earlier() {
    return (await this.start()).earlier();
  }

  /** What each request in this project used, and which chat is open. */
  async usage(): Promise<{ spent: Spent[]; now: string | undefined }> {
    const spent = await (await this.start()).spent();
    return { spent, now: this.id };
  }

  attach(one: Attached): void {
    if (!this.attached.some(({ uri }) => uri === one.uri)) this.attached.push(one);
    this.showAttached();
  }

  detach(at: number): void {
    this.attached.splice(at, 1);
    this.showAttached();
  }

  private showAttached(): void {
    this.chat.set({ attached: this.attached.map(({ name }) => name) });
  }

  unsaved(count: number): void {
    if (count !== this.shown.unsaved) this.chat.set({ unsaved: count });
  }

  async send(text: string): Promise<void> {
    // After the program has ended, the next message begins again.
    if (this.id === undefined) await this.newChat();
    const { chat, id } = this;
    if (id === undefined || chat.shown.busy) return;
    const links = this.attached.splice(0);
    const prompt: ContentBlock[] = [
      { type: 'text', text },
      ...links.flatMap(({ name, uri }): ContentBlock[] => [
        { type: 'text', text: '\n\nThis is about ' },
        { type: 'resource_link', name, uri },
      ]),
    ];
    chat.set({ busy: true, attached: [] });
    chat.add({ type: 'user', text: [text, ...links.map(({ name }) => name)].join('\n') });
    try {
      const { stopReason } = await (await this.start()).send(id, prompt);
      if (stopReason === 'cancelled') chat.add({ type: 'note', text: 'Stopped.' });
    } catch (error) {
      // When the program has ended, that is said already.
      if (this.program) chat.add({ type: 'problem', text: messageOf(error) });
    }
    chat.set({ busy: false });
  }

  async stop(): Promise<void> {
    const { id } = this;
    if (id === undefined || !this.shown.busy) return;
    await (await this.start()).cancel(id);
    this.chat.cancel();
  }

  answer(question: number, id: string): void {
    this.chat.answer(question, id);
  }

  async choose(option: string, value: string): Promise<void> {
    const { chat, id } = this;
    if (id === undefined) return;
    try {
      const options = await (await this.start()).choose(id, option, value);
      chat.set({ choices: choicesIn(options) });
    } catch (error) {
      // So that the view shows again what counts.
      chat.add({ type: 'problem', text: messageOf(error) });
    }
  }

  async close(): Promise<void> {
    const program = await this.program?.catch(() => undefined);
    this.program = undefined;
    this.chat.cancel();
    program?.close();
  }
}
