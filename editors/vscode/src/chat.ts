import type {
  RequestPermissionRequest,
  SessionConfigOption,
  SessionUpdate,
  ToolCallContent,
} from '@agentclientprotocol/sdk';

export interface Change {
  path: string;
  /** Nothing for a new file. */
  before: string | null;
  after: string;
}

export type Item =
  | { type: 'user' | 'answer' | 'problem' | 'note'; text: string }
  | {
      type: 'step';
      call: string;
      title: string;
      state: 'waiting' | 'doing' | 'done' | 'failed';
      text: string;
      /** How many files it changed, which can be opened. */
      changes: number;
    }
  | {
      type: 'question';
      question: number;
      title: string;
      text: string;
      changes: number;
      options: { id: string; name: string }[];
      /** The name of the option that was chosen. */
      answer?: string;
    };

export interface Choice {
  id: string;
  name: string;
  now: string;
  options: { value: string; name: string; about?: string }[];
}

/** All that the view shows. The view has no state of its own, so it can be closed at any time. */
export interface Shown {
  items: Item[];
  busy: boolean;
  choices: Choice[];
  commands: { name: string; about: string }[];
  /** There is no AI model to use yet. */
  needsSetup: boolean;
  /** What goes with the next message. */
  attached: string[];
  /** Files with changes that are not saved, which the program cannot see. */
  unsaved: number;
  /** The tokens and the cost of this chat, in words. */
  used: string;
}

const states = {
  pending: 'waiting',
  in_progress: 'doing',
  completed: 'done',
  failed: 'failed',
} as const;

/** One chat, from what the program says. It knows nothing of VS Code. */
export class Chat {
  readonly shown: Shown = {
    ...{ items: [], busy: false, choices: [], commands: [], needsSetup: false },
    ...{ attached: [], unsaved: 0, used: '' },
  };
  private readonly changes = new Map<string, Change[]>();
  private readonly waiting = new Map<number, (id: string | undefined) => void>();
  private count = 0;

  constructor(private readonly changed: () => void) {}

  /** The changes of a step or a question, by its place in the list. */
  changesOf(at: number): Change[] {
    const item = this.shown.items[at];
    if (item?.type === 'step') return this.changes.get(item.call) ?? [];
    if (item?.type === 'question') return this.changes.get(`question ${item.question}`) ?? [];
    return [];
  }

  set(now: Partial<Omit<Shown, 'items'>>): void {
    Object.assign(this.shown, now);
    this.changed();
  }

  add(item: Item): void {
    this.shown.items.push(item);
    this.changed();
  }

  update(update: SessionUpdate): void {
    const { items } = this.shown;
    switch (update.sessionUpdate) {
      case 'user_message_chunk':
      case 'agent_message_chunk': {
        if (update.content.type !== 'text') return;
        const type = update.sessionUpdate === 'user_message_chunk' ? 'user' : 'answer';
        const { text } = update.content;
        const last = items.at(-1);
        if (type === 'answer' && last?.type === type) last.text += text;
        else if (text.trim() !== '') items.push({ type, text: text.trimStart() });
        break;
      }
      case 'tool_call':
      case 'tool_call_update': {
        const call = update.toolCallId;
        let item = items.find((one) => one.type === 'step' && one.call === call);
        if (item?.type !== 'step') {
          item = { type: 'step', call, title: '', state: 'doing', text: '', changes: 0 };
          items.push(item);
        }
        if (update.title) item.title = update.title;
        if (update.status) item.state = states[update.status];
        if (update.content) {
          const { text, changes } = readContent(update.content);
          item.text = text;
          if (changes.length > 0) {
            this.changes.set(call, changes);
            item.changes = changes.length;
          }
        }
        break;
      }
      case 'config_option_update':
        this.shown.choices = choicesIn(update.configOptions);
        break;
      case 'usage_update': {
        const used = update._meta?.['netro.used'] as { text?: string } | undefined;
        this.shown.used = used?.text ?? '';
        break;
      }
      case 'available_commands_update':
        this.shown.commands = update.availableCommands.map(({ name, description }) => ({
          ...{ name, about: description },
        }));
        break;
      default:
        return;
    }
    this.changed();
  }

  /** Waits for the person. Nothing if it was cancelled, which allows nothing. */
  ask({ toolCall, options }: RequestPermissionRequest): Promise<string | undefined> {
    const question = ++this.count;
    const { text, changes } = readContent(toolCall.content ?? []);
    this.changes.set(`question ${question}`, changes);
    const answer = new Promise<string | undefined>((done) => this.waiting.set(question, done));
    this.add({
      ...{ type: 'question', question, title: toolCall.title ?? 'Is this right?', text },
      changes: changes.length,
      options: options.map(({ optionId, name }) => ({ id: optionId, name })),
    });
    return answer;
  }

  answer(question: number, id: string | undefined): void {
    const done = this.waiting.get(question);
    if (!done) return;
    this.waiting.delete(question);
    const item = this.shown.items.find(
      (one) => one.type === 'question' && one.question === question,
    );
    if (item?.type === 'question')
      item.answer = item.options.find((option) => option.id === id)?.name ?? 'Cancelled';
    done(id);
    this.changed();
  }

  /** Nothing that still waits is allowed. */
  cancel(): void {
    for (const question of [...this.waiting.keys()]) this.answer(question, undefined);
  }
}

function readContent(content: ToolCallContent[]): { text: string; changes: Change[] } {
  const changes: Change[] = [];
  const texts: string[] = [];
  for (const one of content) {
    if (one.type === 'diff')
      changes.push({ path: one.path, before: one.oldText ?? null, after: one.newText });
    else if (one.type === 'content' && one.content.type === 'text') texts.push(one.content.text);
  }
  return { text: texts.join('\n'), changes };
}

export function choicesIn(options: SessionConfigOption[] | null | undefined): Choice[] {
  return (options ?? []).flatMap((option) => {
    if (option.type !== 'select') return [];
    const all = option.options.flatMap((one) => ('options' in one ? one.options : [one]));
    return [
      {
        ...{ id: option.id, name: option.name, now: option.currentValue },
        options: all.map(({ value, name, description }) => ({
          ...{ value, name },
          ...(description && { about: description }),
        })),
      },
    ];
  });
}
